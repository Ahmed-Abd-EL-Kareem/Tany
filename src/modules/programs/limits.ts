export interface ProgramPlanLimitChecker {
  checkProgramLimit(businessId: string): Promise<void>;
}

/**
 * Permissive plan limit checker used until Phase 7 (Subscriptions) enforces tier limits.
 */
export class PermissiveProgramPlanLimitChecker implements ProgramPlanLimitChecker {
  async checkProgramLimit(_businessId: string): Promise<void> {
    // Permissive in Phase 3
    return Promise.resolve();
  }
}

export const programPlanLimitChecker: ProgramPlanLimitChecker =
  new PermissiveProgramPlanLimitChecker();
