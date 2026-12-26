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
import { randomBytes, randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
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
  type P7SealDevilGroupClaimResponse,
  type P7SealDevilGroupCreateRequest,
  type P7SealDevilGroupFightResponse,
  type P7SealDevilGroupInviteResponse,
  type P7SealDevilGroupJoinRequest,
  type P7SealDevilGroupLeaveResponse,
  type P7SealDevilGroupListResponse,
  type P7SealDevilGroupResponse,
  type P7SealDevilGroupSetGenRequest,
  type P7SealDevilGroupSettleResponse,
  type P7SealDevilInspireResponse,
  type P7TowerChallengeResponse,
  type P7TowerLotteryDrawResponse,
  type P7TowerLotteryRemoveResponse,
  type P7TowerSweepResponse,
  type P7TrialChallengeResponse,
  type SealDevilBossView,
  type SealDevilDamageTierView,
  type SealDevilGroupDetail,
  type SealDevilGroupMemberView,
  type SealDevilGroupStatus,
  type SealDevilGroupSummary,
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
  type P7SealDevilGroupRow,
  type P7SealDevilMemberRow,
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
  for (const rankReward of config.sealDevil.group.rankRewards) {
    checkRewardList(rankReward.rewards, `封魔组队第 ${rankReward.rank} 名奖励`);
  }
  checkRewardList(config.sealDevil.group.bossClearBonus, '封魔组队 Boss 通关奖励');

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
    sealGroups: {
      insert: async (row: typeof t.sealDevilGroups.$inferInsert): Promise<void> => {
        await exec.insert(t.sealDevilGroups).values(row);
      },
      findById: async (id: string): Promise<P7SealDevilGroupRow | null> => {
        const rows = await exec.select().from(t.sealDevilGroups).where(eq(t.sealDevilGroups.id, id)).limit(1);
        return rows[0] ?? null;
      },
      findByInviteCode: async (inviteCode: string): Promise<P7SealDevilGroupRow | null> => {
        const rows = await exec
          .select()
          .from(t.sealDevilGroups)
          .where(eq(t.sealDevilGroups.inviteCode, inviteCode))
          .limit(1);
        return rows[0] ?? null;
      },
      listPublicToday: async (today: string, limit: number): Promise<P7SealDevilGroupRow[]> =>
        exec
          .select()
          .from(t.sealDevilGroups)
          .where(and(eq(t.sealDevilGroups.isPublic, 1), eq(t.sealDevilGroups.dateKey, today)))
          .orderBy(desc(t.sealDevilGroups.createdAt))
          .limit(limit),
      update: async (
        id: string,
        patch: Partial<typeof t.sealDevilGroups.$inferInsert>,
      ): Promise<void> => {
        await exec.update(t.sealDevilGroups).set(patch).where(eq(t.sealDevilGroups.id, id));
      },
      deleteById: async (id: string): Promise<void> => {
        await exec.delete(t.sealDevilGroups).where(eq(t.sealDevilGroups.id, id));
      },
    },
    sealMembers: {
      insert: async (row: typeof t.sealDevilMembers.$inferInsert): Promise<void> => {
        await exec.insert(t.sealDevilMembers).values(row);
      },
      listByGroup: async (groupId: string): Promise<P7SealDevilMemberRow[]> =>
        exec
          .select()
          .from(t.sealDevilMembers)
          .where(eq(t.sealDevilMembers.groupId, groupId))
          .orderBy(t.sealDevilMembers.id),
      updateById: async (
        id: number,
        patch: Partial<typeof t.sealDevilMembers.$inferInsert>,
      ): Promise<void> => {
        await exec.update(t.sealDevilMembers).set(patch).where(eq(t.sealDevilMembers.id, id));
      },
      deleteById: async (id: number): Promise<void> => {
        await exec.delete(t.sealDevilMembers).where(eq(t.sealDevilMembers.id, id));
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
/* 3.1 36 封魔 · 多人组队开房协作副本                                           */
/* -------------------------------------------------------------------------- */

type P7SealGroupRepos = ReturnType<typeof createP7Repos>;

function generateSealInviteCode(): string {
  return randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
}

function resolveSealGroupBossWave(
  config: P7PveTowersConfig,
  bossId: string,
  waveIndex: number,
): {
  boss: P7PveTowersConfig['sealDevil']['bosses'][number];
  wave: P7PveTowersConfig['sealDevil']['bosses'][number]['waves'][number];
} {
  const boss = config.sealDevil.bosses.find((b) => b.id === bossId);
  if (!boss) throw appError('NOT_FOUND', `封魔首领不存在: ${bossId}`, { bossId });
  const wave = boss.waves.find((w) => w.waveIndex === waveIndex);
  if (!wave) throw appError('NOT_FOUND', `封魔波次不存在: ${waveIndex}`, { bossId, waveIndex });
  return { boss, wave };
}

/** 房间状态投影：存储状态 waiting 时，若全员已准备则展示为 ready。 */
function sealGroupStatus(group: P7SealDevilGroupRow, members: readonly P7SealDevilMemberRow[]): SealDevilGroupStatus {
  if (group.status === 'settled') return 'settled';
  if (group.status === 'fighting') return 'fighting';
  if (group.status === 'waiting' && members.length > 0 && members.every((m) => m.isReady === 1)) return 'ready';
  return 'waiting';
}

function sealContribution(member: Pick<P7SealDevilMemberRow, 'damageTotal'>, config: P7PveTowersConfig): number {
  return Math.floor((member.damageTotal * config.sealDevil.group.contributionWeightPct) / 100);
}

/** 结算奖励 = 名次奖励 + （Boss 血量归零时的）全队通关奖励，经 mergeRewards 合并同类项。 */
function computeSealMemberRewards(
  config: P7PveTowersConfig,
  group: P7SealDevilGroupRow,
  member: Pick<P7SealDevilMemberRow, 'rank' | 'damageTotal'>,
): Reward[] {
  if (member.rank === null || member.damageTotal <= 0) return [];
  const rankCfg = config.sealDevil.group.rankRewards.find((r) => r.rank === member.rank);
  const list: Reward[] = [];
  if (rankCfg) list.push(...rankCfg.rewards.map((r) => ({ ...r })));
  if (group.bossHp === 0) list.push(...config.sealDevil.group.bossClearBonus.map((r) => ({ ...r })));
  return list.length > 0 ? mergeRewards(list) : [];
}

/** 名次按贡献值降序（同贡献比累计伤害，再比入队时间/成员 id），仅造成伤害的参与者上榜。 */
function computeSealGroupRanks(
  members: readonly P7SealDevilMemberRow[],
  config: P7PveTowersConfig,
): Map<number, number> {
  const ranked = members
    .filter((m) => m.damageTotal > 0)
    .slice()
    .sort((a, b) => {
      const ca = sealContribution(a, config);
      const cb = sealContribution(b, config);
      if (cb !== ca) return cb - ca;
      if (b.damageTotal !== a.damageTotal) return b.damageTotal - a.damageTotal;
      if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
      return a.id - b.id;
    });
  return new Map(ranked.map((m, idx): [number, number] => [m.id, idx + 1]));
}

function canSealMemberClaim(
  status: SealDevilGroupStatus,
  group: P7SealDevilGroupRow,
  member: P7SealDevilMemberRow,
  config: P7PveTowersConfig,
): boolean {
  return (
    status === 'settled' &&
    member.rewardClaimedAt === null &&
    computeSealMemberRewards(config, group, member).length > 0
  );
}

function sealGroupDescriptor(
  config: P7PveTowersConfig,
  group: P7SealDevilGroupRow,
): { bossName: string; bossTitle: string; waveName: string } {
  const boss = config.sealDevil.bosses.find((b) => b.id === group.bossId);
  const wave = boss?.waves.find((w) => w.waveIndex === group.waveIndex);
  return {
    bossName: boss?.name ?? group.bossId,
    bossTitle: boss?.title ?? group.bossId,
    waveName: wave?.name ?? `第 ${group.waveIndex} 波`,
  };
}

interface SealGroupDetailInput {
  config: P7PveTowersConfig;
  group: P7SealDevilGroupRow;
  members: P7SealDevilMemberRow[];
  viewerId: string;
}

function buildSealGroupDetail(input: SealGroupDetailInput): SealDevilGroupDetail {
  const { config, group, members, viewerId } = input;
  const desc = sealGroupDescriptor(config, group);
  const status = sealGroupStatus(group, members);
  const viewerMember = members.find((m) => m.playerId === viewerId) ?? null;
  const isHost = viewerMember?.isHost === 1 && group.hostPlayerId === viewerId;
  const sortedMembers = members.slice().sort((a, b) => {
    if (a.rank !== null && b.rank !== null && a.rank !== b.rank) return a.rank - b.rank;
    if (a.rank !== null && b.rank === null) return -1;
    if (a.rank === null && b.rank !== null) return 1;
    if (a.isHost !== b.isHost) return b.isHost - a.isHost;
    if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
    return a.id - b.id;
  });
  const memberViews: SealDevilGroupMemberView[] = sortedMembers.map((m) => {
    const canClaim = canSealMemberClaim(status, group, m, config);
    return {
      playerId: m.playerId,
      playerName: m.playerName,
      isHost: m.isHost === 1,
      ready: m.isReady === 1,
      damageTotal: m.damageTotal,
      fightsCount: m.fightsCount,
      contribution: sealContribution(m, config),
      rank: m.rank,
      rewardClaimed: m.rewardClaimedAt !== null,
      canClaim,
      rewards: canClaim ? computeSealMemberRewards(config, group, m) : [],
      joinedAt: m.joinedAt,
    };
  });
  return {
    id: group.id,
    hostPlayerId: group.hostPlayerId,
    hostName: group.hostName,
    bossId: group.bossId,
    bossName: desc.bossName,
    bossTitle: desc.bossTitle,
    waveIndex: group.waveIndex,
    waveName: desc.waveName,
    isPublic: group.isPublic === 1,
    status,
    memberCount: members.length,
    maxMembers: config.sealDevil.group.maxMembers,
    bossHp: group.bossHp,
    bossMaxHp: group.bossMaxHp,
    totalDamage: group.totalDamage,
    createdAt: group.createdAt,
    settledAt: group.settledAt ?? null,
    isMember: viewerMember !== null,
    isHost,
    inviteCode: isHost ? group.inviteCode : null,
    invitedPlayerIds: isHost ? parseStringArray(group.invitedPlayerIdsJson) : [],
    members: memberViews,
    viewer: {
      playerId: viewerId,
      isMember: viewerMember !== null,
      isHost,
      ready: viewerMember?.isReady === 1,
      rank: viewerMember?.rank ?? null,
      contribution: viewerMember ? sealContribution(viewerMember, config) : 0,
      rewardClaimed: viewerMember !== null && viewerMember.rewardClaimedAt !== null,
      canClaim: viewerMember !== null && canSealMemberClaim(status, group, viewerMember, config),
    },
  };
}

function toSealGroupSummary(detail: SealDevilGroupDetail): SealDevilGroupSummary {
  return {
    id: detail.id,
    hostPlayerId: detail.hostPlayerId,
    hostName: detail.hostName,
    bossId: detail.bossId,
    bossName: detail.bossName,
    bossTitle: detail.bossTitle,
    waveIndex: detail.waveIndex,
    waveName: detail.waveName,
    isPublic: detail.isPublic,
    status: detail.status,
    memberCount: detail.memberCount,
    maxMembers: detail.maxMembers,
    bossHp: detail.bossHp,
    bossMaxHp: detail.bossMaxHp,
    totalDamage: detail.totalDamage,
    createdAt: detail.createdAt,
    settledAt: detail.settledAt,
    isMember: detail.isMember,
    isHost: detail.isHost,
  };
}

async function loadSealGroupOrThrow(p7Repos: P7SealGroupRepos, groupId: string): Promise<P7SealDevilGroupRow> {
  const group = await p7Repos.sealGroups.findById(groupId);
  if (!group) throw appError('NOT_FOUND', `封魔组队房间不存在: ${groupId}`, { groupId });
  return group;
}

/** 房间列表：仅当日公开房间（私人房间通过邀请码/房主直邀加入）。 */
export async function listSealDevilGroups(
  exec: DbExecutor,
  _repos: Repositories,
  tables: LoadedTables,
  viewerId: string,
  now: number,
): Promise<P7SealDevilGroupListResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const today = utcDateString(now);
  const p7Repos = createP7Repos(exec);
  const rows = await p7Repos.sealGroups.listPublicToday(today, config.sealDevil.group.listLimit);
  const groups: SealDevilGroupSummary[] = [];
  for (const group of rows) {
    const members = await p7Repos.sealMembers.listByGroup(group.id);
    if (members.length === 0) continue;
    groups.push(toSealGroupSummary(buildSealGroupDetail({ config, group, members, viewerId })));
  }
  return { serverDate: today, groups };
}

export async function createSealDevilGroup(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  input: P7SealDevilGroupCreateRequest,
  now: number,
): Promise<P7SealDevilGroupResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const config = await loadP7PveTowersConfig(tables);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const bossId = input.bossId ?? config.sealDevil.bosses[0]!.id;
  const waveIndex = input.waveIndex ?? 1;
  const { boss } = resolveSealGroupBossWave(config, bossId, waveIndex);
  if (player.level < boss.unlockLevel) {
    throw appError('PREREQUISITE_NOT_MET', `需要主角 Lv.${boss.unlockLevel} 解锁「${boss.name}」`, {
      requiredLevel: boss.unlockLevel,
      currentLevel: player.level,
    });
  }

  const p7Repos = createP7Repos(exec);
  let inviteCode = generateSealInviteCode();
  let taken = await p7Repos.sealGroups.findByInviteCode(inviteCode);
  for (let attempt = 0; taken && attempt < 9; attempt += 1) {
    inviteCode = generateSealInviteCode();
    taken = await p7Repos.sealGroups.findByInviteCode(inviteCode);
  }
  if (taken) throw appError('CONFLICT', '邀请码生成失败，请稍后重试');

  const id = `sdg_${randomUUID()}`;
  const today = utcDateString(now);
  const bossMaxHp = boss.assistHp;
  await p7Repos.sealGroups.insert({
    id,
    inviteCode,
    hostPlayerId: playerId,
    hostName: player.name,
    bossId,
    waveIndex,
    isPublic: input.isPublic === false ? 0 : 1,
    status: 'waiting',
    bossHp: bossMaxHp,
    bossMaxHp,
    totalDamage: 0,
    dateKey: today,
    invitedPlayerIdsJson: '[]',
    settledAt: null,
    createdAt: now,
    updatedAt: now,
  });
  await p7Repos.sealMembers.insert({
    groupId: id,
    playerId,
    playerName: player.name,
    isHost: 1,
    isReady: 0,
    damageTotal: 0,
    fightsCount: 0,
    rank: null,
    rewardClaimedAt: null,
    joinedAt: now,
    updatedAt: now,
  });
  const group = await loadSealGroupOrThrow(p7Repos, id);
  const members = await p7Repos.sealMembers.listByGroup(id);
  return { group: buildSealGroupDetail({ config, group, members, viewerId: playerId }) };
}

export async function getSealDevilGroup(
  exec: DbExecutor,
  _repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
): Promise<P7SealDevilGroupResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await loadSealGroupOrThrow(p7Repos, groupId);
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const isMember = members.some((m) => m.playerId === playerId);
  if (group.isPublic !== 1 && !isMember && group.hostPlayerId !== playerId) {
    throw appError('FORBIDDEN', '仅房间成员可查看私有房间', { groupId });
  }
  return { group: buildSealGroupDetail({ config, group, members, viewerId: playerId }) };
}

