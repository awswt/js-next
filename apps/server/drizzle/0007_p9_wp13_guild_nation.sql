CREATE TABLE `p9_wp13_guilds` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`tag` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`leader_player_id` text NOT NULL,
	`join_policy` text DEFAULT 'OPEN' NOT NULL,
	`level` integer DEFAULT 1 NOT NULL,
	`exp` integer DEFAULT 0 NOT NULL,
	`contribution` integer DEFAULT 0 NOT NULL,
	`reputation` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`leader_player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp13_guilds_name_key` ON `p9_wp13_guilds` (`name_key`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp13_guilds_ranking` ON `p9_wp13_guilds` (`level`,`exp`,`reputation`);--> statement-breakpoint
CREATE TABLE `p9_wp13_guild_members` (
	`guild_id` text NOT NULL,
	`player_id` text NOT NULL,
	`role` text DEFAULT 'MEMBER' NOT NULL,
	`contribution` integer DEFAULT 0 NOT NULL,
	`donations_today` integer DEFAULT 0 NOT NULL,
	`last_donate_date` text,
	`joined_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`guild_id`, `player_id`),
	FOREIGN KEY (`guild_id`) REFERENCES `p9_wp13_guilds`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp13_guild_members_player` ON `p9_wp13_guild_members` (`player_id`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp13_guild_members_guild` ON `p9_wp13_guild_members` (`guild_id`,`role`);--> statement-breakpoint
