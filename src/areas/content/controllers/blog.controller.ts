import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Body,
  Req,
  Res,
  Render,
  UseGuards,
  UsePipes,
  ValidationPipe,
  ParseIntPipe,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { BlogService } from '../services/blog.service';
import {
  CreateBlogCategoryDto,
  CreateBlogPostDto,
  QueryBlogPostsDto,
  TransitionBlogStatusDto,
} from '../models/dto/blog-post.dto';
import { AuthenticatedGuard } from '../../../common/guards/authenticated.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';

@Controller('blog')
export class BlogController {
  constructor(private readonly blogService: BlogService) {}

  /**
   * Public: Paginated Health & Food Blog/Vlog index
   */
  @Get()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @Render('areas/content/views/index')
  async index(@Query() query: QueryBlogPostsDto, @Req() req: Request) {
    const [posts, categories] = await Promise.all([
      this.blogService.listPublishedPosts(query),
      this.blogService.listCategories(),
    ]);

    const startItem = posts.total === 0 ? 0 : (posts.page - 1) * posts.limit + 1;
    const endItem = Math.min(posts.total, posts.page * posts.limit);

    return {
      title: 'Health & Food Blog — TrueLabel',
      activeNav: 'blog',
      posts: posts.items,
      categories,
      filters: {
        q: query.q || '',
        category: query.category || '',
        postType: query.postType || '',
      },
      pagination: {
        ...posts,
        startItem,
        endItem,
        prevPage: posts.page - 1,
        nextPage: posts.page + 1,
      },
      user: req.session?.user || null,
    };
  }

  /**
   * Public: Read article or watch embedded YouTube/Vimeo vlog with related catalog foods
   */
  @Get('post/:slug')
  @Render('areas/content/views/article')
  async detail(@Param('slug') slug: string, @Req() req: Request) {
    const detail = await this.blogService.getPublishedPostBySlug(slug);
    return {
      title: `${detail.post.title} — TrueLabel Blog`,
      activeNav: 'blog',
      post: detail.post,
      renderedBodyHtml: detail.renderedBodyHtml,
      relatedFoods: detail.relatedFoods,
      category: detail.category,
      user: req.session?.user || null,
    };
  }

  /**
   * Admin: Editorial queue (draft, scheduled, published, archived)
   */
  @Get('admin')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('admin')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @Render('areas/content/views/admin')
  async adminQueue(@Query() query: QueryBlogPostsDto, @Req() req: Request) {
    const [posts, statusCounts, categories] = await Promise.all([
      this.blogService.listAdminPosts(query),
      this.blogService.getStatusCounts(),
      this.blogService.listCategories(),
    ]);

    const startItem = posts.total === 0 ? 0 : (posts.page - 1) * posts.limit + 1;
    const endItem = Math.min(posts.total, posts.page * posts.limit);

    return {
      title: 'Blog & Vlog Editorial — TrueLabel Admin',
      activeNav: 'blog',
      posts: posts.items,
      statusCounts,
      categories,
      currentStatus: query.status || 'all',
      filters: { q: query.q || '', status: query.status || 'all' },
      pagination: {
        ...posts,
        startItem,
        endItem,
        prevPage: posts.page - 1,
        nextPage: posts.page + 1,
      },
      success: req.query?.success ? String(req.query.success) : null,
      error: req.query?.error ? String(req.query.error) : null,
      user: req.session?.user || null,
    };
  }

  /**
   * Admin: New blog/vlog form
   */
  @Get('admin/new')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('admin')
  @Render('areas/content/views/form')
  async newPostForm(@Req() req: Request) {
    const [categories, catalogProducts] = await Promise.all([
      this.blogService.listCategories(),
      this.blogService.listSelectableCatalogProducts(50),
    ]);

    return {
      title: 'New Blog or Vlog Post — TrueLabel Admin',
      activeNav: 'blog',
      isEdit: false,
      categories,
      catalogProducts,
      formData: { postType: 'article', status: 'draft', relatedProductIds: [] },
      user: req.session?.user || null,
    };
  }

  /**
   * Admin: Create blog/vlog post
   */
  @Post('admin/new')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('admin')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async createPost(
    @Body() dto: CreateBlogPostDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.blogService.createPost(dto, req.session.user);
    return res.redirect('/blog/admin?success=Post+saved+successfully');
  }

  /**
   * Admin: Edit blog/vlog form
   */
  @Get('admin/:id/edit')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('admin')
  @Render('areas/content/views/form')
  async editPostForm(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    const [post, categories, catalogProducts] = await Promise.all([
      this.blogService.getPostByIdForAdmin(id),
      this.blogService.listCategories(),
      this.blogService.listSelectableCatalogProducts(50),
    ]);

    const scheduledAtInput = post.scheduledAt
      ? new Date(post.scheduledAt).toISOString().slice(0, 16)
      : '';

    return {
      title: `Edit: ${post.title} — TrueLabel Admin`,
      activeNav: 'blog',
      isEdit: true,
      post,
      categories,
      catalogProducts,
      scheduledAtInput,
      formData: post,
      user: req.session?.user || null,
    };
  }

  /**
   * Admin: Update blog/vlog post
   */
  @Post('admin/:id/edit')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('admin')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async updatePost(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateBlogPostDto,
    @Res() res: Response,
  ) {
    await this.blogService.updatePost(id, dto);
    return res.redirect('/blog/admin?success=Post+updated+successfully');
  }

  /**
   * Admin: Transition post lifecycle status (draft / scheduled / published / archived)
   */
  @Post('admin/:id/status')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('admin')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async transitionStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: TransitionBlogStatusDto,
    @Res() res: Response,
  ) {
    await this.blogService.transitionStatus(id, dto.status, dto.scheduledAt);
    return res.redirect('/blog/admin?success=Post+status+updated');
  }

  /**
   * Admin: Create a new blog category
   */
  @Post('admin/categories')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('admin')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async createCategory(@Body() dto: CreateBlogCategoryDto, @Res() res: Response) {
    await this.blogService.createCategory(dto);
    return res.redirect('/blog/admin?success=Category+created');
  }
}
