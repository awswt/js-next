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

const wave7ClubGrouponClaimsSqlite = sqliteTable(
  'wave7_club_groupon_claims',
  {
    playerId: sqliteText('player_id').notNull(),
    templateId: sqliteInteger('template_id').notNull(),
    templateScope: sqliteText('template_scope').notNull().default('new'),
    awardType: sqliteInteger('award_type').notNull().default(0),
    awardParam: sqliteInteger('award_param').notNull().default(0),
    claimedAt: sqliteInteger('claimed_at').notNull().default(0),
  },
  (t) => [
    sqlitePrimaryKey({ columns: [t.playerId, t.templateId] }),
  ],
);

const wave7ClubGrouponClaimsPg = pgTable(
  'wave7_club_groupon_claims',
  {
    playerId: pgText('player_id').notNull(),
    templateId: pgInt('template_id').notNull(),
    templateScope: pgText('template_scope').notNull().default('new'),
    awardType: pgInt('award_type').notNull().default(0),
    awardParam: pgInt('award_param').notNull().default(0),
    claimedAt: pgInt('claimed_at').notNull().default(0),
  },
  (t) => [
    pgPrimaryKey({ columns: [t.playerId, t.templateId] }),
  ],
);

export type Wave7ClubGrouponClaimRow = typeof wave7ClubGrouponClaimsSqlite.$inferSelect;

export function getWave7ClubGrouponTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const sqliteTables = { wave7ClubGrouponClaims: wave7ClubGrouponClaimsSqlite };
  const pgTables = { wave7ClubGrouponClaims: wave7ClubGrouponClaimsPg };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}

function clubGrouponStatements({ big }: Wave7DdlDialectTypes): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS wave7_club_groupon_claims (
      player_id TEXT NOT NULL,
      template_id ${big} NOT NULL,
      template_scope TEXT NOT NULL DEFAULT 'new',
      award_type ${big} NOT NULL DEFAULT 0,
      award_param ${big} NOT NULL DEFAULT 0,
      claimed_at ${big} NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, template_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave7_club_groupon_player ON wave7_club_groupon_claims (player_id)`,
  ];
}

export function ensureWave7ClubGrouponSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'wave7-club-groupon-v1', (types) =>
    clubGrouponStatements({ big: types.big, real: types.real }),
  );
}

