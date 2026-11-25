import { eq, and, count, desc } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { Campaign, NewCampaign, CampaignStatus } from '@/db/schema/campaigns.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface ListCampaignsFilter {
  status?: CampaignStatus;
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
      .where(
        and(eq(schema.campaigns.businessId, businessId), eq(schema.campaigns.id, campaignId)),
      )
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
      .where(
        and(eq(schema.campaigns.businessId, businessId), eq(schema.campaigns.id, campaignId)),
      )
      .returning();

    return updated ?? null;
  }

  async delete(businessId: string, campaignId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(schema.campaigns)
      .where(
        and(eq(schema.campaigns.businessId, businessId), eq(schema.campaigns.id, campaignId)),
      )
      .returning({ id: schema.campaigns.id });

    return deleted.length > 0;
  }
}

export const campaignsRepository = new CampaignsRepository();
