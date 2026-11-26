import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Redis } from 'ioredis';
import { StampingAnomalyDetector } from '@/modules/stamps/anomaly.js';
import { TypedEventBus, type DomainEventMap } from '@/platform/events.js';

describe('Stamping Anomaly Detection (Step 9.5)', () => {
  let mockRedis: {
    eval: ReturnType<typeof vi.fn>;
  };
  let testEventBus: TypedEventBus<DomainEventMap>;

  beforeEach(() => {
    mockRedis = {
      eval: vi.fn(),
    };
    testEventBus = new TypedEventBus<DomainEventMap>();
  });

  describe('checkStampAnomalies', () => {
    it('returns cardAnomaly: false and staffAnomaly: false when counts are within limits', async () => {
      // 1st call for card velocity, 2nd call for staff velocity
      mockRedis.eval.mockResolvedValueOnce(2).mockResolvedValueOnce(3);

      const emitSpy = vi.spyOn(testEventBus, 'emit');

      const detector = new StampingAnomalyDetector({
        redisClient: mockRedis as unknown as Redis,
        eventBus: testEventBus,
        rapidStampMax: 5,
        staffSurgeMax: 10,
      });

      const result = await detector.checkStampAnomalies({
        businessId: 'biz_cafe_1',
        branchId: 'br_main',
        cardId: 'crd_123',
        staffId: 'usr_staff_1',
      });

      expect(result.cardAnomaly).toBe(false);
      expect(result.staffAnomaly).toBe(false);
      expect(emitSpy).not.toHaveBeenCalled();
    });

    it('detects rapid_card_stamping anomaly and emits domain event when card threshold is exceeded', async () => {
      // Card exceeds limit (6 > 5); staff is normal (2 <= 10)
      mockRedis.eval.mockResolvedValueOnce(6).mockResolvedValueOnce(2);

      const emitSpy = vi.spyOn(testEventBus, 'emit');

      const detector = new StampingAnomalyDetector({
        redisClient: mockRedis as unknown as Redis,
        eventBus: testEventBus,
        rapidStampMax: 5,
        rapidStampWindowSeconds: 60,
      });

      const result = await detector.checkStampAnomalies({
        businessId: 'biz_cafe_1',
        branchId: 'br_main',
        cardId: 'crd_rapid_123',
        staffId: 'usr_staff_1',
      });

      expect(result.cardAnomaly).toBe(true);
      expect(result.staffAnomaly).toBe(false);

      expect(emitSpy).toHaveBeenCalledWith(
        'security.anomaly_detected',
        expect.objectContaining({
          businessId: 'biz_cafe_1',
          anomalyType: 'rapid_card_stamping',
          cardId: 'crd_rapid_123',
          actorId: 'usr_staff_1',
          branchId: 'br_main',
          details: expect.objectContaining({
            currentCount: 6,
            threshold: 5,
            windowSeconds: 60,
          }),
        }),
      );
    });

    it('detects staff_stamping_surge anomaly and emits domain event when staff threshold is exceeded', async () => {
      // Card is normal (2 <= 5); staff surges (12 > 10)
      mockRedis.eval.mockResolvedValueOnce(2).mockResolvedValueOnce(12);

      const emitSpy = vi.spyOn(testEventBus, 'emit');

      const detector = new StampingAnomalyDetector({
        redisClient: mockRedis as unknown as Redis,
        eventBus: testEventBus,
        staffSurgeMax: 10,
        staffSurgeWindowSeconds: 60,
      });

      const result = await detector.checkStampAnomalies({
        businessId: 'biz_cafe_1',
        branchId: 'br_main',
        cardId: 'crd_normal',
        staffId: 'usr_staff_rogue',
      });

      expect(result.cardAnomaly).toBe(false);
      expect(result.staffAnomaly).toBe(true);

      expect(emitSpy).toHaveBeenCalledWith(
        'security.anomaly_detected',
        expect.objectContaining({
          businessId: 'biz_cafe_1',
          anomalyType: 'staff_stamping_surge',
          actorId: 'usr_staff_rogue',
          branchId: 'br_main',
          details: expect.objectContaining({
            currentCount: 12,
            threshold: 10,
          }),
        }),
      );
    });

    it('ensures tenant isolation by including businessId in Redis key names', async () => {
      mockRedis.eval.mockResolvedValue(1);

      const detector = new StampingAnomalyDetector({
        redisClient: mockRedis as unknown as Redis,
        eventBus: testEventBus,
      });

      await detector.checkStampAnomalies({
        businessId: 'biz_alpha',
        branchId: 'br_1',
        cardId: 'crd_shared',
        staffId: 'usr_1',
      });

      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.any(String),
        1,
        'anomaly:stamp:card:biz_alpha:crd_shared',
        1,
        expect.any(Number),
      );
      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.any(String),
        1,
        'anomaly:stamp:staff:biz_alpha:usr_1',
        1,
        expect.any(Number),
      );
    });
  });

  describe('checkVoidAnomaly', () => {
    it('returns false when void count is within safe limits', async () => {
      mockRedis.eval.mockResolvedValue(1);

      const emitSpy = vi.spyOn(testEventBus, 'emit');

      const detector = new StampingAnomalyDetector({
        redisClient: mockRedis as unknown as Redis,
        eventBus: testEventBus,
        voidSurgeMax: 2,
      });

      const result = await detector.checkVoidAnomaly({
        businessId: 'biz_cafe_1',
        branchId: 'br_main',
        staffId: 'usr_staff_1',
        cardId: 'crd_1',
        originalTxId: 'tx_orig_1',
      });

      expect(result).toBe(false);
      expect(emitSpy).not.toHaveBeenCalled();
    });

    it('detects suspicious_void_frequency anomaly and emits domain event when threshold is exceeded', async () => {
      mockRedis.eval.mockResolvedValue(3); // 3 voids in window > 2

      const emitSpy = vi.spyOn(testEventBus, 'emit');

      const detector = new StampingAnomalyDetector({
        redisClient: mockRedis as unknown as Redis,
        eventBus: testEventBus,
        voidSurgeMax: 2,
        voidSurgeWindowSeconds: 300,
      });

      const result = await detector.checkVoidAnomaly({
        businessId: 'biz_cafe_1',
        branchId: 'br_main',
        staffId: 'usr_staff_1',
        cardId: 'crd_1',
        originalTxId: 'tx_orig_99',
      });

      expect(result).toBe(true);

      expect(emitSpy).toHaveBeenCalledWith(
        'security.anomaly_detected',
        expect.objectContaining({
          businessId: 'biz_cafe_1',
          anomalyType: 'suspicious_void_frequency',
          actorId: 'usr_staff_1',
          branchId: 'br_main',
          details: expect.objectContaining({
            originalTransactionId: 'tx_orig_99',
            currentCount: 3,
            threshold: 2,
            windowSeconds: 300,
          }),
        }),
      );
    });
  });
});
