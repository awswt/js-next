/**
 * Phase 7 WT-3 权威服务：通天塔 + 封魔/降魔 + 精英试炼副本。
 *
 * 架构红线：
 * - 全部战斗严格复用 @js/shared 的确定性九宫格引擎 simulateBattle，返回完整 BattleReport；
 * - 所有消耗扣除、进度推进、随机宝箱抽奖与奖励发放均在事务内由权威服务端完成；
 * - 敌方单位通过 buildEnemyUnits 构建，我方单位通过 loadPlayerBattleContext 组装（含养成总加成）。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  createSeededRng,
  simulateBattle,
  type BattleSpiritBeastSnapshot,
  type BattleUnitSnapshot,
  type PlayerStateResponse,
  type Reward,
} from '@js/shared';
import {
  P7PveTowersConfigSchema,
  type P7EnemyUnit,
  type P7EnemyView,
  type P7PveTowersConfig,
  type P7PveTowersStateResponse,
  type P7SealDevilChallengeResponse,
  type P7SealDevilClaimResponse,
  type P7SealDevilInspireResponse,
  type P7TowerChallengeResponse,
  type P7TowerLotteryDrawResponse,
  type P7TowerLotteryRemoveResponse,
  type P7TowerSweepResponse,
  type P7TrialChallengeResponse,
  type SealDevilBossView,
  type SealDevilDamageTierView,
  type SealDevilStateView,
  type TowerChestItem,
  type TowerFloorConfig,
  type TowerFloorView,
  type TowerStateView,
  type TrialStageConfig,
  type TrialStageView,
  type TrialsStateView,
} from '@js/shared';
import { DEFAULT_TABLES_DIR, SERVER_ROOT, TableLoadError, type LoadedTables } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import {
  getP7PveTowersTables,
  type PlayerP7SealDevilDailyRow,
  type PlayerP7TowerProgressRow,
  type PlayerP7TrialProgressRow,
} from '../db/p7-pve-towers.schema.js';
import type { Repositories } from '../db/repositories.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import {
  buildEnemySpiritBeastForTowerFloor,
  loadSpiritsParity,
} from './spirits-config.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { settlePlayerState, utcDateString } from './player-state.js';
import { applyRewards, mergeRewards } from './rewards.js';

const P7_TABLE_FILE = 'p7-pve-towers.json';
const configCache = new Map<string, Promise<P7PveTowersConfig>>();

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
  }
  return value;
}

function validateConfigRefs(config: P7PveTowersConfig, tables: LoadedTables): void {
  const checkRewardList = (rewards: readonly Reward[], context: string) => {
    for (const r of rewards) {
      if (r.type === 'ITEM' && (!r.itemId || !tables.itemsById.has(r.itemId))) {
        throw new TableLoadError(`${context} 引用了不存在的道具: ${r.itemId ?? '<missing>'}`);
      }
    }
  };

  for (const floor of config.tower.floors) {
    for (const enemy of floor.enemies) {
      if (!tables.heroesById.has(enemy.heroId)) {
        throw new TableLoadError(`p7-pve-towers.json: 通天塔第 ${floor.floor} 层引用了不存在的武将 ${enemy.heroId}`);
      }
    }
    checkRewardList(floor.firstClearRewards, `通天塔第 ${floor.floor} 层首通奖励`);
    checkRewardList(floor.sweepRewards, `通天塔第 ${floor.floor} 层扫荡奖励`);
    for (const item of floor.chestPool) {
      checkRewardList([item.reward], `通天塔第 ${floor.floor} 层宝箱 ${item.id}`);
    }
  }

  for (const boss of config.sealDevil.bosses) {
    if (!tables.heroesById.has(boss.bossHeroId)) {
      throw new TableLoadError(`p7-pve-towers.json: 封魔 Boss ${boss.id} 引用了不存在的武将 ${boss.bossHeroId}`);
    }
    for (const wave of boss.waves) {
      for (const enemy of wave.enemies) {
        if (!tables.heroesById.has(enemy.heroId)) {
          throw new TableLoadError(`p7-pve-towers.json: 封魔 ${boss.id} 波次 ${wave.waveIndex} 引用了不存在的武将 ${enemy.heroId}`);
        }
      }
      checkRewardList(wave.clearRewards, `封魔 ${boss.id} 波次 ${wave.waveIndex} 奖励`);
    }
  }

  for (const tier of config.sealDevil.damageTiers) {
    checkRewardList(tier.rewards, `封魔伤害档位 ${tier.id} 奖励`);
  }

  for (const trial of config.trials.stages) {
    if (!tables.heroesById.has(trial.bossHeroId)) {
      throw new TableLoadError(`p7-pve-towers.json: 试炼 ${trial.id} 引用了不存在的武将 ${trial.bossHeroId}`);
    }
    for (const enemy of trial.enemies) {
      if (!tables.heroesById.has(enemy.heroId)) {
        throw new TableLoadError(`p7-pve-towers.json: 试炼 ${trial.id} 引用了不存在的武将 ${enemy.heroId}`);
      }
    }
    checkRewardList(trial.firstClearRewards, `试炼 ${trial.id} 首通奖励`);
    checkRewardList(trial.clearRewards, `试炼 ${trial.id} 通关奖励`);
  }
}

async function readAndParseP7Config(tables: LoadedTables): Promise<P7PveTowersConfig> {
  const primaryPath = path.join(tables.dir, P7_TABLE_FILE);
  const fallbackPath = path.resolve(SERVER_ROOT, DEFAULT_TABLES_DIR, P7_TABLE_FILE);

  let raw: string;
  try {
    raw = await readFile(primaryPath, 'utf8');
  } catch {
    try {
      raw = await readFile(fallbackPath, 'utf8');
    } catch (error) {
      throw new TableLoadError(`无法读取配置表 ${P7_TABLE_FILE}`, { cause: error });
    }
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new TableLoadError(`配置表 ${P7_TABLE_FILE} JSON 解析失败`, { cause: error });
  }

  const parsed = P7PveTowersConfigSchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 8)
      .map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`)
      .join('; ');
    throw new TableLoadError(`配置表 ${P7_TABLE_FILE} 校验失败: ${issues}`);
  }

  validateConfigRefs(parsed.data, tables);
  return deepFreeze(parsed.data);
}

/** 加载并缓存 Phase 7 PVE 配置表（随 LoadedTables.dir 隔离缓存）。 */
export async function loadP7PveTowersConfig(tables: LoadedTables): Promise<P7PveTowersConfig> {
  const cacheKey = tables.dir;
  let pending = configCache.get(cacheKey);
  if (!pending) {
    pending = readAndParseP7Config(tables).catch((err) => {
      configCache.delete(cacheKey);
      throw err;
    });
    configCache.set(cacheKey, pending);
  }
  return pending;
}

