CREATE TABLE IF NOT EXISTS `player_campaign_auto` (
	`player_id` text NOT NULL,
	`stage_id` integer NOT NULL,
	`target_count` integer NOT NULL DEFAULT 0,
	`completed_count` integer NOT NULL DEFAULT 0,
	`material_times` integer NOT NULL DEFAULT 0,
	`started_at` integer NOT NULL DEFAULT 0,
	`interval_sec` integer NOT NULL DEFAULT 0,
	`status` text NOT NULL DEFAULT 'IDLE',
	`pending_rewards_json` text NOT NULL DEFAULT '[]',
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `stage_id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wave6a_campaign_auto_status` ON `player_campaign_auto` (`status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `player_practice_exchange_daily` (
	`player_id` text NOT NULL,
	`date_key` text NOT NULL,
	`exp_times` integer NOT NULL DEFAULT 0,
	`gold_times` integer NOT NULL DEFAULT 0,
	`money_times` integer NOT NULL DEFAULT 0,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `date_key`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `player_divinity_mine` (
	`player_id` text NOT NULL,
	`date_key` text NOT NULL,
	`defeated_mask` integer NOT NULL DEFAULT 0,
	`killall` integer NOT NULL DEFAULT 0,
	`cooldown_until` integer NOT NULL DEFAULT 0,
	`harvest_times` integer NOT NULL DEFAULT 0,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `date_key`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `player_shengjie_lottery_state` (
	`player_id` text PRIMARY KEY NOT NULL,
	`bag_id` integer NOT NULL DEFAULT 0,
	`free_times` integer NOT NULL DEFAULT 0,
	`money_times` integer NOT NULL DEFAULT 0,
	`gold_times` integer NOT NULL DEFAULT 0,
	`baodi_times` integer NOT NULL DEFAULT 0,
	`date_key` text NOT NULL DEFAULT '',
	`updated_at` integer NOT NULL
);
