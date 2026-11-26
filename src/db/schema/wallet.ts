import { pgTable, text, integer, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { businesses } from './business.js';
import { programs } from './programs.js';
import { cards } from './cards.js';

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
  ],
);

export const walletObjects = pgTable(
  'wallet_objects',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    cardId: text('card_id')
      .notNull()
      .references(() => cards.id, { onDelete: 'cascade' }),
    classId: text('class_id').notNull(),
    objectId: text('object_id').notNull(),
    googleSaveUrl: text('google_save_url'),
    state: text('state').default('ACTIVE').notNull(),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('wallet_objects_business_id_idx').on(table.businessId),
    uniqueIndex('wallet_objects_card_id_unique').on(table.cardId),
    uniqueIndex('wallet_objects_object_id_unique').on(table.objectId),
  ],
);

export type WalletClass = typeof walletClasses.$inferSelect;
export type NewWalletClass = typeof walletClasses.$inferInsert;
export type WalletObject = typeof walletObjects.$inferSelect;
export type NewWalletObject = typeof walletObjects.$inferInsert;
