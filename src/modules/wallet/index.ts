import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import type { WalletClient } from './types.js';
import { FakeWalletClient } from './clients/fake-wallet.client.js';
import { GoogleWalletClient } from './clients/google-wallet.client.js';
import { UnavailableWalletClient } from './clients/unavailable-wallet.client.js';
import { isWalletConfigured, parseWalletConfig } from './config.js';

export * from './types.js';
export * from './config.js';
export * from './mapper.js';
export * from './schemas.js';
export * from './callback.js';
export * from './controller.js';
export * from './queue.js';
export * from './subscribers.js';
export { walletRouter } from './routes.js';
export {
  WalletRepository,
  walletRepository,
  type WalletRepositoryDependencies,
} from './repository.js';
export { WalletService, walletService, type WalletServiceDependencies } from './service.js';
export { FakeWalletClient } from './clients/fake-wallet.client.js';
export { GoogleWalletClient } from './clients/google-wallet.client.js';
export { UnavailableWalletClient } from './clients/unavailable-wallet.client.js';

import './openapi.js';

let defaultWalletClient: WalletClient | null = null;

export function getWalletClient(): WalletClient {
  if (defaultWalletClient) {
    return defaultWalletClient;
  }

  const isTest = process.env.NODE_ENV === 'test';
  const isProduction = process.env.NODE_ENV === 'production';

  if (isTest && process.env.USE_REAL_WALLET !== 'true') {
    defaultWalletClient = new FakeWalletClient();
    return defaultWalletClient;
  }

  const effectiveEnv: Partial<Record<string, unknown>> = {
    ...config,
    ...(process.env.GOOGLE_WALLET_ISSUER_ID !== undefined
      ? { GOOGLE_WALLET_ISSUER_ID: process.env.GOOGLE_WALLET_ISSUER_ID }
      : {}),
  };

  if (isWalletConfigured(effectiveEnv)) {
    try {
      const walletConfig = parseWalletConfig(effectiveEnv);
      defaultWalletClient = new GoogleWalletClient(walletConfig);
      logger.info(
        { issuerId: walletConfig.issuerId, classPrefix: walletConfig.classPrefix },
        'Google Wallet client initialized with live credentials',
      );
      return defaultWalletClient;
    } catch (err) {
      if (isProduction) {
        logger.error({ err }, 'Failed to parse Google Wallet config in production; soft-disabling');
        defaultWalletClient = new UnavailableWalletClient();
        return defaultWalletClient;
      }
      logger.warn(
        { err },
        'Failed to parse Google Wallet config, falling back to FakeWalletClient',
      );
    }
  } else if (isProduction) {
    logger.warn('Google Wallet credentials not configured in production; soft-disabling');
    defaultWalletClient = new UnavailableWalletClient();
    return defaultWalletClient;
  } else {
    logger.debug('Google Wallet credentials not configured; using FakeWalletClient');
  }

  defaultWalletClient = new FakeWalletClient();
  return defaultWalletClient;
}

export function setWalletClientForTesting(client: WalletClient | null): void {
  defaultWalletClient = client;
}
