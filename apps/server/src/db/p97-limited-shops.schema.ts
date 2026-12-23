/**
 * Phase 9.7 WP16 limited-shop purchase ledger (SQLite + PostgreSQL).
 *
 * The unique constraints are authoritative anti-replay guarantees:
 * - one purchase per player / wave / item;
 * - one result per player / requestId for idempotent HTTP retries.
 */
import { and, eq } from 'drizzle-orm';
import type { DatabaseHandle, DbExecutor } from './client.js';
import { getActiveSchemaDialect, type SchemaDialect } from './schema.js';
import { p97PlayerLimitedShopPurchases as playerLimitedShopPurchasesPg } from './schema.pg.js';
import { p97PlayerLimitedShopPurchases as playerLimitedShopPurchasesSqlite } from './schema.sqlite.js';

export const p97LimitedShopSqliteTables = {
  purchases: playerLimitedShopPurchasesSqlite,
} as const;

export const p97LimitedShopPgTables = {
  purchases: playerLimitedShopPurchasesPg,
} as const;

export type LimitedShopPurchaseRow =
  typeof playerLimitedShopPurchasesSqlite.$inferSelect;
export type NewLimitedShopPurchaseRow =
  typeof playerLimitedShopPurchasesSqlite.$inferInsert;

export function getP97LimitedShopTables(
  dialect: SchemaDialect = getActiveSchemaDialect(),
): typeof p97LimitedShopSqliteTables {
  return (
    dialect === 'postgres'
      ? p97LimitedShopPgTables
      : p97LimitedShopSqliteTables
  ) as unknown as typeof p97LimitedShopSqliteTables;
}

export const P97_LIMITED_SHOP_SQLITE_DDL = [
  `CREATE TABLE IF NOT EXISTS player_limited_shop_purchases (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    shop_limit_id INTEGER NOT NULL,
    item_id INTEGER NOT NULL,
    request_id TEXT NOT NULL,
    price_paid INTEGER NOT NULL,
    rewards_json TEXT NOT NULL,
    result_json TEXT NOT NULL,
    purchased_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p97_limited_shop_player_wave_item
    ON player_limited_shop_purchases(player_id, shop_limit_id, item_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p97_limited_shop_player_request
    ON player_limited_shop_purchases(player_id, request_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_limited_shop_wave
    ON player_limited_shop_purchases(shop_limit_id, purchased_at)`,
] as const;

export const P97_LIMITED_SHOP_PG_DDL = [
  `CREATE TABLE IF NOT EXISTS player_limited_shop_purchases (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    shop_limit_id BIGINT NOT NULL,
    item_id BIGINT NOT NULL,
    request_id TEXT NOT NULL,
    price_paid BIGINT NOT NULL,
    rewards_json TEXT NOT NULL,
    result_json TEXT NOT NULL,
    purchased_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p97_limited_shop_player_wave_item
    ON player_limited_shop_purchases(player_id, shop_limit_id, item_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p97_limited_shop_player_request
    ON player_limited_shop_purchases(player_id, request_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_limited_shop_wave
    ON player_limited_shop_purchases(shop_limit_id, purchased_at)`,
] as const;

const ensuredHandles = new WeakSet<DatabaseHandle>();

export async function ensureP97LimitedShopSchema(handle: DatabaseHandle): Promise<void> {
  if (ensuredHandles.has(handle)) return;
  const statements =
    handle.dialect === 'postgres'
      ? P97_LIMITED_SHOP_PG_DDL
      : P97_LIMITED_SHOP_SQLITE_DDL;
  for (const statement of statements) {
    await handle.client.execute(statement);
  }
  ensuredHandles.add(handle);
}

export function createP97LimitedShopRepository(
  exec: DbExecutor,
  dialect: SchemaDialect = getActiveSchemaDialect(),
) {
  const tables = () => getP97LimitedShopTables(dialect);

  return {
    async findByRequest(
      playerId: string,
      requestId: string,
    ): Promise<LimitedShopPurchaseRow | null> {
      const { purchases } = tables();
      const rows = await exec
        .select()
        .from(purchases)
        .where(
          and(
            eq(purchases.playerId, playerId),
            eq(purchases.requestId, requestId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    async findByWaveItem(
      playerId: string,
      shopLimitId: number,
      itemId: number,
    ): Promise<LimitedShopPurchaseRow | null> {
      const { purchases } = tables();
      const rows = await exec
        .select()
        .from(purchases)
        .where(
          and(
            eq(purchases.playerId, playerId),
            eq(purchases.shopLimitId, shopLimitId),
            eq(purchases.itemId, itemId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    async listByWave(
      playerId: string,
      shopLimitId: number,
    ): Promise<LimitedShopPurchaseRow[]> {
      const { purchases } = tables();
      return exec
        .select()
        .from(purchases)
        .where(
          and(
            eq(purchases.playerId, playerId),
            eq(purchases.shopLimitId, shopLimitId),
          ),
        );
    },

    async insert(row: NewLimitedShopPurchaseRow): Promise<void> {
      const { purchases } = tables();
      await exec.insert(purchases).values(row);
    },
  };
}

export type P97LimitedShopRepository = ReturnType<
  typeof createP97LimitedShopRepository
>;
