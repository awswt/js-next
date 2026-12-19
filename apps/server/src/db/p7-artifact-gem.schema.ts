/**
 * Phase 7 WT-2 数据库 Schema 与仓库层（SQLite + PostgreSQL 双方言动态适配）。
 *
 * 架构红线：
 * - 同时提供完整的 SQLite（sqliteTable）与 PostgreSQL（pgTable）表定义；
 * - 严禁静态绑定单一方言：每次经由 `getP7Tables()` 按 `getActiveSchemaDialect()` 动态解析；
 * - 严禁修改既有 `schema.ts` / `schema.sqlite.ts` / `schema.pg.ts`，合并时由主仓库统一整合迁移。
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { bigint, pgTable, text as pgText, index as pgIndex, uniqueIndex as pgUniqueIndex } from 'drizzle-orm/pg-core';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { DatabaseHandle, DbExecutor } from './client.js';
import { getActiveSchemaDialect, type SchemaDialect } from './schema.js';
import { players as sqlitePlayers } from './schema.sqlite.js';
import { players as pgPlayers } from './schema.pg.js';

const pgInt64 = (name: string) => bigint(name, { mode: 'number' });

/* -------------------------------------------------------------------------- */
/* 1. SQLite 方言表定义                                                        */
/* -------------------------------------------------------------------------- */

const p7PlayerArtifactsSqlite = sqliteTable(
  'p7_player_artifacts',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    templateId: text('template_id').notNull(),
    level: integer('level').notNull().default(1),
    forgeTier: integer('forge_tier').notNull().default(0),
    equippedHeroId: text('equipped_hero_id'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('idx_p7_artifacts_player').on(t.playerId),
    index('idx_p7_artifacts_hero').on(t.playerId, t.equippedHeroId),
  ],
);

const p7PlayerGemsSqlite = sqliteTable(
  'p7_player_gems',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    templateId: text('template_id').notNull(),
    level: integer('level').notNull().default(1),
    equippedHeroId: text('equipped_hero_id'),
    socketIndex: integer('socket_index'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('idx_p7_gems_player').on(t.playerId),
    index('idx_p7_gems_hero').on(t.playerId, t.equippedHeroId),
  ],
);

const p7PlayerRunesSqlite = sqliteTable(
  'p7_player_runes',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    templateId: text('template_id').notNull(),
    runeType: integer('rune_type').notNull(),
    rank: integer('rank').notNull().default(1),
    equippedHeroId: text('equipped_hero_id'),
    slotIndex: integer('slot_index'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('idx_p7_runes_player').on(t.playerId),
    index('idx_p7_runes_hero').on(t.playerId, t.equippedHeroId),
  ],
);

const p7HeroGemSuitsSqlite = sqliteTable(
  'p7_hero_gem_suits',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => sqlitePlayers.id, { onDelete: 'cascade' }),
    heroId: text('hero_id').notNull(),
    activeSuitId: text('active_suit_id').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p7_hero_gem_suits_hero').on(t.playerId, t.heroId)],
);

export const p7SqliteTables = {
  p7PlayerArtifacts: p7PlayerArtifactsSqlite,
  p7PlayerGems: p7PlayerGemsSqlite,
  p7PlayerRunes: p7PlayerRunesSqlite,
  p7HeroGemSuits: p7HeroGemSuitsSqlite,
} as const;

/* -------------------------------------------------------------------------- */
/* 2. PostgreSQL 方言表定义（逐列与 SQLite 对齐）                              */
/* -------------------------------------------------------------------------- */

const p7PlayerArtifactsPg = pgTable(
  'p7_player_artifacts',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    templateId: pgText('template_id').notNull(),
    level: pgInt64('level').notNull().default(1),
    forgeTier: pgInt64('forge_tier').notNull().default(0),
    equippedHeroId: pgText('equipped_hero_id'),
    createdAt: pgInt64('created_at').notNull(),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [
    pgIndex('idx_p7_artifacts_player').on(t.playerId),
    pgIndex('idx_p7_artifacts_hero').on(t.playerId, t.equippedHeroId),
  ],
);

