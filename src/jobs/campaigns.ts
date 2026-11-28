import { logger } from '@/config/logger.js';
import { campaignsService, type CampaignsService } from '@/modules/campaigns/index.js';

export interface CampaignSchedulerDependencies {
  service?: CampaignsService;
  intervalMs?: number;
}

export interface CampaignSchedulerRunSummary {
  launchedDue: number;
  reconciledStranded: number;
}

export class CampaignScheduler {
  private service: CampaignsService;
  private intervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(deps: CampaignSchedulerDependencies = {}) {
    this.service = deps.service ?? campaignsService;
    this.intervalMs = deps.intervalMs ?? 60_000; // 1 minute default cadence
  }

  isRunning(): boolean {
    return this.running;
  }

  isScheduled(): boolean {
    return this.timer !== null;
  }

  async runNow(): Promise<CampaignSchedulerRunSummary | null> {
    if (this.running) {
      logger.debug('Campaign scheduler tick skipped because previous tick is still in progress');
      return null;
    }

    this.running = true;
    try {
      const launchedDue = await this.service.processDueScheduledCampaigns();
      const reconciledStranded = await this.service.reconcileStrandedCampaigns();

      if (launchedDue > 0 || reconciledStranded > 0) {
        logger.info(
          { launchedDue, reconciledStranded },
          'Campaign maintenance scheduler completed tick with work',
        );
      }

      return { launchedDue, reconciledStranded };
    } catch (err) {
      logger.error({ err }, 'Unhandled error in campaign maintenance scheduler');
      return null;
    } finally {
      this.running = false;
    }
  }

  start(): void {
    if (this.timer || this.intervalMs <= 0) {
      return;
    }

    // Run once on startup (deferred next tick)
    setTimeout(() => {
      void this.runNow();
    }, 0).unref();

    this.timer = setInterval(() => {
      void this.runNow();
    }, this.intervalMs);

    this.timer.unref();
    logger.info({ intervalMs: this.intervalMs }, 'Campaign maintenance scheduler started');
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info('Campaign maintenance scheduler stopped');
    }
  }
}

export const campaignScheduler = new CampaignScheduler();

export function startCampaignScheduler(): void {
  campaignScheduler.start();
}

export function stopCampaignScheduler(): void {
  campaignScheduler.stop();
}
