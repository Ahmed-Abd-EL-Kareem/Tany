import { generateUuid } from '@/platform/ids.js';
import { getStartOfDayInTimezone } from '@/platform/timezone.js';
import {
  NotFoundError,
  ForbiddenError,
  BadRequestError,
  TooManyRequestsError,
} from '@/platform/errors.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { getRedisClient } from '@/platform/redis.js';
import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import { stampsRepository, type StampsRepository } from './repository.js';
import { cardsRepository, type CardsRepository } from '@/modules/cards/index.js';
import { branchesService, type BranchesService } from '@/modules/branches/index.js';
import { programsService, type ProgramsService } from '@/modules/programs/index.js';
import { staffService, type StaffService } from '@/modules/staff/index.js';
import type { Redis } from 'ioredis';
import {
  StampingAnomalyDetector,
  stampingAnomalyDetector as defaultAnomalyDetector,
} from './anomaly.js';
import type {
  CreateStampInput,
  StampResultData,
  CreateRedemptionInput,
  RedemptionResultData,
  VoidStampInput,
  VoidResultData,
  ListTransactionsQuery,
  PaginatedTransactionsResponseDto,
} from './schemas.js';

export interface StampsServiceDependencies {
  repository?: StampsRepository;
  cardsRepository?: CardsRepository;
  branchesService?: BranchesService;
  programsService?: ProgramsService;
  staffService?: StaffService;
  redisClient?: Redis;
  eventBus?: TypedEventBus;
  idGenerator?: () => string;
  cooldownSeconds?: number;
  anomalyDetector?: StampingAnomalyDetector;
}

export class StampsService {
  private repository: StampsRepository;
  private cardsRepository: CardsRepository;
  private branchesService: BranchesService;
  private programsService: ProgramsService;
  private staffService: StaffService;
  private redis: Redis;
  private eventBus: TypedEventBus;
  private idGenerator: () => string;
  private cooldownSeconds: number;
  private anomalyDetector: StampingAnomalyDetector;

  constructor(deps: StampsServiceDependencies = {}) {
    this.repository = deps.repository ?? stampsRepository;
    this.cardsRepository = deps.cardsRepository ?? cardsRepository;
    this.branchesService = deps.branchesService ?? branchesService;
    this.programsService = deps.programsService ?? programsService;
    this.staffService = deps.staffService ?? staffService;
    this.redis = deps.redisClient ?? getRedisClient();
    this.eventBus = deps.eventBus ?? defaultEventBus;
    this.idGenerator = deps.idGenerator ?? generateUuid;
    this.cooldownSeconds = deps.cooldownSeconds ?? config.STAMP_COOLDOWN_SECONDS;
    this.anomalyDetector = deps.anomalyDetector ?? defaultAnomalyDetector;
  }

  private validateReplay(
    context: TenantContext,
    existingTx: {
      type: string;
      cardId: string;
      branchId: string;
      metadata?: unknown;
    },
    expectedType: 'stamp' | 'redeem' | 'void',
    expectedInput: {
      cardId?: string;
      branchId?: string;
      originalTransactionId?: string;
    },
  ): void {
    if (existingTx.type !== expectedType) {
      throw new BadRequestError(
        'Idempotency key was previously used for a different transaction type',
      );
    }
    if (expectedInput.cardId && existingTx.cardId !== expectedInput.cardId) {
      throw new BadRequestError('Idempotency key card mismatch');
    }
    if (expectedInput.branchId && existingTx.branchId !== expectedInput.branchId) {
      throw new BadRequestError('Idempotency key branch mismatch');
    }
    if (expectedType === 'void' && expectedInput.originalTransactionId) {
      const meta = (existingTx.metadata as Record<string, unknown>) ?? {};
      const voidedTxId = meta.originalTransactionId ? String(meta.originalTransactionId) : null;
      if (voidedTxId && voidedTxId !== expectedInput.originalTransactionId) {
        throw new BadRequestError(
          'Idempotency key was previously used for a different voided transaction',
        );
      }
    }
    if (
      context.role !== 'owner' &&
      context.role !== 'superadmin' &&
      !context.branchIds.includes(existingTx.branchId)
    ) {
      throw new ForbiddenError('You are not authorized to view transactions at this branch');
    }
  }