const p7PlayerGemsPg = pgTable(
  'p7_player_gems',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    templateId: pgText('template_id').notNull(),
    level: pgInt64('level').notNull().default(1),
    equippedHeroId: pgText('equipped_hero_id'),
    socketIndex: pgInt64('socket_index'),
    createdAt: pgInt64('created_at').notNull(),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [
    pgIndex('idx_p7_gems_player').on(t.playerId),
    pgIndex('idx_p7_gems_hero').on(t.playerId, t.equippedHeroId),
  ],
);

const p7PlayerRunesPg = pgTable(
  'p7_player_runes',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    templateId: pgText('template_id').notNull(),
    runeType: pgInt64('rune_type').notNull(),
    rank: pgInt64('rank').notNull().default(1),
    equippedHeroId: pgText('equipped_hero_id'),
    slotIndex: pgInt64('slot_index'),
    createdAt: pgInt64('created_at').notNull(),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [
    pgIndex('idx_p7_runes_player').on(t.playerId),
    pgIndex('idx_p7_runes_hero').on(t.playerId, t.equippedHeroId),
  ],
);

const p7HeroGemSuitsPg = pgTable(
  'p7_hero_gem_suits',
  {
    id: pgText('id').primaryKey(),
    playerId: pgText('player_id')
      .notNull()
      .references(() => pgPlayers.id, { onDelete: 'cascade' }),
    heroId: pgText('hero_id').notNull(),
    activeSuitId: pgText('active_suit_id').notNull(),
    updatedAt: pgInt64('updated_at').notNull(),
  },
  (t) => [pgUniqueIndex('idx_p7_hero_gem_suits_hero').on(t.playerId, t.heroId)],
);

export const p7PgTables = {
  p7PlayerArtifacts: p7PlayerArtifactsPg,
  p7PlayerGems: p7PlayerGemsPg,
  p7PlayerRunes: p7PlayerRunesPg,
  p7HeroGemSuits: p7HeroGemSuitsPg,
} as const;

export type P7ArtifactRow = typeof p7PlayerArtifactsSqlite.$inferSelect;
export type P7ArtifactInsert = typeof p7PlayerArtifactsSqlite.$inferInsert;
export type P7GemRow = typeof p7PlayerGemsSqlite.$inferSelect;
export type P7GemInsert = typeof p7PlayerGemsSqlite.$inferInsert;
export type P7RuneRow = typeof p7PlayerRunesSqlite.$inferSelect;
export type P7RuneInsert = typeof p7PlayerRunesSqlite.$inferInsert;
export type P7HeroGemSuitRow = typeof p7HeroGemSuitsSqlite.$inferSelect;

/**
 * 动态方言解析器：绝不静态绑定单一数据库方言。
 * 运行期依据当前活动方言返回真实 Drizzle 表对象；静态类型维持 SQLite 表签名以兼容 DbExecutor。
 */
export function getP7Tables(dialect: SchemaDialect = getActiveSchemaDialect()): typeof p7SqliteTables {
  return (dialect === 'postgres' ? p7PgTables : p7SqliteTables) as unknown as typeof p7SqliteTables;
}

/* -------------------------------------------------------------------------- */
/* 3. 独立建表 DDL 引导（免改动 drizzle/ 迁移的零冲突安全初始化）               */
/* -------------------------------------------------------------------------- */

