import { eq, and, desc, count, isNull, inArray, type SQL } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type {
  PrivacyRequest,
  NewPrivacyRequest,
  PrivacyRequestStatus,
  PrivacyRequestType,
  RetentionPolicy,
  NewRetentionPolicy,
  LegalHold,
  NewLegalHold,
} from '@/db/schema/compliance.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export type ComplianceDbExecutor = Pick<
  PostgresJsDatabase<typeof schema>,
  'select' | 'insert' | 'update' | 'delete'
>;

export interface ListPrivacyRequestsFilter {
  status?: PrivacyRequestStatus;
  type?: PrivacyRequestType;
  page: number;
  limit: number;
}

export interface ComplianceRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class ComplianceRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: ComplianceRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async runInTransaction<T>(fn: (tx: ComplianceDbExecutor) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => fn(tx));
  }

  async findById(businessId: string, id: string): Promise<PrivacyRequest | null> {
    const [row] = await this.db
      .select()
      .from(schema.privacyRequests)
      .where(
        and(eq(schema.privacyRequests.businessId, businessId), eq(schema.privacyRequests.id, id)),
      )
      .limit(1);

    return row ?? null;
  }

  async findPendingByCustomerAndType(
    businessId: string,
    customerId: string,
    type: PrivacyRequestType,
  ): Promise<PrivacyRequest | null> {
    const [row] = await this.db
      .select()
      .from(schema.privacyRequests)
      .where(
        and(
          eq(schema.privacyRequests.businessId, businessId),
          eq(schema.privacyRequests.customerId, customerId),
          eq(schema.privacyRequests.type, type),
          inArray(schema.privacyRequests.status, ['pending', 'processing']),
        ),
      )
      .limit(1);

    return row ?? null;
  }

  async list(
    businessId: string,
    filter: ListPrivacyRequestsFilter,
  ): Promise<{ items: PrivacyRequest[]; total: number }> {
    const conditions: SQL[] = [eq(schema.privacyRequests.businessId, businessId)];

    if (filter.status) {
      conditions.push(eq(schema.privacyRequests.status, filter.status));
    }
    if (filter.type) {
      conditions.push(eq(schema.privacyRequests.type, filter.type));
    }

    const whereClause = and(...conditions);
    const offset = (Math.max(1, filter.page) - 1) * filter.limit;

    const [items, totalResult] = await Promise.all([
      this.db
        .select()
        .from(schema.privacyRequests)
        .where(whereClause)
        .orderBy(desc(schema.privacyRequests.createdAt))
        .limit(filter.limit)
        .offset(offset),
      this.db.select({ value: count() }).from(schema.privacyRequests).where(whereClause),
    ]);

    const total = totalResult[0]?.value ?? 0;
    return { items, total };
  }

  async listByCustomer(businessId: string, customerId: string): Promise<PrivacyRequest[]> {
    return this.db
      .select()
      .from(schema.privacyRequests)
      .where(
        and(
          eq(schema.privacyRequests.businessId, businessId),
          eq(schema.privacyRequests.customerId, customerId),
        ),
      )
      .orderBy(desc(schema.privacyRequests.createdAt));
  }

  async create(
    data: NewPrivacyRequest,
    txExecutor?: ComplianceDbExecutor,
  ): Promise<PrivacyRequest> {
    const executor = txExecutor ?? this.db;
    const [created] = await executor.insert(schema.privacyRequests).values(data).returning();
    return created;
  }

  async updateStatus(
    businessId: string,
    id: string,
    data: Partial<
      Pick<PrivacyRequest, 'status' | 'handledBy' | 'reason' | 'completedAt' | 'ipAddress'>
    >,
    expectedCurrentStatuses?: PrivacyRequestStatus[],
    txExecutor?: ComplianceDbExecutor,
  ): Promise<PrivacyRequest | null> {
    const executor = txExecutor ?? this.db;
    const conditions: SQL[] = [
      eq(schema.privacyRequests.businessId, businessId),
      eq(schema.privacyRequests.id, id),
    ];

    if (expectedCurrentStatuses && expectedCurrentStatuses.length > 0) {
      conditions.push(inArray(schema.privacyRequests.status, expectedCurrentStatuses));
    }

    const [updated] = await executor
      .update(schema.privacyRequests)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(and(...conditions))
      .returning();

    return updated ?? null;
  }

  async scrubIpAddressesForCustomer(
    businessId: string,
    customerId: string,
    txExecutor?: ComplianceDbExecutor,
  ): Promise<void> {
    const executor = txExecutor ?? this.db;
    await executor
      .update(schema.privacyRequests)
      .set({
        ipAddress: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.privacyRequests.businessId, businessId),
          eq(schema.privacyRequests.customerId, customerId),
        ),
      );
  }

  async listCustomerIdsWithPendingExport(businessId: string): Promise<string[]> {
    const rows = await this.db
      .select({ customerId: schema.privacyRequests.customerId })
      .from(schema.privacyRequests)
      .where(
        and(
          eq(schema.privacyRequests.businessId, businessId),
          eq(schema.privacyRequests.type, 'export'),
          inArray(schema.privacyRequests.status, ['pending', 'processing']),
        ),
      );

    return Array.from(new Set(rows.map((r) => r.customerId)));
  }

  async getRetentionPolicy(businessId: string): Promise<RetentionPolicy | null> {
    const [policy] = await this.db
      .select()
      .from(schema.retentionPolicies)
      .where(eq(schema.retentionPolicies.businessId, businessId))
      .limit(1);

    return policy ?? null;
  }

  async upsertRetentionPolicy(data: NewRetentionPolicy): Promise<RetentionPolicy> {
    const now = new Date();
    const [policy] = await this.db
      .insert(schema.retentionPolicies)
      .values(data)
      .onConflictDoUpdate({
        target: schema.retentionPolicies.businessId,
        set: {
          inactiveCustomerDays: data.inactiveCustomerDays,
          auditLogDays: data.auditLogDays,
          messageLogDays: data.messageLogDays,
          updatedBy: data.updatedBy ?? null,
          updatedAt: now,
        },
      })
      .returning();

    return policy;
  }

  async listActiveLegalHolds(businessId: string): Promise<LegalHold[]> {
    return this.db
      .select()
      .from(schema.legalHolds)
      .where(
        and(eq(schema.legalHolds.businessId, businessId), isNull(schema.legalHolds.releasedAt)),
      )
      .orderBy(desc(schema.legalHolds.createdAt));
  }

  async createLegalHold(data: NewLegalHold): Promise<LegalHold> {
    const [created] = await this.db.insert(schema.legalHolds).values(data).returning();
    return created;
  }

  async releaseLegalHold(businessId: string, id: string): Promise<LegalHold | null> {
    const [updated] = await this.db
      .update(schema.legalHolds)
      .set({
        releasedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.legalHolds.businessId, businessId),
          eq(schema.legalHolds.id, id),
          isNull(schema.legalHolds.releasedAt),
        ),
      )
      .returning();

    return updated ?? null;
  }
}

export const complianceRepository = new ComplianceRepository();
