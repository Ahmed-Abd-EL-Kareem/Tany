import type { ProgramPlanLimitChecker } from '@/platform/plan-limits.js';

export type { ProgramPlanLimitChecker };

/**
 * Permissive plan limit checker used as fallback or in isolated test fixtures.
 */
export class PermissiveProgramPlanLimitChecker implements ProgramPlanLimitChecker {
  async checkProgramLimit(_businessId: string): Promise<void> {
    return Promise.resolve();
  }
}

let activeProgramPlanLimitChecker: ProgramPlanLimitChecker =
  new PermissiveProgramPlanLimitChecker();

export function setProgramPlanLimitChecker(checker: ProgramPlanLimitChecker): void {
  activeProgramPlanLimitChecker = checker;
}

export const programPlanLimitChecker: ProgramPlanLimitChecker = {
  checkProgramLimit(businessId: string): Promise<void> {
    return activeProgramPlanLimitChecker.checkProgramLimit(businessId);
  },
};
