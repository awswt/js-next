ALTER TABLE `players` ADD `main_hero_form_id` text DEFAULT '1001' NOT NULL;--> statement-breakpoint
ALTER TABLE `players` ADD `main_hero_active_skill_id` text DEFAULT '2189' NOT NULL;--> statement-breakpoint
CREATE TABLE `player_main_hero_forms` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`form_id` text NOT NULL,
	`source` text DEFAULT 'initial' NOT NULL,
	`unlocked_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_player_main_hero_forms_unique` ON `player_main_hero_forms` (`player_id`,`form_id`);--> statement-breakpoint
CREATE TABLE `player_main_hero_skills` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` text NOT NULL,
	`skill_id` text NOT NULL,
	`source` text DEFAULT 'initial' NOT NULL,
	`unlocked_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_player_main_hero_skills_unique` ON `player_main_hero_skills` (`player_id`,`skill_id`);
