import { Redis, type RedisOptions } from 'ioredis';
import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';

export interface RedisHealthResult {
  status: 'ok' | 'fail';
  latencyMs?: number;
  error?: string;
}

export function createRedisClient(
  url: string = config.REDIS_URL,
  options: RedisOptions = {},
): Redis {
  const isTls = url.startsWith('rediss://');

  const client = new Redis(url, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: true,
    ...(isTls ? { tls: {} } : {}),
    retryStrategy(times) {
      // Exponential backoff capped at 3 seconds
      return Math.min(times * 100, 3000);
    },
    ...options,
  });

  client.on('error', (err: Error) => {
    logger.warn({ err: err.message }, 'Redis client connection error');
  });

  return client;
}

let redisInstance: Redis | null = null;

export function getRedisClient(): Redis {
  if (!redisInstance) {
    redisInstance = createRedisClient();
  }
  return redisInstance;
}

export async function checkRedisHealth(
  client: Redis = getRedisClient(),
): Promise<RedisHealthResult> {
  const start = performance.now();
  try {
    if (client.status === 'wait') {
      await client.connect();
    }
    const pong = await client.ping();
    if (pong === 'PONG') {
      const latencyMs = Math.round(performance.now() - start);
      return {
        status: 'ok',
        latencyMs,
      };
    }
    return {
      status: 'fail',
      error: `Unexpected ping response: ${pong}`,
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown Redis error';
    logger.warn({ err: errorMessage }, 'Redis health check ping failed');
    return {
      status: 'fail',
      error: errorMessage,
    };
  }
}

export async function closeRedis(client: Redis = redisInstance ?? getRedisClient()): Promise<void> {
  if (client) {
    try {
      if (client.status !== 'end') {
        await client.quit();
      }
    } catch {
      client.disconnect();
    }
    if (client === redisInstance) {
      redisInstance = null;
    }
  }
}