/* -------------------------------------------------------------------------- */
/* 数据仓库与日期规范化工具                                                     */
/* -------------------------------------------------------------------------- */

function parseIntArray(raw: string | null | undefined): number[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0);
  } catch {
    return [];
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

function createP7Repos(exec: DbExecutor) {
  const t = getP7PveTowersTables();
  return {
    tower: {
      findByPlayerId: async (playerId: string): Promise<PlayerP7TowerProgressRow | null> => {
        const rows = await exec.select().from(t.towerProgress).where(eq(t.towerProgress.playerId, playerId)).limit(1);
        return rows[0] ?? null;
      },
      upsert: async (row: typeof t.towerProgress.$inferInsert): Promise<void> => {
        const existing = await exec
          .select({ playerId: t.towerProgress.playerId })
          .from(t.towerProgress)
          .where(eq(t.towerProgress.playerId, row.playerId))
          .limit(1);
        if (existing.length > 0) {
          const { playerId: _id, ...patch } = row;
          await exec.update(t.towerProgress).set(patch).where(eq(t.towerProgress.playerId, row.playerId));
        } else {
          await exec.insert(t.towerProgress).values(row);
        }
      },
    },
    sealDevil: {
      findByPlayerId: async (playerId: string): Promise<PlayerP7SealDevilDailyRow | null> => {
        const rows = await exec.select().from(t.sealDevilDaily).where(eq(t.sealDevilDaily.playerId, playerId)).limit(1);
        return rows[0] ?? null;
      },
      upsert: async (row: typeof t.sealDevilDaily.$inferInsert): Promise<void> => {
        const existing = await exec
          .select({ playerId: t.sealDevilDaily.playerId })
          .from(t.sealDevilDaily)
          .where(eq(t.sealDevilDaily.playerId, row.playerId))
          .limit(1);
        if (existing.length > 0) {
          const { playerId: _id, ...patch } = row;
          await exec.update(t.sealDevilDaily).set(patch).where(eq(t.sealDevilDaily.playerId, row.playerId));
        } else {
          await exec.insert(t.sealDevilDaily).values(row);
        }
      },
    },
    trials: {
      listByPlayer: async (playerId: string): Promise<PlayerP7TrialProgressRow[]> =>
        exec.select().from(t.trialProgress).where(eq(t.trialProgress.playerId, playerId)),
      findByPlayerAndTrial: async (playerId: string, trialId: string): Promise<PlayerP7TrialProgressRow | null> => {
        const rows = await exec
          .select()
          .from(t.trialProgress)
          .where(and(eq(t.trialProgress.playerId, playerId), eq(t.trialProgress.trialId, trialId)))
          .limit(1);
        return rows[0] ?? null;
      },
      upsert: async (row: Omit<typeof t.trialProgress.$inferInsert, 'id'>): Promise<void> => {
        const existing = await exec
          .select({ id: t.trialProgress.id })
          .from(t.trialProgress)
          .where(and(eq(t.trialProgress.playerId, row.playerId), eq(t.trialProgress.trialId, row.trialId)))
          .limit(1);
        if (existing[0]) {
          await exec
            .update(t.trialProgress)
            .set({
              clearedAt: row.clearedAt,
              clears: row.clears,
              dateKey: row.dateKey,
              dailyAttempts: row.dailyAttempts,
              updatedAt: row.updatedAt,
            })
            .where(eq(t.trialProgress.id, existing[0].id));
        } else {
          await exec.insert(t.trialProgress).values(row);
        }
      },
    },
  };
}

interface NormalizedTowerState {
  maxClearedFloor: number;
  dateKey: string;
  dailyChallengesUsed: number;
  claimedChestFloors: number[];
  pendingChestFloor: number | null;
  removedChestItemIds: string[];
}

function normalizeTowerRow(row: PlayerP7TowerProgressRow | null, today: string): NormalizedTowerState {
  if (!row) {
    return {
      maxClearedFloor: 0,
      dateKey: today,
      dailyChallengesUsed: 0,
      claimedChestFloors: [],
      pendingChestFloor: null,
      removedChestItemIds: [],
    };
  }
  const sameDay = row.dateKey === today;
  return {
    maxClearedFloor: row.maxClearedFloor,
    dateKey: today,
    dailyChallengesUsed: sameDay ? row.dailyChallengesUsed : 0,
    claimedChestFloors: parseIntArray(row.claimedChestFloorsJson),
    pendingChestFloor: row.pendingChestFloor ?? null,
    removedChestItemIds: parseStringArray(row.removedChestItemIdsJson),
  };
}

interface NormalizedSealDevilState {
  dateKey: string;
  challengesUsed: number;
  inspireStacks: number;
  dailyDamageTotal: number;
  claimedTierIds: string[];
}

function normalizeSealDevilRow(row: PlayerP7SealDevilDailyRow | null, today: string): NormalizedSealDevilState {
  if (!row || row.dateKey !== today) {
    return {
      dateKey: today,
      challengesUsed: 0,
      inspireStacks: 0,
      dailyDamageTotal: 0,
      claimedTierIds: [],
    };
  }
  return {
    dateKey: today,
    challengesUsed: row.challengesUsed,
    inspireStacks: row.inspireStacks,
    dailyDamageTotal: row.dailyDamageTotal,
    claimedTierIds: parseStringArray(row.claimedTierIdsJson),
  };
}

/* -------------------------------------------------------------------------- */
/* 视图投影组装                                                                 */
/* -------------------------------------------------------------------------- */

function toEnemyViews(enemies: readonly P7EnemyUnit[], tables: LoadedTables): P7EnemyView[] {
  return enemies
    .slice()
    .sort((a, b) => a.slot - b.slot)
    .map((enemy) => {
      const hero = tables.heroesById.get(enemy.heroId);
      return {
        heroId: enemy.heroId,
        level: enemy.level,
        slot: enemy.slot,
        star: enemy.star,
        name: hero?.name ?? enemy.heroId,
        title: hero?.title ?? '守关敌将',
        faction: hero?.faction ?? 'QUN',
        heroClass: hero?.heroClass ?? 'WARRIOR',
        quality: hero?.quality ?? 'GOLD',
      };
    });
}

function buildTowerView(config: P7PveTowersConfig, tables: LoadedTables, state: NormalizedTowerState): TowerStateView {
  const claimedSet = new Set(state.claimedChestFloors);
  const totalFloors = config.tower.floors.length;
  const currentFloor = Math.min(totalFloors, state.maxClearedFloor + 1);

  const floors: TowerFloorView[] = config.tower.floors.map((floor) => ({
    floor: floor.floor,
    towerIndex: floor.towerIndex,
    towerName: floor.towerName,
    name: floor.name,
    recommendedPower: floor.recommendedPower,
    staminaCost: floor.staminaCost,
    enemies: toEnemyViews(floor.enemies, tables),
    firstClearRewards: floor.firstClearRewards.map((r) => ({ ...r })),
    sweepRewards: floor.sweepRewards.map((r) => ({ ...r })),
    hasChest: floor.chestPool.length > 0,
    chestPool: floor.chestPool.map((item) => ({ ...item, reward: { ...item.reward } })),
    cleared: floor.floor <= state.maxClearedFloor,
    chestClaimed: claimedSet.has(floor.floor),
    unlocked: floor.floor <= state.maxClearedFloor + 1,
  }));

  return {
    maxClearedFloor: state.maxClearedFloor,
    currentFloor,
    dailyChallengesUsed: state.dailyChallengesUsed,
    dailyChallengesLimit: config.tower.dailyFreeChallenges,
    sweepStaminaCost: config.tower.sweepStaminaCost,
    removeCostGoldByCount: [...config.tower.removeCostGoldByCount],
    claimedChestFloors: [...state.claimedChestFloors].sort((a, b) => a - b),
    pendingChestFloor: state.pendingChestFloor,
    removedChestItemIds: [...state.removedChestItemIds],
    towers: config.tower.towers.map((t) => ({ ...t })),
    floors,
  };
}

function buildSealDevilView(
  config: P7PveTowersConfig,
  tables: LoadedTables,
  state: NormalizedSealDevilState,
  playerLevel: number,
): SealDevilStateView {
  const claimedSet = new Set(state.claimedTierIds);
  const bosses: SealDevilBossView[] = config.sealDevil.bosses.map((boss) => {
    const bossHero = tables.heroesById.get(boss.bossHeroId);
    return {
      id: boss.id,
      stageOrder: boss.stageOrder,
      name: boss.name,
      title: boss.title,
      bossHeroId: boss.bossHeroId,
      bossName: bossHero?.name ?? boss.name,
      unlockLevel: boss.unlockLevel,
      unlocked: playerLevel >= boss.unlockLevel,
      description: boss.description,
      waves: boss.waves.map((wave) => ({
        waveIndex: wave.waveIndex,
        difficulty: wave.difficulty,
        name: wave.name,
        recommendedPower: wave.recommendedPower,
        staminaCost: wave.staminaCost,
        enemies: toEnemyViews(wave.enemies, tables),
        clearRewards: wave.clearRewards.map((r) => ({ ...r })),
      })),
    };
  });

  const damageTiers: SealDevilDamageTierView[] = config.sealDevil.damageTiers.map((tier) => ({
    id: tier.id,
    minDamage: tier.minDamage,
    label: tier.label,
    rewards: tier.rewards.map((r) => ({ ...r })),
    reached: state.dailyDamageTotal >= tier.minDamage,
    claimed: claimedSet.has(tier.id),
  }));

  return {
    date: state.dateKey,
    challengesUsed: state.challengesUsed,
    challengesLimit: config.sealDevil.dailyChallenges,
    inspireStacks: state.inspireStacks,
    inspireMaxStacks: config.sealDevil.inspireMaxStacks,
    inspireCostGold: config.sealDevil.inspireCostGold,
    inspireAtkPctPerStack: config.sealDevil.inspireAtkPctPerStack,
    dailyDamageTotal: state.dailyDamageTotal,
    claimedTierIds: [...state.claimedTierIds],
    bosses,
    damageTiers,
  };
}

function buildTrialsView(
  config: P7PveTowersConfig,
  tables: LoadedTables,
  progressRows: readonly PlayerP7TrialProgressRow[],
  today: string,
): TrialsStateView {
  const byTrialId = new Map(progressRows.map((r) => [r.trialId, r]));
  const stages: TrialStageView[] = config.trials.stages.map((stage: TrialStageConfig) => {
    const row = byTrialId.get(stage.id);
    const bossHero = tables.heroesById.get(stage.bossHeroId);
    const dailyUsed = row && row.dateKey === today ? row.dailyAttempts : 0;
    return {
      id: stage.id,
      index: stage.index,
      name: stage.name,
      category: stage.category,
      difficulty: stage.difficulty,
      bossHeroId: stage.bossHeroId,
      bossName: bossHero?.name ?? stage.name,
      recommendedLevel: stage.recommendedLevel,
      recommendedPower: stage.recommendedPower,
      staminaCost: stage.staminaCost,
      dailyLimit: stage.dailyLimit,
      dailyUsed,
      cleared: Boolean(row && row.clearedAt !== null),
      clears: row?.clears ?? 0,
      enemies: toEnemyViews(stage.enemies, tables),
      firstClearRewards: stage.firstClearRewards.map((r) => ({ ...r })),
      clearRewards: stage.clearRewards.map((r) => ({ ...r })),
      description: stage.description,
    };
  });
  return { date: today, stages };
}

/* -------------------------------------------------------------------------- */
/* 通用玩家消耗与战斗加载辅助                                                   */
/* -------------------------------------------------------------------------- */

async function chargeGold(
  repos: Repositories,
  playerId: string,
  goldCost: number,
  now: number,
  consumeMeta?: { productKind: string; productRefId: string; idempotencyKey?: string },
): Promise<void> {
  if (goldCost <= 0) return;
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.gold < goldCost) {
    throw appError('INSUFFICIENT_RESOURCES', `元宝不足（需要 ${goldCost}，当前 ${player.gold}）`, {
      resource: 'GOLD',
      required: goldCost,
      available: player.gold,
    });
  }
  await repos.players.update(playerId, { gold: player.gold - goldCost, updatedAt: now });
  await repos.p97Consume.recordGold(playerId, {
    amount: goldCost,
    productKind: consumeMeta?.productKind ?? 'p7_pve_tower',
    productRefId: consumeMeta?.productRefId ?? '',
    idempotencyKey: consumeMeta?.idempotencyKey ?? `p97-consume:p7-pve:${randomUUID()}`,
    now,
  });
}

