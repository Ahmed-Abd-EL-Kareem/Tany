import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import { createApp } from '@/app.js';
import { resetConfig } from '@/config/env.js';
import { createSqlClient, closeDb } from '@/db/client.js';
import { createRedisClient, closeRedis } from '@/platform/redis.js';
import { setupTestDatabase, resetTestDatabase } from '../helpers/db.js';
import { registerWalletSubscribers } from '@/modules/wallet/subscribers.js';
import { FakeWalletClient } from '@/modules/wallet/clients/fake-wallet.client.js';
import { setWalletClientForTesting } from '@/modules/wallet/index.js';
import { walletQueue } from '@/modules/wallet/queue.js';
import type postgres from 'postgres';
import type { Redis } from 'ioredis';

describe('Phase 5 Integration Test Suite - Google Wallet Integration', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ?? 'postgres://app_test:app_test@localhost:5433/tany_test';
  const testRedisUrl = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380';

  let sql: postgres.Sql;
  let redis: Redis;
  let unsubscribeWallet: () => void;
  const fakeClient = new FakeWalletClient();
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

  const callbackSecret = 'test-phase-5-callback-secret-jwt-12345';
  let ownerCookie: string;
  let _businessId: string;
  let branchId: string;
  let cashierCookie: string;
  let programId: string;
  const programSlug = 'cairo-coffee-club';
  let card1Id: string;
  let card1PublicId: string;

  beforeAll(async () => {
    sql = createSqlClient(testDbUrl);
    redis = createRedisClient(testRedisUrl);

    await setupTestDatabase(testDbUrl);
    await resetTestDatabase(sql);
    await redis.flushdb();

    // Use fake wallet client in tests
    fakeClient.clear();
    setWalletClientForTesting(fakeClient);
    unsubscribeWallet = registerWalletSubscribers();
    process.env.GOOGLE_WALLET_CALLBACK_SECRET = callbackSecret;
    resetConfig();

    // 1. Register Business
    const regRes = await request(app)
      .post('/api/v1/auth/register-business')
      .send({
        businessName: 'Cairo Roasters',
        ownerName: 'Ahmed Owner',
        email: 'ahmed@cairoroasters.eg',
        password: 'Password123!',
      })
      .expect(201);

    _businessId = regRes.body.data.business.id;

    const loginRes = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'ahmed@cairoroasters.eg', password: 'Password123!' })
      .expect(200);
    ownerCookie = extractCookies(loginRes.headers['set-cookie']);

    // 2. Fetch Default Branch
    const branchRes = await request(app)
      .get('/api/v1/branches')
      .set('Cookie', ownerCookie)
      .expect(200);
    branchId = branchRes.body.data[0].id;

    // 3. Create Cashier
    await request(app)
      .post('/api/v1/staff')
      .set('Cookie', ownerCookie)
      .send({
        name: 'Samy Cashier',
        email: 'samy@cairoroasters.eg',
        password: 'Password123!',
        role: 'employee',
        branchIds: [branchId],
        dailyStampLimit: 50,
      })
      .expect(201);

    const cashierLogin = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'samy@cairoroasters.eg', password: 'Password123!' })
      .expect(200);
    cashierCookie = extractCookies(cashierLogin.headers['set-cookie']);

    // 4. Create Loyalty Program (inherits brand styling)
    const progRes = await request(app)
      .post('/api/v1/programs')
      .set('Cookie', ownerCookie)
      .send({
        name: 'Coffee Club',
        slug: programSlug,
        type: 'stamps',
        stampsRequired: 10,
        rewardText: 'Free Flat White',
        design: {
          carryOver: true,
        },
      })
      .expect(201);
    programId = progRes.body.data.id;

    await request(app)
      .post(`/api/v1/programs/${programId}/publish`)
      .set('Cookie', ownerCookie)
      .expect(200);

    // 5. Customer Public Join
    const joinRes = await request(app)
      .post(`/api/v1/public/join/${programSlug}`)
      .send({
        name: 'Karim Customer',
        phone: '01099887766',
      })
      .expect(201);

    card1PublicId = joinRes.body.data.card.publicId;

    const [cardRow] = await sql`
      SELECT id FROM cards WHERE public_id = ${card1PublicId}
    `;
    card1Id = cardRow.id;
  });

  afterAll(async () => {
    delete process.env.GOOGLE_WALLET_CALLBACK_SECRET;
    resetConfig();
    walletQueue.clear();
    setWalletClientForTesting(null);
    if (unsubscribeWallet) {
      unsubscribeWallet();
    }
    await resetTestDatabase(sql);
    await closeDb();
    await closeRedis();
  });

  describe('1. Join then request the wallet link', () => {
    it('returns signed Google Wallet Save URL containing the right class and object ids', async () => {
      const res = await request(app)
        .get(`/api/v1/public/cards/${card1PublicId}/google-wallet`)
        .expect(200);

      expect(res.body.data).toBeDefined();
      expect(res.body.data.saveUrl).toMatch(/^https:\/\/pay\.google\.com\/gp\/v\/save\//);
      expect(res.headers['cache-control']).toBe('no-cache, no-store, must-revalidate');

      // Verify that class and object were created in the fake wallet client
      const classes = fakeClient.getAllClasses();
      const objects = fakeClient.getAllObjects();

      expect(classes.length).toBeGreaterThanOrEqual(1);
      expect(objects.length).toBeGreaterThanOrEqual(1);

      const passClass = classes.find((c) => c.programName === 'Coffee Club');
      expect(passClass).toBeDefined();
      expect(passClass?.hexBackgroundColor).toBe('#18181B');

      const passObject = objects.find((o) => o.barcodeValue === card1PublicId);
      expect(passObject).toBeDefined();
      expect(passObject?.loyaltyPoints.balance).toBe(0);
      expect(passObject?.loyaltyPoints.label).toBe('Stamps');

      // Verify DB persistence of wallet class and wallet object
      const [classInDb] = await sql`
        SELECT * FROM wallet_classes WHERE program_id = ${programId}
      `;
      expect(classInDb).toBeDefined();
      expect(classInDb.class_id).toBe(passClass?.id);

      const [objectInDb] = await sql`
        SELECT * FROM wallet_objects WHERE card_id = ${card1Id}
      `;
      expect(objectInDb).toBeDefined();
      expect(objectInDb.object_id).toBe(passObject?.id);
      expect(objectInDb.state).toBe('ACTIVE');
    });

    it('redirects with 302 when redirect=true query parameter is passed', async () => {
      const res = await request(app)
        .get(`/api/v1/public/cards/${card1PublicId}/google-wallet?redirect=true`)
        .expect(302);

      expect(res.headers.location).toMatch(/^https:\/\/pay\.google\.com\/gp\/v\/save\//);
    });
  });

  describe('2. Stamping enqueues a wallet update and updates the pass', () => {
    it('applies the correct stamp count to the fake wallet client pass', async () => {
      // Cashier stamps the card
      const stampRes = await request(app)
        .post('/api/v1/stamps')
        .set('Cookie', cashierCookie)
        .send({
          cardId: card1Id,
          branchId,
          qty: 3,
          idempotencyKey: 'idem_p5_stamp_1',
        })
        .expect(200);

      expect(stampRes.body.data.card.stamps).toBe(3);

      // Wait for queue execution
      await new Promise((resolve) => setTimeout(resolve, 80));

      const [objectInDb] = await sql`
        SELECT * FROM wallet_objects WHERE card_id = ${card1Id}
      `;
      const passObject = await fakeClient.getObject(objectInDb.object_id);
      expect(passObject).toBeDefined();
      expect(passObject?.loyaltyPoints.balance).toBe(3);
    });
  });

  describe('3. Simulated wallet API failure does not block or fail stamp operations', () => {
    it('stamping succeeds in Postgres even when wallet client fails, and retries succeed', async () => {
      // Clear cooldown in redis so second stamp is permitted
      await redis.del(`cooldown:card:${card1Id}`);

      try {
        // Simulate Google Wallet API failure
        fakeClient.simulateFailure(true);

        // Cashier stamps the card again
        const stampRes = await request(app)
          .post('/api/v1/stamps')
          .set('Cookie', cashierCookie)
          .send({
            cardId: card1Id,
            branchId,
            qty: 2,
            idempotencyKey: 'idem_p5_stamp_2',
          })
          .expect(200);

        expect(stampRes.body.data.card.stamps).toBe(5);

        // Verify Postgres committed the transaction without any issues
        const [cardRow] = await sql`
          SELECT stamps FROM cards WHERE id = ${card1Id}
        `;
        expect(cardRow.stamps).toBe(5);

        // Background job experienced failure
        await new Promise((resolve) => setTimeout(resolve, 40));
        const pendingOrFailed = walletQueue.getJobsByType('update_card_object');
        expect(pendingOrFailed.length).toBeGreaterThan(0);

        // Restore wallet client service
        fakeClient.simulateFailure(false);

        // Re-run pending job or trigger sync
        const latestJob = pendingOrFailed[pendingOrFailed.length - 1];
        await walletQueue.executeJob(latestJob.id);

        const [objectInDb] = await sql`
          SELECT * FROM wallet_objects WHERE card_id = ${card1Id}
        `;
        const passObject = await fakeClient.getObject(objectInDb.object_id);
        expect(passObject?.loyaltyPoints.balance).toBe(5);
      } finally {
        fakeClient.simulateFailure(false);
      }
    });
  });

  describe('4. Brand change triggers wallet class styling update', () => {
    it('updates class styling when brand is modified', async () => {
      const updatedHex = '#0F766E';

      await request(app)
        .put('/api/v1/brand')
        .set('Cookie', ownerCookie)
        .send({
          primaryColor: updatedHex,
          secondaryColor: '#475569',
          accentColor: '#3B82F6',
          backgroundColor: '#FFFFFF',
          textColor: '#0F172A',
          fontKey: 'cairo',
          radius: 'md',
        })
        .expect(200);

      // Allow background queue to execute class sync
      await new Promise((resolve) => setTimeout(resolve, 80));

      const [classInDb] = await sql`
        SELECT * FROM wallet_classes WHERE program_id = ${programId}
      `;
      const updatedClass = await fakeClient.getClass(classInDb.class_id);
      expect(updatedClass).toBeDefined();
      expect(updatedClass?.hexBackgroundColor).toBe(updatedHex);
    });
  });

  describe('5. Google Wallet event callbacks and signature verification', () => {
    let objectId: string;

    beforeAll(async () => {
      const [objectInDb] = await sql`
        SELECT * FROM wallet_objects WHERE card_id = ${card1Id}
      `;
      objectId = objectInDb.object_id;
    });

    it('rejects callback with 401 when signature is missing', async () => {
      const res = await request(app)
        .post('/api/v1/google/callback')
        .send({
          eventType: 'del',
          objectId,
        })
        .expect(401);

      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('rejects callback with 401 when signature is invalid', async () => {
      const res = await request(app)
        .post('/api/v1/google/callback')
        .set('x-goog-signature', 'invalid_signature_hex')
        .send({
          eventType: 'del',
          objectId,
        })
        .expect(401);

      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('processes del event and marks object INACTIVE in database', async () => {
      const payload = {
        eventType: 'del',
        objectId,
      };
      const hmac = crypto
        .createHmac('sha256', callbackSecret)
        .update(JSON.stringify(payload))
        .digest('hex');

      const res = await request(app)
        .post('/api/v1/google/callback')
        .set('x-goog-signature', hmac)
        .send(payload)
        .expect(200);

      expect(res.body.data.received).toBe(true);
      expect(res.body.data.eventType).toBe('del');

      const [objectInDb] = await sql`
        SELECT state FROM wallet_objects WHERE object_id = ${objectId}
      `;
      expect(objectInDb.state).toBe('INACTIVE');
    });

    it('processes save event with Bearer authorization and restores ACTIVE in database', async () => {
      const payload = {
        eventType: 'save',
        objectId,
      };

      const res = await request(app)
        .post('/api/v1/google/callback')
        .set('Authorization', `Bearer ${callbackSecret}`)
        .send(payload)
        .expect(200);

      expect(res.body.data.received).toBe(true);
      expect(res.body.data.eventType).toBe('save');

      const [objectInDb] = await sql`
        SELECT state FROM wallet_objects WHERE object_id = ${objectId}
      `;
      expect(objectInDb.state).toBe('ACTIVE');
    });
  });
});
