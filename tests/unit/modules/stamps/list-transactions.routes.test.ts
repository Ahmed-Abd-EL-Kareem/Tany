import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { createListTransactionsHandler } from '@/modules/stamps/controller.js';
import { StampsService } from '@/modules/stamps/service.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { PaginatedTransactionsResponseDto } from '@/modules/stamps/schemas.js';

describe('List Transactions HTTP Route (GET /api/v1/transactions)', () => {
  const mockUser: schema.User = {
    id: 'usr_mgr_1',
    name: 'Ahmed Manager',
    email: 'manager@cafe.eg',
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
    token: 'tok_sess_1',
    userId: 'usr_mgr_1',
    activeOrganizationId: 'biz_cafe_1',
    impersonatedBy: null,
    ipAddress: '127.0.0.1',
    userAgent: 'test-client',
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

  function createMockDb(
    options: { role?: string; isStaffActive?: boolean; staffBranchIds?: string[] } = {},
  ) {
    const role = options.role ?? 'manager';
    const isStaffActive = options.isStaffActive ?? true;
    const staffBranchIds = options.staffBranchIds ?? ['brn_main_1'];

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
            if (table === schema.branches) {
              return [{ id: 'brn_main_1' }];
            }
            if (table === schema.staffProfiles) {
              return {
                limit: vi.fn().mockResolvedValue([
                  {
                    isActive: isStaffActive,
                    branchIds: staffBranchIds,
                  },
                ]),
              };
            }
            return {
              limit: vi.fn().mockResolvedValue([]),
            };
          }),
        })),
      })),
    } as unknown as PostgresJsDatabase<typeof schema>;
  }

  const mockPaginatedResult: PaginatedTransactionsResponseDto = {
    data: [
      {
        id: 'tx_1',
        businessId: 'biz_cafe_1',
        branchId: 'brn_main_1',
        cardId: 'crd_1',
        staffId: 'usr_emp_1',
        type: 'stamp',
        qty: 2,
        idempotencyKey: 'idem_12345678',
        metadata: { stampsAdded: 2 },
        createdAt: new Date('2026-11-19T10:00:00Z'),
      },
    ],
    pagination: {
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    },
  };

  let mockService: StampsService;

  beforeEach(() => {
    mockService = {
      listTransactions: vi.fn().mockResolvedValue(mockPaginatedResult),
    } as unknown as StampsService;
  });

  function buildApp(
    options: {
      authenticated?: boolean;
      role?: string;
      isStaffActive?: boolean;
    } = {},
  ) {
    const app = express();
    app.use(express.json());

    const sessionData =
      options.authenticated !== false ? { user: mockUser, session: mockSession } : null;
    const auth = createMockAuth(sessionData);
    const db = createMockDb({
      role: options.role ?? 'manager',
      isStaffActive: options.isStaffActive ?? true,
    });

    app.get(
      '/api/v1/transactions',
      requireAuth({ auth }),
      resolveTenantContext({ auth, db }),
      requireRole('owner', 'manager'),
      createListTransactionsHandler(mockService),
    );

    app.use(errorHandler);
    return app;
  }

  it('returns 401 when unauthenticated', async () => {
    const app = buildApp({ authenticated: false });
    const res = await request(app).get('/api/v1/transactions');

    expect(res.status).toBe(401);
  });

  it('returns 403 when role is employee', async () => {
    const app = buildApp({ role: 'employee' });
    const res = await request(app).get('/api/v1/transactions');

    expect(res.status).toBe(403);
    expect(res.body.error.message).toContain('Access denied');
  });

  it('returns 400 when query parameter is invalid (e.g. limit > 100)', async () => {
    const app = buildApp();
    const res = await request(app).get('/api/v1/transactions?limit=200');

    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('Validation failed');
  });

  it('returns 200 and paginated transactions when caller is manager', async () => {
    const app = buildApp({ role: 'manager' });
    const res = await request(app).get('/api/v1/transactions?page=1&limit=20');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].id).toBe('tx_1');
    expect(res.body.pagination.total).toBe(1);
    expect(mockService.listTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'manager' }),
      expect.objectContaining({ page: 1, limit: 20 }),
    );
  });

  it('returns 200 and passes filters when caller is owner', async () => {
    const app = buildApp({ role: 'owner' });
    const res = await request(app).get(
      '/api/v1/transactions?page=2&limit=10&branchId=brn_main_1&type=stamp',
    );

    expect(res.status).toBe(200);
    expect(mockService.listTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'owner' }),
      expect.objectContaining({
        page: 2,
        limit: 10,
        branchId: 'brn_main_1',
        type: 'stamp',
      }),
    );
  });
});
