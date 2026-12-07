import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Render,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request, Response } from 'express';
import { AuthenticatedGuard } from '../../../common/guards/authenticated.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CommunityService } from '../services/community.service';
import { EvidenceUpload } from '../services/report-evidence.service';
import {
  CreateCommentDto,
  CreatePostDto,
  FlagContentDto,
  ModerateContentDto,
  ReactPostDto,
} from '../models/dto/community-post.dto';

const DTO_PIPE = new ValidationPipe({ transform: true, whitelist: true });

// Feature N5 & F12: Thin MVC Controller for Community Portal, Expert Q&A, and Flag Moderation
@Controller('community')
export class CommunityController {
  constructor(private readonly community: CommunityService) {}

  @Get('feed')
  @Render('areas/community/views/feed')
  async feed(
    @Req() req: Request,
    @Query('type') type?: string,
    @Query('sort') sort?: string,
    @Query('q') q?: string,
    @Query('tag') tag?: string,
    @Query('productId') rawProductId?: string,
    @Query('page') rawPage?: string,
    @Query('limit') rawLimit?: string,
    @Query('success') success?: string,
    @Query('error') error?: string,
  ) {
    const productId = rawProductId ? Math.floor(Number(rawProductId)) || null : null;
    const data = await this.community.feed({
      type,
      sort,
      q,
      tag,
      productId,
      userId: req.session?.user?.id || null,
      page: Number(rawPage) || 1,
      limit: Number(rawLimit) || 12,
    });
    const baseParams: string[] = [];
    if (data.selectedProduct) baseParams.push(`productId=${data.selectedProduct.id}`);
    if (data.sort && data.sort !== 'recent') {
      baseParams.push(`sort=${encodeURIComponent(data.sort)}`);
    }
    const baseUrl = baseParams.length
      ? `/community/feed?${baseParams.join('&')}&`
      : '/community/feed?';

    const currentFeedParams = new URLSearchParams();
    if (data.filter && data.filter !== 'all') currentFeedParams.set('type', data.filter);
    if (data.sort && data.sort !== 'recent') currentFeedParams.set('sort', data.sort);
    if (data.query) currentFeedParams.set('q', data.query);
    if (data.selectedTag) currentFeedParams.set('tag', data.selectedTag);
    if (data.selectedProduct) currentFeedParams.set('productId', String(data.selectedProduct.id));
    if (data.page > 1) currentFeedParams.set('page', String(data.page));
    const currentFeedUrl = currentFeedParams.toString()
      ? `/community/feed?${currentFeedParams.toString()}`
      : '/community/feed';

    return {
      title: 'Community Discussions — TrueLabel',
      activeNav: 'community',
      user: req.session?.user,
      ...data,
      currentFilter: { type: data.filter },
      baseUrl,
      currentFeedUrl,
      itemName: 'discussions',
      success: success || null,
      error: error || null,
    };
  }

  @Get('products/search')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer')
  async searchProducts(@Query('q') q?: string, @Query('limit') rawLimit?: string) {
    const limit = Math.min(20, Math.max(1, Math.floor(Number(rawLimit) || 10)));
    return { items: await this.community.searchFormProducts(q, limit) };
  }

  @Get('posts/new')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer')
  @Render('areas/community/views/post-form')
  async form(@Req() req: Request, @Query('productId') rawProductId?: string) {
    const preselectedProductId = rawProductId ? String(Math.floor(Number(rawProductId)) || '') : '';
    const selectedProduct = await this.community.findFormProductById(preselectedProductId);
    return {
      title: 'New Community Post — TrueLabel',
      activeNav: 'community',
      user: req.session.user,
      selectedProduct,
      formData: { kind: 'experience', productId: selectedProduct ? String(selectedProduct.id) : '' },
    };
  }

