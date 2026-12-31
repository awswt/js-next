import type { DatabaseHandle } from './client.js';
import { ensureWave7ModuleSchema } from './wave7-ddl.js';

/**
 * PARITY-F01 名将试炼独立 DDL（不改动 drizzle 静态迁移 / _journal.json / schema.sqlite.ts / schema.pg.ts）。
 * 双栈幂等建表：p9_trial_profiles（长期档案+当日状态+开服嘉奖资格日集合）、
 * p9_trial_enemy_state（每个 troop 战损兵力持久化，战败不回复）、
 * p9_trial_server_open_claims（开服嘉奖实际领取记录）、
 * p9_trial_requests（写操作请求级幂等响应）。
 */
export function ensureTrialSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'parity-f01-trial', ({ big }) => {
    return [
      `CREATE TABLE IF NOT EXISTS p9_trial_profiles (
        player_id TEXT PRIMARY KEY NOT NULL,
        cur_level ${big} NOT NULL DEFAULT 1,
        trial_rank ${big} NOT NULL DEFAULT 0,
        chest_got ${big} NOT NULL DEFAULT 0,
        stamina ${big} NOT NULL DEFAULT 4,
        boss_id ${big} NOT NULL DEFAULT 0,
        boss_killed ${big} NOT NULL DEFAULT 0,
        boss_cd ${big} NOT NULL DEFAULT 0,
        boss_lose_times ${big} NOT NULL DEFAULT 0,
        refresh_date_key TEXT NOT NULL DEFAULT '',
        server_open_award_days_json TEXT NOT NULL DEFAULT '[]',
        updated_at ${big} NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE IF NOT EXISTS p9_trial_enemy_state (
        player_id TEXT NOT NULL,
        campaign_id ${big} NOT NULL,
        category_id ${big} NOT NULL,
        idtroop ${big} NOT NULL,
        date_key TEXT NOT NULL DEFAULT '',
        soldiers_json TEXT NOT NULL DEFAULT '{}',
        finished INTEGER NOT NULL DEFAULT 0,
        updated_at ${big} NOT NULL DEFAULT 0,
        PRIMARY KEY (player_id, campaign_id, category_id, idtroop)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_p9_trial_enemy_player_date ON p9_trial_enemy_state (player_id, date_key)`,
      `CREATE TABLE IF NOT EXISTS p9_trial_server_open_claims (
        player_id TEXT NOT NULL,
        day ${big} NOT NULL,
        exp ${big} NOT NULL,
        claimed_at ${big} NOT NULL DEFAULT 0,
        PRIMARY KEY (player_id, day)
      )`,
      `CREATE TABLE IF NOT EXISTS p9_trial_requests (
        player_id TEXT NOT NULL,
        request_id TEXT NOT NULL,
        response_json TEXT NOT NULL,
        created_at ${big} NOT NULL DEFAULT 0,
        PRIMARY KEY (player_id, request_id)
      )`,
    ];
  });
}
