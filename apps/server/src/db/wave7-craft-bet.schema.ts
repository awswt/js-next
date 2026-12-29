import { sql } from 'drizzle-orm';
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
import type { SQL } from 'drizzle-orm';
import { getActiveSchemaDialect } from './schema.js';
import { ensureWave7ModuleSchema, type Wave7DdlDialectTypes } from './wave7-ddl.js';
import type { DatabaseHandle, DbExecutor } from './client.js';

const pgInt = (name: string) => pgBigint(name, { mode: 'number' });

const Wave7CraftBetSeasonsSqlite = sqliteTable('wave7_craft_bet_seasons', {
    seasonKey: sqliteText('season_key').primaryKey().notNull(),
    tournamentJson: sqliteText('tournament_json').default('{}').notNull(),
    settled: sqliteInteger('settled').default(0).notNull(),
    settledAt: sqliteInteger('settled_at').default(0).notNull(),
    createdAt: sqliteInteger('created_at').notNull(),
  }, (t) => [
  ],
);

const Wave7CraftBetSeasonsPg = pgTable('wave7_craft_bet_seasons', {
    seasonKey: pgText('season_key').primaryKey().notNull(),
    tournamentJson: pgText('tournament_json').default('{}').notNull(),
    settled: pgInt('settled').default(0).notNull(),
    settledAt: pgInt('settled_at').default(0).notNull(),
    createdAt: pgInt('created_at').notNull(),
  }, (t) => [
  ],
);

const Wave7CraftBetEntriesSqlite = sqliteTable('wave7_craft_bet_entries', {
    seasonKey: sqliteText('season_key').notNull(),
    betId: sqliteInteger('bet_id').notNull(),
    memberId: sqliteText('member_id').notNull(),
    betChoice: sqliteText('bet_choice').default('').notNull(),
    isAuto: sqliteInteger('is_auto').default(0).notNull(),
    point: sqliteInteger('point').default(0).notNull(),
    submittedAt: sqliteInteger('submitted_at').default(0).notNull(),
    updatedAt: sqliteInteger('updated_at').default(0).notNull(),
  }, (t) => [
    sqlitePrimaryKey({ columns: [t.seasonKey, t.betId, t.memberId] }),
    sqliteIndex('idx_wave7_cb_entries_member').on(t.seasonKey, t.memberId),
  ],
);

const Wave7CraftBetEntriesPg = pgTable('wave7_craft_bet_entries', {
    seasonKey: pgText('season_key').notNull(),
    betId: pgInt('bet_id').notNull(),
    memberId: pgText('member_id').notNull(),
    betChoice: pgText('bet_choice').default('').notNull(),
    isAuto: pgInt('is_auto').default(0).notNull(),
    point: pgInt('point').default(0).notNull(),
    submittedAt: pgInt('submitted_at').default(0).notNull(),
    updatedAt: pgInt('updated_at').default(0).notNull(),
  }, (t) => [
    pgPrimaryKey({ columns: [t.seasonKey, t.betId, t.memberId] }),
    pgIndex('idx_wave7_cb_entries_member').on(t.seasonKey, t.memberId),
  ],
);

const Wave7CraftBetMatchesSqlite = sqliteTable('wave7_craft_bet_matches', {
    seasonKey: sqliteText('season_key').notNull(),
    matchIndex: sqliteInteger('match_index').notNull(),
    stage: sqliteText('stage').notNull(),
    contestantAId: sqliteInteger('contestant_a_id').default(0).notNull(),
    contestantBId: sqliteInteger('contestant_b_id').default(0).notNull(),
    formationA: sqliteInteger('formation_a').default(0).notNull(),
    formationB: sqliteInteger('formation_b').default(0).notNull(),
    winnerContestantId: sqliteInteger('winner_contestant_id').default(0).notNull(),
    winA: sqliteInteger('win_a').default(0).notNull(),
    winB: sqliteInteger('win_b').default(0).notNull(),
    reportsJson: sqliteText('reports_json').default('[]').notNull(),
    createdAt: sqliteInteger('created_at').default(0).notNull(),
  }, (t) => [
    sqlitePrimaryKey({ columns: [t.seasonKey, t.matchIndex] }),
  ],
);

