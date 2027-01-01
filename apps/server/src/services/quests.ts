/**
 * WP5 authoritative quest / activity / newbie / title service.
 *
 * Every mutation runs inside the caller's DB transaction. Reward payouts go
 * through the shared reward ledger with a deterministic idempotency key.
 */
import { sql } from 'drizzle-orm';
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
  type ActivityQuestItemView,
  type ActivityQuestsView,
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
    newbieById: new Map(parity.newbieQuests.map((row) => [String(row.idnewbie_quest), row])),
    // device 表已 ZigZag 解码：newbie_quest_type 直接使用 1..14，不再做 /2 或 *2 映射。
    newbieTypesByTypeId: new Map(
      parity.newbieQuestTypes.map((row) => [row.idnewbie_quest_type, row]),
    ),
    activityById: new Map(parity.activitys.map((row) => [row.id, row])),
    activityRewardsById: new Map(parity.activityRewards.map((row) => [row.id, row])),
    activityTreasuresByTrack: new Map(
      parity.activityTreasures.map((row) => [row.idactivity_reward, row]),
    ),
    achievementsById: new Map(parity.achievements.map((row) => [row.idachievement, row])),
  };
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

/**
 * 原版活跃度宝箱奖励（原表驱动，替换旧硬编码 ACTIVITY_CHEST_REWARDS）。
 * ref: js-origin/extracted/tables/device/quests.json id=69/70/71/72 活跃奖励一~四
 *   condition_type=62（quest_condition_types id=62 activity_bonus）、condition_param0=宝箱档位 1..4、condition_param1=1；
 *   quest_rewards.json idquest=69..72 reward_type=11(STAMINA) param1=1 → 每档 STAMINA×1。
 */
export function activityChestRewards(tables: LoadedTables, index: QuestIndex, rankId: number): Reward[] {
  const questRows = index.parity.quests.filter(
    (row) => isActivityChestQuestRow(row) && row.condition_param0 === rankId,
  );
  const rewards: Reward[] = [];
  for (const row of questRows) {
    rewards.push(...questRewards(tables, index.parity, String(row.id)));
  }
  return mergeRewards(rewards).map((reward) => ({ ...reward }));
}

/**
 * 判断是否为原版活跃度宝箱奖励任务（quests.json id=69..72：condition_type=62、condition_param1=1）。
 * 这类行只作为活跃宝箱（activity_ranks.req 门槛 + player_activity_claims 幂等）的奖励来源，
 * 不得进入主任务列表与 /quests/:id/claim，否则同一份宝箱奖励可被双领。
 * ref: 审计 R2-P2-02 + js-origin device/quests.json id=69..72 + quest_condition_types.json#62
 */
function isActivityChestQuestRow(row: Pick<QuestTableRow, 'condition_type' | 'condition_param1'>): boolean {
  return row.condition_type === 62 && row.condition_param1 === 1;
}

/**
 * condition_type=62 activity_bonus：condition_param0=level（activity_ranks.id），
 * 门槛取原版 activity_ranks.req（10/50/80/100），达标即完成（1），不得用 floor(activityScore/10) 近似。
 * ref: js-origin device/activity_ranks.json + device/quest_condition_types.json#62（param0_name=level）
 */
export function activityBonusProgress(
  activityScore: number,
  level: number,
  activityRanks: readonly { id: number; req: number }[],
): number {
  const rank = activityRanks.find((row) => row.id === level);
  if (!rank) return 0;
  const score = Number.isFinite(activityScore) ? Math.max(0, Math.floor(activityScore)) : 0;
  return score >= rank.req ? 1 : 0;
}

function clearedCampaignCount(snapshot: PlayerGameplaySnapshot): number {
  return snapshot.campaign.reduce(
    (sum, row) =>
      sum + (row.clearedAt !== null ? Math.max(1, row.clears) : 0),
    0,
  );
}

