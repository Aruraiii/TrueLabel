import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CommunityPost, PostComment, PostReaction, CommunityContentFlag } from '../models/community-post.entity';
import { User } from '../../identity/models/user.entity';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { EvidenceUpload, ReportEvidenceService } from './report-evidence.service';

type SessionUser = { id: number; role: string };
export function cleanText(value: unknown, min: number, max: number): string {
  if (typeof value !== 'string') throw new BadRequestException('Text is required');
  const text = value.trim();
  if (text.length < min || text.length > max) throw new BadRequestException('Text must be between ' + min + ' and ' + max + ' characters');
  return text;
}
export function cleanTags(value: unknown): string {
  if (value == null || value === '') return '';
  const tags = cleanText(value, 1, 300).split(',').map(t => t.trim().replace(/^#/, '')).filter(Boolean);
  if (tags.length > 8 || tags.some(t => t.length > 30)) throw new BadRequestException('Use at most 8 tags, each up to 30 characters');
  return Array.from(new Set(tags)).join(', ');
}
export function isExpert(user: Pick<User, 'role' | 'isVerified'>): boolean {
  return user.role === 'inspector' && user.isVerified;
}

@Injectable()
export class CommunityService {
  constructor(
    @InjectRepository(CommunityPost) private readonly posts: Repository<CommunityPost>,
    @InjectRepository(PostComment) private readonly comments: Repository<PostComment>,
    @InjectRepository(PostReaction) private readonly reactions: Repository<PostReaction>,
    @InjectRepository(CommunityContentFlag) private readonly flags: Repository<CommunityContentFlag>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(FoodProduct) private readonly products: Repository<FoodProduct>,
    private readonly evidence: ReportEvidenceService,
  ) {}

  private async member(session: SessionUser, consumerOnly = false) {
    const user = await this.users.findOneBy({ id: session.id });
    if (!user || user.role !== session.role || (consumerOnly && user.role !== 'consumer')) {
      throw new ForbiddenException('Sign in with an authorized account');
    }
    return user;
  }
  private async visible(id: number) {
    const post = await this.posts.findOne({ where: { id, visibility: 'visible' }, relations: ['author', 'product'] });
    if (!post) throw new NotFoundException('Post not found');
    return post;
  }
  private card(post: CommunityPost) {
    return { id: post.id, title: post.title, body: post.body, kind: post.kind, question: post.kind === 'question',
      resolved: post.resolved, tags: post.tags ? post.tags.split(', ') : [], hasPhoto: !!post.photoMime,
      authorName: post.author?.name || 'Former member', authorExpert: !!post.author && isExpert(post.author),
      product: post.product ? { id: post.product.id, name: post.product.name } : null,
      createdAt: new Date(post.createdAt).toLocaleDateString('en-GB') };
  }

  async feed(filter: string, page: number) {
    const where = filter === 'questions' ? { visibility: 'visible' as const, kind: 'question' as const } : filter === 'experiences' ? { visibility: 'visible' as const, kind: 'experience' as const } : { visibility: 'visible' as const };
    const [rows, count] = await this.posts.findAndCount({ where, relations: ['author', 'product'], order: { createdAt: 'DESC', id: 'DESC' }, skip: (page - 1) * 20, take: 20 });
    return { posts: rows.map(p => this.card(p)), next: page * 20 < count ? page + 1 : null, previous: page > 1 ? page - 1 : null, filter };
  }
  async formProducts() {
    return this.products.find({ where: { status: 'active' }, select: { id: true, name: true, brand: true }, order: { name: 'ASC' }, take: 500 });
  }
  async create(session: SessionUser, dto: Record<string, unknown>, photo?: EvidenceUpload) {
    const author = await this.member(session, true);
    if (dto.kind !== 'experience' && dto.kind !== 'question') throw new BadRequestException('Choose experience or question');
    const title = cleanText(dto.title, 3, 150), body = cleanText(dto.body, 10, 3000), tags = cleanTags(dto.tags);
    const productId = dto.productId == null || dto.productId === '' ? null : Number(dto.productId);
    if (productId !== null && (!Number.isSafeInteger(productId) || productId < 1 || !await this.products.findOneBy({ id: productId, status: 'active' }))) throw new BadRequestException('Choose a valid catalog food');
    let photoMime: string | null = null, photoData: string | null = null;
    if (photo) {
      if (!photo.buffer || photo.buffer.length !== photo.size) throw new BadRequestException('Invalid photo');
      photoMime = this.evidence.validatePhoto(photo);
      photoData = photo.buffer.toString('base64');
    }
    return this.posts.save(this.posts.create({ userId: author.id, kind: dto.kind, title, body, tags, productId, photoMime, photoData, visibility: 'visible', resolved: false }));
  }
  async detail(id: number, session?: SessionUser) {
    const post = await this.visible(id);
    const comments = await this.comments.find({ where: { postId: id, visibility: 'visible' }, relations: ['author'], order: { createdAt: 'ASC', id: 'ASC' } });
    const reactionCount = await this.reactions.countBy({ postId: id });
    const liked = !!session && !!await this.reactions.findOneBy({ postId: id, userId: session.id });
    return { post: this.card(post), comments: comments.map(c => ({ id: c.id, body: c.body, authorName: c.author?.name, expert: !!c.author && isExpert(c.author), createdAt: new Date(c.createdAt).toLocaleDateString('en-GB') })),
      reactionCount, liked, canResolve: session?.id === post.userId && post.kind === 'question' && !post.resolved };
  }
  async photo(id: number) {
    const post = await this.posts.createQueryBuilder('p').addSelect('p.photoData').where('p.id = :id AND p.visibility = :visibility', { id, visibility: 'visible' }).getOne();
    if (!post?.photoData || !post.photoMime) throw new NotFoundException('Photo not found');
    return { buffer: Buffer.from(post.photoData, 'base64'), mime: post.photoMime };
  }
  async addComment(id: number, session: SessionUser, body: unknown) {
    const user = await this.member(session);
    if (user.role !== 'consumer' && !isExpert(user)) throw new ForbiddenException('Only consumers and verified inspectors can comment');
    await this.visible(id);
    return this.comments.save(this.comments.create({ postId: id, userId: user.id, body: cleanText(body, 1, 1500), visibility: 'visible' }));
  }
  async react(id: number, session: SessionUser, action: unknown) {
    const user = await this.member(session, true);
    await this.visible(id);
    if (action === 'remove') await this.reactions.delete({ postId: id, userId: user.id });
    else if (action === 'add') await this.reactions.createQueryBuilder().insert().values({ postId: id, userId: user.id }).orIgnore().execute();
    else throw new BadRequestException('Invalid reaction');
  }
  async resolve(id: number, session: SessionUser) {
    const user = await this.member(session, true), post = await this.visible(id);
    if (post.userId !== user.id || post.kind !== 'question') throw new ForbiddenException('Only the question author can resolve it');
    await this.posts.update({ id, userId: user.id, kind: 'question', visibility: 'visible' }, { resolved: true });
  }
  async expertQueue(session: SessionUser) {
    if (!isExpert(await this.member(session))) throw new ForbiddenException('Verified inspectors only');
    const rows = await this.posts.createQueryBuilder('p').leftJoinAndSelect('p.author', 'author').leftJoinAndSelect('p.product', 'product')
      .where('p.kind = :kind AND p.visibility = :visibility AND p.resolved = :resolved', { kind: 'question', visibility: 'visible', resolved: false })
      .andWhere(q => 'NOT EXISTS ' + q.subQuery().select('1').from(PostComment, 'c').innerJoin('c.author', 'u').where('c.postId = p.id AND c.visibility = :visibility AND u.role = :expertRole AND u.isVerified = :verified').getQuery())
      .setParameters({ expertRole: 'inspector', verified: true }).orderBy('p.createdAt', 'ASC').take(100).getMany();
    return rows.map(p => this.card(p));
  }
  async flag(id: number, session: SessionUser, commentKey: number, reason: unknown) {
    const user = await this.member(session);
    await this.visible(id);
    if (!Number.isSafeInteger(commentKey) || commentKey < 0) throw new BadRequestException('Invalid comment');
    if (commentKey && !await this.comments.findOneBy({ id: commentKey, postId: id, visibility: 'visible' })) throw new NotFoundException('Comment not found');
    await this.flags.createQueryBuilder().insert().values({ postId: id, commentKey, userId: user.id, reason: cleanText(reason, 5, 500), status: 'pending' }).orIgnore().execute();
  }
  async moderationQueue(session: SessionUser) {
    if ((await this.member(session)).role !== 'admin') throw new ForbiddenException('Admins only');
    const rows = await this.flags.find({ where: { status: 'pending' }, order: { createdAt: 'ASC' }, take: 100 });
    return rows.map(f => ({ id: f.id, postId: f.postId, commentKey: f.commentKey, reason: f.reason }));
  }
}
