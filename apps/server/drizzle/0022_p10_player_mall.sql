CREATE TABLE `player_mall_purchases` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`good_id` text NOT NULL,
	`period_key` text NOT NULL,
	`quantity` integer NOT NULL,
	`price_currency` text NOT NULL,
	`total_cost` integer NOT NULL,
	`rewards_json` text NOT NULL,
	`result_json` text NOT NULL,
	`request_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_mall_purchases_player_req` ON `player_mall_purchases` (`player_id`,`request_id`);
--> statement-breakpoint
CREATE INDEX `idx_mall_purchases_player_good_period` ON `player_mall_purchases` (`player_id`,`good_id`,`period_key`);
--> statement-breakpoint
CREATE TABLE `player_privilege_cards` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`card_type` text NOT NULL,
	`expires_at` integer NOT NULL,
	`last_claim_date` text,
	`source` text DEFAULT 'purchase' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_privilege_cards_player_type` ON `player_privilege_cards` (`player_id`,`card_type`);
--> statement-breakpoint
CREATE TABLE `player_egg_state` (
	`player_id` text PRIMARY KEY NOT NULL,
	`pity_counter` integer DEFAULT 0 NOT NULL,
	`total_draws` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `player_egg_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`request_id` text NOT NULL,
	`draw_index` integer NOT NULL,
	`pool_item_id` text NOT NULL,
	`label` text NOT NULL,
	`rarity` text NOT NULL,
	`is_grand_prize` integer DEFAULT false NOT NULL,
	`pity_triggered` integer DEFAULT false NOT NULL,
	`rewards_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_egg_logs_player_created` ON `player_egg_logs` (`player_id`,`created_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_egg_logs_player_req_idx` ON `player_egg_logs` (`player_id`,`request_id`,`draw_index`);
--> statement-breakpoint
CREATE INDEX `idx_egg_logs_grand_created` ON `player_egg_logs` (`is_grand_prize`,`created_at`);
--> statement-breakpoint
CREATE TABLE `player_crown_applications` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`player_name` text NOT NULL,
	`requested_title` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`review_note` text,
	`reviewed_by` text,
	`reviewed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_crown_apps_status_created` ON `player_crown_applications` (`status`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_crown_apps_player` ON `player_crown_applications` (`player_id`,`created_at`);
