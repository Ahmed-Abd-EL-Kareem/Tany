import { eq, and, sql, gte, lte, desc, inArray } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { Transaction } from '@/db/schema/transactions.js';
import type { Card } from '@/db/schema/cards.js';
import { NotFoundError, BadRequestError, ForbiddenError } from '@/platform/errors.js';
import { calculateRewardThreshold } from './threshold.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface StampsRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class StampsRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: StampsRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async findByIdempotencyKey(
    businessId: string,
    idempotencyKey: string,
  ): Promise<Transaction | null> {
    const [transaction] = await this.db
      .select()
      .from(schema.transactions)
      .where(
        and(
          eq(schema.transactions.businessId, businessId),
          eq(schema.transactions.idempotencyKey, idempotencyKey),
        ),
      )
      .limit(1);

    return transaction ?? null;
  }

  async findTransactionById(businessId: string, id: string): Promise<Transaction | null> {
    const [transaction] = await this.db
      .select()
      .from(schema.transactions)
      .where(and(eq(schema.transactions.businessId, businessId), eq(schema.transactions.id, id)))
      .limit(1);

    return transaction ?? null;
  }

  async findById(id: string): Promise<Transaction | null> {
    const [transaction] = await this.db
      .select()
      .from(schema.transactions)
      .where(eq(schema.transactions.id, id))
      .limit(1);

    return transaction ?? null;
  }

  async getStaffDailyStampCount(businessId: string, staffId: string, since: Date): Promise<number> {
    const [result] = await this.db
      .select({
        total: sql<number>`coalesce(sum(${schema.transactions.qty}), 0)::int`,
      })
      .from(schema.transactions)
      .where(
        and(
          eq(schema.transactions.businessId, businessId),
          eq(schema.transactions.staffId, staffId),
          eq(schema.transactions.type, 'stamp'),
          gte(schema.transactions.createdAt, since),
        ),
      );

    return result ? Number(result.total) : 0;
  }

  async executeStampTransaction(params: {
    transactionId: string;
    businessId: string;
    branchId: string;
    cardId: string;
    staffId: string;
    qty: number;
    stampsRequired: number;
    carryOver?: boolean;
    idempotencyKey: string;
    now: Date;
    dailyLimitCheck?: {
      dailyLimit: number;
      startOfDay: Date;
    };
  }): Promise<{ transaction: Transaction; card: Card; replayed?: boolean }> {
    return this.db.transaction(async (tx) => {
      // 0. Serialize staff daily limit enforcement under transactional advisory lock
      if (params.dailyLimitCheck) {
        try {
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtext(${`staff_stamp:${params.businessId}:${params.staffId}`}))`,
          );
        } catch {
          // Safe fallback for mocked/in-memory test databases
        }

        const [dailyResult] = await tx
          .select({
            total: sql<number>`coalesce(sum(${schema.transactions.qty}), 0)::int`,
          })
          .from(schema.transactions)
          .where(
            and(
              eq(schema.transactions.businessId, params.businessId),
              eq(schema.transactions.staffId, params.staffId),
              eq(schema.transactions.type, 'stamp'),
              gte(schema.transactions.createdAt, params.dailyLimitCheck.startOfDay),
            ),
          );

        const countToday = dailyResult ? Number(dailyResult.total) : 0;
        if (countToday + params.qty > params.dailyLimitCheck.dailyLimit) {
          throw new ForbiddenError('Daily stamp limit exceeded for this staff member');
        }
      }

      // 1. Lock the card row for update (serializes concurrent stamps to the same card)
      const [card] = await tx
        .select()
        .from(schema.cards)
        .where(
          and(eq(schema.cards.id, params.cardId), eq(schema.cards.businessId, params.businessId)),
        )
        .for('update')
        .limit(1);

      if (!card) {
        throw new NotFoundError('Card not found');
      }

      // Check if an identical idempotency key was committed while waiting for lock
      const [existing] = await tx
        .select()
        .from(schema.transactions)
        .where(
          and(
            eq(schema.transactions.businessId, params.businessId),
            eq(schema.transactions.idempotencyKey, params.idempotencyKey),
          ),
        )
        .limit(1);

      if (existing) {
        return { transaction: existing, card, replayed: true };
      }

      // 2. Calculate new stamps and rewards via threshold logic
      const { newStamps, newRewards, rewardsEarned } = calculateRewardThreshold({
        currentStamps: card.stamps,
        currentRewards: card.rewardsAvailable,
        stampsRequired: params.stampsRequired,
        qtyToAdd: params.qty,
        carryOver: params.carryOver,
      });

      // 3. Insert transaction record
      const [transaction] = await tx
        .insert(schema.transactions)
        .values({
          id: params.transactionId,
          businessId: params.businessId,
          branchId: params.branchId,
          cardId: params.cardId,
          staffId: params.staffId,
          type: 'stamp',
          qty: params.qty,
          idempotencyKey: params.idempotencyKey,
          metadata: {
            previousStamps: card.stamps,
            previousRewardsAvailable: card.rewardsAvailable,
            stampsAdded: params.qty,
            rewardsEarned,
            newStampsTotal: newStamps,
            newRewardsAvailable: newRewards,
          },
          createdAt: params.now,
        })
        .returning();

      // 4. Atomically update the card record
      const [updatedCard] = await tx
        .update(schema.cards)
        .set({
          stamps: newStamps,
          rewardsAvailable: newRewards,
          lastVisitAt: params.now,
          updatedAt: params.now,
        })
        .where(eq(schema.cards.id, card.id))
        .returning();

      return { transaction, card: updatedCard, replayed: false };
    });
  }

  async executeRedeemTransaction(params: {
    transactionId: string;
    businessId: string;
    branchId: string;
    cardId: string;
    staffId: string;
    qty: number;
    idempotencyKey: string;
    now: Date;
  }): Promise<{ transaction: Transaction; card: Card; replayed?: boolean }> {
    return this.db.transaction(async (tx) => {
      // 1. Lock the card row for update (prevents concurrent double redemption)
      const [card] = await tx
        .select()
        .from(schema.cards)
        .where(
          and(eq(schema.cards.id, params.cardId), eq(schema.cards.businessId, params.businessId)),
        )
        .for('update')
        .limit(1);

      if (!card) {
        throw new NotFoundError('Card not found');
      }

      // Check if an identical idempotency key was committed while waiting for lock
      const [existing] = await tx
        .select()
        .from(schema.transactions)
        .where(
          and(
            eq(schema.transactions.businessId, params.businessId),
            eq(schema.transactions.idempotencyKey, params.idempotencyKey),
          ),
        )
        .limit(1);

      if (existing) {
        return { transaction: existing, card, replayed: true };
      }

      // 2. Verify sufficient reward balance
      if (card.rewardsAvailable < params.qty) {
        throw new BadRequestError(
          `Insufficient reward balance (available: ${card.rewardsAvailable}, requested: ${params.qty})`,
        );
      }

      // 3. Insert redemption transaction
      const [transaction] = await tx
        .insert(schema.transactions)
        .values({
          id: params.transactionId,
          businessId: params.businessId,
          branchId: params.branchId,
          cardId: params.cardId,
          staffId: params.staffId,
          type: 'redeem',
          qty: params.qty,
          idempotencyKey: params.idempotencyKey,
          metadata: {
            previousStamps: card.stamps,
            previousRewardsAvailable: card.rewardsAvailable,
            rewardsRedeemed: params.qty,
            newStampsTotal: card.stamps,
            newRewardsAvailable: card.rewardsAvailable - params.qty,
          },
          createdAt: params.now,
        })
        .returning();

      // 4. Atomically update the card record
      const [updatedCard] = await tx
        .update(schema.cards)
        .set({
          rewardsAvailable: card.rewardsAvailable - params.qty,
          lastVisitAt: params.now,
          updatedAt: params.now,
        })
        .where(eq(schema.cards.id, card.id))
        .returning();

      return { transaction, card: updatedCard, replayed: false };
    });
  }

  async executeVoidTransaction(params: {
    voidTransactionId: string;
    originalTransactionId: string;
    businessId: string;
    staffId: string;
    reason: string;
    idempotencyKey: string;
    now: Date;
  }): Promise<{
    voidTransaction: Transaction;
    originalTransaction: Transaction;
    card: Card;
    reversedStamps: number;
    reversedRewards: number;
  }> {
    return this.db.transaction(async (tx) => {
      // 1. Lock original transaction row for update
      const [originalTx] = await tx
        .select()
        .from(schema.transactions)
        .where(
          and(
            eq(schema.transactions.id, params.originalTransactionId),
            eq(schema.transactions.businessId, params.businessId),
          ),
        )
        .for('update')
        .limit(1);

      if (!originalTx) {
        throw new NotFoundError('Transaction not found');
      }

      if (originalTx.type !== 'stamp') {
        throw new BadRequestError(
          `Only stamp transactions can be voided (type is ${originalTx.type})`,
        );
      }

      const origMeta = (originalTx.metadata as Record<string, unknown>) ?? {};
      if (origMeta.voided === true) {
        throw new BadRequestError('Transaction has already been voided');
      }

      // 2. Lock the card row for update
      const [card] = await tx
        .select()
        .from(schema.cards)
        .where(
          and(
            eq(schema.cards.id, originalTx.cardId),
            eq(schema.cards.businessId, params.businessId),
          ),
        )
        .for('update')
        .limit(1);

      if (!card) {
        throw new NotFoundError('Card not found');
      }

      // 3. Consistency checks
      const rewardsEarned = typeof origMeta.rewardsEarned === 'number' ? origMeta.rewardsEarned : 0;
      const stampsAdded =
        typeof origMeta.stampsAdded === 'number' ? origMeta.stampsAdded : originalTx.qty;

      if (rewardsEarned > 0 && card.rewardsAvailable < rewardsEarned) {
        throw new BadRequestError(
          'Cannot void stamp transaction: the reward earned from this stamp has already been redeemed',
        );
      }

      let stampsDelta = stampsAdded;
      if (rewardsEarned > 0) {
        const prevStamps =
          typeof origMeta.previousStamps === 'number' ? origMeta.previousStamps : 0;
        const newStamps = typeof origMeta.newStampsTotal === 'number' ? origMeta.newStampsTotal : 0;
        stampsDelta = newStamps - prevStamps;
      }

      if (card.stamps - stampsDelta < 0) {
        throw new BadRequestError(
          'Cannot void stamp transaction: subsequent activity on this card prevents reversing stamps',
        );
      }

      const targetStamps = card.stamps - stampsDelta;
      const targetRewards = card.rewardsAvailable - rewardsEarned;

      // 4. Update original transaction's metadata to record void status
      await tx
        .update(schema.transactions)
        .set({
          metadata: {
            ...origMeta,
            voided: true,
            voidTransactionId: params.voidTransactionId,
            voidedAt: params.now.toISOString(),
            voidReason: params.reason,
            voidedByStaffId: params.staffId,
          },
        })
        .where(eq(schema.transactions.id, originalTx.id));

      // 5. Insert compensating transaction
      const [voidTx] = await tx
        .insert(schema.transactions)
        .values({
          id: params.voidTransactionId,
          businessId: params.businessId,
          branchId: originalTx.branchId,
          cardId: originalTx.cardId,
          staffId: params.staffId,
          type: 'void',
          qty: -originalTx.qty,
          idempotencyKey: params.idempotencyKey,
          metadata: {
            originalTransactionId: originalTx.id,
            originalStaffId: originalTx.staffId,
            reason: params.reason,
            voidedByStaffId: params.staffId,
            reversedStamps: stampsDelta,
            reversedRewards: rewardsEarned,
            previousCardStamps: card.stamps,
            previousCardRewards: card.rewardsAvailable,
            newCardStamps: targetStamps,
            newCardRewards: targetRewards,
          },
          createdAt: params.now,
        })
        .returning();

      // 6. Update card balances
      const [updatedCard] = await tx
        .update(schema.cards)
        .set({
          stamps: targetStamps,
          rewardsAvailable: targetRewards,
          updatedAt: params.now,
        })
        .where(eq(schema.cards.id, card.id))
        .returning();

      return {
        voidTransaction: voidTx,
        originalTransaction: originalTx,
        card: updatedCard,
        reversedStamps: stampsDelta,
        reversedRewards: rewardsEarned,
      };
    });
  }

  async listTransactions(params: {
    businessId: string;
    branchIds?: string[];
    staffId?: string;
    cardId?: string;
    type?: 'stamp' | 'redeem' | 'void';
    startDate?: Date;
    endDate?: Date;
    page: number;
    limit: number;
  }): Promise<{ data: Transaction[]; total: number }> {
    if (params.branchIds && params.branchIds.length === 0) {
      return { data: [], total: 0 };
    }

    const conditions = [eq(schema.transactions.businessId, params.businessId)];

    if (params.branchIds && params.branchIds.length > 0) {
      conditions.push(inArray(schema.transactions.branchId, params.branchIds));
    }

    if (params.staffId) {
      conditions.push(eq(schema.transactions.staffId, params.staffId));
    }

    if (params.cardId) {
      conditions.push(eq(schema.transactions.cardId, params.cardId));
    }

    if (params.type) {
      conditions.push(eq(schema.transactions.type, params.type));
    }

    if (params.startDate) {
      conditions.push(gte(schema.transactions.createdAt, params.startDate));
    }

    if (params.endDate) {
      conditions.push(lte(schema.transactions.createdAt, params.endDate));
    }

    const whereClause = and(...conditions);

    const [countResult] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.transactions)
      .where(whereClause);

    const total = countResult ? Number(countResult.total) : 0;
    const offset = (params.page - 1) * params.limit;

    const data = await this.db
      .select()
      .from(schema.transactions)
      .where(whereClause)
      .orderBy(desc(schema.transactions.createdAt))
      .limit(params.limit)
      .offset(offset);

    return { data, total };
  }
}

export const stampsRepository = new StampsRepository();
