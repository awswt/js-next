/**
 * Wave R3-B：31 地宫（皇陵探宝）+ 32 洞天福地 权威服务。
 *
 * 红线：
 * - 基础元数据/解锁门槛/每日次数来自原版导出 data/tables/seed/p7-dongtian-grave.json；
 * - 玩法数值（每冢敌人/奖励/掉落/宝箱、每洞天派遣时长与产出、研究流派费用与加成）来自
 *   data/tables/seed/p7-grave-play.json（按 id 与导出 seed 合并校验）；
 * - 地宫战斗复用 @js/shared 的确定性九宫格引擎 simulateBattle 与玩家真实阵容（loadPlayerBattleContext）；
 * - 奖励全部走 R1 发奖服务 applyRewards（实例类奖励 instance:<kind> 由该服务落库 wp10 实例）；
 * - 每日次数、进度、派遣、研究均在事务内由权威服务端持久化。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  createSeededRng,
  simulateBattle,
  type BattleReport,
  type PlayerStateResponse,
  type Reward,
} from '@js/shared';
import { DEFAULT_TABLES_DIR, SERVER_ROOT, TableLoadError, type LoadedTables } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import { getP7DongtianGraveTables } from '../db/p7-dongtian-grave.schema.js';
import type { Repositories } from '../db/repositories.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { AppError, appError } from '../lib/errors.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { settlePlayerState, utcDateString } from './player-state.js';
import { recordActivityQuestEvent, recordQuestEvent } from './quests.js';
import { applyRewards, mergeRewards } from './rewards.js';

/* -------------------------------------------------------------------------- */
/* 0. 配置表 Zod 校验（与 packages/shared/src/schemas/p7-dongtian-grave.schema.ts 同构） */
/* -------------------------------------------------------------------------- */

const PositiveInt = z.number().int().positive();
const NonNegInt = z.number().int().min(0);

const RewardLikeSchema = z
  .object({
    type: z.enum([
      'GOLD',
      'SPIRIT',
      'COPPER',
      'STAMINA',
      'FRIENDSHIP',
      'PLAYER_EXP',
      'HERO_EXP',
      'ITEM',
      'CURRENCY',
      'VIP_GROWTH',
    ]),
    amount: z.number().int().min(1),
    itemId: z.string().min(1).optional(),
    currencyId: z.string().min(1).optional(),
    currencyLabel: z.string().min(1).optional(),
  })
  .passthrough();

const RulesSchema = z.object({
  dongtianExploreDailyLimit: PositiveInt,
  dongtianExplore: z.object({
    copperBase: NonNegInt,
    copperPerTier: NonNegInt,
    spiritBase: NonNegInt,
    spiritPerTier: z.number().min(0),
    tierCapLevelOffset: NonNegInt,
    tierCapMin: NonNegInt,
  }),
  graveDailyLimit: PositiveInt,
  graveChestMaxPending: PositiveInt,
  dispatchMaxHeroes: PositiveInt,
  dispatchMaxActivePerPlayer: PositiveInt,
  /** 原版 enemyProjection 的精简：洞天守卫战使用的基准守卫（等级按玩家等级换算）。 */
  eventGuard: z.object({ heroId: z.string().min(1), star: PositiveInt }).optional(),
});

const ResearchSchoolSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  maxLevel: PositiveInt,
  bonusPerLevelPct: z.number().positive(),
  costs: z.array(z.object({ copper: NonNegInt, spirit: NonNegInt })).min(1),
});

const DongtianConfigSchema = z.object({
  id: z.string().min(1),
  origId: NonNegInt,
  name: z.string().min(1),
  difficulty: z.string().optional(),
  visibleLevel: NonNegInt.optional(),
  unlockLevel: NonNegInt,
  campaignId: NonNegInt.optional(),
  dimension: NonNegInt.optional(),
  drops: z.array(z.union([z.string(), z.number()])).default([]),
  dispatchDurationSec: PositiveInt,
  dispatchRewards: z.array(RewardLikeSchema).default([]),
});

const GraveEnemySchema = z.object({
  heroId: z.string().min(1),
  level: PositiveInt,
  slot: z.number().int().min(0).max(8),
  star: PositiveInt.default(1),
});

const GraveDropSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ITEM'),
    itemId: z.string().min(1),
    minAmount: PositiveInt,
    maxAmount: PositiveInt,
    chance: z.number().min(0).max(1),
  }),
  z.object({
    kind: z.literal('CURRENCY'),
    currencyId: z.string().min(1),
    currencyLabel: z.string().optional(),
    minAmount: PositiveInt,
    maxAmount: PositiveInt,
    chance: z.number().min(0).max(1),
  }),
]);

const GraveConfigSchema = z.object({
  id: z.string().min(1),
  origId: NonNegInt,
  name: z.string().min(1),
  campaignId: NonNegInt.optional(),
  nextId: z.string().nullable().optional(),
  minLevel: PositiveInt,
  maxLevel: PositiveInt.optional(),
  unlockLevel: NonNegInt.optional(),
  soldierBase: NonNegInt.optional(),
  icon: z.string().optional(),
  recommendedPower: NonNegInt.optional(),
  staminaCost: NonNegInt.default(0),
  troopCount: PositiveInt.optional(),
  bossTroopId: PositiveInt.optional(),
  enemies: z.array(GraveEnemySchema).min(1),
  firstClearRewards: z.array(RewardLikeSchema).default([]),
  clearRewards: z.array(RewardLikeSchema).default([]),
  dropTable: z.array(GraveDropSchema).default([]),
  chestRewards: z.array(RewardLikeSchema).default([]),
});

const DongtianGraveConfigSchema = z.object({
  version: PositiveInt.optional(),
  rules: RulesSchema,
  research: z.object({ schools: z.array(ResearchSchoolSchema).min(1) }),
  dongtians: z.array(DongtianConfigSchema).min(14),
  graves: z.array(GraveConfigSchema).min(23),
});

export type DongtianGraveConfig = z.infer<typeof DongtianGraveConfigSchema>;
type DongtianConfig = z.infer<typeof DongtianConfigSchema>;
type GraveConfig = z.infer<typeof GraveConfigSchema>;
type ResearchSchoolConfig = z.infer<typeof ResearchSchoolSchema>;

/* -------------------------------------------------------------------------- */
/* 0.1 原版导出 seed（p7-dongtian-grave.json，新结构）与玩法扩展表                  */
/*     p7-grave-play.json（按 id 提供敌人/奖励/掉落/派遣时长与产出等玩法数值）        */
/* -------------------------------------------------------------------------- */

const PLAY_CONFIG_FILE = 'p7-grave-play.json';

const SeedDongtianSchema = z
  .object({
    id: z.string().min(1),
    origId: z.number().int().min(0),
    name: z.string().min(1),
    difficulty: z.string().optional(),
    visibleLevel: z.number().int().min(0).optional(),
    unlockLevel: z.number().int().min(0),
    campaignId: z.number().int().min(0).optional(),
    dimension: z.number().int().min(0).optional(),
    drops: z.array(z.union([z.string(), z.number()])).default([]),
    categories: z.array(z.unknown()).optional(),
  })
  .passthrough();

const SeedGraveSchema = z
  .object({
    id: z.string().min(1),
    origId: z.number().int().min(0),
    name: z.string().min(1),
    campaignId: z.number().int().min(0).optional(),
    nextId: z.string().nullable().optional(),
    minLevel: z.number().int().positive(),
    maxLevel: z.number().int().positive().optional(),
    soldierBase: z.number().int().min(0).optional(),
    icon: z.string().optional(),
    dropKey: z.string().optional(),
    rareDropKey: z.string().optional(),
    troopCount: z.number().int().positive().optional(),
    bossTroopId: z.number().int().optional(),
  })
  .passthrough();

