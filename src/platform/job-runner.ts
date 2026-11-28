import { and, asc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { Client as QStashClient, Receiver as QStashReceiver } from '@upstash/qstash';
import { config as globalConfig, type Env } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { BackgroundJob } from '@/db/schema/jobs.js';
import { BadRequestError, UnauthorizedError } from '@/platform/errors.js';
import { generatePrefixedId } from '@/platform/ids.js';

export type JobRunnerBackend = 'memory' | 'postgres' | 'qstash';

export type JobHandler<T = Record<string, unknown>> = (payload: T) => Promise<void>;

export interface EnqueueJobOptions {
  maxAttempts?: number;
  backoffMs?: number;
  delaySeconds?: number;
}

export interface EnqueuedJob {
  id: string;
  type: string;
  backend: JobRunnerBackend;
}

export interface JobRunner {
  readonly backend: JobRunnerBackend;
  registerHandler<T = Record<string, unknown>>(type: string, handler: JobHandler<T>): void;
  enqueue<T = Record<string, unknown>>(
    type: string,
    payload: T,
    options?: EnqueueJobOptions,
  ): Promise<EnqueuedJob>;
  dispatch(type: string, payload: Record<string, unknown>): Promise<void>;
  start?(): void;
  stop?(): void;
}

export class JobHandlerRegistry {
  private handlers = new Map<string, JobHandler<Record<string, unknown>>>();

  register<T = Record<string, unknown>>(type: string, handler: JobHandler<T>): void {
    this.handlers.set(type, handler as JobHandler<Record<string, unknown>>);
  }

  get(type: string): JobHandler<Record<string, unknown>> | undefined {
    return this.handlers.get(type);
  }

  has(type: string): boolean {
    return this.handlers.has(type);
  }

  async execute(type: string, payload: Record<string, unknown>): Promise<void> {
    const handler = this.handlers.get(type);
    if (!handler) {
      throw new BadRequestError(`No job handler registered for type '${type}'`);
    }
    await handler(payload);
  }
}

export class InProcessJobRunner implements JobRunner {
  readonly backend: JobRunnerBackend = 'memory';
  private registry: JobHandlerRegistry;
  private activeTimers = new Set<NodeJS.Timeout>();
  private idGenerator: () => string;

  constructor(deps: { registry?: JobHandlerRegistry; idGenerator?: () => string } = {}) {
    this.registry = deps.registry ?? new JobHandlerRegistry();
    this.idGenerator = deps.idGenerator ?? (() => generatePrefixedId('job'));
  }

  registerHandler<T = Record<string, unknown>>(type: string, handler: JobHandler<T>): void {
    this.registry.register(type, handler);
  }

  async enqueue<T = Record<string, unknown>>(
    type: string,
    payload: T,
    options: EnqueueJobOptions = {},
  ): Promise<EnqueuedJob> {
    const id = this.idGenerator();
    const maxAttempts = options.maxAttempts ?? 3;
    const backoffMs = options.backoffMs ?? 1000;
    const initialDelayMs = Math.max(0, (options.delaySeconds ?? 0) * 1000);

    this.scheduleAttempt(
      id,
      type,
      payload as Record<string, unknown>,
      1,
      maxAttempts,
      backoffMs,
      initialDelayMs,
    );

    return { id, type, backend: this.backend };
  }

  private scheduleAttempt(
    id: string,
    type: string,
    payload: Record<string, unknown>,
    attempt: number,
    maxAttempts: number,
    backoffMs: number,
    delayMs: number,
  ): void {
    const timer = setTimeout(() => {
      this.activeTimers.delete(timer);
      this.registry.execute(type, payload).catch((err: unknown) => {
        const errorMessage = err instanceof Error ? err.message : String(err);
        if (attempt < maxAttempts) {
          const nextDelay = backoffMs * Math.pow(2, attempt - 1);
          logger.warn(
            { jobId: id, type, attempt, maxAttempts, delayMs: nextDelay, error: errorMessage },
            'In-process job failed, scheduling retry',
          );
          this.scheduleAttempt(id, type, payload, attempt + 1, maxAttempts, backoffMs, nextDelay);
        } else {
          logger.error(
            { jobId: id, type, attempts: attempt, error: errorMessage },
            'In-process job failed permanently after max attempts',
          );
        }
      });
    }, delayMs);

    this.activeTimers.add(timer);
  }

  async dispatch(type: string, payload: Record<string, unknown>): Promise<void> {
    await this.registry.execute(type, payload);
  }

  stop(): void {
    for (const timer of this.activeTimers) {
      clearTimeout(timer);
    }
    this.activeTimers.clear();
  }
}

export interface PostgresJobStore {
  insert(job: {
    id: string;
    type: string;
    payload: Record<string, unknown>;
    maxAttempts: number;
    runAt: Date;
  }): Promise<void>;
  claimDueJobs(limit: number, now: Date): Promise<BackgroundJob[]>;
  renewLease?(id: string, token: string, newLeaseExpiresAt: Date): Promise<boolean>;
  markCompleted(id: string, now: Date, token?: string): Promise<void>;
  rescheduleForRetry(
    id: string,
    nextRunAt: Date,
    lastError: string,
    now: Date,
    token?: string,
  ): Promise<void>;
  markFailed(id: string, lastError: string, now: Date, token?: string): Promise<void>;
}

export class DrizzlePostgresJobStore implements PostgresJobStore {
  readonly leaseDurationMs: number;

  constructor(deps: { leaseDurationMs?: number } = {}) {
    this.leaseDurationMs = deps.leaseDurationMs ?? 300_000; // 5 minutes default
  }

  async insert(job: {
    id: string;
    type: string;
    payload: Record<string, unknown>;
    maxAttempts: number;
    runAt: Date;
  }): Promise<void> {
    await defaultDb.insert(schema.backgroundJobs).values({
      id: job.id,
      type: job.type,
      payload: job.payload,
      status: 'pending',
      attempts: 0,
      maxAttempts: job.maxAttempts,
      runAt: job.runAt,
    });
  }

  async claimDueJobs(limit: number, now: Date): Promise<BackgroundJob[]> {
    return defaultDb.transaction(async (tx) => {
      const due = await tx
        .select()
        .from(schema.backgroundJobs)
        .where(
          or(
            and(eq(schema.backgroundJobs.status, 'pending'), lte(schema.backgroundJobs.runAt, now)),
            and(
              eq(schema.backgroundJobs.status, 'processing'),
              or(
                isNull(schema.backgroundJobs.leaseExpiresAt),
                lte(schema.backgroundJobs.leaseExpiresAt, now),
              ),
            ),
          ),
        )
        .orderBy(asc(schema.backgroundJobs.runAt))
        .limit(limit)
        .for('update', { skipLocked: true });

      const claimed: BackgroundJob[] = [];
      const leaseExpiresAt = new Date(now.getTime() + this.leaseDurationMs);

      for (const row of due) {
        // Poison pill guard: If a job's lease expired and it already exhausted its maxAttempts, fail it
        if (row.attempts >= row.maxAttempts) {
          await tx
            .update(schema.backgroundJobs)
            .set({
              status: 'failed',
              lockedAt: null,
              leaseExpiresAt: null,
              claimToken: null,
              lastError: 'Job lease expired and max attempts reached',
              updatedAt: now,
            })
            .where(eq(schema.backgroundJobs.id, row.id));
          continue;
        }

        const claimToken = generatePrefixedId('tok');
        const [updated] = await tx
          .update(schema.backgroundJobs)
          .set({
            status: 'processing',
            claimToken,
            attempts: sql`${schema.backgroundJobs.attempts} + 1`,
            lockedAt: now,
            leaseExpiresAt,
            updatedAt: now,
          })
          .where(eq(schema.backgroundJobs.id, row.id))
          .returning();

        if (updated) {
          claimed.push(updated);
        }
      }
      return claimed;
    });
  }

  async renewLease(id: string, token: string, newLeaseExpiresAt: Date): Promise<boolean> {
    const updated = await defaultDb
      .update(schema.backgroundJobs)
      .set({
        leaseExpiresAt: newLeaseExpiresAt,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.backgroundJobs.id, id),
          eq(schema.backgroundJobs.status, 'processing'),
          eq(schema.backgroundJobs.claimToken, token),
        ),
      )
      .returning({ id: schema.backgroundJobs.id });

    return updated.length > 0;
  }

  async markCompleted(id: string, now: Date, token?: string): Promise<void> {
    const conditions = [
      eq(schema.backgroundJobs.id, id),
      eq(schema.backgroundJobs.status, 'processing'),
    ];
    if (token) {
      conditions.push(eq(schema.backgroundJobs.claimToken, token));
    }
    await defaultDb
      .update(schema.backgroundJobs)
      .set({
        status: 'completed',
        completedAt: now,
        lockedAt: null,
        leaseExpiresAt: null,
        claimToken: null,
        updatedAt: now,
      })
      .where(and(...conditions));
  }

  async rescheduleForRetry(
    id: string,
    nextRunAt: Date,
    lastError: string,
    now: Date,
    token?: string,
  ): Promise<void> {
    const conditions = [
      eq(schema.backgroundJobs.id, id),
      eq(schema.backgroundJobs.status, 'processing'),
    ];
    if (token) {
      conditions.push(eq(schema.backgroundJobs.claimToken, token));
    }
    await defaultDb
      .update(schema.backgroundJobs)
      .set({
        status: 'pending',
        runAt: nextRunAt,
        lockedAt: null,
        leaseExpiresAt: null,
        claimToken: null,
        lastError,
        updatedAt: now,
      })
      .where(and(...conditions));
  }

  async markFailed(id: string, lastError: string, now: Date, token?: string): Promise<void> {
    const conditions = [
      eq(schema.backgroundJobs.id, id),
      eq(schema.backgroundJobs.status, 'processing'),
    ];
    if (token) {
      conditions.push(eq(schema.backgroundJobs.claimToken, token));
    }
    await defaultDb
      .update(schema.backgroundJobs)
      .set({
        status: 'failed',
        lockedAt: null,
        leaseExpiresAt: null,
        claimToken: null,
        lastError,
        updatedAt: now,
      })
      .where(and(...conditions));
  }
}

