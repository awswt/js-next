import {
  integer as sqliteInteger,
  sqliteTable,
  text as sqliteText,
  primaryKey as sqlitePrimaryKey,
} from 'drizzle-orm/sqlite-core';
import {
  bigint as pgBigint,
  pgTable,
  text as pgText,
  primaryKey as pgPrimaryKey,
} from 'drizzle-orm/pg-core';
import { getActiveSchemaDialect } from './schema.js';
import { ensureWave7ModuleSchema, type Wave7DdlDialectTypes } from './wave7-ddl.js';
import type { DatabaseHandle } from './client.js';

const pgInt = (name: string) => pgBigint(name, { mode: 'number' });

const wave7AntiAddictionDailySqlite = sqliteTable(
  'wave7_anti_addiction_daily',
  {
    playerId: sqliteText('player_id').notNull(),
    dayKey: sqliteText('day_key').notNull(),
    activeSeconds: sqliteInteger('active_seconds').notNull().default(0),
    lastHeartbeatMs: sqliteInteger('last_heartbeat_ms').notNull().default(0),
    lastRemindStage: sqliteInteger('last_remind_stage').notNull().default(0),
    locked: sqliteInteger('locked').notNull().default(0),
    lockCode: sqliteText('lock_code').notNull().default(''),
    lockMessage: sqliteText('lock_message').notNull().default(''),
    updatedAt: sqliteInteger('updated_at').notNull().default(0),
  },
  (t) => [sqlitePrimaryKey({ columns: [t.playerId, t.dayKey] })],
);

const wave7AntiAddictionDailyPg = pgTable(
  'wave7_anti_addiction_daily',
  {
    playerId: pgText('player_id').notNull(),
    dayKey: pgText('day_key').notNull(),
    activeSeconds: pgInt('active_seconds').notNull().default(0),
    lastHeartbeatMs: pgInt('last_heartbeat_ms').notNull().default(0),
    lastRemindStage: pgInt('last_remind_stage').notNull().default(0),
    locked: pgInt('locked').notNull().default(0),
    lockCode: pgText('lock_code').notNull().default(''),
    lockMessage: pgText('lock_message').notNull().default(''),
    updatedAt: pgInt('updated_at').notNull().default(0),
  },
  (t) => [pgPrimaryKey({ columns: [t.playerId, t.dayKey] })],
);

export type Wave7AntiAddictionDailyRow = typeof wave7AntiAddictionDailySqlite.$inferSelect;

export function getWave7AntiAddictionTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const sqliteTables = { wave7AntiAddictionDaily: wave7AntiAddictionDailySqlite };
  const pgTables = { wave7AntiAddictionDaily: wave7AntiAddictionDailyPg };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}

function antiAddictionStatements({ big }: Wave7DdlDialectTypes): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS wave7_anti_addiction_daily (
      player_id TEXT NOT NULL,
      day_key TEXT NOT NULL,
      active_seconds ${big} NOT NULL DEFAULT 0,
      last_heartbeat_ms ${big} NOT NULL DEFAULT 0,
      last_remind_stage ${big} NOT NULL DEFAULT 0,
      locked ${big} NOT NULL DEFAULT 0,
      lock_code TEXT NOT NULL DEFAULT '',
      lock_message TEXT NOT NULL DEFAULT '',
      updated_at ${big} NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, day_key)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave7_anti_add_player ON wave7_anti_addiction_daily (player_id)`,
  ];
}

export function ensureWave7AntiAddictionSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'wave7-anti-addiction-v1', (types) =>
    antiAddictionStatements(types),
  );
}