const SeedConfigSchema = z
  .object({
    version: z.number().optional(),
    rules: z
      .object({
        graveBaseDailyTimes: PositiveInt,
        graveChestsPerRound: PositiveInt,
        gravePocketMax: PositiveInt,
        graveEventOrigIds: z.array(z.number().int()).default([]),
        graveEventOpen: z.boolean().default(false),
        maxRounds: PositiveInt,
        dongtianLossCooldownSec: NonNegInt,
        enemyProjection: z.record(z.string(), z.unknown()).optional(),
        research: z
          .object({
            maxCount: PositiveInt,
            durationSecByCount: z.array(PositiveInt).min(1),
          })
          .passthrough(),
        disenchantRewards: z.record(z.string(), z.unknown()).optional(),
      })
      .passthrough(),
    researchStyles: z
      .array(
        z
          .object({
            id: z.number().int(),
            name: z.string().min(1),
            strengthMod: z.number(),
            leadershipMod: z.number(),
            powerMod: z.number(),
          })
          .passthrough(),
      )
      .optional(),
    treasureRewards: z.record(z.string(), z.unknown()).optional(),
    dongtians: z.array(SeedDongtianSchema).min(14),
    graves: z.array(SeedGraveSchema).min(23),
  })
  .passthrough();

const PlayDongtianSchema = z.object({
  dispatchDurationSec: PositiveInt,
  dispatchRewards: z.array(RewardLikeSchema).default([]),
});

const PlayGraveSchema = z.object({
  recommendedPower: NonNegInt.optional(),
  enemies: z.array(GraveEnemySchema).min(1),
  firstClearRewards: z.array(RewardLikeSchema).default([]),
  clearRewards: z.array(RewardLikeSchema).default([]),
  dropTable: z.array(GraveDropSchema).default([]),
  chestRewards: z.array(RewardLikeSchema).default([]),
});

const PlayOverlaySchema = z.object({
  version: z.number().optional(),
  rules: RulesSchema,
  research: z.object({ schools: z.array(ResearchSchoolSchema).min(1) }),
  dongtians: z.record(z.string(), PlayDongtianSchema),
  graves: z.record(z.string(), PlayGraveSchema),
});

/* -------------------------------------------------------------------------- */
/* 1. 配置加载与校验                                                            */
/* -------------------------------------------------------------------------- */

const DG_CONFIG_FILE = 'p7-dongtian-grave.json';
const configCache = new Map<string, Promise<DongtianGraveConfig>>();

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
  }
  return value;
}

function validateConfigRefs(config: DongtianGraveConfig, tables: LoadedTables): void {
  const checkRewards = (rewards: readonly { type: string; itemId?: string }[], ctxLabel: string) => {
    for (const r of rewards) {
      if (r.type === 'ITEM' && (!r.itemId || !tables.itemsById.has(r.itemId))) {
        throw new TableLoadError(`${ctxLabel} 引用了不存在的道具: ${r.itemId ?? '<missing>'}`);
      }
    }
  };
  for (const grave of config.graves) {
    for (const enemy of grave.enemies) {
      if (!tables.heroesById.has(enemy.heroId)) {
        throw new TableLoadError(`p7-dongtian-grave.json: 皇陵 ${grave.id} 引用了不存在的武将 ${enemy.heroId}`);
      }
    }
    checkRewards(grave.firstClearRewards, `皇陵 ${grave.id} 首通奖励`);
    checkRewards(grave.clearRewards, `皇陵 ${grave.id} 通关奖励`);
    checkRewards(grave.chestRewards, `皇陵 ${grave.id} 宝箱奖励`);
    for (const drop of grave.dropTable) {
      if (drop.kind === 'ITEM' && !tables.itemsById.has(drop.itemId)) {
        throw new TableLoadError(`p7-dongtian-grave.json: 皇陵 ${grave.id} 掉落表引用了不存在的道具 ${drop.itemId}`);
      }
    }
  }
  for (const dt of config.dongtians) {
    checkRewards(dt.dispatchRewards, `洞天 ${dt.id} 派遣奖励`);
  }
}

