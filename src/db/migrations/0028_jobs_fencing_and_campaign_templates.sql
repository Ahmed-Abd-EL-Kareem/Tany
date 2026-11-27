ALTER TABLE "background_jobs" ADD COLUMN IF NOT EXISTS "claim_token" text;
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "template_name" text;
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "template_language" text;
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "template_components" jsonb;
