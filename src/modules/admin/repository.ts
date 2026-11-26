import { eq, and, or, ilike, desc, count, sql, sum } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type {
  AdminBusinessSummaryDto,
  AdminBusinessDetailsDto,
  ListAdminBusinessesFilter,
  ListAdminAuditLogsFilter,
  PlatformStatsOverviewDto,
} from './types.js';
import type { AuditLog } from '@/db/schema/audit.js';

export interface AdminRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class AdminRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: AdminRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async listBusinesses(
    filter: ListAdminBusinessesFilter,
  ): Promise<{ items: AdminBusinessSummaryDto[]; total: number }> {
    const conditions = [];

    if (filter.status) {
      conditions.push(eq(schema.businesses.status, filter.status));
    }

    if (filter.search) {
      const searchPattern = `%${filter.search}%`;
      conditions.push(
        or(
          ilike(schema.businesses.name, searchPattern),
          ilike(schema.businesses.slug, searchPattern),
          ilike(schema.businesses.contactEmail, searchPattern),
          ilike(schema.businesses.contactPhone, searchPattern),
        ),
      );
    }

    if (filter.planSlug) {
      const matchingSubs = this.db
        .select({ businessId: schema.subscriptions.businessId })
        .from(schema.subscriptions)
        .innerJoin(schema.plans, eq(schema.subscriptions.planId, schema.plans.id))
        .where(eq(schema.plans.slug, filter.planSlug));

      conditions.push(sql`${schema.businesses.id} IN (${matchingSubs})`);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countResult] = await this.db
      .select({ total: count() })
      .from(schema.businesses)
      .where(whereClause);

    const total = countResult ? Number(countResult.total) : 0;
    const offset = (Math.max(1, filter.page) - 1) * filter.limit;

    const rows = await this.db
      .select()
      .from(schema.businesses)
      .where(whereClause)
      .orderBy(desc(schema.businesses.createdAt))
      .limit(filter.limit)
      .offset(offset);

    const items: AdminBusinessSummaryDto[] = await Promise.all(
      rows.map(async (biz) => {
        // Owner lookup
        const [ownerRecord] = await this.db
          .select({
            id: schema.user.id,
            name: schema.user.name,
            email: schema.user.email,
          })
          .from(schema.member)
          .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
          .where(and(eq(schema.member.organizationId, biz.id), eq(schema.member.role, 'owner')))
          .limit(1);

        // Subscription lookup
        const [subRecord] = await this.db
          .select({
            id: schema.subscriptions.id,
            status: schema.subscriptions.status,
            startsAt: schema.subscriptions.startsAt,
            expiresAt: schema.subscriptions.expiresAt,
            planId: schema.plans.id,
            planName: schema.plans.name,
            planSlug: schema.plans.slug,
            planPriceEgp: schema.plans.priceEgp,
          })
          .from(schema.subscriptions)
          .innerJoin(schema.plans, eq(schema.subscriptions.planId, schema.plans.id))
          .where(eq(schema.subscriptions.businessId, biz.id))
          .limit(1);

        // Counts
        const [[bCount], [sCount], [pCount], [cCount]] = await Promise.all([
          this.db
            .select({ total: count() })
            .from(schema.branches)
            .where(eq(schema.branches.businessId, biz.id)),
          this.db
            .select({ total: count() })
            .from(schema.staffProfiles)
            .where(eq(schema.staffProfiles.businessId, biz.id)),
          this.db
            .select({ total: count() })
            .from(schema.programs)
            .where(eq(schema.programs.businessId, biz.id)),
          this.db
            .select({ total: count() })
            .from(schema.customers)
            .where(eq(schema.customers.businessId, biz.id)),
        ]);

        return {
          id: biz.id,
          name: biz.name,
          slug: biz.slug,
          status: biz.status,
          locale: biz.locale,
          contactEmail: biz.contactEmail,
          contactPhone: biz.contactPhone,
          createdAt: biz.createdAt.toISOString(),
          updatedAt: biz.updatedAt.toISOString(),
          owner: ownerRecord
            ? {
                id: ownerRecord.id,
                name: ownerRecord.name,
                email: ownerRecord.email,
              }
            : null,
          subscription: subRecord
            ? {
                id: subRecord.id,
                status: subRecord.status,
                startsAt: subRecord.startsAt.toISOString(),
                expiresAt: subRecord.expiresAt ? subRecord.expiresAt.toISOString() : null,
                plan: {
                  id: subRecord.planId,
                  name: subRecord.planName,
                  slug: subRecord.planSlug,
                  priceEgp: subRecord.planPriceEgp,
                },
              }
            : null,
          metrics: {
            branchesCount: bCount ? Number(bCount.total) : 0,
            staffCount: sCount ? Number(sCount.total) : 0,
            programsCount: pCount ? Number(pCount.total) : 0,
            customersCount: cCount ? Number(cCount.total) : 0,
          },
        };
      }),
    );

    return { items, total };
  }

  async getBusinessDetails(businessId: string): Promise<AdminBusinessDetailsDto | null> {
    const [biz] = await this.db
      .select()
      .from(schema.businesses)
      .where(eq(schema.businesses.id, businessId))
      .limit(1);

    if (!biz) {
      return null;
    }

    // Owner lookup
    const [ownerRecord] = await this.db
      .select({
        id: schema.user.id,
        name: schema.user.name,
        email: schema.user.email,
      })
      .from(schema.member)
      .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
      .where(and(eq(schema.member.organizationId, biz.id), eq(schema.member.role, 'owner')))
      .limit(1);

    // Full subscription lookup
    const [subRecord] = await this.db
      .select({
        sub: schema.subscriptions,
        plan: schema.plans,
      })
      .from(schema.subscriptions)
      .innerJoin(schema.plans, eq(schema.subscriptions.planId, schema.plans.id))
      .where(eq(schema.subscriptions.businessId, biz.id))
      .limit(1);

    // Counts
    const [
      [branchesTotalRes],
      [branchesActiveRes],
      [staffTotalRes],
      [staffActiveRes],
      [programsTotalRes],
      [programsPublishedRes],
      [customersCountRes],
      [cardsCountRes],
      [transactionsCountRes],
    ] = await Promise.all([
      this.db
        .select({ total: count() })
        .from(schema.branches)
        .where(eq(schema.branches.businessId, biz.id)),
      this.db
        .select({ total: count() })
        .from(schema.branches)
        .where(and(eq(schema.branches.businessId, biz.id), eq(schema.branches.isActive, true))),
      this.db
        .select({ total: count() })
        .from(schema.staffProfiles)
        .where(eq(schema.staffProfiles.businessId, biz.id)),
      this.db
        .select({ total: count() })
        .from(schema.staffProfiles)
        .where(
          and(eq(schema.staffProfiles.businessId, biz.id), eq(schema.staffProfiles.isActive, true)),
        ),
      this.db
        .select({ total: count() })
        .from(schema.programs)
        .where(eq(schema.programs.businessId, biz.id)),
      this.db
        .select({ total: count() })
        .from(schema.programs)
        .where(
          and(eq(schema.programs.businessId, biz.id), eq(schema.programs.status, 'published')),
        ),
      this.db
        .select({ total: count() })
        .from(schema.customers)
        .where(eq(schema.customers.businessId, biz.id)),
      this.db
        .select({ total: count() })
        .from(schema.cards)
        .where(eq(schema.cards.businessId, biz.id)),
      this.db
        .select({ total: count() })
        .from(schema.transactions)
        .where(eq(schema.transactions.businessId, biz.id)),
    ]);

    const branchesTotal = branchesTotalRes ? Number(branchesTotalRes.total) : 0;
    const branchesActive = branchesActiveRes ? Number(branchesActiveRes.total) : 0;
    const staffTotal = staffTotalRes ? Number(staffTotalRes.total) : 0;
    const staffActive = staffActiveRes ? Number(staffActiveRes.total) : 0;
    const programsTotal = programsTotalRes ? Number(programsTotalRes.total) : 0;
    const programsPublished = programsPublishedRes ? Number(programsPublishedRes.total) : 0;
    const customersCount = customersCountRes ? Number(customersCountRes.total) : 0;
    const cardsCount = cardsCountRes ? Number(cardsCountRes.total) : 0;
    const transactionsCount = transactionsCountRes ? Number(transactionsCountRes.total) : 0;

    return {
      id: biz.id,
      name: biz.name,
      slug: biz.slug,
      status: biz.status,
      locale: biz.locale,
      contactEmail: biz.contactEmail,
      contactPhone: biz.contactPhone,
      createdAt: biz.createdAt.toISOString(),
      updatedAt: biz.updatedAt.toISOString(),
      owner: ownerRecord
        ? {
            id: ownerRecord.id,
            name: ownerRecord.name,
            email: ownerRecord.email,
          }
        : null,
      subscription: subRecord
        ? {
            id: subRecord.sub.id,
            status: subRecord.sub.status,
            startsAt: subRecord.sub.startsAt.toISOString(),
            expiresAt: subRecord.sub.expiresAt ? subRecord.sub.expiresAt.toISOString() : null,
            plan: {
              id: subRecord.plan.id,
              name: subRecord.plan.name,
              slug: subRecord.plan.slug,
              priceEgp: subRecord.plan.priceEgp,
            },
          }
        : null,
      metrics: {
        branchesCount: branchesTotal,
        staffCount: staffTotal,
        programsCount: programsTotal,
        customersCount,
      },
      branches: {
        total: branchesTotal,
        active: branchesActive,
      },
      staff: {
        total: staffTotal,
        active: staffActive,
      },
      programs: {
        total: programsTotal,
        published: programsPublished,
      },
      cardsCount,
      transactionsCount,
      fullSubscription: subRecord
        ? {
            ...subRecord.sub,
            plan: subRecord.plan,
          }
        : null,
    };
  }

  async listAuditLogs(
    filter: ListAdminAuditLogsFilter,
  ): Promise<{ items: AuditLog[]; total: number }> {
    const conditions = [];

    if (filter.businessId) {
      conditions.push(eq(schema.auditLogs.businessId, filter.businessId));
    }

    if (filter.action) {
      conditions.push(eq(schema.auditLogs.action, filter.action));
    }

    if (filter.actorId) {
      conditions.push(eq(schema.auditLogs.actorId, filter.actorId));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countResult] = await this.db
      .select({ total: count() })
      .from(schema.auditLogs)
      .where(whereClause);

    const total = countResult ? Number(countResult.total) : 0;
    const offset = (Math.max(1, filter.page) - 1) * filter.limit;

    const items = await this.db
      .select()
      .from(schema.auditLogs)
      .where(whereClause)
      .orderBy(desc(schema.auditLogs.createdAt))
      .limit(filter.limit)
      .offset(offset);

    return { items, total };
  }

  async getPlatformOverviewStats(): Promise<PlatformStatsOverviewDto> {
    // 1. Businesses counts
    const [[bizTotalRes], [bizActiveRes], [bizSuspendedRes]] = await Promise.all([
      this.db.select({ total: count() }).from(schema.businesses),
      this.db
        .select({ total: count() })
        .from(schema.businesses)
        .where(eq(schema.businesses.status, 'active')),
      this.db
        .select({ total: count() })
        .from(schema.businesses)
        .where(eq(schema.businesses.status, 'suspended')),
    ]);

    // 2. Subscriptions counts by status
    const [
      [subTotalRes],
      [subTrialRes],
      [subActiveRes],
      [subGraceRes],
      [subExpiredRes],
      [subCancelledRes],
    ] = await Promise.all([
      this.db.select({ total: count() }).from(schema.subscriptions),
      this.db
        .select({ total: count() })
        .from(schema.subscriptions)
        .where(eq(schema.subscriptions.status, 'trial')),
      this.db
        .select({ total: count() })
        .from(schema.subscriptions)
        .where(eq(schema.subscriptions.status, 'active')),
      this.db
        .select({ total: count() })
        .from(schema.subscriptions)
        .where(eq(schema.subscriptions.status, 'grace')),
      this.db
        .select({ total: count() })
        .from(schema.subscriptions)
        .where(eq(schema.subscriptions.status, 'expired')),
      this.db
        .select({ total: count() })
        .from(schema.subscriptions)
        .where(eq(schema.subscriptions.status, 'cancelled')),
    ]);

    // 3. Revenue / MRR calculation for active subscriptions
    const activeSubs = await this.db
      .select({
        priceEgp: schema.plans.priceEgp,
        billingPeriod: schema.plans.billingPeriod,
      })
      .from(schema.subscriptions)
      .innerJoin(schema.plans, eq(schema.subscriptions.planId, schema.plans.id))
      .where(eq(schema.subscriptions.status, 'active'));

    let mrrEgp = 0;
    let activePaidSubscriptionsCount = 0;

    for (const sub of activeSubs) {
      if (sub.priceEgp > 0) {
        activePaidSubscriptionsCount++;
        if (sub.billingPeriod === 'yearly') {
          mrrEgp += Math.round(sub.priceEgp / 12);
        } else {
          mrrEgp += sub.priceEgp;
        }
      }
    }

    // 4. Loyalty platform totals
    const [[programsRes], [customersRes], [cardsRes], [stampsRes], [redeemsRes]] =
      await Promise.all([
        this.db.select({ total: count() }).from(schema.programs),
        this.db.select({ total: count() }).from(schema.customers),
        this.db.select({ total: count() }).from(schema.cards),
        this.db
          .select({ total: sum(schema.transactions.qty) })
          .from(schema.transactions)
          .where(eq(schema.transactions.type, 'stamp')),
        this.db
          .select({ total: count() })
          .from(schema.transactions)
          .where(eq(schema.transactions.type, 'redeem')),
      ]);

    return {
      businesses: {
        total: bizTotalRes ? Number(bizTotalRes.total) : 0,
        active: bizActiveRes ? Number(bizActiveRes.total) : 0,
        suspended: bizSuspendedRes ? Number(bizSuspendedRes.total) : 0,
      },
      subscriptions: {
        total: subTotalRes ? Number(subTotalRes.total) : 0,
        trial: subTrialRes ? Number(subTrialRes.total) : 0,
        active: subActiveRes ? Number(subActiveRes.total) : 0,
        grace: subGraceRes ? Number(subGraceRes.total) : 0,
        expired: subExpiredRes ? Number(subExpiredRes.total) : 0,
        cancelled: subCancelledRes ? Number(subCancelledRes.total) : 0,
      },
      revenue: {
        mrrEgp,
        activePaidSubscriptionsCount,
      },
      loyalty: {
        totalPrograms: programsRes ? Number(programsRes.total) : 0,
        totalCustomers: customersRes ? Number(customersRes.total) : 0,
        totalCards: cardsRes ? Number(cardsRes.total) : 0,
        totalStampsIssued: stampsRes && stampsRes.total ? Number(stampsRes.total) : 0,
        totalRewardsRedeemed: redeemsRes ? Number(redeemsRes.total) : 0,
      },
    };
  }
}

export const adminRepository = new AdminRepository();
