import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { type Request, type Response } from 'express';
import { handleHealthCheck } from '@/routes/health.js';
import { createApp } from '@/app.js';

describe('Routes / Health Check & OpenAPI endpoints', () => {
  it('returns 200 and ok status when all services are healthy', async () => {
    const mockDbChecker = vi.fn().mockResolvedValue({ status: 'ok', latencyMs: 3 });
    const mockRedisChecker = vi.fn().mockResolvedValue({ status: 'ok', latencyMs: 1 });

    const req = {} as Request;
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    } as unknown as Response;

    await handleHealthCheck(req, res, mockDbChecker, mockRedisChecker);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'ok',
        data: expect.objectContaining({
          services: {
            database: { status: 'ok', latencyMs: 3 },
            redis: { status: 'ok', latencyMs: 1 },
          },
        }),
      }),
    );
  });

  it('returns 503 and degraded status when database is failing', async () => {
    const mockDbChecker = vi
      .fn()
      .mockResolvedValue({ status: 'fail', error: 'Connection refused' });
    const mockRedisChecker = vi.fn().mockResolvedValue({ status: 'ok', latencyMs: 1 });

    const req = {} as Request;
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    } as unknown as Response;

    await handleHealthCheck(req, res, mockDbChecker, mockRedisChecker);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'degraded',
        data: expect.objectContaining({
          services: {
            database: { status: 'fail', error: 'Connection refused' },
            redis: { status: 'ok', latencyMs: 1 },
          },
        }),
      }),
    );
  });

  it('serves OpenAPI specification at /openapi.json', async () => {
    const app = createApp();
    const res = await request(app).get('/openapi.json');

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.0');
    expect(res.body.paths['/api/v1/health']).toBeDefined();
  });

  it('serves Swagger UI at /docs', async () => {
    const app = createApp();
    const res = await request(app).get('/docs/');

    expect(res.status).toBe(200);
    expect(res.text).toContain('swagger');
  });
});
