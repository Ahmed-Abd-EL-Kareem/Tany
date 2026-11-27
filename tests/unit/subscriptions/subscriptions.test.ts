import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  activateSubscriptionBodySchema,
  cancelSubscriptionBodySchema,
} from '@/modules/subscriptions/schemas.js';
import {
  SubscriptionsService,
  DEFAULT_GRACE_PERIOD_DAYS,
} from '@/modules/subscriptions/service.js';
import { SubscriptionsRepository } from '@/modules/subscriptions/repository.js';
import {
  createGetCurrentSubscriptionHandler,
  createAdminActivateSubscriptionHandler,
  createAdminGetBusinessSubscriptionHandler,
  createAdminCancelSubscriptionHandler,
} from '@/modules/subscriptions/controller.js';
import { runSubscriptionExpiryCheck } from '@/modules/subscriptions/jobs.js';
import { TypedEventBus } from '@/platform/events.js';
import { NotFoundError, ConflictError, BadRequestError } from '@/platform/errors.js';
import { errorHandler } from '@/middleware/error-handler.js';
import type { Plan, Subscription } from '@/db/schema/subscriptions.js';
import type { User, Session } from '@/db/schema/auth.js';
import type { Business } from '@/db/schema/business.js';
import {
  requireAuth,
  requireSuperadmin,
  resolveTenantContext,
  requireRole,
  type AuthMiddlewareOptions,
} from '@/middleware/auth.js';

