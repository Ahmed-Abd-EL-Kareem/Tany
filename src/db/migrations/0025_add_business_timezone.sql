ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "timezone" text DEFAULT 'Africa/Cairo' NOT NULL;
--> statement-breakpoint
INSERT INTO "staff_profiles" ("user_id", "business_id", "role", "branch_ids", "daily_stamp_limit", "is_active", "created_at", "updated_at")
SELECT m."user_id", m."organization_id", m."role", '[]'::jsonb, 100, true, now(), now()
FROM "member" m
LEFT JOIN "staff_profiles" sp ON sp."user_id" = m."user_id" AND sp."business_id" = m."organization_id"
WHERE m."role" IN ('manager', 'employee') AND sp."user_id" IS NULL
ON CONFLICT ("business_id", "user_id") DO NOTHING;
