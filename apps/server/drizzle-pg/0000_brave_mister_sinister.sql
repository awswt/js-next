CREATE TABLE "arena_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"claim_date" text NOT NULL,
	"rank" bigint NOT NULL,
	"rewards_json" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "arena_npc_ranks" (
	"npc_id" text PRIMARY KEY NOT NULL,
	"rank" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "arena_npc_ranks_rank_unique" UNIQUE("rank")
);
--> statement-breakpoint
CREATE TABLE "arena_rankings" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"rank" bigint NOT NULL,
	"defense_formation_json" text DEFAULT '[]' NOT NULL,
	"combat_power" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "arena_rankings_player_id_unique" UNIQUE("player_id")
);
--> statement-breakpoint
CREATE TABLE "battle_replays" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"opponent_id" text,
	"mode" text NOT NULL,
	"stage_id" text,
	"seed" bigint NOT NULL,
	"won" boolean NOT NULL,
	"report_json" text NOT NULL,
	"rewards_json" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"channel" text NOT NULL,
	"sender_id" text NOT NULL,
	"sender_name" text NOT NULL,
	"content" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_amulets" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"amulet_id" text NOT NULL,
	"equipped_hero_id" text,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_buildings" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"building_type" text NOT NULL,
	"level" bigint DEFAULT 1 NOT NULL,
	"last_collected_at" bigint NOT NULL,
	"upgrade_finish_at" bigint,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_campaign" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"stage_id" text NOT NULL,
	"stars" bigint DEFAULT 0 NOT NULL,
	"cleared_at" bigint,
	"daily_attempts" bigint DEFAULT 0 NOT NULL,
	"clears" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_city_events" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"template_id" text NOT NULL,
	"event_type" text NOT NULL,
	"pos_x" double precision NOT NULL,
	"pos_z" double precision NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"rewards_json" text NOT NULL,
	"payload_json" text NOT NULL,
	"created_at" bigint NOT NULL,
	"expires_at" bigint NOT NULL,
	"finished_at" bigint
);
--> statement-breakpoint
CREATE TABLE "player_equipment" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"item_id" text NOT NULL,
	"enhance_level" bigint DEFAULT 0 NOT NULL,
	"extra_stats_json" text DEFAULT '[]' NOT NULL,
	"equipped_hero_id" text,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_formations" (
	"player_id" text PRIMARY KEY NOT NULL,
	"slot0" text,
	"slot1" text,
	"slot2" text,
	"slot3" text,
	"slot4" text,
	"slot5" text,
	"slot6" text,
	"slot7" text,
	"slot8" text,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_fragments" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"template_id" text NOT NULL,
	"quantity" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_heroes" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"template_id" text NOT NULL,
	"level" bigint DEFAULT 1 NOT NULL,
	"star" bigint DEFAULT 1 NOT NULL,
	"exp" bigint DEFAULT 0 NOT NULL,
	"is_main_hero" boolean DEFAULT false NOT NULL,
	"equipment_json" text DEFAULT '{}' NOT NULL,
	"amulet_id" text,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_inventory" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"item_id" text NOT NULL,
	"quantity" bigint DEFAULT 0 NOT NULL,
	"enhance_level" bigint DEFAULT 0 NOT NULL,
	"extra_stats_json" text DEFAULT '{}' NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_maze" (
	"player_id" text PRIMARY KEY NOT NULL,
	"date_key" text NOT NULL,
	"seed" bigint NOT NULL,
	"state_json" text NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_tech_spirit" (
	"player_id" text PRIMARY KEY NOT NULL,
	"tech_levels_json" text DEFAULT '{}' NOT NULL,
	"star_spirit_nodes_json" text DEFAULT '{}' NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_welfare" (
	"player_id" text PRIMARY KEY NOT NULL,
	"claimed_achievement_ids_json" text DEFAULT '[]' NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_yabiao" (
	"player_id" text PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'IDLE' NOT NULL,
	"quality_id" text,
	"started_at" bigint,
	"ends_at" bigint,
	"reward_copper" bigint DEFAULT 0 NOT NULL,
	"last_reset_date" text,
	"escorts_started_today" bigint DEFAULT 0 NOT NULL,
	"raids_done_today" bigint DEFAULT 0 NOT NULL,
	"raids_received_today" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"level" bigint DEFAULT 1 NOT NULL,
	"exp" bigint DEFAULT 0 NOT NULL,
	"vip_level" bigint DEFAULT 0 NOT NULL,
	"copper" bigint DEFAULT 0 NOT NULL,
	"gold" bigint DEFAULT 0 NOT NULL,
	"spirit" bigint DEFAULT 0 NOT NULL,
	"stamina" bigint DEFAULT 0 NOT NULL,
	"max_stamina" bigint DEFAULT 120 NOT NULL,
	"friendship" bigint DEFAULT 0 NOT NULL,
	"combat_power" bigint DEFAULT 0 NOT NULL,
	"last_stamina_at" bigint NOT NULL,
	"checkin_streak" bigint DEFAULT 0 NOT NULL,
	"last_checkin_date" text,
	"main_stage_id" text,
	"fairy_id" text,
	"recruit_state_json" text DEFAULT '{}' NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "players_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"password_hash" text,
	"is_guest" boolean DEFAULT true NOT NULL,
	"created_at" bigint NOT NULL,
	"last_login_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "arena_claims" ADD CONSTRAINT "arena_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "arena_rankings" ADD CONSTRAINT "arena_rankings_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "battle_replays" ADD CONSTRAINT "battle_replays_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_id_players_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_amulets" ADD CONSTRAINT "player_amulets_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_buildings" ADD CONSTRAINT "player_buildings_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_campaign" ADD CONSTRAINT "player_campaign_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_city_events" ADD CONSTRAINT "player_city_events_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_equipment" ADD CONSTRAINT "player_equipment_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_formations" ADD CONSTRAINT "player_formations_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_formations" ADD CONSTRAINT "player_formations_slot0_player_heroes_id_fk" FOREIGN KEY ("slot0") REFERENCES "public"."player_heroes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_formations" ADD CONSTRAINT "player_formations_slot1_player_heroes_id_fk" FOREIGN KEY ("slot1") REFERENCES "public"."player_heroes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_formations" ADD CONSTRAINT "player_formations_slot2_player_heroes_id_fk" FOREIGN KEY ("slot2") REFERENCES "public"."player_heroes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_formations" ADD CONSTRAINT "player_formations_slot3_player_heroes_id_fk" FOREIGN KEY ("slot3") REFERENCES "public"."player_heroes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_formations" ADD CONSTRAINT "player_formations_slot4_player_heroes_id_fk" FOREIGN KEY ("slot4") REFERENCES "public"."player_heroes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_formations" ADD CONSTRAINT "player_formations_slot5_player_heroes_id_fk" FOREIGN KEY ("slot5") REFERENCES "public"."player_heroes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_formations" ADD CONSTRAINT "player_formations_slot6_player_heroes_id_fk" FOREIGN KEY ("slot6") REFERENCES "public"."player_heroes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_formations" ADD CONSTRAINT "player_formations_slot7_player_heroes_id_fk" FOREIGN KEY ("slot7") REFERENCES "public"."player_heroes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_formations" ADD CONSTRAINT "player_formations_slot8_player_heroes_id_fk" FOREIGN KEY ("slot8") REFERENCES "public"."player_heroes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_fragments" ADD CONSTRAINT "player_fragments_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_heroes" ADD CONSTRAINT "player_heroes_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_inventory" ADD CONSTRAINT "player_inventory_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_maze" ADD CONSTRAINT "player_maze_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_tech_spirit" ADD CONSTRAINT "player_tech_spirit_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_welfare" ADD CONSTRAINT "player_welfare_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_yabiao" ADD CONSTRAINT "player_yabiao_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_arena_claims_player_date" ON "arena_claims" USING btree ("player_id","claim_date");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_arena_rank" ON "arena_rankings" USING btree ("rank");--> statement-breakpoint
