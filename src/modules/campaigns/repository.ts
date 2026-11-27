import { eq, and, count, desc, asc, lte, inArray, sql, or, isNull, ne } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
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
      // Stale claim recovery: reset rows stuck in 'sending' for > 5 minutes back to 'pending'
      // TNY-025: Use claimedAt instead of createdAt (fallback to createdAt only if claimedAt is null)
      const staleThreshold = new Date(Date.now() - 5 * 60 * 1000);
      await tx
        .update(schema.campaignSends)
        .set({ status: 'pending', claimedAt: null })
        .where(
          and(
            eq(schema.campaignSends.businessId, businessId),
            eq(schema.campaignSends.campaignId, campaignId),
            eq(schema.campaignSends.status, 'sending'),
            or(
              lte(schema.campaignSends.claimedAt, staleThreshold),
              and(
                isNull(schema.campaignSends.claimedAt),
                lte(schema.campaignSends.createdAt, staleThreshold),
              ),
            ),
          ),
        );

      const now = new Date();
      // TNY-024: Only claim rows with status = 'pending' or retryable 'failed',
      // attemptCount < maxAttempts, and nextAttemptAt is null or in the past.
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

      const claimedIds = rows.map((r) => r.id);
      await tx
        .update(schema.campaignSends)
        .set({
          status: 'sending',
          claimedAt: now,
          attemptCount: sql`${schema.campaignSends.attemptCount} + 1`,
        })
        .where(
          and(
            eq(schema.campaignSends.businessId, businessId),
            inArray(schema.campaignSends.id, claimedIds),
          ),
        );

      return rows.map((r) => ({
        ...r,
        status: 'sending' as const,
        claimedAt: now,
        attemptCount: r.attemptCount + 1,
      }));
    });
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
  ): Promise<CampaignSend | null> {
    const [updated] = await this.db
      .update(schema.campaignSends)
      .set({
        status: 'sent',
        externalId: externalId ?? null,
        errorMessage: null,
        sentAt,
      })
      .where(
        and(eq(schema.campaignSends.businessId, businessId), eq(schema.campaignSends.id, sendId)),
      )
      .returning();

    return updated ?? null;
  }

  async markSendAwaitingAction(
    businessId: string,
    sendId: string,
    actionUrl?: string | null,
  ): Promise<CampaignSend | null> {
    const [updated] = await this.db
      .update(schema.campaignSends)
      .set({
        status: 'awaiting_manual_action',
        externalId: actionUrl ?? null,
        errorMessage: null,
      })
      .where(
        and(eq(schema.campaignSends.businessId, businessId), eq(schema.campaignSends.id, sendId)),
      )
      .returning();

    return updated ?? null;
  }

  async markSendFailed(
    businessId: string,
    sendId: string,
    errorMessage: string,
    exhaustAttempts = false,
  ): Promise<CampaignSend | null> {
    const setPayload: Record<string, unknown> = {
      status: 'failed',
      errorMessage,
    };
    if (exhaustAttempts) {
      setPayload.attemptCount = schema.campaignSends.maxAttempts;
    }
    const [updated] = await this.db
      .update(schema.campaignSends)
      .set(setPayload)
      .where(
        and(eq(schema.campaignSends.businessId, businessId), eq(schema.campaignSends.id, sendId)),
      )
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
