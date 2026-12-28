/**
 * Phase 9 WP9 数据库 Schema 与仓库层（SQLite + PostgreSQL）。
 *
 * 设计要点：
 * - 羁绊完全由 player_heroes 拥有关系派生，不建 player_bonds，避免双写漂移；
 * - 四色将魂、聚魂等级、技能点按 hero 归属保存在 player_souls；
 * - 每次颜色转换/聚魂产量写入 player_soul_transforms，保留来源、目标与数量；
 * - 俸禄与每日巡查使用唯一约束的领取账本，重复请求在数据库层兜底；
 * - 天赋、练功房、冥想、门派、橙将任务均为服务端权威状态。
 */
import { and, asc, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import {
  bigint,
  index as pgIndex,
  pgTable,
  text as pgText,
  uniqueIndex as pgUniqueIndex,
} from 'drizzle-orm/pg-core';
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import type { DatabaseHandle, DbExecutor } from './client.js';
import { getActiveSchemaDialect, p9Wp14bSocialProfiles, type SchemaDialect } from './schema.js';
import { players as sqlitePlayers } from './schema.sqlite.js';
import { players as pgPlayers } from './schema.pg.js';

const pgInt64 = (name: string) => bigint(name, { mode: 'number' });

/* -------------------------------------------------------------------------- */
/* 1. SQLite 表定义                                                            */
/* -------------------------------------------------------------------------- */

const playerSoulsSqlite = sqliteTable(
  'player_souls',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    heroId: text('hero_id').notNull(),
    blue: integer('blue').notNull().default(0),
    purple: integer('purple').notNull().default(0),
    orange: integer('orange').notNull().default(0),
    red: integer('red').notNull().default(0),
    soulLevel: integer('soul_level').notNull().default(1),
    soulExp: integer('soul_exp').notNull().default(0),
    skillPoints: integer('skill_points').notNull().default(0),
    gatherLevel: integer('gather_level').notNull().default(1),
    gatherUsedToday: integer('gather_used_today').notNull().default(0),
    gatherDate: text('gather_date'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_wp9_souls_player_hero').on(t.playerId, t.heroId),
    index('idx_wp9_souls_player').on(t.playerId),
  ],
);

const playerSoulTransformsSqlite = sqliteTable(
  'player_soul_transforms',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    heroId: text('hero_id'),
    sourceColor: text('source_color').notNull(),
    targetColor: text('target_color').notNull(),
    sourceAmount: integer('source_amount').notNull(),
    targetAmount: integer('target_amount').notNull(),
    reason: text('reason').notNull(),
    seed: integer('seed'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('idx_wp9_soul_transforms_player_created').on(t.playerId, t.createdAt),
    index('idx_wp9_soul_transforms_player_hero').on(t.playerId, t.heroId, t.createdAt),
  ],
);

const playerHeroTalentsSqlite = sqliteTable(
  'player_hero_talents',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    heroId: text('hero_id').notNull(),
    rank: integer('rank').notNull().default(0),
    attemptsUsed: integer('attempts_used').notNull().default(0),
    attemptsDate: text('attempts_date'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_wp9_talents_player_hero').on(t.playerId, t.heroId),
    index('idx_wp9_talents_player').on(t.playerId),
  ],
);

const playerTrainingSqlite = sqliteTable(
  'player_training',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    slotIndex: integer('slot_index').notNull(),
    templateId: integer('template_id'),
    level: integer('level').notNull().default(1),
    exp: integer('exp').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_wp9_training_player_slot').on(t.playerId, t.slotIndex),
    index('idx_wp9_training_player').on(t.playerId),
  ],
);

const playerMeditationSqlite = sqliteTable('player_meditation', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
  lastClaimAt: integer('last_claim_at').notNull(),
  lastPatrolDate: text('last_patrol_date'),
  updatedAt: integer('updated_at').notNull(),
});

const playerReputationSqlite = sqliteTable('player_reputation', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
  reputation: integer('reputation').notNull().default(0),
  lastSalaryDate: text('last_salary_date'),
  updatedAt: integer('updated_at').notNull(),
});

