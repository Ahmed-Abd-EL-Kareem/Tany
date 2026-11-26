import { generatePrefixedId } from '@/platform/ids.js';
import { NotFoundError, ConflictError, BadRequestError } from '@/platform/errors.js';
import { logger } from '@/config/logger.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { SubscriptionsRepository, subscriptionsRepository as defaultRepo } from './repository.js';
import type {
  CreatePlanDTO,
  UpdatePlanDTO,
  ActivateSubscriptionDTO,
  SubscriptionWithPlan,
} from './types.js';
import type { Plan, Subscription } from '@/db/schema/subscriptions.js';

export interface SubscriptionsServiceDependencies {
  repo?: SubscriptionsRepository;
  eventBus?: TypedEventBus;
}

export const DEFAULT_TRIAL_DURATION_DAYS = 14;
export const DEFAULT_GRACE_PERIOD_DAYS = 3;

export class SubscriptionsService {
  private repo: SubscriptionsRepository;
  private eventBus: TypedEventBus;

  constructor(deps: SubscriptionsServiceDependencies = {}) {
    this.repo = deps.repo ?? defaultRepo;
    this.eventBus = deps.eventBus ?? defaultEventBus;
  }

  async listActivePlans(): Promise<Plan[]> {
    return this.repo.listPlans({ isActive: true });
  }

  async listAllPlans(filter?: { isActive?: boolean }): Promise<Plan[]> {
    return this.repo.listPlans(filter);
  }

  async getPlanById(id: string): Promise<Plan> {
    const plan = await this.repo.findPlanById(id);
    if (!plan) {
      throw new NotFoundError(`Plan with ID '${id}' was not found`);
    }
    return plan;
  }

  async createPlan(input: CreatePlanDTO): Promise<Plan> {
    const existing = await this.repo.findPlanBySlug(input.slug);
    if (existing) {
      throw new ConflictError(`Plan with slug '${input.slug}' already exists`);
    }

    const planId = generatePrefixedId('plan');

    const created = await this.repo.createPlan({
      id: planId,
      name: input.name,
      slug: input.slug,
      description: input.description ?? null,
      priceEgp: input.priceEgp,
      billingPeriod: input.billingPeriod ?? 'monthly',
      limits: input.limits,
      isTrial: input.isTrial ?? false,
      isActive: input.isActive ?? true,
    });

    if (input.isTrial) {
      await this.repo.clearOtherTrialPlans(created.id);
    }

    return created;
  }

  async updatePlan(id: string, input: UpdatePlanDTO): Promise<Plan> {
    const existing = await this.repo.findPlanById(id);
    if (!existing) {
      throw new NotFoundError(`Plan with ID '${id}' was not found`);
    }

    if (input.slug && input.slug !== existing.slug) {
      const slugConflict = await this.repo.findPlanBySlug(input.slug);
      if (slugConflict && slugConflict.id !== id) {
        throw new ConflictError(`Plan with slug '${input.slug}' already exists`);
      }
    }

    const updated = await this.repo.updatePlan(id, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.slug !== undefined ? { slug: input.slug } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.priceEgp !== undefined ? { priceEgp: input.priceEgp } : {}),
      ...(input.billingPeriod !== undefined ? { billingPeriod: input.billingPeriod } : {}),
      ...(input.limits !== undefined ? { limits: input.limits } : {}),
      ...(input.isTrial !== undefined ? { isTrial: input.isTrial } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    });

    if (!updated) {
      throw new NotFoundError(`Plan with ID '${id}' was not found`);
    }

    if (input.isTrial) {
      await this.repo.clearOtherTrialPlans(id);
    }

