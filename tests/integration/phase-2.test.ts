import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app.js';
import { createSqlClient } from '@/db/client.js';
import { createRedisClient, closeRedis } from '@/platform/redis.js';
import { setupTestDatabase, resetTestDatabase } from '../helpers/db.js';
import { db, closeDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import { eq } from 'drizzle-orm';
import { registerAuditSubscribers } from '@/modules/audit/index.js';
import type postgres from 'postgres';
import type { Redis } from 'ioredis';

describe('Phase 2 Integration Test Suite - Business, Branches, Staff, and Brand System', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ?? 'postgres://app_test:app_test@localhost:5433/tany_test';
  const testRedisUrl = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380';

  let sql: postgres.Sql;
  let redis: Redis;
  let unsubscribeAudit: (() => void) | undefined;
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

  // Tenant state tracked across integration test scenarios
  let ownerACookie: string;
  let ownerAUserId: string;
  let shopABusinessId: string;
  let shopASlug: string;
  let branch1Id: string;
  let branch2Id: string;

  let ownerBCookie: string;
  let shopBBusinessId: string;
  let shopBSlug: string;

  let managerStaffId: string;
  let managerCookie: string;

  let cashierStaffId: string;
  let cashierCookie: string;

  beforeAll(async () => {
    sql = createSqlClient(testDbUrl);
    redis = createRedisClient(testRedisUrl);

    await setupTestDatabase(testDbUrl);
    await resetTestDatabase(sql);
    await redis.flushdb();

    // Register domain audit event listeners
    unsubscribeAudit = registerAuditSubscribers();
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

  describe('1. Business Registration & Initial Profiles', () => {
    it('registers Shop A (Cairo Roastery) and acquires owner session', async () => {
      const regRes = await request(app).post('/api/v1/auth/register-business').send({
        businessName: 'Cairo Roastery',
        ownerName: 'Ahmed Founder',
        email: 'founder@cairoroastery.eg',
        password: 'Password123!',
      });

      expect(regRes.status).toBe(201);
      shopABusinessId = regRes.body.data.business.id;
      shopASlug = regRes.body.data.business.slug;
      branch1Id = regRes.body.data.branch.id;
      ownerAUserId = regRes.body.data.user.id;

      const loginRes = await request(app).post('/api/auth/sign-in/email').send({
        email: 'founder@cairoroastery.eg',
        password: 'Password123!',
      });

      expect(loginRes.status).toBe(200);
      ownerACookie = extractCookies(loginRes.headers['set-cookie']);
      expect(ownerACookie).toContain('tany');
    });

    it('registers Shop B (Alex Bakery) for cross-tenant testing and acquires owner session', async () => {
      const regRes = await request(app).post('/api/v1/auth/register-business').send({
        businessName: 'Alex Bakery',
        ownerName: 'Mona Baker',
        email: 'mona@alexbakery.eg',
        password: 'Password123!',
      });

      expect(regRes.status).toBe(201);
      shopBBusinessId = regRes.body.data.business.id;
      shopBSlug = regRes.body.data.business.slug;
      expect(shopBSlug).toBe('alex-bakery');

      const loginRes = await request(app).post('/api/auth/sign-in/email').send({
        email: 'mona@alexbakery.eg',
        password: 'Password123!',
      });

      expect(loginRes.status).toBe(200);
      ownerBCookie = extractCookies(loginRes.headers['set-cookie']);
    });

    it('GET /api/v1/business returns Shop A profile with locale and status', async () => {
      const res = await request(app).get('/api/v1/business').set('Cookie', ownerACookie);

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(shopABusinessId);
      expect(res.body.data.name).toBe('Cairo Roastery');
      expect(res.body.data.slug).toBe(shopASlug);
      expect(res.body.data.status).toBe('active');
      expect(res.body.data.locale).toBe('ar');
    });

    it('PATCH /api/v1/business updates shop contactPhone and contactEmail', async () => {
      const res = await request(app).patch('/api/v1/business').set('Cookie', ownerACookie).send({
        contactPhone: '+201012345678',
        contactEmail: 'contact@cairoroastery.eg',
      });

      expect(res.status).toBe(200);
      expect(res.body.data.contactPhone).toBe('+201012345678');
      expect(res.body.data.contactEmail).toBe('contact@cairoroastery.eg');
    });
  });

  describe('2. Branches CRUD, Tenant Scoping & Soft Deactivation', () => {
    it('creates a second branch (Maadi) for Shop A', async () => {
      const res = await request(app).post('/api/v1/branches').set('Cookie', ownerACookie).send({
        name: 'فرع المعادي',
        slug: 'maadi',
        phone: '+201099887766',
        address: 'Street 9, Maadi, Cairo',
      });

      expect(res.status).toBe(201);
      expect(res.body.data.name).toBe('فرع المعادي');
      expect(res.body.data.slug).toBe('maadi');
      expect(res.body.data.businessId).toBe(shopABusinessId);
      expect(res.body.data.isActive).toBe(true);

      branch2Id = res.body.data.id;
    });

    it('lists branches for Shop A and verifies both branches exist', async () => {
      const res = await request(app).get('/api/v1/branches').set('Cookie', ownerACookie);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.meta.total).toBe(2);
    });

    it('cross-tenant: Shop B owner cannot access or modify Shop A branches (404)', async () => {
      const getRes = await request(app)
        .get(`/api/v1/branches/${branch2Id}`)
        .set('Cookie', ownerBCookie);
      expect(getRes.status).toBe(404);

      const patchRes = await request(app)
        .patch(`/api/v1/branches/${branch2Id}`)
        .set('Cookie', ownerBCookie)
        .send({ name: 'Hacked Branch' });
      expect(patchRes.status).toBe(404);

      const deleteRes = await request(app)
        .delete(`/api/v1/branches/${branch2Id}`)
        .set('Cookie', ownerBCookie);
      expect(deleteRes.status).toBe(404);
    });

    it('soft-deactivates Maadi branch and verifies inactive status', async () => {
      const delRes = await request(app)
        .delete(`/api/v1/branches/${branch2Id}`)
        .set('Cookie', ownerACookie);

      expect(delRes.status).toBe(200);
      expect(delRes.body.data.isActive).toBe(false);

      // Branch still exists when querying directly
      const getRes = await request(app)
        .get(`/api/v1/branches/${branch2Id}`)
        .set('Cookie', ownerACookie);
      expect(getRes.status).toBe(200);
      expect(getRes.body.data.isActive).toBe(false);

      // Re-activate Maadi branch for subsequent staff tests
      const reactivateRes = await request(app)
        .patch(`/api/v1/branches/${branch2Id}`)
        .set('Cookie', ownerACookie)
        .send({ isActive: true });
      expect(reactivateRes.status).toBe(200);
      expect(reactivateRes.body.data.isActive).toBe(true);
    });
  });

  describe('3. Staff Management, Role Hierarchy & Manager Branch Scoping', () => {
    it('creates a Manager assigned strictly to Branch 1 (Main) and a Cashier', async () => {
      // Create Manager assigned to Branch 1 only
      const managerRes = await request(app)
        .post('/api/v1/staff')
        .set('Cookie', ownerACookie)
        .send({
          name: 'Kareem Branch Manager',
          email: 'kareem.mgr@cairoroastery.eg',
          password: 'Password123!',
          role: 'manager',
          branchIds: [branch1Id],
          dailyStampLimit: 500,
        });

      expect(managerRes.status).toBe(201);
      expect(managerRes.body.data.role).toBe('manager');
      expect(managerRes.body.data.branchIds).toEqual([branch1Id]);
      managerStaffId = managerRes.body.data.id;
      expect(managerStaffId).toBeDefined();

      // Create Cashier assigned to Branch 1
      const cashierRes = await request(app)
        .post('/api/v1/staff')
        .set('Cookie', ownerACookie)
        .send({
          name: 'Omar Barista',
          email: 'omar.barista@cairoroastery.eg',
          password: 'Password123!',
          role: 'employee',
          branchIds: [branch1Id],
          dailyStampLimit: 100,
        });

      expect(cashierRes.status).toBe(201);
      expect(cashierRes.body.data.role).toBe('employee');
      cashierStaffId = cashierRes.body.data.id;
    });

    it('authenticates Manager and Cashier', async () => {
      const mgrLogin = await request(app).post('/api/auth/sign-in/email').send({
        email: 'kareem.mgr@cairoroastery.eg',
        password: 'Password123!',
      });
      expect(mgrLogin.status).toBe(200);
      managerCookie = extractCookies(mgrLogin.headers['set-cookie']);
      expect(managerCookie).toContain('tany');

      const cashierLogin = await request(app).post('/api/auth/sign-in/email').send({
        email: 'omar.barista@cairoroastery.eg',
        password: 'Password123!',
      });
      expect(cashierLogin.status).toBe(200);
      cashierCookie = extractCookies(cashierLogin.headers['set-cookie']);
      expect(cashierCookie).toContain('tany');
    });

    it('cashier (employee) is blocked from staff, branch, and brand management with 403', async () => {
      const staffRes = await request(app).get('/api/v1/staff').set('Cookie', cashierCookie);
      expect(staffRes.status).toBe(403);

      const branchRes = await request(app).get('/api/v1/branches').set('Cookie', cashierCookie);
      expect(branchRes.status).toBe(403);

      const brandRes = await request(app)
        .put('/api/v1/brand')
        .set('Cookie', cashierCookie)
        .send({ primaryColor: '#000000' });
      expect(brandRes.status).toBe(403);
    });

    it('manager is blocked from owner-only routes and from creating an owner or manager', async () => {
      // Manager cannot modify business
      const bizRes = await request(app)
        .patch('/api/v1/business')
        .set('Cookie', managerCookie)
        .send({ contactPhone: '+201111111111' });
      expect(bizRes.status).toBe(403);

      // Manager cannot modify brand
      const brandRes = await request(app)
        .put('/api/v1/brand')
        .set('Cookie', managerCookie)
        .send({ primaryColor: '#000000' });
      expect(brandRes.status).toBe(403);

      // Manager cannot create another manager (throws 403)
      const createMgrRes = await request(app)
        .post('/api/v1/staff')
        .set('Cookie', managerCookie)
        .send({
          name: 'Another Manager',
          email: 'another.mgr@cairoroastery.eg',
          password: 'Password123!',
          role: 'manager',
          branchIds: [branch1Id],
        });
      expect(createMgrRes.status).toBe(403);
    });

    it('manager cannot read or modify branches outside assigned scope', async () => {
      // Manager is assigned to branch1Id only. branch2Id (Maadi) is out of scope.
      const outOfScopeRes = await request(app)
        .get(`/api/v1/branches/${branch2Id}`)
        .set('Cookie', managerCookie);

      expect(outOfScopeRes.status).toBe(403);
      expect(outOfScopeRes.body.error.message).toContain('outside your assigned scope');

      // Manager listing branches only sees their assigned branch
      const listRes = await request(app).get('/api/v1/branches').set('Cookie', managerCookie);

      expect(listRes.status).toBe(200);
      expect(listRes.body.data).toHaveLength(1);
      expect(listRes.body.data[0].id).toBe(branch1Id);
    });

    it('cross-tenant: Shop B owner cannot view, modify, or reset password for Shop A staff', async () => {
      const getRes = await request(app)
        .get(`/api/v1/staff/${cashierStaffId}`)
        .set('Cookie', ownerBCookie);
      expect(getRes.status).toBe(404);

      const patchRes = await request(app)
        .patch(`/api/v1/staff/${cashierStaffId}`)
        .set('Cookie', ownerBCookie)
        .send({ name: 'Hacked Staff' });
      expect(patchRes.status).toBe(404);

      const resetRes = await request(app)
        .post(`/api/v1/staff/${cashierStaffId}/reset-password`)
        .set('Cookie', ownerBCookie)
        .send({ newPassword: 'HackedPassword123!' });
      expect(resetRes.status).toBe(404);

      const delRes = await request(app)
        .delete(`/api/v1/staff/${cashierStaffId}`)
        .set('Cookie', ownerBCookie);
      expect(delRes.status).toBe(404);
    });
  });

  describe('4. Deactivated Staff Lockout', () => {
    it('owner deactivates cashier and immediately revokes active session', async () => {
      const deactivateRes = await request(app)
        .delete(`/api/v1/staff/${cashierStaffId}`)
        .set('Cookie', ownerACookie);

      expect(deactivateRes.status).toBe(200);
      expect(deactivateRes.body.data.isActive).toBe(false);

      // Session was revoked in DB; accessing protected route with former cookie fails
      const meRes = await request(app).get('/api/v1/me').set('Cookie', cashierCookie);

      expect([401, 403]).toContain(meRes.status);
    });

    it('deactivated staff is blocked from accessing tenant resources even with fresh login', async () => {
      // Attempt login with credentials
      const loginRes = await request(app).post('/api/auth/sign-in/email').send({
        email: 'omar.barista@cairoroastery.eg',
        password: 'Password123!',
      });

      expect(loginRes.status).toBe(200);
      const freshCookie = extractCookies(loginRes.headers['set-cookie']);

      // Tenant resolution middleware blocks deactivated staff with 403
      const meRes = await request(app).get('/api/v1/me').set('Cookie', freshCookie);

      expect(meRes.status).toBe(403);
      expect(meRes.body.error.message).toContain('deactivated');
    });
  });

  describe('5. Brand Customization, WCAG Contrast & Token Derivation', () => {
    it('rejects brand updates with invalid hex color', async () => {
      const res = await request(app).put('/api/v1/brand').set('Cookie', ownerACookie).send({
        primaryColor: '#XYZ123',
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toBeDefined();
    });

    it('rejects brand updates with failing WCAG 2.1 contrast ratio (< 4.5:1)', async () => {
      // White text (#FFFFFF) on bright yellow background (#FEF08A) has contrast ~ 1.2:1
      const res = await request(app).put('/api/v1/brand').set('Cookie', ownerACookie).send({
        primaryColor: '#0F766E',
        backgroundColor: '#FEF08A',
        textColor: '#FFFFFF',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
      expect(res.body.error.message).toContain('WCAG contrast requirement failed');
    });

    it('creates initial custom brand record with valid WCAG colors', async () => {
      const res = await request(app).put('/api/v1/brand').set('Cookie', ownerACookie).send({
        primaryColor: '#1E293B',
        secondaryColor: '#475569',
        accentColor: '#3B82F6',
        backgroundColor: '#FFFFFF',
        textColor: '#0F172A',
        fontKey: 'cairo',
        radius: 'md',
      });

      expect(res.status).toBe(200);
      expect(res.body.data.primaryColor).toBe('#1E293B');
      expect(res.body.data.version).toBe(1);
    });

    it('updates brand with new primary color and increments version to 2', async () => {
      const res = await request(app).put('/api/v1/brand').set('Cookie', ownerACookie).send({
        primaryColor: '#0F766E',
        secondaryColor: '#475569',
        accentColor: '#F59E0B',
        backgroundColor: '#FFFFFF',
        textColor: '#0F172A',
        fontKey: 'cairo',
        radius: 'full',
      });

      expect(res.status).toBe(200);
      expect(res.body.data.primaryColor).toBe('#0F766E');
      expect(res.body.data.version).toBe(2);
      expect(res.body.data.radius).toBe('full');
      expect(res.body.data.fontKey).toBe('cairo');

      // Verify derived tokens
      const tokens = res.body.data.themeTokens;
      expect(tokens.primary).toBe('#0F766E');
      expect(tokens.primaryHover).toBeDefined();
      expect(tokens.primaryActive).toBeDefined();
      expect(tokens.primaryForeground).toBeDefined();
      expect(tokens.primarySoft).toBeDefined();
      expect(tokens.radiusValue).toBe('9999px');
      expect(tokens.fontFamily).toContain('Cairo');
    });

    it('employee calling /me sees the updated brand tokens and incremented version', async () => {
      const res = await request(app).get('/api/v1/me').set('Cookie', managerCookie);

      expect(res.status).toBe(200);
      expect(res.body.data.brand).toBeDefined();
      expect(res.body.data.brand.version).toBe(2);
      expect(res.body.data.brand.tokens.primary).toBe('#0F766E');
      expect(res.body.data.brand.tokens.radiusValue).toBe('9999px');
    });

    it('cross-tenant: Shop B brand is unaffected by Shop A updates', async () => {
      const res = await request(app).get('/api/v1/me').set('Cookie', ownerBCookie);

      expect(res.status).toBe(200);
      expect(res.body.data.business.id).toBe(shopBBusinessId);
      // Shop B remains on version 1 default brand
      expect(res.body.data.brand.version).toBe(1);
      expect(res.body.data.brand.tokens.primary).toBe('#18181B');
    });
  });

  describe('6. Logo & Asset Upload with Strict Security Validation', () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const svgMalicious = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert("xss")</script></svg>',
    );

    it('strictly rejects SVG uploads with 400 Bad Request', async () => {
      const res = await request(app)
        .post('/api/v1/brand/logo')
        .set('Cookie', ownerACookie)
        .attach('file', svgMalicious, 'vector-logo.svg');

      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('SVG images are not allowed for security reasons');
    });

    it('rejects spoofed file claiming to be PNG with invalid magic bytes', async () => {
      const fakePng = Buffer.from('NOT_A_PNG_FILE_JUST_PLAINTEXT');
      const res = await request(app)
        .post('/api/v1/brand/logo')
        .set('Cookie', ownerACookie)
        .attach('file', fakePng, 'logo.png');

      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('File content does not match allowed image formats');
    });

    it('rejects oversized files exceeding 2MB limit', async () => {
      // 2.5 MB buffer
      const oversizedBuffer = Buffer.alloc(2.5 * 1024 * 1024);
      // Prepend valid PNG header
      pngHeader.copy(oversizedBuffer, 0);

      const res = await request(app)
        .post('/api/v1/brand/logo')
        .set('Cookie', ownerACookie)
        .attach('file', oversizedBuffer, 'large-logo.png');

      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('File size exceeds 2MB limit');
    });

    it('rejects upload from manager or non-owner with 403 Forbidden', async () => {
      const res = await request(app)
        .post('/api/v1/brand/logo')
        .set('Cookie', managerCookie)
        .attach('file', pngHeader, 'logo.png');

      expect(res.status).toBe(403);
    });

    it('accepts valid PNG image upload and persists logoUrl', async () => {
      const res = await request(app)
        .post('/api/v1/brand/logo')
        .set('Cookie', ownerACookie)
        .attach('file', pngHeader, 'logo.png');

      expect(res.status).toBe(200);
      expect(res.body.data.logoUrl).toBeDefined();
      expect(res.body.data.logoUrl).toContain('cloudinary');

      // Verify /me immediately reflects the newly uploaded logoUrl
      const meRes = await request(app).get('/api/v1/me').set('Cookie', ownerACookie);

      expect(meRes.status).toBe(200);
      expect(meRes.body.data.brand.logoUrl).toBe(res.body.data.logoUrl);
    });
  });

  describe('7. Public Brand Sanitization Endpoint', () => {
    it('GET /api/v1/public/brand/:slug returns sanitized styling and strips internal IDs', async () => {
      const res = await request(app).get(`/api/v1/public/brand/${shopASlug}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toBeDefined();
      expect(res.body.data.name).toBe('Cairo Roastery');
      expect(res.body.data.slug).toBe(shopASlug);
      expect(res.body.data.primaryColor).toBe('#0F766E');
      expect(res.body.data.radius).toBe('full');
      expect(res.body.data.fontKey).toBe('cairo');
      expect(res.body.data.logoUrl).toBeDefined();
      expect(res.body.data.themeTokens).toBeDefined();

      // Ensure sensitive internal columns are NOT leaked
      expect(res.body.data.id).toBeUndefined();
      expect(res.body.data.businessId).toBeUndefined();
      expect(res.body.data.createdAt).toBeUndefined();
      expect(res.body.data.updatedAt).toBeUndefined();
    });

    it('GET /api/v1/public/brand/non-existent-slug returns 404', async () => {
      const res = await request(app).get('/api/v1/public/brand/completely-unknown-shop-slug-12345');

      expect(res.status).toBe(404);
      expect(res.body.error).toBeDefined();
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('8. Append-Only Audit Trail Verification', () => {
    it('verifies audit logs recorded for staff lifecycle and brand update events', async () => {
      // Query audit_logs directly for Shop A
      const logs = await db
        .select()
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.businessId, shopABusinessId));

      expect(logs.length).toBeGreaterThanOrEqual(3);

      const actions = logs.map((l) => l.action);
      expect(actions).toContain('staff.created');
      expect(actions).toContain('staff.deactivated');
      expect(actions).toContain('brand.updated');

      // Verify that actorId corresponds to owner A
      const staffCreatedLog = logs.find((l) => l.action === 'staff.created');
      expect(staffCreatedLog?.actorId).toBe(ownerAUserId);

      // Verify Shop B does not have any of Shop A's audit records
      const shopBLogs = await db
        .select()
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.businessId, shopBBusinessId));

      const crossContaminated = shopBLogs.some((l) => l.actorId === ownerAUserId);
      expect(crossContaminated).toBe(false);
    });
  });

  describe('9. Cross-Tenant Shared User Password Isolation (SEC-01)', () => {
    it('forbids resetting password of a staff member who belongs to multiple businesses and preserves other tenant sessions', async () => {
      // Invite Shop B's owner (mona@alexbakery.eg) as an employee in Shop A
      const inviteRes = await request(app)
        .post('/api/v1/staff')
        .set('Cookie', ownerACookie)
        .send({
          name: 'Mona Part-Time',
          email: 'mona@alexbakery.eg',
          password: 'IgnoredExistingUserPass123!',
          role: 'employee',
          branchIds: [branch1Id],
        })
        .expect(201);

      const sharedStaffId = inviteRes.body.data.id;

      // Verify Shop B owner's existing session works before any reset attempt
      await request(app).get('/api/v1/me').set('Cookie', ownerBCookie).expect(200);

      // Shop A owner MUST NOT be able to reset password of a shared user account
      const resetRes = await request(app)
        .post(`/api/v1/staff/${sharedStaffId}/reset-password`)
        .set('Cookie', ownerACookie)
        .send({ newPassword: 'HijackedPassword123!' })
        .expect(403);

      expect(resetRes.body.error.code).toBe('FORBIDDEN');

      // Shop B owner's session remains active and original password still works
      await request(app).get('/api/v1/me').set('Cookie', ownerBCookie).expect(200);
      await request(app)
        .post('/api/auth/sign-in/email')
        .send({ email: 'mona@alexbakery.eg', password: 'Password123!' })
        .expect(200);

      // Deactivating the shared user inside Shop A revokes only Shop A scope and preserves Shop B session
      const deactivateRes = await request(app)
        .delete(`/api/v1/staff/${sharedStaffId}`)
        .set('Cookie', ownerACookie)
        .expect(200);
      expect(deactivateRes.body.data.isActive).toBe(false);

      await request(app).get('/api/v1/me').set('Cookie', ownerBCookie).expect(200);
    });
  });
});
