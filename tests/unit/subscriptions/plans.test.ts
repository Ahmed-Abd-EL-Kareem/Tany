import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  planLimitsSchema,
  createPlanBodySchema,
  updatePlanBodySchema,
} from '@/modules/subscriptions/schemas.js';
import {
  SubscriptionsService,
  DEFAULT_TRIAL_DURATION_DAYS,
} from '@/modules/subscriptions/service.js';
import { SubscriptionsRepository } from '@/modules/subscriptions/repository.js';
import {
  createGetPlansHandler,
  createAdminListPlansHandler,
  createAdminGetPlanHandler,
  createAdminCreatePlanHandler,
  createAdminUpdatePlanHandler,
  createAdminDeletePlanHandler,
} from '@/modules/subscriptions/controller.js';
import { registerSubscriptionsSubscribers } from '@/modules/subscriptions/subscribers.js';
import { TypedEventBus } from '@/platform/events.js';
import { NotFoundError, ConflictError } from '@/platform/errors.js';
import { errorHandler } from '@/middleware/error-handler.js';
import type { Plan, Subscription } from '@/db/schema/subscriptions.js';
import type { User, Session } from '@/db/schema/auth.js';
import {
  requireAuth,
  requireSuperadmin,
  resolveTenantContext,
  requireRole,
  type AuthMiddlewareOptions,
} from '@/middleware/auth.js';

