CREATE TABLE IF NOT EXISTS `p9_wp10_player_equipment` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`kind` text DEFAULT 'EQUIPMENT' NOT NULL,
	`template_id` text NOT NULL,
	`name` text NOT NULL,
	`slot` text NOT NULL,
	`equipment_type` integer DEFAULT 1 NOT NULL,
	`quality` integer DEFAULT 2 NOT NULL,
	`set_id` integer DEFAULT 0 NOT NULL,
	`speciality_id` integer,
	`rank` integer DEFAULT 2 NOT NULL,
	`forge_level` integer DEFAULT 0 NOT NULL,
	`forge_exp` integer DEFAULT 0 NOT NULL,
	`enhance_level` integer DEFAULT 0 NOT NULL,
	`equipped_hero_id` text,
	`locked` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_p9_wp10_equipment_player` ON `p9_wp10_player_equipment` (`player_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_p9_wp10_equipment_hero` ON `p9_wp10_player_equipment` (`player_id`,`equipped_hero_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp10_player_amulets` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`template_id` integer NOT NULL,
	`name` text NOT NULL,
	`quality` integer DEFAULT 2 NOT NULL,
	`rank` integer DEFAULT 1 NOT NULL,
	`socket_opens` integer DEFAULT 0 NOT NULL,
	`forge_count` integer DEFAULT 0 NOT NULL,
	`special_id` integer,
	`active_gem_suit_id` text,
	`equipped_hero_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_p9_wp10_amulets_player` ON `p9_wp10_player_amulets` (`player_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp10_player_artifacts` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`template_id` integer NOT NULL,
	`name` text NOT NULL,
	`quality` integer DEFAULT 2 NOT NULL,
	`level` integer DEFAULT 1 NOT NULL,
	`exp` integer DEFAULT 0 NOT NULL,
	`forge_level` integer DEFAULT 0 NOT NULL,
	`equipped_hero_id` text,
	`inherit_count` integer DEFAULT 0 NOT NULL,
	`zhiheng_count` integer DEFAULT 0 NOT NULL,
	`last_zhiheng_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_p9_wp10_artifacts_player` ON `p9_wp10_player_artifacts` (`player_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp10_player_gems` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`template_id` integer NOT NULL,
	`name` text NOT NULL,
	`quality` integer DEFAULT 2 NOT NULL,
	`level` integer DEFAULT 1 NOT NULL,
	`exp` integer DEFAULT 0 NOT NULL,
	`equipped_amulet_id` text,
	`socket_index` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_p9_wp10_gems_player` ON `p9_wp10_player_gems` (`player_id`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_p9_wp10_gems_amulet_socket` ON `p9_wp10_player_gems` (`player_id`,`equipped_amulet_id`,`socket_index`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp10_player_runes` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`template_id` integer NOT NULL,
	`rune_type` integer NOT NULL,
	`rank` integer DEFAULT 1 NOT NULL,
	`level` integer DEFAULT 1 NOT NULL,
	`equipped_hero_id` text,
	`slot_index` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_p9_wp10_runes_player` ON `p9_wp10_player_runes` (`player_id`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_p9_wp10_runes_hero_slot` ON `p9_wp10_player_runes` (`player_id`,`equipped_hero_id`,`slot_index`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp10_player_tech_nodes` (
	`player_id` text NOT NULL,
	`node_id` integer NOT NULL,
	`branch` integer NOT NULL,
	`level` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_p9_wp10_tech_nodes_player_node` ON `p9_wp10_player_tech_nodes` (`player_id`,`node_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_p9_wp10_tech_nodes_branch` ON `p9_wp10_player_tech_nodes` (`player_id`,`branch`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp10_player_tech_state` (
	`player_id` text PRIMARY KEY NOT NULL,
	`queue_slots` integer DEFAULT 1 NOT NULL,
	`queue_json` text DEFAULT '[]' NOT NULL,
	`queue_buys` integer DEFAULT 0 NOT NULL,
	`cd_clear_count` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp10_action_log` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`action` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`result_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_p9_wp10_action_log_key` ON `p9_wp10_action_log` (`player_id`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_p9_wp10_action_log_player` ON `p9_wp10_action_log` (`player_id`,`created_at`);
