import {
  eventBus as defaultEventBus,
  type TypedEventBus,
  type CardStampedPayload,
  type CardRedeemedPayload,
  type StampVoidedPayload,
  type BrandUpdatedPayload,
} from '@/platform/events.js';
import { walletQueue as defaultWalletQueue, type WalletQueue } from './queue.js';
import { walletService as defaultWalletService, type WalletService } from './service.js';
import { logger } from '@/config/logger.js';

export function registerWalletSubscribers(
  bus: TypedEventBus = defaultEventBus,
  queue: WalletQueue = defaultWalletQueue,
  service: WalletService = defaultWalletService
): () => void {
  // 1. Register background queue handlers
  queue.registerHandler('update_card_object', async (payload: { businessId: string; cardId: string }) => {
    await service.patchCardWalletObject(payload.businessId, payload.cardId);
  });

  queue.registerHandler('update_business_classes', async (payload: { businessId: string }) => {
    await service.syncBusinessClasses(payload.businessId);
  });

  // 2. Domain event listeners (enqueue jobs)
  const onCardStamped = async (payload: CardStampedPayload) => {
    try {
      await queue.enqueue('update_card_object', {
        businessId: payload.businessId,
        cardId: payload.cardId,
      });
    } catch (err) {
      logger.error({ err, payload }, 'Failed to enqueue wallet update for card.stamped');
    }
  };

  const onCardRedeemed = async (payload: CardRedeemedPayload) => {
    try {
      await queue.enqueue('update_card_object', {
        businessId: payload.businessId,
        cardId: payload.cardId,
      });
    } catch (err) {
      logger.error({ err, payload }, 'Failed to enqueue wallet update for card.redeemed');
    }
  };

  const onStampVoided = async (payload: StampVoidedPayload) => {
    try {
      await queue.enqueue('update_card_object', {
        businessId: payload.businessId,
        cardId: payload.cardId,
      });
    } catch (err) {
      logger.error({ err, payload }, 'Failed to enqueue wallet update for stamp.voided');
    }
  };

  const onBrandUpdated = async (payload: BrandUpdatedPayload) => {
    try {
      await queue.enqueue('update_business_classes', {
        businessId: payload.businessId,
      });
    } catch (err) {
      logger.error({ err, payload }, 'Failed to enqueue wallet update for brand.updated');
    }
  };

  const unsubStamped = bus.on('card.stamped', onCardStamped);
  const unsubRedeemed = bus.on('card.redeemed', onCardRedeemed);
  const unsubVoided = bus.on('stamp.voided', onStampVoided);
  const unsubBrand = bus.on('brand.updated', onBrandUpdated);

  return () => {
    unsubStamped();
    unsubRedeemed();
    unsubVoided();
    unsubBrand();
  };
}
