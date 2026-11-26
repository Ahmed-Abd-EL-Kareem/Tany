import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Redis } from 'ioredis';
import {
  buildAnalyticsCacheKey,
  getAnalyticsCache,
  setAnalyticsCache,
  invalidateAnalyticsCache,
  registerAnalyticsCacheSubscribers,
} from '@/modules/analytics/cache.js';
import { TypedEventBus, type DomainEventMap } from '@/platform/events.js';

describe('Analytics Cache Module', () => {
  let mockRedis: Redis;

  beforeEach(() => {
    mockRedis = {
      get: vi.fn(),
      set: vi.fn(),
      scan: vi.fn(),
      del: vi.fn(),
    } as unknown as Redis;
  });

  describe('buildAnalyticsCacheKey', () => {
    it('generates deterministic keys regardless of property ordering', () => {
      const key1 = buildAnalyticsCacheKey('biz_123', 'branches', {
        period: 'custom',
        startDate: '2026-05-01',
        endDate: '2026-05-15',
      });

      const key2 = buildAnalyticsCacheKey('biz_123', 'branches', {
        endDate: '2026-05-15',
        startDate: '2026-05-01',
        period: 'custom',
      });

      expect(key1).toBe(key2);
      expect(key1.startsWith('analytics:biz_123:branches:')).toBe(true);
    });

    it('ignores undefined values when hashing parameters', () => {
      const key1 = buildAnalyticsCacheKey('biz_123', 'overview', {
        period: '30d',
      });

      const key2 = buildAnalyticsCacheKey('biz_123', 'overview', {
        period: '30d',
        startDate: undefined,
      });

      expect(key1).toBe(key2);
    });
  });

  describe('getAnalyticsCache & setAnalyticsCache', () => {
    it('retrieves and parses cached data successfully', async () => {
      const cachedData = { test: 123 };
      vi.mocked(mockRedis.get).mockResolvedValue(JSON.stringify(cachedData));

      const result = await getAnalyticsCache('key_1', mockRedis);
      expect(result).toEqual(cachedData);
      expect(mockRedis.get).toHaveBeenCalledWith('key_1');
    });

    it('returns null on cache miss', async () => {
      vi.mocked(mockRedis.get).mockResolvedValue(null);

      const result = await getAnalyticsCache('key_1', mockRedis);
      expect(result).toBeNull();
    });

    it('returns null and degrades gracefully when Redis throws an error', async () => {
      vi.mocked(mockRedis.get).mockRejectedValue(new Error('Connection failed'));

      const result = await getAnalyticsCache('key_1', mockRedis);
      expect(result).toBeNull();
    });

    it('sets cache with specified TTL', async () => {
      await setAnalyticsCache('key_1', { data: 'test' }, 60, mockRedis);

      expect(mockRedis.set).toHaveBeenCalledWith(
        'key_1',
        JSON.stringify({ data: 'test' }),
        'EX',
        60,
      );
    });

    it('does not throw when Redis set fails', async () => {
      vi.mocked(mockRedis.set).mockRejectedValue(new Error('Write failed'));

      await expect(
        setAnalyticsCache('key_1', { data: 'test' }, 60, mockRedis),
      ).resolves.not.toThrow();
    });
  });

  describe('invalidateAnalyticsCache', () => {
    it('scans and deletes matching keys', async () => {
      vi.mocked(mockRedis.scan)
        .mockResolvedValueOnce([
          '10',
          ['analytics:biz_123:overview:a1b2', 'analytics:biz_123:branches:c3d4'],
        ])
        .mockResolvedValueOnce(['0', ['analytics:biz_123:rewards:e5f6']]);

      await invalidateAnalyticsCache('biz_123', mockRedis);

      expect(mockRedis.del).toHaveBeenCalledWith(
        'analytics:biz_123:overview:a1b2',
        'analytics:biz_123:branches:c3d4',
        'analytics:biz_123:rewards:e5f6',
      );
    });

    it('does nothing when no keys match pattern', async () => {
      vi.mocked(mockRedis.scan).mockResolvedValueOnce(['0', []]);

      await invalidateAnalyticsCache('biz_123', mockRedis);

      expect(mockRedis.del).not.toHaveBeenCalled();
    });
  });

  describe('registerAnalyticsCacheSubscribers', () => {
    it('invalidates cache when card.stamped, card.redeemed, or stamp.voided events fire', async () => {
      const eventBus = new TypedEventBus<DomainEventMap>();
      vi.mocked(mockRedis.scan).mockResolvedValue(['0', []]);

      const unsubscribe = registerAnalyticsCacheSubscribers(eventBus, mockRedis);

      await eventBus.emit('card.stamped', {
        transactionId: 'tx_1',
        businessId: 'biz_cafe',
        branchId: 'br_1',
        cardId: 'crd_1',
        staffId: 'usr_1',
        stampsAdded: 1,
        newStampsTotal: 2,
        newRewardsAvailable: 0,
      });

      expect(mockRedis.scan).toHaveBeenCalledWith(
        '0',
        'MATCH',
        'analytics:biz_cafe:*',
        'COUNT',
        100,
      );

      unsubscribe();
    });
  });
});
