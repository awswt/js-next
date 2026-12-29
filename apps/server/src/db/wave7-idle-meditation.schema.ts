import { integer as sqliteInteger, sqliteTable, text as sqliteText } from 'drizzle-orm/sqlite-core';
import { bigint as pgBigint, pgTable, text as pgText } from 'drizzle-orm/pg-core';
import { getActiveSchemaDialect } from './schema.js';
import { ensureWave7ModuleSchema, type Wave7DdlDialectTypes } from './wave7-ddl.js';
import type { DatabaseHandle } from './client.js';

const pgInt = (name: string) => pgBigint(name, { mode: 'number' });

/** 阶段 7 · 42 打坐冥想（T7-A3）主城挂机冥想计时器（每人一行）。 */
const wave7IdleMeditationSqlite = sqliteTable('wave7_idle_meditation', {
  playerId: sqliteText('player_id').primaryKey().notNull(),
  meditationStartMs: sqliteInteger('meditation_start_ms').notNull().default(0),
  lastClaimAtMs: sqliteInteger('last_claim_at_ms').notNull().default(0),
  totalClaimedExp: sqliteInteger('total_claimed_exp').notNull().default(0),
  updatedAt: sqliteInteger('updated_at').notNull(),
});

const wave7IdleMeditationPg = pgTable('wave7_idle_meditation', {
  playerId: pgText('player_id').primaryKey().notNull(),
  meditationStartMs: pgInt('meditation_start_ms').notNull().default(0),
  lastClaimAtMs: pgInt('last_claim_at_ms').notNull().default(0),
  totalClaimedExp: pgInt('total_claimed_exp').notNull().default(0),
  updatedAt: pgInt('updated_at').notNull(),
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
