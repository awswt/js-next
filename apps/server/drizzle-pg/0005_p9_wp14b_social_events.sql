CREATE TABLE "p9_wp14b_social_profiles" (
	"player_id" text PRIMARY KEY NOT NULL,
	"reputation" bigint DEFAULT 0 NOT NULL,
	"friend_exp" bigint DEFAULT 0 NOT NULL,
	"friend_lottery_level" bigint DEFAULT 1 NOT NULL,
	"friend_chest_level" bigint DEFAULT 1 NOT NULL,
	"total_checkins" bigint DEFAULT 0 NOT NULL,
	"online_seconds_today" bigint DEFAULT 0 NOT NULL,
	"online_date_key" text DEFAULT '' NOT NULL,
	"last_online_at" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14b_social_profiles" ADD CONSTRAINT "p9_wp14b_social_profiles_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "p9_wp14b_friend_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"target_id" text NOT NULL,
	"kind" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14b_friend_links" ADD CONSTRAINT "p9_wp14b_friend_links_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "p9_wp14b_friend_links" ADD CONSTRAINT "p9_wp14b_friend_links_target_id_players_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp14b_friend_links_unique" ON "p9_wp14b_friend_links" USING btree ("player_id","target_id","kind");
--> statement-breakpoint
CREATE INDEX "idx_p9_wp14b_friend_links_target" ON "p9_wp14b_friend_links" USING btree ("target_id","kind");
--> statement-breakpoint
CREATE TABLE "p9_wp14b_friend_daily_actions" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"target_id" text NOT NULL,
	"kind" text NOT NULL,
	"period_key" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14b_friend_daily_actions" ADD CONSTRAINT "p9_wp14b_friend_daily_actions_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "p9_wp14b_friend_daily_actions" ADD CONSTRAINT "p9_wp14b_friend_daily_actions_target_id_players_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp14b_friend_daily_unique" ON "p9_wp14b_friend_daily_actions" USING btree ("player_id","target_id","kind","period_key");
--> statement-breakpoint
CREATE INDEX "idx_p9_wp14b_friend_daily_player" ON "p9_wp14b_friend_daily_actions" USING btree ("player_id","period_key");
--> statement-breakpoint
CREATE TABLE "p9_wp14b_flower_gifts" (
	"id" serial PRIMARY KEY NOT NULL,
	"sender_id" text NOT NULL,
	"target_id" text NOT NULL,
	"count" bigint NOT NULL,
	"reputation" bigint NOT NULL,
	"friendship" bigint NOT NULL,
	"period_key" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14b_flower_gifts" ADD CONSTRAINT "p9_wp14b_flower_gifts_sender_id_players_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "p9_wp14b_flower_gifts" ADD CONSTRAINT "p9_wp14b_flower_gifts_target_id_players_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_p9_wp14b_flower_sender" ON "p9_wp14b_flower_gifts" USING btree ("sender_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_p9_wp14b_flower_target" ON "p9_wp14b_flower_gifts" USING btree ("target_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_p9_wp14b_flower_period" ON "p9_wp14b_flower_gifts" USING btree ("sender_id","period_key");
--> statement-breakpoint
CREATE TABLE "p9_wp14b_chat_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"channel" text NOT NULL,
	"sender_id" text NOT NULL,
	"sender_name" text NOT NULL,
	"target_id" text,
	"content" text NOT NULL,
	"emote_ids_json" text DEFAULT '[]' NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14b_chat_messages" ADD CONSTRAINT "p9_wp14b_chat_messages_sender_id_players_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "p9_wp14b_chat_messages" ADD CONSTRAINT "p9_wp14b_chat_messages_target_id_players_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_p9_wp14b_chat_channel_created" ON "p9_wp14b_chat_messages" USING btree ("channel","created_at");
--> statement-breakpoint
CREATE INDEX "idx_p9_wp14b_chat_sender_created" ON "p9_wp14b_chat_messages" USING btree ("sender_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_p9_wp14b_chat_target_created" ON "p9_wp14b_chat_messages" USING btree ("target_id","created_at");
--> statement-breakpoint
CREATE TABLE "p9_wp14b_chat_reports" (
	"id" serial PRIMARY KEY NOT NULL,
	"reporter_id" text NOT NULL,
	"target_id" text NOT NULL,
	"message_id" bigint,
	"reason" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14b_chat_reports" ADD CONSTRAINT "p9_wp14b_chat_reports_reporter_id_players_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "p9_wp14b_chat_reports" ADD CONSTRAINT "p9_wp14b_chat_reports_target_id_players_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_p9_wp14b_chat_reports_target" ON "p9_wp14b_chat_reports" USING btree ("target_id","created_at");
--> statement-breakpoint
CREATE TABLE "p9_wp14b_event_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"event_key" text NOT NULL,
	"period_key" text NOT NULL,
	"slot_key" text NOT NULL,
	"source_table" text NOT NULL,
	"raw_rewards_json" text NOT NULL,
	"applied_rewards_json" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14b_event_claims" ADD CONSTRAINT "p9_wp14b_event_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp14b_event_claims_unique" ON "p9_wp14b_event_claims" USING btree ("player_id","event_key","period_key","slot_key");
--> statement-breakpoint
CREATE INDEX "idx_p9_wp14b_event_claims_player" ON "p9_wp14b_event_claims" USING btree ("player_id","event_key");
--> statement-breakpoint
CREATE TABLE "p9_wp14b_reward_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"claim_key" text NOT NULL,
	"source_key" text NOT NULL,
	"raw_rewards_json" text NOT NULL,
	"applied_rewards_json" text NOT NULL,
	"reputation_delta" bigint DEFAULT 0 NOT NULL,
	"friend_exp_delta" bigint DEFAULT 0 NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14b_reward_ledger" ADD CONSTRAINT "p9_wp14b_reward_ledger_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp14b_reward_ledger_unique" ON "p9_wp14b_reward_ledger" USING btree ("player_id","claim_key");
--> statement-breakpoint
CREATE INDEX "idx_p9_wp14b_reward_ledger_source" ON "p9_wp14b_reward_ledger" USING btree ("player_id","source_key");
--> statement-breakpoint
CREATE TABLE "p9_wp14b_rank_mails" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"date_key" text NOT NULL,
	"ranking_type" bigint NOT NULL,
	"rank" bigint NOT NULL,
	"award" bigint NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "p9_wp14b_rank_mails" ADD CONSTRAINT "p9_wp14b_rank_mails_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_p9_wp14b_rank_mails_unique" ON "p9_wp14b_rank_mails" USING btree ("player_id","date_key","ranking_type");
--> statement-breakpoint
CREATE INDEX "idx_p9_wp14b_rank_mails_player" ON "p9_wp14b_rank_mails" USING btree ("player_id","created_at");
