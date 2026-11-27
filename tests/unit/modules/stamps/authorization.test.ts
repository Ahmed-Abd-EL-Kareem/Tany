import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StampsService } from '@/modules/stamps/service.js';
import { ForbiddenError } from '@/platform/errors.js';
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
      repository: mockRepository as any,
      branchesService: mockBranchesService as any,
      staffService: mockStaffService as any,
      cardsRepository: mockCardsRepository as any,
      programsService: mockProgramsService as any,
      redisClient: mockRedis as any,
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
});
