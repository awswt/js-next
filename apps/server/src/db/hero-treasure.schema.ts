import type { DatabaseHandle } from './client.js';
import { ensureWave7ModuleSchema } from './wave7-ddl.js';

export const HERO_TREASURE_SCHEMA_MODULE = 'wp13-hero-treasure';

/**
 * 珍宝阁（英雄帖兑换）一次性/周期购买记录与请求级幂等表（ensure-only 幂等建表，不入静态 drizzle 迁移）。
 * 主键 (player_id, shop_id, period_key)：每件商品在对应周期内只能兑换一次；
 * p9_wp13_hero_treasure_requests 保存 requestId → 响应快照，弱网重试不重复扣英雄帖。
 */
export function ensureHeroTreasureSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, HERO_TREASURE_SCHEMA_MODULE, ({ big }) => [
    `CREATE TABLE IF NOT EXISTS p9_wp13_hero_treasure_purchases (
      player_id TEXT NOT NULL,
      shop_id ${big} NOT NULL,
      period_key TEXT NOT NULL DEFAULT 'lifetime',
      buy_count ${big} NOT NULL DEFAULT 1,
      cost ${big} NOT NULL DEFAULT 1,
      purchased_at ${big} NOT NULL,
      PRIMARY KEY (player_id, shop_id, period_key)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_p9_wp13_htp_player
      ON p9_wp13_hero_treasure_purchases (player_id, period_key)`,
    `CREATE TABLE IF NOT EXISTS p9_wp13_hero_treasure_requests (
      player_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at ${big} NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, request_id)
    )`,
  ]);
}
