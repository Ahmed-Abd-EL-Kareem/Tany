import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as clientModule from '@/db/client.js';
import { resolveMigrationsFolder, isMainModule, runMigrations } from '@/db/migrate.js';

describe('DB Migration Module', () => {
  it('resolves a valid migrations directory containing meta/_journal.json', () => {
    const migrationsFolder = resolveMigrationsFolder();
    expect(fs.existsSync(migrationsFolder)).toBe(true);

    const journalPath = path.join(migrationsFolder, 'meta/_journal.json');
    expect(fs.existsSync(journalPath)).toBe(true);
  });

  it('evaluates isMainModule() as false during vitest test execution', () => {
    expect(isMainModule()).toBe(false);
  });

  it('evaluates isMainModule() as true when process.argv[1] matches migrate file', () => {
    const originalArgv1 = process.argv[1];
    try {
      const migrateFilePath = path.resolve('src/db/migrate.ts');
      process.argv[1] = migrateFilePath;
      expect(isMainModule()).toBe(true);

      // Verify Windows drive-letter case-insensitivity
      if (process.platform === 'win32') {
        process.argv[1] = migrateFilePath.toLowerCase();
        expect(isMainModule()).toBe(true);
      }
    } finally {
      process.argv[1] = originalArgv1;
    }
  });

  it('exports callable runMigrations function without automatic invocation', () => {
    expect(typeof runMigrations).toBe('function');
  });

  it('propagates error and closes migration client if migration fails', async () => {
    const mockEnd = vi.fn().mockResolvedValue(undefined);
    const mockSql = { end: mockEnd } as unknown as ReturnType<typeof clientModule.createSqlClient>;

    const createSqlClientSpy = vi.spyOn(clientModule, 'createSqlClient').mockReturnValue(mockSql);
    const createDbSpy = vi.spyOn(clientModule, 'createDb').mockImplementation(() => {
      throw new Error('Migration initialization failure');
    });

    try {
      await expect(runMigrations('postgres://localhost:5432/mock_db')).rejects.toThrow(
        'Migration initialization failure',
      );
      expect(mockEnd).toHaveBeenCalledTimes(1);
    } finally {
      createSqlClientSpy.mockRestore();
      createDbSpy.mockRestore();
    }
  });

  it('validates production environment requirements (JOB_RUNNER_BACKEND) (TNY-021)', async () => {
    const { parseEnv } = await import('@/config/env.js');
    const validProdEnv = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://app:secret@db.neon.tech/tany?sslmode=require',
      REDIS_URL: 'rediss://default:secret@upstash.io:6379',
      BETTER_AUTH_SECRET: 'real_production_auth_secret_minimum_16_chars',
      CARD_TOKEN_SECRET: 'real_production_card_token_secret_16_chars',
      SUPERADMIN_PASSWORD: 'real_production_superadmin_password_123!',
      MESSAGING_PROVIDER: 'manual',
      OTP_MESSAGING_PROVIDER: 'cloudapi',
      WHATSAPP_CLOUD_API_TOKEN: 'EAAG_test_cloudapi_token_123',
      WHATSAPP_PHONE_NUMBER_ID: '123456789012345',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_production_test_api_key',
      PHONE_OTP_ENABLED: 'true',
    };

    // When JOB_RUNNER_BACKEND is omitted in production, memory default is rejected
    expect(() => parseEnv(validProdEnv)).toThrow(
      /JOB_RUNNER_BACKEND=memory is not permitted in production/,
    );

    // When JOB_RUNNER_BACKEND: postgres is supplied, it succeeds
    expect(() => parseEnv({ ...validProdEnv, JOB_RUNNER_BACKEND: 'postgres' })).not.toThrow();
  });
});
