import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app.js';
import { createSqlClient } from '@/db/client.js';
import { createRedisClient, closeRedis } from '@/platform/redis.js';
import { setupTestDatabase, resetTestDatabase } from '../helpers/db.js';
import { db, closeDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import { seedSuperadmin } from '@/modules/auth/superadmin.js';
import { eq } from 'drizzle-orm';
import type postgres from 'postgres';
import type { Redis } from 'ioredis';

describe('Phase 7 Integration Test Suite - Superadmin, Subscriptions & Impersonation', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ?? 'postgres://app_test:app_test@localhost:5433/tany_test';
  const testRedisUrl = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380';

  let sql: postgres.Sql;
  let redis: Redis;
  const app = createApp();

  beforeAll(async () => {
    sql = createSqlClient(testDbUrl);
    redis = createRedisClient(testRedisUrl);

    await setupTestDatabase(testDbUrl);
    await resetTestDatabase(sql);
    await redis.flushdb();
  });

  afterAll(async () => {
    if (sql) {
      await sql.end({ timeout: 5 });
    }
    if (redis && redis.status !== 'end') {
      await redis.quit();
    }
    await closeDb();
    await closeRedis();
  });

  // Helper to extract cookies from supertest response headers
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

  // Track sessions and entities across test steps
  let superadminCookie: string;
  let superadminUserId: string;

  let ownerCookie: string;
  let ownerUserId: string;
  let shopBusinessId: string;

  // ---------------------------------------------------------------------------
  // Step 0: Setup Superadmin and Initial Merchant Account
  // ---------------------------------------------------------------------------
  it('0. Seeds superadmin and registers test shop with trial plan', async () => {
    // 1. Seed superadmin
    await seedSuperadmin({
      db,
      email: 'superadmin@tany.eg',
      password: 'SuperAdmin123!',
      name: 'Platform Superadmin',
    });

    const superadminLoginRes = await request(app)
      .post('/api/auth/sign-in/email')
      .send({
        email: 'superadmin@tany.eg',
        password: 'SuperAdmin123!',
      });
    expect(superadminLoginRes.status).toBe(200);
    superadminCookie = extractCookies(superadminLoginRes);
    expect(superadminCookie).toBeTruthy();

    const [superUser] = await db
      .select()
      .from(schema.user)
      .where(eq(schema.user.email, 'superadmin@tany.eg'))
      .limit(1);
    superadminUserId = superUser.id;

    // 2. Register merchant owner
    const registerRes = await request(app)
      .post('/api/v1/auth/register-business')
      .send({
        businessName: 'Cairo Coffee Roasters',
        ownerName: 'Ahmed Roaster',
        email: 'ahmed@cairoroasters.eg',
        password: 'SecurePassword123!',
      });
    expect(registerRes.status).toBe(201);
    shopBusinessId = registerRes.body.data.business.id;
    ownerUserId = registerRes.body.data.user.id;

    // Login merchant owner
    const ownerLoginRes = await request(app)
      .post('/api/auth/sign-in/email')
      .send({
        email: 'ahmed@cairoroasters.eg',
        password: 'SecurePassword123!',
      });
    expect(ownerLoginRes.status).toBe(200);
    ownerCookie = extractCookies(ownerLoginRes);
    expect(ownerCookie).toBeTruthy();
  });

  // ---------------------------------------------------------------------------
  // Step 1: Every /admin/* route returns 403 for owner and 401 for anonymous
  // ---------------------------------------------------------------------------
  it('1. Enforces superadmin authentication and authorization across all /admin/* endpoints', async () => {
    const adminEndpoints: Array<{ method: 'get' | 'post'; path: string; body?: object }> = [
      { method: 'get', path: '/api/v1/admin/plans' },
      { method: 'get', path: '/api/v1/admin/businesses' },
      { method: 'get', path: `/api/v1/admin/businesses/${shopBusinessId}` },
      { method: 'get', path: `/api/v1/admin/businesses/${shopBusinessId}/audit-logs` },
      { method: 'get', path: '/api/v1/admin/audit-logs' },
      { method: 'get', path: '/api/v1/admin/stats/overview' },
      {
        method: 'post',
        path: `/api/v1/admin/impersonate/${ownerUserId}`,
        body: { reason: 'Support ticket testing' },
      },
      {
        method: 'post',
        path: `/api/v1/admin/businesses/${shopBusinessId}/suspend`,
        body: { reason: 'Policy violation' },
      },
      {
        method: 'post',
        path: `/api/v1/admin/businesses/${shopBusinessId}/reactivate`,
      },
      {
        method: 'post',
        path: `/api/v1/admin/businesses/${shopBusinessId}/subscription`,
        body: { paymentMethod: 'instapay', durationDays: 30 },
      },
    ];

    for (const ep of adminEndpoints) {
      // Anonymous (401)
      const anonReq = request(app)[ep.method](ep.path);
      if (ep.body) anonReq.send(ep.body);
      const anonRes = await anonReq;
      expect(anonRes.status, `Expected 401 for anonymous on ${ep.method.toUpperCase()} ${ep.path}`).toBe(401);

      // Merchant Owner (403 FORBIDDEN)
      const ownerReq = request(app)[ep.method](ep.path).set('Cookie', ownerCookie);
      if (ep.body) ownerReq.send(ep.body);
      const ownerRes = await ownerReq;
      expect(ownerRes.status, `Expected 403 for merchant owner on ${ep.method.toUpperCase()} ${ep.path}`).toBe(403);
    }
  });

  // ---------------------------------------------------------------------------
  // Step 2: Plans, Limit Enforcement & Upgrade Lifecycle
  // ---------------------------------------------------------------------------
  let microPlanId: string;
  let growthPlanId: string;

  it('2. Creates plans, enforces tier limits on branch/staff/features, and unlocks upon upgrade', async () => {
    // 1. Create a "Micro" plan with strict limits: 1 branch, 1 staff, 1 program, export disabled
    const createMicroRes = await request(app)
      .post('/api/v1/admin/plans')
      .set('Cookie', superadminCookie)
      .send({
        name: 'Micro Starter',
        slug: 'micro-starter',
        description: 'Single branch micro plan',
        priceEgp: 299,
        billingPeriod: 'monthly',
        limits: {
          maxBranches: 1,
          maxStaff: 1,
          maxPrograms: 1,
          features: {
            analytics: true,
            export: false,
          },
        },
      });
    expect(createMicroRes.status).toBe(201);
    microPlanId = createMicroRes.body.data.id;

    // 2. Create a "Growth" plan with generous limits and export enabled
    const createGrowthRes = await request(app)
      .post('/api/v1/admin/plans')
      .set('Cookie', superadminCookie)
      .send({
        name: 'Growth Pro',
        slug: 'growth-pro',
        description: 'Multi-branch growth plan',
        priceEgp: 999,
        billingPeriod: 'monthly',
        limits: {
          maxBranches: 5,
          maxStaff: 10,
          maxPrograms: 5,
          features: {
            analytics: true,
            export: true,
          },
        },
      });
    expect(createGrowthRes.status).toBe(201);
    growthPlanId = createGrowthRes.body.data.id;

    // 3. Superadmin assigns Micro plan to Shop
    const assignRes = await request(app)
      .post(`/api/v1/admin/businesses/${shopBusinessId}/subscription`)
      .set('Cookie', superadminCookie)
      .send({
        planId: microPlanId,
        paymentMethod: 'instapay',
        paymentReference: 'IP-MICRO-001',
        durationDays: 30,
      });
    expect(assignRes.status).toBe(200);

    // 4. Shop currently has 1 branch (Main branch auto-created on register). Attempting 2nd branch fails
    const create2ndBranchRes = await request(app)
      .post('/api/v1/branches')
      .set('Cookie', ownerCookie)
      .send({
        name: 'Nasr City Branch',
        address: 'Abbas El Akkad, Cairo',
      });
    expect(create2ndBranchRes.status).toBe(403);
    expect(create2ndBranchRes.body.error.code).toBe('PLAN_LIMIT_EXCEEDED');

    // 5. Attempting to export customers fails (feature flag gated)
    const exportRes = await request(app)
      .get('/api/v1/customers/export')
      .set('Cookie', ownerCookie);
    expect(exportRes.status).toBe(403);
    expect(exportRes.body.error.code).toBe('FEATURE_NOT_INCLUDED');

    // 6. Superadmin upgrades Shop to Growth plan
    const upgradeRes = await request(app)
      .post(`/api/v1/admin/businesses/${shopBusinessId}/subscription`)
      .set('Cookie', superadminCookie)
      .send({
        planId: growthPlanId,
        paymentMethod: 'bank_transfer',
        paymentReference: 'BT-GROWTH-001',
        durationDays: 60,
      });
    expect(upgradeRes.status).toBe(200);

    // 7. Creating 2nd branch now succeeds immediately
    const retry2ndBranchRes = await request(app)
      .post('/api/v1/branches')
      .set('Cookie', ownerCookie)
      .send({
        name: 'Nasr City Branch',
        address: 'Abbas El Akkad, Cairo',
      });
    expect(retry2ndBranchRes.status).toBe(201);
    expect(retry2ndBranchRes.body.data.name).toBe('Nasr City Branch');

    // 8. Export customers now succeeds (returns CSV)
    const retryExportRes = await request(app)
      .get('/api/v1/customers/export')
      .set('Cookie', ownerCookie);
    expect(retryExportRes.status).toBe(200);

    // 9. Create and publish a loyalty program
    const createProgramRes = await request(app)
      .post('/api/v1/programs')
      .set('Cookie', ownerCookie)
      .send({
        name: 'Coffee Stamp Card',
        slug: 'coffee-stamp-card',
        stampsRequired: 8,
        rewardText: 'Free Espresso',
      });
    expect(createProgramRes.status).toBe(201);
    const programId = createProgramRes.body.data.id;

    const publishProgramRes = await request(app)
      .post(`/api/v1/programs/${programId}/publish`)
      .set('Cookie', ownerCookie);
    expect(publishProgramRes.status).toBe(200);
  });

  // ---------------------------------------------------------------------------
  // Step 3: Suspension, Session Revocation, and Public Gating
  // ---------------------------------------------------------------------------
  it('3. Suspending business revokes sessions, blocks merchant requests and public join', async () => {
    // 1. Superadmin suspends the business
    const suspendRes = await request(app)
      .post(`/api/v1/admin/businesses/${shopBusinessId}/suspend`)
      .set('Cookie', superadminCookie)
      .send({
        reason: 'Investigating KYC compliance failure',
      });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.status).toBe('suspended');

    // 2. Existing owner session was revoked and subsequent requests fail with 401 UNAUTHORIZED (session deleted)
    const ownerBranchRes = await request(app)
      .get('/api/v1/branches')
      .set('Cookie', ownerCookie);
    expect(ownerBranchRes.status).toBe(401);

    // 3. New login while business is suspended can acquire auth, but tenant routes block with 403 BUSINESS_SUSPENDED
    const loginWhileSuspendedRes = await request(app)
      .post('/api/auth/sign-in/email')
      .send({
        email: 'ahmed@cairoroasters.eg',
        password: 'SecurePassword123!',
      });
    expect(loginWhileSuspendedRes.status).toBe(200);
    const suspendedCookie = extractCookies(loginWhileSuspendedRes);

    const suspendedReqRes = await request(app)
      .get('/api/v1/branches')
      .set('Cookie', suspendedCookie);
    expect(suspendedReqRes.status).toBe(403);
    expect(suspendedReqRes.body.error.code).toBe('BUSINESS_SUSPENDED');

    // 4. Public customer join for this shop's program is blocked with 403 BUSINESS_SUSPENDED
    const publicJoinRes = await request(app)
      .post('/api/v1/public/join/coffee-stamp-card')
      .send({
        phone: '+201099998888',
        name: 'Blocked Customer',
      });
    expect(publicJoinRes.status).toBe(403);
    expect(publicJoinRes.body.error.code).toBe('BUSINESS_SUSPENDED');

    // 5. Superadmin reactivates business
    const reactivateRes = await request(app)
      .post(`/api/v1/admin/businesses/${shopBusinessId}/reactivate`)
      .set('Cookie', superadminCookie);
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.data.status).toBe('active');

    // 5. Merchant can re-login
    const newLoginRes = await request(app)
      .post('/api/auth/sign-in/email')
      .send({
        email: 'ahmed@cairoroasters.eg',
        password: 'SecurePassword123!',
      });
    expect(newLoginRes.status).toBe(200);
    ownerCookie = extractCookies(newLoginRes);

    // Merchant requests succeed again
    const branchListRes = await request(app)
      .get('/api/v1/branches')
      .set('Cookie', ownerCookie);
    expect(branchListRes.status).toBe(200);
  });

  // ---------------------------------------------------------------------------
  // Step 4: Superadmin Impersonation Lifecycle & Audit Trail
  // ---------------------------------------------------------------------------
  it('4. Superadmin impersonates merchant user with mandatory audit log, acts as merchant, and stops session', async () => {
    // 1. Superadmin calls impersonate endpoint
    const impersonateRes = await request(app)
      .post(`/api/v1/admin/impersonate/${ownerUserId}`)
      .set('Cookie', superadminCookie)
      .send({
        reason: 'Investigating customer reward issue on behalf of Ahmed Roaster',
        durationMinutes: 45,
      });
    expect(impersonateRes.status).toBe(200);
    expect(impersonateRes.body.data.user.id).toBe(ownerUserId);
    expect(impersonateRes.body.data.businessId).toBe(shopBusinessId);

    const impersonatedCookie = extractCookies(impersonateRes);
    expect(impersonatedCookie).toBeTruthy();

    // 2. Verify audit log entry was written
    const [auditEntry] = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'admin.impersonate'))
      .orderBy(schema.auditLogs.createdAt)
      .limit(1);
    expect(auditEntry).toBeDefined();
    expect(auditEntry.actorId).toBe(superadminUserId);
    expect(auditEntry.target).toBe(ownerUserId);
    expect(auditEntry.businessId).toBe(shopBusinessId);

    // 3. Act as the merchant owner using the impersonated session cookie
    const getBranchesAsImpersonated = await request(app)
      .get('/api/v1/branches')
      .set('Cookie', impersonatedCookie);
    expect(getBranchesAsImpersonated.status).toBe(200);
    expect(getBranchesAsImpersonated.body.data.length).toBeGreaterThanOrEqual(1);

    // 4. Stop impersonation
    const stopRes = await request(app)
      .post('/api/v1/admin/impersonate/stop')
      .set('Cookie', impersonatedCookie);
    expect(stopRes.status).toBe(200);
    expect(stopRes.body.data.success).toBe(true);

    // 5. Verify termination audit log entry
    const [stopAuditEntry] = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'admin.impersonate.stopped'))
      .limit(1);
    expect(stopAuditEntry).toBeDefined();
    expect(stopAuditEntry.actorId).toBe(superadminUserId);
  });

  // ---------------------------------------------------------------------------
  // Step 5: Platform KPI Stats & Audit Log Viewer
  // ---------------------------------------------------------------------------
  it('5. Retrieves platform KPI stats overview and audit logs as superadmin', async () => {
    // 1. Platform Stats Overview
    const statsRes = await request(app)
      .get('/api/v1/admin/stats/overview')
      .set('Cookie', superadminCookie);
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.data.businesses.total).toBeGreaterThanOrEqual(1);
    expect(statsRes.body.data.businesses.active).toBeGreaterThanOrEqual(1);
    expect(statsRes.body.data.revenue.mrrEgp).toBeGreaterThan(0);
    expect(statsRes.body.data.revenue.activePaidSubscriptionsCount).toBeGreaterThanOrEqual(1);

    // 2. Platform Audit Logs Viewer
    const auditRes = await request(app)
      .get('/api/v1/admin/audit-logs?page=1&limit=20')
      .set('Cookie', superadminCookie);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data.length).toBeGreaterThanOrEqual(2);
    expect(auditRes.body.meta.total).toBeGreaterThanOrEqual(2);

    // 3. Shop-specific audit logs
    const shopAuditRes = await request(app)
      .get(`/api/v1/admin/businesses/${shopBusinessId}/audit-logs`)
      .set('Cookie', superadminCookie);
    expect(shopAuditRes.status).toBe(200);
    expect(shopAuditRes.body.data.length).toBeGreaterThanOrEqual(1);
  });
});
