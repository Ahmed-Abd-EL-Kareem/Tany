import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { CardsService } from '@/modules/cards/service.js';
import { createCardsLookupHandler } from '@/modules/cards/controller.js';
import { createCardsLookupRateLimiter } from '@/modules/cards/routes.js';
import { hashCardToken } from '@/modules/cards/tokens.js';
import { NotFoundError, ForbiddenError } from '@/platform/errors.js';
import type { Redis } from 'ioredis';
import * as schema from '@/db/schema/index.js';
import type { Card } from '@/db/schema/cards.js';
import type { Customer } from '@/db/schema/customers.js';
import type { Program } from '@/db/schema/programs.js';
import type { Auth } from '@/modules/auth/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { CardsRepository } from '@/modules/cards/repository.js';
import type { CustomersService } from '@/modules/customers/index.js';
import type { ProgramsService } from '@/modules/programs/index.js';
import type { TenantContext } from '@/platform/tenant-context.js';

describe('Cards Lookup (Step 4.1)', () => {
  const plainToken = 'tok_111122223333444455556666777788889999aaaabbbbcccc';
  const tokenHash = hashCardToken(plainToken);

  const mockCard: Card = {
    id: 'crd_01hy4abc123',
    businessId: 'biz_cafe_1',
    programId: 'prg_coffee_1',
    customerId: 'cst_ahmed_1',
    publicId: 'crd_0123456789abcdef0123456789abcdef0123',
    cardTokenHash: tokenHash,
    stamps: 5,
    rewardsAvailable: 1,
    lastVisitAt: new Date('2026-11-19T10:00:00.000Z'),
    createdAt: new Date('2026-11-19T00:00:00.000Z'),
    updatedAt: new Date('2026-11-19T10:00:00.000Z'),
  };

  const mockCustomer: Customer = {
    id: 'cst_ahmed_1',
    businessId: 'biz_cafe_1',
    name: 'أحمد محمود',
    phone: '+201012345678',
    notes: 'عميل مميز',
    marketingConsent: true,
    consentAt: new Date('2026-11-19T00:00:00.000Z'),
    consentSource: 'public_join',
    privacyPolicyVersion: null,
    consentTextVersion: null,
    deletedAt: null,
    createdAt: new Date('2026-11-19T00:00:00.000Z'),
    updatedAt: new Date('2026-11-19T00:00:00.000Z'),
  };

  const mockProgram: Program = {
    id: 'prg_coffee_1',
    businessId: 'biz_cafe_1',
    name: 'برنامج القهوة المجانية',
    slug: 'free-coffee',
    type: 'stamps',
    stampsRequired: 8,
    rewardText: 'مشروب مجاني',
    status: 'published',
    design: {},
    createdAt: new Date('2026-11-19T00:00:00.000Z'),
    updatedAt: new Date('2026-11-19T00:00:00.000Z'),
  };

  const defaultTenant: TenantContext = {
    userId: 'usr_employee_1',
    businessId: 'biz_cafe_1',
    role: 'employee',
    branchIds: ['brn_main_1'],
  };

  describe('CardsService.lookupCard', () => {
    let mockRepo: {
      findByTokenHash: ReturnType<typeof vi.fn>;
      findByProgramAndCustomer: ReturnType<typeof vi.fn>;
      findCardsByCustomer: ReturnType<typeof vi.fn>;
      findById: ReturnType<typeof vi.fn>;
    };
    let mockCustomersService: {
      getCustomerByPhone: ReturnType<typeof vi.fn>;
      getCustomerById: ReturnType<typeof vi.fn>;
    };
    let mockProgramsService: {
      getProgramById: ReturnType<typeof vi.fn>;
    };
    let service: CardsService;

    beforeEach(() => {
      mockRepo = {
        findByTokenHash: vi.fn(),
        findByProgramAndCustomer: vi.fn(),
        findCardsByCustomer: vi.fn(),
        findById: vi.fn(),
      };
      mockCustomersService = {
        getCustomerByPhone: vi.fn(),
        getCustomerById: vi.fn(),
      };
      mockProgramsService = {
        getProgramById: vi.fn(),
      };

      service = new CardsService({
        repository: mockRepo as unknown as CardsRepository,
        customersService: mockCustomersService as unknown as CustomersService,
        programsService: mockProgramsService as unknown as ProgramsService,
      });
    });

    it('looks up a card by token successfully and computes POS progress', async () => {
      mockRepo.findByTokenHash.mockResolvedValue(mockCard);
      mockCustomersService.getCustomerById.mockResolvedValue(mockCustomer);
      mockProgramsService.getProgramById.mockResolvedValue(mockProgram);

      const result = await service.lookupCard(defaultTenant, {
        token: plainToken,
        branchId: 'brn_main_1',
      });

      expect(result).toEqual({
        card: {
          id: mockCard.id,
          publicId: mockCard.publicId,
          stamps: 5,
          rewardsAvailable: 1,
          lastVisitAt: mockCard.lastVisitAt,
        },
        customer: {
          id: mockCustomer.id,
          name: mockCustomer.name,
          phone: mockCustomer.phone,
        },
        program: {
          id: mockProgram.id,
          name: mockProgram.name,
          stampsRequired: 8,
          rewardText: mockProgram.rewardText,
          status: 'published',
        },
        progress: {
          stampsUntilReward: 3, // 8 - 5 = 3
          isRewardAvailable: true,
        },
      });

      expect(mockRepo.findByTokenHash).toHaveBeenCalledWith(tokenHash);
      expect(mockCustomersService.getCustomerById).toHaveBeenCalledWith(
        'biz_cafe_1',
        'cst_ahmed_1',
      );
      expect(mockProgramsService.getProgramById).toHaveBeenCalledWith('biz_cafe_1', 'prg_coffee_1');
    });

    it('looks up a card by phone successfully (normalizing Egyptian format)', async () => {
      mockCustomersService.getCustomerByPhone.mockResolvedValue(mockCustomer);
      mockRepo.findCardsByCustomer.mockResolvedValue([mockCard]);
      mockProgramsService.getProgramById.mockResolvedValue(mockProgram);
      mockCustomersService.getCustomerById.mockResolvedValue(mockCustomer);

      const result = await service.lookupCard(defaultTenant, {
        phone: '01012345678',
        branchId: 'brn_main_1',
      });

      expect(mockCustomersService.getCustomerByPhone).toHaveBeenCalledWith(
        'biz_cafe_1',
        '+201012345678',
      );
      expect(result.customer.phone).toBe('+201012345678');
      expect(result.card.id).toBe(mockCard.id);
      expect(result.progress.stampsUntilReward).toBe(3);
    });

    it('respects optional programId when looking up by phone', async () => {
      mockCustomersService.getCustomerByPhone.mockResolvedValue(mockCustomer);
      mockRepo.findByProgramAndCustomer.mockResolvedValue(mockCard);
      mockProgramsService.getProgramById.mockResolvedValue(mockProgram);
      mockCustomersService.getCustomerById.mockResolvedValue(mockCustomer);

      const result = await service.lookupCard(defaultTenant, {
        phone: '01012345678',
        programId: 'prg_coffee_1',
        branchId: 'brn_main_1',
      });

      expect(mockRepo.findByProgramAndCustomer).toHaveBeenCalledWith('prg_coffee_1', 'cst_ahmed_1');
      expect(result.card.id).toBe(mockCard.id);
    });

    it('throws NotFoundError if token does not exist', async () => {
      mockRepo.findByTokenHash.mockResolvedValue(null);

      await expect(
        service.lookupCard(defaultTenant, { token: plainToken, branchId: 'brn_main_1' }),
      ).rejects.toThrow(NotFoundError);
    });

    it('throws NotFoundError if token belongs to another merchant (cross-tenant)', async () => {
      mockRepo.findByTokenHash.mockResolvedValue({
        ...mockCard,
        businessId: 'biz_other_shop',
      });

      await expect(
        service.lookupCard(defaultTenant, { token: plainToken, branchId: 'brn_main_1' }),
      ).rejects.toThrow(NotFoundError);
    });

    it('throws NotFoundError if customer does not exist for the phone', async () => {
      mockCustomersService.getCustomerByPhone.mockResolvedValue(null);

      await expect(
        service.lookupCard(defaultTenant, { phone: '01012345678', branchId: 'brn_main_1' }),
      ).rejects.toThrow(NotFoundError);
    });

    it('throws NotFoundError if customer has no cards enrolled', async () => {
      mockCustomersService.getCustomerByPhone.mockResolvedValue(mockCustomer);
      mockRepo.findCardsByCustomer.mockResolvedValue([]);

      await expect(
        service.lookupCard(defaultTenant, { phone: '01012345678', branchId: 'brn_main_1' }),
      ).rejects.toThrow(NotFoundError);
    });

    it('throws ForbiddenError if employee attempts lookup for an unauthorized branchId', async () => {
      const employeeTenant: TenantContext = {
        userId: 'usr_emp_1',
        businessId: 'biz_cafe_1',
        role: 'employee',
        branchIds: ['brn_main_1'],
      };

      await expect(
        service.lookupCard(employeeTenant, {
          token: plainToken,
          branchId: 'brn_unauthorized_2',
        }),
      ).rejects.toThrow(ForbiddenError);
    });

    it('throws ForbiddenError if non-owner staff omits branchId or has empty branchIds (SEC-03)', async () => {
      await expect(service.lookupCard(defaultTenant, { token: plainToken })).rejects.toThrow(
        ForbiddenError,
      );

      const emptyBranchEmployee: TenantContext = {
        userId: 'usr_emp_empty',
        businessId: 'biz_cafe_1',
        role: 'employee',
        branchIds: [],
      };

      await expect(
        service.lookupCard(emptyBranchEmployee, {
          token: plainToken,
          branchId: 'brn_main_1',
        }),
      ).rejects.toThrow(ForbiddenError);

      const emptyBranchManager: TenantContext = {
        userId: 'usr_mgr_empty',
        businessId: 'biz_cafe_1',
        role: 'manager',
        branchIds: [],
      };

      await expect(service.lookupCard(emptyBranchManager, { token: plainToken })).rejects.toThrow(
        ForbiddenError,
      );
    });

    it('allows owner to lookup card for any branchId', async () => {
      const ownerTenant: TenantContext = {
        userId: 'usr_owner_1',
        businessId: 'biz_cafe_1',
        role: 'owner',
        branchIds: [],
      };

      mockRepo.findByTokenHash.mockResolvedValue(mockCard);
      mockCustomersService.getCustomerById.mockResolvedValue(mockCustomer);
      mockProgramsService.getProgramById.mockResolvedValue(mockProgram);

      const result = await service.lookupCard(ownerTenant, {
        token: plainToken,
        branchId: 'brn_any_branch',
      });

      expect(result.card.id).toBe(mockCard.id);
    });
  });

  describe('HTTP Route & Controller (GET /api/v1/cards/lookup)', () => {
    const mockUser: schema.User = {
      id: 'usr_emp_1',
      name: 'Mohamed Staff',
      email: 'staff@cafe.eg',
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
      userId: 'usr_emp_1',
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
      const role = options.role ?? 'employee';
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
              if (table === schema.branches) {
                return [{ id: 'brn_main_1' }];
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
      cardsServiceInstance: CardsService,
    ) {
      const app = express();
      app.use(express.json());

      const router = express.Router();
      router.get(
        '/cards/lookup',
        requireAuth({ auth: authMock }),
        resolveTenantContext({ auth: authMock, db: dbMock }),
        requireRole('owner', 'manager', 'employee'),
        createCardsLookupHandler(cardsServiceInstance),
      );

      app.use('/api/v1', router);
      app.use(errorHandler);

      return app;
    }

    let mockService: {
      lookupCard: ReturnType<typeof vi.fn>;
    };

    beforeEach(() => {
      mockService = {
        lookupCard: vi.fn(),
      };
    });

    it('returns 200 with minimal POS payload on valid token lookup', async () => {
      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb({ role: 'employee' });

      mockService.lookupCard.mockResolvedValue({
        card: {
          id: mockCard.id,
          publicId: mockCard.publicId,
          stamps: 5,
          rewardsAvailable: 1,
          lastVisitAt: mockCard.lastVisitAt,
        },
        customer: {
          id: mockCustomer.id,
          name: mockCustomer.name,
          phone: mockCustomer.phone,
        },
        program: {
          id: mockProgram.id,
          name: mockProgram.name,
          stampsRequired: 8,
          rewardText: mockProgram.rewardText,
          status: 'published',
        },
        progress: {
          stampsUntilReward: 3,
          isRewardAvailable: true,
        },
      });

      const app = createTestApp(auth, db, mockService as unknown as CardsService);

      const res = await request(app).get(`/api/v1/cards/lookup?token=${plainToken}`).expect(200);

      expect(res.body.data).toBeDefined();
      expect(res.body.data.card.id).toBe(mockCard.id);
      expect(res.body.data.customer.name).toBe('أحمد محمود');
      expect(res.body.data.progress.stampsUntilReward).toBe(3);
    });

    it('returns 200 with minimal POS payload on valid phone lookup', async () => {
      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb({ role: 'employee' });

      mockService.lookupCard.mockResolvedValue({
        card: {
          id: mockCard.id,
          publicId: mockCard.publicId,
          stamps: 2,
          rewardsAvailable: 0,
          lastVisitAt: null,
        },
        customer: {
          id: mockCustomer.id,
          name: mockCustomer.name,
          phone: '+201012345678',
        },
        program: {
          id: mockProgram.id,
          name: mockProgram.name,
          stampsRequired: 8,
          rewardText: mockProgram.rewardText,
          status: 'published',
        },
        progress: {
          stampsUntilReward: 6,
          isRewardAvailable: false,
        },
      });

      const app = createTestApp(auth, db, mockService as unknown as CardsService);

      const res = await request(app).get('/api/v1/cards/lookup?phone=01012345678').expect(200);

      expect(res.body.data.customer.phone).toBe('+201012345678');
      expect(res.body.data.progress.stampsUntilReward).toBe(6);
    });

    it('returns 400 if neither token nor phone is provided', async () => {
      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb({ role: 'employee' });
      const app = createTestApp(auth, db, mockService as unknown as CardsService);

      const res = await request(app).get('/api/v1/cards/lookup').expect(400);

      expect(res.body.error.code).toBe('BAD_REQUEST');
      expect(res.body.error.message).toContain('Invalid query parameters');
      expect(res.body.error.details.fieldErrors.token).toContain(
        'Either token or phone query parameter is required',
      );
    });

    it('returns 400 if both token and phone are provided', async () => {
      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb({ role: 'employee' });
      const app = createTestApp(auth, db, mockService as unknown as CardsService);

      const res = await request(app)
        .get(`/api/v1/cards/lookup?token=${plainToken}&phone=01012345678`)
        .expect(400);

      expect(res.body.error.code).toBe('BAD_REQUEST');
      expect(res.body.error.details.fieldErrors.token).toContain(
        'Provide either token or phone, not both',
      );
    });

    it('returns 400 on invalid card token format', async () => {
      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb({ role: 'employee' });
      const app = createTestApp(auth, db, mockService as unknown as CardsService);

      const res = await request(app)
        .get('/api/v1/cards/lookup?token=invalid_token_123')
        .expect(400);

      expect(res.body.error.code).toBe('BAD_REQUEST');
      expect(res.body.error.details.fieldErrors.token[0]).toContain('Invalid card token format');
    });

    it('returns 400 on invalid Egyptian phone format', async () => {
      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb({ role: 'employee' });
      const app = createTestApp(auth, db, mockService as unknown as CardsService);

      const res = await request(app).get('/api/v1/cards/lookup?phone=123456').expect(400);

      expect(res.body.error.code).toBe('BAD_REQUEST');
      expect(res.body.error.details.fieldErrors.phone[0]).toContain(
        'Invalid Egyptian mobile phone number',
      );
    });

    it('returns 401 if request is not authenticated', async () => {
      const auth = createMockAuth(null);
      const db = createMockDb({ role: 'employee' });
      const app = createTestApp(auth, db, mockService as unknown as CardsService);

      const res = await request(app).get(`/api/v1/cards/lookup?token=${plainToken}`).expect(401);

      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 403 if staff account is deactivated', async () => {
      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb({ role: 'employee', isStaffActive: false });
      const app = createTestApp(auth, db, mockService as unknown as CardsService);

      const res = await request(app).get(`/api/v1/cards/lookup?token=${plainToken}`).expect(403);

      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(res.body.error.message).toContain('deactivated');
    });

    it('returns 404 if card is not found', async () => {
      const auth = createMockAuth({ user: mockUser, session: mockSession });
      const db = createMockDb({ role: 'employee' });
      mockService.lookupCard.mockRejectedValue(new NotFoundError('Card not found'));

      const app = createTestApp(auth, db, mockService as unknown as CardsService);

      const res = await request(app).get(`/api/v1/cards/lookup?token=${plainToken}`).expect(404);

      expect(res.body.error.code).toBe('NOT_FOUND');
      expect(res.body.error.message).toBe('Card not found');
    });

    it('fails closed with 503 SERVICE_UNAVAILABLE when Redis errors on POS lookup rate limiter (SEC-09)', async () => {
      const mockRedis = {
        eval: vi.fn().mockRejectedValue(new Error('Redis connection refused')),
      };

      const app = express();
      app.use(
        '/api/v1/cards/lookup',
        createCardsLookupRateLimiter({ redisClient: mockRedis as unknown as Redis }),
        (_req, res) => res.json({ ok: true }),
      );
      app.use(errorHandler);

      const res = await request(app).get('/api/v1/cards/lookup?phone=01012345678').expect(503);
      expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    });
  });
});
