export interface BranchPlanLimitChecker {
  checkBranchLimit(businessId: string): Promise<void>;
}

export interface StaffPlanLimitChecker {
  checkStaffLimit(businessId: string): Promise<void>;
}

export interface ProgramPlanLimitChecker {
  checkProgramLimit(businessId: string): Promise<void>;
}
