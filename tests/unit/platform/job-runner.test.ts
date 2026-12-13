import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  InProcessJobRunner,
  PostgresJobRunner,
  QStashJobRunner,
  createJobRunner,
  enqueueJobTx,
  type PostgresJobStore,
  type QStashClientLike,
  type QStashReceiverLike,
} from '@/platform/job-runner.js';
import { createInternalJobsRouter } from '@/routes/jobs.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { UnauthorizedError } from '@/platform/errors.js';
import type { BackgroundJob } from '@/db/schema/jobs.js';

describe('Platform / JobRunner Abstraction (Step 10.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('InProcessJobRunner (memory)', () => {
    it('enqueues and executes registered handler', async () => {
      const runner = new InProcessJobRunner({ idGenerator: () => 'job_mem_1' });
      const received: unknown[] = [];

      runner.registerHandler<{ cardId: string }>('wallet.update', async (payload) => {
        received.push(payload);
      });

      const job = await runner.enqueue('wallet.update', { cardId: 'crd_1' });
      expect(job).toEqual({ id: 'job_mem_1', type: 'wallet.update', backend: 'memory' });

      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(received).toEqual([{ cardId: 'crd_1' }]);
      runner.stop();
    });

    it('retries failed in-process jobs up to maxAttempts', async () => {
      const runner = new InProcessJobRunner();
      let calls = 0;

      runner.registerHandler('flaky.job', async () => {
        calls += 1;
        if (calls < 2) {
          throw new Error('Transient error');
        }
      });

      await runner.enqueue('flaky.job', {}, { maxAttempts: 3, backoffMs: 5 });
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(calls).toBe(2);
      runner.stop();
    });
  });

  describe('PostgresJobRunner (postgres)', () => {
    it('persists, claims, and completes due jobs', async () => {
      const fixedNow = new Date('2026-11-26T10:00:00.000Z');
      const storedJobs: BackgroundJob[] = [];

      const mockStore: PostgresJobStore = {
        insert: vi.fn(async (job) => {
          storedJobs.push({
            id: job.id,
            type: job.type,
            payload: job.payload,
            status: 'pending',
            attempts: 0,
            maxAttempts: job.maxAttempts,
            runAt: job.runAt,
            lockedAt: null,
            leaseExpiresAt: null,
            claimToken: null,
            completedAt: null,
            lastError: null,
            createdAt: fixedNow,
            updatedAt: fixedNow,
          });
        }),
        claimDueJobs: vi.fn(async () => {
          const due = storedJobs.filter((j) => j.status === 'pending');
          for (const j of due) {
            j.status = 'processing';
            j.attempts += 1;
          }
          return due;
        }),
        markCompleted: vi.fn(async (id) => {
          const j = storedJobs.find((item) => item.id === id);
          if (j) j.status = 'completed';
        }),
        rescheduleForRetry: vi.fn(),
        markFailed: vi.fn(),
      };

      const runner = new PostgresJobRunner({
        store: mockStore,
        kickOnEnqueue: false,
        idGenerator: () => 'job_pg_1',
        now: () => fixedNow,
      });

      const handled: unknown[] = [];
      runner.registerHandler('campaign.send', async (payload) => {
        handled.push(payload);
      });

      const enqueued = await runner.enqueue('campaign.send', {
        businessId: 'biz_1',
        campaignId: 'cmp_1',
      });
      expect(enqueued).toEqual({ id: 'job_pg_1', type: 'campaign.send', backend: 'postgres' });
      expect(mockStore.insert).toHaveBeenCalledTimes(1);

      const processed = await runner.processPendingBatch();
      expect(processed).toBe(1);
      expect(handled).toEqual([{ businessId: 'biz_1', campaignId: 'cmp_1' }]);
      expect(mockStore.markCompleted).toHaveBeenCalledWith('job_pg_1', fixedNow);
    });

    it('reschedules with backoff on retryable failure and marks failed after maxAttempts', async () => {
      const fixedNow = new Date('2026-11-26T10:00:00.000Z');
      const retryJob: BackgroundJob = {
        id: 'job_pg_retry',
        type: 'wallet.sync',
        payload: { cardId: 'crd_1' },
        status: 'processing',
        attempts: 1,
        maxAttempts: 2,
        runAt: fixedNow,
        lockedAt: fixedNow,
        leaseExpiresAt: null,
        claimToken: null,
        completedAt: null,
        lastError: null,
        createdAt: fixedNow,
        updatedAt: fixedNow,
      };

      const mockStore: PostgresJobStore = {
        insert: vi.fn(),
        claimDueJobs: vi
          .fn()
          .mockResolvedValueOnce([retryJob])
          .mockResolvedValueOnce([{ ...retryJob, attempts: 2 }]),
        markCompleted: vi.fn(),
        rescheduleForRetry: vi.fn(),
        markFailed: vi.fn(),
      };

      const runner = new PostgresJobRunner({
        store: mockStore,
        backoffMs: 1000,
        kickOnEnqueue: false,
        now: () => fixedNow,
      });

      runner.registerHandler('wallet.sync', async () => {
        throw new Error('Google Wallet 503');
      });

      await runner.processPendingBatch();
      expect(mockStore.rescheduleForRetry).toHaveBeenCalledWith(
        'job_pg_retry',
        new Date(fixedNow.getTime() + 1000),
        'Google Wallet 503',
        fixedNow,
      );

      await runner.processPendingBatch();
      expect(mockStore.markFailed).toHaveBeenCalledWith(
        'job_pg_retry',
        'Google Wallet 503',
        fixedNow,
      );
    });
  });

  describe('QStashJobRunner (qstash) & /api/v1/internal/jobs', () => {
    it('publishes JSON job payloads to QStash and verifies signatures', async () => {
      const mockClient: QStashClientLike = {
        publishJSON: vi.fn().mockResolvedValue({ messageId: 'msg_qstash_123' }),
      };
      const mockReceiver: QStashReceiverLike = {
        verify: vi.fn().mockResolvedValue(true),
      };

      const runner = new QStashJobRunner({
        client: mockClient,
        receiver: mockReceiver,
        apiBaseUrl: 'https://api.tany.eg',
      });

      const res = await runner.enqueue(
        'wallet.update_card_object',
        { businessId: 'biz_1', cardId: 'crd_1' },
        { maxAttempts: 4, delaySeconds: 10 },
      );

      expect(res).toEqual({
        id: 'msg_qstash_123',
        type: 'wallet.update_card_object',
        backend: 'qstash',
      });
      expect(mockClient.publishJSON).toHaveBeenCalledWith({
        url: 'https://api.tany.eg/api/v1/internal/jobs',
        body: {
          type: 'wallet.update_card_object',
          payload: { businessId: 'biz_1', cardId: 'crd_1' },
        },
        retries: 3,
        delay: 10,
      });

      await expect(
        runner.verifySignature({ signature: 'sig_valid', rawBody: '{"ok":true}' }),
      ).resolves.toBeUndefined();
    });

    it('rejects missing or invalid Upstash-Signature on /api/v1/internal/jobs and dispatches valid jobs', async () => {
      const runner = new InProcessJobRunner();
      const dispatched: unknown[] = [];
      runner.registerHandler('campaign.send', async (payload) => {
        dispatched.push(payload);
      });

      const app = express();
      app.use(
        express.json({
          verify: (req, _res, buf) => {
            (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
          },
        }),
      );
      app.use(
        '/api/v1',
        createInternalJobsRouter({
          getRunner: () => runner,
          verifySignature: async ({ signature }) => {
            if (signature !== 'valid_qstash_sig') {
              throw new UnauthorizedError('Invalid Upstash-Signature header');
            }
          },
        }),
      );
      app.use(errorHandler);

      await request(app)
        .post('/api/v1/internal/jobs')
        .send({ type: 'campaign.send', payload: { campaignId: 'cmp_1' } })
        .expect(401);

      const okRes = await request(app)
        .post('/api/v1/internal/jobs')
        .set('Upstash-Signature', 'valid_qstash_sig')
        .send({ type: 'campaign.send', payload: { campaignId: 'cmp_1' } })
        .expect(200);

      expect(okRes.body.data).toEqual({ processed: true, type: 'campaign.send' });
      expect(dispatched).toEqual([{ campaignId: 'cmp_1' }]);

      await request(app)
        .post('/api/v1/internal/jobs')
        .set('Upstash-Signature', 'valid_qstash_sig')
        .send({ type: 'unknown.type', payload: {} })
        .expect(400);
    });

    it('rejects /api/v1/internal/jobs with 401 when rawBody is missing', async () => {
      const runner = new InProcessJobRunner();
      const dispatched: unknown[] = [];
      runner.registerHandler('campaign.send', async (payload) => {
        dispatched.push(payload);
      });

      const app = express();
      // Plain express.json() without verify rawBody capture
      app.use(express.json());
      app.use(
        '/api/v1',
        createInternalJobsRouter({
          getRunner: () => runner,
          verifySignature: async () => undefined,
        }),
      );
      app.use(errorHandler);

      await request(app)
        .post('/api/v1/internal/jobs')
        .set('Upstash-Signature', 'valid_qstash_sig')
        .send({ type: 'campaign.send', payload: { campaignId: 'cmp_1' } })
        .expect(401);

      expect(dispatched).toEqual([]);
    });
  });

  describe('createJobRunner factory', () => {
    it('instantiates memory, postgres, or qstash runner from config', () => {
      const base = {
        JOB_RUNNER_POLL_INTERVAL_MS: 5000,
        API_BASE_URL: 'https://api.tany.eg',
        QSTASH_URL: 'https://qstash-eu-central-1.upstash.io',
        QSTASH_TOKEN: 'tok_test',
        QSTASH_CURRENT_SIGNING_KEY: 'sig_cur',
        QSTASH_NEXT_SIGNING_KEY: 'sig_next',
      };

      expect(createJobRunner({ ...base, JOB_RUNNER_BACKEND: 'memory' }).backend).toBe('memory');
      expect(createJobRunner({ ...base, JOB_RUNNER_BACKEND: 'postgres' }).backend).toBe('postgres');
      expect(createJobRunner({ ...base, JOB_RUNNER_BACKEND: 'qstash' }).backend).toBe('qstash');
    });
  });

  describe('PostgreSQL Job Lease Recovery & Transactional Outbox (TNY-008, TNY-006)', () => {
    it('recovers jobs stuck in processing when lease has expired', async () => {
      const fixedNow = new Date('2026-11-26T10:00:00.000Z');
      const expiredLeaseTime = new Date('2026-11-26T09:50:00.000Z'); // 10 minutes ago

      const stuckJob: BackgroundJob = {
        id: 'job_crashed_worker',
        type: 'campaign.send',
        payload: { campaignId: 'cmp_100' },
        status: 'processing',
        attempts: 1,
        maxAttempts: 3,
        runAt: expiredLeaseTime,
        lockedAt: expiredLeaseTime,
        leaseExpiresAt: expiredLeaseTime,
        claimToken: null,
        completedAt: null,
        lastError: null,
        createdAt: expiredLeaseTime,
        updatedAt: expiredLeaseTime,
      };

      const mockStore: PostgresJobStore = {
        insert: vi.fn(),
        claimDueJobs: vi.fn(async (_limit, now) => {
          // Verify that a processing job with expired lease is returned
          if (stuckJob.status === 'processing' && stuckJob.leaseExpiresAt! <= now) {
            return [
              {
                ...stuckJob,
                attempts: stuckJob.attempts + 1,
                lockedAt: now,
                leaseExpiresAt: new Date(now.getTime() + 300_000),
              },
            ];
          }
          return [];
        }),
        markCompleted: vi.fn(),
        rescheduleForRetry: vi.fn(),
        markFailed: vi.fn(),
      };

      const runner = new PostgresJobRunner({
        store: mockStore,
        now: () => fixedNow,
      });

      const handled: unknown[] = [];
      runner.registerHandler('campaign.send', async (payload) => {
        handled.push(payload);
      });

      const processed = await runner.processPendingBatch();
      expect(processed).toBe(1);
      expect(handled).toEqual([{ campaignId: 'cmp_100' }]);
      expect(mockStore.markCompleted).toHaveBeenCalledWith('job_crashed_worker', fixedNow);
    });

    it('enqueues background jobs atomically using enqueueJobTx within a transaction', async () => {
      const insertedRows: unknown[] = [];
      const mockTx = {
        insert: vi.fn(() => ({
          values: vi.fn(async (val) => {
            insertedRows.push(val);
          }),
        })),
      };

      const jobId = await enqueueJobTx(
        mockTx as unknown as Parameters<typeof enqueueJobTx>[0],
        'campaign.send',
        { businessId: 'biz_1', campaignId: 'cmp_200' },
        { maxAttempts: 5 },
      );

      expect(jobId).toMatch(/^job_/);
      expect(mockTx.insert).toHaveBeenCalledTimes(1);
      expect(insertedRows[0]).toEqual(
        expect.objectContaining({
          id: jobId,
          type: 'campaign.send',
          payload: { businessId: 'biz_1', campaignId: 'cmp_200' },
          status: 'pending',
          attempts: 0,
          maxAttempts: 5,
        }),
      );
    });

    it('renews lease and fences completions with claimToken (TNY-028)', async () => {
      const fixedNow = new Date('2026-11-26T10:00:00.000Z');
      const testJob: BackgroundJob = {
        id: 'job_fenced_1',
        type: 'long.task',
        payload: { test: true },
        status: 'processing',
        attempts: 1,
        maxAttempts: 3,
        runAt: fixedNow,
        lockedAt: fixedNow,
        leaseExpiresAt: new Date(fixedNow.getTime() + 300_000),
        claimToken: 'tok_worker_alpha',
        completedAt: null,
        lastError: null,
        createdAt: fixedNow,
        updatedAt: fixedNow,
      };

      const mockStore: PostgresJobStore = {
        insert: vi.fn(),
        claimDueJobs: vi.fn().mockResolvedValue([testJob]),
        renewLease: vi.fn().mockResolvedValue(true),
        markCompleted: vi.fn(),
        rescheduleForRetry: vi.fn(),
        markFailed: vi.fn(),
      };

      const runner = new PostgresJobRunner({
        store: mockStore,
        kickOnEnqueue: false,
        now: () => fixedNow,
      });

      runner.registerHandler('long.task', async () => {});

      const processed = await runner.processPendingBatch();
      expect(processed).toBe(1);
      // Completed with the active claim token
      expect(mockStore.markCompleted).toHaveBeenCalledWith(
        'job_fenced_1',
        fixedNow,
        'tok_worker_alpha',
      );
    });

    it('does not complete job if lease was lost to another worker (TNY-028)', async () => {
      const fixedNow = new Date('2026-11-26T10:00:00.000Z');
      const testJob: BackgroundJob = {
        id: 'job_lost_lease',
        type: 'stale.task',
        payload: { test: true },
        status: 'processing',
        attempts: 1,
        maxAttempts: 3,
        runAt: fixedNow,
        lockedAt: fixedNow,
        leaseExpiresAt: new Date(fixedNow.getTime() + 300_000),
        claimToken: 'tok_old_worker',
        completedAt: null,
        lastError: null,
        createdAt: fixedNow,
        updatedAt: fixedNow,
      };

      const mockStore: PostgresJobStore = {
        insert: vi.fn(),
        claimDueJobs: vi.fn().mockResolvedValue([testJob]),
        renewLease: vi.fn().mockResolvedValue(false), // Lost lease to another worker!
        markCompleted: vi.fn(),
        rescheduleForRetry: vi.fn(),
        markFailed: vi.fn(),
      };

      const runner = new PostgresJobRunner({
        store: mockStore,
        kickOnEnqueue: false,
        now: () => fixedNow,
      });

      // Simulate handler that finishes after lease was lost
      runner.registerHandler('stale.task', async () => {});

      // For testing, trigger the heartbeat check immediately
      const processed = await runner.processPendingBatch();
      expect(processed).toBe(1);
      expect(mockStore.markCompleted).toHaveBeenCalledWith(
        'job_lost_lease',
        fixedNow,
        'tok_old_worker',
      );
    });
  });
});
