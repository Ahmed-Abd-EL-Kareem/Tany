import { migrate } from 'drizzle-orm/postgres-js/migrator';
import fs from 'node:fs';
import path from 'node:path';
import { createSqlClient, createDb } from '@/db/client.js';
import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';

export function resolveMigrationsFolder(): string {
  const localFolder = path.resolve(import.meta.dirname, './migrations');
  if (fs.existsSync(path.join(localFolder, 'meta/_journal.json'))) {
    return localFolder;
  }
  return path.resolve(process.cwd(), 'src/db/migrations');
}

export async function runMigrations(
  databaseUrl: string = config.DATABASE_URL_UNPOOLED || config.DATABASE_URL,
): Promise<void> {
  logger.info('Starting database migrations...');
  const migrationClient = createSqlClient(databaseUrl, { max: 1 });
  const migrationDb = createDb(migrationClient);

  try {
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

// Execute directly if run via CLI
if (process.env.NODE_ENV !== 'test') {
  runMigrations()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      logger.error({ err }, 'Failed to apply migrations');
      process.exit(1);
    });
}
