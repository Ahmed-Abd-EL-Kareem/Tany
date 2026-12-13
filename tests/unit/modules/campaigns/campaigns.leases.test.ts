import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CampaignsRepository } from '@/modules/campaigns/repository.js';
import type { Campaign, CampaignSend } from '@/db/schema/campaigns.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type * as schema from '@/db/schema/index.js';

describe('CampaignsRepository / Leases, Fencing & Atomic Transitions (TNY-039, TNY-040)', () => {
  const businessId = 'biz_lease_test_1';
  const campaignId = 'cmp_lease_test_1';

  let mockSends: CampaignSend[];
  let mockCampaign: Campaign;
  let mockDb: {
    transaction: ReturnType<typeof vi.fn>;
    select: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let repository: CampaignsRepository;

  beforeEach(() => {
    mockCampaign = {
      id: campaignId,
      businessId,
      name: 'Test Campaign',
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
      totalRecipients: 2,
      successfulSends: 0,
      failedSends: 0,
      createdBy: 'usr_1',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    mockSends = [
      {
        id: 'snd_1',
        businessId,
        campaignId,
        customerId: 'cst_1',
        phone: '+201011111111',
        channel: 'whatsapp',
        status: 'pending',
        externalId: null,
        errorMessage: null,
        sentAt: null,
        claimedAt: null,
        claimToken: null,
        leaseExpiresAt: null,
        attemptCount: 0,
        maxAttempts: 3,
        nextAttemptAt: null,
        createdAt: new Date(),
      },
      {
        id: 'snd_2',
        businessId,
        campaignId,
        customerId: 'cst_2',
        phone: '+201022222222',
        channel: 'whatsapp',
        status: 'pending',
        externalId: null,
        errorMessage: null,
        sentAt: null,
        claimedAt: null,
        claimToken: null,
        leaseExpiresAt: null,
        attemptCount: 0,
        maxAttempts: 3,
        nextAttemptAt: null,
        createdAt: new Date(),
      },
    ];

    // Build mock DB transaction and queries
    mockDb = {
      transaction: vi.fn(async (callback) => callback(mockDb)),
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            orderBy: vi.fn(() => ({
              limit: vi.fn(() => ({
                for: vi.fn(async () => mockSends.filter((s) => s.status === 'pending')),
              })),
            })),
            limit: vi.fn(async () => [mockCampaign]),
          })),
        })),
      })),
      update: vi.fn(() => ({
        set: vi.fn((setPayload: Record<string, unknown>) => ({
          where: vi.fn(() => ({
            returning: vi.fn(async () => {
              if (setPayload.status === 'sent') {
                const s = mockSends[0];
                s.status = 'sent';
                s.sentAt = (setPayload.sentAt as Date) ?? new Date();
                return [s];
              }
              if (setPayload.status === 'failed') {
                const s = mockSends[0];
                s.status = 'failed';
                s.errorMessage = setPayload.errorMessage as string;
                return [s];
              }
              return [];
            }),
          })),
        })),
      })),
    };

    repository = new CampaignsRepository({
      db: mockDb as unknown as PostgresJsDatabase<typeof schema>,
    });
  });

  it('renewSendLease returns true on token match and false on token mismatch', async () => {
    mockDb.update = vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({
          returning: vi.fn(async () => [{ id: 'snd_1' }]),
        })),
      })),
    }));

    const renewed = await repository.renewSendLease(
      businessId,
      'snd_1',
      'tok_valid_123',
      new Date(Date.now() + 300000),
    );
    expect(renewed).toBe(true);

    mockDb.update = vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({
          returning: vi.fn(async () => []),
        })),
      })),
    }));

    const failedRenew = await repository.renewSendLease(
      businessId,
      'snd_1',
      'tok_stale_999',
      new Date(Date.now() + 300000),
    );
    expect(failedRenew).toBe(false);
  });

  it('transitionSendStatus performs atomic state changes and updates campaign counters without duplicate counting (TNY-040)', async () => {
    let currentSendStatus: 'pending' | 'sent' | 'failed' = 'pending';
    let successfulCount = 0;
    let failedCount = 0;

    const lockModes: string[] = [];
    const customTxDb = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            limit: vi.fn(() => ({
              for: vi.fn(async (mode: string) => {
                lockModes.push(mode);
                return [
                  {
                    id: 'snd_test_transition',
                    businessId,
                    campaignId,
                    status: currentSendStatus,
                    externalId: 'wamid_123',
                  },
                ];
              }),
            })),
          })),
        })),
      })),
      update: vi.fn((_table) => ({
        set: vi.fn((setPayload: Record<string, unknown>) => ({
          where: vi.fn(() => {
            if (setPayload.failedSends) {
              failedCount += 1;
              if (setPayload.successfulSends) {
                successfulCount -= 1;
              }
            } else if (setPayload.successfulSends) {
              successfulCount += 1;
            }
            return {
              returning: vi.fn(async () => {
                if (setPayload.status) {
                  currentSendStatus = setPayload.status as 'pending' | 'sent' | 'failed';
                  return [{ id: 'snd_test_transition', status: currentSendStatus }];
                }
                return [{ id: campaignId }];
              }),
              then: (resolve: (val: unknown) => void) => resolve([{ id: campaignId }]),
            };
          }),
        })),
      })),
    };

    const repo = new CampaignsRepository({
      db: {
        transaction: vi.fn(async (cb) => cb(customTxDb)),
      } as unknown as PostgresJsDatabase<typeof schema>,
    });

    // 1. Initial successful delivered webhook -> transitions to sent and increments counter
    const res1 = await repo.transitionSendStatus({
      externalId: 'wamid_123',
      toStatus: 'sent',
    });
    expect(res1.transitioned).toBe(true);
    expect(currentSendStatus).toBe('sent');
    expect(successfulCount).toBe(1);
    expect(failedCount).toBe(0);

    // 2. Duplicate sent webhook -> already sent, does not transition or double-increment counter
    const res2 = await repo.transitionSendStatus({
      externalId: 'wamid_123',
      toStatus: 'sent',
    });
    expect(res2.transitioned).toBe(false);
    expect(successfulCount).toBe(1);
    expect(failedCount).toBe(0);

    // 3. Late failed webhook -> transitions to failed, decrements successful and increments failed
    const res3 = await repo.transitionSendStatus({
      externalId: 'wamid_123',
      toStatus: 'failed',
      errorMessage: 'User blocked business',
    });
    expect(res3.transitioned).toBe(true);
    expect(currentSendStatus).toBe('failed');
    expect(successfulCount).toBe(0);
    expect(failedCount).toBe(1);

    // 4. Duplicate failed webhook -> already failed, does not re-increment
    const res4 = await repo.transitionSendStatus({
      externalId: 'wamid_123',
      toStatus: 'failed',
    });
    expect(res4.transitioned).toBe(false);
    expect(successfulCount).toBe(0);
    expect(failedCount).toBe(1);
    expect(lockModes).toEqual(['update', 'update', 'update', 'update']);
  });
});
