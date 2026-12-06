// Feature N4: Overall Diet Plan Generator (E2E Integration Test)
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureE2eApp } from './e2e-helper';

describe('Feature N4: Overall Diet Plan Generator (E2E)', () => {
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

  it('requires login (401) and forbids manufacturer role (403) on /diet/plans', async () => {
    await request(app.getHttpServer()).get('/diet/plans').expect(401);

    const mfgAgent = request.agent(app.getHttpServer());
    await mfgAgent.get('/auth/switch-role/manufacturer').expect(302);
    await mfgAgent.get('/diet/plans').expect(403);
  });

  it('enforces underage gate (<18 blocked) then generates 7-day plan, swaps meal, and updates adherence', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.get('/auth/switch-role/consumer').expect(302);

    // 1. Minor user blocked with professional consultation advisory
    await agent
      .post('/personal/profile')
      .send({
        age: 16,
        gender: 'male',
        heightCm: 170,
        weightKg: 62,
        activityLevel: 'moderate',
      })
      .expect(302);

    const minorPage = await agent.get('/diet/plans').expect(200);
    expect(minorPage.headers['cache-control']).toBe(
      'private, no-store, no-cache, must-revalidate',
    );
    expect(minorPage.text).toContain('Consult a healthcare professional');

    const blockedGen = await agent
      .post('/diet/plans/generate')
      .send({ goal: 'maintenance' })
      .expect(302);
    expect(blockedGen.header.location).toContain('error=');

    // 2. Adult profile generates 7-day conflict-free plan
    await agent
      .post('/personal/profile')
      .send({
        age: 26,
        gender: 'male',
        heightCm: 176,
        weightKg: 72,
        activityLevel: 'moderate',
      })
      .expect(302);

    const genRes = await agent
      .post('/diet/plans/generate')
      .send({ goal: 'maintenance' })
      .expect(302);
    const planLoc = genRes.header.location as string;
    const match = /\/diet\/plans\/(\d+)/.exec(planLoc);
    expect(match).not.toBeNull();
    const planId = Number(match![1]);

    const detailRes = await agent.get(`/diet/plans/${planId}`).expect(200);
    expect(detailRes.text).toContain('Mifflin-St Jeor');
    expect(detailRes.text).toContain('Day 1 schedule');

    const itemMatch = /\/diet\/plans\/\d+\/items\/(\d+)\/toggle/.exec(detailRes.text);
    expect(itemMatch).not.toBeNull();
    const itemId = Number(itemMatch![1]);

    // 3. Meal completion toggles and updates adherence
    await agent.post(`/diet/plans/${planId}/items/${itemId}/toggle`).expect(302);
    const updatedDetail = await agent.get(`/diet/plans/${planId}`).expect(200);
    expect(updatedDetail.text).toContain('Completed');

    // 4. Swap candidates respect profile & ±15% tolerance
    const swapRes = await agent
      .get(`/diet/plans/${planId}/items/${itemId}/swap`)
      .expect(200);
    expect(swapRes.text).toContain('Swap Breakfast');
    expect(swapRes.text).toContain('15%');
  });
});
