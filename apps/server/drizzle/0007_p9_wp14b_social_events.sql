CREATE TABLE `p9_wp14b_social_profiles` (
	`player_id` text PRIMARY KEY NOT NULL,
	`reputation` integer DEFAULT 0 NOT NULL,
	`friend_exp` integer DEFAULT 0 NOT NULL,
	`friend_lottery_level` integer DEFAULT 1 NOT NULL,
	`friend_chest_level` integer DEFAULT 1 NOT NULL,
	`total_checkins` integer DEFAULT 0 NOT NULL,
	`online_seconds_today` integer DEFAULT 0 NOT NULL,
	`online_date_key` text DEFAULT '' NOT NULL,
	`last_online_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `p9_wp14b_friend_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`target_id` text NOT NULL,
	`kind` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp14b_friend_links_unique` ON `p9_wp14b_friend_links` (`player_id`,`target_id`,`kind`);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14b_friend_links_target` ON `p9_wp14b_friend_links` (`target_id`,`kind`);
--> statement-breakpoint
CREATE TABLE `p9_wp14b_friend_daily_actions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`target_id` text NOT NULL,
	`kind` text NOT NULL,
	`period_key` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp14b_friend_daily_unique` ON `p9_wp14b_friend_daily_actions` (`player_id`,`target_id`,`kind`,`period_key`);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14b_friend_daily_player` ON `p9_wp14b_friend_daily_actions` (`player_id`,`period_key`);
--> statement-breakpoint
CREATE TABLE `p9_wp14b_flower_gifts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`sender_id` text NOT NULL,
	`target_id` text NOT NULL,
	`count` integer NOT NULL,
	`reputation` integer NOT NULL,
	`friendship` integer NOT NULL,
	`period_key` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`sender_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14b_flower_sender` ON `p9_wp14b_flower_gifts` (`sender_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14b_flower_target` ON `p9_wp14b_flower_gifts` (`target_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14b_flower_period` ON `p9_wp14b_flower_gifts` (`sender_id`,`period_key`);
--> statement-breakpoint
CREATE TABLE `p9_wp14b_chat_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`channel` text NOT NULL,
	`sender_id` text NOT NULL,
	`sender_name` text NOT NULL,
	`target_id` text,
	`content` text NOT NULL,
	`emote_ids_json` text DEFAULT '[]' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`sender_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14b_chat_channel_created` ON `p9_wp14b_chat_messages` (`channel`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14b_chat_sender_created` ON `p9_wp14b_chat_messages` (`sender_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14b_chat_target_created` ON `p9_wp14b_chat_messages` (`target_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE `p9_wp14b_chat_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`reporter_id` text NOT NULL,
	`target_id` text NOT NULL,
	`message_id` integer,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`reporter_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14b_chat_reports_target` ON `p9_wp14b_chat_reports` (`target_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE `p9_wp14b_event_claims` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`event_key` text NOT NULL,
	`period_key` text NOT NULL,
	`slot_key` text NOT NULL,
	`source_table` text NOT NULL,
	`raw_rewards_json` text NOT NULL,
	`applied_rewards_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp14b_event_claims_unique` ON `p9_wp14b_event_claims` (`player_id`,`event_key`,`period_key`,`slot_key`);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14b_event_claims_player` ON `p9_wp14b_event_claims` (`player_id`,`event_key`);
--> statement-breakpoint
CREATE TABLE `p9_wp14b_reward_ledger` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`claim_key` text NOT NULL,
	`source_key` text NOT NULL,
	`raw_rewards_json` text NOT NULL,
	`applied_rewards_json` text NOT NULL,
	`reputation_delta` integer DEFAULT 0 NOT NULL,
	`friend_exp_delta` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp14b_reward_ledger_unique` ON `p9_wp14b_reward_ledger` (`player_id`,`claim_key`);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14b_reward_ledger_source` ON `p9_wp14b_reward_ledger` (`player_id`,`source_key`);
--> statement-breakpoint
CREATE TABLE `p9_wp14b_rank_mails` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`date_key` text NOT NULL,
	`ranking_type` integer NOT NULL,
	`rank` integer NOT NULL,
	`award` integer NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`is_read` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp14b_rank_mails_unique` ON `p9_wp14b_rank_mails` (`player_id`,`date_key`,`ranking_type`);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp14b_rank_mails_player` ON `p9_wp14b_rank_mails` (`player_id`,`created_at`);
