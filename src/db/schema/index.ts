import { pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export * from './auth.js';
export * from './business.js';
export * from './branches.js';
export * from './staff.js';
export * from './brand.js';
export * from './audit.js';
export * from './programs.js';
export * from './customers.js';
export * from './cards.js';
export * from './transactions.js';
export * from './wallet.js';
export * from './subscriptions.js';
export * from './campaigns.js';
export * from './messaging.js';
export * from './compliance.js';
export * from './jobs.js';

// Baseline platform system table
export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
