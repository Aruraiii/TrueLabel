// Feature F20: Watchlist, Scan History, Change Alerts & Weekly Digest (E2E Integration Test)
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureE2eApp } from './e2e-helper';

describe('Personal Food Watchlist, History & Alerts (E2E Integration Test - F20)', () => {
  let app: INestApplication;
  const origAppId = process.env.ONESIGNAL_APP_ID;
  const origApiKey = process.env.ONESIGNAL_REST_API_KEY;

  beforeAll(async () => {
    delete process.env.ONESIGNAL_APP_ID;
    delete process.env.ONESIGNAL_REST_API_KEY;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureE2eApp(app);
    await app.init();
  }, 30000);

  afterAll(async () => {
    if (origAppId !== undefined) process.env.ONESIGNAL_APP_ID = origAppId;
    if (origApiKey !== undefined) process.env.ONESIGNAL_REST_API_KEY = origApiKey;
    if (app) {
      await app.close();
    }
  });

  it('should require authentication (401) for F20 endpoints when signed out', async () => {
    await request(app.getHttpServer()).get('/personal/watchlist').expect(401);
    await request(app.getHttpServer()).get('/personal/history').expect(401);
    await request(app.getHttpServer()).get('/personal/notifications').expect(401);
    await request(app.getHttpServer()).post('/personal/push/test').expect(401);
  });

  it('should forbid manufacturer accounts (403) from accessing consumer watchlist & alerts', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.get('/auth/switch-role/manufacturer').expect(302);

    await agent.get('/personal/watchlist').expect(403);
    await agent.get('/personal/history').expect(403);
    await agent.get('/personal/notifications').expect(403);
    await agent.post('/personal/push/test').expect(403);
  });

  it('should record scan history on product lookup, support watchlist toggle/mute, and skip empty-week digests', async () => {
    const agent = request.agent(app.getHttpServer());

    const guestHomeRes = await agent.get('/').expect(200);
    expect(guestHomeRes.headers['cache-control']).toBe(
      'public, no-cache, must-revalidate',
    );
    expect(guestHomeRes.headers['vary']).toBe('Cookie');

    await agent.get('/auth/switch-role/consumer').expect(302);
    const consumerHomeRes = await agent.get('/').expect(200);
    expect(consumerHomeRes.headers['cache-control']).toBe(
      'private, no-store, no-cache, must-revalidate',
    );
    expect(consumerHomeRes.text).toContain('Dietary Profile');

    // 1. Visiting a product dossier directly without barcode scanning must not log scan history
    const directDetailRes = await agent.get('/catalog/product/1').expect(200);
    expect(directDetailRes.text).toContain('Watch food');

    const emptyHistoryRes = await agent.get('/personal/history').expect(200);
    expect(emptyHistoryRes.text).toContain('Scan history (0)');

    // 2. Resolve Oatly product via barcode lookup (creates a single barcode_lookup history entry, no duplicate product_view)
    const barcodeRes = await agent
      .get('/catalog/barcode/7394376311482')
      .expect(302);
    const productPath = barcodeRes.header.location as string;
    const match = /\/catalog\/product\/(\d+)/.exec(productPath);
    expect(match).not.toBeNull();
    const productId = Number(match![1]);

    const detailRes = await agent.get(productPath).expect(200);
    expect(detailRes.text).toContain('Watch food');

    // 3. Verify Scan History shows exactly one Barcode scan check and no Dossier check
    const historyRes = await agent.get('/personal/history').expect(200);
    expect(historyRes.text).toContain('Scan history (1)');
    expect(historyRes.text).toContain('Barista Edition Oat Drink');
    expect(historyRes.text).toContain('7394376311482');
    expect(historyRes.text).toContain('Barcode scan');
    expect(historyRes.text).not.toContain('Barcode lookup matched');

    // 3. Toggle product onto Watchlist
    await agent
      .post('/personal/watchlist/toggle')
      .send({ productId, redirectTo: '/personal/watchlist' })
      .expect(302);

    const watchRes = await agent.get('/personal/watchlist').expect(200);
    expect(watchRes.text).toContain('Barista Edition Oat Drink');
    expect(watchRes.text).toContain('Alerts active');

    // 4. Enable weekly digest in profile and verify empty-week digest sends nothing
    await agent
      .post('/personal/profile')
      .send({ weeklyDigestEnabled: 'true' })
      .expect(302);

    const digestRes = await agent
      .post('/personal/notifications/digest-preview')
      .expect(302);
    expect(digestRes.header.location).toContain('digest=empty_week');

    const inboxRes = await agent
      .get('/personal/notifications?digest=empty_week')
      .expect(200);
    expect(inboxRes.text).toContain('empty weeks send nothing');

    // 5. Verify optimistic JSON POST & cache header boundaries
    const publicRes = await request(app.getHttpServer()).get('/catalog').expect(200);
    expect(publicRes.headers['cache-control']).toBe(
      'public, max-age=30, stale-while-revalidate=120',
    );

    const privateWatchRes = await agent.get('/personal/watchlist').expect(200);
    expect(privateWatchRes.headers['cache-control']).toBe(
      'private, no-store, no-cache, must-revalidate',
    );

    const jsonToggleRes = await agent
      .post('/personal/watchlist/toggle')
      .set('Accept', 'application/json')
      .send({ productId })
      .expect(201);
    expect(jsonToggleRes.body).toMatchObject({ ok: true, watching: false });

    const pushTestRes = await agent
      .post('/personal/push/test')
      .set('Accept', 'application/json')
      .send({})
      .expect(201);
    expect(pushTestRes.body).toMatchObject({
      ok: false,
      skipped: true,
      reason: 'not_configured',
    });
  });
});
