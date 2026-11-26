import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  AdminService,
  AdminRepository,
  createAdminListBusinessesHandler,
  createAdminGetBusinessDetailsHandler,
  createAdminListAuditLogsHandler,
  createAdminGetBusinessAuditLogsHandler,
  createAdminGetPlatformStatsHandler,
  type AdminBusinessSummaryDto,
  type AdminBusinessDetailsDto,
  type PlatformStatsOverviewDto,
} from '@/modules/admin/index.js';
import { NotFoundError, BadRequestError } from '@/platform/errors.js';
import { errorHandler } from '@/middleware/error-handler.js';
import type { AuditLog } from '@/db/schema/audit.js';
import type { User, Session } from '@/db/schema/auth.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type * as schema from '@/db/schema/index.js';
import { requireAuth, requireSuperadmin, type AuthMiddlewareOptions } from '@/middleware/auth.js';

describe('Admin Shop Views & Stats (Step 7.5)', () => {
  const mockDate = new Date('2026-11-21T12:00:00.000Z');

  const sampleBusinessSummary: AdminBusinessSummaryDto = {
    id: 'biz_01',
    name: 'Cairo Roastery',
    slug: 'cairo-roastery',
    status: 'active',
    locale: 'ar',
    contactEmail: 'contact@cairoroastery.eg',
    contactPhone: '+201012345678',
    createdAt: mockDate.toISOString(),
    updatedAt: mockDate.toISOString(),
    owner: {
      id: 'usr_owner_1',
      name: 'Ahmed Owner',
      email: 'owner@cairoroastery.eg',
    },
    subscription: {
      id: 'sub_01',
      status: 'active',
      plan: {
        id: 'plan_starter',
        name: 'Starter Plan',
        slug: 'starter',
        priceEgp: 499,
      },
      startsAt: mockDate.toISOString(),
      expiresAt: null,
    },
    metrics: {
      branchesCount: 2,
      staffCount: 3,
      programsCount: 1,
      customersCount: 50,
    },
  };

  const sampleBusinessDetails: AdminBusinessDetailsDto = {
    ...sampleBusinessSummary,
    branches: {
      total: 2,
      active: 2,
    },
    staff: {
      total: 4,
      active: 3,
    },
    programs: {
      total: 2,
      published: 1,
    },
    cardsCount: 65,
    transactionsCount: 230,
    fullSubscription: null,
  };

  const sampleAuditLog: AuditLog = {
    id: 'log_01',
    actorId: 'usr_super_1',
    businessId: 'biz_01',
    action: 'business.suspended',
    target: 'biz_01',
    metadata: { reason: 'Terms violation' },
    createdAt: mockDate,
  };

  const sampleOverviewStats: PlatformStatsOverviewDto = {
    businesses: {
      total: 10,
      active: 8,
      suspended: 2,
    },
    subscriptions: {
      total: 10,
      trial: 3,
      active: 5,
      grace: 1,
      expired: 1,
      cancelled: 0,
    },
    revenue: {
      mrrEgp: 2495,
      activePaidSubscriptionsCount: 5,
    },
    loyalty: {
      totalPrograms: 15,
      totalCustomers: 500,
      totalCards: 620,
      totalStampsIssued: 4500,
      totalRewardsRedeemed: 320,
    },
  };

  // ---------------------------------------------------------------------------
  // 1. AdminService Unit Tests
  // ---------------------------------------------------------------------------
  describe('AdminService', () => {
    let mockRepo: {
      listBusinesses: ReturnType<typeof vi.fn>;
      getBusinessDetails: ReturnType<typeof vi.fn>;
      listAuditLogs: ReturnType<typeof vi.fn>;
      getPlatformOverviewStats: ReturnType<typeof vi.fn>;
    };
    let service: AdminService;

    beforeEach(() => {
      mockRepo = {
        listBusinesses: vi.fn(),
        getBusinessDetails: vi.fn(),
        listAuditLogs: vi.fn(),
        getPlatformOverviewStats: vi.fn(),
      };
      service = new AdminService({ repository: mockRepo as unknown as AdminRepository });
    });

    it('listBusinesses returns paginated items and metadata', async () => {
      mockRepo.listBusinesses.mockResolvedValue({
        items: [sampleBusinessSummary],
        total: 1,
      });

      const result = await service.listBusinesses({
        page: 1,
        limit: 10,
        status: 'active',
      });

      expect(mockRepo.listBusinesses).toHaveBeenCalledWith({
        page: 1,
        limit: 10,
        status: 'active',
      });
      expect(result.data).toHaveLength(1);
      expect(result.data[0].id).toBe('biz_01');
      expect(result.meta).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      });
    });

    it('getBusinessDetails returns business details when found', async () => {
      mockRepo.getBusinessDetails.mockResolvedValue(sampleBusinessDetails);

      const result = await service.getBusinessDetails('biz_01');

      expect(mockRepo.getBusinessDetails).toHaveBeenCalledWith('biz_01');
      expect(result.data.id).toBe('biz_01');
      expect(result.data.branches.total).toBe(2);
      expect(result.data.staff.active).toBe(3);
    });

    it('getBusinessDetails throws NotFoundError when business does not exist', async () => {
      mockRepo.getBusinessDetails.mockResolvedValue(null);

      await expect(service.getBusinessDetails('biz_unknown')).rejects.toThrow(NotFoundError);
      expect(mockRepo.getBusinessDetails).toHaveBeenCalledWith('biz_unknown');
    });

    it('listAuditLogs returns paginated logs and metadata', async () => {
      mockRepo.listAuditLogs.mockResolvedValue({
        items: [sampleAuditLog],
        total: 1,
      });

      const result = await service.listAuditLogs({
        businessId: 'biz_01',
        page: 1,
        limit: 20,
      });

      expect(mockRepo.listAuditLogs).toHaveBeenCalledWith({
        businessId: 'biz_01',
        page: 1,
        limit: 20,
      });
      expect(result.data).toHaveLength(1);
      expect(result.data[0].action).toBe('business.suspended');
      expect(result.meta.totalPages).toBe(1);
    });

    it('getPlatformOverviewStats returns aggregate metrics', async () => {
      mockRepo.getPlatformOverviewStats.mockResolvedValue(sampleOverviewStats);

      const result = await service.getPlatformOverviewStats();

      expect(mockRepo.getPlatformOverviewStats).toHaveBeenCalled();
      expect(result.data.revenue.mrrEgp).toBe(2495);
      expect(result.data.businesses.total).toBe(10);
      expect(result.data.loyalty.totalStampsIssued).toBe(4500);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. AdminRepository Revenue & Stats Logic Unit Tests
  // ---------------------------------------------------------------------------
  describe('AdminRepository Platform Stats Logic', () => {
    it('calculates MRR correctly with monthly, yearly, and free plans', async () => {
      const createChainableQuery = (resolvedValue: unknown) => {
        const query: Record<string, unknown> = {
          where: vi.fn().mockImplementation(() => createChainableQuery(resolvedValue)),
          innerJoin: vi.fn().mockImplementation(() => createChainableQuery(resolvedValue)),
          orderBy: vi.fn().mockImplementation(() => createChainableQuery(resolvedValue)),
          limit: vi.fn().mockImplementation(() => createChainableQuery(resolvedValue)),
          offset: vi.fn().mockImplementation(() => createChainableQuery(resolvedValue)),
          then: (resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) =>
            Promise.resolve(resolvedValue).then(resolve, reject),
        };
        return query;
      };

      const mockDb = {
        select: vi.fn().mockImplementation((fields?: unknown) => {
          // Check if selecting priceEgp / billingPeriod (active paid subs query)
          const isSubsQuery =
            fields &&
            typeof fields === 'object' &&
            'priceEgp' in (fields as Record<string, unknown>);

          if (isSubsQuery) {
            return {
              from: vi.fn().mockReturnValue(
                createChainableQuery([
                  // Monthly plan @ 500 EGP
                  { priceEgp: 500, billingPeriod: 'monthly' },
                  // Yearly plan @ 6000 EGP -> 500 EGP/mo
                  { priceEgp: 6000, billingPeriod: 'yearly' },
                  // Free/trial plan @ 0 EGP -> excluded from MRR and activePaid count
                  { priceEgp: 0, billingPeriod: 'monthly' },
                ]),
              ),
            };
          }

          return {
            from: vi.fn().mockReturnValue(createChainableQuery([{ total: 5 }])),
          };
        }),
      };

      const repository = new AdminRepository({
        db: mockDb as unknown as PostgresJsDatabase<typeof schema>,
      });

      const stats = await repository.getPlatformOverviewStats();

      // MRR = 500 (monthly) + 500 (6000/12) = 1000
      expect(stats.revenue.mrrEgp).toBe(1000);
      expect(stats.revenue.activePaidSubscriptionsCount).toBe(2);
      expect(stats.businesses.total).toBe(5);
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Controller Handlers Unit Tests
  // ---------------------------------------------------------------------------
  describe('Admin Controller Handlers', () => {
    let mockService: {
      listBusinesses: ReturnType<typeof vi.fn>;
      getBusinessDetails: ReturnType<typeof vi.fn>;
      listAuditLogs: ReturnType<typeof vi.fn>;
      getPlatformOverviewStats: ReturnType<typeof vi.fn>;
    };

    beforeEach(() => {
      mockService = {
        listBusinesses: vi.fn(),
        getBusinessDetails: vi.fn(),
        listAuditLogs: vi.fn(),
        getPlatformOverviewStats: vi.fn(),
      };
    });

    it('adminListBusinessesHandler parses query and returns 200', async () => {
      mockService.listBusinesses.mockResolvedValue({
        data: [sampleBusinessSummary],
        meta: { page: 2, limit: 10, total: 15, totalPages: 2 },
      });

      const handler = createAdminListBusinessesHandler(mockService as unknown as AdminService);
      const req = {
        query: {
          page: '2',
          limit: '10',
          status: 'active',
          search: 'Cairo',
        },
      } as unknown as express.Request;
      const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      } as unknown as express.Response;
      const next = vi.fn();

      await handler(req, res, next);

      expect(mockService.listBusinesses).toHaveBeenCalledWith({
        page: 2,
        limit: 10,
        status: 'active',
        search: 'Cairo',
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        data: [sampleBusinessSummary],
        meta: { page: 2, limit: 10, total: 15, totalPages: 2 },
      });
    });

    it('adminListBusinessesHandler passes error to next on invalid query', async () => {
      const handler = createAdminListBusinessesHandler(mockService as unknown as AdminService);
      const req = {
        query: {
          page: '-1', // invalid
        },
      } as unknown as express.Request;
      const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      } as unknown as express.Response;
      const next = vi.fn();

      await handler(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.any(BadRequestError));
      expect(mockService.listBusinesses).not.toHaveBeenCalled();
    });

    it('adminGetBusinessDetailsHandler returns 200 with details', async () => {
      mockService.getBusinessDetails.mockResolvedValue({ data: sampleBusinessDetails });

      const handler = createAdminGetBusinessDetailsHandler(mockService as unknown as AdminService);
      const req = {
        params: { id: 'biz_01' },
      } as unknown as express.Request;
      const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      } as unknown as express.Response;
      const next = vi.fn();

      await handler(req, res, next);

      expect(mockService.getBusinessDetails).toHaveBeenCalledWith('biz_01');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ data: sampleBusinessDetails });
    });

    it('adminGetBusinessAuditLogsHandler injects businessId into filter', async () => {
      mockService.listAuditLogs.mockResolvedValue({
        data: [sampleAuditLog],
        meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
      });

      const handler = createAdminGetBusinessAuditLogsHandler(
        mockService as unknown as AdminService,
      );
      const req = {
        params: { id: 'biz_01' },
        query: { page: '1', limit: '50' },
      } as unknown as express.Request;
      const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      } as unknown as express.Response;
      const next = vi.fn();

      await handler(req, res, next);

      expect(mockService.listAuditLogs).toHaveBeenCalledWith({
        businessId: 'biz_01',
        page: 1,
        limit: 50,
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('adminGetPlatformStatsHandler returns 200 with stats', async () => {
      mockService.getPlatformOverviewStats.mockResolvedValue({ data: sampleOverviewStats });

      const handler = createAdminGetPlatformStatsHandler(mockService as unknown as AdminService);
      const req = {} as express.Request;
      const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      } as unknown as express.Response;
      const next = vi.fn();

      await handler(req, res, next);

      expect(mockService.getPlatformOverviewStats).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ data: sampleOverviewStats });
    });
  });

  // ---------------------------------------------------------------------------
  // 4. HTTP Routes & Superadmin Authorization Integration Tests
  // ---------------------------------------------------------------------------
  describe('Admin HTTP Endpoints & Auth Guards', () => {
    const superadminUser: User = {
      id: 'usr_superadmin',
      name: 'Super Admin',
      email: 'admin@tany.eg',
      emailVerified: true,
      image: null,
      role: 'superadmin',
      banned: false,
      banReason: null,
      banExpires: null,
      createdAt: mockDate,
      updatedAt: mockDate,
    };

    const regularUser: User = {
      id: 'usr_regular',
      name: 'Regular Merchant',
      email: 'merchant@shop.eg',
      emailVerified: true,
      image: null,
      role: 'user',
      banned: false,
      banReason: null,
      banExpires: null,
      createdAt: mockDate,
      updatedAt: mockDate,
    };

    const testSession: Session = {
      id: 'sess_admin',
      token: 'tok_admin',
      userId: 'usr_superadmin',
      activeOrganizationId: null,
      impersonatedBy: null,
      ipAddress: '127.0.0.1',
      userAgent: 'test-client',
      createdAt: mockDate,
      updatedAt: mockDate,
      expiresAt: new Date(Date.now() + 3600000),
    };

    const createMockAuth = (currentUser: User | null) => {
      return {
        api: {
          getSession: vi.fn().mockImplementation(async () => {
            if (!currentUser) return null;
            return {
              user: currentUser,
              session: { ...testSession, userId: currentUser.id },
            };
          }),
        },
      };
    };

    const buildTestApp = (currentUser: User | null, service: AdminService) => {
      const app = express();
      app.use(express.json());

      const authOpts: AuthMiddlewareOptions = {
        auth: createMockAuth(currentUser) as unknown as AuthMiddlewareOptions['auth'],
      };

      // Routes
      app.get(
        '/api/v1/admin/businesses',
        requireAuth(authOpts),
        requireSuperadmin,
        createAdminListBusinessesHandler(service),
      );

      app.get(
        '/api/v1/admin/businesses/:id',
        requireAuth(authOpts),
        requireSuperadmin,
        createAdminGetBusinessDetailsHandler(service),
      );

      app.get(
        '/api/v1/admin/businesses/:id/audit-logs',
        requireAuth(authOpts),
        requireSuperadmin,
        createAdminGetBusinessAuditLogsHandler(service),
      );

      app.get(
        '/api/v1/admin/audit-logs',
        requireAuth(authOpts),
        requireSuperadmin,
        createAdminListAuditLogsHandler(service),
      );

      app.get(
        '/api/v1/admin/stats/overview',
        requireAuth(authOpts),
        requireSuperadmin,
        createAdminGetPlatformStatsHandler(service),
      );

      app.use(errorHandler);
      return app;
    };

    let mockService: {
      listBusinesses: ReturnType<typeof vi.fn>;
      getBusinessDetails: ReturnType<typeof vi.fn>;
      listAuditLogs: ReturnType<typeof vi.fn>;
      getPlatformOverviewStats: ReturnType<typeof vi.fn>;
    };

    beforeEach(() => {
      mockService = {
        listBusinesses: vi.fn().mockResolvedValue({
          data: [sampleBusinessSummary],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
        getBusinessDetails: vi.fn().mockResolvedValue({ data: sampleBusinessDetails }),
        listAuditLogs: vi.fn().mockResolvedValue({
          data: [sampleAuditLog],
          meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
        }),
        getPlatformOverviewStats: vi.fn().mockResolvedValue({ data: sampleOverviewStats }),
      };
    });

    it('rejects unauthenticated requests with 401', async () => {
      const app = buildTestApp(null, mockService as unknown as AdminService);

      const resList = await request(app).get('/api/v1/admin/businesses');
      expect(resList.status).toBe(401);

      const resDetails = await request(app).get('/api/v1/admin/businesses/biz_01');
      expect(resDetails.status).toBe(401);

      const resStats = await request(app).get('/api/v1/admin/stats/overview');
      expect(resStats.status).toBe(401);
    });

    it('rejects non-superadmin requests with 403', async () => {
      const app = buildTestApp(regularUser, mockService as unknown as AdminService);

      const resList = await request(app).get('/api/v1/admin/businesses');
      expect(resList.status).toBe(403);
      expect(resList.body.error.code).toBe('FORBIDDEN');

      const resDetails = await request(app).get('/api/v1/admin/businesses/biz_01');
      expect(resDetails.status).toBe(403);

      const resStats = await request(app).get('/api/v1/admin/stats/overview');
      expect(resStats.status).toBe(403);
    });

    it('allows superadmin to GET /api/v1/admin/businesses', async () => {
      const app = buildTestApp(superadminUser, mockService as unknown as AdminService);

      const res = await request(app)
        .get('/api/v1/admin/businesses?status=active&search=Roastery')
        .expect(200);

      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].slug).toBe('cairo-roastery');
      expect(res.body.meta.total).toBe(1);
    });

    it('allows superadmin to GET /api/v1/admin/businesses/:id', async () => {
      const app = buildTestApp(superadminUser, mockService as unknown as AdminService);

      const res = await request(app).get('/api/v1/admin/businesses/biz_01').expect(200);

      expect(res.body.data.id).toBe('biz_01');
      expect(res.body.data.branches.total).toBe(2);
      expect(res.body.data.staff.active).toBe(3);
    });

    it('returns 404 if business does not exist on GET /api/v1/admin/businesses/:id', async () => {
      mockService.getBusinessDetails.mockRejectedValue(new NotFoundError('Business not found'));
      const app = buildTestApp(superadminUser, mockService as unknown as AdminService);

      const res = await request(app).get('/api/v1/admin/businesses/biz_missing').expect(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('allows superadmin to GET /api/v1/admin/businesses/:id/audit-logs', async () => {
      const app = buildTestApp(superadminUser, mockService as unknown as AdminService);

      const res = await request(app)
        .get('/api/v1/admin/businesses/biz_01/audit-logs?page=1&limit=10')
        .expect(200);

      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].action).toBe('business.suspended');
    });

    it('allows superadmin to GET /api/v1/admin/audit-logs', async () => {
      const app = buildTestApp(superadminUser, mockService as unknown as AdminService);

      const res = await request(app)
        .get('/api/v1/admin/audit-logs?action=business.suspended')
        .expect(200);

      expect(res.body.data).toHaveLength(1);
      expect(res.body.meta.total).toBe(1);
    });

    it('allows superadmin to GET /api/v1/admin/stats/overview', async () => {
      const app = buildTestApp(superadminUser, mockService as unknown as AdminService);

      const res = await request(app).get('/api/v1/admin/stats/overview').expect(200);

      expect(res.body.data.businesses.total).toBe(10);
      expect(res.body.data.revenue.mrrEgp).toBe(2495);
      expect(res.body.data.loyalty.totalCustomers).toBe(500);
    });
  });
});
