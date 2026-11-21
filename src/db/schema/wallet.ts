import { pgTable, text, integer, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { businesses } from './business.js';
import { programs } from './programs.js';

export const walletClasses = pgTable(
  'wallet_classes',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    programId: text('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    classId: text('class_id').notNull(),
    version: integer('version').default(1).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('wallet_classes_business_id_idx').on(table.businessId),
    uniqueIndex('wallet_classes_program_id_unique').on(table.programId),
    uniqueIndex('wallet_classes_class_id_unique').on(table.classId),
  ]
);

export type WalletClass = typeof walletClasses.$inferSelect;
export type NewWalletClass = typeof walletClasses.$inferInsert;
