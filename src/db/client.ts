import postgres from 'postgres';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@/db/schema/index.js';
import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';

export interface DbHealthResult {
  status: 'ok' | 'fail';
  latencyMs?: number;
  error?: string;
}

export function createSqlClient(
  url: string = config.DATABASE_URL,
  options?: postgres.Options<Record<string, never>>,
): postgres.Sql {
  // Neon pooled endpoints (-pooler.) use PgBouncer transaction pooling where prepared statements are unsupported
  const isNeonPooler = url.includes('-pooler.');

  return postgres(url, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 15,
    ...(isNeonPooler ? { prepare: false } : {}),
    ...options,
  });
}

export function createDb(sqlClient: postgres.Sql): PostgresJsDatabase<typeof schema> {
  return drizzle(sqlClient, { schema });
}

// Global default clients
let sqlInstance: postgres.Sql | null = null;
let dbInstance: PostgresJsDatabase<typeof schema> | null = null;

export function getSqlClient(): postgres.Sql {
  if (!sqlInstance) {
    sqlInstance = createSqlClient();
  }
  return sqlInstance;
}

export function getDb(): PostgresJsDatabase<typeof schema> {
  if (!dbInstance) {
    dbInstance = createDb(getSqlClient());
  }
  return dbInstance;
}

export const db = new Proxy({} as PostgresJsDatabase<typeof schema>, {
  get(_target, prop: string | symbol) {
    const instance = getDb();
    const value = instance[prop as keyof typeof instance];
    if (typeof value === 'function') {
      return (value as (...args: unknown[]) => unknown).bind(instance);
    }
    return value;
  },
});

export async function checkDbHealth(
  sqlClient: postgres.Sql = getSqlClient(),
): Promise<DbHealthResult> {
  const start = performance.now();
  try {
    await sqlClient`SELECT 1 as ping`;
    const latencyMs = Math.round(performance.now() - start);
    return {
      status: 'ok',
      latencyMs,
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown database error';
    logger.warn({ err: errorMessage }, 'Database health check ping failed');
    return {
      status: 'fail',
      error: errorMessage,
    };
  }
}

export async function closeDb(
  sqlClient: postgres.Sql = sqlInstance ?? getSqlClient(),
): Promise<void> {
  if (sqlClient) {
    await sqlClient.end({ timeout: 5 });
    sqlInstance = null;
    dbInstance = null;
  }
}
