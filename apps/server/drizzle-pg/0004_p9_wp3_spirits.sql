CREATE TABLE "player_spirit_state" (
	"player_id" text PRIMARY KEY NOT NULL,
	"beast_id" bigint DEFAULT 1 NOT NULL,
	"tier" bigint DEFAULT 1 NOT NULL,
	"level" bigint DEFAULT 1 NOT NULL,
	"exp" bigint DEFAULT 0 NOT NULL,
	"energy_levels_json" text DEFAULT '[1,1,1,1,1]' NOT NULL,
	"equipped_skills_json" text DEFAULT '[2,3,null,null,null]' NOT NULL,
	"owned_skills_json" text DEFAULT '[1,2,3]' NOT NULL,
	"specs_json" text DEFAULT '{}' NOT NULL,
	"fruit_training_count" bigint DEFAULT 0 NOT NULL,
	"gold_training_count" bigint DEFAULT 0 NOT NULL,
	"ascend_stage" bigint DEFAULT 0 NOT NULL,
	"spirit_fruit" bigint DEFAULT 30 NOT NULL,
	"gold_fruit" bigint DEFAULT 0 NOT NULL,
	"dragon_soul" bigint DEFAULT 2000 NOT NULL,
	"fruit_inventory_json" text DEFAULT '[5,3,2,1,1]' NOT NULL,
	"treasures_json" text DEFAULT '{"150":5,"152":2,"154":1}' NOT NULL,
	"skill_upgrades_json" text DEFAULT '{}' NOT NULL,
	"ascend_salary_date" text,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_spirit_state" ADD CONSTRAINT "player_spirit_state_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
