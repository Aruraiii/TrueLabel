import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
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
      if (row.kind === 'experience') experiences = Number(row.cnt) || 0;
      if (row.kind === 'question') questions = Number(row.cnt) || 0;
    }
    return { all: experiences + questions, experiences, questions };
  }

  // Feature N5: Paginated, searchable & sortable Reddit-style community feed
  async feed(filterOrOptions: string | FeedQueryOptions, rawPage = 1) {
    const opts: FeedQueryOptions =
      typeof filterOrOptions === 'string'
        ? { type: filterOrOptions, page: rawPage, limit: 12 }
        : filterOrOptions || {};

    const filter =
      opts.type === 'questions' || opts.type === 'experiences' ? opts.type : 'all';
    const sort =
      opts.sort === 'top' || opts.sort === 'unanswered' ? opts.sort : 'recent';
    const page = Math.max(1, Math.min(10000, Math.floor(Number(opts.page) || 1)));
    const limit = Math.max(1, Math.min(50, Math.floor(Number(opts.limit) || 12)));
    const offset = (page - 1) * limit;
    const query = typeof opts.q === 'string' ? opts.q.trim() : '';
    const tag = typeof opts.tag === 'string' ? opts.tag.trim().replace(/^#/, '') : '';
    const productId =
      opts.productId && Number.isSafeInteger(opts.productId) && opts.productId > 0
        ? opts.productId
        : null;

    const applyFeedFilters = (qb: any) => {
      qb.where('p.visibility = :visibility', { visibility: 'visible' });
      if (filter === 'questions') {
        qb.andWhere('p.kind = :kind', { kind: 'question' });
      } else if (filter === 'experiences') {
        qb.andWhere('p.kind = :kind', { kind: 'experience' });
      }
      if (sort === 'unanswered') {
        qb.andWhere('p.kind = :uqKind AND p.resolved = :uqResolved', {
          uqKind: 'question',
          uqResolved: false,
        }).andWhere(
          (q: any) =>
            'NOT EXISTS ' +
            q
              .subQuery()
              .select('1')
              .from(PostComment, 'uc')
              .innerJoin('uc.author', 'uu')
              .where(
                'uc.postId = p.id AND uc.visibility = :visibility AND uu.role = :expertRole AND uu.isVerified = :verified',
              )
              .getQuery(),
        );
        qb.setParameters({ expertRole: 'inspector', verified: true });
      }
      if (productId) {
        qb.andWhere('p.productId = :productId', { productId });
      }
      if (query) {
        qb.andWhere(
          '(LOWER(p.title) LIKE :search OR LOWER(p.body) LIKE :search OR LOWER(p.tags) LIKE :search)',
          { search: `%${query.toLowerCase()}%` },
        );
      }
      if (tag) {
        qb.andWhere('LOWER(p.tags) LIKE :tagSearch', {
          tagSearch: `%${tag.toLowerCase()}%`,
        });
      }
      return qb;
    };

    let rows: CommunityPost[] = [];
    let total = 0;

    if (typeof this.posts.createQueryBuilder === 'function') {
      if (sort === 'top') {
        const countQb = applyFeedFilters(this.posts.createQueryBuilder('p'));
        const idQb = applyFeedFilters(this.posts.createQueryBuilder('p'))
          .leftJoin(PostReaction, 'r_sort', 'r_sort.postId = p.id')
          .select('p.id', 'id')
          .addSelect('COUNT(r_sort.id)', 'cnt')
          .addSelect('MAX(p.createdAt)', 'latest')
          .groupBy('p.id')
          .orderBy('cnt', 'DESC')
          .addOrderBy('latest', 'DESC')
          .offset(offset)
          .limit(limit);

        const [rawIds, counted] = await Promise.all([idQb.getRawMany(), countQb.getCount()]);
        total = counted;
        const pageIds = (rawIds || []).map((r: any) => Number(r.id)).filter(Boolean);

        if (pageIds.length > 0) {
          const fetched = await this.posts
            .createQueryBuilder('p')
            .leftJoin('p.author', 'author')
            .leftJoin('p.product', 'product')
            .select(POST_SELECT_COLUMNS)
            .where('p.id IN (:...pageIds)', { pageIds })
            .getMany();
          const byId = new Map(fetched.map((p) => [p.id, p]));
          rows = pageIds.map((pid) => byId.get(pid)).filter((p): p is CommunityPost => !!p);
        }
      } else {
        const qb = applyFeedFilters(this.posts.createQueryBuilder('p'))
          .leftJoin('p.author', 'author')
          .leftJoin('p.product', 'product')
          .select(POST_SELECT_COLUMNS);

        [rows, total] = await qb
          .orderBy('p.createdAt', 'DESC')
          .addOrderBy('p.id', 'DESC')
          .skip(offset)
          .take(limit)
          .getManyAndCount();
      }
    } else {
      const where =
        filter === 'questions'
          ? { visibility: 'visible' as const, kind: 'question' as const }
          : filter === 'experiences'
            ? { visibility: 'visible' as const, kind: 'experience' as const }
            : { visibility: 'visible' as const };
      [rows, total] = await this.posts.findAndCount({
        where,
        relations: ['author', 'product'],
        order: { createdAt: 'DESC', id: 'DESC' },
        skip: offset,
        take: limit,
      });
    }

    const postIds = rows.map((r) => r.id);
    const [engagementMap, counts, filteredProduct, userReactions] = await Promise.all([
      this.loadEngagementForPosts(postIds),
      this.loadKindCounts(),
      productId
        ? this.products.findOne({
            where: { id: productId },
            select: ['id', 'name', 'brand'],
          })
        : Promise.resolve(null),
      opts.userId && postIds.length > 0 && typeof this.reactions.find === 'function'
        ? this.reactions.find({
            where: { userId: opts.userId, postId: In(postIds) },
            select: ['postId'],
          })
        : Promise.resolve([]),
    ]);

    const likedSet = new Set((userReactions || []).map((r: any) => r.postId));

    const tagCounts = new Map<string, number>();
    for (const p of rows) {
      for (const t of (p.tags || '').split(', ').filter(Boolean)) {
        tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
      }
    }
    const topTags = Array.from(tagCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 8)
      .map(([name, count]) => ({ name, count }));

    const totalPages = Math.max(1, Math.ceil(total / limit));
    const hasNextPage = page < totalPages;
    const hasPrevPage = page > 1;

    return {
      posts: rows.map((p) => {
        const eng = engagementMap.get(p.id) || {
          reactionCount: 0,
          commentCount: 0,
          hasExpertReply: false,
        };
        return this.card(p, { ...eng, likedByMe: likedSet.has(p.id) });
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
        !!session && (session.id === c.userId || session.role === 'admin'),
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
        !!session && (session.id === post.userId || session.role === 'admin'),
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

  // Feature N5: Toggle idempotent post like for consumers
  async react(id: number, session: SessionUser, action: unknown) {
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
  }

  // Feature N5: Question author marks question resolved
  async resolve(id: number, session: SessionUser) {
    const user = await this.member(session, true);
    const post = await this.visible(id);
    if (post.userId !== user.id || post.kind !== 'question') {
      throw new ForbiddenException('Only the question author can resolve it');
    }
    await this.posts.update(
      { id, userId: user.id, kind: 'question', visibility: 'visible' },
      { resolved: true },
    );
  }

  // Feature N5: Author or admin hides their own post
  async deletePost(id: number, session: SessionUser) {
    const user = await this.member(session);
    const post = await this.visible(id);
    if (post.userId !== user.id && user.role !== 'admin') {
      throw new ForbiddenException('Only the post author or an administrator can remove this post');
    }
    await this.posts.update({ id }, { visibility: 'hidden' });
  }

  // Feature N5: Author or admin hides their own comment
  async deleteComment(postId: number, commentId: number, session: SessionUser) {
    const user = await this.member(session);
    await this.visible(postId);
    const comment = await this.comments.findOne({
      where: { id: commentId, postId, visibility: 'visible' },
      select: ['id', 'postId', 'userId', 'visibility'],
    });
    if (!comment) throw new NotFoundException('Reply not found');
    if (comment.userId !== user.id && user.role !== 'admin') {
      throw new ForbiddenException('Only the reply author or an administrator can remove this reply');
    }
    await this.comments.update({ id: commentId, postId }, { visibility: 'hidden' });
  }

  // Feature N5: Paginated unanswered questions queue for verified inspectors
  async expertQueue(session: SessionUser, rawPage = 1, rawLimit = 10) {
    if (!isExpert(await this.member(session))) {
      throw new ForbiddenException('Verified inspectors only');
    }
    const page = Math.max(1, Math.min(10000, Math.floor(Number(rawPage) || 1)));
    const limit = Math.max(1, Math.min(50, Math.floor(Number(rawLimit) || 10)));
    const offset = (page - 1) * limit;

    const [rows, total] = await this.posts
      .createQueryBuilder('p')
      .leftJoin('p.author', 'author')
      .leftJoin('p.product', 'product')
      .select(POST_SELECT_COLUMNS)
      .where('p.kind = :kind AND p.visibility = :visibility AND p.resolved = :resolved', {
        kind: 'question',
        visibility: 'visible',
        resolved: false,
      })
      .andWhere(
        (q) =>
          'NOT EXISTS ' +
          q
            .subQuery()
            .select('1')
            .from(PostComment, 'c')
            .innerJoin('c.author', 'u')
            .where(
              'c.postId = p.id AND c.visibility = :visibility AND u.role = :expertRole AND u.isVerified = :verified',
            )
            .getQuery(),
      )
      .setParameters({ expertRole: 'inspector', verified: true })
      .orderBy('p.createdAt', 'ASC')
      .addOrderBy('p.id', 'ASC')
      .skip(offset)
      .take(limit)
      .getManyAndCount();

    const engagementMap = await this.loadEngagementForPosts(rows.map((r) => r.id));
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      posts: rows.map((p) => this.card(p, engagementMap.get(p.id))),
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    };
  }

  // Feature N5 -> F12: Flag post or comment for admin moderation
  async flag(id: number, session: SessionUser, commentKey: number, reason: unknown) {
    const user = await this.member(session);
    await this.visible(id);
    if (!Number.isSafeInteger(commentKey) || commentKey < 0) {
      throw new BadRequestException('Invalid comment');
    }
    if (
      commentKey &&
      !(await this.comments.findOne({
        where: { id: commentKey, postId: id, visibility: 'visible' },
        select: ['id'],
      }))
    ) {
      throw new NotFoundException('Comment not found');
    }
    await this.flags
      .createQueryBuilder()
      .insert()
      .values({
        postId: id,
        commentKey,
        userId: user.id,
        reason: cleanText(reason, 5, 500),
        status: 'pending',
      })
      .orIgnore()
      .execute();
  }

  // Feature F12 & N5: Paginated admin moderation queue with hydrated target excerpts
  async moderationQueue(
    session: SessionUser,
    rawStatus = 'pending',
    rawPage = 1,
    rawLimit = 10,
  ) {
    if ((await this.member(session)).role !== 'admin') {
      throw new ForbiddenException('Admins only');
    }
    const status =
      rawStatus === 'resolved' || rawStatus === 'dismissed' || rawStatus === 'all'
        ? rawStatus
        : 'pending';
    const page = Math.max(1, Math.min(10000, Math.floor(Number(rawPage) || 1)));
    const limit = Math.max(1, Math.min(50, Math.floor(Number(rawLimit) || 10)));
    const offset = (page - 1) * limit;

    const where = status === 'all' ? {} : { status };
    const [rows, total] = await this.flags.findAndCount({
      where,
      order: { createdAt: 'ASC', id: 'ASC' },
      skip: offset,
      take: limit,
    });

    const postIds = Array.from(new Set(rows.map((f) => f.postId)));
    const commentIds = Array.from(
      new Set(rows.filter((f) => f.commentKey > 0).map((f) => f.commentKey)),
    );
    const reporterIds = Array.from(new Set(rows.map((f) => f.userId)));

    const [postRows, commentRows, reporterRows, statusRaw] = await Promise.all([
      postIds.length
        ? this.posts.find({
            where: { id: In(postIds) },
            select: ['id', 'title', 'body', 'kind', 'visibility'],
          })
        : Promise.resolve([]),
      commentIds.length
        ? this.comments.find({
            where: { id: In(commentIds) },
            select: ['id', 'postId', 'body', 'visibility'],
          })
        : Promise.resolve([]),
      reporterIds.length
        ? this.users.find({
            where: { id: In(reporterIds) },
            select: ['id', 'name', 'role'],
          })
        : Promise.resolve([]),
      typeof this.flags.createQueryBuilder === 'function'
        ? this.flags
            .createQueryBuilder('f')
            .select('f.status', 'status')
            .addSelect('COUNT(*)', 'cnt')
            .groupBy('f.status')
            .getRawMany()
        : Promise.resolve([]),
    ]);

    const postMap = new Map(postRows.map((p) => [p.id, p]));
    const commentMap = new Map(commentRows.map((c) => [c.id, c]));
    const reporterMap = new Map(reporterRows.map((u) => [u.id, u]));

    const counts = { pending: 0, resolved: 0, dismissed: 0, all: 0 };
    for (const row of statusRaw || []) {
      const cnt = Number(row.cnt) || 0;
      if (row.status === 'pending') counts.pending = cnt;
      if (row.status === 'resolved') counts.resolved = cnt;
      if (row.status === 'dismissed') counts.dismissed = cnt;
      counts.all += cnt;
    }

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      flags: rows.map((f) => {
        const post = postMap.get(f.postId);
        const comment = f.commentKey > 0 ? commentMap.get(f.commentKey) : undefined;
        const reporter = reporterMap.get(f.userId);
        const isComment = f.commentKey > 0;
        const targetVisibility = isComment
          ? comment?.visibility || 'hidden'
          : post?.visibility || 'hidden';

        return {
          id: f.id,
          postId: f.postId,
          commentKey: f.commentKey,
          isComment,
          reason: f.reason,
          status: f.status,
          createdAt: formatShortDate(f.createdAt),
          reporterName: reporter?.name || `Member #${f.userId}`,
          postTitle: post?.title || `Post #${f.postId}`,
          targetExcerpt: isComment
            ? buildExcerpt(comment?.body || 'Reply unavailable', 180)
            : buildExcerpt(post?.body || 'Post unavailable', 180),
          targetVisibility,
          isHidden: targetVisibility === 'hidden',
          isPending: f.status === 'pending',
        };
      }),
      selectedStatus: status,
      counts,
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    };
  }

  // Feature F12 & N5: Hide/restore flagged post or comment, or dismiss flag
  async moderateFlag(flagId: number, session: SessionUser, dto: ModerateContentDto) {
    if ((await this.member(session)).role !== 'admin') {
      throw new ForbiddenException('Admins only');
    }
    const flag = await this.flags.findOne({ where: { id: flagId } });
    if (!flag) throw new NotFoundException('Flag not found');

    if (dto.action === 'dismiss') {
      await this.flags.update({ id: flag.id }, { status: 'dismissed' });
      return { postId: flag.postId, commentKey: flag.commentKey, action: 'dismiss' };
    }

    const nextVisibility = dto.action === 'hide' ? 'hidden' : 'visible';
    if (flag.commentKey > 0) {
      await this.comments.update(
        { id: flag.commentKey, postId: flag.postId },
        { visibility: nextVisibility },
      );
    } else {
      await this.posts.update({ id: flag.postId }, { visibility: nextVisibility });
    }

    await this.flags.update(
      { postId: flag.postId, commentKey: flag.commentKey },
      { status: 'resolved' },
    );

    return {
      postId: flag.postId,
      commentKey: flag.commentKey,
      action: dto.action,
      visibility: nextVisibility,
    };
  }
}