export interface PostgresJobRunnerOptions {
  registry?: JobHandlerRegistry;
  store?: PostgresJobStore;
  pollIntervalMs?: number;
  backoffMs?: number;
  batchSize?: number;
  leaseDurationMs?: number;
  heartbeatIntervalMs?: number;
  kickOnEnqueue?: boolean;
  idGenerator?: () => string;
  now?: () => Date;
}

export class PostgresJobRunner implements JobRunner {
  readonly backend: JobRunnerBackend = 'postgres';
  private registry: JobHandlerRegistry;
  private store: PostgresJobStore;
  private pollIntervalMs: number;
  private backoffMs: number;
  private batchSize: number;
  private leaseDurationMs: number;
  private heartbeatIntervalMs: number;
  private kickOnEnqueue: boolean;
  private idGenerator: () => string;
  private now: () => Date;
  private timer: NodeJS.Timeout | null = null;
  private processing = false;
  private running = false;

  constructor(deps: PostgresJobRunnerOptions = {}) {
    this.registry = deps.registry ?? new JobHandlerRegistry();
    this.store = deps.store ?? new DrizzlePostgresJobStore();
    this.pollIntervalMs = deps.pollIntervalMs ?? globalConfig.JOB_RUNNER_POLL_INTERVAL_MS;
    this.backoffMs = deps.backoffMs ?? 1000;
    this.batchSize = deps.batchSize ?? 10;
    this.leaseDurationMs = deps.leaseDurationMs ?? 300_000;
    this.heartbeatIntervalMs =
      deps.heartbeatIntervalMs ?? Math.min(60_000, Math.floor(this.leaseDurationMs / 3));
    this.kickOnEnqueue = deps.kickOnEnqueue ?? true;
    this.idGenerator = deps.idGenerator ?? (() => generatePrefixedId('job'));
    this.now = deps.now ?? (() => new Date());
  }

