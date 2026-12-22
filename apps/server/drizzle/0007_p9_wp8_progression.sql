CREATE TABLE `player_general_book` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`book_id` text NOT NULL,
	`deployed_slot` integer,
	`acquired_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_general_book_player_book` ON `player_general_book` (`player_id`,`book_id`);
--> statement-breakpoint
CREATE INDEX `idx_general_book_player_slot` ON `player_general_book` (`player_id`,`deployed_slot`);
--> statement-breakpoint
CREATE TABLE `player_general_star` (
	`player_id` text PRIMARY KEY NOT NULL,
	`star_level` integer DEFAULT 0 NOT NULL,
	`star_exp` integer DEFAULT 0 NOT NULL,
	`daily_date_key` text DEFAULT '' NOT NULL,
	`daily_used` integer DEFAULT 0 NOT NULL,
	`refresh_used` integer DEFAULT 0 NOT NULL,
	`pool_json` text DEFAULT '[]' NOT NULL,
	`selected_pool_id` text,
	`active_challenge_json` text DEFAULT 'null' NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `player_shengjie_cards` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`template_id` text NOT NULL,
	`upgrade_id` integer NOT NULL,
	`source` text DEFAULT 'free' NOT NULL,
	`acquired_date_key` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_shengjie_cards_player_instance` ON `player_shengjie_cards` (`player_id`,`id`);
--> statement-breakpoint
CREATE INDEX `idx_shengjie_cards_player_template` ON `player_shengjie_cards` (`player_id`,`template_id`);
--> statement-breakpoint
CREATE INDEX `idx_shengjie_cards_player_date` ON `player_shengjie_cards` (`player_id`,`acquired_date_key`);
--> statement-breakpoint
CREATE TABLE `player_divine_general` (
	`player_id` text PRIMARY KEY NOT NULL,
	`level` integer DEFAULT 1 NOT NULL,
	`exp` integer DEFAULT 0 NOT NULL,
	`skill_points` integer DEFAULT 0 NOT NULL,
	`soul` integer DEFAULT 0 NOT NULL,
	`owned_nodes_json` text DEFAULT '[]' NOT NULL,
	`completed_quests_json` text DEFAULT '{}' NOT NULL,
	`last_reset_date` text DEFAULT '' NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `player_general_upgrades` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`general_id` text NOT NULL,
	`level` integer DEFAULT 1 NOT NULL,
	`exp` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_general_upgrades_player_general` ON `player_general_upgrades` (`player_id`,`general_id`);
--> statement-breakpoint
CREATE TABLE `player_book_copy` (
	`player_id` text PRIMARY KEY NOT NULL,
	`date_key` text DEFAULT '' NOT NULL,
	`free_used` integer DEFAULT 0 NOT NULL,
	`last_free_at` integer,
	`queue_json` text DEFAULT '[]' NOT NULL,
	`scrolls` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