  async issueStamps(
    context: TenantContext,
    input: CreateStampInput & { idempotencyKey: string },
  ): Promise<StampResultData> {
    const businessId = context.businessId;
    const qty = input.qty ?? 1;

    // 1. Idempotency Check: if previously processed, safely replay without re-stamping
    const existingTx = await this.repository.findByIdempotencyKey(businessId, input.idempotencyKey);

    if (existingTx) {
      this.validateReplay(context, existingTx, 'stamp', {
        cardId: input.cardId,
        branchId: input.branchId,
      });

      const card = await this.cardsRepository.findById(existingTx.cardId);
      if (!card || card.businessId !== businessId) {
        throw new NotFoundError('Card not found');
      }

      return {
        transaction: {
          id: existingTx.id,
          businessId: existingTx.businessId,
          branchId: existingTx.branchId,
          cardId: existingTx.cardId,
          staffId: existingTx.staffId,
          type: existingTx.type as 'stamp' | 'redeem' | 'void',
          qty: existingTx.qty,
          idempotencyKey: existingTx.idempotencyKey,
          createdAt: existingTx.createdAt,
        },
        card: {
          id: card.id,
          stamps: card.stamps,
          rewardsAvailable: card.rewardsAvailable,
          lastVisitAt: card.lastVisitAt,
        },
        replayed: true,
      };
    }

    // 2. Branch Authorization Check
    const branch = await this.branchesService.findBranchById(businessId, input.branchId);
    if (!branch || !branch.isActive) {
      throw new NotFoundError('Branch not found or inactive');
    }

    if (
      context.role !== 'owner' &&
      context.role !== 'superadmin' &&
      !context.branchIds.includes(input.branchId)
    ) {
      throw new ForbiddenError('You are not authorized to issue stamps at this branch');
    }

    // 3. Per-Staff Daily Stamp Limit Check
    let dailyLimitCheck: { dailyLimit: number; startOfDay: Date } | undefined;
    if (context.role !== 'owner' && context.role !== 'superadmin') {
      const staffProfile = await this.staffService.getStaffByUserId(businessId, context.userId);
      if (!staffProfile || !staffProfile.isActive) {
        throw new ForbiddenError('Active staff profile required to issue stamps');
      }

      const startOfDay = getStartOfDayInTimezone(context.timezone ?? 'Africa/Cairo');
      dailyLimitCheck = { dailyLimit: staffProfile.dailyStampLimit, startOfDay };

      const countToday = await this.repository.getStaffDailyStampCount(
        businessId,
        context.userId,
        startOfDay,
      );

      if (countToday + qty > staffProfile.dailyStampLimit) {
        await this.eventBus.emit('staff.limit_breached', {
          businessId,
          staffId: context.userId,
          branchId: input.branchId,
          cardId: input.cardId,
          attemptedQty: qty,
          dailyLimit: staffProfile.dailyStampLimit,
          countToday,
        });

        throw new ForbiddenError(
          `Daily stamp limit (${staffProfile.dailyStampLimit}) reached for this staff account`,
        );
      }
    }

    // 4. Card & Program Status Validation
    const card = await this.cardsRepository.findById(input.cardId);
    if (!card || card.businessId !== businessId) {
      throw new NotFoundError('Card not found');
    }

    const program = await this.programsService.getProgramById(businessId, card.programId);
    if (!program) {
      throw new NotFoundError('Program not found');
    }

    if (program.status !== 'published') {
      throw new BadRequestError('Cannot stamp card: loyalty program is not active');
    }

    // 5. Per-Card Redis Cooldown Check (enforced for non-owner/non-superadmin staff)
    const cooldownKey = `cooldown:card:${card.id}`;
    if (context.role !== 'owner' && context.role !== 'superadmin' && this.cooldownSeconds > 0) {
      const inCooldown = await this.redis.get(cooldownKey);
      if (inCooldown) {
        // Re-check idempotency key in case a concurrent request with the same key just completed
        const recheckTx = await this.repository.findByIdempotencyKey(
          businessId,
          input.idempotencyKey,
        );
        if (recheckTx) {
          this.validateReplay(context, recheckTx, 'stamp', {
            cardId: input.cardId,
            branchId: input.branchId,
          });

          return {
            transaction: {
              id: recheckTx.id,
              businessId: recheckTx.businessId,
              branchId: recheckTx.branchId,
              cardId: recheckTx.cardId,
              staffId: recheckTx.staffId,
              type: recheckTx.type as 'stamp' | 'redeem' | 'void',
              qty: recheckTx.qty,
              idempotencyKey: recheckTx.idempotencyKey,
              createdAt: recheckTx.createdAt,
            },
            card: {
              id: card.id,
              stamps: card.stamps,
              rewardsAvailable: card.rewardsAvailable,
              lastVisitAt: card.lastVisitAt,
            },
            replayed: true,
          };
        }

        throw new TooManyRequestsError(
          `Please wait ${this.cooldownSeconds} seconds between stamps on this card`,
        );
      }
    }

    // 6. Atomic Database Transaction Execution
    const transactionId = this.idGenerator();
    const now = new Date();

    const {
      transaction,
      card: updatedCard,
      replayed,
    } = await this.repository.executeStampTransaction({
      transactionId,
      businessId,
      branchId: input.branchId,
      cardId: card.id,
      staffId: context.userId,
      qty,
      stampsRequired: program.stampsRequired,
      carryOver: program.design?.carryOver,
      idempotencyKey: input.idempotencyKey,
      now,
      dailyLimitCheck,
    });

    const isReplayed = Boolean(replayed);
    if (isReplayed) {
      this.validateReplay(context, transaction, 'stamp', {
        cardId: input.cardId,
        branchId: input.branchId,
      });
      return {
        transaction: {
          id: transaction.id,
          businessId: transaction.businessId,
          branchId: transaction.branchId,
          cardId: transaction.cardId,
          staffId: transaction.staffId,
          type: transaction.type as 'stamp' | 'redeem' | 'void',
          qty: transaction.qty,
          idempotencyKey: transaction.idempotencyKey,
          createdAt: transaction.createdAt,
        },
        card: {
          id: updatedCard.id,
          stamps: updatedCard.stamps,
          rewardsAvailable: updatedCard.rewardsAvailable,
          lastVisitAt: updatedCard.lastVisitAt,
        },
        replayed: true,
      };
    }

    // 7. Set Redis Cooldown Post-Commit
    if (this.cooldownSeconds > 0) {
      await this.redis.set(cooldownKey, '1', 'EX', this.cooldownSeconds);
    }

    // 8. Emit Post-Commit Domain Event
    await this.eventBus.emit('card.stamped', {
      transactionId: transaction.id,
      businessId,
      branchId: input.branchId,
      cardId: updatedCard.id,
      staffId: context.userId,
      stampsAdded: qty,
      newStampsTotal: updatedCard.stamps,
      newRewardsAvailable: updatedCard.rewardsAvailable,
    });

    // 9. Check Stamping Velocity Anomalies (safe post-commit)
    try {
      await this.anomalyDetector.checkStampAnomalies({
        businessId,
        branchId: input.branchId,
        cardId: updatedCard.id,
        staffId: context.userId,
      });
    } catch (err) {
      logger.warn(
        {
          err: err instanceof Error ? err.message : String(err),
          businessId,
          cardId: updatedCard.id,
        },
        'Post-commit stamp anomaly check error - failing open to preserve cashier experience',
      );
    }

    return {
      transaction: {
        id: transaction.id,
        businessId: transaction.businessId,
        branchId: transaction.branchId,
        cardId: transaction.cardId,
        staffId: transaction.staffId,
        type: transaction.type as 'stamp' | 'redeem' | 'void',
        qty: transaction.qty,
        idempotencyKey: transaction.idempotencyKey,
        createdAt: transaction.createdAt,
      },
      card: {
        id: updatedCard.id,
        stamps: updatedCard.stamps,
        rewardsAvailable: updatedCard.rewardsAvailable,
        lastVisitAt: updatedCard.lastVisitAt,
      },
      replayed: false,
    };
  }

