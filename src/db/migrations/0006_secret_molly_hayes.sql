ALTER TABLE "branches" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "phone" text;--> statement-breakpoint
CREATE UNIQUE INDEX "branches_business_slug_unique" ON "branches" USING btree ("business_id","slug");