    return updated;
  }

  async deletePlan(id: string): Promise<void> {
    const plan = await this.repo.findPlanById(id);
    if (!plan) {
      throw new NotFoundError(`Plan with ID '${id}' was not found`);
    }

    const linkedSubscriptionsCount = await this.repo.countSubscriptionsByPlanId(id);
    if (linkedSubscriptionsCount > 0) {
      throw new ConflictError(
        `Cannot delete plan '${plan.name}' because ${linkedSubscriptionsCount} subscription(s) reference it. Deactivate the plan instead.`,
      );
    }

    await this.repo.deletePlan(id);
  }

  async getCurrentSubscription(businessId: string): Promise<SubscriptionWithPlan> {
    const sub = await this.repo.findSubscriptionWithPlanByBusinessId(businessId);
    if (!sub) {
      throw new NotFoundError(`No subscription found for business '${businessId}'`);
    }
    return sub;
  }

  calculateDurationDays(durationDays?: number, months?: number): number {
    if (typeof durationDays === 'number' && durationDays > 0) {
      return durationDays;
    }
    if (typeof months === 'number' && months > 0) {
      return months * 30;
    }
    return 30; // default 1 month
  }

  async activateOrExtendSubscription(
    businessId: string,
    input: ActivateSubscriptionDTO,
  ): Promise<SubscriptionWithPlan> {
    const business = await this.repo.findBusinessById(businessId);
    if (!business) {
      throw new NotFoundError(`Business with ID '${businessId}' was not found`);
    }

    const existingSub = await this.repo.findSubscriptionByBusinessId(businessId);

    let targetPlanId = input.planId;
    if (!targetPlanId) {
      if (existingSub) {
        targetPlanId = existingSub.planId;
      } else {
        throw new BadRequestError('planId is required for initial subscription activation');
      }
    }

    const targetPlan = await this.getPlanById(targetPlanId);
    if (!targetPlan.isActive) {
      throw new BadRequestError(
        `Plan '${targetPlan.name}' is inactive and cannot be subscribed to`,
      );
    }

    const daysToAdd = this.calculateDurationDays(input.durationDays, input.months);
    const now = new Date();

    let startsAt: Date;
    let newExpiresAt: Date;

    if (existingSub) {
      const isExtendingCurrentActive =
        existingSub.status === 'active' &&
        existingSub.planId === targetPlan.id &&
        existingSub.expiresAt &&
        existingSub.expiresAt > now;

      if (isExtendingCurrentActive && existingSub.expiresAt) {
        startsAt = existingSub.startsAt;
        newExpiresAt = new Date(existingSub.expiresAt.getTime() + daysToAdd * 86400000);
      } else {
        startsAt = now;
        newExpiresAt = new Date(now.getTime() + daysToAdd * 86400000);
      }

      const updated = await this.repo.updateSubscription(existingSub.id, {
        planId: targetPlan.id,
        status: 'active',
        startsAt,
        expiresAt: newExpiresAt,
        paymentMethod: input.paymentMethod,
        paymentReference: input.paymentReference ?? null,
        notes: input.notes ?? null,
      });

      if (!updated) {
        throw new NotFoundError(`Subscription with ID '${existingSub.id}' could not be updated`);
      }

      await this.eventBus.emit('subscription.changed', {
        businessId,
        subscriptionId: updated.id,
        planId: targetPlan.id,
        previousStatus: existingSub.status,
        newStatus: 'active',
        expiresAt: newExpiresAt.toISOString(),
      });

      return {
        ...updated,
        plan: targetPlan,
      };
    } else {
      // First-time manual creation
      startsAt = now;
      newExpiresAt = new Date(now.getTime() + daysToAdd * 86400000);

      const created = await this.repo.createSubscription({
        id: generatePrefixedId('sub'),
        businessId,
        planId: targetPlan.id,
        status: 'active',
        startsAt,
        expiresAt: newExpiresAt,
        paymentMethod: input.paymentMethod,
        paymentReference: input.paymentReference ?? null,
        notes: input.notes ?? null,
      });

      await this.eventBus.emit('subscription.changed', {
        businessId,
        subscriptionId: created.id,
        planId: targetPlan.id,
        previousStatus: 'none',
        newStatus: 'active',
        expiresAt: newExpiresAt.toISOString(),
      });

      return {
        ...created,
        plan: targetPlan,
      };
    }
  }

  async cancelSubscription(businessId: string, reason?: string): Promise<SubscriptionWithPlan> {
    const business = await this.repo.findBusinessById(businessId);
    if (!business) {
      throw new NotFoundError(`Business with ID '${businessId}' was not found`);
    }

    const existingSub = await this.repo.findSubscriptionWithPlanByBusinessId(businessId);
    if (!existingSub) {
      throw new NotFoundError(`No subscription found for business '${businessId}'`);
    }

    if (existingSub.status === 'cancelled') {
      throw new ConflictError('Subscription is already cancelled');
    }

    const updatedNotes = reason
      ? existingSub.notes
        ? `${existingSub.notes} | Cancelled: ${reason}`
        : `Cancelled: ${reason}`
      : existingSub.notes;

    const updated = await this.repo.updateSubscription(existingSub.id, {
      status: 'cancelled',
      notes: updatedNotes,
    });

    if (!updated) {
      throw new NotFoundError(`Subscription with ID '${existingSub.id}' could not be updated`);
    }

    await this.eventBus.emit('subscription.changed', {
      businessId,
      subscriptionId: updated.id,
      planId: existingSub.planId,
      previousStatus: existingSub.status,
      newStatus: 'cancelled',
      expiresAt: existingSub.expiresAt ? existingSub.expiresAt.toISOString() : null,
    });

    return {
      ...updated,
      plan: existingSub.plan,
    };
  }

  async processSubscriptionExpiries(
    now = new Date(),
    gracePeriodDays = DEFAULT_GRACE_PERIOD_DAYS,
  ): Promise<{
    processedCount: number;
    transitions: Array<{ subscriptionId: string; from: string; to: string }>;
  }> {
    const candidates = await this.repo.findSubscriptionsForExpiryCheck(now);
    const transitions: Array<{ subscriptionId: string; from: string; to: string }> = [];

    for (const sub of candidates) {
      if (!sub.expiresAt) continue;

      const graceLimit = new Date(sub.expiresAt.getTime() + gracePeriodDays * 86400000);

      if (sub.status === 'trial') {
        // Trials transition directly to expired
        await this.repo.updateSubscription(sub.id, { status: 'expired' });
        transitions.push({ subscriptionId: sub.id, from: 'trial', to: 'expired' });

        await this.eventBus.emit('subscription.expired', {
          businessId: sub.businessId,
          subscriptionId: sub.id,
          planId: sub.planId,
          expiredAt: now.toISOString(),
        });
      } else if (sub.status === 'active') {
        if (now < graceLimit) {
          // Within grace window
          await this.repo.updateSubscription(sub.id, { status: 'grace' });
          transitions.push({ subscriptionId: sub.id, from: 'active', to: 'grace' });

          await this.eventBus.emit('subscription.changed', {
            businessId: sub.businessId,
            subscriptionId: sub.id,
            planId: sub.planId,
            previousStatus: 'active',
            newStatus: 'grace',
            expiresAt: sub.expiresAt.toISOString(),
          });
        } else {
          // Past grace window
          await this.repo.updateSubscription(sub.id, { status: 'expired' });
          transitions.push({ subscriptionId: sub.id, from: 'active', to: 'expired' });

          await this.eventBus.emit('subscription.expired', {
            businessId: sub.businessId,
            subscriptionId: sub.id,
            planId: sub.planId,
            expiredAt: now.toISOString(),
          });
        }
      } else if (sub.status === 'grace') {
        if (now >= graceLimit) {
          await this.repo.updateSubscription(sub.id, { status: 'expired' });
          transitions.push({ subscriptionId: sub.id, from: 'grace', to: 'expired' });

          await this.eventBus.emit('subscription.expired', {
            businessId: sub.businessId,
            subscriptionId: sub.id,
            planId: sub.planId,
            expiredAt: now.toISOString(),
          });
        }
      }
    }

    logger.info(
      { processedCount: transitions.length, transitions },
      'Subscription expiry processing completed',
    );

    return {
      processedCount: transitions.length,
      transitions,
    };
  }

  async assignDefaultTrialPlan(
    businessId: string,
    durationDays = DEFAULT_TRIAL_DURATION_DAYS,
  ): Promise<Subscription | null> {
    try {
      const existing = await this.repo.findSubscriptionByBusinessId(businessId);
      if (existing) {
        logger.info(
          { businessId, subscriptionId: existing.id },
          'Business already has an active subscription record; skipping default trial plan assignment',
        );
        return existing;
      }

      let trialPlan = await this.repo.findDefaultTrialPlan();

      if (!trialPlan) {
        logger.warn(
          { businessId },
          'No designated trial plan found in database; auto-creating default trial plan',
        );
        trialPlan = await this.createPlan({
          name: 'Free Trial',
          slug: 'trial',
          description: 'Default 14-day free trial plan',
          priceEgp: 0,
          billingPeriod: 'monthly',
          limits: {
            maxBranches: 5,
            maxStaff: 10,
            maxPrograms: 5,
            features: {
              analytics: true,
              export: true,
              customBranding: true,
            },
          },
          isTrial: true,
          isActive: true,
        });
      }

      const now = new Date();
      const expiresAt = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);

      const subscription = await this.repo.createSubscription({
        id: generatePrefixedId('sub'),
        businessId,
        planId: trialPlan.id,
        status: 'trial',
        startsAt: now,
        expiresAt,
        notes: 'Default trial plan assigned upon registration',
      });

      logger.info(
        { businessId, subscriptionId: subscription.id, planId: trialPlan.id },
        'Default trial plan assigned successfully',
      );

      return subscription;
    } catch (err) {
      logger.error(
        { err, businessId },
        'Failed to assign default trial plan on business.registered event',
      );
      return null;
    }
  }
}

export const subscriptionsService = new SubscriptionsService();
