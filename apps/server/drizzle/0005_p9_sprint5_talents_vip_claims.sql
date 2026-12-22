CREATE TABLE `player_main_hero_talents` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`form_id` text NOT NULL,
	`stars` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_player_main_hero_talents_unique` ON `player_main_hero_talents` (`player_id`,`form_id`);--> statement-breakpoint
CREATE TABLE `player_main_hero_currencies` (
	`player_id` text PRIMARY KEY NOT NULL,
	`practice` integer DEFAULT 200 NOT NULL,
	`divine_soul` integer DEFAULT 50 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `vip_claims` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`level` integer NOT NULL,
	`kind` text NOT NULL,
	`claim_date_key` text NOT NULL,
	`claimed_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_vip_claims_unique` ON `vip_claims` (`player_id`,`kind`,`claim_date_key`);--> statement-breakpoint
CREATE INDEX `idx_vip_claims_player` ON `vip_claims` (`player_id`,`claimed_at`);
