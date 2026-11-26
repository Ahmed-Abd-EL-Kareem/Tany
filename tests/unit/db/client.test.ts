import { describe, it, expect, vi } from 'vitest';
import { checkDbHealth, createSqlClient, createDb } from '@/db/client.js';
import type postgres from 'postgres';

describe('DB / client and health check', () => {
  it('creates drizzle db instance from sql client', async () => {
    const sql = createSqlClient('postgres://app:app@localhost:5432/tany');
    const dbInstance = createDb(sql);

    expect(dbInstance).toBeDefined();
    await sql.end();
  });

  it('disables prepared statements automatically for Neon -pooler URLs', async () => {
    const sql = createSqlClient(
      'postgresql://user:pass@ep-shy-river-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require',
    );
    expect(sql.options.prepare).toBe(false);
    await sql.end();
  });

  it('reports ok when ping query resolves', async () => {
    const mockSql = vi.fn().mockResolvedValue([{ ping: 1 }]) as unknown as postgres.Sql;

    const result = await checkDbHealth(mockSql);

    expect(result.status).toBe('ok');
    expect(typeof result.latencyMs).toBe('number');
    expect(result.error).toBeUndefined();
  });

  it('reports fail when ping query rejects', async () => {
    const mockSql = vi
      .fn()
      .mockRejectedValue(new Error('Connection refused')) as unknown as postgres.Sql;

    const result = await checkDbHealth(mockSql);

    expect(result.status).toBe('fail');
    expect(result.error).toContain('Connection refused');
    expect(result.latencyMs).toBeUndefined();
  });
});
