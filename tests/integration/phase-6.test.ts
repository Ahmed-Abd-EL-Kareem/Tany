import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app.js';
import { createSqlClient, closeDb } from '@/db/client.js';
import { createRedisClient, closeRedis } from '@/platform/redis.js';
import { setupTestDatabase, resetTestDatabase } from '../helpers/db.js';
import { registerAnalyticsCacheSubscribers } from '@/modules/analytics/cache.js';
import type postgres from 'postgres';
import type { Redis } from 'ioredis';

describe('Phase 6 Integration Test Suite - Analytics & Reporting', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ?? 'postgres://app_test:app_test@localhost:5433/tany_test';
  const testRedisUrl = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380';

  let sql: postgres.Sql;
  let redis: Redis;
  let unsubscribeCache: () => void;
  const app = createApp();

  function extractCookies(cookies: unknown): string {
    if (Array.isArray(cookies)) {
      return cookies.join('; ');
    }
    if (typeof cookies === 'string') {
      return cookies;
    }
    return '';
  }

  // Shop A Credentials & Entities
  let ownerACookie: string;
  let managerACookie: string;
  let cashierACookie: string;
  let businessAId: string;
  let branchA1Id: string; // Downtown (Default)
  let branchA2Id: string; // Zamalek
  let managerAUserId: string;
  let programAId: string;
  let cardA1Id: string;
  let cardA2Id: string;
  let cardA3Id: string;

  // Shop B Credentials & Entities
  let ownerBCookie: string;
  let _businessBId: string;

  beforeAll(async () => {
    sql = createSqlClient(testDbUrl);
    redis = createRedisClient(testRedisUrl);

    await setupTestDatabase(testDbUrl);
    await resetTestDatabase(sql);
    await redis.flushdb();

    unsubscribeCache = registerAnalyticsCacheSubscribers(undefined, redis);

    // ==========================================
    // 1. Setup Shop A (Cairo Roastery)
    // ==========================================
    const regARes = await request(app)
      .post('/api/v1/auth/register-business')
      .send({
        businessName: 'Cairo Roastery',
        ownerName: 'Tarek Owner',
        email: 'tarek@cairoroastery.eg',
        password: 'Password123!',
      })
      .expect(201);

    businessAId = regARes.body.data.business.id;

    const loginARes = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'tarek@cairoroastery.eg', password: 'Password123!' })
      .expect(200);
    ownerACookie = extractCookies(loginARes.headers['set-cookie']);

    // Fetch Branch A1 (Default Downtown Branch)
    const branchesARes = await request(app)
      .get('/api/v1/branches')
      .set('Cookie', ownerACookie)
      .expect(200);
    branchA1Id = branchesARes.body.data[0].id;

    // Create Branch A2 (Zamalek)
    const branchA2Res = await request(app)
      .post('/api/v1/branches')
      .set('Cookie', ownerACookie)
      .send({
        name: 'Zamalek Branch',
        address: '15 Brazil St, Zamalek',
      })
      .expect(201);
    branchA2Id = branchA2Res.body.data.id;

    // Create Manager for Branch A1 Only
    const managerRes = await request(app)
      .post('/api/v1/staff')
      .set('Cookie', ownerACookie)
      .send({
        name: 'Mona Manager',
        email: 'mona@cairoroastery.eg',
        password: 'Password123!',
        role: 'manager',
        branchIds: [branchA1Id],
      })
      .expect(201);
    managerAUserId = managerRes.body.data.userId;

    const managerLogin = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'mona@cairoroastery.eg', password: 'Password123!' })
      .expect(200);
    managerACookie = extractCookies(managerLogin.headers['set-cookie']);

    // Create Cashier for Both Branches
    await request(app)
      .post('/api/v1/staff')
      .set('Cookie', ownerACookie)
      .send({
        name: 'Kareem Cashier',
        email: 'kareem@cairoroastery.eg',
        password: 'Password123!',
        role: 'employee',
        branchIds: [branchA1Id, branchA2Id],
      })
      .expect(201);

    const cashierLogin = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'kareem@cairoroastery.eg', password: 'Password123!' })
      .expect(200);
    cashierACookie = extractCookies(cashierLogin.headers['set-cookie']);

    // Create & Publish Loyalty Program for Shop A (10 stamps required)
    const progRes = await request(app)
      .post('/api/v1/programs')
      .set('Cookie', ownerACookie)
      .send({
        name: 'Coffee Stamp Card',
        slug: 'coffee-stamp-card',
        type: 'stamps',
        stampsRequired: 10,
        rewardText: 'Free Specialty Coffee',
      })
      .expect(201);
    programAId = progRes.body.data.id;

    await request(app)
      .post(`/api/v1/programs/${programAId}/publish`)
      .set('Cookie', ownerACookie)
      .expect(200);

    // Join Customer 1 (Ali) -> Card A1
    const joinC1 = await request(app)
      .post('/api/v1/public/join/coffee-stamp-card')
      .send({
        phone: '01011111111',
        name: 'Ali Customer',
      })
      .expect(201);
    const [c1] =
      await sql`SELECT id FROM cards WHERE public_id = ${joinC1.body.data.card.publicId}`;
    cardA1Id = c1.id;

    // Join Customer 2 (Sara) -> Card A2
    const joinC2 = await request(app)
      .post('/api/v1/public/join/coffee-stamp-card')
      .send({
        phone: '01022222222',
        name: 'Sara Customer',
      })
      .expect(201);
    const [c2] =
      await sql`SELECT id FROM cards WHERE public_id = ${joinC2.body.data.card.publicId}`;
    cardA2Id = c2.id;

    // Join Customer 3 (Omar) -> Card A3 (Inactive customer)
    const joinC3 = await request(app)
      .post('/api/v1/public/join/coffee-stamp-card')
      .send({
        phone: '01033333333',
        name: 'Omar Inactive',
      })
      .expect(201);
    const [c3] =
      await sql`SELECT id FROM cards WHERE public_id = ${joinC3.body.data.card.publicId}`;
    cardA3Id = c3.id;

    // Stamp Card A1: 5 stamps at Branch A1 by Manager
    await request(app)
      .post('/api/v1/stamps')
      .set('Cookie', managerACookie)
      .send({
        cardId: cardA1Id,
        branchId: branchA1Id,
        qty: 5,
        idempotencyKey: 'tx_a_stamp_1',
      })
      .expect(200);

    // Clear cooldown for test sequence
    await redis.del(`cooldown:card:${cardA1Id}`);

    // Stamp Card A1: 6 stamps at Branch A1 by Manager -> triggers 1 reward!
    await request(app)
      .post('/api/v1/stamps')
      .set('Cookie', managerACookie)
      .send({
        cardId: cardA1Id,
        branchId: branchA1Id,
        qty: 6,
        idempotencyKey: 'tx_a_stamp_2',
      })
      .expect(200);

    // Redeem 1 reward on Card A1 at Branch A1
    await request(app)
      .post('/api/v1/redemptions')
      .set('Cookie', managerACookie)
      .send({
        cardId: cardA1Id,
        branchId: branchA1Id,
        qty: 1,
        idempotencyKey: 'tx_a_redeem_1',
      })
      .expect(200);

    // Stamp Card A2: 2 stamps at Branch A2 by Cashier
    await request(app)
      .post('/api/v1/stamps')
      .set('Cookie', cashierACookie)
      .send({
        cardId: cardA2Id,
        branchId: branchA2Id,
        qty: 2,
        idempotencyKey: 'tx_a_stamp_3',
      })
      .expect(200);

    // Update Card A3 to 45 days ago and Card A2 to 5 days ago in test DB
    const fortyFiveDaysAgo = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    await sql`
      UPDATE cards
      SET last_visit_at = ${fortyFiveDaysAgo}, created_at = ${fortyFiveDaysAgo}
      WHERE id = ${cardA3Id}
    `;
    await sql`
      UPDATE cards
      SET last_visit_at = ${fiveDaysAgo}
      WHERE id = ${cardA2Id}
    `;

    // ==========================================
    // 2. Setup Shop B (Alex Bakery - Cross Tenant)
    // ==========================================
    const regBRes = await request(app)
      .post('/api/v1/auth/register-business')
      .send({
        businessName: 'Alex Bakery',
        ownerName: 'Nader Owner',
        email: 'nader@alexbakery.eg',
        password: 'Password123!',
      })
      .expect(201);
    _businessBId = regBRes.body.data.business.id;

    const loginBRes = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'nader@alexbakery.eg', password: 'Password123!' })
      .expect(200);
    ownerBCookie = extractCookies(loginBRes.headers['set-cookie']);

    const branchesBRes = await request(app)
      .get('/api/v1/branches')
      .set('Cookie', ownerBCookie)
      .expect(200);
    const branchBId = branchesBRes.body.data[0].id;

    const progBRes = await request(app)
      .post('/api/v1/programs')
      .set('Cookie', ownerBCookie)
      .send({
        name: 'Bakery Rewards',
        slug: 'bakery-rewards',
        type: 'stamps',
        stampsRequired: 5,
        rewardText: 'Free Croissant',
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/programs/${progBRes.body.data.id}/publish`)
      .set('Cookie', ownerBCookie)
      .expect(200);

    const joinB = await request(app)
      .post('/api/v1/public/join/bakery-rewards')
      .send({
        phone: '01099999999',
        name: 'Hassan Alex',
      })
      .expect(201);

    const [cB] = await sql`SELECT id FROM cards WHERE public_id = ${joinB.body.data.card.publicId}`;

    // Stamp Card B at Shop B
    await request(app)
      .post('/api/v1/stamps')
      .set('Cookie', ownerBCookie)
      .send({
        cardId: cB.id,
        branchId: branchBId,
        qty: 5,
        idempotencyKey: 'tx_b_stamp_1',
      })
      .expect(200);
  });

  afterAll(async () => {
    if (unsubscribeCache) {
      unsubscribeCache();
    }
    await closeDb();
    await closeRedis();
  });

  describe('1. Overview KPIs (GET /api/v1/analytics/overview)', () => {
    it('returns accurate aggregate KPIs for store owner', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/overview?period=30d')
        .set('Cookie', ownerACookie)
        .expect(200);

      expect(res.body.data.period.type).toBe('30d');
      const metrics = res.body.data.metrics;

      // 3 customers in Shop A (Ali, Sara, Omar)
      expect(metrics.customers.current).toBe(3);
      // 4 visits in Shop A (3 on Card A1, 1 on Card A2)
      expect(metrics.visits.current).toBe(4);
      // 13 stamps issued in Shop A (5 + 6 on Card A1, 2 on Card A2)
      expect(metrics.stamps.current).toBe(13);
      // 1 redemption in Shop A
      expect(metrics.redemptions.current).toBe(1);
    });

    it('enforces multi-tenant isolation: Shop A owner never sees Shop B rows', async () => {
      const resA = await request(app)
        .get('/api/v1/analytics/overview?period=30d')
        .set('Cookie', ownerACookie)
        .expect(200);

      const resB = await request(app)
        .get('/api/v1/analytics/overview?period=30d')
        .set('Cookie', ownerBCookie)
        .expect(200);

      expect(resA.body.data.metrics.customers.current).toBe(3);
      expect(resB.body.data.metrics.customers.current).toBe(1);
      expect(resB.body.data.metrics.stamps.current).toBe(5);
    });

    it('scopes manager automatically to their assigned branch (Branch A1)', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/overview?period=30d')
        .set('Cookie', managerACookie)
        .expect(200);

      const metrics = res.body.data.metrics;
      // At Branch A1: 1 customer (Ali), 3 visits (2 stamps + 1 redeem), 11 stamps, 1 redemption
      expect(metrics.customers.current).toBe(1);
      expect(metrics.visits.current).toBe(3);
      expect(metrics.stamps.current).toBe(11);
      expect(metrics.redemptions.current).toBe(1);
    });

    it('rejects manager querying unassigned branch with 403 Forbidden', async () => {
      const res = await request(app)
        .get(`/api/v1/analytics/overview?branchId=${branchA2Id}`)
        .set('Cookie', managerACookie)
        .expect(403);

      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('rejects employee role with 403 Forbidden', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/overview')
        .set('Cookie', cashierACookie)
        .expect(403);

      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('2. Visits Over Time (GET /api/v1/analytics/visits)', () => {
    it('returns continuous date buckets for day interval', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/visits?period=7d&interval=day')
        .set('Cookie', ownerACookie)
        .expect(200);

      expect(res.body.data.interval).toBe('day');
      expect(Array.isArray(res.body.data.buckets)).toBe(true);
      expect(res.body.data.buckets.length).toBeGreaterThanOrEqual(7);

      const totalVisits = res.body.data.buckets.reduce(
        (acc: number, b: { visits: number }) => acc + b.visits,
        0,
      );
      expect(totalVisits).toBe(4);
    });

    it('scopes visits over time to manager assigned branch', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/visits?period=7d&interval=day')
        .set('Cookie', managerACookie)
        .expect(200);

      const totalVisits = res.body.data.buckets.reduce(
        (acc: number, b: { visits: number }) => acc + b.visits,
        0,
      );
      expect(totalVisits).toBe(3);
    });
  });

  describe('3. Inactive & Near-Reward Customers (GET /api/v1/analytics/inactive-customers)', () => {
    it('identifies inactive customer Omar (45 days inactive)', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/inactive-customers?inactiveDays=30')
        .set('Cookie', ownerACookie)
        .expect(200);

      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].name).toBe('Omar Inactive');
      expect(res.body.data[0].daysInactive).toBeGreaterThanOrEqual(44);
      expect(res.body.meta.total).toBe(1);
    });

    it('supports near-reward filter (stampsToReward)', async () => {
      // Card A2 has 2 stamps, stampsRequired = 10 -> stampsToReward = 8, inactive for 5 days
      const res = await request(app)
        .get('/api/v1/analytics/inactive-customers?inactiveDays=3&stampsToReward=8')
        .set('Cookie', ownerACookie)
        .expect(200);

      expect(res.body.data.some((c: { name: string }) => c.name === 'Sara Customer')).toBe(true);
    });
  });

  describe('4. Staff Performance & Anomalies (GET /api/v1/analytics/staff)', () => {
    it('returns performance activity per staff member', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/staff?period=30d')
        .set('Cookie', ownerACookie)
        .expect(200);

      expect(res.body.data.staff.length).toBeGreaterThanOrEqual(2);

      const mona = res.body.data.staff.find(
        (s: { staffId: string }) => s.staffId === managerAUserId,
      );
      expect(mona).toBeDefined();
      expect(mona.metrics.stampsIssued).toBe(11);
      expect(mona.metrics.redemptions).toBe(1);
      expect(mona.metrics.stampTransactions).toBe(2);
    });
  });

  describe('5. Reward Statistics (GET /api/v1/analytics/rewards)', () => {
    it('calculates rewards issued, redeemed, outstanding liability and average visits', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/rewards?period=30d')
        .set('Cookie', ownerACookie)
        .expect(200);

      const summary = res.body.data.summary;
      expect(summary.rewardsIssued).toBe(1);
      expect(summary.rewardsRedeemed).toBe(1);
      expect(summary.rewardsOutstanding).toBe(0);
      expect(summary.redemptionRate).toBe(100);
      expect(summary.averageVisitsToReward).toBe(4); // 4 visits / 1 reward

      expect(res.body.data.byProgram).toHaveLength(1);
      expect(res.body.data.byProgram[0].programName).toBe('Coffee Stamp Card');
      expect(res.body.data.byProgram[0].rewardsIssued).toBe(1);
      expect(res.body.data.byProgram[0].rewardsRedeemed).toBe(1);
    });
  });

  describe('6. Branch Comparison (GET /api/v1/analytics/branches)', () => {
    it('allows owner to compare performance across all branches', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/branches?period=30d')
        .set('Cookie', ownerACookie)
        .expect(200);

      expect(res.body.data.branches).toHaveLength(2);

      const b1 = res.body.data.branches.find(
        (b: { branchId: string }) => b.branchId === branchA1Id,
      );
      const b2 = res.body.data.branches.find(
        (b: { branchId: string }) => b.branchId === branchA2Id,
      );

      expect(b1).toBeDefined();
      expect(b1.visits).toBe(3);
      expect(b1.stampsIssued).toBe(11);
      expect(b1.redemptions).toBe(1);
      expect(b1.customers).toBe(1);

      expect(b2).toBeDefined();
      expect(b2.visits).toBe(1);
      expect(b2.stampsIssued).toBe(2);
      expect(b2.redemptions).toBe(0);
      expect(b2.customers).toBe(1);
    });

    it('rejects manager with 403 Forbidden', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/branches')
        .set('Cookie', managerACookie)
        .expect(403);

      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('rejects employee with 403 Forbidden', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/branches')
        .set('Cookie', cashierACookie)
        .expect(403);

      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('rejects unauthenticated request with 401 Unauthorized', async () => {
      const res = await request(app).get('/api/v1/analytics/branches').expect(401);

      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });
  });

  describe('7. Caching & Cache Invalidation', () => {
    it('populates Redis cache on initial query and invalidates upon new stamp transaction', async () => {
      // 1. Initial query to populate cache
      await request(app)
        .get('/api/v1/analytics/branches?period=30d')
        .set('Cookie', ownerACookie)
        .expect(200);

      // Verify cache keys exist in Redis for Shop A
      const keysBefore = await redis.keys(`analytics:${businessAId}:*`);
      expect(keysBefore.length).toBeGreaterThan(0);

      // Clear Redis cooldown on card before test stamp
      await redis.del(`cooldown:card:${cardA1Id}`);

      // 2. Perform a stamp transaction on Card A1
      await request(app)
        .post('/api/v1/stamps')
        .set('Cookie', managerACookie)
        .send({
          cardId: cardA1Id,
          branchId: branchA1Id,
          qty: 1,
          idempotencyKey: 'tx_a_stamp_inval_1',
        })
        .expect(200);

      // Wait a moment for async event listener to flush cache
      await new Promise((resolve) => setTimeout(resolve, 150));

      // 3. Verify Redis cache for Shop A was invalidated
      const keysAfter = await redis.keys(`analytics:${businessAId}:*`);
      expect(keysAfter.length).toBe(0);
    });
  });

  describe('8. Parameter Validation & Date Guardrails', () => {
    it('rejects custom date range where startDate is after endDate with 400', async () => {
      const res = await request(app)
        .get(
          '/api/v1/analytics/overview?period=custom&startDate=2026-11-20T00:00:00.000Z&endDate=2026-11-10T00:00:00.000Z',
        )
        .set('Cookie', ownerACookie)
        .expect(400);

      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('rejects date range exceeding 366 days with 400', async () => {
      const res = await request(app)
        .get(
          '/api/v1/analytics/overview?period=custom&startDate=2024-01-01T00:00:00.000Z&endDate=2026-11-20T00:00:00.000Z',
        )
        .set('Cookie', ownerACookie)
        .expect(400);

      expect(res.body.error.code).toBe('BAD_REQUEST');
    });
  });
});
