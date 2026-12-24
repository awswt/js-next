ALTER TABLE "users" ADD COLUMN "is_banned" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "banned_until" bigint;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "ban_reason" text;
--> statement-breakpoint
CREATE TABLE "admin_audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" text NOT NULL,
	"actor_name" text NOT NULL,
	"actor_ip" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"summary" text NOT NULL,
	"payload_json" text DEFAULT '{}' NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_admin_audit_created_at" ON "admin_audit_logs" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "idx_admin_audit_action" ON "admin_audit_logs" USING btree ("action","created_at");
--> statement-breakpoint
CREATE INDEX "idx_admin_audit_target" ON "admin_audit_logs" USING btree ("target_type","target_id");
--> statement-breakpoint
CREATE TABLE "system_announcements" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"severity" text DEFAULT 'info' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"starts_at" bigint,
	"expires_at" bigint,
	"created_by" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_announcements_active" ON "system_announcements" USING btree ("enabled","starts_at","expires_at");
--> statement-breakpoint
CREATE TABLE "ops_runtime_configs" (
	"config_key" text PRIMARY KEY NOT NULL,
	"config_json" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" bigint NOT NULL
);