const Wave7CraftBetMatchesPg = pgTable('wave7_craft_bet_matches', {
    seasonKey: pgText('season_key').notNull(),
    matchIndex: pgInt('match_index').notNull(),
    stage: pgText('stage').notNull(),
    contestantAId: pgInt('contestant_a_id').default(0).notNull(),
    contestantBId: pgInt('contestant_b_id').default(0).notNull(),
    formationA: pgInt('formation_a').default(0).notNull(),
    formationB: pgInt('formation_b').default(0).notNull(),
    winnerContestantId: pgInt('winner_contestant_id').default(0).notNull(),
    winA: pgInt('win_a').default(0).notNull(),
    winB: pgInt('win_b').default(0).notNull(),
    reportsJson: pgText('reports_json').default('[]').notNull(),
    createdAt: pgInt('created_at').default(0).notNull(),
  }, (t) => [
    pgPrimaryKey({ columns: [t.seasonKey, t.matchIndex] }),
  ],
);

const Wave7CraftBetSeasonSettlementsSqlite = sqliteTable('wave7_craft_bet_season_settlements', {
    seasonKey: sqliteText('season_key').notNull(),
    memberId: sqliteText('member_id').notNull(),
    finalRank: sqliteInteger('final_rank').default(0).notNull(),
    totalPoint: sqliteInteger('total_point').default(0).notNull(),
    betPointsGranted: sqliteInteger('bet_points_granted').default(0).notNull(),
    giftTriplesJson: sqliteText('gift_triples_json').default('[]').notNull(),
    giftLabelsJson: sqliteText('gift_labels_json').default('[]').notNull(),
    giftClaimed: sqliteInteger('gift_claimed').default(0).notNull(),
    settledAt: sqliteInteger('settled_at').default(0).notNull(),
    claimedAt: sqliteInteger('claimed_at').default(0).notNull(),
  }, (t) => [
    sqlitePrimaryKey({ columns: [t.seasonKey, t.memberId] }),
    sqliteIndex('idx_wave7_cb_settle_member').on(t.memberId),
  ],
);

const Wave7CraftBetSeasonSettlementsPg = pgTable('wave7_craft_bet_season_settlements', {
    seasonKey: pgText('season_key').notNull(),
    memberId: pgText('member_id').notNull(),
    finalRank: pgInt('final_rank').default(0).notNull(),
    totalPoint: pgInt('total_point').default(0).notNull(),
    betPointsGranted: pgInt('bet_points_granted').default(0).notNull(),
    giftTriplesJson: pgText('gift_triples_json').default('[]').notNull(),
    giftLabelsJson: pgText('gift_labels_json').default('[]').notNull(),
    giftClaimed: pgInt('gift_claimed').default(0).notNull(),
    settledAt: pgInt('settled_at').default(0).notNull(),
    claimedAt: pgInt('claimed_at').default(0).notNull(),
  }, (t) => [
    pgPrimaryKey({ columns: [t.seasonKey, t.memberId] }),
    pgIndex('idx_wave7_cb_settle_member').on(t.memberId),
  ],
);

const Wave7CraftSupportRewardClaimsSqlite = sqliteTable('wave7_craft_support_reward_claims', {
    supportId: sqliteText('support_id').primaryKey().notNull(),
    memberId: sqliteText('member_id').notNull(),
    targetPlayerId: sqliteText('target_player_id').default('').notNull(),
    turn: sqliteInteger('turn').default(0).notNull(),
    battleStatus: sqliteInteger('battle_status').default(6).notNull(),
    won: sqliteInteger('won').default(0).notNull(),
    claimed: sqliteInteger('claimed').default(1).notNull(),
    moneyBonus: sqliteInteger('money_bonus').default(0).notNull(),
    diamondBonus: sqliteInteger('diamond_bonus').default(0).notNull(),
    reportJson: sqliteText('report_json').default('{}').notNull(),
    settledAt: sqliteInteger('settled_at').default(0).notNull(),
  }, (t) => [
    sqliteIndex('idx_wave7_cs_claim_member').on(t.memberId),
  ],
);