/**
 * M0-03 (TD-SRV-056): 原版 campaign_battle_win（condition_type=3）的 condition_param0 是原版战役 ID，
 * condition_param1 是战役内节点（campaign_troops.idtroop）而非通关次数。
 * 战役→js-next 章节映射来自 data/tables/seed/campaign-parity-report.json 的 chestAndBountyCampaigns，
 * 主线战役（57/58/60/70/71）按原版 campaigns.name 与 stages.json chapterName 同名章节对应。
 */
const ORIGINAL_CAMPAIGN_CHAPTER: Readonly<Record<number, number>> = Object.freeze({
  1: 1,
  2: 27,
  3: 27,
  7: 27,
  8: 29,
  11: 32,
  12: 33,
  13: 35,
  30: 34,
  48: 36,
  50: 28,
  51: 31,
  52: 35,
  53: 36,
  57: 4,
  58: 5,
  60: 6,
  70: 3,
  71: 7,
});

/** 原版 campaign_troops.idtroop 序列（57/58 为 12 节点稀疏 ID，70 为 5 节点；其余战役 1..20）。 */
const ORIGINAL_CAMPAIGN_TROOP_IDS: Readonly<Record<number, readonly number[]>> = Object.freeze({
  57: Object.freeze([1, 3, 5, 6, 7, 10, 11, 12, 15, 16, 17, 20]),
  58: Object.freeze([1, 2, 5, 6, 7, 10, 11, 12, 15, 16, 17, 20]),
  70: Object.freeze([1, 2, 3, 4, 5]),
});
const ORIGINAL_CAMPAIGN_DEFAULT_TROOPS: readonly number[] = Object.freeze(
  Array.from({ length: 20 }, (_, index) => index + 1),
);
const STAGES_PER_CHAPTER = 6;

