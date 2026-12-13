import { type Request, type Response, type NextFunction } from 'express';
import { type Redis } from 'ioredis';
import { getRedisClient } from '@/platform/redis.js';
import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import { ServiceUnavailableError, TooManyRequestsError } from '@/platform/errors.js';

export interface RateLimitOptions {
  redisClient?: Redis;
  keyPrefix?: string;
  windowMs?: number;
  maxRequests?: number;
  keyGenerator?: (req: Request) => string;
  message?: string;
  skip?: (req: Request) => boolean;
  failClosed?: boolean;
}

const RATE_LIMIT_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local pttl = redis.call('PTTL', KEYS[1])
return {current, pttl}
`;

function getClientIdentifier(req: Request): string {
  // Rely on Express's trust-proxy-validated req.ip instead of raw X-Forwarded-For to prevent IP spoofing
  return req.ip || req.socket.remoteAddress || 'unknown';
}

/**
 * Creates an Express rate-limiting middleware backed by Redis.
 * Uses atomic Lua script for count and TTL management.
 * Fails open if Redis becomes unavailable to avoid taking down API services.
 */
export function createRateLimiter(options: RateLimitOptions = {}) {
  const keyPrefix = options.keyPrefix ?? 'rate_limit';
  const windowMs = options.windowMs ?? config.RATE_LIMIT_WINDOW_MS;
  const maxRequests = options.maxRequests ?? config.RATE_LIMIT_MAX;
  const keyGen = options.keyGenerator ?? getClientIdentifier;
  const errorMessage = options.message ?? 'Too many requests, please try again later.';

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (options.skip?.(req)) {
      next();
      return;
    }

    const client = options.redisClient ?? getRedisClient();
    const clientId = keyGen(req);
    const key = `rl:${keyPrefix}:${clientId}`;

    try {
      const result = (await client.eval(RATE_LIMIT_LUA, 1, key, windowMs)) as [number, number];
      const current = Number(result[0]);
      const pttl = Number(result[1]);

      const effectivePttl = pttl > 0 ? pttl : windowMs;
      const remaining = Math.max(0, maxRequests - current);
      const resetEpoch = Math.ceil((Date.now() + effectivePttl) / 1000);

      // Set standard rate-limit headers
      res.setHeader('RateLimit-Limit', maxRequests);
      res.setHeader('RateLimit-Remaining', remaining);
      res.setHeader('RateLimit-Reset', resetEpoch);

      if (current > maxRequests) {
        const retryAfterSeconds = Math.max(1, Math.ceil(effectivePttl / 1000));
        res.setHeader('Retry-After', retryAfterSeconds);

        throw new TooManyRequestsError(errorMessage);
      }

      next();
    } catch (error) {
      if (error instanceof TooManyRequestsError) {
        next(error);
        return;
      }

      if (options.failClosed) {
        logger.error(
          {
            keyPrefix,
            err: error instanceof Error ? error.message : String(error),
          },
          'Redis rate limiter error on security-sensitive route - failing closed',
        );
        next(
          new ServiceUnavailableError(
            'Rate limiting service temporarily unavailable. Please retry shortly.',
          ),
        );
        return;
      }

      // Fail open: log the Redis failure and allow traffic through
      logger.warn(
        {
          keyPrefix,
          err: error instanceof Error ? error.message : String(error),
        },
        'Redis rate limiter error - failing open to preserve service availability',
      );
      next();
    }
  };
}

export const authRateLimiter = createRateLimiter({
  keyPrefix: 'auth',
  windowMs: config.RATE_LIMIT_WINDOW_MS,
  maxRequests: config.RATE_LIMIT_AUTH_MAX,
  message: 'Too many authentication attempts. Please try again later.',
  failClosed: true,
});

export const globalRateLimiter = createRateLimiter({
  keyPrefix: 'global',
  windowMs: config.RATE_LIMIT_WINDOW_MS,
  maxRequests: config.RATE_LIMIT_MAX,
  message: 'Too many requests. Please try again later.',
});
