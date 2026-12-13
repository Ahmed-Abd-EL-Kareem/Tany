import { describe, it, expect, vi } from 'vitest';
import { MessageLogsRepository } from '@/modules/messaging/logs.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type * as schema from '@/db/schema/index.js';

describe('MessageLogsRepository (SEC-07)', () => {
  it('updates message_logs status with monotonic failed guard and returns updated count', async () => {
    const returningFn = vi
      .fn()
      .mockResolvedValueOnce([{ id: 'mlg_1' }]) // transition to failed
      .mockResolvedValueOnce([]); // subsequent out-of-order sent rejected by ne(status, 'failed')

    const whereFn = vi.fn(() => ({ returning: returningFn }));
    const setFn = vi.fn(() => ({ where: whereFn }));
    const mockDb = {
      update: vi.fn(() => ({ set: setFn })),
    };

    const repo = new MessageLogsRepository({
      db: mockDb as unknown as PostgresJsDatabase<typeof schema>,
    });

    const failedCount = await repo.updateStatusByExternalId('wamid_monotonic_1', 'failed');
    expect(failedCount).toBe(1);
    expect(setFn).toHaveBeenCalledWith({ status: 'failed' });
    expect(whereFn).toHaveBeenCalledTimes(1);

    const outOfOrderCount = await repo.updateStatusByExternalId('wamid_monotonic_1', 'sent');
    expect(outOfOrderCount).toBe(0);
  });
});
