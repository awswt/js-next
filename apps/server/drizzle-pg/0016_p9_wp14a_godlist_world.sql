CREATE TABLE "p9_wp14a_god_list_state" (
	"player_id" text PRIMARY KEY NOT NULL,
	"slot_levels_json" text DEFAULT '{}' NOT NULL,
	"slot_equips_json" text DEFAULT '{}' NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14a_god_list_state" ADD CONSTRAINT "p9_wp14a_god_list_state_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TABLE "p9_wp14a_god_achievement_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"achievement_id" bigint NOT NULL,
	"claimed_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14a_god_achievement_claims" ADD CONSTRAINT "p9_wp14a_god_achievement_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp14a_god_claims_unique" ON "p9_wp14a_god_achievement_claims" USING btree ("player_id","achievement_id");--> statement-breakpoint
CREATE TABLE "p9_wp14a_world_city_state" (
	"city_id" bigint PRIMARY KEY NOT NULL,
	"owner_player_id" text,
	"owner_name" text,
	"occupied_at" bigint,
	"prosperity" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14a_world_city_state" ADD CONSTRAINT "p9_wp14a_world_city_state_owner_player_id_players_id_fk" FOREIGN KEY ("owner_player_id") REFERENCES "public"."players"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_p9_wp14a_world_city_owner" ON "p9_wp14a_world_city_state" USING btree ("owner_player_id");--> statement-breakpoint
CREATE TABLE "p9_wp14a_world_resource_state" (
	"resource_id" bigint PRIMARY KEY NOT NULL,
	"owner_player_id" text,
	"owner_name" text,
	"occupied_at" bigint,
	"last_collect_at" bigint,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14a_world_resource_state" ADD CONSTRAINT "p9_wp14a_world_resource_state_owner_player_id_players_id_fk" FOREIGN KEY ("owner_player_id") REFERENCES "public"."players"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_p9_wp14a_world_resource_owner" ON "p9_wp14a_world_resource_state" USING btree ("owner_player_id");--> statement-breakpoint
CREATE TABLE "p9_wp14a_world_daily" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"date_key" text NOT NULL,
	"patrol_count" bigint DEFAULT 0 NOT NULL,
	"occupy_count" bigint DEFAULT 0 NOT NULL,
	"plunder_count" bigint DEFAULT 0 NOT NULL,
	"resource_occupy_count" bigint DEFAULT 0 NOT NULL,
	"resource_collect_count" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14a_world_daily" ADD CONSTRAINT "p9_wp14a_world_daily_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp14a_world_daily_unique" ON "p9_wp14a_world_daily" USING btree ("player_id","date_key");--> statement-breakpoint
CREATE TABLE "p9_wp14a_convoy_state" (
	"player_id" text PRIMARY KEY NOT NULL,
	"last_reset_date" text,
	"status" text DEFAULT 'IDLE' NOT NULL,
	"run_id" text,
	"quality" bigint DEFAULT 1 NOT NULL,
	"route_segment" bigint DEFAULT 0 NOT NULL,
	"total_segments" bigint DEFAULT 16 NOT NULL,
	"auto" boolean DEFAULT false NOT NULL,
	"guarded" boolean DEFAULT false NOT NULL,
	"started_at" bigint,
	"ends_at" bigint,
	"cargo_copper" bigint DEFAULT 0 NOT NULL,
	"base_reward" bigint DEFAULT 0 NOT NULL,
	"daily_starts" bigint DEFAULT 0 NOT NULL,
	"daily_raids_done" bigint DEFAULT 0 NOT NULL,
	"daily_raids_received" bigint DEFAULT 0 NOT NULL,
	"total_runs" bigint DEFAULT 0 NOT NULL,
	"total_cargo_earned" bigint DEFAULT 0 NOT NULL,
	"last_refresh_at" bigint,
	"protect_until" bigint,
	"attack_cd_until" bigint,
	"defense_cd_until" bigint,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14a_convoy_state" ADD CONSTRAINT "p9_wp14a_convoy_state_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TABLE "p9_wp14a_convoy_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"run_id" text NOT NULL,
	"rewards_json" text NOT NULL,
	"claimed_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14a_convoy_claims" ADD CONSTRAINT "p9_wp14a_convoy_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp14a_convoy_claims_unique" ON "p9_wp14a_convoy_claims" USING btree ("player_id","run_id");--> statement-breakpoint
CREATE TABLE "p9_wp14a_convoy_rank_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"date_key" text NOT NULL,
	"rank" bigint NOT NULL,
	"rewards_json" text NOT NULL,
	"claimed_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14a_convoy_rank_claims" ADD CONSTRAINT "p9_wp14a_convoy_rank_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp14a_convoy_rank_claims_unique" ON "p9_wp14a_convoy_rank_claims" USING btree ("player_id","date_key");--> statement-breakpoint
CREATE TABLE "p9_wp14a_battle_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"attacker_player_id" text NOT NULL,
	"defender_player_id" text,
	"target_id" text NOT NULL,
	"attacker_won" boolean NOT NULL,
	"seed" bigint NOT NULL,
	"rewards_json" text DEFAULT '[]' NOT NULL,
	"report_json" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_p9_wp14a_reports_attacker" ON "p9_wp14a_battle_reports" USING btree ("attacker_player_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_p9_wp14a_reports_defender" ON "p9_wp14a_battle_reports" USING btree ("defender_player_id","created_at");
