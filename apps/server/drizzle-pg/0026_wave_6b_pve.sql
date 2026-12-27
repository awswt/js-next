CREATE TABLE IF NOT EXISTS "player_anecdote_progress" (
	"player_id" text NOT NULL,
	"campaign_id" integer NOT NULL,
	"mode" text DEFAULT 'anecdote' NOT NULL,
	"cleared" integer DEFAULT 0 NOT NULL,
	"best_rounds" integer DEFAULT 0 NOT NULL,
	"best_clear_ms" integer DEFAULT 0 NOT NULL,
	"reward_claimed" integer DEFAULT 0 NOT NULL,
	"cleared_at" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("player_id", "campaign_id", "mode")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "player_anecdote_auto" (
	"player_id" text NOT NULL,
	"campaign_id" integer NOT NULL,
	"target_count" integer DEFAULT 0 NOT NULL,
	"completed_count" integer DEFAULT 0 NOT NULL,
	"started_at" bigint DEFAULT 0 NOT NULL,
	"interval_sec" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'IDLE' NOT NULL,
	"pending_rewards_json" text DEFAULT '[]' NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("player_id", "campaign_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "anecdote_server_records" (
	"campaign_id" integer NOT NULL,
	"mode" text DEFAULT 'anecdote' NOT NULL,
	"player_id" text NOT NULL,
	"player_name" text DEFAULT '' NOT NULL,
	"best_rounds" integer DEFAULT 0 NOT NULL,
	"best_clear_ms" integer DEFAULT 0 NOT NULL,
	"first_clear_at" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("campaign_id", "mode", "player_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_wave6b_anecdote_records_rounds" ON "anecdote_server_records" ("campaign_id", "mode", "best_rounds");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_wave6b_anecdote_records_clear_ms" ON "anecdote_server_records" ("campaign_id", "mode", "best_clear_ms");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "player_heaven_progress" (
	"player_id" text NOT NULL,
	"heaven_id" integer NOT NULL,
	"started" integer DEFAULT 0 NOT NULL,
	"finished" integer DEFAULT 0 NOT NULL,
	"current_layer" integer DEFAULT 0 NOT NULL,
	"cleared_layers_json" text DEFAULT '[]' NOT NULL,
	"progress_json" text DEFAULT '{}' NOT NULL,
	"next_refresh_at" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("player_id", "heaven_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "player_maze_stamina" (
	"player_id" text PRIMARY KEY NOT NULL,
	"stamina" integer DEFAULT 0 NOT NULL,
	"stamina_at" bigint DEFAULT 0 NOT NULL,
	"buy_times" integer DEFAULT 0 NOT NULL,
	"buy_date_key" text DEFAULT '' NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "player_maze_runs" (
	"player_id" text NOT NULL,
	"trial_id" integer NOT NULL,
	"seed" bigint DEFAULT 0 NOT NULL,
	"board_json" text DEFAULT '[]' NOT NULL,
	"pos_x" integer DEFAULT 0 NOT NULL,
	"pos_y" integer DEFAULT 0 NOT NULL,
	"dir" integer DEFAULT 0 NOT NULL,
	"hp" integer DEFAULT 0 NOT NULL,
	"max_hp" integer DEFAULT 0 NOT NULL,
	"turn" integer DEFAULT 0 NOT NULL,
	"god_id" integer DEFAULT 0 NOT NULL,
	"god_turns" integer DEFAULT 0 NOT NULL,
	"remote_dice" integer DEFAULT 0 NOT NULL,
	"pending_event_json" text DEFAULT '{}' NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"started_at" bigint DEFAULT 0 NOT NULL,
	"finished_at" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("player_id", "trial_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_wave6b_maze_runs_status" ON "player_maze_runs" ("player_id", "status");
