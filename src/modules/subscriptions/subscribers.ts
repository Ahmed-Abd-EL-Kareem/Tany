import {
  eventBus as defaultEventBus,
  type TypedEventBus,
  type BusinessRegisteredPayload,
} from '@/platform/events.js';
import {
  subscriptionsService as defaultSubscriptionsService,
  type SubscriptionsService,
} from './service.js';
import { logger } from '@/config/logger.js';

export function registerSubscriptionsSubscribers(
  bus: TypedEventBus = defaultEventBus,
  service: SubscriptionsService = defaultSubscriptionsService,
): () => void {
  const onBusinessRegistered = async (payload: BusinessRegisteredPayload) => {
    try {
      logger.info(
        { businessId: payload.businessId },
        'Handling business.registered event in subscriptions subscriber',
      );
      await service.assignDefaultTrialPlan(payload.businessId);
    } catch (err) {
      logger.error(
        { err, payload },
        'Failed to process business.registered event in subscriptions subscriber',
      );
    }
  };

  const unsubBusinessRegistered = bus.on('business.registered', onBusinessRegistered);

  return () => {
    unsubBusinessRegistered();
  };
}
