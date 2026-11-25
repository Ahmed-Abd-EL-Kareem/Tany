import {
  eventBus as defaultEventBus,
  type TypedEventBus,
  type CustomerDeletedPayload,
} from '@/platform/events.js';
import { cardsService as defaultCardsService, type CardsService } from './service.js';
import { logger } from '@/config/logger.js';

/**
 * Registers domain event subscribers for the cards module.
 */
export function registerCardsSubscribers(
  bus: TypedEventBus = defaultEventBus,
  service: CardsService = defaultCardsService,
): () => void {
  const onCustomerDeleted = async (payload: CustomerDeletedPayload): Promise<void> => {
    try {
      const revokedCount = await service.revokeCustomerCards(
        payload.businessId,
        payload.customerId,
      );
      logger.info(
        { businessId: payload.businessId, customerId: payload.customerId, revokedCount },
        'Revoked card tokens after customer.deleted',
      );
    } catch (error) {
      logger.error({ error, payload }, 'Failed to revoke card tokens on customer.deleted');
    }
  };

  return bus.on('customer.deleted', onCustomerDeleted);
}
