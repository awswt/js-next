/**
 * Phase 7 WT-3 数据库表定义（SQLite + PostgreSQL 双端对齐）。
 *
 * - SQLite 定义用于本地单机 / Vitest 临时库；
 * - PostgreSQL 定义与 SQLite 逐列镜像对齐（64 位时间戳与计数器使用 bigint(mode:'number')，自增主键使用 serial）；
 * - 通过 getP7PveTowersTables() 按活动方言动态绑定表对象，不改动既有 schema.ts；
 * - 提供 ensureP7PveTowersTables(db) 幂等 DDL 初始化，便于独立挂载或尚未生成 drizzle 迁移时直接运行。
 */
import {
  bigint,
  integer as pgInteger,
  pgTable,
  serial,
  text as pgText,
  uniqueIndex as pgUniqueIndex,
  index as pgIndex,
} from 'drizzle-orm/pg-core';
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

/**
 * 36 封魔 · 组队协作副本队伍（原版 SealDevilDetail：idleader / idstage / idstep / count / disband）。
 * 一个队伍只进行一次整队讨伐：status='waiting' 招募布阵 → 队长开战后直接落库结果并转为 'ended'。
 */
export const p7SealDevilGroupSqlite = sqliteTable(
  'p7_sealdevil_groups',
  {
    id: text('id').primaryKey(),
    leaderId: text('leader_id')
      .notNull()
      .references(() => sqliteCoreSchema.players.id, { onDelete: 'cascade' }),
    leaderName: text('leader_name').notNull(),
    bossId: text('boss_id').notNull(),
    /** 原版 idstage（1..8） */
    stage: integer('stage').notNull(),
    /** 原版 idstep（1..3） */
    waveIndex: integer('wave_index').notNull(),
    /** 原版 sealdevil_campaigns.idcampaign */
    campaignId: integer('campaign_id').notNull(),
    status: text('status').notNull().default('waiting'),
    memberCount: integer('member_count').notNull().default(1),
    isWin: integer('is_win'),
    rewardsJson: text('rewards_json').notNull().default('[]'),
    reportsJson: text('reports_json').notNull().default('[]'),
    createdAt: integer('created_at').notNull(),
    endedAt: integer('ended_at'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('idx_p7_seal_group_leader').on(t.leaderId, t.status),
    index('idx_p7_seal_group_status').on(t.status, t.createdAt),
  ],
);

/** 36 封魔 · 队伍成员（原版 SDDetailMember：pos / gen1 / gen2 / is_ready / toleave 语义）。 */
export const p7SealDevilMemberSqlite = sqliteTable(
  'p7_sealdevil_members',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    groupId: text('group_id')
      .notNull()
      .references(() => p7SealDevilGroupSqlite.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => sqliteCoreSchema.players.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** 成员列位（0..3） */
    pos: integer('pos').notNull().default(0),
    level: integer('level').notNull().default(1),
    faceId: text('face_id').notNull().default('avatar_main'),
    isLeader: integer('is_leader').notNull().default(0),
    isReady: integer('is_ready').notNull().default(0),
    /** 主角（gen1）站位行 0..3 */
    gen1Pos: integer('gen1_pos').notNull().default(0),
    /** 副将（gen2）武将模板 id；未上阵为 null（协议通道按 0） */
    gen2Id: text('gen2_id'),
    /** 副将（gen2）站位行 0..3 */
    gen2Pos: integer('gen2_pos').notNull().default(1),
    rewardClaimedAt: integer('reward_claimed_at'),
    joinedAt: integer('joined_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p7_seal_member_group_player').on(t.groupId, t.playerId),
    index('idx_p7_seal_member_player').on(t.playerId),
  ],
);

/** 36 封魔 · 组队邀请消息（原版 SCSealDevilMessage_0x221 的 HTTP 轮询载体）。 */
export const p7SealDevilMessageSqlite = sqliteTable(
  'p7_sealdevil_messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /** 'nearby' = 附近邀请（全队可发）；'global' = 全服邀请（仅队长可发） */
    scope: text('scope').notNull(),
    senderId: text('sender_id').notNull(),
    senderName: text('sender_name').notNull(),
    groupId: text('group_id').notNull(),
    leaderId: text('leader_id').notNull(),
    content: text('content').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_p7_seal_message_scope').on(t.scope, t.createdAt)],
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

export const p7SealDevilGroupPg = pgTable(
  'p7_sealdevil_groups',
  {
    id: pgText('id').primaryKey(),
    leaderId: pgText('leader_id')
      .notNull()
      .references(() => pgCoreSchema.players.id, { onDelete: 'cascade' }),
    leaderName: pgText('leader_name').notNull(),
    bossId: pgText('boss_id').notNull(),
    stage: pgInteger('stage').notNull(),
    waveIndex: pgInteger('wave_index').notNull(),
    campaignId: pgInteger('campaign_id').notNull(),
    status: pgText('status').notNull().default('waiting'),
    memberCount: pgInteger('member_count').notNull().default(1),
    isWin: pgInteger('is_win'),
    rewardsJson: pgText('rewards_json').notNull().default('[]'),
    reportsJson: pgText('reports_json').notNull().default('[]'),
    createdAt: int64('created_at').notNull(),
    endedAt: int64('ended_at'),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    pgIndex('idx_p7_seal_group_leader').on(t.leaderId, t.status),
    pgIndex('idx_p7_seal_group_status').on(t.status, t.createdAt),
  ],
);

export const p7SealDevilMemberPg = pgTable(
  'p7_sealdevil_members',
  {
    id: serial('id').primaryKey(),
    groupId: pgText('group_id')
      .notNull()
      .references(() => p7SealDevilGroupPg.id, { onDelete: 'cascade' }),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgCoreSchema.players.id, { onDelete: 'cascade' }),
    name: pgText('name').notNull(),
    pos: pgInteger('pos').notNull().default(0),
    level: pgInteger('level').notNull().default(1),
    faceId: pgText('face_id').notNull().default('avatar_main'),
    isLeader: pgInteger('is_leader').notNull().default(0),
    isReady: pgInteger('is_ready').notNull().default(0),
    gen1Pos: pgInteger('gen1_pos').notNull().default(0),
    gen2Id: pgText('gen2_id'),
    gen2Pos: pgInteger('gen2_pos').notNull().default(1),
    rewardClaimedAt: int64('reward_claimed_at'),
    joinedAt: int64('joined_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    pgUniqueIndex('idx_p7_seal_member_group_player').on(t.groupId, t.playerId),
    pgIndex('idx_p7_seal_member_player').on(t.playerId),
  ],
);

export const p7SealDevilMessagePg = pgTable(
  'p7_sealdevil_messages',
  {
    id: serial('id').primaryKey(),
    scope: pgText('scope').notNull(),
    senderId: pgText('sender_id').notNull(),
    senderName: pgText('sender_name').notNull(),
    groupId: pgText('group_id').notNull(),
    leaderId: pgText('leader_id').notNull(),
    content: pgText('content').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [pgIndex('idx_p7_seal_message_scope').on(t.scope, t.createdAt)],
);

/* -------------------------------------------------------------------------- */
/* 3. 行类型与活动方言表选择器                                                   */
/* -------------------------------------------------------------------------- */

export type PlayerP7TowerProgressRow = typeof playerP7TowerProgressSqlite.$inferSelect;
export type PlayerP7SealDevilDailyRow = typeof playerP7SealDevilDailySqlite.$inferSelect;
export type PlayerP7TrialProgressRow = typeof playerP7TrialProgressSqlite.$inferSelect;
export type P7SealDevilGroupRow = typeof p7SealDevilGroupSqlite.$inferSelect;
export type P7SealDevilMemberRow = typeof p7SealDevilMemberSqlite.$inferSelect;
export type P7SealDevilMessageRow = typeof p7SealDevilMessageSqlite.$inferSelect;

export interface P7PveTowersTables {
  towerProgress: typeof playerP7TowerProgressSqlite;
  sealDevilDaily: typeof playerP7SealDevilDailySqlite;
  trialProgress: typeof playerP7TrialProgressSqlite;
  sealDevilGroups: typeof p7SealDevilGroupSqlite;
  sealDevilMembers: typeof p7SealDevilMemberSqlite;
  sealDevilMessages: typeof p7SealDevilMessageSqlite;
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
    sealDevilGroups: bindTable(p7SealDevilGroupSqlite, p7SealDevilGroupPg, dialect),
    sealDevilMembers: bindTable(p7SealDevilMemberSqlite, p7SealDevilMemberPg, dialect),
    sealDevilMessages: bindTable(p7SealDevilMessageSqlite, p7SealDevilMessagePg, dialect),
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
  `CREATE TABLE IF NOT EXISTS p7_sealdevil_groups (
    id TEXT PRIMARY KEY,
    leader_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    leader_name TEXT NOT NULL,
    boss_id TEXT NOT NULL,
    stage INTEGER NOT NULL,
    wave_index INTEGER NOT NULL,
    campaign_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'waiting',
    member_count INTEGER NOT NULL DEFAULT 1,
    is_win INTEGER,
    rewards_json TEXT NOT NULL DEFAULT '[]',
    reports_json TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    ended_at INTEGER,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p7_sealdevil_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id TEXT NOT NULL REFERENCES p7_sealdevil_groups(id) ON DELETE CASCADE,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    pos INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 1,
    face_id TEXT NOT NULL DEFAULT 'avatar_main',
    is_leader INTEGER NOT NULL DEFAULT 0,
    is_ready INTEGER NOT NULL DEFAULT 0,
    gen1_pos INTEGER NOT NULL DEFAULT 0,
    gen2_id TEXT,
    gen2_pos INTEGER NOT NULL DEFAULT 1,
    reward_claimed_at INTEGER,
    joined_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p7_sealdevil_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scope TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    group_id TEXT NOT NULL,
    leader_id TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p7_seal_group_leader ON p7_sealdevil_groups(leader_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_seal_group_status ON p7_sealdevil_groups(status, created_at)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p7_seal_member_group_player ON p7_sealdevil_members(group_id, player_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_seal_member_player ON p7_sealdevil_members(player_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_seal_message_scope ON p7_sealdevil_messages(scope, created_at)`,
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
  `CREATE TABLE IF NOT EXISTS p7_sealdevil_groups (
    id TEXT PRIMARY KEY,
    leader_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    leader_name TEXT NOT NULL,
    boss_id TEXT NOT NULL,
    stage INTEGER NOT NULL,
    wave_index INTEGER NOT NULL,
    campaign_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'waiting',
    member_count INTEGER NOT NULL DEFAULT 1,
    is_win INTEGER,
    rewards_json TEXT NOT NULL DEFAULT '[]',
    reports_json TEXT NOT NULL DEFAULT '[]',
    created_at BIGINT NOT NULL,
    ended_at BIGINT,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p7_sealdevil_members (
    id SERIAL PRIMARY KEY,
    group_id TEXT NOT NULL REFERENCES p7_sealdevil_groups(id) ON DELETE CASCADE,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    pos INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 1,
    face_id TEXT NOT NULL DEFAULT 'avatar_main',
    is_leader INTEGER NOT NULL DEFAULT 0,
    is_ready INTEGER NOT NULL DEFAULT 0,
    gen1_pos INTEGER NOT NULL DEFAULT 0,
    gen2_id TEXT,
    gen2_pos INTEGER NOT NULL DEFAULT 1,
    reward_claimed_at BIGINT,
    joined_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p7_sealdevil_messages (
    id SERIAL PRIMARY KEY,
    scope TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    group_id TEXT NOT NULL,
    leader_id TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p7_seal_group_leader ON p7_sealdevil_groups(leader_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_seal_group_status ON p7_sealdevil_groups(status, created_at)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p7_seal_member_group_player ON p7_sealdevil_members(group_id, player_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_seal_member_player ON p7_sealdevil_members(player_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_seal_message_scope ON p7_sealdevil_messages(scope, created_at)`,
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
