import { generateUuid } from '@/platform/ids.js';
import { normalizeEgyptianPhone } from '@/platform/phone.js';
import { NotFoundError } from '@/platform/errors.js';
import {
  customersRepository,
  type CustomersRepository,
  type ListCustomersFilter,
} from './repository.js';
import { generateCustomersCsv } from './csv.js';
import type { Customer } from '@/db/schema/customers.js';

export interface FindOrCreateCustomerInput {
  businessId: string;
  name: string;
  phone: string;
  marketingConsent?: boolean;
}

export interface UpdateCustomerInput {
  name?: string;
  notes?: string | null;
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
      notes: null,
      marketingConsent: consentGiven,
      consentAt: consentGiven ? new Date() : null,
    });

    return { customer, isNew: true };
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
    if (!customer) {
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
    if (!existing) {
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

  async exportCustomersCsv(businessId: string): Promise<string> {
    const customers = await this.repository.listAllForExport(businessId);
    return generateCustomersCsv(customers);
  }
}

export const customersService = new CustomersService();
