// Feature F08: Food recall and safety alerts (RecallService Unit Tests)
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { RecallService } from './recall.service';
import { RecallAlertEngine } from './recall-alert.engine';
import { DOMAIN_EVENTS } from '../../../common/events/domain-events';

describe('RecallService (Feature F08 Unit Tests)', () => {
  let service: RecallService;
  let engine: RecallAlertEngine;
  let alertRepo: any;
  let productRepo: any;
  let batchRepo: any;
  let notificationService: any;
  let eventEmitter: any;
  let cache: any;
  let mockQb: any;

  const inspector = { id: 3, name: 'Dr. Marcus Vance', role: 'inspector' };
  const admin = { id: 4, name: 'System Admin', role: 'admin' };
  const consumer = { id: 1, name: 'Demo Consumer', role: 'consumer' };
  const manufacturer = { id: 2, name: 'Demo Manufacturer', role: 'manufacturer' };

  const sampleProduct = {
    id: 10,
    name: 'Silk Almond Milk',
    brand: 'Silk',
    barcode: '025293000988',
  };

  beforeEach(() => {
    engine = new RecallAlertEngine();

    mockQb = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      addGroupBy: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      getRawMany: jest.fn().mockResolvedValue([]),
    };

    alertRepo = {
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn(async (entity) => ({
        id: entity.id || 42,
        ...entity,
      })),
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      createQueryBuilder: jest.fn(() => mockQb),
    };

    productRepo = {
      findOne: jest.fn().mockResolvedValue(sampleProduct),
      find: jest.fn().mockResolvedValue([sampleProduct]),
    };

    batchRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn(async (b) => b),
    };

    notificationService = {
      notifyWatchersOfProductChange: jest.fn().mockResolvedValue(3),
    };

    eventEmitter = {
      emit: jest.fn(),
    };

    cache = {
      getOrSet: jest.fn(async (_key, _ttl, loader) => loader()),
      del: jest.fn().mockResolvedValue(undefined),
    };

    service = new RecallService(
      alertRepo,
      productRepo,
      engine,
      batchRepo,
      notificationService,
      eventEmitter,
      cache,
    );
  });

  describe('issueAlert', () => {
    it('creates recall, flags matching F07 batch, notifies watchers, and emits RECALL_CHANGED', async () => {
      // Arrange
      const matchedBatch = {
        id: 7,
        batchCode: 'SLK-2026-10R',
        flaggedStatus: 'active',
        flagReason: null,
        flaggedById: null,
        flaggedByName: null,
        flaggedAt: null,
      };
      batchRepo.findOne.mockResolvedValue(matchedBatch);

      // Act
      const result = await service.issueAlert(
        {
          productId: 10,
          batchCode: ' slk-2026-10r ',
          alertType: 'recall',
          severity: 'critical',
          title: 'Undeclared dairy cross-contact',
          reason: 'Trace milk proteins detected during swab audit.',
          affectedStartDate: '2026-10-01',
          affectedEndDate: '2026-10-05',
          sourceReportRef: 'TL-20261118-001',
        },
        inspector,
      );

      // Assert
      expect(result.status).toBe('open');
      expect(result.batchCode).toBe('SLK-2026-10R');
      expect(result.watchersNotifiedCount).toBe(3);
      expect(result.guidance).toContain('medical help');

      expect(batchRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          flaggedStatus: 'recalled',
          flaggedById: inspector.id,
        }),
      );
      expect(notificationService.notifyWatchersOfProductChange).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: 10,
          type: 'recall_alert',
          severity: 'critical',
        }),
      );
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        DOMAIN_EVENTS.RECALL_CHANGED,
        expect.objectContaining({
          alertId: 42,
          productId: 10,
          batchCode: 'SLK-2026-10R',
          action: 'issued',
          status: 'open',
        }),
      );
    });

    it('still issues recall if watcher notification throws (non-blocking)', async () => {
      notificationService.notifyWatchersOfProductChange.mockRejectedValue(
        new Error('Notification DB unavailable'),
      );

      const result = await service.issueAlert(
        {
          productId: 10,
          alertType: 'advisory',
          severity: 'warning',
          title: 'Label date ink smudge',
          reason: 'Retailers reported faint expiry stamps on lot 12.',
        },
        admin,
      );

      expect(result.status).toBe('open');
      expect(result.watchersNotifiedCount).toBe(0);
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        DOMAIN_EVENTS.RECALL_CHANGED,
        expect.objectContaining({ action: 'issued' }),
      );
    });

    it('throws ForbiddenException for consumer or manufacturer', async () => {
      const dto = {
        productId: 10,
        alertType: 'recall' as const,
        severity: 'critical' as const,
        title: 'Unauthorized attempt',
        reason: 'Trying to issue a recall.',
      };

      await expect(service.issueAlert(dto, consumer)).rejects.toThrow(ForbiddenException);
      await expect(service.issueAlert(dto, manufacturer)).rejects.toThrow(ForbiddenException);
      expect(alertRepo.save).not.toHaveBeenCalled();
    });

    it('throws BadRequestException for invalid affected date range', async () => {
      await expect(
        service.issueAlert(
          {
            productId: 10,
            alertType: 'recall',
            severity: 'warning',
            title: 'Invalid dates',
            reason: 'Testing strict date validation.',
            affectedStartDate: '2026-10-10',
            affectedEndDate: '2026-10-01',
          },
          inspector,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException when product does not exist', async () => {
      productRepo.findOne.mockResolvedValue(null);

      await expect(
        service.issueAlert(
          {
            productId: 999,
            alertType: 'recall',
            severity: 'critical',
            title: 'Missing product',
            reason: 'Product ID does not exist.',
          },
          inspector,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('closeAlert', () => {
    it('closes an open alert while preserving original audit trail and emitting RECALL_CHANGED', async () => {
      // Arrange
      const openAlert = {
        id: 12,
        referenceCode: 'RCL-20261120-SLK1',
        productId: 10,
        productName: 'Silk Almond Milk',
        batchCode: 'SLK-2026-10R',
        alertType: 'recall',
        severity: 'critical',
        status: 'open',
        title: 'Cross-contact recall',
        reason: 'Trace milk proteins detected.',
        issuedById: 3,
        issuedByName: 'Dr. Marcus Vance',
        issuedAt: new Date('2026-11-20T09:15:00.000Z'),
        closedById: null,
        closedByName: null,
        closedAt: null,
        closureNote: null,
      };
      alertRepo.findOne.mockResolvedValue(openAlert);

      // Act
      const result = await service.closeAlert(
        12,
        { closureNote: 'Line re-test passed and affected stock removed.' },
        inspector,
      );

      // Assert
      expect(result.status).toBe('closed');
      expect(result.closedById).toBe(inspector.id);
      expect(result.closedByName).toBe(inspector.name);
      expect(result.closureNote).toBe('Line re-test passed and affected stock removed.');
      expect(result.issuedByName).toBe('Dr. Marcus Vance');
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        DOMAIN_EVENTS.RECALL_CHANGED,
        expect.objectContaining({
          alertId: 12,
          action: 'closed',
          status: 'closed',
        }),
      );
    });

    it('rejects closing by unauthorized role, short note, missing alert, or already closed', async () => {
      await expect(
        service.closeAlert(12, { closureNote: 'Valid note text' }, consumer),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.closeAlert(12, { closureNote: ' ok ' }, inspector),
      ).rejects.toThrow(BadRequestException);

      alertRepo.findOne.mockResolvedValueOnce(null);
      await expect(
        service.closeAlert(999, { closureNote: 'Valid closure note' }, inspector),
      ).rejects.toThrow(NotFoundException);

      alertRepo.findOne.mockResolvedValueOnce({
        id: 12,
        referenceCode: 'RCL-20261120-SLK1',
        status: 'closed',
      });
      await expect(
        service.closeAlert(12, { closureNote: 'Attempting double close' }, inspector),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getAlertsPaginated', () => {
    it('applies status, severity, type, product, and search filters with DB pagination', async () => {
      mockQb.getManyAndCount.mockResolvedValue([
        [
          {
            id: 1,
            referenceCode: 'RCL-20261120-SLK1',
            productId: 10,
            productName: 'Silk Almond Milk',
            alertType: 'recall',
            severity: 'critical',
            status: 'open',
            title: 'Test recall',
            reason: 'Test reason',
            issuedAt: new Date('2026-11-20T09:15:00.000Z'),
          },
        ],
        11,
      ]);

      const page = await service.getAlertsPaginated({
        status: 'open',
        severity: 'critical',
        alertType: 'recall',
        productId: 10,
        q: 'silk',
        page: 2,
        limit: 5,
      });

      expect(mockQb.andWhere).toHaveBeenCalledTimes(5);
      expect(mockQb.skip).toHaveBeenCalledWith(5);
      expect(mockQb.take).toHaveBeenCalledWith(5);
      expect(page.total).toBe(11);
      expect(page.totalPages).toBe(3);
      expect(page.hasPrevPage).toBe(true);
      expect(page.hasNextPage).toBe(true);
      expect(page.items[0].isCritical).toBe(true);
    });
  });

  describe('getOpenAlertsForProduct', () => {
    it('sorts open alerts by severity priority and formats them for food detail banner', async () => {
      alertRepo.find.mockResolvedValue([
        {
          id: 2,
          alertType: 'advisory',
          severity: 'info',
          status: 'open',
          issuedAt: new Date('2026-12-05T00:00:00.000Z'),
        },
        {
          id: 1,
          alertType: 'recall',
          severity: 'critical',
          status: 'open',
          issuedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      ]);

      const alerts = await service.getOpenAlertsForProduct(10);

      expect(alerts.map((a) => a.id)).toEqual([1, 2]);
      expect(cache.getOrSet).toHaveBeenCalledWith(
        'safety:product-alerts:10',
        120000,
        expect.any(Function),
      );
    });
  });

  describe('getStatistics', () => {
    it('aggregates grouped SQL counts accurately', async () => {
      mockQb.getRawMany.mockResolvedValue([
        { status: 'open', alertType: 'recall', severity: 'critical', cnt: '2' },
        { status: 'open', alertType: 'advisory', severity: 'warning', cnt: '1' },
        { status: 'closed', alertType: 'recall', severity: 'warning', cnt: '3' },
      ]);

      const stats = await service.getStatistics();

      expect(stats).toEqual({
        total: 6,
        open: 3,
        closed: 3,
        criticalOpen: 2,
        recallsOpen: 2,
        advisoriesOpen: 1,
      });
    });

    it('falls back to count() queries if query builder fails', async () => {
      mockQb.getRawMany.mockRejectedValue(new Error('No QB support'));
      alertRepo.count
        .mockResolvedValueOnce(5)
        .mockResolvedValueOnce(3)
        .mockResolvedValueOnce(2);

      const stats = await service.getStatistics();

      expect(stats).toEqual({
        total: 5,
        open: 3,
        closed: 2,
        criticalOpen: 0,
        recallsOpen: 3,
        advisoriesOpen: 0,
      });
    });
  });
});
