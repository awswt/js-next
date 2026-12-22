CREATE TABLE `p9_wp11_daily` (
	`player_id` text NOT NULL,
	`mode` text NOT NULL,
	`date_key` text NOT NULL,
	`attempts_used` integer DEFAULT 0 NOT NULL,
	`sweep_used` integer DEFAULT 0 NOT NULL,
	`extra_json` text DEFAULT '{}' NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `mode`, `date_key`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp11_daily_player` ON `p9_wp11_daily` (`player_id`,`mode`);--> statement-breakpoint
CREATE TABLE `p9_wp11_progress` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`mode` text NOT NULL,
	`target_key` text NOT NULL,
	`cleared` integer DEFAULT 0 NOT NULL,
	`clears` integer DEFAULT 0 NOT NULL,
	`best_score` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp11_progress_unique` ON `p9_wp11_progress` (`player_id`,`mode`,`target_key`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp11_progress_player` ON `p9_wp11_progress` (`player_id`,`mode`);--> statement-breakpoint
CREATE TABLE `p9_wp11_claims` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`mode` text NOT NULL,
	`claim_key` text NOT NULL,
	`claimed_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp11_claims_unique` ON `p9_wp11_claims` (`player_id`,`mode`,`claim_key`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp11_claims_player` ON `p9_wp11_claims` (`player_id`,`mode`);--> statement-breakpoint
CREATE TABLE `p9_wp11_mode_state` (
	`player_id` text NOT NULL,
	`mode` text NOT NULL,
	`state_json` text DEFAULT '{}' NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `mode`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
