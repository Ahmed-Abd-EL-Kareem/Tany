import { subscriptionPlanLimitChecker } from '@/modules/subscriptions/limits-enforcer.js';

export interface StaffPlanLimitChecker {
  checkStaffLimit(businessId: string): Promise<void>;
}

/**
 * Permissive plan limit checker used as fallback or in isolated test fixtures.
 */
export class PermissiveStaffPlanLimitChecker implements StaffPlanLimitChecker {
  async checkStaffLimit(_businessId: string): Promise<void> {
    return Promise.resolve();
  }
}

export const staffPlanLimitChecker: StaffPlanLimitChecker = subscriptionPlanLimitChecker;
