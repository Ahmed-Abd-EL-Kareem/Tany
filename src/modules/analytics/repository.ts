import {
  eq,
  and,
  or,
  gte,
  lte,
  gt,
  isNull,
  inArray,
  count,
  desc,
  asc,
  exists,
  sql,
  type SQL,
} from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type {
  BranchPerformanceItem,
  CustomerStats,
  DateWindow,
  InactiveCustomerItem,
  InactiveCustomersFilter,
  IntervalType,
  PaginatedInactiveCustomersResponse,
  PeriodTransactionStats,
  RawStaffProfileWithTransactions,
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

    const safeTimezone = timezone.replace(/'/g, "''");
    const dateTruncSql = sql<string>`to_char(date_trunc(${sql.raw(`'${interval}'`)}, ${schema.transactions.createdAt} AT TIME ZONE ${sql.raw(`'${safeTimezone}'`)}), 'YYYY-MM-DD')`;

    const rows = await this.db
      .select({
        bucketDate: dateTruncSql,
        visits: sql<number>`COALESCE(COUNT(CASE WHEN ${schema.transactions.type} IN ('stamp', 'redeem') THEN 1 END), 0)::int`,
        stamps: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transactions.type} = 'stamp' THEN ${schema.transactions.qty} WHEN ${schema.transactions.type} = 'void' THEN -${schema.transactions.qty} ELSE 0 END), 0)::int`,
        redemptions: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transactions.type} = 'redeem' THEN ${schema.transactions.qty} ELSE 0 END), 0)::int`,
      })
      .from(schema.transactions)
      .where(and(...conditions))
      .groupBy(sql`1`)
      .orderBy(sql`1`);

    return rows.map((r) => ({
      bucketDate: r.bucketDate,
      visits: Number(r.visits ?? 0),
      stamps: Math.max(0, Number(r.stamps ?? 0)),
      redemptions: Number(r.redemptions ?? 0),
    }));
  }

  async getInactiveCustomers(
    businessId: string,
    filter: InactiveCustomersFilter,
    branchIds?: string[],
    referenceDate: Date = new Date(),
  ): Promise<PaginatedInactiveCustomersResponse> {
    if (branchIds && branchIds.length === 0) {
      return { items: [], total: 0 };
    }

    const cutoffDate = new Date(
      referenceDate.getTime() - filter.inactiveDays * 24 * 60 * 60 * 1000,
    );

    const conditions: SQL[] = [
      eq(schema.customers.businessId, businessId),
      isNull(schema.customers.deletedAt),
      eq(schema.cards.businessId, businessId),
      eq(schema.programs.businessId, businessId),
      or(
        lte(schema.cards.lastVisitAt, cutoffDate),
        and(isNull(schema.cards.lastVisitAt), lte(schema.cards.createdAt, cutoffDate)),
      )!,
    ];

    if (filter.stampsToReward !== undefined) {
      conditions.push(
        and(
          lte(
            sql`${schema.programs.stampsRequired} - ${schema.cards.stamps}`,
            filter.stampsToReward,
          ),
          gt(
            sql`${schema.programs.stampsRequired} - ${schema.cards.stamps}`,
            0,
          ),
        )!,
      );
    }

    if (branchIds && branchIds.length > 0) {
      conditions.push(
        exists(
          this.db
            .select({ one: sql`1` })
            .from(schema.transactions)
            .where(
              and(
                eq(schema.transactions.cardId, schema.cards.id),
                inArray(schema.transactions.branchId, branchIds),
              ),
            ),
        ),
      );
    }

    const [countResult] = await this.db
      .select({ count: count() })
      .from(schema.cards)
      .innerJoin(schema.customers, eq(schema.cards.customerId, schema.customers.id))
      .innerJoin(schema.programs, eq(schema.cards.programId, schema.programs.id))
      .where(and(...conditions));

    const total = Number(countResult?.count ?? 0);
    if (total === 0) {
      return { items: [], total: 0 };
    }

    let orderBy: SQL;
    if (filter.sortBy === 'stamps') {
      orderBy =
        filter.sortOrder === 'desc'
          ? desc(schema.cards.stamps)
          : asc(schema.cards.stamps);
    } else if (filter.sortBy === 'name') {
      orderBy =
        filter.sortOrder === 'desc'
          ? desc(schema.customers.name)
          : asc(schema.customers.name);
    } else {
      const visitCoalesce = sql`COALESCE(${schema.cards.lastVisitAt}, ${schema.cards.createdAt})`;
      orderBy =
        filter.sortOrder === 'desc'
          ? desc(visitCoalesce)
          : asc(visitCoalesce);
    }

    const offset = (filter.page - 1) * filter.limit;

    const rows = await this.db
      .select({
        customerId: schema.customers.id,
        name: schema.customers.name,
        phone: schema.customers.phone,
        marketingConsent: schema.customers.marketingConsent,
        cardId: schema.cards.id,
        programId: schema.programs.id,
        programName: schema.programs.name,
        stamps: schema.cards.stamps,
        stampsRequired: schema.programs.stampsRequired,
        rewardsAvailable: schema.cards.rewardsAvailable,
        lastVisitAt: schema.cards.lastVisitAt,
        cardCreatedAt: schema.cards.createdAt,
      })
      .from(schema.cards)
      .innerJoin(schema.customers, eq(schema.cards.customerId, schema.customers.id))
      .innerJoin(schema.programs, eq(schema.cards.programId, schema.programs.id))
      .where(and(...conditions))
      .orderBy(orderBy)
      .limit(filter.limit)
      .offset(offset);

    const items: InactiveCustomerItem[] = rows.map((r) => {
      const lastActive = r.lastVisitAt ? new Date(r.lastVisitAt) : new Date(r.cardCreatedAt);
      const daysInactive = Math.max(
        0,
        Math.floor((referenceDate.getTime() - lastActive.getTime()) / (24 * 60 * 60 * 1000)),
      );
      const stampsToReward = Math.max(0, r.stampsRequired - r.stamps);

      return {
        customerId: r.customerId,
        name: r.name,
        phone: r.phone,
        marketingConsent: r.marketingConsent,
        cardId: r.cardId,
        programId: r.programId,
        programName: r.programName,
        stamps: r.stamps,
        stampsRequired: r.stampsRequired,
        stampsToReward,
        rewardsAvailable: r.rewardsAvailable,
        lastVisitAt: r.lastVisitAt ? r.lastVisitAt.toISOString() : null,
        daysInactive,
      };
    });

    return { items, total };
  }

  async getStaffPerformanceData(
    businessId: string,
    window: DateWindow,
    branchIds?: string[],
  ): Promise<RawStaffProfileWithTransactions[]> {
    if (branchIds && branchIds.length === 0) {
      return [];
    }

    const staffRows = await this.db
      .select({
        staffId: schema.user.id,
        name: schema.user.name,
        email: schema.user.email,
        role: schema.staffProfiles.role,
        branchIds: schema.staffProfiles.branchIds,
        isActive: schema.staffProfiles.isActive,
      })
      .from(schema.staffProfiles)
      .innerJoin(schema.user, eq(schema.staffProfiles.userId, schema.user.id))
      .where(eq(schema.staffProfiles.businessId, businessId));

    const eligibleStaff =
      branchIds && branchIds.length > 0
        ? staffRows.filter((s) => {
            const assigned = Array.isArray(s.branchIds) ? (s.branchIds as string[]) : [];
            return assigned.some((b) => branchIds.includes(b));
          })
        : staffRows;

    if (eligibleStaff.length === 0) {
      return [];
    }

    const txConditions = [
      eq(schema.transactions.businessId, businessId),
      gte(schema.transactions.createdAt, window.startDate),
      lte(schema.transactions.createdAt, window.endDate),
      inArray(
        schema.transactions.staffId,
        eligibleStaff.map((s) => s.staffId),
      ),
    ];

    if (branchIds && branchIds.length > 0) {
      txConditions.push(inArray(schema.transactions.branchId, branchIds));
    }

    const txRows = await this.db
      .select({
        staffId: schema.transactions.staffId,
        type: schema.transactions.type,
        qty: schema.transactions.qty,
        createdAt: schema.transactions.createdAt,
      })
      .from(schema.transactions)
      .where(and(...txConditions))
      .orderBy(asc(schema.transactions.createdAt));

    const txByStaff = new Map<string, Array<{ type: string; qty: number; createdAt: Date }>>();
    for (const tx of txRows) {
      const list = txByStaff.get(tx.staffId) ?? [];
      list.push({
        type: tx.type,
        qty: tx.qty,
        createdAt: tx.createdAt,
      });
      txByStaff.set(tx.staffId, list);
    }

    return eligibleStaff.map((s) => ({
      staffId: s.staffId,
      name: s.name,
      email: s.email,
      role: s.role,
      branchIds: Array.isArray(s.branchIds) ? (s.branchIds as string[]) : [],
      isActive: s.isActive,
      transactions: txByStaff.get(s.staffId) ?? [],
    }));
  }

  async getRewardStatisticsData(
    businessId: string,
    window: DateWindow,
    branchIds?: string[],
  ): Promise<{
    programs: Array<{ id: string; name: string }>;
    txStats: Map<string, { rewardsIssued: number; rewardsRedeemed: number; visits: number }>;
    outstandingStats: Map<string, number>;
  }> {
    if (branchIds && branchIds.length === 0) {
      return {
        programs: [],
        txStats: new Map(),
        outstandingStats: new Map(),
      };
    }

    const programsList = await this.db
      .select({
        id: schema.programs.id,
        name: schema.programs.name,
      })
      .from(schema.programs)
      .where(eq(schema.programs.businessId, businessId))
      .orderBy(asc(schema.programs.createdAt));

    const txConditions: SQL[] = [
      eq(schema.transactions.businessId, businessId),
      gte(schema.transactions.createdAt, window.startDate),
      lte(schema.transactions.createdAt, window.endDate),
    ];

    if (branchIds && branchIds.length > 0) {
      txConditions.push(inArray(schema.transactions.branchId, branchIds));
    }

    const txRows = await this.db
      .select({
        programId: schema.cards.programId,
        rewardsIssued: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transactions.type} = 'stamp' THEN COALESCE((${schema.transactions.metadata}->>'rewardsEarned')::int, 0) WHEN ${schema.transactions.type} = 'void' THEN -COALESCE((${schema.transactions.metadata}->>'reversedRewards')::int, 0) ELSE 0 END), 0)::int`,
        rewardsRedeemed: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transactions.type} = 'redeem' THEN ${schema.transactions.qty} ELSE 0 END), 0)::int`,
        visits: sql<number>`COALESCE(COUNT(CASE WHEN ${schema.transactions.type} IN ('stamp', 'redeem') THEN 1 END), 0)::int`,
      })
      .from(schema.transactions)
      .innerJoin(schema.cards, eq(schema.transactions.cardId, schema.cards.id))
      .where(and(...txConditions))
      .groupBy(schema.cards.programId);

    const txStats = new Map<
      string,
      { rewardsIssued: number; rewardsRedeemed: number; visits: number }
    >();
    for (const r of txRows) {
      txStats.set(r.programId, {
        rewardsIssued: Math.max(0, Number(r.rewardsIssued ?? 0)),
        rewardsRedeemed: Math.max(0, Number(r.rewardsRedeemed ?? 0)),
        visits: Number(r.visits ?? 0),
      });
    }

    const cardConditions: SQL[] = [
      eq(schema.cards.businessId, businessId),
    ];

    if (branchIds && branchIds.length > 0) {
      cardConditions.push(
        exists(
          this.db
            .select({ one: sql`1` })
            .from(schema.transactions)
            .where(
              and(
                eq(schema.transactions.cardId, schema.cards.id),
                eq(schema.transactions.businessId, businessId),
                inArray(schema.transactions.branchId, branchIds),
              ),
            ),
        ),
      );
    }

    const outstandingRows = await this.db
      .select({
        programId: schema.cards.programId,
        rewardsOutstanding: sql<number>`COALESCE(SUM(${schema.cards.rewardsAvailable}), 0)::int`,
      })
      .from(schema.cards)
      .where(and(...cardConditions))
      .groupBy(schema.cards.programId);

    const outstandingStats = new Map<string, number>();
    for (const r of outstandingRows) {
      outstandingStats.set(
        r.programId,
        Math.max(0, Number(r.rewardsOutstanding ?? 0)),
      );
    }

    return {
      programs: programsList,
      txStats,
      outstandingStats,
    };
  }

  async getBranchComparisonData(
    businessId: string,
    window: DateWindow,
  ): Promise<BranchPerformanceItem[]> {
    const branchList = await this.db
      .select({
        id: schema.branches.id,
        name: schema.branches.name,
        address: schema.branches.address,
        isActive: schema.branches.isActive,
      })
      .from(schema.branches)
      .where(eq(schema.branches.businessId, businessId))
      .orderBy(asc(schema.branches.createdAt));

    const txConditions = [
      eq(schema.transactions.businessId, businessId),
      gte(schema.transactions.createdAt, window.startDate),
      lte(schema.transactions.createdAt, window.endDate),
    ];

    const txRows = await this.db
      .select({
        branchId: schema.transactions.branchId,
        customers: sql<number>`COALESCE(COUNT(DISTINCT ${schema.cards.customerId}), 0)::int`,
        visits: sql<number>`COALESCE(COUNT(CASE WHEN ${schema.transactions.type} IN ('stamp', 'redeem') THEN 1 END), 0)::int`,
        stampsIssued: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transactions.type} = 'stamp' THEN ${schema.transactions.qty} ELSE 0 END), 0)::int`,
        stampsVoided: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transactions.type} = 'void' THEN ${schema.transactions.qty} ELSE 0 END), 0)::int`,
        redemptions: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transactions.type} = 'redeem' THEN ${schema.transactions.qty} ELSE 0 END), 0)::int`,
      })
      .from(schema.transactions)
      .innerJoin(schema.cards, eq(schema.transactions.cardId, schema.cards.id))
      .where(and(...txConditions))
      .groupBy(schema.transactions.branchId);

    const statsByBranch = new Map<
      string,
      {
        customers: number;
        visits: number;
        stampsIssued: number;
        stampsVoided: number;
        redemptions: number;
      }
    >();

    for (const r of txRows) {
      statsByBranch.set(r.branchId, {
        customers: Number(r.customers ?? 0),
        visits: Number(r.visits ?? 0),
        stampsIssued: Number(r.stampsIssued ?? 0),
        stampsVoided: Number(r.stampsVoided ?? 0),
        redemptions: Number(r.redemptions ?? 0),
      });
    }

    return branchList.map((b) => {
      const stats = statsByBranch.get(b.id) ?? {
        customers: 0,
        visits: 0,
        stampsIssued: 0,
        stampsVoided: 0,
        redemptions: 0,
      };

      const netStamps = Math.max(0, stats.stampsIssued - stats.stampsVoided);

      return {
        branchId: b.id,
        name: b.name,
        address: b.address,
        isActive: b.isActive,
        customers: stats.customers,
        visits: stats.visits,
        stampsIssued: stats.stampsIssued,
        stampsVoided: stats.stampsVoided,
        netStamps,
        redemptions: stats.redemptions,
      };
    });
  }
}

export const analyticsRepository = new AnalyticsRepository();