const playerReputationClaimsSqlite = sqliteTable(
  'player_reputation_claims',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    claimDate: text('claim_date').notNull(),
    rankId: integer('rank_id').notNull(),
    amount: integer('amount').notNull(),
    claimedAt: integer('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_wp9_rep_claims_player_date').on(t.playerId, t.claimDate),
    index('idx_wp9_rep_claims_player').on(t.playerId, t.claimedAt),
  ],
);

const playerFactionSqlite = sqliteTable('player_faction', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
  factionSide: integer('faction_side'),
  contribution: integer('contribution').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

const playerGeneralQuestsSqlite = sqliteTable(
  'player_general_quests',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    questId: integer('quest_id').notNull(),
    progress: integer('progress').notNull().default(0),
    completedAt: integer('completed_at'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_wp9_quests_player_quest').on(t.playerId, t.questId),
    index('idx_wp9_quests_player').on(t.playerId),
  ],
);

const wp9ClaimsSqlite = sqliteTable(
  'wp9_claims',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    claimKind: text('claim_kind').notNull(),
    claimKey: text('claim_key').notNull(),
    claimedAt: integer('claimed_at').notNull(),
    payloadJson: text('payload_json').notNull().default('{}'),
  },
  (t) => [
    uniqueIndex('idx_wp9_claims_unique').on(t.playerId, t.claimKind, t.claimKey),
    index('idx_wp9_claims_player').on(t.playerId, t.claimedAt),
  ],
);

export const wp9SqliteTables = {
  playerSouls: playerSoulsSqlite,
  playerSoulTransforms: playerSoulTransformsSqlite,
  playerHeroTalents: playerHeroTalentsSqlite,
  playerTraining: playerTrainingSqlite,
  playerMeditation: playerMeditationSqlite,
  playerReputation: playerReputationSqlite,
  playerReputationClaims: playerReputationClaimsSqlite,
  playerFaction: playerFactionSqlite,
  playerGeneralQuests: playerGeneralQuestsSqlite,
  wp9Claims: wp9ClaimsSqlite,
} as const;

/* -------------------------------------------------------------------------- */
/* 2. PostgreSQL 表定义（逐列对齐）                                            */
/* -------------------------------------------------------------------------- */

const playerSoulsPg = pgTable(
  'player_souls',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    heroId: pgText('hero_id').notNull(),
    blue: pgInt64('blue').notNull().default(0),
    purple: pgInt64('purple').notNull().default(0),
    orange: pgInt64('orange').notNull().default(0),
    red: pgInt64('red').notNull().default(0),
    soulLevel: pgInt64('soul_level').notNull().default(1),
    soulExp: pgInt64('soul_exp').notNull().default(0),
    skillPoints: pgInt64('skill_points').notNull().default(0),
    gatherLevel: pgInt64('gather_level').notNull().default(1),
    gatherUsedToday: pgInt64('gather_used_today').notNull().default(0),
    gatherDate: pgText('gather_date'),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [
    pgUniqueIndex('idx_wp9_souls_player_hero').on(t.playerId, t.heroId),
    pgIndex('idx_wp9_souls_player').on(t.playerId),
  ],
);

const playerSoulTransformsPg = pgTable(
  'player_soul_transforms',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    heroId: pgText('hero_id'),
    sourceColor: pgText('source_color').notNull(),
    targetColor: pgText('target_color').notNull(),
    sourceAmount: pgInt64('source_amount').notNull(),
    targetAmount: pgInt64('target_amount').notNull(),
    reason: pgText('reason').notNull(),
    seed: pgInt64('seed'),
    createdAt: pgInt64('created_at').notNull(),
  },
  (t) => [
    pgIndex('idx_wp9_soul_transforms_player_created').on(t.playerId, t.createdAt),
    pgIndex('idx_wp9_soul_transforms_player_hero').on(t.playerId, t.heroId, t.createdAt),
  ],
);

