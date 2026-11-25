import { eq, and, or, ilike, desc, count, isNull, notInArray, type SQL } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type {
  Customer,
  NewCustomer,
  ConsentHistoryEntry,
  NewConsentHistoryEntry,
} from '@/db/schema/customers.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export type CustomersDbExecutor = Pick<
  PostgresJsDatabase<typeof schema>,
  'select' | 'insert' | 'update' | 'delete'
>;

export interface ListCustomersFilter {
  search?: string;
  page: number;
  limit: number;
}

export interface CustomersRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class CustomersRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: CustomersRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async runInTransaction<T>(fn: (tx: CustomersDbExecutor) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => fn(tx));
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

  async list(
    businessId: string,
    filter: ListCustomersFilter,
  ): Promise<{ items: Customer[]; total: number }> {
    const conditions: SQL[] = [
      eq(schema.customers.businessId, businessId),
      isNull(schema.customers.deletedAt),
    ];

    if (filter.search && filter.search.trim().length > 0) {
      const term = `%${filter.search.trim()}%`;
      conditions.push(or(ilike(schema.customers.name, term), ilike(schema.customers.phone, term))!);
    }

    const whereClause = and(...conditions);
    const offset = (filter.page - 1) * filter.limit;

    const [items, totalResult] = await Promise.all([
      this.db
        .select()
        .from(schema.customers)
        .where(whereClause)
        .orderBy(desc(schema.customers.createdAt))
        .limit(filter.limit)
        .offset(offset),
      this.db.select({ value: count() }).from(schema.customers).where(whereClause),
    ]);

    const total = totalResult[0]?.value ?? 0;
    return { items, total };
  }

  async listAllForExport(businessId: string): Promise<Customer[]> {
    return this.db
      .select()
      .from(schema.customers)
      .where(and(eq(schema.customers.businessId, businessId), isNull(schema.customers.deletedAt)))
      .orderBy(desc(schema.customers.createdAt));
  }

  async create(data: NewCustomer, txExecutor?: CustomersDbExecutor): Promise<Customer> {
    const executor = txExecutor ?? this.db;
    const [created] = await executor.insert(schema.customers).values(data).returning();
    return created;
  }

  async update(
    businessId: string,
    id: string,
    data: Partial<
      Pick<
        Customer,
        | 'name'
        | 'notes'
        | 'marketingConsent'
        | 'consentAt'
        | 'consentSource'
        | 'privacyPolicyVersion'
        | 'consentTextVersion'
        | 'deletedAt'
      >
    >,
    txExecutor?: CustomersDbExecutor,
  ): Promise<Customer | null> {
    const executor = txExecutor ?? this.db;
    const [updated] = await executor
      .update(schema.customers)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.customers.businessId, businessId), eq(schema.customers.id, id)))
      .returning();

    return updated ?? null;
  }

  async anonymize(
    businessId: string,
    id: string,
    anonymizedPhone: string,
    txExecutor?: CustomersDbExecutor,
  ): Promise<Customer | null> {
    const execute = async (executor: CustomersDbExecutor): Promise<Customer | null> => {
      const now = new Date();
      const [anonymized] = await executor
        .update(schema.customers)
        .set({
          name: 'Deleted Customer',
          phone: anonymizedPhone,
          notes: null,
          marketingConsent: false,
          consentAt: null,
          consentSource: null,
          privacyPolicyVersion: null,
          consentTextVersion: null,
          deletedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.customers.businessId, businessId),
            eq(schema.customers.id, id),
            isNull(schema.customers.deletedAt),
          ),
        )
        .returning();

      if (!anonymized) {
        return null;
      }

      // Scrub request metadata PII from consent history while retaining compliance timestamps
      await executor
        .update(schema.consentHistory)
        .set({
          ipAddress: null,
          userAgent: null,
        })
        .where(
          and(
            eq(schema.consentHistory.businessId, businessId),
            eq(schema.consentHistory.customerId, id),
          ),
        );

      return anonymized;
    };

    if (txExecutor) {
      return execute(txExecutor);
    }

    return this.db.transaction(async (tx) => execute(tx));
  }

  async recordConsentHistory(
    entry: NewConsentHistoryEntry,
    txExecutor?: CustomersDbExecutor,
  ): Promise<ConsentHistoryEntry> {
    const executor = txExecutor ?? this.db;
    const [created] = await executor.insert(schema.consentHistory).values(entry).returning();
    return created;
  }

  async getConsentHistory(businessId: string, customerId: string): Promise<ConsentHistoryEntry[]> {
    return this.db
      .select()
      .from(schema.consentHistory)
      .where(
        and(
          eq(schema.consentHistory.businessId, businessId),
          eq(schema.consentHistory.customerId, customerId),
        ),
      )
      .orderBy(desc(schema.consentHistory.createdAt));
  }

  async findConsentingCustomers(
    businessId: string,
    options: { limit?: number; offset?: number } = {},
  ): Promise<Customer[]> {
    let query = this.db
      .select()
      .from(schema.customers)
      .where(
        and(
          eq(schema.customers.businessId, businessId),
          eq(schema.customers.marketingConsent, true),
          isNull(schema.customers.deletedAt),
        ),
      )
      .orderBy(desc(schema.customers.createdAt));

    if (options.limit !== undefined) {
      query = query.limit(options.limit) as typeof query;
    }
    if (options.offset !== undefined) {
      query = query.offset(options.offset) as typeof query;
    }

    return query;
  }

  async listActiveCreatedDates(
    businessId: string,
    excludeCustomerIds: string[] = [],
  ): Promise<Array<{ id: string; createdAt: Date }>> {
    const conditions: SQL[] = [
      eq(schema.customers.businessId, businessId),
      isNull(schema.customers.deletedAt),
    ];

    if (excludeCustomerIds.length > 0) {
      conditions.push(notInArray(schema.customers.id, excludeCustomerIds));
    }

    return this.db
      .select({
        id: schema.customers.id,
        createdAt: schema.customers.createdAt,
      })
      .from(schema.customers)
      .where(and(...conditions));
  }
}

export const customersRepository = new CustomersRepository();
