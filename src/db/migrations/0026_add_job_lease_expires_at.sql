ALTER TABLE "background_jobs" ADD COLUMN IF NOT EXISTS "lease_expires_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "background_jobs_status_lease_idx" ON "background_jobs" USING btree ("status","lease_expires_at");