async function consumeStamina(repos: Repositories, playerId: string, staminaCost: number, now: number): Promise<void> {
  if (staminaCost <= 0) return;
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.stamina < staminaCost) {
    throw appError('STAMINA_INSUFFICIENT', '粮草不足，无法出征', {
      required: staminaCost,
      current: player.stamina,
    });
  }
  const startedFromFull = player.stamina >= player.maxStamina;
  await repos.players.update(playerId, {
    stamina: player.stamina - staminaCost,
    ...(startedFromFull ? { lastStaminaAt: now } : {}),
    updatedAt: now,
  });
}

async function loadPlayerUnits(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  atkMultiplier = 1,
): Promise<{ units: BattleUnitSnapshot[]; spiritBeast?: BattleSpiritBeastSnapshot }> {
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const ctx = await loadPlayerBattleContext(repos, tables, playerId, techSpirit, { fairyId: player.fairyId ?? null });
  if (ctx.units.length === 0) {
    throw appError('FORMATION_INVALID', '请先布阵再发起挑战');
  }
  const units =
    atkMultiplier === 1
      ? ctx.units
      : ctx.units.map((unit) => ({
          ...unit,
          atk: Math.max(1, Math.round(unit.atk * atkMultiplier)),
        }));
  return {
    units,
    ...(ctx.spiritBeast ? { spiritBeast: ctx.spiritBeast } : {}),
  };
}

