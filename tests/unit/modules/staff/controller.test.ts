import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { errorHandler } from '@/middleware/error-handler.js';
import {
  createListStaffHandler,
  createGetStaffHandler,
  createCreateStaffHandler,
  createUpdateStaffHandler,
  createDeactivateStaffHandler,
  createResetPasswordHandler,
} from '@/modules/staff/controller.js';
import {
  createStaffSchema,
  updateStaffSchema,
  resetStaffPasswordSchema,
  type StaffProfileDto,
} from '@/modules/staff/schemas.js';
import { StaffService } from '@/modules/staff/service.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import {
  NotFoundError,
  ForbiddenError,
  BadRequestError,
  ConflictError,
} from '@/platform/errors.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

describe('Staff Controller & Routes', () => {
  const mockUser: schema.User = {
    id: 'usr_owner_1',
    name: 'Ahmed Owner',
    email: 'owner@alaseel.eg',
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
    userId: 'usr_owner_1',
    activeOrganizationId: 'biz_cafe_1',
    impersonatedBy: null,
    ipAddress: '127.0.0.1',
    userAgent: 'test-client',
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockStaff: StaffProfileDto = {
    id: 'stf_emp_1',
    businessId: 'biz_cafe_1',
    userId: 'usr_emp_1',
    name: 'Kareem Barista',
    email: 'kareem@alaseel.eg',
    role: 'employee',
    branchIds: ['brn_1'],
    dailyStampLimit: 100,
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

  function createMockDb(role: string | null = 'owner') {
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
                limit: vi.fn().mockResolvedValue([
                  {
                    isActive: true,
                    branchIds: ['brn_1'],
                  },
                ]),
              };
            }
            if (table === schema.branches) {
              return Promise.resolve([{ id: 'brn_1' }]);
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
    staffService: StaffService,
  ) {
    const app = express();
    app.use(express.json());

    app.get(
      '/api/v1/staff',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      createListStaffHandler(staffService),
    );

    app.post(
      '/api/v1/staff',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      validateBody(createStaffSchema),
      createCreateStaffHandler(staffService),
    );

    app.get(
      '/api/v1/staff/:id',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      createGetStaffHandler(staffService),
    );

    app.patch(
      '/api/v1/staff/:id',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      validateBody(updateStaffSchema),
      createUpdateStaffHandler(staffService),
    );

    app.delete(
      '/api/v1/staff/:id',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      createDeactivateStaffHandler(staffService),
    );

    app.post(
      '/api/v1/staff/:id/reset-password',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      validateBody(resetStaffPasswordSchema),
      createResetPasswordHandler(staffService),
    );

    app.use(errorHandler);
    return app;
  }

  describe('GET /api/v1/staff', () => {
    it('returns 200 OK with staff list and pagination meta', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        listStaff: vi.fn().mockResolvedValue({
          data: [mockStaff],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
      } as unknown as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/staff');

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.meta.total).toBe(1);
    });

    it('blocks employee role with 403 FORBIDDEN', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('employee');
      const serviceMock = {} as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/staff');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('POST /api/v1/staff', () => {
    it('returns 201 Created on valid payload', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        createStaff: vi.fn().mockResolvedValue(mockStaff),
      } as unknown as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app)
        .post('/api/v1/staff')
        .send({
          name: 'Kareem Barista',
          email: 'kareem@alaseel.eg',
          password: 'Password123!',
          role: 'employee',
          branchIds: ['brn_1'],
          dailyStampLimit: 100,
        });

      expect(res.status).toBe(201);
      expect(res.body.data.name).toBe('Kareem Barista');
    });

    it('returns 400 BAD_REQUEST on invalid email', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app)
        .post('/api/v1/staff')
        .send({
          name: 'Kareem Barista',
          email: 'not-an-email',
          password: 'Password123!',
          role: 'employee',
          branchIds: ['brn_1'],
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('returns 403 FORBIDDEN if manager attempts to create a manager', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('manager');
      const serviceMock = {
        createStaff: vi
          .fn()
          .mockRejectedValue(new ForbiddenError('Managers can only create employees')),
      } as unknown as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app)
        .post('/api/v1/staff')
        .send({
          name: 'Another Manager',
          email: 'mgr2@alaseel.eg',
          password: 'Password123!',
          role: 'manager',
          branchIds: ['brn_1'],
        });

      expect(res.status).toBe(403);
      expect(res.body.error.message).toContain('only create employees');
    });

    it('returns 409 CONFLICT if user already staff', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        createStaff: vi
          .fn()
          .mockRejectedValue(new ConflictError('User is already a staff member in this business')),
      } as unknown as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app)
        .post('/api/v1/staff')
        .send({
          name: 'Kareem Barista',
          email: 'kareem@alaseel.eg',
          password: 'Password123!',
          role: 'employee',
          branchIds: ['brn_1'],
        });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
    });
  });

  describe('GET /api/v1/staff/:id', () => {
    it('returns 200 OK with staff details', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        getStaff: vi.fn().mockResolvedValue(mockStaff),
      } as unknown as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/staff/stf_emp_1');

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe('stf_emp_1');
    });

    it('returns 404 NOT_FOUND when staff member does not exist', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        getStaff: vi.fn().mockRejectedValue(new NotFoundError('Staff member not found')),
      } as unknown as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/staff/stf_missing');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('PATCH /api/v1/staff/:id', () => {
    it('returns 200 OK on valid update', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const updated = { ...mockStaff, dailyStampLimit: 200 };
      const serviceMock = {
        updateStaff: vi.fn().mockResolvedValue(updated),
      } as unknown as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/staff/stf_emp_1').send({
        dailyStampLimit: 200,
      });

      expect(res.status).toBe(200);
      expect(res.body.data.dailyStampLimit).toBe(200);
    });

    it('returns 400 BAD_REQUEST on empty body', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/staff/stf_emp_1').send({});

      expect(res.status).toBe(400);
    });

    it('returns 400 BAD_REQUEST if owner attempts to deactivate self', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        updateStaff: vi
          .fn()
          .mockRejectedValue(new BadRequestError('Cannot deactivate the business owner')),
      } as unknown as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/staff/stf_owner').send({
        isActive: false,
      });

      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('Cannot deactivate the business owner');
    });
  });

  describe('DELETE /api/v1/staff/:id', () => {
    it('returns 200 OK on deactivation', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const deactivated = { ...mockStaff, isActive: false };
      const serviceMock = {
        deactivateStaff: vi.fn().mockResolvedValue(deactivated),
      } as unknown as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).delete('/api/v1/staff/stf_emp_1');

      expect(res.status).toBe(200);
      expect(res.body.data.isActive).toBe(false);
    });
  });

  describe('POST /api/v1/staff/:id/reset-password', () => {
    it('returns 200 OK on password reset', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        resetPassword: vi.fn().mockResolvedValue({
          success: true,
          message: 'Password reset successfully',
        }),
      } as unknown as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).post('/api/v1/staff/stf_emp_1/reset-password').send({
        newPassword: 'NewP@ssword123!',
      });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('returns 400 BAD_REQUEST if password < 8 chars', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as StaffService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).post('/api/v1/staff/stf_emp_1/reset-password').send({
        newPassword: 'short',
      });

      expect(res.status).toBe(400);
    });
  });

  describe('OpenAPI Integration', () => {
    it('registers all 6 staff routes in OpenAPI specification', async () => {
      await import('@/modules/staff/openapi.js');
      const doc = buildOpenApiDocument();

      expect(doc.paths['/api/v1/staff']).toBeDefined();
      expect(doc.paths['/api/v1/staff']?.get?.summary).toBe('List Staff');
      expect(doc.paths['/api/v1/staff']?.post?.summary).toBe('Create / Invite Staff');

      expect(doc.paths['/api/v1/staff/{id}']).toBeDefined();
      expect(doc.paths['/api/v1/staff/{id}']?.get?.summary).toBe('Get Staff Details');
      expect(doc.paths['/api/v1/staff/{id}']?.patch?.summary).toBe('Update Staff');
      expect(doc.paths['/api/v1/staff/{id}']?.delete?.summary).toBe('Deactivate Staff');

      expect(doc.paths['/api/v1/staff/{id}/reset-password']).toBeDefined();
      expect(doc.paths['/api/v1/staff/{id}/reset-password']?.post?.summary).toBe(
        'Reset Staff Password',
      );
    });
  });
});