  registerHandler<T = Record<string, unknown>>(type: string, handler: JobHandler<T>): void {
    this.registry.register(type, handler);
  }

  kick(): void {
    if (this.kickOnEnqueue) {
      setTimeout(() => {
        void this.processPendingBatch();
      }, 0).unref();
    }
  }

  async enqueue<T = Record<string, unknown>>(
    type: string,
    payload: T,
    options: EnqueueJobOptions = {},
  ): Promise<EnqueuedJob> {
    const id = this.idGenerator();
    const delayMs = Math.max(0, (options.delaySeconds ?? 0) * 1000);
    const runAt = new Date(this.now().getTime() + delayMs);

    await this.store.insert({
      id,
      type,
      payload: payload as Record<string, unknown>,
      maxAttempts: options.maxAttempts ?? 3,
      runAt,
    });

    if (this.kickOnEnqueue && delayMs === 0) {
      this.kick();
    }

    return { id, type, backend: this.backend };
  }

  async processPendingBatch(): Promise<number> {
    if (this.processing) {
      return 0;
    }

    this.processing = true;
    try {
      const now = this.now();
      // Claim 1 due job at a time to ensure leases do not tick down while waiting in local memory (TNY-044)
      const jobs = await this.store.claimDueJobs(1, now);
      let processed = 0;

      for (const job of jobs) {
        const token = job.claimToken;
        let heartbeat: NodeJS.Timeout | null = null;
        let leaseLost = false;

        if (token && typeof this.store.renewLease === 'function') {
          // Heartbeat timer: periodically renews the lease while executing using configured lease duration
          const store = this.store;
          heartbeat = setInterval(async () => {
            const extendedExpiry = new Date(Date.now() + this.leaseDurationMs);
            try {
              const renewed = await store.renewLease!(job.id, token, extendedExpiry);
              if (!renewed) {
                leaseLost = true;
                if (heartbeat) clearInterval(heartbeat);
              }
            } catch {
              leaseLost = true;
              if (heartbeat) clearInterval(heartbeat);
            }
          }, this.heartbeatIntervalMs);
          heartbeat.unref();
        }

        try {
          await this.registry.execute(job.type, job.payload);
          if (heartbeat) clearInterval(heartbeat);
          if (!leaseLost) {
            if (token) {
              await this.store.markCompleted(job.id, this.now(), token);
            } else {
              await this.store.markCompleted(job.id, this.now());
            }
            processed += 1;
          }
        } catch (err: unknown) {
          if (heartbeat) clearInterval(heartbeat);
          if (leaseLost) {
            continue;
          }
          const message = err instanceof Error ? err.message : String(err);
          const currentTime = this.now();
          if (job.attempts < job.maxAttempts) {
            const delayMs = this.backoffMs * Math.pow(2, Math.max(0, job.attempts - 1));
            const nextRunAt = new Date(currentTime.getTime() + delayMs);
            if (token) {
              await this.store.rescheduleForRetry(job.id, nextRunAt, message, currentTime, token);
            } else {
              await this.store.rescheduleForRetry(job.id, nextRunAt, message, currentTime);
            }
          } else {
            if (token) {
              await this.store.markFailed(job.id, message, currentTime, token);
            } else {
              await this.store.markFailed(job.id, message, currentTime);
            }
          }
          processed += 1;
        }
      }

      return processed;
    } finally {
      this.processing = false;
    }
  }

