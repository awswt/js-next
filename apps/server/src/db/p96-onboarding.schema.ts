/**
 * Phase 9.6 WP3：玩家新功能解锁与操作指引状态表（SQLite + PostgreSQL 双方言动态适配）。
 *
 * 与 p7-artifact-gem.schema.ts 采用同一零冲突方案：
 * - 同时定义 sqliteTable 与 pgTable；
 * - 经由 getOnboardingTables() 动态解析当前活动方言；
 * - 提供幂等 ensureOnboardingSchema(handle) 建表引导，无需破坏既有迁移历史。
 */
import { eq } from 'drizzle-orm';
import { bigint, pgTable, text as pgText } from 'drizzle-orm/pg-core';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { DatabaseHandle, DbExecutor } from './client.js';
import { getActiveSchemaDialect, type SchemaDialect } from './schema.js';
import { players as pgPlayers } from './schema.pg.js';
import { players as sqlitePlayers } from './schema.sqlite.js';

const pgInt64 = (name: string) => bigint(name, { mode: 'number' });

/* -------------------------------------------------------------------------- */
/* 1. SQLite / PostgreSQL 双方言表定义                                         */
/* -------------------------------------------------------------------------- */

const playerOnboardingStateSqlite = sqliteTable('player_onboarding_state', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
  unlockedFeaturesJson: text('unlocked_features_json').notNull().default('[]'),
  pendingUnlocksJson: text('pending_unlocks_json').notNull().default('[]'),
  seenFeaturesJson: text('seen_features_json').notNull().default('[]'),
  completedGuidesJson: text('completed_guides_json').notNull().default('[]'),
  initializedAt: integer('initialized_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

const playerOnboardingStatePg = pgTable('player_onboarding_state', {
  playerId: pgText('player_id')
    .primaryKey()
    .references(() => pgPlayers.id, { onDelete: 'cascade' }),
  unlockedFeaturesJson: pgText('unlocked_features_json').notNull().default('[]'),
  pendingUnlocksJson: pgText('pending_unlocks_json').notNull().default('[]'),
  seenFeaturesJson: pgText('seen_features_json').notNull().default('[]'),
  completedGuidesJson: pgText('completed_guides_json').notNull().default('[]'),
  initializedAt: pgInt64('initialized_at').notNull(),
  updatedAt: pgInt64('updated_at').notNull(),
});

export const onboardingSqliteTables = {
  playerOnboardingState: playerOnboardingStateSqlite,
} as const;

export const onboardingPgTables = {
  playerOnboardingState: playerOnboardingStatePg,
} as const;

export type PlayerOnboardingRow = typeof playerOnboardingStateSqlite.$inferSelect;
export type PlayerOnboardingInsert = typeof playerOnboardingStateSqlite.$inferInsert;

export function getOnboardingTables(
  dialect: SchemaDialect = getActiveSchemaDialect(),
): typeof onboardingSqliteTables {
  return (
    dialect === 'postgres' ? onboardingPgTables : onboardingSqliteTables
  ) as unknown as typeof onboardingSqliteTables;
}

/* -------------------------------------------------------------------------- */
/* 2. 幂等建表 DDL                                                             */
/* -------------------------------------------------------------------------- */

const SQLITE_DDL = `CREATE TABLE IF NOT EXISTS player_onboarding_state (
  player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  unlocked_features_json TEXT NOT NULL DEFAULT '[]',
  pending_unlocks_json TEXT NOT NULL DEFAULT '[]',
  seen_features_json TEXT NOT NULL DEFAULT '[]',
  completed_guides_json TEXT NOT NULL DEFAULT '[]',
  initialized_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
)`;

const PG_DDL = `CREATE TABLE IF NOT EXISTS player_onboarding_state (
  player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  unlocked_features_json TEXT NOT NULL DEFAULT '[]',
  pending_unlocks_json TEXT NOT NULL DEFAULT '[]',
  seen_features_json TEXT NOT NULL DEFAULT '[]',
  completed_guides_json TEXT NOT NULL DEFAULT '[]',
  initialized_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
)`;

const ensuredHandles = new WeakSet<DatabaseHandle>();

export async function ensureOnboardingSchema(handle: DatabaseHandle): Promise<void> {
  if (ensuredHandles.has(handle)) return;
  const ddl = handle.dialect === 'postgres' ? PG_DDL : SQLITE_DDL;
  await handle.client.execute(ddl);
  ensuredHandles.add(handle);
}

/* -------------------------------------------------------------------------- */
/* 3. Repository 工厂                                                          */
/* -------------------------------------------------------------------------- */

export function createOnboardingRepository(exec: DbExecutor) {
  const tables = () => getOnboardingTables();

  return {
    findByPlayerId: async (playerId: string): Promise<PlayerOnboardingRow | null> => {
      const { playerOnboardingState } = tables();
      const rows = await exec
        .select()
        .from(playerOnboardingState)
        .where(eq(playerOnboardingState.playerId, playerId))
        .limit(1);
      return rows[0] ?? null;
    },

    upsert: async (row: PlayerOnboardingInsert): Promise<PlayerOnboardingRow> => {
      const { playerOnboardingState } = tables();
      await exec
        .insert(playerOnboardingState)
        .values(row)
        .onConflictDoUpdate({
          target: playerOnboardingState.playerId,
          set: {
            unlockedFeaturesJson: row.unlockedFeaturesJson,
            pendingUnlocksJson: row.pendingUnlocksJson,
            seenFeaturesJson: row.seenFeaturesJson,
            completedGuidesJson: row.completedGuidesJson,
            updatedAt: row.updatedAt,
          },
        });
      return {
        playerId: row.playerId,
        unlockedFeaturesJson: row.unlockedFeaturesJson ?? '[]',
        pendingUnlocksJson: row.pendingUnlocksJson ?? '[]',
        seenFeaturesJson: row.seenFeaturesJson ?? '[]',
        completedGuidesJson: row.completedGuidesJson ?? '[]',
        initializedAt: row.initializedAt,
        updatedAt: row.updatedAt,
      };
    },
  };
}
