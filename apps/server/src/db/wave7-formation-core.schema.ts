import {
  integer as sqliteInteger,
  sqliteTable,
  text as sqliteText,
  index as sqliteIndex,
  primaryKey as sqlitePrimaryKey,
} from 'drizzle-orm/sqlite-core';
import {
  bigint as pgBigint,
  pgTable,
  text as pgText,
  index as pgIndex,
  primaryKey as pgPrimaryKey,
} from 'drizzle-orm/pg-core';
import { getActiveSchemaDialect } from './schema.js';
import { ensureWave7ModuleSchema, type Wave7DdlDialectTypes } from './wave7-ddl.js';
import type { DatabaseHandle } from './client.js';

const pgInt = (name: string) => pgBigint(name, { mode: 'number' });

/**
 * 阶段 7 · 06 洛书阵核（T7-B1）三张表：
 * - player_formation_core_pieces / player_formation_core_state：个人养成状态，纳入单玩家存档备份（backup: true）
 * - wave7_formation_core_orders：升级/突破/分解/凝练幂等订单，排除备份（防回档重刷）
 */
const playerFormationCorePiecesSqlite = sqliteTable(
  'player_formation_core_pieces',
  {
    playerId: sqliteText('player_id').notNull(),
    pieceUid: sqliteText('piece_uid').notNull(),
    pieceId: sqliteInteger('piece_id').notNull(),
    pieceType: sqliteInteger('piece_type').notNull(),
    level: sqliteInteger('level').notNull().default(1),
    nodeX: sqliteInteger('node_x').notNull().default(-1),
    nodeY: sqliteInteger('node_y').notNull().default(-1),
    rotated: sqliteInteger('rotated').notNull().default(0),
    placed: sqliteInteger('placed').notNull().default(0),
    createdAt: sqliteInteger('created_at').notNull(),
    updatedAt: sqliteInteger('updated_at').notNull(),
  },
  (t) => [
    sqlitePrimaryKey({ columns: [t.playerId, t.pieceUid] }),
    sqliteIndex('idx_w7_fcp_player_placed').on(t.playerId, t.placed),
  ],
);

const playerFormationCorePiecesPg = pgTable(
  'player_formation_core_pieces',
  {
    playerId: pgText('player_id').notNull(),
    pieceUid: pgText('piece_uid').notNull(),
    pieceId: pgInt('piece_id').notNull(),
    pieceType: pgInt('piece_type').notNull(),
    level: pgInt('level').notNull().default(1),
    nodeX: pgInt('node_x').notNull().default(-1),
    nodeY: pgInt('node_y').notNull().default(-1),
    rotated: pgInt('rotated').notNull().default(0),
    placed: pgInt('placed').notNull().default(0),
    createdAt: pgInt('created_at').notNull(),
    updatedAt: pgInt('updated_at').notNull(),
  },
  (t) => [
    pgPrimaryKey({ columns: [t.playerId, t.pieceUid] }),
    pgIndex('idx_w7_fcp_player_placed').on(t.playerId, t.placed),
  ],
);

const playerFormationCoreStateSqlite = sqliteTable('player_formation_core_state', {
  playerId: sqliteText('player_id').primaryKey().notNull(),
  level: sqliteInteger('level').notNull().default(0),
  activeLimitBreak: sqliteInteger('active_limit_break').notNull().default(0),
  initialized: sqliteInteger('initialized').notNull().default(0),
  updatedAt: sqliteInteger('updated_at').notNull(),
});

const playerFormationCoreStatePg = pgTable('player_formation_core_state', {
  playerId: pgText('player_id').primaryKey().notNull(),
  level: pgInt('level').notNull().default(0),
  activeLimitBreak: pgInt('active_limit_break').notNull().default(0),
  initialized: pgInt('initialized').notNull().default(0),
  updatedAt: pgInt('updated_at').notNull(),
});

const wave7FormationCoreOrdersSqlite = sqliteTable(
  'wave7_formation_core_orders',
  {
    playerId: sqliteText('player_id').notNull(),
    requestId: sqliteText('request_id').notNull(),
    actionType: sqliteText('action_type').notNull(),
    resultJson: sqliteText('result_json').notNull().default('{}'),
    createdAt: sqliteInteger('created_at').notNull(),
  },
  (t) => [sqlitePrimaryKey({ columns: [t.playerId, t.requestId] })],
);

const wave7FormationCoreOrdersPg = pgTable(
  'wave7_formation_core_orders',
  {
    playerId: pgText('player_id').notNull(),
    requestId: pgText('request_id').notNull(),
    actionType: pgText('action_type').notNull(),
    resultJson: pgText('result_json').notNull().default('{}'),
    createdAt: pgInt('created_at').notNull(),
  },
  (t) => [pgPrimaryKey({ columns: [t.playerId, t.requestId] })],
);

export type PlayerFormationCorePieceRow = typeof playerFormationCorePiecesSqlite.$inferSelect;
export type PlayerFormationCoreStateRow = typeof playerFormationCoreStateSqlite.$inferSelect;
export type Wave7FormationCoreOrderRow = typeof wave7FormationCoreOrdersSqlite.$inferSelect;

export function getWave7FormationCoreTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const sqliteTables = {
    playerFormationCorePieces: playerFormationCorePiecesSqlite,
    playerFormationCoreState: playerFormationCoreStateSqlite,
    wave7FormationCoreOrders: wave7FormationCoreOrdersSqlite,
  };
  const pgTables = {
    playerFormationCorePieces: playerFormationCorePiecesPg,
    playerFormationCoreState: playerFormationCoreStatePg,
    wave7FormationCoreOrders: wave7FormationCoreOrdersPg,
  };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}

/** 存档备份白名单：只返回两张个人养成表（不含幂等订单表）。 */
export function getWave7FormationCoreBackupTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const all = getWave7FormationCoreTables(dialect);
  return {
    playerFormationCorePieces: all.playerFormationCorePieces,
    playerFormationCoreState: all.playerFormationCoreState,
  };
}

function formationCoreStatements({ big }: Wave7DdlDialectTypes): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS player_formation_core_pieces (
      player_id TEXT NOT NULL,
      piece_uid TEXT NOT NULL,
      piece_id ${big} NOT NULL,
      piece_type ${big} NOT NULL,
      level ${big} NOT NULL DEFAULT 1,
      node_x ${big} NOT NULL DEFAULT -1,
      node_y ${big} NOT NULL DEFAULT -1,
      rotated ${big} NOT NULL DEFAULT 0,
      placed ${big} NOT NULL DEFAULT 0,
      created_at ${big} NOT NULL,
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, piece_uid)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_w7_fcp_player_placed ON player_formation_core_pieces (player_id, placed)`,
    `CREATE TABLE IF NOT EXISTS player_formation_core_state (
      player_id TEXT NOT NULL PRIMARY KEY,
      level ${big} NOT NULL DEFAULT 0,
      active_limit_break ${big} NOT NULL DEFAULT 0,
      initialized ${big} NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS wave7_formation_core_orders (
      player_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      action_type TEXT NOT NULL,
      result_json TEXT NOT NULL DEFAULT '{}',
      created_at ${big} NOT NULL,
      PRIMARY KEY (player_id, request_id)
    )`,
  ];
}

export function ensureWave7FormationCoreSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'wave7-formation-core', (types) =>
    formationCoreStatements(types),
  );
}
