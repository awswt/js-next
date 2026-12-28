CREATE TABLE IF NOT EXISTS `player_building_monsters` (
	`player_id` text NOT NULL,
	`monster_id` text NOT NULL,
	`type` text NOT NULL DEFAULT '',
	`hp` integer NOT NULL DEFAULT 0,
	`max_hp` integer NOT NULL DEFAULT 0,
	`spawned_at` integer NOT NULL DEFAULT 0,
	`cleared_at` integer NOT NULL DEFAULT 0,
	`date_key` text NOT NULL DEFAULT '',
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `monster_id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wave6c_building_monsters_player` ON `player_building_monsters` (`player_id`, `date_key`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `player_friend_monster_assists` (
	`player_id` text NOT NULL,
	`friend_id` text NOT NULL,
	`date_key` text NOT NULL,
	`assists` integer NOT NULL DEFAULT 0,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `friend_id`, `date_key`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `guild_boss_state` (
	`guild_id` text NOT NULL,
	`campaign_id` integer NOT NULL,
	`boss_id` integer NOT NULL DEFAULT 0,
	`hp` integer NOT NULL DEFAULT 0,
	`max_hp` integer NOT NULL DEFAULT 0,
	`valid_until` integer NOT NULL DEFAULT 0,
	`last_refresh_at` integer NOT NULL DEFAULT 0,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`guild_id`, `campaign_id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `guild_boss_damage` (
	`guild_id` text NOT NULL,
	`campaign_id` integer NOT NULL,
	`player_id` text NOT NULL,
	`damage` integer NOT NULL DEFAULT 0,
	`hits` integer NOT NULL DEFAULT 0,
	`date_key` text NOT NULL DEFAULT '',
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`guild_id`, `campaign_id`, `player_id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wave6c_boss_damage_rank` ON `guild_boss_damage` (`guild_id`, `campaign_id`, `damage`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `guild_boss_records` (
	`id` text PRIMARY KEY NOT NULL,
	`guild_id` text NOT NULL,
	`campaign_id` integer NOT NULL,
	`player_id` text NOT NULL,
	`boss_id` integer NOT NULL DEFAULT 0,
	`damage` integer NOT NULL DEFAULT 0,
	`killed` integer NOT NULL DEFAULT 0,
	`report_json` text NOT NULL DEFAULT '{}',
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wave6c_boss_records_guild` ON `guild_boss_records` (`guild_id`, `campaign_id`, `created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `guild_boss_claims` (
	`guild_id` text NOT NULL,
	`campaign_id` integer NOT NULL,
	`player_id` text NOT NULL,
	`claim_kind` text NOT NULL,
	`claimed_at` integer NOT NULL,
	PRIMARY KEY(`guild_id`, `campaign_id`, `player_id`, `claim_kind`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `guild_tree_state` (
	`guild_id` text PRIMARY KEY NOT NULL,
	`level` integer NOT NULL DEFAULT 1,
	`growth` integer NOT NULL DEFAULT 0,
	`water_count` integer NOT NULL DEFAULT 0,
	`summon_ready_at` integer NOT NULL DEFAULT 0,
	`date_key` text NOT NULL DEFAULT '',
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `guild_tree_participants` (
	`guild_id` text NOT NULL,
	`player_id` text NOT NULL,
	`date_key` text NOT NULL,
	`water_times` integer NOT NULL DEFAULT 0,
	`summon_times` integer NOT NULL DEFAULT 0,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`guild_id`, `player_id`, `date_key`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `guild_lottery_draws` (
	`guild_id` text NOT NULL,
	`player_id` text NOT NULL,
	`date_key` text NOT NULL,
	`week_key` text NOT NULL DEFAULT '',
	`draws` integer NOT NULL DEFAULT 0,
	`week_draws` integer NOT NULL DEFAULT 0,
	`last_draw_at` integer NOT NULL DEFAULT 0,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`guild_id`, `player_id`, `date_key`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `guild_notices` (
	`id` text PRIMARY KEY NOT NULL,
	`guild_id` text NOT NULL,
	`kind` text NOT NULL DEFAULT 'notice',
	`player_id` text NOT NULL DEFAULT '',
	`payload_json` text NOT NULL DEFAULT '{}',
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wave6c_guild_notices_guild` ON `guild_notices` (`guild_id`, `created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `player_premium_quests` (
	`player_id` text NOT NULL,
	`quest_line` text NOT NULL,
	`step` integer NOT NULL DEFAULT 0,
	`gold_paid` integer NOT NULL DEFAULT 0,
	`gold_claims_json` text NOT NULL DEFAULT '[]',
	`claimed_at` integer NOT NULL DEFAULT 0,
	`date_key` text NOT NULL DEFAULT '',
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `quest_line`)
);
