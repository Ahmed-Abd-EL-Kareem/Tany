import {
  eq,
  ne,
  and,
  or,
  gte,
  lte,
  asc,
  isNull,
  inArray,
  notInArray,
  count,
  type SQL,
} from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { MessageLog, NewMessageLog } from '@/db/schema/messaging.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface MessageLogsRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class MessageLogsRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: MessageLogsRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async record(entry: NewMessageLog): Promise<MessageLog> {
    const [created] = await this.db.insert(schema.messageLogs).values(entry).returning();
    return created;
  }

  async updateStatusByExternalId(
    externalId: string,
    status: schema.MessageLogStatus,
  ): Promise<number> {
    // SEC-07: Monotonic status progression — terminal 'failed' state cannot revert to 'sent'
    const updated = await this.db
      .update(schema.messageLogs)
      .set({ status })
      .where(
        and(eq(schema.messageLogs.externalId, externalId), ne(schema.messageLogs.status, 'failed')),
      )
      .returning({ id: schema.messageLogs.id });

    return updated.length;
  }

  async countMonthlySent(businessId: string, now: Date = new Date()): Promise<number> {
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));

    const [res] = await this.db
      .select({ total: count() })
      .from(schema.messageLogs)
      .where(
        and(
          eq(schema.messageLogs.businessId, businessId),
          eq(schema.messageLogs.status, 'sent'),
          gte(schema.messageLogs.createdAt, monthStart),
        ),
      );

    return res ? Number(res.total) : 0;
  }

  async purgeOlderThan(
    businessId: string,
    cutoffDate: Date,
    options: { excludeCustomerIds?: string[]; limit?: number } = {},
  ): Promise<number> {
    const conditions: SQL[] = [
      eq(schema.messageLogs.businessId, businessId),
      lte(schema.messageLogs.createdAt, cutoffDate),
    ];

    if (options.excludeCustomerIds && options.excludeCustomerIds.length > 0) {
      conditions.push(
        or(
          isNull(schema.messageLogs.customerId),
          notInArray(schema.messageLogs.customerId, options.excludeCustomerIds),
        )!,
      );
    }

    const idsToDelete = await this.db
      .select({ id: schema.messageLogs.id })
      .from(schema.messageLogs)
      .where(and(...conditions))
      .orderBy(asc(schema.messageLogs.createdAt))
      .limit(options.limit ?? 100);

    if (idsToDelete.length === 0) {
      return 0;
    }

    const deleted = await this.db
      .delete(schema.messageLogs)
      .where(
        and(
          eq(schema.messageLogs.businessId, businessId),
          inArray(
            schema.messageLogs.id,
            idsToDelete.map((r) => r.id),
          ),
        ),
      )
      .returning({ id: schema.messageLogs.id });

    return deleted.length;
  }
}

export const messageLogsRepository = new MessageLogsRepository();
