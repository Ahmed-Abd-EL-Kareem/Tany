export interface BranchPlanLimitChecker {
  checkBranchLimit(businessId: string): Promise<void>;
}

/**
 * Permissive plan limit checker used until Phase 7 (Subscriptions) enforces tier limits.
 */
export class PermissiveBranchPlanLimitChecker implements BranchPlanLimitChecker {
  async checkBranchLimit(_businessId: string): Promise<void> {
    // Permissive in Phase 2
    return Promise.resolve();
  }
}

export const branchPlanLimitChecker: BranchPlanLimitChecker =
  new PermissiveBranchPlanLimitChecker();
