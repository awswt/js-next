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
  type P7SealDevilGroupCreateRequest,
  type P7SealDevilGroupFightResponse,
  type P7SealDevilGroupInviteRequest,
  type P7SealDevilGroupInviteResponse,
  type P7SealDevilGroupJoinRequest,
  type P7SealDevilGroupKickResponse,
  type P7SealDevilGroupLeaveResponse,
  type P7SealDevilGroupListResponse,
  type P7SealDevilGroupResponse,
  type P7SealDevilGroupRewardResponse,
  type P7SealDevilGroupSetGenRequest,
  type P7SealDevilInspireResponse,
  type P7TowerChallengeResponse,
  type P7TowerLotteryDrawResponse,
  type P7TowerLotteryRemoveResponse,
  type P7TowerSweepResponse,
  type P7TrialChallengeResponse,
  type SealDevilBossView,
  type SealDevilDamageTierView,
  type SealDevilGroupAdvisory,
  type SealDevilGroupDetail,
  type SealDevilGroupGeneralOption,
  type SealDevilGroupMemberView,
  type SealDevilGroupMessageView,
  type SealDevilGroupReport,
  type SealDevilGroupSummary,
  type SealDevilGroupViewer,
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
  type P7SealDevilMessageRow,
} from '../db/p7-pve-towers.schema.js';
import type { Repositories } from '../db/repositories.js';
import { buildEnemyUnits, createBattleUnitSnapshot } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import {
  buildEnemySpiritBeastForTowerFloor,
  loadSpiritsParity,
} from './spirits-config.js';
import { loadPlayerBattleContext, type PlayerBattleContext } from './battle-context.js';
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
    sealGroups: {
      insert: async (row: typeof t.sealDevilGroups.$inferInsert): Promise<void> => {
        await exec.insert(t.sealDevilGroups).values(row);
      },
      findById: async (id: string): Promise<P7SealDevilGroupRow | null> => {
        const rows = await exec.select().from(t.sealDevilGroups).where(eq(t.sealDevilGroups.id, id)).limit(1);
        return rows[0] ?? null;
      },
      findWaitingByLeader: async (leaderId: string): Promise<P7SealDevilGroupRow | null> => {
        const rows = await exec
          .select()
          .from(t.sealDevilGroups)
          .where(and(eq(t.sealDevilGroups.leaderId, leaderId), eq(t.sealDevilGroups.status, 'waiting')))
          .limit(1);
        return rows[0] ?? null;
      },
      listWaiting: async (limit: number): Promise<P7SealDevilGroupRow[]> =>
        exec
          .select()
          .from(t.sealDevilGroups)
          .where(eq(t.sealDevilGroups.status, 'waiting'))
          .orderBy(desc(t.sealDevilGroups.createdAt), desc(t.sealDevilGroups.id))
          .limit(limit),
      update: async (id: string, patch: Partial<typeof t.sealDevilGroups.$inferInsert>): Promise<void> => {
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
      findWaitingByPlayer: async (
        playerId: string,
      ): Promise<{ group: P7SealDevilGroupRow; member: P7SealDevilMemberRow } | null> => {
        const rows = await exec
          .select()
          .from(t.sealDevilMembers)
          .where(eq(t.sealDevilMembers.playerId, playerId))
          .orderBy(desc(t.sealDevilMembers.id));
        for (const member of rows) {
          const groups = await exec
            .select()
            .from(t.sealDevilGroups)
            .where(and(eq(t.sealDevilGroups.id, member.groupId), eq(t.sealDevilGroups.status, 'waiting')))
            .limit(1);
          const group = groups[0];
          if (group) return { group, member };
        }
        return null;
      },
      updateById: async (id: number, patch: Partial<typeof t.sealDevilMembers.$inferInsert>): Promise<void> => {
        await exec.update(t.sealDevilMembers).set(patch).where(eq(t.sealDevilMembers.id, id));
      },
      deleteById: async (id: number): Promise<void> => {
        await exec.delete(t.sealDevilMembers).where(eq(t.sealDevilMembers.id, id));
      },
    },
    sealMessages: {
      insert: async (row: typeof t.sealDevilMessages.$inferInsert): Promise<P7SealDevilMessageRow> => {
        await exec.insert(t.sealDevilMessages).values(row);
        const rows = await exec
          .select()
          .from(t.sealDevilMessages)
          .orderBy(desc(t.sealDevilMessages.id))
          .limit(1);
        const inserted = rows[0];
        if (!inserted) throw appError('INTERNAL_ERROR', '封魔组队消息写入失败');
        return inserted;
      },
      listRecent: async (limit: number): Promise<P7SealDevilMessageRow[]> => {
        const rows = await exec
          .select()
          .from(t.sealDevilMessages)
          .orderBy(desc(t.sealDevilMessages.createdAt), desc(t.sealDevilMessages.id))
          .limit(limit);
        return rows.reverse();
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
        startLevel: wave.startLevel,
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

/** 已剔除项过滤后的候选奖池（纯函数；WP11 八卦塔 5 选 1 抽奖复用）。 */
export function filterTowerLotteryCandidates<T extends { id: string }>(
  pool: readonly T[],
  removedIds: readonly string[],
): T[] {
  const removed = new Set(removedIds);
  const remaining = pool.filter((item) => !removed.has(item.id));
  return remaining.length > 0 ? remaining : [...pool];
}

/** 按权重抽签（确定性种子；WP11 八卦塔 5 选 1 抽奖复用）。 */
export function weightedPickChestItem<T extends { weight: number }>(pool: readonly T[], seed: number): T {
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
/* 3.1 36 封魔 · 组队协作副本（对齐原版 SealDevilGroupUI / SealDevilDetail 协议）  */
/* -------------------------------------------------------------------------- */

interface SealGroupBossWave {
  boss: P7PveTowersConfig['sealDevil']['bosses'][number];
  wave: P7PveTowersConfig['sealDevil']['bosses'][number]['waves'][number];
}

interface SealMainHeroInfo {
  heroId: string;
  name: string;
  armyType: string;
  skill: string;
  faceId: string;
}

function clampSealPos(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(3, Math.max(0, Math.trunc(value)));
}

function resolveSealGroupBossWave(config: P7PveTowersConfig, bossId: string, waveIndex: number): SealGroupBossWave {
  const boss = config.sealDevil.bosses.find((b) => b.id === bossId);
  if (!boss) throw appError('NOT_FOUND', `封魔首领不存在: ${bossId}`, { bossId });
  const wave = boss.waves.find((w) => w.waveIndex === waveIndex);
  if (!wave) throw appError('NOT_FOUND', `封魔波次不存在: ${waveIndex}`, { bossId, waveIndex });
  return { boss, wave };
}

/** 主角（gen1）基础信息由配置表推导（原版 gen1_armytype / gen1_skill）。 */
function resolveSealMainHero(tables: LoadedTables): SealMainHeroInfo {
  const mainHero = [...tables.heroesById.values()].find((hero) => hero.isMainHero);
  if (!mainHero) throw appError('INTERNAL_ERROR', '封魔组队缺少主角配置');
  const normalSkill = resolveHeroNormalSkillId(tables, mainHero.skillIds);
  if (!normalSkill) throw appError('INTERNAL_ERROR', `主角 ${mainHero.id} 缺少可用技能`);
  return {
    heroId: mainHero.id,
    name: mainHero.name,
    armyType: mainHero.heroClass,
    skill: normalSkill,
    faceId: mainHero.avatar,
  };
}

function resolveHeroNormalSkillId(tables: LoadedTables, skillIds: readonly string[]): string | null {
  const skills = skillIds.map((id) => tables.skillsById.get(id));
  const normal = skills.find((skill) => skill?.type === 'NORMAL') ?? skills.find((skill) => skill !== undefined);
  return normal?.id ?? null;
}

function parseSealRewardList(raw: string): Reward[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Reward[]) : [];
  } catch {
    return [];
  }
}

function parseSealReports(raw: string): SealDevilGroupReport[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SealDevilGroupReport[]) : [];
  } catch {
    return [];
  }
}

