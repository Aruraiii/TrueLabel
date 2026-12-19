// Feature F08: Food recall and safety alerts (RecallController Unit Tests)
import { RecallController } from './recall.controller';
import { RecallService } from '../services/recall.service';

describe('RecallController (Feature F08 Unit Tests)', () => {
  let controller: RecallController;
  let recallService: jest.Mocked<RecallService>;

  const mockInspector = { id: 3, name: 'Dr. Marcus Vance', role: 'inspector' };

  const makeMockRes = () => {
    const res: any = {};
    res.redirect = jest.fn().mockReturnValue(res);
    res.status = jest.fn().mockReturnValue(res);
    res.render = jest.fn().mockReturnValue(res);
    return res;
  };

  beforeEach(() => {
    recallService = {
      getAlertsPaginated: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        limit: 10,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      }),
      getStatistics: jest.fn().mockResolvedValue({
        total: 5,
        open: 4,
        closed: 1,
        criticalOpen: 2,
        recallsOpen: 2,
        advisoriesOpen: 2,
      }),
      getSelectableProducts: jest.fn().mockResolvedValue([
        { id: 10, name: 'Silk Almond Milk', brand: 'Silk', barcode: '025293000988' },
      ]),
      issueAlert: jest.fn(),
      closeAlert: jest.fn(),
      getOpenAlertsForProduct: jest.fn(),
    } as any;

    controller = new RecallController(recallService);
  });

  describe('getAlertsPage', () => {
    it('returns paginated alerts, stats, and issued success flash message', async () => {
      const req: any = { session: { user: mockInspector } };

      const vm = await controller.getAlertsPage(
        { q: 'silk', status: 'open', severity: 'critical', page: 2, limit: 10 },
        req,
        'RCL-20261219-ABCD',
      );

      expect(recallService.getAlertsPaginated).toHaveBeenCalledWith(
        expect.objectContaining({
          q: 'silk',
          status: 'open',
          severity: 'critical',
          alertType: 'all',
          page: 2,
          limit: 10,
        }),
      );
      expect(vm.activeNav).toBe('alerts');
      expect(vm.success).toContain('RCL-20261219-ABCD');
      expect(vm.stats.open).toBe(4);
      expect(vm.selectedSeverity).toBe('critical');
    });

    it('returns closed confirmation and decoded error query messages', async () => {
      const req: any = { session: {} };

      const vm = await controller.getAlertsPage({}, req, undefined, 'true', 'Already%20closed');

      expect(vm.user).toBeNull();
      expect(vm.success).toContain('audit history has been preserved');
      expect(vm.error).toBe('Already closed');
    });
  });

  describe('getIssueAlertPage', () => {
    it('prefills productId, batchCode, and sourceReportRef from F14 report queue link', async () => {
      const req: any = { session: { user: mockInspector } };

      const vm = await controller.getIssueAlertPage(
        req,
        '10',
        'SLK-2026-10R',
        'TL-20261118-001',
      );

      expect(vm.products).toHaveLength(1);
      expect(vm.formData).toEqual({
        productId: 10,
        batchCode: 'SLK-2026-10R',
        sourceReportRef: 'TL-20261118-001',
        alertType: 'recall',
        severity: 'critical',
      });
    });
  });

  describe('handleIssueAlert', () => {
    it('redirects to alerts docket with reference code on success', async () => {
      const req: any = { session: { user: mockInspector } };
      const res = makeMockRes();
      recallService.issueAlert.mockResolvedValue({ referenceCode: 'RCL-20261219-A1B2' } as any);

      await controller.handleIssueAlert(
        {
          productId: 10,
          alertType: 'recall',
          severity: 'critical',
          title: 'Recall test',
          reason: 'Detailed contamination reason.',
        },
        req,
        res,
      );

      expect(res.redirect).toHaveBeenCalledWith('/safety/alerts?issued=RCL-20261219-A1B2');
    });

    it('re-renders form with 400 status and error message on failure', async () => {
      const req: any = { session: { user: mockInspector } };
      const res = makeMockRes();
      recallService.issueAlert.mockRejectedValue(new Error('Invalid affected date range'));

      await controller.handleIssueAlert(
        {
          productId: 10,
          alertType: 'recall',
          severity: 'warning',
          title: 'Bad dates',
          reason: 'Reason text here.',
        },
        req,
        res,
      );

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.render).toHaveBeenCalledWith(
        'areas/food-safety/views/issue-alert',
        expect.objectContaining({
          error: 'Invalid affected date range',
          products: expect.any(Array),
        }),
      );
    });
  });

  describe('handleCloseAlert', () => {
    it('redirects with closed=true on success and encoded error on failure', async () => {
      const req: any = { session: { user: mockInspector } };
      const resSuccess = makeMockRes();
      recallService.closeAlert.mockResolvedValue({ status: 'closed' } as any);

      await controller.handleCloseAlert(12, { closureNote: 'Cleared by lab.' }, req, resSuccess);
      expect(resSuccess.redirect).toHaveBeenCalledWith('/safety/alerts?closed=true');

      const resErr = makeMockRes();
      recallService.closeAlert.mockRejectedValue(new Error('Alert is already closed'));
      await controller.handleCloseAlert(12, { closureNote: 'Duplicate close' }, req, resErr);
      expect(resErr.redirect).toHaveBeenCalledWith(
        '/safety/alerts?error=Alert%20is%20already%20closed',
      );
    });
  });
});
