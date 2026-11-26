import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import { SubscriptionPlanLimitChecker, requireFeature } from '@/modules/subscriptions/index.js';
import { runWithTenantContext, type TenantContext } from '@/platform/tenant-context.js';
import {
  ForbiddenError,
  PlanLimitExceededError,
  FeatureNotIncludedError,
} from '@/platform/errors.js';
import type { Plan } from '@/db/schema/subscriptions.js';
import type { SubscriptionsRepository } from '@/modules/subscriptions/repository.js';
import type { SubscriptionsService } from '@/modules/subscriptions/service.js';
import type { BranchesRepository } from '@/modules/branches/repository.js';
import type { StaffRepository } from '@/modules/staff/repository.js';
import type { ProgramsRepository } from '@/modules/programs/repository.js';

describe('Subscriptions Plan Limits & Feature Gating (Step 7.3)', () => {
  const businessId = 'bus_test_123';

  const createMockPlan = (overrides: Partial<Plan> = {}): Plan => ({
    id: 'plan_starter',
    name: 'Starter',
    slug: 'starter',
    description: 'Starter plan',
    priceEgp: 499,
    billingPeriod: 'monthly',
    limits: {
      maxBranches: 1,
      maxStaff: 2,
      maxPrograms: 1,
      features: {
        analytics: true,
        export: false,
      },
    },
    isTrial: false,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });

  let mockSubsRepo: {
    findSubscriptionWithPlanByBusinessId: ReturnType<typeof vi.fn>;
    findDefaultTrialPlan: ReturnType<typeof vi.fn>;
  };
  let mockSubsService: {
    assignDefaultTrialPlan: ReturnType<typeof vi.fn>;
  };
  let mockBranchesRepo: {
    countActive: ReturnType<typeof vi.fn>;
  };
  let mockStaffRepo: {
    countActive: ReturnType<typeof vi.fn>;
  };
  let mockProgramsRepo: {
    countNonArchived: ReturnType<typeof vi.fn>;
  };

  let checker: SubscriptionPlanLimitChecker;

  beforeEach(() => {
    mockSubsRepo = {
      findSubscriptionWithPlanByBusinessId: vi.fn(),
      findDefaultTrialPlan: vi.fn(),
    };
    mockSubsService = {
      assignDefaultTrialPlan: vi.fn(),
    };
    mockBranchesRepo = {
      countActive: vi.fn(),
    };
    mockStaffRepo = {
      countActive: vi.fn(),
    };
    mockProgramsRepo = {
      countNonArchived: vi.fn(),
    };

    checker = new SubscriptionPlanLimitChecker({
      subsRepo: mockSubsRepo as unknown as SubscriptionsRepository,
      subsService: mockSubsService as unknown as SubscriptionsService,
      branchesRepo: mockBranchesRepo as unknown as BranchesRepository,
      staffRepo: mockStaffRepo as unknown as StaffRepository,
      programsRepo: mockProgramsRepo as unknown as ProgramsRepository,
    });
  });

  describe('Branches Limit Enforcement', () => {
    it('permits branch creation when active branches count is below plan limit', async () => {
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValue({
        plan: createMockPlan({
          limits: { maxBranches: 3, maxStaff: 5, maxPrograms: 2, features: {} },
        }),
      });
      mockBranchesRepo.countActive.mockResolvedValue(2);

      await expect(checker.checkBranchLimit(businessId)).resolves.toBeUndefined();
      expect(mockBranchesRepo.countActive).toHaveBeenCalledWith(businessId);
    });

    it('rejects branch creation with 403 PLAN_LIMIT_EXCEEDED when limit is reached', async () => {
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValue({
        plan: createMockPlan({
          limits: { maxBranches: 1, maxStaff: 5, maxPrograms: 2, features: {} },
        }),
      });
      mockBranchesRepo.countActive.mockResolvedValue(1);

      try {
        await checker.checkBranchLimit(businessId);
        expect.unreachable('Should have thrown PlanLimitExceededError');
      } catch (err) {
        expect(err).toBeInstanceOf(PlanLimitExceededError);
        const limitErr = err as PlanLimitExceededError;
        expect(limitErr.statusCode).toBe(403);
        expect(limitErr.code).toBe('PLAN_LIMIT_EXCEEDED');
        expect(limitErr.details).toEqual({
          resource: 'branches',
          limit: 1,
          current: 1,
        });
      }
    });

    it('always permits branch creation when plan has unlimited branches (-1)', async () => {
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValue({
        plan: createMockPlan({
          limits: { maxBranches: -1, maxStaff: 5, maxPrograms: 2, features: {} },
        }),
      });
      mockBranchesRepo.countActive.mockResolvedValue(50);

      await expect(checker.checkBranchLimit(businessId)).resolves.toBeUndefined();
      expect(mockBranchesRepo.countActive).not.toHaveBeenCalled();
    });
  });

  describe('Staff Limit Enforcement', () => {
    it('permits staff creation when active staff count is below limit', async () => {
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValue({
        plan: createMockPlan({
          limits: { maxBranches: 1, maxStaff: 3, maxPrograms: 1, features: {} },
        }),
      });
      mockStaffRepo.countActive.mockResolvedValue(2);

      await expect(checker.checkStaffLimit(businessId)).resolves.toBeUndefined();
      expect(mockStaffRepo.countActive).toHaveBeenCalledWith(businessId);
    });

    it('rejects staff creation with 403 PLAN_LIMIT_EXCEEDED when limit is reached', async () => {
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValue({
        plan: createMockPlan({
          limits: { maxBranches: 1, maxStaff: 2, maxPrograms: 1, features: {} },
        }),
      });
      mockStaffRepo.countActive.mockResolvedValue(2);

      try {
        await checker.checkStaffLimit(businessId);
        expect.unreachable('Should have thrown PlanLimitExceededError');
      } catch (err) {
        expect(err).toBeInstanceOf(PlanLimitExceededError);
        const limitErr = err as PlanLimitExceededError;
        expect(limitErr.statusCode).toBe(403);
        expect(limitErr.code).toBe('PLAN_LIMIT_EXCEEDED');
        expect(limitErr.details).toEqual({
          resource: 'staff',
          limit: 2,
          current: 2,
        });
      }
    });

    it('always permits staff creation when plan has unlimited staff (-1)', async () => {
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValue({
        plan: createMockPlan({
          limits: { maxBranches: 1, maxStaff: -1, maxPrograms: 1, features: {} },
        }),
      });
      mockStaffRepo.countActive.mockResolvedValue(100);

      await expect(checker.checkStaffLimit(businessId)).resolves.toBeUndefined();
      expect(mockStaffRepo.countActive).not.toHaveBeenCalled();
    });
  });

  describe('Programs Limit Enforcement', () => {
    it('permits program creation when non-archived programs count is below limit', async () => {
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValue({
        plan: createMockPlan({
          limits: { maxBranches: 1, maxStaff: 2, maxPrograms: 2, features: {} },
        }),
      });
      mockProgramsRepo.countNonArchived.mockResolvedValue(1);

      await expect(checker.checkProgramLimit(businessId)).resolves.toBeUndefined();
      expect(mockProgramsRepo.countNonArchived).toHaveBeenCalledWith(businessId);
    });

    it('rejects program creation with 403 PLAN_LIMIT_EXCEEDED when limit is reached', async () => {
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValue({
        plan: createMockPlan({
          limits: { maxBranches: 1, maxStaff: 2, maxPrograms: 1, features: {} },
        }),
      });
      mockProgramsRepo.countNonArchived.mockResolvedValue(1);

      try {
        await checker.checkProgramLimit(businessId);
        expect.unreachable('Should have thrown PlanLimitExceededError');
      } catch (err) {
        expect(err).toBeInstanceOf(PlanLimitExceededError);
        const limitErr = err as PlanLimitExceededError;
        expect(limitErr.statusCode).toBe(403);
        expect(limitErr.code).toBe('PLAN_LIMIT_EXCEEDED');
        expect(limitErr.details).toEqual({
          resource: 'programs',
          limit: 1,
          current: 1,
        });
      }
    });

    it('always permits program creation when plan has unlimited programs (-1)', async () => {
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValue({
        plan: createMockPlan({
          limits: { maxBranches: 1, maxStaff: 2, maxPrograms: -1, features: {} },
        }),
      });
      mockProgramsRepo.countNonArchived.mockResolvedValue(20);

      await expect(checker.checkProgramLimit(businessId)).resolves.toBeUndefined();
      expect(mockProgramsRepo.countNonArchived).not.toHaveBeenCalled();
    });
  });

  describe('Immediate Unblocking on Plan Upgrade', () => {
    it('blocks when count matches Starter plan (1 branch) then immediately allows when upgraded to Growth (5 branches)', async () => {
      const starterPlan = createMockPlan({
        limits: { maxBranches: 1, maxStaff: 2, maxPrograms: 1, features: {} },
      });
      const growthPlan = createMockPlan({
        limits: { maxBranches: 5, maxStaff: 10, maxPrograms: 5, features: {} },
      });

      mockBranchesRepo.countActive.mockResolvedValue(1);

      // 1. On starter plan, count = 1 -> blocked
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValueOnce({
        plan: starterPlan,
      });
      await expect(checker.checkBranchLimit(businessId)).rejects.toThrow(PlanLimitExceededError);

      // 2. Upgraded to growth plan, count = 1 -> allowed
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValueOnce({ plan: growthPlan });
      await expect(checker.checkBranchLimit(businessId)).resolves.toBeUndefined();
    });
  });

  describe('Feature Flag Gating', () => {
    it('allows access when feature is enabled in plan', async () => {
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValue({
        plan: createMockPlan({
          limits: { maxBranches: 1, maxStaff: 2, maxPrograms: 1, features: { export: true } },
        }),
      });

      await expect(checker.checkFeature(businessId, 'export')).resolves.toBeUndefined();
    });

    it('rejects with 403 FEATURE_NOT_INCLUDED when feature is disabled or missing', async () => {
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValue({
        plan: createMockPlan({
          limits: { maxBranches: 1, maxStaff: 2, maxPrograms: 1, features: { export: false } },
        }),
      });

      try {
        await checker.checkFeature(businessId, 'export');
        expect.unreachable('Should have thrown FeatureNotIncludedError');
      } catch (err) {
        expect(err).toBeInstanceOf(FeatureNotIncludedError);
        const featErr = err as FeatureNotIncludedError;
        expect(featErr.statusCode).toBe(403);
        expect(featErr.code).toBe('FEATURE_NOT_INCLUDED');
        expect(featErr.details).toEqual({ feature: 'export' });
      }
    });
  });

  describe('Fallback Plan Resolution', () => {
    it('auto-provisions trial plan if subscription is missing', async () => {
      const trialPlan = createMockPlan({ isTrial: true, slug: 'trial' });
      mockSubsRepo.findSubscriptionWithPlanByBusinessId
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ plan: trialPlan });
      mockSubsService.assignDefaultTrialPlan.mockResolvedValue({ id: 'sub_trial' });

      const plan = await checker.getEffectivePlan(businessId);
      expect(plan.slug).toBe('trial');
      expect(mockSubsService.assignDefaultTrialPlan).toHaveBeenCalledWith(businessId);
    });

    it('falls back to default trial plan if auto-provision fails', async () => {
      const defaultPlan = createMockPlan({ slug: 'trial-default' });
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValue(null);
      mockSubsService.assignDefaultTrialPlan.mockRejectedValue(new Error('DB err'));
      mockSubsRepo.findDefaultTrialPlan.mockResolvedValue(defaultPlan);

      const plan = await checker.getEffectivePlan(businessId);
      expect(plan.slug).toBe('trial-default');
    });

    it('returns built-in fallback trial plan if database is unseeded', async () => {
      mockSubsRepo.findSubscriptionWithPlanByBusinessId.mockResolvedValue(null);
      mockSubsService.assignDefaultTrialPlan.mockRejectedValue(new Error('DB err'));
      mockSubsRepo.findDefaultTrialPlan.mockResolvedValue(null);

      const plan = await checker.getEffectivePlan(businessId);
      expect(plan.id).toBe('fallback-trial');
      expect(plan.limits.maxBranches).toBe(5);
      expect(plan.limits.features.export).toBe(true);
    });
  });

  describe('requireFeature Express Middleware', () => {
    it('calls next() when feature is allowed for active tenant', async () => {
      checker.checkFeature = vi.fn().mockResolvedValue(undefined);
      const middleware = requireFeature('export', checker);

      const tenantContext: TenantContext = {
        userId: 'user_1',
        businessId: 'bus_1',
        role: 'owner',
        branchIds: [],
      };

      const req = {} as Request;
      const res = {} as Response;
      const next: NextFunction = vi.fn();

      await runWithTenantContext(tenantContext, async () => {
        await middleware(req, res, next);
      });

      expect(checker.checkFeature).toHaveBeenCalledWith('bus_1', 'export');
      expect(next).toHaveBeenCalledWith();
    });

    it('passes FeatureNotIncludedError to next() when feature is missing', async () => {
      const expectedError = new FeatureNotIncludedError('Feature not included', {
        feature: 'export',
      });
      checker.checkFeature = vi.fn().mockRejectedValue(expectedError);
      const middleware = requireFeature('export', checker);

      const tenantContext: TenantContext = {
        userId: 'user_1',
        businessId: 'bus_1',
        role: 'owner',
        branchIds: [],
      };

      const req = {} as Request;
      const res = {} as Response;
      const next: NextFunction = vi.fn();

      await runWithTenantContext(tenantContext, async () => {
        await middleware(req, res, next);
      });

      expect(checker.checkFeature).toHaveBeenCalledWith('bus_1', 'export');
      expect(next).toHaveBeenCalledWith(expectedError);
    });

    it('passes ForbiddenError when tenant context is missing', async () => {
      const middleware = requireFeature('export', checker);
      const req = {} as Request;
      const res = {} as Response;
      const next: NextFunction = vi.fn();

      await middleware(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.any(ForbiddenError));
    });

    it('bypasses feature check for platform-level superadmin requests', async () => {
      checker.checkFeature = vi.fn();
      const middleware = requireFeature('export', checker);

      const tenantContext: TenantContext = {
        userId: 'admin_1',
        businessId: 'platform',
        role: 'superadmin',
        branchIds: [],
      };

      const req = {} as Request;
      const res = {} as Response;
      const next: NextFunction = vi.fn();

      await runWithTenantContext(tenantContext, async () => {
        await middleware(req, res, next);
      });

      expect(checker.checkFeature).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith();
    });
  });
});
