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
});