function sealGroupStatusOf(group: P7SealDevilGroupRow): 'waiting' | 'ended' {
  return group.status === 'ended' ? 'ended' : 'waiting';
}

function sealMemberIsLeader(group: P7SealDevilGroupRow, member: P7SealDevilMemberRow): boolean {
  return member.isLeader === 1 && member.playerId === group.leaderId;
}

function canSealMemberClaim(group: P7SealDevilGroupRow, member: P7SealDevilMemberRow): boolean {
  return (
    sealGroupStatusOf(group) === 'ended' &&
    group.isWin === 1 &&
    member.rewardClaimedAt === null &&
    parseSealRewardList(group.rewardsJson).length > 0
  );
}

function buildSealMemberView(
  tables: LoadedTables,
  group: P7SealDevilGroupRow,
  member: P7SealDevilMemberRow,
  mainHero: SealMainHeroInfo,
): SealDevilGroupMemberView {
  const gen2Hero = member.gen2Id ? tables.heroesById.get(member.gen2Id) : undefined;
  return {
    playerId: member.playerId,
    sid: 0,
    name: member.name,
    pos: clampSealPos(member.pos),
    level: Math.max(1, member.level),
    gender: 0,
    faceId: member.faceId || mainHero.faceId,
    toLeave: false,
    isReady: member.isReady === 1,
    isLeader: sealMemberIsLeader(group, member),
    gen1HeroId: mainHero.heroId,
    gen1Name: mainHero.name,
    gen1ArmyType: mainHero.armyType,
    gen1Skill: mainHero.skill,
    gen1Pos: clampSealPos(member.gen1Pos),
    gen2Id: member.gen2Id && gen2Hero ? member.gen2Id : null,
    gen2Name: gen2Hero ? gen2Hero.name : null,
    gen2Pos: clampSealPos(member.gen2Pos),
    joinedAt: Math.max(0, member.joinedAt),
    rewardClaimed: member.rewardClaimedAt !== null,
    canClaim: canSealMemberClaim(group, member),
  };
}

function buildSealMessageView(row: P7SealDevilMessageRow): SealDevilGroupMessageView {
  return {
    id: `sdmsg_${row.id}`,
    scope: row.scope === 'global' ? 'global' : 'nearby',
    senderId: row.senderId,
    senderName: row.senderName,
    groupId: row.groupId,
    leaderId: row.leaderId,
    content: row.content,
    createdAt: Math.max(0, row.createdAt),
  };
}

function buildSealGroupSummary(
  config: P7PveTowersConfig,
  group: P7SealDevilGroupRow,
  members: readonly P7SealDevilMemberRow[],
  viewerId: string,
): SealDevilGroupSummary {
  const boss = config.sealDevil.bosses.find((b) => b.id === group.bossId);
  const wave = boss?.waves.find((w) => w.waveIndex === group.waveIndex);
  const viewerMember = members.find((m) => m.playerId === viewerId);
  const rawCount = members.length > 0 ? members.length : group.memberCount;
  const memberCount = Math.min(4, Math.max(1, rawCount));
  return {
    id: group.id,
    leaderId: group.leaderId,
    leaderName: group.leaderName || group.leaderId,
    bossId: group.bossId,
    bossName: boss?.name ?? group.bossId,
    bossTitle: boss?.title ?? '封魔降魔',
    stage: Math.min(8, Math.max(1, group.stage)),
    step: Math.min(3, Math.max(1, group.waveIndex)),
    campaignId: Math.max(1, group.campaignId),
    waveName: wave?.name ?? `第 ${group.waveIndex} 步封魔`,
    difficulty: wave?.difficulty ?? 'NORMAL',
    startLevel: wave?.startLevel ?? 1,
    status: sealGroupStatusOf(group),
    memberCount,
    maxMembers: config.sealDevil.group.maxMembers,
    isWin: group.isWin === null ? null : group.isWin === 1,
    rewards: parseSealRewardList(group.rewardsJson),
    createdAt: Math.max(0, group.createdAt),
    endedAt: group.endedAt,
    isMember: Boolean(viewerMember),
    isLeader: Boolean(viewerMember && sealMemberIsLeader(group, viewerMember)),
  };
}

