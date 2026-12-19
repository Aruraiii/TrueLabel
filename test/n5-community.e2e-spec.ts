import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureE2eApp } from './e2e-helper';
import { CsrfGuard } from '../src/common/guards/csrf.guard';

describe('N5 & F12 community portal (E2E)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureE2eApp(app);
    app.useGlobalGuards(new CsrfGuard());
    await app.init();
  }, 30000);

  afterAll(async () => {
    if (app) await app.close();
  });

  it('supports public feed, search, reactions, expert replies, resolution, and F12 flag moderation', async () => {
    const server = app.getHttpServer();
    await request(server).get('/community/feed').expect(200);
    await request(server).get('/community/posts/new').expect(401);

    const consumer = request.agent(server);
    await consumer.get('/auth/switch-role/consumer').expect(302);
    const searchProducts = await consumer.get('/community/products/search?q=').expect(200);
    expect(Array.isArray(searchProducts.body.items)).toBe(true);
    const form = await consumer.get('/community/posts/new').expect(200);
    expect(form.text).toContain('data-food-picker');
    const token = /name="_csrf" value="([^"]+)"/.exec(form.text)?.[1];
    expect(token).toBeTruthy();

    const newPost = await consumer
      .post('/community/posts?_csrf=' + token)
      .field('kind', 'question')
      .field('title', 'N5 test question')
      .field('body', 'What does this food ingredient mean?')
      .field('tags', 'ingredients, test')
      .expect(302);
    const redirectLocation = newPost.headers.location;
    expect(redirectLocation).toMatch(/^\/community\/posts\/\d+\?created=1$/);
    const url = redirectLocation.split('?')[0];

    const view = await consumer.get(redirectLocation).expect(200);
    expect(view.text).toContain('Your post is now published in the community feed.');
    expect(view.text).toContain('N5 test question');

    const searchFeed = await request(server).get('/community/feed?q=N5%20test').expect(200);
    expect(searchFeed.text).toContain('N5 test question');

    await consumer.post(url + '/reaction').type('form').send({ action: 'add' }).expect(403);
    await consumer
      .post(url + '/reaction')
      .type('form')
      .send({ _csrf: token, action: 'add', returnTo: '/community/feed?sort=top' })
      .expect(302)
      .expect('Location', '/community/feed?sort=top');
    expect((await consumer.get(url)).text).toContain('1 like');

    // Optimistic JSON reaction toggle (no redirect / no scroll jump)
    const jsonUnlike = await consumer
      .post(url + '/reaction')
      .set('Accept', 'application/json')
      .set('x-csrf-token', token!)
      .send({ action: 'remove' })
      .expect(201);
    expect(jsonUnlike.body).toEqual(
      expect.objectContaining({ ok: true, liked: false, reactionCount: 0 }),
    );
    const jsonLike = await consumer
      .post(url + '/reaction')
      .set('Accept', 'application/json')
      .set('x-csrf-token', token!)
      .send({ action: 'add' })
      .expect(201);
    expect(jsonLike.body).toEqual(
      expect.objectContaining({ ok: true, liked: true, reactionCount: 1 }),
    );

    const topFeed = await consumer.get('/community/feed?sort=top').expect(200);
    expect(topFeed.text).toContain('N5 test question');
    expect(topFeed.text).toContain('data-optimistic-reaction=');

    const expert = request.agent(server);
    await expert.get('/auth/switch-role/inspector').expect(302);
    const queue = await expert.get('/community/expert-queue').expect(200);
    expect(queue.text).toContain('N5 test question');

    const expertPage = await expert.get(url).expect(200);
    const expertToken = /name="_csrf" value="([^"]+)"/.exec(expertPage.text)?.[1];
    expect(expertToken).toBeTruthy();

    await expert
      .post(url + '/comments')
      .type('form')
      .send({
        _csrf: expertToken,
        body: 'Read the product label for the declared ingredients.',
      })
      .expect(302);
    const threadAfterExpert = await expert.get(url).expect(200);
    expect(threadAfterExpert.text).toContain('Verified expert');
    expect((await expert.get('/community/expert-queue')).text).not.toContain('N5 test question');

    // Consumer posts a cascading nested reply under the expert comment
    const parentIdMatch = /name="parentCommentId" value="(\d+)"/.exec(threadAfterExpert.text);
    expect(parentIdMatch).toBeTruthy();
    await consumer
      .post(url + '/comments')
      .type('form')
      .send({
        _csrf: token,
        parentCommentId: parentIdMatch![1],
        body: 'Thank you, checked the back panel!',
      })
      .expect(302);
    const threadWithNested = await consumer.get(url).expect(200);
    expect(threadWithNested.text).toContain('Thank you, checked the back panel!');
    expect(threadWithNested.text).toContain('1 nested reply');

    await consumer.post(url + '/resolve').type('form').send({ _csrf: token }).expect(302);
    expect((await consumer.get(url)).text).toContain('Resolved');

    const flagRes = await consumer
      .post(url + '/flag')
      .type('form')
      .send({ _csrf: token, reason: 'Please review this test post' })
      .expect(302);
    expect(flagRes.headers.location).toContain('reported=1');

    const admin = request.agent(server);
    await admin.get('/auth/switch-role/admin').expect(302);
    const flagsPage = await admin.get('/community/content-flags').expect(200);
    expect(flagsPage.text).toContain('Please review this test post');
    expect(flagsPage.text).toContain('N5 test question');

    const adminToken = /name="_csrf" value="([^"]+)"/.exec(flagsPage.text)?.[1];
    const flagIdMatch = /\/community\/content-flags\/(\d+)\/moderate/.exec(flagsPage.text);
    expect(adminToken).toBeTruthy();
    expect(flagIdMatch).toBeTruthy();

    // Admin hides flagged post and verifies it disappears from public feed
    await admin
      .post(`/community/content-flags/${flagIdMatch![1]}/moderate?status=pending`)
      .type('form')
      .send({ _csrf: adminToken, action: 'hide', note: 'Reviewed community guidelines' })
      .expect(302);
    expect((await request(server).get('/community/feed')).text).not.toContain('N5 test question');

    // Admin restores post from resolved queue
    await admin
      .post(`/community/content-flags/${flagIdMatch![1]}/moderate?status=resolved`)
      .type('form')
      .send({ _csrf: adminToken, action: 'restore', note: 'Reviewed community guidelines' })
      .expect(302);
    expect((await request(server).get('/community/feed')).text).toContain('N5 test question');
  }, 30000);
});
