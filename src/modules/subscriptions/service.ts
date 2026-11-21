import { generatePrefixedId } from '@/platform/ids.js';
import { NotFoundError, ConflictError } from '@/platform/errors.js';
import { logger } from '@/config/logger.js';
import {
  SubscriptionsRepository,
  subscriptionsRepository as defaultRepo,
} from './repository.js';
import type { CreatePlanDTO, UpdatePlanDTO } from './types.js';
import type { Plan, Subscription } from '@/db/schema/subscriptions.js';

export interface SubscriptionsServiceDependencies {
  repo?: SubscriptionsRepository;
}

export const DEFAULT_TRIAL_DURATION_DAYS = 14;

export class SubscriptionsService {
  private repo: SubscriptionsRepository;

  constructor(deps: SubscriptionsServiceDependencies = {}) {
    this.repo = deps.repo ?? defaultRepo;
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
            maxBranches: 1,
            maxStaff: 2,
            maxPrograms: 1,
            features: {
              analytics: true,
              export: false,
              customBranding: false,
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