export async function joinSealDevilGroup(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  input: P7SealDevilGroupJoinRequest,
  now: number,
): Promise<P7SealDevilGroupResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const config = await loadP7PveTowersConfig(tables);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const p7Repos = createP7Repos(exec);
  const inviteCode = input.inviteCode?.trim().toUpperCase();
  let group: P7SealDevilGroupRow | null = null;
  if (input.groupId) {
    group = await p7Repos.sealGroups.findById(input.groupId);
    if (!group) throw appError('NOT_FOUND', `封魔组队房间不存在: ${input.groupId}`, { groupId: input.groupId });
    if (inviteCode) {
      if (inviteCode !== group.inviteCode) throw appError('FORBIDDEN', '邀请码不匹配', { groupId: group.id });
    } else if (group.isPublic !== 1) {
      if (!parseStringArray(group.invitedPlayerIdsJson).includes(playerId)) {
        throw appError('FORBIDDEN', '私有房间需要邀请码或房主直邀', { groupId: group.id });
      }
    }
  } else if (inviteCode) {
    group = await p7Repos.sealGroups.findByInviteCode(inviteCode);
    if (!group) throw appError('NOT_FOUND', '邀请码无效或房间不存在', { inviteCode });
  }
  if (!group) throw appError('VALIDATION_ERROR', '请提供房间 ID 或邀请码');

  const members = await p7Repos.sealMembers.listByGroup(group.id);
  if (members.some((m) => m.playerId === playerId)) {
    throw appError('CONFLICT', '你已在该房间中', { groupId: group.id });
  }
  if (group.dateKey !== utcDateString(now)) {
    throw appError('CONFLICT', '房间已过期，请创建或加入今日新房间', { groupId: group.id });
  }
  if (group.status !== 'waiting') {
    throw appError('CONFLICT', '房间战斗已开始或已结算，无法加入', { groupId: group.id, status: group.status });
  }
  if (members.length >= config.sealDevil.group.maxMembers) {
    throw appError('CONFLICT', `房间人数已满（最多 ${config.sealDevil.group.maxMembers} 人）`, {
      groupId: group.id,
      maxMembers: config.sealDevil.group.maxMembers,
    });
  }
  await p7Repos.sealMembers.insert({
    groupId: group.id,
    playerId,
    playerName: player.name,
    isHost: 0,
    isReady: 0,
    damageTotal: 0,
    fightsCount: 0,
    rank: null,
    rewardClaimedAt: null,
    joinedAt: now,
    updatedAt: now,
  });
  await p7Repos.sealGroups.update(group.id, { updatedAt: now });
  const nextMembers = await p7Repos.sealMembers.listByGroup(group.id);
  return {
    group: buildSealGroupDetail({ config, group: { ...group, updatedAt: now }, members: nextMembers, viewerId: playerId }),
  };
}

