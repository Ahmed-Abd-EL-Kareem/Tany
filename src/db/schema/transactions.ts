import { pgTable, text, integer, timestamp, jsonb, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { businesses } from './business.js';
import { branches } from './branches.js';
import { cards } from './cards.js';
import { user } from './auth.js';

export const transactions = pgTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    cardId: text('card_id')
      .notNull()
      .references(() => cards.id, { onDelete: 'cascade' }),
    staffId: text('staff_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // 'stamp' | 'redeem' | 'void'
    qty: integer('qty').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    metadata: jsonb('metadata').default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('transactions_business_id_idx').on(table.businessId),
    index('transactions_card_id_idx').on(table.cardId),
    index('transactions_staff_id_idx').on(table.staffId),
    index('transactions_branch_id_idx').on(table.branchId),
    index('transactions_business_created_idx').on(table.businessId, table.createdAt),
    uniqueIndex('transactions_business_idempotency_unique').on(
      table.businessId,
      table.idempotencyKey,
    ),
  ],
);

export type Transaction = typeof transactions.$inferSelect;
export type NewTransaction = typeof transactions.$inferInsert;
