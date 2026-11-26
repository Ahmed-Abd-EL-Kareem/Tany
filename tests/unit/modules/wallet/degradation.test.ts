import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WalletService, type WalletServiceDependencies } from '@/modules/wallet/service.js';
import { WalletQueue } from '@/modules/wallet/queue.js';
import { registerWalletSubscribers } from '@/modules/wallet/subscribers.js';
import { TypedEventBus } from '@/platform/events.js';
import type { WalletClient } from '@/modules/wallet/types.js';
import type { WalletRepository } from '@/modules/wallet/repository.js';
import type { Card } from '@/db/schema/cards.js';
import type { WalletObject } from '@/db/schema/wallet.js';

describe('Wallet Degradation and Failure Isolation (Step 5.5)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('Callback with unknown object ID', () => {
    it('gracefully accepts unknown object without failing the request', async () => {
      const mockRepo = {
        updateObjectState: vi.fn().mockResolvedValue(null),
      } as unknown as WalletRepository;

      const service = new WalletService({ repository: mockRepo });
      const result = await service.handleWalletCallback({
        eventType: 'del',
        objectId: 'unknown_object_id',
      });

      expect(result).toEqual({
        received: true,
        eventType: 'del',
        objectId: 'unknown_object_id',
      });
      expect(mockRepo.updateObjectState).toHaveBeenCalledWith('unknown_object_id', 'INACTIVE');
    });
  });

  describe('Wallet API Failure Isolation during Stamping', () => {
    it('ensures background queue handles wallet API failure with retries and marks failed without crashing', async () => {
      let attempts = 0;
      const failingClient: WalletClient = {
        createOrUpdateClass: vi.fn(),
        getClass: vi.fn(),
        createOrUpdateObject: vi.fn(),
        getObject: vi.fn(),
        patchObject: vi.fn().mockImplementation(async () => {
          attempts++;
          throw new Error('Google Wallet API 503 Service Unavailable');
        }),
        addMessage: vi.fn(),
        generateSaveLink: vi.fn(),
      };

      const mockCard: Card = {
        id: 'card-1',
        businessId: 'biz-1',
        programId: 'prog-1',
        customerId: 'cust-1',
        publicId: 'crd_0123456789abcdef0123456789abcdef0123',
        cardTokenHash: 'hash',
        stamps: 5,
        rewardsAvailable: 0,
        lastVisitAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const mockWalletObject: WalletObject = {
        id: 'obj-uuid-1',
        businessId: 'biz-1',
        cardId: 'card-1',
        classId: '3388000000023247971.tany_dev_prog_1',
        objectId: '3388000000023247971.tany_dev_card_1',
        googleSaveUrl: 'https://pay.google.com/gp/v/save/fake',
        state: 'ACTIVE',
        lastSyncedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const mockRepo = {
        findObjectByCardId: vi.fn().mockResolvedValue(mockWalletObject),
        upsertObject: vi.fn().mockResolvedValue(mockWalletObject),
      } as unknown as WalletRepository;

      const mockCardsService = {
        getCardById: vi.fn().mockResolvedValue(mockCard),
      };

      const service = new WalletService({
        repository: mockRepo,
        client: failingClient,
        cardsService: mockCardsService as unknown as NonNullable<
          WalletServiceDependencies['cardsService']
        >,
      });

      const queue = new WalletQueue();
      queue.registerHandler(
        'update_card_object',
        async (payload: { businessId: string; cardId: string }) => {
          await service.patchCardWalletObject(payload.businessId, payload.cardId);
        },
      );

      // Enqueue job with maxAttempts = 2 and backoff = 1ms
      const job = await queue.enqueue(
        'update_card_object',
        { cardId: 'card-1', businessId: 'biz-1' },
        { maxAttempts: 2, backoffMs: 1 },
      );

      // Execute first attempt
      await queue.executeJob(job.id);
      expect(job.status).toBe('pending');
      expect(job.attempts).toBe(1);
      expect(job.lastError).toBe('Google Wallet API 503 Service Unavailable');

      // Execute second attempt (reaches maxAttempts)
      await queue.executeJob(job.id);
      expect(job.status).toBe('failed');
      expect(job.attempts).toBe(2);
      expect(attempts).toBe(2);
      expect(queue.getFailedJobs()).toHaveLength(1);
    });

    it('event subscriber enqueues job asynchronously without blocking stamp workflow', async () => {
      const bus = new TypedEventBus();
      const mockQueue = {
        registerHandler: vi.fn(),
        enqueue: vi.fn().mockResolvedValue({ id: 'job-1' }),
      } as unknown as WalletQueue;

      const mockService = {
        patchCardWalletObject: vi.fn(),
      } as unknown as WalletService;

      registerWalletSubscribers(bus, mockQueue, mockService);

      const eventPayload = {
        transactionId: 'tx-1',
        businessId: 'biz-1',
        branchId: 'br-1',
        cardId: 'card-1',
        staffId: 'staff-1',
        stampsAdded: 2,
        newStampsTotal: 4,
        newRewardsAvailable: 0,
      };

      // Emit event
      bus.emit('card.stamped', eventPayload);

      expect(mockQueue.enqueue).toHaveBeenCalledWith('update_card_object', {
        businessId: 'biz-1',
        cardId: 'card-1',
      });
    });
  });
});
