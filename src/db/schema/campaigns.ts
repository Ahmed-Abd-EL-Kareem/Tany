import { pgTable, text, integer, timestamp, jsonb, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { businesses } from './business.js';
import { customers } from './customers.js';
import { user } from './auth.js';

export type CampaignStatus = 'draft' | 'scheduled' | 'sending' | 'completed' | 'cancelled';
export type CampaignChannel = 'whatsapp' | 'wallet';
export type CampaignSegmentType = 'all' | 'inactive_days' | 'near_reward';
export type CampaignSendStatus =
  'pending' | 'sending' | 'sent' | 'failed' | 'awaiting_manual_action';

export interface CampaignSegmentConfig {
  inactiveDays?: number;
  stampsAway?: number;
  programId?: string;
}

export const campaigns = pgTable(
  'campaigns',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    message: text('message').notNull(),
    channel: text('channel').$type<CampaignChannel>().default('whatsapp').notNull(),
    templateName: text('template_name'),
    templateLanguage: text('template_language'),
    templateComponents: jsonb('template_components').$type<Record<string, unknown>[]>(),
    segmentType: text('segment_type').$type<CampaignSegmentType>().default('all').notNull(),
    segmentConfig: jsonb('segment_config').$type<CampaignSegmentConfig>().default({}).notNull(),
    status: text('status').$type<CampaignStatus>().default('draft').notNull(),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    totalRecipients: integer('total_recipients').default(0).notNull(),
    successfulSends: integer('successful_sends').default(0).notNull(),
    failedSends: integer('failed_sends').default(0).notNull(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('campaigns_business_id_idx').on(table.businessId),
    index('campaigns_business_status_idx').on(table.businessId, table.status),
    index('campaigns_scheduled_at_idx').on(table.status, table.scheduledAt),
  ],
);

export type Campaign = typeof campaigns.$inferSelect;
export type NewCampaign = typeof campaigns.$inferInsert;

export const campaignSends = pgTable(
  'campaign_sends',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    phone: text('phone').notNull(),
    channel: text('channel').$type<CampaignChannel>().notNull(),
    status: text('status').$type<CampaignSendStatus>().default('pending').notNull(),
    externalId: text('external_id'),
    errorMessage: text('error_message'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    claimToken: text('claim_token'),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    attemptCount: integer('attempt_count').default(0).notNull(),
    maxAttempts: integer('max_attempts').default(3).notNull(),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('campaign_sends_business_id_idx').on(table.businessId),
    index('campaign_sends_campaign_id_idx').on(table.campaignId),
    index('campaign_sends_customer_id_idx').on(table.customerId),
    index('campaign_sends_status_lease_idx').on(table.status, table.leaseExpiresAt),
    uniqueIndex('campaign_sends_campaign_customer_unique').on(table.campaignId, table.customerId),
  ],
);

export type CampaignSend = typeof campaignSends.$inferSelect;
export type NewCampaignSend = typeof campaignSends.$inferInsert;
