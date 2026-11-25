ALTER TABLE "consent_history" ADD COLUMN "privacy_policy_version" text;--> statement-breakpoint
ALTER TABLE "consent_history" ADD COLUMN "consent_text_version" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "privacy_policy_version" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "consent_text_version" text;