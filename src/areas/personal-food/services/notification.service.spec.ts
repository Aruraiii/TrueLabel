// Feature F20: NotificationService Unit Tests
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationService } from './notification.service';
import { Notification } from '../models/notification.entity';
import { WatchlistItem } from '../models/watchlist-item.entity';
import { PreferenceProfile } from '../models/preference-profile.entity';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { FoodSafetyDocument } from '../../food-safety/models/food-safety-document.entity';
import { WatchAlertEngine } from './watch-alert.engine';
import { WeeklyDigestEngine } from './weekly-digest.engine';
import { OneSignalPushService } from './onesignal-push.service';
import { AppCacheService } from '../../../common/cache/app-cache.service';

describe('NotificationService (Unit Tests)', () => {
  let service: NotificationService;
  let notificationRepo: any;
  let watchlistRepo: any;
  let profileRepo: any;
  let productRepo: any;
  let documentRepo: any;
  let oneSignalPush: any;
  let cache: any;

  beforeEach(async () => {
    notificationRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      create: jest.fn((v) => ({ id: 1, ...v })),
      save: jest.fn((v) => Promise.resolve(v)),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 0 }),
      count: jest.fn().mockResolvedValue(1),
      createQueryBuilder: jest.fn(),
    };
    watchlistRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    profileRepo = {
      findOne: jest.fn(),
      save: jest.fn((v) => Promise.resolve(v)),
    };
    productRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    documentRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    oneSignalPush = {
      isConfigured: jest.fn().mockReturnValue(true),
      sendToUsers: jest.fn().mockResolvedValue({ attempted: 1, sent: 1, skipped: false }),
    };
    cache = {
      get: jest.fn().mockResolvedValue(undefined),
      set: jest.fn().mockResolvedValue(undefined),
      del: jest.fn().mockResolvedValue(undefined),
      getOrSet: jest.fn((_k: string, _ttl: number, loader: () => Promise<any>) => loader()),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationService,
        WatchAlertEngine,
        WeeklyDigestEngine,
        { provide: getRepositoryToken(Notification), useValue: notificationRepo },
        { provide: getRepositoryToken(WatchlistItem), useValue: watchlistRepo },
        { provide: getRepositoryToken(PreferenceProfile), useValue: profileRepo },
        { provide: getRepositoryToken(FoodProduct), useValue: productRepo },
        { provide: getRepositoryToken(FoodSafetyDocument), useValue: documentRepo },
        { provide: OneSignalPushService, useValue: oneSignalPush },
        { provide: AppCacheService, useValue: cache },
      ],
    }).compile();

    service = module.get<NotificationService>(NotificationService);
  });

  describe('notifyWatchersOfProductChange', () => {
    it('should notify eligible unmuted watchers and deduplicate on sourceRef (Arrange-Act-Assert)', async () => {
      // Arrange
      watchlistRepo.find.mockResolvedValue([
        { userId: 1, productId: 5, isMuted: false, notifyScoreChange: true },
        { userId: 2, productId: 5, isMuted: false, notifyScoreChange: true },
        { userId: 3, productId: 5, isMuted: false, notifyScoreChange: false },
      ]);
      notificationRepo.find.mockResolvedValue([{ userId: 1 }]);

      // Act
      const sent = await service.notifyWatchersOfProductChange({
        productId: 5,
        type: 'score_change',
        severity: 'warning',
        title: 'Score dropped',
        message: 'Dropped by 12 pts',
        sourceRef: 'score:5:99',
      });

      // Assert
      expect(sent).toBe(1);
      expect(notificationRepo.save).toHaveBeenCalledTimes(1);
      const savedBatch = notificationRepo.save.mock.calls[0][0];
      expect(savedBatch).toHaveLength(1);
      expect(savedBatch[0].userId).toBe(2);
      expect(oneSignalPush.sendToUsers).toHaveBeenCalledWith(
        [2],
        expect.objectContaining({
          title: 'Score dropped',
          type: 'score_change',
          severity: 'warning',
          productId: 5,
          linkUrl: '/catalog/product/5',
        }),
      );
    });

    it('should not dispatch OneSignal push when no eligible unmuted watchers exist', async () => {
      // Arrange
      watchlistRepo.find.mockResolvedValue([]);

      // Act
      const sent = await service.notifyWatchersOfProductChange({
        productId: 9,
        type: 'product_status',
        severity: 'critical',
        title: 'Product banned',
        message: 'Banned by admin',
      });

      // Assert
      expect(sent).toBe(0);
      expect(oneSignalPush.sendToUsers).not.toHaveBeenCalled();
    });
  });

  describe('generateWeeklyDigestForUser', () => {
    it('should send nothing on empty weeks even when digest is enabled', async () => {
      // Arrange
      profileRepo.findOne.mockResolvedValue({
        id: 1,
        userId: 5,
        weeklyDigestEnabled: true,
      });
      notificationRepo.find.mockResolvedValue([]);

      // Act
      const res = await service.generateWeeklyDigestForUser(5, new Date('2026-12-03T12:00:00Z'));

      // Assert
      expect(res.generated).toBe(false);
      expect(res.reason).toBe('empty_week');
      expect(notificationRepo.save).not.toHaveBeenCalled();
      expect(oneSignalPush.sendToUsers).not.toHaveBeenCalled();
    });

    it('should create a weekly_digest notification when qualifying events exist', async () => {
      // Arrange
      const refDate = new Date('2026-12-03T12:00:00Z');
      profileRepo.findOne.mockResolvedValue({
        id: 1,
        userId: 5,
        weeklyDigestEnabled: true,
      });
      notificationRepo.find.mockResolvedValue([
        {
          id: 11,
          productId: 4,
          type: 'score_change',
          severity: 'info',
          title: 'Quality score increased: Oat Drink',
          createdAt: new Date('2026-12-02T10:00:00Z'),
        },
      ]);
      notificationRepo.findOne.mockResolvedValue(null);

      // Act
      const res = await service.generateWeeklyDigestForUser(5, refDate);

      // Assert
      expect(res.generated).toBe(true);
      expect(res.reason).toBe('sent');
      expect(notificationRepo.save).toHaveBeenCalled();
      expect(profileRepo.save).toHaveBeenCalled();
      expect(cache.del).toHaveBeenCalledWith('preference:profile:5');
      expect(oneSignalPush.sendToUsers).toHaveBeenCalledWith(
        [5],
        expect.objectContaining({
          type: 'weekly_digest',
          linkUrl: '/personal/notifications',
        }),
      );
    });

    it('should refresh an existing same-day digest when new events arrive, and return already_sent if unchanged', async () => {
      const refDate = new Date('2026-12-03T18:00:00Z');
      profileRepo.findOne.mockResolvedValue({
        id: 1,
        userId: 5,
        weeklyDigestEnabled: true,
      });
      notificationRepo.find.mockResolvedValue([
        {
          id: 11,
          productId: 4,
          type: 'score_change',
          severity: 'info',
          title: 'Quality score increased: Oat Drink',
          createdAt: new Date('2026-12-02T10:00:00Z'),
        },
        {
          id: 12,
          productId: 9,
          type: 'label_change',
          severity: 'info',
          title: 'Label or ingredients updated: Almond Milk',
          createdAt: new Date('2026-12-03T15:00:00Z'),
        },
      ]);

      // Outdated same-day digest -> should update
      notificationRepo.findOne.mockResolvedValueOnce({
        id: 50,
        userId: 5,
        type: 'weekly_digest',
        severity: 'info',
        title: 'Weekly Watchlist Digest: 1 update(s) (2026-12-03)',
        message: 'Old summary.',
        sourceRef: 'weekly_digest:5:2026-12-03',
        isRead: true,
      });

      const refreshed = await service.generateWeeklyDigestForUser(5, refDate);
      expect(refreshed.generated).toBe(true);
      expect(refreshed.reason).toBe('sent');
      expect(notificationRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 50,
          title: 'Weekly Watchlist Digest: 2 updates (2026-12-03)',
          isRead: false,
        }),
      );
      expect(oneSignalPush.sendToUsers).not.toHaveBeenCalled();

      // Identical summary -> already_sent
      const built = refreshed.notification!;
      notificationRepo.findOne.mockResolvedValueOnce({ ...built });
      const skipped = await service.generateWeeklyDigestForUser(5, refDate);
      expect(skipped.generated).toBe(false);
      expect(skipped.reason).toBe('already_sent');
    });
  });

  describe('markRead ownership enforcement', () => {
    it('should throw NotFoundException or ForbiddenException for invalid/other user notifications', async () => {
      notificationRepo.findOne.mockResolvedValueOnce(null);
      await expect(service.markRead(5, 100)).rejects.toThrow(NotFoundException);

      notificationRepo.findOne.mockResolvedValueOnce({ id: 2, userId: 88, isRead: false });
      await expect(service.markRead(5, 2)).rejects.toThrow(ForbiddenException);
    });
  });

  describe('syncExpiryAlertsForUser', () => {
    it('should consolidate multiple expired documents into one alert per watched product', async () => {
      // Arrange
      watchlistRepo.find.mockResolvedValue([
        { userId: 5, productId: 36, isMuted: false, notifyCertExpiry: true },
      ]);
      productRepo.find.mockResolvedValue([
        { id: 36, name: '100% Pure Indigenous Raw Honey', manufacturerId: 2 },
      ]);
      documentRepo.find.mockResolvedValue([
        {
          id: 1,
          manufacturerId: 2,
          documentType: 'halal',
          certificateNumber: 'HALAL-1',
          issuer: 'Islamic Foundation',
          expiryDate: '2026-02-01',
          status: 'approved',
        },
        {
          id: 2,
          manufacturerId: 2,
          documentType: 'iso22000',
          certificateNumber: 'ISO-2',
          issuer: 'SGS',
          expiryDate: '2026-05-09',
          status: 'approved',
        },
      ]);
      notificationRepo.find.mockResolvedValue([]);

      // Act
      const created = await service.syncExpiryAlertsForUser(5, new Date('2026-12-03T00:00:00Z'));

      // Assert
      expect(created).toBe(1);
      expect(notificationRepo.delete).toHaveBeenCalled();
      expect(notificationRepo.save).toHaveBeenCalledTimes(1);
      const saved = notificationRepo.save.mock.calls[0][0];
      expect(saved).toHaveLength(1);
      expect(saved[0].productId).toBe(36);
      expect(saved[0].message).toContain('2 safety certificates');
    });
  });
});
