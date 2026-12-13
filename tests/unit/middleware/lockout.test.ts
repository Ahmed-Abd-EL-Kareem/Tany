import { describe, it, expect, vi, beforeEach } from 'vitest';
import express, { type Request, type Response } from 'express';
import request from 'supertest';
import type { Redis } from 'ioredis';
import {
  recordFailedAttempt,
  isLockedOut,
  resetFailedAttempts,
  createLockoutGuard,
  hashLockoutIdentifier,
} from '@/middleware/lockout.js';
import { TypedEventBus, type DomainEventMap } from '@/platform/events.js';
import { errorHandler } from '@/middleware/error-handler.js';

describe('Brute-Force Lockout Protection', () => {
  let mockRedis: {
    eval: ReturnType<typeof vi.fn>;
    set: ReturnType<typeof vi.fn>;
    ttl: ReturnType<typeof vi.fn>;
    del: ReturnType<typeof vi.fn>;
  };
  let testEventBus: TypedEventBus<DomainEventMap>;

  beforeEach(() => {
    mockRedis = {
      eval: vi.fn(),
      set: vi.fn(),
      ttl: vi.fn(),
      del: vi.fn(),
    };
    testEventBus = new TypedEventBus<DomainEventMap>();
  });

  describe('hashLockoutIdentifier', () => {
    it('generates deterministic SHA-256 slice for identifiers without leaking raw PII', () => {
      const hash1 = hashLockoutIdentifier('01012345678');
      const hash2 = hashLockoutIdentifier(' 01012345678 ');
      expect(hash1).toHaveLength(16);
      expect(hash1).toBe(hash2);
      expect(hash1).not.toContain('01012345678');
    });
  });

  describe('recordFailedAttempt', () => {
    it('increments attempts counter on failure without locking when under threshold', async () => {
      mockRedis.eval.mockResolvedValue(1);

      const result = await recordFailedAttempt({
        redisClient: mockRedis as unknown as Redis,
        keyPrefix: 'auth',
        identifier: 'user@example.com',
        maxAttempts: 5,
        windowSeconds: 900,
        eventBus: testEventBus,
      });

      expect(result.isLockedOut).toBe(false);
      expect(result.attemptCount).toBe(1);
      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.stringContaining('INCRBY'),
        1,
        expect.stringContaining('rl:lockout:attempts:auth:'),
        1,
        900,
      );
      expect(mockRedis.set).not.toHaveBeenCalled();
    });

    it('activates lockout with NX and emits security.lockout_triggered when attempts reach threshold', async () => {
      mockRedis.eval.mockResolvedValue(5);
      mockRedis.set.mockResolvedValue('OK');

      const emitSpy = vi.spyOn(testEventBus, 'emit');

      const result = await recordFailedAttempt({
        redisClient: mockRedis as unknown as Redis,
        keyPrefix: 'otp',
        identifier: '+201012345678',
        maxAttempts: 5,
        windowSeconds: 900,
        lockoutDurationSeconds: 900,
        eventBus: testEventBus,
        businessId: 'biz_test_1',
        ip: '197.34.12.5',
      });

      expect(result.isLockedOut).toBe(true);
      expect(result.attemptCount).toBe(5);
      expect(result.retryAfterSeconds).toBe(900);
      expect(mockRedis.set).toHaveBeenCalledWith(
        expect.stringContaining('rl:lockout:active:otp:'),
        '1',
        'EX',
        900,
        'NX',
      );
      expect(emitSpy).toHaveBeenCalledWith(
        'security.lockout_triggered',
        expect.objectContaining({
          keyPrefix: 'otp',
          attemptCount: 5,
          businessId: 'biz_test_1',
          ip: '197.34.12.5',
        }),
      );
    });

    it('does not re-emit lockout event or reset duration when key is already actively locked (NX returns null)', async () => {
      mockRedis.eval.mockResolvedValue(6);
      mockRedis.set.mockResolvedValue(null); // NX did not set because key already exists

      const emitSpy = vi.spyOn(testEventBus, 'emit');

      const result = await recordFailedAttempt({
        redisClient: mockRedis as unknown as Redis,
        keyPrefix: 'otp',
        identifier: '+201012345678',
        maxAttempts: 5,
        eventBus: testEventBus,
      });

      expect(result.isLockedOut).toBe(true);
      expect(emitSpy).not.toHaveBeenCalled();
    });

    it('fails open when Redis throws during failure recording', async () => {
      mockRedis.eval.mockRejectedValue(new Error('Redis timeout'));

      const result = await recordFailedAttempt({
        redisClient: mockRedis as unknown as Redis,
        keyPrefix: 'auth',
        identifier: 'fail@example.com',
      });

      expect(result.isLockedOut).toBe(false);
      expect(result.attemptCount).toBe(0);
    });
  });

  describe('isLockedOut', () => {
    it('returns locked: false when active lockout TTL is -2 (key does not exist)', async () => {
      mockRedis.ttl.mockResolvedValue(-2);

      const status = await isLockedOut(mockRedis as unknown as Redis, 'auth', 'user@example.com');
      expect(status.locked).toBe(false);
      expect(status.retryAfterSeconds).toBe(0);
    });

    it('returns locked: true with retryAfterSeconds when active lockout TTL > 0', async () => {
      mockRedis.ttl.mockResolvedValue(300);

      const status = await isLockedOut(mockRedis as unknown as Redis, 'auth', 'user@example.com');
      expect(status.locked).toBe(true);
      expect(status.retryAfterSeconds).toBe(300);
    });
  });

  describe('resetFailedAttempts', () => {
    it('deletes both attempts counter and active lockout keys', async () => {
      mockRedis.del.mockResolvedValue(2);

      await resetFailedAttempts(mockRedis as unknown as Redis, 'auth', 'user@example.com');
      expect(mockRedis.del).toHaveBeenCalledWith(
        expect.stringContaining('rl:lockout:attempts:auth:'),
        expect.stringContaining('rl:lockout:active:auth:'),
      );
    });
  });

  describe('createLockoutGuard middleware', () => {
    function createTestApp(guard: ReturnType<typeof createLockoutGuard>) {
      const app = express();
      app.use(express.json());
      app.post('/login', guard, (_req: Request, res: Response) => res.json({ success: true }));
      app.use(errorHandler);
      return app;
    }

    it('allows request when identifier is not locked out', async () => {
      mockRedis.ttl.mockResolvedValue(-2);

      const guard = createLockoutGuard({
        redisClient: mockRedis as unknown as Redis,
        keyPrefix: 'auth',
        keyGenerator: (req) => req.body?.email ?? 'unknown',
      });

      const app = createTestApp(guard);
      const res = await request(app).post('/login').send({ email: 'good@example.com' }).expect(200);

      expect(res.body.success).toBe(true);
    });

    it('rejects with 429 Too Many Requests and Retry-After header when locked out', async () => {
      mockRedis.ttl.mockResolvedValue(450);

      const guard = createLockoutGuard({
        redisClient: mockRedis as unknown as Redis,
        keyPrefix: 'auth',
        keyGenerator: (req) => req.body?.email ?? 'unknown',
      });

      const app = createTestApp(guard);
      const res = await request(app)
        .post('/login')
        .send({ email: 'locked@example.com' })
        .expect(429);

      expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
      expect(res.body.error.message).toContain('Account temporarily locked');
      expect(res.headers['retry-after']).toBe('450');
    });

    it('fails closed with 503 SERVICE_UNAVAILABLE by default when Redis errors (SEC-09)', async () => {
      mockRedis.ttl.mockRejectedValue(new Error('Redis unavailable'));

      const guard = createLockoutGuard({
        redisClient: mockRedis as unknown as Redis,
        keyPrefix: 'auth',
        keyGenerator: (req) => req.body?.email ?? 'unknown',
      });

      const app = createTestApp(guard);
      const res = await request(app).post('/login').send({ email: 'user@example.com' }).expect(503);

      expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    });

    it('allows request when failClosed is explicitly set to false and Redis errors', async () => {
      mockRedis.ttl.mockRejectedValue(new Error('Redis unavailable'));

      const guard = createLockoutGuard({
        redisClient: mockRedis as unknown as Redis,
        keyPrefix: 'auth',
        keyGenerator: (req) => req.body?.email ?? 'unknown',
        failClosed: false,
      });

      const app = createTestApp(guard);
      const res = await request(app).post('/login').send({ email: 'user@example.com' }).expect(200);

      expect(res.body.success).toBe(true);
    });
  });
});
