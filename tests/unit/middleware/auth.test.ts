import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  requireAuth,
  resolveTenantContext,
  requireRole,
  requireSuperadmin,
  getTenantContext,
} from '@/middleware/auth.js';
import { errorHandler } from '@/middleware/error-handler.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

describe('Middleware / Auth and Tenancy', () => {
  const mockUser: schema.User = {
    id: 'usr_owner_1',
    name: 'Ahmed Owner',
    email: 'owner@tany.local',
    emailVerified: true,
    image: null,
    role: 'user',
    banned: false,
    banReason: null,
    banExpires: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockSession: schema.Session = {
    id: 'sess_1',
    token: 'token_123',
    userId: 'usr_owner_1',
    activeOrganizationId: 'biz_123',
    impersonatedBy: null,
    ipAddress: '127.0.0.1',
    userAgent: 'test-agent',
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  function createMockAuth(sessionData: { user: schema.User; session: schema.Session } | null) {
    return {
      api: {
        getSession: vi.fn().mockResolvedValue(sessionData),
      },
    } as unknown as Auth;
  }

  describe('requireAuth', () => {
    it('returns 401 UNAUTHORIZED when session does not exist', async () => {
      const mockAuth = createMockAuth(null);
      const app = express();
      app.use(requireAuth({ auth: mockAuth }));
      app.get('/protected', (_req, res) => res.json({ ok: true }));
      app.use(errorHandler);

      const res = await request(app).get('/protected');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
      expect(res.body.error.message).toContain('Authentication required');
    });

    it('returns 403 FORBIDDEN when user is banned', async () => {
      const bannedUser = { ...mockUser, banned: true };
      const mockAuth = createMockAuth({ user: bannedUser, session: mockSession });
      const app = express();
      app.use(requireAuth({ auth: mockAuth }));
      app.get('/protected', (_req, res) => res.json({ ok: true }));
      app.use(errorHandler);

      const res = await request(app).get('/protected');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(res.body.error.message).toContain('banned');
    });

    it('attaches user and session to request and calls next when session is valid', async () => {
      const mockAuth = createMockAuth({ user: mockUser, session: mockSession });
      const app = express();
      app.use(requireAuth({ auth: mockAuth }));
      app.get('/protected', (req, res) => {
        res.json({
          userId: req.user?.id,
          sessionId: req.session?.id,
        });
      });
      app.use(errorHandler);

      const res = await request(app).get('/protected');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        userId: 'usr_owner_1',
        sessionId: 'sess_1',
      });
    });
  });

  describe('resolveTenantContext', () => {
    it('returns 403 FORBIDDEN when user is not a member of the active business', async () => {
      const mockAuth = createMockAuth({ user: mockUser, session: mockSession });
      const mockDb = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]), // No member record found
            }),
          }),
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const app = express();
      app.use(resolveTenantContext({ auth: mockAuth, db: mockDb }));
      app.get('/tenant-data', (_req, res) => res.json({ ok: true }));
      app.use(errorHandler);

      const res = await request(app).get('/tenant-data');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(res.body.error.message).toContain('not authorized to access this business');
    });

    it('resolves tenant context, sets AsyncLocalStorage, and grants access to downstream handlers', async () => {
      const mockAuth = createMockAuth({ user: mockUser, session: mockSession });
      let queryCount = 0;
      const mockDb = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockImplementation(() => {
              queryCount++;
              // First query: membership check in member table
              if (queryCount === 1) {
                return {
                  limit: vi.fn().mockResolvedValue([{ role: 'owner' }]),
                };
              }
              // Second query: business status and timezone check
              if (queryCount === 2) {
                return {
                  limit: vi
                    .fn()
                    .mockResolvedValue([{ status: 'active', timezone: 'Africa/Cairo' }]),
                };
              }
              // Third query: branch IDs query in branches table for owner
              return Promise.resolve([{ id: 'brn_main_1' }, { id: 'brn_alex_2' }]);
            }),
          }),
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const app = express();
      app.use(resolveTenantContext({ auth: mockAuth, db: mockDb }));
      app.get('/tenant-data', (_req, res) => {
        const context = getTenantContext();
        res.json({
          context,
        });
      });
      app.use(errorHandler);

      const res = await request(app).get('/tenant-data');
      expect(res.status).toBe(200);
      expect(res.body.context).toEqual({
        userId: 'usr_owner_1',
        businessId: 'biz_123',
        role: 'owner',
        branchIds: ['brn_main_1', 'brn_alex_2'],
        timezone: 'Africa/Cairo',
      });
    });

    it('rejects with 403 and revokes session when business is suspended', async () => {
      const mockAuth = createMockAuth({ user: mockUser, session: mockSession });
      let queryCount = 0;
      const mockDelete = vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([]),
      });

      const mockDb = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockImplementation(() => {
              queryCount++;
              if (queryCount === 1) {
                return { limit: vi.fn().mockResolvedValue([{ role: 'owner' }]) };
              }
              return {
                limit: vi
                  .fn()
                  .mockResolvedValue([{ status: 'suspended', timezone: 'Africa/Cairo' }]),
              };
            }),
          }),
        }),
        delete: mockDelete,
      } as unknown as PostgresJsDatabase<typeof schema>;

      const app = express();
      app.use(resolveTenantContext({ auth: mockAuth, db: mockDb }));
      app.get('/tenant-data', (_req, res) => res.json({ ok: true }));
      app.use(errorHandler);

      const res = await request(app).get('/tenant-data');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('BUSINESS_SUSPENDED');
      expect(mockDelete).toHaveBeenCalled();
    });

    it('rejects with 403 when business record does not exist', async () => {
      const mockAuth = createMockAuth({ user: mockUser, session: mockSession });
      let queryCount = 0;
      const mockDb = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockImplementation(() => {
              queryCount++;
              if (queryCount === 1) {
                return { limit: vi.fn().mockResolvedValue([{ role: 'owner' }]) };
              }
              return { limit: vi.fn().mockResolvedValue([]) }; // No business found
            }),
          }),
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const app = express();
      app.use(resolveTenantContext({ auth: mockAuth, db: mockDb }));
      app.get('/tenant-data', (_req, res) => res.json({ ok: true }));
      app.use(errorHandler);

      const res = await request(app).get('/tenant-data');
      expect(res.status).toBe(403);
      expect(res.body.error.message).toContain('Business not found or invalid tenant context');
    });

    it('rejects employee with 403 when staff profile is missing', async () => {
      const employeeUser = { ...mockUser, id: 'usr_emp_1' };
      const mockAuth = createMockAuth({ user: employeeUser, session: mockSession });
      let queryCount = 0;
      const mockDb = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockImplementation(() => {
              queryCount++;
              if (queryCount === 1) {
                return { limit: vi.fn().mockResolvedValue([{ role: 'employee' }]) };
              }
              if (queryCount === 2) {
                return {
                  limit: vi
                    .fn()
                    .mockResolvedValue([{ status: 'active', timezone: 'Africa/Cairo' }]),
                };
              }
              // Staff profile lookup returns empty
              return { limit: vi.fn().mockResolvedValue([]) };
            }),
          }),
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const app = express();
      app.use(resolveTenantContext({ auth: mockAuth, db: mockDb }));
      app.get('/tenant-data', (_req, res) => res.json({ ok: true }));
      app.use(errorHandler);

      const res = await request(app).get('/tenant-data');
      expect(res.status).toBe(403);
      expect(res.body.error.message).toContain(
        'Staff profile not configured or pending onboarding',
      );
    });

    it('rejects employee with 403 when staff account is deactivated', async () => {
      const employeeUser = { ...mockUser, id: 'usr_emp_1' };
      const mockAuth = createMockAuth({ user: employeeUser, session: mockSession });
      let queryCount = 0;
      const mockDb = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockImplementation(() => {
              queryCount++;
              if (queryCount === 1) {
                return { limit: vi.fn().mockResolvedValue([{ role: 'employee' }]) };
              }
              if (queryCount === 2) {
                return {
                  limit: vi
                    .fn()
                    .mockResolvedValue([{ status: 'active', timezone: 'Africa/Cairo' }]),
                };
              }
              return {
                limit: vi.fn().mockResolvedValue([{ isActive: false, branchIds: ['brn_1'] }]),
              };
            }),
          }),
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const app = express();
      app.use(resolveTenantContext({ auth: mockAuth, db: mockDb }));
      app.get('/tenant-data', (_req, res) => res.json({ ok: true }));
      app.use(errorHandler);

      const res = await request(app).get('/tenant-data');
      expect(res.status).toBe(403);
      expect(res.body.error.message).toContain('Your staff account has been deactivated');
    });

    it('allows superadmin to bypass membership checks with platform context', async () => {
      const superadminUser: schema.User = { ...mockUser, role: 'superadmin' };
      const superadminSession: schema.Session = { ...mockSession, activeOrganizationId: null };
      const mockAuth = createMockAuth({ user: superadminUser, session: superadminSession });

      const mockDb = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const app = express();
      app.use(resolveTenantContext({ auth: mockAuth, db: mockDb }));
      app.get('/tenant-data', (_req, res) => {
        const context = getTenantContext();
        res.json({ context });
      });
      app.use(errorHandler);

      const res = await request(app).get('/tenant-data');
      expect(res.status).toBe(200);
      expect(res.body.context.role).toBe('superadmin');
      expect(res.body.context.businessId).toBe('platform');
    });
  });

  describe('requireRole', () => {
    it('returns 401 UNAUTHORIZED if called outside of a tenant context', async () => {
      const app = express();
      app.get('/owner-only', requireRole('owner'), (_req, res) => res.json({ ok: true }));
      app.use(errorHandler);

      const res = await request(app).get('/owner-only');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('allows access when active role matches permitted roles', async () => {
      const mockAuth = createMockAuth({ user: mockUser, session: mockSession });
      let queryCount = 0;
      const mockDb = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockImplementation(() => {
              queryCount++;
              if (queryCount === 1) {
                return {
                  limit: vi.fn().mockResolvedValue([{ role: 'owner' }]),
                };
              }
              if (queryCount === 2) {
                return {
                  limit: vi
                    .fn()
                    .mockResolvedValue([{ status: 'active', timezone: 'Africa/Cairo' }]),
                };
              }
              return Promise.resolve([{ id: 'brn_main_1' }]);
            }),
          }),
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const app = express();
      app.use(resolveTenantContext({ auth: mockAuth, db: mockDb }));
      app.get('/owner-or-manager', requireRole('owner', 'manager'), (_req, res) =>
        res.json({ access: 'granted' }),
      );
      app.use(errorHandler);

      const res = await request(app).get('/owner-or-manager');
      expect(res.status).toBe(200);
      expect(res.body.access).toBe('granted');
    });

    it('returns 403 FORBIDDEN when active role does not match permitted roles', async () => {
      const employeeUser = { ...mockUser, id: 'usr_emp_1' };
      const mockAuth = createMockAuth({ user: employeeUser, session: mockSession });
      let queryCount = 0;
      const mockDb = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockImplementation(() => {
              queryCount++;
              if (queryCount === 1) {
                return {
                  limit: vi.fn().mockResolvedValue([{ role: 'employee' }]),
                };
              }
              if (queryCount === 2) {
                return {
                  limit: vi
                    .fn()
                    .mockResolvedValue([{ status: 'active', timezone: 'Africa/Cairo' }]),
                };
              }
              return {
                limit: vi.fn().mockResolvedValue([{ isActive: true, branchIds: ['brn_main_1'] }]),
              };
            }),
          }),
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const app = express();
      app.use(resolveTenantContext({ auth: mockAuth, db: mockDb }));
      app.get('/owner-only', requireRole('owner'), (_req, res) => res.json({ access: 'granted' }));
      app.use(errorHandler);

      const res = await request(app).get('/owner-only');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(res.body.error.message).toContain('Access denied');
    });
  });

  describe('requireSuperadmin', () => {
    it('returns 401 UNAUTHORIZED if req.user is missing', async () => {
      const app = express();
      app.get('/superadmin-area', requireSuperadmin, (_req, res) => res.json({ ok: true }));
      app.use(errorHandler);

      const res = await request(app).get('/superadmin-area');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 403 FORBIDDEN if req.user is not a superadmin', async () => {
      const app = express();
      app.use((req, _res, next) => {
        req.user = mockUser; // role = 'user'
        next();
      });
      app.get('/superadmin-area', requireSuperadmin, (_req, res) => res.json({ ok: true }));
      app.use(errorHandler);

      const res = await request(app).get('/superadmin-area');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(res.body.error.message).toContain('Superadmin access required');
    });

    it('grants access when req.user has superadmin role', async () => {
      const superadmin = { ...mockUser, role: 'superadmin' };
      const app = express();
      app.use((req, _res, next) => {
        req.user = superadmin;
        next();
      });
      app.get('/superadmin-area', requireSuperadmin, (_req, res) =>
        res.json({ access: 'granted_superadmin' }),
      );
      app.use(errorHandler);

      const res = await request(app).get('/superadmin-area');
      expect(res.status).toBe(200);
      expect(res.body.access).toBe('granted_superadmin');
    });
  });
});
