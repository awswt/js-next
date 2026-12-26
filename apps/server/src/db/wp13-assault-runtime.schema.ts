import type { DatabaseHandle } from './client.js';

const ensured = new WeakSet<DatabaseHandle>();

function statements(dialect: DatabaseHandle['dialect']): string[] {
  const big = dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  return [
    `CREATE TABLE IF NOT EXISTS p9_wp13_assault_runtime (
      player_id TEXT NOT NULL,
      season_key TEXT NOT NULL,
      stamina_at ${big} NOT NULL,
      layer INTEGER NOT NULL DEFAULT 1,
      strongholds_cleared INTEGER NOT NULL DEFAULT 0,
      dead_heroes_json TEXT NOT NULL DEFAULT '[]',
      refresh_at ${big} NOT NULL,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, season_key)
    )`,
  ];
}

export async function ensureAssaultRuntimeSchema(handle: DatabaseHandle): Promise<void> {
  if (ensured.has(handle)) return;
  for (const ddl of statements(handle.dialect)) {
    await handle.client.execute(ddl);
  }
  ensured.add(handle);
}
