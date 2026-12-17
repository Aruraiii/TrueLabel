import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, Repository } from 'typeorm';
import { BlogCategory } from '../models/blog-category.entity';
import { BlogPost, BlogPostStatus } from '../models/blog-post.entity';
import {
  CreateBlogCategoryDto,
  CreateBlogPostDto,
  QueryBlogPostsDto,
} from '../models/dto/blog-post.dto';
import { BlogContentEngine } from './blog-content.engine';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';

export interface BlogPostListItem {
  id: number;
  title: string;
  slug: string;
  summary: string;
  postType: 'article' | 'video';
  embedUrl: string | null;
  status: BlogPostStatus;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  authorName: string;
  categoryId: number | null;
  categoryName: string | null;
  categorySlug: string | null;
  relatedProductCount: number;
  viewCount: number;
  createdAt: Date;
}

export interface PaginatedBlogPostsResult {
  items: BlogPostListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface RelatedFoodCard {
  id: number;
  name: string;
  brand: string;
  category: string;
  qualityScore: number;
  status: string;
  barcode: string;
}

export interface BlogPostDetailView {
  post: BlogPost;
  renderedBodyHtml: string;
  relatedFoods: RelatedFoodCard[];
  category: BlogCategory | null;
}

@Injectable()
export class BlogService implements OnModuleInit, OnModuleDestroy {
  private readonly engine = new BlogContentEngine();
  private schedulerHandle: NodeJS.Timeout | null = null;

  constructor(
    @InjectRepository(BlogPost)
    private readonly postRepo: Repository<BlogPost>,
    @InjectRepository(BlogCategory)
    private readonly categoryRepo: Repository<BlogCategory>,
    @InjectRepository(FoodProduct)
    private readonly productRepo: Repository<FoodProduct>,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.schedulerHandle = setInterval(() => {
      void this.publishDueScheduledPosts().catch(() => undefined);
    }, 60_000);
    if (typeof this.schedulerHandle.unref === 'function') {
      this.schedulerHandle.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.schedulerHandle) {
      clearInterval(this.schedulerHandle);
      this.schedulerHandle = null;
    }
  }

  /**
   * Automatically promote any scheduled posts whose scheduledAt <= now.
   */
  async publishDueScheduledPosts(now: Date = new Date()): Promise<number> {
    const duePosts = await this.postRepo.find({
      where: {
        status: 'scheduled',
        scheduledAt: LessThanOrEqual(now),
      },
      select: ['id', 'scheduledAt', 'publishedAt', 'status'],
    });

    if (duePosts.length === 0) return 0;

    for (const post of duePosts) {
      await this.postRepo.update(post.id, {
        status: 'published',
        publishedAt: post.publishedAt ?? post.scheduledAt ?? now,
        scheduledAt: null,
      });
    }

    return duePosts.length;
  }

  /**
   * Public paginated list of published articles & vlogs.
   */
  async listPublishedPosts(query: QueryBlogPostsDto): Promise<PaginatedBlogPostsResult> {
    await this.publishDueScheduledPosts();
    return this.queryPosts({ ...query, status: 'published' }, false);
  }

  /**
   * Admin paginated list of all posts across draft/scheduled/published/archived.
   */
  async listAdminPosts(query: QueryBlogPostsDto): Promise<PaginatedBlogPostsResult> {
    await this.publishDueScheduledPosts();
    return this.queryPosts(query, true);
  }

  private async queryPosts(
    query: QueryBlogPostsDto,
    includeAllStatuses: boolean,
  ): Promise<PaginatedBlogPostsResult> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(50, Number(query.limit) || 9));
    const skip = (page - 1) * limit;

    const qb = this.postRepo
      .createQueryBuilder('post')
      .leftJoin('post.category', 'category')
      .select([
        'post.id',
        'post.title',
        'post.slug',
        'post.summary',
        'post.postType',
        'post.embedUrl',
        'post.status',
        'post.scheduledAt',
        'post.publishedAt',
        'post.authorName',
        'post.categoryId',
        'post.relatedProductIds',
        'post.viewCount',
        'post.createdAt',
        'post.updatedAt',
        'category.id',
        'category.name',
        'category.slug',
      ]);

    if (!includeAllStatuses) {
      qb.where('post.status = :status', { status: 'published' });
    } else if (query.status && query.status !== 'all') {
      qb.where('post.status = :status', { status: query.status });
    } else {
      qb.where('1 = 1');
    }

    if (query.postType) {
      qb.andWhere('post.postType = :postType', { postType: query.postType });
    }

    if (query.category && query.category.trim()) {
      qb.andWhere('category.slug = :categorySlug', {
        categorySlug: query.category.trim().toLowerCase(),
      });
    }

    if (query.q && query.q.trim()) {
      const search = `%${query.q.trim().toLowerCase()}%`;
      qb.andWhere('(LOWER(post.title) LIKE :search OR LOWER(post.summary) LIKE :search)', {
        search,
      });
    }