export async function leaveSealDevilGroup(
  exec: DbExecutor,
  _repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
  now: number,
): Promise<P7SealDevilGroupLeaveResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await loadSealGroupOrThrow(p7Repos, groupId);
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const me = members.find((m) => m.playerId === playerId);
  if (!me) throw appError('FORBIDDEN', '你不在该房间中', { groupId });
  if (group.status !== 'waiting') {
    throw appError('CONFLICT', '战斗已开始或已结算，无法离开房间', { groupId, status: group.status });
  }
  const others = members
    .filter((m) => m.playerId !== playerId)
    .slice()
    .sort((a, b) => a.joinedAt - b.joinedAt || a.id - b.id);
  await p7Repos.sealMembers.deleteById(me.id);
  if (others.length === 0) {
    await p7Repos.sealGroups.deleteById(groupId);
    return { left: true, disbanded: true, group: null };
  }
  let nextHostId = group.hostPlayerId;
  let nextHostName = group.hostName;
  if (group.hostPlayerId === playerId || me.isHost === 1) {
    const promoted = others[0]!;
    await p7Repos.sealMembers.updateById(promoted.id, { isHost: 1, updatedAt: now });
    nextHostId = promoted.playerId;
    nextHostName = promoted.playerName;
    await p7Repos.sealGroups.update(groupId, {
      hostPlayerId: nextHostId,
      hostName: nextHostName,
      updatedAt: now,
    });
  } else {
    await p7Repos.sealGroups.update(groupId, { updatedAt: now });
  }
  const nextMembers = await p7Repos.sealMembers.listByGroup(groupId);
  const nextGroup: P7SealDevilGroupRow = {
    ...group,
    hostPlayerId: nextHostId,
    hostName: nextHostName,
    updatedAt: now,
  };
  return {
    left: true,
    disbanded: false,
    group: buildSealGroupDetail({ config, group: nextGroup, members: nextMembers, viewerId: playerId }),
  };
}

