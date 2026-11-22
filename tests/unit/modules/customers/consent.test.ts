import { describe, it, expect, beforeEach } from 'vitest';
import {
  CustomersService,
  isCustomerEligibleForMarketing,
} from '@/modules/customers/index.js';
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
          deletedAt: null,
          createdAt: new Date('2026-11-20T10:00:00Z'),
          updatedAt: new Date('2026-11-20T10:00:00Z'),
        },
      ];
      mockHistory = [];

      const mockRepository: Partial<CustomersRepository> = {
        findById: async (businessId: string, id: string) => {
          return mockCustomers.find((c) => c.businessId === businessId && c.id === id) ?? null;
        },
        findByBusinessAndPhone: async (businessId: string, phone: string) => {
          return mockCustomers.find((c) => c.businessId === businessId && c.phone === phone) ?? null;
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
      });
    });

    it('records consent history when a new customer is enrolled with consent', async () => {
      const res = await service.findOrCreateCustomer({
        businessId: 'biz_test_1',
        name: 'Sara Omar',
        phone: '01123456789',
        marketingConsent: true,
        consentSource: 'public_join',
      });

      expect(res.isNew).toBe(true);
      expect(res.customer.marketingConsent).toBe(true);
      expect(res.customer.consentSource).toBe('public_join');
      expect(res.customer.consentAt).toBeDefined();

      const history = await service.getConsentHistory('biz_test_1', res.customer.id);
      expect(history).toHaveLength(1);
      expect(history[0].consent).toBe(true);
      expect(history[0].source).toBe('public_join');
    });

    it('updates consent and adds history record when customer opts in', async () => {
      const updated = await service.updateConsent('biz_test_1', 'cst_1', {
        marketingConsent: true,
        source: 'card_page',
        ipAddress: '192.168.1.1',
        userAgent: 'Mozilla/5.0',
      });

      expect(updated.marketingConsent).toBe(true);
      expect(updated.consentSource).toBe('card_page');
      expect(updated.consentAt).toBeInstanceOf(Date);

      const history = await service.getConsentHistory('biz_test_1', 'cst_1');
      expect(history).toHaveLength(1);
      expect(history[0].consent).toBe(true);
      expect(history[0].source).toBe('card_page');
      expect(history[0].ipAddress).toBe('192.168.1.1');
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
