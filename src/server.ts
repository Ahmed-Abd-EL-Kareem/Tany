import { app } from '@/app.js';
import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import { closeDb } from '@/db/client.js';
import { closeRedis } from '@/platform/redis.js';
import { initSentry, flushSentry } from '@/platform/sentry.js';
import { registerAuditSubscribers } from '@/modules/audit/index.js';
import { registerCardsSubscribers } from '@/modules/cards/index.js';
import { registerWalletSubscribers, walletQueue } from '@/modules/wallet/index.js';
import { registerSubscriptionsSubscribers } from '@/modules/subscriptions/index.js';
import { startRetentionScheduler, stopRetentionScheduler } from '@/jobs/retention.js';
import { startCampaignScheduler, stopCampaignScheduler } from '@/jobs/campaigns.js';
import { getJobRunner } from '@/platform/job-runner.js';
import { campaignSendingWorker } from '@/modules/campaigns/index.js';
import { type Server } from 'node:http';

export interface ClosableServer {
  close(cb?: (err?: Error) => void): unknown;
}

export interface ShutdownDependencies {
  server?: ClosableServer | null;
  stopRetentionScheduler?: () => void;
  stopCampaignScheduler?: () => void;
  stopJobRunner?: () => void;
  clearCampaignTimers?: () => void;
  clearWalletQueue?: () => void;
  closeDb?: () => Promise<void>;
  closeRedis?: () => Promise<void>;
  flushSentry?: () => Promise<void>;
}

let server: Server | null = null;
let shutdownPromise: Promise<void> | null = null;

function closeHttpServer(targetServer: ClosableServer | null | undefined): Promise<void> {
  if (!targetServer) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    targetServer.close((err) => {
      if (err) {
        logger.error({ err }, 'Error during HTTP server shutdown');
        reject(err);
        return;
      }
      logger.info('HTTP server closed gracefully');
      resolve();
    });
  });
}

export function createShutdownController(deps: ShutdownDependencies = {}) {
  let activeShutdown: Promise<void> | null = null;

  const stop = (): Promise<void> => {
    if (activeShutdown) {
      return activeShutdown;
    }

    activeShutdown = (async () => {
      (deps.stopRetentionScheduler ?? stopRetentionScheduler)();
      (deps.stopCampaignScheduler ?? stopCampaignScheduler)();
      (deps.stopJobRunner ?? (() => getJobRunner().stop?.()))();
      (deps.clearCampaignTimers ?? (() => campaignSendingWorker.clearTimers()))();
      (deps.clearWalletQueue ?? (() => walletQueue.clear()))();

      const results = await Promise.allSettled([
        closeHttpServer(deps.server),
        (deps.closeDb ?? (() => closeDb()))(),
        (deps.closeRedis ?? (() => closeRedis()))(),
        (deps.flushSentry ?? (() => flushSentry()))(),
      ]);

      const failures = results.filter(
        (result): result is PromiseRejectedResult => result.status === 'rejected',
      );
      if (failures.length > 0) {
        for (const failure of failures) {
          logger.error({ err: failure.reason }, 'Resource cleanup error during shutdown');
        }
        throw failures[0].reason;
      }

      logger.info('Graceful shutdown completed (HTTP, DB, and Redis closed)');
    })();

    return activeShutdown;
  };

  return { stop };
}

export function startServer(): Server {
  shutdownPromise = null;
  initSentry();
  registerAuditSubscribers();
  registerCardsSubscribers();
  registerWalletSubscribers();
  registerSubscriptionsSubscribers();
  campaignSendingWorker.registerJobRunnerHandler();
  getJobRunner().start?.();
  startRetentionScheduler();
  startCampaignScheduler();

  server = app.listen(config.PORT, () => {
    logger.info(
      {
        port: config.PORT,
        env: config.NODE_ENV,
        apiUrl: config.API_BASE_URL,
      },
      `Server running at http://localhost:${config.PORT}`,
    );
  });

  return server;
}

export function stopServer(deps: ShutdownDependencies = {}): Promise<void> {
  if (shutdownPromise) {
    return shutdownPromise;
  }

  const controller = createShutdownController({
    server: deps.server !== undefined ? deps.server : server,
    ...deps,
  });

  shutdownPromise = controller.stop().finally(() => {
    server = null;
  });

  return shutdownPromise;
}

export function resetServerShutdownForTesting(): void {
  shutdownPromise = null;
  server = null;
}

function handleShutdown(signal: string): void {
  logger.info({ signal }, `Received ${signal}, initiating graceful shutdown`);
  stopServer()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      logger.error({ err }, 'Forced shutdown due to error');
      process.exit(1);
    });
}

// Only start listening when executed directly
if (process.env.NODE_ENV !== 'test') {
  startServer();
  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  process.on('SIGINT', () => handleShutdown('SIGINT'));
}
