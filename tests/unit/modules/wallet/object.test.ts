import { describe, it, expect, beforeEach, vi } from 'vitest';
import { WalletService } from '@/modules/wallet/service.js';
import { FakeWalletClient } from '@/modules/wallet/clients/fake-wallet.client.js';
import { mapCardToWalletObject, formatGoogleObjectId } from '@/modules/wallet/mapper.js';
import type { WalletRepository } from '@/modules/wallet/repository.js';
import type {
  WalletClass,
  WalletObject,
  NewWalletObject,
  NewWalletClass,
} from '@/db/schema/wallet.js';
import type { Card } from '@/db/schema/cards.js';
import type { Customer } from '@/db/schema/customers.js';
import type { Program } from '@/db/schema/programs.js';
import type { BusinessBrand } from '@/db/schema/brand.js';
import { NotFoundError } from '@/platform/errors.js';

describe('Wallet Object Mapping & Save Link', () => {
  const sampleCard: Card = {
    id: 'card-uuid-1',
    businessId: 'biz-1',
    programId: 'prog-1',
    customerId: 'cust-1',
    publicId: 'crd_0123456789abcdef0123456789abcdef0123',
    cardTokenHash: 'hash123',
    stamps: 4,
    rewardsAvailable: 1,
    lastVisitAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const sampleCustomer: Customer = {
    id: 'cust-1',
    businessId: 'biz-1',
    name: 'Youssef Nabil',
    phone: '+201012345678',
    notes: null,
    marketingConsent: true,
    consentAt: new Date(),
    consentSource: 'public_join',
    privacyPolicyVersion: null,
    consentTextVersion: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const sampleProgram: Program = {
    id: 'prog-1',
    businessId: 'biz-1',
    name: 'Bakery Stamps',
    slug: 'bakery-stamps',
    type: 'stamps',
    stampsRequired: 5,
    rewardText: 'Free Croissant',
    status: 'active',
    design: {},
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const sampleBrand: BusinessBrand = {
    id: 'brand-1',
    businessId: 'biz-1',
    primaryColor: '#F59E0B',
    secondaryColor: null,
    accentColor: null,
    backgroundColor: '#FFFFFF',
    textColor: '#000000',
    radius: 'md',
    fontKey: 'cairo',
    logoUrl: 'https://example.com/logo.png',
    logoDarkUrl: null,
    faviconUrl: null,
    themeTokens: {},
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  describe('formatGoogleObjectId', () => {
    it('formats object ID using issuerId and classPrefix with hyphens converted to underscores', () => {
      const objId = formatGoogleObjectId('3388000000023247971', 'tany_dev', 'card-uuid-1');
      expect(objId).toBe('3388000000023247971.tany_dev_card_uuid_1');
    });
  });

  describe('mapCardToWalletObject', () => {
    it('maps stamps, rewards, customer name, and barcode value to WalletObjectPayload', () => {
      const payload = mapCardToWalletObject({
        card: sampleCard,
        customer: sampleCustomer,
        classId: '3388000000023247971.tany_dev_prog_1',
        issuerId: '3388000000023247971',
        classPrefix: 'tany_dev',
      });

      expect(payload.id).toBe('3388000000023247971.tany_dev_card_uuid_1');
      expect(payload.classId).toBe('3388000000023247971.tany_dev_prog_1');
      expect(payload.state).toBe('ACTIVE');
      expect(payload.barcodeValue).toBe(sampleCard.publicId);
      expect(payload.barcodeAltText).toBe(sampleCard.publicId);
      expect(payload.customerName).toBe('Youssef Nabil');
      expect(payload.loyaltyPoints).toEqual({ balance: 4, label: 'Stamps' });
      expect(payload.secondaryLoyaltyPoints).toEqual({ balance: 1, label: 'Rewards' });
    });

    it('handles null customer by leaving customerName undefined', () => {
      const payload = mapCardToWalletObject({
        card: sampleCard,
        customer: null,
        classId: '3388000000023247971.tany_dev_prog_1',
        issuerId: '3388000000023247971',
        classPrefix: 'tany_dev',
      });

      expect(payload.customerName).toBeUndefined();
    });
  });

  describe('getOrCreateCardSaveLink', () => {
    let fakeClient: FakeWalletClient;
    let mockRepository: WalletRepository;
    let storedClasses: Map<string, WalletClass>;
    let storedObjects: Map<string, WalletObject>;
    let service: WalletService;

    beforeEach(() => {
      fakeClient = new FakeWalletClient();
      storedClasses = new Map();
      storedObjects = new Map();

      mockRepository = {
        findByProgramId: vi
          .fn()
          .mockImplementation(async (businessId: string, programId: string) => {
            return storedClasses.get(`${businessId}:${programId}`) || null;
          }),
        findByClassId: vi.fn(),
        create: vi.fn(),
        updateVersion: vi.fn(),
        upsert: vi.fn().mockImplementation(async (data: NewWalletClass) => {
          const record: WalletClass = {
            id: data.id,
            businessId: data.businessId,
            programId: data.programId,
            classId: data.classId,
            version: 1,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          storedClasses.set(`${data.businessId}:${data.programId}`, record);
          return record;
        }),
        findObjectByCardId: vi
          .fn()
          .mockImplementation(async (businessId: string, cardId: string) => {
            return storedObjects.get(`${businessId}:${cardId}`) || null;
          }),
        findObjectByObjectId: vi.fn(),
        createObject: vi.fn(),
        upsertObject: vi.fn().mockImplementation(async (data: NewWalletObject) => {
          const key = `${data.businessId}:${data.cardId}`;
          const record: WalletObject = {
            id: data.id,
            businessId: data.businessId,
            cardId: data.cardId,
            classId: data.classId,
            objectId: data.objectId,
            googleSaveUrl: data.googleSaveUrl || null,
            state: data.state || 'ACTIVE',
            lastSyncedAt: new Date(),
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          storedObjects.set(key, record);
          return record;
        }),
      } as unknown as WalletRepository;

      service = new WalletService({
        repository: mockRepository,
        client: fakeClient,
        programsService: {
          getProgramById: vi.fn().mockResolvedValue(sampleProgram),
        },
        brandService: {
          getBrand: vi.fn().mockResolvedValue(sampleBrand),
        },
        cardsService: {
          getCardByPublicId: vi.fn().mockImplementation(async (publicId: string) => {
            if (publicId === sampleCard.publicId) return sampleCard;
            return null;
          }),
          getCardById: vi.fn().mockImplementation(async (cardId: string) => {
            if (cardId === sampleCard.id) return sampleCard;
            return null;
          }),
        },
        customersService: {
          getCustomerById: vi.fn().mockImplementation(async (businessId: string, id: string) => {
            if (businessId === 'biz-1' && id === 'cust-1') return sampleCustomer;
            return null;
          }),
        },
        idGenerator: () => 'uuid-wallet-obj-1',
        issuerId: '3388000000023247971',
        classPrefix: 'tany_dev',
      });
    });

    it('generates Save-to-Wallet link, provisions class, and persists wallet object', async () => {
      const result = await service.getOrCreateCardSaveLink(sampleCard.publicId);

      expect(result.saveUrl).toContain('https://pay.google.com/gp/v/save/');

      // Verify wallet class was auto-provisioned
      expect(mockRepository.upsert).toHaveBeenCalled();

      // Verify wallet object was stored
      expect(mockRepository.upsertObject).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'uuid-wallet-obj-1',
          businessId: 'biz-1',
          cardId: 'card-uuid-1',
          classId: '3388000000023247971.tany_dev_prog_1',
          objectId: '3388000000023247971.tany_dev_card_uuid_1',
        }),
      );
    });

    it('throws NotFoundError when card publicId does not exist', async () => {
      await expect(
        service.getOrCreateCardSaveLink('crd_000000000000000000000000000000000000'),
      ).rejects.toThrow(NotFoundError);
    });
  });
});
