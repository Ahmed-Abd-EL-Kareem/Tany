import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Redis } from 'ioredis';
import { recordVelocity, checkVelocityThreshold } from '@/platform/anomaly.js';

describe('Platform Anomaly Detection & Velocity Counter', () => {
  let mockRedis: {
    eval: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockRedis = {
      eval: vi.fn(),
    };
  });

  describe('recordVelocity', () => {
    it('calls atomic Redis Lua script with key, incrementBy, and windowSeconds', async () => {
      mockRedis.eval.mockResolvedValue(1);

      const count = await recordVelocity({
        redisClient: mockRedis as unknown as Redis,
        key: 'test:velocity:key',
        windowSeconds: 60,
        incrementBy: 1,
      });

      expect(count).toBe(1);
      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.stringContaining('INCRBY'),
        1,
        'test:velocity:key',
        1,
        60,
      );
    });

    it('supports custom incrementBy quantity', async () => {
      mockRedis.eval.mockResolvedValue(5);

      const count = await recordVelocity({
        redisClient: mockRedis as unknown as Redis,
        key: 'test:velocity:qty',
        windowSeconds: 120,
        incrementBy: 3,
      });

      expect(count).toBe(5);
      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.any(String),
        1,
        'test:velocity:qty',
        3,
        120,
      );
    });

    it('fails open returning 0 when Redis evaluation throws an error', async () => {
      mockRedis.eval.mockRejectedValue(new Error('Redis connection refused'));

      const count = await recordVelocity({
        redisClient: mockRedis as unknown as Redis,
        key: 'test:velocity:fail',
        windowSeconds: 60,
      });

      expect(count).toBe(0);
    });
  });

  describe('checkVelocityThreshold', () => {
    it('returns exceeded = false when currentCount is below threshold', async () => {
      mockRedis.eval.mockResolvedValue(3);

      const result = await checkVelocityThreshold({
        redisClient: mockRedis as unknown as Redis,
        key: 'test:velocity:under',
        windowSeconds: 60,
        threshold: 5,
      });

      expect(result.currentCount).toBe(3);
      expect(result.threshold).toBe(5);
      expect(result.windowSeconds).toBe(60);
      expect(result.exceeded).toBe(false);
    });

    it('returns exceeded = false when currentCount exactly equals threshold', async () => {
      mockRedis.eval.mockResolvedValue(5);

      const result = await checkVelocityThreshold({
        redisClient: mockRedis as unknown as Redis,
        key: 'test:velocity:equal',
        windowSeconds: 60,
        threshold: 5,
      });

      expect(result.currentCount).toBe(5);
      expect(result.exceeded).toBe(false);
    });

    it('returns exceeded = true when currentCount strictly exceeds threshold', async () => {
      mockRedis.eval.mockResolvedValue(6);

      const result = await checkVelocityThreshold({
        redisClient: mockRedis as unknown as Redis,
        key: 'test:velocity:over',
        windowSeconds: 60,
        threshold: 5,
      });

      expect(result.currentCount).toBe(6);
      expect(result.exceeded).toBe(true);
    });
  });
});