const playerHeroTalentsPg = pgTable(
  'player_hero_talents',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    heroId: pgText('hero_id').notNull(),
    rank: pgInt64('rank').notNull().default(0),
    attemptsUsed: pgInt64('attempts_used').notNull().default(0),
    attemptsDate: pgText('attempts_date'),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [
    pgUniqueIndex('idx_wp9_talents_player_hero').on(t.playerId, t.heroId),
    pgIndex('idx_wp9_talents_player').on(t.playerId),
  ],
);

const playerTrainingPg = pgTable(
  'player_training',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    slotIndex: pgInt64('slot_index').notNull(),
    templateId: pgInt64('template_id'),
    level: pgInt64('level').notNull().default(1),
    exp: pgInt64('exp').notNull().default(0),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [
    pgUniqueIndex('idx_wp9_training_player_slot').on(t.playerId, t.slotIndex),
    pgIndex('idx_wp9_training_player').on(t.playerId),
  ],
);

const playerMeditationPg = pgTable('player_meditation', {
  playerId: pgText('player_id')
    .primaryKey()
    .references(() => pgPlayers.id, { onDelete: 'cascade' }),
  lastClaimAt: pgInt64('last_claim_at').notNull(),
  lastPatrolDate: pgText('last_patrol_date'),
  updatedAt: pgInt64('updated_at').notNull(),
});

const playerReputationPg = pgTable('player_reputation', {
  playerId: pgText('player_id')
    .primaryKey()
    .references(() => pgPlayers.id, { onDelete: 'cascade' }),
  reputation: pgInt64('reputation').notNull().default(0),
  lastSalaryDate: pgText('last_salary_date'),
  updatedAt: pgInt64('updated_at').notNull(),
});

const playerReputationClaimsPg = pgTable(
  'player_reputation_claims',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    claimDate: pgText('claim_date').notNull(),
    rankId: pgInt64('rank_id').notNull(),
    amount: pgInt64('amount').notNull(),
    claimedAt: pgInt64('claimed_at').notNull(),
  },
  (t) => [
    pgUniqueIndex('idx_wp9_rep_claims_player_date').on(t.playerId, t.claimDate),
    pgIndex('idx_wp9_rep_claims_player').on(t.playerId, t.claimedAt),
  ],
);

const playerFactionPg = pgTable('player_faction', {
  playerId: pgText('player_id')
    .primaryKey()
    .references(() => pgPlayers.id, { onDelete: 'cascade' }),
  factionSide: pgInt64('faction_side'),
  contribution: pgInt64('contribution').notNull().default(0),
  updatedAt: pgInt64('updated_at').notNull(),
});

const playerGeneralQuestsPg = pgTable(
  'player_general_quests',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    questId: pgInt64('quest_id').notNull(),
    progress: pgInt64('progress').notNull().default(0),
    completedAt: pgInt64('completed_at'),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [
    pgUniqueIndex('idx_wp9_quests_player_quest').on(t.playerId, t.questId),
    pgIndex('idx_wp9_quests_player').on(t.playerId),
  ],
);

const wp9ClaimsPg = pgTable(
  'wp9_claims',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    claimKind: pgText('claim_kind').notNull(),
    claimKey: pgText('claim_key').notNull(),
    claimedAt: pgInt64('claimed_at').notNull(),
    payloadJson: pgText('payload_json').notNull().default('{}'),
  },
  (t) => [
    pgUniqueIndex('idx_wp9_claims_unique').on(t.playerId, t.claimKind, t.claimKey),
    pgIndex('idx_wp9_claims_player').on(t.playerId, t.claimedAt),
  ],
);

export const wp9PgTables = {
  playerSouls: playerSoulsPg,
  playerSoulTransforms: playerSoulTransformsPg,
  playerHeroTalents: playerHeroTalentsPg,
  playerTraining: playerTrainingPg,
  playerMeditation: playerMeditationPg,
  playerReputation: playerReputationPg,
  playerReputationClaims: playerReputationClaimsPg,
  playerFaction: playerFactionPg,
  playerGeneralQuests: playerGeneralQuestsPg,
  wp9Claims: wp9ClaimsPg,
} as const;