    if (!includeAllStatuses) {
      qb.orderBy('post.publishedAt', 'DESC').addOrderBy('post.createdAt', 'DESC');
    } else {
      qb.orderBy('post.updatedAt', 'DESC').addOrderBy('post.id', 'DESC');
    }

    qb.skip(skip).take(limit);

    const [rows, total] = await qb.getManyAndCount();
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      items: rows.map((row) => ({
        id: row.id,
        title: row.title,
        slug: row.slug,
        summary: row.summary,
        postType: row.postType,
        embedUrl: row.embedUrl,
        status: row.status,
        scheduledAt: row.scheduledAt,
        publishedAt: row.publishedAt,
        authorName: row.authorName,
        categoryId: row.categoryId,
        categoryName: row.category?.name ?? null,
        categorySlug: row.category?.slug ?? null,
        relatedProductCount: Array.isArray(row.relatedProductIds)
          ? row.relatedProductIds.filter(Boolean).length
          : 0,
        viewCount: row.viewCount ?? 0,
        createdAt: row.createdAt,
      })),
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    };
  }

  /**
   * Single-pass SQL GROUP BY status counts for Admin editorial tabs.
   */
  async getStatusCounts(): Promise<Record<BlogPostStatus | 'all', number>> {
    const counts: Record<BlogPostStatus | 'all', number> = {
      all: 0,
      draft: 0,
      scheduled: 0,
      published: 0,
      archived: 0,
    };

    const raw = await this.postRepo
      .createQueryBuilder('post')
      .select('post.status', 'status')
      .addSelect('COUNT(*)', 'cnt')
      .groupBy('post.status')
      .getRawMany<{ status: BlogPostStatus; cnt: string }>();

    for (const row of raw) {
      const cnt = Number(row.cnt) || 0;
      if (row.status in counts) {
        counts[row.status] = cnt;
      }
      counts.all += cnt;
    }

    return counts;
  }

  /**
   * Fetch a published post by slug (with automatic scheduled-post check, sanitized HTML body,
   * and selective related catalog food cards).
   */
  async getPublishedPostBySlug(slug: string): Promise<BlogPostDetailView> {
    await this.publishDueScheduledPosts();

    const post = await this.postRepo.findOne({
      where: { slug, status: 'published' },
      relations: ['category'],
    });

    if (!post) {
      throw new NotFoundException('Blog post not found or not yet published.');
    }

    await this.postRepo.update(post.id, { viewCount: (post.viewCount || 0) + 1 });
    post.viewCount = (post.viewCount || 0) + 1;

    const relatedFoods = await this.loadRelatedFoods(post.relatedProductIds);
    const renderedBodyHtml = this.engine.sanitizeBodyToHtml(post.body);

    return {
      post,
      renderedBodyHtml,
      relatedFoods,
      category: post.category ?? null,
    };
  }

  async getPostByIdForAdmin(id: number): Promise<BlogPost> {
    const post = await this.postRepo.findOne({
      where: { id },
      relations: ['category'],
    });
    if (!post) {
      throw new NotFoundException(`Blog post #${id} not found.`);
    }
    return post;
  }

  async createPost(
    dto: CreateBlogPostDto,
    author: { id: number; name: string },
  ): Promise<BlogPost> {
    const postType = dto.postType || 'article';
    let embedUrl: string | null = null;
    let rawVideoUrl: string | null = null;

    if (postType === 'video') {
      const videoCheck = this.engine.validateAndNormalizeVideoUrl(dto.rawVideoUrl || '');
      if (!videoCheck.valid) {
        throw new BadRequestException(videoCheck.error);
      }
      embedUrl = videoCheck.embedUrl!;
      rawVideoUrl = (dto.rawVideoUrl || '').trim();
    }

    const targetStatus: BlogPostStatus = dto.status || 'draft';
    const transition = this.engine.resolveStatusTransition(
      'draft',
      targetStatus,
      dto.scheduledAt,
      null,
    );
    if (!transition.valid) {
      throw new BadRequestException(transition.error);
    }

    const slug = await this.buildUniqueSlug(dto.title);
    const cleanRelatedIds = this.normalizeRelatedProductIds(dto.relatedProductIds);

    const post = this.postRepo.create({
      title: dto.title.trim(),
      slug,
      summary: dto.summary.trim(),
      body: dto.body.trim(),
      postType,
      rawVideoUrl,
      embedUrl,
      status: transition.effectiveStatus,
      scheduledAt: transition.scheduledAt,
      publishedAt: transition.publishedAt,
      authorId: author.id,
      authorName: author.name || 'TrueLabel Editorial',
      categoryId: dto.categoryId ?? null,
      relatedProductIds: cleanRelatedIds,
    });

    return this.postRepo.save(post);
  }

  async updatePost(id: number, dto: CreateBlogPostDto): Promise<BlogPost> {
    const existing = await this.getPostByIdForAdmin(id);

    const postType = dto.postType || existing.postType || 'article';
    let embedUrl: string | null = null;
    let rawVideoUrl: string | null = null;

    if (postType === 'video') {
      const videoCheck = this.engine.validateAndNormalizeVideoUrl(dto.rawVideoUrl || '');
      if (!videoCheck.valid) {
        throw new BadRequestException(videoCheck.error);
      }
      embedUrl = videoCheck.embedUrl!;
      rawVideoUrl = (dto.rawVideoUrl || '').trim();
    }

    const targetStatus: BlogPostStatus = dto.status || existing.status;
    const transition = this.engine.resolveStatusTransition(
      existing.status,
      targetStatus,
      dto.scheduledAt ?? existing.scheduledAt,
      existing.publishedAt,
    );
    if (!transition.valid) {
      throw new BadRequestException(transition.error);
    }

    existing.title = dto.title.trim();
    existing.summary = dto.summary.trim();
    existing.body = dto.body.trim();
    existing.postType = postType;
    existing.rawVideoUrl = rawVideoUrl;
    existing.embedUrl = embedUrl;
    existing.status = transition.effectiveStatus;
    existing.scheduledAt = transition.scheduledAt;
    existing.publishedAt = transition.publishedAt;
    existing.categoryId = dto.categoryId ?? null;
    existing.relatedProductIds = this.normalizeRelatedProductIds(dto.relatedProductIds);

    return this.postRepo.save(existing);
  }

  async transitionStatus(
    id: number,
    targetStatus: BlogPostStatus,
    scheduledAt?: string,
  ): Promise<BlogPost> {
    const existing = await this.getPostByIdForAdmin(id);
    const transition = this.engine.resolveStatusTransition(
      existing.status,
      targetStatus,
      scheduledAt,
      existing.publishedAt,
    );
    if (!transition.valid) {
      throw new BadRequestException(transition.error);
    }

    existing.status = transition.effectiveStatus;
    existing.scheduledAt = transition.scheduledAt;
    existing.publishedAt = transition.publishedAt;

    return this.postRepo.save(existing);
  }

  async listCategories(): Promise<BlogCategory[]> {
    return this.categoryRepo.find({
      order: { name: 'ASC' },
    });
  }

  async createCategory(dto: CreateBlogCategoryDto): Promise<BlogCategory> {
    const name = dto.name.trim();
    const slug = this.engine.generateSlug(name);

    const dup = await this.categoryRepo.findOne({
      where: [{ slug }, { name }],
      select: ['id'],
    });
    if (dup) {
      throw new ConflictException(`Blog category "${name}" already exists.`);
    }

    const category = this.categoryRepo.create({
      name,
      slug,
      description: dto.description?.trim() || null,
    });
    return this.categoryRepo.save(category);
  }

  async listSelectableCatalogProducts(limit = 50): Promise<RelatedFoodCard[]> {
    const rows = await this.productRepo.find({
      where: { status: 'active' },
      select: ['id', 'name', 'brand', 'category', 'qualityScore', 'status', 'barcode'],
      order: { name: 'ASC' },
      take: limit,
    });
    return rows.map((p) => ({
      id: p.id,
      name: p.name,
      brand: p.brand,
      category: p.category,
      qualityScore: Math.round(Number(p.qualityScore) || 0),
      status: p.status,
      barcode: p.barcode,
    }));
  }

  private async loadRelatedFoods(
    relatedIds: string[] | null | undefined,
  ): Promise<RelatedFoodCard[]> {
    const ids = (relatedIds || [])
      .map((v) => Number(v))
      .filter((n) => Number.isInteger(n) && n > 0);
    if (ids.length === 0) return [];

    const products = await this.productRepo.find({
      where: { id: In(ids) },
      select: ['id', 'name', 'brand', 'category', 'qualityScore', 'status', 'barcode'],
    });

    return products.map((p) => ({
      id: p.id,
      name: p.name,
      brand: p.brand,
      category: p.category,
      qualityScore: Math.round(Number(p.qualityScore) || 0),
      status: p.status,
      barcode: p.barcode,
    }));
  }

  private async buildUniqueSlug(title: string): Promise<string> {
    const base = this.engine.generateSlug(title);
    const existing = await this.postRepo.findOne({
      where: { slug: base },
      select: ['id'],
    });
    if (!existing) return base;
    return `${base}-${Date.now().toString(36)}`;
  }

  private normalizeRelatedProductIds(ids?: string[]): string[] {
    if (!ids || ids.length === 0) return [];
    const unique = new Set<string>();
    for (const raw of ids) {
      const n = Number(raw);
      if (Number.isInteger(n) && n > 0) {
        unique.add(String(n));
      }
    }
    return Array.from(unique);
  }
}
