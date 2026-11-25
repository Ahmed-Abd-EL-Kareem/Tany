CREATE TABLE "message_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"campaign_id" text,
	"customer_id" text,
	"recipient" text NOT NULL,
	"channel" text NOT NULL,
	"provider" text NOT NULL,
	"status" text NOT NULL,
	"external_id" text,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "message_logs" ADD CONSTRAINT "message_logs_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_logs" ADD CONSTRAINT "message_logs_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_logs_business_created_idx" ON "message_logs" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE INDEX "message_logs_campaign_idx" ON "message_logs" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "message_logs_business_status_idx" ON "message_logs" USING btree ("business_id","status");