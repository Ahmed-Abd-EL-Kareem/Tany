import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StampsService } from '@/modules/stamps/service.js';
import { NotFoundError, ForbiddenError, BadRequestError } from '@/platform/errors.js';
import { TypedEventBus } from '@/platform/events.js';
import type { StampsRepository } from '@/modules/stamps/repository.js';
import type { CardsRepository } from '@/modules/cards/index.js';
import type { BranchesService } from '@/modules/branches/index.js';
import type { ProgramsService } from '@/modules/programs/index.js';
import type { StaffService } from '@/modules/staff/index.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import type { Card } from '@/db/schema/cards.js';
import type { Transaction } from '@/db/schema/transactions.js';
import type { Branch } from '@/db/schema/branches.js';
import type { Redis } from 'ioredis';

describe('Void Service (Step 4.5)', () => {
  const businessId = 'biz_cafe_1';
  const branchId = 'brn_main_1';
  const cardId = 'crd_card_1';
  const staffId = 'usr_manager_1';
  const originalStaffId = 'usr_employee_1';
  const originalTxId = 'tx_orig_stamp_1';
  const voidTxId = 'tx_void_1';
  const idempotencyKey = 'idem_void_12345678';
  const reason = 'Customer was double stamped at checkout';

  const managerTenant: TenantContext = {
    userId: staffId,
    businessId,
    role: 'manager',
    branchIds: [branchId],
  };

  const ownerTenant: TenantContext = {
    userId: 'usr_owner_1',
    businessId,
    role: 'owner',
    branchIds: [],
  };

  const employeeTenant: TenantContext = {
    userId: 'usr_employee_2',
    businessId,
    role: 'employee',
    branchIds: [branchId],
  };

  const mockCard: Card = {
    id: cardId,
    businessId,
    programId: 'prg_coffee_1',
    customerId: 'cst_1',
    publicId: 'crd_pub_123456',
    cardTokenHash: 'hash_123',
    stamps: 5,
    rewardsAvailable: 1,
    lastVisitAt: new Date('2026-11-19T10:00:00Z'),
    createdAt: new Date('2026-11-19T00:00:00Z'),
    updatedAt: new Date('2026-11-19T10:00:00Z'),
  };

  const mockOriginalTx: Transaction = {
    id: originalTxId,
    businessId,
    branchId,
    cardId,
    staffId: originalStaffId,
    type: 'stamp',
    qty: 2,
    idempotencyKey: 'idem_orig_12345678',
    metadata: {
      previousStamps: 3,
      previousRewardsAvailable: 1,
      stampsAdded: 2,
      rewardsEarned: 0,
      newStampsTotal: 5,
      newRewardsAvailable: 1,
    },
    createdAt: new Date('2026-11-19T10:00:00Z'),
  };

  const mockBranch: Branch = {
    id: branchId,
    businessId,
    name: 'Main Branch',
    slug: 'main-branch',
    address: 'Cairo',
    phone: null,
    isActive: true,
    createdAt: new Date('2026-11-19T00:00:00Z'),
    updatedAt: new Date('2026-11-19T00:00:00Z'),
  };

  let mockStampsRepo: StampsRepository;
  let mockCardsRepo: CardsRepository;
  let mockBranchesService: BranchesService;
  let mockProgramsService: ProgramsService;
  let mockStaffService: StaffService;
  let mockRedis: Redis;
  let eventBus: TypedEventBus;
  let service: StampsService;

  beforeEach(() => {
    mockStampsRepo = {
      findByIdempotencyKey: vi.fn().mockResolvedValue(null),
      findById: vi.fn().mockResolvedValue(mockOriginalTx),
      findTransactionById: vi.fn().mockResolvedValue(mockOriginalTx),
      getStaffDailyStampCount: vi.fn().mockResolvedValue(0),
      executeStampTransaction: vi.fn(),
      executeRedeemTransaction: vi.fn(),
      executeVoidTransaction: vi.fn().mockResolvedValue({
        voidTransaction: {
          id: voidTxId,
          businessId,
          branchId,
          cardId,
          staffId,
          type: 'void',
          qty: -2,
          idempotencyKey,
          metadata: {
            originalTransactionId: originalTxId,
            reason,
          },
          createdAt: new Date('2026-11-19T11:00:00Z'),
        },
        originalTransaction: mockOriginalTx,
        card: {
          ...mockCard,
          stamps: 3,
        },
        reversedStamps: 2,
        reversedRewards: 0,
      }),
    } as unknown as StampsRepository;

    mockCardsRepo = {
      findById: vi.fn().mockResolvedValue(mockCard),
      findByPublicId: vi.fn(),
      findByTokenHash: vi.fn(),
      findByCustomerIdAndProgramId: vi.fn(),
      create: vi.fn(),
      updateStamps: vi.fn(),
    } as unknown as CardsRepository;

    mockBranchesService = {
      findBranchById: vi.fn().mockResolvedValue(mockBranch),
    } as unknown as BranchesService;

    mockProgramsService = {} as unknown as ProgramsService;
    mockStaffService = {} as unknown as StaffService;
    mockRedis = {} as unknown as Redis;

    eventBus = new TypedEventBus();
    vi.spyOn(eventBus, 'emit');

    service = new StampsService({
      repository: mockStampsRepo,
      cardsRepository: mockCardsRepo,
      branchesService: mockBranchesService,
      programsService: mockProgramsService,
      staffService: mockStaffService,
      redisClient: mockRedis,
      eventBus,
      idGenerator: () => voidTxId,
    });
  });

  it('rejects void request from employee with 403 Forbidden', async () => {
    await expect(
      service.voidStampTransaction(employeeTenant, originalTxId, {
        reason,
        idempotencyKey,
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('replays previously processed void transaction without duplicate execution', async () => {
    const existingVoidTx: Transaction = {
      id: voidTxId,
      businessId,
      branchId,
      cardId,
      staffId,
      type: 'void',
      qty: -2,
      idempotencyKey,
      metadata: {
        originalTransactionId: originalTxId,
        reason,
      },
      createdAt: new Date('2026-11-19T11:00:00Z'),
    };

    vi.mocked(mockStampsRepo.findByIdempotencyKey).mockResolvedValueOnce(existingVoidTx);

    const result = await service.voidStampTransaction(managerTenant, originalTxId, {
      reason,
      idempotencyKey,
    });

    expect(result.replayed).toBe(true);
    expect(result.transaction.id).toBe(voidTxId);
    expect(result.voidedTransactionId).toBe(originalTxId);
    expect(mockStampsRepo.executeVoidTransaction).not.toHaveBeenCalled();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('throws NotFoundError if target transaction does not exist', async () => {
    vi.mocked(mockStampsRepo.findTransactionById).mockResolvedValueOnce(null);

    await expect(
      service.voidStampTransaction(managerTenant, 'non_existent_tx', {
        reason,
        idempotencyKey,
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it('throws BadRequestError if target transaction is not a stamp transaction', async () => {
    vi.mocked(mockStampsRepo.findTransactionById).mockResolvedValueOnce({
      ...mockOriginalTx,
      type: 'redeem',
    });

    await expect(
      service.voidStampTransaction(managerTenant, originalTxId, {
        reason,
        idempotencyKey,
      }),
    ).rejects.toThrow(BadRequestError);
  });

  it('rejects manager if transaction occurred at a branch they are not assigned to', async () => {
    const restrictedManager: TenantContext = {
      userId: staffId,
      businessId,
      role: 'manager',
      branchIds: ['brn_other_branch'],
    };

    await expect(
      service.voidStampTransaction(restrictedManager, originalTxId, {
        reason,
        idempotencyKey,
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('allows owner to void transactions across any branch', async () => {
    const result = await service.voidStampTransaction(ownerTenant, originalTxId, {
      reason,
      idempotencyKey,
    });

    expect(result.replayed).toBe(false);
    expect(result.transaction.id).toBe(voidTxId);
    expect(mockStampsRepo.executeVoidTransaction).toHaveBeenCalled();
  });

  it('successfully voids stamp transaction and emits stamp.voided post-commit', async () => {
    const result = await service.voidStampTransaction(managerTenant, originalTxId, {
      reason,
      idempotencyKey,
    });

    expect(result.replayed).toBe(false);
    expect(result.transaction.id).toBe(voidTxId);
    expect(result.transaction.qty).toBe(-2);
    expect(result.card.stamps).toBe(3);
    expect(result.voidedTransactionId).toBe(originalTxId);
    expect(result.reason).toBe(reason);

    expect(mockStampsRepo.executeVoidTransaction).toHaveBeenCalledWith({
      voidTransactionId: voidTxId,
      originalTransactionId: originalTxId,
      businessId,
      staffId: managerTenant.userId,
      reason,
      idempotencyKey,
      now: expect.any(Date),
    });

    expect(eventBus.emit).toHaveBeenCalledWith('stamp.voided', {
      voidTransactionId: voidTxId,
      originalTransactionId: originalTxId,
      businessId,
      branchId,
      cardId,
      staffId: managerTenant.userId,
      reason,
      reversedStamps: 2,
      reversedRewards: 0,
      cardStamps: 3,
      cardRewardsAvailable: 1,
    });
  });
});
