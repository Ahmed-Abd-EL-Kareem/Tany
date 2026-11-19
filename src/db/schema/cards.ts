import { pgTable, text, integer, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { businesses } from './business.js';
import { programs } from './programs.js';
import { customers } from './customers.js';

export const cards = pgTable(
  'cards',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    programId: text('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    publicId: text('public_id').notNull(),
    cardTokenHash: text('card_token_hash').notNull(),
    stamps: integer('stamps').default(0).notNull(),
    rewardsAvailable: integer('rewards_available').default(0).notNull(),
    lastVisitAt: timestamp('last_visit_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('cards_business_id_idx').on(table.businessId),
    index('cards_customer_id_idx').on(table.customerId),
    index('cards_program_id_idx').on(table.programId),
    uniqueIndex('cards_program_customer_unique').on(table.programId, table.customerId),
    uniqueIndex('cards_public_id_unique').on(table.publicId),
    uniqueIndex('cards_card_token_hash_unique').on(table.cardTokenHash),
  ],
);

export type Card = typeof cards.$inferSelect;
export type NewCard = typeof cards.$inferInsert;
