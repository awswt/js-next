CREATE TABLE "wp7_player_currencies" (
	"player_id" text NOT NULL,
	"currency" text NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("player_id","currency")
);
--> statement-breakpoint
ALTER TABLE "wp7_player_currencies" ADD CONSTRAINT "wp7_player_currencies_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TABLE "wp7_shop_purchases" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"request_id" text NOT NULL,
	"shop_type" text NOT NULL,
	"offer_id" text NOT NULL,
	"quantity" bigint DEFAULT 1 NOT NULL,
	"cost_json" text DEFAULT '[]' NOT NULL,
	"rewards_json" text DEFAULT '[]' NOT NULL,
	"result_json" text DEFAULT '{}' NOT NULL,
	"date_key" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wp7_shop_purchases" ADD CONSTRAINT "wp7_shop_purchases_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp7_purchases_player_request" ON "wp7_shop_purchases" USING btree ("player_id","request_id");--> statement-breakpoint
CREATE INDEX "idx_wp7_purchases_player_offer" ON "wp7_shop_purchases" USING btree ("player_id","shop_type","offer_id","date_key");--> statement-breakpoint
CREATE TABLE "wp7_daily_counters" (
	"player_id" text NOT NULL,
	"date_key" text NOT NULL,
	"counter_key" text NOT NULL,
	"used" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	PRIMARY KEY("player_id","date_key","counter_key")
);
--> statement-breakpoint
ALTER TABLE "wp7_daily_counters" ADD CONSTRAINT "wp7_daily_counters_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TABLE "wp7_mystery_shop_state" (
	"player_id" text PRIMARY KEY NOT NULL,
	"date_key" text NOT NULL,
	"refresh_count" bigint DEFAULT 0 NOT NULL,
	"roll_seed" bigint DEFAULT 0 NOT NULL,
	"special_day_offset" bigint,
	"stock_json" text DEFAULT '[]' NOT NULL,
	"special_stock_json" text DEFAULT '[]' NOT NULL,
	"special_roll_seed" bigint,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wp7_mystery_shop_state" ADD CONSTRAINT "wp7_mystery_shop_state_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TABLE "wp7_buyback" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"item_id" text NOT NULL,
	"quantity" bigint DEFAULT 1 NOT NULL,
	"paid_copper" bigint DEFAULT 0 NOT NULL,
	"back_price" bigint DEFAULT 0 NOT NULL,
	"sold_at" bigint NOT NULL,
	"expires_at" bigint NOT NULL,
	"bought_back_at" bigint
);
--> statement-breakpoint
ALTER TABLE "wp7_buyback" ADD CONSTRAINT "wp7_buyback_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_wp7_buyback_player" ON "wp7_buyback" USING btree ("player_id","bought_back_at","expires_at");--> statement-breakpoint
CREATE TABLE "wp7_god_collects" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"request_id" text NOT NULL,
	"date_key" text NOT NULL,
	"level" bigint NOT NULL,
	"stone" bigint DEFAULT 0 NOT NULL,
	"bonus_stone" bigint DEFAULT 0 NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wp7_god_collects" ADD CONSTRAINT "wp7_god_collects_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp7_god_collects_request" ON "wp7_god_collects" USING btree ("player_id","request_id");--> statement-breakpoint
CREATE INDEX "idx_wp7_god_collects_player_date" ON "wp7_god_collects" USING btree ("player_id","date_key");--> statement-breakpoint
CREATE TABLE "wp7_depot" (
	"player_id" text PRIMARY KEY NOT NULL,
	"purchased_tiers" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wp7_depot" ADD CONSTRAINT "wp7_depot_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
