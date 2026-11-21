import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { createGetBranchComparisonHandler } from '@/modules/analytics/controller.js';
import { AnalyticsService } from '@/modules/analytics/service.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { BranchComparisonResponse } from '@/modules/analytics/types.js';

describe('Branch Comparison Controller & Route (GET /api/v1/analytics/branches)', () => {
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

  const mockComparisonResponse: BranchComparisonResponse = {
    period: {
      type: '30d',
      startDate: '2026-10-22T00:00:00.000Z',
      endDate: '2026-11-21T23:59:59.999Z',
    },
    branches: [
      {
        branchId: 'br_main',
        name: 'Downtown Main',
        address: '10 Tahrir Square',
        isActive: true,
        customers: 85,
        visits: 210,
        stampsIssued: 300,
        stampsVoided: 5,
        netStamps: 295,
        redemptions: 18,
      },
    ],
  };

  function createMockAuth(sessionData: { user: schema.User; session: schema.Session } | null) {
    return {
      api: {
        getSession: vi.fn().mockResolvedValue(sessionData),
      },
    } as unknown as Auth;
  }

  function createMockDb(role: string = 'owner') {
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
                  isActive: true,
                  branchIds: ['br_main'],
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
    role: string = 'owner',
  ) {
    const app = express();
    app.use(express.json());

    const mockAuth = createMockAuth(sessionData);
    const mockDb = createMockDb(role);

    app.get(
      '/api/v1/analytics/branches',
      requireAuth({ auth: mockAuth, db: mockDb }),
      resolveTenantContext({ auth: mockAuth, db: mockDb }),
      requireRole('owner'),
      createGetBranchComparisonHandler(service),
    );

    app.use(errorHandler);
    return app;
  }

  let mockService: AnalyticsService;

  beforeEach(() => {
    mockService = {
      getBranchComparison: vi.fn().mockResolvedValue(mockComparisonResponse),
    } as unknown as AnalyticsService;
  });

  it('allows store owner to retrieve branch comparison with default 30d period', async () => {
    const app = setupApp(mockService, undefined, 'owner');

    const res = await request(app).get('/api/v1/analytics/branches');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(mockComparisonResponse);
    expect(mockService.getBranchComparison).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        period: '30d',
      }),
    );
  });

  it('rejects store manager with 403 Forbidden (restricted to owner only)', async () => {
    const app = setupApp(mockService, undefined, 'manager');

    const res = await request(app).get('/api/v1/analytics/branches');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(mockService.getBranchComparison).not.toHaveBeenCalled();
  });

  it('rejects employee with 403 Forbidden', async () => {
    const app = setupApp(mockService, undefined, 'employee');

    const res = await request(app).get('/api/v1/analytics/branches');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(mockService.getBranchComparison).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated requests with 401 Unauthorized', async () => {
    const app = setupApp(mockService, null);

    const res = await request(app).get('/api/v1/analytics/branches');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('supports custom date range query', async () => {
    const app = setupApp(mockService, undefined, 'owner');

    const res = await request(app).get(
      '/api/v1/analytics/branches?period=custom&startDate=2026-05-01T00:00:00.000Z&endDate=2026-05-15T23:59:59.999Z',
    );

    expect(res.status).toBe(200);
    expect(mockService.getBranchComparison).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'biz_cafe_1',
        period: 'custom',
        startDate: '2026-05-01T00:00:00.000Z',
        endDate: '2026-05-15T23:59:59.999Z',
      }),
    );
  });

  it('rejects custom period missing startDate/endDate with 400 Bad Request', async () => {
    const app = setupApp(mockService, undefined, 'owner');

    const res = await request(app).get('/api/v1/analytics/branches?period=custom');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('rejects date range exceeding 366 days with 400 Bad Request', async () => {
    const app = setupApp(mockService, undefined, 'owner');

    const res = await request(app).get(
      '/api/v1/analytics/branches?period=custom&startDate=2025-01-01T00:00:00.000Z&endDate=2026-05-01T00:00:00.000Z',
    );

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });
});
