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
import type { Program } from '@/db/schema/programs.js';
import type { Redis } from 'ioredis';

describe('Redemption Service (Step 4.4)', () => {
  const businessId = 'biz_cafe_1';
  const branchId = 'brn_main_1';
  const cardId = 'crd_card_1';
  const staffId = 'usr_employee_1';
  const programId = 'prg_coffee_1';
  const idempotencyKey = 'idem_redeem_12345678';

  const defaultTenant: TenantContext = {
    userId: staffId,
    businessId,
    role: 'employee',
    branchIds: [branchId],
  };

  const mockCard: Card = {
    id: cardId,
    businessId,
    programId,
    customerId: 'cst_1',
    publicId: 'crd_pub_123456',
    cardTokenHash: 'hash_123',
    stamps: 4,
    rewardsAvailable: 2,
    lastVisitAt: new Date('2026-11-19T10:00:00Z'),
    createdAt: new Date('2026-11-19T00:00:00Z'),
    updatedAt: new Date('2026-11-19T10:00:00Z'),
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

  const mockProgram: Program = {
    id: programId,
    businessId,
    name: 'Coffee Club',
    slug: 'coffee-club',
    type: 'stamps',
    stampsRequired: 8,
    rewardText: 'Free drink',
    status: 'published',
    design: {},
    createdAt: new Date('2026-11-19T00:00:00Z'),
    updatedAt: new Date('2026-11-19T00:00:00Z'),
  };

  const mockRedeemTransaction: Transaction = {
    id: 'tx_redeem_1',
    businessId,
    branchId,
    cardId,
    staffId,
    type: 'redeem',
    qty: 1,
    idempotencyKey,
    metadata: {
      previousRewardsAvailable: 2,
      rewardsRedeemed: 1,
      newRewardsAvailable: 1,
    },
    createdAt: new Date('2026-11-19T15:00:00Z'),
  };

  let mockRepo: {
    findByIdempotencyKey: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
    executeRedeemTransaction: ReturnType<typeof vi.fn>;
  };
  let mockCardsRepo: {
    findById: ReturnType<typeof vi.fn>;
  };
  let mockBranchesService: {
    findBranchById: ReturnType<typeof vi.fn>;
  };
  let mockProgramsService: {
    getProgramById: ReturnType<typeof vi.fn>;
  };
  let mockStaffService: {
    getStaffByUserId: ReturnType<typeof vi.fn>;
  };
  let mockRedis: {
    get: ReturnType<typeof vi.fn>;
    set: ReturnType<typeof vi.fn>;
  };
  let eventBus: TypedEventBus;
  let service: StampsService;

  beforeEach(() => {
    mockRepo = {
      findByIdempotencyKey: vi.fn().mockResolvedValue(null),
      findById: vi.fn().mockResolvedValue(null),
      executeRedeemTransaction: vi.fn().mockResolvedValue({
        transaction: mockRedeemTransaction,
        card: { ...mockCard, rewardsAvailable: 1 },
      }),
    };
    mockCardsRepo = {
      findById: vi.fn().mockResolvedValue(mockCard),
    };
    mockBranchesService = {
      findBranchById: vi.fn().mockResolvedValue(mockBranch),
    };
    mockProgramsService = {
      getProgramById: vi.fn().mockResolvedValue(mockProgram),
    };
    mockStaffService = {
      getStaffByUserId: vi.fn().mockResolvedValue(null),
    };
    mockRedis = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue('OK'),
    };
    eventBus = new TypedEventBus();

    service = new StampsService({
      repository: mockRepo as unknown as StampsRepository,
      cardsRepository: mockCardsRepo as unknown as CardsRepository,
      branchesService: mockBranchesService as unknown as BranchesService,
      programsService: mockProgramsService as unknown as ProgramsService,
      staffService: mockStaffService as unknown as StaffService,
      redisClient: mockRedis as unknown as Redis,
      eventBus,
    });
  });

  it('redeems reward successfully, decrements rewardsAvailable, and emits card.redeemed', async () => {
    const emitSpy = vi.spyOn(eventBus, 'emit');

    const result = await service.redeemReward(defaultTenant, {
      cardId,
      branchId,
      qty: 1,
      idempotencyKey,
    });

    expect(result.replayed).toBe(false);
    expect(result.transaction.id).toBe(mockRedeemTransaction.id);
    expect(result.transaction.type).toBe('redeem');
    expect(result.card.rewardsAvailable).toBe(1);
    expect(result.card.stamps).toBe(4); // stamps balance untouched!

    expect(mockRepo.executeRedeemTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId,
        branchId,
        cardId,
        staffId,
        qty: 1,
        idempotencyKey,
      }),
    );

    expect(emitSpy).toHaveBeenCalledWith('card.redeemed', {
      transactionId: mockRedeemTransaction.id,
      businessId,
      branchId,
      cardId,
      staffId,
      rewardsRedeemed: 1,
      remainingRewards: 1,
    });
  });

  it('safely replays an existing redemption on matching idempotencyKey without double decrement', async () => {
    mockRepo.findByIdempotencyKey.mockResolvedValue(mockRedeemTransaction);
    const emitSpy = vi.spyOn(eventBus, 'emit');

    const result = await service.redeemReward(defaultTenant, {
      cardId,
      branchId,
      qty: 1,
      idempotencyKey,
    });

    expect(result.replayed).toBe(true);
    expect(result.transaction.id).toBe(mockRedeemTransaction.id);
    expect(mockRepo.executeRedeemTransaction).not.toHaveBeenCalled();
    expect(emitSpy).not.toHaveBeenCalled();
  });

  it('rejects with BadRequestError if repository throws insufficient balance', async () => {
    mockRepo.executeRedeemTransaction.mockRejectedValue(
      new BadRequestError('Insufficient reward balance'),
    );

    await expect(
      service.redeemReward(defaultTenant, {
        cardId,
        branchId,
        qty: 5,
        idempotencyKey,
      }),
    ).rejects.toThrow(BadRequestError);
  });

  it('rejects with ForbiddenError if employee attempts to redeem at unauthorized branch', async () => {
    const restrictedTenant: TenantContext = {
      ...defaultTenant,
      branchIds: ['brn_other_branch'],
    };

    await expect(
      service.redeemReward(restrictedTenant, {
        cardId,
        branchId,
        qty: 1,
        idempotencyKey,
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('rejects with NotFoundError if branch is inactive or not found', async () => {
    mockBranchesService.findBranchById.mockResolvedValue({
      ...mockBranch,
      isActive: false,
    });

    await expect(
      service.redeemReward(defaultTenant, {
        cardId,
        branchId,
        qty: 1,
        idempotencyKey,
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it('rejects with NotFoundError if card belongs to another business (cross-tenant)', async () => {
    mockCardsRepo.findById.mockResolvedValue({
      ...mockCard,
      businessId: 'biz_other_shop',
    });

    await expect(
      service.redeemReward(defaultTenant, {
        cardId,
        branchId,
        qty: 1,
        idempotencyKey,
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it('does not emit event if executeRedeemTransaction fails', async () => {
    mockRepo.executeRedeemTransaction.mockRejectedValue(new Error('DB failure'));
    const emitSpy = vi.spyOn(eventBus, 'emit');

    await expect(
      service.redeemReward(defaultTenant, {
        cardId,
        branchId,
        qty: 1,
        idempotencyKey,
      }),
    ).rejects.toThrow('DB failure');

    expect(emitSpy).not.toHaveBeenCalled();
  });
});
