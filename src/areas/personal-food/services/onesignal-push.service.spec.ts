// Feature F20: OneSignalPushService Unit Tests
import { OneSignalPushService } from './onesignal-push.service';

describe('OneSignalPushService (Unit Tests)', () => {
  let service: OneSignalPushService;
  const originalEnv = process.env;
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.ONESIGNAL_APP_ID;
    delete process.env.ONESIGNAL_REST_API_KEY;
    delete process.env.ONESIGNAL_API_URL;
    delete process.env.APP_BASE_URL;
    service = new OneSignalPushService();
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('should report unconfigured and skip push delivery when env keys are missing (Arrange-Act-Assert)', async () => {
    // Arrange
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy as any;

    // Act
    const configured = service.isConfigured();
    const res = await service.sendToUsers([1, 2], {
      title: 'Score dropped',
      message: 'Product score dropped by 10 points.',
      type: 'score_change',
      severity: 'warning',
    });

    // Assert
    expect(configured).toBe(false);
    expect(service.getPublicAppId()).toBeNull();
    expect(res).toEqual({
      attempted: 0,
      sent: 0,
      skipped: true,
      reason: 'not_configured',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('should skip delivery when recipient list has no valid positive user IDs', async () => {
    // Arrange
    process.env.ONESIGNAL_APP_ID = 'app-123';
    process.env.ONESIGNAL_REST_API_KEY = 'rest-key-456';
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy as any;

    // Act
    const res = await service.sendToUsers([0, -3, NaN], {
      title: 'Test',
      message: 'Test body',
      type: 'label_change',
      severity: 'info',
    });

    // Assert
    expect(res).toEqual({
      attempted: 0,
      sent: 0,
      skipped: true,
      reason: 'no_recipients',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('should send compliant OneSignal REST payload with deduplicated external_ids and Key auth header', async () => {
    // Arrange
    process.env.ONESIGNAL_APP_ID = 'app-123';
    process.env.ONESIGNAL_REST_API_KEY = 'rest-key-456';
    process.env.APP_BASE_URL = 'https://truelabel.example.com/';

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ id: 'os-notif-1' }),
    });
    global.fetch = fetchMock as any;

    // Act
    const res = await service.sendToUsers([7, 7, 12], {
      title: 'Product banned: Sample Soda',
      message: 'Sample Soda has been banned.',
      type: 'product_status',
      severity: 'critical',
      productId: 42,
      linkUrl: '/catalog/product/42',
      sourceRef: 'ban:42:2026-12-04',
    });

    // Assert
    expect(res).toEqual({
      attempted: 2,
      sent: 2,
      skipped: false,
      notificationIds: ['os-notif-1'],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.onesignal.com/notifications');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Key rest-key-456',
    });
    const parsedBody = JSON.parse(init.body);
    expect(parsedBody).toMatchObject({
      app_id: 'app-123',
      target_channel: 'push',
      include_aliases: {
        external_id: ['truelabel_user_7', 'truelabel_user_12'],
      },
      headings: { en: 'Product banned: Sample Soda' },
      contents: { en: 'Sample Soda has been banned.' },
      web_url: 'https://truelabel.example.com/catalog/product/42',
      priority: 10,
      web_push_topic: 'ban_42_2026-12-04',
      data: {
        type: 'product_status',
        severity: 'critical',
        productId: 42,
        linkUrl: '/catalog/product/42',
      },
    });
  });

  it('should omit web_url when APP_BASE_URL is not configured to prevent relative URL API rejections', () => {
    // Arrange
    process.env.ONESIGNAL_APP_ID = 'app-123';

    // Act
    const payload = service.buildPayload(['truelabel_user_5'], {
      title: 'Label update',
      message: 'Ingredients changed.',
      type: 'label_change',
      severity: 'info',
      linkUrl: '/catalog/product/9',
    });

    // Assert
    expect(payload.web_url).toBeUndefined();
    expect(payload.data.linkUrl).toBe('/catalog/product/9');
  });

  it('should chunk more than 2000 user recipients into multiple OneSignal requests', async () => {
    // Arrange
    process.env.ONESIGNAL_APP_ID = 'app-123';
    process.env.ONESIGNAL_REST_API_KEY = 'rest-key-456';
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ id: 'batch-id' }),
    });
    global.fetch = fetchMock as any;
    const ids = Array.from({ length: 2005 }, (_, i) => i + 1);

    // Act
    const res = await service.sendToUsers(ids, {
      title: 'Batch test',
      message: 'Testing chunking',
      type: 'score_change',
      severity: 'info',
    });

    // Assert
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.attempted).toBe(2005);
    expect(res.sent).toBe(2005);
  });

  it('should fail gracefully without throwing when OneSignal returns an HTTP error or network rejects', async () => {
    // Arrange
    process.env.ONESIGNAL_APP_ID = 'app-123';
    process.env.ONESIGNAL_REST_API_KEY = 'rest-key-456';
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ errors: ['Invalid app_id'] }),
    }) as any;

    // Act
    const httpErrRes = await service.sendTestNotification(9);

    // Assert
    expect(httpErrRes).toEqual({
      attempted: 1,
      sent: 0,
      skipped: false,
      reason: 'request_failed',
      notificationIds: [],
      error: 'Invalid app_id',
    });

    // Arrange network failure
    global.fetch = jest.fn().mockRejectedValue(new Error('Network timeout')) as any;

    // Act
    const netErrRes = await service.sendTestNotification(9);

    // Assert
    expect(netErrRes).toEqual({
      attempted: 1,
      sent: 0,
      skipped: false,
      reason: 'request_failed',
      notificationIds: [],
      error: 'Network timeout',
    });
  });
});