  async redeemReward(
    context: TenantContext,
    input: CreateRedemptionInput & { idempotencyKey: string },
  ): Promise<RedemptionResultData> {
    const businessId = context.businessId;
    const qty = input.qty ?? 1;

    // 1. Idempotency Check: if previously processed, safely replay without re-redeeming
    const existingTx = await this.repository.findByIdempotencyKey(businessId, input.idempotencyKey);

    if (existingTx) {
      this.validateReplay(context, existingTx, 'redeem', {
        cardId: input.cardId,
        branchId: input.branchId,
      });

      const card = await this.cardsRepository.findById(existingTx.cardId);
      if (!card || card.businessId !== businessId) {
        throw new NotFoundError('Card not found');
      }

      return {
        transaction: {
          id: existingTx.id,
          businessId: existingTx.businessId,
          branchId: existingTx.branchId,
          cardId: existingTx.cardId,
          staffId: existingTx.staffId,
          type: existingTx.type as 'stamp' | 'redeem' | 'void',
          qty: existingTx.qty,
          idempotencyKey: existingTx.idempotencyKey,
          createdAt: existingTx.createdAt,
        },
        card: {
          id: card.id,
          stamps: card.stamps,
          rewardsAvailable: card.rewardsAvailable,
          lastVisitAt: card.lastVisitAt,
        },
        replayed: true,
      };
    }

    // 2. Branch Authorization Check
    const branch = await this.branchesService.findBranchById(businessId, input.branchId);
    if (!branch || !branch.isActive) {
      throw new NotFoundError('Branch not found or inactive');
    }

    if (
      context.role !== 'owner' &&
      context.role !== 'superadmin' &&
      !context.branchIds.includes(input.branchId)
    ) {
      throw new ForbiddenError('You are not authorized to redeem rewards at this branch');
    }

    // 3. Card Existence & Ownership Check
    const card = await this.cardsRepository.findById(input.cardId);
    if (!card || card.businessId !== businessId) {
      throw new NotFoundError('Card not found');
    }

    // 4. Atomic Database Transaction Execution
    const transactionId = this.idGenerator();
    const now = new Date();

    const {
      transaction,
      card: updatedCard,
      replayed,
    } = await this.repository.executeRedeemTransaction({
      transactionId,
      businessId,
      branchId: input.branchId,
      cardId: card.id,
      staffId: context.userId,
      qty,
      idempotencyKey: input.idempotencyKey,
      now,
    });

    const isReplayed = Boolean(replayed);
    if (isReplayed) {
      this.validateReplay(context, transaction, 'stamp', {
        cardId: input.cardId,
        branchId: input.branchId,
      });
      return {
        transaction: {
          id: transaction.id,
          businessId: transaction.businessId,
          branchId: transaction.branchId,
          cardId: transaction.cardId,
          staffId: transaction.staffId,
          type: transaction.type as 'stamp' | 'redeem' | 'void',
          qty: transaction.qty,
          idempotencyKey: transaction.idempotencyKey,
          createdAt: transaction.createdAt,
        },
        card: {
          id: updatedCard.id,
          stamps: updatedCard.stamps,
          rewardsAvailable: updatedCard.rewardsAvailable,
          lastVisitAt: updatedCard.lastVisitAt,
        },
        replayed: true,
      };
    }

    // 5. Emit Post-Commit Domain Event
    await this.eventBus.emit('card.redeemed', {
      transactionId: transaction.id,
      businessId,
      branchId: input.branchId,
      cardId: updatedCard.id,
      staffId: context.userId,
      rewardsRedeemed: qty,
      remainingRewards: updatedCard.rewardsAvailable,
    });

    return {
      transaction: {
        id: transaction.id,
        businessId: transaction.businessId,
        branchId: transaction.branchId,
        cardId: transaction.cardId,
        staffId: transaction.staffId,
        type: transaction.type as 'stamp' | 'redeem' | 'void',
        qty: transaction.qty,
        idempotencyKey: transaction.idempotencyKey,
        createdAt: transaction.createdAt,
      },
      card: {
        id: updatedCard.id,
        stamps: updatedCard.stamps,
        rewardsAvailable: updatedCard.rewardsAvailable,
        lastVisitAt: updatedCard.lastVisitAt,
      },
      replayed: false,
    };
  }