const SQLITE_DDL_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS p7_player_artifacts (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id TEXT NOT NULL,
    level INTEGER NOT NULL DEFAULT 1,
    forge_tier INTEGER NOT NULL DEFAULT 0,
    equipped_hero_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p7_artifacts_player ON p7_player_artifacts(player_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_artifacts_hero ON p7_player_artifacts(player_id, equipped_hero_id)`,
  `CREATE TABLE IF NOT EXISTS p7_player_gems (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id TEXT NOT NULL,
    level INTEGER NOT NULL DEFAULT 1,
    equipped_hero_id TEXT,
    socket_index INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p7_gems_player ON p7_player_gems(player_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_gems_hero ON p7_player_gems(player_id, equipped_hero_id)`,
  `CREATE TABLE IF NOT EXISTS p7_player_runes (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id TEXT NOT NULL,
    rune_type INTEGER NOT NULL,
    rank INTEGER NOT NULL DEFAULT 1,
    equipped_hero_id TEXT,
    slot_index INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p7_runes_player ON p7_player_runes(player_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_runes_hero ON p7_player_runes(player_id, equipped_hero_id)`,
  `CREATE TABLE IF NOT EXISTS p7_hero_gem_suits (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    hero_id TEXT NOT NULL,
    active_suit_id TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p7_hero_gem_suits_hero ON p7_hero_gem_suits(player_id, hero_id)`,
];

const PG_DDL_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS p7_player_artifacts (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id TEXT NOT NULL,
    level BIGINT NOT NULL DEFAULT 1,
    forge_tier BIGINT NOT NULL DEFAULT 0,
    equipped_hero_id TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p7_artifacts_player ON p7_player_artifacts(player_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_artifacts_hero ON p7_player_artifacts(player_id, equipped_hero_id)`,
  `CREATE TABLE IF NOT EXISTS p7_player_gems (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id TEXT NOT NULL,
    level BIGINT NOT NULL DEFAULT 1,
    equipped_hero_id TEXT,
    socket_index BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p7_gems_player ON p7_player_gems(player_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_gems_hero ON p7_player_gems(player_id, equipped_hero_id)`,
  `CREATE TABLE IF NOT EXISTS p7_player_runes (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template_id TEXT NOT NULL,
    rune_type BIGINT NOT NULL,
    rank BIGINT NOT NULL DEFAULT 1,
    equipped_hero_id TEXT,
    slot_index BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_p7_runes_player ON p7_player_runes(player_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p7_runes_hero ON p7_player_runes(player_id, equipped_hero_id)`,
  `CREATE TABLE IF NOT EXISTS p7_hero_gem_suits (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    hero_id TEXT NOT NULL,
    active_suit_id TEXT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p7_hero_gem_suits_hero ON p7_hero_gem_suits(player_id, hero_id)`,
];

export async function ensureP7Schema(handle: DatabaseHandle): Promise<void> {
  const statements = handle.dialect === 'postgres' ? PG_DDL_STATEMENTS : SQLITE_DDL_STATEMENTS;
  for (const sqlText of statements) {
    await handle.client.execute(sqlText);
  }
}

/* -------------------------------------------------------------------------- */
/* 4. P7 Repository 工厂（动态取表，支持任意方言事务）                         */
/* -------------------------------------------------------------------------- */

export function createP7Repositories(exec: DbExecutor) {
  const tables = () => getP7Tables();

  const artifactsRepo = {
    listByPlayer: (playerId: string): Promise<P7ArtifactRow[]> => {
      const { p7PlayerArtifacts } = tables();
      return exec
        .select()
        .from(p7PlayerArtifacts)
        .where(eq(p7PlayerArtifacts.playerId, playerId))
        .orderBy(asc(p7PlayerArtifacts.createdAt), asc(p7PlayerArtifacts.id));
    },
    findById: async (playerId: string, id: string): Promise<P7ArtifactRow | null> => {
      const { p7PlayerArtifacts } = tables();
      const rows = await exec
        .select()
        .from(p7PlayerArtifacts)
        .where(and(eq(p7PlayerArtifacts.playerId, playerId), eq(p7PlayerArtifacts.id, id)))
        .limit(1);
      return rows[0] ?? null;
    },
    insert: async (row: P7ArtifactInsert): Promise<P7ArtifactRow> => {
      const { p7PlayerArtifacts } = tables();
      await exec.insert(p7PlayerArtifacts).values(row);
      return {
        ...row,
        level: row.level ?? 1,
        forgeTier: row.forgeTier ?? 0,
        equippedHeroId: row.equippedHeroId ?? null,
      };
    },
    update: async (
      playerId: string,
      id: string,
      patch: Partial<Pick<P7ArtifactRow, 'level' | 'forgeTier' | 'equippedHeroId' | 'updatedAt'>>,
    ): Promise<void> => {
      const { p7PlayerArtifacts } = tables();
      await exec
        .update(p7PlayerArtifacts)
        .set(patch)
        .where(and(eq(p7PlayerArtifacts.playerId, playerId), eq(p7PlayerArtifacts.id, id)));
    },
    clearHero: async (playerId: string, heroId: string, now: number): Promise<void> => {
      const { p7PlayerArtifacts } = tables();
      await exec
        .update(p7PlayerArtifacts)
        .set({ equippedHeroId: null, updatedAt: now })
        .where(and(eq(p7PlayerArtifacts.playerId, playerId), eq(p7PlayerArtifacts.equippedHeroId, heroId)));
    },
  };

  const gemsRepo = {
    listByPlayer: (playerId: string): Promise<P7GemRow[]> => {
      const { p7PlayerGems } = tables();
      return exec
        .select()
        .from(p7PlayerGems)
        .where(eq(p7PlayerGems.playerId, playerId))
        .orderBy(asc(p7PlayerGems.createdAt), asc(p7PlayerGems.id));
    },
    listByHero: (playerId: string, heroId: string): Promise<P7GemRow[]> => {
      const { p7PlayerGems } = tables();
      return exec
        .select()
        .from(p7PlayerGems)
        .where(and(eq(p7PlayerGems.playerId, playerId), eq(p7PlayerGems.equippedHeroId, heroId)));
    },
    findById: async (playerId: string, id: string): Promise<P7GemRow | null> => {
      const { p7PlayerGems } = tables();
      const rows = await exec
        .select()
        .from(p7PlayerGems)
        .where(and(eq(p7PlayerGems.playerId, playerId), eq(p7PlayerGems.id, id)))
        .limit(1);
      return rows[0] ?? null;
    },
    insert: async (row: P7GemInsert): Promise<P7GemRow> => {
      const { p7PlayerGems } = tables();
      await exec.insert(p7PlayerGems).values(row);
      return {
        ...row,
        level: row.level ?? 1,
        equippedHeroId: row.equippedHeroId ?? null,
        socketIndex: row.socketIndex ?? null,
      };
    },
    update: async (
      playerId: string,
      id: string,
      patch: Partial<Pick<P7GemRow, 'templateId' | 'level' | 'equippedHeroId' | 'socketIndex' | 'updatedAt'>>,
    ): Promise<void> => {
      const { p7PlayerGems } = tables();
      await exec
        .update(p7PlayerGems)
        .set(patch)
        .where(and(eq(p7PlayerGems.playerId, playerId), eq(p7PlayerGems.id, id)));
    },
    clearSocket: async (playerId: string, heroId: string, socketIndex: number, now: number): Promise<void> => {
      const { p7PlayerGems } = tables();
      await exec
        .update(p7PlayerGems)
        .set({ equippedHeroId: null, socketIndex: null, updatedAt: now })
        .where(
          and(
            eq(p7PlayerGems.playerId, playerId),
            eq(p7PlayerGems.equippedHeroId, heroId),
            eq(p7PlayerGems.socketIndex, socketIndex),
          ),
        );
    },
    removeMany: async (playerId: string, ids: readonly string[]): Promise<void> => {
      if (ids.length === 0) return;
      const { p7PlayerGems } = tables();
      await exec
        .delete(p7PlayerGems)
        .where(and(eq(p7PlayerGems.playerId, playerId), inArray(p7PlayerGems.id, [...ids])));
    },
  };

  const runesRepo = {
    listByPlayer: (playerId: string): Promise<P7RuneRow[]> => {
      const { p7PlayerRunes } = tables();
      return exec
        .select()
        .from(p7PlayerRunes)
        .where(eq(p7PlayerRunes.playerId, playerId))
        .orderBy(asc(p7PlayerRunes.createdAt), asc(p7PlayerRunes.id));
    },
    findById: async (playerId: string, id: string): Promise<P7RuneRow | null> => {
      const { p7PlayerRunes } = tables();
      const rows = await exec
        .select()
        .from(p7PlayerRunes)
        .where(and(eq(p7PlayerRunes.playerId, playerId), eq(p7PlayerRunes.id, id)))
        .limit(1);
      return rows[0] ?? null;
    },
    insert: async (row: P7RuneInsert): Promise<P7RuneRow> => {
      const { p7PlayerRunes } = tables();
      await exec.insert(p7PlayerRunes).values(row);
      return {
        ...row,
        rank: row.rank ?? 1,
        equippedHeroId: row.equippedHeroId ?? null,
        slotIndex: row.slotIndex ?? null,
      };
    },
    update: async (
      playerId: string,
      id: string,
      patch: Partial<Pick<P7RuneRow, 'templateId' | 'rank' | 'equippedHeroId' | 'slotIndex' | 'updatedAt'>>,
    ): Promise<void> => {
      const { p7PlayerRunes } = tables();
      await exec
        .update(p7PlayerRunes)
        .set(patch)
        .where(and(eq(p7PlayerRunes.playerId, playerId), eq(p7PlayerRunes.id, id)));
    },
    clearSlot: async (playerId: string, heroId: string, slotIndex: number, now: number): Promise<void> => {
      const { p7PlayerRunes } = tables();
      await exec
        .update(p7PlayerRunes)
        .set({ equippedHeroId: null, slotIndex: null, updatedAt: now })
        .where(
          and(
            eq(p7PlayerRunes.playerId, playerId),
            eq(p7PlayerRunes.equippedHeroId, heroId),
            eq(p7PlayerRunes.slotIndex, slotIndex),
          ),
        );
    },
    removeMany: async (playerId: string, ids: readonly string[]): Promise<void> => {
      if (ids.length === 0) return;
      const { p7PlayerRunes } = tables();
      await exec
        .delete(p7PlayerRunes)
        .where(and(eq(p7PlayerRunes.playerId, playerId), inArray(p7PlayerRunes.id, [...ids])));
    },
  };

  const gemSuitsRepo = {
    listByPlayer: (playerId: string): Promise<P7HeroGemSuitRow[]> => {
      const { p7HeroGemSuits } = tables();
      return exec
        .select()
        .from(p7HeroGemSuits)
        .where(eq(p7HeroGemSuits.playerId, playerId))
        .orderBy(asc(p7HeroGemSuits.heroId));
    },
    findByHero: async (playerId: string, heroId: string): Promise<P7HeroGemSuitRow | null> => {
      const { p7HeroGemSuits } = tables();
      const rows = await exec
        .select()
        .from(p7HeroGemSuits)
        .where(and(eq(p7HeroGemSuits.playerId, playerId), eq(p7HeroGemSuits.heroId, heroId)))
        .limit(1);
      return rows[0] ?? null;
    },
    upsert: async (playerId: string, heroId: string, activeSuitId: string, now: number): Promise<void> => {
      const { p7HeroGemSuits } = tables();
      const existing = await gemSuitsRepo.findByHero(playerId, heroId);
      if (existing) {
        await exec
          .update(p7HeroGemSuits)
          .set({ activeSuitId, updatedAt: now })
          .where(eq(p7HeroGemSuits.id, existing.id));
        return;
      }
      await exec.insert(p7HeroGemSuits).values({
        id: `${playerId}:${heroId}`,
        playerId,
        heroId,
        activeSuitId,
        updatedAt: now,
      });
    },
    clearByHero: async (playerId: string, heroId: string): Promise<void> => {
      const { p7HeroGemSuits } = tables();
      await exec
        .delete(p7HeroGemSuits)
        .where(and(eq(p7HeroGemSuits.playerId, playerId), eq(p7HeroGemSuits.heroId, heroId)));
    },
  };

  return {
    artifacts: artifactsRepo,
    gems: gemsRepo,
    runes: runesRepo,
    gemSuits: gemSuitsRepo,
  };
}

export type P7Repositories = ReturnType<typeof createP7Repositories>;