async function loadSealGeneralOptions(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  viewerMember: P7SealDevilMemberRow | null,
): Promise<SealDevilGroupGeneralOption[]> {
  const heroRows = await repos.heroes.listByPlayer(playerId);
  const seen = new Set<string>();
  const options: SealDevilGroupGeneralOption[] = [];
  for (const row of heroRows) {
    if (row.isMainHero) continue;
    if (seen.has(row.templateId)) continue;
    const hero = tables.heroesById.get(row.templateId);
    if (!hero) continue;
    const skillId = resolveHeroNormalSkillId(tables, hero.skillIds);
    if (!skillId) continue;
    seen.add(row.templateId);
    options.push({
      heroId: row.templateId,
      name: hero.name,
      armyType: hero.heroClass,
      skill: skillId,
      deployedPos: viewerMember && viewerMember.gen2Id === row.templateId ? clampSealPos(viewerMember.pos) : null,
    });
  }
  return options;
}

async function buildSealGroupDetail(params: {
  repos: Repositories;
  config: P7PveTowersConfig;
  tables: LoadedTables;
  group: P7SealDevilGroupRow;
  members: readonly P7SealDevilMemberRow[];
  viewerId: string;
}): Promise<SealDevilGroupDetail> {
  const { repos, config, tables, group, members, viewerId } = params;
  const mainHero = resolveSealMainHero(tables);
  const summary = buildSealGroupSummary(config, group, members, viewerId);
  const sortedMembers = [...members].sort((a, b) => a.pos - b.pos || a.id - b.id);
  const viewerMember = members.find((m) => m.playerId === viewerId) ?? null;
  const viewer: SealDevilGroupViewer = {
    playerId: viewerId,
    isMember: viewerMember !== null,
    isLeader: viewerMember !== null && sealMemberIsLeader(group, viewerMember),
    pos: viewerMember ? clampSealPos(viewerMember.pos) : null,
    isReady: viewerMember !== null && viewerMember.isReady === 1,
    rewardClaimed: viewerMember !== null && viewerMember.rewardClaimedAt !== null,
    canClaim: viewerMember !== null && canSealMemberClaim(group, viewerMember),
  };
  const myGenerals = viewerMember ? await loadSealGeneralOptions(repos, tables, viewerId, viewerMember) : [];
  return {
    ...summary,
    members: sortedMembers.map((m) => buildSealMemberView(tables, group, m, mainHero)),
    reports: sealGroupStatusOf(group) === 'ended' ? parseSealReports(group.reportsJson) : [],
    myGenerals,
    viewer,
  };
}

/**
 * 整队 4x4 阵型单位构造：gen1 主角固定 gen1Pos / gen2 副将 gen2Pos，
 * 纵列为本人成员列 member.pos（原版 `(int)((6 - z) / 3)` 的落位结果）。
 */
function buildSealFighterUnits(params: {
  tables: LoadedTables;
  ctx: PlayerBattleContext;
  member: P7SealDevilMemberRow;
  groupId: string;
}): BattleUnitSnapshot[] {
  const { tables, ctx, member, groupId } = params;
  const units: BattleUnitSnapshot[] = [];
  const col = clampSealPos(member.pos);
  const gen1Id = `${groupId}_m${col}_g1`;
  const gen1Row = ctx.heroRows.find((row) => row.isMainHero);
  let gen1Unit: BattleUnitSnapshot | null = null;
  if (gen1Row) {
    const existing = ctx.units.find((unit) => unit.id === gen1Row.id);
    if (existing) {
      gen1Unit = { ...existing, id: gen1Id, slot: 0, gridRow: clampSealPos(member.gen1Pos), gridCol: col };
    } else {
      const hero = tables.heroesById.get(gen1Row.templateId);
      const stats = ctx.roster.statsByHeroId.get(gen1Row.id);
      if (hero && stats) {
        const base = createBattleUnitSnapshot({ id: gen1Id, side: 'PLAYER', slot: 0, hero, stats, tables, name: hero.name });
        gen1Unit = { ...base, slot: 0, gridRow: clampSealPos(member.gen1Pos), gridCol: col };
      }
    }
  }
  if (!gen1Unit) {
    const fallback = ctx.units[0];
    if (fallback) {
      gen1Unit = { ...fallback, id: gen1Id, slot: 0, gridRow: clampSealPos(member.gen1Pos), gridCol: col };
    }
  }
  if (gen1Unit) units.push(gen1Unit);

  if (member.gen2Id) {
    const gen2Row = ctx.heroRows.find((row) => row.templateId === member.gen2Id && !row.isMainHero);
    if (gen2Row) {
      const hero = tables.heroesById.get(gen2Row.templateId);
      const stats = ctx.roster.statsByHeroId.get(gen2Row.id);
      if (hero && stats) {
        const slot = units.length;
        const gen2Id = `${groupId}_m${col}_g2`;
        const gridRow = clampSealPos(member.gen2Pos);
        const existing = ctx.units.find((unit) => unit.id === gen2Row.id);
        if (existing) {
          units.push({ ...existing, id: gen2Id, slot, gridRow, gridCol: col });
        } else {
          const base = createBattleUnitSnapshot({ id: gen2Id, side: 'PLAYER', slot, hero, stats, tables, name: hero.name });
          units.push({ ...base, slot, gridRow, gridCol: col });
        }
      }
    }
  }
  return units;
}

