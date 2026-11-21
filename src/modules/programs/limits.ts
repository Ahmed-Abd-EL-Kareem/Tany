import { subscriptionPlanLimitChecker } from '@/modules/subscriptions/limits-enforcer.js';

export interface ProgramPlanLimitChecker {
  checkProgramLimit(businessId: string): Promise<void>;
}

/**
 * Permissive plan limit checker used as fallback or in isolated test fixtures.
 */
export class PermissiveProgramPlanLimitChecker implements ProgramPlanLimitChecker {
  async checkProgramLimit(_businessId: string): Promise<void> {
    return Promise.resolve();
  }
}

export const programPlanLimitChecker: ProgramPlanLimitChecker = subscriptionPlanLimitChecker;
