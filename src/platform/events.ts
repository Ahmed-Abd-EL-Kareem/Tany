import { logger } from '@/config/logger.js';

export interface BusinessRegisteredPayload {
  businessId: string;
  ownerId: string;
  name: string;
  slug: string;
}

export interface BusinessUpdatedPayload {
  businessId: string;
  updatedFields: string[];
}

export interface BrandUpdatedPayload {
  businessId: string;
  version: number;
}

export interface ProgramCreatedPayload {
  businessId: string;
  programId: string;
  name: string;
  slug: string;
}

export interface ProgramPublishedPayload {
  businessId: string;
  programId: string;
  slug: string;
}

export interface ProgramArchivedPayload {
  businessId: string;
  programId: string;
}

export interface CardCreatedPayload {
  businessId: string;
  programId: string;
  customerId: string;
  cardId: string;
  publicId: string;
}

export interface CardStampedPayload {
  transactionId: string;
  businessId: string;
  branchId: string;
  cardId: string;
  staffId: string;
  stampsAdded: number;
  newStampsTotal: number;
  newRewardsAvailable: number;
}

export interface CardRedeemedPayload {
  transactionId: string;
  businessId: string;
  branchId: string;
  cardId: string;
  staffId: string;
  rewardsRedeemed: number;
  remainingRewards: number;
}

export interface StampVoidedPayload {
  voidTransactionId: string;
  originalTransactionId: string;
  businessId: string;
  branchId: string;
  cardId: string;
  staffId: string;
  reason: string;
  reversedStamps: number;
  reversedRewards: number;
  cardStamps: number;
  cardRewardsAvailable: number;
}

export interface StaffLimitBreachedPayload {
  businessId: string;
  staffId: string;
  branchId: string;
  cardId: string;
  attemptedQty: number;
  dailyLimit: number;
  countToday: number;
}

export interface SubscriptionChangedPayload {
  businessId: string;
  subscriptionId: string;
  planId: string;
  previousStatus: string;
  newStatus: string;
  expiresAt: string | null;
}

export interface SubscriptionExpiredPayload {
  businessId: string;
  subscriptionId: string;
  planId: string;
  expiredAt: string;
}

export interface BusinessSuspendedPayload {
  businessId: string;
  reason?: string;
  suspendedAt: string;
}

export interface BusinessReactivatedPayload {
  businessId: string;
  reactivatedAt: string;
}

export interface CustomerDeletedPayload {
  businessId: string;
  customerId: string;
  cardIds: string[];
  requestId?: string;
  actorId?: string | null;
  deletedAt: string;
}

export type AnomalyType =
  | 'rapid_card_stamping'
  | 'staff_stamping_surge'
  | 'suspicious_void_frequency'
  | 'repeated_limit_breach';

export interface SecurityAnomalyPayload {
  businessId: string;
  anomalyType: AnomalyType;
  actorId?: string | null;
  cardId?: string | null;
  branchId?: string | null;
  details: Record<string, unknown>;
  detectedAt: string;
}

export interface SecurityLockoutPayload {
  keyPrefix: string;
  identifierHash: string;
  attemptCount: number;
  lockedUntil: string;
  ip?: string;
  businessId?: string;
  triggeredAt: string;
}

export interface DomainEventMap {
  'business.registered': BusinessRegisteredPayload;
  'business.updated': BusinessUpdatedPayload;
  'business.suspended': BusinessSuspendedPayload;
  'business.reactivated': BusinessReactivatedPayload;
  'brand.updated': BrandUpdatedPayload;
  'program.created': ProgramCreatedPayload;
  'program.published': ProgramPublishedPayload;
  'program.archived': ProgramArchivedPayload;
  'card.created': CardCreatedPayload;
  'card.stamped': CardStampedPayload;
  'card.redeemed': CardRedeemedPayload;
  'stamp.voided': StampVoidedPayload;
  'staff.limit_breached': StaffLimitBreachedPayload;
  'subscription.changed': SubscriptionChangedPayload;
  'subscription.expired': SubscriptionExpiredPayload;
  'customer.deleted': CustomerDeletedPayload;
  'security.anomaly_detected': SecurityAnomalyPayload;
  'security.lockout_triggered': SecurityLockoutPayload;
  [key: string]: unknown;
}

export type EventHandler<T> = (payload: T) => void | Promise<void>;

export class TypedEventBus<Events extends Record<string, unknown> = DomainEventMap> {
  private handlers = new Map<keyof Events, Set<EventHandler<unknown>>>();

  /**
   * Subscribe to a domain event.
   * Returns an unsubscribe function for convenience.
   */
  on<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler as EventHandler<unknown>);

    return () => this.off(event, handler);
  }

  /**
   * Unsubscribe a handler from a domain event.
   */
  off<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): void {
    const set = this.handlers.get(event);
    if (set) {
      set.delete(handler as EventHandler<unknown>);
      if (set.size === 0) {
        this.handlers.delete(event);
      }
    }
  }

  /**
   * Emit a domain event.
   * Execution is safe: if any subscriber throws, the error is logged and
   * does not propagate to the caller or break other subscribers.
   */
  async emit<K extends keyof Events>(event: K, payload: Events[K]): Promise<void> {
    const set = this.handlers.get(event);
    if (!set || set.size === 0) {
      return;
    }

    const promises = Array.from(set).map(async (handler) => {
      try {
        await handler(payload);
      } catch (error) {
        logger.error(
          {
            err: error,
            event: String(event),
            payload,
          },
          `Error occurred in event handler for "${String(event)}"`,
        );
      }
    });

    await Promise.all(promises);
  }

  /**
   * Remove all registered event listeners. Useful in tests.
   */
  clear(): void {
    this.handlers.clear();
  }
}

export const eventBus = new TypedEventBus<DomainEventMap>();