async function readSeedFile(tablesDir: string, filename: string, label: string): Promise<unknown> {
  const primaryPath = path.join(tablesDir, filename);
  const fallbackPath = path.resolve(SERVER_ROOT, DEFAULT_TABLES_DIR, filename);
  let raw: string;
  try {
    raw = await readFile(primaryPath, 'utf8');
  } catch {
    try {
      raw = await readFile(fallbackPath, 'utf8');
    } catch (error) {
      throw new TableLoadError(`无法读取配置表 ${label}`, { cause: error });
    }
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch (error) {
    throw new TableLoadError(`配置表 ${label} JSON 解析失败`, { cause: error });
  }
}

function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 8)
    .map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`)
    .join('; ');
}

async function readAndParseConfig(tables: LoadedTables): Promise<DongtianGraveConfig> {
  const seedJson = await readSeedFile(tables.dir, DG_CONFIG_FILE, DG_CONFIG_FILE);
  const parsedSeed = SeedConfigSchema.safeParse(seedJson);
  if (!parsedSeed.success) {
    throw new TableLoadError(
      `配置表 ${DG_CONFIG_FILE} 校验失败: ${formatZodIssues(parsedSeed.error)}`,
    );
  }
  const seed = parsedSeed.data;

  const playJson = await readSeedFile(tables.dir, PLAY_CONFIG_FILE, PLAY_CONFIG_FILE);
  const parsedPlay = PlayOverlaySchema.safeParse(playJson);
  if (!parsedPlay.success) {
    throw new TableLoadError(
      `配置表 ${PLAY_CONFIG_FILE} 校验失败: ${formatZodIssues(parsedPlay.error)}`,
    );
  }
  const play = parsedPlay.data;

  // 基础元数据/解锁/每日次数来自原版导出 seed；玩法扩展（敌人/奖励/掉落/派遣/研究）来自玩法表。
  const dongtians = seed.dongtians.map((dt) => {
    const ext = play.dongtians[dt.id];
    if (!ext) {
      throw new TableLoadError(`${PLAY_CONFIG_FILE}: 缺少洞天 ${dt.id} 的派遣配置`);
    }
    return {
      ...dt,
      dispatchDurationSec: ext.dispatchDurationSec,
      dispatchRewards: ext.dispatchRewards,
    };
  });
  const graves = seed.graves.map((grave) => {
    const ext = play.graves[grave.id];
    if (!ext) {
      throw new TableLoadError(`${PLAY_CONFIG_FILE}: 缺少皇陵 ${grave.id} 的地宫配置`);
    }
    return {
      id: grave.id,
      origId: grave.origId,
      name: grave.name,
      campaignId: grave.campaignId,
      nextId: grave.nextId ?? null,
      minLevel: grave.minLevel,
      maxLevel: grave.maxLevel,
      soldierBase: grave.soldierBase,
      icon: grave.icon,
      recommendedPower: ext.recommendedPower ?? 0,
      staminaCost: 0,
      troopCount: grave.troopCount,
      bossTroopId: grave.bossTroopId,
      enemies: ext.enemies,
      firstClearRewards: ext.firstClearRewards,
      clearRewards: ext.clearRewards,
      dropTable: ext.dropTable,
      chestRewards: ext.chestRewards,
    };
  });

  const merged = {
    version: seed.version,
    rules: {
      ...play.rules,
      // 原版 seed 的每日地宫挑战次数为权威值。
      graveDailyLimit: seed.rules.graveBaseDailyTimes,
      ...(seed.rules.enemyProjection
        ? {
            eventGuard: {
              heroId:
                typeof seed.rules.enemyProjection.baseHeroId === 'string'
                  ? seed.rules.enemyProjection.baseHeroId
                  : 'hero_gen_262',
              star:
                typeof seed.rules.enemyProjection.baseStar === 'number' && seed.rules.enemyProjection.baseStar >= 1
                  ? Math.floor(seed.rules.enemyProjection.baseStar)
                  : 1,
            },
          }
        : {}),
    },
    research: play.research,
    dongtians,
    graves,
  };
  const parsed = DongtianGraveConfigSchema.safeParse(merged);
  if (!parsed.success) {
    throw new TableLoadError(
      `配置表 ${DG_CONFIG_FILE}+${PLAY_CONFIG_FILE} 合并校验失败: ${formatZodIssues(parsed.error)}`,
    );
  }
  validateConfigRefs(parsed.data, tables);
  return deepFreeze(parsed.data);
}

/** 加载并缓存洞天/皇陵配置（随 LoadedTables.dir 隔离缓存）。 */
export async function loadP7DongtianGraveConfig(tables: LoadedTables): Promise<DongtianGraveConfig> {
  const key = tables.dir;
  let pending = configCache.get(key);
  if (!pending) {
    pending = readAndParseConfig(tables).catch((err) => {
      configCache.delete(key);
      throw err;
    });
    configCache.set(key, pending);
  }
  return pending;
}

/* -------------------------------------------------------------------------- */
/* 2. 数据访问                                                                  */
/* -------------------------------------------------------------------------- */

export function parseNumberMap(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = Math.floor(v);
    }
    return out;
  } catch {
    return {};
  }
}

function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === 'string' && v.length > 0);
  } catch {
    return [];
  }
}

function createDGRepos(exec: DbExecutor) {
  const t = getP7DongtianGraveTables();
  return {
    graveProgress: {
      findByPlayer: async (playerId: string) => {
        const rows = await exec.select().from(t.graveProgress).where(eq(t.graveProgress.playerId, playerId)).limit(1);
        return rows[0] ?? null;
      },
      upsert: async (row: typeof t.graveProgress.$inferInsert) => {
        const existing = await exec
          .select({ playerId: t.graveProgress.playerId })
          .from(t.graveProgress)
          .where(eq(t.graveProgress.playerId, row.playerId))
          .limit(1);
        if (existing.length > 0) {
          const { playerId: _id, ...patch } = row;
          await exec.update(t.graveProgress).set(patch).where(eq(t.graveProgress.playerId, row.playerId));
        } else {
          await exec.insert(t.graveProgress).values(row);
        }
      },
    },
    graveClears: {
      listByPlayer: async (playerId: string) =>
        exec.select().from(t.graveClears).where(eq(t.graveClears.playerId, playerId)),
      findByPlayerGrave: async (playerId: string, graveId: string) => {
        const rows = await exec
          .select()
          .from(t.graveClears)
          .where(and(eq(t.graveClears.playerId, playerId), eq(t.graveClears.graveId, graveId)))
          .limit(1);
        return rows[0] ?? null;
      },
      upsert: async (row: Omit<typeof t.graveClears.$inferInsert, 'id'>) => {
        const existing = await exec
          .select({ id: t.graveClears.id })
          .from(t.graveClears)
          .where(and(eq(t.graveClears.playerId, row.playerId), eq(t.graveClears.graveId, row.graveId)))
          .limit(1);
        if (existing[0]) {
          await exec
            .update(t.graveClears)
            .set({
              clears: row.clears,
              firstClearedAt: row.firstClearedAt ?? null,
              pendingChests: row.pendingChests,
              chestsClaimed: row.chestsClaimed,
              updatedAt: row.updatedAt,
            })
            .where(eq(t.graveClears.id, existing[0].id));
        } else {
          await exec.insert(t.graveClears).values(row);
        }
      },
    },
    dispatches: {
      listByPlayer: async (playerId: string) =>
        exec
          .select()
          .from(t.dongtianDispatches)
          .where(eq(t.dongtianDispatches.playerId, playerId))
          .orderBy(desc(t.dongtianDispatches.id)),
      listActiveByPlayer: async (playerId: string) =>
        exec
          .select()
          .from(t.dongtianDispatches)
          .where(and(eq(t.dongtianDispatches.playerId, playerId), eq(t.dongtianDispatches.status, 'ACTIVE')))
          .orderBy(desc(t.dongtianDispatches.id)),
      findById: async (id: number) => {
        const rows = await exec.select().from(t.dongtianDispatches).where(eq(t.dongtianDispatches.id, id)).limit(1);
        return rows[0] ?? null;
      },
      insert: async (row: Omit<typeof t.dongtianDispatches.$inferInsert, 'id'>) => {
        await exec.insert(t.dongtianDispatches).values(row);
        const rows = await exec
          .select()
          .from(t.dongtianDispatches)
          .where(
            and(
              eq(t.dongtianDispatches.playerId, row.playerId),
              eq(t.dongtianDispatches.dongtianId, row.dongtianId),
              eq(t.dongtianDispatches.status, 'ACTIVE'),
            ),
          )
          .orderBy(desc(t.dongtianDispatches.id))
          .limit(1);
        return rows[0] ?? null;
      },
      update: async (id: number, patch: Partial<typeof t.dongtianDispatches.$inferInsert>) => {
        const { id: _id, ...rest } = patch;
        await exec.update(t.dongtianDispatches).set(rest).where(eq(t.dongtianDispatches.id, id));
      },
    },
    research: {
      findByPlayer: async (playerId: string) => {
        const rows = await exec
          .select()
          .from(t.dongtianResearch)
          .where(eq(t.dongtianResearch.playerId, playerId))
          .limit(1);
        return rows[0] ?? null;
      },
      upsert: async (row: typeof t.dongtianResearch.$inferInsert) => {
        const existing = await exec
          .select({ playerId: t.dongtianResearch.playerId })
          .from(t.dongtianResearch)
          .where(eq(t.dongtianResearch.playerId, row.playerId))
          .limit(1);
        if (existing.length > 0) {
          await exec
            .update(t.dongtianResearch)
            .set({ levelsJson: row.levelsJson, updatedAt: row.updatedAt })
            .where(eq(t.dongtianResearch.playerId, row.playerId));
        } else {
          await exec.insert(t.dongtianResearch).values(row);
        }
      },
    },
    exploreDaily: {
      findByPlayerDate: async (playerId: string, dateKey: string) => {
        const rows = await exec.select().from(t.exploreDaily).where(eq(t.exploreDaily.playerId, playerId));
        return rows.find((r) => r.dateKey === dateKey) ?? null;
      },
      insert: async (row: { playerId: string; dateKey: string; usedCount: number; updatedAt: number }) => {
        await exec.insert(t.exploreDaily).values(row);
      },
      updateUsed: async (playerId: string, dateKey: string, usedCount: number, updatedAt: number) => {
        await exec
          .update(t.exploreDaily)
          .set({ usedCount, updatedAt })
          .where(and(eq(t.exploreDaily.playerId, playerId), eq(t.exploreDaily.dateKey, dateKey)));
      },
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 3. 研究加成与奖励工具                                                        */
/* -------------------------------------------------------------------------- */

function findSchool(config: DongtianGraveConfig, id: string): ResearchSchoolConfig | undefined {
  return config.research.schools.find((s) => s.id === id);
}

function researchPct(config: DongtianGraveConfig, levels: Record<string, number>, schoolId: string): number {
  const school = findSchool(config, schoolId);
  if (!school) return 0;
  const level = Math.max(0, Math.min(school.maxLevel, levels[schoolId] ?? 0));
  return level * school.bonusPerLevelPct;
}

/** 派遣有效时长：swift 流派按百分比缩短，最多缩短 80%，至少 1 秒。 */
export function effectiveDispatchDuration(config: DongtianGraveConfig, levels: Record<string, number>, baseSec: number): number {
  const swiftPct = Math.min(80, researchPct(config, levels, 'swift'));
  return Math.max(1, Math.ceil((baseSec * (100 - swiftPct)) / 100));
}

/** 派遣奖励结算：harvest 提升 COPPER/SPIRIT，artisan 提升 ITEM 数量（向下取整，至少 1）。 */
export function buildDispatchRewards(base: readonly Reward[], config: DongtianGraveConfig, levels: Record<string, number>): Reward[] {
  const harvestPct = researchPct(config, levels, 'harvest');
  const artisanPct = researchPct(config, levels, 'artisan');
  const scaled = base.map((r): Reward => {
    if (r.type === 'COPPER' || r.type === 'SPIRIT') {
      return { ...r, amount: Math.max(1, Math.floor((r.amount * (100 + harvestPct)) / 100)) };
    }
    if (r.type === 'ITEM') {
      return { ...r, amount: Math.max(1, Math.floor((r.amount * (100 + artisanPct)) / 100)) };
    }
    return { ...r };
  });
  return mergeRewards(scaled);
}

export function rollDrops(dropTable: GraveConfig['dropTable'], seed: number): Reward[] {
  const rng = createSeededRng(seed);
  const picked: Reward[] = [];
  for (const drop of dropTable) {
    const roll = rng.next();
    if (roll >= drop.chance && drop.chance < 1) continue;
    const span = drop.maxAmount - drop.minAmount + 1;
    const amount = drop.minAmount + Math.floor(rng.next() * span);
    if (amount <= 0) continue;
    if (drop.kind === 'ITEM') {
      picked.push({ type: 'ITEM', itemId: drop.itemId, amount });
    } else {
      picked.push({
        type: 'CURRENCY',
        currencyId: drop.currencyId,
        ...(drop.currencyLabel ? { currencyLabel: drop.currencyLabel } : {}),
        amount,
      });
    }
  }
  return picked;
}

function sumReward(rewards: readonly Reward[], type: 'COPPER' | 'SPIRIT'): number {
  let total = 0;
  for (const r of rewards) {
    if (r.type === type) total += r.amount;
  }
  return total;
}

/* -------------------------------------------------------------------------- */
/* 4. 视图类型                                                                  */
/* -------------------------------------------------------------------------- */

export interface P7DispatchView {
  id: number;
  dongtianId: string;
  dongtianName: string;
  heroIds: string[];
  startedAt: number;
  finishAt: number;
  status: 'ACTIVE' | 'CLAIMED' | 'CANCELLED';
  claimable: boolean;
  rewardsPreview: Reward[];
  eventType: P7DispatchEventType;
  eventRewardsPreview: Reward[];
}

export type P7DispatchEventType = 'NONE' | 'EXTRA_CHEST' | 'GUARD_BATTLE';

export interface P7DispatchEventView {
  type: P7DispatchEventType;
  rollBp: number;
  extraRewards: Reward[];
  guardWon?: boolean;
  battleReport?: BattleReport;
}

export interface P7ResearchSchoolView {
  id: string;
  name: string;
  description: string;
  maxLevel: number;
  level: number;
  bonusPerLevelPct: number;
  currentBonusPct: number;
  nextCost: { copper: number; spirit: number } | null;
  canResearch: boolean;
}

export interface P7ExploreResult {
  kind: 'dongtian' | 'grave';
  id: string;
  name: string;
  rewardCopper: number;
  rewardSpirit: number;
  rewards: Reward[];
  dailyUsed: number;
  dailyLimit: number;
  playerState: PlayerStateResponse;
  won?: boolean;
  firstClear?: boolean;
  chestUnlocked?: boolean;
  battleReport?: BattleReport;
  /** 0x345 Auto 自动卖蓝：本次被折算为铜钱的蓝品道具数量与所得铜钱。 */
  soldCount?: number;
  soldCopper?: number;
  progress?: {
    cleared: boolean;
    clears: number;
    firstClearedAt: number | null;
    pendingChests: number;
    chestsClaimed: number;
  };
}

export interface P7GraveChestClaimResult {
  graveId: string;
  rewards: Reward[];
  pendingChests: number;
  chestsClaimed: number;
  playerState: PlayerStateResponse;
}

export interface P7DongtianDispatchResult {
  dispatch: P7DispatchView;
  playerState: PlayerStateResponse;
}

export interface P7DongtianDispatchClaimResult {
  dispatch: P7DispatchView;
  rewards: Reward[];
  playerState: PlayerStateResponse;
  event: P7DispatchEventView | null;
}

export interface P7DongtianResearchResult {
  school: P7ResearchSchoolView;
  playerState: PlayerStateResponse;
}

export interface P7DongtianGraveStateResult {
  date: string;
  playerLevel: number;
  dispatchMaxHeroes: number;
  dongtianDaily: { used: number; limit: number };
  graveDaily: { used: number; limit: number };
  dongtians: Array<{
    id: string;
    origId: number;
    name: string;
    difficulty: string;
    visibleLevel: number;
    unlockLevel: number;
    dimension: number;
    unlocked: boolean;
    dispatchDurationSec: number;
    effectiveDurationSec: number;
    dispatchRewards: Reward[];
    activeDispatch: P7DispatchView | null;
  }>;
  graves: Array<{
    id: string;
    origId: number;
    name: string;
    icon: string;
    minLevel: number;
    maxLevel: number;
    recommendedPower: number;
    unlocked: boolean;
    cleared: boolean;
    clears: number;
    firstClearedAt: number | null;
    pendingChests: number;
    chestsClaimed: number;
    canChallenge: boolean;
    dailyLimit: number;
    enemyCount: number;
  }>;
  dispatches: P7DispatchView[];
  research: { schools: P7ResearchSchoolView[] };
  playerState: PlayerStateResponse;
}

/* -------------------------------------------------------------------------- */
/* 5. 视图构造                                                                  */
/* -------------------------------------------------------------------------- */

export function parseEventRow(row: {
  eventType: string;
  rollBp: number;
  extraRewardsJson: string;
  battleReportJson?: string | null;
}): P7DispatchEventView {
  const type: P7DispatchEventType =
    row.eventType === 'EXTRA_CHEST' || row.eventType === 'GUARD_BATTLE' ? row.eventType : 'NONE';
  let extraRewards: Reward[] = [];
  try {
    const parsed: unknown = JSON.parse(row.extraRewardsJson);
    if (Array.isArray(parsed)) extraRewards = parsed as Reward[];
  } catch {
    extraRewards = [];
  }
  let battleReport: BattleReport | undefined;
  if (row.battleReportJson) {
    try {
      battleReport = JSON.parse(row.battleReportJson) as BattleReport;
    } catch {
      battleReport = undefined;
    }
  }
  const view: P7DispatchEventView = { type, rollBp: Number(row.rollBp), extraRewards };
  if (battleReport) {
    view.battleReport = battleReport;
    view.guardWon = battleReport.summary.winnerSide === 'PLAYER';
  }
  return view;
}

export function toDispatchView(
  row: {
    id: number;
    dongtianId: string;
    heroIdsJson: string;
    startedAt: number;
    finishAt: number;
    status: string;
    claimedAt: number | null;
  },
  config: DongtianGraveConfig,
  levels: Record<string, number>,
  now: number,
  event?: P7DispatchEventView | null,
): P7DispatchView {
  const status: P7DispatchView['status'] =
    row.status === 'CLAIMED' || row.status === 'CANCELLED' ? row.status : 'ACTIVE';
  const dongtian = config.dongtians.find((d) => d.id === row.dongtianId);
  return {
    id: Number(row.id),
    dongtianId: row.dongtianId,
    dongtianName: dongtian?.name ?? row.dongtianId,
    heroIds: parseStringArray(row.heroIdsJson),
    startedAt: Number(row.startedAt),
    finishAt: Number(row.finishAt),
    status,
    claimable: status === 'ACTIVE' && now >= Number(row.finishAt),
    rewardsPreview: dongtian ? buildDispatchRewards(dongtian.dispatchRewards, config, levels) : [],
    eventType: event?.type ?? 'NONE',
    eventRewardsPreview: event?.extraRewards ?? [],
  };
}

function buildSchoolView(school: ResearchSchoolConfig, level: number, copper: number, spirit: number): P7ResearchSchoolView {
  const clamped = Math.max(0, Math.min(school.maxLevel, Math.floor(level)));
  const rawNext = clamped < school.maxLevel ? school.costs[Math.min(clamped, school.costs.length - 1)] : undefined;
  const nextCost = rawNext ? { copper: rawNext.copper, spirit: rawNext.spirit } : null;
  return {
    id: school.id,
    name: school.name,
    description: school.description,
    maxLevel: school.maxLevel,
    level: clamped,
    bonusPerLevelPct: school.bonusPerLevelPct,
    currentBonusPct: clamped * school.bonusPerLevelPct,
    nextCost,
    canResearch: nextCost !== null && copper >= nextCost.copper && spirit >= nextCost.spirit,
  };
}

/* -------------------------------------------------------------------------- */
/* 6. 状态查询                                                                  */
/* -------------------------------------------------------------------------- */

export async function getP7DongtianGraveState(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<P7DongtianGraveStateResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const player = playerState.player;
  const today = utcDateString(now);
  const r = createDGRepos(exec);
  const t = getP7DongtianGraveTables();
  const [progressRow, clearRows, dispatchRows, researchRow, exploreRow, graveInfoRows] = await Promise.all([
    r.graveProgress.findByPlayer(playerId),
    r.graveClears.listByPlayer(playerId),
    r.dispatches.listByPlayer(playerId),
    r.research.findByPlayer(playerId),
    r.exploreDaily.findByPlayerDate(playerId, today),
    exec.select().from(t.graveInfo).where(eq(t.graveInfo.playerId, playerId)).limit(1),
  ]);
  const visibleDispatches = dispatchRows.slice(0, 30);
  const activeDispatches = dispatchRows.filter((row) => row.status === 'ACTIVE');
  const neededDispatchIds = [
    ...new Set([...visibleDispatches, ...activeDispatches].map((row) => Number(row.id))),
  ];
  const eventRows =
    neededDispatchIds.length > 0
      ? await exec
          .select({
            dispatchId: t.dispatchEvents.dispatchId,
            eventType: t.dispatchEvents.eventType,
            rollBp: t.dispatchEvents.rollBp,
            extraRewardsJson: t.dispatchEvents.extraRewardsJson,
          })
          .from(t.dispatchEvents)
          .where(inArray(t.dispatchEvents.dispatchId, neededDispatchIds))
      : [];
  const eventsByDispatch = new Map(eventRows.map((row) => [Number(row.dispatchId), parseEventRow(row)]));
  const levels = parseNumberMap(researchRow?.levelsJson);
  const clearsByGrave = new Map(clearRows.map((row) => [row.graveId, row]));
  const graveUsed =
    progressRow && progressRow.dateKey === today ? Number(progressRow.dailyChallengesUsed) : 0;
  const graveInfoRow = graveInfoRows[0];
  const graveBuytimes =
    graveInfoRow && graveInfoRow.dateKey === today
      ? Math.max(0, Math.floor(Number(graveInfoRow.buytimes) || 0))
      : 0;
  const graveLimit = config.rules.graveDailyLimit + graveBuytimes;
  const dongtianUsed = exploreRow ? Number(exploreRow.usedCount) : 0;

  const dispatchViews = visibleDispatches.map((row) =>
    toDispatchView(row, config, levels, now, eventsByDispatch.get(Number(row.id)) ?? null),
  );

  const dongtians = config.dongtians.map((dt) => {
    const activeRow = activeDispatches.find((row) => row.dongtianId === dt.id) ?? null;
    return {
      id: dt.id,
      origId: dt.origId,
      name: dt.name,
      difficulty: dt.difficulty ?? '普通',
      visibleLevel: dt.visibleLevel ?? 1,
      unlockLevel: dt.unlockLevel,
      dimension: dt.dimension ?? 1,
      unlocked: player.level >= dt.unlockLevel,
      dispatchDurationSec: dt.dispatchDurationSec,
      effectiveDurationSec: effectiveDispatchDuration(config, levels, dt.dispatchDurationSec),
      dispatchRewards: buildDispatchRewards(dt.dispatchRewards, config, levels),
      activeDispatch: activeRow
        ? toDispatchView(activeRow, config, levels, now, eventsByDispatch.get(Number(activeRow.id)) ?? null)
        : null,
    };
  });

  const graves = config.graves.map((grave, index) => {
    const clear = clearsByGrave.get(grave.id);
    const levelReady = player.level >= grave.minLevel;
    const prev = index > 0 ? config.graves[index - 1] : undefined;
    const prevCleared = !prev || clearsByGrave.get(prev.id)?.firstClearedAt != null;
    const unlocked = levelReady && prevCleared;
    const firstClearedAt = clear?.firstClearedAt != null ? Number(clear.firstClearedAt) : null;
    return {
      id: grave.id,
      origId: grave.origId,
      name: grave.name,
      icon: grave.icon ?? 'icon_digong0_1',
      minLevel: grave.minLevel,
      maxLevel: grave.maxLevel ?? grave.minLevel,
      recommendedPower: grave.recommendedPower ?? 0,
      unlocked,
      cleared: firstClearedAt !== null,
      clears: Number(clear?.clears ?? 0),
      firstClearedAt,
      pendingChests: Number(clear?.pendingChests ?? 0),
      chestsClaimed: Number(clear?.chestsClaimed ?? 0),
      canChallenge: unlocked && graveUsed < graveLimit,
      dailyLimit: graveLimit,
      enemyCount: grave.enemies.length,
    };
  });

  const schools = config.research.schools.map((school) =>
    buildSchoolView(school, levels[school.id] ?? 0, player.copper, player.spirit),
  );

  return {
    date: today,
    playerLevel: player.level,
    dispatchMaxHeroes: config.rules.dispatchMaxHeroes,
    dongtianDaily: { used: dongtianUsed, limit: config.rules.dongtianExploreDailyLimit },
    graveDaily: { used: graveUsed, limit: graveLimit },
    dongtians,
    graves,
    dispatches: dispatchViews,
    research: { schools },
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 7. 洞天探索（每日限次小额采集，保留 p7_explore_daily 语义）                    */
/* -------------------------------------------------------------------------- */

export async function exploreDongtian(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  dongtianId: string,
  now: number,
): Promise<P7ExploreResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const dt = config.dongtians.find((d) => d.id === dongtianId);
  if (!dt) throw appError('NOT_FOUND', `未找到洞天：${dongtianId}`);
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.level < dt.unlockLevel) {
    throw new AppError(
      'PREREQUISITE_NOT_MET',
      `主公等级不足，探索「${dt.name}」需要 Lv.${dt.unlockLevel}（当前 Lv.${player.level}）`,
      403,
      { dongtianId, requiredLevel: dt.unlockLevel, currentLevel: player.level },
    );
  }

  const today = utcDateString(now);
  const limit = config.rules.dongtianExploreDailyLimit;
  const r = createDGRepos(exec);
  const row = await r.exploreDaily.findByPlayerDate(playerId, today);
  const used = row ? Number(row.usedCount) : 0;
  if (used >= limit) {
    throw appError('CONFLICT', `今日洞天探索次数已用完（每日限 ${limit} 次）`, {
      dailyUsed: used,
      dailyLimit: limit,
    });
  }
  const dailyUsed = used + 1;
  if (row) {
    await r.exploreDaily.updateUsed(playerId, today, dailyUsed, now);
  } else {
    await r.exploreDaily.insert({ playerId, dateKey: today, usedCount: dailyUsed, updatedAt: now });
  }

  const cfg = config.rules.dongtianExplore;
  const rawTier = Math.max(1, dt.unlockLevel);
  const effectiveTier = Math.min(rawTier, Math.max(cfg.tierCapMin, player.level + cfg.tierCapLevelOffset));
  const rewardCopper = effectiveTier * cfg.copperPerTier + cfg.copperBase;
  const rewardSpirit = Math.round(effectiveTier * cfg.spiritPerTier) + cfg.spiritBase;
  const rewards: Reward[] = mergeRewards([
    { type: 'COPPER', amount: rewardCopper },
    { type: 'SPIRIT', amount: rewardSpirit },
  ]);
  await applyRewards(repos, tables, playerId, rewards, now);
  await recordQuestEvent(repos, tables, playerId, {
    activityId: 17,
    uiButtonId: 50,
    conditionType: 36,
    now,
  });
  // ref: quests.id=5007 condition_type=66 condition_param0=1 desc_detail=挑战1次洞天探宝
  await recordQuestEvent(repos, tables, playerId, {
    conditionType: 66,
    questIds: [5007],
    now,
  });
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    kind: 'dongtian',
    id: dt.id,
    name: dt.name,
    rewardCopper,
    rewardSpirit,
    rewards,
    dailyUsed,
    dailyLimit: limit,
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 8. 地宫挑战（真实确定性战斗 + 首通/掉落/宝箱）                                 */
/* -------------------------------------------------------------------------- */

export async function challengeGrave(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  graveId: string,
  now: number,
  seed: number,
  options?: { autoSellBlue?: boolean },
): Promise<P7ExploreResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const index = config.graves.findIndex((g) => g.id === graveId);
  if (index < 0) throw appError('NOT_FOUND', `未找到皇陵：${graveId}`);
  const grave = config.graves[index] as GraveConfig;
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  if (player.level < grave.minLevel) {
    throw new AppError(
      'PREREQUISITE_NOT_MET',
      `主公等级不足，探宝「${grave.name}」需要 Lv.${grave.minLevel}（当前 Lv.${player.level}）`,
      403,
      { graveId, requiredLevel: grave.minLevel, currentLevel: player.level },
    );
  }

  const today = utcDateString(now);
  const r = createDGRepos(exec);
  const infoRows = await exec
    .select()
    .from(getP7DongtianGraveTables().graveInfo)
    .where(eq(getP7DongtianGraveTables().graveInfo.playerId, playerId))
    .limit(1);
  const infoRow = infoRows[0];
  const buytimes = infoRow && infoRow.dateKey === today ? Number(infoRow.buytimes) : 0;
  const limit = config.rules.graveDailyLimit + buytimes;

  if (index > 0) {
    const prev = config.graves[index - 1] as GraveConfig;
    const prevClear = await r.graveClears.findByPlayerGrave(playerId, prev.id);
    if (prevClear?.firstClearedAt == null) {
      throw new AppError('STAGE_LOCKED', `请先通关「${prev.name}」后再挑战「${grave.name}」`, 409, {
        requiredGraveId: prev.id,
        graveId,
      });
    }
  }

  const progressRow = await r.graveProgress.findByPlayer(playerId);
  const used = progressRow && progressRow.dateKey === today ? Number(progressRow.dailyChallengesUsed) : 0;
  if (used >= limit) {
    throw appError('CONFLICT', `今日皇陵探宝次数已用完（每日限 ${limit} 次）`, {
      dailyUsed: used,
      dailyLimit: limit,
    });
  }

  // 体力消耗（配置 staminaCost，当前表为 0；保留通用逻辑）
  if (grave.staminaCost > 0) {
    if (player.stamina < grave.staminaCost) {
      throw appError('STAMINA_INSUFFICIENT', '粮草不足，无法探宝', {
        required: grave.staminaCost,
        current: player.stamina,
      });
    }
    await repos.players.update(playerId, { stamina: player.stamina - grave.staminaCost, updatedAt: now });
  }

  // 玩家真实阵容（含养成总加成）
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const battleCtx = await loadPlayerBattleContext(repos, tables, playerId, techSpirit, {
    fairyId: player.fairyId ?? null,
  });
  if (battleCtx.units.length === 0) {
    throw appError('FORMATION_INVALID', '请先布阵再发起挑战');
  }
  const enemyUnits = buildEnemyUnits(grave.enemies, tables);
  const battleReport = simulateBattle({
    mode: 'PVE',
    seed,
    units: [...battleCtx.units, ...enemyUnits],
    ...(battleCtx.spiritBeast ? { spiritBeasts: { PLAYER: battleCtx.spiritBeast } } : {}),
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';

  const existing = await r.graveClears.findByPlayerGrave(playerId, graveId);
  const firstClear = won && existing?.firstClearedAt == null;

  const guaranteedRewards: Reward[] = won
    ? [...(firstClear ? grave.firstClearRewards : []), ...grave.clearRewards]
    : [];
  let sellableRewards: Reward[] = won ? rollDrops(grave.dropTable, seed) : [];
  // 0x345 Auto `autosell + sellblue`：胜场掉落的蓝品（BLUE）道具按坊市出售比例折算为铜钱，
  // 不再进入背包；其余品质原样保留。与 phase5 背包出售同一 `sellRatePct` 公式。
  let soldCount = 0;
  let soldCopper = 0;
  if (won && options?.autoSellBlue && sellableRewards.length > 0) {
    const sellRatePct = tables.gameConfig.equipment.sellRatePct;
    const kept: Reward[] = [];
    for (const reward of sellableRewards) {
      if (reward.type === 'ITEM' && reward.itemId) {
        const item = tables.itemsById.get(reward.itemId);
        if (item && item.quality === 'BLUE') {
          const unitCopper = Math.max(1, Math.floor((item.basePrice * sellRatePct) / 100));
          soldCount += reward.amount;
          soldCopper += unitCopper * reward.amount;
          continue;
        }
      }
      kept.push(reward);
    }
    if (soldCopper > 0) kept.push({ type: 'COPPER', amount: soldCopper });
    sellableRewards = mergeRewards(kept);
  }
  let rewards: Reward[] = won ? mergeRewards([...guaranteedRewards, ...sellableRewards]) : [];

  const prevClears = Number(existing?.clears ?? 0);
  const prevFirstClearedAt = existing?.firstClearedAt != null ? Number(existing.firstClearedAt) : null;
  const prevPending = Number(existing?.pendingChests ?? 0);
  const prevClaimed = Number(existing?.chestsClaimed ?? 0);

  const nextClears = prevClears + (won ? 1 : 0);
  const nextFirstClearedAt = prevFirstClearedAt ?? (won ? now : null);
  const chestUnlocked = won && prevPending < config.rules.graveChestMaxPending;
  const nextPending = chestUnlocked ? prevPending + 1 : prevPending;

  await r.graveProgress.upsert({
    playerId,
    dateKey: today,
    dailyChallengesUsed: used + 1,
    updatedAt: now,
  });
  await r.graveClears.upsert({
    playerId,
    graveId,
    clears: nextClears,
    firstClearedAt: nextFirstClearedAt,
    pendingChests: nextPending,
    chestsClaimed: prevClaimed,
    updatedAt: now,
  });

  if (rewards.length > 0) {
    await applyRewards(repos, tables, playerId, rewards, now);
  }
  if (won) {
    await recordQuestEvent(repos, tables, playerId, {
      activityId: 17,
      uiButtonId: 50,
      conditionType: 36,
      now,
    });
    // ref: 原版 activity_quest_templates id=15 tips='地宫打通第一关'；config.graves[0] 为首座皇陵
    if (index === 0) {
      await recordActivityQuestEvent(repos, tables, playerId, { templateIds: [15], now });
    }
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);

  return {
    kind: 'grave',
    id: grave.id,
    name: grave.name,
    won,
    firstClear,
    chestUnlocked,
    battleReport,
    rewards,
    soldCount,
    soldCopper,
    rewardCopper: sumReward(rewards, 'COPPER'),
    rewardSpirit: sumReward(rewards, 'SPIRIT'),
    dailyUsed: used + 1,
    dailyLimit: limit,
    progress: {
      cleared: nextFirstClearedAt !== null,
      clears: nextClears,
      firstClearedAt: nextFirstClearedAt,
      pendingChests: nextPending,
      chestsClaimed: prevClaimed,
    },
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 9. 地宫开箱                                                                  */
/* -------------------------------------------------------------------------- */

export async function claimGraveChest(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  graveId: string,
  now: number,
): Promise<P7GraveChestClaimResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const grave = config.graves.find((g) => g.id === graveId);
  if (!grave) throw appError('NOT_FOUND', `未找到皇陵：${graveId}`);
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const r = createDGRepos(exec);
  const existing = await r.graveClears.findByPlayerGrave(playerId, graveId);
  const pending = Number(existing?.pendingChests ?? 0);
  if (!existing || pending <= 0) {
    throw appError('CONFLICT', `「${grave.name}」暂无可开启的宝箱，请先挑战通关`, { graveId });
  }
  const rewards: Reward[] = mergeRewards(grave.chestRewards.map((item) => ({ ...item }) as Reward));
  await r.graveClears.upsert({
    playerId,
    graveId,
    clears: Number(existing.clears),
    firstClearedAt: existing.firstClearedAt ?? null,
    pendingChests: pending - 1,
    chestsClaimed: Number(existing.chestsClaimed) + 1,
    updatedAt: now,
  });
  if (rewards.length > 0) {
    await applyRewards(repos, tables, playerId, rewards, now);
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    graveId,
    rewards,
    pendingChests: pending - 1,
    chestsClaimed: Number(existing.chestsClaimed) + 1,
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 10. 洞天派遣 / 领取 / 取消 / 研究                                            */
/* -------------------------------------------------------------------------- */

/**
 * 派遣开始时按种子确定性抽取突发事件：
 * - roll < 0.2：额外宝箱（完成时额外获得 50% 派遣产出，向下取整至少 1）
 * - roll < 0.4：守卫战（按玩家等级生成 1 名基准守卫并立即生成战报；胜利额外获得 50% 派遣产出）
 * - 其余：无事件
 * 抽取结果与战报写入 p7_dongtian_dispatch_events，领取时一次性结算。
 */
async function createDongtianDispatchEvent(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  config: DongtianGraveConfig,
  playerId: string,
  playerLevel: number,
  fairyId: string | null,
  dispatchId: number,
  dt: DongtianConfig,
  levels: Record<string, number>,
  now: number,
  seed: number,
): Promise<P7DispatchEventView> {
  const t = getP7DongtianGraveTables();
  const roll = createSeededRng(seed).next();
  const rollBp = Math.max(0, Math.min(10000, Math.floor(roll * 10000)));
  let type: P7DispatchEventType = 'NONE';
  if (roll < 0.2) type = 'EXTRA_CHEST';
  else if (roll < 0.4) type = 'GUARD_BATTLE';

  const halfRewards = (): Reward[] => {
    const base = buildDispatchRewards(dt.dispatchRewards, config, levels);
    return mergeRewards(base.map((r) => ({ ...r, amount: Math.max(1, Math.floor(r.amount / 2)) })));
  };

  let extraRewards: Reward[] = [];
  let battleReport: BattleReport | undefined;
  if (type === 'EXTRA_CHEST') {
    extraRewards = halfRewards();
  } else if (type === 'GUARD_BATTLE') {
    const guardSpec = config.rules.eventGuard ?? {
      heroId: config.graves[0]?.enemies[0]?.heroId ?? 'hero_gen_262',
      star: 1,
    };
    const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
    const battleCtx = await loadPlayerBattleContext(repos, tables, playerId, techSpirit, { fairyId });
    if (battleCtx.units.length > 0) {
      const enemyUnits = buildEnemyUnits(
        [{ heroId: guardSpec.heroId, level: Math.max(1, Math.min(300, playerLevel)), slot: 4, star: guardSpec.star }],
        tables,
      );
      battleReport = simulateBattle({
        mode: 'PVE',
        seed: seed + 1,
        units: [...battleCtx.units, ...enemyUnits],
        ...(battleCtx.spiritBeast ? { spiritBeasts: { PLAYER: battleCtx.spiritBeast } } : {}),
      });
      if (battleReport.summary.winnerSide === 'PLAYER') {
        extraRewards = halfRewards();
      }
    } else {
      type = 'NONE';
    }
  }

  await exec.insert(t.dispatchEvents).values({
    dispatchId,
    playerId,
    eventType: type,
    rollBp,
    extraRewardsJson: JSON.stringify(extraRewards),
    battleReportJson: battleReport ? JSON.stringify(battleReport) : null,
    claimed: 0,
    createdAt: now,
  });
  return {
    type,
    rollBp,
    extraRewards,
    ...(battleReport ? { battleReport, guardWon: battleReport.summary.winnerSide === 'PLAYER' } : {}),
  };
}

export async function startDongtianDispatch(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  dongtianId: string,
  heroIds: readonly string[],
  now: number,
  seed?: number,
): Promise<P7DongtianDispatchResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const dt = config.dongtians.find((d) => d.id === dongtianId);
  if (!dt) throw appError('NOT_FOUND', `未找到洞天：${dongtianId}`);
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.level < dt.unlockLevel) {
    throw new AppError(
      'PREREQUISITE_NOT_MET',
      `主公等级不足，驻守「${dt.name}」需要 Lv.${dt.unlockLevel}（当前 Lv.${player.level}）`,
      403,
      { dongtianId, requiredLevel: dt.unlockLevel, currentLevel: player.level },
    );
  }
  const uniqueHeroIds = [...new Set(heroIds)];
  if (uniqueHeroIds.length !== heroIds.length) {
    throw appError('VALIDATION_ERROR', '驻守武将列表存在重复项');
  }
  if (uniqueHeroIds.length === 0 || uniqueHeroIds.length > config.rules.dispatchMaxHeroes) {
    throw appError('VALIDATION_ERROR', `驻守武将数量需为 1~${config.rules.dispatchMaxHeroes} 名`, {
      maxHeroes: config.rules.dispatchMaxHeroes,
    });
  }

  const owned = await repos.heroes.listByPlayer(playerId);
  const ownedIds = new Set(owned.map((h) => h.id));
  for (const heroId of uniqueHeroIds) {
    if (!ownedIds.has(heroId)) {
      throw appError('HERO_NOT_OWNED', `武将未拥有，无法派遣：${heroId}`, { heroId });
    }
  }

  const r = createDGRepos(exec);
  const active = await r.dispatches.listActiveByPlayer(playerId);
  if (active.length >= config.rules.dispatchMaxActivePerPlayer) {
    throw appError('CONFLICT', `同时驻守的洞天队伍已达上限（${config.rules.dispatchMaxActivePerPlayer} 支）`, {
      maxActive: config.rules.dispatchMaxActivePerPlayer,
    });
  }
  if (active.some((row) => row.dongtianId === dongtianId)) {
    throw appError('CONFLICT', `「${dt.name}」已有驻守队伍，请先领取或取消`, { dongtianId });
  }
  const busyHeroIds = new Set(active.flatMap((row) => parseStringArray(row.heroIdsJson)));
  for (const heroId of uniqueHeroIds) {
    if (busyHeroIds.has(heroId)) {
      throw appError('CONFLICT', `武将正在其他洞天驻守：${heroId}`, { heroId });
    }
  }

  const researchRow = await r.research.findByPlayer(playerId);
  const levels = parseNumberMap(researchRow?.levelsJson);
  const durationSec = effectiveDispatchDuration(config, levels, dt.dispatchDurationSec);
  const finishAt = now + durationSec * 1000;
  const inserted = await r.dispatches.insert({
    playerId,
    dongtianId,
    heroIdsJson: JSON.stringify(uniqueHeroIds),
    startedAt: now,
    finishAt,
    status: 'ACTIVE',
    claimedAt: null,
    updatedAt: now,
  });
  if (!inserted) throw appError('INTERNAL_ERROR', '创建派遣记录失败');
  let event: P7DispatchEventView | null = null;
  if (seed !== undefined) {
    event = await createDongtianDispatchEvent(
      exec,
      repos,
      tables,
      config,
      playerId,
      player.level,
      player.fairyId ?? null,
      Number(inserted.id),
      dt,
      levels,
      now,
      seed,
    );
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return { dispatch: toDispatchView(inserted, config, levels, now, event), playerState };
}

export async function claimDongtianDispatch(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  dispatchId: number,
  now: number,
): Promise<P7DongtianDispatchClaimResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const r = createDGRepos(exec);
  const row = await r.dispatches.findById(dispatchId);
  if (!row || row.playerId !== playerId) {
    throw appError('NOT_FOUND', `派遣记录不存在：${dispatchId}`);
  }
  if (row.status !== 'ACTIVE') {
    throw appError('CONFLICT', '该派遣已结算，无法重复领取', { dispatchId, status: row.status });
  }
  if (now < Number(row.finishAt)) {
    const remainingSec = Math.ceil((Number(row.finishAt) - now) / 1000);
    throw appError('CONFLICT', `派遣尚未完成，还需 ${remainingSec} 秒`, {
      dispatchId,
      finishAt: Number(row.finishAt),
      remainingSec,
    });
  }
  const dt = config.dongtians.find((d) => d.id === row.dongtianId);
  if (!dt) throw appError('INTERNAL_ERROR', `派遣配置缺失：${row.dongtianId}`);
  const researchRow = await r.research.findByPlayer(playerId);
  const levels = parseNumberMap(researchRow?.levelsJson);
  const baseRewards = buildDispatchRewards(dt.dispatchRewards, config, levels);
  const t = getP7DongtianGraveTables();
  const eventRows = await exec
    .select()
    .from(t.dispatchEvents)
    .where(eq(t.dispatchEvents.dispatchId, dispatchId))
    .limit(1);
  const eventRow = eventRows[0] ?? null;
  const event = eventRow ? parseEventRow(eventRow) : null;
  let extraRewards: Reward[] = [];
  if (eventRow && Number(eventRow.claimed) === 0) {
    extraRewards = event?.extraRewards ?? [];
    await exec.update(t.dispatchEvents).set({ claimed: 1 }).where(eq(t.dispatchEvents.dispatchId, dispatchId));
  }
  const rewards = mergeRewards([...baseRewards, ...extraRewards]);

  await r.dispatches.update(dispatchId, { status: 'CLAIMED', claimedAt: now, updatedAt: now });
  if (rewards.length > 0) {
    await applyRewards(repos, tables, playerId, rewards, now);
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const updated = await r.dispatches.findById(dispatchId);
  return {
    dispatch: toDispatchView(updated ?? { ...row, status: 'CLAIMED' }, config, levels, now, event),
    rewards,
    playerState,
    event,
  };
}

export async function cancelDongtianDispatch(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  dispatchId: number,
  now: number,
): Promise<P7DongtianDispatchResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const r = createDGRepos(exec);
  const row = await r.dispatches.findById(dispatchId);
  if (!row || row.playerId !== playerId) {
    throw appError('NOT_FOUND', `派遣记录不存在：${dispatchId}`);
  }
  if (row.status !== 'ACTIVE') {
    throw appError('CONFLICT', '该派遣已结算，无法取消', { dispatchId, status: row.status });
  }
  await r.dispatches.update(dispatchId, { status: 'CANCELLED', updatedAt: now });
  const researchRow = await r.research.findByPlayer(playerId);
  const levels = parseNumberMap(researchRow?.levelsJson);
  const t = getP7DongtianGraveTables();
  await exec.delete(t.dispatchEvents).where(eq(t.dispatchEvents.dispatchId, dispatchId));
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const updated = await r.dispatches.findById(dispatchId);
  return {
    dispatch: toDispatchView(updated ?? { ...row, status: 'CANCELLED' }, config, levels, now, null),
    playerState,
  };
}

export async function researchDongtianSchool(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  schoolId: string,
  now: number,
): Promise<P7DongtianResearchResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const school = findSchool(config, schoolId);
  if (!school) throw appError('NOT_FOUND', `未找到洞天研究流派：${schoolId}`);
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const r = createDGRepos(exec);
  const researchRow = await r.research.findByPlayer(playerId);
  const levels = parseNumberMap(researchRow?.levelsJson);
  const currentLevel = Math.max(0, Math.min(school.maxLevel, levels[school.id] ?? 0));
  if (currentLevel >= school.maxLevel) {
    throw appError('CONFLICT', `「${school.name}」已研究至满级`, { schoolId, level: currentLevel, maxLevel: school.maxLevel });
  }
  const cost = school.costs[Math.min(currentLevel, school.costs.length - 1)];
  if (!cost) throw appError('INTERNAL_ERROR', `研究流派 ${school.id} 缺少等级 ${currentLevel + 1} 的费用配置`);

  if (player.copper < cost.copper) {
    throw appError('INSUFFICIENT_RESOURCES', `铜钱不足（需要 ${cost.copper}，当前 ${player.copper}）`, {
      resource: 'COPPER',
      required: cost.copper,
      available: player.copper,
    });
  }
  if (player.spirit < cost.spirit) {
    throw appError('INSUFFICIENT_RESOURCES', `灵晶不足（需要 ${cost.spirit}，当前 ${player.spirit}）`, {
      resource: 'SPIRIT',
      required: cost.spirit,
      available: player.spirit,
    });
  }

  await repos.players.update(playerId, {
    copper: player.copper - cost.copper,
    spirit: player.spirit - cost.spirit,
    updatedAt: now,
  });
  const nextLevels = { ...levels, [school.id]: currentLevel + 1 };
  await r.research.upsert({
    playerId,
    levelsJson: JSON.stringify(nextLevels),
    updatedAt: now,
  });
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    school: buildSchoolView(school, currentLevel + 1, playerState.player.copper, playerState.player.spirit),
    playerState,
  };
}