function clearedOriginalCampaignProgress(
  snapshot: PlayerGameplaySnapshot,
  campaignId: number | null | undefined,
  troopParam: number | null | undefined,
): number {
  if (campaignId == null || campaignId <= 0) return 0;
  const chapter = ORIGINAL_CAMPAIGN_CHAPTER[campaignId];
  if (!chapter) return 0;
  const troopIds = ORIGINAL_CAMPAIGN_TROOP_IDS[campaignId] ?? ORIGINAL_CAMPAIGN_DEFAULT_TROOPS;
  const target = questTargetFromCondition(troopParam ?? undefined);
  const troopId = Math.max(1, Math.floor(troopParam ?? 1));
  const ordinalIndex = troopIds.indexOf(troopId);
  // 超过战役最大节点 ID（如主线东吴霸王 p1=40 对 campaign 71 的 20 节点）视为通关整个战役末节点。
  const ordinal = ordinalIndex >= 0 ? ordinalIndex + 1 : troopIds.length;
  const stageIndex = Math.min(
    STAGES_PER_CHAPTER,
    Math.max(1, Math.ceil((ordinal * STAGES_PER_CHAPTER) / troopIds.length)),
  );
  const stageId = `stage_${chapter}_${stageIndex}`;
  const cleared = snapshot.campaign.some(
    (row) => row.stageId === stageId && row.clearedAt !== null,
  );
  return cleared ? target : 0;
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
 * 快照推导任务条件进度；其余条件类型的进度由 gameplay 事件埋点通过 recordQuestEvent
 * 写入 player_quests，再由 questProgressOnRow 与快照推导值取 max 合并。
 */
function deriveQuestProgress(
  tables: LoadedTables,
  index: QuestIndex,
  snapshot: PlayerGameplaySnapshot,
  row: QuestTableRow,
  activityScore: number,
): number {
  switch (row.condition_type) {
    case 1:
    case 26:
      return snapshot.player.level;
    case 3:
      // ref: quest_condition_types.id=3 campaign_battle_win param0=campaign param1=troop
      return clearedOriginalCampaignProgress(
        snapshot,
        row.condition_param0,
        row.condition_param1,
      );
    case 27:
      // ref: quest_condition_types.id=27 campaign_battle（count 事件计数，由 routes/campaign.ts 埋点驱动）
      return 0;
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
    case 53: {
      // ref: quests.id=46 condition_type=53 condition_param1=10（已解码真值，禁止再 /2；
      // quest_condition_types.id=53 name=reach_rank, param1_name=rank）。
      // 产品口径（2026-12-30）：竞技场进入前 condition_param1 名（rank 1..10）即达成。
      if (!snapshot.arenaRank) return 0;
      const targetRank = Math.max(1, Math.floor(row.condition_param1 ?? 1));
      const rank = Math.floor(snapshot.arenaRank.rank);
      return rank >= 1 && rank <= targetRank ? targetRank : 0;
    }
    case 62:
      // ref: 审计 R2-P2-02 — 按 activity_ranks.req（10/50/80/100）判定宝箱档位门槛
      return activityBonusProgress(activityScore, row.condition_param0 ?? 0, index.parity.activityRanks);
    default:
      return 0;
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
  index: QuestIndex,
  snapshot: PlayerGameplaySnapshot,
  quest: QuestTableRow,
  stored: PlayerQuestRow | undefined,
  activityScore: number,
): number {
  const derived = deriveQuestProgress(tables, index, snapshot, quest, activityScore);
  // ref: quest_condition_types.id=3 为快照权威条件，历史事件累加的脏进度不得计入。
  if (quest.condition_type === 3) return derived;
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
    // ref: 审计 R2-P2-02 — 活跃宝箱奖励任务由 /activity/chests 专用接口发放，主任务列表不暴露。
    if (isActivityChestQuestRow(def)) continue;
    const periodKey = questPeriodKey(
      def.refresh_type,
      index.refreshTypesById.get(def.refresh_type),
      now,
    );
    const stored = storedByKey.get(`${def.id}:${periodKey}`);
    const progress = questProgressOnRow(tables, index, snapshot, def, stored, activityScore);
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
  // ref: 审计 R2-P2-02 — 活跃宝箱奖励任务不可通过主任务领取入口领取，防止与活跃宝箱双领。
  if (isActivityChestQuestRow(def)) throw appError('NOT_FOUND', `任务不存在: ${questId}`, { questId });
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
  const rawProgress = questProgressOnRow(tables, index, snapshot, def, stored, activityScore);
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

export interface QuestDonateResponse {
  questId: string;
  conditionType: number;
  resource: string;
  amount: number;
  progress: number;
  target: number;
}

const DONATE_ITEM_BY_CONDITION: Readonly<Record<number, string>> = Object.freeze({
  // ref: 原版 quest_condition_types id=5 cost_relic(relic)/id=6 cost_gem(gem)；seed p7-items-codex.json item_treasure_orig_13=文物古籍, item_treasure_orig_14=珠宝
  5: 'item_treasure_orig_13',
  6: 'item_treasure_orig_14',
});

/**
 * M0-04 (TD-SRV-057): 师门/国家捐献任务（ct=2 钱币 / 5 古籍 / 6 珠宝 / 7 灵气）显式捐献入口。
 * 原版 quests 2001/2002/2004/2005（idquest_type=3 师门任务）与 3001/3002/3004/3005（idquest_type=5 国家任务）
 * 的 condition_param1 即需捐献数量；本函数在事务内校验余额并扣减后写入任务进度。
 */
export async function donateQuest(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  questId: string,
  now: number,
): Promise<QuestDonateResponse> {
  const index = getQuestIndex(tables);
  const def = index.questsById.get(questId);
  if (!def) throw appError('NOT_FOUND', `任务不存在: ${questId}`, { questId });
  const conditionType = def.condition_type;
  if (conditionType !== 2 && conditionType !== 5 && conditionType !== 6 && conditionType !== 7) {
    throw appError('VALIDATION_ERROR', '该任务不支持捐献', { questId, conditionType });
  }
  await settlePlayerState(repos, tables, playerId, now);
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', `玩家不存在: ${playerId}`, { playerId });
  const periodKey = questPeriodKey(
    def.refresh_type,
    index.refreshTypesById.get(def.refresh_type),
    now,
  );
  const stored = await repos.quests.find(playerId, questId, periodKey);
  if (stored?.claimedAt != null) {
    throw appError('EVENT_ALREADY_CLAIMED', '该任务奖励已领取', { questId, periodKey });
  }
  const target = questTargetFromCondition(def.condition_param1);
  if ((stored?.progress ?? 0) >= target) {
    throw appError('VALIDATION_ERROR', '该任务捐献进度已达成', { questId, target });
  }
  let resource: string;
  if (conditionType === 2) {
    // ref: quest_condition_types.id=2 cost_money param1_name=money；quests.id=2001/3001 condition_param1=5000
    resource = 'copper';
    if (player.copper < target) {
      throw appError('INSUFFICIENT_RESOURCES', `铜钱不足，需要 ${target}`, {
        resource,
        required: target,
        available: player.copper,
      });
    }
    await repos.players.update(playerId, { copper: player.copper - target, updatedAt: now });
    await recordQuestEvent(repos, tables, playerId, {
      conditionType: 2,
      questIds: [def.id],
      delta: target,
      now,
    });
  } else if (conditionType === 7) {
    // ref: quest_condition_types.id=7 cost_mana param1_name=mana；quests.id=2002/3002 condition_param1=5000
    resource = 'spirit';
    if (player.spirit < target) {
      throw appError('INSUFFICIENT_RESOURCES', `灵气不足，需要 ${target}`, {
        resource,
        required: target,
        available: player.spirit,
      });
    }
    await repos.players.update(playerId, { spirit: player.spirit - target, updatedAt: now });
    await recordQuestEvent(repos, tables, playerId, {
      conditionType: 7,
      questIds: [def.id],
      delta: target,
      now,
    });
  } else {
    const itemId = DONATE_ITEM_BY_CONDITION[conditionType]!;
    resource = itemId;
    const row = await repos.inventory.findByPlayerItem(playerId, itemId, 0);
    const available = row?.quantity ?? 0;
    if (!row || available < target) {
      throw appError('INSUFFICIENT_RESOURCES', `捐献道具不足，需要 ${target}`, {
        resource,
        required: target,
        available,
      });
    }
    const remaining = available - target;
    if (remaining <= 0) {
      await repos.p5.growth.deleteInventoryRow(playerId, row.id);
    } else {
      await repos.p5.growth.updateInventoryQuantity(playerId, row.id, remaining, now);
    }
    if (conditionType === 6) {
      // ref: quest_condition_types.id=6 cost_gem param1_name=gem；quests.id=2004/3004 condition_param1=1
      await recordQuestEvent(repos, tables, playerId, {
        conditionType: 6,
        questIds: [def.id],
        delta: target,
        now,
      });
    } else {
      // ref: quest_condition_types.id=5 cost_relic param1_name=relic；quests.id=2005/3005 condition_param1=1
      await recordQuestEvent(repos, tables, playerId, {
        conditionType: 5,
        questIds: [def.id],
        delta: target,
        now,
      });
    }
  }
  return {
    questId: def.id ? String(def.id) : questId,
    conditionType,
    resource,
    amount: target,
    progress: target,
    target,
  };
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
    typeId: type?.idnewbie_quest_type ?? row.newbie_quest_type,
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


/* ---------------- PARITY-F02: activity_quest_templates (21) ---------------- */

export interface ActivityQuestProgressInfo {
  templateId: number;
  count: number;
}

export interface ActivityQuestClaimInfo {
  templateId: number;
  claimedAt: number;
}

const ACTIVITY_QUEST_DESC_TEXT: Readonly<Record<number, string>> = Object.freeze({
  1: '聊天频道或好友界面点击“添加关注”，可加为好友。',
  2: '在主城击杀小妖、老妖等任意主城三头怪。',
  3: '打开星灵界面，激活星灵中的青龙阶心宿7层。',
  4: '加入同盟后，打开同盟捐献界面，进行一次高级捐献。',
  5: '点击任一地方出现的人名对其进行赠送鲜花的操作。',
  6: '参加一次每晚19:55举行的“比武大会”活动。',
  7: '点击任一地方出现的人名对其进行赠送鲜花的操作。',
  8: '加入同盟后，打开同盟捐献界面，进行一次高级捐献。',
  9: '在主城击杀一头每天中午12点中央刷新的复仇魔王。',
  10: '击杀一次同盟活动四象封魔中的“普通白虎”。',
  11: '打开装备界面，进行装备和武器的升级。',
  12: '打开神将录，进行对明月联军的挑战。',
  13: '点击任一地方出现的人名对其进行赠送鲜花的操作。',
  14: '加入同盟后，打开同盟捐献界面，进行一次高级捐献。',
  15: '地宫中挑战通关一关后可获取对应紫品宝石或护符。',
  16: '打开木人界面，进行木人挑战至高级层。',
  17: '打开挑战界面，进行明月三星难度的挑战。',
  18: '打开寻游界面，进行25级寻游关卡迷宫的挑战。',
});

const ACTIVITY_QUEST_DAY_OFFSET_SECONDS: Readonly<Record<number, number>> = Object.freeze({
  1: 172800,
  2: 345600,
  3: 604800,
});

function effectiveActivityQuestTarget(templateId: number, needClearTimes: number): number {
  // ref: device/activity_quest_templates.json id=5/7/13 tips='送花99朵' (need_clear_times=1 但需满 99 朵)
  if (templateId === 5 || templateId === 7 || templateId === 13) return 99;
  return needClearTimes;
}

export function mapActivityQuestReward(rewardType: number, awardParam: number): Reward | null {
  const amount = Math.max(1, Math.floor(awardParam));
  return resolveOriginalTreasureReward(rewardType, amount);
}

function activityQuestDeadlineMs(baseMs: number, dayIndex: number): number {
  const secOffset = ACTIVITY_QUEST_DAY_OFFSET_SECONDS[dayIndex] ?? 172800;
  return baseMs + secOffset * 1000;
}

/** ref: Global.cs:1149-1160 get_Last_RefreshTime 与 wave7-common.ts currentBusinessDayStartMs (UTC+8 05:00 日切)。 */
function activityQuestRefreshBaseMs(createdAt: number): number {
  const offset = 8 * 3_600_000;
  const pseudo = Math.floor(createdAt) + offset;
  const dayMs = 86_400_000;
  const shiftMs = 5 * 3_600_000;
  const shiftedDayStart = Math.floor((pseudo - shiftMs) / dayMs) * dayMs + shiftMs;
  return shiftedDayStart - offset;
}

function numField(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

type ActivityQuestRawExec = {
  execute?: (query: ReturnType<typeof sql.raw>) => Promise<{ rows?: unknown[] }>;
  run?: (query: ReturnType<typeof sql.raw>) => Promise<{ rows?: unknown[] }>;
};

async function queryActivityQuestRaw(
  exec: unknown,
  text: string,
  params: readonly unknown[] = [],
): Promise<Record<string, unknown>[]> {
  const chunks = text.split('?');
  let query = sql.raw(chunks[0] ?? '');
  for (let index = 0; index < params.length; index += 1) {
    query = sql`${query}${params[index] ?? null}${sql.raw(chunks[index + 1] ?? '')}`;
  }
  const rawExec = exec as ActivityQuestRawExec;
  const result =
    typeof rawExec.execute === 'function' ? await rawExec.execute(query) : await rawExec.run!(query);
  return (result?.rows ?? []) as Record<string, unknown>[];
}

function buildActivityQuestsViewFromRows(
  templates: QuestsParityFile['activityQuestTemplates'],
  playerCreatedAt: number,
  now: number,
  progressRows: readonly ActivityQuestProgressInfo[],
  claimRows: readonly ActivityQuestClaimInfo[],
): ActivityQuestsView {
  const baseMs = activityQuestRefreshBaseMs(playerCreatedAt);
  const countMap = new Map(progressRows.map((r) => [r.templateId, r.count]));
  const claimedSet = new Set(claimRows.map((r) => r.templateId));

  const progressById = new Map<number, number>();
  const finishedById = new Map<number, boolean>();
  for (const row of templates) {
    const target = effectiveActivityQuestTarget(row.id, row.need_clear_times);
    const progress = Math.max(0, Math.min(target, Math.floor(countMap.get(row.id) ?? 0)));
    progressById.set(row.id, progress);
    finishedById.set(row.id, progress >= target);
  }

  const items: ActivityQuestItemView[] = templates
    .slice()
    .sort((a, b) => a.id - b.id)
    .map((row) => {
      const dayIndex = (row.questday_index === 2 || row.questday_index === 3 ? row.questday_index : 1) as 1 | 2 | 3;
      const deadlineAt = activityQuestDeadlineMs(baseMs, dayIndex);
      const expired = now >= deadlineAt;
      const target = effectiveActivityQuestTarget(row.id, row.need_clear_times);
      const progress = progressById.get(row.id) ?? 0;
      const claimed = claimedSet.has(row.id);
      const finished =
        row.id === 19 || row.id === 20 || row.id === 21
          ? templates
              .filter((t) => t.questday_index === row.questday_index && t.id !== 19 && t.id !== 20 && t.id !== 21)
              .every((t) => finishedById.get(t.id) === true)
          : progress >= target;
      const reward = mapActivityQuestReward(row.award_type, row.award_param) ?? { type: 'COPPER' as const, amount: 1 };
      const batchBonus = row.id === 19 || row.id === 20 || row.id === 21;
      return {
        id: row.id,
        dayIndex,
        needClearTimes: row.need_clear_times,
        target,
        progress: Math.min(target, progress),
        tips: row.tips,
        descText: row.desc ? (ACTIVITY_QUEST_DESC_TEXT[row.id] ?? '') : '',
        reward,
        batchBonus,
        finished,
        claimed,
        claimable: !claimed && !expired && finished,
      };
    });

  const batches = ([1, 2, 3] as const).map((dayIndex) => {
    const deadlineAt = activityQuestDeadlineMs(baseMs, dayIndex);
    const remainingSeconds = Math.max(0, Math.floor((deadlineAt - now) / 1000));
    const normalItems = items.filter((i) => i.dayIndex === dayIndex && i.id !== 19 && i.id !== 20 && i.id !== 21);
    const settledCount = normalItems.filter((i) => i.finished).length;
    const requiredCount = normalItems.length;
    const allDone = normalItems.length > 0 && normalItems.every((i) => i.finished);
    const settleId = dayIndex === 1 ? 19 : dayIndex === 2 ? 20 : 21;
    const settleItem = items.find((i) => i.id === settleId);
    const expired = now >= deadlineAt;
    return {
      dayIndex,
      deadlineAt,
      remainingSeconds,
      settledCount,
      requiredCount,
      claimableSettleId: allDone && !expired && !settleItem?.claimed ? settleId : null,
    };
  });

  const activeDay = now < batches[0]!.deadlineAt ? 1 : now < batches[1]!.deadlineAt ? 2 : 3;
  return {
    dayIndex: activeDay,
    periodKey: `register:${Math.floor(playerCreatedAt / 1000)}`,
    batches,
    items,
  };
}

async function readActivityQuestState(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<{ createdAt: number; progress: ActivityQuestProgressInfo[]; claims: ActivityQuestClaimInfo[] }> {
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const [pRows, cRows] = await Promise.all([
    queryActivityQuestRaw(repos.exec, 'SELECT template_id, count FROM p9_activity_quest_progress WHERE player_id = ?', [playerId]),
    queryActivityQuestRaw(repos.exec, 'SELECT template_id, claimed_at FROM p9_activity_quest_claims WHERE player_id = ?', [playerId]),
  ]);
  return {
    createdAt: player.createdAt,
    progress: pRows.map((r) => ({ templateId: numField(r.template_id), count: numField(r.count) })),
    claims: cRows.map((r) => ({ templateId: numField(r.template_id), claimedAt: numField(r.claimed_at) })),
  };
}

export async function getActivityQuestsView(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<ActivityQuestsView> {
  const templates = getQuestIndex(tables).parity.activityQuestTemplates;
  const state = await readActivityQuestState(repos, playerId, now);
  return buildActivityQuestsViewFromRows(templates, state.createdAt, now, state.progress, state.claims);
}

export async function claimActivityQuestTemplate(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  templateId: number,
  now: number,
): Promise<{
  operate: 'OK';
  templateId: number;
  claimedId: number;
  rewards: Reward[];
  activityQuests: ActivityQuestsView;
  playerState: PlayerStateResponse;
}> {
  const templates = getQuestIndex(tables).parity.activityQuestTemplates;
  const def = templates.find((t) => t.id === templateId);
  if (!def) throw appError('NOT_FOUND', '活跃任务模板不存在: ' + templateId, { templateId });
  // 事务内先锁玩家行串行化同账号并发领奖
  await repos.players.findByIdForUpdate(playerId);
  const viewBefore = await getActivityQuestsView(repos, tables, playerId, now);
  const item = viewBefore.items.find((i) => i.id === templateId);
  if (!item) throw appError('NOT_FOUND', '活跃任务模板不存在: ' + templateId, { templateId });
  if (item.claimed) {
    throw appError('EVENT_ALREADY_CLAIMED', '该活跃任务奖励已领取', { templateId });
  }
  if (!item.claimable || now >= viewBefore.batches[item.dayIndex - 1]!.deadlineAt) {
    throw appError('PREREQUISITE_NOT_MET', item.finished ? '该批活跃任务已超过领取期限' : '活跃任务尚未达成', { templateId, progress: item.progress, needClearTimes: item.needClearTimes });
  }

  await queryActivityQuestRaw(
    repos.exec,
    'INSERT INTO p9_activity_quest_claims (player_id, template_id, claimed_at) VALUES (?, ?, ?) ON CONFLICT (player_id, template_id) DO NOTHING',
    [playerId, templateId, now],
  );
  const afterClaimRows = await queryActivityQuestRaw(
    repos.exec,
    'SELECT claimed_at FROM p9_activity_quest_claims WHERE player_id = ? AND template_id = ?',
    [playerId, templateId],
  );
  if (numField(afterClaimRows[0]?.claimed_at) !== now) {
    throw appError('EVENT_ALREADY_CLAIMED', '该活跃任务奖励已领取', { templateId });
  }

  const reward = item.reward;
  const rewards: Reward[] = reward ? [reward] : [];
  if (rewards.length > 0) {
    await applyRewardsWithLedger(repos, tables, playerId, rewards, now, {
      sourceType: 'ACTIVITY_QUEST',
      sourceId: String(templateId),
      idempotencyKey: `activity-quest:${playerId}:${templateId}`,
    });
  }
  const afterView = await getActivityQuestsView(repos, tables, playerId, now);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    operate: 'OK',
    templateId,
    claimedId: templateId,
    rewards,
    activityQuests: afterView,
    playerState,
  };
}

export type ActivityQuestSpecialEvent =
  | 'friend_add'
  | 'revenge_demon_kill'
  | 'spirit_qinglong_5'
  | 'guild_high_donate'
  | 'seal_normal_white_tiger'
  | 'equip_to_40'
  | 'mingyue_army_clear'
  | 'mingyue_3star_clear'
  | 'maze_25_clear'
  | 'dummy_floor2';

const SPECIAL_EVENT_TEMPLATE_IDS: Readonly<Record<ActivityQuestSpecialEvent, readonly number[]>> = Object.freeze({
  friend_add: [1],
  revenge_demon_kill: [9],
  spirit_qinglong_5: [3],
  guild_high_donate: [4, 8, 14],
  seal_normal_white_tiger: [10],
  equip_to_40: [11],
  mingyue_army_clear: [12],
  mingyue_3star_clear: [17],
  maze_25_clear: [18],
  dummy_floor2: [16],
});

export async function recordActivityQuestEvent(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  input: {
    templateIds?: readonly number[];
    specialEvent?: ActivityQuestSpecialEvent;
    delta?: number;
    now: number;
    targetBatchDayIndex?: 1 | 2 | 3;
  },
): Promise<void> {
  const ids = input.templateIds ?? (input.specialEvent ? SPECIAL_EVENT_TEMPLATE_IDS[input.specialEvent] : []);
  if (ids.length === 0) return;
  const player = await repos.players.findById(playerId);
  if (!player) return;
  const baseMs = activityQuestRefreshBaseMs(player.createdAt);
  const templates = tables.questsParity.activityQuestTemplates;
  const delta = Math.max(1, Math.floor(input.delta ?? 1));
  for (const templateId of ids) {
    const def = templates.find((t) => t.id === templateId);
    if (!def || def.id === 19 || def.id === 20 || def.id === 21) continue;
    if (input.targetBatchDayIndex !== undefined && def.questday_index !== input.targetBatchDayIndex) continue;
    const deadline = activityQuestDeadlineMs(baseMs, def.questday_index);
    if (input.now >= deadline) continue;
    const target = effectiveActivityQuestTarget(def.id, def.need_clear_times);
    const currentRows = await queryActivityQuestRaw(
      repos.exec,
      'SELECT count FROM p9_activity_quest_progress WHERE player_id = ? AND template_id = ?',
      [playerId, templateId],
    );
    const nextCount = Math.min(target, numField(currentRows[0]?.count) + delta);
    await queryActivityQuestRaw(
      repos.exec,
      'INSERT INTO p9_activity_quest_progress (player_id, template_id, count, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (player_id, template_id) DO UPDATE SET count = excluded.count, updated_at = excluded.updated_at',
      [playerId, templateId, nextCount, input.now],
    );
  }
}

async function recordActivityQuestFromQuestEvent(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  input: QuestEventInput,
): Promise<void> {
  const activityIds = input.activityId !== undefined ? [input.activityId] : [];
  const hasActivity = (id: number) => activityIds.includes(id);
  const opts = { now: input.now, delta: input.delta };
  // 每日活跃同源埋点（ref: device/activitys.json）：13 参加比武大会
  // id2 主城妖魔改由 wave6c clearCapitalMonster 精确埋点（BEAST 为岛屿妖兽事件，不代表主城妖魔）；
  // id4/8/14 同盟高级捐献改由 wp13 donateGuild 在 GOLD 档精确埋点（不能任意档位触发）。
  if (hasActivity(13)) await recordActivityQuestEvent(repos, tables, playerId, { ...opts, templateIds: [6] });
}

function buildActivityResponse(
  tables: LoadedTables,
  index: QuestIndex,
  player: PlayerRow,
  dailyEvents: readonly PlayerActivityEventRow[],
  weeklyEvents: readonly PlayerActivityEventRow[],
  claims: readonly PlayerActivityClaimRow[],
  now: number,
  activityQuests?: ActivityQuestsView,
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
      rewards: activityChestRewards(tables, index, row.id),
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
    ...(activityQuests ? { activityQuests } : {}),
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
  const activityQuests = await getActivityQuestsView(repos, tables, playerId, now);
  return buildActivityResponse(
    tables,
    index,
    input.player,
    input.dailyEvents,
    input.weeklyEvents,
    input.claims,
    now,
    activityQuests,
  );
}

export interface QuestEventInput {
  activityId?: number;
  uiButtonId?: number;
  conditionType?: number;
  conditionTypes?: readonly number[];
  /** 任务粒度定向：只累加这些 quests.id；缺省时按 conditionType 广播到该类型下全部任务。 */
  questIds?: readonly number[];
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
      // ref: quest_condition_types.id=3 为快照权威条件（见 deriveQuestProgress），禁止事件累加绕过指定战役节点。
      if (def.condition_type === 3) continue;
      // ref: 审计 R2-P2-02 — 活跃宝箱奖励任务进度由活跃度推导，不接受事件累加写入 player_quests。
      if (isActivityChestQuestRow(def)) continue;
      if (input.questIds && !input.questIds.includes(def.id)) continue;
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

  await recordActivityQuestFromQuestEvent(repos, tables, playerId, input);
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
