import { hashPassword } from 'better-auth/crypto';
import { requireTenantContext, type TenantContext } from '@/platform/tenant-context.js';
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
  BadRequestError,
} from '@/platform/errors.js';
import { generateUuid } from '@/platform/ids.js';
import { buildPaginationMeta, type PaginationMeta } from '@/platform/pagination.js';
import { auditService as defaultAuditService, type AuditService } from '@/modules/audit/index.js';
import { staffRepository, type StaffRepository } from './repository.js';
import { staffPlanLimitChecker, type StaffPlanLimitChecker } from './limits.js';
import type {
  CreateStaffInput,
  UpdateStaffInput,
  ResetStaffPasswordInput,
  ListStaffQuery,
  StaffProfileDto,
} from './schemas.js';

export interface StaffServiceDependencies {
  repository?: StaffRepository;
  limitChecker?: StaffPlanLimitChecker;
  getTenantContext?: () => TenantContext;
  idGenerator?: () => string;
  passwordHasher?: (password: string) => Promise<string>;
  auditService?: AuditService;
}

export class StaffService {
  private repository: StaffRepository;
  private limitChecker: StaffPlanLimitChecker;
  private getTenantContext: () => TenantContext;
  private idGenerator: () => string;
  private passwordHasher: (password: string) => Promise<string>;
  private auditService: AuditService;

  constructor(deps: StaffServiceDependencies = {}) {
    this.repository = deps.repository ?? staffRepository;
    this.limitChecker = deps.limitChecker ?? staffPlanLimitChecker;
    this.getTenantContext = deps.getTenantContext ?? requireTenantContext;
    this.idGenerator = deps.idGenerator ?? generateUuid;
    this.passwordHasher = deps.passwordHasher ?? hashPassword;
    this.auditService = deps.auditService ?? defaultAuditService;
  }

  private assertManagerScope(
    context: TenantContext,
    targetBranchIds: string[],
    targetRole?: string,
  ): void {
    if (context.role !== 'manager') {
      return;
    }

    if (targetRole && targetRole !== 'employee') {
      throw new ForbiddenError('Managers can only manage employees');
    }

    const hasCommonBranch = targetBranchIds.some((bId) => context.branchIds.includes(bId));
    if (!hasCommonBranch) {
      throw new ForbiddenError('Access denied: staff member is outside your assigned branch scope');
    }
  }

  private async isSharedOrPrivilegedUser(userId: string): Promise<boolean> {
    const [membershipCount, userRole] = await Promise.all([
      typeof this.repository.countUserMemberships === 'function'
        ? this.repository.countUserMemberships(userId)
        : Promise.resolve(1),
      typeof this.repository.findUserRole === 'function'
        ? this.repository.findUserRole(userId)
        : Promise.resolve('user'),
    ]);

    return userRole === 'superadmin' || membershipCount > 1;
  }

  async listStaff(
    query: ListStaffQuery,
  ): Promise<{ data: StaffProfileDto[]; meta: PaginationMeta }> {
    const context = this.getTenantContext();

    let branchIds: string[] | undefined;
    if (context.role === 'manager') {
      branchIds = context.branchIds;
      if (branchIds.length === 0) {
        return {
          data: [],
          meta: buildPaginationMeta(0, { page: query.page, limit: query.limit }),
        };
      }
    } else if (query.branchId) {
      branchIds = [query.branchId];
    }

    const { items, total } = await this.repository.list(context.businessId, {
      branchIds,
      role: query.role,
      isActive: query.isActive,
      page: query.page,
      limit: query.limit,
    });

    const meta = buildPaginationMeta(total, {
      page: query.page,
      limit: query.limit,
    });

    return { data: items, meta };
  }

  async getStaff(staffId: string): Promise<StaffProfileDto> {
    const context = this.getTenantContext();

    const staff = await this.repository.findById(context.businessId, staffId);
    if (!staff) {
      throw new NotFoundError('Staff member not found');
    }

    this.assertManagerScope(context, staff.branchIds, staff.role);

    return staff;
  }

  async getStaffByUserId(businessId: string, userId: string): Promise<StaffProfileDto | null> {
    return this.repository.findByUserId(businessId, userId);
  }

