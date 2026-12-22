ALTER TABLE "player_formations" ADD COLUMN "formation_template_id" text DEFAULT '1' NOT NULL;--> statement-breakpoint
ALTER TABLE "player_formations" ADD COLUMN "luoshu_level" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE TABLE "formation_sets" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"idset" bigint NOT NULL,
	"name" text NOT NULL,
	"formation_template_id" text DEFAULT '1' NOT NULL,
	"mainchar_army_id" text,
	"mainchar_skill_id" text,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "formation_sets" ADD CONSTRAINT "formation_sets_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_formation_sets_player_idset" ON "formation_sets" USING btree ("player_id","idset");--> statement-breakpoint
CREATE INDEX "idx_formation_sets_player_active" ON "formation_sets" USING btree ("player_id","is_active");--> statement-breakpoint
CREATE TABLE "formation_set_heroes" (
	"id" serial PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"set_id" text NOT NULL,
	"hero_id" text NOT NULL,
	"slot" bigint NOT NULL,
	"weapon_equipment_id" text,
	"armor_equipment_id" text,
	"amulet_instance_id" text,
	"artifact_id" text,
	"god_list_slot_id" text,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "formation_set_heroes" ADD CONSTRAINT "formation_set_heroes_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "formation_set_heroes" ADD CONSTRAINT "formation_set_heroes_set_id_formation_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."formation_sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "formation_set_heroes" ADD CONSTRAINT "formation_set_heroes_hero_id_player_heroes_id_fk" FOREIGN KEY ("hero_id") REFERENCES "public"."player_heroes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_formation_set_heroes_set_slot" ON "formation_set_heroes" USING btree ("set_id","slot");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_formation_set_heroes_set_hero" ON "formation_set_heroes" USING btree ("set_id","hero_id");--> statement-breakpoint
CREATE INDEX "idx_formation_set_heroes_player" ON "formation_set_heroes" USING btree ("player_id");
