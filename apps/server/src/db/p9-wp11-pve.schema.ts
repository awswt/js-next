/**
 * Phase 9.5 WP11 高阶 PVE 副本群：幂等建表 DDL（SQLite + PostgreSQL 双端）。
 *
 * 正式迁移见 drizzle/0007_p9_wp11_pve.sql 与 drizzle-pg/0005_p9_wp11_pve.sql；
 * 本模块用于 migrate=false 的测试库/独立挂载场景，保证 4 张 `p9_wp11_*` 表存在。
 */
import type { DatabaseHandle } from './client.js';

export const P9_WP11_PVE_SQLITE_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS p9_wp11_daily (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    mode TEXT NOT NULL,
    date_key TEXT NOT NULL,
    attempts_used INTEGER NOT NULL DEFAULT 0,
    sweep_used INTEGER NOT NULL DEFAULT 0,
    extra_json TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (player_id, mode, date_key)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp11_daily_player ON p9_wp11_daily(player_id, mode)`,
  `CREATE TABLE IF NOT EXISTS p9_wp11_progress (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    mode TEXT NOT NULL,
    target_key TEXT NOT NULL,
    cleared INTEGER NOT NULL DEFAULT 0,
    clears INTEGER NOT NULL DEFAULT 0,
    best_score INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p9_wp11_progress_unique ON p9_wp11_progress(player_id, mode, target_key)`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp11_progress_player ON p9_wp11_progress(player_id, mode)`,
  `CREATE TABLE IF NOT EXISTS p9_wp11_claims (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    mode TEXT NOT NULL,
    claim_key TEXT NOT NULL,
    claimed_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p9_wp11_claims_unique ON p9_wp11_claims(player_id, mode, claim_key)`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp11_claims_player ON p9_wp11_claims(player_id, mode)`,
  `CREATE TABLE IF NOT EXISTS p9_wp11_mode_state (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    mode TEXT NOT NULL,
    state_json TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (player_id, mode)
  )`,
];

export const P9_WP11_PVE_PG_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS p9_wp11_daily (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    mode TEXT NOT NULL,
    date_key TEXT NOT NULL,
    attempts_used BIGINT NOT NULL DEFAULT 0,
    sweep_used BIGINT NOT NULL DEFAULT 0,
    extra_json TEXT NOT NULL DEFAULT '{}',
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (player_id, mode, date_key)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp11_daily_player ON p9_wp11_daily(player_id, mode)`,
  `CREATE TABLE IF NOT EXISTS p9_wp11_progress (
    id SERIAL PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    mode TEXT NOT NULL,
    target_key TEXT NOT NULL,
    cleared BIGINT NOT NULL DEFAULT 0,
    clears BIGINT NOT NULL DEFAULT 0,
    best_score BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p9_wp11_progress_unique ON p9_wp11_progress(player_id, mode, target_key)`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp11_progress_player ON p9_wp11_progress(player_id, mode)`,
  `CREATE TABLE IF NOT EXISTS p9_wp11_claims (
    id SERIAL PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    mode TEXT NOT NULL,
    claim_key TEXT NOT NULL,
    claimed_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p9_wp11_claims_unique ON p9_wp11_claims(player_id, mode, claim_key)`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp11_claims_player ON p9_wp11_claims(player_id, mode)`,
  `CREATE TABLE IF NOT EXISTS p9_wp11_mode_state (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    mode TEXT NOT NULL,
    state_json TEXT NOT NULL DEFAULT '{}',
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (player_id, mode)
  )`,
];

const initializedHandles = new WeakSet<DatabaseHandle>();

/** 幂等创建 WP11 4 张专属表；同一 DatabaseHandle 只执行一次。 */
export async function ensureP9Wp11PveTables(handle: DatabaseHandle): Promise<void> {
  if (initializedHandles.has(handle)) return;
  const statements = handle.dialect === 'postgres' ? P9_WP11_PVE_PG_DDL : P9_WP11_PVE_SQLITE_DDL;
  for (const sqlText of statements) {
    await handle.client.execute(sqlText);
  }
  initializedHandles.add(handle);
}
