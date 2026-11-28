import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createShutdownController, stopServer, resetServerShutdownForTesting } from '@/server.js';

describe('Server / Graceful Shutdown (Step 10.3)', () => {
  beforeEach(() => {
    resetServerShutdownForTesting();
  });

  it('closes HTTP server, schedulers, DB, and Redis exactly once on concurrent or repeated calls', async () => {
    const closeHttp = vi.fn((cb?: (err?: Error) => void) => cb?.());
    const stopRetentionScheduler = vi.fn();
    const stopCampaignScheduler = vi.fn();
    const stopJobRunner = vi.fn();
    const clearCampaignTimers = vi.fn();
    const clearWalletQueue = vi.fn();
    const closeDb = vi.fn().mockResolvedValue(undefined);
    const closeRedis = vi.fn().mockResolvedValue(undefined);
    const flushSentry = vi.fn().mockResolvedValue(undefined);

    const deps = {
      server: { close: closeHttp },
      stopRetentionScheduler,
      stopCampaignScheduler,
      stopJobRunner,
      clearCampaignTimers,
      clearWalletQueue,
      closeDb,
      closeRedis,
      flushSentry,
    };

    const [p1, p2] = [stopServer(deps), stopServer(deps)];
    await Promise.all([p1, p2]);
    // Sequential third call after completion must still be a no-op
    await stopServer(deps);

    expect(stopRetentionScheduler).toHaveBeenCalledTimes(1);
    expect(stopCampaignScheduler).toHaveBeenCalledTimes(1);
    expect(stopJobRunner).toHaveBeenCalledTimes(1);
    expect(clearCampaignTimers).toHaveBeenCalledTimes(1);
    expect(clearWalletQueue).toHaveBeenCalledTimes(1);
    expect(closeHttp).toHaveBeenCalledTimes(1);
    expect(closeDb).toHaveBeenCalledTimes(1);
    expect(closeRedis).toHaveBeenCalledTimes(1);
    expect(flushSentry).toHaveBeenCalledTimes(1);
  });

  it('closes DB and Redis even when HTTP server was never started (server: null)', async () => {
    const closeDb = vi.fn().mockResolvedValue(undefined);
    const closeRedis = vi.fn().mockResolvedValue(undefined);

    const controller = createShutdownController({
      server: null,
      stopRetentionScheduler: vi.fn(),
      stopJobRunner: vi.fn(),
      clearCampaignTimers: vi.fn(),
      clearWalletQueue: vi.fn(),
      closeDb,
      closeRedis,
    });

    await controller.stop();
    await controller.stop();

    expect(closeDb).toHaveBeenCalledTimes(1);
    expect(closeRedis).toHaveBeenCalledTimes(1);
  });

  it('still attempts Redis close if DB close rejects, and rejects cleanly', async () => {
    const closeDb = vi.fn().mockRejectedValue(new Error('DB disconnect timeout'));
    const closeRedis = vi.fn().mockResolvedValue(undefined);

    const controller = createShutdownController({
      server: { close: (cb) => cb?.() },
      stopRetentionScheduler: vi.fn(),
      stopJobRunner: vi.fn(),
      clearCampaignTimers: vi.fn(),
      clearWalletQueue: vi.fn(),
      closeDb,
      closeRedis,
    });

    await expect(controller.stop()).rejects.toThrow('DB disconnect timeout');
    expect(closeDb).toHaveBeenCalledTimes(1);
    expect(closeRedis).toHaveBeenCalledTimes(1);
  });
});
