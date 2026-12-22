CREATE TABLE "p9_wp15_profiles" (
	"player_id" text PRIMARY KEY NOT NULL,
	"duel_permission" text DEFAULT 'EVERYONE' NOT NULL,
	"icon_id" text DEFAULT '2002' NOT NULL,
	"owned_icon_ids_json" text DEFAULT '["2000","2002"]' NOT NULL,
	"friend_ids_json" text DEFAULT '[]' NOT NULL,
	"guild_ids_json" text DEFAULT '[]' NOT NULL,
	"blocked_ids_json" text DEFAULT '[]' NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp15_profiles" ADD CONSTRAINT "p9_wp15_profiles_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "p9_wp15_duels" (
	"id" text PRIMARY KEY NOT NULL,
	"challenger_id" text NOT NULL,
	"target_id" text NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"challenger_formation_json" text NOT NULL,
	"target_formation_json" text,
	"first_mover_preference" text DEFAULT 'RANDOM' NOT NULL,
	"resolved_first_mover" text,
	"seed" bigint,
	"winner_side" text,
	"report_json" text,
	"challenger_replay_id" text,
	"target_replay_id" text,
	"rewards_json" text DEFAULT '[]' NOT NULL,
	"request_id" text,
	"status_reason" text,
	"repost_count" bigint DEFAULT 0 NOT NULL,
	"expires_at" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	"accepted_at" bigint,
	"finished_at" bigint
);
--> statement-breakpoint
ALTER TABLE "p9_wp15_duels" ADD CONSTRAINT "p9_wp15_duels_challenger_id_players_id_fk" FOREIGN KEY ("challenger_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "p9_wp15_duels" ADD CONSTRAINT "p9_wp15_duels_target_id_players_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp15_duels_challenger_request" ON "p9_wp15_duels" USING btree ("challenger_id","request_id");
--> statement-breakpoint
CREATE INDEX "idx_wp15_duels_challenger_created" ON "p9_wp15_duels" USING btree ("challenger_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_wp15_duels_target_created" ON "p9_wp15_duels" USING btree ("target_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_wp15_duels_status_expires" ON "p9_wp15_duels" USING btree ("status","expires_at");
--> statement-breakpoint
CREATE TABLE "p9_wp15_preset_matches" (
	"id" text PRIMARY KEY NOT NULL,
	"invite_code" text NOT NULL,
	"host_id" text NOT NULL,
	"guest_id" text,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"host_preset_ids_json" text DEFAULT '[]' NOT NULL,
	"guest_preset_ids_json" text DEFAULT '[]' NOT NULL,
	"host_formation_json" text DEFAULT '[]' NOT NULL,
	"guest_formation_json" text DEFAULT '[]' NOT NULL,
	"host_dice" bigint,
	"guest_dice" bigint,
	"first_mover" text,
	"seed" bigint,
	"winner_side" text,
	"report_json" text,
	"host_replay_id" text,
	"guest_replay_id" text,
	"host_rewards_json" text DEFAULT '[]' NOT NULL,
	"guest_rewards_json" text DEFAULT '[]' NOT NULL,
	"host_request_id" text,
	"guest_request_id" text,
	"expires_at" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	"finished_at" bigint
);
--> statement-breakpoint
ALTER TABLE "p9_wp15_preset_matches" ADD CONSTRAINT "p9_wp15_preset_matches_host_id_players_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "p9_wp15_preset_matches" ADD CONSTRAINT "p9_wp15_preset_matches_guest_id_players_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp15_preset_matches_invite_code" ON "p9_wp15_preset_matches" USING btree ("invite_code");
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp15_preset_matches_host_request" ON "p9_wp15_preset_matches" USING btree ("host_id","host_request_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp15_preset_matches_guest_request" ON "p9_wp15_preset_matches" USING btree ("guest_id","guest_request_id");
--> statement-breakpoint
CREATE INDEX "idx_wp15_preset_matches_host_created" ON "p9_wp15_preset_matches" USING btree ("host_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_wp15_preset_matches_guest_created" ON "p9_wp15_preset_matches" USING btree ("guest_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_wp15_preset_matches_status_expires" ON "p9_wp15_preset_matches" USING btree ("status","expires_at");
--> statement-breakpoint
CREATE TABLE "p9_wp15_statue_worship" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"cycle_key" text NOT NULL,
	"statue_id" text NOT NULL,
	"building_id" bigint NOT NULL,
	"mode" text NOT NULL,
	"reward_json" text NOT NULL,
	"player_day_seq" bigint NOT NULL,
	"statue_cycle_seq" bigint NOT NULL,
	"request_id" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp15_statue_worship" ADD CONSTRAINT "p9_wp15_statue_worship_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp15_worship_player_request" ON "p9_wp15_statue_worship" USING btree ("player_id","request_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp15_worship_player_cycle_seq" ON "p9_wp15_statue_worship" USING btree ("player_id","cycle_key","player_day_seq");
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp15_worship_statue_cycle_seq" ON "p9_wp15_statue_worship" USING btree ("cycle_key","statue_id","statue_cycle_seq");
--> statement-breakpoint
CREATE INDEX "idx_wp15_worship_player_cycle" ON "p9_wp15_statue_worship" USING btree ("player_id","cycle_key");
--> statement-breakpoint
CREATE INDEX "idx_wp15_worship_statue_cycle" ON "p9_wp15_statue_worship" USING btree ("cycle_key","statue_id");
--> statement-breakpoint
CREATE TABLE "p9_wp15_report_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"report_id" text NOT NULL,
	"player_id" text NOT NULL,
	"favorite" boolean DEFAULT false NOT NULL,
	"visibility" text DEFAULT 'PRIVATE' NOT NULL,
	"share_token" text,
	"share_expires_at" bigint,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp15_report_links" ADD CONSTRAINT "p9_wp15_report_links_report_id_battle_replays_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."battle_replays"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "p9_wp15_report_links" ADD CONSTRAINT "p9_wp15_report_links_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp15_report_links_report_player" ON "p9_wp15_report_links" USING btree ("report_id","player_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp15_report_links_share_token" ON "p9_wp15_report_links" USING btree ("share_token");
--> statement-breakpoint
CREATE INDEX "idx_wp15_report_links_player_favorite" ON "p9_wp15_report_links" USING btree ("player_id","favorite");
--> statement-breakpoint
CREATE INDEX "idx_wp15_report_links_visibility_expires" ON "p9_wp15_report_links" USING btree ("visibility","share_expires_at");