export type Wp9SoulRow = typeof playerSoulsSqlite.$inferSelect;
export type Wp9SoulTransformRow = typeof playerSoulTransformsSqlite.$inferSelect;
export type Wp9HeroTalentRow = typeof playerHeroTalentsSqlite.$inferSelect;
export type Wp9TrainingRow = typeof playerTrainingSqlite.$inferSelect;
export type Wp9MeditationRow = typeof playerMeditationSqlite.$inferSelect;
export type Wp9ReputationRow = typeof playerReputationSqlite.$inferSelect;
export type Wp9ReputationClaimRow = typeof playerReputationClaimsSqlite.$inferSelect;
export type Wp9FactionRow = typeof playerFactionSqlite.$inferSelect;
export type Wp9GeneralQuestRow = typeof playerGeneralQuestsSqlite.$inferSelect;
export type Wp9ClaimRow = typeof wp9ClaimsSqlite.$inferSelect;

export function getWp9Tables(
  dialect: SchemaDialect = getActiveSchemaDialect(),
): typeof wp9SqliteTables {
  return (dialect === 'postgres' ? wp9PgTables : wp9SqliteTables) as unknown as typeof wp9SqliteTables;
}

/* -------------------------------------------------------------------------- */
/* 3. 双方言 DDL 兜底（与 drizzle 迁移保持同一结构）                           */
/* -------------------------------------------------------------------------- */

