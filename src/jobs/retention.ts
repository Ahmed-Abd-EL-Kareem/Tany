import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import { businessRepository } from '@/modules/business/index.js';
import { messageLogsRepository } from '@/modules/messaging/index.js';
import {
  RetentionService,
  type RetentionRunSummary,
} from '@/modules/compliance/index.js';

export interface RetentionSchedulerDependencies {
  service?: RetentionService;
  intervalMs?: number;
}

export class RetentionScheduler {
  private service: RetentionService;
  private intervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(deps: RetentionSchedulerDependencies = {}) {
    this.service =
      deps.service ??
      new RetentionService({
        listBusinessIds: () => businessRepository.listAllIds(),
        purgeMessageLogs: (businessId, cutoffDate, options) =>
          messageLogsRepository.purgeOlderThan(businessId, cutoffDate, options),
      });
    this.intervalMs = deps.intervalMs ?? config.RETENTION_JOB_INTERVAL_MS;
  }

  isRunning(): boolean {
    return this.running;
  }

  isScheduled(): boolean {
    return this.timer !== null;
  }

  async runNow(): Promise<RetentionRunSummary | null> {
    if (this.running) {
      logger.debug('Retention cleanup skipped because a previous run is still in progress');
      return null;
    }

    this.running = true;
    try {
      const summary = await this.service.runCleanupOnce();
      logger.info({ summary }, 'Scheduled retention cleanup finished');
      return summary;
    } catch (err) {
      logger.error({ err }, 'Unhandled error in scheduled retention cleanup');
      return null;
    } finally {
      this.running = false;
    }
  }

  start(): void {
    if (this.timer || this.intervalMs <= 0) {
      return;
    }

    this.timer = setInterval(() => {
      void this.runNow();
    }, this.intervalMs);

    // Avoid keeping Node process alive solely for the background retention interval
    this.timer.unref();

    logger.info({ intervalMs: this.intervalMs }, 'Retention cleanup scheduler started');
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info('Retention cleanup scheduler stopped');
    }
  }
}

export const retentionScheduler = new RetentionScheduler();

export function startRetentionScheduler(): void {
  retentionScheduler.start();
}

export function stopRetentionScheduler(): void {
  retentionScheduler.stop();
}
