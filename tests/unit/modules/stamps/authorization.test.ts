import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StampsService } from '@/modules/stamps/service.js';
import type { StampsRepository } from '@/modules/stamps/repository.js';
import type { BranchesService } from '@/modules/branches/service.js';
import type { StaffService } from '@/modules/staff/service.js';
import type { CardsRepository } from '@/modules/cards/repository.js';
import type { ProgramsService } from '@/modules/programs/service.js';
import type { Redis } from 'ioredis';
import { BadRequestError, ForbiddenError } from '@/platform/errors.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import type { Branch } from '@/db/schema/branches.js';
import type { Card } from '@/db/schema/cards.js';
import type { Program } from '@/db/schema/programs.js';
import type { Transaction } from '@/db/schema/transactions.js';

describe('Stamps Service Authorization & Branch Isolation (TNY-003, TNY-004)', () => {
  const businessId = 'biz_cafe_1';
  const branchId = 'brn_cairo_1';
  const cardId = 'crd_test_1';
  const customerId = 'cst_test_1';
  const programId = 'prg_test_1';

  const mockBranch: Branch = {
    id: branchId,
    businessId,
    name: 'Cairo Branch',
    slug: 'cairo-branch',
    address: 'Downtown',
    phone: null,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockCard: Card = {
    id: cardId,
    businessId,
    programId,
    customerId,
    publicId: 'crd_pub_123',
    cardTokenHash: 'hash_123',
    stamps: 2,
    rewardsAvailable: 1,
    lastVisitAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockProgram: Program = {
    id: programId,
    businessId,
    name: 'Loyalty Program',
    slug: 'loyalty',
    type: 'stamps',
    stampsRequired: 10,
    rewardText: 'Free Coffee',
    status: 'published',
    design: {},
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockTx: Transaction = {
    id: 'tx_123',
    businessId,
    branchId,
    cardId,
    staffId: 'usr_emp_1',
    type: 'stamp',
    qty: 1,
    metadata: null,
    idempotencyKey: 'idem_1',
    createdAt: new Date(),
  };

  const mockBranchesService = {
    findBranchById: vi.fn(),
  };

  const mockStaffService = {
    getStaffByUserId: vi.fn(),
  };

  const mockCardsRepository = {
    findById: vi.fn(),
  };

  const mockProgramsService = {
    getProgramById: vi.fn(),
  };

  const mockRepository = {
    findByIdempotencyKey: vi.fn().mockResolvedValue(null),
    getStaffDailyStampCount: vi.fn().mockResolvedValue(0),
    findTransactionById: vi.fn(),
    executeStampTransaction: vi.fn(),
    executeRedeemTransaction: vi.fn(),
    executeVoidTransaction: vi.fn(),
  };

  const mockRedis = {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
  };

  let service: StampsService;

  beforeEach(() => {
    vi.clearAllMocks();
    mockBranchesService.findBranchById.mockResolvedValue(mockBranch);
    mockCardsRepository.findById.mockResolvedValue(mockCard);
    mockProgramsService.getProgramById.mockResolvedValue(mockProgram);

    service = new StampsService({
      repository: mockRepository as unknown as StampsRepository,
      branchesService: mockBranchesService as unknown as BranchesService,
      staffService: mockStaffService as unknown as StaffService,
      cardsRepository: mockCardsRepository as unknown as CardsRepository,
      programsService: mockProgramsService as unknown as ProgramsService,
      redisClient: mockRedis as unknown as Redis,
    });
  });

  it('rejects employee with empty branchIds list when issuing stamps (TNY-003)', async () => {
    const employeeWithNoBranches: TenantContext = {
      userId: 'usr_emp_1',
      businessId,
      role: 'employee',
      branchIds: [],
    };

    await expect(
      service.issueStamps(employeeWithNoBranches, {
        cardId,
        branchId,
        qty: 1,
        idempotencyKey: 'idem_new_1',
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('rejects employee issuing stamps at unassigned branch (TNY-003)', async () => {
    const employeeWithOtherBranch: TenantContext = {
      userId: 'usr_emp_1',
      businessId,
      role: 'employee',
      branchIds: ['brn_alex_2'],
    };

    await expect(
      service.issueStamps(employeeWithOtherBranch, {
        cardId,
        branchId, // brn_cairo_1
        qty: 1,
        idempotencyKey: 'idem_new_2',
      }),
    ).rejects.toThrow('You are not authorized to issue stamps at this branch');
  });

  it('rejects employee issuing stamps when staff profile is missing (TNY-004)', async () => {
    const employeeTenant: TenantContext = {
      userId: 'usr_emp_1',
      businessId,
      role: 'employee',
      branchIds: [branchId],
    };

    mockStaffService.getStaffByUserId.mockResolvedValue(null);

    await expect(
      service.issueStamps(employeeTenant, {
        cardId,
        branchId,
        qty: 1,
        idempotencyKey: 'idem_new_3',
      }),
    ).rejects.toThrow('Active staff profile required to issue stamps');
  });

  it('rejects employee redeeming reward at unassigned branch (TNY-003)', async () => {
    const employeeWithOtherBranch: TenantContext = {
      userId: 'usr_emp_1',
      businessId,
      role: 'employee',
      branchIds: ['brn_alex_2'],
    };

    await expect(
      service.redeemReward(employeeWithOtherBranch, {
        cardId,
        branchId, // brn_cairo_1
        qty: 1,
        idempotencyKey: 'idem_redeem_1',
      }),
    ).rejects.toThrow('You are not authorized to redeem rewards at this branch');
  });

  it('rejects employee voiding transaction due to insufficient role permissions', async () => {
    const employeeWithBranch: TenantContext = {
      userId: 'usr_emp_1',
      businessId,
      role: 'employee',
      branchIds: [branchId],
    };

    await expect(
      service.voidStampTransaction(employeeWithBranch, 'tx_123', {
        reason: 'Customer cancelled',
        idempotencyKey: 'idem_void_role',
      }),
    ).rejects.toThrow('Only managers and owners can void transactions');
  });

  it('rejects manager voiding transaction at unassigned branch (TNY-003)', async () => {
    const managerWithOtherBranch: TenantContext = {
      userId: 'usr_mgr_1',
      businessId,
      role: 'manager',
      branchIds: ['brn_alex_2'],
    };

    mockRepository.findTransactionById.mockResolvedValue(mockTx); // branchId is brn_cairo_1

    await expect(
      service.voidStampTransaction(managerWithOtherBranch, 'tx_123', {
        reason: 'Customer cancelled',
        idempotencyKey: 'idem_void_1',
      }),
    ).rejects.toThrow('You are not authorized to void transactions at this branch');
  });

  it('allows owner to issue stamps at any active branch without staff profile (TNY-003, TNY-004)', async () => {
    const ownerTenant: TenantContext = {
      userId: 'usr_owner_1',
      businessId,
      role: 'owner',
      branchIds: [],
    };

    mockRepository.executeStampTransaction.mockResolvedValue({
      transaction: mockTx,
      card: mockCard,
      rewardsEarned: 0,
      rewardText: null,
    });

    const result = await service.issueStamps(ownerTenant, {
      cardId,
      branchId,
      qty: 1,
      idempotencyKey: 'idem_owner_1',
    });

    expect(result.transaction.id).toBe('tx_123');
    expect(mockStaffService.getStaffByUserId).not.toHaveBeenCalled();
  });

  describe('Idempotency Replay Authorization & Scoping (TNY-035)', () => {
    it('rejects replaying a stamp idempotency key at an unassigned branch', async () => {
      const employeeWithOtherBranch: TenantContext = {
        userId: 'usr_emp_1',
        businessId,
        role: 'employee',
        branchIds: ['brn_alex_2'],
      };

      mockRepository.findByIdempotencyKey.mockResolvedValue({
        ...mockTx,
        branchId: 'brn_cairo_1',
        type: 'stamp',
      });

      await expect(
        service.issueStamps(employeeWithOtherBranch, {
          cardId,
          branchId: 'brn_cairo_1',
          qty: 1,
          idempotencyKey: 'idem_existing_other_branch',
        }),
      ).rejects.toThrow(ForbiddenError);
    });

    it('rejects replaying a key when transaction type mismatches the operation', async () => {
      const employeeTenant: TenantContext = {
        userId: 'usr_emp_1',
        businessId,
        role: 'employee',
        branchIds: [branchId],
      };

      // Existing transaction was a redeem, but caller is calling issueStamps
      mockRepository.findByIdempotencyKey.mockResolvedValue({
        ...mockTx,
        branchId,
        type: 'redeem',
      });

      await expect(
        service.issueStamps(employeeTenant, {
          cardId,
          branchId,
          qty: 1,
          idempotencyKey: 'idem_cross_type',
        }),
      ).rejects.toThrow(BadRequestError);

      // Existing transaction was a stamp, but caller is calling redeemReward
      mockRepository.findByIdempotencyKey.mockResolvedValue({
        ...mockTx,
        branchId,
        type: 'stamp',
      });

      await expect(
        service.redeemReward(employeeTenant, {
          cardId,
          branchId,
          qty: 1,
          idempotencyKey: 'idem_cross_type_2',
        }),
      ).rejects.toThrow(BadRequestError);
    });

    it('rejects replaying a void transaction from an unauthorized branch (TNY-038)', async () => {
      const managerBranchA: TenantContext = {
        userId: 'usr_mgr_1',
        businessId,
        role: 'manager',
        branchIds: ['brn_branch_a'],
      };

      // Void transaction exists at branch B
      mockRepository.findByIdempotencyKey.mockResolvedValue({
        id: 'tx_void_1',
        businessId,
        branchId: 'brn_branch_b',
        cardId,
        staffId: 'usr_staff_b',
        type: 'void',
        qty: 1,
        metadata: { originalTransactionId: 'tx_stamp_1', reason: 'Customer error' },
        idempotencyKey: 'idem_void_1',
        createdAt: new Date(),
      });

      await expect(
        service.voidStampTransaction(managerBranchA, 'tx_stamp_1', {
          reason: 'Customer error',
          idempotencyKey: 'idem_void_1',
        }),
      ).rejects.toThrow(ForbiddenError);
    });

    it('rejects replaying a stamp transaction through the void endpoint (TNY-038)', async () => {
      const managerTenant: TenantContext = {
        userId: 'usr_mgr_1',
        businessId,
        role: 'manager',
        branchIds: [branchId],
      };

      mockRepository.findByIdempotencyKey.mockResolvedValue({
        ...mockTx,
        type: 'stamp',
      });

      await expect(
        service.voidStampTransaction(managerTenant, 'tx_stamp_1', {
          reason: 'Customer error',
          idempotencyKey: 'idem_stamp_replayed_as_void',
        }),
      ).rejects.toThrow(BadRequestError);
    });

    it('rejects replaying a void key with a different original transaction ID (TNY-038)', async () => {
      const managerTenant: TenantContext = {
        userId: 'usr_mgr_1',
        businessId,
        role: 'manager',
        branchIds: [branchId],
      };

      mockRepository.findByIdempotencyKey.mockResolvedValue({
        id: 'tx_void_1',
        businessId,
        branchId,
        cardId,
        staffId: 'usr_mgr_1',
        type: 'void',
        qty: 1,
        metadata: { originalTransactionId: 'tx_original_different', reason: 'Customer error' },
        idempotencyKey: 'idem_void_diff',
        createdAt: new Date(),
      });

      await expect(
        service.voidStampTransaction(managerTenant, 'tx_original_requested', {
          reason: 'Customer error',
          idempotencyKey: 'idem_void_diff',
        }),
      ).rejects.toThrow(BadRequestError);
    });

    it('enforces branch authorization and transaction checks during cooldown recheck (TNY-038)', async () => {
      const employeeOtherBranch: TenantContext = {
        userId: 'usr_emp_1',
        businessId,
        role: 'employee',
        branchIds: ['brn_alex_2'],
      };

      mockRedis.get.mockResolvedValue('1'); // In cooldown
      // Initial idempotency check returns null
      mockRepository.findByIdempotencyKey
        .mockResolvedValueOnce(null)
        // Cooldown recheck finds transaction at branch cairo (which caller is not authorized for)
        .mockResolvedValueOnce({
          ...mockTx,
          branchId: 'brn_cairo_1',
          type: 'stamp',
        });

      await expect(
        service.issueStamps(employeeOtherBranch, {
          cardId,
          branchId: 'brn_cairo_1',
          qty: 1,
          idempotencyKey: 'idem_cooldown_cross_branch',
        }),
      ).rejects.toThrow(ForbiddenError);
    });
  });
});