const SQLITE_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS player_souls (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    hero_id TEXT NOT NULL,
    blue INTEGER NOT NULL DEFAULT 0,
    purple INTEGER NOT NULL DEFAULT 0,
    orange INTEGER NOT NULL DEFAULT 0,
    red INTEGER NOT NULL DEFAULT 0,
    soul_level INTEGER NOT NULL DEFAULT 1,
    soul_exp INTEGER NOT NULL DEFAULT 0,
    skill_points INTEGER NOT NULL DEFAULT 0,
    gather_level INTEGER NOT NULL DEFAULT 1,
    gather_used_today INTEGER NOT NULL DEFAULT 0,
    gather_date TEXT,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_wp9_souls_player_hero ON player_souls(player_id, hero_id)`,
  `CREATE INDEX IF NOT EXISTS idx_wp9_souls_player ON player_souls(player_id)`,
  `CREATE TABLE IF NOT EXISTS player_soul_transforms (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    hero_id TEXT,
    source_color TEXT NOT NULL,
    target_color TEXT NOT NULL,
    source_amount INTEGER NOT NULL,
    target_amount INTEGER NOT NULL,
    reason TEXT NOT NULL,
    seed INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_wp9_soul_transforms_player_created ON player_soul_transforms(player_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_wp9_soul_transforms_player_hero ON player_soul_transforms(player_id, hero_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS player_hero_talents (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    hero_id TEXT NOT NULL,
    rank INTEGER NOT NULL DEFAULT 0,
    attempts_used INTEGER NOT NULL DEFAULT 0,
    attempts_date TEXT,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_wp9_talents_player_hero ON player_hero_talents(player_id, hero_id)`,
  `CREATE INDEX IF NOT EXISTS idx_wp9_talents_player ON player_hero_talents(player_id)`,
  `CREATE TABLE IF NOT EXISTS player_training (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    slot_index INTEGER NOT NULL,
    template_id INTEGER,
    level INTEGER NOT NULL DEFAULT 1,
    exp INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_wp9_training_player_slot ON player_training(player_id, slot_index)`,
  `CREATE INDEX IF NOT EXISTS idx_wp9_training_player ON player_training(player_id)`,
  `CREATE TABLE IF NOT EXISTS player_meditation (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    last_claim_at INTEGER NOT NULL,
    last_patrol_date TEXT,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS player_reputation (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    reputation INTEGER NOT NULL DEFAULT 0,
    last_salary_date TEXT,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS player_reputation_claims (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    claim_date TEXT NOT NULL,
    rank_id INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    claimed_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_wp9_rep_claims_player_date ON player_reputation_claims(player_id, claim_date)`,
  `CREATE INDEX IF NOT EXISTS idx_wp9_rep_claims_player ON player_reputation_claims(player_id, claimed_at)`,
  `CREATE TABLE IF NOT EXISTS player_faction (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    faction_side INTEGER,
    contribution INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS player_general_quests (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    quest_id INTEGER NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    completed_at INTEGER,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_wp9_quests_player_quest ON player_general_quests(player_id, quest_id)`,
  `CREATE INDEX IF NOT EXISTS idx_wp9_quests_player ON player_general_quests(player_id)`,
  `CREATE TABLE IF NOT EXISTS wp9_claims (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    claim_kind TEXT NOT NULL,
    claim_key TEXT NOT NULL,
    claimed_at INTEGER NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}'
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_wp9_claims_unique ON wp9_claims(player_id, claim_kind, claim_key)`,
  `CREATE INDEX IF NOT EXISTS idx_wp9_claims_player ON wp9_claims(player_id, claimed_at)`,
];

const PG_DDL: readonly string[] = SQLITE_DDL.map((statement) =>
  statement
    .replace(/\bINTEGER\b/g, 'BIGINT')
    .replace(/REFERENCES players\(id\)/g, 'REFERENCES players(id)'),
);

export async function ensureWp9Schema(handle: DatabaseHandle): Promise<void> {
  const statements = handle.dialect === 'postgres' ? PG_DDL : SQLITE_DDL;
  for (const statement of statements) {
    await handle.client.execute(statement);
  }
}

/* -------------------------------------------------------------------------- */
/* 4. Repository 工厂                                                          */
/* -------------------------------------------------------------------------- */

export function createWp9Repositories(exec: DbExecutor) {
  const tables = () => getWp9Tables();

  const souls = {
    async findByPlayerHero(playerId: string, heroId: string): Promise<Wp9SoulRow | null> {
      const { playerSouls } = tables();
      const rows = await exec
        .select()
        .from(playerSouls)
        .where(and(eq(playerSouls.playerId, playerId), eq(playerSouls.heroId, heroId)))
        .limit(1);
      return rows[0] ?? null;
    },
    async listByPlayer(playerId: string): Promise<Wp9SoulRow[]> {
      const { playerSouls } = tables();
      return exec
        .select()
        .from(playerSouls)
        .where(eq(playerSouls.playerId, playerId))
        .orderBy(asc(playerSouls.heroId));
    },
    async insert(row: typeof playerSoulsSqlite.$inferInsert): Promise<Wp9SoulRow> {
      const { playerSouls } = tables();
      await exec.insert(playerSouls).values(row);
      return {
        ...row,
        blue: row.blue ?? 0,
        purple: row.purple ?? 0,
        orange: row.orange ?? 0,
        red: row.red ?? 0,
        soulLevel: row.soulLevel ?? 1,
        soulExp: row.soulExp ?? 0,
        skillPoints: row.skillPoints ?? 0,
        gatherLevel: row.gatherLevel ?? 1,
        gatherUsedToday: row.gatherUsedToday ?? 0,
        gatherDate: row.gatherDate ?? null,
      };
    },
    async update(
      playerId: string,
      heroId: string,
      patch: Partial<
        Pick<
          Wp9SoulRow,
          | 'blue'
          | 'purple'
          | 'orange'
          | 'red'
          | 'soulLevel'
          | 'soulExp'
          | 'skillPoints'
          | 'gatherLevel'
          | 'gatherUsedToday'
          | 'gatherDate'
          | 'updatedAt'
        >
      >,
    ): Promise<void> {
      const { playerSouls } = tables();
      await exec
        .update(playerSouls)
        .set(patch)
        .where(and(eq(playerSouls.playerId, playerId), eq(playerSouls.heroId, heroId)));
    },
    async deleteByPlayerHero(playerId: string, heroId: string): Promise<void> {
      const { playerSouls } = tables();
      await exec
        .delete(playerSouls)
        .where(and(eq(playerSouls.playerId, playerId), eq(playerSouls.heroId, heroId)));
    },
  };

  const transforms = {
    async insert(row: typeof playerSoulTransformsSqlite.$inferInsert): Promise<void> {
      const { playerSoulTransforms } = tables();
      await exec.insert(playerSoulTransforms).values(row);
    },
    async listRecent(playerId: string, heroId?: string, limit = 20): Promise<Wp9SoulTransformRow[]> {
      const { playerSoulTransforms } = tables();
      const query = exec
        .select()
        .from(playerSoulTransforms)
        .where(
          heroId
            ? and(
                eq(playerSoulTransforms.playerId, playerId),
                eq(playerSoulTransforms.heroId, heroId),
              )
            : eq(playerSoulTransforms.playerId, playerId),
        )
        .orderBy(desc(playerSoulTransforms.createdAt), asc(playerSoulTransforms.id))
        .limit(limit);
      return query;
    },
  };

  const talents = {
    async findByPlayerHero(playerId: string, heroId: string): Promise<Wp9HeroTalentRow | null> {
      const { playerHeroTalents } = tables();
      const rows = await exec
        .select()
        .from(playerHeroTalents)
        .where(and(eq(playerHeroTalents.playerId, playerId), eq(playerHeroTalents.heroId, heroId)))
        .limit(1);
      return rows[0] ?? null;
    },
    async listByPlayer(playerId: string): Promise<Wp9HeroTalentRow[]> {
      const { playerHeroTalents } = tables();
      return exec
        .select()
        .from(playerHeroTalents)
        .where(eq(playerHeroTalents.playerId, playerId))
        .orderBy(asc(playerHeroTalents.heroId));
    },
    async insert(row: typeof playerHeroTalentsSqlite.$inferInsert): Promise<Wp9HeroTalentRow> {
      const { playerHeroTalents } = tables();
      await exec.insert(playerHeroTalents).values(row);
      return {
        ...row,
        rank: row.rank ?? 0,
        attemptsUsed: row.attemptsUsed ?? 0,
        attemptsDate: row.attemptsDate ?? null,
      };
    },
    async update(
      playerId: string,
      heroId: string,
      patch: Partial<Pick<Wp9HeroTalentRow, 'rank' | 'attemptsUsed' | 'attemptsDate' | 'updatedAt'>>,
    ): Promise<void> {
      const { playerHeroTalents } = tables();
      await exec
        .update(playerHeroTalents)
        .set(patch)
        .where(and(eq(playerHeroTalents.playerId, playerId), eq(playerHeroTalents.heroId, heroId)));
    },
  };

  const training = {
    async listByPlayer(playerId: string): Promise<Wp9TrainingRow[]> {
      const { playerTraining } = tables();
      return exec
        .select()
        .from(playerTraining)
        .where(eq(playerTraining.playerId, playerId))
        .orderBy(asc(playerTraining.slotIndex));
    },
    async findByPlayerSlot(playerId: string, slotIndex: number): Promise<Wp9TrainingRow | null> {
      const { playerTraining } = tables();
      const rows = await exec
        .select()
        .from(playerTraining)
        .where(
          and(eq(playerTraining.playerId, playerId), eq(playerTraining.slotIndex, slotIndex)),
        )
        .limit(1);
      return rows[0] ?? null;
    },
    async insert(row: typeof playerTrainingSqlite.$inferInsert): Promise<Wp9TrainingRow> {
      const { playerTraining } = tables();
      await exec.insert(playerTraining).values(row);
      return {
        ...row,
        templateId: row.templateId ?? null,
        level: row.level ?? 1,
        exp: row.exp ?? 0,
      };
    },
    async update(
      playerId: string,
      slotIndex: number,
      patch: Partial<Pick<Wp9TrainingRow, 'templateId' | 'level' | 'exp' | 'updatedAt'>>,
    ): Promise<void> {
      const { playerTraining } = tables();
      await exec
        .update(playerTraining)
        .set(patch)
        .where(
          and(eq(playerTraining.playerId, playerId), eq(playerTraining.slotIndex, slotIndex)),
        );
    },
  };

  const meditation = {
    async findByPlayer(playerId: string): Promise<Wp9MeditationRow | null> {
      const { playerMeditation } = tables();
      const rows = await exec
        .select()
        .from(playerMeditation)
        .where(eq(playerMeditation.playerId, playerId))
        .limit(1);
      return rows[0] ?? null;
    },
    async insert(row: typeof playerMeditationSqlite.$inferInsert): Promise<Wp9MeditationRow> {
      const { playerMeditation } = tables();
      await exec.insert(playerMeditation).values(row);
      return { ...row, lastPatrolDate: row.lastPatrolDate ?? null };
    },
    async update(
      playerId: string,
      patch: Partial<Pick<Wp9MeditationRow, 'lastClaimAt' | 'lastPatrolDate' | 'updatedAt'>>,
    ): Promise<void> {
      const { playerMeditation } = tables();
      await exec
        .update(playerMeditation)
        .set(patch)
        .where(eq(playerMeditation.playerId, playerId));
    },
  };

  const reputation = {
    async findByPlayer(playerId: string): Promise<Wp9ReputationRow | null> {
      const { playerReputation } = tables();
      const rows = await exec
        .select()
        .from(playerReputation)
        .where(eq(playerReputation.playerId, playerId))
        .limit(1);
      return rows[0] ?? null;
    },
    async listByPlayers(playerIds: readonly string[]): Promise<Wp9ReputationRow[]> {
      if (playerIds.length === 0) return [];
      const { playerReputation } = tables();
      return exec
        .select()
        .from(playerReputation)
        .where(inArray(playerReputation.playerId, [...new Set(playerIds)]));
    },
    async insert(row: typeof playerReputationSqlite.$inferInsert): Promise<Wp9ReputationRow> {
      const { playerReputation } = tables();
      await exec.insert(playerReputation).values(row);
      return { ...row, reputation: row.reputation ?? 0, lastSalaryDate: row.lastSalaryDate ?? null };
    },
    async insertIgnore(row: typeof playerReputationSqlite.$inferInsert): Promise<void> {
      const { playerReputation } = tables();
      await exec.insert(playerReputation).values(row).onConflictDoNothing();
    },
    async addAtomic(playerId: string, delta: number, now: number): Promise<number> {
      const { playerReputation } = tables();
      const safeDelta = Math.max(0, Math.floor(delta));
      if (safeDelta > 0) {
        await exec
          .update(playerReputation)
          .set({
            reputation: sql`${playerReputation.reputation} + ${safeDelta}`,
            updatedAt: now,
          })
          .where(eq(playerReputation.playerId, playerId));
      }
      const fresh = await exec
        .select({ reputation: playerReputation.reputation })
        .from(playerReputation)
        .where(eq(playerReputation.playerId, playerId))
        .limit(1);
      return fresh[0]?.reputation ?? 0;
    },
    async drainLegacySocialReputation(playerId: string, now: number): Promise<number> {
      const legacy = await exec
        .select({ reputation: p9Wp14bSocialProfiles.reputation })
        .from(p9Wp14bSocialProfiles)
        .where(
          and(
            eq(p9Wp14bSocialProfiles.playerId, playerId),
            gt(p9Wp14bSocialProfiles.reputation, 0),
          ),
        )
        .limit(1);
      const amount = legacy[0]?.reputation ?? 0;
      if (amount <= 0) return 0;
      const cleared = await exec
        .update(p9Wp14bSocialProfiles)
        .set({ reputation: 0, updatedAt: now })
        .where(
          and(
            eq(p9Wp14bSocialProfiles.playerId, playerId),
            eq(p9Wp14bSocialProfiles.reputation, amount),
          ),
        )
        .returning({ playerId: p9Wp14bSocialProfiles.playerId });
      return cleared.length > 0 ? amount : 0;
    },
    async update(
      playerId: string,
      patch: Partial<Pick<Wp9ReputationRow, 'reputation' | 'lastSalaryDate' | 'updatedAt'>>,
    ): Promise<void> {
      const { playerReputation } = tables();
      await exec
        .update(playerReputation)
        .set(patch)
        .where(eq(playerReputation.playerId, playerId));
    },
    async findClaim(playerId: string, claimDate: string): Promise<Wp9ReputationClaimRow | null> {
      const { playerReputationClaims } = tables();
      const rows = await exec
        .select()
        .from(playerReputationClaims)
        .where(
          and(
            eq(playerReputationClaims.playerId, playerId),
            eq(playerReputationClaims.claimDate, claimDate),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },
    async insertClaim(
      row: typeof playerReputationClaimsSqlite.$inferInsert,
    ): Promise<void> {
      const { playerReputationClaims } = tables();
      await exec.insert(playerReputationClaims).values(row);
    },
  };

  const faction = {
    async findByPlayer(playerId: string): Promise<Wp9FactionRow | null> {
      const { playerFaction } = tables();
      const rows = await exec
        .select()
        .from(playerFaction)
        .where(eq(playerFaction.playerId, playerId))
        .limit(1);
      return rows[0] ?? null;
    },
    async insert(row: typeof playerFactionSqlite.$inferInsert): Promise<Wp9FactionRow> {
      const { playerFaction } = tables();
      await exec.insert(playerFaction).values(row);
      return {
        ...row,
        factionSide: row.factionSide ?? null,
        contribution: row.contribution ?? 0,
      };
    },
    async update(
      playerId: string,
      patch: Partial<Pick<Wp9FactionRow, 'factionSide' | 'contribution' | 'updatedAt'>>,
    ): Promise<void> {
      const { playerFaction } = tables();
      await exec
        .update(playerFaction)
        .set(patch)
        .where(eq(playerFaction.playerId, playerId));
    },
  };

  const quests = {
    async listByPlayer(playerId: string): Promise<Wp9GeneralQuestRow[]> {
      const { playerGeneralQuests } = tables();
      return exec
        .select()
        .from(playerGeneralQuests)
        .where(eq(playerGeneralQuests.playerId, playerId))
        .orderBy(asc(playerGeneralQuests.questId));
    },
    async findByPlayerQuest(playerId: string, questId: number): Promise<Wp9GeneralQuestRow | null> {
      const { playerGeneralQuests } = tables();
      const rows = await exec
        .select()
        .from(playerGeneralQuests)
        .where(
          and(
            eq(playerGeneralQuests.playerId, playerId),
            eq(playerGeneralQuests.questId, questId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },
    async insert(
      row: typeof playerGeneralQuestsSqlite.$inferInsert,
    ): Promise<Wp9GeneralQuestRow> {
      const { playerGeneralQuests } = tables();
      await exec.insert(playerGeneralQuests).values(row);
      return {
        ...row,
        progress: row.progress ?? 0,
        completedAt: row.completedAt ?? null,
      };
    },
    async update(
      playerId: string,
      questId: number,
      patch: Partial<Pick<Wp9GeneralQuestRow, 'progress' | 'completedAt' | 'updatedAt'>>,
    ): Promise<void> {
      const { playerGeneralQuests } = tables();
      await exec
        .update(playerGeneralQuests)
        .set(patch)
        .where(
          and(
            eq(playerGeneralQuests.playerId, playerId),
            eq(playerGeneralQuests.questId, questId),
          ),
        );
    },
  };

  const claims = {
    async find(playerId: string, claimKind: string, claimKey: string): Promise<Wp9ClaimRow | null> {
      const { wp9Claims } = tables();
      const rows = await exec
        .select()
        .from(wp9Claims)
        .where(
          and(
            eq(wp9Claims.playerId, playerId),
            eq(wp9Claims.claimKind, claimKind),
            eq(wp9Claims.claimKey, claimKey),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },
    async insert(row: typeof wp9ClaimsSqlite.$inferInsert): Promise<void> {
      const { wp9Claims } = tables();
      await exec.insert(wp9Claims).values(row);
    },
  };

  return { souls, transforms, talents, training, meditation, reputation, faction, quests, claims };
}

export type Wp9Repositories = ReturnType<typeof createWp9Repositories>;