function deriveSealMemberSeed(baseSeed: number, pos: number, index: number): number {
  const mixed = ((baseSeed >>> 0) ^ Math.imul(pos + 1, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0;
  return mixed === 0 ? 1 : mixed;
}

function buildSealAiFillUnits(params: {
  groupId: string;
  templateUnits: readonly BattleUnitSnapshot[];
  occupiedPositions: ReadonlySet<number>;
  capacity: number;
}): BattleUnitSnapshot[] {
  const { groupId, templateUnits, occupiedPositions, capacity } = params;
  if (capacity <= 0 || templateUnits.length === 0) return [];
  const anchor = templateUnits[0]!;
  const missing = [0, 1, 2, 3].filter((pos) => !occupiedPositions.has(pos)).slice(0, capacity);
  const scale = 0.7;
  return missing.map((pos) => ({
    ...anchor,
    id: `${groupId}_ai${pos}_g1`,
    name: 'AI援军',
    side: 'PLAYER',
    maxHp: Math.max(1, Math.floor(anchor.maxHp * scale)),
    atk: Math.max(1, Math.floor(anchor.atk * scale)),
    def: Math.floor((anchor.def ?? 0) * scale),
    gridRow: 1,
    gridCol: pos,
  }));
}

function attributeSealBattleDamage(
  report: ReturnType<typeof simulateBattle>,
  sourceIds: ReadonlySet<string>,
): number {
  let damage = 0;
  for (const round of report.rounds) {
    for (const action of round.actions) {
      for (const event of action.events) {
        if (event.kind === 'DAMAGE' && sourceIds.has(event.sourceId)) {
          damage += event.hpDamage;
        } else if (event.kind === 'DOT' && sourceIds.has(event.sourceId)) {
          damage += event.amount;
        }
      }
    }
  }
  return Math.max(0, Math.round(damage));
}

export async function listSealDevilGroups(
  exec: DbExecutor,
  _repos: Repositories,
  tables: LoadedTables,
  viewerId: string,
  now: number,
): Promise<P7SealDevilGroupListResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const groups = await p7Repos.sealGroups.listWaiting(config.sealDevil.group.listLimit);
  const summaries: SealDevilGroupSummary[] = [];
  for (const group of groups) {
    const members = await p7Repos.sealMembers.listByGroup(group.id);
    if (members.length === 0) continue;
    summaries.push(buildSealGroupSummary(config, group, members, viewerId));
  }
  const messageRows = await p7Repos.sealMessages.listRecent(config.sealDevil.group.messageLimit);
  return {
    serverDate: utcDateString(now),
    groups: summaries,
    messages: messageRows.map(buildSealMessageView),
  };
}

export async function getSealDevilGroup(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  viewerId: string,
  groupId: string,
): Promise<P7SealDevilGroupResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await p7Repos.sealGroups.findById(groupId);
  if (!group) throw appError('NOT_FOUND', `封魔讨伐队伍不存在: ${groupId}`, { groupId });
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const detail = await buildSealGroupDetail({ repos, config, tables, group, members, viewerId });
  return { group: detail };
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
  const { boss, wave } = resolveSealGroupBossWave(config, input.bossId, input.waveIndex);
  if (player.level < wave.startLevel) {
    throw appError('PREREQUISITE_NOT_MET', `需要主角 Lv.${wave.startLevel} 才可讨伐「${wave.name}」`, {
      requiredLevel: wave.startLevel,
      currentLevel: player.level,
    });
  }
  const today = utcDateString(now);
  const p7Repos = createP7Repos(exec);
  const state = normalizeSealDevilRow(await p7Repos.sealDevil.findByPlayerId(playerId), today);
  if (state.challengesUsed >= config.sealDevil.dailyChallenges) {
    throw appError('CONFLICT', '今日封魔挑战次数已用完', {
      used: state.challengesUsed,
      limit: config.sealDevil.dailyChallenges,
    });
  }
  const existing = await p7Repos.sealMembers.findWaitingByPlayer(playerId);
  if (existing) {
    throw appError('CONFLICT', '你已在封魔讨伐队伍中，请先离开当前队伍', { groupId: existing.group.id });
  }
  const mainHero = resolveSealMainHero(tables);
  const groupId = `sdg_${randomUUID()}`;
  await p7Repos.sealGroups.insert({
    id: groupId,
    leaderId: playerId,
    leaderName: player.name || playerId,
    bossId: boss.id,
    stage: boss.stageOrder,
    waveIndex: wave.waveIndex,
    campaignId: wave.sourceCampaignId,
    status: 'waiting',
    memberCount: 1,
    isWin: null,
    rewardsJson: '[]',
    reportsJson: '[]',
    createdAt: now,
    endedAt: null,
    updatedAt: now,
  });
  await p7Repos.sealMembers.insert({
    groupId,
    playerId,
    name: player.name || playerId,
    pos: 0,
    level: Math.max(1, player.level),
    faceId: mainHero.faceId,
    isLeader: 1,
    isReady: 0,
    gen1Pos: 0,
    gen2Id: null,
    gen2Pos: 1,
    rewardClaimedAt: null,
    joinedAt: now,
    updatedAt: now,
  });
  const group = await p7Repos.sealGroups.findById(groupId);
  if (!group) throw appError('INTERNAL_ERROR', '封魔讨伐队伍创建失败');
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const detail = await buildSealGroupDetail({ repos, config, tables, group, members, viewerId: playerId });
  return { group: detail };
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
  let group: P7SealDevilGroupRow | null = null;
  if (input.groupId) group = await p7Repos.sealGroups.findById(input.groupId);
  if (!group && input.leaderId) group = await p7Repos.sealGroups.findWaitingByLeader(input.leaderId);
  if (!group) {
    throw appError('NOT_FOUND', '封魔讨伐队伍不存在或已结束', {
      leaderId: input.leaderId ?? null,
      groupId: input.groupId ?? null,
    });
  }
  if (group.status !== 'waiting') {
    throw appError('CONFLICT', '该队伍已完成讨伐，无法加入', { groupId: group.id });
  }
  const { wave } = resolveSealGroupBossWave(config, group.bossId, group.waveIndex);
  if (player.level < wave.startLevel) {
    throw appError('PREREQUISITE_NOT_MET', `需要主角 Lv.${wave.startLevel} 才可加入「${wave.name}」`, {
      requiredLevel: wave.startLevel,
      currentLevel: player.level,
    });
  }
  const maxMembers = config.sealDevil.group.maxMembers;
  const members = await p7Repos.sealMembers.listByGroup(group.id);
  if (members.some((m) => m.playerId === playerId)) {
    throw appError('CONFLICT', '你已在该封魔讨伐队伍中', { groupId: group.id });
  }
  if (members.length >= maxMembers) {
    throw appError('CONFLICT', `队伍人数已满（${members.length}/${maxMembers}）`, { groupId: group.id, maxMembers });
  }
  const today = utcDateString(now);
  const state = normalizeSealDevilRow(await p7Repos.sealDevil.findByPlayerId(playerId), today);
  if (state.challengesUsed >= config.sealDevil.dailyChallenges) {
    throw appError('CONFLICT', '今日封魔挑战次数已用完', {
      used: state.challengesUsed,
      limit: config.sealDevil.dailyChallenges,
    });
  }
  const waiting = await p7Repos.sealMembers.findWaitingByPlayer(playerId);
  if (waiting) {
    throw appError('CONFLICT', '你已在其他封魔讨伐队伍中，请先离开当前队伍', { groupId: waiting.group.id });
  }
  const usedPositions = new Set(members.map((m) => m.pos));
  let pos = -1;
  for (let candidate = 0; candidate < maxMembers; candidate += 1) {
    if (!usedPositions.has(candidate)) {
      pos = candidate;
      break;
    }
  }
  if (pos < 0) {
    throw appError('CONFLICT', `队伍人数已满（${members.length}/${maxMembers}）`, { groupId: group.id, maxMembers });
  }
  const mainHero = resolveSealMainHero(tables);
  await p7Repos.sealMembers.insert({
    groupId: group.id,
    playerId,
    name: player.name || playerId,
    pos,
    level: Math.max(1, player.level),
    faceId: mainHero.faceId,
    isLeader: 0,
    isReady: 0,
    gen1Pos: 0,
    gen2Id: null,
    gen2Pos: pos === 1 ? 0 : 1,
    rewardClaimedAt: null,
    joinedAt: now,
    updatedAt: now,
  });
  const nextCount = members.length + 1;
  await p7Repos.sealGroups.update(group.id, { memberCount: nextCount, updatedAt: now });
  const nextMembers = await p7Repos.sealMembers.listByGroup(group.id);
  const detail = await buildSealGroupDetail({
    repos,
    config,
    tables,
    group: { ...group, memberCount: nextCount, updatedAt: now },
    members: nextMembers,
    viewerId: playerId,
  });
  return { group: detail };
}

