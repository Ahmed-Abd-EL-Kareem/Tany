import { generateUuid } from '@/platform/ids.js';
import { logger } from '@/config/logger.js';
import { getJobRunner, type JobRunner } from '@/platform/job-runner.js';

export type WalletJobType =
  'update_card_object' | 'update_business_classes' | 'deactivate_customer_passes';

export interface WalletJob<T = Record<string, unknown>> {
  id: string;
  type: WalletJobType;
  payload: T;
  attempts: number;
  maxAttempts: number;
  backoffMs: number;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  lastError?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type JobHandler<T = Record<string, unknown>> = (payload: T) => Promise<void>;

export class WalletQueue {
  private jobs = new Map<string, WalletJob<Record<string, unknown>>>();
  private handlers = new Map<WalletJobType, JobHandler<Record<string, unknown>>>();
  private activeTimers = new Set<NodeJS.Timeout>();
  private jobRunner?: JobRunner;

  constructor(deps: { jobRunner?: JobRunner } = {}) {
    this.jobRunner = deps.jobRunner;
  }

  private resolveJobRunner(): JobRunner {
    return this.jobRunner ?? getJobRunner();
  }

  registerHandler<T extends Record<string, unknown>>(
    type: WalletJobType,
    handler: JobHandler<T>,
  ): void {
    const typedHandler = handler as unknown as JobHandler<Record<string, unknown>>;
    this.handlers.set(type, typedHandler);
    this.resolveJobRunner().registerHandler(`wallet.${type}`, typedHandler);
  }

  async enqueue<T extends Record<string, unknown>>(
    type: WalletJobType,
    payload: T,
    options: { maxAttempts?: number; backoffMs?: number } = {},
  ): Promise<WalletJob<T>> {
    const job: WalletJob<T> = {
      id: generateUuid(),
      type,
      payload,
      attempts: 0,
      maxAttempts: options.maxAttempts ?? 3,
      backoffMs: options.backoffMs ?? 1000,
      status: 'pending',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    this.jobs.set(job.id, job);

    const runner = this.resolveJobRunner();
    if (runner.backend !== 'memory') {
      const enqueued = await runner.enqueue(`wallet.${type}`, payload, options);
      job.id = enqueued.id;
      this.jobs.set(job.id, job);
      return job;
    }

    // Schedule execution asynchronously on next tick in memory mode
    const timer = setTimeout(() => {
      this.activeTimers.delete(timer);
      this.executeJob(job.id).catch((err) => {
        logger.error({ err, jobId: job.id }, 'Unhandled error in wallet job execution');
      });
    }, 0);
    this.activeTimers.add(timer);

    return job;
  }

  async executeJob(jobId: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job || job.status === 'completed' || job.status === 'processing') {
      return;
    }

    const handler = this.handlers.get(job.type);
    if (!handler) {
      logger.warn({ type: job.type, jobId }, 'No handler registered for wallet job type');
      job.status = 'failed';
      job.lastError = `No handler registered for ${job.type}`;
      job.updatedAt = new Date();
      return;
    }

    job.status = 'processing';
    job.attempts += 1;
    job.updatedAt = new Date();

    try {
      await handler(job.payload);
      job.status = 'completed';
      job.updatedAt = new Date();
      logger.debug(
        { jobId: job.id, type: job.type },
        'Wallet background job completed successfully',
      );
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      job.lastError = errorMessage;
      job.updatedAt = new Date();

      if (job.attempts < job.maxAttempts) {
        job.status = 'pending';
        // Exponential backoff: backoffMs * 2^(attempts - 1)
        const delay = job.backoffMs * Math.pow(2, job.attempts - 1);
        logger.warn(
          {
            jobId: job.id,
            type: job.type,
            attempt: job.attempts,
            maxAttempts: job.maxAttempts,
            delay,
          },
          'Wallet job failed, scheduling retry with backoff',
        );

        const retryTimer = setTimeout(() => {
          this.activeTimers.delete(retryTimer);
          this.executeJob(jobId).catch(() => {});
        }, delay);
        this.activeTimers.add(retryTimer);
      } else {
        job.status = 'failed';
        logger.error(
          { jobId: job.id, type: job.type, attempts: job.attempts, error: errorMessage },
          'Wallet job failed permanently after reaching max retry attempts',
        );
      }
    }
  }

  getJob(jobId: string): WalletJob | null {
    return this.jobs.get(jobId) || null;
  }

  getJobsByType(type: WalletJobType): WalletJob[] {
    return Array.from(this.jobs.values()).filter((j) => j.type === type);
  }

  getPendingJobs(): WalletJob[] {
    return Array.from(this.jobs.values()).filter((j) => j.status === 'pending');
  }

  getCompletedJobs(): WalletJob[] {
    return Array.from(this.jobs.values()).filter((j) => j.status === 'completed');
  }

  getFailedJobs(): WalletJob[] {
    return Array.from(this.jobs.values()).filter((j) => j.status === 'failed');
  }

  clear(): void {
    for (const timer of this.activeTimers) {
      clearTimeout(timer);
    }
    this.activeTimers.clear();
    this.jobs.clear();
  }
}

export const walletQueue = new WalletQueue();
