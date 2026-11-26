import crypto from 'node:crypto';
import { config } from '@/config/env.js';
import { generateUuid } from '@/platform/ids.js';
import { normalizeEgyptianPhone } from '@/platform/phone.js';
import { NotFoundError, ConflictError } from '@/platform/errors.js';
import {
  customersRepository,
  type CustomersRepository,
  type CustomersDbExecutor,
  type ListCustomersFilter,
} from './repository.js';
import { generateCustomersCsv } from './csv.js';
import type { Customer, ConsentHistoryEntry } from '@/db/schema/customers.js';

export interface FindOrCreateCustomerInput {
  businessId: string;
  name: string;
  phone: string;
  marketingConsent?: boolean;
  consentSource?: string;
  privacyPolicyVersion?: string;
  consentTextVersion?: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface UpdateCustomerInput {
  name?: string;
  notes?: string | null;
}

export interface UpdateConsentInput {
  marketingConsent: boolean;
  source?: string;
  privacyPolicyVersion?: string;
  consentTextVersion?: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface CustomersServiceDependencies {
  repository?: CustomersRepository;
  idGenerator?: () => string;
  defaultPrivacyPolicyVersion?: string;
  defaultConsentTextVersion?: string;
}

export class CustomersService {
  private repository: CustomersRepository;
  private idGenerator: () => string;
  private defaultPrivacyPolicyVersion: string;
  private defaultConsentTextVersion: string;

  constructor(deps: CustomersServiceDependencies = {}) {
    this.repository = deps.repository ?? customersRepository;
    this.idGenerator = deps.idGenerator ?? generateUuid;
    this.defaultPrivacyPolicyVersion =
      deps.defaultPrivacyPolicyVersion ?? config.PRIVACY_POLICY_VERSION;
    this.defaultConsentTextVersion = deps.defaultConsentTextVersion ?? config.CONSENT_TEXT_VERSION;
  }

  async findOrCreateCustomer(input: FindOrCreateCustomerInput): Promise<{
    customer: Customer;
    isNew: boolean;
  }> {
    const normalizedPhone = normalizeEgyptianPhone(input.phone);
    const existing = await this.repository.findByBusinessAndPhone(
      input.businessId,
      normalizedPhone,
    );

    const privacyPolicyVersion = input.privacyPolicyVersion ?? this.defaultPrivacyPolicyVersion;
    const consentTextVersion = input.consentTextVersion ?? this.defaultConsentTextVersion;

    if (existing) {
      const consentChanged =
        input.marketingConsent !== undefined &&
        input.marketingConsent !== existing.marketingConsent;
      const policyVersionChanged = privacyPolicyVersion !== existing.privacyPolicyVersion;
      const consentVersionChanged = consentTextVersion !== existing.consentTextVersion;

      if (consentChanged || policyVersionChanged || consentVersionChanged) {
        const consentSource = input.consentSource ?? 'public_join';
        const effectiveConsent = input.marketingConsent ?? existing.marketingConsent;
        const now = new Date();
        const nextConsentAt =
          consentChanged || (effectiveConsent && !existing.consentAt) ? now : existing.consentAt;

        const updated = await this.repository.runInTransaction(async (tx) => {
          const saved = await this.repository.update(
            input.businessId,
            existing.id,
            {
              marketingConsent: effectiveConsent,
              consentAt: nextConsentAt,
              consentSource,
              privacyPolicyVersion,
              consentTextVersion,
            },
            tx,
          );

          await this.repository.recordConsentHistory(
            {
              id: `cns_${this.idGenerator()}`,
              businessId: input.businessId,
              customerId: existing.id,
              consent: effectiveConsent,
              source: consentSource,
              privacyPolicyVersion,
              consentTextVersion,
              ipAddress: input.ipAddress ?? null,
              userAgent: input.userAgent ?? null,
            },
            tx,
          );

          return saved;
        });

        return { customer: updated ?? existing, isNew: false };
      }
      return { customer: existing, isNew: false };
    }

    const consentGiven = Boolean(input.marketingConsent);
    const consentSource = input.consentSource ?? 'public_join';
    const now = new Date();

    try {
      const customer = await this.repository.runInTransaction(async (tx) => {
        const created = await this.repository.create(
          {
            id: this.idGenerator(),
            businessId: input.businessId,
            name: input.name.trim(),
            phone: normalizedPhone,
            notes: null,
            marketingConsent: consentGiven,
            consentAt: consentGiven ? now : null,
            consentSource,
            privacyPolicyVersion,
            consentTextVersion,
          },
          tx,
        );

        await this.repository.recordConsentHistory(
          {
            id: `cns_${this.idGenerator()}`,
            businessId: input.businessId,
            customerId: created.id,
            consent: consentGiven,
            source: consentSource,
            privacyPolicyVersion,
            consentTextVersion,
            ipAddress: input.ipAddress ?? null,
            userAgent: input.userAgent ?? null,
          },
          tx,
        );

        return created;
      });

      return { customer, isNew: true };
    } catch (err: unknown) {
      // Concurrency resilience: handle duplicate key error if another request created the customer concurrently
      const isUniqueViolation =
        (typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code: string }).code === '23505') ||
        (typeof err === 'object' &&
          err !== null &&
          'cause' in err &&
          typeof (err as { cause: unknown }).cause === 'object' &&
          (err as { cause: { code?: string } }).cause?.code === '23505');

