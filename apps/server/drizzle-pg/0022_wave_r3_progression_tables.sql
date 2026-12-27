CREATE TABLE IF NOT EXISTS p7_player_artifacts (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id TEXT NOT NULL,
    level BIGINT NOT NULL DEFAULT 1,
    forge_tier BIGINT NOT NULL DEFAULT 0,
    equipped_hero_id TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_artifacts_player ON p7_player_artifacts(player_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_artifacts_hero ON p7_player_artifacts(player_id, equipped_hero_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS p7_player_gems (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id TEXT NOT NULL,
    level BIGINT NOT NULL DEFAULT 1,
    equipped_hero_id TEXT,
    socket_index BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_gems_player ON p7_player_gems(player_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_gems_hero ON p7_player_gems(player_id, equipped_hero_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS p7_player_runes (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id TEXT NOT NULL,
    rune_type BIGINT NOT NULL,
    rank BIGINT NOT NULL DEFAULT 1,
    equipped_hero_id TEXT,
    slot_index BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_runes_player ON p7_player_runes(player_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_runes_hero ON p7_player_runes(player_id, equipped_hero_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS p7_hero_gem_suits (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    hero_id TEXT NOT NULL,
    active_suit_id TEXT NOT NULL,
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_p7_hero_gem_suits_hero ON p7_hero_gem_suits(player_id, hero_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS p7_grave_progress (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    date_key TEXT NOT NULL,
    daily_challenges_used BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS p7_grave_clears (
    id SERIAL PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    grave_id TEXT NOT NULL,
    clears BIGINT NOT NULL DEFAULT 0,
    first_cleared_at BIGINT,
    pending_chests BIGINT NOT NULL DEFAULT 0,
    chests_claimed BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_p7_grave_clears_player_grave ON p7_grave_clears(player_id, grave_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_grave_clears_player ON p7_grave_clears(player_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS p7_dongtian_dispatches (
    id SERIAL PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    dongtian_id TEXT NOT NULL,
    hero_ids_json TEXT NOT NULL DEFAULT '[]',
    started_at BIGINT NOT NULL,
    finish_at BIGINT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    claimed_at BIGINT,
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_dongtian_dispatch_player_status ON p7_dongtian_dispatches(player_id, status);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_dongtian_dispatch_player_dongtian ON p7_dongtian_dispatches(player_id, dongtian_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS p7_dongtian_research (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    levels_json TEXT NOT NULL DEFAULT '{}',
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS player_p7_tower_progress (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    max_cleared_floor BIGINT NOT NULL DEFAULT 0,
    date_key TEXT NOT NULL,
    daily_challenges_used BIGINT NOT NULL DEFAULT 0,
    claimed_chest_floors_json TEXT NOT NULL DEFAULT '[]',
    pending_chest_floor BIGINT,
    removed_chest_item_ids_json TEXT NOT NULL DEFAULT '[]',
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS player_p7_sealdevil_daily (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    date_key TEXT NOT NULL,
    challenges_used BIGINT NOT NULL DEFAULT 0,
    inspire_stacks BIGINT NOT NULL DEFAULT 0,
    daily_damage_total BIGINT NOT NULL DEFAULT 0,
    claimed_tier_ids_json TEXT NOT NULL DEFAULT '[]',
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS player_p7_trial_progress (
    id SERIAL PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    trial_id TEXT NOT NULL,
    cleared_at BIGINT,
    clears BIGINT NOT NULL DEFAULT 0,
    date_key TEXT NOT NULL,
    daily_attempts BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_p7_trial_player_trial ON player_p7_trial_progress(player_id, trial_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_trial_player ON player_p7_trial_progress(player_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS p7_sealdevil_groups (
    id TEXT PRIMARY KEY,
    leader_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    leader_name TEXT NOT NULL,
    boss_id TEXT NOT NULL,
    stage INTEGER NOT NULL,
    wave_index INTEGER NOT NULL,
    campaign_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'waiting',
    member_count INTEGER NOT NULL DEFAULT 1,
    is_win INTEGER,
    rewards_json TEXT NOT NULL DEFAULT '[]',
    reports_json TEXT NOT NULL DEFAULT '[]',
    created_at BIGINT NOT NULL,
    ended_at BIGINT,
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS p7_sealdevil_members (
    id SERIAL PRIMARY KEY,
    group_id TEXT NOT NULL REFERENCES p7_sealdevil_groups(id) ON DELETE CASCADE,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    pos INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 1,
    face_id TEXT NOT NULL DEFAULT 'avatar_main',
    is_leader INTEGER NOT NULL DEFAULT 0,
    is_ready INTEGER NOT NULL DEFAULT 0,
    gen1_pos INTEGER NOT NULL DEFAULT 0,
    gen2_id TEXT,
    gen2_pos INTEGER NOT NULL DEFAULT 1,
    reward_claimed_at BIGINT,
    joined_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS p7_sealdevil_messages (
    id SERIAL PRIMARY KEY,
    scope TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    group_id TEXT NOT NULL,
    leader_id TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_seal_group_leader ON p7_sealdevil_groups(leader_id, status);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_seal_group_status ON p7_sealdevil_groups(status, created_at);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_p7_seal_member_group_player ON p7_sealdevil_members(group_id, player_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_seal_member_player ON p7_sealdevil_members(player_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_p7_seal_message_scope ON p7_sealdevil_messages(scope, created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS player_onboarding_state (
  player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  unlocked_features_json TEXT NOT NULL DEFAULT '[]',
  pending_unlocks_json TEXT NOT NULL DEFAULT '[]',
  seen_features_json TEXT NOT NULL DEFAULT '[]',
  completed_guides_json TEXT NOT NULL DEFAULT '[]',
  initialized_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS p9_wp10_player_enchant_state (
    player_id TEXT PRIMARY KEY NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    day_key TEXT NOT NULL DEFAULT '',
    gold_pick_times BIGINT NOT NULL DEFAULT 0,
    sliver_pick BIGINT NOT NULL DEFAULT 0,
    buy_silver_pick BIGINT NOT NULL DEFAULT 0,
    enchant_double BIGINT NOT NULL DEFAULT 0,
    no_dragon BIGINT NOT NULL DEFAULT 0,
    dragon_protect_pending BIGINT NOT NULL DEFAULT 0,
    dig_count BIGINT NOT NULL DEFAULT 0,
    gold_dig_count BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS p9_wp10_player_rune_slots (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    slot_index BIGINT NOT NULL,
    opened_at BIGINT NOT NULL
  );
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS uq_p9_wp10_rune_slots_player_slot ON p9_wp10_player_rune_slots(player_id, slot_index);;
