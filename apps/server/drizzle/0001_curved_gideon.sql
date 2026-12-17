CREATE TABLE `arena_claims` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`claim_date` text NOT NULL,
	`rank` integer NOT NULL,
	`rewards_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_arena_claims_player_date` ON `arena_claims` (`player_id`,`claim_date`);--> statement-breakpoint
CREATE TABLE `arena_npc_ranks` (
	`npc_id` text PRIMARY KEY NOT NULL,
	`rank` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `arena_npc_ranks_rank_unique` ON `arena_npc_ranks` (`rank`);--> statement-breakpoint
CREATE TABLE `player_amulets` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`amulet_id` text NOT NULL,
	`equipped_hero_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_amulets_player` ON `player_amulets` (`player_id`);--> statement-breakpoint
CREATE TABLE `player_equipment` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`item_id` text NOT NULL,
	`enhance_level` integer DEFAULT 0 NOT NULL,
	`extra_stats_json` text DEFAULT '[]' NOT NULL,
	`equipped_hero_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_equipment_player` ON `player_equipment` (`player_id`);--> statement-breakpoint
CREATE INDEX `idx_equipment_hero` ON `player_equipment` (`player_id`,`equipped_hero_id`);--> statement-breakpoint
CREATE TABLE `player_fragments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`template_id` text NOT NULL,
	`quantity` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_fragments_player_template` ON `player_fragments` (`player_id`,`template_id`);--> statement-breakpoint
CREATE TABLE `player_maze` (
	`player_id` text PRIMARY KEY NOT NULL,
	`date_key` text NOT NULL,
	`seed` integer NOT NULL,
	`state_json` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `player_welfare` (
	`player_id` text PRIMARY KEY NOT NULL,
	`claimed_achievement_ids_json` text DEFAULT '[]' NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `player_yabiao` (
	`player_id` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'IDLE' NOT NULL,
	`quality_id` text,
	`started_at` integer,
	`ends_at` integer,
	`reward_copper` integer DEFAULT 0 NOT NULL,
	`last_reset_date` text,
	`escorts_started_today` integer DEFAULT 0 NOT NULL,
	`raids_done_today` integer DEFAULT 0 NOT NULL,
	`raids_received_today` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `players` ADD `fairy_id` text;--> statement-breakpoint
ALTER TABLE `players` ADD `recruit_state_json` text DEFAULT '{}' NOT NULL;