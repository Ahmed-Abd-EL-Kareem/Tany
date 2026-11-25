import { eq, and, asc, desc, lte, inArray, notInArray, type SQL } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { AuditLog, NewAuditLog } from '@/db/schema/audit.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface AuditRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class AuditRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: AuditRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async insert(entry: NewAuditLog): Promise<AuditLog> {
    const [saved] = await this.db.insert(schema.auditLogs).values(entry).returning();
    return saved;
  }

  async listByBusinessId(
    businessId: string,
    options: { limit?: number; offset?: number } = {},
  ): Promise<AuditLog[]> {
    const limit = options.limit ?? 50;
    const offset = options.offset ?? 0;

    return this.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.businessId, businessId))
      .orderBy(desc(schema.auditLogs.createdAt))
      .limit(limit)
      .offset(offset);
  }

  async purgeOlderThan(
    businessId: string,
    cutoffDate: Date,
    options: { excludeTargets?: string[]; limit?: number } = {},
  ): Promise<number> {
    const conditions: SQL[] = [
      eq(schema.auditLogs.businessId, businessId),
      lte(schema.auditLogs.createdAt, cutoffDate),
    ];

    if (options.excludeTargets && options.excludeTargets.length > 0) {
      conditions.push(notInArray(schema.auditLogs.target, options.excludeTargets));
    }

    const idsToDelete = await this.db
      .select({ id: schema.auditLogs.id })
      .from(schema.auditLogs)
      .where(and(...conditions))
      .orderBy(asc(schema.auditLogs.createdAt))
      .limit(options.limit ?? 100);

    if (idsToDelete.length === 0) {
      return 0;
    }

    const deleted = await this.db
      .delete(schema.auditLogs)
      .where(
        and(
          eq(schema.auditLogs.businessId, businessId),
          inArray(
            schema.auditLogs.id,
            idsToDelete.map((r) => r.id),
          ),
        ),
      )
      .returning({ id: schema.auditLogs.id });

    return deleted.length;
  }
}

export const auditRepository = new AuditRepository();
