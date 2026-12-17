import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { BlogService } from './blog.service';
import { BlogPost } from '../models/blog-post.entity';
import { BlogCategory } from '../models/blog-category.entity';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';

describe('BlogService (Feature N6)', () => {
  let service: BlogService;

  const mockQueryBuilder = {
    leftJoin: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    getRawMany: jest.fn().mockResolvedValue([]),
  };

  const mockPostRepo = {
    createQueryBuilder: jest.fn(() => mockQueryBuilder),
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn(),
    create: jest.fn((data) => ({ id: 1, ...data })),
    save: jest.fn(async (entity) => ({ id: entity.id ?? 1, ...entity })),
    update: jest.fn(),
  };

  const mockCategoryRepo = {
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn(),
    create: jest.fn((data) => ({ id: 1, ...data })),
    save: jest.fn(async (entity) => ({ id: entity.id ?? 1, ...entity })),
  };

  const mockProductRepo = {
    find: jest.fn().mockResolvedValue([]),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BlogService,
        { provide: getRepositoryToken(BlogPost), useValue: mockPostRepo },
        { provide: getRepositoryToken(BlogCategory), useValue: mockCategoryRepo },
        { provide: getRepositoryToken(FoodProduct), useValue: mockProductRepo },
      ],
    }).compile();

    service = module.get<BlogService>(BlogService);
  });

  it('should create a published YouTube vlog post with normalized nocookie embed URL', async () => {
    // Arrange
    mockPostRepo.findOne.mockResolvedValueOnce(null);

    // Act
    const saved = await service.createPost(
      {
        title: 'How to Read Sodium Labels',
        summary: 'Quick 3-minute guide',
        body: 'Always compare per 100g values.',
        postType: 'video',
        rawVideoUrl: 'https://www.youtube.com/watch?v=E8ALHdqVbfQ',
        status: 'published',
        relatedProductIds: ['1', '4'],
      },
      { id: 9, name: 'Lead Admin' },
    );

    // Assert
    expect(saved.status).toBe('published');
    expect(saved.embedUrl).toBe('https://www.youtube-nocookie.com/embed/E8ALHdqVbfQ');
    expect(saved.publishedAt).toBeInstanceOf(Date);
    expect(saved.relatedProductIds).toEqual(['1', '4']);
  });

  it('should reject disallowed video embed hosts on createPost', async () => {
    // Act & Assert
    await expect(
      service.createPost(
        {
          title: 'Bad Video',
          summary: 'Summary',
          body: 'Body',
          postType: 'video',
          rawVideoUrl: 'https://untrusted-host.com/video/123',
        },
        { id: 9, name: 'Lead Admin' },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('should automatically publish due scheduled posts', async () => {
    // Arrange
    const pastDate = new Date('2026-12-01T10:00:00Z');
    mockPostRepo.find.mockResolvedValueOnce([
      { id: 7, status: 'scheduled', scheduledAt: pastDate, publishedAt: null },
    ]);

    // Act
    const publishedCount = await service.publishDueScheduledPosts(new Date('2026-12-17T10:00:00Z'));

    // Assert
    expect(publishedCount).toBe(1);
    expect(mockPostRepo.update).toHaveBeenCalledWith(7, {
      status: 'published',
      publishedAt: pastDate,
      scheduledAt: null,
    });
  });

  it('should throw NotFoundException when public requests an unpublished or missing post', async () => {
    // Arrange
    mockPostRepo.find.mockResolvedValueOnce([]);
    mockPostRepo.findOne.mockResolvedValueOnce(null);

    // Act & Assert
    await expect(service.getPublishedPostBySlug('draft-only-post')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('should throw ConflictException on duplicate blog category creation', async () => {
    // Arrange
    mockCategoryRepo.findOne.mockResolvedValueOnce({ id: 2 });

    // Act & Assert
    await expect(
      service.createCategory({ name: 'Label Literacy' }),
    ).rejects.toThrow(ConflictException);
  });

  it('should aggregate single-pass status counts', async () => {
    // Arrange
    mockQueryBuilder.getRawMany.mockResolvedValueOnce([
      { status: 'published', cnt: '4' },
      { status: 'draft', cnt: '2' },
    ]);

    // Act
    const counts = await service.getStatusCounts();

    // Assert
    expect(counts.published).toBe(4);
    expect(counts.draft).toBe(2);
    expect(counts.all).toBe(6);
  });
});