export async function setSealDevilGroupReady(
  exec: DbExecutor,
  _repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
  ready: boolean,
  now: number,
): Promise<P7SealDevilGroupResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await loadSealGroupOrThrow(p7Repos, groupId);
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const me = members.find((m) => m.playerId === playerId);
  if (!me) throw appError('FORBIDDEN', '你不在该房间中', { groupId });
  if (group.status !== 'waiting') {
    throw appError('CONFLICT', '当前房间状态不可更改准备状态', { groupId, status: group.status });
  }
  await p7Repos.sealMembers.updateById(me.id, { isReady: ready ? 1 : 0, updatedAt: now });
  await p7Repos.sealGroups.update(groupId, { updatedAt: now });
  const nextMembers = await p7Repos.sealMembers.listByGroup(groupId);
  return {
    group: buildSealGroupDetail({ config, group: { ...group, updatedAt: now }, members: nextMembers, viewerId: playerId }),
  };
}

export async function setSealDevilGroupGen(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
  input: P7SealDevilGroupSetGenRequest,
  now: number,
): Promise<P7SealDevilGroupResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await loadSealGroupOrThrow(p7Repos, groupId);
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const me = members.find((m) => m.playerId === playerId);
  if (!me) throw appError('FORBIDDEN', '你不在该房间中', { groupId });
  if (group.hostPlayerId !== playerId || me.isHost !== 1) {
    throw appError('FORBIDDEN', '仅房主可设定挑战目标', { groupId });
  }
  if (group.status !== 'waiting') {
    throw appError('CONFLICT', '战斗开始后不可更改挑战目标', { groupId, status: group.status });
  }
  const { boss } = resolveSealGroupBossWave(config, input.bossId, input.waveIndex);
  if (group.dateKey !== utcDateString(now)) {
    throw appError('CONFLICT', '房间已过期，请创建今日新房间', { groupId });
  }
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.level < boss.unlockLevel) {
    throw appError('PREREQUISITE_NOT_MET', `需要主角 Lv.${boss.unlockLevel} 解锁「${boss.name}」`, {
      requiredLevel: boss.unlockLevel,
      currentLevel: player.level,
    });
  }
  const patch: Partial<P7SealDevilGroupRow> = {
    bossId: input.bossId,
    waveIndex: input.waveIndex,
    bossMaxHp: boss.assistHp,
    bossHp: boss.assistHp,
    totalDamage: 0,
    updatedAt: now,
  };
  if (input.isPublic !== undefined) patch.isPublic = input.isPublic ? 1 : 0;
  await p7Repos.sealGroups.update(groupId, patch);
  for (const m of members) {
    if (m.isReady !== 0 || m.damageTotal !== 0 || m.fightsCount !== 0 || m.rank !== null) {
      await p7Repos.sealMembers.updateById(m.id, {
        isReady: 0,
        damageTotal: 0,
        fightsCount: 0,
        rank: null,
        updatedAt: now,
      });
    }
  }
  const nextGroup: P7SealDevilGroupRow = { ...group, ...patch };
  const nextMembers = await p7Repos.sealMembers.listByGroup(groupId);
  return { group: buildSealGroupDetail({ config, group: nextGroup, members: nextMembers, viewerId: playerId }) };
}

