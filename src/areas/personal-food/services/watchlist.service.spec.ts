// Feature F20: WatchlistService Unit Tests
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { WatchlistService } from './watchlist.service';
import { WatchlistItem } from '../models/watchlist-item.entity';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';

describe('WatchlistService (Unit Tests)', () => {
  let service: WatchlistService;
  let watchlistRepo: any;
  let productRepo: any;

  beforeEach(async () => {
    watchlistRepo = {
      findOne: jest.fn(),
      create: jest.fn((v) => ({ id: 1, ...v })),
      save: jest.fn((v) => Promise.resolve({ id: 1, ...v })),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      count: jest.fn().mockResolvedValue(2),
      createQueryBuilder: jest.fn(),
    };

    productRepo = {
      findOne: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WatchlistService,
        { provide: getRepositoryToken(WatchlistItem), useValue: watchlistRepo },
        { provide: getRepositoryToken(FoodProduct), useValue: productRepo },
      ],
    }).compile();

    service = module.get<WatchlistService>(WatchlistService);
  });

  describe('toggleWatch', () => {
    it('should throw NotFoundException when product does not exist (Arrange-Act-Assert)', async () => {
      // Arrange
      productRepo.findOne.mockResolvedValue(null);

      // Act & Assert
      await expect(service.toggleWatch(1, 999)).rejects.toThrow(NotFoundException);
    });

    it('should add product to watchlist when not yet watched', async () => {
      // Arrange
      productRepo.findOne.mockResolvedValue({ id: 5, name: 'Pure Oat Milk' });
      watchlistRepo.findOne.mockResolvedValue(null);

      // Act
      const result = await service.toggleWatch(10, 5);

      // Assert
      expect(result).toEqual({
        watching: true,
        itemId: 1,
        productName: 'Pure Oat Milk',
      });
      expect(watchlistRepo.save).toHaveBeenCalled();
    });

    it('should remove product from watchlist when already watched', async () => {
      // Arrange
      productRepo.findOne.mockResolvedValue({ id: 5, name: 'Pure Oat Milk' });
      watchlistRepo.findOne.mockResolvedValue({ id: 12, userId: 10, productId: 5 });

      // Act
      const result = await service.toggleWatch(10, 5);

      // Assert
      expect(result).toEqual({
        watching: false,
        itemId: null,
        productName: 'Pure Oat Milk',
      });
      expect(watchlistRepo.delete).toHaveBeenCalledWith(12);
    });
  });

  describe('toggleMute & removeItem ownership checks', () => {
    it('should throw ForbiddenException when toggling mute on another user item', async () => {
      // Arrange
      watchlistRepo.findOne.mockResolvedValue({ id: 3, userId: 99, isMuted: false });

      // Act & Assert
      await expect(service.toggleMute(10, 3)).rejects.toThrow(ForbiddenException);
    });

    it('should flip isMuted for the owning user', async () => {
      // Arrange
      watchlistRepo.findOne.mockResolvedValue({ id: 3, userId: 10, isMuted: false });

      // Act
      const updated = await service.toggleMute(10, 3);

      // Assert
      expect(updated.isMuted).toBe(true);
      expect(watchlistRepo.save).toHaveBeenCalled();
    });

    it('should throw ForbiddenException when removing another user item', async () => {
      // Arrange
      watchlistRepo.findOne.mockResolvedValue({ id: 3, userId: 99 });

      // Act & Assert
      await expect(service.removeItem(10, 3)).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getUserWatchlist', () => {
    it('should paginate and map raw rows with selective projection', async () => {
      // Arrange
      const qb: any = {
        innerJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(1),
        select: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        offset: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([
          {
            watch_id: 7,
            watch_user_id: 10,
            watch_product_id: 5,
            watch_is_muted: false,
            watch_notify_score_change: true,
            watch_notify_label_change: true,
            watch_notify_recall: true,
            watch_notify_cert_expiry: false,
            watch_created_at: new Date('2026-12-01'),
            watch_updated_at: new Date('2026-12-01'),
            product_id: 5,
            product_name: 'Pure Oat Milk',
            product_brand: 'OatLand',
            product_category: 'Dairy & Plant Milks',
            product_barcode: '12345',
            product_quality_score: 88,
            product_status: 'active',
            product_manufacturer_id: 2,
          },
        ]),
      };
      watchlistRepo.createQueryBuilder.mockReturnValue(qb);

      // Act
      const res = await service.getUserWatchlist(10, { q: 'Oat', page: 1, limit: 10 });

      // Assert
      expect(res.total).toBe(1);
      expect(res.items[0].product.name).toBe('Pure Oat Milk');
      expect(res.items[0].product.qualityScore).toBe(88);
      expect(res.items[0].notifyScoreChange).toBe(true);
      expect(res.items[0].notifyCertExpiry).toBe(false);
      expect(qb.offset).toHaveBeenCalledWith(0);
      expect(qb.limit).toHaveBeenCalledWith(10);
    });
  });
});
