import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CampaignSendingWorker } from '@/modules/campaigns/worker.js';
import { CampaignsService } from '@/modules/campaigns/service.js';
import { SubscriptionPlanLimitChecker } from '@/modules/subscriptions/limits-enforcer.js';
import type { CampaignsRepository } from '@/modules/campaigns/repository.js';
import type { SegmentResolver } from '@/modules/campaigns/segments.js';
import type { CustomersService } from '@/modules/customers/index.js';
import type { MessagingProvider, MessageLogsRepository } from '@/modules/messaging/index.js';
import type { Campaign, CampaignSend, NewCampaignSend } from '@/db/schema/campaigns.js';
import type { Customer } from '@/db/schema/customers.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import { PlanLimitExceededError } from '@/platform/errors.js';

describe('CampaignSendingWorker & Quotas (Step 8.5)', () => {
  const businessId = 'biz_cafe_1';
  const tenantContext: TenantContext = {
    userId: 'usr_owner_1',
    businessId,
    role: 'owner',
    branchIds: [],
  };

  function makeCampaign(overrides: Partial<Campaign> = {}): Campaign {
    return {
      id: 'cmp_1',
      businessId,
      name: 'حملة العودة',
      message: 'أهلاً {{name}}، خصم خاص لك!',
      channel: 'whatsapp',
      segmentType: 'all',
      segmentConfig: {},
      status: 'sending',
      scheduledAt: null,
      sentAt: null,
      totalRecipients: 2,
      successfulSends: 0,
      failedSends: 0,
      createdBy: 'usr_owner_1',
      createdAt: new Date('2026-11-25T10:00:00.000Z'),
      updatedAt: new Date('2026-11-25T10:00:00.000Z'),
      ...overrides,
    };
  }

  function makeCustomer(overrides: Partial<Customer> = {}): Customer {
    return {
      id: 'cst_1',
      businessId,
      name: 'أحمد محمود',
      phone: '+201012345678',
      notes: null,
      marketingConsent: true,
      consentAt: new Date('2026-10-01T10:00:00.000Z'),
      consentSource: 'public_join',
      privacyPolicyVersion: null,
      consentTextVersion: null,
      deletedAt: null,
      createdAt: new Date('2026-10-01T10:00:00.000Z'),
      updatedAt: new Date('2026-10-01T10:00:00.000Z'),
      ...overrides,
    };
  }

  let sendsStore: CampaignSend[];
  let campaignStore: Campaign;
  let customersStore: Map<string, Customer>;
  let messageLogsStore: Array<Record<string, unknown>>;
  let mockRepo: Partial<CampaignsRepository>;
  let mockCustomersService: Partial<CustomersService>;
  let mockMessagingProvider: MessagingProvider;
  let mockMessageLogsRepo: Partial<MessageLogsRepository>;
  let sleepCalls: number[];

  beforeEach(() => {
    campaignStore = makeCampaign();
    sendsStore = [];
    customersStore = new Map([
      ['cst_1', makeCustomer({ id: 'cst_1', name: 'أحمد', phone: '+201011111111' })],
      ['cst_2', makeCustomer({ id: 'cst_2', name: 'سارة', phone: '+201022222222' })],
    ]);
    messageLogsStore = [];
    sleepCalls = [];

    mockRepo = {
      findById: vi.fn(async (_biz, id) => (id === campaignStore.id ? campaignStore : null)),
      update: vi.fn(async (_biz, _id, data) => {
        campaignStore = { ...campaignStore, ...data };
        return campaignStore;
      }),
      updateSendProgress: vi.fn(async (_biz, _id, deltas) => {
        campaignStore = {
          ...campaignStore,
          successfulSends: campaignStore.successfulSends + (deltas.successfulDelta ?? 0),
          failedSends: campaignStore.failedSends + (deltas.failedDelta ?? 0),
          ...(deltas.status !== undefined ? { status: deltas.status } : {}),
          ...(deltas.sentAt !== undefined ? { sentAt: deltas.sentAt } : {}),
        };
        return campaignStore;
      }),
      createPendingSends: vi.fn(async (entries: NewCampaignSend[]) => {
        for (const e of entries) {
          const exists = sendsStore.some(
            (s) => s.campaignId === e.campaignId && s.customerId === e.customerId,
          );
          if (!exists) {
            sendsStore.push({
              id: e.id,
              businessId: e.businessId,
              campaignId: e.campaignId,
              customerId: e.customerId,
              phone: e.phone,
              channel: e.channel,
              status: e.status ?? 'pending',
              externalId: null,
              errorMessage: null,
              sentAt: null,
              createdAt: new Date(),
            });
          }
        }
      }),
      listDeliverableSends: vi.fn(async () =>
        sendsStore.filter((s) => s.status === 'pending' || s.status === 'failed'),
      ),
      claimDeliverableSends: vi.fn(async (_biz, _id, limit = 50) => {
        const deliverable = sendsStore.filter(
          (s) => s.status === 'pending' || s.status === 'failed',
        );
        const batch = deliverable.slice(0, limit);
        for (const item of batch) {
          item.status = 'sending';
        }
        return batch;
      }),
      findSendById: vi.fn(async (_biz, sendId) => sendsStore.find((s) => s.id === sendId) ?? null),
      markSendSent: vi.fn(async (_biz, sendId, externalId, sentAt) => {
        const item = sendsStore.find((s) => s.id === sendId);
        if (!item) return null;
        item.status = 'sent';
        item.externalId = externalId ?? null;
        item.errorMessage = null;
        item.sentAt = sentAt ?? new Date();
        return item;
      }),
      markSendFailed: vi.fn(async (_biz, sendId, errorMessage) => {
        const item = sendsStore.find((s) => s.id === sendId);
        if (!item) return null;
        item.status = 'failed';
        item.errorMessage = errorMessage;
        return item;
      }),
      findDueScheduledCampaigns: vi.fn(async () => []),
    };

    mockCustomersService = {
      getCustomerById: vi.fn(async (_biz, id) => customersStore.get(id) ?? null),
    };

    mockMessagingProvider = {
      name: 'memory',
      send: vi.fn(async (opts) => ({
        success: true,
        messageId: `msg_${opts.to}`,
        provider: 'memory',
        recipient: opts.to,
        externalId: `ext_${opts.to}`,
      })),
    };

    mockMessageLogsRepo = {
      record: vi.fn(async (entry) => {
        messageLogsStore.push(entry);
        return entry as never;
      }),
      countMonthlySent: vi.fn(
        async () => messageLogsStore.filter((m) => m.status === 'sent').length,
      ),
    };
  });

  it('enforces plan quota upfront in triggerSend and allows after plan upgrade', async () => {
    let monthlyQuota = 1;
    const mockQuotaChecker = {
      checkMessageQuota: vi.fn(async (_biz: string, requested = 1) => {
        if (requested > monthlyQuota) {
          throw new PlanLimitExceededError('Monthly message quota exceeded', {
            resource: 'messages',
            limit: monthlyQuota,
            current: 0,
          });
        }
        return { limit: monthlyQuota, used: 0, remaining: monthlyQuota };
      }),
    };

    const mockSegmentResolver: Partial<SegmentResolver> = {
      resolveAudience: vi.fn(async () => [
        { customerId: 'cst_1', name: 'أحمد', phone: '+201011111111', lastVisitAt: null },
        { customerId: 'cst_2', name: 'سارة', phone: '+201022222222', lastVisitAt: null },
      ]),
    };

    const mockWorker = { enqueue: vi.fn() } as unknown as CampaignSendingWorker;
    campaignStore = makeCampaign({ status: 'draft' });

    const service = new CampaignsService({
      repository: mockRepo as CampaignsRepository,
      segmentResolver: mockSegmentResolver as SegmentResolver,
      worker: mockWorker,
      quotaChecker: mockQuotaChecker,
      getTenantContext: () => tenantContext,
    });

    // Fails when 2 recipients > quota 1
    await expect(service.sendCampaign('cmp_1')).rejects.toThrowError(PlanLimitExceededError);
    expect(mockWorker.enqueue).not.toHaveBeenCalled();

    // Plan upgraded -> quota lifted -> succeeds
    monthlyQuota = 500;
    const updated = await service.sendCampaign('cmp_1');
    expect(updated.status).toBe('sending');
    expect(updated.totalRecipients).toBe(2);
    expect(sendsStore).toHaveLength(2);
    expect(mockWorker.enqueue).toHaveBeenCalledWith(businessId, 'cmp_1');
  });

  it('checks SubscriptionPlanLimitChecker monthly quota using plan limits and monthly sent count', async () => {
    const mockSubsRepo = {
      findSubscriptionWithPlanByBusinessId: vi.fn(async () => ({
        plan: {
          slug: 'starter',
          limits: {
            maxBranches: 1,
            maxStaff: 3,
            maxPrograms: 2,
            maxMonthlyMessages: 50,
            features: {},
          },
        },
      })),
    };
    const mockLogs = {
      countMonthlySent: vi.fn(async () => 48),
    };

    const checker = new SubscriptionPlanLimitChecker({
      subsRepo: mockSubsRepo as never,
      messageLogsRepo: mockLogs as never,
    });

    const quota = await checker.getMonthlyMessageQuota(businessId);
    expect(quota).toEqual({ limit: 50, used: 48, remaining: 2 });

    await expect(checker.checkMessageQuota(businessId, 2)).resolves.toBeDefined();
    await expect(checker.checkMessageQuota(businessId, 3)).rejects.toThrowError(
      PlanLimitExceededError,
    );
  });

  it('stops batch mid-run when monthly quota is exceeded during processing', async () => {
    sendsStore = [
      {
        id: 'snd_1',
        businessId,
        campaignId: 'cmp_1',
        customerId: 'cst_1',
        phone: '+201011111111',
        channel: 'whatsapp',
        status: 'pending',
        externalId: null,
        errorMessage: null,
        sentAt: null,
        createdAt: new Date(),
      },
      {
        id: 'snd_2',
        businessId,
        campaignId: 'cmp_1',
        customerId: 'cst_2',
        phone: '+201022222222',
        channel: 'whatsapp',
        status: 'pending',
        externalId: null,
        errorMessage: null,
        sentAt: null,
        createdAt: new Date(),
      },
    ];

    let used = 99;
    const quotaChecker = {
      checkMessageQuota: vi.fn(async () => {
        if (used >= 100) {
          throw new PlanLimitExceededError('Monthly message quota exceeded (100/100)');
        }
        used += 1;
        return { limit: 100, used, remaining: 100 - used };
      }),
    };

    const worker = new CampaignSendingWorker({
      repository: mockRepo as CampaignsRepository,
      customersService: mockCustomersService as CustomersService,
      messagingProvider: mockMessagingProvider,
      messageLogsRepo: mockMessageLogsRepo as MessageLogsRepository,
      quotaChecker,
      backoffMs: 1,
      rateLimitDelayMs: 0,
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    const res = await worker.processCampaign(businessId, 'cmp_1');

    expect(res.sent).toBe(1);
    expect(res.failed).toBe(1);
    expect(res.stoppedByQuota).toBe(true);
    expect(sendsStore[0]?.status).toBe('sent');
    expect(sendsStore[1]?.status).toBe('failed');
    expect(sendsStore[1]?.errorMessage).toContain('Monthly message quota exceeded');
    expect(campaignStore.status).toBe('completed');
  });

  it('retries failed sends with exponential backoff and logs permanent failure after maxAttempts', async () => {
    sendsStore = [
      {
        id: 'snd_1',
        businessId,
        campaignId: 'cmp_1',
        customerId: 'cst_1',
        phone: '+201011111111',
        channel: 'whatsapp',
        status: 'pending',
        externalId: null,
        errorMessage: null,
        sentAt: null,
        createdAt: new Date(),
      },
      {
        id: 'snd_2',
        businessId,
        campaignId: 'cmp_1',
        customerId: 'cst_2',
        phone: '+201022222222',
        channel: 'whatsapp',
        status: 'pending',
        externalId: null,
        errorMessage: null,
        sentAt: null,
        createdAt: new Date(),
      },
    ];

    let cst1Attempts = 0;
    mockMessagingProvider.send = vi.fn(async (opts) => {
      if (opts.to === '+201011111111') {
        cst1Attempts += 1;
        if (cst1Attempts === 1) {
          throw new Error('Transient network timeout');
        }
        if (cst1Attempts === 2) {
          return {
            success: false,
            messageId: 'tmp',
            provider: 'memory',
            recipient: opts.to,
            error: 'Rate limit 429',
          };
        }
        return {
          success: true,
          messageId: 'msg_ok_3',
          provider: 'memory',
          recipient: opts.to,
          externalId: 'ext_3',
        };
      }
      // Permanent failure for cst_2
      return {
        success: false,
        messageId: 'tmp_fail',
        provider: 'memory',
        recipient: opts.to,
        error: 'Invalid recipient phone',
      };
    });

    const worker = new CampaignSendingWorker({
      repository: mockRepo as CampaignsRepository,
      customersService: mockCustomersService as CustomersService,
      messagingProvider: mockMessagingProvider,
      messageLogsRepo: mockMessageLogsRepo as MessageLogsRepository,
      quotaChecker: {
        checkMessageQuota: async () => ({ limit: -1, used: 0, remaining: -1 }),
      },
      maxAttempts: 3,
      backoffMs: 10,
      rateLimitDelayMs: 25,
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    const res = await worker.processCampaign(businessId, 'cmp_1');

    expect(res.sent).toBe(1);
    expect(res.failed).toBe(1);
    // Exponential backoff: 10ms, 20ms for cst_1; 25ms pacing; 10ms, 20ms for cst_2
    expect(sleepCalls).toEqual([10, 20, 25, 10, 20]);
    expect(sendsStore[0]?.status).toBe('sent');
    expect(sendsStore[0]?.externalId).toBe('ext_3');
    expect(sendsStore[1]?.status).toBe('failed');
    expect(sendsStore[1]?.errorMessage).toBe('Invalid recipient phone');
    expect(campaignStore.successfulSends).toBe(1);
    expect(campaignStore.failedSends).toBe(1);
  });

  it('prevents duplicate sends on retry (idempotency)', async () => {
    sendsStore = [
      {
        id: 'snd_already_sent',
        businessId,
        campaignId: 'cmp_1',
        customerId: 'cst_1',
        phone: '+201011111111',
        channel: 'whatsapp',
        status: 'sent', // Already sent!
        externalId: 'ext_1',
        errorMessage: null,
        sentAt: new Date(),
        createdAt: new Date(),
      },
      {
        id: 'snd_retry_failed',
        businessId,
        campaignId: 'cmp_1',
        customerId: 'cst_2',
        phone: '+201022222222',
        channel: 'whatsapp',
        status: 'failed', // Failed earlier, retryable
        externalId: null,
        errorMessage: 'Previous failure',
        sentAt: null,
        createdAt: new Date(),
      },
    ];

    const worker = new CampaignSendingWorker({
      repository: mockRepo as CampaignsRepository,
      customersService: mockCustomersService as CustomersService,
      messagingProvider: mockMessagingProvider,
      messageLogsRepo: mockMessageLogsRepo as MessageLogsRepository,
      quotaChecker: {
        checkMessageQuota: async () => ({ limit: -1, used: 0, remaining: -1 }),
      },
      rateLimitDelayMs: 0,
    });

    const res = await worker.processCampaign(businessId, 'cmp_1');

    expect(res.sent).toBe(1);
    expect(mockMessagingProvider.send).toHaveBeenCalledTimes(1);
    expect(mockMessagingProvider.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: '+201022222222' }),
    );
    expect(sendsStore[1]?.status).toBe('sent');

    // Re-running after completion is a pure no-op (zero sends)
    const secondRun = await worker.processCampaign(businessId, 'cmp_1');
    expect(secondRun.processed).toBe(0);
    expect(mockMessagingProvider.send).toHaveBeenCalledTimes(1);
  });

  it('excludes customer immediately if they opted out before worker executes', async () => {
    // Customer 1 opts out after campaign was queued
    customersStore.set(
      'cst_1',
      makeCustomer({ id: 'cst_1', marketingConsent: false, phone: '+201011111111' }),
    );
    sendsStore = [
      {
        id: 'snd_1',
        businessId,
        campaignId: 'cmp_1',
        customerId: 'cst_1',
        phone: '+201011111111',
        channel: 'whatsapp',
        status: 'pending',
        externalId: null,
        errorMessage: null,
        sentAt: null,
        createdAt: new Date(),
      },
    ];

    const worker = new CampaignSendingWorker({
      repository: mockRepo as CampaignsRepository,
      customersService: mockCustomersService as CustomersService,
      messagingProvider: mockMessagingProvider,
      messageLogsRepo: mockMessageLogsRepo as MessageLogsRepository,
      quotaChecker: {
        checkMessageQuota: async () => ({ limit: -1, used: 0, remaining: -1 }),
      },
      rateLimitDelayMs: 0,
    });

    const res = await worker.processCampaign(businessId, 'cmp_1');

    expect(res.sent).toBe(0);
    expect(res.failed).toBe(1);
    expect(mockMessagingProvider.send).not.toHaveBeenCalled();
    expect(sendsStore[0]?.status).toBe('failed');
    expect(sendsStore[0]?.errorMessage).toContain('opted out');
  });

  it('pushes wallet campaign messages via WalletService and skips customers without a saved pass without backoff retries', async () => {
    campaignStore = makeCampaign({
      channel: 'wallet',
      name: 'عرض البطاقة',
      message: 'أهلاً {{name}}! ختم مضاعف اليوم',
    });

    sendsStore = [
      {
        id: 'snd_wallet_saved',
        businessId,
        campaignId: 'cmp_1',
        customerId: 'cst_1',
        phone: '+201011111111',
        channel: 'wallet',
        status: 'pending',
        externalId: null,
        errorMessage: null,
        sentAt: null,
        createdAt: new Date(),
      },
      {
        id: 'snd_wallet_unsaved',
        businessId,
        campaignId: 'cmp_1',
        customerId: 'cst_2',
        phone: '+201022222222',
        channel: 'wallet',
        status: 'pending',
        externalId: null,
        errorMessage: null,
        sentAt: null,
        createdAt: new Date(),
      },
    ];

    const pushMessageToCustomer = vi.fn(async ({ customerId }: { customerId: string }) => {
      if (customerId === 'cst_1') {
        return { pushed: true, objectIds: ['3388.tany_crd_1'] };
      }
      return { pushed: false, skippedReason: 'NO_SAVED_WALLET_PASS', objectIds: [] };
    });

    const worker = new CampaignSendingWorker({
      repository: mockRepo as CampaignsRepository,
      customersService: mockCustomersService as CustomersService,
      messagingProvider: mockMessagingProvider,
      messageLogsRepo: mockMessageLogsRepo as MessageLogsRepository,
      quotaChecker: {
        checkMessageQuota: async () => ({ limit: -1, used: 0, remaining: -1 }),
      },
      walletService: { pushMessageToCustomer },
      backoffMs: 50,
      rateLimitDelayMs: 0,
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    const res = await worker.processCampaign(businessId, 'cmp_1');

    expect(res.sent).toBe(1);
    expect(res.failed).toBe(1);
    expect(mockMessagingProvider.send).not.toHaveBeenCalled();
    expect(pushMessageToCustomer).toHaveBeenCalledWith({
      businessId,
      customerId: 'cst_1',
      header: 'عرض البطاقة',
      body: 'أهلاً أحمد! ختم مضاعف اليوم',
      messageId: 'snd_wallet_saved',
      messageType: 'TEXT_AND_NOTIFY',
    });
    expect(sendsStore[0]?.status).toBe('sent');
    expect(sendsStore[0]?.externalId).toBe('3388.tany_crd_1');
    expect(sendsStore[1]?.status).toBe('failed');
    expect(sendsStore[1]?.errorMessage).toBe('Customer has no saved Google Wallet card');
    // Zero backoff sleeps for non-retryable missing pass skip
    expect(sleepCalls).toEqual([]);
    expect(messageLogsStore[0]).toEqual(
      expect.objectContaining({
        provider: 'google_wallet',
        channel: 'wallet',
        status: 'sent',
      }),
    );
  });

  it('processes recipients in bounded batches of 50 without loading all into memory (TNY-007)', async () => {
    // Generate 120 recipients
    const manySends: CampaignSend[] = [];
    for (let i = 1; i <= 120; i++) {
      const custId = `cst_chunk_${i}`;
      customersStore.set(
        custId,
        makeCustomer({
          id: custId,
          name: `Customer ${i}`,
          phone: `+2010${String(i).padStart(8, '0')}`,
        }),
      );
      manySends.push({
        id: `snd_chunk_${i}`,
        businessId,
        campaignId: 'cmp_1',
        customerId: custId,
        phone: `+2010${String(i).padStart(8, '0')}`,
        channel: 'whatsapp',
        status: 'pending',
        externalId: null,
        errorMessage: null,
        sentAt: null,
        createdAt: new Date(),
      });
    }

    sendsStore = manySends;
    campaignStore = makeCampaign({ totalRecipients: 120 });

    const worker = new CampaignSendingWorker({
      repository: mockRepo as CampaignsRepository,
      customersService: mockCustomersService as CustomersService,
      messagingProvider: mockMessagingProvider,
      messageLogsRepo: mockMessageLogsRepo as MessageLogsRepository,
      quotaChecker: {
        checkMessageQuota: async () => ({ limit: 1000, used: 0, remaining: 1000 }),
      },
      rateLimitDelayMs: 0,
    });

    const result = await worker.processCampaign(businessId, 'cmp_1');

    expect(result.sent).toBe(120);
    expect(result.failed).toBe(0);
    // Verified: claimDeliverableSends was called multiple times in chunks of 50
    expect(mockRepo.claimDeliverableSends).toHaveBeenCalledWith(businessId, 'cmp_1', 50);
    expect(mockRepo.claimDeliverableSends).toHaveBeenCalledTimes(3); // 50 + 50 + 20
  });
});
