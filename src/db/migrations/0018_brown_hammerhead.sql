CREATE TABLE "consent_history" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"consent" boolean NOT NULL,
	"source" text NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "consent_source" text DEFAULT 'public_join';--> statement-breakpoint
ALTER TABLE "consent_history" ADD CONSTRAINT "consent_history_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_history" ADD CONSTRAINT "consent_history_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consent_history_business_idx" ON "consent_history" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "consent_history_customer_idx" ON "consent_history" USING btree ("customer_id");