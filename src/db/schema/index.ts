import { pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export * from './auth.js';

// Baseline platform system table
export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