function weightedPickChestItem(pool: readonly TowerChestItem[], seed: number): TowerChestItem {
  if (pool.length === 0) {
    throw appError('INTERNAL_ERROR', '宝箱抽奖池为空');
  }
  const totalWeight = pool.reduce((sum, item) => sum + item.weight, 0);
  const rng = createSeededRng(seed);
  let roll = rng.next() * totalWeight;
  for (const item of pool) {
    roll -= item.weight;
    if (roll <= 0) return item;
  }
  return pool[pool.length - 1]!;
}

/* -------------------------------------------------------------------------- */
/* 1. 总览查询                                                                 */
/* -------------------------------------------------------------------------- */

export async function getP7PveTowersState(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<P7PveTowersStateResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const today = utcDateString(now);
  const p7Repos = createP7Repos(exec);
  const [towerRow, sealRow, trialRows] = await Promise.all([
    p7Repos.tower.findByPlayerId(playerId),
    p7Repos.sealDevil.findByPlayerId(playerId),
    p7Repos.trials.listByPlayer(playerId),
  ]);

  const towerState = normalizeTowerRow(towerRow, today);
  const sealState = normalizeSealDevilRow(sealRow, today);

  return {
    date: today,
    tower: buildTowerView(config, tables, towerState),
    sealDevil: buildSealDevilView(config, tables, sealState, player.level),
    trials: buildTrialsView(config, tables, trialRows, today),
  };
}

