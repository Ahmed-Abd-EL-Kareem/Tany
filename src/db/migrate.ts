import { migrate } from 'drizzle-orm/postgres-js/migrator';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSqlClient, createDb } from '@/db/client.js';
import { getMigrationDatabaseUrl } from '@/config/migration-env.js';
import { logger } from '@/config/logger.js';

export function resolveMigrationsFolder(): string {
  const localFolder = path.resolve(import.meta.dirname, './migrations');
  if (fs.existsSync(path.join(localFolder, 'meta/_journal.json'))) {
    return localFolder;
  }
  return path.resolve(process.cwd(), 'src/db/migrations');
}

export async function runMigrations(databaseUrl?: string): Promise<void> {
  const targetUrl = databaseUrl ?? getMigrationDatabaseUrl();
  logger.info('Starting database migrations...');
  const migrationClient = createSqlClient(targetUrl, { max: 1 });

  try {
    const migrationDb = createDb(migrationClient);
    const migrationsFolder = resolveMigrationsFolder();
    await migrate(migrationDb, { migrationsFolder });
    logger.info('Database migrations completed successfully');
  } catch (err) {
    logger.error({ err }, 'Database migration failed');
    throw err;
  } finally {
    await migrationClient.end();
  }
}

export function isMainModule(): boolean {
  if (!process.argv[1]) return false;
  try {
    const currentFilePath = fileURLToPath(import.meta.url);
    const invokedFilePath = path.resolve(process.argv[1]);
    if (process.platform === 'win32') {
      return currentFilePath.toLowerCase() === invokedFilePath.toLowerCase();
    }
    return currentFilePath === invokedFilePath;
  } catch {
    return false;
  }
}

// Execute directly if run via CLI
if (isMainModule()) {
  runMigrations()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      logger.error({ err }, 'Failed to apply migrations');
      process.exit(1);
    });
}
