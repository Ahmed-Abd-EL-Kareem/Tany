import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StampsService } from '@/modules/stamps/service.js';
import {
  NotFoundError,
  ForbiddenError,
  BadRequestError,
  TooManyRequestsError,
} from '@/platform/errors.js';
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
import type { StaffProfileDto } from '@/modules/staff/index.js';
import type { Redis } from 'ioredis';

describe('StampsService (Step 4.2)', () => {
  const businessId = 'biz_cafe_1';
  const branchId = 'brn_main_1';
  const cardId = 'crd_card_1';
  const staffId = 'usr_employee_1';
  const programId = 'prg_coffee_1';
  const idempotencyKey = 'idem_key_12345678';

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
    stamps: 3,
    rewardsAvailable: 0,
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

  const mockStaffProfile: StaffProfileDto = {
    id: 'stf_profile_1',
    businessId,
    userId: staffId,
    name: 'Ali Cashier',
    email: 'ali@cafe.eg',
    role: 'employee',
    branchIds: [branchId],
    dailyStampLimit: 10,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockTransaction: Transaction = {
    id: 'tx_uuid_1',
    businessId,
    branchId,
    cardId,
    staffId,
    type: 'stamp',
    qty: 2,
    idempotencyKey,
    metadata: { previousStamps: 3, stampsAdded: 2 },
    createdAt: new Date('2026-11-19T12:00:00Z'),
  };

  let mockRepo: {
    findByIdempotencyKey: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
    getStaffDailyStampCount: ReturnType<typeof vi.fn>;
    executeStampTransaction: ReturnType<typeof vi.fn>;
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
      getStaffDailyStampCount: vi.fn().mockResolvedValue(0),
      executeStampTransaction: vi.fn().mockResolvedValue({
        transaction: mockTransaction,
        card: { ...mockCard, stamps: 5 },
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
      getStaffByUserId: vi.fn().mockResolvedValue(mockStaffProfile),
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
      cooldownSeconds: 60,
    });
  });

  it('issues stamps successfully and emits card.stamped event', async () => {
    const emitSpy = vi.spyOn(eventBus, 'emit');

    const result = await service.issueStamps(defaultTenant, {
      cardId,
      branchId,
      qty: 2,
      idempotencyKey,
    });

    expect(result.replayed).toBe(false);
    expect(result.transaction.id).toBe(mockTransaction.id);
    expect(result.card.stamps).toBe(5);
    expect(mockRedis.set).toHaveBeenCalledWith(`cooldown:card:${cardId}`, '1', 'EX', 60);
    expect(emitSpy).toHaveBeenCalledWith('card.stamped', {
      transactionId: mockTransaction.id,
      businessId,
      branchId,
      cardId,
      staffId,
      stampsAdded: 2,
      newStampsTotal: 5,
      newRewardsAvailable: 0,
    });
  });

  it('safely replays an existing transaction on matching idempotencyKey without double stamping', async () => {
    mockRepo.findByIdempotencyKey.mockResolvedValue(mockTransaction);
    const emitSpy = vi.spyOn(eventBus, 'emit');

    const result = await service.issueStamps(defaultTenant, {
      cardId,
      branchId,
      qty: 2,
      idempotencyKey,
    });

    expect(result.replayed).toBe(true);
    expect(result.transaction.id).toBe(mockTransaction.id);
    expect(mockRepo.executeStampTransaction).not.toHaveBeenCalled();
    expect(mockRedis.set).not.toHaveBeenCalled();
    expect(emitSpy).not.toHaveBeenCalled();
  });

  it('rejects with TooManyRequestsError when card is within Redis cooldown', async () => {
    mockRedis.get.mockResolvedValue('1');

    await expect(
      service.issueStamps(defaultTenant, {
        cardId,
        branchId,
        qty: 1,
        idempotencyKey,
      }),
    ).rejects.toThrow(TooManyRequestsError);

    expect(mockRepo.executeStampTransaction).not.toHaveBeenCalled();
  });

  it('rejects with ForbiddenError when employee attempts to stamp at an unauthorized branch', async () => {
    const restrictedTenant: TenantContext = {
      ...defaultTenant,
      branchIds: ['brn_other_branch'],
    };

    await expect(
      service.issueStamps(restrictedTenant, {
        cardId,
        branchId,
        qty: 1,
        idempotencyKey,
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('rejects with NotFoundError when branch is not found or inactive', async () => {
    mockBranchesService.findBranchById.mockResolvedValue({
      ...mockBranch,
      isActive: false,
    });

    await expect(
      service.issueStamps(defaultTenant, {
        cardId,
        branchId,
        qty: 1,
        idempotencyKey,
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it('rejects with ForbiddenError and emits staff.limit_breached when staff exceeds dailyStampLimit', async () => {
    mockRepo.getStaffDailyStampCount.mockResolvedValue(9); // limit is 10, requesting 2 = 11 > 10
    const emitSpy = vi.spyOn(eventBus, 'emit');

    await expect(
      service.issueStamps(defaultTenant, {
        cardId,
        branchId,
        qty: 2,
        idempotencyKey,
      }),
    ).rejects.toThrow(ForbiddenError);

    expect(emitSpy).toHaveBeenCalledWith('staff.limit_breached', {
      businessId,
      staffId,
      branchId,
      cardId,
      attemptedQty: 2,
      dailyLimit: 10,
      countToday: 9,
    });
  });

  it('allows owner to bypass staff daily limits', async () => {
    const ownerTenant: TenantContext = {
      userId: 'usr_owner_1',
      businessId,
      role: 'owner',
      branchIds: [],
    };

    const result = await service.issueStamps(ownerTenant, {
      cardId,
      branchId,
      qty: 5,
      idempotencyKey,
    });

    expect(result.replayed).toBe(false);
    expect(mockStaffService.getStaffByUserId).not.toHaveBeenCalled();
  });

  it('rejects with BadRequestError if loyalty program is not in published status', async () => {
    mockProgramsService.getProgramById.mockResolvedValue({
      ...mockProgram,
      status: 'archived',
    });

    await expect(
      service.issueStamps(defaultTenant, {
        cardId,
        branchId,
        qty: 1,
        idempotencyKey,
      }),
    ).rejects.toThrow(BadRequestError);
  });

  it('rejects with NotFoundError if card belongs to another business (cross-tenant)', async () => {
    mockCardsRepo.findById.mockResolvedValue({
      ...mockCard,
      businessId: 'biz_another_shop',
    });

    await expect(
      service.issueStamps(defaultTenant, {
        cardId,
        branchId,
        qty: 1,
        idempotencyKey,
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it('does not emit event if executeStampTransaction throws', async () => {
    mockRepo.executeStampTransaction.mockRejectedValue(new Error('DB failure'));
    const emitSpy = vi.spyOn(eventBus, 'emit');

    await expect(
      service.issueStamps(defaultTenant, {
        cardId,
        branchId,
        qty: 1,
        idempotencyKey,
      }),
    ).rejects.toThrow('DB failure');

    expect(emitSpy).not.toHaveBeenCalled();
  });

  it('passes stampsRequired and carryOver to executeStampTransaction and updates rewards', async () => {
    mockProgramsService.getProgramById.mockResolvedValue({
      ...mockProgram,
      stampsRequired: 5,
      design: { carryOver: false },
    });

    mockRepo.executeStampTransaction.mockResolvedValue({
      transaction: mockTransaction,
      card: { ...mockCard, stamps: 0, rewardsAvailable: 1 },
    });

    const result = await service.issueStamps(defaultTenant, {
      cardId,
      branchId,
      qty: 2,
      idempotencyKey: 'idem_threshold_123',
    });

    expect(mockRepo.executeStampTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        stampsRequired: 5,
        carryOver: false,
        qty: 2,
      }),
    );
    expect(result.card.stamps).toBe(0);
    expect(result.card.rewardsAvailable).toBe(1);
  });
});