/* -------------------------------------------------------------------------- */
/* 2. 通天塔：挑战 / 一键扫荡 / 宝箱剔除与抽奖                                    */
/* -------------------------------------------------------------------------- */

function findTowerFloor(config: P7PveTowersConfig, floorNumber: number): TowerFloorConfig {
  const floor = config.tower.floors.find((item) => item.floor === floorNumber);
  if (!floor) throw appError('NOT_FOUND', `通天塔不存在第 ${floorNumber} 层`, { floor: floorNumber });
  return floor;
}

export async function challengeTowerFloor(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  floorNumber: number,
  now: number,
  seed: number,
): Promise<P7TowerChallengeResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const config = await loadP7PveTowersConfig(tables);
  const floorCfg = findTowerFloor(config, floorNumber);
  const today = utcDateString(now);
  const p7Repos = createP7Repos(exec);

  const state = normalizeTowerRow(await p7Repos.tower.findByPlayerId(playerId), today);
  if (floorNumber > state.maxClearedFloor + 1) {
    throw appError('STAGE_LOCKED', `请先通关第 ${state.maxClearedFloor + 1} 层`, {
      requiredFloor: state.maxClearedFloor + 1,
    });
  }
  if (state.dailyChallengesUsed >= config.tower.dailyFreeChallenges) {
    throw appError('CONFLICT', '今日通天塔挑战次数已用完', {
      used: state.dailyChallengesUsed,
      limit: config.tower.dailyFreeChallenges,
    });
  }

  await consumeStamina(repos, playerId, floorCfg.staminaCost, now);
  const { units: playerUnits, spiritBeast: playerBeast } = await loadPlayerUnits(repos, tables, playerId);
  const enemyUnits = buildEnemyUnits(floorCfg.enemies, tables);
  const parity = await loadSpiritsParity(tables.dir);
  const enemyBeast = buildEnemySpiritBeastForTowerFloor(parity, floorNumber);
  const battleReport = simulateBattle({
    mode: 'PVE',
    seed,
    units: [...playerUnits, ...enemyUnits],
    ...(playerBeast || enemyBeast
      ? {
          spiritBeasts: {
            ...(playerBeast ? { PLAYER: playerBeast } : {}),
            ...(enemyBeast ? { ENEMY: enemyBeast } : {}),
          },
        }
      : {}),
  });

  const won = battleReport.summary.winnerSide === 'PLAYER';
  const firstClear = won && floorNumber > state.maxClearedFloor;
  const rewards = won ? (firstClear ? floorCfg.firstClearRewards : floorCfg.sweepRewards).map((r) => ({ ...r })) : [];

  const nextState: NormalizedTowerState = {
    ...state,
    dailyChallengesUsed: state.dailyChallengesUsed + 1,
    maxClearedFloor: firstClear ? floorNumber : state.maxClearedFloor,
  };

  let chestUnlocked = false;
  if (won && floorCfg.chestPool.length > 0 && !nextState.claimedChestFloors.includes(floorNumber)) {
    chestUnlocked = true;
    if (nextState.pendingChestFloor !== floorNumber) {
      nextState.pendingChestFloor = floorNumber;
      nextState.removedChestItemIds = [];
    }
  }

  await p7Repos.tower.upsert({
    playerId,
    maxClearedFloor: nextState.maxClearedFloor,
    dateKey: today,
    dailyChallengesUsed: nextState.dailyChallengesUsed,
    claimedChestFloorsJson: JSON.stringify(nextState.claimedChestFloors),
    pendingChestFloor: nextState.pendingChestFloor,
    removedChestItemIdsJson: JSON.stringify(nextState.removedChestItemIds),
    updatedAt: now,
  });

  if (rewards.length > 0) {
    await applyRewards(repos, tables, playerId, rewards, now);
  }
  const playerState: PlayerStateResponse = await settlePlayerState(repos, tables, playerId, now);

  return {
    floor: floorNumber,
    won,
    firstClear,
    chestUnlocked,
    battleReport,
    rewards,
    tower: buildTowerView(config, tables, nextState),
    playerState,
  };
}

