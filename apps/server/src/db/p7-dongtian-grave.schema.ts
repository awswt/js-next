/**
 * Wave R3-B：31 地宫（皇陵探宝）与 32 洞天福地专属表（SQLite + PostgreSQL 双端对齐）。
 *
 * - p7_grave_progress  玩家级地宫每日挑战计数
 * - p7_grave_clears    玩家 × 冢进度（首通时间 / 通关次数 / 待开宝箱 / 已开宝箱）
 * - p7_dongtian_dispatches  洞天派遣记录（ACTIVE / CLAIMED / CANCELLED）
 * - p7_dongtian_research    洞天研究流派等级（JSON：schoolId -> level）
 *
 * 通过 ensureP7DongtianGraveTables(handle) 幂等建表，双端 DDL 与 Drizzle 表逐列镜像。
 */
import {
  bigint,
  index as pgIndex,
  pgTable,
  serial,
  text as pgText,
  uniqueIndex as pgUniqueIndex,
} from 'drizzle-orm/pg-core';
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import type { DatabaseHandle, DbExecutor } from './client.js';
import { getActiveSchemaDialect, type SchemaDialect } from './schema.js';
import * as pgCoreSchema from './schema.pg.js';
import * as sqliteCoreSchema from './schema.sqlite.js';

const int64 = (name: string) => bigint(name, { mode: 'number' });

export type GraveDispatchStatus = 'ACTIVE' | 'CLAIMED' | 'CANCELLED';

/* -------------------------------------------------------------------------- */
/* 1. SQLite 表定义                                                            */
/* -------------------------------------------------------------------------- */

export const p7GraveProgressSqlite = sqliteTable('p7_grave_progress', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => sqliteCoreSchema.players.id, { onDelete: 'cascade' }),
  dateKey: text('date_key').notNull(),
  dailyChallengesUsed: integer('daily_challenges_used').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

export const p7GraveClearsSqlite = sqliteTable(
  'p7_grave_clears',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => sqliteCoreSchema.players.id, { onDelete: 'cascade' }),
    graveId: text('grave_id').notNull(),
    clears: integer('clears').notNull().default(0),
    firstClearedAt: integer('first_cleared_at'),
    pendingChests: integer('pending_chests').notNull().default(0),
    chestsClaimed: integer('chests_claimed').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p7_grave_clears_player_grave').on(t.playerId, t.graveId),
    index('idx_p7_grave_clears_player').on(t.playerId),
  ],
);

export const p7DongtianDispatchesSqlite = sqliteTable(
  'p7_dongtian_dispatches',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => sqliteCoreSchema.players.id, { onDelete: 'cascade' }),
    dongtianId: text('dongtian_id').notNull(),
    heroIdsJson: text('hero_ids_json').notNull().default('[]'),
    startedAt: integer('started_at').notNull(),
    finishAt: integer('finish_at').notNull(),
    status: text('status').notNull().default('ACTIVE'),
    claimedAt: integer('claimed_at'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('idx_p7_dongtian_dispatch_player_status').on(t.playerId, t.status),
    index('idx_p7_dongtian_dispatch_player_dongtian').on(t.playerId, t.dongtianId),
  ],
);

export const p7DongtianResearchSqlite = sqliteTable('p7_dongtian_research', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => sqliteCoreSchema.players.id, { onDelete: 'cascade' }),
  levelsJson: text('levels_json').notNull().default('{}'),
  updatedAt: integer('updated_at').notNull(),
});

/** 原版 db_character_graveinfo 的持久化映射：每日购买次数 / 5 格宝箱 / 开箱轮次 / 超级宝箱 / 活动宝箱 / 口袋。 */
export const p7GraveInfoSqlite = sqliteTable('p7_grave_info', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => sqliteCoreSchema.players.id, { onDelete: 'cascade' }),
  dateKey: text('date_key').notNull(),
  buytimes: integer('buytimes').notNull().default(0),
  chestsJson: text('chests_json').notNull().default('[0,0,0,0,0]'),
  chestOpen: integer('chest_open').notNull().default(0),
  chestTimes: integer('chest_times').notNull().default(0),
  superchestTimes: integer('superchest_times').notNull().default(0),
  eventChestTimes: integer('event_chest_times').notNull().default(0),
  eventMilestoneIdx: integer('event_milestone_idx').notNull().default(0),
  pocketJson: text('pocket_json').notNull().default('[]'),
  nextPocketId: integer('next_pocket_id').notNull().default(1),
  updatedAt: integer('updated_at').notNull(),
});

