import type { DatabaseHandle } from './client.js';

const ensurePromises = new WeakMap<DatabaseHandle, Promise<void>>();

function statements(dialect: DatabaseHandle['dialect']): string[] {
  const big = dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  return [
    `CREATE TABLE IF NOT EXISTS p9_wp13_teamfight_profiles (
      player_id TEXT NOT NULL,
      season_key TEXT NOT NULL,
      side INTEGER NOT NULL,
      guild_id TEXT,
      with_guild INTEGER NOT NULL DEFAULT 0,
      station_city_id INTEGER NOT NULL,
      moving_to_city_id INTEGER,
      move_arrive_at ${big},
      status INTEGER NOT NULL DEFAULT 0,
      status_until ${big},
      mined_count INTEGER NOT NULL DEFAULT 0,
      signed_at ${big} NOT NULL,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, season_key)
    )`,
    `CREATE TABLE IF NOT EXISTS p9_wp13_teamfight_cities (
      season_key TEXT NOT NULL,
      city_id INTEGER NOT NULL,
      owner_side INTEGER NOT NULL,
      owner_player_id TEXT,
      garrison INTEGER NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (season_key, city_id)
    )`,
    `CREATE TABLE IF NOT EXISTS p9_wp13_teamfight_side_stats (
      season_key TEXT NOT NULL,
      side INTEGER NOT NULL,
      resource INTEGER NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (season_key, side)
    )`,
    `CREATE TABLE IF NOT EXISTS p9_wp13_teamfight_actions (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL,
      season_key TEXT NOT NULL,
      command INTEGER NOT NULL,
      city_id INTEGER,
      detail_json TEXT NOT NULL DEFAULT '{}',
      created_at ${big} NOT NULL
    )`,
  ];
}

export async function ensureTeamfightRuntimeSchema(handle: DatabaseHandle): Promise<void> {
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