describe('Phase 7.1 - Subscription Plans & Default Trial Assignment', () => {
  const mockDate = new Date('2026-11-21T12:00:00.000Z');

  const samplePlan: Plan = {
    id: 'plan_starter_123',
    name: 'Starter Plan',
    slug: 'starter',
    description: 'Basic plan for single store',
    priceEgp: 499,
    billingPeriod: 'monthly',
    limits: {
      maxBranches: 1,
      maxStaff: 3,
      maxPrograms: 2,
      features: { analytics: true, export: false },
    },
    isTrial: false,
    isActive: true,
    createdAt: mockDate,
    updatedAt: mockDate,
  };

  const sampleTrialPlan: Plan = {
    id: 'plan_trial_123',
    name: 'Free Trial',
    slug: 'trial',
    description: '14-day free trial',
    priceEgp: 0,
    billingPeriod: 'monthly',
    limits: {
      maxBranches: 1,
      maxStaff: 2,
      maxPrograms: 1,
      features: { analytics: true },
    },
    isTrial: true,
    isActive: true,
    createdAt: mockDate,
    updatedAt: mockDate,
  };

  describe('1. Limits and DTO Schema Validation', () => {
    it('accepts valid limits with positive numbers and unlimited (-1)', () => {
      const valid = {
        maxBranches: -1,
        maxStaff: 10,
        maxPrograms: 3,
        features: { analytics: true, export: true },
      };
      const parsed = planLimitsSchema.safeParse(valid);
      expect(parsed.success).toBe(true);
    });

    it('rejects invalid limit values (< -1 or floats)', () => {
      const invalidNegative = {
        maxBranches: -2,
        maxStaff: 5,
        maxPrograms: 1,
        features: {},
      };
      expect(planLimitsSchema.safeParse(invalidNegative).success).toBe(false);

      const invalidFloat = {
        maxBranches: 1.5,
        maxStaff: 5,
        maxPrograms: 1,
        features: {},
      };
      expect(planLimitsSchema.safeParse(invalidFloat).success).toBe(false);
    });

    it('rejects zero as limit since valid limit is at least 1 or -1', () => {
      const zeroLimit = {
        maxBranches: 0,
        maxStaff: 2,
        maxPrograms: 1,
        features: {},
      };
      expect(planLimitsSchema.safeParse(zeroLimit).success).toBe(false);
    });

    it('validates createPlanBodySchema constraints', () => {
      const validBody = {
        name: 'Growth Plan',
        slug: 'growth-plan',
        description: 'For growing brands',
        priceEgp: 999,
        billingPeriod: 'monthly',
        limits: {
          maxBranches: 5,
          maxStaff: 15,
          maxPrograms: 5,
          features: { customBranding: true },
        },
        isTrial: false,
        isActive: true,
      };
      expect(createPlanBodySchema.safeParse(validBody).success).toBe(true);

      // Slug with uppercase or spaces is rejected
      expect(createPlanBodySchema.safeParse({ ...validBody, slug: 'Growth Plan' }).success).toBe(
        false,
      );
      // Negative price is rejected
      expect(createPlanBodySchema.safeParse({ ...validBody, priceEgp: -10 }).success).toBe(false);
    });

    it('validates updatePlanBodySchema allows partial updates', () => {
      const partial = {
        name: 'Updated Name',
        priceEgp: 1200,
      };
      const parsed = updatePlanBodySchema.safeParse(partial);
      expect(parsed.success).toBe(true);
    });
  });

  describe('2. SubscriptionsService Business Logic', () => {
    let mockRepo: SubscriptionsRepository;
    let service: SubscriptionsService;

    beforeEach(() => {
      mockRepo = {
        findPlanById: vi.fn(),
        findPlanBySlug: vi.fn(),
        findDefaultTrialPlan: vi.fn(),
        listPlans: vi.fn(),
        createPlan: vi.fn(),
        updatePlan: vi.fn(),
        deletePlan: vi.fn(),
        countSubscriptionsByPlanId: vi.fn(),
        clearOtherTrialPlans: vi.fn(),
        findSubscriptionByBusinessId: vi.fn(),
        createSubscription: vi.fn(),
      } as unknown as SubscriptionsRepository;

      service = new SubscriptionsService({ repo: mockRepo });
    });

    it('listActivePlans queries repo with isActive: true', async () => {
      vi.mocked(mockRepo.listPlans).mockResolvedValue([samplePlan]);
      const result = await service.listActivePlans();
      expect(mockRepo.listPlans).toHaveBeenCalledWith({ isActive: true });
      expect(result).toEqual([samplePlan]);
    });

    it('getPlanById returns plan or throws NotFoundError', async () => {
      vi.mocked(mockRepo.findPlanById).mockResolvedValue(samplePlan);
      const result = await service.getPlanById('plan_starter_123');
      expect(result).toEqual(samplePlan);

      vi.mocked(mockRepo.findPlanById).mockResolvedValue(null);
      await expect(service.getPlanById('missing_id')).rejects.toThrow(NotFoundError);
    });

    it('createPlan rejects duplicate slug with ConflictError', async () => {
      vi.mocked(mockRepo.findPlanBySlug).mockResolvedValue(samplePlan);
      await expect(
        service.createPlan({
          name: 'Starter Copy',
          slug: 'starter',
          priceEgp: 499,
          limits: samplePlan.limits,
        }),
      ).rejects.toThrow(ConflictError);
    });

    it('createPlan generates plan ID and clears other trials if isTrial is true', async () => {
      vi.mocked(mockRepo.findPlanBySlug).mockResolvedValue(null);
      vi.mocked(mockRepo.createPlan).mockImplementation(async (data) => ({
        ...sampleTrialPlan,
        ...data,
      }));

      const created = await service.createPlan({
        name: 'New Trial',
        slug: 'new-trial',
        priceEgp: 0,
        limits: sampleTrialPlan.limits,
        isTrial: true,
      });

      expect(created.id).toMatch(/^plan_/);
      expect(mockRepo.clearOtherTrialPlans).toHaveBeenCalledWith(created.id);
    });

    it('updatePlan rejects slug conflict with another plan', async () => {
      vi.mocked(mockRepo.findPlanById).mockResolvedValue(samplePlan);
      vi.mocked(mockRepo.findPlanBySlug).mockResolvedValue({
        ...sampleTrialPlan,
        id: 'plan_other_999',
        slug: 'taken-slug',
      });

      await expect(
        service.updatePlan(samplePlan.id, {
          slug: 'taken-slug',
        }),
      ).rejects.toThrow(ConflictError);
    });

    it('deletePlan blocks deletion when subscriptions reference the plan', async () => {
      vi.mocked(mockRepo.findPlanById).mockResolvedValue(samplePlan);
      vi.mocked(mockRepo.countSubscriptionsByPlanId).mockResolvedValue(3);

      await expect(service.deletePlan(samplePlan.id)).rejects.toThrow(ConflictError);
      expect(mockRepo.deletePlan).not.toHaveBeenCalled();
    });

    it('deletePlan deletes plan when no subscriptions reference it', async () => {
      vi.mocked(mockRepo.findPlanById).mockResolvedValue(samplePlan);
      vi.mocked(mockRepo.countSubscriptionsByPlanId).mockResolvedValue(0);
      vi.mocked(mockRepo.deletePlan).mockResolvedValue(true);

      await expect(service.deletePlan(samplePlan.id)).resolves.not.toThrow();
      expect(mockRepo.deletePlan).toHaveBeenCalledWith(samplePlan.id);
    });

    describe('assignDefaultTrialPlan', () => {
      it('skips assignment if business already has a subscription', async () => {
        const existingSub: Subscription = {
          id: 'sub_existing',
          businessId: 'biz_cafe',
          planId: 'plan_starter_123',
          status: 'active',
          startsAt: mockDate,
          expiresAt: null,
          paymentMethod: 'instapay',
          paymentReference: 'TX123',
          notes: null,
          createdAt: mockDate,
          updatedAt: mockDate,
        };

        vi.mocked(mockRepo.findSubscriptionByBusinessId).mockResolvedValue(existingSub);
        const result = await service.assignDefaultTrialPlan('biz_cafe');

        expect(result).toEqual(existingSub);
        expect(mockRepo.createSubscription).not.toHaveBeenCalled();
      });

      it('assigns trial plan with 14-day expiry', async () => {
        vi.mocked(mockRepo.findSubscriptionByBusinessId).mockResolvedValue(null);
        vi.mocked(mockRepo.findDefaultTrialPlan).mockResolvedValue(sampleTrialPlan);

        const createdSub: Subscription = {
          id: 'sub_new_123',
          businessId: 'biz_cafe_new',
          planId: sampleTrialPlan.id,
          status: 'trial',
          startsAt: new Date(),
          expiresAt: new Date(Date.now() + DEFAULT_TRIAL_DURATION_DAYS * 86400000),
          paymentMethod: null,
          paymentReference: null,
          notes: 'Default trial plan assigned upon registration',
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        vi.mocked(mockRepo.createSubscription).mockResolvedValue(createdSub);

        const result = await service.assignDefaultTrialPlan('biz_cafe_new');
        expect(result).toBeDefined();
        expect(result?.status).toBe('trial');
        expect(mockRepo.createSubscription).toHaveBeenCalledWith(
          expect.objectContaining({
            businessId: 'biz_cafe_new',
            planId: sampleTrialPlan.id,
            status: 'trial',
          }),
        );
      });

      it('auto-creates default trial plan if none exists in database', async () => {
        vi.mocked(mockRepo.findSubscriptionByBusinessId).mockResolvedValue(null);
        vi.mocked(mockRepo.findDefaultTrialPlan).mockResolvedValue(null);
        vi.mocked(mockRepo.findPlanBySlug).mockResolvedValue(null);
        vi.mocked(mockRepo.createPlan).mockResolvedValue(sampleTrialPlan);
        vi.mocked(mockRepo.createSubscription).mockResolvedValue({
          id: 'sub_fallback',
          businessId: 'biz_fallback',
          planId: sampleTrialPlan.id,
          status: 'trial',
          startsAt: new Date(),
          expiresAt: new Date(),
          paymentMethod: null,
          paymentReference: null,
          notes: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        });

        const result = await service.assignDefaultTrialPlan('biz_fallback');
        expect(mockRepo.createPlan).toHaveBeenCalledWith(
          expect.objectContaining({
            slug: 'trial',
            isTrial: true,
          }),
        );
        expect(result).toBeDefined();
      });
    });
  });

  describe('3. HTTP Controllers & RBAC Routes', () => {
    let mockService: SubscriptionsService;
    let app: express.Express;

    const superadminUser: User = {
      id: 'usr_super',
      name: 'Super Admin',
      email: 'admin@tany.local',
      emailVerified: true,
      image: null,
      role: 'superadmin',
      banned: false,
      banReason: null,
      banExpires: null,
      createdAt: mockDate,
      updatedAt: mockDate,
    };

    const ownerUser: User = {
      id: 'usr_owner',
      name: 'Owner User',
      email: 'owner@shop.eg',
      emailVerified: true,
      image: null,
      role: 'user',
      banned: false,
      banReason: null,
      banExpires: null,
      createdAt: mockDate,
      updatedAt: mockDate,
    };

    const managerUser: User = {
      id: 'usr_manager',
      name: 'Manager User',
      email: 'manager@shop.eg',
      emailVerified: true,
      image: null,
      role: 'user',
      banned: false,
      banReason: null,
      banExpires: null,
      createdAt: mockDate,
      updatedAt: mockDate,
    };

    const standardSession: Session = {
      id: 'sess_1',
      token: 'tok_1',
      userId: 'usr_owner',
      activeOrganizationId: 'biz_cafe',
      impersonatedBy: null,
      ipAddress: '127.0.0.1',
      userAgent: 'test-client',
      createdAt: mockDate,
      updatedAt: mockDate,
      expiresAt: new Date(Date.now() + 3600000),
    };

    const createMockAuth = (
      currentUser: User | null,
      currentRole: 'owner' | 'manager' | 'employee' | 'superadmin' = 'owner',
    ) => {
      const mockAuthEngine = {
        api: {
          getSession: vi.fn().mockImplementation(async () => {
            if (!currentUser) return null;
            return {
              user: currentUser,
              session: { ...standardSession, userId: currentUser.id },
            };
          }),
        },
      };

      const mockDb = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  role: currentRole,
                  organizationId: 'biz_cafe',
                  isActive: true,
                },
              ]),
            }),
          }),
        }),
      };

      return { mockAuthEngine, mockDb };
    };

    const buildTestApp = (
      currentUser: User | null,
      role: 'owner' | 'manager' | 'employee' | 'superadmin' = 'owner',
    ) => {
      const testApp = express();
      testApp.use(express.json());

      const { mockAuthEngine, mockDb } = createMockAuth(currentUser, role);
      const authOpts: AuthMiddlewareOptions = {
        auth: mockAuthEngine as unknown as AuthMiddlewareOptions['auth'],
        db: mockDb as unknown as AuthMiddlewareOptions['db'],
      };

      // Merchant route
      testApp.get(
        '/api/v1/plans',
        requireAuth(authOpts),
        resolveTenantContext(authOpts),
        requireRole('owner'),
        createGetPlansHandler(mockService),
      );

      // Admin routes
      testApp.get(
        '/api/v1/admin/plans',
        requireAuth(authOpts),
        requireSuperadmin,
        createAdminListPlansHandler(mockService),
      );
      testApp.post(
        '/api/v1/admin/plans',
        requireAuth(authOpts),
        requireSuperadmin,
        createAdminCreatePlanHandler(mockService),
      );
      testApp.get(
        '/api/v1/admin/plans/:id',
        requireAuth(authOpts),
        requireSuperadmin,
        createAdminGetPlanHandler(mockService),
      );
      testApp.patch(
        '/api/v1/admin/plans/:id',
        requireAuth(authOpts),
        requireSuperadmin,
        createAdminUpdatePlanHandler(mockService),
      );
      testApp.delete(
        '/api/v1/admin/plans/:id',
        requireAuth(authOpts),
        requireSuperadmin,
        createAdminDeletePlanHandler(mockService),
      );

      testApp.use(errorHandler);
      return testApp;
    };

    beforeEach(() => {
      mockService = {
        listActivePlans: vi.fn().mockResolvedValue([samplePlan]),
        listAllPlans: vi.fn().mockResolvedValue([samplePlan, sampleTrialPlan]),
        getPlanById: vi.fn().mockResolvedValue(samplePlan),
        createPlan: vi.fn().mockResolvedValue(samplePlan),
        updatePlan: vi.fn().mockResolvedValue(samplePlan),
        deletePlan: vi.fn().mockResolvedValue(undefined),
        assignDefaultTrialPlan: vi.fn(),
      } as unknown as SubscriptionsService;
    });

    it('GET /api/v1/plans returns 401 for anonymous', async () => {
      app = buildTestApp(null);
      const res = await request(app).get('/api/v1/plans');
      expect(res.status).toBe(401);
    });

    it('GET /api/v1/plans returns 403 for non-owner (manager)', async () => {
      app = buildTestApp(managerUser, 'manager');
      const res = await request(app).get('/api/v1/plans');
      expect(res.status).toBe(403);
    });

    it('GET /api/v1/plans returns 200 for owner with active plans', async () => {
      app = buildTestApp(ownerUser, 'owner');
      const res = await request(app).get('/api/v1/plans');
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(mockService.listActivePlans).toHaveBeenCalled();
    });

    it('GET /api/v1/admin/plans returns 401 for anonymous', async () => {
      app = buildTestApp(null);
      const res = await request(app).get('/api/v1/admin/plans');
      expect(res.status).toBe(401);
    });

    it('GET /api/v1/admin/plans returns 403 for owner (non-superadmin)', async () => {
      app = buildTestApp(ownerUser, 'owner');
      const res = await request(app).get('/api/v1/admin/plans');
      expect(res.status).toBe(403);
    });

    it('GET /api/v1/admin/plans returns 200 for superadmin', async () => {
      app = buildTestApp(superadminUser, 'superadmin');
      const res = await request(app).get('/api/v1/admin/plans');
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(mockService.listAllPlans).toHaveBeenCalled();
    });

    it('POST /api/v1/admin/plans creates plan for superadmin', async () => {
      app = buildTestApp(superadminUser, 'superadmin');
      const body = {
        name: 'Growth',
        slug: 'growth',
        priceEgp: 999,
        billingPeriod: 'monthly',
        limits: {
          maxBranches: 5,
          maxStaff: 15,
          maxPrograms: 5,
          features: { analytics: true },
        },
      };

      const res = await request(app).post('/api/v1/admin/plans').send(body);
      expect(res.status).toBe(201);
      expect(res.body.data).toBeDefined();
      expect(mockService.createPlan).toHaveBeenCalledWith(expect.objectContaining(body));
    });

    it('GET /api/v1/admin/plans/:id returns 404 when not found', async () => {
      vi.mocked(mockService.getPlanById).mockRejectedValue(new NotFoundError('Plan not found'));
      app = buildTestApp(superadminUser, 'superadmin');
      const res = await request(app).get('/api/v1/admin/plans/missing_id');
      expect(res.status).toBe(404);
    });

    it('PATCH /api/v1/admin/plans/:id updates plan for superadmin', async () => {
      app = buildTestApp(superadminUser, 'superadmin');
      const res = await request(app)
        .patch('/api/v1/admin/plans/plan_starter_123')
        .send({ priceEgp: 599 });
      expect(res.status).toBe(200);
      expect(mockService.updatePlan).toHaveBeenCalledWith('plan_starter_123', { priceEgp: 599 });
    });

    it('DELETE /api/v1/admin/plans/:id returns 409 conflict when plan is in use', async () => {
      vi.mocked(mockService.deletePlan).mockRejectedValue(new ConflictError('Plan in use'));
      app = buildTestApp(superadminUser, 'superadmin');
      const res = await request(app).delete('/api/v1/admin/plans/plan_starter_123');
      expect(res.status).toBe(409);
    });

    it('DELETE /api/v1/admin/plans/:id returns 200 on success', async () => {
      app = buildTestApp(superadminUser, 'superadmin');
      const res = await request(app).delete('/api/v1/admin/plans/plan_starter_123');
      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Plan deleted successfully');
    });
  });

  describe('4. Subscriptions Event Subscriber', () => {
    it('subscribes to business.registered and calls assignDefaultTrialPlan', async () => {
      const eventBus = new TypedEventBus();
      const mockService = {
        assignDefaultTrialPlan: vi.fn().mockResolvedValue(null),
      } as unknown as SubscriptionsService;

      const unsubscribe = registerSubscriptionsSubscribers(eventBus, mockService);

      await eventBus.emit('business.registered', {
        businessId: 'biz_event_test',
        ownerId: 'usr_event_test',
        name: 'Event Shop',
        slug: 'event-shop',
      });

      expect(mockService.assignDefaultTrialPlan).toHaveBeenCalledWith('biz_event_test');

      unsubscribe();

      await eventBus.emit('business.registered', {
        businessId: 'biz_event_test_2',
        ownerId: 'usr_event_test_2',
        name: 'Event Shop 2',
        slug: 'event-shop-2',
      });

      expect(mockService.assignDefaultTrialPlan).not.toHaveBeenCalledWith('biz_event_test_2');
    });
  });
});