export async function leaveSealDevilGroup(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
  now: number,
): Promise<P7SealDevilGroupLeaveResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await p7Repos.sealGroups.findById(groupId);
  if (!group) throw appError('NOT_FOUND', `封魔讨伐队伍不存在: ${groupId}`, { groupId });
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const me = members.find((m) => m.playerId === playerId);
  if (!me) throw appError('FORBIDDEN', '你不在该封魔讨伐队伍中', { groupId });
  // 组长离开 = 解散（原版 SealDevilGroupUI: leader 离开 → detail.disband = true）
  if (group.status === 'waiting' && sealMemberIsLeader(group, me)) {
    await p7Repos.sealGroups.deleteById(groupId);
    return { left: true, disbanded: true, toLeavePlayerId: playerId, group: null };
  }
  await p7Repos.sealMembers.deleteById(me.id);
  const rest = members.filter((m) => m.id !== me.id);
  if (rest.length === 0) {
    await p7Repos.sealGroups.deleteById(groupId);
    return { left: true, disbanded: true, toLeavePlayerId: playerId, group: null };
  }
  await p7Repos.sealGroups.update(groupId, { memberCount: rest.length, updatedAt: now });
  const detail = await buildSealGroupDetail({
    repos,
    config,
    tables,
    group: { ...group, memberCount: rest.length, updatedAt: now },
    members: rest,
    viewerId: playerId,
  });
  return { left: true, disbanded: false, toLeavePlayerId: playerId, group: detail };
}

