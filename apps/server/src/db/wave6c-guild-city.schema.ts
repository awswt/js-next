import type { DatabaseHandle } from './client.js';

/**
 * Wave 6C（公会/主城玩法线）新增表：建筑怪物、好友协助、公会 BOSS、公会神树、公会抽奖、公告、贵族任务。
 *
 * 迁移文件（已在 main 底座提交占号，并行分支不得改号或改列名）：
 * - SQLite: `apps/server/drizzle/0029_wave_6c_guild_city.sql`
 * - PG:     `apps/server/drizzle-pg/0027_wave_6c_guild_city.sql`
 *
 * 表清单（完整列契约见 `docs/plans/WAVE-6-SCHEMA-CONTRACT.md`）：
 * - `player_building_monsters`        主城建筑刷怪（T6C-5）
 * - `player_friend_monster_assists`   好友协助击杀次数（T6C-5，UTC 日切）
 * - `guild_boss_state`                公会 BOSS 当前状态（T6C-6，每公会每战役一行）
 * - `guild_boss_damage`               个人伤害累计与排行（T6C-6）
 * - `guild_boss_records`              公会 BOSS 战报记录（T6C-6）
 * - `guild_boss_claims`               公会 BOSS 奖励领取留痕（T6C-6，幂等键）
 * - `guild_tree_state`                公会神树状态（T6C-7，每公会一行）
 * - `guild_tree_participants`         神树浇水/召唤参与计数（T6C-7，UTC 日切）
 * - `guild_lottery_draws`             公会抽奖每日/每周次数（T6C-7）
 * - `guild_notices`                   公会公告/神树邀请通知（T6C-7）
 * - `player_premium_quests`           贵族任务进度与领奖（T6C-8）
 *
 * 约定：时间戳为 Unix 毫秒整数（SQLite INTEGER / PG BIGINT），JSON 一律存 TEXT。
 * 既有公会表（p9_wp13_guilds/members/applications/techs/donations/claim_ledger）不动。
 */
const ensurePromises = new WeakMap<DatabaseHandle, Promise<void>>();

function statements(dialect: DatabaseHandle['dialect']): string[] {
  const big = dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  return [
    `CREATE TABLE IF NOT EXISTS player_building_monsters (
      player_id TEXT NOT NULL,
      monster_id TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT '',
      hp INTEGER NOT NULL DEFAULT 0,
      max_hp INTEGER NOT NULL DEFAULT 0,
      spawned_at ${big} NOT NULL DEFAULT 0,
      cleared_at ${big} NOT NULL DEFAULT 0,
      date_key TEXT NOT NULL DEFAULT '',
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, monster_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave6c_building_monsters_player ON player_building_monsters (player_id, date_key)`,
    `CREATE TABLE IF NOT EXISTS player_friend_monster_assists (
      player_id TEXT NOT NULL,
      friend_id TEXT NOT NULL,
      date_key TEXT NOT NULL,
      assists INTEGER NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, friend_id, date_key)
    )`,
    `CREATE TABLE IF NOT EXISTS guild_boss_state (
      guild_id TEXT NOT NULL,
      campaign_id INTEGER NOT NULL,
      boss_id INTEGER NOT NULL DEFAULT 0,
      hp ${big} NOT NULL DEFAULT 0,
      max_hp ${big} NOT NULL DEFAULT 0,
      valid_until ${big} NOT NULL DEFAULT 0,
      last_refresh_at ${big} NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (guild_id, campaign_id)
    )`,
    `CREATE TABLE IF NOT EXISTS guild_boss_damage (
      guild_id TEXT NOT NULL,
      campaign_id INTEGER NOT NULL,
      player_id TEXT NOT NULL,
      damage ${big} NOT NULL DEFAULT 0,
      hits INTEGER NOT NULL DEFAULT 0,
      date_key TEXT NOT NULL DEFAULT '',
      updated_at ${big} NOT NULL,
      PRIMARY KEY (guild_id, campaign_id, player_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave6c_boss_damage_rank ON guild_boss_damage (guild_id, campaign_id, damage)`,
    `CREATE TABLE IF NOT EXISTS guild_boss_records (
      id TEXT NOT NULL PRIMARY KEY,
      guild_id TEXT NOT NULL,
      campaign_id INTEGER NOT NULL,
      player_id TEXT NOT NULL,
      boss_id INTEGER NOT NULL DEFAULT 0,
      damage ${big} NOT NULL DEFAULT 0,
      killed INTEGER NOT NULL DEFAULT 0,
      report_json TEXT NOT NULL DEFAULT '{}',
      created_at ${big} NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave6c_boss_records_guild ON guild_boss_records (guild_id, campaign_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS guild_boss_claims (
      guild_id TEXT NOT NULL,
      campaign_id INTEGER NOT NULL,
      player_id TEXT NOT NULL,
      claim_kind TEXT NOT NULL,
      claimed_at ${big} NOT NULL,
      PRIMARY KEY (guild_id, campaign_id, player_id, claim_kind)
    )`,
    `CREATE TABLE IF NOT EXISTS guild_tree_state (
      guild_id TEXT NOT NULL PRIMARY KEY,
      level INTEGER NOT NULL DEFAULT 1,
      growth INTEGER NOT NULL DEFAULT 0,
      water_count INTEGER NOT NULL DEFAULT 0,
      summon_ready_at ${big} NOT NULL DEFAULT 0,
      date_key TEXT NOT NULL DEFAULT '',
      updated_at ${big} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS guild_tree_participants (
      guild_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      date_key TEXT NOT NULL,
      water_times INTEGER NOT NULL DEFAULT 0,
      summon_times INTEGER NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (guild_id, player_id, date_key)
    )`,
    `CREATE TABLE IF NOT EXISTS guild_lottery_draws (
      guild_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      date_key TEXT NOT NULL,
      week_key TEXT NOT NULL DEFAULT '',
      draws INTEGER NOT NULL DEFAULT 0,
      week_draws INTEGER NOT NULL DEFAULT 0,
      last_draw_at ${big} NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (guild_id, player_id, date_key)
    )`,
    `CREATE TABLE IF NOT EXISTS guild_notices (
      id TEXT NOT NULL PRIMARY KEY,
      guild_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'notice',
      player_id TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at ${big} NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave6c_guild_notices_guild ON guild_notices (guild_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS player_premium_quests (
      player_id TEXT NOT NULL,
      quest_line TEXT NOT NULL,
      step INTEGER NOT NULL DEFAULT 0,
      gold_paid INTEGER NOT NULL DEFAULT 0,
      gold_claims_json TEXT NOT NULL DEFAULT '[]',
      claimed_at ${big} NOT NULL DEFAULT 0,
      date_key TEXT NOT NULL DEFAULT '',
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, quest_line)
    )`,
  ];
}

/** 幂等建表（同一 handle 只执行一次；失败自动清除缓存以便重试）。 */
export async function ensureWave6cGuildCitySchema(handle: DatabaseHandle): Promise<void> {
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
