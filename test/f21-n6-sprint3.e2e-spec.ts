// Features F21 & N6: Formulation Version Tracking & Health Blog/Vlog (E2E)
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { SeedService } from '../src/config/seed.service';
import { CatalogService } from '../src/areas/food-catalog/services/catalog.service';
import { BlogService } from '../src/areas/content/services/blog.service';
import { configureE2eApp } from './e2e-helper';

describe('Sprint 3 Member A: F21 Formulation Versions & N6 Blog/Vlog (E2E)', () => {
  let app: INestApplication;
  let catalogService: CatalogService;
  let blogService: BlogService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureE2eApp(app);
    await app.init();

    const seedService = moduleFixture.get(SeedService);
    await seedService.runSeed();
    catalogService = moduleFixture.get(CatalogService);
    blogService = moduleFixture.get(BlogService);
  }, 45000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  describe('Feature F21: Formulation & Label Change Tracking', () => {
    it('records v1 on create, v2 on edit without overwriting old snapshots, and renders diff view', async () => {
      // Create product as manufacturer
      const created = await catalogService.create(
        {
          name: 'Versioned Oat Cereal',
          brand: 'PureGrain',
          category: 'Grains',
          barcode: '8901234567891',
          servingSize: 40,
          servingUnit: 'g',
          dietaryTags: ['Vegan'],
          ingredients: [
            { name: 'Whole Oats', isAllergen: false, hazardLevel: 'safe' },
            { name: 'Cane Sugar', isAllergen: false, hazardLevel: 'safe' },
          ],
          nutritionFacts: [
            { nutrient: 'Energy', amountPer100g: 370, unit: 'kcal' },
            { nutrient: 'Sugars', amountPer100g: 8, unit: 'g' },
          ],
        },
        2,
      );

      // Update product with a new allergen & higher sugar
      await catalogService.update(
        created.id,
        {
          changeSummary: 'Added soy lecithin emulsifier',
          ingredients: [
            { name: 'Whole Oats', isAllergen: false, hazardLevel: 'safe' },
            { name: 'Cane Sugar', isAllergen: false, hazardLevel: 'safe' },
            {
              name: 'Soy Lecithin',
              isAllergen: true,
              allergenType: 'Soy',
              additiveCode: 'E322',
              hazardLevel: 'caution',
            },
          ],
          nutritionFacts: [
            { nutrient: 'Energy', amountPer100g: 380, unit: 'kcal' },
            { nutrient: 'Sugars', amountPer100g: 12, unit: 'g' },
          ],
        },
        { id: 2, role: 'manufacturer' },
      );

      // Verify /catalog/product/:id/versions renders comparison & highlights new allergen
      const res = await request(app.getHttpServer())
        .get(`/catalog/product/${created.id}/versions`)
        .expect(200);

      expect(res.text).toContain('Formulation &amp; label history');
      expect(res.text).toContain('Compare versions v1 to v2');
      expect(res.text).toContain('Soy Lecithin');
      expect(res.text).toContain('New allergens introduced');
      expect(res.text).toContain('Added soy lecithin emulsifier');
    });
  });

  describe('Feature N6: Health & Food Blog/Vlog', () => {
    it('renders public blog feed and article/video detail pages with related foods', async () => {
      const feedRes = await request(app.getHttpServer()).get('/blog').expect(200);
      expect(feedRes.text).toContain('Health &amp; food blog');
      expect(feedRes.text).toContain('How to Compare Packaged Foods Per 100g');

      const videoRes = await request(app.getHttpServer())
        .get('/blog/post/video-guide-scanning-barcodes-allergen-warnings')
        .expect(200);
      expect(videoRes.text).toContain('https://www.youtube-nocookie.com/embed/E8ALHdqVbfQ');
      expect(videoRes.text).toContain('Related catalog foods');
    });

    it('restricts /blog/admin to admin role only', async () => {
      await request(app.getHttpServer()).get('/blog/admin').expect(401);

      const consumerAgent = request.agent(app.getHttpServer());
      await consumerAgent.get('/auth/switch-role/consumer').expect(302);
      await consumerAgent.get('/blog/admin').expect(403);

      const adminAgent = request.agent(app.getHttpServer());
      await adminAgent.get('/auth/switch-role/admin').expect(302);
      const adminRes = await adminAgent.get('/blog/admin').expect(200);
      expect(adminRes.text).toContain('Blog &amp; vlog editorial');
    });

    it('auto-publishes scheduled posts once scheduledAt has elapsed and blocks disallowed video hosts', async () => {
      // Disallowed video host rejected
      await expect(
        blogService.createPost(
          {
            title: 'Invalid Embed Test',
            summary: 'Test',
            body: 'Body',
            postType: 'video',
            rawVideoUrl: 'https://malicious.example.net/video',
          },
          { id: 1, name: 'Admin' },
        ),
      ).rejects.toThrow();

      // Scheduled post in the past auto-publishes
      const post = await blogService.createPost(
        {
          title: 'Scheduled Auto-Publish Guide',
          summary: 'Auto publish verification',
          body: 'This scheduled post should publish immediately when scheduledAt is in the past.',
          postType: 'article',
          status: 'scheduled',
          scheduledAt: new Date(Date.now() - 60_000).toISOString(),
        },
        { id: 1, name: 'Admin' },
      );

      expect(post.status).toBe('published');
      const detailRes = await request(app.getHttpServer())
        .get(`/blog/post/${post.slug}`)
        .expect(200);
      expect(detailRes.text).toContain('Scheduled Auto-Publish Guide');
    });
  });
});
