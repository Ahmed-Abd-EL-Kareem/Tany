import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { businesses } from './business.js';

export interface PlanLimits {
  maxBranches: number;
  maxStaff: number;
  maxPrograms: number;
  maxMonthlyMessages?: number;
  features: Record<string, boolean>;
}

export const plans = pgTable(
  'plans',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    priceEgp: integer('price_egp').default(0).notNull(),
    billingPeriod: text('billing_period').default('monthly').notNull(),
    limits: jsonb('limits')
      .$type<PlanLimits>()
      .default({ maxBranches: 1, maxStaff: 2, maxPrograms: 1, features: {} })
      .notNull(),
    isTrial: boolean('is_trial').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('plans_slug_unique').on(table.slug),
    index('plans_is_active_idx').on(table.isActive),
    index('plans_is_trial_idx').on(table.isTrial),
  ],
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    planId: text('plan_id')
      .notNull()
      .references(() => plans.id, { onDelete: 'restrict' }),
    status: text('status').default('trial').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    paymentMethod: text('payment_method'),
    paymentReference: text('payment_reference'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('subscriptions_business_id_unique').on(table.businessId),
    index('subscriptions_status_idx').on(table.status),
    index('subscriptions_expires_at_idx').on(table.expiresAt),
  ],
);

export type Plan = typeof plans.$inferSelect;
export type NewPlan = typeof plans.$inferInsert;
export type Subscription = typeof subscriptions.$inferSelect;
export type NewSubscription = typeof subscriptions.$inferInsert;
