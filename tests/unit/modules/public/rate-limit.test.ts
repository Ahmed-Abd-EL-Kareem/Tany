import { describe, it, expect, vi, beforeEach } from 'vitest';
import express, { type Request, type Response } from 'express';
import request from 'supertest';
import crypto from 'node:crypto';
import {
  createJoinIpRateLimiter,
  createJoinPhoneRateLimiter,
  createOtpVerifyPhoneRateLimiter,
  createPublicCardRateLimiter,
  JOIN_IP_MAX,
  JOIN_PHONE_MAX,
  OTP_VERIFY_PHONE_MAX,
  PUBLIC_CARD_MAX,
} from '@/modules/public/rate-limit.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import type { Redis } from 'ioredis';

/** Replicates the hash used by createJoinPhoneRateLimiter's keyGenerator */
function phoneHash(normalized: string): string {
  return '+' + crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

describe('Public Join Abuse Protection & Rate Limiting', () => {
  let mockRedis: {
    eval: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockRedis = {
      eval: vi.fn(),
    };
  });

  describe('createJoinIpRateLimiter', () => {
    function createTestApp(limiter: ReturnType<typeof createJoinIpRateLimiter>) {
      const app = express();
      app.set('trust proxy', 1);
      app.use(limiter);
      app.post('/join', (_req: Request, res: Response) => res.json({ success: true }));
      app.use(errorHandler);
      return app;
    }

    it('uses rl:join_ip:<clientIp> key and allows request under limit', async () => {
      mockRedis.eval.mockResolvedValue([1, 900000]); // count: 1, pttl: 15 mins

      const limiter = createJoinIpRateLimiter({
        redisClient: mockRedis as unknown as Redis,
      });

      const app = createTestApp(limiter);
      const res = await request(app)
        .post('/join')
        .set('X-Forwarded-For', '197.34.12.5')
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.any(String),
        1,
        'rl:join_ip:197.34.12.5',
        expect.any(Number),
      );
      expect(res.headers['ratelimit-limit']).toBe(String(JOIN_IP_MAX));
      expect(res.headers['ratelimit-remaining']).toBe(String(JOIN_IP_MAX - 1));
    });

    it('rejects with 429 Too Many Requests when IP threshold is exceeded', async () => {
      mockRedis.eval.mockResolvedValue([JOIN_IP_MAX + 1, 30000]); // exceeded

      const limiter = createJoinIpRateLimiter({
        redisClient: mockRedis as unknown as Redis,
      });

      const app = createTestApp(limiter);
      const res = await request(app)
        .post('/join')
        .set('X-Forwarded-For', '197.34.12.5')
        .expect(429);

      expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
      expect(res.body.error.message).toContain('Too many join attempts from this IP address');
      expect(res.headers['retry-after']).toBeDefined();
    });
  });

  describe('createJoinPhoneRateLimiter', () => {
    function createTestApp(limiter: ReturnType<typeof createJoinPhoneRateLimiter>) {
      const app = express();
      app.use(express.json());
      app.use(limiter);
      app.post('/join', (_req: Request, res: Response) => res.json({ success: true }));
      app.use(errorHandler);
      return app;
    }

    it('normalizes local Egyptian mobile number to canonical rl:join_phone:+<hash> key', async () => {
      mockRedis.eval.mockResolvedValue([1, 3600000]);

      const limiter = createJoinPhoneRateLimiter({
        redisClient: mockRedis as unknown as Redis,
      });

      const app = createTestApp(limiter);
      await request(app).post('/join').send({ phone: '01012345678' }).expect(200);

      const expectedKey = `rl:join_phone:${phoneHash('+201012345678')}`;
      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.any(String),
        1,
        expectedKey,
        expect.any(Number),
      );
    });

    it('normalizes formatted and Arabic-Indic digit phone numbers to identical Redis key', async () => {
      mockRedis.eval.mockResolvedValue([1, 3600000]);

      const limiter = createJoinPhoneRateLimiter({
        redisClient: mockRedis as unknown as Redis,
      });

      const app = createTestApp(limiter);

      // Formatted with spaces and international prefix
      await request(app).post('/join').send({ phone: '+20 10 1234 5678' }).expect(200);

      const expectedKey = `rl:join_phone:${phoneHash('+201012345678')}`;
      expect(mockRedis.eval).toHaveBeenLastCalledWith(
        expect.any(String),
        1,
        expectedKey,
        expect.any(Number),
      );

      // Arabic-Indic digits: ٠١٠١٢٣٤٥٦٧٨
      await request(app).post('/join').send({ phone: '٠١٠١٢٣٤٥٦٧٨' }).expect(200);

      expect(mockRedis.eval).toHaveBeenLastCalledWith(
        expect.any(String),
        1,
        expectedKey,
        expect.any(Number),
      );
    });

    it('rejects with 429 Too Many Requests when phone threshold is exceeded', async () => {
      mockRedis.eval.mockResolvedValue([JOIN_PHONE_MAX + 1, 60000]);

      const limiter = createJoinPhoneRateLimiter({
        redisClient: mockRedis as unknown as Redis,
      });

      const app = createTestApp(limiter);
      const res = await request(app).post('/join').send({ phone: '01012345678' }).expect(429);

      expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
      expect(res.body.error.message).toContain('Too many join attempts for this phone number');
      expect(res.headers['retry-after']).toBeDefined();
    });

    it('handles empty or non-string phone gracefully without crashing', async () => {
      mockRedis.eval.mockResolvedValue([1, 3600000]);

      const limiter = createJoinPhoneRateLimiter({
        redisClient: mockRedis as unknown as Redis,
      });

      const app = createTestApp(limiter);
      await request(app).post('/join').send({}).expect(200);

      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.any(String),
        1,
        'rl:join_phone:unknown_phone',
        expect.any(Number),
      );
    });
  });

  describe('createPublicCardRateLimiter', () => {
    function createTestApp(limiter: ReturnType<typeof createPublicCardRateLimiter>) {
      const app = express();
      app.set('trust proxy', 1);
      app.use(limiter);
      app.get('/cards/:publicId', (_req: Request, res: Response) => res.json({ success: true }));
      app.use(errorHandler);
      return app;
    }

    it('uses rl:public_card:<clientIp> key and allows request under limit', async () => {
      mockRedis.eval.mockResolvedValue([1, 60000]);

      const limiter = createPublicCardRateLimiter({
        redisClient: mockRedis as unknown as Redis,
      });

      const app = createTestApp(limiter);
      const res = await request(app)
        .get('/cards/crd_123')
        .set('X-Forwarded-For', '197.34.12.5')
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.any(String),
        1,
        'rl:public_card:197.34.12.5',
        expect.any(Number),
      );
      expect(res.headers['ratelimit-limit']).toBe(String(PUBLIC_CARD_MAX));
    });

    it('rejects with 429 Too Many Requests when threshold is exceeded', async () => {
      mockRedis.eval.mockResolvedValue([PUBLIC_CARD_MAX + 1, 30000]);

      const limiter = createPublicCardRateLimiter({
        redisClient: mockRedis as unknown as Redis,
      });

      const app = createTestApp(limiter);
      const res = await request(app)
        .get('/cards/crd_123')
        .set('X-Forwarded-For', '197.34.12.5')
        .expect(429);

      expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
      expect(res.body.error.message).toContain('Too many requests for card details');
      expect(res.headers['retry-after']).toBeDefined();
    });
  });

  describe('OpenAPI Documentation', () => {
    it('documents 429 Too Many Requests response for POST /api/v1/public/join/{programSlug}', async () => {
      await import('@/modules/public/openapi.js');
      const spec = buildOpenApiDocument();
      const endpoint = spec.paths?.['/api/v1/public/join/{programSlug}']?.post;

      expect(endpoint?.responses?.['429']).toBeDefined();
      expect(endpoint?.responses?.['429']?.description).toContain('Too many join attempts');
    });

    it('documents 429 Too Many Requests response for GET /api/v1/public/cards/{publicId}', async () => {
      await import('@/modules/public/openapi.js');
      const spec = buildOpenApiDocument();
      const endpoint = spec.paths?.['/api/v1/public/cards/{publicId}']?.get;

      expect(endpoint?.responses?.['429']).toBeDefined();
      expect(endpoint?.responses?.['429']?.description).toContain('Too many card view requests');
    });
  });

  describe('createOtpVerifyPhoneRateLimiter & SEC-09 Fail-Closed Behavior', () => {
    it('normalizes phone number for rl:otp_verify_phone and enforces OTP_VERIFY_PHONE_MAX', async () => {
      mockRedis.eval.mockResolvedValue([OTP_VERIFY_PHONE_MAX + 1, 120000]);

      const limiter = createOtpVerifyPhoneRateLimiter({
        redisClient: mockRedis as unknown as Redis,
      });

      const app = express();
      app.use(express.json());
      app.use(limiter);
      app.post('/otp/verify', (_req: Request, res: Response) => res.json({ success: true }));
      app.use(errorHandler);

      const res = await request(app)
        .post('/otp/verify')
        .send({ phone: '+20 10 1234 5678', code: '123456' })
        .expect(429);

      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.any(String),
        1,
        `rl:otp_verify_phone:${phoneHash('+201012345678')}`,
        expect.any(Number),
      );
      expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    });

    it('fails closed (503 SERVICE_UNAVAILABLE) when Redis errors on IP/phone/OTP limiters (SEC-09)', async () => {
      mockRedis.eval.mockRejectedValue(new Error('Redis connection lost'));

      for (const factory of [
        createJoinIpRateLimiter,
        createJoinPhoneRateLimiter,
        createOtpVerifyPhoneRateLimiter,
      ]) {
        const app = express();
        app.use(express.json());
        app.use(factory({ redisClient: mockRedis as unknown as Redis }));
        app.post('/sensitive', (_req: Request, res: Response) => res.json({ ok: true }));
        app.use(errorHandler);

        const res = await request(app)
          .post('/sensitive')
          .send({ phone: '01012345678' })
          .expect(503);
        expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
      }
    });

    it('continues to fail open (200 OK) for public card read rate limiter on Redis errors', async () => {
      mockRedis.eval.mockRejectedValue(new Error('Redis connection lost'));

      const app = express();
      app.use(createPublicCardRateLimiter({ redisClient: mockRedis as unknown as Redis }));
      app.get('/cards/:id', (_req: Request, res: Response) => res.json({ ok: true }));
      app.use(errorHandler);

      const res = await request(app).get('/cards/crd_123').expect(200);
      expect(res.body).toEqual({ ok: true });
    });
  });
});
