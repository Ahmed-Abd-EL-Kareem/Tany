import { type Redis } from 'ioredis';
import { logger } from '@/config/logger.js';

const VELOCITY_COUNTER_LUA = `
local current = redis.call('INCRBY', KEYS[1], ARGV[1])
if redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[2])
end
return current
`;

export interface VelocityRecordOptions {
  redisClient: Redis;
  key: string;
  windowSeconds: number;
  incrementBy?: number;
}

/**
 * Atomically increments a Redis velocity counter with an expiration TTL on first creation.
 * Fails open (returns 0) on Redis failures to avoid blocking normal user operations.
 */
export async function recordVelocity(options: VelocityRecordOptions): Promise<number> {
  const { redisClient, key, windowSeconds, incrementBy = 1 } = options;
  try {
    const result = await redisClient.eval(
      VELOCITY_COUNTER_LUA,
      1,
      key,
      incrementBy,
      windowSeconds,
    );
    return Number(result);
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      'Redis velocity tracking error - failing open to preserve service availability',
    );
    return 0;
  }
}

export interface VelocityCheckResult {
  currentCount: number;
  threshold: number;
  windowSeconds: number;
  exceeded: boolean;
}

/**
 * Records velocity and returns whether the accumulated count strictly exceeds threshold.
 */
export async function checkVelocityThreshold(
  options: VelocityRecordOptions & { threshold: number },
): Promise<VelocityCheckResult> {
  const currentCount = await recordVelocity(options);
  return {
    currentCount,
    threshold: options.threshold,
    windowSeconds: options.windowSeconds,
    exceeded: currentCount > options.threshold,
  };
}
