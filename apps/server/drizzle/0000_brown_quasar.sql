CREATE TABLE `arena_rankings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`rank` integer NOT NULL,
	`defense_formation_json` text DEFAULT '[]' NOT NULL,
	`combat_power` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `arena_rankings_player_id_unique` ON `arena_rankings` (`player_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_arena_rank` ON `arena_rankings` (`rank`);--> statement-breakpoint
CREATE INDEX `idx_arena_power` ON `arena_rankings` (`combat_power`);--> statement-breakpoint
CREATE TABLE `battle_replays` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`opponent_id` text,
	`mode` text NOT NULL,
	`stage_id` text,
	`seed` integer NOT NULL,
	`won` integer NOT NULL,
	`report_json` text NOT NULL,
	`rewards_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_replays_player_created` ON `battle_replays` (`player_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_replays_player_stage` ON `battle_replays` (`player_id`,`stage_id`);--> statement-breakpoint
CREATE TABLE `chat_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`channel` text NOT NULL,
	`sender_id` text NOT NULL,
	`sender_name` text NOT NULL,
	`content` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`sender_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_chat_channel_created` ON `chat_messages` (`channel`,`created_at`);--> statement-breakpoint
CREATE TABLE `player_buildings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`building_type` text NOT NULL,
	`level` integer DEFAULT 1 NOT NULL,
	`last_collected_at` integer NOT NULL,
	`upgrade_finish_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_buildings_player_type` ON `player_buildings` (`player_id`,`building_type`);--> statement-breakpoint
CREATE INDEX `idx_buildings_player_upgrade` ON `player_buildings` (`player_id`,`upgrade_finish_at`);--> statement-breakpoint
CREATE TABLE `player_campaign` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`stage_id` text NOT NULL,
	`stars` integer DEFAULT 0 NOT NULL,
	`cleared_at` integer,
	`daily_attempts` integer DEFAULT 0 NOT NULL,
	`clears` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_campaign_player_stage` ON `player_campaign` (`player_id`,`stage_id`);--> statement-breakpoint
CREATE INDEX `idx_campaign_player_cleared` ON `player_campaign` (`player_id`,`cleared_at`);--> statement-breakpoint
CREATE TABLE `player_city_events` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`template_id` text NOT NULL,
	`event_type` text NOT NULL,
	`pos_x` real NOT NULL,
	`pos_z` real NOT NULL,
	`status` text DEFAULT 'ACTIVE' NOT NULL,
	`rewards_json` text NOT NULL,
	`payload_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`finished_at` integer,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_city_events_player_status` ON `player_city_events` (`player_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_city_events_player_expires` ON `player_city_events` (`player_id`,`expires_at`);--> statement-breakpoint
CREATE TABLE `player_formations` (
	`player_id` text PRIMARY KEY NOT NULL,
	`slot0` text,
	`slot1` text,
	`slot2` text,
	`slot3` text,
	`slot4` text,
	`slot5` text,
	`slot6` text,
	`slot7` text,
	`slot8` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`slot0`) REFERENCES `player_heroes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`slot1`) REFERENCES `player_heroes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`slot2`) REFERENCES `player_heroes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`slot3`) REFERENCES `player_heroes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`slot4`) REFERENCES `player_heroes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`slot5`) REFERENCES `player_heroes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`slot6`) REFERENCES `player_heroes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`slot7`) REFERENCES `player_heroes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`slot8`) REFERENCES `player_heroes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `player_heroes` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`template_id` text NOT NULL,
	`level` integer DEFAULT 1 NOT NULL,
	`star` integer DEFAULT 1 NOT NULL,
	`exp` integer DEFAULT 0 NOT NULL,
	`is_main_hero` integer DEFAULT false NOT NULL,
	`equipment_json` text DEFAULT '{}' NOT NULL,
	`amulet_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_heroes_player_template` ON `player_heroes` (`player_id`,`template_id`);--> statement-breakpoint
CREATE INDEX `idx_heroes_player_main` ON `player_heroes` (`player_id`,`is_main_hero`);--> statement-breakpoint
CREATE TABLE `player_inventory` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`item_id` text NOT NULL,
	`quantity` integer DEFAULT 0 NOT NULL,
	`enhance_level` integer DEFAULT 0 NOT NULL,
	`extra_stats_json` text DEFAULT '{}' NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_inventory_player_item` ON `player_inventory` (`player_id`,`item_id`,`enhance_level`);--> statement-breakpoint
CREATE INDEX `idx_inventory_player` ON `player_inventory` (`player_id`);--> statement-breakpoint
CREATE TABLE `player_tech_spirit` (
	`player_id` text PRIMARY KEY NOT NULL,
	`tech_levels_json` text DEFAULT '{}' NOT NULL,
	`star_spirit_nodes_json` text DEFAULT '{}' NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `players` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`level` integer DEFAULT 1 NOT NULL,
	`exp` integer DEFAULT 0 NOT NULL,
	`vip_level` integer DEFAULT 0 NOT NULL,
	`copper` integer DEFAULT 0 NOT NULL,
	`gold` integer DEFAULT 0 NOT NULL,
	`spirit` integer DEFAULT 0 NOT NULL,
	`stamina` integer DEFAULT 0 NOT NULL,
	`max_stamina` integer DEFAULT 120 NOT NULL,
	`friendship` integer DEFAULT 0 NOT NULL,
	`combat_power` integer DEFAULT 0 NOT NULL,
	`last_stamina_at` integer NOT NULL,
	`checkin_streak` integer DEFAULT 0 NOT NULL,
	`last_checkin_date` text,
	`main_stage_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `players_user_id_unique` ON `players` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_players_user` ON `players` (`user_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`password_hash` text,
	`is_guest` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`last_login_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_users_username` ON `users` (`username`);