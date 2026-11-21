import { subscriptionPlanLimitChecker } from '@/modules/subscriptions/limits-enforcer.js';

export interface BranchPlanLimitChecker {
  checkBranchLimit(businessId: string): Promise<void>;
}

/**
 * Permissive plan limit checker used as fallback or in isolated test fixtures.
 */
export class PermissiveBranchPlanLimitChecker implements BranchPlanLimitChecker {
  async checkBranchLimit(_businessId: string): Promise<void> {
    return Promise.resolve();
  }
}

export const branchPlanLimitChecker: BranchPlanLimitChecker = subscriptionPlanLimitChecker;
