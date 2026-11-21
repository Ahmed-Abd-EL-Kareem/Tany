import { eq, and, gte, lte, isNull, inArray, count, sql } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type {
  CustomerStats,
  DateWindow,
  IntervalType,
  PeriodTransactionStats,
} from './types.js';

export interface AnalyticsRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class AnalyticsRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: AnalyticsRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async getTransactionStats(
    businessId: string,
    window: DateWindow,
    branchIds?: string[],
  ): Promise<PeriodTransactionStats> {
    if (branchIds && branchIds.length === 0) {
      return {
        stampsIssued: 0,
        stampsVoided: 0,
        redemptions: 0,
        visits: 0,
      };
    }

    const conditions = [
      eq(schema.transactions.businessId, businessId),
      gte(schema.transactions.createdAt, window.startDate),
      lte(schema.transactions.createdAt, window.endDate),
    ];

    if (branchIds && branchIds.length > 0) {
      conditions.push(inArray(schema.transactions.branchId, branchIds));
    }

    const [result] = await this.db
      .select({
        stampsIssued: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transactions.type} = 'stamp' THEN ${schema.transactions.qty} ELSE 0 END), 0)::int`,
        stampsVoided: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transactions.type} = 'void' THEN ${schema.transactions.qty} ELSE 0 END), 0)::int`,
        redemptions: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transactions.type} = 'redeem' THEN ${schema.transactions.qty} ELSE 0 END), 0)::int`,
        visits: sql<number>`COALESCE(COUNT(CASE WHEN ${schema.transactions.type} IN ('stamp', 'redeem') THEN 1 END), 0)::int`,
      })
      .from(schema.transactions)
      .where(and(...conditions));

    return {
      stampsIssued: Number(result?.stampsIssued ?? 0),
      stampsVoided: Number(result?.stampsVoided ?? 0),
      redemptions: Number(result?.redemptions ?? 0),
      visits: Number(result?.visits ?? 0),
    };
  }

  async getCustomerStats(
    businessId: string,
    window: DateWindow,
    branchIds?: string[],
  ): Promise<CustomerStats> {
    if (branchIds && branchIds.length === 0) {
      return {
        totalCustomers: 0,
        newCustomers: 0,
      };
    }

    // When no branch filter is active, aggregate directly from customers table
    if (!branchIds || branchIds.length === 0) {
      const [totalResult] = await this.db
        .select({ count: count() })
        .from(schema.customers)
        .where(
          and(
            eq(schema.customers.businessId, businessId),
            lte(schema.customers.createdAt, window.endDate),
            isNull(schema.customers.deletedAt),
          ),
        );

      const [newResult] = await this.db
        .select({ count: count() })
        .from(schema.customers)
        .where(
          and(
            eq(schema.customers.businessId, businessId),
            gte(schema.customers.createdAt, window.startDate),
            lte(schema.customers.createdAt, window.endDate),
            isNull(schema.customers.deletedAt),
          ),
        );

      return {
        totalCustomers: Number(totalResult?.count ?? 0),
        newCustomers: Number(newResult?.count ?? 0),
      };
    }

    // When filtered by branch, aggregate distinct customers who engaged in that branch
    const [totalResult] = await this.db
      .select({
        count: sql<number>`COALESCE(COUNT(DISTINCT ${schema.cards.customerId}), 0)::int`,
      })
      .from(schema.transactions)
      .innerJoin(schema.cards, eq(schema.transactions.cardId, schema.cards.id))
      .where(
        and(
          eq(schema.transactions.businessId, businessId),
          inArray(schema.transactions.branchId, branchIds),
          lte(schema.transactions.createdAt, window.endDate),
        ),
      );

    const [newResult] = await this.db
      .select({
        count: sql<number>`COALESCE(COUNT(DISTINCT ${schema.cards.customerId}), 0)::int`,
      })
      .from(schema.transactions)
      .innerJoin(schema.cards, eq(schema.transactions.cardId, schema.cards.id))
      .innerJoin(schema.customers, eq(schema.cards.customerId, schema.customers.id))
      .where(
        and(
          eq(schema.transactions.businessId, businessId),
          inArray(schema.transactions.branchId, branchIds),
          gte(schema.customers.createdAt, window.startDate),
          lte(schema.customers.createdAt, window.endDate),
          isNull(schema.customers.deletedAt),
        ),
      );

    return {
      totalCustomers: Number(totalResult?.count ?? 0),
      newCustomers: Number(newResult?.count ?? 0),
    };
  }

  async getVisitsTimeSeries(
    businessId: string,
    window: DateWindow,
    interval: IntervalType,
    timezone: string,
    branchIds?: string[],
  ): Promise<Array<{ bucketDate: string; visits: number; stamps: number; redemptions: number }>> {
    if (branchIds && branchIds.length === 0) {
      return [];
    }

    const conditions = [
      eq(schema.transactions.businessId, businessId),
      gte(schema.transactions.createdAt, window.startDate),
      lte(schema.transactions.createdAt, window.endDate),
    ];

    if (branchIds && branchIds.length > 0) {
      conditions.push(inArray(schema.transactions.branchId, branchIds));
    }

    const dateTruncSql = sql<string>`to_char(date_trunc(${sql.raw(`'${interval}'`)}, ${schema.transactions.createdAt} AT TIME ZONE ${timezone}), 'YYYY-MM-DD')`;

    const rows = await this.db
      .select({
        bucketDate: dateTruncSql,
        visits: sql<number>`COALESCE(COUNT(CASE WHEN ${schema.transactions.type} IN ('stamp', 'redeem') THEN 1 END), 0)::int`,
        stamps: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transactions.type} = 'stamp' THEN ${schema.transactions.qty} WHEN ${schema.transactions.type} = 'void' THEN -${schema.transactions.qty} ELSE 0 END), 0)::int`,
        redemptions: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transactions.type} = 'redeem' THEN ${schema.transactions.qty} ELSE 0 END), 0)::int`,
      })
      .from(schema.transactions)
      .where(and(...conditions))
      .groupBy(dateTruncSql)
      .orderBy(dateTruncSql);

    return rows.map((r) => ({
      bucketDate: r.bucketDate,
      visits: Number(r.visits ?? 0),
      stamps: Math.max(0, Number(r.stamps ?? 0)),
      redemptions: Number(r.redemptions ?? 0),
    }));
  }
}

export const analyticsRepository = new AnalyticsRepository();