export async function inviteSealDevilGroup(
  exec: DbExecutor,
  repos: Repositories,
  _tables: LoadedTables,
  playerId: string,
  groupId: string,
  invitePlayerId: string | undefined,
  now: number,
): Promise<P7SealDevilGroupInviteResponse> {
  const p7Repos = createP7Repos(exec);
  const group = await loadSealGroupOrThrow(p7Repos, groupId);
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const me = members.find((m) => m.playerId === playerId);
  if (!me) throw appError('FORBIDDEN', '你不在该房间中', { groupId });
  if (group.status !== 'waiting') {
    throw appError('CONFLICT', '战斗已开始或已结算，无法邀请', { groupId, status: group.status });
  }
  const invited = parseStringArray(group.invitedPlayerIdsJson);
  if (invitePlayerId) {
    const target = await repos.players.findById(invitePlayerId);
    if (!target) throw appError('NOT_FOUND', '受邀玩家不存在', { invitePlayerId });
    if (members.some((m) => m.playerId === invitePlayerId)) {
      throw appError('CONFLICT', '受邀玩家已在房间中', { invitePlayerId });
    }
    if (!invited.includes(invitePlayerId)) invited.push(invitePlayerId);
    await p7Repos.sealGroups.update(groupId, {
      invitedPlayerIdsJson: JSON.stringify(invited),
      updatedAt: now,
    });
  }
  return { groupId, inviteCode: group.inviteCode, invitedPlayerIds: invited };
}