      if (isUniqueViolation) {
        const fallback = await this.repository.findByBusinessAndPhone(
          input.businessId,
          normalizedPhone,
        );
        if (fallback) {
          return { customer: fallback, isNew: false };
        }
      }
      throw err;
    }
  }

  async getCustomerById(businessId: string, id: string): Promise<Customer | null> {
    return this.repository.findById(businessId, id);
  }

  async getCustomerByPhone(businessId: string, phone: string): Promise<Customer | null> {
    const normalizedPhone = normalizeEgyptianPhone(phone);
    return this.repository.findByBusinessAndPhone(businessId, normalizedPhone);
  }

  async getCustomer(businessId: string, id: string): Promise<Customer> {
    const customer = await this.repository.findById(businessId, id);
    if (!customer || customer.deletedAt) {
      throw new NotFoundError('Customer not found');
    }
    return customer;
  }

  async listCustomers(
    businessId: string,
    filter: ListCustomersFilter,
  ): Promise<{ items: Customer[]; total: number; page: number; limit: number }> {
    const { items, total } = await this.repository.list(businessId, filter);
    return {
      items,
      total,
      page: filter.page,
      limit: filter.limit,
    };
  }

  async updateCustomer(
    businessId: string,
    id: string,
    input: UpdateCustomerInput,
  ): Promise<Customer> {
    const existing = await this.repository.findById(businessId, id);
    if (!existing || existing.deletedAt) {
      throw new NotFoundError('Customer not found');
    }

    const updateData: Partial<Pick<Customer, 'name' | 'notes'>> = {};
    if (input.name !== undefined) {
      updateData.name = input.name.trim();
    }
    if (input.notes !== undefined) {
      updateData.notes = input.notes;
    }

    const updated = await this.repository.update(businessId, id, updateData);
    if (!updated) {
      throw new NotFoundError('Customer not found');
    }

    return updated;
  }

  async updateConsent(
    businessId: string,
    customerId: string,
    input: UpdateConsentInput,
  ): Promise<Customer> {
    const existing = await this.repository.findById(businessId, customerId);
    if (!existing || existing.deletedAt) {
      throw new NotFoundError('Customer not found');
    }

    const consentSource = input.source ?? 'card_page';
    const privacyPolicyVersion = input.privacyPolicyVersion ?? this.defaultPrivacyPolicyVersion;
    const consentTextVersion = input.consentTextVersion ?? this.defaultConsentTextVersion;
    const now = new Date();

    const updated = await this.repository.runInTransaction(async (tx) => {
      const saved = await this.repository.update(
        businessId,
        customerId,
        {
          marketingConsent: input.marketingConsent,
          consentAt: now,
          consentSource,
          privacyPolicyVersion,
          consentTextVersion,
        },
        tx,
      );

      if (!saved) {
        throw new NotFoundError('Customer not found');
      }

      await this.repository.recordConsentHistory(
        {
          id: `cns_${this.idGenerator()}`,
          businessId,
          customerId,
          consent: input.marketingConsent,
          source: consentSource,
          privacyPolicyVersion,
          consentTextVersion,
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
        },
        tx,
      );

      return saved;
    });

    return updated;
  }

  async getConsentHistory(businessId: string, customerId: string): Promise<ConsentHistoryEntry[]> {
    const existing = await this.repository.findById(businessId, customerId);
    if (!existing) {
      throw new NotFoundError('Customer not found');
    }
    return this.repository.getConsentHistory(businessId, customerId);
  }

  async getConsentingCustomers(
    businessId: string,
    options: { limit?: number; offset?: number } = {},
  ): Promise<Customer[]> {
    return this.repository.findConsentingCustomers(businessId, options);
  }

  async listActiveCustomerCreatedDates(
    businessId: string,
    excludeCustomerIds: string[] = [],
  ): Promise<Array<{ id: string; createdAt: Date }>> {
    return this.repository.listActiveCreatedDates(businessId, excludeCustomerIds);
  }

  async exportCustomersCsv(businessId: string): Promise<string> {
    const customers = await this.repository.listAllForExport(businessId);
    return generateCustomersCsv(customers);
  }

  async anonymizeCustomer(
    businessId: string,
    customerId: string,
    txExecutor?: CustomersDbExecutor,
  ): Promise<Customer> {
    const existing = await this.repository.findById(businessId, customerId);
    if (!existing) {
      throw new NotFoundError('Customer not found');
    }
    if (existing.deletedAt) {
      throw new ConflictError('Customer is already deleted');
    }

    // Cryptographically random placeholder ensures phone cannot be reversed via rainbow table
    // and frees the original phone number for the (business_id, phone) unique constraint
    const anonymizedPhone = `anon_${crypto.randomBytes(16).toString('hex')}`;
    const anonymized = await this.repository.anonymize(
      businessId,
      customerId,
      anonymizedPhone,
      txExecutor,
    );
    if (!anonymized) {
      throw new ConflictError('Customer is already deleted');
    }

    return anonymized;
  }
}

export const customersService = new CustomersService();
