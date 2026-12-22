CREATE TABLE "p9_wp13_guilds" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"tag" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"leader_player_id" text NOT NULL,
	"join_policy" text DEFAULT 'OPEN' NOT NULL,
	"level" bigint DEFAULT 1 NOT NULL,
	"exp" bigint DEFAULT 0 NOT NULL,
	"contribution" bigint DEFAULT 0 NOT NULL,
	"reputation" bigint DEFAULT 0 NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_guilds" ADD CONSTRAINT "p9_wp13_guilds_leader_player_id_players_id_fk" FOREIGN KEY ("leader_player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp13_guilds_name_key" ON "p9_wp13_guilds" USING btree ("name_key");--> statement-breakpoint
CREATE INDEX "idx_p9_wp13_guilds_ranking" ON "p9_wp13_guilds" USING btree ("level","exp","reputation");--> statement-breakpoint
CREATE TABLE "p9_wp13_guild_members" (
	"guild_id" text NOT NULL,
	"player_id" text NOT NULL,
	"role" text DEFAULT 'MEMBER' NOT NULL,
	"contribution" bigint DEFAULT 0 NOT NULL,
	"donations_today" bigint DEFAULT 0 NOT NULL,
	"last_donate_date" text,
	"joined_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "p9_wp13_guild_members_pk" PRIMARY KEY("guild_id","player_id")
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_guild_members" ADD CONSTRAINT "p9_wp13_guild_members_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "p9_wp13_guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "p9_wp13_guild_members" ADD CONSTRAINT "p9_wp13_guild_members_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp13_guild_members_player" ON "p9_wp13_guild_members" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "idx_p9_wp13_guild_members_guild" ON "p9_wp13_guild_members" USING btree ("guild_id","role");--> statement-breakpoint
CREATE TABLE "p9_wp13_guild_applications" (
	"id" text PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"player_id" text NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"created_at" bigint NOT NULL,
	"resolved_at" bigint
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_guild_applications" ADD CONSTRAINT "p9_wp13_guild_applications_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "p9_wp13_guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "p9_wp13_guild_applications" ADD CONSTRAINT "p9_wp13_guild_applications_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp13_guild_apps_guild_player" ON "p9_wp13_guild_applications" USING btree ("guild_id","player_id");--> statement-breakpoint
CREATE INDEX "idx_p9_wp13_guild_apps_status" ON "p9_wp13_guild_applications" USING btree ("guild_id","status");--> statement-breakpoint
CREATE TABLE "p9_wp13_guild_techs" (
	"guild_id" text NOT NULL,
	"tech_id" bigint NOT NULL,
	"level" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "p9_wp13_guild_techs_pk" PRIMARY KEY("guild_id","tech_id")
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_guild_techs" ADD CONSTRAINT "p9_wp13_guild_techs_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "p9_wp13_guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TABLE "p9_wp13_guild_donations" (
	"id" serial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"player_id" text NOT NULL,
	"resource" text NOT NULL,
	"amount" bigint NOT NULL,
	"contribution" bigint NOT NULL,
	"guild_exp" bigint NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_guild_donations" ADD CONSTRAINT "p9_wp13_guild_donations_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "p9_wp13_guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "p9_wp13_guild_donations" ADD CONSTRAINT "p9_wp13_guild_donations_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_p9_wp13_guild_donations_player" ON "p9_wp13_guild_donations" USING btree ("player_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_p9_wp13_guild_donations_guild" ON "p9_wp13_guild_donations" USING btree ("guild_id","created_at");--> statement-breakpoint
CREATE TABLE "p9_wp13_claim_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"claim_type" text NOT NULL,
	"claim_key" text NOT NULL,
	"rewards_json" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_claim_ledger" ADD CONSTRAINT "p9_wp13_claim_ledger_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp13_claims_unique" ON "p9_wp13_claim_ledger" USING btree ("player_id","claim_type","claim_key");--> statement-breakpoint
CREATE INDEX "idx_p9_wp13_claims_player" ON "p9_wp13_claim_ledger" USING btree ("player_id","created_at");--> statement-breakpoint
CREATE TABLE "p9_wp13_nation_cities" (
	"city_id" bigint PRIMARY KEY NOT NULL,
	"map_id" bigint NOT NULL,
	"owner_guild_id" text,
	"owner_player_id" text,
	"defense_current" bigint DEFAULT 0 NOT NULL,
	"garrison" bigint DEFAULT 0 NOT NULL,
	"capture_count" bigint DEFAULT 0 NOT NULL,
	"captured_at" bigint,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "p9_wp13_nation_participants" (
	"player_id" text NOT NULL,
	"season_key" text NOT NULL,
	"contribution" bigint DEFAULT 0 NOT NULL,
	"reputation" bigint DEFAULT 0 NOT NULL,
	"wins" bigint DEFAULT 0 NOT NULL,
	"losses" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "p9_wp13_nation_participants_pk" PRIMARY KEY("player_id","season_key")
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_nation_participants" ADD CONSTRAINT "p9_wp13_nation_participants_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_p9_wp13_nation_participants_season" ON "p9_wp13_nation_participants" USING btree ("season_key","contribution");--> statement-breakpoint
CREATE TABLE "p9_wp13_nation_marches" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"guild_id" text,
	"city_id" bigint NOT NULL,
	"from_city_id" bigint,
	"seed" bigint NOT NULL,
	"won" boolean NOT NULL,
	"attack_power" bigint NOT NULL,
	"defense_power" bigint NOT NULL,
	"contribution" bigint DEFAULT 0 NOT NULL,
	"rewards_json" text NOT NULL,
	"request_id" text,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_nation_marches" ADD CONSTRAINT "p9_wp13_nation_marches_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp13_marches_player_request" ON "p9_wp13_nation_marches" USING btree ("player_id","request_id");--> statement-breakpoint
CREATE INDEX "idx_p9_wp13_marches_city" ON "p9_wp13_nation_marches" USING btree ("city_id","created_at");--> statement-breakpoint
CREATE TABLE "p9_wp13_ladder_profiles" (
	"player_id" text NOT NULL,
	"season_key" text NOT NULL,
	"score" bigint DEFAULT 1000 NOT NULL,
	"wins" bigint DEFAULT 0 NOT NULL,
	"losses" bigint DEFAULT 0 NOT NULL,
	"streak" bigint DEFAULT 0 NOT NULL,
	"best_streak" bigint DEFAULT 0 NOT NULL,
	"matches_today" bigint DEFAULT 0 NOT NULL,
	"last_match_date" text,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "p9_wp13_ladder_profiles_pk" PRIMARY KEY("player_id","season_key")
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_ladder_profiles" ADD CONSTRAINT "p9_wp13_ladder_profiles_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_p9_wp13_ladder_score" ON "p9_wp13_ladder_profiles" USING btree ("season_key","score");--> statement-breakpoint
CREATE TABLE "p9_wp13_ladder_matches" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"season_key" text NOT NULL,
	"opponent_id" text NOT NULL,
	"opponent_name" text NOT NULL,
	"opponent_kind" text DEFAULT 'BOT' NOT NULL,
	"seed" bigint NOT NULL,
	"won" boolean NOT NULL,
	"score_before" bigint NOT NULL,
	"score_after" bigint NOT NULL,
	"score_delta" bigint NOT NULL,
	"rewards_json" text NOT NULL,
	"request_id" text,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_ladder_matches" ADD CONSTRAINT "p9_wp13_ladder_matches_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp13_ladder_matches_request" ON "p9_wp13_ladder_matches" USING btree ("player_id","request_id");--> statement-breakpoint
CREATE TABLE "p9_wp13_brawl_profiles" (
	"player_id" text NOT NULL,
	"date_key" text NOT NULL,
	"round_no" bigint DEFAULT 0 NOT NULL,
	"wins" bigint DEFAULT 0 NOT NULL,
	"streak" bigint DEFAULT 0 NOT NULL,
	"best_streak" bigint DEFAULT 0 NOT NULL,
	"score" bigint DEFAULT 0 NOT NULL,
	"hearten_level" bigint DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"win_claimed" boolean DEFAULT false NOT NULL,
	"streak_claimed" boolean DEFAULT false NOT NULL,
	"rank_claimed" boolean DEFAULT false NOT NULL,
	"last_round_at" bigint,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "p9_wp13_brawl_profiles_pk" PRIMARY KEY("player_id","date_key")
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_brawl_profiles" ADD CONSTRAINT "p9_wp13_brawl_profiles_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TABLE "p9_wp13_assault_profiles" (
	"player_id" text NOT NULL,
	"season_key" text NOT NULL,
	"max_level" bigint DEFAULT 1 NOT NULL,
	"score" bigint DEFAULT 0 NOT NULL,
	"stamina" bigint DEFAULT 200 NOT NULL,
	"double_remaining" bigint DEFAULT 0 NOT NULL,
	"battles_today" bigint DEFAULT 0 NOT NULL,
	"last_reset_date" text,
	"claimed_daily_date" text,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "p9_wp13_assault_profiles_pk" PRIMARY KEY("player_id","season_key")
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_assault_profiles" ADD CONSTRAINT "p9_wp13_assault_profiles_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TABLE "p9_wp13_assault_battles" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"season_key" text NOT NULL,
	"level" bigint NOT NULL,
	"boss" boolean DEFAULT false NOT NULL,
	"seed" bigint NOT NULL,
	"score_gained" bigint NOT NULL,
	"doubled" boolean DEFAULT false NOT NULL,
	"rewards_json" text NOT NULL,
	"request_id" text,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_assault_battles" ADD CONSTRAINT "p9_wp13_assault_battles_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp13_assault_battles_request" ON "p9_wp13_assault_battles" USING btree ("player_id","request_id");--> statement-breakpoint
CREATE TABLE "p9_wp13_pointrace_profiles" (
	"player_id" text NOT NULL,
	"season_key" text NOT NULL,
	"points" bigint DEFAULT 0 NOT NULL,
	"wins" bigint DEFAULT 0 NOT NULL,
	"losses" bigint DEFAULT 0 NOT NULL,
	"fights_today" bigint DEFAULT 0 NOT NULL,
	"refresh_used" bigint DEFAULT 0 NOT NULL,
	"claimed_level" bigint DEFAULT 0 NOT NULL,
	"last_fight_date" text,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "p9_wp13_pointrace_profiles_pk" PRIMARY KEY("player_id","season_key")
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_pointrace_profiles" ADD CONSTRAINT "p9_wp13_pointrace_profiles_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TABLE "p9_wp13_pointrace_matches" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"season_key" text NOT NULL,
	"opponent_id" text NOT NULL,
	"opponent_name" text NOT NULL,
	"seed" bigint NOT NULL,
	"won" boolean NOT NULL,
	"points_delta" bigint NOT NULL,
	"rewards_json" text NOT NULL,
	"request_id" text,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_pointrace_matches" ADD CONSTRAINT "p9_wp13_pointrace_matches_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp13_pointrace_matches_request" ON "p9_wp13_pointrace_matches" USING btree ("player_id","request_id");--> statement-breakpoint
CREATE TABLE "p9_wp13_rescue_profiles" (
	"player_id" text NOT NULL,
	"date_key" text NOT NULL,
	"tokens_json" text DEFAULT '{"green":0,"blue":0,"purple":0,"orange":0}' NOT NULL,
	"cleared_json" text DEFAULT '[]' NOT NULL,
	"claimed_daily" boolean DEFAULT false NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "p9_wp13_rescue_profiles_pk" PRIMARY KEY("player_id","date_key")
);
--> statement-breakpoint
ALTER TABLE "p9_wp13_rescue_profiles" ADD CONSTRAINT "p9_wp13_rescue_profiles_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action;
