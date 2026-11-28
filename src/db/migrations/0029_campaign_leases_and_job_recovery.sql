ALTER TABLE "campaign_sends" ADD COLUMN IF NOT EXISTS "claim_token" text;
--> statement-breakpoint
ALTER TABLE "campaign_sends" ADD COLUMN IF NOT EXISTS "lease_expires_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "campaign_sends_status_lease_idx" ON "campaign_sends" USING btree ("status","lease_expires_at");
--> statement-breakpoint
UPDATE "background_jobs" SET "lease_expires_at" = now() - interval '1 hour' WHERE "status" = 'processing' AND "lease_expires_at" IS NULL;