  async voidStampTransaction(
    context: TenantContext,
    txId: string,
    input: VoidStampInput & { idempotencyKey: string },
  ): Promise<VoidResultData> {
    const businessId = context.businessId;

    // 1. Role Authorization: Only managers, owners, and superadmins can void
    if (context.role !== 'owner' && context.role !== 'manager' && context.role !== 'superadmin') {
      throw new ForbiddenError('Only managers and owners can void transactions');
    }

    // 2. Idempotency Check: if previously processed, safely replay without re-voiding
    const existingTx = await this.repository.findByIdempotencyKey(businessId, input.idempotencyKey);

    if (existingTx) {
      this.validateReplay(context, existingTx, 'void', {
        originalTransactionId: txId,
      });

      const card = await this.cardsRepository.findById(existingTx.cardId);
      if (!card || card.businessId !== businessId) {
        throw new NotFoundError('Card not found');
      }

      const meta = (existingTx.metadata as Record<string, unknown>) ?? {};
      return {
        transaction: {
          id: existingTx.id,
          businessId: existingTx.businessId,
          branchId: existingTx.branchId,
          cardId: existingTx.cardId,
          staffId: existingTx.staffId,
          type: existingTx.type as 'stamp' | 'redeem' | 'void',
          qty: existingTx.qty,
          idempotencyKey: existingTx.idempotencyKey,
          createdAt: existingTx.createdAt,
        },
        voidedTransactionId: String(meta.originalTransactionId ?? txId),
        card: {
          id: card.id,
          stamps: card.stamps,
          rewardsAvailable: card.rewardsAvailable,
          lastVisitAt: card.lastVisitAt,
        },
        reason: String(meta.reason ?? input.reason),
        replayed: true,
      };
    }

    // 3. Original Transaction & Branch Permission Pre-checks
    const originalTx = await this.repository.findTransactionById(businessId, txId);
    if (!originalTx) {
      throw new NotFoundError('Transaction not found');
    }

    if (originalTx.type !== 'stamp') {
      throw new BadRequestError(
        `Only stamp transactions can be voided (type is ${originalTx.type})`,
      );
    }

    if (
      context.role !== 'owner' &&
      context.role !== 'superadmin' &&
      !context.branchIds.includes(originalTx.branchId)
    ) {
      throw new ForbiddenError('You are not authorized to void transactions at this branch');
    }

    // 4. Atomic Database Transaction Execution
    const voidTransactionId = this.idGenerator();
    const now = new Date();

    const {
      voidTransaction,
      card: updatedCard,
      reversedStamps,
      reversedRewards,
    } = await this.repository.executeVoidTransaction({
      voidTransactionId,
      originalTransactionId: originalTx.id,
      businessId,
      staffId: context.userId,
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
      now,
    });

    // 5. Emit Post-Commit Domain Event
    await this.eventBus.emit('stamp.voided', {
      voidTransactionId: voidTransaction.id,
      originalTransactionId: originalTx.id,
      businessId,
      branchId: originalTx.branchId,
      cardId: updatedCard.id,
      staffId: context.userId,
      reason: input.reason,
      reversedStamps,
      reversedRewards,
      cardStamps: updatedCard.stamps,
      cardRewardsAvailable: updatedCard.rewardsAvailable,
    });

    // 6. Check Void Frequency Anomaly (safe post-commit)
    try {
      await this.anomalyDetector.checkVoidAnomaly({
        businessId,
        branchId: originalTx.branchId,
        staffId: context.userId,
        cardId: updatedCard.id,
        originalTxId: originalTx.id,
      });
    } catch (err) {
      logger.warn(
        {
          err: err instanceof Error ? err.message : String(err),
          businessId,
          staffId: context.userId,
        },
        'Post-commit void anomaly check error - failing open to preserve cashier experience',
      );
    }

    return {
      transaction: {
        id: voidTransaction.id,
        businessId: voidTransaction.businessId,
        branchId: voidTransaction.branchId,
        cardId: voidTransaction.cardId,
        staffId: voidTransaction.staffId,
        type: voidTransaction.type as 'stamp' | 'redeem' | 'void',
        qty: voidTransaction.qty,
        idempotencyKey: voidTransaction.idempotencyKey,
        createdAt: voidTransaction.createdAt,
      },
      voidedTransactionId: originalTx.id,
      card: {
        id: updatedCard.id,
        stamps: updatedCard.stamps,
        rewardsAvailable: updatedCard.rewardsAvailable,
        lastVisitAt: updatedCard.lastVisitAt,
      },
      reason: input.reason,
      replayed: false,
    };
  }

