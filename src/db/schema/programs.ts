import { pgTable, text, integer, timestamp, jsonb, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { businesses } from './business.js';

export interface ProgramDesign {
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  icon?: string;
  description?: string;
  carryOver?: boolean;
}

export const programs = pgTable(
  'programs',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    type: text('type').default('stamps').notNull(),
    stampsRequired: integer('stamps_required').notNull(),
    rewardText: text('reward_text').notNull(),
    status: text('status').default('draft').notNull(),
    design: jsonb('design').$type<ProgramDesign>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('programs_business_id_idx').on(table.businessId),
    index('programs_business_status_idx').on(table.businessId, table.status),
    uniqueIndex('programs_slug_unique').on(table.slug),
  ],
);

export type Program = typeof programs.$inferSelect;
export type NewProgram = typeof programs.$inferInsert;
