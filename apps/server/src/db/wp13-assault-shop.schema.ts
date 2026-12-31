import type { DatabaseHandle } from "./client.js";
import { ensureWave7ModuleSchema } from "./wave7-ddl.js";

export const ASSAULT_SHOP_SCHEMA_MODULE = "wp13-assault-shop";

/**
 * F-03 强袭商店独立持久化表（冻结迁移下通过 ensure 幂等建表）。
 * 仅存可消费积分与当期窗口购买计数，绝不改写累计 score。
 */
export function ensureAssaultShopSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, ASSAULT_SHOP_SCHEMA_MODULE, ({ big }) => [
    [
      "CREATE TABLE IF NOT EXISTS p9_wp13_assault_shop_state (",
      " player_id TEXT NOT NULL,",
      " season_key TEXT NOT NULL,",
      " group_id INTEGER NOT NULL DEFAULT 0,",
      " period_key TEXT NOT NULL DEFAULT '',",
      " period_score " + big + " NOT NULL DEFAULT 0,",
      " shop_score " + big + " NOT NULL DEFAULT 0,",
      " updated_at " + big + " NOT NULL DEFAULT 0,",
      " PRIMARY KEY (player_id, season_key))",
    ].join(""),
    [
      "CREATE TABLE IF NOT EXISTS p9_wp13_assault_shop_purchases (",
      " player_id TEXT NOT NULL,",
      " season_key TEXT NOT NULL,",
      " window_key TEXT NOT NULL,",
      " group_id INTEGER NOT NULL,",
      " item_row_id INTEGER NOT NULL,",
      " buy_count " + big + " NOT NULL DEFAULT 0,",
      " updated_at " + big + " NOT NULL DEFAULT 0,",
      " PRIMARY KEY (player_id, window_key, group_id, item_row_id))",
    ].join(""),
    [
      "CREATE TABLE IF NOT EXISTS p9_wp13_assault_shop_requests (",
      " player_id TEXT NOT NULL,",
      " request_id TEXT NOT NULL,",
      " response_json TEXT NOT NULL,",
      " created_at " + big + " NOT NULL DEFAULT 0,",
      " PRIMARY KEY (player_id, request_id))",
    ].join(""),
  ]);
}
