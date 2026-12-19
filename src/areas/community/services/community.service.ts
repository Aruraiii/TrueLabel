import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DOMAIN_EVENTS } from '../../../common/events/domain-events';
import { ModerationAction } from '../models/moderation-action.entity';
import { decide } from './moderation';
import { In, Repository } from 'typeorm';
import {
  CommunityContentFlag,
  CommunityPost,
  PostComment,
  PostReaction,
} from '../models/community-post.entity';
import { User } from '../../identity/models/user.entity';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { EvidenceUpload, ReportEvidenceService } from './report-evidence.service';
import { ModerateContentDto } from '../models/dto/community-post.dto';
import {
  buildCommentTree,
  CommentSortMode,
  FlatCommentItem,
} from './comment-tree.helper';

export type SessionUser = { id: number; role: string; isVerified?: boolean };

export interface FeedQueryOptions {
  type?: string;
  sort?: string;
  q?: string;
  tag?: string;
  productId?: number | null;
  userId?: number | null;
  page?: number;
  limit?: number;
}

export interface CommunityCardViewModel {
  id: number;
  userId: number;
  title: string;
  body: string;
  excerpt: string;
  kind: 'experience' | 'question';
  question: boolean;
  resolved: boolean;
  tags: string[];
  hasPhoto: boolean;
  authorName: string;
  authorExpert: boolean;
  product: { id: number; name: string; brand?: string } | null;
  createdAt: string;
  reactionCount: number;
  commentCount: number;
  hasExpertReply: boolean;
  likedByMe: boolean;
}

const POST_SELECT_COLUMNS = [
  'p.id',
  'p.userId',
  'p.productId',
  'p.kind',
  'p.title',
  'p.body',
  'p.tags',
  'p.photoMime',
  'p.resolved',
  'p.visibility',
  'p.createdAt',
  'author.id',
  'author.name',
  'author.role',
  'author.isVerified',
  'product.id',
  'product.name',
  'product.brand',
];

export function cleanText(value: unknown, min: number, max: number): string {
  if (typeof value !== 'string') throw new BadRequestException('Text is required');
  const text = value.trim();
  if (text.length < min || text.length > max) {
    throw new BadRequestException(`Text must be between ${min} and ${max} characters`);
  }
  return text;
}

