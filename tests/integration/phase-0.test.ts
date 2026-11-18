import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app.js';
import { parseEnv } from '@/config/env.js';
import { createSqlClient, checkDbHealth } from '@/db/client.js';
import { createRedisClient, checkRedisHealth } from '@/platform/redis.js';
import { setupTestDatabase, resetTestDatabase } from '../helpers/db.js';
import type postgres from 'postgres';
import type { Redis } from 'ioredis';

describe('Phase 0 Integration Test Suite', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ?? 'postgres://app_test:app_test@localhost:5433/tany_test';
  const testRedisUrl = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380';

  let sql: postgres.Sql;
  let redis: Redis;
  const app = createApp();

  beforeAll(async () => {
    sql = createSqlClient(testDbUrl);
    redis = createRedisClient(testRedisUrl);
  });

  afterAll(async () => {
    if (sql) {
      await sql.end({ timeout: 5 });
    }
    if (redis && redis.status !== 'end') {
      await redis.quit();
    }
  });

  it('runs database migrations cleanly on an empty database', async () => {
    await setupTestDatabase(testDbUrl);
    await resetTestDatabase(sql);
    expect(true).toBe(true);
  });

  it('connects to real Postgres and reports db status ok', async () => {
    const dbHealth = await checkDbHealth(sql);
    expect(dbHealth.status).toBe('ok');
    expect(typeof dbHealth.latencyMs).toBe('number');
  });

  it('connects to real Redis and reports redis status ok', async () => {
    const redisHealth = await checkRedisHealth(redis);
    expect(redisHealth.status).toBe('ok');
    expect(typeof redisHealth.latencyMs).toBe('number');
  });

  it('GET /api/v1/health returns 200 OK with live database and redis metrics', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.data).toBeDefined();
    expect(res.body.data.timestamp).toBeDefined();
    expect(typeof res.body.data.uptime).toBe('number');
    expect(res.body.data.services.database.status).toBe('ok');
    expect(res.body.data.services.redis.status).toBe('ok');
  });

  it('returns standard 404 body for unknown route', async () => {
    const res = await request(app).get('/api/v1/unmatched-unknown-path');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: expect.stringContaining('Route not found'),
      },
    });
  });

  it('returns standard 400 INVALID_JSON body for malformed JSON payload', async () => {
    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"bad_json: true');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON payload in request body',
      },
    });
  });

  it('/openapi.json returns valid OpenAPI 3.0 spec containing /api/v1/health', async () => {
    const res = await request(app).get('/openapi.json');

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.0');
    expect(res.body.info.title).toBe('Tany API');
    expect(res.body.paths['/api/v1/health']).toBeDefined();
    expect(res.body.paths['/api/v1/health'].get.responses['200']).toBeDefined();
  });

  it('/docs serves interactive Swagger UI HTML', async () => {
    const res = await request(app).get('/docs/');

    expect(res.status).toBe(200);
    expect(res.text).toContain('swagger');
  });

  it('refuses to start when required environment variables are missing', () => {
    expect(() => parseEnv({})).toThrowError(/Environment variable validation failed/);
    expect(() => parseEnv({})).toThrowError(/DATABASE_URL is required/);
    expect(() => parseEnv({})).toThrowError(/REDIS_URL is required/);
    expect(() => parseEnv({})).toThrowError(/BETTER_AUTH_SECRET is required/);
    expect(() => parseEnv({})).toThrowError(/CARD_TOKEN_SECRET is required/);
  });
});
