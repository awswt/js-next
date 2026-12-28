import type { DatabaseHandle } from './client.js';

/**
 * Wave 6B（大富翁试炼迷宫 T6B-7）新增表：迷宫全局体力 + 单局棋盘运行态。
 *
 * 迁移文件（与 `wave6b-pve.schema.ts` 同属一个迁移，已在 main 底座提交占号）：
 * - SQLite: `apps/server/drizzle/0028_wave_6b_pve.sql`
 * - PG:     `apps/server/drizzle-pg/0026_wave_6b_pve.sql`
 *
 * 表清单（完整列契约见 `docs/plans/WAVE-6-SCHEMA-CONTRACT.md`）：
 * - `player_maze_stamina`  玩家迷宫全局体力与当日购买次数（每人一行）
 * - `player_maze_runs`     单局棋盘状态（每人每迷宫一行：棋盘格、位置、方向、HP、附身神仙、遥控骰子、待决事件）
 *
 * 注意：`player_maze`（旧表）是既有 `maze` 存档，与本模块无关，切勿混用。
 */
const ensurePromises = new WeakMap<DatabaseHandle, Promise<void>>();

function statements(dialect: DatabaseHandle['dialect']): string[] {
  const big = dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  return [
    `CREATE TABLE IF NOT EXISTS player_maze_stamina (
      player_id TEXT NOT NULL PRIMARY KEY,
      stamina INTEGER NOT NULL DEFAULT 0,
      stamina_at ${big} NOT NULL DEFAULT 0,
      buy_times INTEGER NOT NULL DEFAULT 0,
      buy_date_key TEXT NOT NULL DEFAULT '',
      updated_at ${big} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS player_maze_runs (
      player_id TEXT NOT NULL,
      trial_id INTEGER NOT NULL,
      seed ${big} NOT NULL DEFAULT 0,
      board_json TEXT NOT NULL DEFAULT '[]',
      pos_x INTEGER NOT NULL DEFAULT 0,
      pos_y INTEGER NOT NULL DEFAULT 0,
      dir INTEGER NOT NULL DEFAULT 0,
      hp INTEGER NOT NULL DEFAULT 0,
      max_hp INTEGER NOT NULL DEFAULT 0,
      turn INTEGER NOT NULL DEFAULT 0,
      god_id INTEGER NOT NULL DEFAULT 0,
      god_turns INTEGER NOT NULL DEFAULT 0,
      remote_dice INTEGER NOT NULL DEFAULT 0,
      pending_event_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      started_at ${big} NOT NULL DEFAULT 0,
      finished_at ${big} NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, trial_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave6b_maze_runs_status ON player_maze_runs (player_id, status)`,
  ];
}

/** 幂等建表（同一 handle 只执行一次；失败自动清除缓存以便重试）。 */
export async function ensureWave6bMazeSchema(handle: DatabaseHandle): Promise<void> {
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
