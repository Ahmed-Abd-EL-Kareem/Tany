import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { createGetOverviewHandler } from '@/modules/analytics/controller.js';
import { AnalyticsService } from '@/modules/analytics/service.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { OverviewKpisResponse } from '@/modules/analytics/types.js';

describe('Analytics Controller & Overview Route', () => {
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

  const mockKpiResponse: OverviewKpisResponse = {
    period: {
      type: '30d',
      current: {
        startDate: '2026-10-22T12:00:00.000Z',
        endDate: '2026-11-21T12:00:00.000Z',
      },
      previous: {
        startDate: '2026-09-22T12:00:00.000Z',
        endDate: '2026-10-22T12:00:00.000Z',
      },
    },
    metrics: {
      customers: { current: 150, previous: 100, changePercentage: 50 },
      newCustomers: { current: 20, previous: 10, changePercentage: 100 },
      visits: { current: 300, previous: 250, changePercentage: 20 },
      stamps: { current: 500, previous: 400, changePercentage: 25 },
      redemptions: { current: 40, previous: 30, changePercentage: 33.33 },
    },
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
        // Checking member table
        if (fields && 'role' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([{ role }]),
              }),
            }),
          };
        }
        // Checking staffProfiles table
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
      '/api/v1/analytics/overview',
      requireAuth({ auth: mockAuth, db: mockDb }),
      resolveTenantContext({ auth: mockAuth, db: mockDb }),
      requireRole('owner', 'manager'),
      createGetOverviewHandler(service),
    );

    app.use(errorHandler);
    return app;
  }

  let mockService: AnalyticsService;

  beforeEach(() => {
    mockService = {
      getOverviewKpis: vi.fn().mockResolvedValue(mockKpiResponse),
    } as unknown as AnalyticsService;
  });

  it('allows store owner to retrieve overview KPIs without branch filter', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get('/api/v1/analytics/overview?period=30d');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(mockKpiResponse);
    expect(mockService.getOverviewKpis).toHaveBeenCalledWith({
      businessId: 'biz_cafe_1',
      period: '30d',
      startDate: undefined,
      endDate: undefined,
      branchId: undefined,
      allowedBranchIds: undefined,
    });
  });

  it('allows owner to filter overview KPIs by a specific branchId', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get('/api/v1/analytics/overview?branchId=br_branch_2');

    expect(res.status).toBe(200);
    expect(mockService.getOverviewKpis).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        branchId: 'br_branch_2',
      }),
    );
  });

  it('allows manager to query overview for an assigned branch', async () => {
    const app = setupApp(mockService, undefined, {
      role: 'manager',
      staffBranchIds: ['br_branch_1', 'br_branch_2'],
    });

    const res = await request(app).get('/api/v1/analytics/overview?branchId=br_branch_1');

    expect(res.status).toBe(200);
    expect(mockService.getOverviewKpis).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        branchId: 'br_branch_1',
      }),
    );
  });

  it('rejects manager with 403 when requesting an unassigned branch', async () => {
    const app = setupApp(mockService, undefined, {
      role: 'manager',
      staffBranchIds: ['br_branch_1'],
    });

    const res = await request(app).get('/api/v1/analytics/overview?branchId=br_branch_forbidden');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(mockService.getOverviewKpis).not.toHaveBeenCalled();
  });

  it('automatically scopes manager to assigned branches when branchId is omitted', async () => {
    const app = setupApp(mockService, undefined, {
      role: 'manager',
      staffBranchIds: ['br_branch_1'],
    });

    const res = await request(app).get('/api/v1/analytics/overview');

    expect(res.status).toBe(200);
    expect(mockService.getOverviewKpis).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        branchId: undefined,
        allowedBranchIds: ['br_branch_1'],
      }),
    );
  });

  it('rejects employee with 403 Forbidden', async () => {
    const app = setupApp(mockService, undefined, { role: 'employee' });

    const res = await request(app).get('/api/v1/analytics/overview');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects unauthenticated requests with 401 Unauthorized', async () => {
    const app = setupApp(mockService, null);

    const res = await request(app).get('/api/v1/analytics/overview');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects custom period without startDate with 400 Bad Request', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get('/api/v1/analytics/overview?period=custom');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('rejects request when startDate is after endDate', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get(
      '/api/v1/analytics/overview?period=custom&startDate=2026-11-20T00:00:00.000Z&endDate=2026-11-10T00:00:00.000Z',
    );

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('rejects request when date range exceeds 366 days', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get(
      '/api/v1/analytics/overview?period=custom&startDate=2024-01-01T00:00:00.000Z&endDate=2026-11-20T00:00:00.000Z',
    );

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });
});
