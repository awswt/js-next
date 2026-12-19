/**
 * Phase 7 WT-3 数据库表定义（SQLite + PostgreSQL 双端对齐）。
 *
 * - SQLite 定义用于本地单机 / Vitest 临时库；
 * - PostgreSQL 定义与 SQLite 逐列镜像对齐（64 位时间戳与计数器使用 bigint(mode:'number')，自增主键使用 serial）；
 * - 通过 getP7PveTowersTables() 按活动方言动态绑定表对象，不改动既有 schema.ts；
 * - 提供 ensureP7PveTowersTables(db) 幂等 DDL 初始化，便于独立挂载或尚未生成 drizzle 迁移时直接运行。
 */
import { bigint, pgTable, serial, text as pgText, uniqueIndex as pgUniqueIndex, index as pgIndex } from 'drizzle-orm/pg-core';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { DatabaseHandle } from './client.js';
import { getActiveSchemaDialect, type SchemaDialect } from './schema.js';
import * as pgCoreSchema from './schema.pg.js';
import * as sqliteCoreSchema from './schema.sqlite.js';

const int64 = (name: string) => bigint(name, { mode: 'number' });

/* -------------------------------------------------------------------------- */
/* 1. SQLite 表定义                                                            */
/* -------------------------------------------------------------------------- */

export const playerP7TowerProgressSqlite = sqliteTable('player_p7_tower_progress', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => sqliteCoreSchema.players.id, { onDelete: 'cascade' }),
  maxClearedFloor: integer('max_cleared_floor').notNull().default(0),
  dateKey: text('date_key').notNull(),
  dailyChallengesUsed: integer('daily_challenges_used').notNull().default(0),
  claimedChestFloorsJson: text('claimed_chest_floors_json').notNull().default('[]'),
  pendingChestFloor: integer('pending_chest_floor'),
  removedChestItemIdsJson: text('removed_chest_item_ids_json').notNull().default('[]'),
  updatedAt: integer('updated_at').notNull(),
});

export const playerP7SealDevilDailySqlite = sqliteTable('player_p7_sealdevil_daily', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => sqliteCoreSchema.players.id, { onDelete: 'cascade' }),
  dateKey: text('date_key').notNull(),
  challengesUsed: integer('challenges_used').notNull().default(0),
  inspireStacks: integer('inspire_stacks').notNull().default(0),
  dailyDamageTotal: integer('daily_damage_total').notNull().default(0),
  claimedTierIdsJson: text('claimed_tier_ids_json').notNull().default('[]'),
  updatedAt: integer('updated_at').notNull(),
});

export const playerP7TrialProgressSqlite = sqliteTable(
  'player_p7_trial_progress',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => sqliteCoreSchema.players.id, { onDelete: 'cascade' }),
    trialId: text('trial_id').notNull(),
    clearedAt: integer('cleared_at'),
    clears: integer('clears').notNull().default(0),
    dateKey: text('date_key').notNull(),
    dailyAttempts: integer('daily_attempts').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p7_trial_player_trial').on(t.playerId, t.trialId),
    index('idx_p7_trial_player').on(t.playerId),
  ],
);

/* -------------------------------------------------------------------------- */
/* 2. PostgreSQL 表定义（与 SQLite 逐列镜像对齐）                               */
/* -------------------------------------------------------------------------- */

export const playerP7TowerProgressPg = pgTable('player_p7_tower_progress', {
  playerId: pgText('player_id')
    .primaryKey()
    .references(() => pgCoreSchema.players.id, { onDelete: 'cascade' }),
  maxClearedFloor: int64('max_cleared_floor').notNull().default(0),
  dateKey: pgText('date_key').notNull(),
  dailyChallengesUsed: int64('daily_challenges_used').notNull().default(0),
  claimedChestFloorsJson: pgText('claimed_chest_floors_json').notNull().default('[]'),
  pendingChestFloor: int64('pending_chest_floor'),
  removedChestItemIdsJson: pgText('removed_chest_item_ids_json').notNull().default('[]'),
  updatedAt: int64('updated_at').notNull(),
});

export const playerP7SealDevilDailyPg = pgTable('player_p7_sealdevil_daily', {
  playerId: pgText('player_id')
    .primaryKey()
    .references(() => pgCoreSchema.players.id, { onDelete: 'cascade' }),
  dateKey: pgText('date_key').notNull(),
  challengesUsed: int64('challenges_used').notNull().default(0),
  inspireStacks: int64('inspire_stacks').notNull().default(0),
  dailyDamageTotal: int64('daily_damage_total').notNull().default(0),
  claimedTierIdsJson: pgText('claimed_tier_ids_json').notNull().default('[]'),
  updatedAt: int64('updated_at').notNull(),
});

