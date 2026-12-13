import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app.js';
import { createSqlClient } from '@/db/client.js';
import { createRedisClient, closeRedis } from '@/platform/redis.js';
import { setupTestDatabase, resetTestDatabase } from '../helpers/db.js';
import { closeDb } from '@/db/client.js';
import { messagingProvider, MemoryMessagingProvider } from '@/modules/messaging/index.js';
import type postgres from 'postgres';
import type { Redis } from 'ioredis';

describe('Phase 3 Integration Test Suite - Programs, Customers, Cards, and Public Join', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ?? 'postgres://app_test:app_test@localhost:5433/tany_test';
  const testRedisUrl = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380';

  let sql: postgres.Sql;
  let redis: Redis;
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
  let managerCookie: string;
  let cashierCookie: string;
  let programId: string;
  const programSlug = 'coffee-rewards';

  // Shop B state (for cross-tenant checks)
  let ownerBCookie: string;
  let _shopBBusinessId: string;

  // Customer & Card state
  let customerPublicId: string;
  let customerId: string;

  beforeAll(async () => {
    sql = createSqlClient(testDbUrl);
    redis = createRedisClient(testRedisUrl);

    await setupTestDatabase(testDbUrl);
    await resetTestDatabase(sql);
    await redis.flushdb();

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

    // 3. Add Manager and Cashier to Shop A
    const branchRes = await request(app)
      .get('/api/v1/branches')
      .set('Cookie', ownerACookie)
      .expect(200);

    const mainBranchId = branchRes.body.data[0].id;

    await request(app)
      .post('/api/v1/staff')
      .set('Cookie', ownerACookie)
      .send({
        name: 'Karim Manager',
        email: 'karim@roastery.eg',
        password: 'Password123!',
        role: 'manager',
        branchIds: [mainBranchId],
      })
      .expect(201);

    const managerLoginRes = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'karim@roastery.eg', password: 'Password123!' })
      .expect(200);
    managerCookie = extractCookies(managerLoginRes.headers['set-cookie']);

    await request(app)
      .post('/api/v1/staff')
      .set('Cookie', ownerACookie)
      .send({
        name: 'Mona Cashier',
        email: 'mona@roastery.eg',
        password: 'Password123!',
        role: 'employee',
        branchIds: [mainBranchId],
      })
      .expect(201);

    const cashierLoginRes = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'mona@roastery.eg', password: 'Password123!' })
      .expect(200);
    cashierCookie = extractCookies(cashierLoginRes.headers['set-cookie']);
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

  describe('1. Programs CRUD, Validation, and Lifecycle State Machine', () => {
    it('creates a draft loyalty program with design tokens', async () => {
      const res = await request(app)
        .post('/api/v1/programs')
        .set('Cookie', ownerACookie)
        .send({
          name: 'برنامج قهوة الصباح',
          slug: programSlug,
          type: 'stamps',
          stampsRequired: 10,
          rewardText: 'مشروب مجاني من اختيارك',
          design: {
            primaryColor: '#8B4513',
            icon: 'coffee',
          },
        })
        .expect(201);

      expect(res.body.data.id).toBeDefined();
      expect(res.body.data.status).toBe('draft');
      expect(res.body.data.slug).toBe(programSlug);
      expect(res.body.data.stampsRequired).toBe(10);
      programId = res.body.data.id;
    });

    it('rejects creating program with invalid threshold (< 2 or > 100)', async () => {
      await request(app)
        .post('/api/v1/programs')
        .set('Cookie', ownerACookie)
        .send({
          name: 'برنامج غير صالح',
          slug: 'invalid-threshold',
          type: 'stamps',
          stampsRequired: 1, // must be at least 2
          rewardText: 'مشروب',
        })
        .expect(400);

      await request(app)
        .post('/api/v1/programs')
        .set('Cookie', ownerACookie)
        .send({
          name: 'برنامج غير صالح',
          slug: 'invalid-threshold-high',
          type: 'stamps',
          stampsRequired: 101, // must be at most 100
          rewardText: 'مشروب',
        })
        .expect(400);
    });

    it('rejects joining a program while in draft status', async () => {
      const res = await request(app)
        .post(`/api/v1/public/join/${programSlug}`)
        .send({
          name: 'عميل اختبار',
          phone: '01099990001',
        })
        .expect(400);

      expect(res.body.error.message).toContain('not published');
    });

    it('publishes the program (draft -> published)', async () => {
      const res = await request(app)
        .post(`/api/v1/programs/${programId}/publish`)
        .set('Cookie', ownerACookie)
        .expect(200);

      expect(res.body.data.status).toBe('published');
    });

    it('rejects publishing an already published program (Bad Request)', async () => {
      const res = await request(app)
        .post(`/api/v1/programs/${programId}/publish`)
        .set('Cookie', ownerACookie)
        .expect(400);

      expect(res.body.error.message).toContain('already published');
    });
  });

  describe('2. Join QR Generation', () => {
    it('returns PNG image buffer for published program QR', async () => {
      const res = await request(app)
        .get(`/api/v1/programs/${programId}/qr?format=png`)
        .set('Cookie', ownerACookie)
        .expect(200);

      expect(res.headers['content-type']).toBe('image/png');
      expect(res.body).toBeInstanceOf(Buffer);
      expect(res.body.length).toBeGreaterThan(100);
    });

    it('returns SVG string for published program QR', async () => {
      const res = await request(app)
        .get(`/api/v1/programs/${programId}/qr?format=svg`)
        .set('Cookie', ownerACookie)
        .expect(200);

      expect(res.headers['content-type']).toContain('image/svg+xml');
      const text = res.text || res.body.toString('utf-8');
      expect(text).toContain('<svg');
      expect(text).toContain('</svg>');
    });
  });

  describe('3. Public Join Flow & Customer Enrollment', () => {
    it('returns public program details and shop branding on join page', async () => {
      const res = await request(app).get(`/api/v1/public/join/${programSlug}`).expect(200);

      expect(res.body.data.program.slug).toBe(programSlug);
      expect(res.body.data.program.status).toBe('published');
      expect(res.body.data.brand.businessId).toBe(shopABusinessId);
    });

    it('rejects join submission when anti-bot honeypot field is filled', async () => {
      const res = await request(app)
        .post(`/api/v1/public/join/${programSlug}`)
        .send({
          name: 'Bot Spammer',
          phone: '01099990002',
          website: 'http://spambot.com',
        })
        .expect(400);

      expect(res.body.error.message).toContain('Bot submission detected');
    });

    it('rejects invalid or non-Egyptian mobile number', async () => {
      await request(app)
        .post(`/api/v1/public/join/${programSlug}`)
        .send({
          name: 'Ahmed',
          phone: '123456', // Too short
        })
        .expect(400);

      await request(app)
        .post(`/api/v1/public/join/${programSlug}`)
        .send({
          name: 'Ahmed',
          phone: '+14155552671', // US number
        })
        .expect(400);
    });

    it('enrolls customer and issues a card on valid join request', async () => {
      const res = await request(app)
        .post(`/api/v1/public/join/${programSlug}`)
        .send({
          name: 'عمر شريف',
          phone: '01012345678',
          marketingConsent: true,
        })
        .expect(201);

      expect(res.body.data.isNewCard).toBe(true);
      expect(res.body.data.card.publicId).toMatch(/^crd_[0-9a-f]{36}$/);
      expect(res.body.data.card.stamps).toBe(0);
      expect(res.body.data.card.rewardsAvailable).toBe(0);
      expect(res.body.data.customer.phone).toBe('+201012345678');
      expect(res.body.data.customer.name).toBe('عمر شريف');

      customerPublicId = res.body.data.card.publicId;
      customerId = res.body.data.customer.id;
    });

    it('rejects unverified rejoin and deduplicates customer only after OTP verification (SEC-02)', async () => {
      const unverifiedRes = await request(app)
        .post(`/api/v1/public/join/${programSlug}`)
        .send({
          name: 'عمر شريف المعدل',
          phone: '+20 10 1234 5678', // Formatted with spaces & international prefix
          marketingConsent: true,
        })
        .expect(400);

      expect(unverifiedRes.body.data).toBeUndefined();

      if (messagingProvider instanceof MemoryMessagingProvider) {
        messagingProvider.clear();
      }

      await request(app)
        .post('/api/v1/public/otp/send')
        .send({ phone: '01012345678', purpose: 'join' })
        .expect(200);

      const memProvider = messagingProvider as MemoryMessagingProvider;
      const lastOtpMessage = memProvider.sentMessages.at(-1)?.renderedBody ?? '';
      const otpMatch = lastOtpMessage.match(/\b(\d{6})\b/);
      expect(otpMatch).not.toBeNull();
      const otpCode = otpMatch![1];

      const verifyRes = await request(app)
        .post('/api/v1/public/otp/verify')
        .send({ phone: '01012345678', code: otpCode, purpose: 'join' })
        .expect(200);

      const verificationToken = verifyRes.body.data.verificationToken as string;
      expect(typeof verificationToken).toBe('string');

      const res = await request(app)
        .post(`/api/v1/public/join/${programSlug}`)
        .send({
          name: 'عمر شريف المعدل',
          phone: '+20 10 1234 5678',
          marketingConsent: true,
          verificationToken,
        })
        .expect(201);

      expect(res.body.data.isNewCard).toBe(false);
      expect(res.body.data.card.publicId).toBe(customerPublicId);
      expect(res.body.data.customer.id).toBe(customerId);
    });
  });

  describe('4. Browser Fallback Card Endpoint', () => {
    it('returns sanitized card state, goal, reward, and brand aesthetic', async () => {
      const res = await request(app).get(`/api/v1/public/cards/${customerPublicId}`).expect(200);

      expect(res.headers['cache-control']).toBe('no-cache, no-store, must-revalidate');
      expect(res.body.data.card.publicId).toBe(customerPublicId);
      expect(res.body.data.card.stamps).toBe(0);
      expect(res.body.data.card.rewardsAvailable).toBe(0);
      expect(res.body.data.program.name).toBe('برنامج قهوة الصباح');
      expect(res.body.data.program.stampsRequired).toBe(10);
      expect(res.body.data.customer.name).toBe('عمر شريف');

      // Privacy: Ensure no token hashes or phone numbers are exposed to public
      expect(res.body.data.customer.phone).toBeUndefined();
      expect(res.body.data.customer.id).toBeUndefined();
      expect(res.body.data.card.cardTokenHash).toBeUndefined();
      expect(res.body.data.card.cardToken).toBeUndefined();
    });

    it('rejects malformed card public ID with 400 Bad Request', async () => {
      await request(app).get('/api/v1/public/cards/crd_short').expect(400);

      await request(app)
        .get('/api/v1/public/cards/tok_0123456789abcdef0123456789abcdef0123')
        .expect(400);
    });

    it('returns 404 Not Found for non-existent public ID', async () => {
      await request(app)
        .get('/api/v1/public/cards/crd_0123456789abcdef0123456789abcdef0123')
        .expect(404);
    });
  });

  describe('5. Merchant Customer Management & CSV Export', () => {
    it('lists and searches enrolled customers for owner and manager', async () => {
      const res = await request(app)
        .get('/api/v1/customers?search=عمر')
        .set('Cookie', ownerACookie)
        .expect(200);

      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe(customerId);
      expect(res.body.data[0].phone).toBe('+201012345678');
      expect(res.body.meta.total).toBe(1);

      // Manager can also list customers
      await request(app).get('/api/v1/customers').set('Cookie', managerCookie).expect(200);
    });

    it('forbids employee (cashier) from listing customers', async () => {
      await request(app).get('/api/v1/customers').set('Cookie', cashierCookie).expect(403);
    });

    it('updates customer internal notes', async () => {
      const res = await request(app)
        .patch(`/api/v1/customers/${customerId}`)
        .set('Cookie', managerCookie)
        .send({
          notes: 'عميل دائم يفضل حليب الشوفان',
        })
        .expect(200);

      expect(res.body.data.notes).toBe('عميل دائم يفضل حليب الشوفان');
    });

    it('allows owner to export customers as CSV with RFC 4180 escaping', async () => {
      const res = await request(app)
        .get('/api/v1/customers/export')
        .set('Cookie', ownerACookie)
        .expect(200);

      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toContain('attachment; filename="customers-');
      expect(res.text).toContain('ID,Name,Phone,Notes,Marketing Consent,Consent Date,Created At');
      expect(res.text).toContain('عمر شريف');
      expect(res.text).toContain('عميل دائم يفضل حليب الشوفان');
    });

    it('strictly forbids manager and employee from exporting CSV (403 Forbidden)', async () => {
      await request(app).get('/api/v1/customers/export').set('Cookie', managerCookie).expect(403);

      await request(app).get('/api/v1/customers/export').set('Cookie', cashierCookie).expect(403);
    });
  });

  describe('6. Multi-Tenant Isolation Boundaries', () => {
    it('prevents Shop B owner from accessing Shop A programs', async () => {
      await request(app)
        .get(`/api/v1/programs/${programId}`)
        .set('Cookie', ownerBCookie)
        .expect(404);

      await request(app)
        .post(`/api/v1/programs/${programId}/archive`)
        .set('Cookie', ownerBCookie)
        .expect(404);
    });

    it('prevents Shop B owner from listing, viewing, or exporting Shop A customers', async () => {
      // List customers for Shop B returns empty
      const listRes = await request(app)
        .get('/api/v1/customers')
        .set('Cookie', ownerBCookie)
        .expect(200);

      expect(listRes.body.data).toHaveLength(0);

      // Access Shop A customer detail returns 404
      await request(app)
        .get(`/api/v1/customers/${customerId}`)
        .set('Cookie', ownerBCookie)
        .expect(404);

      // Export for Shop B returns only header row
      const exportRes = await request(app)
        .get('/api/v1/customers/export')
        .set('Cookie', ownerBCookie)
        .expect(200);

      expect(exportRes.text).not.toContain('عمر شريف');
    });
  });

  describe('7. Program Archival', () => {
    it('allows manager to archive published program', async () => {
      const res = await request(app)
        .post(`/api/v1/programs/${programId}/archive`)
        .set('Cookie', managerCookie)
        .expect(200);

      expect(res.body.data.status).toBe('archived');
    });

    it('rejects joining an archived program', async () => {
      const res = await request(app)
        .post(`/api/v1/public/join/${programSlug}`)
        .send({
          name: 'عميل جديد',
          phone: '01211112222',
        })
        .expect(400);

      expect(res.body.error.message).toContain('not published');
    });
  });
});
