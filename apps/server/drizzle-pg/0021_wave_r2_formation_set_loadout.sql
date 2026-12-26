ALTER TABLE "formation_set_heroes" ADD COLUMN "wp10_equipment_ids_json" text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE "formation_set_heroes" ADD COLUMN "wp10_amulet_id" text;
--> statement-breakpoint
ALTER TABLE "formation_set_heroes" ADD COLUMN "wp10_artifact_id" text;
--> statement-breakpoint
ALTER TABLE "formation_set_heroes" ADD COLUMN "wp10_rune_ids_json" text DEFAULT '[]' NOT NULL;
