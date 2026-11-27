import { PlanLimitExceededError, FeatureNotIncludedError } from '@/platform/errors.js';
import {
  SubscriptionsRepository,
  subscriptionsRepository as defaultSubsRepo,
} from './repository.js';
import { SubscriptionsService, subscriptionsService as defaultSubsService } from './service.js';
import {
  BranchesRepository,
  branchesRepository as defaultBranchesRepo,
  setBranchPlanLimitChecker,
} from '@/modules/branches/index.js';
import {
  StaffRepository,
  staffRepository as defaultStaffRepo,
  setStaffPlanLimitChecker,
} from '@/modules/staff/index.js';
import {
  ProgramsRepository,
  programsRepository as defaultProgramsRepo,
  setProgramPlanLimitChecker,
} from '@/modules/programs/index.js';
import type {
  BranchPlanLimitChecker,
  StaffPlanLimitChecker,
  ProgramPlanLimitChecker,
} from '@/platform/plan-limits.js';
import {
  MessageLogsRepository,
  messageLogsRepository as defaultMessageLogsRepo,
} from '@/modules/messaging/index.js';
import type { Plan } from '@/db/schema/subscriptions.js';

const DEFAULT_PLAN_MESSAGE_LIMITS: Record<string, number> = {
  trial: 100,
  starter: 500,
  growth: 5000,
  enterprise: -1,
};

export interface MessageQuotaStatus {
  limit: number;
  used: number;
  remaining: number;
}

export interface PlanLimitCheckerDependencies {
  subsRepo?: SubscriptionsRepository;
  subsService?: SubscriptionsService;
  branchesRepo?: BranchesRepository;
  staffRepo?: StaffRepository;
  programsRepo?: ProgramsRepository;
  messageLogsRepo?: MessageLogsRepository;
}

export class SubscriptionPlanLimitChecker
  implements BranchPlanLimitChecker, StaffPlanLimitChecker, ProgramPlanLimitChecker
{
  private subsRepo: SubscriptionsRepository;
  private subsService: SubscriptionsService;
  private branchesRepo: BranchesRepository;
  private staffRepo: StaffRepository;
  private programsRepo: ProgramsRepository;
  private messageLogsRepo: MessageLogsRepository;

  constructor(deps: PlanLimitCheckerDependencies = {}) {
    this.subsRepo = deps.subsRepo ?? defaultSubsRepo;
    this.subsService = deps.subsService ?? defaultSubsService;
    this.branchesRepo = deps.branchesRepo ?? defaultBranchesRepo;
    this.staffRepo = deps.staffRepo ?? defaultStaffRepo;
    this.programsRepo = deps.programsRepo ?? defaultProgramsRepo;
    this.messageLogsRepo = deps.messageLogsRepo ?? defaultMessageLogsRepo;
  }

  async getEffectivePlan(businessId: string): Promise<Plan> {
    const sub = await this.subsRepo.findSubscriptionWithPlanByBusinessId(businessId);
    if (sub?.plan) {
      return sub.plan;
    }

    try {
      const trialSub = await this.subsService.assignDefaultTrialPlan(businessId);
      if (trialSub) {
        const fresh = await this.subsRepo.findSubscriptionWithPlanByBusinessId(businessId);
        if (fresh?.plan) {
          return fresh.plan;
        }
      }
    } catch {
      // Ignore assignment failure in mocked/transient environments
    }

    const defaultPlan = await this.subsRepo.findDefaultTrialPlan();
    if (defaultPlan) {
      return defaultPlan;
    }

    return {
      id: 'fallback-trial',
      name: 'Free Trial',
      slug: 'trial',
      description: 'Default trial fallback',
      priceEgp: 0,
      billingPeriod: 'monthly',
      limits: {
        maxBranches: 5,
        maxStaff: 10,
        maxPrograms: 5,
        features: { export: true, analytics: true, customBranding: true },
      },
      isTrial: true,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }

  async checkBranchLimit(businessId: string): Promise<void> {
    const plan = await this.getEffectivePlan(businessId);
    const limit = plan.limits?.maxBranches ?? 1;
    if (limit === -1) {
      return; // Unlimited branches
    }

    const current = await this.branchesRepo.countActive(businessId);
    if (current >= limit) {
      throw new PlanLimitExceededError(`Plan limit for branches reached (${current}/${limit})`, {
        resource: 'branches',
        limit,
        current,
      });
    }
  }

  async checkStaffLimit(businessId: string): Promise<void> {
    const plan = await this.getEffectivePlan(businessId);
    const limit = plan.limits?.maxStaff ?? 2;
    if (limit === -1) {
      return; // Unlimited staff
    }

    const current = await this.staffRepo.countActive(businessId);
    if (current >= limit) {
      throw new PlanLimitExceededError(`Plan limit for staff reached (${current}/${limit})`, {
        resource: 'staff',
        limit,
        current,
      });
    }
  }

  async checkProgramLimit(businessId: string): Promise<void> {
    const plan = await this.getEffectivePlan(businessId);
    const limit = plan.limits?.maxPrograms ?? 1;
    if (limit === -1) {
      return; // Unlimited programs
    }

    const current = await this.programsRepo.countNonArchived(businessId);
    if (current >= limit) {
      throw new PlanLimitExceededError(`Plan limit for programs reached (${current}/${limit})`, {
        resource: 'programs',
        limit,
        current,
      });
    }
  }

  async checkFeature(businessId: string, feature: string): Promise<void> {
    const plan = await this.getEffectivePlan(businessId);
    const hasFeature = Boolean(plan.limits?.features?.[feature]);
    if (!hasFeature) {
      throw new FeatureNotIncludedError(`Feature '${feature}' is not included in current plan`, {
        feature,
      });
    }
  }

  async getMonthlyMessageQuota(
    businessId: string,
    now: Date = new Date(),
  ): Promise<MessageQuotaStatus> {
    const plan = await this.getEffectivePlan(businessId);
    const limit = plan.limits?.maxMonthlyMessages ?? DEFAULT_PLAN_MESSAGE_LIMITS[plan.slug] ?? 100;
    const used = await this.messageLogsRepo.countMonthlySent(businessId, now);

    if (limit === -1) {
      return { limit: -1, used, remaining: -1 };
    }

    return {
      limit,
      used,
      remaining: Math.max(0, limit - used),
    };
  }

  async checkMessageQuota(
    businessId: string,
    requestedCount = 1,
    now: Date = new Date(),
  ): Promise<MessageQuotaStatus> {
    const quota = await this.getMonthlyMessageQuota(businessId, now);
    if (quota.limit !== -1 && quota.used + requestedCount > quota.limit) {
      throw new PlanLimitExceededError(
        `Monthly message quota exceeded (${quota.used}/${quota.limit})`,
        { resource: 'messages', limit: quota.limit, current: quota.used },
      );
    }
    return quota;
  }
}

export const subscriptionPlanLimitChecker = new SubscriptionPlanLimitChecker();
setBranchPlanLimitChecker(subscriptionPlanLimitChecker);
setStaffPlanLimitChecker(subscriptionPlanLimitChecker);
setProgramPlanLimitChecker(subscriptionPlanLimitChecker);
