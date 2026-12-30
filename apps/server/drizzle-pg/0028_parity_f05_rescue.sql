ALTER TABLE "p9_wp13_rescue_profiles" ADD COLUMN "refresh_free_used" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "p9_wp13_rescue_profiles" ADD COLUMN "refight_free_used" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "p9_wp13_rescue_profiles" ADD COLUMN "bonus_json" text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
ALTER TABLE "p9_wp13_rescue_profiles" ADD COLUMN "exchange_counts_json" text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "p9_wp13_rescue_purchases" (
	"player_id" text NOT NULL,
	"period_key" text NOT NULL,
	"item_id" integer NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "p9_wp13_rescue_purchases_pk" PRIMARY KEY("player_id", "period_key", "item_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "p9_wp13_rescue_progress" (
	"player_id" text PRIMARY KEY NOT NULL,
	"event_day" integer DEFAULT 1 NOT NULL,
	"last_date_key" text DEFAULT '' NOT NULL,
	"updated_at" bigint NOT NULL
);
