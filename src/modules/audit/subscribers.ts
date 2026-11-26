import {
  eventBus as defaultEventBus,
  type TypedEventBus,
  type StampVoidedPayload,
  type StaffLimitBreachedPayload,
  type CustomerDeletedPayload,
  type SecurityAnomalyPayload,
  type SecurityLockoutPayload,
} from '@/platform/events.js';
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

  const onStampVoided = async (payload: StampVoidedPayload) => {
    try {
      await audit.record({
        action: 'stamp.voided',
        target: payload.originalTransactionId,
        actorId: payload.staffId,
        businessId: payload.businessId,
        metadata: {
          voidTransactionId: payload.voidTransactionId,
          originalTransactionId: payload.originalTransactionId,
          branchId: payload.branchId,
          cardId: payload.cardId,
          reason: payload.reason,
          reversedStamps: payload.reversedStamps,
          reversedRewards: payload.reversedRewards,
          cardStamps: payload.cardStamps,
          cardRewardsAvailable: payload.cardRewardsAvailable,
        },
      });
    } catch (error) {
      logger.warn({ error, payload }, 'Failed to record audit log for stamp.voided event');
    }
  };

  const onStaffLimitBreached = async (payload: StaffLimitBreachedPayload) => {
    try {
      await audit.record({
        action: 'staff.limit_breached',
        target: payload.staffId,
        actorId: payload.staffId,
        businessId: payload.businessId,
        metadata: {
          staffId: payload.staffId,
          branchId: payload.branchId,
          cardId: payload.cardId,
          attemptedQty: payload.attemptedQty,
          dailyLimit: payload.dailyLimit,
          countToday: payload.countToday,
        },
      });
    } catch (error) {
      logger.warn({ error, payload }, 'Failed to record audit log for staff.limit_breached event');
    }
  };

  const onCustomerDeleted = async (payload: CustomerDeletedPayload) => {
    try {
      await audit.record({
        action: 'customer.deleted',
        target: payload.customerId,
        actorId: payload.actorId ?? null,
        businessId: payload.businessId,
        metadata: {
          cardIds: payload.cardIds,
          requestId: payload.requestId,
          deletedAt: payload.deletedAt,
        },
      });
    } catch (error) {
      logger.warn({ error, payload }, 'Failed to record audit log for customer.deleted event');
    }
  };

  const onSecurityAnomaly = async (payload: SecurityAnomalyPayload) => {
    try {
      await audit.record({
        action: 'security.anomaly_detected',
        target: payload.cardId ?? payload.actorId ?? payload.businessId,
        actorId: payload.actorId ?? null,
        businessId: payload.businessId,
        metadata: {
          anomalyType: payload.anomalyType,
          branchId: payload.branchId,
          cardId: payload.cardId,
          details: payload.details,
          detectedAt: payload.detectedAt,
        },
      });
    } catch (error) {
      logger.warn(
        { error, payload },
        'Failed to record audit log for security.anomaly_detected event',
      );
    }
  };

  const onSecurityLockout = async (payload: SecurityLockoutPayload) => {
    try {
      await audit.record({
        action: 'security.lockout_triggered',
        target: payload.identifierHash,
        actorId: null,
        businessId: payload.businessId ?? null,
        metadata: {
          keyPrefix: payload.keyPrefix,
          identifierHash: payload.identifierHash,
          attemptCount: payload.attemptCount,
          lockedUntil: payload.lockedUntil,
          ip: payload.ip,
          triggeredAt: payload.triggeredAt,
        },
      });
    } catch (error) {
      logger.warn(
        { error, payload },
        'Failed to record audit log for security.lockout_triggered event',
      );
    }
  };

  bus.on('brand.updated', onBrandUpdated);
  bus.on('stamp.voided', onStampVoided);
  bus.on('staff.limit_breached', onStaffLimitBreached);
  bus.on('customer.deleted', onCustomerDeleted);
  bus.on('security.anomaly_detected', onSecurityAnomaly);
  bus.on('security.lockout_triggered', onSecurityLockout);

  // Return unsubscribe cleanup function
  return () => {
    bus.off('brand.updated', onBrandUpdated);
    bus.off('stamp.voided', onStampVoided);
    bus.off('staff.limit_breached', onStaffLimitBreached);
    bus.off('customer.deleted', onCustomerDeleted);
    bus.off('security.anomaly_detected', onSecurityAnomaly);
    bus.off('security.lockout_triggered', onSecurityLockout);
  };
}
