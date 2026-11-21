CREATE TABLE "wallet_objects" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"card_id" text NOT NULL,
	"class_id" text NOT NULL,
	"object_id" text NOT NULL,
	"google_save_url" text,
	"state" text DEFAULT 'ACTIVE' NOT NULL,
	"last_synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wallet_objects" ADD CONSTRAINT "wallet_objects_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_objects" ADD CONSTRAINT "wallet_objects_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wallet_objects_business_id_idx" ON "wallet_objects" USING btree ("business_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_objects_card_id_unique" ON "wallet_objects" USING btree ("card_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_objects_object_id_unique" ON "wallet_objects" USING btree ("object_id");