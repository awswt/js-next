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
 * 阶段 7 · 41 木人机关（T7-A2）三张表：
 * - wave7_wood_war_profiles：个人木人档案（跨天保留 next_challenge_level，日切清空当日统计与已领层/波档）
 * - wave7_wood_war_daily_best：每日最佳战绩公共榜（按 day_key + player_id 每人一行）
 * - wave7_wood_war_settlements：20:00 日结发奖幂等账本
 */
const wave7WoodWarProfilesSqlite = sqliteTable('wave7_wood_war_profiles', {
  playerId: sqliteText('player_id').primaryKey().notNull(),
  dayKey: sqliteText('day_key').notNull(),
  nextChallengeLevel: sqliteInteger('next_challenge_level').notNull().default(30),
  bestWaveCount: sqliteInteger('best_wave_count').notNull().default(0),
  bestEnemyCount: sqliteInteger('best_enemy_count').notNull().default(0),
  bestDamage: sqliteInteger('best_damage').notNull().default(0),
  bestChallengeLevel: sqliteInteger('best_challenge_level').notNull().default(30),
  bestAchievedAt: sqliteInteger('best_achieved_at').notNull().default(0),
  reachedLayersJson: sqliteText('reached_layers_json').notNull().default('[]'),
  claimedTierKeysJson: sqliteText('claimed_tier_keys_json').notNull().default('[]'),
  claimedWaveKeysJson: sqliteText('claimed_wave_keys_json').notNull().default('[]'),
  fastUsed: sqliteInteger('fast_used').notNull().default(0),
  lastBattleJson: sqliteText('last_battle_json').notNull().default(''),
  updatedAt: sqliteInteger('updated_at').notNull(),
});

const wave7WoodWarProfilesPg = pgTable('wave7_wood_war_profiles', {
  playerId: pgText('player_id').primaryKey().notNull(),
  dayKey: pgText('day_key').notNull(),
  nextChallengeLevel: pgInt('next_challenge_level').notNull().default(30),
  bestWaveCount: pgInt('best_wave_count').notNull().default(0),
  bestEnemyCount: pgInt('best_enemy_count').notNull().default(0),
  bestDamage: pgInt('best_damage').notNull().default(0),
  bestChallengeLevel: pgInt('best_challenge_level').notNull().default(30),
  bestAchievedAt: pgInt('best_achieved_at').notNull().default(0),
  reachedLayersJson: pgText('reached_layers_json').notNull().default('[]'),
  claimedTierKeysJson: pgText('claimed_tier_keys_json').notNull().default('[]'),
  claimedWaveKeysJson: pgText('claimed_wave_keys_json').notNull().default('[]'),
  fastUsed: pgInt('fast_used').notNull().default(0),
  lastBattleJson: pgText('last_battle_json').notNull().default(''),
  updatedAt: pgInt('updated_at').notNull(),
});

const wave7WoodWarDailyBestSqlite = sqliteTable(
  'wave7_wood_war_daily_best',
  {
    dayKey: sqliteText('day_key').notNull(),
    playerId: sqliteText('player_id').notNull(),
    playerName: sqliteText('player_name').notNull(),
    waveCount: sqliteInteger('wave_count').notNull().default(0),
    challengeLevel: sqliteInteger('challenge_level').notNull().default(30),
    enemyCount: sqliteInteger('enemy_count').notNull().default(0),
    totalDamage: sqliteInteger('total_damage').notNull().default(0),
    achievedAt: sqliteInteger('achieved_at').notNull(),
  },
  (t) => [
    sqlitePrimaryKey({ columns: [t.dayKey, t.playerId] }),
    sqliteIndex('idx_wave7_ww_rank').on(t.dayKey),
  ],
);

const wave7WoodWarDailyBestPg = pgTable(
  'wave7_wood_war_daily_best',
  {
    dayKey: pgText('day_key').notNull(),
    playerId: pgText('player_id').notNull(),
    playerName: pgText('player_name').notNull(),
    waveCount: pgInt('wave_count').notNull().default(0),
    challengeLevel: pgInt('challenge_level').notNull().default(30),
    enemyCount: pgInt('enemy_count').notNull().default(0),
    totalDamage: pgInt('total_damage').notNull().default(0),
    achievedAt: pgInt('achieved_at').notNull().default(0),
  },
  (t) => [
    pgPrimaryKey({ columns: [t.dayKey, t.playerId] }),
    pgIndex('idx_wave7_ww_rank').on(t.dayKey),
  ],
);

