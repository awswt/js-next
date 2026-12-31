CREATE TABLE IF NOT EXISTS `p9_quiz_session` (
	`id` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`date_key` text NOT NULL,
	`round_id` text NOT NULL,
	`total_questions` integer NOT NULL,
	`answered_count` integer DEFAULT 0 NOT NULL,
	`correct_count` integer DEFAULT 0 NOT NULL,
	`score_rank` integer,
	`bonus_state` text DEFAULT 'in_progress' NOT NULL,
	`bonus_pick` integer,
	`bonus_rate` integer,
	`claimed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `idx_p9_quiz_session_player_round` ON `p9_quiz_session` (`player_id`, `round_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_p9_quiz_session_player_date_state` ON `p9_quiz_session` (`player_id`, `date_key`, `bonus_state`);