  async dispatch(type: string, payload: Record<string, unknown>): Promise<void> {
    await this.registry.execute(type, payload);
  }

  private scheduleNextPoll(delayMs: number): void {
    if (!this.running) {
      return;
    }
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.timer = setTimeout(async () => {
      if (!this.running) return;
      const processed = await this.processPendingBatch();
      // Adaptive polling: if a job was processed, poll quickly (50ms) to drain without batch lease expiry;
      // otherwise, sleep for the configured pollIntervalMs
      if (processed > 0) {
        this.scheduleNextPoll(50);
      } else {
        this.scheduleNextPoll(this.pollIntervalMs);
      }
    }, delayMs);
    this.timer.unref();
  }

  start(): void {
    if (this.running || this.pollIntervalMs <= 0) {
      return;
    }

    this.running = true;
    this.scheduleNextPoll(0);
    logger.info({ pollIntervalMs: this.pollIntervalMs }, 'Postgres job runner started');
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    logger.info('Postgres job runner stopped');
  }
}

export interface QStashClientLike {
  publishJSON(req: {
    url: string;
    body: unknown;
    retries?: number;
    delay?: number;
  }): Promise<{ messageId: string }>;
}

export interface QStashReceiverLike {
  verify(req: { signature: string; body: string; url?: string }): Promise<boolean>;
}

