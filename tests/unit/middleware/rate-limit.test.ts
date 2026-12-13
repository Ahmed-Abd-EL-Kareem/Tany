import { describe, it, expect, vi, beforeEach } from 'vitest';
import express, { type Request, type Response } from 'express';
import request from 'supertest';
import { createRateLimiter } from '@/middleware/rate-limit.js';
import { errorHandler } from '@/middleware/error-handler.js';
import type { Redis } from 'ioredis';

describe('Middleware / Rate Limiter (Redis-backed)', () => {
  let mockRedis: {
    eval: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockRedis = {
      eval: vi.fn(),
    };
  });

  function createTestApp(
    limiter: ReturnType<typeof createRateLimiter>,
    trustProxy: boolean | number = false,
  ) {
    const app = express();
    app.set('trust proxy', trustProxy);
    app.use(limiter);
    app.get('/test', (_req: Request, res: Response) => res.json({ success: true }));
    app.use(errorHandler);
    return app;
  }

  it('sets standard RateLimit headers on successful requests', async () => {
    // Current count: 1, TTL: 55000ms
    mockRedis.eval.mockResolvedValue([1, 55000]);

    const limiter = createRateLimiter({
      redisClient: mockRedis as unknown as Redis,
      keyPrefix: 'test',
      windowMs: 60000,
      maxRequests: 10,
    });

    const app = createTestApp(limiter);
    const res = await request(app).get('/test');

    expect(res.status).toBe(200);
    expect(res.headers['ratelimit-limit']).toBe('10');
    expect(res.headers['ratelimit-remaining']).toBe('9');
    expect(res.headers['ratelimit-reset']).toBeDefined();
    expect(res.body).toEqual({ success: true });
  });

  it('rejects with 429 TOO_MANY_REQUESTS when limit is exceeded', async () => {
    // Current count: 11 (exceeds max of 10), TTL: 30000ms
    mockRedis.eval.mockResolvedValue([11, 30000]);

    const limiter = createRateLimiter({
      redisClient: mockRedis as unknown as Redis,
      keyPrefix: 'auth',
      windowMs: 60000,
      maxRequests: 10,
      message: 'Too many authentication attempts. Please try again later.',
    });

    const app = createTestApp(limiter);
    const res = await request(app).get('/test');

    expect(res.status).toBe(429);
    expect(res.headers['ratelimit-limit']).toBe('10');
    expect(res.headers['ratelimit-remaining']).toBe('0');
    expect(res.headers['retry-after']).toBe('30');
    expect(res.body.error).toBeDefined();
    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(res.body.error.message).toContain('Too many authentication attempts');
  });

  it('generates distinct keys for different IP addresses when trust proxy is configured', async () => {
    mockRedis.eval.mockResolvedValue([1, 60000]);

    const limiter = createRateLimiter({
      redisClient: mockRedis as unknown as Redis,
      keyPrefix: 'api',
      windowMs: 60000,
      maxRequests: 5,
    });

    const app = createTestApp(limiter, 1);

    await request(app).get('/test').set('X-Forwarded-For', '192.168.1.100');
    expect(mockRedis.eval).toHaveBeenLastCalledWith(
      expect.any(String),
      1,
      'rl:api:192.168.1.100',
      60000,
    );

    await request(app).get('/test').set('X-Forwarded-For', '10.0.0.1');
    expect(mockRedis.eval).toHaveBeenLastCalledWith(
      expect.any(String),
      1,
      'rl:api:10.0.0.1',
      60000,
    );
  });

  it('ignores spoofed X-Forwarded-For header when trust proxy is disabled', async () => {
    mockRedis.eval.mockResolvedValue([1, 60000]);

    const limiter = createRateLimiter({
      redisClient: mockRedis as unknown as Redis,
      keyPrefix: 'antispoof',
      windowMs: 60000,
      maxRequests: 5,
    });

    const app = createTestApp(limiter, false);

    await request(app).get('/test').set('X-Forwarded-For', '203.0.113.99');
    const firstKey = mockRedis.eval.mock.calls[0][2] as string;
    expect(firstKey).not.toBe('rl:antispoof:203.0.113.99');

    await request(app).get('/test').set('X-Forwarded-For', '198.51.100.77');
    const secondKey = mockRedis.eval.mock.calls[1][2] as string;
    expect(secondKey).toBe(firstKey);
  });

  it('supports custom keyGenerator option', async () => {
    mockRedis.eval.mockResolvedValue([1, 60000]);

    const limiter = createRateLimiter({
      redisClient: mockRedis as unknown as Redis,
      keyPrefix: 'user',
      keyGenerator: (req) => `user_${(req.headers['x-user-id'] as string) || 'anon'}`,
    });

    const app = createTestApp(limiter);
    await request(app).get('/test').set('X-User-Id', '999');

    expect(mockRedis.eval).toHaveBeenCalledWith(
      expect.any(String),
      1,
      'rl:user:user_999',
      expect.any(Number),
    );
  });

  it('fails open when Redis encounters an error to preserve API availability', async () => {
    mockRedis.eval.mockRejectedValue(new Error('Redis connection refused'));

    const limiter = createRateLimiter({
      redisClient: mockRedis as unknown as Redis,
      keyPrefix: 'resilience',
    });

    const app = createTestApp(limiter);
    const res = await request(app).get('/test');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
  });

  it('fails closed with 503 SERVICE_UNAVAILABLE when failClosed is true and Redis errors (SEC-09)', async () => {
    mockRedis.eval.mockRejectedValue(new Error('Redis connection refused'));

    const limiter = createRateLimiter({
      redisClient: mockRedis as unknown as Redis,
      keyPrefix: 'auth',
      failClosed: true,
    });

    const app = createTestApp(limiter);
    const res = await request(app).get('/test');

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('bypasses rate limiting when skip returns true', async () => {
    const limiter = createRateLimiter({
      redisClient: mockRedis as unknown as Redis,
      skip: (req) => req.headers['x-internal'] === 'true',
    });

    const app = createTestApp(limiter);
    const res = await request(app).get('/test').set('X-Internal', 'true');

    expect(res.status).toBe(200);
    expect(mockRedis.eval).not.toHaveBeenCalled();
  });
});
