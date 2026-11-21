CREATE TABLE "wallet_classes" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"program_id" text NOT NULL,
	"class_id" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wallet_classes" ADD CONSTRAINT "wallet_classes_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_classes" ADD CONSTRAINT "wallet_classes_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wallet_classes_business_id_idx" ON "wallet_classes" USING btree ("business_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_classes_program_id_unique" ON "wallet_classes" USING btree ("program_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_classes_class_id_unique" ON "wallet_classes" USING btree ("class_id");