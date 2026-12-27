CREATE TABLE IF NOT EXISTS `p9_wp13_nation_profiles` (
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`resource` integer DEFAULT 0 NOT NULL,
	`resource_at` integer NOT NULL,
	`station_city_id` integer,
	`moving_to_city_id` integer,
	`move_from_city_id` integer,
	`move_arrive_at` integer,
	`awaiting_revive` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `season_key`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_nation_cards` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`card_id` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_nation_card_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`card_id` integer NOT NULL,
	`action` text NOT NULL,
	`city_id` integer,
	`detail_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_nation_event_scores` (
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`date_key` text NOT NULL,
	`event_id` integer NOT NULL,
	`contribution` integer DEFAULT 0 NOT NULL,
	`kills` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `season_key`, `date_key`, `event_id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_assault_runtime` (
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`stamina_at` integer NOT NULL,
	`layer` integer DEFAULT 1 NOT NULL,
	`strongholds_cleared` integer DEFAULT 0 NOT NULL,
	`dead_heroes_json` text DEFAULT '[]' NOT NULL,
	`refresh_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `season_key`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_teamfight_profiles` (
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`side` integer NOT NULL,
	`guild_id` text,
	`with_guild` integer DEFAULT 0 NOT NULL,
	`station_city_id` integer NOT NULL,
	`moving_to_city_id` integer,
	`move_arrive_at` integer,
	`status` integer DEFAULT 0 NOT NULL,
	`status_until` integer,
	`mined_count` integer DEFAULT 0 NOT NULL,
	`signed_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `season_key`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_teamfight_cities` (
	`season_key` text NOT NULL,
	`city_id` integer NOT NULL,
	`owner_side` integer NOT NULL,
	`owner_player_id` text,
	`garrison` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`season_key`, `city_id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_teamfight_side_stats` (
	`season_key` text NOT NULL,
	`side` integer NOT NULL,
	`resource` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`season_key`, `side`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_teamfight_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`command` integer NOT NULL,
	`city_id` integer,
	`detail_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_craft_contexts` (
	`season_key` text NOT NULL,
	`match_type` integer NOT NULL,
	`status` integer DEFAULT 6 NOT NULL,
	`turn` integer DEFAULT 0 NOT NULL,
	`round` integer DEFAULT 0 NOT NULL,
	`idcraft` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`season_key`, `match_type`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_craft_supports` (
	`id` text PRIMARY KEY NOT NULL,
	`season_key` text NOT NULL,
	`match_type` integer NOT NULL,
	`player_id` text NOT NULL,
	`target_player_id` text NOT NULL,
	`target_name` text NOT NULL,
	`craft_type` integer NOT NULL,
	`turn` integer NOT NULL,
	`battle_status` integer NOT NULL,
	`money_bonus` integer NOT NULL,
	`diamond_bonus` integer NOT NULL,
	`idcraft` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	UNIQUE(`season_key`, `match_type`, `player_id`, `turn`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wp13_craft_support_target` ON `p9_wp13_craft_supports` (`season_key`, `match_type`, `target_player_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_craft_signups` (
	`season_key` text NOT NULL,
	`match_type` integer NOT NULL,
	`player_id` text NOT NULL,
	`battle_score` integer DEFAULT 0 NOT NULL,
	`battle_initiative` integer DEFAULT 0 NOT NULL,
	`general_count` integer DEFAULT 0 NOT NULL,
	`formation_json` text DEFAULT '[]' NOT NULL,
	`request_id` text,
	`signed_at` integer NOT NULL,
	`legion_at` integer,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`season_key`, `match_type`, `player_id`)
);