  async createStaff(input: CreateStaffInput): Promise<StaffProfileDto> {
    const context = this.getTenantContext();

    // 1. Role hierarchy rules
    if (context.role === 'manager') {
      if (input.role !== 'employee') {
        throw new ForbiddenError('Managers can only create employees');
      }
      const allBranchesInScope = input.branchIds.every((bId) => context.branchIds.includes(bId));
      if (!allBranchesInScope) {
        throw new ForbiddenError('Cannot assign branches outside your assigned scope');
      }
    }

    // 2. Check plan limits hook
    await this.limitChecker.checkStaffLimit(context.businessId);

    // 3. User collision check
    const existingUser = await this.repository.findUserByEmail(input.email);
    if (existingUser) {
      const existingProfile = await this.repository.findByUserId(
        context.businessId,
        existingUser.id,
      );
      if (existingProfile) {
        throw new ConflictError('User is already a staff member in this business');
      }
    }

    const userId = existingUser ? existingUser.id : this.idGenerator();
    const staffId = this.idGenerator();
    const memberId = this.idGenerator();
    const accountId = existingUser ? undefined : this.idGenerator();
    const hashedPassword = existingUser ? undefined : await this.passwordHasher(input.password);

    const created = await this.repository.createStaffTransaction({
      userId,
      staffId,
      memberId,
      accountId,
      businessId: context.businessId,
      name: input.name,
      email: input.email,
      hashedPassword,
      role: input.role,
      branchIds: input.branchIds,
      dailyStampLimit: input.dailyStampLimit,
      existingUser: Boolean(existingUser),
    });

    await this.auditService.record({
      action: 'staff.created',
      target: created.id,
      metadata: {
        userId: created.userId,
        role: created.role,
        branchIds: created.branchIds,
        dailyStampLimit: created.dailyStampLimit,
      },
    });

    return created;
  }

  async updateStaff(staffId: string, input: UpdateStaffInput): Promise<StaffProfileDto> {
    const context = this.getTenantContext();

    const current = await this.repository.findById(context.businessId, staffId);
    if (!current) {
      throw new NotFoundError('Staff member not found');
    }

    // Role hierarchy & scope enforcement
    this.assertManagerScope(context, current.branchIds, current.role);

    if (context.role === 'manager') {
      if (input.role && input.role !== 'employee') {
        throw new ForbiddenError('Managers cannot change staff role to manager');
      }
      if (input.branchIds) {
        const allBranchesInScope = input.branchIds.every((bId) => context.branchIds.includes(bId));
        if (!allBranchesInScope) {
          throw new ForbiddenError('Cannot assign branches outside your assigned scope');
        }
      }
    }

    // Prevent owner from deactivating themselves
    if (input.isActive === false && current.userId === context.userId) {
      throw new BadRequestError('Cannot deactivate the business owner');
    }

    const updated = await this.repository.update(context.businessId, staffId, {
      name: input.name,
      role: input.role,
      branchIds: input.branchIds,
      dailyStampLimit: input.dailyStampLimit,
      isActive: input.isActive,
    });

    if (!updated) {
      throw new NotFoundError('Staff member not found');
    }

    if (input.isActive === false) {
      const sharedOrPrivileged = await this.isSharedOrPrivilegedUser(current.userId);
      if (sharedOrPrivileged) {
        await this.repository.revokeSessions(current.userId, context.businessId);
      } else {
        await this.repository.revokeSessions(current.userId);
      }
      await this.auditService.record({
        action: 'staff.deactivated',
        target: staffId,
        metadata: { userId: current.userId },
      });
    } else {
      await this.auditService.record({
        action: 'staff.updated',
        target: staffId,
        metadata: {
          role: input.role,
          branchIds: input.branchIds,
          dailyStampLimit: input.dailyStampLimit,
          name: input.name,
        },
      });
    }

    return updated;
  }

  async deactivateStaff(staffId: string): Promise<StaffProfileDto> {
    return this.updateStaff(staffId, { isActive: false });
  }

  async resetPassword(
    staffId: string,
    input: ResetStaffPasswordInput,
  ): Promise<{ success: boolean; message: string }> {
    const context = this.getTenantContext();

    const current = await this.repository.findById(context.businessId, staffId);
    if (!current) {
      throw new NotFoundError('Staff member not found');
    }

    this.assertManagerScope(context, current.branchIds, current.role);

    // SEC-01: Prevent tenant-level manager/owner from taking over a globally shared account
    if (await this.isSharedOrPrivilegedUser(current.userId)) {
      throw new ForbiddenError(
        'Cannot reset password for a user with access to multiple businesses or platform privileges; the user must use self-service password recovery',
      );
    }

    const hashedPassword = await this.passwordHasher(input.newPassword);
    await this.repository.updatePassword(current.userId, hashedPassword);
    await this.repository.revokeSessions(current.userId);

    await this.auditService.record({
      action: 'staff.password_reset',
      target: staffId,
      metadata: { userId: current.userId },
    });

    return {
      success: true,
      message: 'Password reset successfully',
    };
  }
}

export const staffService = new StaffService();
