import { type Redis } from 'ioredis';
import { getRedisClient } from '@/platform/redis.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { checkVelocityThreshold } from '@/platform/anomaly.js';
import { config } from '@/config/env.js';

export interface AnomalyDetectorDependencies {
  redisClient?: Redis;
  eventBus?: TypedEventBus;
  rapidStampMax?: number;
  rapidStampWindowSeconds?: number;
  staffSurgeMax?: number;
  staffSurgeWindowSeconds?: number;
  voidSurgeMax?: number;
  voidSurgeWindowSeconds?: number;
}

export class StampingAnomalyDetector {
  private redis: Redis;
  private eventBus: TypedEventBus;
  private rapidStampMax: number;
  private rapidStampWindowSeconds: number;
  private staffSurgeMax: number;
  private staffSurgeWindowSeconds: number;
  private voidSurgeMax: number;
  private voidSurgeWindowSeconds: number;

  constructor(deps: AnomalyDetectorDependencies = {}) {
    this.redis = deps.redisClient ?? getRedisClient();
    this.eventBus = deps.eventBus ?? defaultEventBus;
    this.rapidStampMax = deps.rapidStampMax ?? config.ANOMALY_RAPID_STAMP_MAX;
    this.rapidStampWindowSeconds =
      deps.rapidStampWindowSeconds ?? config.ANOMALY_RAPID_STAMP_WINDOW_SECONDS;
    this.staffSurgeMax = deps.staffSurgeMax ?? 10;
    this.staffSurgeWindowSeconds = deps.staffSurgeWindowSeconds ?? 60;
    this.voidSurgeMax = deps.voidSurgeMax ?? 2;
    this.voidSurgeWindowSeconds = deps.voidSurgeWindowSeconds ?? 300;
  }

  /**
   * Evaluates stamping velocity for both the card and the issuing staff member.
   * If any threshold is breached, emits a security.anomaly_detected domain event.
   */
  async checkStampAnomalies(params: {
    businessId: string;
    branchId: string;
    cardId: string;
    staffId: string;
  }): Promise<{ cardAnomaly: boolean; staffAnomaly: boolean }> {
    const { businessId, branchId, cardId, staffId } = params;

    // 1. Check card velocity: multiple stamps on the same card within window
    const cardKey = `anomaly:stamp:card:${businessId}:${cardId}`;
    const cardVelocity = await checkVelocityThreshold({
      redisClient: this.redis,
      key: cardKey,
      windowSeconds: this.rapidStampWindowSeconds,
      threshold: this.rapidStampMax,
    });

    if (cardVelocity.exceeded) {
      await this.eventBus.emit('security.anomaly_detected', {
        businessId,
        anomalyType: 'rapid_card_stamping',
        actorId: staffId,
        cardId,
        branchId,
        details: {
          currentCount: cardVelocity.currentCount,
          threshold: cardVelocity.threshold,
          windowSeconds: cardVelocity.windowSeconds,
        },
        detectedAt: new Date().toISOString(),
      });
    }

    // 2. Check staff surge: abnormal burst of stamps issued by single staff
    const staffKey = `anomaly:stamp:staff:${businessId}:${staffId}`;
    const staffVelocity = await checkVelocityThreshold({
      redisClient: this.redis,
      key: staffKey,
      windowSeconds: this.staffSurgeWindowSeconds,
      threshold: this.staffSurgeMax,
    });

    if (staffVelocity.exceeded) {
      await this.eventBus.emit('security.anomaly_detected', {
        businessId,
        anomalyType: 'staff_stamping_surge',
        actorId: staffId,
        cardId,
        branchId,
        details: {
          currentCount: staffVelocity.currentCount,
          threshold: staffVelocity.threshold,
          windowSeconds: staffVelocity.windowSeconds,
        },
        detectedAt: new Date().toISOString(),
      });
    }

    return {
      cardAnomaly: cardVelocity.exceeded,
      staffAnomaly: staffVelocity.exceeded,
    };
  }

  /**
   * Evaluates void frequency for a staff member.
   * Multiple voids within a short window indicates suspicious cashier activity.
   */
  async checkVoidAnomaly(params: {
    businessId: string;
    branchId: string;
    staffId: string;
    cardId: string;
    originalTxId: string;
  }): Promise<boolean> {
    const { businessId, branchId, staffId, cardId, originalTxId } = params;

    const voidKey = `anomaly:void:staff:${businessId}:${staffId}`;
    const voidVelocity = await checkVelocityThreshold({
      redisClient: this.redis,
      key: voidKey,
      windowSeconds: this.voidSurgeWindowSeconds,
      threshold: this.voidSurgeMax,
    });

    if (voidVelocity.exceeded) {
      await this.eventBus.emit('security.anomaly_detected', {
        businessId,
        anomalyType: 'suspicious_void_frequency',
        actorId: staffId,
        cardId,
        branchId,
        details: {
          originalTransactionId: originalTxId,
          currentCount: voidVelocity.currentCount,
          threshold: voidVelocity.threshold,
          windowSeconds: voidVelocity.windowSeconds,
        },
        detectedAt: new Date().toISOString(),
      });
      return true;
    }

    return false;
  }
}

export const stampingAnomalyDetector = new StampingAnomalyDetector();
