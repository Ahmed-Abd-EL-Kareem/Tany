import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { errorHandler } from '@/middleware/error-handler.js';
import {
  createListCustomersHandler,
  createGetCustomerHandler,
  createUpdateCustomerHandler,
  createExportCustomersHandler,
} from '@/modules/customers/controller.js';
import { updateCustomerBodySchema } from '@/modules/customers/schemas.js';
import { CustomersService } from '@/modules/customers/service.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import { NotFoundError } from '@/platform/errors.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { Customer } from '@/db/schema/customers.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

describe('Customers Controller & Routes', () => {
  const mockUser: schema.User = {
    id: 'usr_owner_1',
    name: 'Ahmed Owner',
    email: 'owner@cafe.eg',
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

  const mockCustomer: Customer = {
    id: 'cst_123',
    businessId: 'biz_cafe_1',
    name: 'أحمد محمود',
    phone: '+201012345678',
    notes: 'عميل دائم',
    marketingConsent: true,
    consentAt: new Date('2026-11-19T10:00:00.000Z'),
    consentSource: 'public_join',
    privacyPolicyVersion: null,
    consentTextVersion: null,
    deletedAt: null,
    createdAt: new Date('2026-11-19T09:00:00.000Z'),
    updatedAt: new Date('2026-11-19T09:00:00.000Z'),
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
    customersService: CustomersService,
  ) {
    const app = express();
    app.use(express.json());

    const router = express.Router();

    router.get(
      '/customers',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      createListCustomersHandler(customersService),
    );

    router.get(
      '/customers/export',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner'),
      createExportCustomersHandler(customersService),
    );

    router.get(
      '/customers/:id',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      createGetCustomerHandler(customersService),
    );

    router.patch(
      '/customers/:id',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      validateBody(updateCustomerBodySchema),
      createUpdateCustomerHandler(customersService),
    );

    app.use('/api/v1', router);
    app.use(errorHandler);

    return app;
  }

  let mockService: {
    listCustomers: ReturnType<typeof vi.fn>;
    getCustomer: ReturnType<typeof vi.fn>;
    updateCustomer: ReturnType<typeof vi.fn>;
    exportCustomersCsv: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockService = {
      listCustomers: vi.fn(),
      getCustomer: vi.fn(),
      updateCustomer: vi.fn(),
      exportCustomersCsv: vi.fn(),
    };
  });

  describe('GET /api/v1/customers', () => {
    it('returns 200 OK with paginated customers for owner', async () => {
      mockService.listCustomers.mockResolvedValue({
        items: [mockCustomer],
        total: 1,
        page: 1,
        limit: 20,
      });

      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb('owner');
      const app = createTestApp(auth, db, mockService as unknown as CustomersService);

      const res = await request(app)
        .get('/api/v1/customers?page=1&limit=20&search=أحمد')
        .expect(200);

      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe('cst_123');
      expect(res.body.meta.total).toBe(1);
      expect(mockService.listCustomers).toHaveBeenCalledWith('biz_cafe_1', {
        page: 1,
        limit: 20,
        search: 'أحمد',
      });
    });

    it('returns 200 OK for manager', async () => {
      mockService.listCustomers.mockResolvedValue({
        items: [mockCustomer],
        total: 1,
        page: 1,
        limit: 20,
      });

      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb('manager');
      const app = createTestApp(auth, db, mockService as unknown as CustomersService);

      await request(app).get('/api/v1/customers').expect(200);
    });

    it('returns 403 Forbidden for employee (cashier)', async () => {
      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb('employee');
      const app = createTestApp(auth, db, mockService as unknown as CustomersService);

      await request(app).get('/api/v1/customers').expect(403);
    });

    it('returns 401 Unauthorized when not logged in', async () => {
      const auth = createMockAuth(null);
      const db = createMockDb(null);
      const app = createTestApp(auth, db, mockService as unknown as CustomersService);

      await request(app).get('/api/v1/customers').expect(401);
    });
  });

  describe('GET /api/v1/customers/export', () => {
    it('returns 200 OK with CSV headers and content for owner', async () => {
      const sampleCsv =
        'ID,Name,Phone,Notes,Marketing Consent,Consent Date,Created At\r\ncst_123,Ahmed,+201012345678,,true,,2026-11-19\r\n';
      mockService.exportCustomersCsv.mockResolvedValue(sampleCsv);

      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb('owner');
      const app = createTestApp(auth, db, mockService as unknown as CustomersService);

      const res = await request(app).get('/api/v1/customers/export').expect(200);

      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toContain('attachment; filename="customers-');
      expect(res.text).toBe(sampleCsv);
      expect(mockService.exportCustomersCsv).toHaveBeenCalledWith('biz_cafe_1');
    });

    it('strictly forbids manager from exporting CSV (403 Forbidden)', async () => {
      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb('manager');
      const app = createTestApp(auth, db, mockService as unknown as CustomersService);

      await request(app).get('/api/v1/customers/export').expect(403);
      expect(mockService.exportCustomersCsv).not.toHaveBeenCalled();
    });

    it('strictly forbids employee from exporting CSV (403 Forbidden)', async () => {
      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb('employee');
      const app = createTestApp(auth, db, mockService as unknown as CustomersService);

      await request(app).get('/api/v1/customers/export').expect(403);
    });
  });

  describe('GET /api/v1/customers/:id', () => {
    it('returns 200 OK with customer details', async () => {
      mockService.getCustomer.mockResolvedValue(mockCustomer);

      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb('owner');
      const app = createTestApp(auth, db, mockService as unknown as CustomersService);

      const res = await request(app).get('/api/v1/customers/cst_123').expect(200);

      expect(res.body.data.id).toBe('cst_123');
      expect(res.body.data.name).toBe('أحمد محمود');
      expect(res.body.data.notes).toBe('عميل دائم');
      expect(mockService.getCustomer).toHaveBeenCalledWith('biz_cafe_1', 'cst_123');
    });

    it('returns 404 Not Found when customer does not exist', async () => {
      mockService.getCustomer.mockRejectedValue(new NotFoundError('Customer not found'));

      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb('owner');
      const app = createTestApp(auth, db, mockService as unknown as CustomersService);

      const res = await request(app).get('/api/v1/customers/cst_unknown').expect(404);

      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('PATCH /api/v1/customers/:id', () => {
    it('updates customer notes and returns 200 OK', async () => {
      const updated = { ...mockCustomer, notes: 'VIP Preferred' };
      mockService.updateCustomer.mockResolvedValue(updated);

      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb('owner');
      const app = createTestApp(auth, db, mockService as unknown as CustomersService);

      const res = await request(app)
        .patch('/api/v1/customers/cst_123')
        .send({ notes: 'VIP Preferred' })
        .expect(200);

      expect(res.body.data.notes).toBe('VIP Preferred');
      expect(mockService.updateCustomer).toHaveBeenCalledWith('biz_cafe_1', 'cst_123', {
        notes: 'VIP Preferred',
      });
    });

    it('returns 400 Bad Request when notes exceed 2000 characters', async () => {
      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb('owner');
      const app = createTestApp(auth, db, mockService as unknown as CustomersService);

      const tooLongNotes = 'a'.repeat(2001);
      await request(app)
        .patch('/api/v1/customers/cst_123')
        .send({ notes: tooLongNotes })
        .expect(400);

      expect(mockService.updateCustomer).not.toHaveBeenCalled();
    });
  });

  describe('Route Shadowing Verification', () => {
    it('verifies /customers/export is handled by export handler and does NOT trigger /customers/:id', async () => {
      mockService.exportCustomersCsv.mockResolvedValue('ID,Name\r\n');

      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb('owner');
      const app = createTestApp(auth, db, mockService as unknown as CustomersService);

      await request(app).get('/api/v1/customers/export').expect(200);

      expect(mockService.exportCustomersCsv).toHaveBeenCalledTimes(1);
      expect(mockService.getCustomer).not.toHaveBeenCalled();
    });
  });

  describe('OpenAPI Spec Coverage', () => {
    it('registers all customers endpoints in OpenAPI document', async () => {
      await import('@/modules/customers/openapi.js');
      const spec = buildOpenApiDocument();

      expect(spec.paths?.['/api/v1/customers']?.get).toBeDefined();
      expect(spec.paths?.['/api/v1/customers/export']?.get).toBeDefined();
      expect(spec.paths?.['/api/v1/customers/{id}']?.get).toBeDefined();
      expect(spec.paths?.['/api/v1/customers/{id}']?.patch).toBeDefined();
    });
  });
});