CREATE INDEX "idx_arena_power" ON "arena_rankings" USING btree ("combat_power");--> statement-breakpoint
CREATE INDEX "idx_replays_player_created" ON "battle_replays" USING btree ("player_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_replays_player_stage" ON "battle_replays" USING btree ("player_id","stage_id");--> statement-breakpoint
CREATE INDEX "idx_chat_channel_created" ON "chat_messages" USING btree ("channel","created_at");--> statement-breakpoint
CREATE INDEX "idx_amulets_player" ON "player_amulets" USING btree ("player_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_buildings_player_type" ON "player_buildings" USING btree ("player_id","building_type");--> statement-breakpoint
CREATE INDEX "idx_buildings_player_upgrade" ON "player_buildings" USING btree ("player_id","upgrade_finish_at");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_campaign_player_stage" ON "player_campaign" USING btree ("player_id","stage_id");--> statement-breakpoint
CREATE INDEX "idx_campaign_player_cleared" ON "player_campaign" USING btree ("player_id","cleared_at");--> statement-breakpoint
CREATE INDEX "idx_city_events_player_status" ON "player_city_events" USING btree ("player_id","status");--> statement-breakpoint
CREATE INDEX "idx_city_events_player_expires" ON "player_city_events" USING btree ("player_id","expires_at");--> statement-breakpoint
CREATE INDEX "idx_equipment_player" ON "player_equipment" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "idx_equipment_hero" ON "player_equipment" USING btree ("player_id","equipped_hero_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_fragments_player_template" ON "player_fragments" USING btree ("player_id","template_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_heroes_player_template" ON "player_heroes" USING btree ("player_id","template_id");--> statement-breakpoint
CREATE INDEX "idx_heroes_player_main" ON "player_heroes" USING btree ("player_id","is_main_hero");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_inventory_player_item" ON "player_inventory" USING btree ("player_id","item_id","enhance_level");--> statement-breakpoint
CREATE INDEX "idx_inventory_player" ON "player_inventory" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "idx_players_user" ON "players" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_users_username" ON "users" USING btree ("username");