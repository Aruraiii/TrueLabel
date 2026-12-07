// Feature F07: Batch, manufacturing date, and expiry checker — BatchController Unit Tests
import { Test, TestingModule } from '@nestjs/testing';
import { BatchController } from './batch.controller';
import { BatchService } from '../services/batch.service';
import { BadRequestException } from '@nestjs/common';

describe('BatchController (Unit Tests - F07)', () => {
  let controller: BatchController;
  let batchService: jest.Mocked<Partial<BatchService>>;

  const mockPaginated = {
    items: [],
    total: 12,
    page: 1,
    limit: 10,
    totalPages: 2,
    hasNextPage: true,
    hasPrevPage: false,
  };

  const mockStats = {
    total: 12,
    active: 6,
    expired: 2,
    recalled: 2,
    suspicious: 2,
  };

  const mockCheckOutcome = {
    batchCode: 'OAT-2026-11A',
    verdict: 'valid' as const,
    verdictLabel: 'Valid',
    headline: 'Batch verified and within shelf life',
    explanation: 'Lot matches registered record.',
    guidance: 'Verify seal integrity before use.',
    isMedicalAdvisory: false,
    isRegistered: true,
    isExpired: false,
    isExpiringSoon: false,
    daysRemaining: 220,
    daysExpired: null,
    shelfLifeElapsedPct: 19,
    officialManufacturingDate: '2026-10-15',
    officialExpiryDate: '2027-07-15',
    enteredManufacturingDate: null,
    enteredExpiryDate: null,
    hasDateMismatch: false,
    hasBarcodeMismatch: false,
    relatedReportCount: 0,
    signals: [],
    scanResultStatus: 'safe' as const,
    scanSummaryText: 'Batch OAT-2026-11A: Valid',
    matchedBatch: null,
    linkedProduct: null,
    savedToHistory: true,
  };

  beforeEach(async () => {
    batchService = {
      checkBatch: jest.fn().mockResolvedValue(mockCheckOutcome),
      getBatchesPaginated: jest.fn().mockResolvedValue(mockPaginated),
      getStatistics: jest.fn().mockResolvedValue(mockStats),
      getSampleBatches: jest.fn().mockResolvedValue([]),
      getSelectableProducts: jest.fn().mockResolvedValue([
        { id: 10, name: 'Barista Edition Oat Drink', brand: 'Oatly', barcode: '7394376311482' },
      ]),
      createBatch: jest.fn().mockResolvedValue({ id: 99 } as any),
      updateBatchFlag: jest.fn().mockResolvedValue({ id: 1 } as any),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [BatchController],
      providers: [{ provide: BatchService, useValue: batchService }],
    }).compile();

    controller = module.get<BatchController>(BatchController);
  });

  describe('getBatchCheckerPage', () => {
    it('should render workbench with paginated ledger and no checkResult when batchCode is omitted', async () => {
      // Arrange
      const req: any = { session: { user: { id: 7, role: 'consumer' } } };

      // Act
      const vm = await controller.getBatchCheckerPage(req, {});

      // Assert
      expect(batchService.checkBatch).not.toHaveBeenCalled();
      expect(vm.checkResult).toBeNull();
      expect(vm.total).toBe(12);
      expect(vm.totalPages).toBe(2);
      expect(vm.activeNav).toBe('batches');
    });

    it('should execute batch check when batchCode query parameter is present', async () => {
      // Arrange
      const req: any = { session: { user: { id: 7, role: 'consumer' } } };

      // Act
      const vm = await controller.getBatchCheckerPage(req, {}, 'OAT-2026-11A');

      // Assert
      expect(batchService.checkBatch).toHaveBeenCalledWith(
        expect.objectContaining({ batchCode: 'OAT-2026-11A' }),
        req.session.user,
      );
      expect(vm.checkResult).toEqual(mockCheckOutcome);
    });

    it('should capture validation errors cleanly in checkError when invalid dates are queried', async () => {
      // Arrange
      const req: any = { session: { user: null } };
      (batchService.checkBatch as jest.Mock).mockRejectedValue(
        new BadRequestException('Expiry date cannot be earlier than the manufacturing date.'),
      );

      // Act
      const vm = await controller.getBatchCheckerPage(
        req,
        {},
        'OAT-2026-11A',
        undefined,
        undefined,
        '2026-11-01',
        '2026-01-01',
      );

      // Assert
      expect(vm.checkResult).toBeNull();
      expect(vm.checkError).toContain('cannot be earlier than the manufacturing date');
    });
  });

  describe('handleBatchCheck (POST)', () => {
    it('should call checkBatch and render check-batch view with verdict', async () => {
      // Arrange
      const req: any = { session: { user: { id: 7, role: 'consumer' } } };
      const res: any = { render: jest.fn() };

      // Act
      await controller.handleBatchCheck({ batchCode: 'OAT-2026-11A' }, req, res);

      // Assert
      expect(batchService.checkBatch).toHaveBeenCalled();
      expect(res.render).toHaveBeenCalledWith(
        'areas/food-safety/views/check-batch',
        expect.objectContaining({ checkResult: mockCheckOutcome }),
      );
    });
  });

  describe('getRegisterBatchPage & handleRegisterBatch', () => {
    it('should load selectable manufacturer products on GET register', async () => {
      // Arrange
      const req: any = { session: { user: { id: 2, role: 'manufacturer' } } };

      // Act
      const vm = await controller.getRegisterBatchPage(req);

      // Assert
      expect(batchService.getSelectableProducts).toHaveBeenCalledWith(req.session.user);
      expect(vm.products).toHaveLength(1);
    });

    it('should redirect with registered=true after creating a batch', async () => {
      // Arrange
      const req: any = { session: { user: { id: 2, role: 'manufacturer' } } };
      const res: any = { redirect: jest.fn(), render: jest.fn() };
      const dto = {
        productId: 10,
        batchCode: 'OAT-2026-12Z',
        manufacturingDate: '2026-11-10',
        expiryDate: '2027-08-10',
      };

      // Act
      await controller.handleRegisterBatch(dto, req, res);

      // Assert
      expect(batchService.createBatch).toHaveBeenCalledWith(dto, req.session.user);
      expect(res.redirect).toHaveBeenCalledWith('/safety/batches?registered=true');
    });

    it('should re-render register-batch view with error message if creation fails', async () => {
      // Arrange
      const req: any = { session: { user: { id: 2, role: 'manufacturer' } } };
      const res: any = { redirect: jest.fn(), render: jest.fn() };
      (batchService.createBatch as jest.Mock).mockRejectedValue(
        new Error('Batch code is already registered'),
      );

      // Act
      await controller.handleRegisterBatch(
        {
          productId: 10,
          batchCode: 'OAT-2026-11A',
          manufacturingDate: '2026-11-10',
          expiryDate: '2027-08-10',
        },
        req,
        res,
      );

      // Assert
      expect(res.render).toHaveBeenCalledWith(
        'areas/food-safety/views/register-batch',
        expect.objectContaining({ error: 'Batch code is already registered' }),
      );
    });
  });

  describe('handleUpdateFlag', () => {
    it('should redirect with flagged=true when inspector updates batch standing', async () => {
      // Arrange
      const req: any = { session: { user: { id: 3, name: 'Dr. Vance', role: 'inspector' } } };
      const res: any = { redirect: jest.fn() };

      // Act
      await controller.handleUpdateFlag(
        1,
        { flaggedStatus: 'recalled', flagReason: 'Seal defect found.' },
        req,
        res,
      );

      // Assert
      expect(batchService.updateBatchFlag).toHaveBeenCalledWith(
        1,
        { flaggedStatus: 'recalled', flagReason: 'Seal defect found.' },
        req.session.user,
      );
      expect(res.redirect).toHaveBeenCalledWith('/safety/batches?flagged=true');
    });

    it('should redirect with encoded error when flag update fails validation', async () => {
      // Arrange
      const req: any = { session: { user: { id: 3, role: 'inspector' } } };
      const res: any = { redirect: jest.fn() };
      (batchService.updateBatchFlag as jest.Mock).mockRejectedValue(
        new BadRequestException('Reason is required'),
      );

      // Act
      await controller.handleUpdateFlag(1, { flaggedStatus: 'recalled' }, req, res);

      // Assert
      expect(res.redirect).toHaveBeenCalledWith(
        expect.stringContaining('/safety/batches?error=Reason'),
      );
    });
  });
});
