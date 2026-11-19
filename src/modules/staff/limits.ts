export interface StaffPlanLimitChecker {
  checkStaffLimit(businessId: string): Promise<void>;
}

/**
 * Permissive plan limit checker used until Phase 7 (Subscriptions) enforces tier limits.
 */
export class PermissiveStaffPlanLimitChecker implements StaffPlanLimitChecker {
  async checkStaffLimit(_businessId: string): Promise<void> {
    // Permissive in Phase 2
    return Promise.resolve();
  }
}

export const staffPlanLimitChecker: StaffPlanLimitChecker = new PermissiveStaffPlanLimitChecker();