export async function sweepTower(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  toFloor: number | undefined,
  now: number,
): Promise<P7TowerSweepResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const config = await loadP7PveTowersConfig(tables);
  const today = utcDateString(now);
  const p7Repos = createP7Repos(exec);

  const state = normalizeTowerRow(await p7Repos.tower.findByPlayerId(playerId), today);
  if (state.maxClearedFloor <= 0) {
    throw appError('PREREQUISITE_NOT_MET', '请先至少通关通天塔第 1 层再扫荡');
  }
  const targetFloor = toFloor ?? state.maxClearedFloor;
  if (targetFloor > state.maxClearedFloor) {
    throw appError('STAGE_LOCKED', `第 ${targetFloor} 层尚未通关，无法扫荡`, {
      maxClearedFloor: state.maxClearedFloor,
    });
  }
  if (state.dailyChallengesUsed >= config.tower.dailyFreeChallenges) {
    throw appError('CONFLICT', '今日通天塔挑战次数已用完', {
      used: state.dailyChallengesUsed,
      limit: config.tower.dailyFreeChallenges,
    });
  }

  await consumeStamina(repos, playerId, config.tower.sweepStaminaCost, now);

  const sweptFloors: number[] = [];
  const rawRewards: Reward[] = [];
  for (let fl = 1; fl <= targetFloor; fl += 1) {
    const floorCfg = findTowerFloor(config, fl);
    sweptFloors.push(fl);
    rawRewards.push(...floorCfg.sweepRewards);
  }
  const merged = mergeRewards(rawRewards);

  const nextState: NormalizedTowerState = {
    ...state,
    dailyChallengesUsed: state.dailyChallengesUsed + 1,
  };

  await p7Repos.tower.upsert({
    playerId,
    maxClearedFloor: nextState.maxClearedFloor,
    dateKey: today,
    dailyChallengesUsed: nextState.dailyChallengesUsed,
    claimedChestFloorsJson: JSON.stringify(nextState.claimedChestFloors),
    pendingChestFloor: nextState.pendingChestFloor,
    removedChestItemIdsJson: JSON.stringify(nextState.removedChestItemIds),
    updatedAt: now,
  });

  if (merged.length > 0) {
    await applyRewards(repos, tables, playerId, merged, now);
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);

  return {
    sweptFloors,
    rewards: merged,
    tower: buildTowerView(config, tables, nextState),
    playerState,
  };
}

export async function removeTowerChestItem(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  floorNumber: number,
  itemId: string,
  now: number,
): Promise<P7TowerLotteryRemoveResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const config = await loadP7PveTowersConfig(tables);
  const floorCfg = findTowerFloor(config, floorNumber);
  const today = utcDateString(now);
  const p7Repos = createP7Repos(exec);

  if (floorCfg.chestPool.length === 0) {
    throw appError('NOT_FOUND', `通天塔第 ${floorNumber} 层没有宝箱抽奖池`);
  }
  const state = normalizeTowerRow(await p7Repos.tower.findByPlayerId(playerId), today);
  if (floorNumber > state.maxClearedFloor) {
    throw appError('STAGE_LOCKED', `请先通关第 ${floorNumber} 层再开启宝箱`);
  }
  if (state.claimedChestFloors.includes(floorNumber)) {
    throw appError('CONFLICT', `第 ${floorNumber} 层宝箱已领取`);
  }

  const targetItem = floorCfg.chestPool.find((item) => item.id === itemId);
  if (!targetItem) {
    throw appError('NOT_FOUND', `奖池中不存在物品 ${itemId}`);
  }

  const currentRemoved = state.pendingChestFloor === floorNumber ? [...state.removedChestItemIds] : [];
  if (currentRemoved.includes(itemId)) {
    throw appError('CONFLICT', '该奖池项已被剔除');
  }
  const remainingCount = floorCfg.chestPool.filter((item) => !currentRemoved.includes(item.id)).length;
  if (remainingCount <= 1) {
    throw appError('CONFLICT', '宝箱至少保留 1 件战利品用于抽取');
  }

  const costIndex = Math.min(currentRemoved.length, config.tower.removeCostGoldByCount.length - 1);
  const goldCost = config.tower.removeCostGoldByCount[costIndex] ?? 0;
  await chargeGold(repos, playerId, goldCost, now, {
    productKind: 'p7_tower_chest_remove',
    productRefId: `floor:${floorNumber}:item:${itemId}`,
  });

  const nextRemoved = [...currentRemoved, itemId];
  const nextState: NormalizedTowerState = {
    ...state,
    pendingChestFloor: floorNumber,
    removedChestItemIds: nextRemoved,
  };

  await p7Repos.tower.upsert({
    playerId,
    maxClearedFloor: nextState.maxClearedFloor,
    dateKey: today,
    dailyChallengesUsed: nextState.dailyChallengesUsed,
    claimedChestFloorsJson: JSON.stringify(nextState.claimedChestFloors),
    pendingChestFloor: nextState.pendingChestFloor,
    removedChestItemIdsJson: JSON.stringify(nextState.removedChestItemIds),
    updatedAt: now,
  });

  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    floor: floorNumber,
    removedItemId: itemId,
    goldCost,
    tower: buildTowerView(config, tables, nextState),
    playerState,
  };
}

