import { pgTable, text, integer, timestamp, jsonb, index } from 'drizzle-orm/pg-core';

export type BackgroundJobStatus = 'pending' | 'processing' | 'completed' | 'failed';

export const backgroundJobs = pgTable(
  'background_jobs',
  {
    id: text('id').primaryKey(),
    type: text('type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().default({}).notNull(),
    status: text('status').$type<BackgroundJobStatus>().default('pending').notNull(),
    attempts: integer('attempts').default(0).notNull(),
    maxAttempts: integer('max_attempts').default(3).notNull(),
    runAt: timestamp('run_at', { withTimezone: true }).defaultNow().notNull(),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    claimToken: text('claim_token'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('background_jobs_status_run_at_idx').on(table.status, table.runAt),
    index('background_jobs_status_lease_idx').on(table.status, table.leaseExpiresAt),
    index('background_jobs_type_idx').on(table.type),
  ],
);

export type BackgroundJob = typeof backgroundJobs.$inferSelect;
export type NewBackgroundJob = typeof backgroundJobs.$inferInsert;