const Wave7CraftSupportRewardClaimsPg = pgTable('wave7_craft_support_reward_claims', {
    supportId: pgText('support_id').primaryKey().notNull(),
    memberId: pgText('member_id').notNull(),
    targetPlayerId: pgText('target_player_id').default('').notNull(),
    turn: pgInt('turn').default(0).notNull(),
    battleStatus: pgInt('battle_status').default(6).notNull(),
    won: pgInt('won').default(0).notNull(),
    claimed: pgInt('claimed').default(1).notNull(),
    moneyBonus: pgInt('money_bonus').default(0).notNull(),
    diamondBonus: pgInt('diamond_bonus').default(0).notNull(),
    reportJson: pgText('report_json').default('{}').notNull(),
    settledAt: pgInt('settled_at').default(0).notNull(),
  }, (t) => [
    pgIndex('idx_wave7_cs_claim_member').on(t.memberId),
  ],
);

export function getWave7CraftBetTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const sqliteTables = {
      wave7CraftBetSeasons: Wave7CraftBetSeasonsSqlite,
      wave7CraftBetEntries: Wave7CraftBetEntriesSqlite,
      wave7CraftBetMatches: Wave7CraftBetMatchesSqlite,
      wave7CraftBetSeasonSettlements: Wave7CraftBetSeasonSettlementsSqlite,
      wave7CraftSupportRewardClaims: Wave7CraftSupportRewardClaimsSqlite,
  };
  const pgTables = {
      wave7CraftBetSeasons: Wave7CraftBetSeasonsPg,
      wave7CraftBetEntries: Wave7CraftBetEntriesPg,
      wave7CraftBetMatches: Wave7CraftBetMatchesPg,
      wave7CraftBetSeasonSettlements: Wave7CraftBetSeasonSettlementsPg,
      wave7CraftSupportRewardClaims: Wave7CraftSupportRewardClaimsPg,
  };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}

export type Wave7CraftBetSeasonsRow = typeof Wave7CraftBetSeasonsSqlite.$inferSelect;
export type Wave7CraftBetEntriesRow = typeof Wave7CraftBetEntriesSqlite.$inferSelect;
export type Wave7CraftBetMatchesRow = typeof Wave7CraftBetMatchesSqlite.$inferSelect;
export type Wave7CraftBetSeasonSettlementsRow = typeof Wave7CraftBetSeasonSettlementsSqlite.$inferSelect;
export type Wave7CraftSupportRewardClaimsRow = typeof Wave7CraftSupportRewardClaimsSqlite.$inferSelect;

