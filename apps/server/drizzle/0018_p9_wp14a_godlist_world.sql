CREATE TABLE `p9_wp14a_god_list_state` (
	`player_id` text PRIMARY KEY NOT NULL,
	`slot_levels_json` text DEFAULT '{}' NOT NULL,
	`slot_equips_json` text DEFAULT '{}' NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `p9_wp14a_god_achievement_claims` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`achievement_id` integer NOT NULL,
	`claimed_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp14a_god_claims_unique` ON `p9_wp14a_god_achievement_claims` (`player_id`,`achievement_id`);--> statement-breakpoint
CREATE TABLE `p9_wp14a_world_city_state` (
	`city_id` integer PRIMARY KEY NOT NULL,
	`owner_player_id` text,
	`owner_name` text,
	`occupied_at` integer,
	`prosperity` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14a_world_city_owner` ON `p9_wp14a_world_city_state` (`owner_player_id`);--> statement-breakpoint
CREATE TABLE `p9_wp14a_world_resource_state` (
	`resource_id` integer PRIMARY KEY NOT NULL,
	`owner_player_id` text,
	`owner_name` text,
	`occupied_at` integer,
	`last_collect_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14a_world_resource_owner` ON `p9_wp14a_world_resource_state` (`owner_player_id`);--> statement-breakpoint
CREATE TABLE `p9_wp14a_world_daily` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`date_key` text NOT NULL,
	`patrol_count` integer DEFAULT 0 NOT NULL,
	`occupy_count` integer DEFAULT 0 NOT NULL,
	`plunder_count` integer DEFAULT 0 NOT NULL,
	`resource_occupy_count` integer DEFAULT 0 NOT NULL,
	`resource_collect_count` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp14a_world_daily_unique` ON `p9_wp14a_world_daily` (`player_id`,`date_key`);--> statement-breakpoint
CREATE TABLE `p9_wp14a_convoy_state` (
	`player_id` text PRIMARY KEY NOT NULL,
	`last_reset_date` text,
	`status` text DEFAULT 'IDLE' NOT NULL,
	`run_id` text,
	`quality` integer DEFAULT 1 NOT NULL,
	`route_segment` integer DEFAULT 0 NOT NULL,
	`total_segments` integer DEFAULT 16 NOT NULL,
	`auto` integer DEFAULT false NOT NULL,
	`guarded` integer DEFAULT false NOT NULL,
	`started_at` integer,
	`ends_at` integer,
	`cargo_copper` integer DEFAULT 0 NOT NULL,
	`base_reward` integer DEFAULT 0 NOT NULL,
	`daily_starts` integer DEFAULT 0 NOT NULL,
	`daily_raids_done` integer DEFAULT 0 NOT NULL,
	`daily_raids_received` integer DEFAULT 0 NOT NULL,
	`total_runs` integer DEFAULT 0 NOT NULL,
	`total_cargo_earned` integer DEFAULT 0 NOT NULL,
	`last_refresh_at` integer,
	`protect_until` integer,
	`attack_cd_until` integer,
	`defense_cd_until` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `p9_wp14a_convoy_claims` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`run_id` text NOT NULL,
	`rewards_json` text NOT NULL,
	`claimed_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp14a_convoy_claims_unique` ON `p9_wp14a_convoy_claims` (`player_id`,`run_id`);--> statement-breakpoint
CREATE TABLE `p9_wp14a_convoy_rank_claims` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`date_key` text NOT NULL,
	`rank` integer NOT NULL,
	`rewards_json` text NOT NULL,
	`claimed_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp14a_convoy_rank_claims_unique` ON `p9_wp14a_convoy_rank_claims` (`player_id`,`date_key`);--> statement-breakpoint
CREATE TABLE `p9_wp14a_battle_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`attacker_player_id` text NOT NULL,
	`defender_player_id` text,
	`target_id` text NOT NULL,
	`attacker_won` integer NOT NULL,
	`seed` integer NOT NULL,
	`rewards_json` text DEFAULT '[]' NOT NULL,
	`report_json` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14a_reports_attacker` ON `p9_wp14a_battle_reports` (`attacker_player_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp14a_reports_defender` ON `p9_wp14a_battle_reports` (`defender_player_id`,`created_at`);