export async function fightSealDevilGroup(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
  now: number,
  seed: number,
): Promise<P7SealDevilGroupFightResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await loadSealGroupOrThrow(p7Repos, groupId);
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const me = members.find((m) => m.playerId === playerId);
  if (!me) throw appError('FORBIDDEN', '你不在该房间中，无法参战', { groupId });

  const currentStatus = sealGroupStatus(group, members);
  if (currentStatus === 'settled') {
    throw appError('CONFLICT', '本轮封魔讨伐已结算', { groupId });
  }
  if (group.dateKey !== utcDateString(now)) {
    throw appError('CONFLICT', '房间已过期，请创建或加入今日新房间', { groupId });
  }
  if (currentStatus === 'waiting') {
    throw appError('PREREQUISITE_NOT_MET', '全员准备后才能开战', {
      groupId,
      total: members.length,
      ready: members.filter((m) => m.isReady === 1).length,
    });
  }

  const { wave } = resolveSealGroupBossWave(config, group.bossId, group.waveIndex);
  const today = utcDateString(now);
  const daily = normalizeSealDevilRow(await p7Repos.sealDevil.findByPlayerId(playerId), today);
  if (daily.challengesUsed >= config.sealDevil.dailyChallenges) {
    throw appError('CONFLICT', '今日封魔挑战次数已用完', {
      used: daily.challengesUsed,
      limit: config.sealDevil.dailyChallenges,
    });
  }
  await consumeStamina(repos, playerId, wave.staminaCost, now);

  const atkMultiplier = 1 + (daily.inspireStacks * config.sealDevil.inspireAtkPctPerStack) / 100;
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

  const nextDaily: NormalizedSealDevilState = {
    ...daily,
    challengesUsed: daily.challengesUsed + 1,
    dailyDamageTotal: daily.dailyDamageTotal + damageDealt,
  };
  await p7Repos.sealDevil.upsert({
    playerId,
    dateKey: today,
    challengesUsed: nextDaily.challengesUsed,
    inspireStacks: nextDaily.inspireStacks,
    dailyDamageTotal: nextDaily.dailyDamageTotal,
    claimedTierIdsJson: JSON.stringify(nextDaily.claimedTierIds),
    updatedAt: now,
  });

  await p7Repos.sealMembers.updateById(me.id, {
    damageTotal: me.damageTotal + damageDealt,
    fightsCount: me.fightsCount + 1,
    updatedAt: now,
  });
  const updatedMembers: P7SealDevilMemberRow[] = members.map((m) =>
    m.id === me.id
      ? { ...m, damageTotal: m.damageTotal + damageDealt, fightsCount: m.fightsCount + 1, updatedAt: now }
      : m,
  );
  const nextBossHp = Math.max(0, group.bossHp - damageDealt);
  const nextTotalDamage = group.totalDamage + damageDealt;
  const bossDefeated = nextBossHp === 0;
  const groupPatch: Partial<P7SealDevilGroupRow> = {
    bossHp: nextBossHp,
    totalDamage: nextTotalDamage,
    status: bossDefeated ? 'settled' : 'fighting',
    settledAt: bossDefeated ? now : null,
    updatedAt: now,
  };
  let finalMembers = updatedMembers;
  if (bossDefeated) {
    const ranks = computeSealGroupRanks(updatedMembers, config);
    for (const m of updatedMembers) {
      const rank = ranks.get(m.id) ?? null;
      await p7Repos.sealMembers.updateById(m.id, { rank, updatedAt: now });
    }
    finalMembers = updatedMembers.map((m) => ({ ...m, rank: ranks.get(m.id) ?? null, updatedAt: now }));
  }
  await p7Repos.sealGroups.update(groupId, groupPatch);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const nextGroup: P7SealDevilGroupRow = { ...group, ...groupPatch };
  return {
    group: buildSealGroupDetail({ config, group: nextGroup, members: finalMembers, viewerId: playerId }),
    won,
    damageDealt,
    bossDefeated,
    battleReport,
    rewards: [],
    playerState,
  };
}

