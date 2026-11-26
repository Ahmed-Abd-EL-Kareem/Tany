import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TypedEventBus } from '@/platform/events.js';
import { WalletQueue } from '@/modules/wallet/queue.js';
import { registerWalletSubscribers } from '@/modules/wallet/subscribers.js';
import { WalletService } from '@/modules/wallet/service.js';
import { FakeWalletClient } from '@/modules/wallet/clients/fake-wallet.client.js';
import type { WalletRepository } from '@/modules/wallet/repository.js';
import type { WalletObject, WalletClass } from '@/db/schema/wallet.js';
import type { Card } from '@/db/schema/cards.js';
import type { Program } from '@/db/schema/programs.js';

describe('Wallet Event Subscribers & Background Sync (Step 5.4)', () => {
  let bus: TypedEventBus;
  let queue: WalletQueue;
  let fakeClient: FakeWalletClient;
  let mockRepository: WalletRepository;
  let mockService: WalletService;

  const sampleCard: Card = {
    id: 'card-1',
    businessId: 'biz-1',
    programId: 'prog-1',
    customerId: 'cust-1',
    publicId: 'crd_0123456789abcdef0123456789abcdef0123',
    cardTokenHash: 'hash',
    stamps: 7,
    rewardsAvailable: 2,
    lastVisitAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const sampleWalletObject: WalletObject = {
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

  beforeEach(() => {
    vi.restoreAllMocks();
    bus = new TypedEventBus();
    queue = new WalletQueue();
    fakeClient = new FakeWalletClient();

    mockRepository = {
      findByProgramId: vi.fn(),
      findByClassId: vi.fn(),
      create: vi.fn(),
      updateVersion: vi.fn(),
      upsert: vi.fn(),
      findObjectByCardId: vi.fn().mockImplementation(async (businessId: string, cardId: string) => {
        if (businessId === 'biz-1' && cardId === 'card-1') {
          return sampleWalletObject;
        }
        return null;
      }),
      findObjectByObjectId: vi.fn(),
      createObject: vi.fn(),
      upsertObject: vi.fn().mockResolvedValue(sampleWalletObject),
      deactivateObjectsByCardIds: vi.fn().mockResolvedValue([sampleWalletObject]),
    } as unknown as WalletRepository;

    mockService = new WalletService({
      repository: mockRepository,
      client: fakeClient,
      cardsService: {
        getCardByPublicId: vi.fn(),
        getCardById: vi.fn().mockImplementation(async (cardId: string) => {
          if (cardId === 'card-1') return sampleCard;
          return null;
        }),
      },
      programsRepository: {
        list: vi.fn().mockResolvedValue({
          items: [{ id: 'prog-1', name: 'Coffee Program' } as Program],
          total: 1,
        }),
      },
    });
  });

  describe('Event Listeners & Queue Enqueueing', () => {
    it('enqueues an update_card_object job on card.stamped event', async () => {
      const enqueueSpy = vi.spyOn(queue, 'enqueue');
      registerWalletSubscribers(bus, queue, mockService);

      await bus.emit('card.stamped', {
        transactionId: 'tx-1',
        businessId: 'biz-1',
        branchId: 'br-1',
        cardId: 'card-1',
        staffId: 'st-1',
        stampsAdded: 2,
        newStampsTotal: 7,
        newRewardsAvailable: 2,
      });

      expect(enqueueSpy).toHaveBeenCalledWith('update_card_object', {
        businessId: 'biz-1',
        cardId: 'card-1',
      });
    });

    it('enqueues an update_card_object job on card.redeemed event', async () => {
      const enqueueSpy = vi.spyOn(queue, 'enqueue');
      registerWalletSubscribers(bus, queue, mockService);

      await bus.emit('card.redeemed', {
        transactionId: 'tx-2',
        businessId: 'biz-1',
        branchId: 'br-1',
        cardId: 'card-1',
        staffId: 'st-1',
        rewardsRedeemed: 1,
        remainingRewards: 1,
      });

      expect(enqueueSpy).toHaveBeenCalledWith('update_card_object', {
        businessId: 'biz-1',
        cardId: 'card-1',
      });
    });

    it('enqueues an update_card_object job on stamp.voided event', async () => {
      const enqueueSpy = vi.spyOn(queue, 'enqueue');
      registerWalletSubscribers(bus, queue, mockService);

      await bus.emit('stamp.voided', {
        voidTransactionId: 'vtx-1',
        originalTransactionId: 'tx-1',
        businessId: 'biz-1',
        branchId: 'br-1',
        cardId: 'card-1',
        staffId: 'st-1',
        reason: 'Mistake',
        reversedStamps: 2,
        reversedRewards: 0,
        cardStamps: 5,
        cardRewardsAvailable: 2,
      });

      expect(enqueueSpy).toHaveBeenCalledWith('update_card_object', {
        businessId: 'biz-1',
        cardId: 'card-1',
      });
    });

    it('enqueues an update_business_classes job on brand.updated event', async () => {
      const enqueueSpy = vi.spyOn(queue, 'enqueue');
      registerWalletSubscribers(bus, queue, mockService);

      await bus.emit('brand.updated', {
        businessId: 'biz-1',
        version: 2,
      });

      expect(enqueueSpy).toHaveBeenCalledWith('update_business_classes', {
        businessId: 'biz-1',
      });
    });

    it('enqueues a deactivate_customer_passes job on customer.deleted event', async () => {
      const enqueueSpy = vi.spyOn(queue, 'enqueue');
      registerWalletSubscribers(bus, queue, mockService);

      await bus.emit('customer.deleted', {
        businessId: 'biz-1',
        customerId: 'cust-1',
        cardIds: ['card-1'],
        requestId: 'prv-1',
        deletedAt: '2026-11-25T15:00:00.000Z',
      });

      expect(enqueueSpy).toHaveBeenCalledWith('deactivate_customer_passes', {
        businessId: 'biz-1',
        customerId: 'cust-1',
        cardIds: ['card-1'],
      });
    });
  });

  describe('deactivateCustomerWalletObjects execution', () => {
    it('deactivates wallet objects in DB and patches remote pass state to INACTIVE', async () => {
      await fakeClient.createOrUpdateObject({
        id: sampleWalletObject.objectId,
        classId: sampleWalletObject.classId,
        state: 'ACTIVE',
        barcodeValue: sampleCard.publicId,
        loyaltyPoints: { balance: 7, label: 'Stamps' },
      });

      const count = await mockService.deactivateCustomerWalletObjects('biz-1', 'cust-1', [
        'card-1',
      ]);

      expect(count).toBe(1);
      expect(mockRepository.deactivateObjectsByCardIds).toHaveBeenCalledWith('biz-1', ['card-1']);
      const updated = await fakeClient.getObject(sampleWalletObject.objectId);
      expect(updated?.state).toBe('INACTIVE');
    });

    it('throws AggregateError when remote wallet patch fails so WalletQueue can retry', async () => {
      fakeClient.simulateFailure(true);

      await expect(
        mockService.deactivateCustomerWalletObjects('biz-1', 'cust-1', ['card-1']),
      ).rejects.toThrow(AggregateError);
    });
  });

  describe('patchCardWalletObject execution', () => {
    it('patches pass on client and updates lastSyncedAt when wallet object exists', async () => {
      // First save object in fake client
      await fakeClient.createOrUpdateObject({
        id: sampleWalletObject.objectId,
        classId: sampleWalletObject.classId,
        state: 'ACTIVE',
        barcodeValue: sampleCard.publicId,
        loyaltyPoints: { balance: 5, label: 'Stamps' },
      });

      await mockService.patchCardWalletObject('biz-1', 'card-1');

      // Verify client object balance was updated to 7 stamps and 2 rewards
      const updated = await fakeClient.getObject(sampleWalletObject.objectId);
      expect(updated?.loyaltyPoints.balance).toBe(7);
      expect(updated?.secondaryLoyaltyPoints?.balance).toBe(2);

      // Verify DB was updated with new sync timestamp
      expect(mockRepository.upsertObject).toHaveBeenCalledWith(
        expect.objectContaining({
          objectId: sampleWalletObject.objectId,
        }),
      );
    });

    it('skips Google Wallet API patch if card has never been saved to wallet', async () => {
      const patchSpy = vi.spyOn(fakeClient, 'patchObject');

      await mockService.patchCardWalletObject('biz-1', 'card-unsaved');

      expect(patchSpy).not.toHaveBeenCalled();
      expect(mockRepository.upsertObject).not.toHaveBeenCalled();
    });
  });

  describe('syncBusinessClasses execution', () => {
    it('syncs classes for programs that already have a wallet class', async () => {
      const existingClass: WalletClass = {
        id: 'cls-1',
        businessId: 'biz-1',
        programId: 'prog-1',
        classId: '3388000000023247971.tany_dev_prog_1',
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.spyOn(mockRepository, 'findByProgramId').mockResolvedValue(existingClass);
      const syncSpy = vi.spyOn(mockService, 'syncProgramClass').mockResolvedValue(existingClass);

      await mockService.syncBusinessClasses('biz-1');

      expect(syncSpy).toHaveBeenCalledWith('biz-1', 'prog-1');
    });
  });
});
