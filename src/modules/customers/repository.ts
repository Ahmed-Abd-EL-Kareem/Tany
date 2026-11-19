import { eq, and } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { Customer, NewCustomer } from '@/db/schema/customers.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface CustomersRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class CustomersRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: CustomersRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async findByBusinessAndPhone(businessId: string, phone: string): Promise<Customer | null> {
    const [customer] = await this.db
      .select()
      .from(schema.customers)
      .where(and(eq(schema.customers.businessId, businessId), eq(schema.customers.phone, phone)))
      .limit(1);

    return customer ?? null;
  }

  async findById(businessId: string, id: string): Promise<Customer | null> {
    const [customer] = await this.db
      .select()
      .from(schema.customers)
      .where(and(eq(schema.customers.businessId, businessId), eq(schema.customers.id, id)))
      .limit(1);

    return customer ?? null;
  }

  async create(data: NewCustomer): Promise<Customer> {
    const [created] = await this.db.insert(schema.customers).values(data).returning();
    return created;
  }

  async update(
    businessId: string,
    id: string,
    data: Partial<Pick<Customer, 'name' | 'marketingConsent' | 'consentAt' | 'deletedAt'>>,
  ): Promise<Customer | null> {
    const [updated] = await this.db
      .update(schema.customers)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.customers.businessId, businessId), eq(schema.customers.id, id)))
      .returning();

    return updated ?? null;
  }
}

export const customersRepository = new CustomersRepository();
