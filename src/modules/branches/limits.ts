import type { BranchPlanLimitChecker } from '@/platform/plan-limits.js';

export type { BranchPlanLimitChecker };

/**
 * Permissive plan limit checker used as fallback or in isolated test fixtures.
 */
export class PermissiveBranchPlanLimitChecker implements BranchPlanLimitChecker {
  async checkBranchLimit(_businessId: string): Promise<void> {
    return Promise.resolve();
  }
}

let activeBranchPlanLimitChecker: BranchPlanLimitChecker = new PermissiveBranchPlanLimitChecker();

export function setBranchPlanLimitChecker(checker: BranchPlanLimitChecker): void {
  activeBranchPlanLimitChecker = checker;
}

export const branchPlanLimitChecker: BranchPlanLimitChecker = {
  checkBranchLimit(businessId: string): Promise<void> {
    return activeBranchPlanLimitChecker.checkBranchLimit(businessId);
  },
};
