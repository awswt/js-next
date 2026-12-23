CREATE TABLE "payment_order_intents" (
	"order_id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"product_kind" text NOT NULL,
	"product_ref_id" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"currency" text DEFAULT 'CNY' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"idempotency_key" text NOT NULL,
	"fulfilled_at" bigint,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payment_order_intents" ADD CONSTRAINT "payment_order_intents_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p97_payment_orders_player_idem" ON "payment_order_intents" USING btree ("player_id","idempotency_key");
--> statement-breakpoint
CREATE INDEX "idx_p97_payment_orders_player_created" ON "payment_order_intents" USING btree ("player_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_p97_payment_orders_status" ON "payment_order_intents" USING btree ("status");
--> statement-breakpoint
CREATE TABLE "event_window_overrides" (
	"event_key" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"starts_at" bigint,
	"ends_at" bigint,
	"wave_id" text,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_recharge_ledger" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"order_id" text,
	"amount_cents" integer NOT NULL,
	"currency" text DEFAULT 'CNY' NOT NULL,
	"source" text NOT NULL,
	"product_kind" text NOT NULL,
	"product_ref_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_recharge_ledger" ADD CONSTRAINT "player_recharge_ledger_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "player_recharge_ledger" ADD CONSTRAINT "player_recharge_ledger_order_id_payment_order_intents_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."payment_order_intents"("order_id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p97_recharge_player_idem" ON "player_recharge_ledger" USING btree ("player_id","idempotency_key");
--> statement-breakpoint
CREATE INDEX "idx_p97_recharge_player_created" ON "player_recharge_ledger" USING btree ("player_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_p97_recharge_source" ON "player_recharge_ledger" USING btree ("source");
--> statement-breakpoint
CREATE TABLE "player_limited_shop_purchases" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"shop_limit_id" bigint NOT NULL,
	"item_id" bigint NOT NULL,
	"request_id" text NOT NULL,
	"price_paid" bigint NOT NULL,
	"rewards_json" text NOT NULL,
	"result_json" text NOT NULL,
	"purchased_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_limited_shop_purchases" ADD CONSTRAINT "player_limited_shop_purchases_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p97_limited_shop_player_wave_item" ON "player_limited_shop_purchases" USING btree ("player_id","shop_limit_id","item_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p97_limited_shop_player_request" ON "player_limited_shop_purchases" USING btree ("player_id","request_id");
--> statement-breakpoint
CREATE INDEX "idx_p97_limited_shop_wave" ON "player_limited_shop_purchases" USING btree ("shop_limit_id","purchased_at");
--> statement-breakpoint
CREATE TABLE "player_consume_ledger" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"amount" bigint NOT NULL,
	"spend_kind" text NOT NULL,
	"product_kind" text DEFAULT 'consume' NOT NULL,
	"product_ref_id" text DEFAULT '' NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_consume_ledger" ADD CONSTRAINT "player_consume_ledger_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p97_consume_ledger_player_idem" ON "player_consume_ledger" USING btree ("player_id","idempotency_key");
--> statement-breakpoint
CREATE INDEX "idx_p97_consume_ledger_player_created" ON "player_consume_ledger" USING btree ("player_id","created_at");
--> statement-breakpoint
CREATE TABLE "player_fund_state" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"fund_id" bigint NOT NULL,
	"activated_by_order_id" text,
	"source" text NOT NULL,
	"purchased_at" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_fund_state" ADD CONSTRAINT "player_fund_state_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p97_fund_state_player_fund" ON "player_fund_state" USING btree ("player_id","fund_id");
--> statement-breakpoint
CREATE INDEX "idx_p97_fund_state_player" ON "player_fund_state" USING btree ("player_id");
--> statement-breakpoint
CREATE TABLE "player_event_tier_claims" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"event_key" text NOT NULL,
	"period_key" text NOT NULL,
	"slot_key" text NOT NULL,
	"source_table" text NOT NULL,
	"raw_rewards_json" text NOT NULL,
	"applied_rewards_json" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_event_tier_claims" ADD CONSTRAINT "player_event_tier_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p97_tier_claims_unique" ON "player_event_tier_claims" USING btree ("player_id","event_key","period_key","slot_key");
--> statement-breakpoint
CREATE INDEX "idx_p97_tier_claims_player_event" ON "player_event_tier_claims" USING btree ("player_id","event_key");
--> statement-breakpoint
CREATE TABLE "groupon_pools" (
	"id" text PRIMARY KEY NOT NULL,
	"groupon_type" bigint NOT NULL,
	"period_key" text NOT NULL,
	"participant_count" bigint DEFAULT 0 NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p97_groupon_pool_type_period" ON "groupon_pools" USING btree ("groupon_type","period_key");
--> statement-breakpoint
CREATE INDEX "idx_p97_groupon_pool_period" ON "groupon_pools" USING btree ("period_key");