const wave7WoodWarSettlementsSqlite = sqliteTable(
  'wave7_wood_war_settlements',
  {
    dayKey: sqliteText('day_key').notNull(),
    playerId: sqliteText('player_id').notNull(),
    rank: sqliteInteger('rank').notNull(),
    exp: sqliteInteger('exp').notNull().default(0),
    reputation: sqliteInteger('reputation').notNull().default(0),
    rewardsJson: sqliteText('rewards_json').notNull().default('[]'),
    settledAt: sqliteInteger('settled_at').notNull(),
  },
  (t) => [sqlitePrimaryKey({ columns: [t.dayKey, t.playerId] })],
);

const wave7WoodWarSettlementsPg = pgTable(
  'wave7_wood_war_settlements',
  {
    dayKey: pgText('day_key').notNull(),
    playerId: pgText('player_id').notNull(),
    rank: pgInt('rank').notNull(),
    exp: pgInt('exp').notNull().default(0),
    reputation: pgInt('reputation').notNull().default(0),
    rewardsJson: pgText('rewards_json').notNull().default('[]'),
    settledAt: pgInt('settled_at').notNull().default(0),
  },
  (t) => [pgPrimaryKey({ columns: [t.dayKey, t.playerId] })],
);

export type Wave7WoodWarProfileRow = typeof wave7WoodWarProfilesSqlite.$inferSelect;
export type Wave7WoodWarDailyBestRow = typeof wave7WoodWarDailyBestSqlite.$inferSelect;
export type Wave7WoodWarSettlementRow = typeof wave7WoodWarSettlementsSqlite.$inferSelect;

export function getWave7WoodWarTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const sqliteTables = {
    wave7WoodWarProfiles: wave7WoodWarProfilesSqlite,
    wave7WoodWarDailyBest: wave7WoodWarDailyBestSqlite,
    wave7WoodWarSettlements: wave7WoodWarSettlementsSqlite,
  };
  const pgTables = {
    wave7WoodWarProfiles: wave7WoodWarProfilesPg,
    wave7WoodWarDailyBest: wave7WoodWarDailyBestPg,
    wave7WoodWarSettlements: wave7WoodWarSettlementsPg,
  };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}

function woodWarStatements({ big }: Wave7DdlDialectTypes): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS wave7_wood_war_profiles (
      player_id TEXT NOT NULL PRIMARY KEY,
      day_key TEXT NOT NULL,
      next_challenge_level ${big} NOT NULL DEFAULT 30,
      best_wave_count ${big} NOT NULL DEFAULT 0,
      best_enemy_count ${big} NOT NULL DEFAULT 0,
      best_damage ${big} NOT NULL DEFAULT 0,
      best_challenge_level ${big} NOT NULL DEFAULT 30,
      best_achieved_at ${big} NOT NULL DEFAULT 0,
      reached_layers_json TEXT NOT NULL DEFAULT '[]',
      claimed_tier_keys_json TEXT NOT NULL DEFAULT '[]',
      claimed_wave_keys_json TEXT NOT NULL DEFAULT '[]',
      fast_used ${big} NOT NULL DEFAULT 0,
      last_battle_json TEXT NOT NULL DEFAULT '',
      updated_at ${big} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS wave7_wood_war_daily_best (
      day_key TEXT NOT NULL,
      player_id TEXT NOT NULL,
      player_name TEXT NOT NULL,
      wave_count ${big} NOT NULL DEFAULT 0,
      challenge_level ${big} NOT NULL DEFAULT 30,
      enemy_count ${big} NOT NULL DEFAULT 0,
      total_damage ${big} NOT NULL DEFAULT 0,
      achieved_at ${big} NOT NULL,
      PRIMARY KEY (day_key, player_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave7_ww_rank ON wave7_wood_war_daily_best (day_key)`,
    `CREATE TABLE IF NOT EXISTS wave7_wood_war_settlements (
      day_key TEXT NOT NULL,
      player_id TEXT NOT NULL,
      rank ${big} NOT NULL,
      exp ${big} NOT NULL DEFAULT 0,
      reputation ${big} NOT NULL DEFAULT 0,
      rewards_json TEXT NOT NULL DEFAULT '[]',
      settled_at ${big} NOT NULL,
      PRIMARY KEY (day_key, player_id)
    )`,
  ];
}

export function ensureWave7WoodWarSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'wave7-wood-war', (types) => woodWarStatements(types));
}
