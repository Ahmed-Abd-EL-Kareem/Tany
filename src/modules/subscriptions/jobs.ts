import { subscriptionsService, type SubscriptionsService } from './service.js';
import { logger } from '@/config/logger.js';

export interface ExpiryJobOptions {
  gracePeriodDays?: number;
  now?: Date;
  service?: SubscriptionsService;
}

export async function runSubscriptionExpiryCheck(options: ExpiryJobOptions = {}): Promise<{
  processedCount: number;
  transitions: Array<{ subscriptionId: string; from: string; to: string }>;
}> {
  const service = options.service ?? subscriptionsService;
  logger.info('Starting subscription expiry check job...');
  const result = await service.processSubscriptionExpiries(
    options.now ?? new Date(),
    options.gracePeriodDays,
  );
  logger.info(
    { processedCount: result.processedCount },
    'Subscription expiry check job finished successfully',
  );
  return result;
}
