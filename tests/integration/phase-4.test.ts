import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app.js';
import { createSqlClient, closeDb } from '@/db/client.js';
import { createRedisClient, closeRedis } from '@/platform/redis.js';
import { setupTestDatabase, resetTestDatabase } from '../helpers/db.js';
import { registerAuditSubscribers } from '@/modules/audit/index.js';
import type postgres from 'postgres';
import type { Redis } from 'ioredis';

describe('Phase 4 Integration & Concurrency Test Suite - Core Loyalty Engine', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ?? 'postgres://app_test:app_test@localhost:5433/tany_test';
  const testRedisUrl = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380';

  let sql: postgres.Sql;
  let redis: Redis;
  let unsubscribeAudit: () => void;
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

  // Shop A state
  let ownerACookie: string;
  let shopABusinessId: string;
  let branch1Id: string;
  let branch2Id: string;
  let managerCookie: string;
  let cashierACookie: string;
  let cashierBCookie: string;
  let cashierAUserId: string;
  let programId: string;
  const programSlug = 'roastery-club';

  // Shop B state (cross-tenant)
  let ownerBCookie: string;
  let _shopBBusinessId: string;

  // Loyalty Cards
  let card1Id: string;
  let card1Phone: string;
  let cardCId: string;

  beforeAll(async () => {
    sql = createSqlClient(testDbUrl);
    redis = createRedisClient(testRedisUrl);

    await setupTestDatabase(testDbUrl);
    await resetTestDatabase(sql);
    await redis.flushdb();
    unsubscribeAudit = registerAuditSubscribers();

    // 1. Register Shop A (Cairo Roastery)
    const registerARes = await request(app)
      .post('/api/v1/auth/register-business')
      .send({
        businessName: 'Cairo Roastery',
        ownerName: 'Tarek Owner',
        email: 'tarek@roastery.eg',
        password: 'Password123!',
      })
      .expect(201);

    shopABusinessId = registerARes.body.data.business.id;

    const ownerALogin = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'tarek@roastery.eg', password: 'Password123!' })
      .expect(200);
    ownerACookie = extractCookies(ownerALogin.headers['set-cookie']);

    // 2. Register Shop B (Alex Bakery)
    const registerBRes = await request(app)
      .post('/api/v1/auth/register-business')
      .send({
        businessName: 'Alex Bakery',
        ownerName: 'Omar Owner',
        email: 'omar@bakery.eg',
        password: 'Password123!',
      })
      .expect(201);

    _shopBBusinessId = registerBRes.body.data.business.id;

    const ownerBLogin = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'omar@bakery.eg', password: 'Password123!' })
      .expect(200);
    ownerBCookie = extractCookies(ownerBLogin.headers['set-cookie']);

    // 3. Branches Setup for Shop A
    const branchRes = await request(app)
      .get('/api/v1/branches')
      .set('Cookie', ownerACookie)
      .expect(200);
    branch1Id = branchRes.body.data[0].id;

    const branch2Res = await request(app)
      .post('/api/v1/branches')
      .set('Cookie', ownerACookie)
      .send({
        name: 'Heliopolis Branch',
        slug: 'heliopolis',
        address: 'Heliopolis, Cairo',
      })
      .expect(201);
    branch2Id = branch2Res.body.data.id;

    // 4. Staff Setup for Shop A
    // Manager assigned to Branch 1
    await request(app)
      .post('/api/v1/staff')
      .set('Cookie', ownerACookie)
      .send({
        name: 'Hossam Manager',
        email: 'hossam@roastery.eg',
        password: 'Password123!',
        role: 'manager',
        branchIds: [branch1Id],
      })
      .expect(201);

    const managerLogin = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'hossam@roastery.eg', password: 'Password123!' })
      .expect(200);
    managerCookie = extractCookies(managerLogin.headers['set-cookie']);

    // Cashier A assigned to Branch 1 with daily limit 10
    const cashierARes = await request(app)
      .post('/api/v1/staff')
      .set('Cookie', ownerACookie)
      .send({
        name: 'Ali Cashier',
        email: 'ali@roastery.eg',
        password: 'Password123!',
        role: 'employee',
        branchIds: [branch1Id],
        dailyStampLimit: 10,
      })
      .expect(201);
    cashierAUserId = cashierARes.body.data.userId;

    const cashierALogin = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'ali@roastery.eg', password: 'Password123!' })
      .expect(200);
    cashierACookie = extractCookies(cashierALogin.headers['set-cookie']);

    // Cashier B assigned to Branch 2
    await request(app)
      .post('/api/v1/staff')
      .set('Cookie', ownerACookie)
      .send({
        name: 'Mona Cashier',
        email: 'mona@roastery.eg',
        password: 'Password123!',
        role: 'employee',
        branchIds: [branch2Id],
        dailyStampLimit: 50,
      })
      .expect(201);

    const cashierBLogin = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'mona@roastery.eg', password: 'Password123!' })
      .expect(200);
    cashierBCookie = extractCookies(cashierBLogin.headers['set-cookie']);

    // 5. Loyalty Program Setup for Shop A (10 stamps = 1 free coffee, carryOver: true)
    const programRes = await request(app)
      .post('/api/v1/programs')
      .set('Cookie', ownerACookie)
      .send({
        name: 'Roastery Club',
        slug: programSlug,
        type: 'stamps',
        stampsRequired: 10,
        rewardText: 'Free Espresso Drink',
        design: {
          carryOver: true,
          primaryColor: '#6F4E37',
        },
      })
      .expect(201);
    programId = programRes.body.data.id;

    await request(app)
      .post(`/api/v1/programs/${programId}/publish`)
      .set('Cookie', ownerACookie)
      .expect(200);

    // 6. Enroll Customers in Shop A
    card1Phone = '01011112222';
    const joinRes = await request(app)
      .post(`/api/v1/public/join/${programSlug}`)
      .send({
        name: 'Amr Customer',
        phone: card1Phone,
      })
      .expect(201);

    const [card1Row] = await sql`
      SELECT id FROM cards WHERE public_id = ${joinRes.body.data.card.publicId}
    `;
    card1Id = card1Row.id;

    // Enroll Customer C for Concurrency Tests
    const joinCRes = await request(app)
      .post(`/api/v1/public/join/${programSlug}`)
      .send({
        name: 'Concurrent Customer',
        phone: '01099998888',
      })
      .expect(201);

    const [cardCRow] = await sql`
      SELECT id FROM cards WHERE public_id = ${joinCRes.body.data.card.publicId}
    `;
    cardCId = cardCRow.id;
  });

  afterAll(async () => {
    if (unsubscribeAudit) {
      unsubscribeAudit();
    }
    if (sql) {
      await sql.end({ timeout: 5 });
    }
    if (redis && redis.status !== 'end') {
      await redis.quit();
    }
    await closeDb();
    await closeRedis();
  });

  describe('1. Card Lookup Endpoint (Step 4.1)', () => {
    it('allows cashier to look up customer card by normalized phone number within assigned branch', async () => {
      const res = await request(app)
        .get(`/api/v1/cards/lookup?phone=${card1Phone}&branchId=${branch1Id}`)
        .set('Cookie', cashierACookie)
        .expect(200);

      expect(res.body.data.card.id).toBe(card1Id);
      expect(res.body.data.card.stamps).toBe(0);
      expect(res.body.data.card.rewardsAvailable).toBe(0);
      expect(res.body.data.customer.name).toBe('Amr Customer');
      expect(res.body.data.customer.phone).toBe('+201011112222');
      expect(res.body.data.program.name).toBe('Roastery Club');
      expect(res.body.data.program.stampsRequired).toBe(10);
    });

    it('forbids cashier lookup when branchId is omitted or outside assigned branches (SEC-03)', async () => {
      const omittedRes = await request(app)
        .get(`/api/v1/cards/lookup?phone=${card1Phone}`)
        .set('Cookie', cashierACookie)
        .expect(403);
      expect(omittedRes.body.error.code).toBe('FORBIDDEN');

      const wrongBranchRes = await request(app)
        .get(`/api/v1/cards/lookup?phone=${card1Phone}&branchId=${branch2Id}`)
        .set('Cookie', cashierACookie)
        .expect(403);
      expect(wrongBranchRes.body.error.code).toBe('FORBIDDEN');
    });

    it('rejects cross-tenant card lookup (Shop B cannot lookup Shop A card)', async () => {
      await request(app)
        .get(`/api/v1/cards/lookup?phone=${card1Phone}`)
        .set('Cookie', ownerBCookie)
        .expect(404);
    });
  });

  describe('2. Stamp Engine, Cooldown, and Daily Limit (Step 4.2)', () => {
    const stampIdemKey = 'idem_p4_stamp_1';

    it('adds stamps atomically and returns updated card state', async () => {
      const res = await request(app)
        .post('/api/v1/stamps')
        .set('Cookie', cashierACookie)
        .send({
          cardId: card1Id,
          branchId: branch1Id,
          qty: 2,
          idempotencyKey: stampIdemKey,
        })
        .expect(200);

      expect(res.body.data.replayed).toBe(false);
      expect(res.body.data.card.stamps).toBe(2);
      expect(res.body.data.card.rewardsAvailable).toBe(0);
      expect(res.body.data.transaction.type).toBe('stamp');
      expect(res.body.data.transaction.qty).toBe(2);
    });

    it('blocks rapid repeat stamp on the same card within cooldown window (429)', async () => {
      const res = await request(app)
        .post('/api/v1/stamps')
        .set('Cookie', cashierACookie)
        .send({
          cardId: card1Id,
          branchId: branch1Id,
          qty: 1,
          idempotencyKey: 'idem_p4_cooldown_test',
        })
        .expect(429);

      expect(res.body.error.message).toContain('Please wait');
    });

    it('replays identical response for matching idempotency key without duplicate stamps', async () => {
      // Idempotency replay precedes cooldown check
      const res = await request(app)
        .post('/api/v1/stamps')
        .set('Cookie', cashierACookie)
        .send({
          cardId: card1Id,
          branchId: branch1Id,
          qty: 2,
          idempotencyKey: stampIdemKey,
        })
        .expect(200);

      expect(res.body.data.replayed).toBe(true);
      expect(res.body.data.card.stamps).toBe(2);
    });

    it('blocks employee assigned to Branch 1 from issuing stamps at Branch 2 (403)', async () => {
      await redis.del(`cooldown:card:${card1Id}`);

      const res = await request(app)
        .post('/api/v1/stamps')
        .set('Cookie', cashierACookie)
        .send({
          cardId: card1Id,
          branchId: branch2Id,
          qty: 1,
          idempotencyKey: 'idem_p4_unauthorized_branch',
        })
        .expect(403);

      expect(res.body.error.message).toContain('not authorized to issue stamps at this branch');
    });

    it('enforces per-staff daily stamp limit (10 stamps for Cashier A)', async () => {
      await redis.del(`cooldown:card:${card1Id}`);

      // Cashier A already stamped 2. Let's stamp 8 more to hit limit of 10.
      await request(app)
        .post('/api/v1/stamps')
        .set('Cookie', cashierACookie)
        .send({
          cardId: card1Id,
          branchId: branch1Id,
          qty: 8,
          idempotencyKey: 'idem_p4_hit_daily_limit',
        })
        .expect(200);

      await redis.del(`cooldown:card:${card1Id}`);

      // Attempting 1 more stamp breaches daily limit
      const res = await request(app)
        .post('/api/v1/stamps')
        .set('Cookie', cashierACookie)
        .send({
          cardId: card1Id,
          branchId: branch1Id,
          qty: 1,
          idempotencyKey: 'idem_p4_exceed_daily_limit',
        })
        .expect(403);

      expect(res.body.error.message).toContain('Daily stamp limit (10) reached');

      // Verify audit entry for limit breach was recorded
      const auditRows = await sql`
        SELECT * FROM audit_logs
        WHERE business_id = ${shopABusinessId}
          AND action = 'staff.limit_breached'
          AND target = ${cashierAUserId}
      `;
      expect(auditRows.length).toBeGreaterThan(0);
    });
  });

  describe('3. Reward Threshold & Carry-Over Logic (Step 4.3)', () => {
    it('awards reward upon crossing threshold and carries over excess stamps', async () => {
      await redis.del(`cooldown:card:${card1Id}`);

      // Card 1 has 10 stamps (stampsRequired: 10, current rewards: 1, stamps: 0 because carryOver)
      // Check current card state via lookup
      const lookup = await request(app)
        .get(`/api/v1/cards/lookup?phone=${card1Phone}`)
        .set('Cookie', ownerACookie)
        .expect(200);

      expect(lookup.body.data.card.stamps).toBe(0);
      expect(lookup.body.data.card.rewardsAvailable).toBe(1);

      // Owner issues 14 stamps: 14 stamps = 1 reward + 4 carryover stamps
      const res = await request(app)
        .post('/api/v1/stamps')
        .set('Cookie', ownerACookie)
        .send({
          cardId: card1Id,
          branchId: branch1Id,
          qty: 14,
          idempotencyKey: 'idem_p4_carryover_test',
        })
        .expect(200);

      expect(res.body.data.card.rewardsAvailable).toBe(2); // 1 previous + 1 new
      expect(res.body.data.card.stamps).toBe(4); // 14 - 10 = 4 carried over
    });
  });

  describe('4. Reward Redemption Flow (Step 4.4)', () => {
    it('redeems available rewards and updates card counters atomically', async () => {
      const res = await request(app)
        .post('/api/v1/redemptions')
        .set('Cookie', cashierBCookie)
        .send({
          cardId: card1Id,
          branchId: branch2Id,
          qty: 1,
          idempotencyKey: 'idem_p4_redeem_1',
        })
        .expect(200);

      expect(res.body.data.replayed).toBe(false);
      expect(res.body.data.transaction.type).toBe('redeem');
      expect(res.body.data.card.rewardsAvailable).toBe(1); // 2 - 1 = 1
      expect(res.body.data.card.stamps).toBe(4); // Stamps progress preserved
    });

    it('safely replays redemption request on identical idempotency key', async () => {
      const res = await request(app)
        .post('/api/v1/redemptions')
        .set('Cookie', cashierBCookie)
        .send({
          cardId: card1Id,
          branchId: branch2Id,
          qty: 1,
          idempotencyKey: 'idem_p4_redeem_1',
        })
        .expect(200);

      expect(res.body.data.replayed).toBe(true);
      expect(res.body.data.card.rewardsAvailable).toBe(1);
    });

    it('rejects redemption when requested quantity exceeds available rewards (400)', async () => {
      // 1 reward remaining, requesting 2
      const res = await request(app)
        .post('/api/v1/redemptions')
        .set('Cookie', cashierBCookie)
        .send({
          cardId: card1Id,
          branchId: branch2Id,
          qty: 2,
          idempotencyKey: 'idem_p4_insufficient_rewards',
        })
        .expect(400);

      expect(res.body.error.message).toContain('Insufficient reward balance');
    });
  });

  describe('5. Void Lifecycle & Inconsistency Prevention (Step 4.5)', () => {
    let voidableTxId: string;

    it('issues stamps and allows manager to void the transaction', async () => {
      await redis.del(`cooldown:card:${card1Id}`);

      const stampRes = await request(app)
        .post('/api/v1/stamps')
        .set('Cookie', ownerACookie)
        .send({
          cardId: card1Id,
          branchId: branch1Id,
          qty: 3,
          idempotencyKey: 'idem_p4_stamp_to_void',
        })
        .expect(200);

      voidableTxId = stampRes.body.data.transaction.id;
      expect(stampRes.body.data.card.stamps).toBe(7); // 4 + 3 = 7

      // Employee cannot void
      await request(app)
        .post(`/api/v1/stamps/${voidableTxId}/void`)
        .set('Cookie', cashierBCookie)
        .send({
          reason: 'Cashier error',
          idempotencyKey: 'idem_p4_emp_void',
        })
        .expect(403);

      // Manager voids successfully
      const voidRes = await request(app)
        .post(`/api/v1/stamps/${voidableTxId}/void`)
        .set('Cookie', managerCookie)
        .send({
          reason: 'Customer was charged for double stamps by mistake',
          idempotencyKey: 'idem_p4_mgr_void_1',
        })
        .expect(200);

      expect(voidRes.body.data.card.stamps).toBe(4); // 7 - 3 = 4 restored
      expect(voidRes.body.data.transaction.type).toBe('void');
      expect(voidRes.body.data.transaction.qty).toBe(-3);

      // Verify audit entry for void
      const auditRows = await sql`
        SELECT * FROM audit_logs
        WHERE business_id = ${shopABusinessId}
          AND action = 'stamp.voided'
          AND target = ${voidableTxId}
      `;
      expect(auditRows.length).toBeGreaterThan(0);
    });

    it('rejects double voiding the same transaction (400)', async () => {
      const res = await request(app)
        .post(`/api/v1/stamps/${voidableTxId}/void`)
        .set('Cookie', managerCookie)
        .send({
          reason: 'Attempting duplicate void',
          idempotencyKey: 'idem_p4_second_void_key',
        })
        .expect(400);

      expect(res.body.error.message).toContain('already been voided');
    });

    it('rejects voiding if the earned reward was already redeemed', async () => {
      await redis.del(`cooldown:card:${card1Id}`);

      // Currently card has 4 stamps and 1 reward
      // Add 6 stamps: reaches 10 -> earns 1 new reward (now 2 rewards, 0 stamps)
      const stampRes = await request(app)
        .post('/api/v1/stamps')
        .set('Cookie', ownerACookie)
        .send({
          cardId: card1Id,
          branchId: branch1Id,
          qty: 6,
          idempotencyKey: 'idem_p4_stamp_earn_reward',
        })
        .expect(200);

      const thresholdTxId = stampRes.body.data.transaction.id;
      expect(stampRes.body.data.card.rewardsAvailable).toBe(2);

      // Customer redeems both rewards (rewards balance becomes 0)
      await request(app)
        .post('/api/v1/redemptions')
        .set('Cookie', ownerACookie)
        .send({
          cardId: card1Id,
          branchId: branch1Id,
          qty: 2,
          idempotencyKey: 'idem_p4_redeem_both',
        })
        .expect(200);

      // Attempting to void the stamp transaction that granted the reward must be rejected
      const voidRes = await request(app)
        .post(`/api/v1/stamps/${thresholdTxId}/void`)
        .set('Cookie', managerCookie)
        .send({
          reason: 'Voiding earned reward',
          idempotencyKey: 'idem_p4_void_earned_reward',
        })
        .expect(400);

      expect(voidRes.body.error.message).toContain('already been redeemed');
    });
  });

  describe('6. Transactions List & Manager Scoping (Step 4.6)', () => {
    it('rejects employees from viewing transaction history (403)', async () => {
      await request(app).get('/api/v1/transactions').set('Cookie', cashierBCookie).expect(403);
    });

    it('restricts manager to transactions from their assigned branch', async () => {
      const res = await request(app)
        .get('/api/v1/transactions?page=1&limit=50')
        .set('Cookie', managerCookie)
        .expect(200);

      expect(res.body.data.length).toBeGreaterThan(0);
      for (const tx of res.body.data) {
        expect(tx.branchId).toBe(branch1Id);
      }
    });

    it('allows owner to filter transactions by type and branch', async () => {
      const res = await request(app)
        .get('/api/v1/transactions?type=void')
        .set('Cookie', ownerACookie)
        .expect(200);

      expect(res.body.data.length).toBeGreaterThan(0);
      for (const tx of res.body.data) {
        expect(tx.type).toBe('void');
      }
    });
  });

  describe('7. Concurrency Stress Test Suite (Step 4.7)', () => {
    it('processes 50 concurrent parallel stamp requests without lost updates', async () => {
      // Card C starts with 0 stamps and 0 rewards
      const PARALLEL_REQUESTS = 50;
      const requests = Array.from({ length: PARALLEL_REQUESTS }, (_, i) => {
        return request(app)
          .post('/api/v1/stamps')
          .set('Cookie', ownerACookie) // Owner bypasses staff daily limit and cooldown
          .send({
            cardId: cardCId,
            branchId: branch1Id,
            qty: 1,
            idempotencyKey: `idem_concurrency_c_${i}_${Date.now()}`,
          });
      });

      const responses = await Promise.all(requests);

      // Verify all 50 requests succeeded
      for (const res of responses) {
        expect(res.status).toBe(200);
      }

      // Check final state of Card C in database
      const finalLookup = await request(app)
        .get('/api/v1/cards/lookup?phone=01099998888')
        .set('Cookie', ownerACookie)
        .expect(200);

      // 50 stamps with threshold 10 = exactly 5 rewards, 0 stamps
      expect(finalLookup.body.data.card.rewardsAvailable).toBe(5);
      expect(finalLookup.body.data.card.stamps).toBe(0);

      // Verify 50 transaction records exist in database for Card C
      const txRows = await sql`
        SELECT count(*)::int AS count
        FROM transactions
        WHERE card_id = ${cardCId} AND type = 'stamp'
      `;
      expect(txRows[0].count).toBe(50);
    });

    it('handles concurrent duplicate submissions with the same idempotency key safely', async () => {
      const DUPLICATE_KEY = `idem_racing_duplicate_${Date.now()}`;
      const PARALLEL_SUBMISSIONS = 10;

      const requests = Array.from({ length: PARALLEL_SUBMISSIONS }, () => {
        return request(app).post('/api/v1/stamps').set('Cookie', ownerACookie).send({
          cardId: cardCId,
          branchId: branch1Id,
          qty: 2,
          idempotencyKey: DUPLICATE_KEY,
        });
      });

      const responses = await Promise.all(requests);

      // All 10 requests must return 200 with the exact same transaction ID
      const txIds = new Set<string>();
      let replayedCount = 0;

      for (const res of responses) {
        expect(res.status).toBe(200);
        txIds.add(res.body.data.transaction.id);
        if (res.body.data.replayed) {
          replayedCount++;
        }
      }

      // Exactly 1 unique transaction ID was created
      expect(txIds.size).toBe(1);
      // At least 9 of the 10 were replayed
      expect(replayedCount).toBeGreaterThanOrEqual(PARALLEL_SUBMISSIONS - 1);

      // Check DB: exactly 1 transaction with this idempotency key was written
      const dbRows = await sql`
        SELECT count(*)::int AS count
        FROM transactions
        WHERE business_id = ${shopABusinessId} AND idempotency_key = ${DUPLICATE_KEY}
      `;
      expect(dbRows[0].count).toBe(1);
    });

    it('protects against race conditions in concurrent reward redemptions (no negative rewards)', async () => {
      // First, redeem 4 rewards so exactly 1 reward remains on Card C
      await request(app)
        .post('/api/v1/redemptions')
        .set('Cookie', ownerACookie)
        .send({
          cardId: cardCId,
          branchId: branch1Id,
          qty: 4,
          idempotencyKey: `idem_drain_rewards_${Date.now()}`,
        })
        .expect(200);

      // Card C now has exactly 1 reward available
      // Fire 5 concurrent redemption requests for 1 reward each
      const PARALLEL_REDEEMS = 5;
      const requests = Array.from({ length: PARALLEL_REDEEMS }, (_, i) => {
        return request(app)
          .post('/api/v1/redemptions')
          .set('Cookie', ownerACookie)
          .send({
            cardId: cardCId,
            branchId: branch1Id,
            qty: 1,
            idempotencyKey: `idem_race_redeem_${i}_${Date.now()}`,
          });
      });

      const responses = await Promise.all(requests);

      const successResponses = responses.filter((r) => r.status === 200);
      const failedResponses = responses.filter((r) => r.status === 400);

      // Exactly 1 redemption must succeed, and 4 must fail due to insufficient rewards
      expect(successResponses.length).toBe(1);
      expect(failedResponses.length).toBe(4);

      for (const failRes of failedResponses) {
        expect(failRes.body.error.message).toContain('Insufficient reward balance');
      }

      // Verify Card C rewards balance in DB is strictly 0 and NOT negative
      const cardRow = await sql`
        SELECT rewards_available FROM cards WHERE id = ${cardCId}
      `;
      expect(cardRow[0].rewards_available).toBe(0);
    });
  });
});