export async function drawTowerChest(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  floorNumber: number,
  now: number,
  seed: number,
): Promise<P7TowerLotteryDrawResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const config = await loadP7PveTowersConfig(tables);
  const floorCfg = findTowerFloor(config, floorNumber);
  const today = utcDateString(now);
  const p7Repos = createP7Repos(exec);

  if (floorCfg.chestPool.length === 0) {
    throw appError('NOT_FOUND', `通天塔第 ${floorNumber} 层没有宝箱抽奖池`);
  }
  const state = normalizeTowerRow(await p7Repos.tower.findByPlayerId(playerId), today);
  if (floorNumber > state.maxClearedFloor) {
    throw appError('STAGE_LOCKED', `请先通关第 ${floorNumber} 层再开启宝箱`);
  }
  if (state.claimedChestFloors.includes(floorNumber)) {
    throw appError('CONFLICT', `第 ${floorNumber} 层宝箱已领取`);
  }

  const removedIds = state.pendingChestFloor === floorNumber ? new Set(state.removedChestItemIds) : new Set<string>();
  const candidates = floorCfg.chestPool.filter((item) => !removedIds.has(item.id));
  const poolToRoll = candidates.length > 0 ? candidates : floorCfg.chestPool;
  const drawn = weightedPickChestItem(poolToRoll, seed);
  const rewards = [{ ...drawn.reward }];

  const nextClaimed = [...state.claimedChestFloors, floorNumber];
  const nextState: NormalizedTowerState = {
    ...state,
    claimedChestFloors: nextClaimed,
    pendingChestFloor: state.pendingChestFloor === floorNumber ? null : state.pendingChestFloor,
    removedChestItemIds: state.pendingChestFloor === floorNumber ? [] : state.removedChestItemIds,
  };

  await p7Repos.tower.upsert({
    playerId,
    maxClearedFloor: nextState.maxClearedFloor,
    dateKey: today,
    dailyChallengesUsed: nextState.dailyChallengesUsed,
    claimedChestFloorsJson: JSON.stringify(nextState.claimedChestFloors),
    pendingChestFloor: nextState.pendingChestFloor,
    removedChestItemIdsJson: JSON.stringify(nextState.removedChestItemIds),
    updatedAt: now,
  });

  await applyRewards(repos, tables, playerId, rewards, now);
  const playerState = await settlePlayerState(repos, tables, playerId, now);

  return {
    floor: floorNumber,
    drawnItem: { ...drawn, reward: { ...drawn.reward } },
    rewards,
    tower: buildTowerView(config, tables, nextState),
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 3. 封魔 / 降魔：鼓舞 / 挑战波次 / 伤害累计领奖                                */
/* -------------------------------------------------------------------------- */

export async function inspireSealDevil(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<P7SealDevilInspireResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const config = await loadP7PveTowersConfig(tables);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const today = utcDateString(now);
  const p7Repos = createP7Repos(exec);
  const state = normalizeSealDevilRow(await p7Repos.sealDevil.findByPlayerId(playerId), today);

  if (state.inspireStacks >= config.sealDevil.inspireMaxStacks) {
    throw appError('CONFLICT', `今日封魔鼓舞已达上限 ${config.sealDevil.inspireMaxStacks} 层`);
  }
  const goldCost = config.sealDevil.inspireCostGold;
  await chargeGold(repos, playerId, goldCost, now, {
    productKind: 'p7_seal_devil_inspire',
    productRefId: `stack:${state.inspireStacks + 1}`,
  });

  const nextState: NormalizedSealDevilState = {
    ...state,
    inspireStacks: state.inspireStacks + 1,
  };
  await p7Repos.sealDevil.upsert({
    playerId,
    dateKey: today,
    challengesUsed: nextState.challengesUsed,
    inspireStacks: nextState.inspireStacks,
    dailyDamageTotal: nextState.dailyDamageTotal,
    claimedTierIdsJson: JSON.stringify(nextState.claimedTierIds),
    updatedAt: now,
  });

  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    inspireStacks: nextState.inspireStacks,
    goldCost,
    sealDevil: buildSealDevilView(config, tables, nextState, playerState.player.level),
    playerState,
  };
}

export async function challengeSealDevil(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  bossId: string,
  waveIndex: number,
  now: number,
  seed: number,
): Promise<P7SealDevilChallengeResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const config = await loadP7PveTowersConfig(tables);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const boss = config.sealDevil.bosses.find((b) => b.id === bossId);
  if (!boss) throw appError('NOT_FOUND', `封魔首领不存在: ${bossId}`, { bossId });
  if (player.level < boss.unlockLevel) {
    throw appError('PREREQUISITE_NOT_MET', `需要主角 Lv.${boss.unlockLevel} 解锁「${boss.name}」`, {
      requiredLevel: boss.unlockLevel,
      currentLevel: player.level,
    });
  }
  const wave = boss.waves.find((w) => w.waveIndex === waveIndex);
  if (!wave) throw appError('NOT_FOUND', `封魔波次不存在: ${waveIndex}`, { bossId, waveIndex });

  const today = utcDateString(now);
  const p7Repos = createP7Repos(exec);
  const state = normalizeSealDevilRow(await p7Repos.sealDevil.findByPlayerId(playerId), today);
  if (state.challengesUsed >= config.sealDevil.dailyChallenges) {
    throw appError('CONFLICT', '今日封魔挑战次数已用完', {
      used: state.challengesUsed,
      limit: config.sealDevil.dailyChallenges,
    });
  }

  await consumeStamina(repos, playerId, wave.staminaCost, now);

  const atkMultiplier = 1 + (state.inspireStacks * config.sealDevil.inspireAtkPctPerStack) / 100;
  const { units: playerUnits, spiritBeast: playerBeast } = await loadPlayerUnits(repos, tables, playerId, atkMultiplier);
  const enemyUnits = buildEnemyUnits(wave.enemies, tables);
  const battleReport = simulateBattle({
    mode: 'PVE',
    seed,
    units: [...playerUnits, ...enemyUnits],
    ...(playerBeast ? { spiritBeasts: { PLAYER: playerBeast } } : {}),
  });

  const won = battleReport.summary.winnerSide === 'PLAYER';
  const damageDealt = Math.max(0, Math.round(battleReport.summary.playerTotalDamage));
  const rewards = won ? wave.clearRewards.map((r) => ({ ...r })) : [];

  const nextState: NormalizedSealDevilState = {
    ...state,
    challengesUsed: state.challengesUsed + 1,
    dailyDamageTotal: state.dailyDamageTotal + damageDealt,
  };

  await p7Repos.sealDevil.upsert({
    playerId,
    dateKey: today,
    challengesUsed: nextState.challengesUsed,
    inspireStacks: nextState.inspireStacks,
    dailyDamageTotal: nextState.dailyDamageTotal,
    claimedTierIdsJson: JSON.stringify(nextState.claimedTierIds),
    updatedAt: now,
  });

  if (rewards.length > 0) {
    await applyRewards(repos, tables, playerId, rewards, now);
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);

  return {
    bossId,
    waveIndex,
    won,
    damageDealt,
    dailyDamageTotal: nextState.dailyDamageTotal,
    battleReport,
    rewards,
    sealDevil: buildSealDevilView(config, tables, nextState, playerState.player.level),
    playerState,
  };
}

