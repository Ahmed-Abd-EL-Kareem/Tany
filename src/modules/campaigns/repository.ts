import { eq, and, count, desc, asc, lte, inArray, sql, or, isNull, ne } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import { generatePrefixedId } from '@/platform/ids.js';
import type {
  Campaign,
  NewCampaign,
  CampaignStatus,
  CampaignSend,
  NewCampaignSend,
  CampaignSendStatus,
} from '@/db/schema/campaigns.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface ListCampaignsFilter {
  status?: CampaignStatus;
  page: number;
  limit: number;
}

export interface ListCampaignSendsFilter {
  status?: CampaignSendStatus;
  page: number;
  limit: number;
}

export interface CampaignsRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class CampaignsRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: CampaignsRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async findById(businessId: string, campaignId: string): Promise<Campaign | null> {
    const [campaign] = await this.db
      .select()
      .from(schema.campaigns)
      .where(and(eq(schema.campaigns.businessId, businessId), eq(schema.campaigns.id, campaignId)))
      .limit(1);

    return campaign ?? null;
  }

  async list(
    businessId: string,
    filters: ListCampaignsFilter,
  ): Promise<{ items: Campaign[]; total: number }> {
    const conditions = [eq(schema.campaigns.businessId, businessId)];

    if (filters.status) {
      conditions.push(eq(schema.campaigns.status, filters.status));
    }

    const whereClause = and(...conditions);
    const offset = (Math.max(1, filters.page) - 1) * filters.limit;

    const [countResult, items] = await Promise.all([
      this.db.select({ total: count() }).from(schema.campaigns).where(whereClause),
      this.db
        .select()
        .from(schema.campaigns)
        .where(whereClause)
        .orderBy(desc(schema.campaigns.createdAt))
        .limit(filters.limit)
        .offset(offset),
    ]);

    const total = countResult[0] ? Number(countResult[0].total) : 0;
    return { items, total };
  }

  async create(data: NewCampaign): Promise<Campaign> {
    const [created] = await this.db.insert(schema.campaigns).values(data).returning();
    return created;
  }

  async update(
    businessId: string,
    campaignId: string,
    data: Partial<
      Pick<
        Campaign,
        | 'name'
        | 'message'
        | 'channel'
        | 'templateName'
        | 'templateLanguage'
        | 'templateComponents'
        | 'segmentType'
        | 'segmentConfig'
        | 'status'
        | 'scheduledAt'
        | 'sentAt'
        | 'totalRecipients'
        | 'successfulSends'
        | 'failedSends'
        | 'updatedAt'
      >
    >,
  ): Promise<Campaign | null> {
    const [updated] = await this.db
      .update(schema.campaigns)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.campaigns.businessId, businessId), eq(schema.campaigns.id, campaignId)))
      .returning();

    return updated ?? null;
  }

  async delete(businessId: string, campaignId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(schema.campaigns)
      .where(and(eq(schema.campaigns.businessId, businessId), eq(schema.campaigns.id, campaignId)))
      .returning({ id: schema.campaigns.id });

    return deleted.length > 0;
  }

  async findDueScheduledCampaigns(now: Date = new Date()): Promise<Campaign[]> {
    return this.db
      .select()
      .from(schema.campaigns)
      .where(and(eq(schema.campaigns.status, 'scheduled'), lte(schema.campaigns.scheduledAt, now)))
      .orderBy(asc(schema.campaigns.scheduledAt));
  }

  async updateSendProgress(
    businessId: string,
    campaignId: string,
    deltas: {
      successfulDelta?: number;
      failedDelta?: number;
      status?: CampaignStatus;
      sentAt?: Date | null;
    },
  ): Promise<Campaign | null> {
    const setPayload: Record<string, unknown> = {
      updatedAt: new Date(),
    };

    if (deltas.successfulDelta) {
      setPayload.successfulSends = sql`${schema.campaigns.successfulSends} + ${deltas.successfulDelta}`;
    }
    if (deltas.failedDelta) {
      setPayload.failedSends = sql`${schema.campaigns.failedSends} + ${deltas.failedDelta}`;
    }
    if (deltas.status !== undefined) {
      setPayload.status = deltas.status;
    }
    if (deltas.sentAt !== undefined) {
      setPayload.sentAt = deltas.sentAt;
    }

    const whereConditions = [
      eq(schema.campaigns.businessId, businessId),
      eq(schema.campaigns.id, campaignId),
    ];

    // TNY-026: If setting to completed, never overwrite a cancelled campaign
    if (deltas.status === 'completed') {
      whereConditions.push(ne(schema.campaigns.status, 'cancelled'));
    }

    const [updated] = await this.db
      .update(schema.campaigns)
      .set(setPayload)
      .where(and(...whereConditions))
      .returning();

    return updated ?? null;
  }

  async createPendingSends(
    sends: NewCampaignSend[],
    client: PostgresJsDatabase<typeof schema> = this.db,
  ): Promise<void> {
    if (sends.length === 0) {
      return;
    }

    const CHUNK_SIZE = 500;
    for (let i = 0; i < sends.length; i += CHUNK_SIZE) {
      const chunk = sends.slice(i, i + CHUNK_SIZE);
      await client
        .insert(schema.campaignSends)
        .values(chunk)
        .onConflictDoNothing({
          target: [schema.campaignSends.campaignId, schema.campaignSends.customerId],
        });
    }
  }

  async findSendById(businessId: string, sendId: string): Promise<CampaignSend | null> {
    const [send] = await this.db
      .select()
      .from(schema.campaignSends)
      .where(
        and(eq(schema.campaignSends.businessId, businessId), eq(schema.campaignSends.id, sendId)),
      )
      .limit(1);

    return send ?? null;
  }

  async listDeliverableSends(businessId: string, campaignId: string): Promise<CampaignSend[]> {
    const now = new Date();
    return this.db
      .select()
      .from(schema.campaignSends)
      .where(
        and(
          eq(schema.campaignSends.businessId, businessId),
          eq(schema.campaignSends.campaignId, campaignId),
          or(eq(schema.campaignSends.status, 'pending'), eq(schema.campaignSends.status, 'failed')),
          or(
            isNull(schema.campaignSends.nextAttemptAt),
            lte(schema.campaignSends.nextAttemptAt, now),
          ),
          sql`${schema.campaignSends.attemptCount} < ${schema.campaignSends.maxAttempts}`,
        ),
      )
      .orderBy(asc(schema.campaignSends.createdAt));
  }

  async claimDeliverableSends(
    businessId: string,
    campaignId: string,
    limit = 50,
  ): Promise<CampaignSend[]> {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      const staleThreshold = new Date(now.getTime() - 5 * 60 * 1000);

      const expiredPredicate = and(
        eq(schema.campaignSends.businessId, businessId),
        eq(schema.campaignSends.campaignId, campaignId),
        eq(schema.campaignSends.status, 'sending'),
        or(
          lte(schema.campaignSends.leaseExpiresAt, now),
          and(
            isNull(schema.campaignSends.leaseExpiresAt),
            or(
              lte(schema.campaignSends.claimedAt, staleThreshold),
              and(
                isNull(schema.campaignSends.claimedAt),
                lte(schema.campaignSends.createdAt, staleThreshold),
              ),
            ),
          ),
        ),
      );

      // Stale claim recovery (TNY-039):
      // Expired claims that already reached maxAttempts become terminal failed
      await tx
        .update(schema.campaignSends)
        .set({
          status: 'failed',
          errorMessage: 'Send lease expired and max attempts reached',
          claimedAt: null,
          claimToken: null,
          leaseExpiresAt: null,
        })
        .where(
          and(
            expiredPredicate,
            sql`${schema.campaignSends.attemptCount} >= ${schema.campaignSends.maxAttempts}`,
          ),
        );

      // Expired claims with attempts remaining reset to pending
      await tx
        .update(schema.campaignSends)
        .set({
          status: 'pending',
          claimedAt: null,
          claimToken: null,
          leaseExpiresAt: null,
        })
        .where(
          and(
            expiredPredicate,
            sql`${schema.campaignSends.attemptCount} < ${schema.campaignSends.maxAttempts}`,
          ),
        );

      // Claim deliverable rows (TNY-024)
      const rows = await tx
        .select()
        .from(schema.campaignSends)
        .where(
          and(
            eq(schema.campaignSends.businessId, businessId),
            eq(schema.campaignSends.campaignId, campaignId),
            or(
              eq(schema.campaignSends.status, 'pending'),
              eq(schema.campaignSends.status, 'failed'),
            ),
            or(
              isNull(schema.campaignSends.nextAttemptAt),
              lte(schema.campaignSends.nextAttemptAt, now),
            ),
            sql`${schema.campaignSends.attemptCount} < ${schema.campaignSends.maxAttempts}`,
          ),
        )
        .orderBy(asc(schema.campaignSends.createdAt))
        .limit(limit)
        .for('update', { skipLocked: true });

      if (rows.length === 0) {
        return [];
      }

      const leaseExpiresAt = new Date(now.getTime() + 5 * 60 * 1000);
      const claimed: CampaignSend[] = [];

      for (const row of rows) {
        const claimToken = generatePrefixedId('tok');
        const [updated] = await tx
          .update(schema.campaignSends)
          .set({
            status: 'sending',
            claimedAt: now,
            claimToken,
            leaseExpiresAt,
            attemptCount: sql`${schema.campaignSends.attemptCount} + 1`,
          })
          .where(
            and(
              eq(schema.campaignSends.businessId, businessId),
              eq(schema.campaignSends.id, row.id),
            ),
          )
          .returning();

        if (updated) {
          claimed.push(updated);
        }
      }

      return claimed;
    });
  }

  async renewSendLease(
    businessId: string,
    sendId: string,
    claimToken: string,
    newLeaseExpiresAt: Date,
  ): Promise<boolean> {
    const updated = await this.db
      .update(schema.campaignSends)
      .set({ leaseExpiresAt: newLeaseExpiresAt })
      .where(
        and(
          eq(schema.campaignSends.businessId, businessId),
          eq(schema.campaignSends.id, sendId),
          eq(schema.campaignSends.status, 'sending'),
          eq(schema.campaignSends.claimToken, claimToken),
        ),
      )
      .returning({ id: schema.campaignSends.id });

    return updated.length > 0;
  }

  async listSendingCampaigns(): Promise<Campaign[]> {
    return this.db.select().from(schema.campaigns).where(eq(schema.campaigns.status, 'sending'));
  }

  async hasRemainingWork(businessId: string, campaignId: string): Promise<boolean> {
    const [result] = await this.db
      .select({ remaining: count() })
      .from(schema.campaignSends)
      .where(
        and(
          eq(schema.campaignSends.businessId, businessId),
          eq(schema.campaignSends.campaignId, campaignId),
          or(
            inArray(schema.campaignSends.status, ['pending', 'sending']),
            and(
              eq(schema.campaignSends.status, 'failed'),
              sql`${schema.campaignSends.attemptCount} < ${schema.campaignSends.maxAttempts}`,
            ),
          ),
        ),
      );

    return (result ? Number(result.remaining) : 0) > 0;
  }

  async markSendSent(
    businessId: string,
    sendId: string,
    externalId?: string | null,
    sentAt: Date = new Date(),
    claimToken?: string,
  ): Promise<CampaignSend | null> {
    const conditions = [
      eq(schema.campaignSends.businessId, businessId),
      eq(schema.campaignSends.id, sendId),
      eq(schema.campaignSends.status, 'sending'),
    ];
    if (claimToken) {
      conditions.push(eq(schema.campaignSends.claimToken, claimToken));
    }

    const [updated] = await this.db
      .update(schema.campaignSends)
      .set({
        status: 'sent',
        externalId: externalId ?? null,
        errorMessage: null,
        sentAt,
        claimToken: null,
        leaseExpiresAt: null,
      })
      .where(and(...conditions))
      .returning();

    return updated ?? null;
  }

  async markSendAwaitingAction(
    businessId: string,
    sendId: string,
    actionUrl?: string | null,
    claimToken?: string,
  ): Promise<CampaignSend | null> {
    const conditions = [
      eq(schema.campaignSends.businessId, businessId),
      eq(schema.campaignSends.id, sendId),
      eq(schema.campaignSends.status, 'sending'),
    ];
    if (claimToken) {
      conditions.push(eq(schema.campaignSends.claimToken, claimToken));
    }

    const [updated] = await this.db
      .update(schema.campaignSends)
      .set({
        status: 'awaiting_manual_action',
        externalId: actionUrl ?? null,
        errorMessage: null,
        claimToken: null,
        leaseExpiresAt: null,
      })
      .where(and(...conditions))
      .returning();

    return updated ?? null;
  }

  async markSendFailed(
    businessId: string,
    sendId: string,
    errorMessage: string,
    exhaustAttempts = false,
    claimToken?: string,
  ): Promise<CampaignSend | null> {
    const conditions = [
      eq(schema.campaignSends.businessId, businessId),
      eq(schema.campaignSends.id, sendId),
    ];
    if (claimToken) {
      conditions.push(eq(schema.campaignSends.claimToken, claimToken));
    }

    const setPayload: Record<string, unknown> = {
      status: 'failed',
      errorMessage,
      claimToken: null,
      leaseExpiresAt: null,
    };
    if (exhaustAttempts) {
      setPayload.attemptCount = schema.campaignSends.maxAttempts;
    }
    const [updated] = await this.db
      .update(schema.campaignSends)
      .set(setPayload)
      .where(and(...conditions))
      .returning();

    return updated ?? null;
  }

  async transitionSendStatus(params: {
    externalId: string;
    toStatus: 'sent' | 'failed';
    errorMessage?: string | null;
  }): Promise<{ send: CampaignSend | null; transitioned: boolean }> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(schema.campaignSends)
        .where(eq(schema.campaignSends.externalId, params.externalId))
        .limit(1)
        .for('update');

      if (!existing) {
        return { send: null, transitioned: false };
      }

      if (params.toStatus === 'sent') {
        if (existing.status !== 'pending' && existing.status !== 'sending') {
          return { send: existing, transitioned: false };
        }

        const [updated] = await tx
          .update(schema.campaignSends)
          .set({
            status: 'sent',
            errorMessage: null,
            sentAt: new Date(),
            claimToken: null,
            leaseExpiresAt: null,
          })
          .where(
            and(
              eq(schema.campaignSends.id, existing.id),
              inArray(schema.campaignSends.status, ['pending', 'sending']),
            ),
          )
          .returning();

        if (updated) {
          await tx
            .update(schema.campaigns)
            .set({
              successfulSends: sql`${schema.campaigns.successfulSends} + 1`,
              updatedAt: new Date(),
            })
            .where(eq(schema.campaigns.id, existing.campaignId));
          return { send: updated, transitioned: true };
        }
      } else if (params.toStatus === 'failed') {
        if (existing.status === 'failed') {
          return { send: existing, transitioned: false };
        }

        const wasSent = existing.status === 'sent';
        const [updated] = await tx
          .update(schema.campaignSends)
          .set({
            status: 'failed',
            errorMessage: params.errorMessage || 'WhatsApp delivery failed',
            claimToken: null,
            leaseExpiresAt: null,
          })
          .where(
            and(
              eq(schema.campaignSends.id, existing.id),
              ne(schema.campaignSends.status, 'failed'),
            ),
          )
          .returning();

        if (updated) {
          await tx
            .update(schema.campaigns)
            .set({
              failedSends: sql`${schema.campaigns.failedSends} + 1`,
              ...(wasSent
                ? { successfulSends: sql`GREATEST(0, ${schema.campaigns.successfulSends} - 1)` }
                : {}),
              updatedAt: new Date(),
            })
            .where(eq(schema.campaigns.id, existing.campaignId));
          return { send: updated, transitioned: true };
        }
      }

      return { send: existing, transitioned: false };
    });
  }

  async reconcileCampaignCounters(
    businessId: string,
    campaignId: string,
  ): Promise<Campaign | null> {
    const [counts] = await this.db
      .select({
        successful: sql<number>`count(*) filter (where ${schema.campaignSends.status} = 'sent')::int`,
        failed: sql<number>`count(*) filter (where ${schema.campaignSends.status} = 'failed' and ${schema.campaignSends.attemptCount} >= ${schema.campaignSends.maxAttempts})::int`,
      })
      .from(schema.campaignSends)
      .where(
        and(
          eq(schema.campaignSends.businessId, businessId),
          eq(schema.campaignSends.campaignId, campaignId),
        ),
      );

    const successfulSends = counts ? Number(counts.successful) : 0;
    const failedSends = counts ? Number(counts.failed) : 0;

    const [updated] = await this.db
      .update(schema.campaigns)
      .set({
        successfulSends,
        failedSends,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.campaigns.businessId, businessId), eq(schema.campaigns.id, campaignId)))
      .returning();

    return updated ?? null;
  }

  async listSends(
    businessId: string,
    campaignId: string,
    filters: ListCampaignSendsFilter,
  ): Promise<{ items: CampaignSend[]; total: number }> {
    const conditions = [
      eq(schema.campaignSends.businessId, businessId),
      eq(schema.campaignSends.campaignId, campaignId),
    ];

    if (filters.status) {
      conditions.push(eq(schema.campaignSends.status, filters.status));
    }

    const whereClause = and(...conditions);
    const offset = (Math.max(1, filters.page) - 1) * filters.limit;

    const [countResult, items] = await Promise.all([
      this.db.select({ total: count() }).from(schema.campaignSends).where(whereClause),
      this.db
        .select()
        .from(schema.campaignSends)
        .where(whereClause)
        .orderBy(desc(schema.campaignSends.createdAt), asc(schema.campaignSends.id))
        .limit(filters.limit)
        .offset(offset),
    ]);

    const total = countResult[0] ? Number(countResult[0].total) : 0;
    return { items, total };
  }
}

export const campaignsRepository = new CampaignsRepository();
