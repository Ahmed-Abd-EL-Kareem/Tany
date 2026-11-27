import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { errorHandler } from '@/middleware/error-handler.js';
import {
  createListBranchesHandler,
  createGetBranchHandler,
  createCreateBranchHandler,
  createUpdateBranchHandler,
  createDeactivateBranchHandler,
} from '@/modules/branches/controller.js';
import { createBranchSchema, updateBranchSchema } from '@/modules/branches/schemas.js';
import { BranchesService } from '@/modules/branches/service.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import {
  NotFoundError,
  ForbiddenError,
  BadRequestError,
  ConflictError,
} from '@/platform/errors.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { Branch } from '@/db/schema/branches.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

describe('Branches Controller & Routes', () => {
  const mockUser: schema.User = {
    id: 'usr_1',
    name: 'Tarek Test',
    email: 'tarek@alaseel.eg',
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
    token: 'tok_1',
    userId: 'usr_1',
    activeOrganizationId: 'biz_cafe_1',
    impersonatedBy: null,
    ipAddress: '127.0.0.1',
    userAgent: 'test-client',
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockBranch: Branch = {
    id: 'brn_1',
    businessId: 'biz_cafe_1',
    name: 'الفرع الرئيسي',
    slug: 'main',
    address: 'Cairo',
    phone: '+201012345678',
    isActive: true,
    createdAt: new Date('2026-11-19T00:00:00.000Z'),
    updatedAt: new Date('2026-11-19T00:00:00.000Z'),
  };

  function createMockAuth(sessionData: { user: schema.User; session: schema.Session } | null) {
    return {
      api: {
        getSession: vi.fn().mockResolvedValue(sessionData),
      },
    } as unknown as Auth;
  }

  function createMockDb(role: string | null = 'owner', branchIds: string[] = ['brn_1']) {
    return {
      select: vi.fn().mockImplementation(() => ({
        from: vi.fn().mockImplementation((table: unknown) => ({
          where: vi.fn().mockImplementation(() => {
            if (table === schema.member) {
              return {
                limit: vi.fn().mockResolvedValue(role ? [{ role }] : []),
              };
            }
            if (table === schema.businesses) {
              return {
                limit: vi
                  .fn()
                  .mockResolvedValue([
                    { id: 'biz_cafe_1', status: 'active', timezone: 'Africa/Cairo' },
                  ]),
              };
            }
            if (table === schema.staffProfiles) {
              return {
                limit: vi.fn().mockResolvedValue([{ isActive: true, branchIds }]),
              };
            }
            if (table === schema.branches) {
              return Promise.resolve(branchIds.map((id) => ({ id })));
            }
            return {
              limit: vi.fn().mockResolvedValue([]),
            };
          }),
        })),
      })),
    } as unknown as PostgresJsDatabase<typeof schema>;
  }

  function createTestApp(
    authMock: Auth,
    dbMock: PostgresJsDatabase<typeof schema>,
    branchesService: BranchesService,
  ) {
    const app = express();
    app.use(express.json());

    app.get(
      '/api/v1/branches',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      createListBranchesHandler(branchesService),
    );

    app.post(
      '/api/v1/branches',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      validateBody(createBranchSchema),
      createCreateBranchHandler(branchesService),
    );

    app.get(
      '/api/v1/branches/:id',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      createGetBranchHandler(branchesService),
    );

    app.patch(
      '/api/v1/branches/:id',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      validateBody(updateBranchSchema),
      createUpdateBranchHandler(branchesService),
    );

    app.delete(
      '/api/v1/branches/:id',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      createDeactivateBranchHandler(branchesService),
    );

    app.use(errorHandler);
    return app;
  }

  describe('GET /api/v1/branches', () => {
    it('returns 200 OK with branches list and pagination meta', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        listBranches: vi.fn().mockResolvedValue({
          data: [mockBranch],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
      } as unknown as BranchesService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/branches');

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.meta.total).toBe(1);
    });

    it('blocks employee role with 403 FORBIDDEN', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('employee');
      const serviceMock = {} as BranchesService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/branches');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns 401 UNAUTHORIZED when unauthenticated', async () => {
      const authMock = createMockAuth(null);
      const dbMock = createMockDb(null);
      const serviceMock = {} as BranchesService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/branches');

      expect(res.status).toBe(401);
    });
  });

  describe('POST /api/v1/branches', () => {
    it('returns 201 Created on valid branch creation payload', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        createBranch: vi.fn().mockResolvedValue(mockBranch),
      } as unknown as BranchesService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).post('/api/v1/branches').send({
        name: 'الفرع الرئيسي',
        slug: 'main',
      });

      expect(res.status).toBe(201);
      expect(res.body.data.slug).toBe('main');
    });

    it('returns 409 CONFLICT on slug collision', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        createBranch: vi
          .fn()
          .mockRejectedValue(new ConflictError('A branch with this slug already exists')),
      } as unknown as BranchesService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).post('/api/v1/branches').send({
        name: 'الفرع الرئيسي',
        slug: 'main',
      });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
    });

    it('returns 400 BAD_REQUEST on invalid payload', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as BranchesService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).post('/api/v1/branches').send({
        name: 'A', // too short
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });
  });

  describe('GET /api/v1/branches/:id', () => {
    it('returns 200 OK with branch details', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        getBranch: vi.fn().mockResolvedValue(mockBranch),
      } as unknown as BranchesService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/branches/brn_1');

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe('brn_1');
    });

    it('returns 404 NOT_FOUND when branch does not exist', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        getBranch: vi.fn().mockRejectedValue(new NotFoundError('Branch not found')),
      } as unknown as BranchesService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/branches/missing');

      expect(res.status).toBe(404);
    });

    it('returns 403 FORBIDDEN when manager requests branch out of assigned scope', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('manager', ['brn_allowed']);
      const serviceMock = {
        getBranch: vi
          .fn()
          .mockRejectedValue(new ForbiddenError('Access denied: branch outside assigned scope')),
      } as unknown as BranchesService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/branches/brn_not_allowed');

      expect(res.status).toBe(403);
    });
  });

  describe('PATCH /api/v1/branches/:id', () => {
    it('returns 200 OK with updated branch', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const updatedBranch = { ...mockBranch, name: 'Renamed Branch' };
      const serviceMock = {
        updateBranch: vi.fn().mockResolvedValue(updatedBranch),
      } as unknown as BranchesService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/branches/brn_1').send({
        name: 'Renamed Branch',
      });

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('Renamed Branch');
    });

    it('returns 400 BAD_REQUEST on empty payload', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as BranchesService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/branches/brn_1').send({});

      expect(res.status).toBe(400);
    });
  });

  describe('DELETE /api/v1/branches/:id', () => {
    it('returns 200 OK with deactivated branch', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const deactivatedBranch = { ...mockBranch, isActive: false };
      const serviceMock = {
        deactivateBranch: vi.fn().mockResolvedValue(deactivatedBranch),
      } as unknown as BranchesService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).delete('/api/v1/branches/brn_1');

      expect(res.status).toBe(200);
      expect(res.body.data.isActive).toBe(false);
    });

    it('returns 400 BAD_REQUEST when attempting to deactivate last active branch', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        deactivateBranch: vi
          .fn()
          .mockRejectedValue(
            new BadRequestError('Cannot deactivate the only active branch of the business'),
          ),
      } as unknown as BranchesService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).delete('/api/v1/branches/brn_1');

      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('only active branch');
    });
  });

  describe('OpenAPI Integration', () => {
    it('registers all 5 branch routes in OpenAPI specification', async () => {
      await import('@/modules/branches/openapi.js');
      const doc = buildOpenApiDocument();

      expect(doc.paths['/api/v1/branches']).toBeDefined();
      expect(doc.paths['/api/v1/branches']?.get?.summary).toBe('List Branches');
      expect(doc.paths['/api/v1/branches']?.post?.summary).toBe('Create Branch');

      expect(doc.paths['/api/v1/branches/{id}']).toBeDefined();
      expect(doc.paths['/api/v1/branches/{id}']?.get?.summary).toBe('Get Branch Details');
      expect(doc.paths['/api/v1/branches/{id}']?.patch?.summary).toBe('Update Branch');
      expect(doc.paths['/api/v1/branches/{id}']?.delete?.summary).toBe('Deactivate Branch');
    });
  });
});
