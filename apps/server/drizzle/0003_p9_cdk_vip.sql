ALTER TABLE `players` ADD `vip_growth` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE TABLE `cdk_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`code_hash` text NOT NULL,
	`code_masked` text NOT NULL,
	`batch_id` text NOT NULL,
	`rewards_json` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`starts_at` integer,
	`expires_at` integer,
	`max_redemptions` integer DEFAULT 1 NOT NULL,
	`redeemed_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_cdk_codes_hash` ON `cdk_codes` (`code_hash`);--> statement-breakpoint
CREATE INDEX `idx_cdk_codes_batch` ON `cdk_codes` (`batch_id`);--> statement-breakpoint
CREATE TABLE `cdk_redemptions` (
	`id` text PRIMARY KEY NOT NULL,
	`code_id` text NOT NULL,
	`player_id` text NOT NULL,
	`redeemed_at` integer NOT NULL,
	`reward_snapshot_json` text NOT NULL,
	`request_id` text,
	FOREIGN KEY (`code_id`) REFERENCES `cdk_codes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_cdk_redemptions_code_player` ON `cdk_redemptions` (`code_id`,`player_id`);--> statement-breakpoint
CREATE INDEX `idx_cdk_redemptions_player_redeemed` ON `cdk_redemptions` (`player_id`,`redeemed_at`);
