import {
  integer as sqliteInteger,
  sqliteTable,
  text as sqliteText,
  index as sqliteIndex,
  uniqueIndex as sqliteUniqueIndex,
} from 'drizzle-orm/sqlite-core';
import {
  bigint as pgBigint,
  pgTable,
  text as pgText,
  index as pgIndex,
  uniqueIndex as pgUniqueIndex,
} from 'drizzle-orm/pg-core';
import { getActiveSchemaDialect } from './schema.js';
import { ensureWave7ModuleSchema, type Wave7DdlDialectTypes } from './wave7-ddl.js';
import type { DatabaseHandle } from './client.js';

const pgInt = (name: string) => pgBigint(name, { mode: 'number' });

/**
 * 阶段 7 · 62 校场夺帅（T7-D4）：跨玩家对局会话表 wave7_draft_sessions。
 * 玩家列使用 hostId/guestId（非 playerId），且整表排除存档备份。
 */
const wave7DraftSessionsSqlite = sqliteTable(
  'wave7_draft_sessions',
  {
    id: sqliteText('id').primaryKey().notNull(),
    requestId: sqliteText('request_id').notNull(),
    hostId: sqliteText('host_id').notNull(),
    guestId: sqliteText('guest_id').notNull(),
    hostName: sqliteText('host_name').notNull(),
    guestName: sqliteText('guest_name').notNull(),
    hostLevel: sqliteInteger('host_level').notNull().default(1),
    guestLevel: sqliteInteger('guest_level').notNull().default(1),
    minLvl: sqliteInteger('min_lvl').notNull().default(20),
    status: sqliteText('status').notNull(),
    version: sqliteInteger('version').notNull().default(1),
    pickStep: sqliteInteger('pick_step').notNull().default(0),
    firstSide: sqliteText('first_side').notNull().default(''),
    hostOrderWish: sqliteInteger('host_order_wish').notNull().default(0),
    guestOrderWish: sqliteInteger('guest_order_wish').notNull().default(0),
    diceHost: sqliteInteger('dice_host').notNull().default(0),
    diceGuest: sqliteInteger('dice_guest').notNull().default(0),
    hostPicksJson: sqliteText('host_picks_json').notNull().default('[]'),
    guestPicksJson: sqliteText('guest_picks_json').notNull().default('[]'),
    hostFormationId: sqliteText('host_formation_id').notNull().default(''),
    guestFormationId: sqliteText('guest_formation_id').notNull().default(''),
    hostPlaceJson: sqliteText('host_place_json').notNull().default('[]'),
    guestPlaceJson: sqliteText('guest_place_json').notNull().default('[]'),
    stageDeadlineMs: sqliteInteger('stage_deadline_ms').notNull().default(0),
    seed: sqliteInteger('seed').notNull(),
    winnerSide: sqliteText('winner_side').notNull().default(''),
    hostReplayId: sqliteText('host_replay_id').notNull().default(''),
    guestReplayId: sqliteText('guest_replay_id').notNull().default(''),
    cancelReason: sqliteText('cancel_reason').notNull().default(''),
    reportJson: sqliteText('report_json').notNull().default('{}'),
    createdAt: sqliteInteger('created_at').notNull(),
    updatedAt: sqliteInteger('updated_at').notNull(),
    finishedAt: sqliteInteger('finished_at').notNull().default(0),
  },
  (t) => [
    sqliteUniqueIndex('uq_w7_draft_host_req').on(t.hostId, t.requestId),
    sqliteIndex('idx_w7_draft_host_status').on(t.hostId, t.status),
    sqliteIndex('idx_w7_draft_guest_status').on(t.guestId, t.status),
  ],
);