function craftBetStatements({ big }: Wave7DdlDialectTypes): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS wave7_craft_bet_seasons (
      season_key TEXT NOT NULL PRIMARY KEY,
      tournament_json TEXT DEFAULT '{}' NOT NULL,
      settled ${big} DEFAULT 0 NOT NULL,
      settled_at ${big} DEFAULT 0 NOT NULL,
      created_at ${big} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS wave7_craft_bet_entries (
      season_key TEXT NOT NULL,
      bet_id ${big} NOT NULL,
      member_id TEXT NOT NULL,
      bet_choice TEXT DEFAULT '' NOT NULL,
      is_auto ${big} DEFAULT 0 NOT NULL,
      point ${big} DEFAULT 0 NOT NULL,
      submitted_at ${big} DEFAULT 0 NOT NULL,
      updated_at ${big} DEFAULT 0 NOT NULL,
      PRIMARY KEY (season_key, bet_id, member_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave7_cb_entries_member ON wave7_craft_bet_entries (season_key, member_id)`,
    `CREATE TABLE IF NOT EXISTS wave7_craft_bet_matches (
      season_key TEXT NOT NULL,
      match_index ${big} NOT NULL,
      stage TEXT NOT NULL,
      contestant_a_id ${big} DEFAULT 0 NOT NULL,
      contestant_b_id ${big} DEFAULT 0 NOT NULL,
      formation_a ${big} DEFAULT 0 NOT NULL,
      formation_b ${big} DEFAULT 0 NOT NULL,
      winner_contestant_id ${big} DEFAULT 0 NOT NULL,
      win_a ${big} DEFAULT 0 NOT NULL,
      win_b ${big} DEFAULT 0 NOT NULL,
      reports_json TEXT DEFAULT '[]' NOT NULL,
      created_at ${big} DEFAULT 0 NOT NULL,
      PRIMARY KEY (season_key, match_index)
    )`,
    `CREATE TABLE IF NOT EXISTS wave7_craft_bet_season_settlements (
      season_key TEXT NOT NULL,
      member_id TEXT NOT NULL,
      final_rank ${big} DEFAULT 0 NOT NULL,
      total_point ${big} DEFAULT 0 NOT NULL,
      bet_points_granted ${big} DEFAULT 0 NOT NULL,
      gift_triples_json TEXT DEFAULT '[]' NOT NULL,
      gift_labels_json TEXT DEFAULT '[]' NOT NULL,
      gift_claimed ${big} DEFAULT 0 NOT NULL,
      settled_at ${big} DEFAULT 0 NOT NULL,
      claimed_at ${big} DEFAULT 0 NOT NULL,
      PRIMARY KEY (season_key, member_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave7_cb_settle_member ON wave7_craft_bet_season_settlements (member_id)`,
    `CREATE TABLE IF NOT EXISTS wave7_craft_support_reward_claims (
      support_id TEXT NOT NULL PRIMARY KEY,
      member_id TEXT NOT NULL,
      target_player_id TEXT DEFAULT '' NOT NULL,
      turn ${big} DEFAULT 0 NOT NULL,
      battle_status ${big} DEFAULT 6 NOT NULL,
      won ${big} DEFAULT 0 NOT NULL,
      claimed ${big} DEFAULT 1 NOT NULL,
      money_bonus ${big} DEFAULT 0 NOT NULL,
      diamond_bonus ${big} DEFAULT 0 NOT NULL,
      report_json TEXT DEFAULT '{}' NOT NULL,
      settled_at ${big} DEFAULT 0 NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave7_cs_claim_member ON wave7_craft_support_reward_claims (member_id)`,
  ].flat();
}

export function ensureWave7CraftBetSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'wave7-craft-bet-v1', (types) => craftBetStatements(types));
}

/* -------------------- 通用参数化查询（供读取 WP13 p9_wp13_craft_* 原生运行期表） -------------------- */
/* 与 services/wp13-guild-nation.ts:224-247 的 buildParameterizedSql + dbQuery 逻辑逐行等价，
   把 ? 占位符通过 drizzle-orm sql 模板绑定为参数，自动兼容 SQLite 与 PostgreSQL。 */

type RawExecutorLike = {
  execute?: (query: SQL) => Promise<{ rows: Array<Record<string, unknown>> }>;
  run?: (query: SQL) => Promise<{ rows: Array<Record<string, unknown>> }>;
};

export async function queryCraftBetRaw<T extends Record<string, unknown> = Record<string, unknown>>(
  exec: DbExecutor,
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const chunks = text.split('?');
  let query: SQL = sql.raw(chunks[0] ?? '');
  for (let index = 0; index < params.length; index += 1) {
    const value = params[index] === undefined ? null : params[index];
    query = sql`${query}${value}${sql.raw(chunks[index + 1] ?? '')}`;
  }
  const rawExec = exec as unknown as RawExecutorLike;
  const result =
    typeof rawExec.execute === 'function' ? await rawExec.execute(query) : await rawExec.run!(query);
  return result.rows as T[];
}

