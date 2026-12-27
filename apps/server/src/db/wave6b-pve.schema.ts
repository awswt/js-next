import type { DatabaseHandle } from './client.js';

/**
 * Wave 6B（PVE 新副本线）新增表：外传/精英战役、天界征战/无限幻境。
 *
 * 迁移文件（已在 main 底座提交占号，并行分支不得改号或改列名）：
 * - SQLite: `apps/server/drizzle/0028_wave_6b_pve.sql`
 * - PG:     `apps/server/drizzle-pg/0026_wave_6b_pve.sql`
 *
 * 表清单（完整列契约见 `docs/plans/WAVE-6-SCHEMA-CONTRACT.md`）：
 * - `player_anecdote_progress`   外传/精英战役进度（T6B-6）
 * - `player_anecdote_auto`       外传/精英自动托管（T6B-6）
 * - `anecdote_server_records`    全服最短回合/最快通关榜（T6B-6）
 * - `player_heaven_progress`     天界征战/无限幻境进度（T6B-8）
 *
 * 约定：时间戳为 Unix 毫秒整数（SQLite INTEGER / PG BIGINT），JSON 一律存 TEXT。
 * 迷宫（大富翁试炼迷宫 T6B-7）的表在 `wave6b-maze.schema.ts`，同属 0028 / 0026 迁移文件。
 */
const ensurePromises = new WeakMap<DatabaseHandle, Promise<void>>();

function statements(dialect: DatabaseHandle['dialect']): string[] {
  const big = dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  return [
    `CREATE TABLE IF NOT EXISTS player_anecdote_progress (
      player_id TEXT NOT NULL,
      campaign_id INTEGER NOT NULL,
      mode TEXT NOT NULL DEFAULT 'anecdote',
      cleared INTEGER NOT NULL DEFAULT 0,
      best_rounds INTEGER NOT NULL DEFAULT 0,
      best_clear_ms INTEGER NOT NULL DEFAULT 0,
      reward_claimed INTEGER NOT NULL DEFAULT 0,
      cleared_at ${big} NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, campaign_id, mode)
    )`,
    `CREATE TABLE IF NOT EXISTS player_anecdote_auto (
      player_id TEXT NOT NULL,
      campaign_id INTEGER NOT NULL,
      target_count INTEGER NOT NULL DEFAULT 0,
      completed_count INTEGER NOT NULL DEFAULT 0,
      started_at ${big} NOT NULL DEFAULT 0,
      interval_sec INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'IDLE',
      pending_rewards_json TEXT NOT NULL DEFAULT '[]',
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, campaign_id)
    )`,
    `CREATE TABLE IF NOT EXISTS anecdote_server_records (
      campaign_id INTEGER NOT NULL,
      mode TEXT NOT NULL DEFAULT 'anecdote',
      player_id TEXT NOT NULL,
      player_name TEXT NOT NULL DEFAULT '',
      best_rounds INTEGER NOT NULL DEFAULT 0,
      best_clear_ms INTEGER NOT NULL DEFAULT 0,
      first_clear_at ${big} NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (campaign_id, mode, player_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave6b_anecdote_records_rounds ON anecdote_server_records (campaign_id, mode, best_rounds)`,
    `CREATE INDEX IF NOT EXISTS idx_wave6b_anecdote_records_clear_ms ON anecdote_server_records (campaign_id, mode, best_clear_ms)`,
    `CREATE TABLE IF NOT EXISTS player_heaven_progress (
      player_id TEXT NOT NULL,
      heaven_id INTEGER NOT NULL,
      started INTEGER NOT NULL DEFAULT 0,
      finished INTEGER NOT NULL DEFAULT 0,
      current_layer INTEGER NOT NULL DEFAULT 0,
      cleared_layers_json TEXT NOT NULL DEFAULT '[]',
      progress_json TEXT NOT NULL DEFAULT '{}',
      next_refresh_at ${big} NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, heaven_id)
    )`,
  ];
}

/** 幂等建表（同一 handle 只执行一次；失败自动清除缓存以便重试）。 */
export async function ensureWave6bPveSchema(handle: DatabaseHandle): Promise<void> {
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