export async function kickSealDevilGroupMember(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
  targetPlayerId: string,
  now: number,
): Promise<P7SealDevilGroupKickResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await p7Repos.sealGroups.findById(groupId);
  if (!group) throw appError('NOT_FOUND', `封魔讨伐队伍不存在: ${groupId}`, { groupId });
  if (group.status !== 'waiting') throw appError('CONFLICT', '仅等待开战的队伍可移除成员', { groupId, status: group.status });
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const me = members.find((m) => m.playerId === playerId);
  if (!me || !sealMemberIsLeader(group, me)) throw appError('FORBIDDEN', '仅队长可移除队伍成员', { groupId });
  const target = members.find((m) => m.playerId === targetPlayerId);
  if (!target) throw appError('NOT_FOUND', '该玩家不在队伍中', { groupId, playerId: targetPlayerId });
  if (target.playerId === playerId) throw appError('VALIDATION_ERROR', '队长不能移除自己，请使用离开队伍', { groupId });
  await p7Repos.sealMembers.deleteById(target.id);
  const rest = members.filter((m) => m.id !== target.id);
  await p7Repos.sealGroups.update(groupId, { memberCount: rest.length, updatedAt: now });
  const detail = await buildSealGroupDetail({
    repos,
    config,
    tables,
    group: { ...group, memberCount: rest.length, updatedAt: now },
    members: rest,
    viewerId: playerId,
  });
  return { removedPlayerId: targetPlayerId, group: detail };
}

export async function setSealDevilGroupReady(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
  ready: boolean,
  now: number,
): Promise<P7SealDevilGroupResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await p7Repos.sealGroups.findById(groupId);
  if (!group) throw appError('NOT_FOUND', `封魔讨伐队伍不存在: ${groupId}`, { groupId });
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const me = members.find((m) => m.playerId === playerId);
  if (!me) throw appError('FORBIDDEN', '你不在该封魔讨伐队伍中', { groupId });
  if (group.status !== 'waiting') {
    throw appError('CONFLICT', '本轮组队讨伐已结束，无法更改准备状态', { groupId, status: group.status });
  }
  await p7Repos.sealMembers.updateById(me.id, { isReady: ready ? 1 : 0, updatedAt: now });
  const nextMembers = await p7Repos.sealMembers.listByGroup(groupId);
  const detail = await buildSealGroupDetail({ repos, config, tables, group, members: nextMembers, viewerId: playerId });
  return { group: detail };
}

/**
 * CSSealDevilSetGen_0x171{genid, pos} 布阵：只调整自己的上阵武将站位（gen1 主角 / gen2 副将），
 * 不改房间目标、不改准备状态、不重置任何进度。
 */
export async function setSealDevilGroupGen(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
  input: P7SealDevilGroupSetGenRequest,
  now: number,
): Promise<P7SealDevilGroupResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await p7Repos.sealGroups.findById(groupId);
  if (!group) throw appError('NOT_FOUND', `封魔讨伐队伍不存在: ${groupId}`, { groupId });
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const me = members.find((m) => m.playerId === playerId);
  if (!me) throw appError('FORBIDDEN', '你不在该封魔讨伐队伍中', { groupId });
  if (group.status !== 'waiting') {
    throw appError('CONFLICT', '本轮组队讨伐已开战或结束，无法更改布阵', { groupId, status: group.status });
  }
  const pos = clampSealPos(input.pos);
  const genId = input.genId.trim();
  if (genId === '0') {
    if (me.gen2Id !== null && me.gen2Pos === pos) {
      throw appError('VALIDATION_ERROR', '该位置已被副将占用，请先移动副将', { groupId, pos });
    }
    await p7Repos.sealMembers.updateById(me.id, { gen1Pos: pos, updatedAt: now });
  } else {
    const heroRows = await repos.heroes.listByPlayer(playerId);
    const owned = heroRows.some((row) => row.templateId === genId && !row.isMainHero);
    if (!owned || !tables.heroesById.has(genId)) {
      throw appError('VALIDATION_ERROR', '该武将未拥有或不可作为副将上阵', { groupId, genId });
    }
    if (me.gen1Pos === pos) {
      throw appError('VALIDATION_ERROR', '该位置已被主角占用', { groupId, pos });
    }
    await p7Repos.sealMembers.updateById(me.id, { gen2Id: genId, gen2Pos: pos, updatedAt: now });
  }
  const nextMembers = await p7Repos.sealMembers.listByGroup(groupId);
  const detail = await buildSealGroupDetail({ repos, config, tables, group, members: nextMembers, viewerId: playerId });
  return { group: detail };
}

/** CSSealDevilInvite_0x175{global_invite}：附近邀请全队可发，全服邀请仅队长可发；写入 SCSealDevilMessage_0x221 消息流。 */
export async function inviteSealDevilGroup(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
  input: P7SealDevilGroupInviteRequest,
  now: number,
): Promise<P7SealDevilGroupInviteResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await p7Repos.sealGroups.findById(groupId);
  if (!group) throw appError('NOT_FOUND', `封魔讨伐队伍不存在: ${groupId}`, { groupId });
  if (group.status !== 'waiting') throw appError('CONFLICT', '本轮组队讨伐已结束，无法邀请', { groupId, status: group.status });
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const me = members.find((m) => m.playerId === playerId);
  if (!me) throw appError('FORBIDDEN', '你不在该封魔讨伐队伍中', { groupId });
  const scope: 'nearby' | 'global' = input.globalInvite ? 'global' : 'nearby';
  if (scope === 'global' && !sealMemberIsLeader(group, me)) {
    throw appError('FORBIDDEN', '仅队长可发起全服邀请', { groupId });
  }
  const { wave } = resolveSealGroupBossWave(config, group.bossId, group.waveIndex);
  const maxMembers = config.sealDevil.group.maxMembers;
  const content =
    scope === 'global'
      ? `【全服邀请】${group.leaderName} 邀请你加入「${wave.name}」封魔讨伐队伍（${members.length}/${maxMembers}）`
      : `【附近邀请】${me.name} 邀请你加入「${wave.name}」封魔讨伐队伍（队长 ${group.leaderName}，${members.length}/${maxMembers}）`;
  const row = await p7Repos.sealMessages.insert({
    scope,
    senderId: playerId,
    senderName: me.name,
    groupId: group.id,
    leaderId: group.leaderId,
    content,
    createdAt: now,
  });
  return { message: buildSealMessageView(row) };
}

