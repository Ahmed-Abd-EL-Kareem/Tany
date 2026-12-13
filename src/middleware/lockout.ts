import { type Request, type Response, type NextFunction, type RequestHandler } from 'express';
import { type Redis } from 'ioredis';
import crypto from 'node:crypto';
import { getRedisClient } from '@/platform/redis.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { recordVelocity } from '@/platform/anomaly.js';
import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import { ServiceUnavailableError, TooManyRequestsError } from '@/platform/errors.js';

export function hashLockoutIdentifier(identifier: string): string {
  return crypto.createHash('sha256').update(identifier.trim()).digest('hex').slice(0, 16);
}

export interface FailedAttemptOptions {
  redisClient?: Redis;
  keyPrefix: string;
  identifier: string;
  maxAttempts?: number;
  windowSeconds?: number;
  lockoutDurationSeconds?: number;
  eventBus?: TypedEventBus;
  businessId?: string;
  ip?: string;
}

export interface FailedAttemptResult {
  isLockedOut: boolean;
  attemptCount: number;
  retryAfterSeconds: number;
}

/**
 * Increments failed attempt counter. When attempts reach maxAttempts,
 * activates a temporary lockout window and emits security.lockout_triggered.
 */
export async function recordFailedAttempt(
  options: FailedAttemptOptions,
): Promise<FailedAttemptResult> {
  const redis = options.redisClient ?? getRedisClient();
  const maxAttempts = options.maxAttempts ?? config.LOCKOUT_MAX_ATTEMPTS;
  const windowSeconds = options.windowSeconds ?? config.LOCKOUT_WINDOW_SECONDS;
  const lockoutDurationSeconds = options.lockoutDurationSeconds ?? config.LOCKOUT_WINDOW_SECONDS;
  const bus = options.eventBus ?? defaultEventBus;

  const idHash = hashLockoutIdentifier(options.identifier);
  const attemptsKey = `rl:lockout:attempts:${options.keyPrefix}:${idHash}`;
  const activeKey = `rl:lockout:active:${options.keyPrefix}:${idHash}`;

  try {
    const attempts = await recordVelocity({
      redisClient: redis,
      key: attemptsKey,
      windowSeconds,
      incrementBy: 1,
    });

    if (attempts >= maxAttempts) {
      // Set lockout flag conditionally (NX) so repeated hits don't slide the window or flood events
      const wasSet = await redis.set(activeKey, '1', 'EX', lockoutDurationSeconds, 'NX');

      if (wasSet === 'OK') {
        const lockedUntil = new Date(Date.now() + lockoutDurationSeconds * 1000).toISOString();
        await bus.emit('security.lockout_triggered', {
          keyPrefix: options.keyPrefix,
          identifierHash: idHash,
          attemptCount: attempts,
          lockedUntil,
          ip: options.ip,
          businessId: options.businessId,
          triggeredAt: new Date().toISOString(),
        });
      }

      return {
        isLockedOut: true,
        attemptCount: attempts,
        retryAfterSeconds: lockoutDurationSeconds,
      };
    }

    return {
      isLockedOut: false,
      attemptCount: attempts,
      retryAfterSeconds: 0,
    };
  } catch (error) {
    logger.warn(
      { keyPrefix: options.keyPrefix, err: error instanceof Error ? error.message : String(error) },
      'Redis lockout tracking error - failing open to preserve service availability',
    );
    return {
      isLockedOut: false,
      attemptCount: 0,
      retryAfterSeconds: 0,
    };
  }
}

export interface LockoutStatus {
  locked: boolean;
  retryAfterSeconds: number;
}

/**
 * Checks whether an identifier is currently locked out.
 */
export async function isLockedOut(
  redisClient: Redis,
  keyPrefix: string,
  identifier: string,
  options?: { failClosed?: boolean },
): Promise<LockoutStatus> {
  const idHash = hashLockoutIdentifier(identifier);
  const activeKey = `rl:lockout:active:${keyPrefix}:${idHash}`;

  try {
    const ttl = await redisClient.ttl(activeKey);
    if (ttl > 0) {
      return {
        locked: true,
        retryAfterSeconds: ttl,
      };
    }
    return {
      locked: false,
      retryAfterSeconds: 0,
    };
  } catch (error) {
    if (options?.failClosed) {
      logger.error(
        { keyPrefix, err: error instanceof Error ? error.message : String(error) },
        'Redis lockout check error on security-sensitive guard - failing closed',
      );
      throw new ServiceUnavailableError(
        'Security verification service temporarily unavailable. Please retry shortly.',
      );
    }

    logger.warn(
      { keyPrefix, err: error instanceof Error ? error.message : String(error) },
      'Redis lockout check error - failing open to preserve service availability',
    );
    return {
      locked: false,
      retryAfterSeconds: 0,
    };
  }
}

/**
 * Clears failed attempts and active lockout state upon successful authentication or verification.
 */
export async function resetFailedAttempts(
  redisClient: Redis,
  keyPrefix: string,
  identifier: string,
): Promise<void> {
  const idHash = hashLockoutIdentifier(identifier);
  const attemptsKey = `rl:lockout:attempts:${keyPrefix}:${idHash}`;
  const activeKey = `rl:lockout:active:${keyPrefix}:${idHash}`;

  try {
    await redisClient.del(attemptsKey, activeKey);
  } catch (error) {
    logger.warn(
      { keyPrefix, err: error instanceof Error ? error.message : String(error) },
      'Redis lockout reset error',
    );
  }
}

export interface LockoutGuardOptions {
  redisClient?: Redis;
  keyPrefix: string;
  keyGenerator: (req: Request) => string;
  message?: string;
  failClosed?: boolean;
}

/**
 * Express middleware that checks lockout status before proceeding to the route handler.
 */
export function createLockoutGuard(options: LockoutGuardOptions): RequestHandler {
  const errorMessage =
    options.message ??
    'Account temporarily locked due to repeated failed attempts. Please try again later.';
  const failClosed = options.failClosed ?? true;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const redis = options.redisClient ?? getRedisClient();
      const identifier = options.keyGenerator(req);

      const status = await isLockedOut(redis, options.keyPrefix, identifier, { failClosed });
      if (status.locked) {
        res.setHeader('Retry-After', Math.max(1, status.retryAfterSeconds));
        next(new TooManyRequestsError(errorMessage));
        return;
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}
