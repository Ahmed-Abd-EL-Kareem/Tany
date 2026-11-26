import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { createGetInactiveCustomersHandler } from '@/modules/analytics/controller.js';
import { AnalyticsService } from '@/modules/analytics/service.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { InactiveCustomerItem } from '@/modules/analytics/types.js';

describe('Inactive Customers Controller & Route (GET /api/v1/analytics/inactive-customers)', () => {
  const mockUser: schema.User = {
    id: 'usr_owner_1',
    name: 'Owner Tarek',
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

  const mockCustomerItem: InactiveCustomerItem = {
    customerId: 'cst_123',
    name: 'Omar Ali',
    phone: '+201012345678',
    marketingConsent: true,
    cardId: 'crd_456',
    programId: 'prg_789',
    programName: 'Coffee Card',
    stamps: 8,
    stampsRequired: 10,
    stampsToReward: 2,
    rewardsAvailable: 0,
    lastVisitAt: '2026-10-15T14:30:00.000Z',
    daysInactive: 37,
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
    const role = options.role ?? 'owner';
    const isStaffActive = options.isStaffActive ?? true;
    const staffBranchIds = options.staffBranchIds ?? ['br_main'];

    return {
      select: vi.fn().mockImplementation((fields) => {
        if (fields && 'role' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([{ role }]),
              }),
            }),
          };
        }
        return {
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  isActive: isStaffActive,
                  branchIds: staffBranchIds,
                },
              ]),
            }),
          }),
        };
      }),
    } as unknown as PostgresJsDatabase<typeof schema>;
  }

  function setupApp(
    service: AnalyticsService,
    sessionData: { user: schema.User; session: schema.Session } | null = {
      user: mockUser,
      session: mockSession,
    },
    dbOptions: { role?: string; isStaffActive?: boolean; staffBranchIds?: string[] } = {},
  ) {
    const app = express();
    app.use(express.json());

    const mockAuth = createMockAuth(sessionData);
    const mockDb = createMockDb(dbOptions);

    app.get(
      '/api/v1/analytics/inactive-customers',
      requireAuth({ auth: mockAuth, db: mockDb }),
      resolveTenantContext({ auth: mockAuth, db: mockDb }),
      requireRole('owner', 'manager'),
      createGetInactiveCustomersHandler(service),
    );

    app.use(errorHandler);
    return app;
  }

  let mockService: AnalyticsService;

  beforeEach(() => {
    mockService = {
      getInactiveCustomers: vi.fn().mockResolvedValue({
        items: [mockCustomerItem],
        total: 1,
      }),
    } as unknown as AnalyticsService;
  });

  it('allows store owner to retrieve inactive customers with pagination', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get(
      '/api/v1/analytics/inactive-customers?inactiveDays=30&page=1&limit=10',
    );

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([mockCustomerItem]);
    expect(res.body.meta).toEqual({
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
    expect(mockService.getInactiveCustomers).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        inactiveDays: 30,
        page: 1,
        limit: 10,
      }),
    );
  });

  it('allows filtering by stampsToReward', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get('/api/v1/analytics/inactive-customers?stampsToReward=2');

    expect(res.status).toBe(200);
    expect(mockService.getInactiveCustomers).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        stampsToReward: 2,
      }),
    );
  });

  it('allows owner to filter inactive customers by branchId', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get('/api/v1/analytics/inactive-customers?branchId=br_branch_2');

    expect(res.status).toBe(200);
    expect(mockService.getInactiveCustomers).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        branchId: 'br_branch_2',
      }),
    );
  });

  it('allows manager to retrieve inactive customers for assigned branch', async () => {
    const app = setupApp(mockService, undefined, {
      role: 'manager',
      staffBranchIds: ['br_branch_1'],
    });

    const res = await request(app).get('/api/v1/analytics/inactive-customers?branchId=br_branch_1');

    expect(res.status).toBe(200);
    expect(mockService.getInactiveCustomers).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        branchId: 'br_branch_1',
      }),
    );
  });

  it('rejects manager with 403 when querying unassigned branch', async () => {
    const app = setupApp(mockService, undefined, {
      role: 'manager',
      staffBranchIds: ['br_branch_1'],
    });

    const res = await request(app).get(
      '/api/v1/analytics/inactive-customers?branchId=br_forbidden',
    );

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(mockService.getInactiveCustomers).not.toHaveBeenCalled();
  });

  it('automatically scopes manager to assigned branches when branchId is omitted', async () => {
    const app = setupApp(mockService, undefined, {
      role: 'manager',
      staffBranchIds: ['br_branch_1', 'br_branch_2'],
    });

    const res = await request(app).get('/api/v1/analytics/inactive-customers');

    expect(res.status).toBe(200);
    expect(mockService.getInactiveCustomers).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        branchId: undefined,
        allowedBranchIds: ['br_branch_1', 'br_branch_2'],
      }),
    );
  });

  it('rejects invalid inactiveDays with 400 Bad Request', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get('/api/v1/analytics/inactive-customers?inactiveDays=0');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('rejects limit exceeding 100 with 400 Bad Request', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get('/api/v1/analytics/inactive-customers?limit=150');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('rejects employee role with 403 Forbidden', async () => {
    const app = setupApp(mockService, undefined, { role: 'employee' });

    const res = await request(app).get('/api/v1/analytics/inactive-customers');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects unauthenticated requests with 401 Unauthorized', async () => {
    const app = setupApp(mockService, null);

    const res = await request(app).get('/api/v1/analytics/inactive-customers');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });
});