export async function settleSealDevilGroup(
  exec: DbExecutor,
  _repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
  now: number,
): Promise<P7SealDevilGroupSettleResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await loadSealGroupOrThrow(p7Repos, groupId);
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const me = members.find((m) => m.playerId === playerId);
  if (!me) throw appError('FORBIDDEN', '你不在该房间中', { groupId });
  if (group.hostPlayerId !== playerId || me.isHost !== 1) {
    throw appError('FORBIDDEN', '仅房主可结算本轮讨伐', { groupId });
  }
  if (group.status === 'settled') {
    return { group: buildSealGroupDetail({ config, group, members, viewerId: playerId }) };
  }
  if (group.status === 'waiting') {
    throw appError('PREREQUISITE_NOT_MET', '尚未开战，无法结算', { groupId });
  }
  if (group.totalDamage <= 0) {
    throw appError('PREREQUISITE_NOT_MET', '本轮尚无有效伤害，无法结算', { groupId });
  }
  const ranks = computeSealGroupRanks(members, config);
  for (const m of members) {
    const rank = ranks.get(m.id) ?? null;
    if (m.rank !== rank) await p7Repos.sealMembers.updateById(m.id, { rank, updatedAt: now });
  }
  const patch: Partial<P7SealDevilGroupRow> = { status: 'settled', settledAt: now, updatedAt: now };
  await p7Repos.sealGroups.update(groupId, patch);
  const nextMembers = await p7Repos.sealMembers.listByGroup(groupId);
  return { group: buildSealGroupDetail({ config, group: { ...group, ...patch }, members: nextMembers, viewerId: playerId }) };
}

