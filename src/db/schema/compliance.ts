import { pgTable, text, timestamp, index } from 'drizzle-orm/pg-core';
import { businesses } from './business.js';
import { customers } from './customers.js';
import { user } from './auth.js';

export type PrivacyRequestType = 'export' | 'delete';
export type PrivacyRequestStatus = 'pending' | 'processing' | 'completed' | 'rejected';
export type PrivacyRequestSource = 'public_card' | 'owner';

export const privacyRequests = pgTable(
  'privacy_requests',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    cardPublicId: text('card_public_id'),
    type: text('type').$type<PrivacyRequestType>().notNull(),
    status: text('status').$type<PrivacyRequestStatus>().default('pending').notNull(),
    source: text('source').$type<PrivacyRequestSource>().default('public_card').notNull(),
    reason: text('reason'),
    requestedBy: text('requested_by').references(() => user.id, { onDelete: 'set null' }),
    handledBy: text('handled_by').references(() => user.id, { onDelete: 'set null' }),
    ipAddress: text('ip_address'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('privacy_requests_business_id_idx').on(table.businessId),
    index('privacy_requests_business_status_idx').on(table.businessId, table.status),
    index('privacy_requests_customer_id_idx').on(table.customerId),
  ],
);

export type PrivacyRequest = typeof privacyRequests.$inferSelect;
export type NewPrivacyRequest = typeof privacyRequests.$inferInsert;
