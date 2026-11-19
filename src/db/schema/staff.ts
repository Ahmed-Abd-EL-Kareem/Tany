import {
  pgTable,
  text,
  timestamp,
  boolean,
  integer,
  jsonb,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { businesses } from './business.js';
import { user } from './auth.js';

export const staffProfiles = pgTable(
  'staff_profiles',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // 'manager' | 'employee'
    branchIds: jsonb('branch_ids').$type<string[]>().default([]).notNull(),
    dailyStampLimit: integer('daily_stamp_limit').default(100).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('staff_profiles_business_id_idx').on(table.businessId),
    index('staff_profiles_user_id_idx').on(table.userId),
    uniqueIndex('staff_profiles_business_user_unique').on(table.businessId, table.userId),
  ],
);

export type StaffProfile = typeof staffProfiles.$inferSelect;
export type NewStaffProfile = typeof staffProfiles.$inferInsert;
