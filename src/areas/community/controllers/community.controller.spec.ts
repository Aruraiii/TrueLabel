import { Test } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { CommunityController } from './community.controller';
import { CommunityService } from '../services/community.service';

describe('CommunityController (N5 & F12)', () => {
  let controller: CommunityController;
  const service = {
    feed: jest.fn(),
    formProducts: jest.fn(),
    searchFormProducts: jest.fn(),
    findFormProductById: jest.fn(),
    create: jest.fn(),
    detail: jest.fn(),
    photo: jest.fn(),
    addComment: jest.fn(),
    react: jest.fn(),
    resolve: jest.fn(),
    deletePost: jest.fn(),
    deleteComment: jest.fn(),
    flag: jest.fn(),
    expertQueue: jest.fn(),
    moderationQueue: jest.fn(),
    moderateFlag: jest.fn(),
  };

  const consumerReq = { session: { user: { id: 3, role: 'consumer' } } } as any;
  const inspectorReq = { session: { user: { id: 7, role: 'inspector' } } } as any;
  const adminReq = { session: { user: { id: 1, role: 'admin' } } } as any;

  beforeEach(async () => {
    jest.resetAllMocks();
    const mod = await Test.createTestingModule({
      controllers: [CommunityController],
      providers: [{ provide: CommunityService, useValue: service }],
    }).compile();
    controller = mod.get(CommunityController);
  });

  it('passes query filters and pagination metadata to the feed view', async () => {
    // Arrange
    service.feed.mockResolvedValue({
      posts: [],
      filter: 'questions',
      sort: 'recent',
      query: 'sodium',
      selectedTag: 'snacks',
      selectedProduct: { id: 4, name: 'Oat Crackers' },
      total: 0,
      page: 2,
      limit: 12,
      totalPages: 2,
      hasNextPage: false,
      hasPrevPage: true,
      counts: { all: 5, experiences: 3, questions: 2 },
    });

    // Act
    const vm = await controller.feed(
      consumerReq,
      'questions',
      undefined,
      'sodium',
      'snacks',
      '4',
      '2',
      '12',
    );

    // Assert
    expect(service.feed).toHaveBeenCalledWith({
      type: 'questions',
      sort: undefined,
      q: 'sodium',
      tag: 'snacks',
      productId: 4,
      userId: 3,
      page: 2,
      limit: 12,
    });
    expect(vm.baseUrl).toBe('/community/feed?productId=4&');
    expect(vm.currentFilter).toEqual({ type: 'questions' });
    expect(vm.itemName).toBe('discussions');
  });

  it('searches active catalog products for the post food picker', async () => {
    // Arrange
    service.searchFormProducts.mockResolvedValue([
      { id: 5, name: 'Yogurt', brand: 'Pure', category: 'Dairy', qualityScore: 84, barcode: '123' },
    ]);

    // Act
    const result = await controller.searchProducts('Yogurt', '10');

    // Assert
    expect(service.searchFormProducts).toHaveBeenCalledWith('Yogurt', 10);
    expect(result.items).toHaveLength(1);
  });

  it('renders post form with resolved preselected product and no unbounded dropdown dump', async () => {
    // Arrange
    service.findFormProductById.mockResolvedValue({ id: 5, name: 'Yogurt', brand: 'Pure' });

    // Act
    const vm = await controller.form(consumerReq, '5');

    // Assert
    expect(service.findFormProductById).toHaveBeenCalledWith('5');
    expect(vm.selectedProduct).toEqual({ id: 5, name: 'Yogurt', brand: 'Pure' });
    expect(vm.formData).toEqual({ kind: 'experience', productId: '5' });
  });

  it('creates a post and redirects to detail with created=1', async () => {
    // Arrange
    service.create.mockResolvedValue({ id: 19 });
    const res = { redirect: jest.fn() } as any;
    const dto = {
      kind: 'question' as const,
      title: 'Sodium content',
      body: 'How much sodium per serving?',
    };

    // Act
    await controller.create(consumerReq, res, dto);

    // Assert
    expect(res.redirect).toHaveBeenCalledWith('/community/posts/19?created=1');
  });

  it('re-renders post-form with status 400 and preserved formData on BadRequestException', async () => {
    // Arrange
    service.create.mockRejectedValue(new BadRequestException('Choose a valid catalog food'));
    service.findFormProductById.mockResolvedValue(null);
    const render = jest.fn();
    const res = { status: jest.fn().mockReturnValue({ render }) } as any;
    const dto = {
      kind: 'experience' as const,
      title: 'Tasted stale',
      body: 'Opened the seal and noticed stale smell.',
      productId: '999',
    };

    // Act
    await controller.create(consumerReq, res, dto);

    // Assert
    expect(res.status).toHaveBeenCalledWith(400);
    expect(render).toHaveBeenCalledWith(
      'areas/community/views/post-form',
      expect.objectContaining({
        error: 'Choose a valid catalog food',
        formData: dto,
      }),
    );
  });

  it('maps detail query flags into user-facing success banners', async () => {
    // Arrange
    service.detail.mockResolvedValue({
      post: { id: 12, title: 'Sample discussion' },
      comments: [],
      reactionCount: 1,
      isSingleLike: true,
      liked: false,
      canResolve: false,
      canDeletePost: true,
    });

    // Act
    const vm = await controller.detail(12, consumerReq, undefined, '1');

    // Assert
    expect(vm.success).toBe('Report submitted. Moderators will review this content.');
    expect(vm.title).toContain('Sample discussion');
  });

  it('serves visible post photos with nosniff and cache headers', async () => {
    // Arrange
    const buf = Buffer.from([1, 2, 3]);
    service.photo.mockResolvedValue({ buffer: buf, mime: 'image/png' });
    const send = jest.fn();
    const res = {
      setHeader: jest.fn(),
      type: jest.fn().mockReturnValue({ send }),
    } as any;

    // Act
    await controller.photo(8, res);

    // Assert
    expect(res.setHeader).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff');
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'public, max-age=300');
    expect(res.type).toHaveBeenCalledWith('image/png');
    expect(send).toHaveBeenCalledWith(buf);
  });

  it('handles reply submission and redirects validation errors back to post', async () => {
    // Arrange
    const res = { redirect: jest.fn() } as any;

    // Act
    await controller.comment(12, inspectorReq, res, {
      body: 'Checked label declaration.',
      parentCommentId: 8,
    });

    // Assert
    expect(service.addComment).toHaveBeenCalledWith(
      12,
      inspectorReq.session.user,
      'Checked label declaration.',
      8,
    );
    expect(res.redirect).toHaveBeenCalledWith('/community/posts/12?commented=1');

    // Validation error path
    service.addComment.mockRejectedValue(new BadRequestException('Text is required'));
    await controller.comment(12, inspectorReq, res, { body: '' });
    expect(res.redirect).toHaveBeenCalledWith(
      '/community/posts/12?error=Text%20is%20required',
    );
  });

  it('redirects reactions safely back to community feed or rejects open-redirect URLs', async () => {
    // Arrange
    const res = { redirect: jest.fn() } as any;

    // Act
    await controller.react(4, consumerReq, res, {
      action: 'add',
      returnTo: '/community/feed?sort=top#post-4',
    });
    expect(res.redirect).toHaveBeenCalledWith('/community/feed?sort=top#post-4');

    await controller.react(4, consumerReq, res, {
      action: 'remove',
      returnTo: '//evil.example/steal',
    });
    expect(res.redirect).toHaveBeenCalledWith('/community/posts/4');
  });

  it('handles reaction, resolve, deletePost, deleteComment, and flag actions', async () => {
    // Arrange
    const res = { redirect: jest.fn() } as any;

    // Act & Assert
    await controller.react(4, consumerReq, res, { action: 'add' });
    expect(service.react).toHaveBeenCalledWith(4, consumerReq.session.user, 'add');
    expect(res.redirect).toHaveBeenCalledWith('/community/posts/4');

    await controller.resolve(4, consumerReq, res);
    expect(service.resolve).toHaveBeenCalledWith(4, consumerReq.session.user);
    expect(res.redirect).toHaveBeenCalledWith('/community/posts/4?resolved=1');

    await controller.flag(4, consumerReq, res, { commentKey: 0, reason: 'Off-topic spam' });
    expect(service.flag).toHaveBeenCalledWith(4, consumerReq.session.user, 0, 'Off-topic spam');
    expect(res.redirect).toHaveBeenCalledWith('/community/posts/4?reported=1');

    await controller.deleteComment(4, 22, consumerReq, res);
    expect(service.deleteComment).toHaveBeenCalledWith(4, 22, consumerReq.session.user);

    await controller.deletePost(4, consumerReq, res);
    expect(service.deletePost).toHaveBeenCalledWith(4, consumerReq.session.user);
  });

  it('renders paginated expert queue and admin content moderation queue', async () => {
    // Arrange
    service.expertQueue.mockResolvedValue({
      posts: [],
      total: 0,
      page: 1,
      limit: 10,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: false,
    });
    service.moderationQueue.mockResolvedValue({
      flags: [],
      selectedStatus: 'pending',
      counts: { pending: 0, resolved: 0, dismissed: 0, all: 0 },
      total: 0,
      page: 1,
      limit: 10,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: false,
    });

    // Act
    const eqVm = await controller.expertQueue(inspectorReq, '1', '10');
    const modVm = await controller.flags(adminReq, 'pending', '1', '10');

    // Assert
    expect(eqVm.baseUrl).toBe('/community/expert-queue?');
    expect(modVm.baseUrl).toBe('/community/content-flags?status=pending&');
  });

  it('moderates flagged content and redirects to the active status tab', async () => {
    // Arrange
    service.moderateFlag.mockResolvedValue({ postId: 9, commentKey: 0, action: 'hide' });
    const res = { redirect: jest.fn() } as any;

    // Act
    await controller.moderateFlag(5, adminReq, res, { action: 'hide' }, 'pending');

    // Assert
    expect(service.moderateFlag).toHaveBeenCalledWith(5, adminReq.session.user, { action: 'hide' });
    expect(res.redirect).toHaveBeenCalledWith(
      expect.stringContaining('/community/content-flags?status=pending&success='),
    );
  });
});
