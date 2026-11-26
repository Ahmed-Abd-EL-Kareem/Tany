import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { GoogleAuth } from 'google-auth-library';
import { GoogleWalletClient } from '@/modules/wallet/clients/google-wallet.client.js';
import { FakeWalletClient } from '@/modules/wallet/clients/fake-wallet.client.js';
import { WalletService } from '@/modules/wallet/service.js';
import type { WalletConfig } from '@/modules/wallet/config.js';
import type { WalletRepository } from '@/modules/wallet/repository.js';
import type { Card } from '@/db/schema/cards.js';
import type { WalletObject } from '@/db/schema/wallet.js';

describe('Google Wallet Message Push (Step 8.6)', () => {
  const businessId = 'biz_cafe_1';
  const customerId = 'cst_1';

  const testConfig: WalletConfig = {
    issuerId: '33880000000222',
    serviceAccountEmail: 'test-wallet@sa.iam.gserviceaccount.com',
    privateKey: '-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----',
    classPrefix: 'tany',
  };

  function makeCard(overrides: Partial<Card> = {}): Card {
    return {
      id: 'crd_1',
      businessId,
      programId: 'prg_1',
      customerId,
      publicId: 'pub_1',
      cardTokenHash: 'hash_1',
      stamps: 4,
      rewardsAvailable: 0,
      lastVisitAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    };
  }

  function makeWalletObject(overrides: Partial<WalletObject> = {}): WalletObject {
    return {
      id: 'wo_1',
      businessId,
      cardId: 'crd_1',
      classId: '33880000000222.tany_biz_cafe_1_prg_1',
      objectId: '33880000000222.tany_crd_1',
      googleSaveUrl: 'https://pay.google.com/gp/v/save/mock',
      state: 'ACTIVE',
      lastSyncedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    };
  }

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('GoogleWalletClient.addMessage', () => {
    it('sends POST /loyaltyObject/{objectId}/addMessage with exact payload mapping', async () => {
      const mockAuth = {
        getClient: vi.fn().mockResolvedValue({
          getAccessToken: vi.fn().mockResolvedValue({ token: 'mock-access-token' }),
        }),
      } as unknown as GoogleAuth;

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response(JSON.stringify({}), { status: 200 }));

      const client = new GoogleWalletClient(testConfig, mockAuth);
      const objectId = '33880000000222.tany_crd_1';

      await client.addMessage(objectId, {
        id: 'snd_123',
        header: 'عرض نهاية الأسبوع',
        body: 'احصل على قهوتك القادمة بنصف السعر!',
        messageType: 'TEXT_AND_NOTIFY',
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0]!;
      expect(url).toBe(
        `https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/${encodeURIComponent(objectId)}/addMessage`,
      );
      expect(init?.method).toBe('POST');
      expect(JSON.parse(String(init?.body))).toEqual({
        message: {
          id: 'snd_123',
          header: 'عرض نهاية الأسبوع',
          body: 'احصل على قهوتك القادمة بنصف السعر!',
          messageType: 'TEXT_AND_NOTIFY',
        },
      });
    });
  });

  describe('FakeWalletClient.addMessage', () => {
    it('records pushed messages per object ID and respects simulateFailure', async () => {
      const fakeClient = new FakeWalletClient();

      await fakeClient.addMessage('obj_1', {
        header: 'Welcome',
        body: 'Free coffee awaits!',
      });

      expect(fakeClient.getMessagesForObject('obj_1')).toHaveLength(1);
      expect(fakeClient.getAllMessages()[0]?.message).toEqual({
        header: 'Welcome',
        body: 'Free coffee awaits!',
        messageType: 'TEXT_AND_NOTIFY',
      });

      fakeClient.simulateFailure(true);
      await expect(fakeClient.addMessage('obj_1', { header: 'H', body: 'B' })).rejects.toThrowError(
        /Simulated wallet service failure/,
      );

      fakeClient.clear();
      expect(fakeClient.getAllMessages()).toHaveLength(0);
    });
  });

  describe('WalletService.pushMessageToCustomer', () => {
    it('pushes message to active saved wallet objects for the customer', async () => {
      const fakeClient = new FakeWalletClient();
      const mockRepo: Partial<WalletRepository> = {
        findActiveObjectsByCardIds: vi.fn(async () => [
          makeWalletObject({ cardId: 'crd_1', objectId: 'obj_card_1' }),
        ]),
      };
      const mockCardsService = {
        getCardByPublicId: vi.fn(),
        getCardById: vi.fn(),
        getCardsByCustomer: vi.fn(async () => [makeCard({ id: 'crd_1' })]),
      };

      const service = new WalletService({
        repository: mockRepo as WalletRepository,
        client: fakeClient,
        cardsService: mockCardsService,
      });

      const res = await service.pushMessageToCustomer({
        businessId,
        customerId,
        header: 'حملة الصيف',
        body: 'خصم خاص لحاملي البطاقة!',
        messageId: 'snd_1',
      });

      expect(res).toEqual({
        pushed: true,
        objectIds: ['obj_card_1'],
      });
      expect(mockCardsService.getCardsByCustomer).toHaveBeenCalledWith(businessId, customerId);
      expect(mockRepo.findActiveObjectsByCardIds).toHaveBeenCalledWith(businessId, ['crd_1']);

      const pushed = fakeClient.getMessagesForObject('obj_card_1');
      expect(pushed).toHaveLength(1);
      expect(pushed[0]?.message.header).toBe('حملة الصيف');
      expect(pushed[0]?.message.body).toBe('خصم خاص لحاملي البطاقة!');
    });

    it('skips cleanly when customer has no cards or no saved wallet object', async () => {
      const fakeClient = new FakeWalletClient();
      const mockRepo: Partial<WalletRepository> = {
        findActiveObjectsByCardIds: vi.fn(async () => []),
      };
      const mockCardsService = {
        getCardByPublicId: vi.fn(),
        getCardById: vi.fn(),
        getCardsByCustomer: vi.fn(async () => [makeCard({ id: 'crd_unsaved' })]),
      };

      const service = new WalletService({
        repository: mockRepo as WalletRepository,
        client: fakeClient,
        cardsService: mockCardsService,
      });

      const res = await service.pushMessageToCustomer({
        businessId,
        customerId,
        header: 'حملة',
        body: 'رسالة',
      });

      expect(res).toEqual({
        pushed: false,
        skippedReason: 'NO_SAVED_WALLET_PASS',
        objectIds: [],
      });
      expect(fakeClient.getAllMessages()).toHaveLength(0);
    });
  });
});
