import type { DatabaseHandle } from './client.js';

const ensurePromises = new WeakMap<DatabaseHandle, Promise<void>>();

function statements(dialect: DatabaseHandle['dialect']): string[] {
  const big = dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  return [
    `CREATE TABLE IF NOT EXISTS p9_wp13_craft_contexts (
      season_key TEXT NOT NULL,
      match_type INTEGER NOT NULL,
      status INTEGER NOT NULL DEFAULT 6,
      turn INTEGER NOT NULL DEFAULT 0,
      round INTEGER NOT NULL DEFAULT 0,
      idcraft INTEGER NOT NULL DEFAULT 1,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (season_key, match_type)
    )`,
    `CREATE TABLE IF NOT EXISTS p9_wp13_craft_supports (
      id TEXT PRIMARY KEY,
      season_key TEXT NOT NULL,
      match_type INTEGER NOT NULL,
      player_id TEXT NOT NULL,
      target_player_id TEXT NOT NULL,
      target_name TEXT NOT NULL,
      craft_type INTEGER NOT NULL,
      turn INTEGER NOT NULL,
      battle_status INTEGER NOT NULL,
      money_bonus INTEGER NOT NULL,
      diamond_bonus INTEGER NOT NULL,
      idcraft INTEGER NOT NULL DEFAULT 1,
      created_at ${big} NOT NULL,
      UNIQUE (season_key, match_type, player_id, turn)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wp13_craft_support_target
      ON p9_wp13_craft_supports (season_key, match_type, target_player_id)`,
    `CREATE TABLE IF NOT EXISTS p9_wp13_craft_signups (
      season_key TEXT NOT NULL,
      match_type INTEGER NOT NULL,
      player_id TEXT NOT NULL,
      battle_score INTEGER NOT NULL DEFAULT 0,
      battle_initiative INTEGER NOT NULL DEFAULT 0,
      general_count INTEGER NOT NULL DEFAULT 0,
      formation_json TEXT NOT NULL DEFAULT '[]',
      request_id TEXT,
      signed_at ${big} NOT NULL,
      legion_at ${big},
      updated_at ${big} NOT NULL,
      PRIMARY KEY (season_key, match_type, player_id)
    )`,
  ];
}

export async function ensureCraftRuntimeSchema(handle: DatabaseHandle): Promise<void> {
  const existing = ensurePromises.get(handle);
  if (existing) return existing;
  const run = (async () => {
    for (const ddl of statements(handle.dialect)) {
      await handle.client.execute(ddl);
    }
  })().catch((error) => {
    ensurePromises.delete(handle);
    throw error;
  });
  ensurePromises.set(handle, run);
  return run;
}
