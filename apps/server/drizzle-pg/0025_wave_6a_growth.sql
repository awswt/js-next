CREATE TABLE IF NOT EXISTS "player_campaign_auto" (
	"player_id" text NOT NULL,
	"stage_id" integer NOT NULL,
	"target_count" integer DEFAULT 0 NOT NULL,
	"completed_count" integer DEFAULT 0 NOT NULL,
	"material_times" integer DEFAULT 0 NOT NULL,
	"started_at" bigint DEFAULT 0 NOT NULL,
	"interval_sec" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'IDLE' NOT NULL,
	"pending_rewards_json" text DEFAULT '[]' NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("player_id", "stage_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_wave6a_campaign_auto_status" ON "player_campaign_auto" ("status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "player_practice_exchange_daily" (
	"player_id" text NOT NULL,
	"date_key" text NOT NULL,
	"exp_times" integer DEFAULT 0 NOT NULL,
	"gold_times" integer DEFAULT 0 NOT NULL,
	"money_times" integer DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("player_id", "date_key")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "player_divinity_mine" (
	"player_id" text NOT NULL,
	"date_key" text NOT NULL,
	"defeated_mask" integer DEFAULT 0 NOT NULL,
	"killall" integer DEFAULT 0 NOT NULL,
	"cooldown_until" bigint DEFAULT 0 NOT NULL,
	"harvest_times" integer DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("player_id", "date_key")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "player_shengjie_lottery_state" (
	"player_id" text PRIMARY KEY NOT NULL,
	"bag_id" integer DEFAULT 0 NOT NULL,
	"free_times" integer DEFAULT 0 NOT NULL,
	"money_times" integer DEFAULT 0 NOT NULL,
	"gold_times" integer DEFAULT 0 NOT NULL,
	"baodi_times" integer DEFAULT 0 NOT NULL,
	"date_key" text DEFAULT '' NOT NULL,
	"updated_at" bigint NOT NULL
);
