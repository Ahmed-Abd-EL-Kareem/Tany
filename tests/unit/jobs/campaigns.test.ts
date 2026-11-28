import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CampaignScheduler } from '@/jobs/campaigns.js';
import type { CampaignsService } from '@/modules/campaigns/index.js';

describe('CampaignScheduler (TNY-043)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('runs due campaigns and stranded reconciliation on runNow', async () => {
    const mockService = {
      processDueScheduledCampaigns: vi.fn().mockResolvedValue(2),
      reconcileStrandedCampaigns: vi.fn().mockResolvedValue(1),
    } as unknown as CampaignsService;

    const scheduler = new CampaignScheduler({
      service: mockService,
      intervalMs: 10_000,
    });

    const result = await scheduler.runNow();
    expect(result).toEqual({ launchedDue: 2, reconciledStranded: 1 });
    expect(mockService.processDueScheduledCampaigns).toHaveBeenCalledTimes(1);
    expect(mockService.reconcileStrandedCampaigns).toHaveBeenCalledTimes(1);
    expect(scheduler.isRunning()).toBe(false);
  });

  it('prevents overlapping runs when a tick is already in progress', async () => {
    let resolveFirst: (() => void) | null = null;
    const slowPromise = new Promise<number>((res) => {
      resolveFirst = () => res(1);
    });

    const mockService = {
      processDueScheduledCampaigns: vi.fn().mockReturnValue(slowPromise),
      reconcileStrandedCampaigns: vi.fn().mockResolvedValue(0),
    } as unknown as CampaignsService;

    const scheduler = new CampaignScheduler({ service: mockService });

    const p1 = scheduler.runNow();
    expect(scheduler.isRunning()).toBe(true);

    // Second run should be skipped while p1 is running
    const p2 = await scheduler.runNow();
    expect(p2).toBeNull();

    resolveFirst!();
    const r1 = await p1;
    expect(r1).toEqual({ launchedDue: 1, reconciledStranded: 0 });
    expect(scheduler.isRunning()).toBe(false);
  });

  it('catches and logs errors without throwing from runNow', async () => {
    const mockService = {
      processDueScheduledCampaigns: vi.fn().mockRejectedValue(new Error('DB failure')),
      reconcileStrandedCampaigns: vi.fn().mockResolvedValue(0),
    } as unknown as CampaignsService;

    const scheduler = new CampaignScheduler({ service: mockService });

    const result = await scheduler.runNow();
    expect(result).toBeNull();
    expect(scheduler.isRunning()).toBe(false);
  });

  it('starts and stops timers correctly', () => {
    const mockService = {
      processDueScheduledCampaigns: vi.fn().mockResolvedValue(0),
      reconcileStrandedCampaigns: vi.fn().mockResolvedValue(0),
    } as unknown as CampaignsService;

    const scheduler = new CampaignScheduler({
      service: mockService,
      intervalMs: 5000,
    });

    expect(scheduler.isScheduled()).toBe(false);
    scheduler.start();
    expect(scheduler.isScheduled()).toBe(true);

    scheduler.stop();
    expect(scheduler.isScheduled()).toBe(false);
  });
});
