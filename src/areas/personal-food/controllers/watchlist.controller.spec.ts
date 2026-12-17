// Feature F20: WatchlistController Unit Tests
import { Test, TestingModule } from '@nestjs/testing';
import { WatchlistController } from './watchlist.controller';
import { parsePostgresTimestampAsUtc } from '../../../config/database.config';
import { WatchlistService } from '../services/watchlist.service';
import { ScanHistoryService } from '../services/scan-history.service';
import { NotificationService } from '../services/notification.service';
import { PreferenceService } from '../services/preference.service';
import { OneSignalPushService } from '../services/onesignal-push.service';

describe('WatchlistController (Unit Tests)', () => {
  let controller: WatchlistController;
  let watchlistService: any;
  let scanHistoryService: any;
  let notificationService: any;
  let preferenceService: any;
  let oneSignalPushService: any;

  beforeEach(async () => {
    watchlistService = {
      getUserWatchlist: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        limit: 10,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      }),
      toggleWatch: jest.fn().mockResolvedValue({
        watching: true,
        itemId: 1,
        productName: 'Oat Milk',
      }),
      toggleMute: jest.fn().mockResolvedValue({ id: 1, isMuted: true }),
      updatePreferences: jest.fn().mockResolvedValue({ id: 1 }),
      removeItem: jest.fn().mockResolvedValue(undefined),
    };

    scanHistoryService = {
      getUserHistory: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        limit: 12,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      }),
      deleteEntry: jest.fn().mockResolvedValue(undefined),
    };

    notificationService = {
      syncExpiryAlertsForUser: jest.fn().mockResolvedValue(0),
      getUserNotifications: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        unreadCount: 0,
        page: 1,
        limit: 12,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      }),
      getUnreadCount: jest.fn().mockResolvedValue(0),
      markRead: jest.fn().mockResolvedValue({ id: 1, isRead: true }),
      markAllRead: jest.fn().mockResolvedValue(undefined),
      generateWeeklyDigestForUser: jest.fn().mockResolvedValue({
        generated: false,
        reason: 'empty_week',
        payload: null,
        notification: null,
      }),
    };

    preferenceService = {
      findOrCreate: jest.fn().mockResolvedValue({
        id: 1,
        userId: 5,
        weeklyDigestEnabled: true,
        lastDigestSentAt: null,
      }),
    };

    oneSignalPushService = {
      isConfigured: jest.fn().mockReturnValue(true),
      sendTestNotification: jest.fn().mockResolvedValue({
        attempted: 1,
        sent: 1,
        skipped: false,
        notificationIds: ['os-1'],
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [WatchlistController],
      providers: [
        { provide: WatchlistService, useValue: watchlistService },
        { provide: ScanHistoryService, useValue: scanHistoryService },
        { provide: NotificationService, useValue: notificationService },
        { provide: PreferenceService, useValue: preferenceService },
        { provide: OneSignalPushService, useValue: oneSignalPushService },
      ],
    }).compile();

    controller = module.get<WatchlistController>(WatchlistController);
  });

  it('getWatchlist should return paginated watchlist view model (Arrange-Act-Assert)', async () => {
    const req: any = { session: { user: { id: 5, role: 'consumer', name: 'Alice' } } };

    const vm = await controller.getWatchlist({ page: 1, limit: 10 }, req);

    expect(watchlistService.getUserWatchlist).toHaveBeenCalledWith(5, { page: 1, limit: 10 });
    expect(vm.activeNav).toBe('watchlist');
    expect(vm.weeklyDigestEnabled).toBe(true);
  });

  it('toggleWatch should reject unsafe external redirects and redirect to safe relative path', async () => {
    const req: any = { session: { user: { id: 5, role: 'consumer' } } };
    const res: any = { redirect: jest.fn() };

    await controller.toggleWatch(
      { productId: 9, redirectTo: 'https://evil.example.com' },
      req,
      res,
    );

    expect(watchlistService.toggleWatch).toHaveBeenCalledWith(5, 9);
    expect(res.redirect).toHaveBeenCalledWith(
      expect.stringMatching(/^\/personal\/watchlist\?success=/),
    );
  });

  it('getNotifications should sync expiry alerts and render inbox view model', async () => {
    const req: any = { session: { user: { id: 5, role: 'consumer' } } };

    const vm = await controller.getNotifications({ page: 1, limit: 12 }, req, undefined, 'empty_week');

    expect(notificationService.syncExpiryAlertsForUser).toHaveBeenCalledWith(5);
    expect(vm.digestFeedbackEmpty).toBe(true);
    expect(vm.digestFeedback).toContain('empty weeks send nothing');
  });

  it('triggerDigestPreview should redirect with digest reason query param', async () => {
    const req: any = { session: { user: { id: 5, role: 'consumer' } } };
    const res: any = { redirect: jest.fn() };

    await controller.triggerDigestPreview(req, res);

    expect(notificationService.generateWeeklyDigestForUser).toHaveBeenCalledWith(5);
    expect(res.redirect).toHaveBeenCalledWith('/personal/notifications?digest=empty_week');
  });

  it('optimistic JSON POST actions return JSON instead of redirecting when Accept: application/json', async () => {
    const req: any = {
      session: { user: { id: 5, role: 'consumer' } },
      headers: { accept: 'application/json' },
    };
    const res: any = { json: jest.fn(), redirect: jest.fn() };

    await controller.toggleWatch({ productId: 9 }, req, res);
    expect(res.json).toHaveBeenCalledWith({
      ok: true,
      watching: true,
      itemId: 1,
      productName: 'Oat Milk',
    });

    await controller.toggleMute(1, req, res);
    expect(res.json).toHaveBeenCalledWith({
      ok: true,
      id: 1,
      isMuted: true,
    });

    await controller.markRead(1, req, res);
    expect(res.json).toHaveBeenCalledWith({ ok: true, id: 1, isRead: true });

    await controller.markAllRead(req, res);
    expect(res.json).toHaveBeenCalledWith({ ok: true, unreadCount: 0 });
    expect(res.redirect).not.toHaveBeenCalled();
  });

  it('sendTestPush should dispatch OneSignal test push and return JSON or safe redirect', async () => {
    const jsonReq: any = {
      session: { user: { id: 5, role: 'consumer' } },
      headers: { accept: 'application/json' },
    };
    const jsonRes: any = { json: jest.fn(), redirect: jest.fn() };

    await controller.sendTestPush({}, jsonReq, jsonRes);
    expect(oneSignalPushService.sendTestNotification).toHaveBeenCalledWith(5);
    expect(jsonRes.json).toHaveBeenCalledWith({
      ok: true,
      attempted: 1,
      sent: 1,
      skipped: false,
      notificationIds: ['os-1'],
    });

    const htmlReq: any = {
      session: { user: { id: 5, role: 'consumer' } },
      headers: {},
    };
    const htmlRes: any = { json: jest.fn(), redirect: jest.fn() };

    await controller.sendTestPush(
      { redirectTo: 'https://evil.example.com' },
      htmlReq,
      htmlRes,
    );
    expect(htmlRes.redirect).toHaveBeenCalledWith(
      '/personal/watchlist?saved=push_test_sent',
    );
  });

  it('getNotifications should format alert timestamps without UTC shift and expose ISO timestamps', async () => {
    const exactUtc = new Date('2026-12-17T15:47:00.000Z');
    notificationService.getUserNotifications.mockResolvedValue({
      items: [
        {
          id: 9,
          type: 'score_change',
          severity: 'warning',
          title: 'Score updated',
          message: 'Score changed.',
          createdAt: '2026-12-17 15:47:00',
          isRead: false,
        },
      ],
      total: 1,
      unreadCount: 1,
      page: 1,
      limit: 12,
      totalPages: 1,
    });
    preferenceService.findOrCreate.mockResolvedValue({
      id: 1,
      userId: 5,
      weeklyDigestEnabled: true,
      lastDigestSentAt: exactUtc,
    });

    const req: any = { session: { user: { id: 5, role: 'consumer' } } };
    const vm = await controller.getNotifications({}, req);

    expect(vm.items[0].createdAtIso).toBe('2026-12-17T15:47:00.000Z');
    expect(vm.items[0].createdAtFormatted).not.toContain('UTC');
    expect(vm.lastDigestIso).toBe('2026-12-17T15:47:00.000Z');
    expect(parsePostgresTimestampAsUtc('2026-12-17 15:47:00.123456').toISOString()).toBe(
      '2026-12-17T15:47:00.123Z',
    );
  });

  it('getScanHistory should prefer checkedAtEpoch over shifted checkedAt timestamps', async () => {
    const trueEpoch = Date.UTC(2026, 11, 17, 14, 2, 0);
    scanHistoryService.getUserHistory.mockResolvedValue({
      items: [
        {
          id: 11,
          productId: 1,
          barcode: '7394376311482',
          productName: 'Barista Edition Oat Drink',
          checkType: 'barcode_lookup',
          resultStatus: 'caution',
          checkedAtEpoch: trueEpoch,
          checkedAt: new Date(trueEpoch + 6 * 60 * 60 * 1000),
        },
      ],
      total: 1,
      page: 1,
      limit: 12,
      totalPages: 1,
    });

    const req: any = { session: { user: { id: 5, role: 'consumer' } } };
    const vm = await controller.getScanHistory({}, req);

    expect(vm.items[0].checkedAtIso).toBe('2026-12-17T14:02:00.000Z');
    expect(vm.items[0].checkedAtFormatted).not.toContain('UTC');
  });
});
