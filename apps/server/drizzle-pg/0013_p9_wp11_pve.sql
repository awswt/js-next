CREATE TABLE "p9_wp11_daily" (
	"player_id" text NOT NULL,
	"mode" text NOT NULL,
	"date_key" text NOT NULL,
	"attempts_used" bigint DEFAULT 0 NOT NULL,
	"sweep_used" bigint DEFAULT 0 NOT NULL,
	"extra_json" text DEFAULT '{}' NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "p9_wp11_daily_player_id_mode_date_key_pk" PRIMARY KEY("player_id","mode","date_key")
);
--> statement-breakpoint
ALTER TABLE "p9_wp11_daily" ADD CONSTRAINT "p9_wp11_daily_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_p9_wp11_daily_player" ON "p9_wp11_daily" USING btree ("player_id","mode");--> statement-breakpoint
CREATE TABLE "p9_wp11_progress" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"mode" text NOT NULL,
	"target_key" text NOT NULL,
	"cleared" bigint DEFAULT 0 NOT NULL,
	"clears" bigint DEFAULT 0 NOT NULL,
	"best_score" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp11_progress" ADD CONSTRAINT "p9_wp11_progress_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp11_progress_unique" ON "p9_wp11_progress" USING btree ("player_id","mode","target_key");--> statement-breakpoint
CREATE INDEX "idx_p9_wp11_progress_player" ON "p9_wp11_progress" USING btree ("player_id","mode");--> statement-breakpoint
CREATE TABLE "p9_wp11_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"mode" text NOT NULL,
	"claim_key" text NOT NULL,
	"claimed_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp11_claims" ADD CONSTRAINT "p9_wp11_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp11_claims_unique" ON "p9_wp11_claims" USING btree ("player_id","mode","claim_key");--> statement-breakpoint
CREATE INDEX "idx_p9_wp11_claims_player" ON "p9_wp11_claims" USING btree ("player_id","mode");--> statement-breakpoint
CREATE TABLE "p9_wp11_mode_state" (
	"player_id" text NOT NULL,
	"mode" text NOT NULL,
	"state_json" text DEFAULT '{}' NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "p9_wp11_mode_state_player_id_mode_pk" PRIMARY KEY("player_id","mode")
);
--> statement-breakpoint
ALTER TABLE "p9_wp11_mode_state" ADD CONSTRAINT "p9_wp11_mode_state_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