describe('Phase 7.2 - Subscriptions (Manual Billing, State Machine & Expiry Job)', () => {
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

  const sampleGrowthPlan: Plan = {
    id: 'plan_growth_123',
    name: 'Growth Plan',
    slug: 'growth',
    description: 'For growing multi-branch store',
    priceEgp: 999,
    billingPeriod: 'monthly',
    limits: {
      maxBranches: 5,
      maxStaff: 15,
      maxPrograms: 5,
      features: { analytics: true, export: true, customBranding: true },
    },
    isTrial: false,
    isActive: true,
    createdAt: mockDate,
    updatedAt: mockDate,
  };

  const sampleInactivePlan: Plan = {
    id: 'plan_old_123',
    name: 'Deprecated Plan',
    slug: 'deprecated',
    description: 'No longer available',
    priceEgp: 299,
    billingPeriod: 'monthly',
    limits: {
      maxBranches: 1,
      maxStaff: 1,
      maxPrograms: 1,
      features: {},
    },
    isTrial: false,
    isActive: false,
    createdAt: mockDate,
    updatedAt: mockDate,
  };

  const sampleBusiness: Business = {
    id: 'biz_cafe_1',
    name: 'Cairo Roastery',
    slug: 'cairo-roastery',
    status: 'active',
    contactEmail: 'owner@roastery.eg',
    contactPhone: '+201012345678',
    locale: 'ar',
    timezone: 'Africa/Cairo',
    createdAt: mockDate,
    updatedAt: mockDate,
  };

  const sampleTrialSub: Subscription = {
    id: 'sub_trial_1',
    businessId: 'biz_cafe_1',
    planId: 'plan_starter_123',
    status: 'trial',
    startsAt: mockDate,
    expiresAt: new Date(mockDate.getTime() + 14 * 86400000),
    paymentMethod: null,
    paymentReference: null,
    notes: 'Default trial',
    createdAt: mockDate,
    updatedAt: mockDate,
  };

  describe('1. Schema Validation', () => {
    it('validates activateSubscriptionBodySchema with durationDays', () => {
      const valid = {
        planId: 'plan_growth_123',
        paymentMethod: 'instapay',
        paymentReference: 'IP-998822',
        notes: 'Paid via InstaPay',
        durationDays: 30,
      };
      const parsed = activateSubscriptionBodySchema.safeParse(valid);
      expect(parsed.success).toBe(true);
    });

    it('validates activateSubscriptionBodySchema with months', () => {
      const valid = {
        paymentMethod: 'bank_transfer',
        paymentReference: 'CIB-123456',
        months: 3,
      };
      const parsed = activateSubscriptionBodySchema.safeParse(valid);
      expect(parsed.success).toBe(true);
    });

    it('rejects invalid paymentMethod or negative duration', () => {
      expect(
        activateSubscriptionBodySchema.safeParse({
          paymentMethod: 'credit_card', // invalid
        }).success,
      ).toBe(false);

      expect(
        activateSubscriptionBodySchema.safeParse({
          paymentMethod: 'instapay',
          durationDays: 0, // must be >= 1
        }).success,
      ).toBe(false);
    });

    it('validates cancelSubscriptionBodySchema', () => {
      expect(cancelSubscriptionBodySchema.safeParse({ reason: 'Closing business' }).success).toBe(
        true,
      );
      expect(cancelSubscriptionBodySchema.safeParse({}).success).toBe(true);
    });
  });

  describe('2. SubscriptionsService Business Logic & State Machine', () => {
    let mockRepo: SubscriptionsRepository;
    let mockEventBus: TypedEventBus;
    let service: SubscriptionsService;

    beforeEach(() => {
      mockRepo = {
        findBusinessById: vi.fn(),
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
        findSubscriptionWithPlanByBusinessId: vi.fn(),
        createSubscription: vi.fn(),
        updateSubscription: vi.fn(),
        findSubscriptionsForExpiryCheck: vi.fn(),
      } as unknown as SubscriptionsRepository;

      mockEventBus = new TypedEventBus();
      vi.spyOn(mockEventBus, 'emit');

      service = new SubscriptionsService({ repo: mockRepo, eventBus: mockEventBus });
    });

    it('calculateDurationDays converts months to days (30 days/month)', () => {
      expect(service.calculateDurationDays(undefined, 2)).toBe(60);
      expect(service.calculateDurationDays(45, 2)).toBe(45); // durationDays takes precedence
      expect(service.calculateDurationDays(undefined, undefined)).toBe(30); // default
    });

    describe('activateOrExtendSubscription', () => {
      it('throws NotFoundError if target business does not exist', async () => {
        vi.mocked(mockRepo.findBusinessById).mockResolvedValue(null);

        await expect(
          service.activateOrExtendSubscription('missing_biz', {
            paymentMethod: 'instapay',
          }),
        ).rejects.toThrow(NotFoundError);
      });

      it('throws BadRequestError if planId is missing and business has no subscription', async () => {
        vi.mocked(mockRepo.findBusinessById).mockResolvedValue(sampleBusiness);
        vi.mocked(mockRepo.findSubscriptionByBusinessId).mockResolvedValue(null);

        await expect(
          service.activateOrExtendSubscription(sampleBusiness.id, {
            paymentMethod: 'instapay',
          }),
        ).rejects.toThrow(BadRequestError);
      });

      it('throws BadRequestError if target plan is inactive', async () => {
        vi.mocked(mockRepo.findBusinessById).mockResolvedValue(sampleBusiness);
        vi.mocked(mockRepo.findPlanById).mockResolvedValue(sampleInactivePlan);

        await expect(
          service.activateOrExtendSubscription(sampleBusiness.id, {
            planId: sampleInactivePlan.id,
            paymentMethod: 'cash',
          }),
        ).rejects.toThrow(BadRequestError);
      });

      it('transitions trial -> active with payment method and emits event', async () => {
        vi.mocked(mockRepo.findBusinessById).mockResolvedValue(sampleBusiness);
        vi.mocked(mockRepo.findSubscriptionByBusinessId).mockResolvedValue(sampleTrialSub);
        vi.mocked(mockRepo.findPlanById).mockResolvedValue(samplePlan);

        const updatedSub: Subscription = {
          ...sampleTrialSub,
          status: 'active',
          paymentMethod: 'instapay',
          paymentReference: 'IP-1234',
          notes: 'Activated manually',
          startsAt: new Date(),
          expiresAt: new Date(Date.now() + 30 * 86400000),
          updatedAt: new Date(),
        };

        vi.mocked(mockRepo.updateSubscription).mockResolvedValue(updatedSub);

        const result = await service.activateOrExtendSubscription(sampleBusiness.id, {
          paymentMethod: 'instapay',
          paymentReference: 'IP-1234',
          notes: 'Activated manually',
          durationDays: 30,
        });

        expect(result.status).toBe('active');
        expect(result.paymentMethod).toBe('instapay');
        expect(mockEventBus.emit).toHaveBeenCalledWith(
          'subscription.changed',
          expect.objectContaining({
            businessId: sampleBusiness.id,
            previousStatus: 'trial',
            newStatus: 'active',
          }),
        );
      });

      it('extends active subscription without plan change by adding duration to future expiresAt', async () => {
        const futureExpiresAt = new Date(Date.now() + 10 * 86400000); // 10 days left
        const currentActiveSub: Subscription = {
          ...sampleTrialSub,
          status: 'active',
          expiresAt: futureExpiresAt,
        };

        vi.mocked(mockRepo.findBusinessById).mockResolvedValue(sampleBusiness);
        vi.mocked(mockRepo.findSubscriptionByBusinessId).mockResolvedValue(currentActiveSub);
        vi.mocked(mockRepo.findPlanById).mockResolvedValue(samplePlan);

        const expectedExpiresAt = new Date(futureExpiresAt.getTime() + 30 * 86400000);

        vi.mocked(mockRepo.updateSubscription).mockImplementation(
          async (_id, data) =>
            ({
              ...currentActiveSub,
              ...data,
              updatedAt: new Date(),
            }) as Subscription,
        );

        const result = await service.activateOrExtendSubscription(sampleBusiness.id, {
          paymentMethod: 'bank_transfer',
          durationDays: 30,
        });

        expect(result.expiresAt?.getTime()).toBeCloseTo(expectedExpiresAt.getTime(), -3);
        expect(result.startsAt).toEqual(currentActiveSub.startsAt);
      });

      it('upgrades plan from Starter to Growth and resets period from now', async () => {
        const currentActiveSub: Subscription = {
          ...sampleTrialSub,
          status: 'active',
          planId: samplePlan.id,
          expiresAt: new Date(Date.now() + 10 * 86400000),
        };

        vi.mocked(mockRepo.findBusinessById).mockResolvedValue(sampleBusiness);
        vi.mocked(mockRepo.findSubscriptionByBusinessId).mockResolvedValue(currentActiveSub);
        vi.mocked(mockRepo.findPlanById).mockResolvedValue(sampleGrowthPlan);

        vi.mocked(mockRepo.updateSubscription).mockImplementation(
          async (_id, data) =>
            ({
              ...currentActiveSub,
              ...data,
              updatedAt: new Date(),
            }) as Subscription,
        );

        const result = await service.activateOrExtendSubscription(sampleBusiness.id, {
          planId: sampleGrowthPlan.id,
          paymentMethod: 'instapay',
          durationDays: 60,
        });

        expect(result.planId).toBe(sampleGrowthPlan.id);
        expect(result.plan.id).toBe(sampleGrowthPlan.id);
        expect(result.status).toBe('active');
      });

      it('reactivates an expired subscription starting from now', async () => {
        const pastDate = new Date(Date.now() - 5 * 86400000); // expired 5 days ago
        const expiredSub: Subscription = {
          ...sampleTrialSub,
          status: 'expired',
          expiresAt: pastDate,
        };

        vi.mocked(mockRepo.findBusinessById).mockResolvedValue(sampleBusiness);
        vi.mocked(mockRepo.findSubscriptionByBusinessId).mockResolvedValue(expiredSub);
        vi.mocked(mockRepo.findPlanById).mockResolvedValue(samplePlan);

        vi.mocked(mockRepo.updateSubscription).mockImplementation(
          async (_id, data) =>
            ({
              ...expiredSub,
              ...data,
              updatedAt: new Date(),
            }) as Subscription,
        );

        const result = await service.activateOrExtendSubscription(sampleBusiness.id, {
          paymentMethod: 'cash',
          durationDays: 30,
        });

        expect(result.status).toBe('active');
        expect(result.expiresAt!.getTime()).toBeGreaterThan(Date.now());
      });
    });

    describe('cancelSubscription', () => {
      it('throws NotFoundError if business or subscription does not exist', async () => {
        vi.mocked(mockRepo.findBusinessById).mockResolvedValue(null);
        await expect(service.cancelSubscription('missing_biz')).rejects.toThrow(NotFoundError);

        vi.mocked(mockRepo.findBusinessById).mockResolvedValue(sampleBusiness);
        vi.mocked(mockRepo.findSubscriptionWithPlanByBusinessId).mockResolvedValue(null);
        await expect(service.cancelSubscription(sampleBusiness.id)).rejects.toThrow(NotFoundError);
      });

      it('throws ConflictError if subscription is already cancelled', async () => {
        vi.mocked(mockRepo.findBusinessById).mockResolvedValue(sampleBusiness);
        vi.mocked(mockRepo.findSubscriptionWithPlanByBusinessId).mockResolvedValue({
          ...sampleTrialSub,
          status: 'cancelled',
          plan: samplePlan,
        });

        await expect(service.cancelSubscription(sampleBusiness.id)).rejects.toThrow(ConflictError);
      });

      it('cancels active subscription, appends reason, and emits event', async () => {
        vi.mocked(mockRepo.findBusinessById).mockResolvedValue(sampleBusiness);
        vi.mocked(mockRepo.findSubscriptionWithPlanByBusinessId).mockResolvedValue({
          ...sampleTrialSub,
          status: 'active',
          plan: samplePlan,
        });

        vi.mocked(mockRepo.updateSubscription).mockImplementation(
          async (_id, data) =>
            ({
              ...sampleTrialSub,
              ...data,
              updatedAt: new Date(),
            }) as Subscription,
        );

        const result = await service.cancelSubscription(sampleBusiness.id, 'Fraud risk');

        expect(result.status).toBe('cancelled');
        expect(result.notes).toContain('Fraud risk');
        expect(mockEventBus.emit).toHaveBeenCalledWith(
          'subscription.changed',
          expect.objectContaining({
            businessId: sampleBusiness.id,
            previousStatus: 'active',
            newStatus: 'cancelled',
          }),
        );
      });
    });

    describe('processSubscriptionExpiries & Grace Period Logic', () => {
      it('transitions expired trial subscriptions directly to expired and emits subscription.expired', async () => {
        const now = new Date('2026-11-21T12:00:00.000Z');
        const overdueTrial: Subscription = {
          ...sampleTrialSub,
          status: 'trial',
          expiresAt: new Date('2026-11-20T12:00:00.000Z'), // expired yesterday
        };

        vi.mocked(mockRepo.findSubscriptionsForExpiryCheck).mockResolvedValue([overdueTrial]);
        vi.mocked(mockRepo.updateSubscription).mockResolvedValue({
          ...overdueTrial,
          status: 'expired',
        });

        const result = await service.processSubscriptionExpiries(now, DEFAULT_GRACE_PERIOD_DAYS);

        expect(result.processedCount).toBe(1);
        expect(result.transitions[0]).toEqual({
          subscriptionId: overdueTrial.id,
          from: 'trial',
          to: 'expired',
        });
        expect(mockRepo.updateSubscription).toHaveBeenCalledWith(overdueTrial.id, {
          status: 'expired',
        });
        expect(mockEventBus.emit).toHaveBeenCalledWith(
          'subscription.expired',
          expect.objectContaining({
            subscriptionId: overdueTrial.id,
          }),
        );
      });

      it('transitions overdue active subscriptions within grace window to grace', async () => {
        const now = new Date('2026-11-21T12:00:00.000Z');
        const overdueActive: Subscription = {
          ...sampleTrialSub,
          status: 'active',
          expiresAt: new Date('2026-11-20T12:00:00.000Z'), // 1 day overdue, grace is 3 days
        };

        vi.mocked(mockRepo.findSubscriptionsForExpiryCheck).mockResolvedValue([overdueActive]);
        vi.mocked(mockRepo.updateSubscription).mockResolvedValue({
          ...overdueActive,
          status: 'grace',
        });

        const result = await service.processSubscriptionExpiries(now, 3);

        expect(result.processedCount).toBe(1);
        expect(result.transitions[0]).toEqual({
          subscriptionId: overdueActive.id,
          from: 'active',
          to: 'grace',
        });
        expect(mockRepo.updateSubscription).toHaveBeenCalledWith(overdueActive.id, {
          status: 'grace',
        });
        expect(mockEventBus.emit).toHaveBeenCalledWith(
          'subscription.changed',
          expect.objectContaining({
            previousStatus: 'active',
            newStatus: 'grace',
          }),
        );
      });

      it('transitions overdue active subscriptions past grace window directly to expired', async () => {
        const now = new Date('2026-11-21T12:00:00.000Z');
        const veryOverdueActive: Subscription = {
          ...sampleTrialSub,
          status: 'active',
          expiresAt: new Date('2026-11-15T12:00:00.000Z'), // 6 days overdue, grace is 3 days
        };

        vi.mocked(mockRepo.findSubscriptionsForExpiryCheck).mockResolvedValue([veryOverdueActive]);
        vi.mocked(mockRepo.updateSubscription).mockResolvedValue({
          ...veryOverdueActive,
          status: 'expired',
        });

        const result = await service.processSubscriptionExpiries(now, 3);

        expect(result.processedCount).toBe(1);
        expect(result.transitions[0]).toEqual({
          subscriptionId: veryOverdueActive.id,
          from: 'active',
          to: 'expired',
        });
        expect(mockEventBus.emit).toHaveBeenCalledWith(
          'subscription.expired',
          expect.objectContaining({
            subscriptionId: veryOverdueActive.id,
          }),
        );
      });

      it('transitions overdue grace subscriptions past grace window to expired', async () => {
        const now = new Date('2026-11-21T12:00:00.000Z');
        const overdueGrace: Subscription = {
          ...sampleTrialSub,
          status: 'grace',
          expiresAt: new Date('2026-11-17T12:00:00.000Z'), // 4 days overdue, grace is 3 days
        };

        vi.mocked(mockRepo.findSubscriptionsForExpiryCheck).mockResolvedValue([overdueGrace]);
        vi.mocked(mockRepo.updateSubscription).mockResolvedValue({
          ...overdueGrace,
          status: 'expired',
        });

        const result = await service.processSubscriptionExpiries(now, 3);

        expect(result.processedCount).toBe(1);
        expect(result.transitions[0]).toEqual({
          subscriptionId: overdueGrace.id,
          from: 'grace',
          to: 'expired',
        });
        expect(mockEventBus.emit).toHaveBeenCalledWith(
          'subscription.expired',
          expect.objectContaining({
            subscriptionId: overdueGrace.id,
          }),
        );
      });

      it('runSubscriptionExpiryCheck job executes cleanly and delegates to service', async () => {
        const spy = vi.spyOn(service, 'processSubscriptionExpiries').mockResolvedValue({
          processedCount: 0,
          transitions: [],
        });

        const result = await runSubscriptionExpiryCheck({ service, gracePeriodDays: 3 });
        expect(result.processedCount).toBe(0);
        expect(spy).toHaveBeenCalledWith(expect.any(Date), 3);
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
      activeOrganizationId: 'biz_cafe_1',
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
                  organizationId: 'biz_cafe_1',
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
        '/api/v1/subscription',
        requireAuth(authOpts),
        resolveTenantContext(authOpts),
        requireRole('owner'),
        createGetCurrentSubscriptionHandler(mockService),
      );

      // Admin routes
      testApp.post(
        '/api/v1/admin/businesses/:id/subscription',
        requireAuth(authOpts),
        requireSuperadmin,
        createAdminActivateSubscriptionHandler(mockService),
      );

      testApp.get(
        '/api/v1/admin/businesses/:id/subscription',
        requireAuth(authOpts),
        requireSuperadmin,
        createAdminGetBusinessSubscriptionHandler(mockService),
      );

      testApp.post(
        '/api/v1/admin/businesses/:id/subscription/cancel',
        requireAuth(authOpts),
        requireSuperadmin,
        createAdminCancelSubscriptionHandler(mockService),
      );

      testApp.use(errorHandler);
      return testApp;
    };

    beforeEach(() => {
      mockService = {
        getCurrentSubscription: vi.fn().mockResolvedValue({
          ...sampleTrialSub,
          plan: samplePlan,
        }),
        activateOrExtendSubscription: vi.fn().mockResolvedValue({
          ...sampleTrialSub,
          status: 'active',
          paymentMethod: 'instapay',
          plan: samplePlan,
        }),
        cancelSubscription: vi.fn().mockResolvedValue({
          ...sampleTrialSub,
          status: 'cancelled',
          plan: samplePlan,
        }),
      } as unknown as SubscriptionsService;
    });

    it('GET /api/v1/subscription returns 401 for anonymous', async () => {
      app = buildTestApp(null);
      const res = await request(app).get('/api/v1/subscription');
      expect(res.status).toBe(401);
    });

    it('GET /api/v1/subscription returns 403 for non-owner (manager)', async () => {
      app = buildTestApp(managerUser, 'manager');
      const res = await request(app).get('/api/v1/subscription');
      expect(res.status).toBe(403);
    });

    it('GET /api/v1/subscription returns 200 for owner with plan details', async () => {
      app = buildTestApp(ownerUser, 'owner');
      const res = await request(app).get('/api/v1/subscription');
      expect(res.status).toBe(200);
      expect(res.body.data.plan).toBeDefined();
      expect(res.body.data.plan.id).toBe(samplePlan.id);
    });

    it('POST /api/v1/admin/businesses/:id/subscription returns 401 for anonymous', async () => {
      app = buildTestApp(null);
      const res = await request(app)
        .post('/api/v1/admin/businesses/biz_cafe_1/subscription')
        .send({ paymentMethod: 'instapay' });
      expect(res.status).toBe(401);
    });

    it('POST /api/v1/admin/businesses/:id/subscription returns 403 for owner (non-superadmin)', async () => {
      app = buildTestApp(ownerUser, 'owner');
      const res = await request(app)
        .post('/api/v1/admin/businesses/biz_cafe_1/subscription')
        .send({ paymentMethod: 'instapay' });
      expect(res.status).toBe(403);
    });

    it('POST /api/v1/admin/businesses/:id/subscription returns 200 for superadmin on valid payment', async () => {
      app = buildTestApp(superadminUser, 'superadmin');
      const res = await request(app).post('/api/v1/admin/businesses/biz_cafe_1/subscription').send({
        planId: 'plan_starter_123',
        paymentMethod: 'instapay',
        paymentReference: 'IP-998811',
        durationDays: 30,
      });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('active');
      expect(mockService.activateOrExtendSubscription).toHaveBeenCalledWith(
        'biz_cafe_1',
        expect.objectContaining({
          planId: 'plan_starter_123',
          paymentMethod: 'instapay',
        }),
      );
    });

    it('GET /api/v1/admin/businesses/:id/subscription returns 200 for superadmin', async () => {
      app = buildTestApp(superadminUser, 'superadmin');
      const res = await request(app).get('/api/v1/admin/businesses/biz_cafe_1/subscription');
      expect(res.status).toBe(200);
      expect(mockService.getCurrentSubscription).toHaveBeenCalledWith('biz_cafe_1');
    });

    it('POST /api/v1/admin/businesses/:id/subscription/cancel cancels subscription for superadmin', async () => {
      app = buildTestApp(superadminUser, 'superadmin');
      const res = await request(app)
        .post('/api/v1/admin/businesses/biz_cafe_1/subscription/cancel')
        .send({ reason: 'Payment dispute' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('cancelled');
      expect(mockService.cancelSubscription).toHaveBeenCalledWith('biz_cafe_1', 'Payment dispute');
    });
  });
});
