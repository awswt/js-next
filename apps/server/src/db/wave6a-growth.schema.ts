import type { DatabaseHandle } from './client.js';

/**
 * Wave 6A（成长线）新增表：幂等建表 + 列契约真源。
 *
 * 迁移文件（已在 main 底座提交占号，并行分支不得改号或改列名）：
 * - SQLite: `apps/server/drizzle/0027_wave_6a_growth.sql`
 * - PG:     `apps/server/drizzle-pg/0025_wave_6a_growth.sql`
 *
 * 表清单（完整列契约见 `docs/plans/WAVE-6-SCHEMA-CONTRACT.md`）：
 * - `player_campaign_auto`           主线自动托管状态（T6A-1）
 * - `player_practice_exchange_daily` 修为兑换每日计数（T6A-2，UTC 日切）
 * - `player_divinity_mine`           神格采矿每日守军/冷却/收获（T6A-4）
 * - `player_shengjie_lottery_state`  圣阶抽卡卡包与保底计数（T6A-6）
 *
 * 约定：时间戳为 Unix 毫秒整数（SQLite INTEGER / PG BIGINT），JSON 一律存 TEXT。
 */
const ensurePromises = new WeakMap<DatabaseHandle, Promise<void>>();

function statements(dialect: DatabaseHandle['dialect']): string[] {
  const big = dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  return [
    `CREATE TABLE IF NOT EXISTS player_campaign_auto (
      player_id TEXT NOT NULL,
      stage_id INTEGER NOT NULL,
      target_count INTEGER NOT NULL DEFAULT 0,
      completed_count INTEGER NOT NULL DEFAULT 0,
      material_times INTEGER NOT NULL DEFAULT 0,
      started_at ${big} NOT NULL DEFAULT 0,
      interval_sec INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'IDLE',
      pending_rewards_json TEXT NOT NULL DEFAULT '[]',
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, stage_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave6a_campaign_auto_status ON player_campaign_auto (status)`,
    `CREATE TABLE IF NOT EXISTS player_practice_exchange_daily (
      player_id TEXT NOT NULL,
      date_key TEXT NOT NULL,
      exp_times INTEGER NOT NULL DEFAULT 0,
      gold_times INTEGER NOT NULL DEFAULT 0,
      money_times INTEGER NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, date_key)
    )`,
    `CREATE TABLE IF NOT EXISTS player_divinity_mine (
      player_id TEXT NOT NULL,
      date_key TEXT NOT NULL,
      defeated_mask INTEGER NOT NULL DEFAULT 0,
      killall INTEGER NOT NULL DEFAULT 0,
      cooldown_until ${big} NOT NULL DEFAULT 0,
      harvest_times INTEGER NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, date_key)
    )`,
    `CREATE TABLE IF NOT EXISTS player_shengjie_lottery_state (
      player_id TEXT NOT NULL PRIMARY KEY,
      bag_id INTEGER NOT NULL DEFAULT 0,
      free_times INTEGER NOT NULL DEFAULT 0,
      money_times INTEGER NOT NULL DEFAULT 0,
      gold_times INTEGER NOT NULL DEFAULT 0,
      baodi_times INTEGER NOT NULL DEFAULT 0,
      date_key TEXT NOT NULL DEFAULT '',
      updated_at ${big} NOT NULL
    )`,
  ];
}

/** 幂等建表（同一 handle 只执行一次；失败自动清除缓存以便重试）。 */
export async function ensureWave6aGrowthSchema(handle: DatabaseHandle): Promise<void> {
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