export async function claimSealDevilTier(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  tierId: string,
  now: number,
): Promise<P7SealDevilClaimResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const config = await loadP7PveTowersConfig(tables);
  const tier = config.sealDevil.damageTiers.find((t) => t.id === tierId);
  if (!tier) throw appError('NOT_FOUND', `封魔伤害档位不存在: ${tierId}`, { tierId });

  const today = utcDateString(now);
  const p7Repos = createP7Repos(exec);
  const state = normalizeSealDevilRow(await p7Repos.sealDevil.findByPlayerId(playerId), today);

  if (state.claimedTierIds.includes(tierId)) {
    throw appError('CONFLICT', '该档位奖励今日已领取', { tierId });
  }
  if (state.dailyDamageTotal < tier.minDamage) {
    throw appError('PREREQUISITE_NOT_MET', `今日封魔累计伤害未达到 ${tier.minDamage}`, {
      requiredDamage: tier.minDamage,
      currentDamage: state.dailyDamageTotal,
    });
  }

  const rewards = tier.rewards.map((r) => ({ ...r }));
  const nextState: NormalizedSealDevilState = {
    ...state,
    claimedTierIds: [...state.claimedTierIds, tierId],
  };

  await p7Repos.sealDevil.upsert({
    playerId,
    dateKey: today,
    challengesUsed: nextState.challengesUsed,
    inspireStacks: nextState.inspireStacks,
    dailyDamageTotal: nextState.dailyDamageTotal,
    claimedTierIdsJson: JSON.stringify(nextState.claimedTierIds),
    updatedAt: now,
  });

  await applyRewards(repos, tables, playerId, rewards, now);
  const playerState = await settlePlayerState(repos, tables, playerId, now);

  return {
    tierId,
    rewards,
    sealDevil: buildSealDevilView(config, tables, nextState, playerState.player.level),
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 4. 精英试炼副本：挑战与每日次数控制                                           */
/* -------------------------------------------------------------------------- */

export async function challengeTrial(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  trialId: string,
  now: number,
  seed: number,
): Promise<P7TrialChallengeResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const config = await loadP7PveTowersConfig(tables);
  const stage = config.trials.stages.find((s) => s.id === trialId);
  if (!stage) throw appError('NOT_FOUND', `试炼关卡不存在: ${trialId}`, { trialId });

  const today = utcDateString(now);
  const p7Repos = createP7Repos(exec);
  const existing = await p7Repos.trials.findByPlayerAndTrial(playerId, trialId);
  const dailyUsed = existing && existing.dateKey === today ? existing.dailyAttempts : 0;

  if (dailyUsed >= stage.dailyLimit) {
    throw appError('CONFLICT', `今日「${stage.name}」挑战次数已达上限（${stage.dailyLimit} 次）`, {
      trialId,
      dailyUsed,
      dailyLimit: stage.dailyLimit,
    });
  }

  await consumeStamina(repos, playerId, stage.staminaCost, now);
  const { units: playerUnits, spiritBeast: playerBeast } = await loadPlayerUnits(repos, tables, playerId);
  const enemyUnits = buildEnemyUnits(stage.enemies, tables);
  const battleReport = simulateBattle({
    mode: 'PVE',
    seed,
    units: [...playerUnits, ...enemyUnits],
    ...(playerBeast ? { spiritBeasts: { PLAYER: playerBeast } } : {}),
  });

  const won = battleReport.summary.winnerSide === 'PLAYER';
  const firstClear = won && (!existing || existing.clearedAt === null);
  const rewards = won
    ? mergeRewards([
        ...(firstClear ? stage.firstClearRewards : []),
        ...stage.clearRewards,
      ])
    : [];

  await p7Repos.trials.upsert({
    playerId,
    trialId,
    clearedAt: existing?.clearedAt ?? (won ? now : null),
    clears: (existing?.clears ?? 0) + (won ? 1 : 0),
    dateKey: today,
    dailyAttempts: dailyUsed + 1,
    updatedAt: now,
  });

  if (rewards.length > 0) {
    await applyRewards(repos, tables, playerId, rewards, now);
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const allRows = await p7Repos.trials.listByPlayer(playerId);

  return {
    trialId,
    won,
    firstClear,
    battleReport,
    rewards,
    trials: buildTrialsView(config, tables, allRows, today),
    playerState,
  };
}
