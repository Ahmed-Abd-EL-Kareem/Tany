import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { auditService as defaultAuditService, type AuditService } from './service.js';
import { logger } from '@/config/logger.js';

/**
 * Registers domain event subscribers that asynchronously record audit logs.
 */
export function registerAuditSubscribers(
  bus: TypedEventBus = defaultEventBus,
  audit: AuditService = defaultAuditService,
): () => void {
  const onBrandUpdated = async (payload: { businessId: string; version: number }) => {
    try {
      await audit.record({
        action: 'brand.updated',
        target: payload.businessId,
        businessId: payload.businessId,
        metadata: {
          version: payload.version,
        },
      });
    } catch (error) {
      logger.warn({ error, payload }, 'Failed to record audit log for brand.updated event');
    }
  };

  bus.on('brand.updated', onBrandUpdated);

  // Return unsubscribe cleanup function
  return () => {
    bus.off('brand.updated', onBrandUpdated);
  };
}
