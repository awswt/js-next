CREATE TABLE IF NOT EXISTS "player_building_monsters" (
	"player_id" text NOT NULL,
	"monster_id" text NOT NULL,
	"type" text DEFAULT '' NOT NULL,
	"hp" integer DEFAULT 0 NOT NULL,
	"max_hp" integer DEFAULT 0 NOT NULL,
	"spawned_at" bigint DEFAULT 0 NOT NULL,
	"cleared_at" bigint DEFAULT 0 NOT NULL,
	"date_key" text DEFAULT '' NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("player_id", "monster_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_wave6c_building_monsters_player" ON "player_building_monsters" ("player_id", "date_key");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "player_friend_monster_assists" (
	"player_id" text NOT NULL,
	"friend_id" text NOT NULL,
	"date_key" text NOT NULL,
	"assists" integer DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("player_id", "friend_id", "date_key")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "guild_boss_state" (
	"guild_id" text NOT NULL,
	"campaign_id" integer NOT NULL,
	"boss_id" integer DEFAULT 0 NOT NULL,
	"hp" bigint DEFAULT 0 NOT NULL,
	"max_hp" bigint DEFAULT 0 NOT NULL,
	"valid_until" bigint DEFAULT 0 NOT NULL,
	"last_refresh_at" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("guild_id", "campaign_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "guild_boss_damage" (
	"guild_id" text NOT NULL,
	"campaign_id" integer NOT NULL,
	"player_id" text NOT NULL,
	"damage" bigint DEFAULT 0 NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	"date_key" text DEFAULT '' NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("guild_id", "campaign_id", "player_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_wave6c_boss_damage_rank" ON "guild_boss_damage" ("guild_id", "campaign_id", "damage");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "guild_boss_records" (
	"id" text PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"campaign_id" integer NOT NULL,
	"player_id" text NOT NULL,
	"boss_id" integer DEFAULT 0 NOT NULL,
	"damage" bigint DEFAULT 0 NOT NULL,
	"killed" integer DEFAULT 0 NOT NULL,
	"report_json" text DEFAULT '{}' NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_wave6c_boss_records_guild" ON "guild_boss_records" ("guild_id", "campaign_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "guild_boss_claims" (
	"guild_id" text NOT NULL,
	"campaign_id" integer NOT NULL,
	"player_id" text NOT NULL,
	"claim_kind" text NOT NULL,
	"claimed_at" bigint NOT NULL,
	PRIMARY KEY("guild_id", "campaign_id", "player_id", "claim_kind")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "guild_tree_state" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"level" integer DEFAULT 1 NOT NULL,
	"growth" integer DEFAULT 0 NOT NULL,
	"water_count" integer DEFAULT 0 NOT NULL,
	"summon_ready_at" bigint DEFAULT 0 NOT NULL,
	"date_key" text DEFAULT '' NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "guild_tree_participants" (
	"guild_id" text NOT NULL,
	"player_id" text NOT NULL,
	"date_key" text NOT NULL,
	"water_times" integer DEFAULT 0 NOT NULL,
	"summon_times" integer DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("guild_id", "player_id", "date_key")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "guild_lottery_draws" (
	"guild_id" text NOT NULL,
	"player_id" text NOT NULL,
	"date_key" text NOT NULL,
	"week_key" text DEFAULT '' NOT NULL,
	"draws" integer DEFAULT 0 NOT NULL,
	"week_draws" integer DEFAULT 0 NOT NULL,
	"last_draw_at" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("guild_id", "player_id", "date_key")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "guild_notices" (
	"id" text PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"kind" text DEFAULT 'notice' NOT NULL,
	"player_id" text DEFAULT '' NOT NULL,
	"payload_json" text DEFAULT '{}' NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_wave6c_guild_notices_guild" ON "guild_notices" ("guild_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "player_premium_quests" (
	"player_id" text NOT NULL,
	"quest_line" text NOT NULL,
	"step" integer DEFAULT 0 NOT NULL,
	"gold_paid" integer DEFAULT 0 NOT NULL,
	"gold_claims_json" text DEFAULT '[]' NOT NULL,
	"claimed_at" bigint DEFAULT 0 NOT NULL,
	"date_key" text DEFAULT '' NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("player_id", "quest_line")
);
