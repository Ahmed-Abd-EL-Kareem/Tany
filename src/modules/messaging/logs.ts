import { eq, and, gte, count } from 'drizzle-orm';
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
}

export const messageLogsRepository = new MessageLogsRepository();
