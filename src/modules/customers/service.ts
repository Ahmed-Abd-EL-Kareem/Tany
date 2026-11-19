import { generateUuid } from '@/platform/ids.js';
import { normalizeEgyptianPhone } from '@/platform/phone.js';
import { customersRepository, type CustomersRepository } from './repository.js';
import type { Customer } from '@/db/schema/customers.js';

export interface FindOrCreateCustomerInput {
  businessId: string;
  name: string;
  phone: string;
  marketingConsent?: boolean;
}

export interface CustomersServiceDependencies {
  repository?: CustomersRepository;
  idGenerator?: () => string;
}

export class CustomersService {
  private repository: CustomersRepository;
  private idGenerator: () => string;

  constructor(deps: CustomersServiceDependencies = {}) {
    this.repository = deps.repository ?? customersRepository;
    this.idGenerator = deps.idGenerator ?? generateUuid;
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

    if (existing) {
      // If customer previously didn't consent but now consented, record consent timestamp
      if (input.marketingConsent && !existing.marketingConsent) {
        const updated = await this.repository.update(input.businessId, existing.id, {
          marketingConsent: true,
          consentAt: new Date(),
        });
        return { customer: updated ?? existing, isNew: false };
      }
      return { customer: existing, isNew: false };
    }

    const consentGiven = Boolean(input.marketingConsent);
    const customer = await this.repository.create({
      id: this.idGenerator(),
      businessId: input.businessId,
      name: input.name.trim(),
      phone: normalizedPhone,
      marketingConsent: consentGiven,
      consentAt: consentGiven ? new Date() : null,
    });

    return { customer, isNew: true };
  }

  async getCustomerById(businessId: string, id: string): Promise<Customer | null> {
    return this.repository.findById(businessId, id);
  }
}

export const customersService = new CustomersService();