export async function claimSealDevilGroupReward(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
  now: number,
): Promise<P7SealDevilGroupClaimResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await loadSealGroupOrThrow(p7Repos, groupId);
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const me = members.find((m) => m.playerId === playerId);
  if (!me) throw appError('FORBIDDEN', '你不在该房间中，无法领取奖励', { groupId });
  if (group.status !== 'settled') {
    throw appError('PREREQUISITE_NOT_MET', '本轮讨伐尚未结算，无法领奖', { groupId, status: group.status });
  }
  if (me.rewardClaimedAt !== null) {
    throw appError('CONFLICT', '本轮奖励已领取，不可重复领取', { groupId });
  }
  const rank = me.rank;
  if (rank === null || me.damageTotal <= 0) {
    throw appError('PREREQUISITE_NOT_MET', '未参与本轮挑战，无奖励可领', { groupId });
  }
  const rewards = computeSealMemberRewards(config, group, me);
  if (rewards.length === 0) {
    throw appError('PREREQUISITE_NOT_MET', '当前名次无奖励可领', { groupId, rank });
  }
  await p7Repos.sealMembers.updateById(me.id, { rewardClaimedAt: now, updatedAt: now });
  await applyRewards(repos, tables, playerId, rewards, now);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const nextMembers = await p7Repos.sealMembers.listByGroup(groupId);
  return {
    group: buildSealGroupDetail({ config, group, members: nextMembers, viewerId: playerId }),
    rank,
    contribution: sealContribution(me, config),
    rewards,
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
