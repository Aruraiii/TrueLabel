// Feature F07: Batch, manufacturing date, and expiry checker — BatchService Unit Tests
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { BatchService } from './batch.service';
import { BatchEvaluatorEngine } from './batch-evaluator.engine';
import { FoodBatch } from '../models/food-batch.entity';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { FoodReport } from '../../community/models/food-report.entity';
import { ScanHistoryService } from '../../personal-food/services/scan-history.service';

describe('BatchService (Unit Tests - F07)', () => {
  let service: BatchService;
  let batchRepo: Record<string, jest.Mock>;
  let productRepo: Record<string, jest.Mock>;
  let reportRepo: Record<string, jest.Mock>;
  let scanHistoryService: Record<string, jest.Mock>;

  const mockBatch: FoodBatch = {
    id: 1,
    batchCode: 'OAT-2026-11A',
    productId: 10,
    manufacturerId: 2,
    productName: 'Barista Edition Oat Drink',
    productBrand: 'Oatly',
    productBarcode: '7394376311482',
    manufacturingDate: '2026-10-15',
    expiryDate: '2027-07-15',
    flaggedStatus: 'active',
    flagReason: null,
    flaggedById: null,
    flaggedByName: null,
    flaggedAt: null,
    facilityLocation: 'Landskrona Plant',
    quantityUnits: 12000,
    notes: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockProduct: Partial<FoodProduct> = {
    id: 10,
    name: 'Barista Edition Oat Drink',
    brand: 'Oatly',
    barcode: '7394376311482',
    manufacturerId: 2,
    status: 'active',
    qualityScore: 86,
  };

  beforeEach(async () => {
    batchRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn((data: any) => data),
      save: jest.fn(async (data: any) => ({ id: 1, ...data })),
      count: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    productRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
    };

    reportRepo = {
      count: jest.fn().mockResolvedValue(0),
      createQueryBuilder: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(0),
      } as any),
    };

    scanHistoryService = {
      recordScan: jest.fn().mockResolvedValue({ id: 50 } as any),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BatchService,
        BatchEvaluatorEngine,
        { provide: getRepositoryToken(FoodBatch), useValue: batchRepo },
        { provide: getRepositoryToken(FoodProduct), useValue: productRepo },
        { provide: getRepositoryToken(FoodReport), useValue: reportRepo },
        { provide: ScanHistoryService, useValue: scanHistoryService },
      ],
    }).compile();

    service = module.get<BatchService>(BatchService);
  });

  describe('checkBatch', () => {
    it('should evaluate a valid batch and save the check to scan history for authenticated users (AAA)', async () => {
      // Arrange
      (batchRepo.findOne as jest.Mock).mockResolvedValue(mockBatch);
      (productRepo.findOne as jest.Mock).mockResolvedValue(mockProduct);
      const consumer = { id: 7, role: 'consumer' };

      // Act
      const result = await service.checkBatch(
        { batchCode: 'oat-2026-11a' },
        consumer,
      );

      // Assert
      expect(result.verdict).toBe('valid');
      expect(result.savedToHistory).toBe(true);
      expect(scanHistoryService.recordScan).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 7,
          productId: 10,
          barcode: '7394376311482',
          checkType: 'batch_check',
          resultStatus: 'safe',
        }),
      );
    });

    it('should reject invalid dates with BadRequestException before querying database', async () => {
      // Arrange & Act & Assert
      await expect(
        service.checkBatch({
          batchCode: 'OAT-2026-11A',
          manufacturingDate: '2026-11-01',
          expiryDate: '2026-01-01',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(batchRepo.findOne).not.toHaveBeenCalled();
    });

    it('should reject empty batchCode with BadRequestException', async () => {
      // Arrange & Act & Assert
      await expect(
        service.checkBatch({ batchCode: '   ' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should return cannot_confirm for unknown batch without crashing for guest users', async () => {
      // Arrange
      (batchRepo.findOne as jest.Mock).mockResolvedValue(null);
      (productRepo.findOne as jest.Mock).mockResolvedValue(null);

      // Act
      const result = await service.checkBatch({ batchCode: 'UNKNOWN-LOT-99' }, null);

      // Assert
      expect(result.verdict).toBe('cannot_confirm');
      expect(result.savedToHistory).toBe(false);
      expect(scanHistoryService.recordScan).not.toHaveBeenCalled();
    });
  });

  describe('createBatch', () => {
    const validDto = {
      productId: 10,
      batchCode: 'oat-2026-12z',
      manufacturingDate: '2026-11-10',
      expiryDate: '2027-08-10',
      facilityLocation: 'Dhaka Plant',
      quantityUnits: 5000,
    };

    it('should allow product owner manufacturer to register a new batch', async () => {
      // Arrange
      (productRepo.findOne as jest.Mock).mockResolvedValue(mockProduct);
      (batchRepo.findOne as jest.Mock).mockResolvedValue(null);

      // Act
      const saved = await service.createBatch(validDto, { id: 2, role: 'manufacturer' });

      // Assert
      expect(saved.batchCode).toBe('OAT-2026-12Z');
      expect(saved.flaggedStatus).toBe('active');
      expect(batchRepo.save).toHaveBeenCalled();
    });

    it('should throw ForbiddenException if consumer attempts to register a batch', async () => {
      // Arrange & Act & Assert
      await expect(
        service.createBatch(validDto, { id: 9, role: 'consumer' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException if manufacturer tries to register a batch for another manufacturer product', async () => {
      // Arrange
      (productRepo.findOne as jest.Mock).mockResolvedValue({ ...mockProduct, manufacturerId: 99 });
      (batchRepo.findOne as jest.Mock).mockResolvedValue(null);

      // Act & Assert
      await expect(
        service.createBatch(validDto, { id: 2, role: 'manufacturer' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw NotFoundException if selected product does not exist', async () => {
      // Arrange
      (productRepo.findOne as jest.Mock).mockResolvedValue(null);
      (batchRepo.findOne as jest.Mock).mockResolvedValue(null);

      // Act & Assert
      await expect(
        service.createBatch(validDto, { id: 1, role: 'admin' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ConflictException on duplicate batch code', async () => {
      // Arrange
      (productRepo.findOne as jest.Mock).mockResolvedValue(mockProduct);
      (batchRepo.findOne as jest.Mock).mockResolvedValue({ id: 5, batchCode: 'OAT-2026-12Z' });

      // Act & Assert
      await expect(
        service.createBatch(validDto, { id: 2, role: 'manufacturer' }),
      ).rejects.toThrow(ConflictException);
    });

    it('should throw BadRequestException if expiryDate precedes manufacturingDate', async () => {
      // Arrange & Act & Assert
      await expect(
        service.createBatch(
          { ...validDto, manufacturingDate: '2026-11-10', expiryDate: '2026-10-01' },
          { id: 2, role: 'manufacturer' },
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('updateBatchFlag', () => {
    it('should allow inspector to flag a batch as recalled with mandatory reason', async () => {
      // Arrange
      (batchRepo.findOne as jest.Mock).mockResolvedValue({ ...mockBatch });

      // Act
      const updated = await service.updateBatchFlag(
        1,
        { flaggedStatus: 'recalled', flagReason: 'Confirmed microbial contamination.' },
        { id: 3, name: 'Dr. Marcus Vance', role: 'inspector' },
      );

      // Assert
      expect(updated.flaggedStatus).toBe('recalled');
      expect(updated.flagReason).toBe('Confirmed microbial contamination.');
      expect(updated.flaggedByName).toBe('Dr. Marcus Vance');
      expect(updated.flaggedAt).toBeInstanceOf(Date);
    });

    it('should throw BadRequestException when flagging recalled without a reason', async () => {
      // Arrange
      (batchRepo.findOne as jest.Mock).mockResolvedValue({ ...mockBatch });

      // Act & Assert
      await expect(
        service.updateBatchFlag(
          1,
          { flaggedStatus: 'recalled', flagReason: '   ' },
          { id: 3, name: 'Dr. Marcus Vance', role: 'inspector' },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw ForbiddenException when manufacturer tries to flag a batch', async () => {
      // Arrange & Act & Assert
      await expect(
        service.updateBatchFlag(
          1,
          { flaggedStatus: 'suspicious', flagReason: 'Test' },
          { id: 2, role: 'manufacturer' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw NotFoundException when batch ID does not exist', async () => {
      // Arrange
      (batchRepo.findOne as jest.Mock).mockResolvedValue(null);

      // Act & Assert
      await expect(
        service.updateBatchFlag(
          999,
          { flaggedStatus: 'active' },
          { id: 3, role: 'inspector' },
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('getBatchesPaginated & getStatistics', () => {
    it('should execute DB-level pagination with search and status filter', async () => {
      // Arrange
      const mockQb = {
        select: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[mockBatch], 15]),
      };
      (batchRepo.createQueryBuilder as jest.Mock).mockReturnValue(mockQb);

      // Act
      const result = await service.getBatchesPaginated({
        q: 'OAT',
        status: 'active',
        page: 2,
        limit: 10,
      });

      // Assert
      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(15);
      expect(result.page).toBe(2);
      expect(result.totalPages).toBe(2);
      expect(result.hasPrevPage).toBe(true);
      expect(result.hasNextPage).toBe(false);
      expect(mockQb.skip).toHaveBeenCalledWith(10);
      expect(mockQb.take).toHaveBeenCalledWith(10);
    });

    it('should aggregate batch status statistics in a single grouped query', async () => {
      // Arrange
      const mockQb = {
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        setParameter: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        addGroupBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([
          { flaggedStatus: 'active', isExpired: 0, cnt: '5' },
          { flaggedStatus: 'active', isExpired: 1, cnt: '2' },
          { flaggedStatus: 'suspicious', isExpired: 0, cnt: '2' },
          { flaggedStatus: 'recalled', isExpired: 0, cnt: '1' },
        ]),
      };
      (batchRepo.createQueryBuilder as jest.Mock).mockReturnValue(mockQb);

      // Act
      const stats = await service.getStatistics();

      // Assert
      expect(stats).toEqual({
        total: 10,
        active: 5,
        expired: 2,
        suspicious: 2,
        recalled: 1,
      });
    });
  });
});
