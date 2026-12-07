import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureE2eApp } from './e2e-helper';
import { CsrfGuard } from '../src/common/guards/csrf.guard';

describe('N5 community portal (E2E)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureE2eApp(app);
    app.useGlobalGuards(new CsrfGuard());
    await app.init();
  }, 30000);
  afterAll(async () => { if (app) await app.close(); });

  it('supports public feed, authenticated posts, reactions, expert replies and resolution', async () => {
    const server = app.getHttpServer();
    await request(server).get('/community/feed').expect(200);
    await request(server).get('/community/posts/new').expect(401);
    const consumer = request.agent(server);
    await consumer.get('/auth/switch-role/consumer').expect(302);
    const form = await consumer.get('/community/posts/new').expect(200);
    const token = /name="_csrf" value="([^"]+)"/.exec(form.text)?.[1];
    expect(token).toBeTruthy();
    const newPost = await consumer.post('/community/posts?_csrf=' + token)
      .field('kind','question').field('title','N5 test question')
      .field('body','What does this food ingredient mean?').field('tags','ingredients, test').expect(302);
    const url = newPost.headers.location;
    expect(url).toMatch(/^\/community\/posts\/\d+$/);
    const view = await consumer.get(url).expect(200);
    expect(view.text).toContain('N5 test question');
    await consumer.post(url + '/reaction').type('form').send({action:'add'}).expect(403);
    await consumer.post(url + '/reaction').type('form').send({_csrf:token,action:'add'}).expect(302);
    expect((await consumer.get(url)).text).toContain('1 likes');

    const expert = request.agent(server);
    await expert.get('/auth/switch-role/inspector').expect(302);
    const queue = await expert.get('/community/expert-queue').expect(200);
    expect(queue.text).toContain('N5 test question');
    const expertPage = await expert.get(url).expect(200);
    const expertToken = /name="_csrf" value="([^"]+)"/.exec(expertPage.text)?.[1];
    expect(expertToken).toBeTruthy();
    await expert.post(url+'/comments').type('form').send({_csrf:expertToken,body:'Read the product label for the declared ingredients.'}).expect(302);
    expect((await expert.get(url)).text).toContain('Verified expert');
    expect((await expert.get('/community/expert-queue')).text).not.toContain('N5 test question');
    await consumer.post(url+'/resolve').type('form').send({_csrf:token}).expect(302);
    expect((await consumer.get(url)).text).toContain('Resolved');
    await consumer.post(url+'/flag').type('form').send({_csrf:token,reason:'Please review this test post'}).expect(302);
    const admin = request.agent(server);
    await admin.get('/auth/switch-role/admin').expect(302);
    expect((await admin.get('/community/content-flags').expect(200)).text).toContain('Please review this test post');
  }, 30000);
});
