import type { StaffPlanLimitChecker } from '@/platform/plan-limits.js';

export type { StaffPlanLimitChecker };

/**
 * Permissive plan limit checker used as fallback or in isolated test fixtures.
 */
export class PermissiveStaffPlanLimitChecker implements StaffPlanLimitChecker {
  async checkStaffLimit(_businessId: string): Promise<void> {
    return Promise.resolve();
  }
}

let activeStaffPlanLimitChecker: StaffPlanLimitChecker = new PermissiveStaffPlanLimitChecker();

export function setStaffPlanLimitChecker(checker: StaffPlanLimitChecker): void {
  activeStaffPlanLimitChecker = checker;
}

export const staffPlanLimitChecker: StaffPlanLimitChecker = {
  checkStaffLimit(businessId: string): Promise<void> {
    return activeStaffPlanLimitChecker.checkStaffLimit(businessId);
  },
};