/**
 * CSSealDevilFight_0x172：仅队长发起，整队一次讨伐。
 * 服务端为每名成员按自身 4x4 布阵（gen1/gen2 + pos）与确定性种子模拟对当前阶段 Boss 的战斗，
 * 整队全部获胜才发奖（结果落库 + 转为 ended，奖励等待成员各自 ShowReward 确认领取）。
 * 未全员准备 / 人数不足 4 只作为 advisories 提示，不拒绝。
 */
export async function fightSealDevilGroup(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
  now: number,
  seed: number,
): Promise<P7SealDevilGroupFightResponse> {
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const initialGroup = await p7Repos.sealGroups.findById(groupId);
  if (!initialGroup) throw appError('NOT_FOUND', `封魔讨伐队伍不存在: ${groupId}`, { groupId });
  const initialMembers = await p7Repos.sealMembers.listByGroup(groupId);
  const me = initialMembers.find((m) => m.playerId === playerId);
  if (!me) throw appError('FORBIDDEN', '你不在该封魔讨伐队伍中，无法发起讨伐', { groupId });
  if (!sealMemberIsLeader(initialGroup, me)) throw appError('FORBIDDEN', '仅队长可发起组队讨伐', { groupId });
  if (initialGroup.status !== 'waiting') throw appError('CONFLICT', '本轮组队讨伐已结束', { groupId, status: initialGroup.status });
  const group = initialGroup;
  const members = initialMembers;
  const { wave } = resolveSealGroupBossWave(config, group.bossId, group.waveIndex);
  const maxMembers = config.sealDevil.group.maxMembers;
  if (maxMembers < 4) throw appError('INTERNAL_ERROR', '封魔组队人数配置异常');
  const advisories: SealDevilGroupAdvisory[] = [];
  if (members.some((m) => m.playerId !== playerId && m.isReady !== 1)) advisories.push('NOT_ALL_READY');
  if (members.length < 4) advisories.push('MEMBER_COUNT_LT_4');
  // All resource-bearing rows touched by a team battle are locked in a stable order.
  // This serializes concurrent fight/claim/join mutations for every participating player.
  const ordered = [...members].sort((a, b) => a.pos - b.pos || a.id - b.id);
  const lockOrder = [...new Set(ordered.map((m) => m.playerId))].sort();
  for (const memberPlayerId of lockOrder) {
    const locked = await repos.players.findByIdForUpdate(memberPlayerId);
    if (!locked) throw appError('NOT_FOUND', `队伍成员玩家不存在: ${memberPlayerId}`, { playerId: memberPlayerId });
    await settlePlayerState(repos, tables, memberPlayerId, now);
  }
  const today = utcDateString(now);
  const dailyByPlayer = new Map<string, NormalizedSealDevilState>();
  for (const member of ordered) {
    const memberPlayer = await repos.players.findById(member.playerId);
    if (!memberPlayer) throw appError('NOT_FOUND', `队伍成员玩家不存在: ${member.playerId}`, { playerId: member.playerId });
    if (memberPlayer.level < wave.startLevel) {
      throw appError('PREREQUISITE_NOT_MET', `队员「${member.name}」未达到 Lv.${wave.startLevel}`, {
        playerId: member.playerId,
        requiredLevel: wave.startLevel,
        currentLevel: memberPlayer.level,
      });
    }
    const memberDaily = normalizeSealDevilRow(await p7Repos.sealDevil.findByPlayerId(member.playerId), today);
    if (memberDaily.challengesUsed >= config.sealDevil.dailyChallenges) {
      throw appError('CONFLICT', `队员「${member.name}」今日封魔挑战次数已用完`, {
        playerId: member.playerId,
        used: memberDaily.challengesUsed,
        limit: config.sealDevil.dailyChallenges,
      });
    }
    dailyByPlayer.set(member.playerId, memberDaily);
  }
  const enemyUnits = buildEnemyUnits(wave.enemies, tables);
  const memberUnits = new Map<string, BattleUnitSnapshot[]>();
  let leaderSpiritBeast: NonNullable<PlayerBattleContext['spiritBeast']> | null = null;
  for (let index = 0; index < ordered.length; index += 1) {
    const member = ordered[index]!;
    const memberPlayer = await repos.players.findById(member.playerId);
    const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(member.playerId));
    const ctx = await loadPlayerBattleContext(repos, tables, member.playerId, techSpirit, {
      fairyId: memberPlayer?.fairyId ?? null,
    });
    const unitSpecs = buildSealFighterUnits({ tables, ctx, member, groupId });
    if (unitSpecs.length === 0) {
      throw appError('FORMATION_INVALID', `队员「${member.name}」没有可出战的主角`, { playerId: member.playerId });
    }
    memberUnits.set(member.playerId, unitSpecs);
    if (member.playerId === group.leaderId) leaderSpiritBeast = ctx.spiritBeast ?? null;
  }
  const memberUnitIds = new Map<string, Set<string>>();
  const playerUnits: BattleUnitSnapshot[] = [];
  const occupiedPositions = new Set<number>();
  for (const member of ordered) {
    const units = memberUnits.get(member.playerId) ?? [];
    memberUnitIds.set(member.playerId, new Set(units.map((unit) => unit.id)));
    occupiedPositions.add(clampSealPos(member.pos));
    playerUnits.push(...units);
  }
  const lockedGroup = await p7Repos.sealGroups.findById(groupId);
  if (!lockedGroup) throw appError('NOT_FOUND', `封魔讨伐队伍不存在: ${groupId}`, { groupId });
  if (lockedGroup.status !== 'waiting') {
    throw appError('CONFLICT', '本轮组队讨伐已结束', { groupId, status: lockedGroup.status });
  }
  const lockedMembers = await p7Repos.sealMembers.listByGroup(groupId);
  if (
    lockedMembers.length !== members.length ||
    lockedMembers.some((member) => !members.some((previous) => previous.id === member.id))
  ) {
    throw appError('CONFLICT', '队伍成员已变更，请重新发起讨伐', { groupId });
  }
  const aiUnits = buildSealAiFillUnits({
    groupId,
    templateUnits: playerUnits,
    occupiedPositions,
    capacity: Math.max(0, 9 - playerUnits.length),
  });
  const combinedPlayerUnits = [...playerUnits, ...aiUnits].slice(0, 9).map((unit, slot) => ({
    ...unit,
    side: 'PLAYER' as const,
    slot,
  }));
  // Every member and AI ally participates in one shared simulation against one Boss.
  const battleReport = simulateBattle({
    mode: 'PVE',
    seed: deriveSealMemberSeed(seed, 0, 0),
    units: [...combinedPlayerUnits, ...enemyUnits],
    ...(leaderSpiritBeast ? { spiritBeasts: { PLAYER: leaderSpiritBeast } } : {}),
  });
  const damageByPlayer = new Map<string, number>();
  for (const member of ordered) {
    const ids = memberUnitIds.get(member.playerId) ?? new Set<string>();
    damageByPlayer.set(member.playerId, attributeSealBattleDamage(battleReport, ids));
  }
  const teamDamage = [...damageByPlayer.values()].reduce((sum, damage) => sum + damage, 0);
  const reports: SealDevilGroupReport[] = ordered.map((member) => {
    const damageDealt = damageByPlayer.get(member.playerId) ?? 0;
    return {
      playerId: member.playerId,
      name: member.name,
      pos: clampSealPos(member.pos),
      battleReport,
      damageDealt,
      damageShare: teamDamage > 0 ? damageDealt / teamDamage : 0,
    };
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';
  const rewards: Reward[] = won ? mergeRewards(wave.clearRewards.map((r) => ({ ...r }))) : [];
  if (won) {
    for (const item of reports) {
      const prev = dailyByPlayer.get(item.playerId);
      if (!prev) continue;
      const dealt = Math.max(0, item.damageDealt);
      await p7Repos.sealDevil.upsert({
        playerId: item.playerId,
        dateKey: today,
        challengesUsed: prev.challengesUsed + 1,
        inspireStacks: prev.inspireStacks,
        dailyDamageTotal: prev.dailyDamageTotal + dealt,
        claimedTierIdsJson: JSON.stringify(prev.claimedTierIds),
        updatedAt: now,
      });
    }
  }
  await p7Repos.sealGroups.update(groupId, {
    status: 'ended',
    isWin: won ? 1 : 0,
    rewardsJson: JSON.stringify(rewards),
    reportsJson: JSON.stringify(reports),
    endedAt: now,
    memberCount: members.length,
    updatedAt: now,
  });
  const nextGroup: P7SealDevilGroupRow = {
    ...group,
    status: 'ended',
    isWin: won ? 1 : 0,
    rewardsJson: JSON.stringify(rewards),
    reportsJson: JSON.stringify(reports),
    endedAt: now,
    memberCount: members.length,
    updatedAt: now,
  };
  const nextMembers = await p7Repos.sealMembers.listByGroup(groupId);
  const detail = await buildSealGroupDetail({ repos, config, tables, group: nextGroup, members: nextMembers, viewerId: playerId });
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return { group: detail, won, reports, rewards, advisories, playerState };
}

/**
 * CSSealDevilShowReward_0x174：玩家在整队结算弹窗确认后领取自己的整队奖励。
 * 整队一次讨伐只有一份奖励（SCSealDevilEnd_0x173.reward），每个成员仅可领取一次。
 */
export async function claimSealDevilGroupReward(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  groupId: string,
  now: number,
): Promise<P7SealDevilGroupRewardResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const lockedPlayer = await repos.players.findByIdForUpdate(playerId);
  if (!lockedPlayer) throw appError('NOT_FOUND', '玩家不存在');
  const config = await loadP7PveTowersConfig(tables);
  const p7Repos = createP7Repos(exec);
  const group = await p7Repos.sealGroups.findById(groupId);
  if (!group) throw appError('NOT_FOUND', `封魔讨伐队伍不存在: ${groupId}`, { groupId });
  const members = await p7Repos.sealMembers.listByGroup(groupId);
  const me = members.find((m) => m.playerId === playerId);
  if (!me) throw appError('FORBIDDEN', '你不在该封魔讨伐队伍中，无法领取奖励', { groupId });
  if (group.status !== 'ended') {
    throw appError('PREREQUISITE_NOT_MET', '本轮组队讨伐尚未结束，无法领取奖励', { groupId, status: group.status });
  }
  if (group.isWin !== 1) throw appError('PREREQUISITE_NOT_MET', '本轮组队讨伐未获胜，无奖励可领', { groupId });
  if (me.rewardClaimedAt !== null) {
    throw appError('CONFLICT', '本轮奖励已领取，不可重复领取', { groupId });
  }
  const rewards = parseSealRewardList(group.rewardsJson);
  if (rewards.length === 0) throw appError('PREREQUISITE_NOT_MET', '本轮组队讨伐无可领取奖励', { groupId });
  await p7Repos.sealMembers.updateById(me.id, { rewardClaimedAt: now, updatedAt: now });
  await applyRewards(repos, tables, playerId, rewards, now);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const nextMembers = await p7Repos.sealMembers.listByGroup(groupId);
  const detail = await buildSealGroupDetail({ repos, config, tables, group, members: nextMembers, viewerId: playerId });
  return { group: detail, rewards, playerState };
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
