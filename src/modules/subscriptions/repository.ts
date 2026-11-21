import { eq, and, count, not, desc, lte, isNotNull, inArray } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type {
  Plan,
  NewPlan,
  Subscription,
  NewSubscription,
} from '@/db/schema/subscriptions.js';
import type { SubscriptionWithPlan } from './types.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface SubscriptionsRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class SubscriptionsRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: SubscriptionsRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async findBusinessById(businessId: string): Promise<schema.Business | null> {
    const [biz] = await this.db
      .select()
      .from(schema.businesses)
      .where(eq(schema.businesses.id, businessId))
      .limit(1);

    return biz ?? null;
  }

  async findPlanById(id: string): Promise<Plan | null> {
    const [plan] = await this.db
      .select()
      .from(schema.plans)
      .where(eq(schema.plans.id, id))
      .limit(1);

    return plan ?? null;
  }

  async findPlanBySlug(slug: string): Promise<Plan | null> {
    const [plan] = await this.db
      .select()
      .from(schema.plans)
      .where(eq(schema.plans.slug, slug))
      .limit(1);

    return plan ?? null;
  }

  async findDefaultTrialPlan(): Promise<Plan | null> {
    const [trialPlan] = await this.db
      .select()
      .from(schema.plans)
      .where(and(eq(schema.plans.isTrial, true), eq(schema.plans.isActive, true)))
      .orderBy(desc(schema.plans.createdAt))
      .limit(1);

    if (trialPlan) {
      return trialPlan;
    }

    // Fallback: search by slug 'trial'
    const [slugPlan] = await this.db
      .select()
      .from(schema.plans)
      .where(and(eq(schema.plans.slug, 'trial'), eq(schema.plans.isActive, true)))
      .limit(1);

    return slugPlan ?? null;
  }

  async listPlans(options?: { isActive?: boolean }): Promise<Plan[]> {
    const conditions = [];

    if (options?.isActive !== undefined) {
      conditions.push(eq(schema.plans.isActive, options.isActive));
    }

    const query = this.db
      .select()
      .from(schema.plans)
      .orderBy(schema.plans.priceEgp, schema.plans.createdAt);

    if (conditions.length > 0) {
      return query.where(and(...conditions));
    }

    return query;
  }

  async createPlan(data: NewPlan): Promise<Plan> {
    const [created] = await this.db.insert(schema.plans).values(data).returning();
    return created;
  }

  async updatePlan(id: string, data: Partial<NewPlan>): Promise<Plan | null> {
    const [updated] = await this.db
      .update(schema.plans)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(eq(schema.plans.id, id))
      .returning();

    return updated ?? null;
  }

  async deletePlan(id: string): Promise<boolean> {
    const result = await this.db.delete(schema.plans).where(eq(schema.plans.id, id)).returning();
    return result.length > 0;
  }

  async countSubscriptionsByPlanId(planId: string): Promise<number> {
    const [result] = await this.db
      .select({ count: count() })
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.planId, planId));

    return Number(result?.count ?? 0);
  }

  async clearOtherTrialPlans(exceptPlanId: string): Promise<void> {
    await this.db
      .update(schema.plans)
      .set({ isTrial: false, updatedAt: new Date() })
      .where(and(eq(schema.plans.isTrial, true), not(eq(schema.plans.id, exceptPlanId))));
  }

  async findSubscriptionByBusinessId(businessId: string): Promise<Subscription | null> {
    const [sub] = await this.db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.businessId, businessId))
      .limit(1);

    return sub ?? null;
  }

  async findSubscriptionWithPlanByBusinessId(
    businessId: string,
  ): Promise<SubscriptionWithPlan | null> {
    const rows = await this.db
      .select({
        subscription: schema.subscriptions,
        plan: schema.plans,
      })
      .from(schema.subscriptions)
      .innerJoin(schema.plans, eq(schema.subscriptions.planId, schema.plans.id))
      .where(eq(schema.subscriptions.businessId, businessId))
      .limit(1);

    if (rows.length === 0) return null;
    const { subscription, plan } = rows[0];
    return {
      ...subscription,
      plan,
    };
  }

  async createSubscription(data: NewSubscription): Promise<Subscription> {
    const [created] = await this.db.insert(schema.subscriptions).values(data).returning();
    return created;
  }

  async updateSubscription(
    id: string,
    data: Partial<NewSubscription>,
  ): Promise<Subscription | null> {
    const [updated] = await this.db
      .update(schema.subscriptions)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(eq(schema.subscriptions.id, id))
      .returning();

    return updated ?? null;
  }

  async findSubscriptionsForExpiryCheck(now: Date): Promise<Subscription[]> {
    return this.db
      .select()
      .from(schema.subscriptions)
      .where(
        and(
          inArray(schema.subscriptions.status, ['trial', 'active', 'grace']),
          isNotNull(schema.subscriptions.expiresAt),
          lte(schema.subscriptions.expiresAt, now),
        ),
      );
  }
}

export const subscriptionsRepository = new SubscriptionsRepository();