export interface QStashJobRunnerOptions {
  registry?: JobHandlerRegistry;
  client?: QStashClientLike;
  receiver?: QStashReceiverLike;
  apiBaseUrl?: string;
  qstashUrl?: string;
  qstashToken?: string;
  currentSigningKey?: string;
  nextSigningKey?: string;
}

export interface VerifyQStashSignatureParams {
  signature: string | undefined;
  rawBody: string;
  url: string;
  receiver?: QStashReceiverLike;
  currentSigningKey?: string;
  nextSigningKey?: string;
}

export async function verifyQStashSignature(params: VerifyQStashSignatureParams): Promise<void> {
  if (!params.signature) {
    throw new UnauthorizedError('Missing Upstash-Signature header');
  }

  let receiver = params.receiver;
  if (!receiver) {
    const currentSigningKey = params.currentSigningKey ?? globalConfig.QSTASH_CURRENT_SIGNING_KEY;
    const nextSigningKey = params.nextSigningKey ?? globalConfig.QSTASH_NEXT_SIGNING_KEY;
    if (!currentSigningKey || !nextSigningKey) {
      throw new UnauthorizedError('QStash signing keys are not configured');
    }
    receiver = new QStashReceiver({ currentSigningKey, nextSigningKey });
  }

  try {
    const valid = await receiver.verify({
      signature: params.signature,
      body: params.rawBody,
      url: params.url,
    });
    if (!valid) {
      throw new UnauthorizedError('Invalid Upstash-Signature header');
    }
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      throw err;
    }
    throw new UnauthorizedError('Invalid Upstash-Signature header');
  }
}

export class QStashJobRunner implements JobRunner {
  readonly backend: JobRunnerBackend = 'qstash';
  private registry: JobHandlerRegistry;
  private client: QStashClientLike;
  private receiver: QStashReceiverLike;
  private callbackUrl: string;

  constructor(deps: QStashJobRunnerOptions = {}) {
    this.registry = deps.registry ?? new JobHandlerRegistry();
    const apiBaseUrl = (deps.apiBaseUrl ?? globalConfig.API_BASE_URL).replace(/\/+$/, '');
    this.callbackUrl = `${apiBaseUrl}/api/v1/internal/jobs`;

    const token = deps.qstashToken ?? globalConfig.QSTASH_TOKEN ?? '';
    const baseUrl = deps.qstashUrl ?? globalConfig.QSTASH_URL;
    this.client =
      deps.client ??
      new QStashClient({
        token,
        ...(baseUrl ? { baseUrl } : {}),
      });

    this.receiver =
      deps.receiver ??
      new QStashReceiver({
        currentSigningKey: deps.currentSigningKey ?? globalConfig.QSTASH_CURRENT_SIGNING_KEY ?? '',
        nextSigningKey: deps.nextSigningKey ?? globalConfig.QSTASH_NEXT_SIGNING_KEY ?? '',
      });
  }