  async listTransactions(
    context: TenantContext,
    query: ListTransactionsQuery,
  ): Promise<PaginatedTransactionsResponseDto> {
    const businessId = context.businessId;

    // 1. Role Authorization: Only managers, owners, and superadmins can view transactions
    if (context.role !== 'owner' && context.role !== 'manager' && context.role !== 'superadmin') {
      throw new ForbiddenError('Only managers and owners can view transactions');
    }

    // 2. Manager Branch Scoping
    let targetBranchIds: string[] | undefined = undefined;

    if (context.role !== 'owner' && context.role !== 'superadmin') {
      if (context.branchIds.length === 0) {
        return {
          data: [],
          pagination: {
            page: query.page,
            limit: query.limit,
            total: 0,
            totalPages: 0,
          },
        };
      }

      if (query.branchId) {
        if (!context.branchIds.includes(query.branchId)) {
          throw new ForbiddenError('You are not authorized to view transactions for this branch');
        }
        targetBranchIds = [query.branchId];
      } else {
        targetBranchIds = context.branchIds;
      }
    } else {
      if (query.branchId) {
        targetBranchIds = [query.branchId];
      }
    }

    // 3. Date Parsing
    let startDate: Date | undefined = undefined;
    if (query.startDate) {
      const d = new Date(query.startDate);
      if (isNaN(d.getTime())) {
        throw new BadRequestError('Invalid startDate parameter');
      }
      startDate = d;
    }

    let endDate: Date | undefined = undefined;
    if (query.endDate) {
      const d = new Date(query.endDate);
      if (isNaN(d.getTime())) {
        throw new BadRequestError('Invalid endDate parameter');
      }
      endDate = d;
    }

    // 4. Query Repository
    const { data, total } = await this.repository.listTransactions({
      businessId,
      branchIds: targetBranchIds,
      staffId: query.staffId,
      cardId: query.cardId,
      type: query.type,
      startDate,
      endDate,
      page: query.page,
      limit: query.limit,
    });

    const totalPages = Math.ceil(total / query.limit);

    return {
      data: data.map((tx) => ({
        id: tx.id,
        businessId: tx.businessId,
        branchId: tx.branchId,
        cardId: tx.cardId,
        staffId: tx.staffId,
        type: tx.type as 'stamp' | 'redeem' | 'void',
        qty: tx.qty,
        idempotencyKey: tx.idempotencyKey,
        metadata: (tx.metadata as Record<string, unknown>) ?? {},
        createdAt: tx.createdAt,
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }
}

export const stampsService = new StampsService();
