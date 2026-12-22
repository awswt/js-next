CREATE TABLE `p9_wp12_codex_pieces` (
	`player_id` text NOT NULL,
	`template_id` integer NOT NULL,
	`pieces` integer DEFAULT 0 NOT NULL,
	`unlocked` integer DEFAULT false NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `template_id`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `p9_wp12_codex_claims` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`reward_id` integer NOT NULL,
	`rewards_json` text NOT NULL,
	`claimed_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp12_codex_claims_unique` ON `p9_wp12_codex_claims` (`player_id`,`reward_id`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp12_codex_claims_player` ON `p9_wp12_codex_claims` (`player_id`,`claimed_at`);--> statement-breakpoint
CREATE TABLE `p9_wp12_tip_seen` (
	`player_id` text NOT NULL,
	`tip_id` integer NOT NULL,
	`seen_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `tip_id`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `p9_wp12_story_progress` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`trigger_type` text NOT NULL,
	`trigger_key` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`last_triggered_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp12_story_progress_unique` ON `p9_wp12_story_progress` (`player_id`,`trigger_type`,`trigger_key`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp12_story_progress_player` ON `p9_wp12_story_progress` (`player_id`,`last_triggered_at`);--> statement-breakpoint
CREATE TABLE `p9_wp12_story_unlocks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`scenario_id` integer NOT NULL,
	`section_id` integer DEFAULT 0 NOT NULL,
	`trigger_type` text NOT NULL,
	`trigger_key` text NOT NULL,
	`unlocked_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp12_story_unlocks_unique` ON `p9_wp12_story_unlocks` (`player_id`,`scenario_id`,`section_id`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp12_story_unlocks_player` ON `p9_wp12_story_unlocks` (`player_id`,`unlocked_at`);--> statement-breakpoint
CREATE TABLE `p9_wp12_city_areas` (
	`player_id` text NOT NULL,
	`area_id` integer NOT NULL,
	`unlocked_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `area_id`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `p9_wp12_city_buildings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`building_id` integer NOT NULL,
	`area_id` integer NOT NULL,
	`level` integer DEFAULT 1 NOT NULL,
	`last_produced_at` integer DEFAULT 0 NOT NULL,
	`last_harvest_at` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp12_city_buildings_unique` ON `p9_wp12_city_buildings` (`player_id`,`building_id`,`area_id`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp12_city_buildings_player` ON `p9_wp12_city_buildings` (`player_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `p9_wp12_city_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`event_id` integer NOT NULL,
	`stage_index` integer DEFAULT 0 NOT NULL,
	`score` integer DEFAULT 0 NOT NULL,
	`choices_json` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'ACTIVE' NOT NULL,
	`result_id` integer,
	`rewards_json` text,
	`started_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`completed_at` integer,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp12_city_events_player_status` ON `p9_wp12_city_events` (`player_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp12_city_events_player_started` ON `p9_wp12_city_events` (`player_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `p9_wp12_patrol_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`event_id` integer NOT NULL,
	`status` text DEFAULT 'ACTIVE' NOT NULL,
	`choice` integer,
	`reward_kind` text,
	`reward_amount` integer,
	`started_at` integer NOT NULL,
	`resolved_at` integer,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp12_patrol_player_status` ON `p9_wp12_patrol_sessions` (`player_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp12_patrol_player_started` ON `p9_wp12_patrol_sessions` (`player_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `p9_wp12_flip_state` (
	`player_id` text NOT NULL,
	`date_key` text NOT NULL,
	`free_slots` integer DEFAULT 3 NOT NULL,
	`bought_slots` integer DEFAULT 0 NOT NULL,
	`used_slots` integer DEFAULT 0 NOT NULL,
	`refreshes` integer DEFAULT 0 NOT NULL,
	`draws_mana` integer DEFAULT 0 NOT NULL,
	`draws_money` integer DEFAULT 0 NOT NULL,
	`draws_enchant` integer DEFAULT 0 NOT NULL,
	`since_mana` integer DEFAULT 0 NOT NULL,
	`since_money` integer DEFAULT 0 NOT NULL,
	`since_enchant` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `date_key`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `p9_wp12_friend_interactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`visitor_id` text NOT NULL,
	`host_id` text NOT NULL,
	`building_id` integer NOT NULL,
	`date_key` text NOT NULL,
	`drop_id` integer NOT NULL,
	`rewards_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`visitor_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`host_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp12_friend_interactions_unique` ON `p9_wp12_friend_interactions` (`visitor_id`,`host_id`,`building_id`,`date_key`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp12_friend_interactions_host` ON `p9_wp12_friend_interactions` (`host_id`,`created_at`);