  @Post('posts')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 3 * 1024 * 1024, fields: 8 } }))
  @UsePipes(DTO_PIPE)
  async create(
    @Req() req: Request,
    @Res() res: Response,
    @Body() dto: CreatePostDto,
    @UploadedFile() photo?: EvidenceUpload,
  ) {
    try {
      const post = await this.community.create(req.session.user, dto as unknown as Record<string, unknown>, photo);
      return res.redirect(`/community/posts/${post.id}?created=1`);
    } catch (err: any) {
      if (err instanceof BadRequestException) {
        const selectedProduct = await this.community.findFormProductById(dto.productId);
        return res.status(400).render('areas/community/views/post-form', {
          title: 'New Community Post — TrueLabel',
          activeNav: 'community',
          user: req.session.user,
          selectedProduct,
          formData: dto,
          error: err.message || 'Please check the fields and try again.',
        });
      }
      throw err;
    }
  }

  @Get('posts/:id')
  @Render('areas/community/views/post-detail')
  async detail(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Query('created') created?: string,
    @Query('reported') reported?: string,
    @Query('commented') commented?: string,
    @Query('resolved') resolved?: string,
    @Query('sort') sort?: string,
    @Query('success') success?: string,
    @Query('error') error?: string,
  ) {
    const data = await this.community.detail(id, req.session?.user, sort || 'experts');
    const derivedSuccess =
      success ||
      (created === '1'
        ? 'Your post is now published in the community feed.'
        : reported === '1'
          ? 'Report submitted. Moderators will review this content.'
          : commented === '1'
            ? 'Your reply has been posted.'
            : resolved === '1'
              ? 'Question marked as resolved.'
              : null);

    return {
      title: `${data.post.title} — Community — TrueLabel`,
      activeNav: 'community',
      user: req.session?.user,
      ...data,
      success: derivedSuccess,
      error: error || null,
    };
  }

  @Get('posts/:id/photo')
  async photo(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const photo = await this.community.photo(id);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.type(photo.mime).send(photo.buffer);
  }

  @Post('posts/:id/comments')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer', 'inspector')
  @UsePipes(DTO_PIPE)
  async comment(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
    @Body() dto: CreateCommentDto,
  ) {
    try {
      await this.community.addComment(id, req.session.user, dto.body, dto.parentCommentId);
      return res.redirect(`/community/posts/${id}?commented=1`);
    } catch (err: any) {
      if (err instanceof BadRequestException) {
        return res.redirect(`/community/posts/${id}?error=${encodeURIComponent(err.message)}`);
      }
      throw err;
    }
  }

  @Post('posts/:id/reaction')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer')
  @UsePipes(DTO_PIPE)
  async react(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
    @Body() dto: ReactPostDto,
  ) {
    await this.community.react(id, req.session.user, dto.action);
    const safeReturn =
      dto.returnTo &&
      dto.returnTo.startsWith('/community/') &&
      !dto.returnTo.startsWith('//') &&
      !/[\r\n]/.test(dto.returnTo)
        ? dto.returnTo
        : `/community/posts/${id}`;
    return res.redirect(safeReturn);
  }

  @Post('posts/:id/resolve')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer')
  async resolve(@Param('id', ParseIntPipe) id: number, @Req() req: Request, @Res() res: Response) {
    await this.community.resolve(id, req.session.user);
    return res.redirect(`/community/posts/${id}?resolved=1`);
  }

  @Post('posts/:id/delete')
  @UseGuards(AuthenticatedGuard)
  async deletePost(@Param('id', ParseIntPipe) id: number, @Req() req: Request, @Res() res: Response) {
    await this.community.deletePost(id, req.session.user);
    return res.redirect(
      `/community/feed?success=${encodeURIComponent('The post has been removed from public view.')}`,
    );
  }

  @Post('posts/:id/comments/:commentId/delete')
  @UseGuards(AuthenticatedGuard)
  async deleteComment(
    @Param('id', ParseIntPipe) id: number,
    @Param('commentId', ParseIntPipe) commentId: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.community.deleteComment(id, commentId, req.session.user);
    return res.redirect(
      `/community/posts/${id}?success=${encodeURIComponent('The reply has been removed.')}`,
    );
  }

  @Post('posts/:id/flag')
  @UseGuards(AuthenticatedGuard)
  @UsePipes(DTO_PIPE)
  async flag(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
    @Body() dto: FlagContentDto,
  ) {
    try {
      await this.community.flag(id, req.session.user, dto.commentKey ?? 0, dto.reason);
      return res.redirect(`/community/posts/${id}?reported=1`);
    } catch (err: any) {
      if (err instanceof BadRequestException) {
        return res.redirect(`/community/posts/${id}?error=${encodeURIComponent(err.message)}`);
      }
      throw err;
    }
  }

  @Get('expert-queue')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('inspector')
  @Render('areas/community/views/expert-queue')
  async expertQueue(
    @Req() req: Request,
    @Query('page') rawPage?: string,
    @Query('limit') rawLimit?: string,
  ) {
    const data = await this.community.expertQueue(
      req.session.user,
      Number(rawPage) || 1,
      Number(rawLimit) || 10,
    );
    return {
      title: 'Expert Question Queue — TrueLabel',
      activeNav: 'community',
      user: req.session.user,
      ...data,
      baseUrl: '/community/expert-queue?',
      itemName: 'questions',
    };
  }

  @Get('content-flags')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('admin')
  @Render('areas/community/views/content-flags')
  async flags(
    @Req() req: Request,
    @Query('status') status?: string,
    @Query('page') rawPage?: string,
    @Query('limit') rawLimit?: string,
    @Query('success') success?: string,
    @Query('error') error?: string,
  ) {
    const data = await this.community.moderationQueue(
      req.session.user,
      status || 'pending',
      Number(rawPage) || 1,
      Number(rawLimit) || 10,
    );
    return {
      title: 'Community Content Moderation — TrueLabel',
      activeNav: 'community',
      user: req.session.user,
      ...data,
      baseUrl: `/community/content-flags?status=${encodeURIComponent(data.selectedStatus)}&`,
      itemName: 'flags',
      success: success || null,
      error: error || null,
    };
  }

  @Post('content-flags/:flagId/moderate')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('admin')
  @UsePipes(DTO_PIPE)
  async moderateFlag(
    @Param('flagId', ParseIntPipe) flagId: number,
    @Req() req: Request,
    @Res() res: Response,
    @Body() dto: ModerateContentDto,
    @Query('status') status?: string,
  ) {
    const result = await this.community.moderateFlag(flagId, req.session.user, dto);
    const msg =
      result.action === 'hide'
        ? 'Flagged content hidden and flag resolved.'
        : result.action === 'restore'
          ? 'Content restored to public view and flag resolved.'
          : 'Flag dismissed with no visibility change.';
    const nextStatus = status || 'pending';
    return res.redirect(
      `/community/content-flags?status=${encodeURIComponent(nextStatus)}&success=${encodeURIComponent(msg)}`,
    );
  }
}
