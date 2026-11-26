import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { eq, desc } from 'drizzle-orm';
import { createApp } from '@/app.js';
import { db, createSqlClient, closeDb } from '@/db/client.js';
import { createRedisClient, closeRedis } from '@/platform/redis.js';
import * as schema from '@/db/schema/index.js';
import { setupTestDatabase, resetTestDatabase } from '../helpers/db.js';
import { buildBetterAuthConfig, seedSuperadmin } from '@/modules/auth/index.js';
import { registerAuditSubscribers } from '@/modules/audit/index.js';
import { registerCardsSubscribers } from '@/modules/cards/index.js';
import {
  FakeWalletClient,
  setWalletClientForTesting,
  registerWalletSubscribers,
  walletQueue,
} from '@/modules/wallet/index.js';
import { RetentionService } from '@/modules/compliance/index.js';
import { messageLogsRepository } from '@/modules/messaging/index.js';
import {
  createLockoutGuard,
  recordFailedAttempt,
  resetFailedAttempts,
} from '@/middleware/lockout.js';
import { StampingAnomalyDetector } from '@/modules/stamps/anomaly.js';
import express from 'express';
import { errorHandler } from '@/middleware/error-handler.js';
import { config } from '@/config/env.js';
import type postgres from 'postgres';
import type { Redis } from 'ioredis';