CREATE TABLE `p9_wp13_guild_applications` (
	`id` text PRIMARY KEY NOT NULL,
	`guild_id` text NOT NULL,
	`player_id` text NOT NULL,
	`status` text DEFAULT 'PENDING' NOT NULL,
	`created_at` integer NOT NULL,
	`resolved_at` integer,
	FOREIGN KEY (`guild_id`) REFERENCES `p9_wp13_guilds`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp13_guild_apps_guild_player` ON `p9_wp13_guild_applications` (`guild_id`,`player_id`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp13_guild_apps_status` ON `p9_wp13_guild_applications` (`guild_id`,`status`);--> statement-breakpoint
CREATE TABLE `p9_wp13_guild_techs` (
	`guild_id` text NOT NULL,
	`tech_id` integer NOT NULL,
	`level` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`guild_id`, `tech_id`),
	FOREIGN KEY (`guild_id`) REFERENCES `p9_wp13_guilds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `p9_wp13_guild_donations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`guild_id` text NOT NULL,
	`player_id` text NOT NULL,
	`resource` text NOT NULL,
	`amount` integer NOT NULL,
	`contribution` integer NOT NULL,
	`guild_exp` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`guild_id`) REFERENCES `p9_wp13_guilds`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp13_guild_donations_player` ON `p9_wp13_guild_donations` (`player_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp13_guild_donations_guild` ON `p9_wp13_guild_donations` (`guild_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `p9_wp13_claim_ledger` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`claim_type` text NOT NULL,
	`claim_key` text NOT NULL,
	`rewards_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp13_claims_unique` ON `p9_wp13_claim_ledger` (`player_id`,`claim_type`,`claim_key`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp13_claims_player` ON `p9_wp13_claim_ledger` (`player_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `p9_wp13_nation_cities` (
	`city_id` integer PRIMARY KEY NOT NULL,
	`map_id` integer NOT NULL,
	`owner_guild_id` text,
	`owner_player_id` text,
	`defense_current` integer DEFAULT 0 NOT NULL,
	`garrison` integer DEFAULT 0 NOT NULL,
	`capture_count` integer DEFAULT 0 NOT NULL,
	`captured_at` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `p9_wp13_nation_participants` (
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`contribution` integer DEFAULT 0 NOT NULL,
	`reputation` integer DEFAULT 0 NOT NULL,
	`wins` integer DEFAULT 0 NOT NULL,
	`losses` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `season_key`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp13_nation_participants_season` ON `p9_wp13_nation_participants` (`season_key`,`contribution`);--> statement-breakpoint
CREATE TABLE `p9_wp13_nation_marches` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`guild_id` text,
	`city_id` integer NOT NULL,
	`from_city_id` integer,
	`seed` integer NOT NULL,
	`won` integer NOT NULL,
	`attack_power` integer NOT NULL,
	`defense_power` integer NOT NULL,
	`contribution` integer DEFAULT 0 NOT NULL,
	`rewards_json` text NOT NULL,
	`request_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp13_marches_player_request` ON `p9_wp13_nation_marches` (`player_id`,`request_id`);--> statement-breakpoint
CREATE INDEX `idx_p9_wp13_marches_city` ON `p9_wp13_nation_marches` (`city_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `p9_wp13_ladder_profiles` (
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`score` integer DEFAULT 1000 NOT NULL,
	`wins` integer DEFAULT 0 NOT NULL,
	`losses` integer DEFAULT 0 NOT NULL,
	`streak` integer DEFAULT 0 NOT NULL,
	`best_streak` integer DEFAULT 0 NOT NULL,
	`matches_today` integer DEFAULT 0 NOT NULL,
	`last_match_date` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `season_key`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_p9_wp13_ladder_score` ON `p9_wp13_ladder_profiles` (`season_key`,`score`);--> statement-breakpoint
CREATE TABLE `p9_wp13_ladder_matches` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`opponent_id` text NOT NULL,
	`opponent_name` text NOT NULL,
	`opponent_kind` text DEFAULT 'BOT' NOT NULL,
	`seed` integer NOT NULL,
	`won` integer NOT NULL,
	`score_before` integer NOT NULL,
	`score_after` integer NOT NULL,
	`score_delta` integer NOT NULL,
	`rewards_json` text NOT NULL,
	`request_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp13_ladder_matches_request` ON `p9_wp13_ladder_matches` (`player_id`,`request_id`);--> statement-breakpoint
CREATE TABLE `p9_wp13_brawl_profiles` (
	`player_id` text NOT NULL,
	`date_key` text NOT NULL,
	`round_no` integer DEFAULT 0 NOT NULL,
	`wins` integer DEFAULT 0 NOT NULL,
	`streak` integer DEFAULT 0 NOT NULL,
	`best_streak` integer DEFAULT 0 NOT NULL,
	`score` integer DEFAULT 0 NOT NULL,
	`hearten_level` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT 0 NOT NULL,
	`win_claimed` integer DEFAULT 0 NOT NULL,
	`streak_claimed` integer DEFAULT 0 NOT NULL,
	`rank_claimed` integer DEFAULT 0 NOT NULL,
	`last_round_at` integer,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `date_key`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `p9_wp13_assault_profiles` (
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`max_level` integer DEFAULT 1 NOT NULL,
	`score` integer DEFAULT 0 NOT NULL,
	`stamina` integer DEFAULT 200 NOT NULL,
	`double_remaining` integer DEFAULT 0 NOT NULL,
	`battles_today` integer DEFAULT 0 NOT NULL,
	`last_reset_date` text,
	`claimed_daily_date` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `season_key`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `p9_wp13_assault_battles` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`level` integer NOT NULL,
	`boss` integer DEFAULT 0 NOT NULL,
	`seed` integer NOT NULL,
	`score_gained` integer NOT NULL,
	`doubled` integer DEFAULT 0 NOT NULL,
	`rewards_json` text NOT NULL,
	`request_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp13_assault_battles_request` ON `p9_wp13_assault_battles` (`player_id`,`request_id`);--> statement-breakpoint
CREATE TABLE `p9_wp13_pointrace_profiles` (
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`points` integer DEFAULT 0 NOT NULL,
	`wins` integer DEFAULT 0 NOT NULL,
	`losses` integer DEFAULT 0 NOT NULL,
	`fights_today` integer DEFAULT 0 NOT NULL,
	`refresh_used` integer DEFAULT 0 NOT NULL,
	`claimed_level` integer DEFAULT 0 NOT NULL,
	`last_fight_date` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `season_key`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `p9_wp13_pointrace_matches` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`opponent_id` text NOT NULL,
	`opponent_name` text NOT NULL,
	`seed` integer NOT NULL,
	`won` integer NOT NULL,
	`points_delta` integer NOT NULL,
	`rewards_json` text NOT NULL,
	`request_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p9_wp13_pointrace_matches_request` ON `p9_wp13_pointrace_matches` (`player_id`,`request_id`);--> statement-breakpoint
CREATE TABLE `p9_wp13_rescue_profiles` (
	`player_id` text NOT NULL,
	`date_key` text NOT NULL,
	`tokens_json` text DEFAULT '{"green":0,"blue":0,"purple":0,"orange":0}' NOT NULL,
	`cleared_json` text DEFAULT '[]' NOT NULL,
	`claimed_daily` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `date_key`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
