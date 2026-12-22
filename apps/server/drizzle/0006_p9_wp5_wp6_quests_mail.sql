CREATE TABLE `player_quests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`quest_id` text NOT NULL,
	`period_key` text NOT NULL,
	`progress` integer DEFAULT 0 NOT NULL,
	`claimed_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_player_quests_unique` ON `player_quests` (`player_id`,`quest_id`,`period_key`);
--> statement-breakpoint
CREATE INDEX `idx_player_quests_player_period` ON `player_quests` (`player_id`,`period_key`);
--> statement-breakpoint
CREATE TABLE `player_newbie_quests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`quest_id` text NOT NULL,
	`progress` integer DEFAULT 0 NOT NULL,
	`claimed_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_player_newbie_quests_unique` ON `player_newbie_quests` (`player_id`,`quest_id`);
--> statement-breakpoint
CREATE INDEX `idx_player_newbie_quests_player` ON `player_newbie_quests` (`player_id`,`updated_at`);
--> statement-breakpoint
CREATE TABLE `player_activity_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`activity_id` integer NOT NULL,
	`period_kind` text NOT NULL,
	`period_key` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_player_activity_events_unique` ON `player_activity_events` (`player_id`,`activity_id`,`period_kind`,`period_key`);
--> statement-breakpoint
CREATE INDEX `idx_player_activity_events_player_period` ON `player_activity_events` (`player_id`,`period_kind`,`period_key`);
--> statement-breakpoint
CREATE TABLE `player_activity_claims` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`claim_type` text NOT NULL,
	`target_id` integer NOT NULL,
	`period_key` text NOT NULL,
	`score_snapshot` integer DEFAULT 0 NOT NULL,
	`rewards_json` text NOT NULL,
	`claimed_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_player_activity_claims_unique` ON `player_activity_claims` (`player_id`,`claim_type`,`target_id`,`period_key`);
--> statement-breakpoint
CREATE INDEX `idx_player_activity_claims_player_period` ON `player_activity_claims` (`player_id`,`period_key`);
--> statement-breakpoint
CREATE TABLE `player_titles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`title_id` integer NOT NULL,
	`claimed_at` integer NOT NULL,
	`equipped_at` integer,
	`is_equipped` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_player_titles_unique` ON `player_titles` (`player_id`,`title_id`);
--> statement-breakpoint
CREATE INDEX `idx_player_titles_equipped` ON `player_titles` (`player_id`,`is_equipped`);
--> statement-breakpoint
CREATE TABLE `player_mails` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`sender_type` text DEFAULT 'SYSTEM' NOT NULL,
	`sender_id` text,
	`sender_name` text NOT NULL,
	`category` text DEFAULT 'SYSTEM' NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`attachments_json` text DEFAULT '[]' NOT NULL,
	`is_read` integer DEFAULT false NOT NULL,
	`is_claimed` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer,
	`claimed_at` integer,
	`idempotency_key` text,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_player_mails_idempotency` ON `player_mails` (`player_id`,`idempotency_key`);
--> statement-breakpoint
CREATE INDEX `idx_player_mails_player_created` ON `player_mails` (`player_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_player_mails_player_unread` ON `player_mails` (`player_id`,`is_read`);
--> statement-breakpoint
CREATE INDEX `idx_player_mails_expires` ON `player_mails` (`expires_at`);
--> statement-breakpoint
CREATE TABLE `reward_ledger` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`source_type` text NOT NULL,
	`source_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`rewards_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_reward_ledger_idempotency` ON `reward_ledger` (`player_id`,`idempotency_key`);
--> statement-breakpoint
CREATE INDEX `idx_reward_ledger_player_created` ON `reward_ledger` (`player_id`,`created_at`);
