import { describe, it, expect, beforeEach } from 'vitest';
import { CustomersService, isCustomerEligibleForMarketing } from '@/modules/customers/index.js';
import type { CustomersRepository } from '@/modules/customers/repository.js';
import { NotFoundError } from '@/platform/errors.js';
import type {
  Customer,
  NewCustomer,
  ConsentHistoryEntry,
  NewConsentHistoryEntry,
} from '@/db/schema/customers.js';

describe('Customers Consent Model & Eligibility', () => {
  describe('isCustomerEligibleForMarketing', () => {
    it('returns true for active consenting customer with valid Egyptian phone', () => {
      const eligible = isCustomerEligibleForMarketing({
        marketingConsent: true,
        deletedAt: null,
        phone: '+201012345678',
      });
      expect(eligible).toBe(true);
    });

    it('returns false when marketingConsent is false', () => {
      const eligible = isCustomerEligibleForMarketing({
        marketingConsent: false,
        deletedAt: null,
        phone: '+201012345678',
      });
      expect(eligible).toBe(false);
    });

    it('returns false when customer is soft-deleted', () => {
      const eligible = isCustomerEligibleForMarketing({
        marketingConsent: true,
        deletedAt: new Date(),
        phone: '+201012345678',
      });
      expect(eligible).toBe(false);
    });

    it('returns false when phone number is invalid', () => {
      const eligible = isCustomerEligibleForMarketing({
        marketingConsent: true,
        deletedAt: null,
        phone: '12345',
      });
      expect(eligible).toBe(false);
    });

    it('returns false when phone number is empty', () => {
      const eligible = isCustomerEligibleForMarketing({
        marketingConsent: true,
        deletedAt: null,
        phone: '',
      });
      expect(eligible).toBe(false);
    });
  });

  describe('CustomersService Consent Transitions & History', () => {
    let service: CustomersService;
    let mockRepository: Partial<CustomersRepository>;
    let mockCustomers: Customer[];
    let mockHistory: ConsentHistoryEntry[];

    beforeEach(() => {
      mockCustomers = [
        {
          id: 'cst_1',
          businessId: 'biz_test_1',
          name: 'Ahmed Zaki',
          phone: '+201012345678',
          notes: null,
          marketingConsent: false,
          consentAt: null,
          consentSource: 'public_join',
          privacyPolicyVersion: null,
          consentTextVersion: null,
          deletedAt: null,
          createdAt: new Date('2026-11-20T10:00:00Z'),
          updatedAt: new Date('2026-11-20T10:00:00Z'),
        },
      ];
      mockHistory = [];

      mockRepository = {
        runInTransaction: async <T>(fn: (tx: never) => Promise<T>) => fn(undefined as never),
        findById: async (businessId: string, id: string) => {
          return mockCustomers.find((c) => c.businessId === businessId && c.id === id) ?? null;
        },
        findByBusinessAndPhone: async (businessId: string, phone: string) => {
          return (
            mockCustomers.find((c) => c.businessId === businessId && c.phone === phone) ?? null
          );
        },
        create: async (data: NewCustomer) => {
          const created: Customer = {
            id: data.id ?? 'cust_new',
            businessId: data.businessId,
            name: data.name,
            phone: data.phone,
            notes: data.notes ?? null,
            marketingConsent: data.marketingConsent ?? false,
            consentAt: data.consentAt ?? null,
            consentSource: data.consentSource ?? 'public_join',
            privacyPolicyVersion: data.privacyPolicyVersion ?? null,
            consentTextVersion: data.consentTextVersion ?? null,
            deletedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          mockCustomers.push(created);
          return created;
        },
        update: async (businessId: string, id: string, data: Partial<Customer>) => {
          const idx = mockCustomers.findIndex((c) => c.businessId === businessId && c.id === id);
          if (idx === -1) return null;
          mockCustomers[idx] = {
            ...mockCustomers[idx],
            ...data,
            updatedAt: new Date(),
          };
          return mockCustomers[idx];
        },
        recordConsentHistory: async (entry: NewConsentHistoryEntry) => {
          const saved: ConsentHistoryEntry = {
            ...entry,
            privacyPolicyVersion: entry.privacyPolicyVersion ?? null,
            consentTextVersion: entry.consentTextVersion ?? null,
            ipAddress: entry.ipAddress ?? null,
            userAgent: entry.userAgent ?? null,
            createdAt: new Date(),
          };
          mockHistory.push(saved);
          return saved;
        },
        getConsentHistory: async (businessId: string, customerId: string) => {
          return mockHistory.filter(
            (h) => h.businessId === businessId && h.customerId === customerId,
          );
        },
        findConsentingCustomers: async (businessId: string) => {
          return mockCustomers.filter(
            (c) => c.businessId === businessId && c.marketingConsent && !c.deletedAt,
          );
        },
      };

      service = new CustomersService({
        repository: mockRepository as CustomersRepository,
        idGenerator: () => 'uuid_test_123',
        defaultPrivacyPolicyVersion: '2026-11-v1',
        defaultConsentTextVersion: '2026-11-v1',
      });
    });

    it('records consent history and policy versions when a new customer is enrolled with consent', async () => {
      const res = await service.findOrCreateCustomer({
        businessId: 'biz_test_1',
        name: 'Sara Omar',
        phone: '01123456789',
        marketingConsent: true,
        consentSource: 'public_join',
        privacyPolicyVersion: '2026-11-v2',
        consentTextVersion: '2026-11-v2',
      });

      expect(res.isNew).toBe(true);
      expect(res.customer.marketingConsent).toBe(true);
      expect(res.customer.consentSource).toBe('public_join');
      expect(res.customer.privacyPolicyVersion).toBe('2026-11-v2');
      expect(res.customer.consentTextVersion).toBe('2026-11-v2');
      expect(res.customer.consentAt).toBeDefined();

      const history = await service.getConsentHistory('biz_test_1', res.customer.id);
      expect(history).toHaveLength(1);
      expect(history[0].consent).toBe(true);
      expect(history[0].source).toBe('public_join');
      expect(history[0].privacyPolicyVersion).toBe('2026-11-v2');
      expect(history[0].consentTextVersion).toBe('2026-11-v2');
    });

    it('records default policy versions on join when omitted and appends history when existing customer accepts a newer version', async () => {
      const firstJoin = await service.findOrCreateCustomer({
        businessId: 'biz_test_1',
        name: 'Mona Ali',
        phone: '01234567890',
        marketingConsent: true,
      });

      expect(firstJoin.customer.privacyPolicyVersion).toBe('2026-11-v1');
      expect(firstJoin.customer.consentTextVersion).toBe('2026-11-v1');

      const rejoinNewPolicy = await service.findOrCreateCustomer({
        businessId: 'biz_test_1',
        name: 'Mona Ali',
        phone: '01234567890',
        marketingConsent: true,
        privacyPolicyVersion: '2026-12-v2',
        consentTextVersion: '2026-12-v2',
      });

      expect(rejoinNewPolicy.isNew).toBe(false);
      expect(rejoinNewPolicy.customer.privacyPolicyVersion).toBe('2026-12-v2');
      expect(rejoinNewPolicy.customer.consentTextVersion).toBe('2026-12-v2');

      const history = await service.getConsentHistory('biz_test_1', firstJoin.customer.id);
      expect(history).toHaveLength(2);
      expect(history[0].privacyPolicyVersion).toBe('2026-11-v1');
      expect(history[1].privacyPolicyVersion).toBe('2026-12-v2');
      expect(history[1].consentTextVersion).toBe('2026-12-v2');
    });

    it('updates consent, records policy versions, and adds history record when customer opts in', async () => {
      const updated = await service.updateConsent('biz_test_1', 'cst_1', {
        marketingConsent: true,
        source: 'card_page',
        privacyPolicyVersion: '2026-12-v3',
        consentTextVersion: '2026-12-v3',
        ipAddress: '192.168.1.1',
        userAgent: 'Mozilla/5.0',
      });

      expect(updated.marketingConsent).toBe(true);
      expect(updated.consentSource).toBe('card_page');
      expect(updated.privacyPolicyVersion).toBe('2026-12-v3');
      expect(updated.consentTextVersion).toBe('2026-12-v3');
      expect(updated.consentAt).toBeInstanceOf(Date);

      const history = await service.getConsentHistory('biz_test_1', 'cst_1');
      expect(history).toHaveLength(1);
      expect(history[0].consent).toBe(true);
      expect(history[0].source).toBe('card_page');
      expect(history[0].privacyPolicyVersion).toBe('2026-12-v3');
      expect(history[0].consentTextVersion).toBe('2026-12-v3');
      expect(history[0].ipAddress).toBe('192.168.1.1');
    });

    it('backfills legacy null policy versions on rejoin without setting consentAt when marketingConsent stays false', async () => {
      const legacyCustomer = await service.findOrCreateCustomer({
        businessId: 'biz_test_1',
        name: 'Ahmed Zaki',
        phone: '+201012345678',
        marketingConsent: false,
      });

      expect(legacyCustomer.isNew).toBe(false);
      expect(legacyCustomer.customer.marketingConsent).toBe(false);
      expect(legacyCustomer.customer.consentAt).toBeNull();
      expect(legacyCustomer.customer.privacyPolicyVersion).toBe('2026-11-v1');
      expect(legacyCustomer.customer.consentTextVersion).toBe('2026-11-v1');

      const history = await service.getConsentHistory('biz_test_1', 'cst_1');
      expect(history).toHaveLength(1);
      expect(history[0].consent).toBe(false);
      expect(history[0].privacyPolicyVersion).toBe('2026-11-v1');
    });

    it('updates policy version when server default version bumps and existing customer rejoins omitting versions', async () => {
      await service.findOrCreateCustomer({
        businessId: 'biz_test_1',
        name: 'Huda Karim',
        phone: '01555555555',
        marketingConsent: true,
      });

      const bumpedService = new CustomersService({
        repository: mockRepository as CustomersRepository,
        idGenerator: () => 'uuid_test_bumped',
        defaultPrivacyPolicyVersion: '2027-01-v1',
        defaultConsentTextVersion: '2027-01-v1',
      });

      const rejoined = await bumpedService.findOrCreateCustomer({
        businessId: 'biz_test_1',
        name: 'Huda Karim',
        phone: '01555555555',
        marketingConsent: true,
      });

      expect(rejoined.customer.privacyPolicyVersion).toBe('2027-01-v1');
      expect(rejoined.customer.consentTextVersion).toBe('2027-01-v1');
    });

    it('falls back to default policy versions on updateConsent when omitted and rejects soft-deleted customers', async () => {
      const updated = await service.updateConsent('biz_test_1', 'cst_1', {
        marketingConsent: true,
      });

      expect(updated.privacyPolicyVersion).toBe('2026-11-v1');
      expect(updated.consentTextVersion).toBe('2026-11-v1');

      mockCustomers[0] = { ...mockCustomers[0], deletedAt: new Date() };
      await expect(
        service.updateConsent('biz_test_1', 'cst_1', { marketingConsent: false }),
      ).rejects.toThrow(NotFoundError);
    });

    it('updates consent and adds history record when customer opts out', async () => {
      // First opt in
      await service.updateConsent('biz_test_1', 'cst_1', {
        marketingConsent: true,
        source: 'card_page',
      });

      // Then opt out
      const optedOut = await service.updateConsent('biz_test_1', 'cst_1', {
        marketingConsent: false,
        source: 'opt_out_link',
      });

      expect(optedOut.marketingConsent).toBe(false);
      expect(optedOut.consentSource).toBe('opt_out_link');

      const history = await service.getConsentHistory('biz_test_1', 'cst_1');
      expect(history).toHaveLength(2);
      expect(history[0].consent).toBe(true);
      expect(history[1].consent).toBe(false);
      expect(history[1].source).toBe('opt_out_link');
    });

    it('throws NotFoundError when updating consent for non-existent customer', async () => {
      await expect(
        service.updateConsent('biz_test_1', 'non_existent_cst', {
          marketingConsent: true,
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it('returns only eligible consenting customers via getConsentingCustomers', async () => {
      // Currently cst_1 has marketingConsent = false
      let consenting = await service.getConsentingCustomers('biz_test_1');
      expect(consenting).toHaveLength(0);

      // Opt in cst_1
      await service.updateConsent('biz_test_1', 'cst_1', {
        marketingConsent: true,
      });

      consenting = await service.getConsentingCustomers('biz_test_1');
      expect(consenting).toHaveLength(1);
      expect(consenting[0].id).toBe('cst_1');
    });
  });
});
