import { logger } from '@/config/logger.js';
import { generatePrefixedId } from '@/platform/ids.js';
import { PlanLimitExceededError } from '@/platform/errors.js';
import { getJobRunner, type JobRunner } from '@/platform/job-runner.js';
import {
  customersService as defaultCustomersService,
  isCustomerEligibleForMarketing,
  type CustomersService,
} from '@/modules/customers/index.js';
import {
  messagingProvider as defaultMessagingProvider,
  messageLogsRepository as defaultMessageLogsRepo,
  interpolateTemplate,
  type MessagingProvider,
  type MessageLogsRepository,
  type WhatsAppTemplatePayload,
  type WhatsAppTemplateComponent,
} from '@/modules/messaging/index.js';
import {
  walletService as defaultWalletService,
  type WalletService,
} from '@/modules/wallet/index.js';
import {
  subscriptionPlanLimitChecker as defaultQuotaChecker,
  type MessageQuotaStatus,
} from '@/modules/subscriptions/index.js';
import {
  campaignsRepository as defaultRepository,
  type CampaignsRepository,
} from './repository.js';
import type { Campaign, CampaignSend } from '@/db/schema/campaigns.js';

export interface CampaignQuotaChecker {
  checkMessageQuota(
    businessId: string,
    requestedCount?: number,
    now?: Date,
  ): Promise<MessageQuotaStatus>;
}

export interface WalletChannelDispatchInput {
  businessId: string;
  campaignId: string;
  customerId: string;
  header?: string;
  message: string;
  sendId?: string;
  signal?: AbortSignal;
}

export interface WalletChannelDispatchResult {
  success: boolean;
  externalId?: string;
  error?: string;
  nonRetryable?: boolean;
}

export type WalletChannelDispatcher = (
  input: WalletChannelDispatchInput,
) => Promise<WalletChannelDispatchResult>;

export interface CampaignSendingWorkerDependencies {
  repository?: CampaignsRepository;
  customersService?: CustomersService;
  messagingProvider?: MessagingProvider;
  messageLogsRepo?: MessageLogsRepository;
  quotaChecker?: CampaignQuotaChecker;
  walletService?: Pick<WalletService, 'pushMessageToCustomer'>;
  walletDispatcher?: WalletChannelDispatcher;
  maxAttempts?: number;
  backoffMs?: number;
  rateLimitDelayMs?: number;
  leaseHeartbeatMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  idGenerator?: (prefix: string) => string;
  jobRunner?: JobRunner;
}

