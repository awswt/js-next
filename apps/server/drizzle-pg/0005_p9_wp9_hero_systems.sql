CREATE TABLE "player_souls" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"hero_id" text NOT NULL,
	"blue" bigint DEFAULT 0 NOT NULL,
	"purple" bigint DEFAULT 0 NOT NULL,
	"orange" bigint DEFAULT 0 NOT NULL,
	"red" bigint DEFAULT 0 NOT NULL,
	"soul_level" bigint DEFAULT 1 NOT NULL,
	"soul_exp" bigint DEFAULT 0 NOT NULL,
	"skill_points" bigint DEFAULT 0 NOT NULL,
	"gather_level" bigint DEFAULT 1 NOT NULL,
	"gather_used_today" bigint DEFAULT 0 NOT NULL,
	"gather_date" text,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "player_souls_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp9_souls_player_hero" ON "player_souls" ("player_id","hero_id");--> statement-breakpoint
CREATE INDEX "idx_wp9_souls_player" ON "player_souls" ("player_id");--> statement-breakpoint
CREATE TABLE "player_soul_transforms" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"hero_id" text,
	"source_color" text NOT NULL,
	"target_color" text NOT NULL,
	"source_amount" bigint NOT NULL,
	"target_amount" bigint NOT NULL,
	"reason" text NOT NULL,
	"seed" bigint,
	"created_at" bigint NOT NULL,
	CONSTRAINT "player_soul_transforms_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX "idx_wp9_soul_transforms_player_created" ON "player_soul_transforms" ("player_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_wp9_soul_transforms_player_hero" ON "player_soul_transforms" ("player_id","hero_id","created_at");--> statement-breakpoint
CREATE TABLE "player_hero_talents" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"hero_id" text NOT NULL,
	"rank" bigint DEFAULT 0 NOT NULL,
	"attempts_used" bigint DEFAULT 0 NOT NULL,
	"attempts_date" text,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "player_hero_talents_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp9_talents_player_hero" ON "player_hero_talents" ("player_id","hero_id");--> statement-breakpoint
CREATE INDEX "idx_wp9_talents_player" ON "player_hero_talents" ("player_id");--> statement-breakpoint
CREATE TABLE "player_training" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"slot_index" bigint NOT NULL,
	"template_id" bigint,
	"level" bigint DEFAULT 1 NOT NULL,
	"exp" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "player_training_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp9_training_player_slot" ON "player_training" ("player_id","slot_index");--> statement-breakpoint
CREATE INDEX "idx_wp9_training_player" ON "player_training" ("player_id");--> statement-breakpoint
CREATE TABLE "player_meditation" (
	"player_id" text PRIMARY KEY NOT NULL,
	"last_claim_at" bigint NOT NULL,
	"last_patrol_date" text,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "player_meditation_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE "player_reputation" (
	"player_id" text PRIMARY KEY NOT NULL,
	"reputation" bigint DEFAULT 0 NOT NULL,
	"last_salary_date" text,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "player_reputation_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE "player_reputation_claims" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"claim_date" text NOT NULL,
	"rank_id" bigint NOT NULL,
	"amount" bigint NOT NULL,
	"claimed_at" bigint NOT NULL,
	CONSTRAINT "player_reputation_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp9_rep_claims_player_date" ON "player_reputation_claims" ("player_id","claim_date");--> statement-breakpoint
CREATE INDEX "idx_wp9_rep_claims_player" ON "player_reputation_claims" ("player_id","claimed_at");--> statement-breakpoint
CREATE TABLE "player_faction" (
	"player_id" text PRIMARY KEY NOT NULL,
	"faction_side" bigint,
	"contribution" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "player_faction_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE "player_general_quests" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"quest_id" bigint NOT NULL,
	"progress" bigint DEFAULT 0 NOT NULL,
	"completed_at" bigint,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "player_general_quests_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp9_quests_player_quest" ON "player_general_quests" ("player_id","quest_id");--> statement-breakpoint
CREATE INDEX "idx_wp9_quests_player" ON "player_general_quests" ("player_id");--> statement-breakpoint
CREATE TABLE "wp9_claims" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"claim_kind" text NOT NULL,
	"claim_key" text NOT NULL,
	"claimed_at" bigint NOT NULL,
	"payload_json" text DEFAULT '{}' NOT NULL,
	CONSTRAINT "wp9_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wp9_claims_unique" ON "wp9_claims" ("player_id","claim_kind","claim_key");--> statement-breakpoint
CREATE INDEX "idx_wp9_claims_player" ON "wp9_claims" ("player_id","claimed_at");
