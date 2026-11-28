import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ManualWaMeMessagingProvider } from '@/modules/messaging/providers/manual.js';
import { CampaignSendingWorker, type CampaignQuotaChecker } from '@/modules/campaigns/worker.js';
import type { CampaignsRepository } from '@/modules/campaigns/repository.js';
import type { CustomersService } from '@/modules/customers/index.js';
import type { MessageLogsRepository } from '@/modules/messaging/index.js';
import type { Campaign, CampaignSend } from '@/db/schema/campaigns.js';

describe('Manual WhatsApp Provider & Campaign Delivery Semantics (TNY-012 - Gate G4.2)', () => {
  let provider: ManualWaMeMessagingProvider;

  beforeEach(() => {
    provider = new ManualWaMeMessagingProvider();
    vi.clearAllMocks();
  });

  it('generates a wa.me URL and returns awaiting_manual_action without claiming sent', async () => {
    const result = await provider.send({
      to: '01012345678',
      template: 'Hello {{name}}!',
      vars: { name: 'Amr' },
    });

    expect(result.success).toBe(true);
    expect(result.status).toBe('awaiting_manual_action');
    expect(result.provider).toBe('manual');
    expect(result.waMeUrl).toContain('https://wa.me/201012345678?text=Hello%20Amr!');
  });

  it('campaign worker marks send as awaiting_manual_action and does not increment successfulDelta', async () => {
    const mockCampaign: Campaign = {
      id: 'cmp_manual_1',
      businessId: 'biz_1',
      name: 'Manual Campaign',
      message: 'Hello {{name}}',
      channel: 'whatsapp',
      templateName: null,
      templateLanguage: null,
      templateComponents: null,
      segmentType: 'all',
      segmentConfig: {},
      status: 'sending',
      scheduledAt: null,
      sentAt: null,
      totalRecipients: 1,
      successfulSends: 0,
      failedSends: 0,
      createdBy: 'usr_1',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const mockSend: CampaignSend = {
      id: 'snd_manual_1',
      businessId: 'biz_1',
      campaignId: 'cmp_manual_1',
      customerId: 'cst_1',
      phone: '+201012345678',
      channel: 'whatsapp',
      status: 'pending',
      externalId: null,
      errorMessage: null,
      sentAt: null,
      claimedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      nextAttemptAt: null,
      claimToken: 'tok_manual_1',
      leaseExpiresAt: new Date(),
      createdAt: new Date(),
    };

    const mockRepo = {
      findById: vi.fn().mockResolvedValue(mockCampaign),
      claimDeliverableSends: vi.fn().mockResolvedValue([mockSend]),
      findSendById: vi.fn().mockResolvedValue(mockSend),
      markSendSent: vi.fn(),
      markSendAwaitingAction: vi
        .fn()
        .mockResolvedValue({ ...mockSend, status: 'awaiting_manual_action' }),
      markSendFailed: vi.fn(),
      updateSendProgress: vi.fn().mockResolvedValue(mockCampaign),
    };

    const mockCustomerService = {
      getCustomerById: vi.fn().mockResolvedValue({
        id: 'cst_1',
        businessId: 'biz_1',
        name: 'Amr',
        phone: '+201012345678',
        marketingConsent: true,
      }),
    };

    const mockLogsRepo = {
      record: vi.fn().mockResolvedValue({ id: 'mlg_1' }),
    };

    const mockQuotaChecker = {
      checkMessageQuota: vi.fn().mockResolvedValue({ allowed: true, remaining: 100 }),
    };

    const worker = new CampaignSendingWorker({
      repository: mockRepo as unknown as CampaignsRepository,
      customersService: mockCustomerService as unknown as CustomersService,
      messagingProvider: provider,
      messageLogsRepo: mockLogsRepo as unknown as MessageLogsRepository,
      quotaChecker: mockQuotaChecker as unknown as CampaignQuotaChecker,
      rateLimitDelayMs: 0,
    });

    const result = await worker.processCampaign('biz_1', 'cmp_manual_1');

    // Expected outcome:
    // 1. Send marked awaiting_manual_action, NOT sent
    expect(mockRepo.markSendAwaitingAction).toHaveBeenCalledWith(
      'biz_1',
      'snd_manual_1',
      expect.stringContaining('https://wa.me/201012345678'),
      'tok_manual_1',
    );
    expect(mockRepo.markSendSent).not.toHaveBeenCalled();

    // 2. Message log records awaiting_manual_action
    expect(mockLogsRepo.record).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'awaiting_manual_action',
        provider: 'manual',
      }),
    );

    // 3. updateSendProgress successfulDelta is NOT called
    expect(mockRepo.updateSendProgress).not.toHaveBeenCalledWith(
      'biz_1',
      'cmp_manual_1',
      expect.objectContaining({ successfulDelta: expect.any(Number) }),
    );

    // 4. Result sent count is 0, processed is 1
    expect(result.sent).toBe(0);
    expect(result.processed).toBe(1);
    expect(result.failed).toBe(0);
  });
});