export interface ProcessCampaignResult {
  campaignId: string;
  processed: number;
  sent: number;
  failed: number;
  skippedIdempotent: number;
  stoppedByQuota: boolean;
}

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class CampaignSendingWorker {
  private repository: CampaignsRepository;
  private customersService: CustomersService;
  private messagingProvider: MessagingProvider;
  private messageLogsRepo: MessageLogsRepository;
  private quotaChecker: CampaignQuotaChecker;
  private walletService: Pick<WalletService, 'pushMessageToCustomer'>;
  private walletDispatcher?: WalletChannelDispatcher;
  private maxAttempts: number;
  private backoffMs: number;
  private rateLimitDelayMs: number;
  private leaseHeartbeatMs: number;
  private sleep: (ms: number) => Promise<void>;
  private now: () => Date;
  private idGenerator: (prefix: string) => string;
  private jobRunner?: JobRunner;
  private activeTimers = new Set<NodeJS.Timeout>();

  constructor(deps: CampaignSendingWorkerDependencies = {}) {
    this.repository = deps.repository ?? defaultRepository;
    this.customersService = deps.customersService ?? defaultCustomersService;
    this.messagingProvider = deps.messagingProvider ?? defaultMessagingProvider;
    this.messageLogsRepo = deps.messageLogsRepo ?? defaultMessageLogsRepo;
    this.quotaChecker = deps.quotaChecker ?? defaultQuotaChecker;
    this.walletService = deps.walletService ?? defaultWalletService;
    this.walletDispatcher = deps.walletDispatcher;
    this.maxAttempts = deps.maxAttempts ?? 3;
    this.backoffMs = deps.backoffMs ?? 500;
    this.rateLimitDelayMs = deps.rateLimitDelayMs ?? 50;
    this.leaseHeartbeatMs = deps.leaseHeartbeatMs ?? 60_000;
    this.sleep = deps.sleep ?? defaultSleep;
    this.now = deps.now ?? (() => new Date());
    this.idGenerator = deps.idGenerator ?? generatePrefixedId;
    this.jobRunner = deps.jobRunner;
    this.registerJobRunnerHandler();
  }

  private resolveJobRunner(): JobRunner {
    return this.jobRunner ?? getJobRunner();
  }

  registerJobRunnerHandler(): void {
    this.resolveJobRunner().registerHandler<{ businessId: string; campaignId: string }>(
      'campaign.send',
      async (payload) => {
        await this.processCampaign(payload.businessId, payload.campaignId);
      },
    );
  }

  /**
   * Registers a wallet channel dispatcher (connected in Step 8.6).
   */
  setWalletDispatcher(dispatcher: WalletChannelDispatcher): void {
    this.walletDispatcher = dispatcher;
  }

  /**
   * Enqueues asynchronous background execution for a campaign without blocking the HTTP response.
   */
  enqueue(businessId: string, campaignId: string): void {
    const runner = this.resolveJobRunner();
    if (runner.backend !== 'memory') {
      this.registerJobRunnerHandler();
      void runner.enqueue('campaign.send', { businessId, campaignId }).catch((err) => {
        logger.error(
          { err: err instanceof Error ? err.message : String(err), businessId, campaignId },
          'Failed to enqueue campaign job on configured backend',
        );
      });
      return;
    }

    const timer = setTimeout(() => {
      this.activeTimers.delete(timer);
      this.processCampaign(businessId, campaignId).catch((err) => {
        logger.error(
          { err: err instanceof Error ? err.message : String(err), businessId, campaignId },
          'Unhandled error in campaign sending worker',
        );
      });
    }, 0);
    this.activeTimers.add(timer);
  }

  /**
   * Cancels pending in-process timers (primarily for clean test/server shutdown).
   */
  clearTimers(): void {
    for (const timer of this.activeTimers) {
      clearTimeout(timer);
    }
    this.activeTimers.clear();
  }

  /**
   * Processes all pending/retryable sends for a campaign with idempotency,
   * live marketing consent checks, plan quota checks, rate limiting, and exponential-backoff retries.
   */
  async processCampaign(businessId: string, campaignId: string): Promise<ProcessCampaignResult> {
    const campaign = await this.repository.findById(businessId, campaignId);
    if (!campaign || campaign.status === 'cancelled' || campaign.status === 'completed') {
      return {
        campaignId,
        processed: 0,
        sent: 0,
        failed: 0,
        skippedIdempotent: 0,
        stoppedByQuota: false,
      };
    }

    const BATCH_SIZE = 50;
    let sent = 0;
    let failed = 0;
    let awaitingAction = 0;
    let skippedIdempotent = 0;
    let stoppedByQuota = false;

    while (true) {
      const batch =
        typeof this.repository.claimDeliverableSends === 'function'
          ? await this.repository.claimDeliverableSends(businessId, campaignId, BATCH_SIZE)
          : (await this.repository.listDeliverableSends(businessId, campaignId)).slice(
              0,
              BATCH_SIZE,
            );

      if (batch.length === 0) {
        break;
      }

      for (let i = 0; i < batch.length; i++) {
        const send = batch[i];

        // Idempotency & fencing guard: never re-send if succeeded or reclaimed by another worker
        const freshSend = await this.repository.findSendById(businessId, send.id);
        if (!freshSend || freshSend.status === 'sent') {
          skippedIdempotent += 1;
          continue;
        }
        if (
          send.claimToken &&
          (freshSend.claimToken !== send.claimToken ||
            (send.status === 'sending' && freshSend.status !== 'sending'))
        ) {
          logger.warn(
            { campaignId, sendId: send.id, status: freshSend.status },
            'Campaign send claim lost or reclaimed prior to dispatch; skipping duplicate execution',
          );
          skippedIdempotent += 1;
          continue;
        }

        // Renew lease before checking consent/quota/dispatching external messages (SEC-06)
        if (send.claimToken && typeof this.repository.renewSendLease === 'function') {
          const leaseRenewed = await this.repository.renewSendLease(
            businessId,
            send.id,
            send.claimToken,
            new Date(this.now().getTime() + LEASE_DURATION_MS),
          );
          if (!leaseRenewed) {
            logger.warn(
              { campaignId, sendId: send.id },
              'Failed to renew campaign send lease prior to dispatch; skipping recipient',
            );
            skippedIdempotent += 1;
            continue;
          }
        }

        // Fresh marketing consent check at dispatch time
        const customer = await this.customersService.getCustomerById(businessId, send.customerId);
        if (!customer || !isCustomerEligibleForMarketing(customer)) {
          if (
            await this.recordPermanentFailure(
              businessId,
              campaign,
              freshSend,
              'Customer opted out or is no longer eligible for marketing',
            )
          ) {
            failed += 1;
          } else {
            skippedIdempotent += 1;
          }
          continue;
        }

        // Plan quota check before dispatching
        try {
          await this.quotaChecker.checkMessageQuota(businessId, 1, this.now());
        } catch (err) {
          if (err instanceof PlanLimitExceededError) {
            stoppedByQuota = true;
            // Mark this and all remaining pending/retryable recipients as failed due to quota
            for (let j = i; j < batch.length; j++) {
              const remainingSend = batch[j];
              const checkRemaining = await this.repository.findSendById(
                businessId,
                remainingSend.id,
              );
              if (!checkRemaining || checkRemaining.status === 'sent') {
                continue;
              }
              if (
                remainingSend.claimToken &&
                (checkRemaining.claimToken !== remainingSend.claimToken ||
                  (remainingSend.status === 'sending' && checkRemaining.status !== 'sending'))
              ) {
                continue;
              }
              if (
                await this.recordPermanentFailure(businessId, campaign, checkRemaining, err.message)
              ) {
                failed += 1;
              }
            }
            break;
          }
          throw err;
        }

        // Dispatch with exponential-backoff retry policy & per-attempt lease fencing + active heartbeat
        try {
          const result = await this.runWithLeaseHeartbeat(
            businessId,
            freshSend.id,
            send.claimToken,
            (signal) => this.dispatchWithRetry(campaign, freshSend, customer.name, signal),
          );
          if (result.status === 'awaiting_manual_action' || result.waMeUrl) {
            const markedAwaiting = await this.repository.markSendAwaitingAction(
              businessId,
              freshSend.id,
              result.waMeUrl ?? result.externalId,
              send.claimToken ?? undefined,
            );
            if (markedAwaiting) {
              await this.messageLogsRepo.record({
                id: this.idGenerator('mlg'),
                businessId,
                campaignId,
                customerId: freshSend.customerId,
                recipient: freshSend.phone,
                channel: campaign.channel,
                provider: result.provider,
                status: 'awaiting_manual_action',
                externalId: result.waMeUrl ?? result.externalId ?? null,
              });
              awaitingAction += 1;
            } else {
              skippedIdempotent += 1;
            }
            // Do not increment successfulDelta for awaiting_manual_action
          } else {
            const markedSent = await this.repository.markSendSent(
              businessId,
              freshSend.id,
              result.externalId,
              this.now(),
              send.claimToken ?? undefined,
            );
            if (markedSent) {
              await this.messageLogsRepo.record({
                id: this.idGenerator('mlg'),
                businessId,
                campaignId,
                customerId: freshSend.customerId,
                recipient: freshSend.phone,
                channel: campaign.channel,
                provider: result.provider,
                status: 'sent',
                externalId: result.externalId ?? null,
              });
              await this.repository.updateSendProgress(businessId, campaignId, {
                successfulDelta: 1,
              });
              sent += 1;
            } else {
              skippedIdempotent += 1;
            }
          }
        } catch (err) {
          if (err instanceof ClaimLostError) {
            logger.warn(
              { campaignId, sendId: send.id },
              'Campaign send lease lost during retry; aborting further delivery attempts',
            );
            skippedIdempotent += 1;
            continue;
          }
          const errorMessage = err instanceof Error ? err.message : String(err);
          if (await this.recordPermanentFailure(businessId, campaign, freshSend, errorMessage)) {
            failed += 1;
          } else {
            skippedIdempotent += 1;
          }
        }

        // Rate-limit pacing between recipients
        if (this.rateLimitDelayMs > 0 && i < batch.length - 1) {
          await this.sleep(this.rateLimitDelayMs);
        }
      }

      if (stoppedByQuota || batch.length < BATCH_SIZE) {
        break;
      }
    }

    // TNY-026: Only mark campaign as completed if there are no pending or active sends remaining
    const hasRemaining =
      typeof this.repository.hasRemainingWork === 'function'
        ? await this.repository.hasRemainingWork(businessId, campaignId)
        : false;

    if (!hasRemaining) {
      if (typeof this.repository.reconcileCampaignCounters === 'function') {
        await this.repository.reconcileCampaignCounters(businessId, campaignId);
      }
      await this.repository.updateSendProgress(businessId, campaignId, {
        status: 'completed',
        sentAt: this.now(),
      });
    }

    return {
      campaignId,
      processed: sent + failed + awaitingAction,
      sent,
      failed,
      skippedIdempotent,
      stoppedByQuota,
    };
  }

  private async sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
    if (!signal) {
      await this.sleep(ms);
      return;
    }
    if (signal.aborted) {
      throw new ClaimLostError('Campaign send aborted due to lost lease');
    }

    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        signal.removeEventListener('abort', onAbort);
        reject(new ClaimLostError('Campaign send aborted due to lost lease'));
      };
      signal.addEventListener('abort', onAbort, { once: true });

      this.sleep(ms).then(
        () => {
          signal.removeEventListener('abort', onAbort);
          if (signal.aborted) {
            reject(new ClaimLostError('Campaign send aborted due to lost lease'));
          } else {
            resolve();
          }
        },
        (err) => {
          signal.removeEventListener('abort', onAbort);
          reject(err);
        },
      );
    });
  }

  private async runWithLeaseHeartbeat<T>(
    businessId: string,
    sendId: string,
    claimToken: string | null | undefined,
    fn: (signal?: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (
      !claimToken ||
      this.leaseHeartbeatMs <= 0 ||
      typeof this.repository.renewSendLease !== 'function'
    ) {
      return fn(undefined);
    }

    const controller = new AbortController();

    let rejectClaimLost!: (err: ClaimLostError) => void;
    const claimLostPromise = new Promise<never>((_resolve, reject) => {
      rejectClaimLost = reject;
    });
    // Prevent unhandled rejection when work finishes normally
    claimLostPromise.catch(() => {});

    let lost = false;
    let timer: NodeJS.Timeout | undefined;

    const triggerLoss = (reason: string, err?: unknown) => {
      if (lost) return;
      lost = true;
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
      logger.warn(
        {
          businessId,
          sendId,
          reason,
          ...(err ? { err: err instanceof Error ? err.message : String(err) } : {}),
        },
        'Campaign send lease lost during active dispatch; aborting worker execution',
      );
      const lossError = new ClaimLostError(reason);
      controller.abort(lossError);
      rejectClaimLost(lossError);
    };

    timer = setInterval(() => {
      if (lost) return;
      void this.repository
        .renewSendLease(
          businessId,
          sendId,
          claimToken,
          new Date(this.now().getTime() + LEASE_DURATION_MS),
        )
        .then((renewed) => {
          if (!renewed) {
            triggerLoss('Campaign send lease renewal returned false (ownership lost)');
          }
        })
        .catch((err) => {
          triggerLoss('Campaign send lease renewal threw an error', err);
        });
    }, this.leaseHeartbeatMs);
    timer.unref?.();

    const workPromise = fn(controller.signal);
    // Prevent unhandled rejection if claimLostPromise wins the race before workPromise settles
    workPromise.catch(() => {});

    try {
      const result = await Promise.race([workPromise, claimLostPromise]);
      if (lost || controller.signal.aborted) {
        throw new ClaimLostError('Campaign send lease lost before dispatch completed');
      }
      return result;
    } finally {
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    }
  }

  private async dispatchWithRetry(
    campaign: Campaign,
    send: CampaignSend,
    customerName: string,
    signal?: AbortSignal,
  ): Promise<{ provider: string; externalId?: string; status?: string; waMeUrl?: string }> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        if (signal?.aborted) {
          throw new ClaimLostError('Campaign send aborted due to lost lease');
        }

        if (
          attempt > 1 &&
          send.claimToken &&
          typeof this.repository.renewSendLease === 'function'
        ) {
          const leaseRenewed = await this.repository.renewSendLease(
            campaign.businessId,
            send.id,
            send.claimToken,
            new Date(this.now().getTime() + LEASE_DURATION_MS),
          );
          if (!leaseRenewed) {
            throw new ClaimLostError('Campaign send lease could not be renewed before retry');
          }
        }

        if (campaign.channel !== 'whatsapp' && campaign.channel !== 'wallet') {
          throw new NonRetryableDeliveryError(`Unsupported campaign channel "${campaign.channel}"`);
        }

        if (campaign.channel === 'wallet') {
          const renderedBody = interpolateTemplate(campaign.message, { name: customerName });
          const walletRes = this.walletDispatcher
            ? await this.walletDispatcher({
                businessId: campaign.businessId,
                campaignId: campaign.id,
                customerId: send.customerId,
                header: campaign.name,
                message: renderedBody,
                sendId: send.id,
                ...(signal ? { signal } : {}),
              })
            : await this.dispatchViaWalletService({
                businessId: campaign.businessId,
                campaignId: campaign.id,
                customerId: send.customerId,
                header: campaign.name,
                message: renderedBody,
                sendId: send.id,
                ...(signal ? { signal } : {}),
              });

          if (!walletRes.success) {
            if (walletRes.nonRetryable) {
              throw new NonRetryableDeliveryError(
                walletRes.error ?? 'Customer has no saved Google Wallet card',
              );
            }
            throw new Error(walletRes.error ?? 'Wallet message dispatch failed');
          }
          return { provider: 'google_wallet', externalId: walletRes.externalId };
        }

        const templateMessage: WhatsAppTemplatePayload | undefined = campaign.templateName
          ? {
              name: campaign.templateName,
              language: { code: campaign.templateLanguage ?? 'ar' },
              components: campaign.templateComponents
                ? (campaign.templateComponents as unknown as WhatsAppTemplateComponent[]).map(
                    (comp) => ({
                      ...comp,
                      parameters: (comp.parameters ?? []).map((p) => ({
                        ...p,
                        text:
                          p.type === 'text' && p.text
                            ? interpolateTemplate(p.text, { name: customerName })
                            : p.text,
                      })),
                    }),
                  )
                : undefined,
            }
          : undefined;

        const providerRes = await this.messagingProvider.send({
          to: send.phone,
          template: campaign.message,
          vars: { name: customerName },
          channel: 'whatsapp',
          templateMessage,
          ...(signal ? { signal } : {}),
        });

        if (!providerRes.success) {
          throw new Error(providerRes.error ?? 'Messaging provider delivery failed');
        }

        return {
          provider: providerRes.provider,
          externalId: providerRes.externalId ?? providerRes.messageId,
          status: providerRes.status,
          waMeUrl: providerRes.waMeUrl,
        };
      } catch (err) {
        if (signal?.aborted) {
          lastError = new ClaimLostError('Campaign send aborted due to lost lease');
          break;
        }
        lastError = err;
        if (
          err instanceof NonRetryableDeliveryError ||
          err instanceof ClaimLostError ||
          attempt >= this.maxAttempts
        ) {
          break;
        }
        const delay = this.backoffMs * Math.pow(2, attempt - 1);
        logger.warn(
          {
            campaignId: campaign.id,
            sendId: send.id,
            attempt,
            maxAttempts: this.maxAttempts,
            delayMs: delay,
          },
          'Campaign message attempt failed, retrying with backoff',
        );
        await this.sleepWithSignal(delay, signal);
      }
    }

    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private async recordPermanentFailure(
    businessId: string,
    campaign: Campaign,
    send: CampaignSend,
    errorMessage: string,
  ): Promise<boolean> {
    const markedFailed = await this.repository.markSendFailed(
      businessId,
      send.id,
      errorMessage,
      true,
      send.claimToken ?? undefined,
    );
    if (!markedFailed) {
      return false;
    }
    await this.messageLogsRepo.record({
      id: this.idGenerator('mlg'),
      businessId,
      campaignId: campaign.id,
      customerId: send.customerId,
      recipient: send.phone,
      channel: campaign.channel,
      provider: campaign.channel === 'wallet' ? 'google_wallet' : this.messagingProvider.name,
      status: 'failed',
      errorMessage,
    });
    await this.repository.updateSendProgress(businessId, campaign.id, { failedDelta: 1 });
    return true;
  }

  private async dispatchViaWalletService(
    input: WalletChannelDispatchInput,
  ): Promise<WalletChannelDispatchResult> {
    const pushResult = await this.walletService.pushMessageToCustomer({
      businessId: input.businessId,
      customerId: input.customerId,
      header: input.header ?? 'Tany Loyalty',
      body: input.message,
      messageId: input.sendId,
      messageType: 'TEXT_AND_NOTIFY',
      ...(input.signal ? { signal: input.signal } : {}),
    });

    if (!pushResult.pushed) {
      return {
        success: false,
        nonRetryable: true,
        error: 'Customer has no saved Google Wallet card',
      };
    }

    return {
      success: true,
      externalId: pushResult.objectIds[0],
    };
  }
}

const LEASE_DURATION_MS = 5 * 60 * 1000;

class NonRetryableDeliveryError extends Error {}
class ClaimLostError extends Error {}

export const campaignSendingWorker = new CampaignSendingWorker();
