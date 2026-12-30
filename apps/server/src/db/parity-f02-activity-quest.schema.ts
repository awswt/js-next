import type { DatabaseHandle } from './client.js';

const ensurePromises = new WeakMap<DatabaseHandle, Promise<void>>();

function statements(dialect: DatabaseHandle['dialect']): string[] {
  const big = dialect === 'sqlite' ? 'INTEGER' : 'BIGINT';
  return [
    `CREATE TABLE IF NOT EXISTS p9_activity_quest_claims (player_id TEXT NOT NULL, template_id INTEGER NOT NULL, claimed_at ${big} NOT NULL, PRIMARY KEY (player_id, template_id))`,
    `CREATE TABLE IF NOT EXISTS p9_activity_quest_progress (player_id TEXT NOT NULL, template_id INTEGER NOT NULL, count ${big} NOT NULL DEFAULT 0, updated_at ${big} NOT NULL, PRIMARY KEY (player_id, template_id))`,
  ];
}

export async function ensureParityF02Schema(handle: DatabaseHandle): Promise<void> {
  const existing = ensurePromises.get(handle);
  if (existing) return existing;
  const pending = (async () => {
    for (const ddl of statements(handle.dialect)) {
      await handle.client.execute(ddl);
    }
  })();
  ensurePromises.set(handle, pending);
  try {
    await pending;
  } catch (error) {
    ensurePromises.delete(handle);
    throw error;
  }
}
