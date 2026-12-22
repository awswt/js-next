CREATE TABLE `wp7_player_currencies` (
	`player_id` text NOT NULL,
	`currency` text NOT NULL,
	`amount` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `currency`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `wp7_shop_purchases` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`request_id` text NOT NULL,
	`shop_type` text NOT NULL,
	`offer_id` text NOT NULL,
	`quantity` integer DEFAULT 1 NOT NULL,
	`cost_json` text DEFAULT '[]' NOT NULL,
	`rewards_json` text DEFAULT '[]' NOT NULL,
	`result_json` text DEFAULT '{}' NOT NULL,
	`date_key` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_wp7_purchases_player_request` ON `wp7_shop_purchases` (`player_id`,`request_id`);--> statement-breakpoint
CREATE INDEX `idx_wp7_purchases_player_offer` ON `wp7_shop_purchases` (`player_id`,`shop_type`,`offer_id`,`date_key`);--> statement-breakpoint
CREATE TABLE `wp7_daily_counters` (
	`player_id` text NOT NULL,
	`date_key` text NOT NULL,
	`counter_key` text NOT NULL,
	`used` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`player_id`, `date_key`, `counter_key`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `wp7_mystery_shop_state` (
	`player_id` text PRIMARY KEY NOT NULL,
	`date_key` text NOT NULL,
	`refresh_count` integer DEFAULT 0 NOT NULL,
	`roll_seed` integer DEFAULT 0 NOT NULL,
	`special_day_offset` integer,
	`stock_json` text DEFAULT '[]' NOT NULL,
	`special_stock_json` text DEFAULT '[]' NOT NULL,
	`special_roll_seed` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `wp7_buyback` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`item_id` text NOT NULL,
	`quantity` integer DEFAULT 1 NOT NULL,
	`paid_copper` integer DEFAULT 0 NOT NULL,
	`back_price` integer DEFAULT 0 NOT NULL,
	`sold_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`bought_back_at` integer,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_wp7_buyback_player` ON `wp7_buyback` (`player_id`,`bought_back_at`,`expires_at`);--> statement-breakpoint
CREATE TABLE `wp7_god_collects` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`request_id` text NOT NULL,
	`date_key` text NOT NULL,
	`level` integer NOT NULL,
	`stone` integer DEFAULT 0 NOT NULL,
	`bonus_stone` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_wp7_god_collects_request` ON `wp7_god_collects` (`player_id`,`request_id`);--> statement-breakpoint
CREATE INDEX `idx_wp7_god_collects_player_date` ON `wp7_god_collects` (`player_id`,`date_key`);--> statement-breakpoint
CREATE TABLE `wp7_depot` (
	`player_id` text PRIMARY KEY NOT NULL,
	`purchased_tiers` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
