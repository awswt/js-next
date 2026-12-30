CREATE TABLE IF NOT EXISTS `p9_wp13_nation_fame_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`chest_id` integer NOT NULL,
	`slots_json` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wp13_fame_sessions_player` ON `p9_wp13_nation_fame_sessions` (`player_id`, `season_key`, `status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_nation_fame_fragments` (
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`item_id` integer NOT NULL,
	`fragment_num` integer DEFAULT 0 NOT NULL,
	`fragment_max` integer DEFAULT 0 NOT NULL,
	`finished` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `season_key`, `item_id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_nation_phantom_state` (
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`phantom_times` integer DEFAULT 0 NOT NULL,
	`next_phantom_time` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `season_key`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_nation_phantoms` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`city_id` integer NOT NULL,
	`phantom_times_before` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`status` text DEFAULT 'active' NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wp13_phantoms_owner_city` ON `p9_wp13_nation_phantoms` (`owner_player_id`, `city_id`, `status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `p9_wp13_nation_event_bonus_claims` (
	`player_id` text NOT NULL,
	`season_key` text NOT NULL,
	`date_key` text NOT NULL,
	`event_id` integer NOT NULL,
	`bonus_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `season_key`, `date_key`, `event_id`, `bonus_id`)
);
