ALTER TABLE "players" ADD COLUMN "vip_growth" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE TABLE "cdk_codes" (
	"id" text PRIMARY KEY NOT NULL,
	"code_hash" text NOT NULL,
	"code_masked" text NOT NULL,
	"batch_id" text NOT NULL,
	"rewards_json" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"starts_at" bigint,
	"expires_at" bigint,
	"max_redemptions" bigint DEFAULT 1 NOT NULL,
	"redeemed_count" bigint DEFAULT 0 NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_cdk_codes_hash" ON "cdk_codes" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "idx_cdk_codes_batch" ON "cdk_codes" USING btree ("batch_id");--> statement-breakpoint
CREATE TABLE "cdk_redemptions" (
	"id" text PRIMARY KEY NOT NULL,
	"code_id" text NOT NULL,
	"player_id" text NOT NULL,
	"redeemed_at" bigint NOT NULL,
	"reward_snapshot_json" text NOT NULL,
	"request_id" text
);
--> statement-breakpoint
ALTER TABLE "cdk_redemptions" ADD CONSTRAINT "cdk_redemptions_code_id_cdk_codes_id_fk" FOREIGN KEY ("code_id") REFERENCES "public"."cdk_codes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cdk_redemptions" ADD CONSTRAINT "cdk_redemptions_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_cdk_redemptions_code_player" ON "cdk_redemptions" USING btree ("code_id","player_id");--> statement-breakpoint
CREATE INDEX "idx_cdk_redemptions_player_redeemed" ON "cdk_redemptions" USING btree ("player_id","redeemed_at");