describe('Phase 9 Integration Test Suite - Compliance & Hardening', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ?? 'postgres://app_test:app_test@localhost:5433/tany_test';
  const testRedisUrl = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380';

  let sql: postgres.Sql;
  let redis: Redis;
  const fakeWalletClient = new FakeWalletClient();
  const app = createApp();

  let unsubAudit: () => void;
  let unsubCards: () => void;
  let unsubWallet: () => void;

  function extractCookies(res: { headers: Record<string, unknown> }): string {
    const header = res.headers['set-cookie'];
    if (Array.isArray(header)) {
      return header.map((c) => String(c).split(';')[0]).join('; ');
    }
    if (typeof header === 'string') {
      return header.split(';')[0];
    }
    return '';
  }

  let ownerCookieA: string;
  let ownerCookieB: string;
  let employeeCookieA: string;
  let managerCookieA: string;
  let employeeUserIdA: string;

  let shopABusinessId: string;
  let shopBBusinessId: string;
  let branchAId: string;
  let programASlug: string;

  let customer1Id: string;
  let card1PublicId: string;
  let card1Id: string;

  let customer2Id: string;
  let card2PublicId: string;
  let card2Id: string;

  let customer3Id: string;
  let card3PublicId: string;
  let card3Id: string;

  beforeAll(async () => {
    sql = createSqlClient(testDbUrl);
    redis = createRedisClient(testRedisUrl);

    await setupTestDatabase(testDbUrl);
    await resetTestDatabase(sql);
    await redis.flushdb();

    fakeWalletClient.clear();
    walletQueue.clear();
    setWalletClientForTesting(fakeWalletClient);

    unsubAudit = registerAuditSubscribers();
    unsubCards = registerCardsSubscribers();
    unsubWallet = registerWalletSubscribers();

    await seedSuperadmin({
      db,
      email: 'superadmin@tany.eg',
      password: 'SuperAdminPassword123!',
      name: 'Superadmin',
    });

    // Register Shop A & Shop B
    const regA = await request(app).post('/api/v1/auth/register-business').send({
      businessName: 'Cairo Compliance Roastery',
      ownerName: 'Omar Owner A',
      email: 'omar.phase9@tany.eg',
      password: 'Password123!',
    });
    expect(regA.status).toBe(201);
    shopABusinessId = regA.body.data.business.id;

    const loginA = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'omar.phase9@tany.eg', password: 'Password123!' });
    expect(loginA.status).toBe(200);
    ownerCookieA = extractCookies(loginA);

    const regB = await request(app).post('/api/v1/auth/register-business').send({
      businessName: 'Giza Tea Co',
      ownerName: 'Nour Owner B',
      email: 'nour.phase9@tany.eg',
      password: 'Password123!',
    });
    expect(regB.status).toBe(201);
    shopBBusinessId = regB.body.data.business.id;

    const loginB = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'nour.phase9@tany.eg', password: 'Password123!' });
    expect(loginB.status).toBe(200);
    ownerCookieB = extractCookies(loginB);

    // Branch, Manager, Employee, Program in Shop A
    const branchRes = await request(app)
      .post('/api/v1/branches')
      .set('Cookie', ownerCookieA)
      .send({
        name: 'Maadi Branch',
        address: 'Road 9, Maadi',
      });
    expect(branchRes.status).toBe(201);
    branchAId = branchRes.body.data.id;

    const mgrRes = await request(app)
      .post('/api/v1/staff')
      .set('Cookie', ownerCookieA)
      .send({
        name: 'Salma Manager',
        email: 'salma.mgr9@tany.eg',
        password: 'ManagerPass123!',
        role: 'manager',
        branchIds: [branchAId],
      });
    expect(mgrRes.status).toBe(201);

    const mgrLogin = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'salma.mgr9@tany.eg', password: 'ManagerPass123!' });
    expect(mgrLogin.status).toBe(200);
    managerCookieA = extractCookies(mgrLogin);

    const empRes = await request(app)
      .post('/api/v1/staff')
      .set('Cookie', ownerCookieA)
      .send({
        name: 'Tarek Cashier',
        email: 'tarek.emp9@tany.eg',
        password: 'EmployeePass123!',
        role: 'employee',
        branchIds: [branchAId],
      });
    expect(empRes.status).toBe(201);

    const [empUserRow] = await db
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.email, 'tarek.emp9@tany.eg'));
    employeeUserIdA = empUserRow.id;

    const empLogin = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'tarek.emp9@tany.eg', password: 'EmployeePass123!' });
    expect(empLogin.status).toBe(200);
    employeeCookieA = extractCookies(empLogin);

    const progRes = await request(app)
      .post('/api/v1/programs')
      .set('Cookie', ownerCookieA)
      .send({
        name: 'Maadi Stamp Card',
        slug: 'maadi-stamp-card',
        stampsRequired: 3,
        rewardText: 'Free Cortado',
      });
    expect(progRes.status).toBe(201);
    programASlug = progRes.body.data.slug;
    const progId = progRes.body.data.id;

    const pubProg = await request(app)
      .post(`/api/v1/programs/${progId}/publish`)
      .set('Cookie', ownerCookieA);
    expect(pubProg.status).toBe(200);

    // Public Join: 3 customers with policy/consent versioning
    const join1 = await request(app).post(`/api/v1/public/join/${programASlug}`).send({
      name: 'Youssef Export',
      phone: '01044444441',
      marketingConsent: true,
      privacyPolicyVersion: '2026-11-v1',
      consentTextVersion: '2026-11-v1',
    });
    expect(join1.status).toBe(201);
    customer1Id = join1.body.data.customer.id;
    card1PublicId = join1.body.data.card.publicId;

    const [c1Row] = await db
      .select()
      .from(schema.cards)
      .where(eq(schema.cards.publicId, card1PublicId));
    card1Id = c1Row.id;

    const join2 = await request(app).post(`/api/v1/public/join/${programASlug}`).send({
      name: 'Hana Delete',
      phone: '01044444442',
      marketingConsent: true,
      privacyPolicyVersion: '2026-11-v1',
      consentTextVersion: '2026-11-v1',
    });
    expect(join2.status).toBe(201);
    customer2Id = join2.body.data.customer.id;
    card2PublicId = join2.body.data.card.publicId;

    const [c2Row] = await db
      .select()
      .from(schema.cards)
      .where(eq(schema.cards.publicId, card2PublicId));
    card2Id = c2Row.id;

    // Customer 2 saves Google Wallet pass
    const walletRes = await request(app).get(
      `/api/v1/public/cards/${card2PublicId}/google-wallet`,
    );
    expect(walletRes.status).toBe(200);
    expect(walletRes.body.data.saveUrl).toContain('pay.google.com/gp/v/save');

    const join3 = await request(app).post(`/api/v1/public/join/${programASlug}`).send({
      name: 'Mona Reject',
      phone: '01044444443',
      marketingConsent: false,
    });
    expect(join3.status).toBe(201);
    customer3Id = join3.body.data.customer.id;
    card3PublicId = join3.body.data.card.publicId;

    const [c3Row] = await db
      .select()
      .from(schema.cards)
      .where(eq(schema.cards.publicId, card3PublicId));
    card3Id = c3Row.id;

    // Issue stamps and a redemption on Customer 1 & Customer 2 so analytics has baseline history
    const stamp1 = await request(app)
      .post('/api/v1/stamps')
      .set('Cookie', ownerCookieA)
      .send({
        cardId: card1Id,
        branchId: branchAId,
        qty: 2,
        idempotencyKey: 'idem_p9_stamp_cust1_01',
      });
    expect(stamp1.status).toBe(200);

    const stamp2 = await request(app)
      .post('/api/v1/stamps')
      .set('Cookie', ownerCookieA)
      .send({
        cardId: card2Id,
        branchId: branchAId,
        qty: 3,
        idempotencyKey: 'idem_p9_stamp_cust2_01',
      });
    expect(stamp2.status).toBe(200);

    const redeem2 = await request(app)
      .post('/api/v1/redemptions')
      .set('Cookie', ownerCookieA)
      .send({
        cardId: card2Id,
        branchId: branchAId,
        qty: 1,
        idempotencyKey: 'idem_p9_redeem_cust2_01',
      });
    expect(redeem2.status).toBe(200);

    // Join a customer in Shop B to verify export/isolation boundaries
    const progBRes = await request(app)
      .post('/api/v1/programs')
      .set('Cookie', ownerCookieB)
      .send({
        name: 'Giza Tea Club',
        slug: 'giza-tea-club-p9',
        stampsRequired: 5,
        rewardText: 'Free Mint Tea',
      });
    expect(progBRes.status).toBe(201);

    await request(app)
      .post(`/api/v1/programs/${progBRes.body.data.id}/publish`)
      .set('Cookie', ownerCookieB)
      .expect(200);

    await request(app)
      .post('/api/v1/public/join/giza-tea-club-p9')
      .send({ name: 'Shop B Customer', phone: '01099999991', marketingConsent: true })
      .expect(201);
  });

  afterAll(async () => {
    unsubAudit?.();
    unsubCards?.();
    unsubWallet?.();
    walletQueue.clear();
    if (sql) {
      await sql.end({ timeout: 5 });
    }
    if (redis && redis.status !== 'end') {
      await redis.quit();
    }
    await closeDb();
    await closeRedis();
  });

  it('1. Records privacy policy & consent text versions on join and updates', async () => {
    const [cust1] = await db
      .select()
      .from(schema.customers)
      .where(eq(schema.customers.id, customer1Id));
    expect(cust1.privacyPolicyVersion).toBe('2026-11-v1');
    expect(cust1.consentTextVersion).toBe('2026-11-v1');

    const consentUpdate = await request(app)
      .patch(`/api/v1/public/cards/${card1PublicId}/consent`)
      .send({
        marketingConsent: false,
        privacyPolicyVersion: '2026-12-v2',
        consentTextVersion: '2026-12-v2',
      });
    expect(consentUpdate.status).toBe(200);
    expect(consentUpdate.body.data.marketingConsent).toBe(false);
    expect(consentUpdate.body.data.privacyPolicyVersion).toBe('2026-12-v2');
    expect(consentUpdate.body.data.consentTextVersion).toBe('2026-12-v2');

    const history = await db
      .select()
      .from(schema.consentHistory)
      .where(eq(schema.consentHistory.customerId, customer1Id))
      .orderBy(desc(schema.consentHistory.createdAt));
    expect(history.length).toBeGreaterThanOrEqual(2);
    expect(history[0].privacyPolicyVersion).toBe('2026-12-v2');
    expect(history[0].consentTextVersion).toBe('2026-12-v2');
  });

  it('2. Export contains only the requesting customer data and enforces owner-only + tenant boundaries', async () => {
    // Public customer submits export request
    const pubReq = await request(app)
      .post(`/api/v1/public/cards/${card1PublicId}/data-request`)
      .send({ type: 'export', reason: 'PDPL access request' });
    expect(pubReq.status).toBe(201);
    const requestId = pubReq.body.data.id;
    expect(pubReq.body.data.status).toBe('pending');
    expect(pubReq.body.data.type).toBe('export');

    // Duplicate pending request of same type is rejected (409)
    const dupReq = await request(app)
      .post(`/api/v1/public/cards/${card1PublicId}/data-request`)
      .send({ type: 'export' });
    expect(dupReq.status).toBe(409);

    // Role checks: employee and manager cannot access /api/v1/privacy/requests
    await request(app).get('/api/v1/privacy/requests').set('Cookie', employeeCookieA).expect(403);
    await request(app).get('/api/v1/privacy/requests').set('Cookie', managerCookieA).expect(403);
    await request(app)
      .post('/api/v1/privacy/requests')
      .set('Cookie', managerCookieA)
      .send({ requestId, action: 'approve' })
      .expect(403);

    // Cross-tenant isolation: Shop B owner sees 0 Shop A requests and cannot approve Shop A request
    const listB = await request(app).get('/api/v1/privacy/requests').set('Cookie', ownerCookieB);
    expect(listB.status).toBe(200);
    expect(listB.body.data).toHaveLength(0);

    await request(app)
      .post('/api/v1/privacy/requests')
      .set('Cookie', ownerCookieB)
      .send({ requestId, action: 'approve' })
      .expect(404);

    // Shop A owner lists and approves export request
    const listA = await request(app).get('/api/v1/privacy/requests').set('Cookie', ownerCookieA);
    expect(listA.status).toBe(200);
    expect(listA.body.data.some((r: { id: string }) => r.id === requestId)).toBe(true);

    const approveRes = await request(app)
      .post('/api/v1/privacy/requests')
      .set('Cookie', ownerCookieA)
      .send({ requestId, action: 'approve', note: 'Export verified' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.request.status).toBe('completed');

    const exportData = approveRes.body.data.exportData;
    expect(exportData.businessId).toBe(shopABusinessId);
    expect(exportData.customer.id).toBe(customer1Id);
    expect(exportData.customer.phone).toBe('+201044444441');
    expect(exportData.customer.privacyPolicyVersion).toBe('2026-12-v2');
    expect(exportData.cards).toHaveLength(1);
    expect(exportData.cards[0].publicId).toBe(card1PublicId);
    expect(exportData.cards[0].stamps).toBe(2);
    expect(exportData.consentHistory.length).toBeGreaterThanOrEqual(2);
    expect(exportData.privacyRequests.every((r: { id: string }) => r.id === requestId)).toBe(true);

    // Re-approving finalized request returns 409
    await request(app)
      .post('/api/v1/privacy/requests')
      .set('Cookie', ownerCookieA)
      .send({ requestId, action: 'approve' })
      .expect(409);

    // Rejection flow on Customer 3
    const rejectSubmit = await request(app)
      .post(`/api/v1/public/cards/${card3PublicId}/data-request`)
      .send({ type: 'export', reason: 'Test rejection' });
    expect(rejectSubmit.status).toBe(201);

    const rejectHandle = await request(app)
      .post('/api/v1/privacy/requests')
      .set('Cookie', ownerCookieA)
      .send({ requestId: rejectSubmit.body.data.id, action: 'reject', note: 'Unable to verify' });
    expect(rejectHandle.status).toBe(200);
    expect(rejectHandle.body.data.request.status).toBe('rejected');
    expect(customer3Id).toBeTruthy();
  });

  it('3. Deletion anonymizes personal data, revokes card & wallet link, while aggregate analytics stay consistent', async () => {
    const baselineOverview = await request(app)
      .get('/api/v1/analytics/overview?period=30d')
      .set('Cookie', ownerCookieA);
    expect(baselineOverview.status).toBe(200);
    const baselineMetrics = baselineOverview.body.data.metrics;
    expect(baselineMetrics.visits.current).toBe(3); // 2 stamps + 1 redeem
    expect(baselineMetrics.stamps.current).toBe(5); // 2 + 3
    expect(baselineMetrics.redemptions.current).toBe(1);
    expect(baselineMetrics.customers.current).toBe(3);

    // Customer 2 submits public deletion request
    const delSubmit = await request(app)
      .post(`/api/v1/public/cards/${card2PublicId}/data-request`)
      .set('X-Forwarded-For', '203.0.113.55')
      .send({ type: 'delete', reason: 'Erase my personal data' });
    expect(delSubmit.status).toBe(201);
    const delReqId = delSubmit.body.data.id;

    // Owner approves deletion
    const delApprove = await request(app)
      .post('/api/v1/privacy/requests')
      .set('Cookie', ownerCookieA)
      .send({ requestId: delReqId, action: 'approve', note: 'PDPL erasure approved' });
    expect(delApprove.status).toBe(200);
    expect(delApprove.body.data.request.status).toBe('completed');

    // Allow async eventBus subscribers & walletQueue microtasks to flush
    await new Promise((resolve) => setTimeout(resolve, 250));

    // 1) Customer record anonymized irreversibly
    const [cust2] = await db
      .select()
      .from(schema.customers)
      .where(eq(schema.customers.id, customer2Id));
    expect(cust2.name).toBe('Deleted Customer');
    expect(cust2.phone).not.toBe('+201044444442');
    expect(cust2.phone).toMatch(/^anon_[0-9a-f]{32}$/);
    expect(cust2.notes).toBeNull();
    expect(cust2.marketingConsent).toBe(false);
    expect(cust2.privacyPolicyVersion).toBeNull();
    expect(cust2.consentTextVersion).toBeNull();
    expect(cust2.deletedAt).not.toBeNull();

    // 2) Consent history & privacy request IP/UA metadata scrubbed
    const cust2Consent = await db
      .select()
      .from(schema.consentHistory)
      .where(eq(schema.consentHistory.customerId, customer2Id));
    expect(cust2Consent.every((c) => c.ipAddress === null && c.userAgent === null)).toBe(true);

    const [delReqRow] = await db
      .select()
      .from(schema.privacyRequests)
      .where(eq(schema.privacyRequests.id, delReqId));
    expect(delReqRow.ipAddress).toBeNull();

    // 3) Card token revoked & public card route returns 404
    const [card2Row] = await db.select().from(schema.cards).where(eq(schema.cards.id, card2Id));
    expect(card2Row.cardTokenHash).toMatch(/^revoked_/);

    await request(app).get(`/api/v1/public/cards/${card2PublicId}`).expect(404);
    await request(app)
      .post(`/api/v1/public/cards/${card2PublicId}/data-request`)
      .send({ type: 'export' })
      .expect(404);

    // 4) Wallet link deactivated locally and via FakeWalletClient
    const [walletObj] = await db
      .select()
      .from(schema.walletObjects)
      .where(eq(schema.walletObjects.cardId, card2Id));
    expect(walletObj.state).toBe('INACTIVE');
    expect(walletObj.googleSaveUrl).toBeNull();

    const remoteObj = await fakeWalletClient.getObject(walletObj.objectId);
    expect(remoteObj?.state).toBe('INACTIVE');

    // 5) Audit log records customer.deleted
    const auditRows = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.businessId, shopABusinessId));
    expect(auditRows.some((a) => a.action === 'customer.deleted' && a.target === customer2Id)).toBe(
      true,
    );

    // 6) Aggregate transaction analytics stay consistent while active customer count decreases
    const postDeleteOverview = await request(app)
      .get('/api/v1/analytics/overview?period=30d')
      .set('Cookie', ownerCookieA);
    expect(postDeleteOverview.status).toBe(200);
    const postMetrics = postDeleteOverview.body.data.metrics;
    expect(postMetrics.visits.current).toBe(baselineMetrics.visits.current);
    expect(postMetrics.stamps.current).toBe(baselineMetrics.stamps.current);
    expect(postMetrics.redemptions.current).toBe(baselineMetrics.redemptions.current);
    expect(postMetrics.customers.current).toBe(baselineMetrics.customers.current - 1);
  });

  it('4. Security headers present, CORS rejects unknown origins, and auth cookies flagged correctly', async () => {
    const prodApp = createApp({
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://app.tany.eg',
      TRUST_PROXY: 1,
      ENABLE_API_DOCS: undefined,
    });

    const healthRes = await request(prodApp)
      .get('/api/v1/health')
      .set('Origin', 'https://app.tany.eg');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers['x-powered-by']).toBeUndefined();
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers['x-frame-options']).toBe('DENY');
    expect(healthRes.headers['referrer-policy']).toBe('no-referrer');
    expect(healthRes.headers['content-security-policy']).toContain("default-src 'none'");
    expect(healthRes.headers['strict-transport-security']).toContain('max-age=31536000');
    expect(healthRes.headers['access-control-allow-origin']).toBe('https://app.tany.eg');
    expect(healthRes.headers['access-control-allow-credentials']).toBe('true');

    // Swagger UI & OpenAPI spec disabled in production by default
    await request(prodApp).get('/docs').expect(404);
    await request(prodApp).get('/openapi.json').expect(404);

    // Unknown origin rejected with 403
    const badCors = await request(prodApp)
      .get('/api/v1/health')
      .set('Origin', 'https://unknown.malicious.example');
    expect(badCors.status).toBe(403);
    expect(badCors.body.error.code).toBe('CORS_ORIGIN_NOT_ALLOWED');

    // Auth cookies flagged HttpOnly & SameSite=Lax on sign-in, and Secure in production config
    const loginRes = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'omar.phase9@tany.eg', password: 'Password123!' });
    expect(loginRes.status).toBe(200);
    const setCookies = loginRes.headers['set-cookie'] as unknown as string[];
    const sessionCookie = setCookies.find((c) => c.includes('tany.session_token'));
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie).toContain('HttpOnly');
    expect(sessionCookie).toContain('SameSite=Lax');

    const prodAuthConfig = buildBetterAuthConfig(
      {
        NODE_ENV: 'production',
        BETTER_AUTH_SECRET: config.BETTER_AUTH_SECRET,
        BETTER_AUTH_URL: 'https://api.tany.eg',
        APP_BASE_URL: 'https://app.tany.eg',
        CORS_ORIGINS: 'https://app.tany.eg',
      },
      { db },
    );
    expect(prodAuthConfig.advanced?.useSecureCookies).toBe(true);
    expect(prodAuthConfig.advanced?.cookies?.session_token?.attributes).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
    });
  });

  it('5. Retention cleanup job removes only eligible data and respects legal holds & pending exports', async () => {
    const retention = new RetentionService({
      listBusinessIds: async () => [shopABusinessId, shopBBusinessId],
      purgeMessageLogs: (businessId, cutoffDate, options) =>
        messageLogsRepository.purgeOlderThan(businessId, cutoffDate, options),
    });

    await retention.setBusinessRetentionPolicy(shopABusinessId, {
      inactiveCustomerDays: 30,
      auditLogDays: 30,
      messageLogDays: 7,
    });

    const now = new Date();
    const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 60 * 60 * 1000);

    // Seed 3 old customers (60 days ago):
    // A: eligible inactive -> should be anonymized
    // B: customer-scoped legal hold -> must NOT be deleted
    // C: pending export request -> must NOT be deleted
    const custEligibleId = 'cst_ret_eligible_1';
    const custHeldId = 'cst_ret_held_1';
    const custPendingExportId = 'cst_ret_pending_exp_1';

    await db.insert(schema.customers).values([
      {
        id: custEligibleId,
        businessId: shopABusinessId,
        name: 'Old Inactive',
        phone: '+201055550001',
        marketingConsent: false,
        createdAt: daysAgo(60),
        updatedAt: daysAgo(60),
      },
      {
        id: custHeldId,
        businessId: shopABusinessId,
        name: 'Held Customer',
        phone: '+201055550002',
        marketingConsent: false,
        createdAt: daysAgo(60),
        updatedAt: daysAgo(60),
      },
      {
        id: custPendingExportId,
        businessId: shopABusinessId,
        name: 'Pending Export Customer',
        phone: '+201055550003',
        marketingConsent: false,
        createdAt: daysAgo(60),
        updatedAt: daysAgo(60),
      },
    ]);

    await retention.placeLegalHold({
      businessId: shopABusinessId,
      scope: 'customer',
      customerId: custHeldId,
      reason: 'Active dispute investigation',
    });

    await db.insert(schema.privacyRequests).values({
      id: 'prv_ret_pending_exp',
      businessId: shopABusinessId,
      customerId: custPendingExportId,
      type: 'export',
      status: 'pending',
      source: 'public_card',
      createdAt: daysAgo(5),
      updatedAt: daysAgo(5),
    });

    // Seed old & fresh audit_logs + message_logs
    await db.insert(schema.auditLogs).values([
      {
        id: 'aud_ret_old_eligible',
        businessId: shopABusinessId,
        action: 'test.old_action',
        target: custEligibleId,
        createdAt: daysAgo(45),
      },
      {
        id: 'aud_ret_old_held',
        businessId: shopABusinessId,
        action: 'test.old_held',
        target: custHeldId,
        createdAt: daysAgo(45),
      },
      {
        id: 'aud_ret_recent',
        businessId: shopABusinessId,
        action: 'test.recent_action',
        target: custEligibleId,
        createdAt: daysAgo(5),
      },
    ]);

    await db.insert(schema.messageLogs).values([
      {
        id: 'msg_ret_old_eligible',
        businessId: shopABusinessId,
        customerId: custEligibleId,
        recipient: '+201055550001',
        channel: 'whatsapp',
        provider: 'console',
        status: 'sent' as const,
        createdAt: daysAgo(15),
      },
      {
        id: 'msg_ret_old_held',
        businessId: shopABusinessId,
        customerId: custHeldId,
        recipient: '+201055550002',
        channel: 'whatsapp',
        provider: 'console',
        status: 'sent' as const,
        createdAt: daysAgo(15),
      },
      {
        id: 'msg_ret_recent',
        businessId: shopABusinessId,
        customerId: custEligibleId,
        recipient: '+201055550001',
        channel: 'whatsapp',
        provider: 'console',
        status: 'sent' as const,
        createdAt: daysAgo(1),
      },
    ]);

    // Place business-wide legal hold on Shop B
    await retention.placeLegalHold({
      businessId: shopBBusinessId,
      scope: 'business',
      reason: 'Shop B regulatory freeze',
    });

    const summary = await retention.runCleanupOnce(now);
    expect(summary.businessesProcessed).toBe(2);
    expect(summary.businessesSkippedByLegalHold).toBe(1);
    expect(summary.totalCustomersDeleted).toBe(1);
    expect(summary.totalAuditLogsPurged).toBe(1);
    expect(summary.totalMessageLogsPurged).toBe(1);

    // Verify Shop A outcomes
    const [eligibleRow] = await db
      .select()
      .from(schema.customers)
      .where(eq(schema.customers.id, custEligibleId));
    expect(eligibleRow.deletedAt).not.toBeNull();
    expect(eligibleRow.name).toBe('Deleted Customer');

    const [heldRow] = await db
      .select()
      .from(schema.customers)
      .where(eq(schema.customers.id, custHeldId));
    expect(heldRow.deletedAt).toBeNull();

    const [pendingExportRow] = await db
      .select()
      .from(schema.customers)
      .where(eq(schema.customers.id, custPendingExportId));
    expect(pendingExportRow.deletedAt).toBeNull();

    const remainingAuditIds = (
      await db
        .select({ id: schema.auditLogs.id })
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.businessId, shopABusinessId))
    ).map((r) => r.id);
    expect(remainingAuditIds).not.toContain('aud_ret_old_eligible');
    expect(remainingAuditIds).toContain('aud_ret_old_held');
    expect(remainingAuditIds).toContain('aud_ret_recent');

    const remainingMsgIds = (
      await db
        .select({ id: schema.messageLogs.id })
        .from(schema.messageLogs)
        .where(eq(schema.messageLogs.businessId, shopABusinessId))
    ).map((r) => r.id);
    expect(remainingMsgIds).not.toContain('msg_ret_old_eligible');
    expect(remainingMsgIds).toContain('msg_ret_old_held');
    expect(remainingMsgIds).toContain('msg_ret_recent');
  });

  it('6. Enforces brute-force lockout and records rapid-stamping anomaly alerts via real Redis', async () => {
    const lockoutIdentifier = 'phase9-lockout-target@tany.eg';
    const keyPrefix = 'p9_auth_test';

    // Trigger lockout after 3 failed attempts in Redis
    for (let i = 0; i < 3; i++) {
      await recordFailedAttempt({
        redisClient: redis,
        keyPrefix,
        identifier: lockoutIdentifier,
        maxAttempts: 3,
        windowSeconds: 60,
        lockoutDurationSeconds: 60,
        businessId: shopABusinessId,
        ip: '198.51.100.10',
      });
    }

    const guardedApp = express();
    guardedApp.post(
      '/test-lockout',
      createLockoutGuard({
        redisClient: redis,
        keyPrefix,
        keyGenerator: () => lockoutIdentifier,
      }),
      (_req, res) => res.status(200).json({ ok: true }),
    );
    guardedApp.use(errorHandler);

    const lockedRes = await request(guardedApp).post('/test-lockout');
    expect(lockedRes.status).toBe(429);
    expect(lockedRes.headers['retry-after']).toBeDefined();

    await resetFailedAttempts(redis, keyPrefix, lockoutIdentifier);
    await request(guardedApp).post('/test-lockout').expect(200);

    // Rapid stamping anomaly detection via real Redis
    const detector = new StampingAnomalyDetector({
      redisClient: redis,
      rapidStampMax: 2,
      rapidStampWindowSeconds: 60,
      staffSurgeMax: 100,
    });

    const r1 = await detector.checkStampAnomalies({
      businessId: shopABusinessId,
      branchId: branchAId,
      cardId: card3Id,
      staffId: employeeUserIdA,
    });
    expect(r1.cardAnomaly).toBe(false);

    const r2 = await detector.checkStampAnomalies({
      businessId: shopABusinessId,
      branchId: branchAId,
      cardId: card3Id,
      staffId: employeeUserIdA,
    });
    expect(r2.cardAnomaly).toBe(false);

    const r3 = await detector.checkStampAnomalies({
      businessId: shopABusinessId,
      branchId: branchAId,
      cardId: card3Id,
      staffId: employeeUserIdA,
    });
    expect(r3.cardAnomaly).toBe(true);

    // Allow async audit subscriber to persist anomaly log
    await new Promise((resolve) => setTimeout(resolve, 100));

    const anomalyLogs = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.businessId, shopABusinessId));
    expect(
      anomalyLogs.some(
        (a) => a.action === 'security.anomaly_detected' && a.target === card3Id,
      ),
    ).toBe(true);
  });
});
