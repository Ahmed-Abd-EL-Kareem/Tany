import { pgTable, text, timestamp, boolean, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { businesses } from './business.js';

export const customers = pgTable(
  'customers',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    notes: text('notes'),
    marketingConsent: boolean('marketing_consent').default(false).notNull(),
    consentAt: timestamp('consent_at', { withTimezone: true }),
    consentSource: text('consent_source').default('public_join'),
    privacyPolicyVersion: text('privacy_policy_version'),
    consentTextVersion: text('consent_text_version'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('customers_business_id_idx').on(table.businessId),
    uniqueIndex('customers_business_phone_unique').on(table.businessId, table.phone),
  ],
);

export type Customer = typeof customers.$inferSelect;
export type NewCustomer = typeof customers.$inferInsert;

export const consentHistory = pgTable(
  'consent_history',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    consent: boolean('consent').notNull(),
    source: text('source').notNull(),
    privacyPolicyVersion: text('privacy_policy_version'),
    consentTextVersion: text('consent_text_version'),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('consent_history_business_idx').on(table.businessId),
    index('consent_history_customer_idx').on(table.customerId),
  ],
);

export type ConsentHistoryEntry = typeof consentHistory.$inferSelect;
export type NewConsentHistoryEntry = typeof consentHistory.$inferInsert;
