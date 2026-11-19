import { eq, desc } from 'drizzle-orm';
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
}

export const auditRepository = new AuditRepository();
