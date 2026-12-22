ALTER TABLE `player_formations` ADD `formation_template_id` text DEFAULT '1' NOT NULL;--> statement-breakpoint
ALTER TABLE `player_formations` ADD `luoshu_level` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE TABLE `formation_sets` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`idset` integer NOT NULL,
	`name` text NOT NULL,
	`formation_template_id` text DEFAULT '1' NOT NULL,
	`mainchar_army_id` text,
	`mainchar_skill_id` text,
	`is_active` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_formation_sets_player_idset` ON `formation_sets` (`player_id`,`idset`);--> statement-breakpoint
CREATE INDEX `idx_formation_sets_player_active` ON `formation_sets` (`player_id`,`is_active`);--> statement-breakpoint
CREATE TABLE `formation_set_heroes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`set_id` text NOT NULL,
	`hero_id` text NOT NULL,
	`slot` integer NOT NULL,
	`weapon_equipment_id` text,
	`armor_equipment_id` text,
	`amulet_instance_id` text,
	`artifact_id` text,
	`god_list_slot_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`set_id`) REFERENCES `formation_sets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hero_id`) REFERENCES `player_heroes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_formation_set_heroes_set_slot` ON `formation_set_heroes` (`set_id`,`slot`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_formation_set_heroes_set_hero` ON `formation_set_heroes` (`set_id`,`hero_id`);--> statement-breakpoint
CREATE INDEX `idx_formation_set_heroes_player` ON `formation_set_heroes` (`player_id`);
