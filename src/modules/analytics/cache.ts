import { createHash } from 'node:crypto';
import type { Redis } from 'ioredis';
import { getRedisClient } from '@/platform/redis.js';
import {
  eventBus as defaultEventBus,
  type TypedEventBus,
  type DomainEventMap,
} from '@/platform/events.js';
import { logger } from '@/config/logger.js';

export const ANALYTICS_CACHE_TTL_SECONDS = 60;

export function buildAnalyticsCacheKey(
  businessId: string,
  endpoint: string,
  params: Record<string, unknown> = {},
): string {
  const sortedKeys = Object.keys(params).sort();
  const sortedObj: Record<string, unknown> = {};
  for (const k of sortedKeys) {
    if (params[k] !== undefined) {
      sortedObj[k] = params[k];
    }
  }

  const hash = createHash('md5')
    .update(JSON.stringify(sortedObj))
    .digest('hex')
    .slice(0, 12);

  return `analytics:${businessId}:${endpoint}:${hash}`;
}

export async function getAnalyticsCache<T>(
  key: string,
  redisClient: Redis = getRedisClient(),
): Promise<T | null> {
  try {
    const raw = await redisClient.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch (error) {
    logger.warn(
      { error, key },
      'Failed to read from analytics cache; falling back to DB',
    );
    return null;
  }
}

export async function setAnalyticsCache(
  key: string,
  data: unknown,
  ttlSeconds: number = ANALYTICS_CACHE_TTL_SECONDS,
  redisClient: Redis = getRedisClient(),
): Promise<void> {
  try {
    await redisClient.set(key, JSON.stringify(data), 'EX', ttlSeconds);
  } catch (error) {
    logger.warn({ error, key }, 'Failed to write to analytics cache');
  }
}

export async function invalidateAnalyticsCache(
  businessId: string,
  redisClient: Redis = getRedisClient(),
): Promise<void> {
  try {
    const pattern = `analytics:${businessId}:*`;
    let cursor = '0';
    const keysToDelete: string[] = [];

    do {
      const [nextCursor, keys] = await redisClient.scan(
        cursor,
        'MATCH',
        pattern,
        'COUNT',
        100,
      );
      cursor = nextCursor;
      if (keys.length > 0) {
        keysToDelete.push(...keys);
      }
    } while (cursor !== '0');

    if (keysToDelete.length > 0) {
      await redisClient.del(...keysToDelete);
    }
  } catch (error) {
    logger.warn({ error, businessId }, 'Failed to invalidate analytics cache');
  }
}

export function registerAnalyticsCacheSubscribers(
  events: TypedEventBus<DomainEventMap> = defaultEventBus,
  redisClient: Redis = getRedisClient(),
): () => void {
  const handler = async (payload: { businessId: string }) => {
    if (payload?.businessId) {
      await invalidateAnalyticsCache(payload.businessId, redisClient);
    }
  };

  const unsubStamped = events.on('card.stamped', handler);
  const unsubRedeemed = events.on('card.redeemed', handler);
  const unsubVoided = events.on('stamp.voided', handler);

  return () => {
    unsubStamped();
    unsubRedeemed();
    unsubVoided();
  };
}
