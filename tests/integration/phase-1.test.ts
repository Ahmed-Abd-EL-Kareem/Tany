import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app.js';
import { apiRouter } from '@/routes/index.js';
import { createSqlClient } from '@/db/client.js';
import { createRedisClient, closeRedis } from '@/platform/redis.js';
import { setupTestDatabase, resetTestDatabase } from '../helpers/db.js';
import { db, closeDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import {
  requireAuth,
  resolveTenantContext,
  requireRole,
  requireSuperadmin,
} from '@/middleware/auth.js';
import { seedSuperadmin } from '@/modules/auth/superadmin.js';
import { emailSender, MemoryEmailSender } from '@/platform/email.js';
import { hashPassword } from 'better-auth/crypto';
import crypto from 'node:crypto';
import type postgres from 'postgres';
import type { Redis } from 'ioredis';

describe('Phase 1 Integration Test Suite - Authentication and Tenancy', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ?? 'postgres://app_test:app_test@localhost:5433/tany_test';
  const testRedisUrl = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380';

  let sql: postgres.Sql;
  let redis: Redis;
  const app = createApp();

  // Mount test route guards on apiRouter to verify role and superadmin enforcement
  apiRouter.get(
    '/test/owner-only',
    requireAuth(),
    resolveTenantContext(),
    requireRole('owner'),
    (_req, res) => {
      res.json({ ok: true, message: 'Welcome owner' });
    },
  );

  apiRouter.get('/test/superadmin-only', requireAuth(), requireSuperadmin, (_req, res) => {
    res.json({ ok: true, message: 'Welcome platform superadmin' });
  });

  beforeAll(async () => {
    sql = createSqlClient(testDbUrl);
    redis = createRedisClient(testRedisUrl);

    await setupTestDatabase(testDbUrl);
    await resetTestDatabase(sql);

    // Flush test redis database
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

  // Track session cookies and details across test steps
  let ownerACookie: string;
  let ownerBCookie: string;
  let shopABusinessId: string;
  let shopBBusinessId: string;
  let employeeCookie: string;

  function extractCookies(cookies: unknown): string {
    if (Array.isArray(cookies)) {
      return cookies.join('; ');
    }
    if (typeof cookies === 'string') {
      return cookies;
    }
    return '';
  }

  describe('1. Business Registration, Login, and Tenant Profile (/me)', () => {
    it('registers a business with owner, shop, default branch, and credential account', async () => {
      const res = await request(app).post('/api/v1/auth/register-business').send({
        businessName: 'Al-Aseel Roastery',
        ownerName: 'Tarek Nour',
        email: 'tarek@alaseel.eg',
        password: 'Password123!',
      });

      expect(res.status).toBe(201);
      expect(res.body.data).toBeDefined();
      expect(res.body.data.business).toBeDefined();
      expect(res.body.data.business.name).toBe('Al-Aseel Roastery');
      expect(res.body.data.business.slug).toBe('al-aseel-roastery');
      expect(res.body.data.user.email).toBe('tarek@alaseel.eg');
      expect(res.body.data.branch.name).toBe('الفرع الرئيسي');

      shopABusinessId = res.body.data.business.id;
    });

    it('authenticates owner with email & password and sets session cookie', async () => {
      const res = await request(app).post('/api/auth/sign-in/email').send({
        email: 'tarek@alaseel.eg',
        password: 'Password123!',
      });

      expect(res.status).toBe(200);
      expect(res.body.user).toBeDefined();
      expect(res.body.user.email).toBe('tarek@alaseel.eg');

      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      ownerACookie = extractCookies(cookies);
      expect(ownerACookie).toContain('tany');
    });

    it('GET /api/v1/me returns authenticated owner, active business, and branches without sensitive leaks', async () => {
      const res = await request(app).get('/api/v1/me').set('Cookie', ownerACookie);

      expect(res.status).toBe(200);
      expect(res.body.data).toBeDefined();

      const { user, role, business, branches } = res.body.data;
      expect(user.email).toBe('tarek@alaseel.eg');
      expect(user.name).toBe('Tarek Nour');
      expect(role).toBe('owner');

      expect(business).toBeDefined();
      expect(business.id).toBe(shopABusinessId);
      expect(business.name).toBe('Al-Aseel Roastery');
      expect(business.slug).toBe('al-aseel-roastery');

      expect(branches).toBeDefined();
      expect(branches.length).toBeGreaterThanOrEqual(1);
      expect(branches[0].name).toBe('الفرع الرئيسي');

      // Security check: no password or internal hashes leaked
      expect(res.text).not.toContain('Password123!');
      expect(res.text).not.toContain('password');
      expect(res.body.data.user.password).toBeUndefined();
    });
  });

  describe('2. Authentication Security and Rate Limiting', () => {
    it('rejects login with wrong password', async () => {
      const res = await request(app).post('/api/auth/sign-in/email').send({
        email: 'tarek@alaseel.eg',
        password: 'WrongPassword999!',
      });

      expect([400, 401]).toContain(res.status);
    });

    it('enforces rate limit (429 Too Many Requests) after repeated failed authentication attempts', async () => {
      const attackingIp = '198.51.100.77';

      // Configured RATE_LIMIT_AUTH_MAX is 10
      for (let i = 0; i < 10; i++) {
        await request(app)
          .post('/api/auth/sign-in/email')
          .set('X-Forwarded-For', attackingIp)
          .send({
            email: 'tarek@alaseel.eg',
            password: 'BadPassword!',
          });
      }

      // 11th request must be rejected with 429
      const rateLimitedRes = await request(app)
        .post('/api/auth/sign-in/email')
        .set('X-Forwarded-For', attackingIp)
        .send({
          email: 'tarek@alaseel.eg',
          password: 'BadPassword!',
        });

      expect(rateLimitedRes.status).toBe(429);
      expect(rateLimitedRes.header['ratelimit-limit']).toBe('10');
      expect(rateLimitedRes.header['ratelimit-remaining']).toBe('0');
      expect(rateLimitedRes.header['retry-after']).toBeDefined();
      expect(rateLimitedRes.body.error).toBeDefined();
      expect(rateLimitedRes.body.error.code).toBe('TOO_MANY_REQUESTS');
    });
  });

  describe('3. Role Enforcement (Owner vs Employee)', () => {
    beforeAll(async () => {
      // Create an employee member in Shop A
      const employeeId = crypto.randomUUID();
      const accountId = crypto.randomUUID();
      const memberId = crypto.randomUUID();
      const hashedPassword = await hashPassword('EmployeePass123!');

      await db.transaction(async (tx) => {
        await tx.insert(schema.user).values({
          id: employeeId,
          name: 'Ahmed Cashier',
          email: 'cashier@alaseel.eg',
          emailVerified: true,
          role: 'user',
          banned: false,
        });

        await tx.insert(schema.account).values({
          id: accountId,
          accountId: employeeId,
          providerId: 'credential',
          userId: employeeId,
          password: hashedPassword,
        });

        await tx.insert(schema.member).values({
          id: memberId,
          organizationId: shopABusinessId,
          userId: employeeId,
          role: 'employee',
        });

        await tx.insert(schema.staffProfiles).values({
          id: crypto.randomUUID(),
          businessId: shopABusinessId,
          userId: employeeId,
          role: 'employee',
          branchIds: [],
          dailyStampLimit: 100,
          isActive: true,
        });
      });

      // Login as employee
      const loginRes = await request(app).post('/api/auth/sign-in/email').send({
        email: 'cashier@alaseel.eg',
        password: 'EmployeePass123!',
      });

      expect(loginRes.status).toBe(200);
      employeeCookie = extractCookies(loginRes.headers['set-cookie']);
    });

    it('allows owner to access owner-only protected route', async () => {
      const res = await request(app).get('/api/v1/test/owner-only').set('Cookie', ownerACookie);

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
    });

    it('blocks employee from accessing owner-only protected route with 403 Forbidden', async () => {
      const res = await request(app).get('/api/v1/test/owner-only').set('Cookie', employeeCookie);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(res.body.error.message).toContain('Access denied');
    });
  });

  describe('4. Multi-Tenant Isolation and Cross-Tenant Boundaries', () => {
    it('registers a second shop (Shop B)', async () => {
      const res = await request(app).post('/api/v1/auth/register-business').send({
        businessName: 'Cairo Artisan Bakery',
        ownerName: 'Salma Bakery',
        email: 'salma@bakery.eg',
        password: 'Password123!',
      });

      expect(res.status).toBe(201);
      expect(res.body.data).toBeDefined();
      shopBBusinessId = res.body.data.business.id;
      expect(shopBBusinessId).not.toBe(shopABusinessId);

      const loginRes = await request(app).post('/api/auth/sign-in/email').send({
        email: 'salma@bakery.eg',
        password: 'Password123!',
      });

      expect(loginRes.status).toBe(200);
      ownerBCookie = extractCookies(loginRes.headers['set-cookie']);
    });

    it('each owner /me strictly returns only their own business data', async () => {
      // Owner A profile
      const resA = await request(app).get('/api/v1/me').set('Cookie', ownerACookie);

      expect(resA.status).toBe(200);
      expect(resA.body.data.business.id).toBe(shopABusinessId);
      expect(resA.body.data.business.name).toBe('Al-Aseel Roastery');

      // Owner B profile
      const resB = await request(app).get('/api/v1/me').set('Cookie', ownerBCookie);

      expect(resB.status).toBe(200);
      expect(resB.body.data.business.id).toBe(shopBBusinessId);
      expect(resB.body.data.business.name).toBe('Cairo Artisan Bakery');
    });

    it('rejects cross-tenant access when a user attempts to activate another business (tenant 403)', async () => {
      // Owner A attempts to impersonate or access Shop B's business context
      const res = await request(app)
        .get('/api/v1/me')
        .set('Cookie', ownerACookie)
        .set('X-Business-Id', shopBBusinessId);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(res.body.error.message).toContain('You are not authorized to access this business');
    });
  });

  describe('5. Platform Superadmin', () => {
    it('seeds superadmin idempotently', async () => {
      const email = 'superadmin@tany.test';
      const password = 'SuperSecretAdmin123!';

      // 1st run creates superadmin
      const firstRun = await seedSuperadmin({
        db,
        email,
        password,
        name: 'Master Admin',
      });

      expect(firstRun.created).toBe(true);
      expect(firstRun.userId).toBeDefined();

      // 2nd run is idempotent
      const secondRun = await seedSuperadmin({
        db,
        email,
        password,
        name: 'Master Admin',
      });

      expect(secondRun.created).toBe(false);
      expect(secondRun.userId).toBe(firstRun.userId);
      expect(secondRun.message).toContain('already exists');
    });

    it('blocks regular owners from superadmin-only route with 403', async () => {
      const res = await request(app)
        .get('/api/v1/test/superadmin-only')
        .set('Cookie', ownerACookie);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(res.body.error.message).toContain('Superadmin access required');
    });

    it('allows superadmin to access superadmin-only route', async () => {
      const loginRes = await request(app).post('/api/auth/sign-in/email').send({
        email: 'superadmin@tany.test',
        password: 'SuperSecretAdmin123!',
      });

      expect(loginRes.status).toBe(200);
      const superadminCookie = extractCookies(loginRes.headers['set-cookie']);

      const res = await request(app)
        .get('/api/v1/test/superadmin-only')
        .set('Cookie', superadminCookie);

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
    });
  });

  describe('6. Password Reset Lifecycle with Email Capture', () => {
    it('dispatches reset email, resets password with token, and verifies credential update', async () => {
      const memoryMailer = emailSender as MemoryEmailSender;
      if (memoryMailer.clear) {
        memoryMailer.clear();
      }

      const clientIp = '198.51.100.99';

      // 1. Request password reset
      const forgotRes = await request(app)
        .post('/api/auth/request-password-reset')
        .set('X-Forwarded-For', clientIp)
        .send({
          email: 'tarek@alaseel.eg',
          redirectTo: 'http://localhost:4000/reset-password',
        });

      expect(forgotRes.status).toBe(200);

      // 2. Capture email and extract token
      expect(memoryMailer.sentEmails.length).toBeGreaterThanOrEqual(1);
      const resetEmail = memoryMailer.sentEmails.find(
        (m) => m.to === 'tarek@alaseel.eg' && m.subject.includes('إعادة تعيين كلمة المرور'),
      );
      expect(resetEmail).toBeDefined();

      const emailContent = `${resetEmail?.text ?? ''} ${resetEmail?.html ?? ''}`;
      const tokenMatch = emailContent.match(/(?:token=|Token:\s*)([a-zA-Z0-9_-]+)/i);
      expect(tokenMatch).not.toBeNull();
      const resetToken = tokenMatch![1];
      expect(resetToken.length).toBeGreaterThan(0);

      // 3. Complete password reset with new password
      const resetRes = await request(app)
        .post('/api/auth/reset-password')
        .set('X-Forwarded-For', clientIp)
        .send({
          token: resetToken,
          newPassword: 'BrandNewPassword789!',
        });

      expect(resetRes.status).toBe(200);

      // 4. Verify old password fails
      const oldLoginRes = await request(app)
        .post('/api/auth/sign-in/email')
        .set('X-Forwarded-For', clientIp)
        .send({
          email: 'tarek@alaseel.eg',
          password: 'Password123!',
        });

      expect([400, 401]).toContain(oldLoginRes.status);

      // 5. Verify new password succeeds
      const newLoginRes = await request(app)
        .post('/api/auth/sign-in/email')
        .set('X-Forwarded-For', clientIp)
        .send({
          email: 'tarek@alaseel.eg',
          password: 'BrandNewPassword789!',
        });

      expect(newLoginRes.status).toBe(200);
      expect(newLoginRes.body.user).toBeDefined();
      expect(newLoginRes.body.user.email).toBe('tarek@alaseel.eg');
    });
  });
});
