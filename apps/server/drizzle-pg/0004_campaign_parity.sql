ALTER TABLE "player_campaign" ADD COLUMN "first_clear_rewarded_at" bigint;--> statement-breakpoint
CREATE TABLE "player_campaign_star_claims" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"award_id" text NOT NULL,
	"claimed_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_campaign_star_claims" ADD CONSTRAINT "player_campaign_star_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_campaign_star_claims_player_award" ON "player_campaign_star_claims" USING btree ("player_id","award_id");--> statement-breakpoint
CREATE INDEX "idx_campaign_star_claims_player_claimed" ON "player_campaign_star_claims" USING btree ("player_id","claimed_at");--> statement-breakpoint
CREATE TABLE "player_campaign_chest_claims" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"chest_id" text NOT NULL,
	"claimed_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_campaign_chest_claims" ADD CONSTRAINT "player_campaign_chest_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_campaign_chest_claims_player_chest" ON "player_campaign_chest_claims" USING btree ("player_id","chest_id");--> statement-breakpoint
CREATE INDEX "idx_campaign_chest_claims_player_claimed" ON "player_campaign_chest_claims" USING btree ("player_id","claimed_at");--> statement-breakpoint
CREATE TABLE "player_campaign_bounty_claims" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"bounty_id" text NOT NULL,
	"claimed_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_campaign_bounty_claims" ADD CONSTRAINT "player_campaign_bounty_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_campaign_bounty_claims_player_bounty" ON "player_campaign_bounty_claims" USING btree ("player_id","bounty_id");--> statement-breakpoint
CREATE INDEX "idx_campaign_bounty_claims_player_claimed" ON "player_campaign_bounty_claims" USING btree ("player_id","claimed_at");--> statement-breakpoint
CREATE TABLE "player_campaign_condition_results" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"stage_id" text NOT NULL,
	"condition_id" text NOT NULL,
	"met" boolean DEFAULT false NOT NULL,
	"attempts" bigint DEFAULT 0 NOT NULL,
	"first_met_at" bigint,
	"last_evaluated_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_campaign_condition_results" ADD CONSTRAINT "player_campaign_condition_results_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_campaign_condition_results_unique" ON "player_campaign_condition_results" USING btree ("player_id","stage_id","condition_id");--> statement-breakpoint
CREATE INDEX "idx_campaign_condition_results_player_stage" ON "player_campaign_condition_results" USING btree ("player_id","stage_id");
