import { integer as sqliteInteger, sqliteTable, text as sqliteText } from 'drizzle-orm/sqlite-core';
import { bigint as pgBigint, pgTable, text as pgText } from 'drizzle-orm/pg-core';
import { getActiveSchemaDialect } from './schema.js';
import { ensureWave7ModuleSchema, type Wave7DdlDialectTypes } from './wave7-ddl.js';
import type { DatabaseHandle } from './client.js';

/**
 * 阶段 7 · 42 打坐冥想（T7-A3）独立表，与 WP9 府邸 `player_meditation` 完全隔离。
 * 防止回档重置计时重刷经验，加入 backup-repository 排除项。
 */
const wave7IdleMeditationSqlite = sqliteTable('wave7_idle_meditation', {
  playerId: sqliteText('player_id').notNull().primaryKey(),
  meditationStartMs: sqliteInteger('meditation_start_ms').notNull().default(0),
  lastClaimAtMs: sqliteInteger('last_claim_at_ms').notNull().default(0),
  totalClaimedExp: sqliteInteger('total_claimed_exp').notNull().default(0),
  updatedAt: sqliteInteger('updated_at').notNull(),
});

const wave7IdleMeditationPg = pgTable('wave7_idle_meditation', {
  playerId: pgText('player_id').notNull().primaryKey(),
  meditationStartMs: pgBigint('meditation_start_ms', { mode: 'number' }).notNull().default(0),
  lastClaimAtMs: pgBigint('last_claim_at_ms', { mode: 'number' }).notNull().default(0),
  totalClaimedExp: pgBigint('total_claimed_exp', { mode: 'number' }).notNull().default(0),
  updatedAt: pgBigint('updated_at', { mode: 'number' }).notNull(),
});

export type Wave7IdleMeditationRow = typeof wave7IdleMeditationSqlite.$inferSelect;

export function getWave7IdleMeditationTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const sqliteTables = { wave7IdleMeditation: wave7IdleMeditationSqlite };
  const pgTables = { wave7IdleMeditation: wave7IdleMeditationPg };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}

function meditationStatements({ big }: Wave7DdlDialectTypes): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS wave7_idle_meditation (
      player_id TEXT NOT NULL PRIMARY KEY,
      meditation_start_ms ${big} NOT NULL DEFAULT 0,
      last_claim_at_ms ${big} NOT NULL DEFAULT 0,
      total_claimed_exp ${big} NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL
    )`,
  ];
}

export function ensureWave7IdleMeditationSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'wave7-idle-meditation', (types) => meditationStatements(types));
}
