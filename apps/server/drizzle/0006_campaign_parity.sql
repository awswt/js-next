ALTER TABLE `player_campaign` ADD `first_clear_rewarded_at` integer;--> statement-breakpoint
CREATE TABLE `player_campaign_star_claims` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`award_id` text NOT NULL,
	`claimed_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_campaign_star_claims_player_award` ON `player_campaign_star_claims` (`player_id`,`award_id`);--> statement-breakpoint
CREATE INDEX `idx_campaign_star_claims_player_claimed` ON `player_campaign_star_claims` (`player_id`,`claimed_at`);--> statement-breakpoint
CREATE TABLE `player_campaign_chest_claims` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`chest_id` text NOT NULL,
	`claimed_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_campaign_chest_claims_player_chest` ON `player_campaign_chest_claims` (`player_id`,`chest_id`);--> statement-breakpoint
CREATE INDEX `idx_campaign_chest_claims_player_claimed` ON `player_campaign_chest_claims` (`player_id`,`claimed_at`);--> statement-breakpoint
CREATE TABLE `player_campaign_bounty_claims` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`bounty_id` text NOT NULL,
	`claimed_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_campaign_bounty_claims_player_bounty` ON `player_campaign_bounty_claims` (`player_id`,`bounty_id`);--> statement-breakpoint
CREATE INDEX `idx_campaign_bounty_claims_player_claimed` ON `player_campaign_bounty_claims` (`player_id`,`claimed_at`);--> statement-breakpoint
CREATE TABLE `player_campaign_condition_results` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`stage_id` text NOT NULL,
	`condition_id` text NOT NULL,
	`met` integer DEFAULT 0 NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`first_met_at` integer,
	`last_evaluated_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_campaign_condition_results_unique` ON `player_campaign_condition_results` (`player_id`,`stage_id`,`condition_id`);--> statement-breakpoint
CREATE INDEX `idx_campaign_condition_results_player_stage` ON `player_campaign_condition_results` (`player_id`,`stage_id`);
