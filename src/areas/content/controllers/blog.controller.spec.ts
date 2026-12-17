import { Test, TestingModule } from '@nestjs/testing';
import { BlogController } from './blog.controller';
import { BlogService } from '../services/blog.service';

describe('BlogController (Feature N6)', () => {
  let controller: BlogController;

  const mockBlogService = {
    listPublishedPosts: jest.fn(),
    listCategories: jest.fn(),
    getPublishedPostBySlug: jest.fn(),
    listAdminPosts: jest.fn(),
    getStatusCounts: jest.fn(),
    listSelectableCatalogProducts: jest.fn(),
    createPost: jest.fn(),
    getPostByIdForAdmin: jest.fn(),
    updatePost: jest.fn(),
    transitionStatus: jest.fn(),
    createCategory: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [BlogController],
      providers: [{ provide: BlogService, useValue: mockBlogService }],
    }).compile();

    controller = module.get<BlogController>(BlogController);
  });

  it('should render public blog index with paginated posts and categories', async () => {
    // Arrange
    mockBlogService.listPublishedPosts.mockResolvedValueOnce({
      items: [{ id: 1, title: 'Reading Food Labels', slug: 'reading-food-labels' }],
      total: 1,
      page: 1,
      limit: 9,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: false,
    });
    mockBlogService.listCategories.mockResolvedValueOnce([
      { id: 1, name: 'Label Literacy', slug: 'label-literacy' },
    ]);

    // Act
    const vm = await controller.index({}, { session: {} } as any);

    // Assert
    expect(vm.posts).toHaveLength(1);
    expect(vm.categories).toHaveLength(1);
    expect(vm.pagination.total).toBe(1);
  });

  it('should render published article detail with related foods', async () => {
    // Arrange
    mockBlogService.getPublishedPostBySlug.mockResolvedValueOnce({
      post: { id: 1, title: 'Oat Milk vs Dairy', slug: 'oat-milk-vs-dairy' },
      renderedBodyHtml: '<p>Comparison</p>',
      relatedFoods: [{ id: 2, name: 'Oat Milk' }],
      category: { id: 1, name: 'Nutrition Science' },
    });

    // Act
    const vm = await controller.detail('oat-milk-vs-dairy', { session: {} } as any);

    // Assert
    expect(vm.post.title).toBe('Oat Milk vs Dairy');
    expect(vm.relatedFoods).toHaveLength(1);
  });

  it('should delegate admin post creation and redirect to /blog/admin', async () => {
    // Arrange
    const res = { redirect: jest.fn() } as any;
    const req = { session: { user: { id: 9, name: 'Admin', role: 'admin' } } } as any;

    // Act
    await controller.createPost(
      { title: 'New Guide', summary: 'Sum', body: 'Body' },
      req,
      res,
    );

    // Assert
    expect(mockBlogService.createPost).toHaveBeenCalledTimes(1);
    expect(res.redirect).toHaveBeenCalledWith('/blog/admin?success=Post+saved+successfully');
  });

  it('should delegate status transition and redirect to /blog/admin', async () => {
    // Arrange
    const res = { redirect: jest.fn() } as any;

    // Act
    await controller.transitionStatus(5, { status: 'archived' }, res);

    // Assert
    expect(mockBlogService.transitionStatus).toHaveBeenCalledWith(5, 'archived', undefined);
    expect(res.redirect).toHaveBeenCalledWith('/blog/admin?success=Post+status+updated');
  });
});
