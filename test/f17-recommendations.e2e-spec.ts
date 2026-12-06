// Feature F17: Better-Fit Food Recommendations (E2E Integration Test)
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureE2eApp } from './e2e-helper';

describe('Feature F17: Better-Fit Food Recommendations (E2E)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureE2eApp(app);
    await app.init();
  }, 30000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('requires authentication (401) and forbids manufacturer role (403) on /personal/recommendations', async () => {
    await request(app.getHttpServer()).get('/personal/recommendations').expect(401);

    const mfgAgent = request.agent(app.getHttpServer());
    await mfgAgent.get('/auth/switch-role/manufacturer').expect(302);
    await mfgAgent.get('/personal/recommendations').expect(403);
  });

  it('recommends higher-scoring same-category foods with ranking explanations', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.get('/auth/switch-role/consumer').expect(302);

    const res = await agent
      .get('/personal/recommendations?q=Coca-Cola')
      .expect(200);
    expect(res.text).toContain('Same-category filter locked to');
    expect(res.text).toContain('Beverages');
    expect(res.text).toContain('Food Quality Score');
    expect(res.text).not.toContain('<select');
    expect(res.text).toContain('role="combobox"');
  });

  it('supports live baseline food search API /personal/recommendations/search', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.get('/auth/switch-role/consumer').expect(302);

    const searchRes = await agent
      .get('/personal/recommendations/search?q=Coca-Cola&limit=5')
      .expect(200);

    expect(searchRes.body.query).toBe('Coca-Cola');
    expect(Array.isArray(searchRes.body.items)).toBe(true);
    expect(searchRes.body.items.length).toBeGreaterThanOrEqual(1);
    expect(searchRes.body.items[0].brand).toContain('Coca-Cola');
    expect(searchRes.body.items[0].name).toContain('Cola');
  });
});
