CREATE TABLE "player_quests" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"quest_id" text NOT NULL,
	"period_key" text NOT NULL,
	"progress" bigint DEFAULT 0 NOT NULL,
	"claimed_at" bigint,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_quests" ADD CONSTRAINT "player_quests_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_player_quests_unique" ON "player_quests" USING btree ("player_id","quest_id","period_key");
--> statement-breakpoint
CREATE INDEX "idx_player_quests_player_period" ON "player_quests" USING btree ("player_id","period_key");
--> statement-breakpoint
CREATE TABLE "player_newbie_quests" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"quest_id" text NOT NULL,
	"progress" bigint DEFAULT 0 NOT NULL,
	"claimed_at" bigint,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_newbie_quests" ADD CONSTRAINT "player_newbie_quests_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_player_newbie_quests_unique" ON "player_newbie_quests" USING btree ("player_id","quest_id");
--> statement-breakpoint
CREATE INDEX "idx_player_newbie_quests_player" ON "player_newbie_quests" USING btree ("player_id","updated_at");
--> statement-breakpoint
CREATE TABLE "player_activity_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"activity_id" bigint NOT NULL,
	"period_kind" text NOT NULL,
	"period_key" text NOT NULL,
	"count" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_activity_events" ADD CONSTRAINT "player_activity_events_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_player_activity_events_unique" ON "player_activity_events" USING btree ("player_id","activity_id","period_kind","period_key");
--> statement-breakpoint
CREATE INDEX "idx_player_activity_events_player_period" ON "player_activity_events" USING btree ("player_id","period_kind","period_key");
--> statement-breakpoint
CREATE TABLE "player_activity_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"claim_type" text NOT NULL,
	"target_id" bigint NOT NULL,
	"period_key" text NOT NULL,
	"score_snapshot" bigint DEFAULT 0 NOT NULL,
	"rewards_json" text NOT NULL,
	"claimed_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_activity_claims" ADD CONSTRAINT "player_activity_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_player_activity_claims_unique" ON "player_activity_claims" USING btree ("player_id","claim_type","target_id","period_key");
--> statement-breakpoint
CREATE INDEX "idx_player_activity_claims_player_period" ON "player_activity_claims" USING btree ("player_id","period_key");
--> statement-breakpoint
CREATE TABLE "player_titles" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"title_id" bigint NOT NULL,
	"claimed_at" bigint NOT NULL,
	"equipped_at" bigint,
	"is_equipped" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_titles" ADD CONSTRAINT "player_titles_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_player_titles_unique" ON "player_titles" USING btree ("player_id","title_id");
--> statement-breakpoint
CREATE INDEX "idx_player_titles_equipped" ON "player_titles" USING btree ("player_id","is_equipped");
--> statement-breakpoint
CREATE TABLE "player_mails" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"sender_type" text DEFAULT 'SYSTEM' NOT NULL,
	"sender_id" text,
	"sender_name" text NOT NULL,
	"category" text DEFAULT 'SYSTEM' NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"attachments_json" text DEFAULT '[]' NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"is_claimed" boolean DEFAULT false NOT NULL,
	"created_at" bigint NOT NULL,
	"expires_at" bigint,
	"claimed_at" bigint,
	"idempotency_key" text
);
--> statement-breakpoint
ALTER TABLE "player_mails" ADD CONSTRAINT "player_mails_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_player_mails_idempotency" ON "player_mails" USING btree ("player_id","idempotency_key");
--> statement-breakpoint
CREATE INDEX "idx_player_mails_player_created" ON "player_mails" USING btree ("player_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_player_mails_player_unread" ON "player_mails" USING btree ("player_id","is_read");
--> statement-breakpoint
CREATE INDEX "idx_player_mails_expires" ON "player_mails" USING btree ("expires_at");
--> statement-breakpoint
CREATE TABLE "reward_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"rewards_json" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reward_ledger" ADD CONSTRAINT "reward_ledger_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_reward_ledger_idempotency" ON "reward_ledger" USING btree ("player_id","idempotency_key");
--> statement-breakpoint
CREATE INDEX "idx_reward_ledger_player_created" ON "reward_ledger" USING btree ("player_id","created_at");
