import { pgTable, text, timestamp, jsonb, index } from 'drizzle-orm/pg-core';
import { businesses } from './business.js';
import { user } from './auth.js';

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
    businessId: text('business_id').references(() => businesses.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    target: text('target').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('audit_logs_business_id_idx').on(table.businessId),
    index('audit_logs_actor_id_idx').on(table.actorId),
    index('audit_logs_created_at_idx').on(table.createdAt),
  ],
);

export type AuditLog = typeof auditLogs.$inferSelect;
export type NewAuditLog = typeof auditLogs.$inferInsert;
