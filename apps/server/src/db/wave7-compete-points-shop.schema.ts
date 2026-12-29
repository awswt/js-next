import {
  integer as sqliteInteger,
  sqliteTable,
  text as sqliteText,
  index as sqliteIndex,
  uniqueIndex as sqliteUniqueIndex,
  primaryKey as sqlitePrimaryKey,
} from 'drizzle-orm/sqlite-core';
import {
  bigint as pgBigint,
  pgTable,
  text as pgText,
  index as pgIndex,
  uniqueIndex as pgUniqueIndex,
  primaryKey as pgPrimaryKey,
} from 'drizzle-orm/pg-core';
import { getActiveSchemaDialect } from './schema.js';
import { ensureWave7ModuleSchema, type Wave7DdlDialectTypes } from './wave7-ddl.js';
import type { DatabaseHandle } from './client.js';

const pgInt = (name: string) => pgBigint(name, { mode: 'number' });

/**
 * 阶段 7 · 57 组队战积分 + 58/59 通用 simple-shop（T7-D2）四张表：
 * - wave7_teamfight_member_points：个人周积分汇总（成员列 memberId，非 playerId）
 * - wave7_teamfight_point_logs：积分流水与防重账本（唯一 index uq_w7_tfp_log）
 * - wave7_teamfight_point_settlements：赛季结算发奖账本
 * - wave7_shop_purchase_orders：通用商店购买幂等订单
 */
const wave7TeamfightMemberPointsSqlite = sqliteTable(
  'wave7_teamfight_member_points',
  {
    seasonKey: sqliteText('season_key').notNull(),
    memberId: sqliteText('member_id').notNull(),
    points: sqliteInteger('points').notNull().default(0),
    killStreak: sqliteInteger('kill_streak').notNull().default(0),
    killCount: sqliteInteger('kill_count').notNull().default(0),
    occupyCount: sqliteInteger('occupy_count').notNull().default(0),
    mineCount: sqliteInteger('mine_count').notNull().default(0),
    updatedAt: sqliteInteger('updated_at').notNull(),
  },
  (t) => [
    sqlitePrimaryKey({ columns: [t.seasonKey, t.memberId] }),
    sqliteIndex('idx_w7_tf_pts_rank').on(t.seasonKey, t.points),
  ],
);

const wave7TeamfightMemberPointsPg = pgTable(
  'wave7_teamfight_member_points',
  {
    seasonKey: pgText('season_key').notNull(),
    memberId: pgText('member_id').notNull(),
    points: pgInt('points').notNull().default(0),
    killStreak: pgInt('kill_streak').notNull().default(0),
    killCount: pgInt('kill_count').notNull().default(0),
    occupyCount: pgInt('occupy_count').notNull().default(0),
    mineCount: pgInt('mine_count').notNull().default(0),
    updatedAt: pgInt('updated_at').notNull(),
  },
  (t) => [
    pgPrimaryKey({ columns: [t.seasonKey, t.memberId] }),
    pgIndex('idx_w7_tf_pts_rank').on(t.seasonKey, t.points),
  ],
);

const wave7TeamfightPointLogsSqlite = sqliteTable(
  'wave7_teamfight_point_logs',
  {
    id: sqliteText('id').primaryKey().notNull(),
    seasonKey: sqliteText('season_key').notNull(),
    memberId: sqliteText('member_id').notNull(),
    actionKey: sqliteText('action_key').notNull(),
    pointType: sqliteInteger('point_type').notNull(),
    points: sqliteInteger('points').notNull(),
    createdAt: sqliteInteger('created_at').notNull(),
  },
  (t) => [
    sqliteUniqueIndex('uq_w7_tfp_log').on(t.seasonKey, t.memberId, t.actionKey),
  ],
);

const wave7TeamfightPointLogsPg = pgTable(
  'wave7_teamfight_point_logs',
  {
    id: pgText('id').primaryKey().notNull(),
    seasonKey: pgText('season_key').notNull(),
    memberId: pgText('member_id').notNull(),
    actionKey: pgText('action_key').notNull(),
    pointType: pgInt('point_type').notNull(),
    points: pgInt('points').notNull(),
    createdAt: pgInt('created_at').notNull(),
  },
  (t) => [
    pgUniqueIndex('uq_w7_tfp_log').on(t.seasonKey, t.memberId, t.actionKey),
  ],
);

const wave7TeamfightPointSettlementsSqlite = sqliteTable(
  'wave7_teamfight_point_settlements',
  {
    seasonKey: sqliteText('season_key').notNull(),
    memberId: sqliteText('member_id').notNull(),
    rank: sqliteInteger('rank').notNull(),
    bonusRank: sqliteInteger('bonus_rank').notNull(),
    rewardsJson: sqliteText('rewards_json').notNull().default('[]'),
    settledAt: sqliteInteger('settled_at').notNull(),
  },
  (t) => [sqlitePrimaryKey({ columns: [t.seasonKey, t.memberId] })],
);

const wave7TeamfightPointSettlementsPg = pgTable(
  'wave7_teamfight_point_settlements',
  {
    seasonKey: pgText('season_key').notNull(),
    memberId: pgText('member_id').notNull(),
    rank: pgInt('rank').notNull(),
    bonusRank: pgInt('bonus_rank').notNull(),
    rewardsJson: pgText('rewards_json').notNull().default('[]'),
    settledAt: pgInt('settled_at').notNull(),
  },
  (t) => [pgPrimaryKey({ columns: [t.seasonKey, t.memberId] })],
);