const wave7DraftSessionsPg = pgTable(
  'wave7_draft_sessions',
  {
    id: pgText('id').primaryKey().notNull(),
    requestId: pgText('request_id').notNull(),
    hostId: pgText('host_id').notNull(),
    guestId: pgText('guest_id').notNull(),
    hostName: pgText('host_name').notNull(),
    guestName: pgText('guest_name').notNull(),
    hostLevel: pgInt('host_level').notNull().default(1),
    guestLevel: pgInt('guest_level').notNull().default(1),
    minLvl: pgInt('min_lvl').notNull().default(20),
    status: pgText('status').notNull(),
    version: pgInt('version').notNull().default(1),
    pickStep: pgInt('pick_step').notNull().default(0),
    firstSide: pgText('first_side').notNull().default(''),
    hostOrderWish: pgInt('host_order_wish').notNull().default(0),
    guestOrderWish: pgInt('guest_order_wish').notNull().default(0),
    diceHost: pgInt('dice_host').notNull().default(0),
    diceGuest: pgInt('dice_guest').notNull().default(0),
    hostPicksJson: pgText('host_picks_json').notNull().default('[]'),
    guestPicksJson: pgText('guest_picks_json').notNull().default('[]'),
    hostFormationId: pgText('host_formation_id').notNull().default(''),
    guestFormationId: pgText('guest_formation_id').notNull().default(''),
    hostPlaceJson: pgText('host_place_json').notNull().default('[]'),
    guestPlaceJson: pgText('guest_place_json').notNull().default('[]'),
    stageDeadlineMs: pgInt('stage_deadline_ms').notNull().default(0),
    seed: pgInt('seed').notNull(),
    winnerSide: pgText('winner_side').notNull().default(''),
    hostReplayId: pgText('host_replay_id').notNull().default(''),
    guestReplayId: pgText('guest_replay_id').notNull().default(''),
    cancelReason: pgText('cancel_reason').notNull().default(''),
    reportJson: pgText('report_json').notNull().default('{}'),
    createdAt: pgInt('created_at').notNull(),
    updatedAt: pgInt('updated_at').notNull(),
    finishedAt: pgInt('finished_at').notNull().default(0),
  },
  (t) => [
    pgUniqueIndex('uq_w7_draft_host_req').on(t.hostId, t.requestId),
    pgIndex('idx_w7_draft_host_status').on(t.hostId, t.status),
    pgIndex('idx_w7_draft_guest_status').on(t.guestId, t.status),
  ],
);

export type Wave7DraftSessionRow = typeof wave7DraftSessionsSqlite.$inferSelect;

export function getWave7DraftDuelTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const sqliteTables = { wave7DraftSessions: wave7DraftSessionsSqlite };
  const pgTables = { wave7DraftSessions: wave7DraftSessionsPg };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}

function draftDuelStatements({ big }: Wave7DdlDialectTypes): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS wave7_draft_sessions (
      id TEXT NOT NULL PRIMARY KEY,
      request_id TEXT NOT NULL,
      host_id TEXT NOT NULL,
      guest_id TEXT NOT NULL,
      host_name TEXT NOT NULL,
      guest_name TEXT NOT NULL,
      host_level ${big} NOT NULL DEFAULT 1,
      guest_level ${big} NOT NULL DEFAULT 1,
      min_lvl ${big} NOT NULL DEFAULT 20,
      status TEXT NOT NULL,
      version ${big} NOT NULL DEFAULT 1,
      pick_step ${big} NOT NULL DEFAULT 0,
      first_side TEXT NOT NULL DEFAULT '',
      host_order_wish ${big} NOT NULL DEFAULT 0,
      guest_order_wish ${big} NOT NULL DEFAULT 0,
      dice_host ${big} NOT NULL DEFAULT 0,
      dice_guest ${big} NOT NULL DEFAULT 0,
      host_picks_json TEXT NOT NULL DEFAULT '[]',
      guest_picks_json TEXT NOT NULL DEFAULT '[]',
      host_formation_id TEXT NOT NULL DEFAULT '',
      guest_formation_id TEXT NOT NULL DEFAULT '',
      host_place_json TEXT NOT NULL DEFAULT '[]',
      guest_place_json TEXT NOT NULL DEFAULT '[]',
      stage_deadline_ms ${big} NOT NULL DEFAULT 0,
      seed ${big} NOT NULL,
      winner_side TEXT NOT NULL DEFAULT '',
      host_replay_id TEXT NOT NULL DEFAULT '',
      guest_replay_id TEXT NOT NULL DEFAULT '',
      cancel_reason TEXT NOT NULL DEFAULT '',
      report_json TEXT NOT NULL DEFAULT '{}',
      created_at ${big} NOT NULL,
      updated_at ${big} NOT NULL,
      finished_at ${big} NOT NULL DEFAULT 0
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_w7_draft_host_req ON wave7_draft_sessions (host_id, request_id)`,
    `CREATE INDEX IF NOT EXISTS idx_w7_draft_host_status ON wave7_draft_sessions (host_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_w7_draft_guest_status ON wave7_draft_sessions (guest_id, status)`,
  ];
}

export function ensureWave7DraftDuelSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'wave7-draft-duel', (types) => draftDuelStatements(types));
}
