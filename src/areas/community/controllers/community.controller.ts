import { Controller, Get, Post, Body, Param, Query, ParseIntPipe, Req, Res, Render, UseGuards, UseInterceptors, UploadedFile } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request, Response } from 'express';
import { AuthenticatedGuard } from '../../../common/guards/authenticated.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CommunityService } from '../services/community.service';
import { EvidenceUpload } from '../services/report-evidence.service';

@Controller('community')
export class CommunityController {
  constructor(private readonly community: CommunityService) {}

  @Get('feed')
  @Render('areas/community/views/feed')
  async feed(@Req() req: Request, @Query('type') type?: string, @Query('page') raw?: string) {
    const filter = type === 'questions' || type === 'experiences' ? type : 'all';
    const page = Math.max(1, Math.min(10000, Math.floor(Number(raw) || 1)));
    return { title: 'Community — TrueLabel', activeNav: 'community', user: req.session?.user, ...await this.community.feed(filter, page) };
  }

  @Get('posts/new')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer')
  @Render('areas/community/views/post-form')
  async form(@Req() req: Request) {
    return { title: 'New community post', activeNav: 'community', user: req.session.user, products: await this.community.formProducts() };
  }

  @Post('posts')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 3 * 1024 * 1024, fields: 8 } }))
  async create(@Req() req: Request, @Res() res: Response, @Body() dto: Record<string, unknown>, @UploadedFile() photo?: EvidenceUpload) {
    const post = await this.community.create(req.session.user, dto, photo);
    return res.redirect('/community/posts/' + post.id);
  }

  @Get('posts/:id')
  @Render('areas/community/views/post-detail')
  async detail(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return { title: 'Community discussion', activeNav: 'community', user: req.session?.user, ...await this.community.detail(id, req.session?.user) };
  }

  @Get('posts/:id/photo')
  async photo(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const photo = await this.community.photo(id);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    return res.type(photo.mime).send(photo.buffer);
  }

  @Post('posts/:id/comments')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer', 'inspector')
  async comment(@Param('id', ParseIntPipe) id: number, @Req() req: Request, @Res() res: Response, @Body('body') body: string) {
    await this.community.addComment(id, req.session.user, body);
    return res.redirect('/community/posts/' + id);
  }

  @Post('posts/:id/reaction')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer')
  async react(@Param('id', ParseIntPipe) id: number, @Req() req: Request, @Res() res: Response, @Body('action') action: string) {
    await this.community.react(id, req.session.user, action);
    return res.redirect('/community/posts/' + id);
  }

  @Post('posts/:id/resolve')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer')
  async resolve(@Param('id', ParseIntPipe) id: number, @Req() req: Request, @Res() res: Response) {
    await this.community.resolve(id, req.session.user);
    return res.redirect('/community/posts/' + id);
  }

  @Post('posts/:id/flag')
  @UseGuards(AuthenticatedGuard)
  async flag(@Param('id', ParseIntPipe) id: number, @Req() req: Request, @Res() res: Response, @Body('commentKey') key: string, @Body('reason') reason: string) {
    await this.community.flag(id, req.session.user, Number(key || 0), reason);
    return res.redirect('/community/posts/' + id + '?reported=1');
  }

  @Get('expert-queue')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('inspector')
  @Render('areas/community/views/expert-queue')
  async expertQueue(@Req() req: Request) {
    return { title: 'Unanswered questions', activeNav: 'community', user: req.session.user, posts: await this.community.expertQueue(req.session.user) };
  }

  @Get('content-flags')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('admin')
  @Render('areas/community/views/content-flags')
  async flags(@Req() req: Request) {
    return { title: 'Reported community content', activeNav: 'community', user: req.session.user, flags: await this.community.moderationQueue(req.session.user) };
  }
}