const wave7ShopPurchaseOrdersSqlite = sqliteTable(
  'wave7_shop_purchase_orders',
  {
    playerId: sqliteText('player_id').notNull(),
    shopKind: sqliteText('shop_kind').notNull(),
    requestId: sqliteText('request_id').notNull(),
    itemId: sqliteInteger('item_id').notNull(),
    costJson: sqliteText('cost_json').notNull().default('{}'),
    rewardsJson: sqliteText('rewards_json').notNull().default('[]'),
    resultJson: sqliteText('result_json').notNull().default('{}'),
    createdAt: sqliteInteger('created_at').notNull(),
  },
  (t) => [sqlitePrimaryKey({ columns: [t.playerId, t.shopKind, t.requestId] })],
);

const wave7ShopPurchaseOrdersPg = pgTable(
  'wave7_shop_purchase_orders',
  {
    playerId: pgText('player_id').notNull(),
    shopKind: pgText('shop_kind').notNull(),
    requestId: pgText('request_id').notNull(),
    itemId: pgInt('item_id').notNull(),
    costJson: pgText('cost_json').notNull().default('{}'),
    rewardsJson: pgText('rewards_json').notNull().default('[]'),
    resultJson: pgText('result_json').notNull().default('{}'),
    createdAt: pgInt('created_at').notNull(),
  },
  (t) => [pgPrimaryKey({ columns: [t.playerId, t.shopKind, t.requestId] })],
);

export type Wave7TeamfightMemberPointsRow = typeof wave7TeamfightMemberPointsSqlite.$inferSelect;
export type Wave7TeamfightPointLogRow = typeof wave7TeamfightPointLogsSqlite.$inferSelect;
export type Wave7TeamfightPointSettlementRow =
  typeof wave7TeamfightPointSettlementsSqlite.$inferSelect;
export type Wave7ShopPurchaseOrderRow = typeof wave7ShopPurchaseOrdersSqlite.$inferSelect;

/** 57 积分三表 + 58/59 商店订单表统一返回（getWave7CompeteTables()）。 */
export function getWave7CompeteTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const sqliteTables = {
    wave7TeamfightMemberPoints: wave7TeamfightMemberPointsSqlite,
    wave7TeamfightPointLogs: wave7TeamfightPointLogsSqlite,
    wave7TeamfightPointSettlements: wave7TeamfightPointSettlementsSqlite,
    wave7ShopPurchaseOrders: wave7ShopPurchaseOrdersSqlite,
  };
  const pgTables = {
    wave7TeamfightMemberPoints: wave7TeamfightMemberPointsPg,
    wave7TeamfightPointLogs: wave7TeamfightPointLogsPg,
    wave7TeamfightPointSettlements: wave7TeamfightPointSettlementsPg,
    wave7ShopPurchaseOrders: wave7ShopPurchaseOrdersPg,
  };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}

/** 57 积分三表的模块级视图（供 58/59 单独引用商店订单表时分离）。 */
export function getWave7TeamfightPointTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const all = getWave7CompeteTables(dialect);
  return {
    wave7TeamfightMemberPoints: all.wave7TeamfightMemberPoints,
    wave7TeamfightPointLogs: all.wave7TeamfightPointLogs,
    wave7TeamfightPointSettlements: all.wave7TeamfightPointSettlements,
  };
}

function competeStatements({ big }: Wave7DdlDialectTypes): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS wave7_teamfight_member_points (
      season_key TEXT NOT NULL,
      member_id TEXT NOT NULL,
      points ${big} NOT NULL DEFAULT 0,
      kill_streak ${big} NOT NULL DEFAULT 0,
      kill_count ${big} NOT NULL DEFAULT 0,
      occupy_count ${big} NOT NULL DEFAULT 0,
      mine_count ${big} NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (season_key, member_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_w7_tf_pts_rank ON wave7_teamfight_member_points (season_key, points)`,
    `CREATE TABLE IF NOT EXISTS wave7_teamfight_point_logs (
      id TEXT NOT NULL PRIMARY KEY,
      season_key TEXT NOT NULL,
      member_id TEXT NOT NULL,
      action_key TEXT NOT NULL,
      point_type ${big} NOT NULL,
      points ${big} NOT NULL,
      created_at ${big} NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_w7_tfp_log ON wave7_teamfight_point_logs (season_key, member_id, action_key)`,
    `CREATE TABLE IF NOT EXISTS wave7_teamfight_point_settlements (
      season_key TEXT NOT NULL,
      member_id TEXT NOT NULL,
      rank ${big} NOT NULL,
      bonus_rank ${big} NOT NULL,
      rewards_json TEXT NOT NULL DEFAULT '[]',
      settled_at ${big} NOT NULL,
      PRIMARY KEY (season_key, member_id)
    )`,
    `CREATE TABLE IF NOT EXISTS wave7_shop_purchase_orders (
      player_id TEXT NOT NULL,
      shop_kind TEXT NOT NULL,
      request_id TEXT NOT NULL,
      item_id ${big} NOT NULL,
      cost_json TEXT NOT NULL DEFAULT '{}',
      rewards_json TEXT NOT NULL DEFAULT '[]',
      result_json TEXT NOT NULL DEFAULT '{}',
      created_at ${big} NOT NULL,
      PRIMARY KEY (player_id, shop_kind, request_id)
    )`,
  ];
}

export function ensureWave7CompetePointsShopSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'wave7-compete-points-shop', (types) =>
    competeStatements(types),
  );
}
