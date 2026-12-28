/**
 * WP5 authoritative quest / activity / newbie / title service.
 *
 * Every mutation runs inside the caller's DB transaction. Reward payouts go
 * through the shared reward ledger with a deterministic idempotency key.
 */
import {
  ACTIVITY_CHEST_SCORE_CAP,
  RewardListSchema,
  activityLevelRate,
  emergencyWindow,
  newbieQuestTarget,
  questPeriodKey,
  questTargetFromCondition,
  resolveOriginalTreasureReward,
  scaleActivityReward,
  utcDateKey,
  utcWeekKey,
  type ActivityChestView,
  type ActivityClaimResponse,
  type ActivityQuestTemplateView,
  type ActivityResponse,
  type ActivityRewardTrackView,
  type ActivityTaskView,
  type NewbieQuestClaimResponse,
  type NewbieQuestView,
  type NewbieQuestsResponse,
  type PlayerStateResponse,
  type AchievementTableRow,
  type ActivityRow,
  type ActivityTreasureRow,
  type NewbieQuestRow,
  type NewbieQuestTypeRow,
  type QuestRefreshTypeRow,
  type QuestRewardRow,
  type QuestTableRow,
  type QuestView,
  type QuestsParityFile,
  type QuestsResponse,
  type QuestClaimResponse,
  type Reward,
  type TitleClaimResponse,
  type TitleView,
  type TitlesResponse,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import type {
  ArenaRankingRow,
  PlayerActivityClaimRow,
  PlayerBuildingRow,
  PlayerCampaignRow,
  PlayerFormationRow,
  PlayerHeroRow,
  PlayerInventoryRow,
  PlayerNewbieQuestRow,
  PlayerQuestRow,
  PlayerRow,
  PlayerTechSpiritRow,
  PlayerTitleRow,
  PlayerActivityEventRow,
} from '../db/schema.js';
import type {
  Wp10AmuletRow,
  Wp10ArtifactRow,
  Wp10EquipmentRow,
  Wp10RuneRow,
  Wp10TechNodeRow,
} from '../db/wp10-equipment-tech.schema.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { settlePlayerState } from './player-state.js';
import { applyRewardsWithLedger, mergeRewards } from './rewards.js';

interface QuestIndex {
  parity: QuestsParityFile;
  questsById: Map<string, QuestTableRow>;
  questTypesById: Map<number, QuestsParityFile['questTypes'][number]>;
  conditionTypesById: Map<number, QuestsParityFile['questConditionTypes'][number]>;
  refreshTypesById: Map<number, QuestRefreshTypeRow>;
  rewardsByQuest: Map<string, QuestRewardRow[]>;
  newbieById: Map<string, NewbieQuestRow>;
  newbieTypesByTypeId: Map<number, NewbieQuestTypeRow>;
  activityById: Map<number, ActivityRow>;
  activityRewardsById: Map<number, QuestsParityFile['activityRewards'][number]>;
  activityTreasuresByTrack: Map<number, ActivityTreasureRow>;
  achievementsById: Map<number, AchievementTableRow>;
}

const questIndexCache = new WeakMap<object, QuestIndex>();

function getQuestIndex(tables: LoadedTables): QuestIndex {
  const cached = questIndexCache.get(tables);
  if (cached) return cached;
  const parity = tables.questsParity;
  const refreshTypesById = new Map<number, QuestRefreshTypeRow>();
  for (const row of parity.questRefreshTypes) {
    // quests.refresh_type references idquest_refresh_type (1..8), not row id.
    if (!refreshTypesById.has(row.idquest_refresh_type)) {
      refreshTypesById.set(row.idquest_refresh_type, row);
    }
  }
  const index: QuestIndex = {
    parity,
    questsById: new Map(parity.quests.map((row) => [String(row.id), row])),
    questTypesById: new Map(parity.questTypes.map((row) => [row.id, row])),
    conditionTypesById: new Map(parity.questConditionTypes.map((row) => [row.id, row])),
    refreshTypesById,
    rewardsByQuest: new Map(),
    newbieById: new Map(parity.newbieQuests.map((row) => [String(row.idnewbie_quest), row])),
    // Original newbie rows use ordinal 1..14 while the type table stores even IDs 2..24.
    newbieTypesByTypeId: new Map(
      parity.newbieQuestTypes.map((row) => [row.idnewbie_quest_type / 2, row]),
    ),
    activityById: new Map(parity.activitys.map((row) => [row.id, row])),
    activityRewardsById: new Map(parity.activityRewards.map((row) => [row.id, row])),
    activityTreasuresByTrack: new Map(
      parity.activityTreasures.map((row) => [row.idactivity_reward, row]),
    ),
    achievementsById: new Map(parity.achievements.map((row) => [row.idachievement, row])),
  };
  for (const reward of parity.questRewards) {
    const key = String(reward.idquest);
    const rows = index.rewardsByQuest.get(key);
    if (rows) rows.push(reward);
    else index.rewardsByQuest.set(key, [reward]);
  }
  questIndexCache.set(tables, index);
  return index;
}

interface PlayerGameplaySnapshot {
  player: PlayerRow;
  heroes: PlayerHeroRow[];
  formation: PlayerFormationRow | null;
  campaign: PlayerCampaignRow[];
  buildings: PlayerBuildingRow[];
  wp10Equipment: Wp10EquipmentRow[];
  wp10Amulets: Wp10AmuletRow[];
  wp10Artifacts: Wp10ArtifactRow[];
  wp10Runes: Wp10RuneRow[];
  wp10TechNodes: Wp10TechNodeRow[];
  inventory: PlayerInventoryRow[];
  techSpirit: PlayerTechSpiritRow | null;
  arenaRank: ArenaRankingRow | null;
}

async function loadSnapshot(
  repos: Repositories,
  playerId: string,
): Promise<PlayerGameplaySnapshot> {
  const [
    player,
    heroes,
    formation,
    campaign,
    buildings,
    wp10Equipment,
    wp10Amulets,
    wp10Artifacts,
    wp10Runes,
    wp10TechNodes,
    inventory,
    techSpirit,
    arenaRank,
  ] = await Promise.all([
    repos.players.findById(playerId),
    repos.heroes.listByPlayer(playerId),
    repos.formations.findByPlayerId(playerId),
    repos.campaign.listByPlayer(playerId),
    repos.buildings.listByPlayer(playerId),
    repos.wp10.equipment.listByPlayer(playerId),
    repos.wp10.amulets.listByPlayer(playerId),
    repos.wp10.artifacts.listByPlayer(playerId),
    repos.wp10.runes.listByPlayer(playerId),
    repos.wp10.techNodes.listByPlayer(playerId),
    repos.inventory.listByPlayer(playerId),
    repos.techSpirit.findByPlayerId(playerId),
    repos.arena.findByPlayerId(playerId),
  ]);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return {
    player,
    heroes,
    formation,
    campaign,
    buildings,
    wp10Equipment,
    wp10Amulets,
    wp10Artifacts,
    wp10Runes,
    wp10TechNodes,
    inventory,
    techSpirit,
    arenaRank,
  };
}

function rewardItemOrFallback(tables: LoadedTables, preferred: string): string {
  if (tables.itemsById.has(preferred)) return preferred;
  if (tables.itemsById.has('item_mat_xuantie')) return 'item_mat_xuantie';
  const fallback = tables.items[0]?.id;
  if (!fallback) throw appError('INTERNAL_ERROR', '配置表缺少可用道具');
  return fallback;
}

/** Map an original reward_type/param row into the project's canonical Reward. */
export function mapOriginalReward(
  tables: LoadedTables,
  rewardType: number,
  param0?: number,
  param1?: number,
): Reward | null {
  const amount = Math.max(1, Math.floor(param1 ?? 1));
  switch (rewardType) {
    case 4:
      return { type: 'COPPER', amount };
    case 5:
      return { type: 'SPIRIT', amount };
    case 6:
      return { type: 'HERO_EXP', amount };
    case 7:
      return { type: 'GOLD', amount };
    case 8:
      return { type: 'PLAYER_EXP', amount };
    case 9:
      return { type: 'ITEM', itemId: rewardItemOrFallback(tables, 'item_mat_xingchen'), amount };
    case 10:
      return { type: 'ITEM', itemId: rewardItemOrFallback(tables, 'item_mat_xuantie'), amount };
    case 11:
      return { type: 'STAMINA', amount };
    case 12:
    case 18:
      return { type: 'FRIENDSHIP', amount };
    case 19:
    case 21:
      return { type: 'ITEM', itemId: rewardItemOrFallback(tables, 'item_mat_xuantie'), amount };
    case 39:
      return { type: 'SPIRIT', amount };
    default: {
      // Ch.03：未列入上方显式分支的原版资源类型，统一委托给「原版宝藏类型 → 奖励」映射：
      // 装备/护符/法宝/宝石/符石（3/36/42/43/54/60/84）编码为 CURRENCY instance:<kind>，由 applyRewards 落成 wp10 实体实例；
      // 其中任务装备奖励 reward_type=3（param0 为原版客户端展示用的装备模板号）已迁出显式分支，
      // 与 36/42/43/54/60/84 一并统一走实例装备，不再转旧道具 item_orig_main_*。
      // 铁/龙灵/紫色精魄/封神位/活动代币/苍穹灵珀（16/74/76/90/122/132）等钱包类资源同名入账。
      // 返回 null 仅剩 PROGRESS 进度型（254/255 等）或未知类型，调用方视作「无可发奖励」。
      const unified = resolveOriginalTreasureReward(rewardType, amount);
      return unified ? { ...unified } : null;
    }
  }
}

function questRewards(tables: LoadedTables, parity: QuestsParityFile, questId: string): Reward[] {
  const rows = parity.questRewards.filter((row) => String(row.idquest) === questId);
  const rewards: Reward[] = [];
  for (const row of rows) {
    const mapped = mapOriginalReward(tables, row.reward_type, row.param0, row.param1);
    if (mapped) rewards.push(mapped);
  }
  return mergeRewards(rewards);
}

function newbieRewards(row: NewbieQuestRow): Reward[] {
  const rewards: Reward[] = [];
  if (row.money && row.money > 0) rewards.push({ type: 'COPPER', amount: row.money });
  if (row.exp && row.exp > 0) rewards.push({ type: 'PLAYER_EXP', amount: row.exp });
  return mergeRewards(rewards);
}

function activityTrackRewards(
  tables: LoadedTables,
  index: QuestIndex,
  trackId: number,
  levelRate: number,
): Reward[] {
  const treasure = index.activityTreasuresByTrack.get(trackId);
  if (!treasure) return [];
  const mapped = mapOriginalReward(
    tables,
    treasure.treasure_type,
    undefined,
    scaleActivityReward(treasure.base_num, levelRate),
  );
  return mapped ? [mapped] : [];
}

export const ACTIVITY_CHEST_REWARDS: Readonly<Record<number, readonly Reward[]>> = Object.freeze({
  1: Object.freeze<Reward[]>([{ type: 'COPPER', amount: 10000 }]),
  2: Object.freeze<Reward[]>([{ type: 'GOLD', amount: 50 }]),
  3: Object.freeze<Reward[]>([{ type: 'ITEM', itemId: 'item_mat_xuantie', amount: 5 }]),
  4: Object.freeze<Reward[]>([{ type: 'STAMINA', amount: 5 }]),
});

function claimActivityChestRewards(rankId: number): Reward[] {
  return (ACTIVITY_CHEST_REWARDS[rankId] ?? []).map((reward) => ({ ...reward }));
}

function clearedCampaignCount(snapshot: PlayerGameplaySnapshot): number {
  return snapshot.campaign.reduce(
    (sum, row) =>
      sum + (row.clearedAt !== null ? Math.max(1, row.clears) : 0),
    0,
  );
}

function maxTechLevel(snapshot: PlayerGameplaySnapshot): number {
  const state = parseTechSpiritRow(snapshot.techSpirit);
  return Math.max(0, ...Object.values(state.techLevels).map((value) => Math.max(0, Math.floor(value))));
}

function maxSpiritNodeLevel(snapshot: PlayerGameplaySnapshot): number {
  const state = parseTechSpiritRow(snapshot.techSpirit);
  return Math.max(
    0,
    ...Object.values(state.starSpiritNodes).map((value) => Math.max(0, Math.floor(value))),
  );
}

function maxEquipmentEnhance(snapshot: PlayerGameplaySnapshot): number {
  return snapshot.wp10Equipment.reduce((max, row) => Math.max(max, row.enhanceLevel), 0);
}

function formationHeroCount(snapshot: PlayerGameplaySnapshot): number {
  if (!snapshot.formation) return 0;
  return [
    snapshot.formation.slot0,
    snapshot.formation.slot1,
    snapshot.formation.slot2,
    snapshot.formation.slot3,
    snapshot.formation.slot4,
    snapshot.formation.slot5,
    snapshot.formation.slot6,
    snapshot.formation.slot7,
    snapshot.formation.slot8,
  ].filter((value): value is string => Boolean(value)).length;
}

function equippedHeroCount(snapshot: PlayerGameplaySnapshot): number {
  const heroIds = new Set<string>();
  for (const list of [
    snapshot.wp10Equipment,
    snapshot.wp10Amulets,
    snapshot.wp10Artifacts,
    snapshot.wp10Runes,
  ]) {
    for (const row of list) {
      if (row.equippedHeroId) heroIds.add(row.equippedHeroId);
    }
  }
  return heroIds.size;
}

function ownedEquipmentCount(tables: LoadedTables, snapshot: PlayerGameplaySnapshot): number {
  const instanceCount = snapshot.wp10Equipment.length;
  const inventoryEquipment = snapshot.inventory.reduce((sum, row) => {
    const item = tables.itemsById.get(row.itemId);
    return sum + (item?.category === 'EQUIPMENT' ? row.quantity : 0);
  }, 0);
  return instanceCount + inventoryEquipment;
}

/**
 * T6C-9 任务条件类型数据来源分类（quests-parity.json 的 quests 表实际在用 40 个 condition_type，
 * 与 原版 data/tables/extracted/device/quest_condition_types.json 一一对应；
 * 完整 type→语义→数据来源 映射见 docs/plans/wave6c-condition-map.md）。
 *
 * - 快照推导：deriveQuestProgress 直接读取 loadSnapshot 的玩家状态（12 个在用类型，另含历史无任务引用的 type 1）
 * - 事件埋点：服务端 gameplay 路径通过 recordQuestEvent 写入 player_quests 进度（25 个类型），
 *   deriveQuestProgress 对它们返回 0，questProgressOnRow 以 max(stored, derived) 合并，不重复计数
 * - 原版废弃/不可达：原版真源存在但 js-next 没有对应玩法或数据源（3 个类型），保留显式分支并 warn 一次，不抛错
 *
 * 三类并集 = 40 个在用类型，未覆盖数为 0。
 */
export const SNAPSHOT_DERIVED_CONDITION_TYPES: readonly number[] = Object.freeze([
  3, 26, 27, 28, 40, 41, 44, 46, 47, 52, 53, 62,
]);

export const EVENT_DRIVEN_CONDITION_TYPES: readonly number[] = Object.freeze([
  2, 6, 7, 29, 30, 31, 32, 33, 34, 36, 37, 38, 42, 43, 45, 48, 50, 51, 58, 59, 60, 61,
  63, 65, 67,
]);

export const UNREACHABLE_CONDITION_TYPES: readonly number[] = Object.freeze([5, 39, 66]);

/** 原版 quest_condition_types 中不支持作为 quests 任务条件、仅作分类说明的类型（无任务引用）。 */
const EVENT_DRIVEN_CONDITION_TYPE_SET = new Set<number>(EVENT_DRIVEN_CONDITION_TYPES);
const UNREACHABLE_CONDITION_TYPE_SET = new Set<number>(UNREACHABLE_CONDITION_TYPES);
const warnedConditionTypes = new Set<number>();

function warnConditionTypeOnce(conditionType: number, reason: string): void {
  if (warnedConditionTypes.has(conditionType)) return;
  warnedConditionTypes.add(conditionType);
  console.warn(`[quests] condition_type=${conditionType} ${reason}；进度按 0 处理`);
}

function deriveQuestProgress(
  tables: LoadedTables,
  snapshot: PlayerGameplaySnapshot,
  row: QuestTableRow,
  activityScore: number,
): number {
  switch (row.condition_type) {
    case 1:
    case 26:
      return snapshot.player.level;
    case 3:
    case 27:
      return clearedCampaignCount(snapshot);
    case 28:
      return ownedEquipmentCount(tables, snapshot);
    case 40:
      return equippedHeroCount(snapshot);
    case 41:
      return maxEquipmentEnhance(snapshot);
    case 44:
      return Math.max(
        maxTechLevel(snapshot),
        ...snapshot.wp10TechNodes.map((node) => Math.max(0, Math.floor(node.level))),
      );
    case 46:
      return snapshot.heroes.length;
    case 47:
      return snapshot.buildings.reduce((max, building) => Math.max(max, building.level), 0);
    case 52:
      return maxSpiritNodeLevel(snapshot);
    case 53:
      return snapshot.arenaRank
        ? Math.max(0, Math.floor((row.condition_param1 ?? 2) / 2) - snapshot.arenaRank.rank + 1)
        : 0;
    case 62:
      return Math.floor(activityScore / 10);
    default: {
      if (EVENT_DRIVEN_CONDITION_TYPE_SET.has(row.condition_type)) {
        // 进度来源：服务端 gameplay 埋点 recordQuestEvent → player_quests 存储进度（由 questProgressOnRow 取 max）
        return 0;
      }
      if (UNREACHABLE_CONDITION_TYPE_SET.has(row.condition_type)) {
        warnConditionTypeOnce(
          row.condition_type,
          '在原版存在但 js-next 无对应玩法/数据源（原版废弃或不可达，见 docs/plans/wave6c-condition-map.md）',
        );
        return 0;
      }
      warnConditionTypeOnce(row.condition_type, '未在 T6C-9 条件类型映射表中登记');
      return 0;
    }
  }
}

function deriveNewbieProgress(
  tables: LoadedTables,
  snapshot: PlayerGameplaySnapshot,
  row: NewbieQuestRow,
): number {
  switch (row.newbie_quest_type) {
    case 1:
      return maxSpiritNodeLevel(snapshot);
    case 2:
      return snapshot.wp10Equipment.some((item) => item.equippedHeroId !== null) ||
        ownedEquipmentCount(tables, snapshot) > 0
        ? 1
        : 0;
    case 3:
      return maxEquipmentEnhance(snapshot);
    case 4:
      return snapshot.wp10Artifacts.some((artifact) => artifact.equippedHeroId !== null) ? 1 : 0;
    case 6:
      return snapshot.heroes.length;
    case 7:
      return snapshot.player.level;
    case 8:
      return clearedCampaignCount(snapshot) > 0 ? 1 : 0;
    case 9:
      return formationHeroCount(snapshot) > 0 ? 1 : 0;
    case 10:
      return snapshot.buildings.length > 0 ? 1 : 0;
    case 11:
      return snapshot.campaign.some((progress) => {
        if (progress.clearedAt === null) return false;
        return tables.stagesById.get(progress.stageId)?.difficulty === 'ELITE';
      })
        ? 1
        : 0;
    case 12:
      return snapshot.wp10Equipment.some((item) => item.rank > 0) ||
        snapshot.wp10Artifacts.some((artifact) => artifact.level > 1 || artifact.forgeLevel > 0)
        ? 1
        : 0;
    case 14:
      return snapshot.buildings.length > 0 ? 1 : 0;
    default:
      return 0;
  }
}

function activityScoreFromEvents(index: QuestIndex, events: readonly PlayerActivityEventRow[]): number {
  let score = 0;
  for (const event of events) {
    const def = index.activityById.get(event.activityId);
    if (!def || def.active === false) continue;
    score += event.count * def.cond_param;
  }
  return score;
}

async function dailyActivityScore(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<number> {
  const index = getQuestIndex(tables);
  const events = await repos.activity.listEvents(playerId, 'DAILY', utcDateKey(now));
  return activityScoreFromEvents(index, events);
}

function toQuestView(
  tables: LoadedTables,
  index: QuestIndex,
  row: QuestTableRow,
  periodKey: string,
  stored: PlayerQuestRow | undefined,
  effectiveProgress: number,
): QuestView {
  const target = questTargetFromCondition(row.condition_param1);
  const progress = Math.min(target, Math.max(0, Math.floor(effectiveProgress)));
  const claimed = stored?.claimedAt !== null && stored?.claimedAt !== undefined;
  return {
    id: String(row.id),
    questTypeId: row.idquest_type,
    questTypeName: index.questTypesById.get(row.idquest_type)?.name ?? `类型${row.idquest_type}`,
    refreshTypeId: row.refresh_type,
    periodKey,
    name: row.name || row.desc_mission || `任务${row.id}`,
    description: row.desc_detail ?? row.desc_mission ?? row.desc_condition ?? '',
    conditionTypeId: row.condition_type,
    conditionTypeName: index.conditionTypesById.get(row.condition_type)?.name ?? String(row.condition_type),
    progress,
    target,
    status: claimed ? 'CLAIMED' : progress >= target ? 'COMPLETE' : 'ACTIVE',
    claimable: !claimed && progress >= target,
    claimed,
    claimedAt: stored?.claimedAt ?? null,
    rewards: questRewards(tables, index.parity, String(row.id)),
  };
}

function questProgressOnRow(
  tables: LoadedTables,
  snapshot: PlayerGameplaySnapshot,
  quest: QuestTableRow,
  stored: PlayerQuestRow | undefined,
  activityScore: number,
): number {
  const derived = deriveQuestProgress(tables, snapshot, quest, activityScore);
  return Math.max(stored?.progress ?? 0, derived);
}

export async function getQuests(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<QuestsResponse> {
  const index = getQuestIndex(tables);
  const [snapshot, storedRows, activityScore] = await Promise.all([
    loadSnapshot(repos, playerId),
    repos.quests.listByPlayer(playerId),
    dailyActivityScore(repos, tables, playerId, now),
  ]);
  const storedByKey = new Map(
    storedRows.map((row) => [`${row.questId}:${row.periodKey}`, row]),
  );
  const quests: QuestView[] = [];
  for (const def of index.parity.quests) {
    const periodKey = questPeriodKey(
      def.refresh_type,
      index.refreshTypesById.get(def.refresh_type),
      now,
    );
    const stored = storedByKey.get(`${def.id}:${periodKey}`);
    const progress = questProgressOnRow(tables, snapshot, def, stored, activityScore);
    quests.push(toQuestView(tables, index, def, periodKey, stored, progress));
  }
  const emergency = emergencyWindow(now);
  return {
    serverTime: now,
    dateKey: utcDateKey(now),
    weekKey: utcWeekKey(now),
    emergencyWindowKey: emergency.key,
    emergencyWindowEndsAt: emergency.endsAt,
    quests,
    claimableCount: quests.filter((quest) => quest.claimable).length,
  };
}

export async function claimQuest(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  questId: string,
  now: number,
): Promise<QuestClaimResponse> {
  const index = getQuestIndex(tables);
  const def = index.questsById.get(questId);
  if (!def) throw appError('NOT_FOUND', `任务不存在: ${questId}`, { questId });
  await settlePlayerState(repos, tables, playerId, now);
  await repos.players.findByIdForUpdate(playerId);
  const periodKey = questPeriodKey(
    def.refresh_type,
    index.refreshTypesById.get(def.refresh_type),
    now,
  );
  const stored = (await repos.quests.find(playerId, questId, periodKey)) ?? undefined;
  if (stored?.claimedAt != null) {
    throw appError('EVENT_ALREADY_CLAIMED', '该任务奖励已领取', { questId, periodKey });
  }
  const snapshot = await loadSnapshot(repos, playerId);
  const activityScore = await dailyActivityScore(repos, tables, playerId, now);
  const target = questTargetFromCondition(def.condition_param1);
  const rawProgress = questProgressOnRow(tables, snapshot, def, stored, activityScore);
  const progress = Math.min(target, rawProgress);
  if (progress < target) {
    throw appError('PREREQUISITE_NOT_MET', `任务尚未完成（${progress}/${target}）`, {
      questId,
      progress,
      target,
    });
  }
  const claimed = await repos.quests.claim(playerId, questId, periodKey, progress, now);
  if (!claimed) {
    throw appError('EVENT_ALREADY_CLAIMED', '该任务奖励已领取', { questId, periodKey });
  }
  const rewards = questRewards(tables, index.parity, questId);
  if (rewards.length > 0) {
    await applyRewardsWithLedger(repos, tables, playerId, rewards, now, {
      sourceType: 'QUEST',
      sourceId: questId,
      idempotencyKey: `quest:${questId}:${periodKey}`,
    });
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const quest = toQuestView(tables, index, def, periodKey, claimed, progress);
  return { quest, rewards, playerState };
}

function toNewbieView(
  index: QuestIndex,
  row: NewbieQuestRow,
  stored: PlayerNewbieQuestRow | undefined,
  effectiveProgress: number,
): NewbieQuestView {
  const target = newbieQuestTarget(row);
  const progress = Math.min(target, Math.max(0, Math.floor(effectiveProgress)));
  const claimed = stored?.claimedAt != null;
  const type = index.newbieTypesByTypeId.get(row.newbie_quest_type);
  return {
    id: String(row.idnewbie_quest),
    typeId: type?.idnewbie_quest_type ?? row.newbie_quest_type * 2,
    typeName: type?.name ?? `新手任务${row.newbie_quest_type}`,
    name: row.name,
    description: row.desc,
    progress,
    target,
    claimable: !claimed && progress >= target,
    claimed,
    claimedAt: stored?.claimedAt ?? null,
    rewards: newbieRewards(row),
  };
}

export async function getNewbieQuests(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<NewbieQuestsResponse> {
  const index = getQuestIndex(tables);
  const [snapshot, storedRows] = await Promise.all([
    loadSnapshot(repos, playerId),
    repos.newbieQuests.listByPlayer(playerId),
  ]);
  const storedById = new Map(storedRows.map((row) => [row.questId, row]));
  const quests = index.parity.newbieQuests.map((def) => {
    const stored = storedById.get(String(def.idnewbie_quest));
    const derived = deriveNewbieProgress(tables, snapshot, def);
    return toNewbieView(index, def, stored, Math.max(stored?.progress ?? 0, derived));
  });
  return {
    serverTime: now,
    quests,
    claimableCount: quests.filter((quest) => quest.claimable).length,
  };
}

export async function claimNewbieQuest(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  questId: string,
  now: number,
): Promise<NewbieQuestClaimResponse> {
  const index = getQuestIndex(tables);
  const def = index.newbieById.get(questId);
  if (!def) throw appError('NOT_FOUND', `新手任务不存在: ${questId}`, { questId });
  await settlePlayerState(repos, tables, playerId, now);
  await repos.players.findByIdForUpdate(playerId);
  const stored = (await repos.newbieQuests.find(playerId, questId)) ?? undefined;
  if (stored?.claimedAt != null) {
    throw appError('EVENT_ALREADY_CLAIMED', '该新手任务奖励已领取', { questId });
  }
  const snapshot = await loadSnapshot(repos, playerId);
  const target = newbieQuestTarget(def);
  const progress = Math.min(
    target,
    Math.max(stored?.progress ?? 0, deriveNewbieProgress(tables, snapshot, def)),
  );
  if (progress < target) {
    throw appError('PREREQUISITE_NOT_MET', `新手任务尚未完成（${progress}/${target}）`, {
      questId,
      progress,
      target,
    });
  }
  const claimed = await repos.newbieQuests.claim(playerId, questId, progress, now);
  if (!claimed) throw appError('EVENT_ALREADY_CLAIMED', '该新手任务奖励已领取', { questId });
  const rewards = newbieRewards(def);
  if (rewards.length > 0) {
    await applyRewardsWithLedger(repos, tables, playerId, rewards, now, {
      sourceType: 'NEWBIE_QUEST',
      sourceId: questId,
      idempotencyKey: `newbie:${questId}`,
    });
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    quest: toNewbieView(index, def, claimed, progress),
    rewards,
    playerState,
  };
}

function buildActivityResponse(
  tables: LoadedTables,
  index: QuestIndex,
  player: PlayerRow,
  dailyEvents: readonly PlayerActivityEventRow[],
  weeklyEvents: readonly PlayerActivityEventRow[],
  claims: readonly PlayerActivityClaimRow[],
  now: number,
): ActivityResponse {
  const levelRate = activityLevelRate(player.level, index.parity.activityRewardRates);
  const dailyByActivity = new Map(dailyEvents.map((row) => [row.activityId, row.count]));
  const weeklyByActivity = new Map(weeklyEvents.map((row) => [row.activityId, row.count]));
  const claimedKeys = new Set(
    claims.map((row) => `${row.claimType}:${row.targetId}:${row.periodKey}`),
  );
  const dateKey = utcDateKey(now);

  const tasks: ActivityTaskView[] = index.parity.activitys
    .filter((row) => row.active !== false)
    .map((row) => {
      const dailyCount = dailyByActivity.get(row.id) ?? 0;
      return {
        id: String(row.id),
        name: row.name,
        description: row.desc,
        note: row.note,
        uiButtonId: row.id_uibutton,
        rewardTrackId: row.idreward,
        rewardTrackName: index.activityRewardsById.get(row.idreward)?.name ?? `奖励${row.idreward}`,
        pointsPerAction: row.cond_param,
        dailyCount,
        weeklyCount: weeklyByActivity.get(row.id) ?? 0,
        dailyPoints: dailyCount * row.cond_param,
      };
    });

  const trackScores = new Map<number, number>();
  for (const row of index.parity.activitys) {
    if (row.active === false) continue;
    const count = dailyByActivity.get(row.id) ?? 0;
    trackScores.set(row.idreward, (trackScores.get(row.idreward) ?? 0) + count * row.cond_param);
  }
  const rawScore = [...trackScores.values()].reduce((sum, value) => sum + value, 0);
  const score = Math.min(ACTIVITY_CHEST_SCORE_CAP, rawScore);

  const rewardTracks: ActivityRewardTrackView[] = index.parity.activityRewards
    .filter((row) => row.active)
    .map((row) => {
      const trackScore = trackScores.get(row.id) ?? 0;
      const claimed = claimedKeys.has(`REWARD:${row.id}:${dateKey}`);
      return {
        id: String(row.id),
        name: row.name,
        score: trackScore,
        levelRate,
        claimed,
        claimable: !claimed && trackScore > 0,
        rewards: activityTrackRewards(tables, index, row.id, levelRate),
      };
    });

  const chests: ActivityChestView[] = index.parity.activityRanks.map((row) => {
    const claimed = claimedKeys.has(`CHEST:${row.id}:${dateKey}`);
    return {
      id: String(row.id),
      requiredScore: row.req,
      description: row.desc,
      claimed,
      claimable: !claimed && score >= row.req,
      rewards: claimActivityChestRewards(row.id),
    };
  });

  const questTemplates: ActivityQuestTemplateView[] = index.parity.activityQuestTemplates.map((row) => {
    const mapped = mapOriginalReward(tables, row.award_type, row.award_param, row.award_param);
    return {
      id: String(row.id),
      dayIndex: row.questday_index,
      needClearTimes: row.need_clear_times,
      tips: row.tips,
      rewardType: row.award_type,
      awardParam: row.award_param,
      rewards: mapped ? [mapped] : [],
    };
  });

  return {
    serverTime: now,
    dateKey,
    weekKey: utcWeekKey(now),
    playerLevel: player.level,
    levelRate,
    score,
    maxScore: ACTIVITY_CHEST_SCORE_CAP,
    tasks,
    rewardTracks,
    chests,
    questTemplates,
    claimableCount:
      rewardTracks.filter((track) => track.claimable).length +
      chests.filter((chest) => chest.claimable).length,
  };
}

async function readActivityInputs(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<{
  player: PlayerRow;
  dailyEvents: PlayerActivityEventRow[];
  weeklyEvents: PlayerActivityEventRow[];
  claims: PlayerActivityClaimRow[];
}> {
  const [player, dailyEvents, weeklyEvents, claims] = await Promise.all([
    repos.players.findById(playerId),
    repos.activity.listEvents(playerId, 'DAILY', utcDateKey(now)),
    repos.activity.listEvents(playerId, 'WEEKLY', utcWeekKey(now)),
    repos.activity.listClaims(playerId, utcDateKey(now)),
  ]);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return { player, dailyEvents, weeklyEvents, claims };
}

export async function getActivity(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<ActivityResponse> {
  const index = getQuestIndex(tables);
  const input = await readActivityInputs(repos, tables, playerId, now);
  return buildActivityResponse(
    tables,
    index,
    input.player,
    input.dailyEvents,
    input.weeklyEvents,
    input.claims,
    now,
  );
}

export interface QuestEventInput {
  activityId?: number;
  uiButtonId?: number;
  conditionType?: number;
  conditionTypes?: readonly number[];
  newbieType?: number;
  delta?: number;
  now: number;
}

/**
 * Single write path for gameplay-driven quest/activity accounting. Activity
 * rows come exclusively from the original activitys table; no caller-invented
 * reward mapping is accepted.
 */
export async function recordQuestEvent(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  input: QuestEventInput,
): Promise<void> {
  const index = getQuestIndex(tables);
  const delta = Math.max(1, Math.floor(input.delta ?? 1));
  const now = input.now;

  if (input.activityId !== undefined) {
    const activity = index.activityById.get(input.activityId);
    if (!activity || activity.active === false) {
      throw appError('NOT_FOUND', `活跃行为不存在: ${input.activityId}`, {
        activityId: input.activityId,
      });
    }
    if (input.uiButtonId !== undefined && input.uiButtonId !== activity.id_uibutton) {
      throw appError('VALIDATION_ERROR', '活跃行为与界面按钮不匹配', {
        activityId: activity.id,
        uiButtonId: input.uiButtonId,
        expectedUiButtonId: activity.id_uibutton,
      });
    }
    await repos.activity.incrementEvent(
      playerId,
      activity.id,
      'DAILY',
      utcDateKey(now),
      delta,
      now,
    );
    await repos.activity.incrementEvent(
      playerId,
      activity.id,
      'WEEKLY',
      utcWeekKey(now),
      delta,
      now,
    );
  }

  const conditionTypes: number[] = [];
  if (input.conditionType !== undefined) conditionTypes.push(input.conditionType);
  if (input.conditionTypes) {
    for (const ct of input.conditionTypes) {
      if (!conditionTypes.includes(ct)) conditionTypes.push(ct);
    }
  }
  for (const conditionType of conditionTypes) {
    for (const def of index.parity.quests) {
      if (def.condition_type !== conditionType) continue;
      const periodKey = questPeriodKey(
        def.refresh_type,
        index.refreshTypesById.get(def.refresh_type),
        now,
      );
      const existing = await repos.quests.find(playerId, String(def.id), periodKey);
      if (existing?.claimedAt != null) continue;
      const target = questTargetFromCondition(def.condition_param1);
      const next = Math.min(target, (existing?.progress ?? 0) + delta);
      await repos.quests.upsertProgress(playerId, String(def.id), periodKey, next, now);
    }
  }

  if (input.newbieType !== undefined) {
    for (const def of index.parity.newbieQuests) {
      if (def.newbie_quest_type !== input.newbieType) continue;
      const existing = await repos.newbieQuests.find(playerId, String(def.idnewbie_quest));
      if (existing?.claimedAt != null) continue;
      const target = newbieQuestTarget(def);
      const next = Math.min(target, (existing?.progress ?? 0) + delta);
      await repos.newbieQuests.upsertProgress(playerId, String(def.idnewbie_quest), next, now);
    }
  }
}

export async function claimActivityReward(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  rewardId: number,
  now: number,
): Promise<ActivityClaimResponse> {
  const index = getQuestIndex(tables);
  const track = index.activityRewardsById.get(rewardId);
  if (!track || !track.active) {
    throw appError('NOT_FOUND', `活跃奖励不存在: ${rewardId}`, { rewardId });
  }
  await settlePlayerState(repos, tables, playerId, now);
  await repos.players.findByIdForUpdate(playerId);
  const input = await readActivityInputs(repos, tables, playerId, now);
  const before = buildActivityResponse(
    tables,
    index,
    input.player,
    input.dailyEvents,
    input.weeklyEvents,
    input.claims,
    now,
  );
  const trackView = before.rewardTracks.find((row) => row.id === String(rewardId));
  if (!trackView) throw appError('NOT_FOUND', `活跃奖励不存在: ${rewardId}`);
  if (trackView.claimed) {
    throw appError('EVENT_ALREADY_CLAIMED', '该活跃奖励今日已领取', { rewardId });
  }
  if (trackView.score <= 0) {
    throw appError('PREREQUISITE_NOT_MET', '该活跃奖励轨道尚未获得进度', {
      rewardId,
      score: trackView.score,
    });
  }
  const dateKey = utcDateKey(now);
  const reserved = await repos.activity.insertClaim({
    playerId,
    claimType: 'REWARD',
    targetId: rewardId,
    periodKey: dateKey,
    scoreSnapshot: trackView.score,
    rewardsJson: JSON.stringify(trackView.rewards),
    claimedAt: now,
  });
  if (!reserved) {
    throw appError('EVENT_ALREADY_CLAIMED', '该活跃奖励今日已领取', { rewardId });
  }
  const rewards = trackView.rewards.map((reward) => ({ ...reward }));
  if (rewards.length > 0) {
    await applyRewardsWithLedger(repos, tables, playerId, rewards, now, {
      sourceType: 'ACTIVITY_REWARD',
      sourceId: String(rewardId),
      idempotencyKey: `activity:reward:${rewardId}:${dateKey}`,
    });
  }
  const afterInput = await readActivityInputs(repos, tables, playerId, now);
  const after = buildActivityResponse(
    tables,
    index,
    afterInput.player,
    afterInput.dailyEvents,
    afterInput.weeklyEvents,
    afterInput.claims,
    now,
  );
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return { activity: after, rewards, playerState };
}

export async function claimActivityChest(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  rankId: number,
  now: number,
): Promise<ActivityClaimResponse> {
  const index = getQuestIndex(tables);
  const rank = index.parity.activityRanks.find((row) => row.id === rankId);
  if (!rank) throw appError('NOT_FOUND', `活跃宝箱不存在: ${rankId}`, { rankId });
  await settlePlayerState(repos, tables, playerId, now);
  await repos.players.findByIdForUpdate(playerId);
  const input = await readActivityInputs(repos, tables, playerId, now);
  const before = buildActivityResponse(
    tables,
    index,
    input.player,
    input.dailyEvents,
    input.weeklyEvents,
    input.claims,
    now,
  );
  const chest = before.chests.find((row) => row.id === String(rankId));
  if (!chest) throw appError('NOT_FOUND', `活跃宝箱不存在: ${rankId}`);
  if (chest.claimed) {
    throw appError('EVENT_ALREADY_CLAIMED', '该活跃宝箱今日已领取', { rankId });
  }
  if (before.score < rank.req) {
    throw appError('PREREQUISITE_NOT_MET', `活跃度不足（${before.score}/${rank.req}）`, {
      rankId,
      score: before.score,
      requiredScore: rank.req,
    });
  }
  const dateKey = utcDateKey(now);
  const reserved = await repos.activity.insertClaim({
    playerId,
    claimType: 'CHEST',
    targetId: rankId,
    periodKey: dateKey,
    scoreSnapshot: before.score,
    rewardsJson: JSON.stringify(chest.rewards),
    claimedAt: now,
  });
  if (!reserved) {
    throw appError('EVENT_ALREADY_CLAIMED', '该活跃宝箱今日已领取', { rankId });
  }
  const rewards = chest.rewards.map((reward) => ({ ...reward }));
  if (rewards.length > 0) {
    await applyRewardsWithLedger(repos, tables, playerId, rewards, now, {
      sourceType: 'ACTIVITY_CHEST',
      sourceId: String(rankId),
      idempotencyKey: `activity:chest:${rankId}:${dateKey}`,
    });
  }
  const afterInput = await readActivityInputs(repos, tables, playerId, now);
  const after = buildActivityResponse(
    tables,
    index,
    afterInput.player,
    afterInput.dailyEvents,
    afterInput.weeklyEvents,
    afterInput.claims,
    now,
  );
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return { activity: after, rewards, playerState };
}

function titleRequiredRank(row: AchievementTableRow): number {
  const ranks: Record<number, number> = {
    1: 1,
    2: 1,
    3: 1,
    4: 2,
    5: 4,
    6: 8,
    7: 16,
    8: 32,
    9: 1,
    10: 2,
    11: 4,
    12: 8,
    13: 16,
    14: 32,
  };
  return ranks[row.idachievement] ?? 999;
}

function titleRequirementLabel(requiredRank: number): string {
  if (requiredRank === 1) return '神将榜第 1 名';
  return `神将榜前 ${requiredRank} 名`;
}

function titleExpiresAt(def: AchievementTableRow, claimedAt: number): number | null {
  if (!Number.isFinite(def.time_limit) || def.time_limit <= 0) return null;
  return claimedAt + def.time_limit * 1000;
}

function buildTitlesResponse(
  index: QuestIndex,
  owned: readonly PlayerTitleRow[],
  arenaRank: ArenaRankingRow | null,
  now: number,
): TitlesResponse {
  const ownedById = new Map(owned.map((row) => [row.titleId, row]));
  const titles: TitleView[] = index.parity.achievements.map((def) => {
    const requiredArenaRank = titleRequiredRank(def);
    const own = ownedById.get(def.idachievement);
    const expiresAt = own ? titleExpiresAt(def, own.claimedAt) : null;
    const expired = expiresAt !== null && now >= expiresAt;
    const claimed = own !== undefined && !expired;
    const eligible = arenaRank !== null && arenaRank.rank <= requiredArenaRank;
    return {
      id: String(def.idachievement),
      name: def.name,
      description: def.desc,
      color: def.color,
      timeLimitSec: def.time_limit,
      requirement: titleRequirementLabel(requiredArenaRank),
      requiredArenaRank,
      currentArenaRank: arenaRank?.rank ?? null,
      claimable: !claimed && eligible,
      claimed,
      expired,
      equipped: claimed && own?.isEquipped === true,
      claimedAt: own?.claimedAt ?? null,
      expiresAt,
    };
  });
  const equipped = titles.find((title) => title.equipped) ?? null;
  return {
    titles,
    equippedTitleId: equipped?.id ?? null,
    equippedTitleName: equipped?.name ?? null,
  };
}

export async function getTitles(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<TitlesResponse> {
  const index = getQuestIndex(tables);
  const [owned, arenaRank] = await Promise.all([
    repos.titles.listByPlayer(playerId),
    repos.arena.findByPlayerId(playerId),
  ]);
  return buildTitlesResponse(index, owned, arenaRank, now);
}

export async function claimTitle(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  titleId: number,
  now: number,
): Promise<TitleClaimResponse> {
  const index = getQuestIndex(tables);
  const def = index.achievementsById.get(titleId);
  if (!def) throw appError('NOT_FOUND', `称号不存在: ${titleId}`, { titleId });
  await repos.players.findByIdForUpdate(playerId);
  const arenaRank = await repos.arena.findByPlayerId(playerId);
  const owned = await repos.titles.listByPlayer(playerId);
  const existing = owned.find((row) => row.titleId === titleId);
  const expiresAt = existing ? titleExpiresAt(def, existing.claimedAt) : null;
  const expired = expiresAt !== null && now >= expiresAt;
  if (existing && !expired) {
    throw appError('EVENT_ALREADY_CLAIMED', '该称号已领取', { titleId });
  }
  const requiredRank = titleRequiredRank(def);
  if (!arenaRank || arenaRank.rank > requiredRank) {
    throw appError('PREREQUISITE_NOT_MET', `尚未满足称号条件：${titleRequirementLabel(requiredRank)}`, {
      titleId,
      requiredArenaRank: requiredRank,
      currentArenaRank: arenaRank?.rank ?? null,
    });
  }
  if (existing) {
    await repos.titles.renew(playerId, titleId, now);
  } else {
    const inserted = await repos.titles.claim(playerId, titleId, now);
    if (!inserted) {
      throw appError('EVENT_ALREADY_CLAIMED', '该称号已领取', { titleId });
    }
  }
  const refreshed = await repos.titles.listByPlayer(playerId);
  const titles = buildTitlesResponse(index, refreshed, arenaRank, now);
  const title = titles.titles.find((row) => row.id === String(titleId));
  if (!title) throw appError('INTERNAL_ERROR', '称号状态异常');
  return { title, titles };
}

export async function equipTitle(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  titleId: number,
  now: number,
): Promise<TitlesResponse> {
  const index = getQuestIndex(tables);
  if (!index.achievementsById.has(titleId)) {
    throw appError('NOT_FOUND', `称号不存在: ${titleId}`, { titleId });
  }
  const def = index.achievementsById.get(titleId);
  if (!def) throw appError('NOT_FOUND', `称号不存在: ${titleId}`, { titleId });
  await repos.players.findByIdForUpdate(playerId);
  const owned = await repos.titles.listByPlayer(playerId);
  const current = owned.find((row) => row.titleId === titleId);
  const expiresAt = current ? titleExpiresAt(def, current.claimedAt) : null;
  if (!current || (expiresAt !== null && now >= expiresAt)) {
    throw appError('PREREQUISITE_NOT_MET', '该称号已过期或尚未获得', { titleId });
  }
  const equipped = await repos.titles.equip(playerId, titleId, now);
  if (!equipped) {
    throw appError('PREREQUISITE_NOT_MET', '尚未获得该称号', { titleId });
  }
  const [refreshed, arenaRank] = await Promise.all([
    repos.titles.listByPlayer(playerId),
    repos.arena.findByPlayerId(playerId),
  ]);
  return buildTitlesResponse(index, refreshed, arenaRank, now);
}

export function parseRewardList(raw: string, label: string): Reward[] {
  const parsed = RewardListSchema.safeParse(JSON.parse(raw) as unknown);
  if (!parsed.success) throw appError('INTERNAL_ERROR', `${label} 奖励数据损坏`);
  return parsed.data;
}

export function getActiveEquippedTitleId(
  tables: LoadedTables,
  owned: readonly PlayerTitleRow[],
  now: number,
): number | null {
  const equipped = owned.find((row) => row.isEquipped);
  if (!equipped) return null;
  const def = getQuestIndex(tables).achievementsById.get(equipped.titleId);
  if (!def) return null;
  const expiresAt = titleExpiresAt(def, equipped.claimedAt);
  if (expiresAt !== null && now >= expiresAt) return null;
  return equipped.titleId;
}

export function getEquippedTitleName(
  tables: LoadedTables,
  owned: readonly PlayerTitleRow[],
  now: number,
): string | null {
  const activeId = getActiveEquippedTitleId(tables, owned, now);
  if (activeId === null) return null;
  return getQuestIndex(tables).achievementsById.get(activeId)?.name ?? null;
}
