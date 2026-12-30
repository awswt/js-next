import type { DatabaseHandle } from './client.js';

/**
 * 珍宝阁（英雄帖兑换）一次性/周期购买记录表（ensure-only 幂等建表，不入静态 drizzle 迁移）。
 * 主键 (player_id, shop_id, period_key)：每件商品在对应周期内只能兑换一次。
 */
const purchaseTableSql = `
  CREATE TABLE IF NOT EXISTS p9_wp13_hero_treasure_purchases (
    player_id TEXT NOT NULL,
    shop_id INTEGER NOT NULL,
    period_key TEXT NOT NULL DEFAULT 'lifetime',
    buy_count INTEGER NOT NULL DEFAULT 1,
    cost INTEGER NOT NULL DEFAULT 1,
    purchased_at BIGINT NOT NULL,
    PRIMARY KEY (player_id, shop_id, period_key)
  )`;

const indexSql = `
  CREATE INDEX IF NOT EXISTS idx_p9_wp13_htp_player
  ON p9_wp13_hero_treasure_purchases (player_id, period_key)`;

const ensured = new WeakMap<DatabaseHandle, Promise<void>>();

export function ensureHeroTreasureSchema(handle: DatabaseHandle): Promise<void> {
  const existing = ensured.get(handle);
  if (existing) return existing;
  const promise = (async () => {
    await handle.client.execute(purchaseTableSql.trim());
    await handle.client.execute(indexSql.trim());
  })();
  ensured.set(handle, promise);
  promise.catch(() => {
    if (ensured.get(handle) === promise) ensured.delete(handle);
  });
  return promise;
}