  registerHandler<T = Record<string, unknown>>(type: string, handler: JobHandler<T>): void {
    this.registry.register(type, handler);
  }

  async enqueue<T = Record<string, unknown>>(
    type: string,
    payload: T,
    options: EnqueueJobOptions = {},
  ): Promise<EnqueuedJob> {
    const res = await this.client.publishJSON({
      url: this.callbackUrl,
      body: { type, payload },
      retries: Math.max(0, (options.maxAttempts ?? 3) - 1),
      ...(options.delaySeconds ? { delay: options.delaySeconds } : {}),
    });

    return {
      id: res.messageId,
      type,
      backend: this.backend,
    };
  }

  async verifySignature(params: {
    signature: string | undefined;
    rawBody: string;
    url?: string;
  }): Promise<void> {
    await verifyQStashSignature({
      signature: params.signature,
      rawBody: params.rawBody,
      url: params.url ?? this.callbackUrl,
      receiver: this.receiver,
    });
  }

  async dispatch(type: string, payload: Record<string, unknown>): Promise<void> {
    await this.registry.execute(type, payload);
  }
}

export function createJobRunner(
  envConfig: Pick<
    Env,
    | 'JOB_RUNNER_BACKEND'
    | 'JOB_RUNNER_POLL_INTERVAL_MS'
    | 'API_BASE_URL'
    | 'QSTASH_URL'
    | 'QSTASH_TOKEN'
    | 'QSTASH_CURRENT_SIGNING_KEY'
    | 'QSTASH_NEXT_SIGNING_KEY'
  > = globalConfig,
): JobRunner {
  switch (envConfig.JOB_RUNNER_BACKEND) {
    case 'postgres':
      return new PostgresJobRunner({ pollIntervalMs: envConfig.JOB_RUNNER_POLL_INTERVAL_MS });
    case 'qstash':
      return new QStashJobRunner({
        apiBaseUrl: envConfig.API_BASE_URL,
        qstashUrl: envConfig.QSTASH_URL,
        qstashToken: envConfig.QSTASH_TOKEN,
        currentSigningKey: envConfig.QSTASH_CURRENT_SIGNING_KEY,
        nextSigningKey: envConfig.QSTASH_NEXT_SIGNING_KEY,
      });
    case 'memory':
    default:
      return new InProcessJobRunner();
  }
}

let activeJobRunner: JobRunner | null = null;

export function getJobRunner(): JobRunner {
  if (!activeJobRunner) {
    activeJobRunner = createJobRunner();
  }
  return activeJobRunner;
}

export function setJobRunnerForTesting(runner: JobRunner | null): void {
  activeJobRunner = runner;
}

/**
 * Atomically enqueues a background job inside an existing Drizzle database transaction
 * (Transactional Outbox pattern).
 */
export async function enqueueJobTx(
  tx: Parameters<Parameters<typeof defaultDb.transaction>[0]>[0] | typeof defaultDb,
  type: string,
  payload: Record<string, unknown>,
  options: EnqueueJobOptions & { id?: string } = {},
): Promise<string> {
  const id = options.id ?? generatePrefixedId('job');
  const delayMs = Math.max(0, (options.delaySeconds ?? 0) * 1000);
  const runAt = new Date(Date.now() + delayMs);

  if (tx && typeof (tx as { insert?: unknown }).insert === 'function') {
    await tx.insert(schema.backgroundJobs).values({
      id,
      type,
      payload,
      status: 'pending',
      attempts: 0,
      maxAttempts: options.maxAttempts ?? 3,
      runAt,
    });
  }

  return id;
}
