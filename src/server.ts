import { app } from '@/app.js';
import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import { registerAuditSubscribers } from '@/modules/audit/index.js';
import { registerCardsSubscribers } from '@/modules/cards/index.js';
import { registerWalletSubscribers } from '@/modules/wallet/index.js';
import { registerSubscriptionsSubscribers } from '@/modules/subscriptions/index.js';
import { startRetentionScheduler, stopRetentionScheduler } from '@/jobs/retention.js';
import { getJobRunner } from '@/platform/job-runner.js';
import { campaignSendingWorker } from '@/modules/campaigns/index.js';
import { type Server } from 'node:http';

let server: Server | null = null;

export function startServer(): Server {
  registerAuditSubscribers();
  registerCardsSubscribers();
  registerWalletSubscribers();
  registerSubscriptionsSubscribers();
  campaignSendingWorker.registerJobRunnerHandler();
  getJobRunner().start?.();
  startRetentionScheduler();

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

export function stopServer(): Promise<void> {
  stopRetentionScheduler();
  getJobRunner().stop?.();
  return new Promise((resolve, reject) => {
    if (!server) {
      resolve();
      return;
    }
    server.close((err) => {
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