export function cleanTags(value: unknown): string {
  if (value == null || value === '') return '';
  const tags = cleanText(value, 1, 300)
    .split(',')
    .map((t) => t.trim().replace(/^#/, ''))
    .filter(Boolean);
  if (tags.length > 8 || tags.some((t) => t.length > 30)) {
    throw new BadRequestException('Use at most 8 tags, each up to 30 characters');
  }
  return Array.from(new Set(tags)).join(', ');
}

export function isExpert(user: Pick<User, 'role' | 'isVerified'>): boolean {
  return user.role === 'inspector' && user.isVerified;
}

function formatShortDate(raw: Date | string): string {
  return new Date(raw).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function buildExcerpt(body: string, maxLength = 220): string {
  const normalized = String(body || '').trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

// Feature N5 & F12: Community Portal, Expert Q&A, and Flagged Content Moderation Service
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
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  private async member(session: SessionUser, consumerOnly = false) {
    const user = await this.users.findOne({
      where: { id: session.id },
      select: ['id', 'name', 'role', 'isVerified'],
    });
    if (!user || user.role !== session.role || (consumerOnly && user.role !== 'consumer')) {
      throw new ForbiddenException('Sign in with an authorized account');
    }
    return user;
  }

  private async visible(id: number): Promise<CommunityPost> {
    const qb = this.posts.createQueryBuilder?.('p');
    const post = qb
      ? await qb
          .leftJoin('p.author', 'author')
          .leftJoin('p.product', 'product')
          .select(POST_SELECT_COLUMNS)
          .where('p.id = :id AND p.visibility = :visibility', { id, visibility: 'visible' })
          .getOne()
      : await this.posts.findOne({
          where: { id, visibility: 'visible' },
          relations: ['author', 'product'],
        });
    if (!post) throw new NotFoundException('Post not found');
    return post;
  }

  private card(
    post: CommunityPost,
    engagement?: {
      reactionCount: number;
      commentCount: number;
      hasExpertReply: boolean;
      likedByMe?: boolean;
    },
  ): CommunityCardViewModel {
    return {
      id: post.id,
      userId: post.userId,
      title: post.title,
      body: post.body,
      excerpt: buildExcerpt(post.body),
      kind: post.kind,
      question: post.kind === 'question',
      resolved: post.resolved,
      tags: post.tags ? post.tags.split(', ').filter(Boolean) : [],
      hasPhoto: !!post.photoMime,
      authorName: post.author?.name || 'Former member',
      authorExpert: !!post.author && isExpert(post.author),
      product: post.product
        ? { id: post.product.id, name: post.product.name, brand: post.product.brand }
        : null,
      createdAt: formatShortDate(post.createdAt),
      reactionCount: engagement?.reactionCount ?? 0,
      commentCount: engagement?.commentCount ?? 0,
      hasExpertReply: engagement?.hasExpertReply ?? false,
      likedByMe: Boolean(engagement?.likedByMe),
    };
  }

  private async loadEngagementForPosts(
    postIds: number[],
  ): Promise<Map<number, { reactionCount: number; commentCount: number; hasExpertReply: boolean }>> {
    const map = new Map<
      number,
      { reactionCount: number; commentCount: number; hasExpertReply: boolean }
    >();
    if (
      postIds.length === 0 ||
      typeof this.reactions.createQueryBuilder !== 'function' ||
      typeof this.comments.createQueryBuilder !== 'function'
    ) {
      return map;
    }

    const [reactionRows, commentRows] = await Promise.all([
      this.reactions
        .createQueryBuilder('r')
        .select('r.postId', 'postId')
        .addSelect('COUNT(*)', 'cnt')
        .where('r.postId IN (:...postIds)', { postIds })
        .groupBy('r.postId')
        .getRawMany(),
      this.comments
        .createQueryBuilder('c')
        .leftJoin('c.author', 'u')
        .select('c.postId', 'postId')
        .addSelect('COUNT(*)', 'cnt')
        .addSelect(
          'SUM(CASE WHEN u.role = :expertRole AND u.isVerified = :verified THEN 1 ELSE 0 END)',
          'expertCnt',
        )
        .where('c.postId IN (:...postIds) AND c.visibility = :visibility', {
          postIds,
          visibility: 'visible',
          expertRole: 'inspector',
          verified: true,
        })
        .groupBy('c.postId')
        .getRawMany(),
    ]);

    for (const row of reactionRows || []) {
      const pid = Number(row.postId);
      const entry = map.get(pid) || { reactionCount: 0, commentCount: 0, hasExpertReply: false };
      entry.reactionCount = Number(row.cnt) || 0;
      map.set(pid, entry);
    }

    for (const row of commentRows || []) {
      const pid = Number(row.postId);
      const entry = map.get(pid) || { reactionCount: 0, commentCount: 0, hasExpertReply: false };
      entry.commentCount = Number(row.cnt) || 0;
      entry.hasExpertReply = Number(row.expertCnt) > 0;
      map.set(pid, entry);
    }

    return map;
  }

  private async loadKindCounts(): Promise<{ all: number; experiences: number; questions: number }> {
    if (typeof this.posts.createQueryBuilder !== 'function') {
      return { all: 0, experiences: 0, questions: 0 };
    }
    const raw = await this.posts
      .createQueryBuilder('p')
      .select('p.kind', 'kind')
      .addSelect('COUNT(*)', 'cnt')
      .where('p.visibility = :visibility', { visibility: 'visible' })
      .groupBy('p.kind')
      .getRawMany();

    let experiences = 0;
    let questions = 0;
    for (const row of raw || []) {
      if (row.kind === 'experience') experiences += Number(row.cnt) || 0;
      if (row.kind === 'question') questions += Number(row.cnt) || 0;
    }
    return { all: experiences + questions, experiences, questions };
  }

  private async loadTopTags(
    limit = 10,
  ): Promise<Array<{ name: string; count: number }>> {
    if (typeof this.posts.createQueryBuilder !== 'function') {
      return [];
    }
    const rows = await this.posts
      .createQueryBuilder('p')
      .select(['p.tags'])
      .where('p.visibility = :visibility AND p.tags != :empty', {
        visibility: 'visible',
        empty: '',
      })
      .orderBy('p.createdAt', 'DESC')
      .take(150)
      .getMany();

    const tally = new Map<string, number>();
    for (const r of rows) {
      for (const rawTag of (r.tags || '').split(', ')) {
        const clean = rawTag.trim();
        if (!clean) continue;
        tally.set(clean, (tally.get(clean) || 0) + 1);
      }
    }

    return Array.from(tally.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, limit);
  }

  // Feature N5: Public paginated community feed with search, tag/product filters, and sorting
  async feed(options: FeedQueryOptions = {}) {
    const filter =
      options.type === 'experiences' || options.type === 'questions' ? options.type : 'all';
    const sort =
      options.sort === 'top' || options.sort === 'unanswered' ? options.sort : 'recent';
    const query = (options.q || '').trim().slice(0, 100);
    const tag = (options.tag || '').trim().replace(/^#/, '').slice(0, 40);
    const productId =
      options.productId && Number.isSafeInteger(options.productId) && options.productId > 0
        ? options.productId
        : null;
    const page = Math.max(1, Math.floor(Number(options.page) || 1));
    const limit = Math.min(25, Math.max(1, Math.floor(Number(options.limit) || 12)));
    const skip = (page - 1) * limit;

    const qb = this.posts
      .createQueryBuilder('p')
      .leftJoin('p.author', 'author')
      .leftJoin('p.product', 'product')
      .select(POST_SELECT_COLUMNS)
      .where('p.visibility = :visibility', { visibility: 'visible' });

    if (filter === 'experiences') {
      qb.andWhere('p.kind = :kind', { kind: 'experience' });
    } else if (filter === 'questions' || sort === 'unanswered') {
      qb.andWhere('p.kind = :kind', { kind: 'question' });
    }

    if (sort === 'unanswered') {
      qb.andWhere('p.resolved = :resolved', { resolved: false }).andWhere(
        (sub) => {
          const sq = sub
            .subQuery()
            .select('1')
            .from(PostComment, 'c')
            .innerJoin('c.author', 'cu')
            .where('c.postId = p.id AND c.visibility = :cVis AND cu.role = :expRole AND cu.isVerified = :expVer')
            .getQuery();
          return `NOT EXISTS ${sq}`;
        },
      );
      qb.setParameters({ cVis: 'visible', expRole: 'inspector', expVer: true });
    }

    if (tag) {
      qb.andWhere('LOWER(p.tags) LIKE :tagPattern', {
        tagPattern: `%${tag.toLowerCase()}%`,
      });
    }

    if (productId) {
      qb.andWhere('p.productId = :productId', { productId });
    }

    if (query) {
      qb.andWhere(
        '(LOWER(p.title) LIKE :q OR LOWER(p.body) LIKE :q OR LOWER(p.tags) LIKE :q)',
        { q: `%${query.toLowerCase()}%` },
      );
    }

    if (sort === 'top') {
      const reactionCountSub = qb
        .subQuery()
        .select('COUNT(*)')
        .from(PostReaction, 'rc')
        .where('rc.postId = p.id')
        .getQuery();
      qb.addSelect(`(${reactionCountSub})`, 'reaction_rank')
        .orderBy('reaction_rank', 'DESC')
        .addOrderBy('p.createdAt', 'DESC');
    } else {
      qb.orderBy('p.createdAt', 'DESC').addOrderBy('p.id', 'DESC');
    }

    qb.skip(skip).take(limit);

    const [rows, total] = await qb.getManyAndCount();
    const postIds = rows.map((r) => r.id);

    const [engagementMap, counts, topTags, likedRows, filteredProduct] = await Promise.all([
      this.loadEngagementForPosts(postIds),
      this.loadKindCounts(),
      this.loadTopTags(10),
      options.userId && postIds.length > 0
        ? this.reactions.find({
            where: { userId: options.userId, postId: In(postIds) },
            select: ['postId'],
          })
        : Promise.resolve([]),
      productId
        ? this.products.findOne({
            where: { id: productId },
            select: ['id', 'name', 'brand'],
          })
        : Promise.resolve(null),
    ]);

    const likedSet = new Set((likedRows || []).map((r) => r.postId));
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const hasNextPage = page < totalPages;
    const hasPrevPage = page > 1;

    return {
      posts: rows.map((p) => {
        const eng = engagementMap.get(p.id);
        return this.card(p, {
          reactionCount: eng?.reactionCount ?? 0,
          commentCount: eng?.commentCount ?? 0,
          hasExpertReply: eng?.hasExpertReply ?? false,
          likedByMe: likedSet.has(p.id),
        });
      }),
      total,
      page,
      limit,
      totalPages,
      hasNextPage,
      hasPrevPage,
      next: hasNextPage ? page + 1 : null,
      previous: hasPrevPage ? page - 1 : null,
      filter,
      sort,
      query,
      selectedTag: tag,
      selectedProduct: filteredProduct,
      counts,
      topTags,
    };
  }

  // Feature N5: Active catalog foods for post creation selector (kept bounded)
  async formProducts() {
    return this.products.find({
      where: { status: 'active' },
      select: ['id', 'name', 'brand'],
      order: { name: 'ASC' },
      take: 250,
    });
  }

  // Feature N5: Scalable SQL search for related catalog food combobox
  async searchFormProducts(q?: string, limit = 10) {
    const safeLimit = Math.min(20, Math.max(1, Number(limit) || 10));
    const trimmed = (q || '').trim();

    if (typeof this.products.createQueryBuilder !== 'function') {
      return this.products.find({
        where: { status: 'active' },
        select: ['id', 'name', 'brand', 'category', 'qualityScore', 'barcode'],
        order: { name: 'ASC' },
        take: safeLimit,
      });
    }

    const qb = this.products
      .createQueryBuilder('p')
      .select(['p.id', 'p.name', 'p.brand', 'p.category', 'p.qualityScore', 'p.barcode'])
      .where('p.status = :status', { status: 'active' });

    if (trimmed) {
      const term = `%${trimmed.toLowerCase()}%`;
      const barcodeTerm = `%${trimmed}%`;
      qb.andWhere(
        '(LOWER(p.name) LIKE :term OR LOWER(p.brand) LIKE :term OR LOWER(p.category) LIKE :term OR p.barcode LIKE :barcodeTerm)',
        { term, barcodeTerm },
      );
    }

    return qb.orderBy('p.name', 'ASC').take(safeLimit).getMany();
  }

  // Feature N5: Resolve selected product summary for pre-filled/error post forms
  async findFormProductById(rawId?: number | string | null) {
    const productId = rawId == null || rawId === '' ? null : Number(rawId);
    if (!productId || !Number.isSafeInteger(productId) || productId < 1) return null;
    return this.products.findOne({
      where: { id: productId, status: 'active' },
      select: ['id', 'name', 'brand', 'category'],
    });
  }

  // Feature N5: Create community experience or question with optional food link and photo
  async create(session: SessionUser, dto: Record<string, unknown>, photo?: EvidenceUpload) {
    const author = await this.member(session, true);
    if (dto.kind !== 'experience' && dto.kind !== 'question') {
      throw new BadRequestException('Choose either Food experience or Ask an expert');
    }
    const title = cleanText(dto.title, 3, 150);
    const body = cleanText(dto.body, 10, 3000);
    const tags = cleanTags(dto.tags);
    const productId =
      dto.productId == null || dto.productId === '' ? null : Number(dto.productId);
    if (
      productId !== null &&
      (!Number.isSafeInteger(productId) ||
        productId < 1 ||
        !(await this.products.findOne({ where: { id: productId, status: 'active' }, select: ['id'] })))
    ) {
      throw new BadRequestException('Choose a valid catalog food');
    }

    let photoMime: string | null = null;
    let photoData: string | null = null;
    if (photo) {
      if (!photo.buffer || photo.buffer.length !== photo.size) {
        throw new BadRequestException('Invalid photo upload');
      }
      photoMime = this.evidence.validatePhoto(photo);
      photoData = photo.buffer.toString('base64');
    }

    return this.posts.save(
      this.posts.create({
        userId: author.id,
        kind: dto.kind,
        title,
        body,
        tags,
        productId,
        photoMime,
        photoData,
        visibility: 'visible',
        resolved: false,
      }),
    );
  }

  // Feature N5: Post detail with cascading comment tree, reaction state, and role permissions
  async detail(
    id: number,
    session?: SessionUser,
    rawCommentSort: string = 'experts',
  ) {
    const post = await this.visible(id);
    const commentSort: CommentSortMode =
      rawCommentSort === 'newest' || rawCommentSort === 'oldest' ? rawCommentSort : 'experts';

    const commentsPromise =
      typeof this.comments.createQueryBuilder === 'function'
        ? this.comments
            .createQueryBuilder('c')
            .leftJoin('c.author', 'author')
            .select([
              'c.id',
              'c.postId',
              'c.parentCommentId',
              'c.userId',
              'c.body',
              'c.visibility',
              'c.createdAt',
              'author.id',
              'author.name',
              'author.role',
              'author.isVerified',
            ])
            .where('c.postId = :postId AND c.visibility = :visibility', {
              postId: id,
              visibility: 'visible',
            })
            .orderBy('c.createdAt', 'ASC')
            .addOrderBy('c.id', 'ASC')
            .getMany()
        : this.comments.find({
            where: { postId: id, visibility: 'visible' },
            relations: ['author'],
            order: { createdAt: 'ASC', id: 'ASC' },
          });

    const [comments, reactionCount, userReaction] = await Promise.all([
      commentsPromise,
      this.reactions.countBy({ postId: id }),
      session ? this.reactions.findOneBy({ postId: id, userId: session.id }) : Promise.resolve(null),
    ]);

    const mappedComments: FlatCommentItem[] = comments.map((c) => ({
      id: c.id,
      postId: c.postId,
      parentCommentId: c.parentCommentId ?? null,
      userId: c.userId,
      body: c.body,
      authorName: c.author?.name || 'Former member',
      expert: !!c.author && isExpert(c.author),
      createdAt: formatShortDate(c.createdAt),
      createdAtMs: new Date(c.createdAt).getTime() || 0,
      canDelete:
        !!session && (session.id === c.userId),
    }));

    const commentTree = buildCommentTree(mappedComments, commentSort);

    return {
      post: this.card(post, {
        reactionCount,
        commentCount: mappedComments.length,
        hasExpertReply: mappedComments.some((c) => c.expert),
        likedByMe: !!userReaction,
      }),
      comments: mappedComments,
      commentTree,
      commentCount: mappedComments.length,
      commentSort,
      reactionCount,
      isSingleLike: reactionCount === 1,
      liked: !!userReaction,
      canReply:
        !!session &&
        (session.role === 'consumer' ||
          (session.role === 'inspector' && session.isVerified !== false)),
      canResolve:
        session?.id === post.userId && post.kind === 'question' && !post.resolved,
      canDeletePost:
        !!session && (session.id === post.userId),
    };
  }

  // Feature N5: Serve visible post photo with safe headers
  async photo(id: number) {
    const post = await this.posts
      .createQueryBuilder('p')
      .addSelect('p.photoData')
      .where('p.id = :id AND p.visibility = :visibility', { id, visibility: 'visible' })
      .getOne();
    if (!post?.photoData || !post.photoMime) throw new NotFoundException('Photo not found');
    return { buffer: Buffer.from(post.photoData, 'base64'), mime: post.photoMime };
  }

  // Feature N5: Add top-level or nested reply from consumer or verified inspector
  async addComment(
    id: number,
    session: SessionUser,
    body: unknown,
    parentCommentId?: number | null,
  ) {
    const user = await this.member(session);
    if (user.role !== 'consumer' && !isExpert(user)) {
      throw new ForbiddenException('Only consumers and verified inspectors can reply');
    }
    await this.visible(id);

    const validParentId =
      parentCommentId && Number.isSafeInteger(parentCommentId) && parentCommentId > 0
        ? parentCommentId
        : null;

    if (validParentId !== null) {
      const parent = await this.comments.findOne({
        where: { id: validParentId, postId: id, visibility: 'visible' },
        select: ['id'],
      });
      if (!parent) {
        throw new NotFoundException('Parent reply not found');
      }
    }

    return this.comments.save(
      this.comments.create({
        postId: id,
        parentCommentId: validParentId,
        userId: user.id,
        body: cleanText(body, 1, 1500),
        visibility: 'visible',
      }),
    );
  }

  // Feature N5: Toggle idempotent post like for consumers and return updated engagement state
  async react(
    id: number,
    session: SessionUser,
    action: unknown,
  ): Promise<{ liked: boolean; reactionCount: number }> {
    const user = await this.member(session, true);
    await this.visible(id);
    if (action === 'remove') {
      await this.reactions.delete({ postId: id, userId: user.id });
    } else if (action === 'add') {
      await this.reactions
        .createQueryBuilder()
        .insert()
        .values({ postId: id, userId: user.id })
        .orIgnore()
        .execute();
    } else {
      throw new BadRequestException('Invalid reaction');
    }
    const reactionCount = await this.reactions.countBy({ postId: id });
    return {
      liked: action === 'add',
      reactionCount,
    };
  }

  // Feature N5: Question author marks question resolved
  async resolve(id: number, session: SessionUser) {
    const user = await this.member(session, true);
    const post = await this.visible(id);
    if (post.userId !== user.id || post.kind !== 'question') {
      throw new ForbiddenException('Only the question author can resolve it');
    }
    await this.posts.update({ id, userId: user.id }, { resolved: true });
  }

  // Feature N5: Author soft-hides a post
  async deletePost(id: number, session: SessionUser) {
    const user = await this.member(session);
    const post = await this.visible(id);
    if (post.userId !== user.id) {
      throw new ForbiddenException('Not allowed to remove this post');
    }
    await this.posts.update({ id }, { visibility: 'hidden' });
  }

  // Feature N5: Author soft-hides a comment
  async deleteComment(postId: number, commentId: number, session: SessionUser) {
    const user = await this.member(session);
    const comment = await this.comments.findOne({
      where: { id: commentId, postId, visibility: 'visible' },
      select: ['id', 'postId', 'userId'],
    });
    if (!comment) throw new NotFoundException('Reply not found');
    if (comment.userId !== user.id) {
      throw new ForbiddenException('Not allowed to remove this reply');
    }
    await this.comments.update({ id: commentId, postId }, { visibility: 'hidden' });
  }

  // Feature N5 & F12: Report a post or comment for admin moderation
  async flag(postId: number, session: SessionUser, commentKey: number, reason: unknown) {
    const user = await this.member(session);
    await this.visible(postId);
    if (commentKey !== 0) {
      const comment = await this.comments.findOne({
        where: { id: commentKey, postId, visibility: 'visible' },
        select: ['id'],
      });
      if (!comment) throw new NotFoundException('Reply not found');
    }
    await this.flags
      .createQueryBuilder()
      .insert()
      .values({
        postId,
        commentKey,
        userId: user.id,
        reason: cleanText(reason, 5, 500),
        status: 'pending',
      })
      .orIgnore()
      .execute();
  }

  // Feature N5: Verified inspector queue of unresolved questions awaiting expert reply
  async countOpenExpertQuestions(): Promise<number> {
    return this.posts
      .createQueryBuilder('p')
      .where('p.visibility = :visibility AND p.kind = :kind AND p.resolved = :resolved', {
        visibility: 'visible',
        kind: 'question',
        resolved: false,
      })
      .andWhere((sub) => {
        const sq = sub
          .subQuery()
          .select('1')
          .from(PostComment, 'c')
          .innerJoin('c.author', 'u')
          .where('c.postId = p.id AND c.visibility = :cVis AND u.role = :expRole AND u.isVerified = :expVer')
          .getQuery();
        return `NOT EXISTS ${sq}`;
      })
      .setParameters({ cVis: 'visible', expRole: 'inspector', expVer: true })
      .getCount();
  }

  // Feature F12: Count pending content moderation flags for admin overview
  async countPendingFlags(): Promise<number> {
    return this.flags.count({ where: { status: 'pending' } });
  }

  // Feature N5: Verified inspector queue of unresolved questions awaiting expert reply
  async expertQueue(session: SessionUser, rawPage = 1, rawLimit = 10) {
    const user = await this.member(session);
    if (!isExpert(user)) {
      throw new ForbiddenException('Verified inspectors only');
    }

    const page = Math.max(1, Math.floor(Number(rawPage) || 1));
    const limit = Math.min(25, Math.max(1, Math.floor(Number(rawLimit) || 10)));
    const skip = (page - 1) * limit;

    const qb = this.posts
      .createQueryBuilder('p')
      .leftJoin('p.author', 'author')
      .leftJoin('p.product', 'product')
      .select(POST_SELECT_COLUMNS)
      .where('p.visibility = :visibility AND p.kind = :kind AND p.resolved = :resolved', {
        visibility: 'visible',
        kind: 'question',
        resolved: false,
      })
      .andWhere((sub) => {
        const sq = sub
          .subQuery()
          .select('1')
          .from(PostComment, 'c')
          .innerJoin('c.author', 'u')
          .where('c.postId = p.id AND c.visibility = :cVis AND u.role = :expRole AND u.isVerified = :expVer')
          .getQuery();
        return `NOT EXISTS ${sq}`;
      })
      .setParameters({ cVis: 'visible', expRole: 'inspector', expVer: true })
      .orderBy('p.createdAt', 'ASC')
      .addOrderBy('p.id', 'ASC')
      .skip(skip)
      .take(limit);

    const [questions, total] = await qb.getManyAndCount();
    const postIds = questions.map((q) => q.id);
    const engagementMap = await this.loadEngagementForPosts(postIds);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      posts: questions.map((q) => {
        const eng = engagementMap.get(q.id);
        return this.card(q, {
          reactionCount: eng?.reactionCount ?? 0,
          commentCount: eng?.commentCount ?? 0,
          hasExpertReply: false,
        });
      }),
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
      next: page < totalPages ? page + 1 : null,
      previous: page > 1 ? page - 1 : null,
    };
  }

  // Feature F12: Admin moderation queue for flagged community posts and comments
  async moderationQueue(
    session: SessionUser,
    rawStatus = 'pending',
    rawPage = 1,
    rawLimit = 10,
  ) {
    const user = await this.member(session);
    if (user.role !== 'admin') {
      throw new ForbiddenException('Admins only');
    }

    const selectedStatus =
      rawStatus === 'resolved' || rawStatus === 'dismissed' || rawStatus === 'all'
        ? rawStatus
        : 'pending';
    const page = Math.max(1, Math.floor(Number(rawPage) || 1));
    const limit = Math.min(25, Math.max(1, Math.floor(Number(rawLimit) || 10)));
    const skip = (page - 1) * limit;

    const whereClause =
      selectedStatus === 'all' ? {} : { status: selectedStatus as 'pending' | 'resolved' | 'dismissed' };

    const recentActions = await this.flags.manager.find(ModerationAction, {
      order: { id: 'DESC' }, take: 20,
    });
    const [flagRows, total] = await this.flags.findAndCount({
      where: whereClause,
      relations: ['review'],
      order: { createdAt: 'DESC', id: 'DESC' },
      skip,
      take: limit,
    });

    const counts = { pending: 0, resolved: 0, dismissed: 0, all: 0 };
    if (typeof this.flags.createQueryBuilder === 'function') {
      const grouped = await this.flags
        .createQueryBuilder('f')
        .select('f.status', 'status')
        .addSelect('COUNT(*)', 'cnt')
        .groupBy('f.status')
        .getRawMany();
      for (const row of grouped || []) {
        const cnt = Number(row.cnt) || 0;
        if (row.status === 'pending') counts.pending += cnt;
        else if (row.status === 'resolved') counts.resolved += cnt;
        else if (row.status === 'dismissed') counts.dismissed += cnt;
      }
      counts.all = counts.pending + counts.resolved + counts.dismissed;
    } else {
      counts.pending = selectedStatus === 'pending' ? total : 0;
      counts.all = total;
    }

    if (flagRows.length === 0) {
      return {
        recentActions,
        flags: [],
        selectedStatus,
        counts,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        hasNextPage: false,
        hasPrevPage: page > 1,
        next: null,
        previous: page > 1 ? page - 1 : null,
      };
    }

    const postIds = Array.from(new Set(flagRows.map((f) => f.postId)));
    const commentIds = Array.from(new Set(flagRows.map((f) => f.commentKey).filter((k) => k > 0)));
    const reporterIds = Array.from(new Set(flagRows.map((f) => f.userId)));

    const [postRows, commentRows, reporterRows] = await Promise.all([
      this.posts.find({
        where: { id: In(postIds) },
        relations: ['author'],
        select: {
          id: true,
          userId: true,
          title: true,
          body: true,
          visibility: true,
          kind: true,
          author: { id: true, name: true },
        },
      }),
      commentIds.length > 0
        ? this.comments.find({
            where: { id: In(commentIds) },
            relations: ['author'],
            select: {
              id: true,
              postId: true,
              userId: true,
              body: true,
              visibility: true,
              author: { id: true, name: true },
            },
          })
        : Promise.resolve([]),
      this.users.find({
        where: { id: In(reporterIds) },
        select: ['id', 'name', 'role'],
      }),
    ]);

    const postMap = new Map(postRows.map((p) => [p.id, p]));
    const commentMap = new Map(commentRows.map((c) => [c.id, c]));
    const reporterMap = new Map(reporterRows.map((u) => [u.id, u]));

    const enrichedFlags = flagRows.map((flag) => {
      const post = postMap.get(flag.postId);
      const comment = flag.commentKey > 0 ? commentMap.get(flag.commentKey) : undefined;
      const reporter = reporterMap.get(flag.userId);
      const isCommentFlag = flag.commentKey > 0;
      const targetVisibility = flag.review ? flag.review.visibility : isCommentFlag
        ? comment?.visibility || 'hidden'
        : post?.visibility || 'hidden';

      return {
        id: flag.id,
        postId: flag.postId,
        commentKey: flag.commentKey,
        isCommentFlag,
        isPending: flag.status === 'pending',
        reviewId: flag.reviewId,
        productId: flag.review?.productId,
        reason: flag.reason,
        status: flag.status,
        createdAt: formatShortDate(flag.createdAt),
        reporterName: reporter?.name || 'Community member',
        postTitle: flag.review?.title || (flag.review ? "Product review" : post?.title) || `Post #${flag.postId}`,
        targetAuthorName: isCommentFlag
          ? comment?.author?.name || 'Member'
          : post?.author?.name || 'Member',
        targetSnippet: flag.review?.comment ||
          (isCommentFlag ? comment?.body || '(Reply unavailable)' : post?.body || ''),
        targetVisibility,
        isHidden: targetVisibility === 'hidden',
      };
    });

    const totalPages = Math.max(1, Math.ceil(total / limit));
    const hasNextPage = page < totalPages;
    const hasPrevPage = page > 1;

    return {
      recentActions,
      flags: enrichedFlags,
      selectedStatus,
      counts,
      total,
      page,
      limit,
      totalPages,
      hasNextPage,
      hasPrevPage,
      next: hasNextPage ? page + 1 : null,
      previous: hasPrevPage ? page - 1 : null,
    };
  }

  // Feature F12: Admin resolves or dismisses a flagged community post/comment
  async moderateFlag(flagId: number, session: SessionUser, dto: ModerateContentDto) {
    const user = await this.member(session);
    if (user.role !== 'admin') {
      throw new ForbiddenException('Admins only');
    }

    const flag = await this.flags.findOne({ where: { id: flagId } });
    if (!flag) {
      throw new NotFoundException('Content flag not found');
    }

    if (!['hide', 'restore', 'dismiss'].includes(dto.action)) throw new BadRequestException('Invalid action');
    const target = flag.reviewId ? 'review' : flag.commentKey ? 'comment' : 'post';
    const productId = await this.flags.manager.transaction(manager =>
      decide(manager, user.id, target, flag.reviewId || flag.commentKey || flag.postId,
        dto.action, dto.note, flag));
    if (productId) this.events?.emit(DOMAIN_EVENTS.REVIEW_CHANGED, { productId });

    return {
      postId: flag.postId,
      commentKey: flag.commentKey,
      action: dto.action,
    };
  }
}
