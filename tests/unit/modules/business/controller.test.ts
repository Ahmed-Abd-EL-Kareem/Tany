import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { errorHandler } from '@/middleware/error-handler.js';
import {
  createGetBusinessHandler,
  createUpdateBusinessHandler,
} from '@/modules/business/controller.js';
import { updateBusinessSchema } from '@/modules/business/schemas.js';
import { BusinessService } from '@/modules/business/service.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import { NotFoundError } from '@/platform/errors.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { Business } from '@/db/schema/business.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

describe('Business Controller / Routes', () => {
  const mockUser: schema.User = {
    id: 'usr_owner_1',
    name: 'Tarek Owner',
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
    id: 'sess_123',
    token: 'token_xyz',
    userId: 'usr_owner_1',
    activeOrganizationId: 'biz_cafe_1',
    impersonatedBy: null,
    ipAddress: '127.0.0.1',
    userAgent: 'test-client',
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockBusiness: Business = {
    id: 'biz_cafe_1',
    name: 'Al-Aseel Cafe',
    slug: 'al-aseel-cafe',
    status: 'active',
    contactEmail: 'contact@alaseel.eg',
    contactPhone: '+201012345678',
    locale: 'ar',
    timezone: 'Africa/Cairo',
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

  function createMockDb(memberRole: string | null = 'owner') {
    return {
      select: vi.fn().mockImplementation(() => ({
        from: vi.fn().mockImplementation((table: unknown) => ({
          where: vi.fn().mockImplementation(() => {
            if (table === schema.member) {
              return {
                limit: vi.fn().mockResolvedValue(memberRole ? [{ role: memberRole }] : []),
              };
            }
            if (table === schema.businesses) {
              return {
                limit: vi.fn().mockResolvedValue([mockBusiness]),
              };
            }
            if (table === schema.staffProfiles) {
              return {
                limit: vi.fn().mockResolvedValue([{ isActive: true, branchIds: ['brn_1'] }]),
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
    businessService: BusinessService,
  ) {
    const app = express();
    app.use(express.json());

    app.get(
      '/api/v1/business',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      createGetBusinessHandler(businessService),
    );

    app.patch(
      '/api/v1/business',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner'),
      validateBody(updateBusinessSchema),
      createUpdateBusinessHandler(businessService),
    );

    app.use(errorHandler);
    return app;
  }

  describe('GET /api/v1/business', () => {
    it('returns 200 OK and business profile for owner', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        getProfile: vi.fn().mockResolvedValue(mockBusiness),
      } as unknown as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/business');

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe('biz_cafe_1');
      expect(res.body.data.name).toBe('Al-Aseel Cafe');
      expect(res.body.data.locale).toBe('ar');
    });

    it('returns 200 OK for manager role', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('manager');
      const serviceMock = {
        getProfile: vi.fn().mockResolvedValue(mockBusiness),
      } as unknown as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/business');

      expect(res.status).toBe(200);
      expect(res.body.data.slug).toBe('al-aseel-cafe');
    });

    it('returns 200 OK for employee role', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('employee');
      const serviceMock = {
        getProfile: vi.fn().mockResolvedValue(mockBusiness),
      } as unknown as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/business');

      expect(res.status).toBe(200);
    });

    it('returns 401 UNAUTHORIZED when unauthenticated', async () => {
      const authMock = createMockAuth(null);
      const dbMock = createMockDb(null);
      const serviceMock = {} as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/business');

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 403 FORBIDDEN when user is not member of tenant', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb(null); // not a member
      const serviceMock = {} as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/business');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns 404 NOT_FOUND when business profile is missing', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        getProfile: vi.fn().mockRejectedValue(new NotFoundError('Business not found')),
      } as unknown as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/business');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('PATCH /api/v1/business', () => {
    it('returns 200 OK and updated profile for owner', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const updatedBusiness = {
        ...mockBusiness,
        name: 'Al-Aseel Updated',
        locale: 'en',
      };
      const serviceMock = {
        updateProfile: vi.fn().mockResolvedValue(updatedBusiness),
      } as unknown as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/business').send({
        name: 'Al-Aseel Updated',
        locale: 'en',
      });

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('Al-Aseel Updated');
      expect(res.body.data.locale).toBe('en');
    });

    it('blocks manager from updating business with 403 FORBIDDEN', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('manager');
      const serviceMock = {} as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/business').send({
        name: 'Manager Attempt',
      });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(res.body.error.message).toContain('owner');
    });

    it('blocks employee from updating business with 403 FORBIDDEN', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('employee');
      const serviceMock = {} as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/business').send({
        name: 'Employee Attempt',
      });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns 400 BAD_REQUEST when empty body is sent', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/business').send({});

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('returns 400 BAD_REQUEST when invalid email format is passed', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/business').send({
        contactEmail: 'not-an-email',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('returns 400 BAD_REQUEST when phone number is too short', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/business').send({
        contactPhone: '123',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('returns 400 BAD_REQUEST when unsupported locale is provided', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/business').send({
        locale: 'fr',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('returns 400 BAD_REQUEST when immutable slug is attempted to be mutated', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/business').send({
        name: 'New Name',
        slug: 'new-slug',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('returns 400 BAD_REQUEST when immutable status is attempted to be mutated', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as BusinessService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).patch('/api/v1/business').send({
        status: 'suspended',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });
  });

  describe('OpenAPI Integration', () => {
    it('registers GET and PATCH /api/v1/business in the OpenAPI document', async () => {
      await import('@/modules/business/openapi.js');
      const doc = buildOpenApiDocument();

      expect(doc.paths['/api/v1/business']).toBeDefined();
      expect(doc.paths['/api/v1/business']?.get).toBeDefined();
      expect(doc.paths['/api/v1/business']?.get?.summary).toBe('Get Business Profile');
      expect(doc.paths['/api/v1/business']?.patch).toBeDefined();
      expect(doc.paths['/api/v1/business']?.patch?.summary).toBe('Update Business Profile');
    });
  });
});
