CREATE TABLE `payment_order_intents` (
	`order_id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`product_kind` text NOT NULL,
	`product_ref_id` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`currency` text DEFAULT 'CNY' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`idempotency_key` text NOT NULL,
	`fulfilled_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p97_payment_orders_player_idem` ON `payment_order_intents` (`player_id`,`idempotency_key`);
--> statement-breakpoint
CREATE INDEX `idx_p97_payment_orders_player_created` ON `payment_order_intents` (`player_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_p97_payment_orders_status` ON `payment_order_intents` (`status`);
--> statement-breakpoint
CREATE TABLE `event_window_overrides` (
	`event_key` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`starts_at` integer,
	`ends_at` integer,
	`wave_id` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `player_recharge_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`order_id` text,
	`amount_cents` integer NOT NULL,
	`currency` text DEFAULT 'CNY' NOT NULL,
	`source` text NOT NULL,
	`product_kind` text NOT NULL,
	`product_ref_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`order_id`) REFERENCES `payment_order_intents`(`order_id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p97_recharge_player_idem` ON `player_recharge_ledger` (`player_id`,`idempotency_key`);
--> statement-breakpoint
CREATE INDEX `idx_p97_recharge_player_created` ON `player_recharge_ledger` (`player_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_p97_recharge_source` ON `player_recharge_ledger` (`source`);
--> statement-breakpoint
CREATE TABLE `player_limited_shop_purchases` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`shop_limit_id` integer NOT NULL,
	`item_id` integer NOT NULL,
	`request_id` text NOT NULL,
	`price_paid` integer NOT NULL,
	`rewards_json` text NOT NULL,
	`result_json` text NOT NULL,
	`purchased_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p97_limited_shop_player_wave_item` ON `player_limited_shop_purchases` (`player_id`,`shop_limit_id`,`item_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p97_limited_shop_player_request` ON `player_limited_shop_purchases` (`player_id`,`request_id`);
--> statement-breakpoint
CREATE INDEX `idx_p97_limited_shop_wave` ON `player_limited_shop_purchases` (`shop_limit_id`,`purchased_at`);
--> statement-breakpoint
CREATE TABLE `player_consume_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`amount` integer NOT NULL,
	`spend_kind` text NOT NULL,
	`product_kind` text DEFAULT 'consume' NOT NULL,
	`product_ref_id` text DEFAULT '' NOT NULL,
	`idempotency_key` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p97_consume_ledger_player_idem` ON `player_consume_ledger` (`player_id`,`idempotency_key`);
--> statement-breakpoint
CREATE INDEX `idx_p97_consume_ledger_player_created` ON `player_consume_ledger` (`player_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE `player_fund_state` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`fund_id` integer NOT NULL,
	`activated_by_order_id` text,
	`source` text NOT NULL,
	`purchased_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p97_fund_state_player_fund` ON `player_fund_state` (`player_id`,`fund_id`);
--> statement-breakpoint
CREATE INDEX `idx_p97_fund_state_player` ON `player_fund_state` (`player_id`);
--> statement-breakpoint
CREATE TABLE `player_event_tier_claims` (
	`id` text PRIMARY KEY NOT NULL,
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
CREATE UNIQUE INDEX `idx_p97_tier_claims_unique` ON `player_event_tier_claims` (`player_id`,`event_key`,`period_key`,`slot_key`);
--> statement-breakpoint
CREATE INDEX `idx_p97_tier_claims_player_event` ON `player_event_tier_claims` (`player_id`,`event_key`);
--> statement-breakpoint
CREATE TABLE `groupon_pools` (
	`id` text PRIMARY KEY NOT NULL,
	`groupon_type` integer NOT NULL,
	`period_key` text NOT NULL,
	`participant_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_p97_groupon_pool_type_period` ON `groupon_pools` (`groupon_type`,`period_key`);
--> statement-breakpoint
CREATE INDEX `idx_p97_groupon_pool_period` ON `groupon_pools` (`period_key`);
