import { describe, it, expect, vi } from 'vitest';
import { StaffService } from '@/modules/staff/service.js';
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
  BadRequestError,
} from '@/platform/errors.js';
import type { StaffRepository } from '@/modules/staff/repository.js';
import type { StaffPlanLimitChecker } from '@/modules/staff/limits.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import type { StaffProfileDto } from '@/modules/staff/schemas.js';
import type { AuditService } from '@/modules/audit/index.js';

describe('StaffService', () => {
  const mockOwnerContext: TenantContext = {
    userId: 'usr_owner_1',
    businessId: 'biz_cafe_1',
    role: 'owner',
    branchIds: ['brn_1', 'brn_2'],
  };

  const mockManagerContext: TenantContext = {
    userId: 'usr_mgr_1',
    businessId: 'biz_cafe_1',
    role: 'manager',
    branchIds: ['brn_1'],
  };

  const mockEmployeeStaff: StaffProfileDto = {
    id: 'stf_emp_1',
    businessId: 'biz_cafe_1',
    userId: 'usr_emp_1',
    name: 'Kareem Barista',
    email: 'kareem@alaseel.eg',
    role: 'employee',
    branchIds: ['brn_1'],
    dailyStampLimit: 100,
    isActive: true,
    createdAt: new Date('2026-11-19T00:00:00.000Z'),
    updatedAt: new Date('2026-11-19T00:00:00.000Z'),
  };

  const mockManagerStaff: StaffProfileDto = {
    id: 'stf_mgr_1',
    businessId: 'biz_cafe_1',
    userId: 'usr_mgr_1',
    name: 'Mona Manager',
    email: 'mona@alaseel.eg',
    role: 'manager',
    branchIds: ['brn_1'],
    dailyStampLimit: 500,
    isActive: true,
    createdAt: new Date('2026-11-19T00:00:00.000Z'),
    updatedAt: new Date('2026-11-19T00:00:00.000Z'),
  };

  const mockAuditService = {
    record: vi.fn().mockResolvedValue({ id: 'aud_staff_1' }),
  } as unknown as AuditService;

  describe('listStaff', () => {
    it('returns paginated staff for owner', async () => {
      const mockRepo = {
        list: vi.fn().mockResolvedValue({
          items: [mockManagerStaff, mockEmployeeStaff],
          total: 2,
        }),
      } as unknown as StaffRepository;

      const mockLimitChecker: StaffPlanLimitChecker = {
        checkStaffLimit: vi.fn().mockResolvedValue(undefined),
      };

      const service = new StaffService({
        repository: mockRepo,
        limitChecker: mockLimitChecker,
        getTenantContext: () => mockOwnerContext,
      });

      const result = await service.listStaff({ page: 1, limit: 20 });

      expect(mockRepo.list).toHaveBeenCalledWith('biz_cafe_1', {
        branchIds: undefined,
        role: undefined,
        isActive: undefined,
        page: 1,
        limit: 20,
      });
      expect(result.data).toHaveLength(2);
      expect(result.meta.total).toBe(2);
    });

    it('filters staff by assigned branchIds when caller is manager', async () => {
      const mockRepo = {
        list: vi.fn().mockResolvedValue({
          items: [mockEmployeeStaff],
          total: 1,
        }),
      } as unknown as StaffRepository;

      const service = new StaffService({
        repository: mockRepo,
        getTenantContext: () => mockManagerContext,
      });

      const result = await service.listStaff({ page: 1, limit: 20 });

      expect(mockRepo.list).toHaveBeenCalledWith('biz_cafe_1', {
        branchIds: ['brn_1'],
        role: undefined,
        isActive: undefined,
        page: 1,
        limit: 20,
      });
      expect(result.data).toHaveLength(1);
    });
  });

  describe('getStaff', () => {
    it('allows owner to get any staff in the business', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockEmployeeStaff),
      } as unknown as StaffRepository;

      const mockLimitChecker: StaffPlanLimitChecker = {
        checkStaffLimit: vi.fn().mockResolvedValue(undefined),
      };

      const service = new StaffService({
        repository: mockRepo,
        limitChecker: mockLimitChecker,
        getTenantContext: () => mockOwnerContext,
      });

      const result = await service.getStaff('stf_emp_1');
      expect(result).toEqual(mockEmployeeStaff);
    });

    it('denies manager access to staff outside assigned branch with ForbiddenError', async () => {
      const outOfScopeStaff: StaffProfileDto = {
        ...mockEmployeeStaff,
        branchIds: ['brn_alex_99'],
      };

      const mockRepo = {
        findById: vi.fn().mockResolvedValue(outOfScopeStaff),
      } as unknown as StaffRepository;

      const service = new StaffService({
        repository: mockRepo,
        getTenantContext: () => mockManagerContext,
      });

      await expect(service.getStaff('stf_emp_1')).rejects.toThrow(ForbiddenError);
    });

    it('throws NotFoundError when staff member is not found', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(null),
      } as unknown as StaffRepository;

      const mockLimitChecker: StaffPlanLimitChecker = {
        checkStaffLimit: vi.fn().mockResolvedValue(undefined),
      };

      const service = new StaffService({
        repository: mockRepo,
        limitChecker: mockLimitChecker,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(service.getStaff('stf_missing')).rejects.toThrow(NotFoundError);
    });
  });

  describe('createStaff', () => {
    it('creates staff member, hashes password, and checks plan limits', async () => {
      const mockRepo = {
        findUserByEmail: vi.fn().mockResolvedValue(null),
        createStaffTransaction: vi.fn().mockResolvedValue(mockEmployeeStaff),
      } as unknown as StaffRepository;

      const mockLimitChecker: StaffPlanLimitChecker = {
        checkStaffLimit: vi.fn().mockResolvedValue(undefined),
      };

      const service = new StaffService({
        repository: mockRepo,
        limitChecker: mockLimitChecker,
        getTenantContext: () => mockOwnerContext,
        idGenerator: () => 'gen_id',
        passwordHasher: vi.fn().mockResolvedValue('hashed_secret'),
        auditService: mockAuditService,
      });

      const result = await service.createStaff({
        name: 'Kareem Barista',
        email: 'kareem@alaseel.eg',
        password: 'Password123!',
        role: 'employee',
        branchIds: ['brn_1'],
        dailyStampLimit: 100,
      });

      expect(mockLimitChecker.checkStaffLimit).toHaveBeenCalledWith('biz_cafe_1');
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'staff.created',
          target: mockEmployeeStaff.id,
        }),
      );
      expect(mockRepo.createStaffTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Kareem Barista',
          email: 'kareem@alaseel.eg',
          hashedPassword: 'hashed_secret',
          role: 'employee',
          branchIds: ['brn_1'],
        }),
      );
      expect(result).toEqual(mockEmployeeStaff);
    });

    it('blocks manager from creating another manager with ForbiddenError', async () => {
      const mockRepo = {} as StaffRepository;

      const service = new StaffService({
        repository: mockRepo,
        getTenantContext: () => mockManagerContext,
      });

      await expect(
        service.createStaff({
          name: 'Another Manager',
          email: 'manager2@alaseel.eg',
          password: 'Password123!',
          role: 'manager',
          branchIds: ['brn_1'],
          dailyStampLimit: 100,
        }),
      ).rejects.toThrow(ForbiddenError);
    });

    it('blocks manager from assigning branch outside their assigned branchIds', async () => {
      const mockRepo = {} as StaffRepository;

      const service = new StaffService({
        repository: mockRepo,
        getTenantContext: () => mockManagerContext,
      });

      await expect(
        service.createStaff({
          name: 'Kareem Barista',
          email: 'kareem@alaseel.eg',
          password: 'Password123!',
          role: 'employee',
          branchIds: ['brn_1', 'brn_unauthorized_2'],
          dailyStampLimit: 100,
        }),
      ).rejects.toThrow(ForbiddenError);
    });

    it('throws ConflictError if user is already a staff member of this business', async () => {
      const mockRepo = {
        findUserByEmail: vi.fn().mockResolvedValue({ id: 'usr_existing' }),
        findByUserId: vi.fn().mockResolvedValue(mockEmployeeStaff),
      } as unknown as StaffRepository;

      const mockLimitChecker: StaffPlanLimitChecker = {
        checkStaffLimit: vi.fn().mockResolvedValue(undefined),
      };

      const service = new StaffService({
        repository: mockRepo,
        limitChecker: mockLimitChecker,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(
        service.createStaff({
          name: 'Kareem',
          email: 'kareem@alaseel.eg',
          password: 'Password123!',
          role: 'employee',
          branchIds: ['brn_1'],
          dailyStampLimit: 100,
        }),
      ).rejects.toThrow(ConflictError);
    });
  });

  describe('updateStaff & deactivateStaff', () => {
    it('updates staff fields and revokes sessions on deactivation', async () => {
      const updatedStaff = { ...mockEmployeeStaff, isActive: false };
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockEmployeeStaff),
        update: vi.fn().mockResolvedValue(updatedStaff),
        revokeSessions: vi.fn().mockResolvedValue(undefined),
      } as unknown as StaffRepository;

      const service = new StaffService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
        auditService: mockAuditService,
      });

      const result = await service.deactivateStaff('stf_emp_1');

      expect(mockRepo.update).toHaveBeenCalledWith('biz_cafe_1', 'stf_emp_1', {
        isActive: false,
      });
      expect(mockRepo.revokeSessions).toHaveBeenCalledWith('usr_emp_1');
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'staff.deactivated',
          target: 'stf_emp_1',
        }),
      );
      expect(result.isActive).toBe(false);
    });

    it('uses tenant-scoped session revocation when deactivating a multi-business user (SEC-01)', async () => {
      const updatedStaff = { ...mockEmployeeStaff, isActive: false };
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockEmployeeStaff),
        countUserMemberships: vi.fn().mockResolvedValue(2),
        findUserRole: vi.fn().mockResolvedValue('user'),
        update: vi.fn().mockResolvedValue(updatedStaff),
        revokeSessions: vi.fn().mockResolvedValue(undefined),
      } as unknown as StaffRepository;

      const service = new StaffService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
        auditService: mockAuditService,
      });

      const result = await service.deactivateStaff('stf_emp_1');

      expect(mockRepo.revokeSessions).toHaveBeenCalledWith('usr_emp_1', 'biz_cafe_1');
      expect(result.isActive).toBe(false);
    });

    it('blocks owner from deactivating themselves with BadRequestError', async () => {
      const ownerStaffProfile: StaffProfileDto = {
        ...mockManagerStaff,
        userId: 'usr_owner_1', // same as mockOwnerContext.userId
      };

      const mockRepo = {
        findById: vi.fn().mockResolvedValue(ownerStaffProfile),
      } as unknown as StaffRepository;

      const mockLimitChecker: StaffPlanLimitChecker = {
        checkStaffLimit: vi.fn().mockResolvedValue(undefined),
      };

      const service = new StaffService({
        repository: mockRepo,
        limitChecker: mockLimitChecker,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(service.deactivateStaff('stf_owner_1')).rejects.toThrow(BadRequestError);
    });

    it('blocks manager from modifying another manager with ForbiddenError', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockManagerStaff),
      } as unknown as StaffRepository;

      const service = new StaffService({
        repository: mockRepo,
        getTenantContext: () => mockManagerContext,
      });

      await expect(service.updateStaff('stf_mgr_1', { name: 'New Name' })).rejects.toThrow(
        ForbiddenError,
      );
    });
  });

  describe('resetPassword', () => {
    it('hashes new password, updates account, and revokes all sessions for single-business staff', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockEmployeeStaff),
        countUserMemberships: vi.fn().mockResolvedValue(1),
        findUserRole: vi.fn().mockResolvedValue('user'),
        updatePassword: vi.fn().mockResolvedValue(undefined),
        revokeSessions: vi.fn().mockResolvedValue(undefined),
      } as unknown as StaffRepository;

      const service = new StaffService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
        passwordHasher: vi.fn().mockResolvedValue('new_hash_123'),
        auditService: mockAuditService,
      });

      const result = await service.resetPassword('stf_emp_1', {
        newPassword: 'NewP@ssword123!',
      });

      expect(mockRepo.updatePassword).toHaveBeenCalledWith('usr_emp_1', 'new_hash_123');
      expect(mockRepo.revokeSessions).toHaveBeenCalledWith('usr_emp_1');
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'staff.password_reset',
          target: 'stf_emp_1',
        }),
      );
      expect(result.success).toBe(true);
    });

    it('blocks resetting password when user belongs to multiple businesses (SEC-01)', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockEmployeeStaff),
        countUserMemberships: vi.fn().mockResolvedValue(2),
        findUserRole: vi.fn().mockResolvedValue('user'),
        updatePassword: vi.fn(),
        revokeSessions: vi.fn(),
      } as unknown as StaffRepository;

      const service = new StaffService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
        auditService: mockAuditService,
      });

      await expect(
        service.resetPassword('stf_emp_1', { newPassword: 'NewP@ssword123!' }),
      ).rejects.toThrow(ForbiddenError);

      expect(mockRepo.updatePassword).not.toHaveBeenCalled();
      expect(mockRepo.revokeSessions).not.toHaveBeenCalled();
    });

    it('blocks resetting password when target user has superadmin role (SEC-01)', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockEmployeeStaff),
        countUserMemberships: vi.fn().mockResolvedValue(1),
        findUserRole: vi.fn().mockResolvedValue('superadmin'),
        updatePassword: vi.fn(),
        revokeSessions: vi.fn(),
      } as unknown as StaffRepository;

      const service = new StaffService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
        auditService: mockAuditService,
      });

      await expect(
        service.resetPassword('stf_emp_1', { newPassword: 'NewP@ssword123!' }),
      ).rejects.toThrow(ForbiddenError);

      expect(mockRepo.updatePassword).not.toHaveBeenCalled();
      expect(mockRepo.revokeSessions).not.toHaveBeenCalled();
    });

    it('blocks manager from resetting password of another manager', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockManagerStaff),
      } as unknown as StaffRepository;

      const service = new StaffService({
        repository: mockRepo,
        getTenantContext: () => mockManagerContext,
      });

      await expect(
        service.resetPassword('stf_mgr_1', { newPassword: 'NewPassword123!' }),
      ).rejects.toThrow(ForbiddenError);
    });
  });
});
