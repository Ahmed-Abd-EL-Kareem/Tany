import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext } from '@/middleware/auth.js';
import { createGetMeHandler } from '@/modules/auth/controller.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

describe('Auth Module / GET /api/v1/me', () => {
  const mockUser: schema.User = {
    id: 'usr_owner_100',
    name: 'Tarek Al-Aseel',
    email: 'tarek@alaseel.eg',
    emailVerified: true,
    image: 'https://images.tany.app/avatar.png',
    role: 'user',
    banned: false,
    banReason: null,
    banExpires: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockSession: schema.Session = {
    id: 'sess_abc123',
    token: 'token_secret_xyz',
    userId: 'usr_owner_100',
    activeOrganizationId: 'biz_cafe_1',
    impersonatedBy: null,
    ipAddress: '127.0.0.1',
    userAgent: 'test-client',
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockBusiness = {
    id: 'biz_cafe_1',
    name: 'Al-Aseel Cafe',
    slug: 'al-aseel-cafe',
    status: 'active',
  };

  const mockBranches = [
    {
      id: 'brn_main_1',
      name: 'الفرع الرئيسي',
      slug: 'main',
    },
    {
      id: 'brn_alex_2',
      name: 'فرع الإسكندرية',
      slug: 'alex',
    },
  ];

  function createMockAuth(sessionData: { user: schema.User; session: schema.Session } | null) {
    return {
      api: {
        getSession: vi.fn().mockResolvedValue(sessionData),
      },
    } as unknown as Auth;
  }

  function createTestApp(authMock: Auth, dbMock: PostgresJsDatabase<typeof schema>) {
    const app = express();
    app.use(express.json());

    app.get(
      '/api/v1/me',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      createGetMeHandler({ db: dbMock }),
    );

    app.use(errorHandler);
    return app;
  }

  it('rejects unauthenticated request with 401 UNAUTHORIZED', async () => {
    const authMock = createMockAuth(null);
    const dbMock = {} as PostgresJsDatabase<typeof schema>;
    const app = createTestApp(authMock, dbMock);

    const res = await request(app).get('/api/v1/me');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects banned user with 403 FORBIDDEN', async () => {
    const bannedUser: schema.User = { ...mockUser, banned: true, banReason: 'Violation of Terms' };
    const authMock = createMockAuth({ user: bannedUser, session: mockSession });
    const dbMock = {} as PostgresJsDatabase<typeof schema>;
    const app = createTestApp(authMock, dbMock);

    const res = await request(app).get('/api/v1/me');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(res.body.error.message).toContain('banned');
  });

  it('returns current owner user, role, active business, and accessible branches', async () => {
    const authMock = createMockAuth({ user: mockUser, session: mockSession });

    const dbMock = {
      select: vi.fn().mockImplementation(() => ({
        from: vi.fn().mockImplementation((table: unknown) => ({
          where: vi.fn().mockImplementation(() => {
            // 1. resolveTenantContext: check membership
            if (table === schema.member) {
              return {
                limit: vi.fn().mockResolvedValue([{ role: 'owner' }]),
              };
            }
            // 2. resolveTenantContext: branch ids
            // 4. getMeHandler: branches
            if (table === schema.branches) {
              return Promise.resolve(mockBranches);
            }
            // 3. getMeHandler: business
            if (table === schema.businesses) {
              return {
                limit: vi.fn().mockResolvedValue([mockBusiness]),
              };
            }
            if (table === schema.staffProfiles) {
              return {
                limit: vi.fn().mockResolvedValue([
                  {
                    isActive: true,
                    branchIds: [mockBranches[0].id],
                  },
                ]),
              };
            }
            return Promise.resolve([]);
          }),
        })),
      })),
    } as unknown as PostgresJsDatabase<typeof schema>;

    const app = createTestApp(authMock, dbMock);
    const res = await request(app).get('/api/v1/me');

    expect(res.status).toBe(200);
    expect(res.body.data).toBeDefined();

    // Verify user profile
    expect(res.body.data.user).toEqual({
      id: 'usr_owner_100',
      name: 'Tarek Al-Aseel',
      email: 'tarek@alaseel.eg',
      role: 'user',
      emailVerified: true,
      image: 'https://images.tany.app/avatar.png',
    });

    // Verify active shop role
    expect(res.body.data.role).toBe('owner');

    // Verify business details
    expect(res.body.data.business).toEqual(mockBusiness);

    // Verify branches list
    expect(res.body.data.branches).toEqual(mockBranches);

    // Verify brand tokens populated
    expect(res.body.data.brand).toBeDefined();
    expect(res.body.data.brand.tokens.primary).toBe('#18181B');
    expect(res.body.data.brand.version).toBe(1);

    // Verify ZERO sensitive fields leaked in response
    const rawString = JSON.stringify(res.body);
    expect(rawString).not.toContain('password');
    expect(rawString).not.toContain('token_secret_xyz');
    expect(rawString).not.toContain('impersonatedBy');
  });

  it('returns role employee when user is an employee in the active business', async () => {
    const employeeUser = { ...mockUser, id: 'usr_emp_200', name: 'Karim Employee' };
    const authMock = createMockAuth({ user: employeeUser, session: mockSession });

    const dbMock = {
      select: vi.fn().mockImplementation(() => ({
        from: vi.fn().mockImplementation((table: unknown) => ({
          where: vi.fn().mockImplementation(() => {
            if (table === schema.member) {
              return {
                limit: vi.fn().mockResolvedValue([{ role: 'employee' }]),
              };
            }
            if (table === schema.branches) {
              return Promise.resolve([mockBranches[0]]);
            }
            if (table === schema.businesses) {
              return {
                limit: vi.fn().mockResolvedValue([mockBusiness]),
              };
            }
            if (table === schema.staffProfiles) {
              return {
                limit: vi.fn().mockResolvedValue([
                  {
                    isActive: true,
                    branchIds: [mockBranches[0].id],
                  },
                ]),
              };
            }
            return Promise.resolve([]);
          }),
        })),
      })),
    } as unknown as PostgresJsDatabase<typeof schema>;

    const app = createTestApp(authMock, dbMock);
    const res = await request(app).get('/api/v1/me');

    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('employee');
    expect(res.body.data.business.name).toBe('Al-Aseel Cafe');
    expect(res.body.data.branches.length).toBe(1);
  });

  it('returns superadmin profile with null business and empty branches for platform access', async () => {
    const superadminUser: schema.User = {
      ...mockUser,
      id: 'usr_superadmin',
      role: 'superadmin',
    };
    const superadminSession: schema.Session = {
      ...mockSession,
      activeOrganizationId: null,
    };
    const authMock = createMockAuth({ user: superadminUser, session: superadminSession });

    const dbMock = {
      select: vi.fn().mockImplementation(() => ({
        from: vi.fn().mockImplementation(() => ({
          where: vi.fn().mockImplementation(() => ({
            limit: vi.fn().mockResolvedValue([]),
          })),
        })),
      })),
    } as unknown as PostgresJsDatabase<typeof schema>;

    const app = createTestApp(authMock, dbMock);
    const res = await request(app).get('/api/v1/me');

    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('superadmin');
    expect(res.body.data.business).toBeNull();
    expect(res.body.data.branches).toEqual([]);
    expect(res.body.data.brand).toBeNull();
  });

  it('registers GET /api/v1/me route in OpenAPI specification', async () => {
    await import('@/modules/auth/schemas.js');

    const doc = buildOpenApiDocument();
    expect(doc.paths['/api/v1/me']).toBeDefined();
    expect(doc.paths['/api/v1/me']?.get).toBeDefined();
    expect(doc.paths['/api/v1/me']?.get?.summary).toBe(
      'Get Current User Profile & Active Business',
    );
  });
});
