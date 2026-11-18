import type postgres from 'postgres';
import { runMigrations } from '@/db/migrate.js';

export function assertTestEnvironment(): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'FATAL: Database test helpers must never be executed in production environment!',
    );
  }
}

export async function resetTestDatabase(sql: postgres.Sql): Promise<void> {
  assertTestEnvironment();

  // Query all user tables in public schema
  const tables = await sql<{ tablename: string }[]>`
    SELECT tablename 
    FROM pg_tables 
    WHERE schemaname = 'public' 
      AND tablename NOT LIKE '__drizzle%'
  `;

  if (tables.length > 0) {
    const tableNames = tables.map((t) => `"${t.tablename}"`).join(', ');
    await sql.unsafe(`TRUNCATE TABLE ${tableNames} RESTART IDENTITY CASCADE`);
  }
}

export async function setupTestDatabase(testDatabaseUrl: string): Promise<void> {
  assertTestEnvironment();
  await runMigrations(testDatabaseUrl);
}
