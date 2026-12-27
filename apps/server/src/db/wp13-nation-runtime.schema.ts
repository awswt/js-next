import type { DatabaseHandle } from './client.js';

const ensurePromises = new WeakMap<DatabaseHandle, Promise<void>>();

function statements(dialect: DatabaseHandle['dialect']): string[] {
  const big = dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  return [
    `CREATE TABLE IF NOT EXISTS p9_wp13_nation_profiles (
      player_id TEXT NOT NULL,
      season_key TEXT NOT NULL,
      resource INTEGER NOT NULL DEFAULT 0,
      resource_at ${big} NOT NULL,
      station_city_id INTEGER,
      moving_to_city_id INTEGER,
      move_from_city_id INTEGER,
      move_arrive_at ${big},
      awaiting_revive INTEGER NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, season_key)
    )`,
    `CREATE TABLE IF NOT EXISTS p9_wp13_nation_cards (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL,
      season_key TEXT NOT NULL,
      card_id INTEGER NOT NULL,
      created_at ${big} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS p9_wp13_nation_card_actions (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL,
      season_key TEXT NOT NULL,
      card_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      city_id INTEGER,
      detail_json TEXT NOT NULL DEFAULT '{}',
      created_at ${big} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS p9_wp13_nation_event_scores (
      player_id TEXT NOT NULL,
      season_key TEXT NOT NULL,
      date_key TEXT NOT NULL,
      event_id INTEGER NOT NULL,
      contribution INTEGER NOT NULL DEFAULT 0,
      kills INTEGER NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, season_key, date_key, event_id)
    )`,
  ];
}

export async function ensureNationRuntimeSchema(handle: DatabaseHandle): Promise<void> {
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
