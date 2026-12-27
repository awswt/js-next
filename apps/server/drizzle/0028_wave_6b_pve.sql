CREATE TABLE IF NOT EXISTS `player_anecdote_progress` (
	`player_id` text NOT NULL,
	`campaign_id` integer NOT NULL,
	`mode` text NOT NULL DEFAULT 'anecdote',
	`cleared` integer NOT NULL DEFAULT 0,
	`best_rounds` integer NOT NULL DEFAULT 0,
	`best_clear_ms` integer NOT NULL DEFAULT 0,
	`reward_claimed` integer NOT NULL DEFAULT 0,
	`cleared_at` integer NOT NULL DEFAULT 0,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `campaign_id`, `mode`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `player_anecdote_auto` (
	`player_id` text NOT NULL,
	`campaign_id` integer NOT NULL,
	`target_count` integer NOT NULL DEFAULT 0,
	`completed_count` integer NOT NULL DEFAULT 0,
	`started_at` integer NOT NULL DEFAULT 0,
	`interval_sec` integer NOT NULL DEFAULT 0,
	`status` text NOT NULL DEFAULT 'IDLE',
	`pending_rewards_json` text NOT NULL DEFAULT '[]',
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `campaign_id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `anecdote_server_records` (
	`campaign_id` integer NOT NULL,
	`mode` text NOT NULL DEFAULT 'anecdote',
	`player_id` text NOT NULL,
	`player_name` text NOT NULL DEFAULT '',
	`best_rounds` integer NOT NULL DEFAULT 0,
	`best_clear_ms` integer NOT NULL DEFAULT 0,
	`first_clear_at` integer NOT NULL DEFAULT 0,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `mode`, `player_id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wave6b_anecdote_records_rounds` ON `anecdote_server_records` (`campaign_id`, `mode`, `best_rounds`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wave6b_anecdote_records_clear_ms` ON `anecdote_server_records` (`campaign_id`, `mode`, `best_clear_ms`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `player_heaven_progress` (
	`player_id` text NOT NULL,
	`heaven_id` integer NOT NULL,
	`started` integer NOT NULL DEFAULT 0,
	`finished` integer NOT NULL DEFAULT 0,
	`current_layer` integer NOT NULL DEFAULT 0,
	`cleared_layers_json` text NOT NULL DEFAULT '[]',
	`progress_json` text NOT NULL DEFAULT '{}',
	`next_refresh_at` integer NOT NULL DEFAULT 0,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `heaven_id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `player_maze_stamina` (
	`player_id` text PRIMARY KEY NOT NULL,
	`stamina` integer NOT NULL DEFAULT 0,
	`stamina_at` integer NOT NULL DEFAULT 0,
	`buy_times` integer NOT NULL DEFAULT 0,
	`buy_date_key` text NOT NULL DEFAULT '',
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `player_maze_runs` (
	`player_id` text NOT NULL,
	`trial_id` integer NOT NULL,
	`seed` integer NOT NULL DEFAULT 0,
	`board_json` text NOT NULL DEFAULT '[]',
	`pos_x` integer NOT NULL DEFAULT 0,
	`pos_y` integer NOT NULL DEFAULT 0,
	`dir` integer NOT NULL DEFAULT 0,
	`hp` integer NOT NULL DEFAULT 0,
	`max_hp` integer NOT NULL DEFAULT 0,
	`turn` integer NOT NULL DEFAULT 0,
	`god_id` integer NOT NULL DEFAULT 0,
	`god_turns` integer NOT NULL DEFAULT 0,
	`remote_dice` integer NOT NULL DEFAULT 0,
	`pending_event_json` text NOT NULL DEFAULT '{}',
	`status` text NOT NULL DEFAULT 'ACTIVE',
	`started_at` integer NOT NULL DEFAULT 0,
	`finished_at` integer NOT NULL DEFAULT 0,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `trial_id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wave6b_maze_runs_status` ON `player_maze_runs` (`player_id`, `status`);
