/**
 * Phase 9.5 WP10 数据库 Schema 与仓库层（SQLite + PostgreSQL 双方言）。
 *
 * 表统一使用 `p9_wp10_` 前缀，避免与其他 WP 分支并行开发时的表名冲突：
 * - p9_wp10_player_equipment   装备/玄铁炼化实例
 * - p9_wp10_player_amulets     护符实例（开槽/神铸/宝石槽）
 * - p9_wp10_player_artifacts   法宝实例（升级/降级/继承/制衡）
 * - p9_wp10_player_gems        宝石实例
 * - p9_wp10_player_runes       符石实例
 * - p9_wp10_player_tech_nodes  已研究科技节点等级（player_id + node_id 唯一）
 * - p9_wp10_player_tech_state  科技队列/队列槽购买/CD 清除计数
 * - p9_wp10_action_log         幂等动作日志（player_id + idempotency_key 唯一，防重复领取）
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  bigint,
  boolean as pgBoolean,
  index as pgIndex,
  pgTable,
  text as pgText,
  uniqueIndex as pgUniqueIndex,
} from 'drizzle-orm/pg-core';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { DatabaseHandle, DbExecutor } from './client.js';
import { getActiveSchemaDialect, type SchemaDialect } from './schema.js';
import { players as sqlitePlayers } from './schema.sqlite.js';
import { players as pgPlayers } from './schema.pg.js';

const pgInt64 = (name: string) => bigint(name, { mode: 'number' });

/* -------------------------------------------------------------------------- */
/* 1. SQLite 方言                                                             */
/* -------------------------------------------------------------------------- */

const wp10EquipmentSqlite = sqliteTable(
  'p9_wp10_player_equipment',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull().default('EQUIPMENT'),
    templateId: text('template_id').notNull(),
    name: text('name').notNull(),
    slot: text('slot').notNull(),
    equipmentType: integer('equipment_type').notNull().default(1),
    quality: integer('quality').notNull().default(2),
    setId: integer('set_id').notNull().default(0),
    specialityId: integer('speciality_id'),
    rank: integer('rank').notNull().default(2),
    forgeLevel: integer('forge_level').notNull().default(0),
    forgeExp: integer('forge_exp').notNull().default(0),
    enhanceLevel: integer('enhance_level').notNull().default(0),
    equippedHeroId: text('equipped_hero_id'),
    locked: integer('locked', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('idx_p9_wp10_equipment_player').on(t.playerId),
    index('idx_p9_wp10_equipment_hero').on(t.playerId, t.equippedHeroId),
  ],
);

const wp10AmuletSqlite = sqliteTable(
  'p9_wp10_player_amulets',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    templateId: integer('template_id').notNull(),
    name: text('name').notNull(),
    quality: integer('quality').notNull().default(2),
    rank: integer('rank').notNull().default(1),
    socketOpens: integer('socket_opens').notNull().default(0),
    forgeCount: integer('forge_count').notNull().default(0),
    specialId: integer('special_id'),
    activeGemSuitId: text('active_gem_suit_id'),
    equippedHeroId: text('equipped_hero_id'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('idx_p9_wp10_amulets_player').on(t.playerId)],
);

const wp10ArtifactSqlite = sqliteTable(
  'p9_wp10_player_artifacts',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    templateId: integer('template_id').notNull(),
    name: text('name').notNull(),
    quality: integer('quality').notNull().default(2),
    level: integer('level').notNull().default(1),
    exp: integer('exp').notNull().default(0),
    forgeLevel: integer('forge_level').notNull().default(0),
    equippedHeroId: text('equipped_hero_id'),
    inheritCount: integer('inherit_count').notNull().default(0),
    zhihengCount: integer('zhiheng_count').notNull().default(0),
    lastZhihengAt: integer('last_zhiheng_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('idx_p9_wp10_artifacts_player').on(t.playerId)],
);

const wp10GemSqlite = sqliteTable(
  'p9_wp10_player_gems',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    templateId: integer('template_id').notNull(),
    name: text('name').notNull(),
    quality: integer('quality').notNull().default(2),
    level: integer('level').notNull().default(1),
    exp: integer('exp').notNull().default(0),
    equippedAmuletId: text('equipped_amulet_id'),
    socketIndex: integer('socket_index'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('idx_p9_wp10_gems_player').on(t.playerId),
    uniqueIndex('uq_p9_wp10_gems_amulet_socket').on(t.playerId, t.equippedAmuletId, t.socketIndex),
  ],
);

const wp10RuneSqlite = sqliteTable(
  'p9_wp10_player_runes',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    templateId: integer('template_id').notNull(),
    runeType: integer('rune_type').notNull(),
    rank: integer('rank').notNull().default(1),
    level: integer('level').notNull().default(1),
    equippedHeroId: text('equipped_hero_id'),
    slotIndex: integer('slot_index'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('idx_p9_wp10_runes_player').on(t.playerId),
    uniqueIndex('uq_p9_wp10_runes_hero_slot').on(t.playerId, t.equippedHeroId, t.slotIndex),
  ],
);

const wp10TechNodeSqlite = sqliteTable(
  'p9_wp10_player_tech_nodes',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    nodeId: integer('node_id').notNull(),
    branch: integer('branch').notNull(),
    level: integer('level').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('uq_p9_wp10_tech_nodes_player_node').on(t.playerId, t.nodeId),
    index('idx_p9_wp10_tech_nodes_branch').on(t.playerId, t.branch),
  ],
);

