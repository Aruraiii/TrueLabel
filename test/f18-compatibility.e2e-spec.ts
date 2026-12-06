// Feature F18: Nutrition & Dietary Compatibility Checker (E2E Integration Test)
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureE2eApp } from './e2e-helper';

describe('Feature F18: Nutrition & Dietary Compatibility Checker (E2E)', () => {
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

  it('requires authentication (401) and forbids manufacturer role (403) on /personal/compatibility', async () => {
    await request(app.getHttpServer()).get('/personal/compatibility').expect(401);

    const mfgAgent = request.agent(app.getHttpServer());
    await mfgAgent.get('/auth/switch-role/manufacturer').expect(302);
    await mfgAgent.get('/personal/compatibility').expect(403);
  });

  it('renders dual-basis comparison and evaluates per_serving vs per_100g targets', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.get('/auth/switch-role/consumer').expect(302);

    const res = await agent.get('/personal/compatibility?basis=per_100g').expect(200);
    expect(res.text).toContain('Dual-basis nutrition evaluation');
    expect(res.text).toContain('Per 100');
    expect(res.text).toContain('Declared dietary tag cross-check');
  });
});
