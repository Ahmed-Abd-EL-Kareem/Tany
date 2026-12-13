import { describe, it, expect } from 'vitest';
import { parseMigrationEnv, getMigrationDatabaseUrl } from '@/config/migration-env.js';

describe('Config / Migration Environment Validation (DEP-02)', () => {
  it('succeeds in production with only DATABASE_URL_UNPOOLED (no email/redis/messaging secrets)', () => {
    const parsed = parseMigrationEnv({
      NODE_ENV: 'production',
      DATABASE_URL_UNPOOLED: 'postgresql://user:pass@ep-host.neon.tech/neondb?sslmode=require',
    });

    expect(parsed.NODE_ENV).toBe('production');
    expect(parsed.targetDatabaseUrl).toBe(
      'postgresql://user:pass@ep-host.neon.tech/neondb?sslmode=require',
    );
  });

  it('prefers DATABASE_URL_UNPOOLED over DATABASE_URL when both are provided', () => {
    const url = getMigrationDatabaseUrl({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@ep-pooler.neon.tech/neondb?sslmode=require',
      DATABASE_URL_UNPOOLED: 'postgresql://user:pass@ep-direct.neon.tech/neondb?sslmode=require',
    });

    expect(url).toBe('postgresql://user:pass@ep-direct.neon.tech/neondb?sslmode=require');
  });

  it('throws when both DATABASE_URL and DATABASE_URL_UNPOOLED are missing or blank', () => {
    expect(() => parseMigrationEnv({ NODE_ENV: 'development', DATABASE_URL: '' })).toThrowError(
      /DATABASE_URL or DATABASE_URL_UNPOOLED is required/,
    );
  });

  it('enforces sslmode=require/verify-full/verify-ca in production', () => {
    expect(() =>
      parseMigrationEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@ep-host.neon.tech/neondb',
      }),
    ).toThrowError(/sslmode=require/);

    expect(() =>
      parseMigrationEnv({
        NODE_ENV: 'production',
        DATABASE_URL_UNPOOLED: 'postgresql://user:pass@ep-host.neon.tech/neondb?sslmode=disable',
      }),
    ).toThrowError(/sslmode=require/);
  });

  it('allows local non-SSL postgres URL in development and test', () => {
    expect(
      getMigrationDatabaseUrl({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgres://app:app@localhost:5432/tany',
      }),
    ).toBe('postgres://app:app@localhost:5432/tany');
  });
});
