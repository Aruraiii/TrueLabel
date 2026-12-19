import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureE2eApp } from './e2e-helper';
import { CsrfGuard } from '../src/common/guards/csrf.guard';
import { FoodProduct } from '../src/areas/food-catalog/models/food-product.entity';
import { FoodReview } from '../src/areas/community/models/food-review.entity';
import { FoodReport } from '../src/areas/community/models/food-report.entity';
import { User } from '../src/areas/identity/models/user.entity';
import { Notification } from '../src/areas/personal-food/models/notification.entity';
import { ModerationAction } from '../src/areas/community/models/moderation-action.entity';

describe('Sprint 3 community workflows', () => {
  let app: INestApplication;
  let db: DataSource;
  let productId: number;
  const csrf = (html: string) => /name="_csrf" value="([^"]+)"/.exec(html)?.[1];
  async function login(role: string) {
    const client = request.agent(app.getHttpServer());
    await client.get('/auth/switch-role/' + role).expect(302);
    return client;
  }
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureE2eApp(app);
    app.useGlobalGuards(new CsrfGuard());
    await app.init();
    db = app.get(DataSource);
    productId = (await db.getRepository(FoodProduct).save({
      name: 'Sample milk', brand: 'Test', category: 'Dairy', barcode: 'F12F14',
    })).id;
  }, 30000);
  afterAll(async () => { await app?.close(); });

  it('F12 flags, hides, notifies, audits and restores a product review', async () => {
    const consumer = await login('consumer');
    const admin = await login('admin');
    const author = await db.getRepository(User).findOneByOrFail({ role: 'consumer' });
    const review = await db.getRepository(FoodReview).save({
      productId, userId: author.id, rating: 4, comment: 'Unique moderation sample',
    });
    const url = '/community/products/' + productId + '/reviews';
    const token = csrf((await admin.get(url).expect(200)).text);
    await admin.post('/community/reviews/' + review.id + '/flag').type('form')
      .send({ _csrf: token, reason: 'Investigate spam' }).expect(302);
    await consumer.get('/community/content-flags').expect(403);
    const queue = await admin.get('/community/content-flags').expect(200);
    expect(queue.text).toContain('Unique moderation sample');
    const path = /\/community\/content-flags\/\d+\/moderate/.exec(queue.text)[0];
    await admin.post(path).type('form').send({ _csrf: token, action: 'hide' }).expect(400);
    await admin.post(path).type('form').send({ _csrf: token, action: 'hide', note: 'Repeated advertising' }).expect(302);
    expect((await consumer.get(url)).text).not.toContain('Unique moderation sample');
    expect(await db.getRepository(Notification).countBy({ userId: author.id, type: 'moderation' })).toBe(1);
    await admin.post(path).type('form').send({ _csrf: token, action: 'restore', note: 'Appeal accepted' }).expect(302);
    expect((await consumer.get(url)).text).toContain('Unique moderation sample');
    expect(await db.getRepository(ModerationAction).countBy({ targetId: review.id, target: 'review' })).toBe(2);
  });

  it('F14 enforces ordered decisions and renders the reporter timeline', async () => {
    const reporter = await login('consumer');
    const inspector = await login('inspector');
    const user = await db.getRepository(User).findOneByOrFail({ role: 'consumer' });
    const report = await db.getRepository(FoodReport).save({
      userId: user.id, productId, referenceNumber: 'TL-F14', category: 'spoiled',
      description: 'Milk spoiled before expiry', purchasePlace: 'Shop',
    });
    const token = csrf((await inspector.get('/community/reports/queue').expect(200)).text);
    const step = (status: string) => inspector.post('/community/reports/' + report.id + '/status')
      .type('form').send({ _csrf: token, status, note: 'Case update ' + status });
    await step('resolved').expect(400);
    for (const status of ['investigating','confirmed','resolved']) await step(status).expect(302);
    await step('dismissed').expect(400);
    const mine = await reporter.get('/community/reports/mine').expect(200);
    expect(mine.text).toContain('Case update confirmed');
    expect(mine.text).toContain('Case update resolved');
    const second = await db.getRepository(FoodReport).save({
      userId: user.id, productId, referenceNumber: 'TL-REJECT', category: 'damaged',
      description: 'Reported damaged seal', purchasePlace: 'Market',
    });
    for (const status of ['investigating', 'dismissed', 'resolved']) {
      await inspector.post('/community/reports/' + second.id + '/status').type('form')
        .send({ _csrf: token, status, note: 'Seal verified intact' })
        .expect(status === 'resolved' ? 400 : 302);
    }
    expect((await reporter.get('/community/reports/mine')).text).toContain('Rejected');
  });
});