const wp10TechStateSqlite = sqliteTable('p9_wp10_player_tech_state', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
  queueSlots: integer('queue_slots').notNull().default(1),
  queueJson: text('queue_json').notNull().default('[]'),
  queueBuys: integer('queue_buys').notNull().default(0),
  cdClearCount: integer('cd_clear_count').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

const wp10ActionLogSqlite = sqliteTable(
  'p9_wp10_action_log',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    resultJson: text('result_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('uq_p9_wp10_action_log_key').on(t.playerId, t.idempotencyKey),
    index('idx_p9_wp10_action_log_player').on(t.playerId, t.createdAt),
  ],
);

/**
 * 08 采石（原版 EnchantUI）：角色字段 gold_pick_times / enchant_pick(sliver_pick) / buy_silverpick /
 * enchant_double（龙脉层数）/ enchant_no_dragon / enchant_dragon_protect 的持久化，以及每日 05:00（UTC+8）业务日 key。
 * dig_count / gold_dig_count 为累计统计（不驱动奖励）。
 */
const wp10EnchantStateSqlite = sqliteTable('p9_wp10_player_enchant_state', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
  dayKey: text('day_key').notNull().default(''),
  goldPickTimes: integer('gold_pick_times').notNull().default(0),
  sliverPick: integer('sliver_pick').notNull().default(0),
  buySilverPick: integer('buy_silver_pick').notNull().default(0),
  enchantDouble: integer('enchant_double').notNull().default(0),
  noDragon: integer('no_dragon').notNull().default(0),
  dragonProtectPending: integer('dragon_protect_pending').notNull().default(0),
  digCount: integer('dig_count').notNull().default(0),
  goldDigCount: integer('gold_dig_count').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

/** 10 符石：玩家已开启的扩展孔位（下标 >= 配置表 base_slots）。 */
const wp10RuneSlotSqlite = sqliteTable(
  'p9_wp10_player_rune_slots',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    slotIndex: integer('slot_index').notNull(),
    openedAt: integer('opened_at').notNull(),
  },
  (t) => [uniqueIndex('uq_p9_wp10_rune_slots_player_slot').on(t.playerId, t.slotIndex)],
);

export const wp10SqliteTables = {
  wp10Equipment: wp10EquipmentSqlite,
  wp10Amulets: wp10AmuletSqlite,
  wp10Artifacts: wp10ArtifactSqlite,
  wp10Gems: wp10GemSqlite,
  wp10Runes: wp10RuneSqlite,
  wp10TechNodes: wp10TechNodeSqlite,
  wp10TechState: wp10TechStateSqlite,
  wp10ActionLog: wp10ActionLogSqlite,
  wp10EnchantState: wp10EnchantStateSqlite,
  wp10RuneSlots: wp10RuneSlotSqlite,
} as const;

/* -------------------------------------------------------------------------- */
/* 2. PostgreSQL 方言                                                         */
/* -------------------------------------------------------------------------- */

const wp10EquipmentPg = pgTable(
  'p9_wp10_player_equipment',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    kind: pgText('kind').notNull().default('EQUIPMENT'),
    templateId: pgText('template_id').notNull(),
    name: pgText('name').notNull(),
    slot: pgText('slot').notNull(),
    equipmentType: pgInt64('equipment_type').notNull().default(1),
    quality: pgInt64('quality').notNull().default(2),
    setId: pgInt64('set_id').notNull().default(0),
    specialityId: pgInt64('speciality_id'),
    rank: pgInt64('rank').notNull().default(2),
    forgeLevel: pgInt64('forge_level').notNull().default(0),
    forgeExp: pgInt64('forge_exp').notNull().default(0),
    enhanceLevel: pgInt64('enhance_level').notNull().default(0),
    equippedHeroId: pgText('equipped_hero_id'),
    locked: pgBoolean('locked').notNull().default(false),
    createdAt: pgInt64('created_at').notNull(),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [
    pgIndex('idx_p9_wp10_equipment_player').on(t.playerId),
    pgIndex('idx_p9_wp10_equipment_hero').on(t.playerId, t.equippedHeroId),
  ],
);

const wp10AmuletPg = pgTable(
  'p9_wp10_player_amulets',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    templateId: pgInt64('template_id').notNull(),
    name: pgText('name').notNull(),
    quality: pgInt64('quality').notNull().default(2),
    rank: pgInt64('rank').notNull().default(1),
    socketOpens: pgInt64('socket_opens').notNull().default(0),
    forgeCount: pgInt64('forge_count').notNull().default(0),
    specialId: pgInt64('special_id'),
    activeGemSuitId: pgText('active_gem_suit_id'),
    equippedHeroId: pgText('equipped_hero_id'),
    createdAt: pgInt64('created_at').notNull(),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [pgIndex('idx_p9_wp10_amulets_player').on(t.playerId)],
);

const wp10ArtifactPg = pgTable(
  'p9_wp10_player_artifacts',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    templateId: pgInt64('template_id').notNull(),
    name: pgText('name').notNull(),
    quality: pgInt64('quality').notNull().default(2),
    level: pgInt64('level').notNull().default(1),
    exp: pgInt64('exp').notNull().default(0),
    forgeLevel: pgInt64('forge_level').notNull().default(0),
    equippedHeroId: pgText('equipped_hero_id'),
    inheritCount: pgInt64('inherit_count').notNull().default(0),
    zhihengCount: pgInt64('zhiheng_count').notNull().default(0),
    lastZhihengAt: pgInt64('last_zhiheng_at'),
    createdAt: pgInt64('created_at').notNull(),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [pgIndex('idx_p9_wp10_artifacts_player').on(t.playerId)],
);

const wp10GemPg = pgTable(
  'p9_wp10_player_gems',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    templateId: pgInt64('template_id').notNull(),
    name: pgText('name').notNull(),
    quality: pgInt64('quality').notNull().default(2),
    level: pgInt64('level').notNull().default(1),
    exp: pgInt64('exp').notNull().default(0),
    equippedAmuletId: pgText('equipped_amulet_id'),
    socketIndex: pgInt64('socket_index'),
    createdAt: pgInt64('created_at').notNull(),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [
    pgIndex('idx_p9_wp10_gems_player').on(t.playerId),
    pgUniqueIndex('uq_p9_wp10_gems_amulet_socket').on(t.playerId, t.equippedAmuletId, t.socketIndex),
  ],
);

const wp10RunePg = pgTable(
  'p9_wp10_player_runes',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    templateId: pgInt64('template_id').notNull(),
    runeType: pgInt64('rune_type').notNull(),
    rank: pgInt64('rank').notNull().default(1),
    level: pgInt64('level').notNull().default(1),
    equippedHeroId: pgText('equipped_hero_id'),
    slotIndex: pgInt64('slot_index'),
    createdAt: pgInt64('created_at').notNull(),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [
    pgIndex('idx_p9_wp10_runes_player').on(t.playerId),
    pgUniqueIndex('uq_p9_wp10_runes_hero_slot').on(t.playerId, t.equippedHeroId, t.slotIndex),
  ],
);

const wp10TechNodePg = pgTable(
  'p9_wp10_player_tech_nodes',
  {
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    nodeId: pgInt64('node_id').notNull(),
    branch: pgInt64('branch').notNull(),
    level: pgInt64('level').notNull().default(0),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [
    pgUniqueIndex('uq_p9_wp10_tech_nodes_player_node').on(t.playerId, t.nodeId),
    pgIndex('idx_p9_wp10_tech_nodes_branch').on(t.playerId, t.branch),
  ],
);

const wp10TechStatePg = pgTable('p9_wp10_player_tech_state', {
  playerId: pgText('player_id')
    .primaryKey()
    .references(() => pgPlayers.id, { onDelete: 'cascade' }),
  queueSlots: pgInt64('queue_slots').notNull().default(1),
  queueJson: pgText('queue_json').notNull().default('[]'),
  queueBuys: pgInt64('queue_buys').notNull().default(0),
  cdClearCount: pgInt64('cd_clear_count').notNull().default(0),
  updatedAt: pgInt64('updated_at').notNull(),
});

const wp10ActionLogPg = pgTable(
  'p9_wp10_action_log',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    action: pgText('action').notNull(),
    idempotencyKey: pgText('idempotency_key').notNull(),
    resultJson: pgText('result_json').notNull(),
    createdAt: pgInt64('created_at').notNull(),
  },
  (t) => [
    pgUniqueIndex('uq_p9_wp10_action_log_key').on(t.playerId, t.idempotencyKey),
    pgIndex('idx_p9_wp10_action_log_player').on(t.playerId, t.createdAt),
  ],
);

const wp10EnchantStatePg = pgTable('p9_wp10_player_enchant_state', {
  playerId: pgText('player_id')
    .primaryKey()
    .references(() => pgPlayers.id, { onDelete: 'cascade' }),
  dayKey: pgText('day_key').notNull().default(''),
  goldPickTimes: pgInt64('gold_pick_times').notNull().default(0),
  sliverPick: pgInt64('sliver_pick').notNull().default(0),
  buySilverPick: pgInt64('buy_silver_pick').notNull().default(0),
  enchantDouble: pgInt64('enchant_double').notNull().default(0),
  noDragon: pgInt64('no_dragon').notNull().default(0),
  dragonProtectPending: pgInt64('dragon_protect_pending').notNull().default(0),
  digCount: pgInt64('dig_count').notNull().default(0),
  goldDigCount: pgInt64('gold_dig_count').notNull().default(0),
  updatedAt: pgInt64('updated_at').notNull(),
});

const wp10RuneSlotPg = pgTable(
  'p9_wp10_player_rune_slots',
  {
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    slotIndex: pgInt64('slot_index').notNull(),
    openedAt: pgInt64('opened_at').notNull(),
  },
  (t) => [pgUniqueIndex('uq_p9_wp10_rune_slots_player_slot').on(t.playerId, t.slotIndex)],
);

export const wp10PgTables = {
  wp10Equipment: wp10EquipmentPg,
  wp10Amulets: wp10AmuletPg,
  wp10Artifacts: wp10ArtifactPg,
  wp10Gems: wp10GemPg,
  wp10Runes: wp10RunePg,
  wp10TechNodes: wp10TechNodePg,
  wp10TechState: wp10TechStatePg,
  wp10ActionLog: wp10ActionLogPg,
  wp10EnchantState: wp10EnchantStatePg,
  wp10RuneSlots: wp10RuneSlotPg,
} as const;

export type Wp10EquipmentRow = typeof wp10EquipmentSqlite.$inferSelect;
export type Wp10EquipmentInsert = typeof wp10EquipmentSqlite.$inferInsert;
export type Wp10AmuletRow = typeof wp10AmuletSqlite.$inferSelect;
export type Wp10AmuletInsert = typeof wp10AmuletSqlite.$inferInsert;
export type Wp10ArtifactRow = typeof wp10ArtifactSqlite.$inferSelect;
export type Wp10ArtifactInsert = typeof wp10ArtifactSqlite.$inferInsert;
export type Wp10GemRow = typeof wp10GemSqlite.$inferSelect;
export type Wp10GemInsert = typeof wp10GemSqlite.$inferInsert;
export type Wp10RuneRow = typeof wp10RuneSqlite.$inferSelect;
export type Wp10RuneInsert = typeof wp10RuneSqlite.$inferInsert;
export type Wp10TechNodeRow = typeof wp10TechNodeSqlite.$inferSelect;
export type Wp10TechStateRow = typeof wp10TechStateSqlite.$inferSelect;
export type Wp10ActionLogRow = typeof wp10ActionLogSqlite.$inferSelect;
export type Wp10EnchantStateRow = typeof wp10EnchantStateSqlite.$inferSelect;
export type Wp10RuneSlotRow = typeof wp10RuneSlotSqlite.$inferSelect;

/** 运行期按活动方言解析真实 Drizzle 表对象（静态类型沿用 SQLite 版）。 */
export function getWp10Tables(dialect: SchemaDialect = getActiveSchemaDialect()): typeof wp10SqliteTables {
  return (dialect === 'postgres' ? wp10PgTables : wp10SqliteTables) as unknown as typeof wp10SqliteTables;
}

/* -------------------------------------------------------------------------- */
/* 3. 幂等建表 DDL（与 drizzle 迁移 0007 / 0005 对齐，供测试与老库自愈）         */
/* -------------------------------------------------------------------------- */

const SQLITE_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_equipment (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'EQUIPMENT',
    template_id TEXT NOT NULL,
    name TEXT NOT NULL,
    slot TEXT NOT NULL,
    equipment_type INTEGER NOT NULL DEFAULT 1,
    quality INTEGER NOT NULL DEFAULT 2,
    set_id INTEGER NOT NULL DEFAULT 0,
    speciality_id INTEGER,
    rank INTEGER NOT NULL DEFAULT 2,
    forge_level INTEGER NOT NULL DEFAULT 0,
    forge_exp INTEGER NOT NULL DEFAULT 0,
    enhance_level INTEGER NOT NULL DEFAULT 0,
    equipped_hero_id TEXT,
    locked INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_equipment_player ON p9_wp10_player_equipment(player_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_equipment_hero ON p9_wp10_player_equipment(player_id, equipped_hero_id)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_amulets (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    quality INTEGER NOT NULL DEFAULT 2,
    rank INTEGER NOT NULL DEFAULT 1,
    socket_opens INTEGER NOT NULL DEFAULT 0,
    forge_count INTEGER NOT NULL DEFAULT 0,
    special_id INTEGER,
    active_gem_suit_id TEXT,
    equipped_hero_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_amulets_player ON p9_wp10_player_amulets(player_id)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_artifacts (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    quality INTEGER NOT NULL DEFAULT 2,
    level INTEGER NOT NULL DEFAULT 1,
    exp INTEGER NOT NULL DEFAULT 0,
    forge_level INTEGER NOT NULL DEFAULT 0,
    equipped_hero_id TEXT,
    inherit_count INTEGER NOT NULL DEFAULT 0,
    zhiheng_count INTEGER NOT NULL DEFAULT 0,
    last_zhiheng_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_artifacts_player ON p9_wp10_player_artifacts(player_id)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_gems (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    quality INTEGER NOT NULL DEFAULT 2,
    level INTEGER NOT NULL DEFAULT 1,
    exp INTEGER NOT NULL DEFAULT 0,
    equipped_amulet_id TEXT,
    socket_index INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_gems_player ON p9_wp10_player_gems(player_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_p9_wp10_gems_amulet_socket ON p9_wp10_player_gems(player_id, equipped_amulet_id, socket_index)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_runes (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id INTEGER NOT NULL,
    rune_type INTEGER NOT NULL,
    rank INTEGER NOT NULL DEFAULT 1,
    level INTEGER NOT NULL DEFAULT 1,
    equipped_hero_id TEXT,
    slot_index INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_runes_player ON p9_wp10_player_runes(player_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_p9_wp10_runes_hero_slot ON p9_wp10_player_runes(player_id, equipped_hero_id, slot_index)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_tech_nodes (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    node_id INTEGER NOT NULL,
    branch INTEGER NOT NULL,
    level INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_p9_wp10_tech_nodes_player_node ON p9_wp10_player_tech_nodes(player_id, node_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_tech_nodes_branch ON p9_wp10_player_tech_nodes(player_id, branch)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_tech_state (
    player_id TEXT PRIMARY KEY NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    queue_slots INTEGER NOT NULL DEFAULT 1,
    queue_json TEXT NOT NULL DEFAULT '[]',
    queue_buys INTEGER NOT NULL DEFAULT 0,
    cd_clear_count INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_action_log (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    result_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_p9_wp10_action_log_key ON p9_wp10_action_log(player_id, idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_action_log_player ON p9_wp10_action_log(player_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_enchant_state (
    player_id TEXT PRIMARY KEY NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    day_key TEXT NOT NULL DEFAULT '',
    gold_pick_times INTEGER NOT NULL DEFAULT 0,
    sliver_pick INTEGER NOT NULL DEFAULT 0,
    buy_silver_pick INTEGER NOT NULL DEFAULT 0,
    enchant_double INTEGER NOT NULL DEFAULT 0,
    no_dragon INTEGER NOT NULL DEFAULT 0,
    dragon_protect_pending INTEGER NOT NULL DEFAULT 0,
    dig_count INTEGER NOT NULL DEFAULT 0,
    gold_dig_count INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_rune_slots (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    slot_index INTEGER NOT NULL,
    opened_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_p9_wp10_rune_slots_player_slot ON p9_wp10_player_rune_slots(player_id, slot_index)`,
];

const PG_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_equipment (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'EQUIPMENT',
    template_id TEXT NOT NULL,
    name TEXT NOT NULL,
    slot TEXT NOT NULL,
    equipment_type BIGINT NOT NULL DEFAULT 1,
    quality BIGINT NOT NULL DEFAULT 2,
    set_id BIGINT NOT NULL DEFAULT 0,
    speciality_id BIGINT,
    rank BIGINT NOT NULL DEFAULT 2,
    forge_level BIGINT NOT NULL DEFAULT 0,
    forge_exp BIGINT NOT NULL DEFAULT 0,
    enhance_level BIGINT NOT NULL DEFAULT 0,
    equipped_hero_id TEXT,
    locked BOOLEAN NOT NULL DEFAULT false,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_equipment_player ON p9_wp10_player_equipment(player_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_equipment_hero ON p9_wp10_player_equipment(player_id, equipped_hero_id)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_amulets (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id BIGINT NOT NULL,
    name TEXT NOT NULL,
    quality BIGINT NOT NULL DEFAULT 2,
    rank BIGINT NOT NULL DEFAULT 1,
    socket_opens BIGINT NOT NULL DEFAULT 0,
    forge_count BIGINT NOT NULL DEFAULT 0,
    special_id BIGINT,
    active_gem_suit_id TEXT,
    equipped_hero_id TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_amulets_player ON p9_wp10_player_amulets(player_id)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_artifacts (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id BIGINT NOT NULL,
    name TEXT NOT NULL,
    quality BIGINT NOT NULL DEFAULT 2,
    level BIGINT NOT NULL DEFAULT 1,
    exp BIGINT NOT NULL DEFAULT 0,
    forge_level BIGINT NOT NULL DEFAULT 0,
    equipped_hero_id TEXT,
    inherit_count BIGINT NOT NULL DEFAULT 0,
    zhiheng_count BIGINT NOT NULL DEFAULT 0,
    last_zhiheng_at BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_artifacts_player ON p9_wp10_player_artifacts(player_id)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_gems (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id BIGINT NOT NULL,
    name TEXT NOT NULL,
    quality BIGINT NOT NULL DEFAULT 2,
    level BIGINT NOT NULL DEFAULT 1,
    exp BIGINT NOT NULL DEFAULT 0,
    equipped_amulet_id TEXT,
    socket_index BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_gems_player ON p9_wp10_player_gems(player_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_p9_wp10_gems_amulet_socket ON p9_wp10_player_gems(player_id, equipped_amulet_id, socket_index)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_runes (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id BIGINT NOT NULL,
    rune_type BIGINT NOT NULL,
    rank BIGINT NOT NULL DEFAULT 1,
    level BIGINT NOT NULL DEFAULT 1,
    equipped_hero_id TEXT,
    slot_index BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_runes_player ON p9_wp10_player_runes(player_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_p9_wp10_runes_hero_slot ON p9_wp10_player_runes(player_id, equipped_hero_id, slot_index)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_tech_nodes (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    node_id BIGINT NOT NULL,
    branch BIGINT NOT NULL,
    level BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_p9_wp10_tech_nodes_player_node ON p9_wp10_player_tech_nodes(player_id, node_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_tech_nodes_branch ON p9_wp10_player_tech_nodes(player_id, branch)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_tech_state (
    player_id TEXT PRIMARY KEY NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    queue_slots BIGINT NOT NULL DEFAULT 1,
    queue_json TEXT NOT NULL DEFAULT '[]',
    queue_buys BIGINT NOT NULL DEFAULT 0,
    cd_clear_count BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_action_log (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    result_json TEXT NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_p9_wp10_action_log_key ON p9_wp10_action_log(player_id, idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS idx_p9_wp10_action_log_player ON p9_wp10_action_log(player_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_enchant_state (
    player_id TEXT PRIMARY KEY NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    day_key TEXT NOT NULL DEFAULT '',
    gold_pick_times BIGINT NOT NULL DEFAULT 0,
    sliver_pick BIGINT NOT NULL DEFAULT 0,
    buy_silver_pick BIGINT NOT NULL DEFAULT 0,
    enchant_double BIGINT NOT NULL DEFAULT 0,
    no_dragon BIGINT NOT NULL DEFAULT 0,
    dragon_protect_pending BIGINT NOT NULL DEFAULT 0,
    dig_count BIGINT NOT NULL DEFAULT 0,
    gold_dig_count BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS p9_wp10_player_rune_slots (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    slot_index BIGINT NOT NULL,
    opened_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_p9_wp10_rune_slots_player_slot ON p9_wp10_player_rune_slots(player_id, slot_index)`,
];

export async function ensureWp10Schema(handle: DatabaseHandle): Promise<void> {
  const statements = handle.dialect === 'postgres' ? PG_DDL : SQLITE_DDL;
  for (const statement of statements) {
    await handle.client.execute(statement);
  }
}

/* -------------------------------------------------------------------------- */
/* 4. 仓库工厂（按调用方事务执行器绑定）                                        */
/* -------------------------------------------------------------------------- */

export function createWp10Repositories(exec: DbExecutor) {
  const tables = () => getWp10Tables();

  const equipmentRepo = {
    listByPlayer: (playerId: string): Promise<Wp10EquipmentRow[]> => {
      const { wp10Equipment } = tables();
      return exec
        .select()
        .from(wp10Equipment)
        .where(eq(wp10Equipment.playerId, playerId))
        .orderBy(asc(wp10Equipment.createdAt), asc(wp10Equipment.id));
    },
    listByIds: (playerId: string, ids: readonly string[]): Promise<Wp10EquipmentRow[]> => {
      if (ids.length === 0) return Promise.resolve([]);
      const { wp10Equipment } = tables();
      return exec
        .select()
        .from(wp10Equipment)
        .where(and(eq(wp10Equipment.playerId, playerId), inArray(wp10Equipment.id, [...ids])));
    },
    findById: async (playerId: string, id: string): Promise<Wp10EquipmentRow | null> => {
      const { wp10Equipment } = tables();
      const rows = await exec
        .select()
        .from(wp10Equipment)
        .where(and(eq(wp10Equipment.playerId, playerId), eq(wp10Equipment.id, id)))
        .limit(1);
      return rows[0] ?? null;
    },
    insert: async (row: Wp10EquipmentInsert): Promise<void> => {
      const { wp10Equipment } = tables();
      await exec.insert(wp10Equipment).values(row);
    },
    update: async (
      playerId: string,
      id: string,
      patch: Partial<
        Pick<
          Wp10EquipmentRow,
          'templateId' | 'name' | 'forgeLevel' | 'forgeExp' | 'specialityId' | 'equippedHeroId' | 'enhanceLevel' | 'locked' | 'updatedAt'
        >
      >,
    ): Promise<void> => {
      const { wp10Equipment } = tables();
      await exec
        .update(wp10Equipment)
        .set(patch)
        .where(and(eq(wp10Equipment.playerId, playerId), eq(wp10Equipment.id, id)));
    },
    remove: async (playerId: string, id: string): Promise<void> => {
      const { wp10Equipment } = tables();
      await exec.delete(wp10Equipment).where(and(eq(wp10Equipment.playerId, playerId), eq(wp10Equipment.id, id)));
    },
    clearHeroSlot: async (playerId: string, heroId: string, slot: string, now: number): Promise<void> => {
      const { wp10Equipment } = tables();
      await exec
        .update(wp10Equipment)
        .set({ equippedHeroId: null, updatedAt: now })
        .where(
          and(
            eq(wp10Equipment.playerId, playerId),
            eq(wp10Equipment.equippedHeroId, heroId),
            eq(wp10Equipment.slot, slot),
          ),
        );
    },
  };

  const amuletRepo = {
    listByPlayer: (playerId: string): Promise<Wp10AmuletRow[]> => {
      const { wp10Amulets } = tables();
      return exec
        .select()
        .from(wp10Amulets)
        .where(eq(wp10Amulets.playerId, playerId))
        .orderBy(asc(wp10Amulets.createdAt), asc(wp10Amulets.id));
    },
    findById: async (playerId: string, id: string): Promise<Wp10AmuletRow | null> => {
      const { wp10Amulets } = tables();
      const rows = await exec
        .select()
        .from(wp10Amulets)
        .where(and(eq(wp10Amulets.playerId, playerId), eq(wp10Amulets.id, id)))
        .limit(1);
      return rows[0] ?? null;
    },
    insert: async (row: Wp10AmuletInsert): Promise<void> => {
      const { wp10Amulets } = tables();
      await exec.insert(wp10Amulets).values(row);
    },
    update: async (
      playerId: string,
      id: string,
      patch: Partial<Pick<Wp10AmuletRow, 'rank' | 'socketOpens' | 'forgeCount' | 'specialId' | 'activeGemSuitId' | 'equippedHeroId' | 'updatedAt'>>,
    ): Promise<void> => {
      const { wp10Amulets } = tables();
      await exec
        .update(wp10Amulets)
        .set(patch)
        .where(and(eq(wp10Amulets.playerId, playerId), eq(wp10Amulets.id, id)));
    },
    remove: async (playerId: string, id: string): Promise<void> => {
      const { wp10Amulets } = tables();
      await exec.delete(wp10Amulets).where(and(eq(wp10Amulets.playerId, playerId), eq(wp10Amulets.id, id)));
    },
  };

  const artifactRepo = {
    listByPlayer: (playerId: string): Promise<Wp10ArtifactRow[]> => {
      const { wp10Artifacts } = tables();
      return exec
        .select()
        .from(wp10Artifacts)
        .where(eq(wp10Artifacts.playerId, playerId))
        .orderBy(asc(wp10Artifacts.createdAt), asc(wp10Artifacts.id));
    },
    findById: async (playerId: string, id: string): Promise<Wp10ArtifactRow | null> => {
      const { wp10Artifacts } = tables();
      const rows = await exec
        .select()
        .from(wp10Artifacts)
        .where(and(eq(wp10Artifacts.playerId, playerId), eq(wp10Artifacts.id, id)))
        .limit(1);
      return rows[0] ?? null;
    },
    insert: async (row: Wp10ArtifactInsert): Promise<void> => {
      const { wp10Artifacts } = tables();
      await exec.insert(wp10Artifacts).values(row);
    },
    update: async (
      playerId: string,
      id: string,
      patch: Partial<
        Pick<
          Wp10ArtifactRow,
          'level' | 'exp' | 'forgeLevel' | 'equippedHeroId' | 'inheritCount' | 'zhihengCount' | 'lastZhihengAt' | 'updatedAt'
        >
      >,
    ): Promise<void> => {
      const { wp10Artifacts } = tables();
      await exec
        .update(wp10Artifacts)
        .set(patch)
        .where(and(eq(wp10Artifacts.playerId, playerId), eq(wp10Artifacts.id, id)));
    },
  };

  const gemRepo = {
    listByPlayer: (playerId: string): Promise<Wp10GemRow[]> => {
      const { wp10Gems } = tables();
      return exec
        .select()
        .from(wp10Gems)
        .where(eq(wp10Gems.playerId, playerId))
        .orderBy(asc(wp10Gems.createdAt), asc(wp10Gems.id));
    },
    listByAmulet: (playerId: string, amuletId: string): Promise<Wp10GemRow[]> => {
      const { wp10Gems } = tables();
      return exec
        .select()
        .from(wp10Gems)
        .where(and(eq(wp10Gems.playerId, playerId), eq(wp10Gems.equippedAmuletId, amuletId)))
        .orderBy(asc(wp10Gems.socketIndex), asc(wp10Gems.id));
    },
    findById: async (playerId: string, id: string): Promise<Wp10GemRow | null> => {
      const { wp10Gems } = tables();
      const rows = await exec
        .select()
        .from(wp10Gems)
        .where(and(eq(wp10Gems.playerId, playerId), eq(wp10Gems.id, id)))
        .limit(1);
      return rows[0] ?? null;
    },
    findBySocket: async (playerId: string, amuletId: string, socketIndex: number): Promise<Wp10GemRow | null> => {
      const { wp10Gems } = tables();
      const rows = await exec
        .select()
        .from(wp10Gems)
        .where(
          and(
            eq(wp10Gems.playerId, playerId),
            eq(wp10Gems.equippedAmuletId, amuletId),
            eq(wp10Gems.socketIndex, socketIndex),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },
    insert: async (row: Wp10GemInsert): Promise<void> => {
      const { wp10Gems } = tables();
      await exec.insert(wp10Gems).values(row);
    },
    update: async (
      playerId: string,
      id: string,
      patch: Partial<Pick<Wp10GemRow, 'level' | 'exp' | 'equippedAmuletId' | 'socketIndex' | 'updatedAt'>>,
    ): Promise<void> => {
      const { wp10Gems } = tables();
      await exec
        .update(wp10Gems)
        .set(patch)
        .where(and(eq(wp10Gems.playerId, playerId), eq(wp10Gems.id, id)));
    },
    remove: async (playerId: string, id: string): Promise<void> => {
      const { wp10Gems } = tables();
      await exec.delete(wp10Gems).where(and(eq(wp10Gems.playerId, playerId), eq(wp10Gems.id, id)));
    },
  };

  const runeRepo = {
    listByPlayer: (playerId: string): Promise<Wp10RuneRow[]> => {
      const { wp10Runes } = tables();
      return exec
        .select()
        .from(wp10Runes)
        .where(eq(wp10Runes.playerId, playerId))
        .orderBy(asc(wp10Runes.createdAt), asc(wp10Runes.id));
    },
    findById: async (playerId: string, id: string): Promise<Wp10RuneRow | null> => {
      const { wp10Runes } = tables();
      const rows = await exec
        .select()
        .from(wp10Runes)
        .where(and(eq(wp10Runes.playerId, playerId), eq(wp10Runes.id, id)))
        .limit(1);
      return rows[0] ?? null;
    },
    findByHeroSlot: async (playerId: string, heroId: string, slotIndex: number): Promise<Wp10RuneRow | null> => {
      const { wp10Runes } = tables();
      const rows = await exec
        .select()
        .from(wp10Runes)
        .where(
          and(
            eq(wp10Runes.playerId, playerId),
            eq(wp10Runes.equippedHeroId, heroId),
            eq(wp10Runes.slotIndex, slotIndex),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },
    insert: async (row: Wp10RuneInsert): Promise<void> => {
      const { wp10Runes } = tables();
      await exec.insert(wp10Runes).values(row);
    },
    update: async (
      playerId: string,
      id: string,
      patch: Partial<Pick<Wp10RuneRow, 'templateId' | 'rank' | 'level' | 'equippedHeroId' | 'slotIndex' | 'updatedAt'>>,
    ): Promise<void> => {
      const { wp10Runes } = tables();
      await exec
        .update(wp10Runes)
        .set(patch)
        .where(and(eq(wp10Runes.playerId, playerId), eq(wp10Runes.id, id)));
    },
    remove: async (playerId: string, id: string): Promise<void> => {
      const { wp10Runes } = tables();
      await exec.delete(wp10Runes).where(and(eq(wp10Runes.playerId, playerId), eq(wp10Runes.id, id)));
    },
  };

  const techNodesRepo = {
    listByPlayer: (playerId: string): Promise<Wp10TechNodeRow[]> => {
      const { wp10TechNodes } = tables();
      return exec
        .select()
        .from(wp10TechNodes)
        .where(eq(wp10TechNodes.playerId, playerId))
        .orderBy(asc(wp10TechNodes.nodeId));
    },
    upsert: async (playerId: string, nodeId: number, branch: number, level: number, now: number): Promise<void> => {
      const { wp10TechNodes } = tables();
      const existing = await exec
        .select()
        .from(wp10TechNodes)
        .where(and(eq(wp10TechNodes.playerId, playerId), eq(wp10TechNodes.nodeId, nodeId)))
        .limit(1);
      if (existing[0]) {
        await exec
          .update(wp10TechNodes)
          .set({ level, branch, updatedAt: now })
          .where(and(eq(wp10TechNodes.playerId, playerId), eq(wp10TechNodes.nodeId, nodeId)));
        return;
      }
      await exec.insert(wp10TechNodes).values({ playerId, nodeId, branch, level, updatedAt: now });
    },
  };

  const techStateRepo = {
    findByPlayer: async (playerId: string): Promise<Wp10TechStateRow | null> => {
      const { wp10TechState } = tables();
      const rows = await exec
        .select()
        .from(wp10TechState)
        .where(eq(wp10TechState.playerId, playerId))
        .limit(1);
      return rows[0] ?? null;
    },
    upsert: async (
      playerId: string,
      patch: Partial<Pick<Wp10TechStateRow, 'queueSlots' | 'queueJson' | 'queueBuys' | 'cdClearCount'>>,
      now: number,
    ): Promise<void> => {
      const { wp10TechState } = tables();
      const existing = await techStateRepo.findByPlayer(playerId);
      if (existing) {
        const update: Partial<Wp10TechStateRow> = { updatedAt: now };
        if (patch.queueSlots !== undefined) update.queueSlots = patch.queueSlots;
        if (patch.queueJson !== undefined) update.queueJson = patch.queueJson;
        if (patch.queueBuys !== undefined) update.queueBuys = patch.queueBuys;
        if (patch.cdClearCount !== undefined) update.cdClearCount = patch.cdClearCount;
        await exec.update(wp10TechState).set(update).where(eq(wp10TechState.playerId, playerId));
        return;
      }
      await exec.insert(wp10TechState).values({
        playerId,
        queueSlots: patch.queueSlots ?? 1,
        queueJson: patch.queueJson ?? '[]',
        queueBuys: patch.queueBuys ?? 0,
        cdClearCount: patch.cdClearCount ?? 0,
        updatedAt: now,
      });
    },
  };

  const actionLogRepo = {
    findByKey: async (playerId: string, idempotencyKey: string): Promise<Wp10ActionLogRow | null> => {
      const { wp10ActionLog } = tables();
      const rows = await exec
        .select()
        .from(wp10ActionLog)
        .where(and(eq(wp10ActionLog.playerId, playerId), eq(wp10ActionLog.idempotencyKey, idempotencyKey)))
        .limit(1);
      return rows[0] ?? null;
    },
    insert: async (row: Wp10ActionLogRow): Promise<void> => {
      const { wp10ActionLog } = tables();
      await exec.insert(wp10ActionLog).values(row);
    },
  };

  const enchantStateRepo = {
    findByPlayer: async (playerId: string): Promise<Wp10EnchantStateRow | null> => {
      const { wp10EnchantState } = tables();
      const rows = await exec
        .select()
        .from(wp10EnchantState)
        .where(eq(wp10EnchantState.playerId, playerId))
        .limit(1);
      return rows[0] ?? null;
    },
    upsert: async (
      playerId: string,
      patch: Partial<
        Pick<
          Wp10EnchantStateRow,
          | 'dayKey'
          | 'goldPickTimes'
          | 'sliverPick'
          | 'buySilverPick'
          | 'enchantDouble'
          | 'noDragon'
          | 'dragonProtectPending'
          | 'digCount'
          | 'goldDigCount'
        >
      >,
      now: number,
    ): Promise<void> => {
      const { wp10EnchantState } = tables();
      const existing = await enchantStateRepo.findByPlayer(playerId);
      if (existing) {
        const update: Partial<Wp10EnchantStateRow> = { updatedAt: now };
        if (patch.dayKey !== undefined) update.dayKey = patch.dayKey;
        if (patch.goldPickTimes !== undefined) update.goldPickTimes = patch.goldPickTimes;
        if (patch.sliverPick !== undefined) update.sliverPick = patch.sliverPick;
        if (patch.buySilverPick !== undefined) update.buySilverPick = patch.buySilverPick;
        if (patch.enchantDouble !== undefined) update.enchantDouble = patch.enchantDouble;
        if (patch.noDragon !== undefined) update.noDragon = patch.noDragon;
        if (patch.dragonProtectPending !== undefined) update.dragonProtectPending = patch.dragonProtectPending;
        if (patch.digCount !== undefined) update.digCount = patch.digCount;
        if (patch.goldDigCount !== undefined) update.goldDigCount = patch.goldDigCount;
        await exec.update(wp10EnchantState).set(update).where(eq(wp10EnchantState.playerId, playerId));
        return;
      }
      await exec.insert(wp10EnchantState).values({
        playerId,
        dayKey: patch.dayKey ?? '',
        goldPickTimes: patch.goldPickTimes ?? 0,
        sliverPick: patch.sliverPick ?? 0,
        buySilverPick: patch.buySilverPick ?? 0,
        enchantDouble: patch.enchantDouble ?? 0,
        noDragon: patch.noDragon ?? 0,
        dragonProtectPending: patch.dragonProtectPending ?? 0,
        digCount: patch.digCount ?? 0,
        goldDigCount: patch.goldDigCount ?? 0,
        updatedAt: now,
      });
    },
  };

  const runeSlotsRepo = {
    listByPlayer: async (playerId: string): Promise<number[]> => {
      const { wp10RuneSlots } = tables();
      const rows = await exec
        .select()
        .from(wp10RuneSlots)
        .where(eq(wp10RuneSlots.playerId, playerId))
        .orderBy(asc(wp10RuneSlots.slotIndex));
      return rows.map((row) => row.slotIndex);
    },
    insert: async (playerId: string, slotIndex: number, now: number): Promise<void> => {
      const { wp10RuneSlots } = tables();
      await exec.insert(wp10RuneSlots).values({ playerId, slotIndex, openedAt: now });
    },
  };

  return {
    equipment: equipmentRepo,
    amulets: amuletRepo,
    artifacts: artifactRepo,
    gems: gemRepo,
    runes: runeRepo,
    techNodes: techNodesRepo,
    techState: techStateRepo,
    actionLog: actionLogRepo,
    enchantState: enchantStateRepo,
    runeSlots: runeSlotsRepo,
  };
}

export type Wp10Repositories = ReturnType<typeof createWp10Repositories>;