/** 原版 GraveCampaign：当前进行中的单冢 6 支部队推进状态（finish / soldier / showboss / reseted）。 */
export const p7GraveCampaignSqlite = sqliteTable('p7_grave_campaign', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => sqliteCoreSchema.players.id, { onDelete: 'cascade' }),
  graveId: text('grave_id').notNull(),
  finish: integer('finish').notNull().default(0),
  soldier: integer('soldier').notNull().default(0),
  showBoss: integer('show_boss').notNull().default(0),
  reseted: integer('reseted').notNull().default(0),
  startedAt: integer('started_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/** 洞天派遣期间的确定性突发事件（额外宝箱 / 守卫战），随派遣记录一并结算。 */
export const p7DongtianDispatchEventsSqlite = sqliteTable(
  'p7_dongtian_dispatch_events',
  {
    dispatchId: integer('dispatch_id')
      .primaryKey()
      .references(() => p7DongtianDispatchesSqlite.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => sqliteCoreSchema.players.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull().default('NONE'),
    rollBp: integer('roll_bp').notNull().default(0),
    extraRewardsJson: text('extra_rewards_json').notNull().default('[]'),
    battleReportJson: text('battle_report_json'),
    claimed: integer('claimed').notNull().default(0),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_p7_dongtian_dispatch_events_player').on(t.playerId)],
);

/** 既有表 p7_explore_daily 的只读/写 Drizzle 映射（表结构由 routes/p7-systems.ts 建表，本文件不重复建表）。 */
export const p7ExploreDailySqlite = sqliteTable('p7_explore_daily', {
  playerId: text('player_id').notNull(),
  dateKey: text('date_key').notNull(),
  usedCount: integer('used_count').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

/* -------------------------------------------------------------------------- */
/* 2. PostgreSQL 表定义（与 SQLite 逐列镜像对齐）                               */
/* -------------------------------------------------------------------------- */

export const p7GraveProgressPg = pgTable('p7_grave_progress', {
  playerId: pgText('player_id')
    .primaryKey()
    .references(() => pgCoreSchema.players.id, { onDelete: 'cascade' }),
  dateKey: pgText('date_key').notNull(),
  dailyChallengesUsed: int64('daily_challenges_used').notNull().default(0),
  updatedAt: int64('updated_at').notNull(),
});

export const p7GraveClearsPg = pgTable(
  'p7_grave_clears',
  {
    id: serial('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgCoreSchema.players.id, { onDelete: 'cascade' }),
    graveId: pgText('grave_id').notNull(),
    clears: int64('clears').notNull().default(0),
    firstClearedAt: int64('first_cleared_at'),
    pendingChests: int64('pending_chests').notNull().default(0),
    chestsClaimed: int64('chests_claimed').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    pgUniqueIndex('idx_p7_grave_clears_player_grave').on(t.playerId, t.graveId),
    pgIndex('idx_p7_grave_clears_player').on(t.playerId),
  ],
);

export const p7DongtianDispatchesPg = pgTable(
  'p7_dongtian_dispatches',
  {
    id: serial('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgCoreSchema.players.id, { onDelete: 'cascade' }),
    dongtianId: pgText('dongtian_id').notNull(),
    heroIdsJson: pgText('hero_ids_json').notNull().default('[]'),
    startedAt: int64('started_at').notNull(),
    finishAt: int64('finish_at').notNull(),
    status: pgText('status').notNull().default('ACTIVE'),
    claimedAt: int64('claimed_at'),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    pgIndex('idx_p7_dongtian_dispatch_player_status').on(t.playerId, t.status),
    pgIndex('idx_p7_dongtian_dispatch_player_dongtian').on(t.playerId, t.dongtianId),
  ],
);

export const p7DongtianResearchPg = pgTable('p7_dongtian_research', {
  playerId: pgText('player_id')
    .primaryKey()
    .references(() => pgCoreSchema.players.id, { onDelete: 'cascade' }),
  levelsJson: pgText('levels_json').notNull().default('{}'),
  updatedAt: int64('updated_at').notNull(),
});

export const p7GraveInfoPg = pgTable('p7_grave_info', {
  playerId: pgText('player_id')
    .primaryKey()
    .references(() => pgCoreSchema.players.id, { onDelete: 'cascade' }),
  dateKey: pgText('date_key').notNull(),
  buytimes: int64('buytimes').notNull().default(0),
  chestsJson: pgText('chests_json').notNull().default('[0,0,0,0,0]'),
  chestOpen: int64('chest_open').notNull().default(0),
  chestTimes: int64('chest_times').notNull().default(0),
  superchestTimes: int64('superchest_times').notNull().default(0),
  eventChestTimes: int64('event_chest_times').notNull().default(0),
  eventMilestoneIdx: int64('event_milestone_idx').notNull().default(0),
  pocketJson: pgText('pocket_json').notNull().default('[]'),
  nextPocketId: int64('next_pocket_id').notNull().default(1),
  updatedAt: int64('updated_at').notNull(),
});

export const p7GraveCampaignPg = pgTable('p7_grave_campaign', {
  playerId: pgText('player_id')
    .primaryKey()
    .references(() => pgCoreSchema.players.id, { onDelete: 'cascade' }),
  graveId: pgText('grave_id').notNull(),
  finish: int64('finish').notNull().default(0),
  soldier: int64('soldier').notNull().default(0),
  showBoss: int64('show_boss').notNull().default(0),
  reseted: int64('reseted').notNull().default(0),
  startedAt: int64('started_at').notNull(),
  updatedAt: int64('updated_at').notNull(),
});

export const p7DongtianDispatchEventsPg = pgTable(
  'p7_dongtian_dispatch_events',
  {
    dispatchId: int64('dispatch_id')
      .primaryKey()
      .references(() => p7DongtianDispatchesPg.id, { onDelete: 'cascade' }),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgCoreSchema.players.id, { onDelete: 'cascade' }),
    eventType: pgText('event_type').notNull().default('NONE'),
    rollBp: int64('roll_bp').notNull().default(0),
    extraRewardsJson: pgText('extra_rewards_json').notNull().default('[]'),
    battleReportJson: pgText('battle_report_json'),
    claimed: int64('claimed').notNull().default(0),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [pgIndex('idx_p7_dongtian_dispatch_events_player').on(t.playerId)],
);

export const p7ExploreDailyPg = pgTable('p7_explore_daily', {
  playerId: pgText('player_id').notNull(),
  dateKey: pgText('date_key').notNull(),
  usedCount: int64('used_count').notNull().default(0),
  updatedAt: int64('updated_at').notNull(),
});

/* -------------------------------------------------------------------------- */
/* 3. 行类型与活动方言表选择器                                                   */
/* -------------------------------------------------------------------------- */

export type P7GraveProgressRow = typeof p7GraveProgressSqlite.$inferSelect;
export type P7GraveClearsRow = typeof p7GraveClearsSqlite.$inferSelect;
export type P7DongtianDispatchRow = typeof p7DongtianDispatchesSqlite.$inferSelect;
export type P7DongtianResearchRow = typeof p7DongtianResearchSqlite.$inferSelect;
export type P7GraveInfoRow = typeof p7GraveInfoSqlite.$inferSelect;
export type P7GraveCampaignRow = typeof p7GraveCampaignSqlite.$inferSelect;
export type P7DongtianDispatchEventRow = typeof p7DongtianDispatchEventsSqlite.$inferSelect;

export interface P7DongtianGraveTables {
  graveProgress: typeof p7GraveProgressSqlite;
  graveClears: typeof p7GraveClearsSqlite;
  dongtianDispatches: typeof p7DongtianDispatchesSqlite;
  dongtianResearch: typeof p7DongtianResearchSqlite;
  exploreDaily: typeof p7ExploreDailySqlite;
  graveInfo: typeof p7GraveInfoSqlite;
  graveCampaign: typeof p7GraveCampaignSqlite;
  dispatchEvents: typeof p7DongtianDispatchEventsSqlite;
}

function bindTable<T>(sqliteTableObj: T, pgTableObj: unknown, dialect: SchemaDialect): T {
  return (dialect === 'postgres' ? pgTableObj : sqliteTableObj) as T;
}

/** 根据活动数据库方言返回对应的 Drizzle 表对象集合（静态类型与 SQLite 对齐）。 */
export function getP7DongtianGraveTables(dialect: SchemaDialect = getActiveSchemaDialect()): P7DongtianGraveTables {
  return {
    graveProgress: bindTable(p7GraveProgressSqlite, p7GraveProgressPg, dialect),
    graveClears: bindTable(p7GraveClearsSqlite, p7GraveClearsPg, dialect),
    dongtianDispatches: bindTable(p7DongtianDispatchesSqlite, p7DongtianDispatchesPg, dialect),
    dongtianResearch: bindTable(p7DongtianResearchSqlite, p7DongtianResearchPg, dialect),
    exploreDaily: bindTable(p7ExploreDailySqlite, p7ExploreDailyPg, dialect),
    graveInfo: bindTable(p7GraveInfoSqlite, p7GraveInfoPg, dialect),
    graveCampaign: bindTable(p7GraveCampaignSqlite, p7GraveCampaignPg, dialect),
    dispatchEvents: bindTable(p7DongtianDispatchEventsSqlite, p7DongtianDispatchEventsPg, dialect),
  };
}

/* -------------------------------------------------------------------------- */
/* 4. 幂等建表 DDL（SQLite + PG 双端）                                          */
/* -------------------------------------------------------------------------- */

export const P7_DONGTIAN_GRAVE_SQLITE_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS p7_grave_progress (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    date_key TEXT NOT NULL,
    daily_challenges_used INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p7_grave_clears (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    grave_id TEXT NOT NULL,
    clears INTEGER NOT NULL DEFAULT 0,
    first_cleared_at INTEGER,
    pending_chests INTEGER NOT NULL DEFAULT 0,
    chests_claimed INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p7_grave_clears_player_grave ON p7_grave_clears(player_id, grave_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_grave_clears_player ON p7_grave_clears(player_id)`,
  `CREATE TABLE IF NOT EXISTS p7_dongtian_dispatches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    dongtian_id TEXT NOT NULL,
    hero_ids_json TEXT NOT NULL DEFAULT '[]',
    started_at INTEGER NOT NULL,
    finish_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    claimed_at INTEGER,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p7_dongtian_dispatch_player_status ON p7_dongtian_dispatches(player_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_dongtian_dispatch_player_dongtian ON p7_dongtian_dispatches(player_id, dongtian_id)`,
  `CREATE TABLE IF NOT EXISTS p7_dongtian_research (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    levels_json TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p7_grave_info (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    date_key TEXT NOT NULL,
    buytimes INTEGER NOT NULL DEFAULT 0,
    chests_json TEXT NOT NULL DEFAULT '[0,0,0,0,0]',
    chest_open INTEGER NOT NULL DEFAULT 0,
    chest_times INTEGER NOT NULL DEFAULT 0,
    superchest_times INTEGER NOT NULL DEFAULT 0,
    event_chest_times INTEGER NOT NULL DEFAULT 0,
    event_milestone_idx INTEGER NOT NULL DEFAULT 0,
    pocket_json TEXT NOT NULL DEFAULT '[]',
    next_pocket_id INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p7_grave_campaign (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    grave_id TEXT NOT NULL,
    finish INTEGER NOT NULL DEFAULT 0,
    soldier INTEGER NOT NULL DEFAULT 0,
    show_boss INTEGER NOT NULL DEFAULT 0,
    reseted INTEGER NOT NULL DEFAULT 0,
    started_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p7_dongtian_dispatch_events (
    dispatch_id INTEGER PRIMARY KEY REFERENCES p7_dongtian_dispatches(id) ON DELETE CASCADE,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL DEFAULT 'NONE',
    roll_bp INTEGER NOT NULL DEFAULT 0,
    extra_rewards_json TEXT NOT NULL DEFAULT '[]',
    battle_report_json TEXT,
    claimed INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p7_dongtian_dispatch_events_player ON p7_dongtian_dispatch_events(player_id)`,
];

export const P7_DONGTIAN_GRAVE_PG_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS p7_grave_progress (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    date_key TEXT NOT NULL,
    daily_challenges_used BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p7_grave_clears (
    id SERIAL PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    grave_id TEXT NOT NULL,
    clears BIGINT NOT NULL DEFAULT 0,
    first_cleared_at BIGINT,
    pending_chests BIGINT NOT NULL DEFAULT 0,
    chests_claimed BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p7_grave_clears_player_grave ON p7_grave_clears(player_id, grave_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_grave_clears_player ON p7_grave_clears(player_id)`,
  `CREATE TABLE IF NOT EXISTS p7_dongtian_dispatches (
    id SERIAL PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    dongtian_id TEXT NOT NULL,
    hero_ids_json TEXT NOT NULL DEFAULT '[]',
    started_at BIGINT NOT NULL,
    finish_at BIGINT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    claimed_at BIGINT,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p7_dongtian_dispatch_player_status ON p7_dongtian_dispatches(player_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_dongtian_dispatch_player_dongtian ON p7_dongtian_dispatches(player_id, dongtian_id)`,
  `CREATE TABLE IF NOT EXISTS p7_dongtian_research (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    levels_json TEXT NOT NULL DEFAULT '{}',
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p7_grave_info (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    date_key TEXT NOT NULL,
    buytimes BIGINT NOT NULL DEFAULT 0,
    chests_json TEXT NOT NULL DEFAULT '[0,0,0,0,0]',
    chest_open BIGINT NOT NULL DEFAULT 0,
    chest_times BIGINT NOT NULL DEFAULT 0,
    superchest_times BIGINT NOT NULL DEFAULT 0,
    event_chest_times BIGINT NOT NULL DEFAULT 0,
    event_milestone_idx BIGINT NOT NULL DEFAULT 0,
    pocket_json TEXT NOT NULL DEFAULT '[]',
    next_pocket_id BIGINT NOT NULL DEFAULT 1,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p7_grave_campaign (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    grave_id TEXT NOT NULL,
    finish BIGINT NOT NULL DEFAULT 0,
    soldier BIGINT NOT NULL DEFAULT 0,
    show_boss BIGINT NOT NULL DEFAULT 0,
    reseted BIGINT NOT NULL DEFAULT 0,
    started_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p7_dongtian_dispatch_events (
    dispatch_id BIGINT PRIMARY KEY REFERENCES p7_dongtian_dispatches(id) ON DELETE CASCADE,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL DEFAULT 'NONE',
    roll_bp BIGINT NOT NULL DEFAULT 0,
    extra_rewards_json TEXT NOT NULL DEFAULT '[]',
    battle_report_json TEXT,
    claimed BIGINT NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p7_dongtian_dispatch_events_player ON p7_dongtian_dispatch_events(player_id)`,
];

const initializedHandles = new WeakSet<DatabaseHandle>();

/** 幂等创建洞天/地宫专属表；同一 DatabaseHandle 只执行一次。 */
export async function ensureP7DongtianGraveTables(handle: DatabaseHandle): Promise<void> {
  if (initializedHandles.has(handle)) return;
  const statements = handle.dialect === 'postgres' ? P7_DONGTIAN_GRAVE_PG_DDL : P7_DONGTIAN_GRAVE_SQLITE_DDL;
  for (const sqlText of statements) {
    await handle.client.execute(sqlText);
  }
  initializedHandles.add(handle);
}

/* -------------------------------------------------------------------------- */
/* 5. 复合唯一键表辅助类型                                                     */
/* -------------------------------------------------------------------------- */

export type DbExec = DbExecutor;
