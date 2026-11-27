import { pgTable, text, timestamp, index } from 'drizzle-orm/pg-core';
import { businesses } from './business.js';
import { customers } from './customers.js';

export type MessageLogStatus = 'sent' | 'failed' | 'awaiting_manual_action';

export const messageLogs = pgTable(
  'message_logs',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    campaignId: text('campaign_id'),
    customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    recipient: text('recipient').notNull(),
    channel: text('channel').notNull(),
    provider: text('provider').notNull(),
    status: text('status').$type<MessageLogStatus>().notNull(),
    externalId: text('external_id'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('message_logs_business_created_idx').on(table.businessId, table.createdAt),
    index('message_logs_campaign_idx').on(table.campaignId),
    index('message_logs_business_status_idx').on(table.businessId, table.status),
  ],
);

export type MessageLog = typeof messageLogs.$inferSelect;
export type NewMessageLog = typeof messageLogs.$inferInsert;
