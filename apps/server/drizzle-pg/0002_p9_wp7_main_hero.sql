ALTER TABLE "players" ADD COLUMN "main_hero_form_id" text DEFAULT '1001' NOT NULL;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "main_hero_active_skill_id" text DEFAULT '2189' NOT NULL;--> statement-breakpoint
CREATE TABLE "player_main_hero_forms" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"form_id" text NOT NULL,
	"source" text DEFAULT 'initial' NOT NULL,
	"unlocked_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_main_hero_forms" ADD CONSTRAINT "player_main_hero_forms_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_player_main_hero_forms_unique" ON "player_main_hero_forms" USING btree ("player_id","form_id");--> statement-breakpoint
CREATE TABLE "player_main_hero_skills" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"skill_id" text NOT NULL,
	"source" text DEFAULT 'initial' NOT NULL,
	"unlocked_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_main_hero_skills" ADD CONSTRAINT "player_main_hero_skills_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_player_main_hero_skills_unique" ON "player_main_hero_skills" USING btree ("player_id","skill_id");
