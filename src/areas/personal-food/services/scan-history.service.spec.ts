// Feature F20: ScanHistoryService Unit Tests
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ScanHistoryService } from './scan-history.service';
import { FoodScanHistory } from '../models/food-scan-history.entity';

describe('ScanHistoryService (Unit Tests)', () => {
  let service: ScanHistoryService;
  let historyRepo: any;

  beforeEach(async () => {
    historyRepo = {
      findOne: jest.fn(),
      create: jest.fn((v) => ({ id: 1, checkedAt: new Date(), ...v })),
      save: jest.fn((v) => Promise.resolve({ id: 1, ...v })),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      count: jest.fn().mockResolvedValue(4),
      createQueryBuilder: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ScanHistoryService,
        { provide: getRepositoryToken(FoodScanHistory), useValue: historyRepo },
      ],
    }).compile();

    service = module.get<ScanHistoryService>(ScanHistoryService);
  });

  describe('recordScan', () => {
    it('should persist a new scan history entry when no recent duplicate exists (Arrange-Act-Assert)', async () => {
      // Arrange
      historyRepo.findOne.mockResolvedValue(null);

      // Act
      const saved = await service.recordScan({
        userId: 5,
        productId: 12,
        barcode: '7394376311482',
        productName: 'Oat Drink',
        productBrand: 'Oatly',
        checkType: 'barcode_lookup',
        resultStatus: 'safe',
        qualityScoreSnapshot: 87,
        summaryText: 'Clear against saved profile.',
      });

      // Assert
      expect(historyRepo.save).toHaveBeenCalledTimes(1);
      expect(saved.barcode).toBe('7394376311482');
      expect(saved.resultStatus).toBe('safe');
    });

    it('should suppress rapid duplicate insert using timezone-safe checkedAtEpoch within 2 minutes', async () => {
      // Arrange: simulate Postgres timestamp shifted by 6 hours while checkedAtEpoch is current
      const recent = {
        id: 42,
        userId: 5,
        barcode: '7394376311482',
        checkType: 'barcode_lookup',
        resultStatus: 'safe',
        checkedAtEpoch: Date.now() - 10_000,
        checkedAt: new Date(Date.now() - 6 * 60 * 60 * 1000),
      };
      historyRepo.findOne.mockResolvedValue(recent);

      // Act
      const result = await service.recordScan({
        userId: 5,
        productId: 12,
        barcode: '7394376311482',
        productName: 'Oat Drink',
        checkType: 'barcode_lookup',
        resultStatus: 'safe',
        summaryText: 'Clear',
      });

      // Assert
      expect(result).toEqual(recent);
      expect(historyRepo.save).not.toHaveBeenCalled();
    });

    it('should coalesce concurrent identical recordScan calls into a single insert', async () => {
      // Arrange
      historyRepo.findOne.mockResolvedValue(null);

      // Act
      const [first, second] = await Promise.all([
        service.recordScan({
          userId: 5,
          productId: 12,
          barcode: '7394376311482',
          productName: 'Oat Drink',
          checkType: 'barcode_lookup',
          resultStatus: 'safe',
          summaryText: 'Clear',
        }),
        service.recordScan({
          userId: 5,
          productId: 12,
          barcode: '7394376311482',
          productName: 'Oat Drink',
          checkType: 'barcode_lookup',
          resultStatus: 'safe',
          summaryText: 'Clear',
        }),
      ]);

      // Assert
      expect(first).toEqual(second);
      expect(historyRepo.save).toHaveBeenCalledTimes(1);
    });
  });

  describe('getUserHistory & deleteEntry', () => {
    it('should return DB-paginated history results', async () => {
      // Arrange
      const qb: any = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[{ id: 1, barcode: '111' }], 1]),
      };
      historyRepo.createQueryBuilder.mockReturnValue(qb);

      // Act
      const page = await service.getUserHistory(5, {
        checkType: 'barcode_lookup',
        page: 1,
        limit: 12,
      });

      // Assert
      expect(page.total).toBe(1);
      expect(page.items).toHaveLength(1);
      expect(qb.andWhere).toHaveBeenCalledWith('hist.checkType IN (:...visibleTypes)', {
        visibleTypes: ['barcode_lookup', 'batch_check'],
      });
      expect(qb.orderBy).toHaveBeenCalledWith('hist.checkedAtEpoch', 'DESC', 'NULLS LAST');
      expect(qb.addOrderBy).toHaveBeenCalledWith('hist.checkedAt', 'DESC');
      expect(qb.addOrderBy).toHaveBeenCalledWith('hist.id', 'DESC');
      expect(qb.skip).toHaveBeenCalledWith(0);
      expect(qb.take).toHaveBeenCalledWith(12);
    });

    it('should restrict countUserHistory to visible check types', async () => {
      const total = await service.countUserHistory(5);
      expect(total).toBe(4);
      expect(historyRepo.count).toHaveBeenCalledWith({
        where: {
          userId: 5,
          checkType: expect.objectContaining({
            _type: 'in',
            _value: ['barcode_lookup', 'batch_check'],
          }),
        },
      });
    });

    it('should throw NotFoundException or ForbiddenException on unauthorized delete', async () => {
      historyRepo.findOne.mockResolvedValueOnce(null);
      await expect(service.deleteEntry(5, 99)).rejects.toThrow(NotFoundException);

      historyRepo.findOne.mockResolvedValueOnce({ id: 2, userId: 77 });
      await expect(service.deleteEntry(5, 2)).rejects.toThrow(ForbiddenException);
    });
  });
});
