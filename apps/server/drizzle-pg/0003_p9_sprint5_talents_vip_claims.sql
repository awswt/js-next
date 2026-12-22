CREATE TABLE "player_main_hero_talents" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"form_id" text NOT NULL,
	"stars" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_main_hero_talents" ADD CONSTRAINT "player_main_hero_talents_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_player_main_hero_talents_unique" ON "player_main_hero_talents" USING btree ("player_id","form_id");--> statement-breakpoint
CREATE TABLE "player_main_hero_currencies" (
	"player_id" text PRIMARY KEY NOT NULL,
	"practice" bigint DEFAULT 200 NOT NULL,
	"divine_soul" bigint DEFAULT 50 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_main_hero_currencies" ADD CONSTRAINT "player_main_hero_currencies_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TABLE "vip_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"level" bigint NOT NULL,
	"kind" text NOT NULL,
	"claim_date_key" text NOT NULL,
	"claimed_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "vip_claims" ADD CONSTRAINT "vip_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_vip_claims_unique" ON "vip_claims" USING btree ("player_id","kind","claim_date_key");--> statement-breakpoint
CREATE INDEX "idx_vip_claims_player" ON "vip_claims" USING btree ("player_id","claimed_at");
