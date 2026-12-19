// Feature F06: Food safety documents & licence verification (E2E Integration Test)
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureE2eApp } from './e2e-helper';

describe('Food Safety & Licences (E2E Integration Test - F06)', () => {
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

  it('GET /safety/documents should return 200 OK and render documents registry', async () => {
    const response = await request(app.getHttpServer())
      .get('/safety/documents')
      .expect(200);

    expect(response.text).toContain('Safety Documents & Verified Accreditations');
    expect(response.text).toContain('Official Food Safety Registry');
  });

  it('GET /safety/documents/upload without authentication should require login (401)', async () => {
    await request(app.getHttpServer())
      .get('/safety/documents/upload')
      .expect(401);
  });

  it('GET /safety/licence/verify should return 200 OK and render verification page', async () => {
    const response = await request(app.getHttpServer())
      .get('/safety/licence/verify')
      .expect(200);

    expect(response.text).toContain('Manufacturer Licence Verification');
    expect(response.text).toContain('Verify Credential');
  });

  it('GET /safety/licence/verify?licenceNumber=BSTI-FOOD-2024-001 should verify valid licence', async () => {
    const response = await request(app.getHttpServer())
      .get('/safety/licence/verify?licenceNumber=BSTI-FOOD-2024-001')
      .expect(200);

    expect(response.text).toContain('Verified Active & In Good Standing');
    expect(response.text).toContain('OatLand Organics Ltd.');
    expect(response.text).toContain('Bangladesh Standards and Testing Institution');
  });

  it('GET / when logged in as manufacturer should render full manufacturer homepage dashboard info', async () => {
    const mfgAgent = request.agent(app.getHttpServer());
    await mfgAgent.get('/auth/switch-role/manufacturer').expect(302);

    const response = await mfgAgent.get('/').expect(200);

    expect(response.text).toContain('Manufacturer Enterprise Terminal');
    expect(response.text).toContain('PureHarvest &amp; Aarong Dairy');
    expect(response.text).toContain('Compliance Approved');
    expect(response.text).toContain('BSTI-DAIRY-2024-0091');
    expect(response.text).toContain('Submitted Certs:');
    expect(response.text).toContain('Avg Quality Score:');
    expect(response.text).toContain('/dashboard/manufacturer');
    expect(response.text).toContain('Manufacturer Console');
    expect(response.text).toContain('Register Product');
    expect(response.text).toContain('Upload Cert');
    expect(response.text).toContain('Register Batch');
    expect(response.text).not.toContain('My allergen profile');
  });

  it('GET /safety/documents for manufacturer should separate My Company Documents from Public Verified Registry', async () => {
    const mfgAgent = request.agent(app.getHttpServer());
    await mfgAgent.get('/auth/switch-role/manufacturer').expect(302);

    const mineRes = await mfgAgent.get('/safety/documents').expect(200);
    expect(mineRes.text).toContain('My Enterprise Compliance Docs');
    expect(mineRes.text).toContain('My Company Documents');
    expect(mineRes.text).toContain('Public Verified Registry');
    expect(mineRes.text).toContain('PureHarvest &amp; Aarong Dairy');
    expect(mineRes.text).not.toContain('Kiwa Sweden Organic Control Body');

    const mineApprovedRes = await mfgAgent
      .get('/safety/documents?status=approved')
      .expect(200);
    expect(mineApprovedRes.text).toContain('My Enterprise Compliance Docs');
    expect(mineApprovedRes.text).not.toContain('Kiwa Sweden Organic Control Body');

    const publicRes = await mfgAgent
      .get('/safety/documents?scope=public')
      .expect(200);
    expect(publicRes.text).toContain('Official Food Safety Registry');
    expect(publicRes.text).toContain('Kiwa Sweden Organic Control Body');
  });

  it('GET / when logged in as inspector or admin should render full homepage governance & audit telemetry', async () => {
    const inspectorAgent = request.agent(app.getHttpServer());
    await inspectorAgent.get('/auth/switch-role/inspector').expect(302);

    const inspRes = await inspectorAgent.get('/').expect(200);
    expect(inspRes.text).toContain('Official Food Safety Inspection Terminal');
    expect(inspRes.text).toContain('/dashboard/inspector');
    expect(inspRes.text).toContain('Inspector Console');
    expect(inspRes.text).toContain('Audit Queue');
    expect(inspRes.text).toContain('/community/reports/queue');
    expect(inspRes.text).toContain('/community/expert-queue');
    expect(inspRes.text).not.toContain('My allergen profile');

    const adminAgent = request.agent(app.getHttpServer());
    await adminAgent.get('/auth/switch-role/admin').expect(302);

    const adminRes = await adminAgent.get('/').expect(200);
    expect(adminRes.text).toContain('Platform Governance Terminal');
    expect(adminRes.text).toContain('Root Governance');
    expect(adminRes.text).toContain('/dashboard/admin');
    expect(adminRes.text).toContain('Admin Console');
    expect(adminRes.text).toContain('Food Rules (');
    expect(adminRes.text).toContain('Users:');
    expect(adminRes.text).toContain('/community/reports/queue');
  });

  // Feature F08: Food recalls and safety alerts
  it('GET /safety/alerts should return 200 OK and render recalls docket', async () => {
    const response = await request(app.getHttpServer())
      .get('/safety/alerts')
      .expect(200);

    expect(response.text).toContain('Recalls and safety alerts');
    expect(response.text).toContain('Food safety disclaimer');
  });

  it('GET /safety/alerts/new without authentication should require login (401)', async () => {
    await request(app.getHttpServer())
      .get('/safety/alerts/new')
      .expect(401);
  });
});
