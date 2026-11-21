import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { createGetStaffPerformanceHandler } from '@/modules/analytics/controller.js';
import { AnalyticsService } from '@/modules/analytics/service.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { StaffPerformanceResponse } from '@/modules/analytics/types.js';

describe('Staff Performance Controller & Route (GET /api/v1/analytics/staff)', () => {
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

  const mockStaffResponse: StaffPerformanceResponse = {
    staff: [
      {
        staffId: 'usr_emp_1',
        name: 'Ahmed Barista',
        email: 'ahmed@tany.local',
        role: 'employee',
        branchIds: ['br_branch_1'],
        isActive: true,
        metrics: {
          stampTransactions: 10,
          stampsIssued: 15,
          stampsVoided: 1,
          netStamps: 14,
          redemptions: 2,
          voidTransactions: 1,
        },
        anomalies: [],
      },
    ],
    period: {
      type: '30d',
      startDate: '2026-05-01T00:00:00.000Z',
      endDate: '2026-05-31T23:59:59.999Z',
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
      '/api/v1/analytics/staff',
      requireAuth({ auth: mockAuth, db: mockDb }),
      resolveTenantContext({ auth: mockAuth, db: mockDb }),
      requireRole('owner', 'manager'),
      createGetStaffPerformanceHandler(service),
    );

    app.use(errorHandler);
    return app;
  }

  let mockService: AnalyticsService;

  beforeEach(() => {
    mockService = {
      getStaffPerformance: vi.fn().mockResolvedValue(mockStaffResponse),
    } as unknown as AnalyticsService;
  });

  it('allows store owner to retrieve staff performance with default 30d period', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get('/api/v1/analytics/staff');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(mockStaffResponse);
    expect(mockService.getStaffPerformance).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        period: '30d',
      }),
    );
  });

  it('allows store owner to filter staff performance by branchId', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get('/api/v1/analytics/staff?branchId=br_branch_2&period=7d');

    expect(res.status).toBe(200);
    expect(mockService.getStaffPerformance).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        period: '7d',
        branchId: 'br_branch_2',
      }),
    );
  });

  it('allows manager to retrieve staff performance for assigned branch', async () => {
    const app = setupApp(mockService, undefined, {
      role: 'manager',
      staffBranchIds: ['br_branch_1'],
    });

    const res = await request(app).get('/api/v1/analytics/staff?branchId=br_branch_1');

    expect(res.status).toBe(200);
    expect(mockService.getStaffPerformance).toHaveBeenCalledWith(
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

    const res = await request(app).get('/api/v1/analytics/staff?branchId=br_unassigned');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(mockService.getStaffPerformance).not.toHaveBeenCalled();
  });

  it('automatically scopes manager to assigned branches when branchId is omitted', async () => {
    const app = setupApp(mockService, undefined, {
      role: 'manager',
      staffBranchIds: ['br_branch_1', 'br_branch_2'],
    });

    const res = await request(app).get('/api/v1/analytics/staff');

    expect(res.status).toBe(200);
    expect(mockService.getStaffPerformance).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        branchId: undefined,
        allowedBranchIds: ['br_branch_1', 'br_branch_2'],
      }),
    );
  });

  it('supports custom date range query', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get(
      '/api/v1/analytics/staff?period=custom&startDate=2026-05-01T00:00:00.000Z&endDate=2026-05-15T23:59:59.999Z',
    );

    expect(res.status).toBe(200);
    expect(mockService.getStaffPerformance).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        period: 'custom',
        startDate: '2026-05-01T00:00:00.000Z',
        endDate: '2026-05-15T23:59:59.999Z',
      }),
    );
  });

  it('rejects custom period missing startDate/endDate with 400 Bad Request', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get('/api/v1/analytics/staff?period=custom');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('rejects custom range where startDate is after endDate with 400 Bad Request', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get(
      '/api/v1/analytics/staff?period=custom&startDate=2026-05-15T00:00:00.000Z&endDate=2026-05-01T00:00:00.000Z',
    );

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('rejects date range exceeding 366 days with 400 Bad Request', async () => {
    const app = setupApp(mockService, undefined, { role: 'owner' });

    const res = await request(app).get(
      '/api/v1/analytics/staff?period=custom&startDate=2025-01-01T00:00:00.000Z&endDate=2026-05-01T00:00:00.000Z',
    );

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('rejects employee role with 403 Forbidden', async () => {
    const app = setupApp(mockService, undefined, { role: 'employee' });

    const res = await request(app).get('/api/v1/analytics/staff');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects unauthenticated requests with 401 Unauthorized', async () => {
    const app = setupApp(mockService, null);

    const res = await request(app).get('/api/v1/analytics/staff');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });
});
