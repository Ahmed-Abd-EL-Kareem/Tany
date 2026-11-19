CREATE TABLE "business_brand" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"primary_color" text NOT NULL,
	"secondary_color" text,
	"accent_color" text,
	"background_color" text DEFAULT '#FFFFFF' NOT NULL,
	"text_color" text DEFAULT '#09090B' NOT NULL,
	"radius" text DEFAULT 'md' NOT NULL,
	"font_key" text DEFAULT 'cairo' NOT NULL,
	"logo_url" text,
	"logo_dark_url" text,
	"favicon_url" text,
	"theme_tokens" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "business_brand" ADD CONSTRAINT "business_brand_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "business_brand_business_id_unique" ON "business_brand" USING btree ("business_id");