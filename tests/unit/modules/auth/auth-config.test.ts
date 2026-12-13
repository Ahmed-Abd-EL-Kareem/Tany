import { describe, it, expect, vi } from 'vitest';
import { buildBetterAuthConfig } from '@/modules/auth/config.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@/db/schema/index.js';
import { createApp } from '@/app.js';
import { getRedisClient } from '@/platform/redis.js';

describe('buildBetterAuthConfig', () => {
  const dummyDb = {} as PostgresJsDatabase<typeof schema>;

  it('builds auth config with correct base options and credentials provider', () => {
    const config = buildBetterAuthConfig(
      {
        BETTER_AUTH_SECRET: 'super_secret_test_key_1234567890',
        BETTER_AUTH_URL: 'http://localhost:4000',
        NODE_ENV: 'development',
      },
      { db: dummyDb },
    );

    expect(config.baseURL).toBe('http://localhost:4000');
    expect(config.secret).toBe('super_secret_test_key_1234567890');
    expect(config.emailAndPassword?.enabled).toBe(true);
    expect(config.advanced?.cookiePrefix).toBe('tany');
  });

  it('enforces secure cookies in production environment', () => {
    const config = buildBetterAuthConfig(
      {
        BETTER_AUTH_SECRET: 'production_secret_key_1234567890',
        BETTER_AUTH_URL: 'https://api.tany.app',
        NODE_ENV: 'production',
      },
      { db: dummyDb },
    );

    expect(config.advanced?.useSecureCookies).toBe(true);

    const sessionCookieAttrs = config.advanced?.cookies?.session_token?.attributes;
    expect(sessionCookieAttrs).toBeDefined();
    expect(sessionCookieAttrs?.secure).toBe(true);
    expect(sessionCookieAttrs?.httpOnly).toBe(true);
    expect(sessionCookieAttrs?.sameSite).toBe('lax');
  });

  it('disables secure cookie requirement in development environment', () => {
    const config = buildBetterAuthConfig(
      {
        BETTER_AUTH_SECRET: 'development_secret_key_1234567890',
        BETTER_AUTH_URL: 'http://localhost:4000',
        NODE_ENV: 'development',
      },
      { db: dummyDb },
    );

    expect(config.advanced?.useSecureCookies).toBe(false);

    const sessionCookieAttrs = config.advanced?.cookies?.session_token?.attributes;
    expect(sessionCookieAttrs).toBeDefined();
    expect(sessionCookieAttrs?.secure).toBe(false);
    expect(sessionCookieAttrs?.httpOnly).toBe(true);
  });

  it('disables secure cookie requirement in test environment', () => {
    const config = buildBetterAuthConfig(
      {
        BETTER_AUTH_SECRET: 'test_secret_key_1234567890',
        BETTER_AUTH_URL: 'http://localhost:4000',
        NODE_ENV: 'test',
      },
      { db: dummyDb },
    );

    expect(config.advanced?.useSecureCookies).toBe(false);

    const sessionCookieAttrs = config.advanced?.cookies?.session_token?.attributes;
    expect(sessionCookieAttrs?.secure).toBe(false);
    expect(sessionCookieAttrs?.httpOnly).toBe(true);
  });

  it('wires trustedOrigins from APP_BASE_URL, BETTER_AUTH_URL, and CORS_ORIGINS without wildcards', () => {
    const config = buildBetterAuthConfig(
      {
        BETTER_AUTH_SECRET: 'production_secret_key_1234567890',
        BETTER_AUTH_URL: 'https://api.tany.eg',
        APP_BASE_URL: 'https://app.tany.eg',
        CORS_ORIGINS: 'https://dashboard.tany.eg, *',
        NODE_ENV: 'production',
      },
      { db: dummyDb },
    );

    expect(config.trustedOrigins).toEqual([
      'https://api.tany.eg',
      'https://app.tany.eg',
      'https://dashboard.tany.eg',
    ]);
  });
});

import request from 'supertest';
import { buildOpenApiDocument } from '@/platform/openapi.js';

describe('Express Better Auth mount order', () => {
  it('mounts Better Auth handler before express.json body parser', async () => {
    const evalSpy = vi.spyOn(getRedisClient(), 'eval').mockResolvedValue([1, 60000] as never);
    try {
      const app = createApp();

      // Verify /api/auth/ok responds from the Better Auth handler
      const res = await request(app).get('/api/auth/ok');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
    } finally {
      evalSpy.mockRestore();
    }
  });

  it('includes /api/auth/ok in generated OpenAPI specification', () => {
    const doc = buildOpenApiDocument();
    expect(doc.paths?.['/api/auth/ok']).toBeDefined();
    expect(doc.paths?.['/api/auth/ok']?.get).toBeDefined();
  });
});
