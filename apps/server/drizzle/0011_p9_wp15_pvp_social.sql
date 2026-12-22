CREATE TABLE `p9_wp15_profiles` (
	`player_id` text PRIMARY KEY NOT NULL,
	`duel_permission` text DEFAULT 'EVERYONE' NOT NULL,
	`icon_id` text DEFAULT '2002' NOT NULL,
	`owned_icon_ids_json` text DEFAULT '["2000","2002"]' NOT NULL,
	`friend_ids_json` text DEFAULT '[]' NOT NULL,
	`guild_ids_json` text DEFAULT '[]' NOT NULL,
	`blocked_ids_json` text DEFAULT '[]' NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `p9_wp15_duels` (
	`id` text PRIMARY KEY NOT NULL,
	`challenger_id` text NOT NULL,
	`target_id` text NOT NULL,
	`status` text DEFAULT 'PENDING' NOT NULL,
	`challenger_formation_json` text NOT NULL,
	`target_formation_json` text,
	`first_mover_preference` text DEFAULT 'RANDOM' NOT NULL,
	`resolved_first_mover` text,
	`seed` integer,
	`winner_side` text,
	`report_json` text,
	`challenger_replay_id` text,
	`target_replay_id` text,
	`rewards_json` text DEFAULT '[]' NOT NULL,
	`request_id` text,
	`status_reason` text,
	`repost_count` integer DEFAULT 0 NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`accepted_at` integer,
	`finished_at` integer,
	FOREIGN KEY (`challenger_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_wp15_duels_challenger_request` ON `p9_wp15_duels` (`challenger_id`,`request_id`);
--> statement-breakpoint
CREATE INDEX `idx_wp15_duels_challenger_created` ON `p9_wp15_duels` (`challenger_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_wp15_duels_target_created` ON `p9_wp15_duels` (`target_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_wp15_duels_status_expires` ON `p9_wp15_duels` (`status`,`expires_at`);
--> statement-breakpoint
CREATE TABLE `p9_wp15_preset_matches` (
	`id` text PRIMARY KEY NOT NULL,
	`invite_code` text NOT NULL,
	`host_id` text NOT NULL,
	`guest_id` text,
	`status` text DEFAULT 'OPEN' NOT NULL,
	`host_preset_ids_json` text DEFAULT '[]' NOT NULL,
	`guest_preset_ids_json` text DEFAULT '[]' NOT NULL,
	`host_formation_json` text DEFAULT '[]' NOT NULL,
	`guest_formation_json` text DEFAULT '[]' NOT NULL,
	`host_dice` integer,
	`guest_dice` integer,
	`first_mover` text,
	`seed` integer,
	`winner_side` text,
	`report_json` text,
	`host_replay_id` text,
	`guest_replay_id` text,
	`host_rewards_json` text DEFAULT '[]' NOT NULL,
	`guest_rewards_json` text DEFAULT '[]' NOT NULL,
	`host_request_id` text,
	`guest_request_id` text,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`finished_at` integer,
	FOREIGN KEY (`host_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`guest_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_wp15_preset_matches_invite_code` ON `p9_wp15_preset_matches` (`invite_code`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_wp15_preset_matches_host_request` ON `p9_wp15_preset_matches` (`host_id`,`host_request_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_wp15_preset_matches_guest_request` ON `p9_wp15_preset_matches` (`guest_id`,`guest_request_id`);
--> statement-breakpoint
CREATE INDEX `idx_wp15_preset_matches_host_created` ON `p9_wp15_preset_matches` (`host_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_wp15_preset_matches_guest_created` ON `p9_wp15_preset_matches` (`guest_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_wp15_preset_matches_status_expires` ON `p9_wp15_preset_matches` (`status`,`expires_at`);
--> statement-breakpoint
CREATE TABLE `p9_wp15_statue_worship` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`cycle_key` text NOT NULL,
	`statue_id` text NOT NULL,
	`building_id` integer NOT NULL,
	`mode` text NOT NULL,
	`reward_json` text NOT NULL,
	`player_day_seq` integer NOT NULL,
	`statue_cycle_seq` integer NOT NULL,
	`request_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_wp15_worship_player_request` ON `p9_wp15_statue_worship` (`player_id`,`request_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_wp15_worship_player_cycle_seq` ON `p9_wp15_statue_worship` (`player_id`,`cycle_key`,`player_day_seq`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_wp15_worship_statue_cycle_seq` ON `p9_wp15_statue_worship` (`cycle_key`,`statue_id`,`statue_cycle_seq`);
--> statement-breakpoint
CREATE INDEX `idx_wp15_worship_player_cycle` ON `p9_wp15_statue_worship` (`player_id`,`cycle_key`);
--> statement-breakpoint
CREATE INDEX `idx_wp15_worship_statue_cycle` ON `p9_wp15_statue_worship` (`cycle_key`,`statue_id`);
--> statement-breakpoint
CREATE TABLE `p9_wp15_report_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`report_id` text NOT NULL,
	`player_id` text NOT NULL,
	`favorite` integer DEFAULT false NOT NULL,
	`visibility` text DEFAULT 'PRIVATE' NOT NULL,
	`share_token` text,
	`share_expires_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`report_id`) REFERENCES `battle_replays`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_wp15_report_links_report_player` ON `p9_wp15_report_links` (`report_id`,`player_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_wp15_report_links_share_token` ON `p9_wp15_report_links` (`share_token`);
--> statement-breakpoint
CREATE INDEX `idx_wp15_report_links_player_favorite` ON `p9_wp15_report_links` (`player_id`,`favorite`);
--> statement-breakpoint
CREATE INDEX `idx_wp15_report_links_visibility_expires` ON `p9_wp15_report_links` (`visibility`,`share_expires_at`);