export const playerP7TrialProgressPg = pgTable(
  'player_p7_trial_progress',
  {
    id: serial('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgCoreSchema.players.id, { onDelete: 'cascade' }),
    trialId: pgText('trial_id').notNull(),
    clearedAt: int64('cleared_at'),
    clears: int64('clears').notNull().default(0),
    dateKey: pgText('date_key').notNull(),
    dailyAttempts: int64('daily_attempts').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    pgUniqueIndex('idx_p7_trial_player_trial').on(t.playerId, t.trialId),
    pgIndex('idx_p7_trial_player').on(t.playerId),
  ],
);

/* -------------------------------------------------------------------------- */
/* 3. 行类型与活动方言表选择器                                                   */
/* -------------------------------------------------------------------------- */

export type PlayerP7TowerProgressRow = typeof playerP7TowerProgressSqlite.$inferSelect;
export type PlayerP7SealDevilDailyRow = typeof playerP7SealDevilDailySqlite.$inferSelect;
export type PlayerP7TrialProgressRow = typeof playerP7TrialProgressSqlite.$inferSelect;

export interface P7PveTowersTables {
  towerProgress: typeof playerP7TowerProgressSqlite;
  sealDevilDaily: typeof playerP7SealDevilDailySqlite;
  trialProgress: typeof playerP7TrialProgressSqlite;
}

function bindTable<T>(sqliteTableObj: T, pgTableObj: unknown, dialect: SchemaDialect): T {
  return (dialect === 'postgres' ? pgTableObj : sqliteTableObj) as T;
}

/** 根据活动数据库方言返回对应的 Drizzle 表对象集合（静态类型与 SQLite 对齐）。 */
export function getP7PveTowersTables(dialect: SchemaDialect = getActiveSchemaDialect()): P7PveTowersTables {
  return {
    towerProgress: bindTable(playerP7TowerProgressSqlite, playerP7TowerProgressPg, dialect),
    sealDevilDaily: bindTable(playerP7SealDevilDailySqlite, playerP7SealDevilDailyPg, dialect),
    trialProgress: bindTable(playerP7TrialProgressSqlite, playerP7TrialProgressPg, dialect),
  };
}

/* -------------------------------------------------------------------------- */
/* 4. 幂等建表 DDL（SQLite + PG 双端）                                          */
/* -------------------------------------------------------------------------- */

export const P7_PVE_TOWERS_SQLITE_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS player_p7_tower_progress (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    max_cleared_floor INTEGER NOT NULL DEFAULT 0,
    date_key TEXT NOT NULL,
    daily_challenges_used INTEGER NOT NULL DEFAULT 0,
    claimed_chest_floors_json TEXT NOT NULL DEFAULT '[]',
    pending_chest_floor INTEGER,
    removed_chest_item_ids_json TEXT NOT NULL DEFAULT '[]',
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS player_p7_sealdevil_daily (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    date_key TEXT NOT NULL,
    challenges_used INTEGER NOT NULL DEFAULT 0,
    inspire_stacks INTEGER NOT NULL DEFAULT 0,
    daily_damage_total INTEGER NOT NULL DEFAULT 0,
    claimed_tier_ids_json TEXT NOT NULL DEFAULT '[]',
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS player_p7_trial_progress (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    trial_id TEXT NOT NULL,
    cleared_at INTEGER,
    clears INTEGER NOT NULL DEFAULT 0,
    date_key TEXT NOT NULL,
    daily_attempts INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p7_trial_player_trial ON player_p7_trial_progress(player_id, trial_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_trial_player ON player_p7_trial_progress(player_id)`,
];

export const P7_PVE_TOWERS_PG_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS player_p7_tower_progress (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    max_cleared_floor BIGINT NOT NULL DEFAULT 0,
    date_key TEXT NOT NULL,
    daily_challenges_used BIGINT NOT NULL DEFAULT 0,
    claimed_chest_floors_json TEXT NOT NULL DEFAULT '[]',
    pending_chest_floor BIGINT,
    removed_chest_item_ids_json TEXT NOT NULL DEFAULT '[]',
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS player_p7_sealdevil_daily (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    date_key TEXT NOT NULL,
    challenges_used BIGINT NOT NULL DEFAULT 0,
    inspire_stacks BIGINT NOT NULL DEFAULT 0,
    daily_damage_total BIGINT NOT NULL DEFAULT 0,
    claimed_tier_ids_json TEXT NOT NULL DEFAULT '[]',
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS player_p7_trial_progress (
    id SERIAL PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    trial_id TEXT NOT NULL,
    cleared_at BIGINT,
    clears BIGINT NOT NULL DEFAULT 0,
    date_key TEXT NOT NULL,
    daily_attempts BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p7_trial_player_trial ON player_p7_trial_progress(player_id, trial_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_trial_player ON player_p7_trial_progress(player_id)`,
];

const initializedHandles = new WeakSet<DatabaseHandle>();

/** 幂等创建 Phase 7 WT-3 专属表；同一 DatabaseHandle 只执行一次。 */
export async function ensureP7PveTowersTables(handle: DatabaseHandle): Promise<void> {
  if (initializedHandles.has(handle)) return;
  const statements = handle.dialect === 'postgres' ? P7_PVE_TOWERS_PG_DDL : P7_PVE_TOWERS_SQLITE_DDL;
  for (const sqlText of statements) {
    await handle.client.execute(sqlText);
  }
  initializedHandles.add(handle);
}
