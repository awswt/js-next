CREATE TABLE "player_general_book" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"book_id" text NOT NULL,
	"deployed_slot" bigint,
	"acquired_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_general_book" ADD CONSTRAINT "player_general_book_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_general_book_player_book" ON "player_general_book" USING btree ("player_id","book_id");
--> statement-breakpoint
CREATE INDEX "idx_general_book_player_slot" ON "player_general_book" USING btree ("player_id","deployed_slot");
--> statement-breakpoint
CREATE TABLE "player_general_star" (
	"player_id" text PRIMARY KEY NOT NULL,
	"star_level" bigint DEFAULT 0 NOT NULL,
	"star_exp" bigint DEFAULT 0 NOT NULL,
	"daily_date_key" text DEFAULT '' NOT NULL,
	"daily_used" bigint DEFAULT 0 NOT NULL,
	"refresh_used" bigint DEFAULT 0 NOT NULL,
	"pool_json" text DEFAULT '[]' NOT NULL,
	"selected_pool_id" text,
	"active_challenge_json" text DEFAULT 'null' NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_general_star" ADD CONSTRAINT "player_general_star_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "player_shengjie_cards" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"template_id" text NOT NULL,
	"upgrade_id" bigint NOT NULL,
	"source" text DEFAULT 'free' NOT NULL,
	"acquired_date_key" text DEFAULT '' NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_shengjie_cards" ADD CONSTRAINT "player_shengjie_cards_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_shengjie_cards_player_instance" ON "player_shengjie_cards" USING btree ("player_id","id");
--> statement-breakpoint
CREATE INDEX "idx_shengjie_cards_player_template" ON "player_shengjie_cards" USING btree ("player_id","template_id");
--> statement-breakpoint
CREATE INDEX "idx_shengjie_cards_player_date" ON "player_shengjie_cards" USING btree ("player_id","acquired_date_key");
--> statement-breakpoint
CREATE TABLE "player_divine_general" (
	"player_id" text PRIMARY KEY NOT NULL,
	"level" bigint DEFAULT 1 NOT NULL,
	"exp" bigint DEFAULT 0 NOT NULL,
	"skill_points" bigint DEFAULT 0 NOT NULL,
	"soul" bigint DEFAULT 0 NOT NULL,
	"owned_nodes_json" text DEFAULT '[]' NOT NULL,
	"completed_quests_json" text DEFAULT '{}' NOT NULL,
	"last_reset_date" text DEFAULT '' NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_divine_general" ADD CONSTRAINT "player_divine_general_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "player_general_upgrades" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"general_id" text NOT NULL,
	"level" bigint DEFAULT 1 NOT NULL,
	"exp" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_general_upgrades" ADD CONSTRAINT "player_general_upgrades_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_general_upgrades_player_general" ON "player_general_upgrades" USING btree ("player_id","general_id");
--> statement-breakpoint
CREATE TABLE "player_book_copy" (
	"player_id" text PRIMARY KEY NOT NULL,
	"date_key" text DEFAULT '' NOT NULL,
	"free_used" bigint DEFAULT 0 NOT NULL,
	"last_free_at" bigint,
	"queue_json" text DEFAULT '[]' NOT NULL,
	"scrolls" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_book_copy" ADD CONSTRAINT "player_book_copy_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
