/**
 * Phase 9 WP14A 权威服务：封神榜神格 + 世界 16 城/资源点 + 押镖完整化。
 *
 * 所有资源扣减、奖励发放、每日次数、冷却与战报均在同一事务内完成；
 * 战斗统一复用 @js/shared simulateBattle，种子仅来自 ctx.nextSeed()。
 */
import { randomUUID } from 'node:crypto';
import {
  RewardListSchema,
  buildGodAchievementView,
  buildGodElementView,
  buildGodSlotView,
  buildConvoyNpcView,
  calcConvoyRankScore,
  calcConvoyRaidLoot,
  calcGodListTotalSlotLevels,
  calcGodSlotUpgradeCost,
  calcGodSlotUpgradeMaterials,
  calcResourceProduction,
  calcWorldCityPlunderReward,
  calcWorldCityPatrolReward,
  createSeededRng,
  getActiveWorldCityLucks,
  getAllowedGodSlotTemplateIds,
  getConvoyNpcBracketViews,
  getConvoyParams,
  getConvoyRankRewards,
  getConvoySegmentDurationMs,
  getConvoyStartCargo,
  getConvoyTotalDurationMs,
  getGodSlotMaxLevel,
  getGodSlotUpgradeRows,
  GOD_SLOT_STONE_PER_ELEMENT_UNIT,
  getWorldCityLuckId,
  isConvoyProtected,
  parseCityPortalIds,
  resolveConvoyRouteSegment,
  resolveWorldResourceNode,
  rollConvoyNpcQuality,
  rollWorldCityPatrolLuck,
  simulateBattle,
  summarizeGodListBonuses,
  worldResourceReward,
  type BattleSpiritBeastSnapshot,
  type BattleReport,
  type BattleUnitSnapshot,
  type PlayerStateResponse,
  type Reward,
  type Wp14aBattleReportSummary,
  type Wp14aConvoyConfig,
  type Wp14aConvoyNpcView,
  type Wp14aConvoyParamsView,
  type Wp14aConvoyRankClaimResponse,
  type Wp14aConvoyRankEntry,
  type Wp14aConvoyRankResponse,
  type Wp14aConvoyRaidResponse,
  type Wp14aConvoyRefreshNpcResponse,
  type Wp14aConvoyStartResponse,
  type Wp14aConvoyStateView,
  type Wp14aConvoyViewResponse,
  type Wp14aConvoyClaimResponse,
  type Wp14aConvoyClearCdResponse,
  type Wp14aConvoyEscortResponse,
  type Wp14aGodAchievementClaimResponse,
  type Wp14aGodAchievementGroupActivateResponse,
  type Wp14aGodAchievementGroupTierView,
  type Wp14aGodAchievementGroupView,
  type Wp14aGodAchievementView,
  type Wp14aGodChengjiu,
  type Wp14aGodListConfig,
  type Wp14aGodListStateResponse,
  type Wp14aGodMaterialHolding,
  type Wp14aGodMaterialNeed,
  type Wp14aGodSlotMutationResponse,
  type Wp14aGodSlotView,
  type Wp14aGodListWorldConfig,
  type Wp14aWorldCityActionResponse,
  type Wp14aWorldCityView,
  type Wp14aWorldDaily,
  type Wp14aWorldMapResponse,
  type Wp14aWorldResourceCollectResponse,
  type Wp14aWorldResourceNodeView,
  type Wp14aWorldResourceOccupyResponse,
  type Wp14aWorldResourcesResponse,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import type {
  PlayerRow,
  Wp14aBattleReportRow,
  Wp14aConvoyStateRow,
  Wp14aWorldCityStateRow,
  Wp14aWorldDailyRow,
  Wp14aWorldResourceStateRow,
} from '../db/schema.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import {
  godElementCurrencyKey,
  loadGodElementWallet,
  loadGodListPersistedState,
} from '../domain/wp14a-godlist.js';
import { appError } from '../lib/errors.js';
import { buildConfiguredEnemyUnits, loadOpponentUnits } from './arena.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { settlePlayerState, utcDateString } from './player-state.js';
import { lockPlayersInOrder } from './player-locks.js';
import { applyRewards } from './rewards.js';
import { getWp14aConfig } from './wp14a-config.js';

export const WP14A_WORLD_DAILY_LIMITS = Object.freeze({
  patrol: 5,
  occupy: 5,
  plunder: 5,
  resourceOccupy: 5,
});

/* -------------------------------------------------------------------------- */
/* 通用辅助                                                                    */
/* -------------------------------------------------------------------------- */

function parseStoredRewards(raw: string): Reward[] {
  try {
    const parsed = RewardListSchema.safeParse(JSON.parse(raw) as unknown);
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

function toBattleReportSummary(row: Wp14aBattleReportRow): Wp14aBattleReportSummary {
  return {
    id: row.id,
    kind: row.kind,
    attackerPlayerId: row.attackerPlayerId,
    defenderPlayerId: row.defenderPlayerId,
    targetId: row.targetId,
    attackerWon: row.attackerWon,
    seed: row.seed,
    rewards: parseStoredRewards(row.rewardsJson),
    createdAt: row.createdAt,
  };
}

async function listRecentReports(
  repos: Repositories,
  playerId: string,
  limit = 8,
): Promise<Wp14aBattleReportSummary[]> {
  const rows = await repos.wp14a.reports.listRecentForPlayer(playerId, limit);
  return rows.map(toBattleReportSummary);
}

async function saveBattleReport(
  repos: Repositories,
  input: {
    kind: string;
    attackerPlayerId: string;
    defenderPlayerId: string | null;
    targetId: string;
    attackerWon: boolean;
    seed: number;
    rewards: readonly Reward[];
    report: BattleReport;
    now: number;
  },
): Promise<Wp14aBattleReportSummary> {
  const id = randomUUID();
  await repos.wp14a.reports.insert({
    id,
    kind: input.kind,
    attackerPlayerId: input.attackerPlayerId,
    defenderPlayerId: input.defenderPlayerId,
    targetId: input.targetId,
    attackerWon: input.attackerWon,
    seed: input.seed >>> 0,
    rewardsJson: JSON.stringify(input.rewards),
    reportJson: JSON.stringify(input.report),
    createdAt: input.now,
  });
  return {
    id,
    kind: input.kind,
    attackerPlayerId: input.attackerPlayerId,
    defenderPlayerId: input.defenderPlayerId,
    targetId: input.targetId,
    attackerWon: input.attackerWon,
    seed: input.seed >>> 0,
    rewards: input.rewards.map((reward) => ({ ...reward })),
    createdAt: input.now,
  };
}

async function spendCurrencies(
  repos: Repositories,
  playerId: string,
  cost: { copper?: number; spirit?: number; gold?: number },
  now: number,
  consumeMeta?: { productKind: string; productRefId: string; idempotencyKey?: string },
): Promise<PlayerRow> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const copper = Math.max(0, Math.floor(cost.copper ?? 0));
  const spirit = Math.max(0, Math.floor(cost.spirit ?? 0));
  const gold = Math.max(0, Math.floor(cost.gold ?? 0));
  if (player.copper < copper) {
    throw appError('INSUFFICIENT_RESOURCES', '铜钱不足', {
      resource: 'copper',
      required: copper,
      available: player.copper,
    });
  }
  if (player.spirit < spirit) {
    throw appError('INSUFFICIENT_RESOURCES', '灵气不足', {
      resource: 'spirit',
      required: spirit,
      available: player.spirit,
    });
  }
  if (player.gold < gold) {
    throw appError('INSUFFICIENT_RESOURCES', '金币不足', {
      resource: 'gold',
      required: gold,
      available: player.gold,
    });
  }
  if (copper > 0 || spirit > 0 || gold > 0) {
    await repos.players.update(playerId, {
      copper: player.copper - copper,
      spirit: player.spirit - spirit,
      gold: player.gold - gold,
      updatedAt: now,
    });
  }
  if (gold > 0) {
    await repos.p97Consume.recordGold(playerId, {
      amount: gold,
      productKind: consumeMeta?.productKind ?? 'wp14a_action',
      productRefId: consumeMeta?.productRefId ?? '',
      idempotencyKey: consumeMeta?.idempotencyKey ?? `p97-consume:wp14a:${randomUUID()}`,
      now,
    });
  }
  return {
    ...player,
    copper: player.copper - copper,
    spirit: player.spirit - spirit,
    gold: player.gold - gold,
    updatedAt: now,
  };
}

function buildNeutralGarrison(
  tables: LoadedTables,
  level: number,
  prefix: string,
): BattleUnitSnapshot[] {
  const safeLevel = Math.max(1, Math.min(200, Math.floor(level)));
  const star = Math.max(1, Math.min(5, Math.floor(safeLevel / 25)));
  const entries = tables.gameConfig.maze.guardPool.map((entry) => ({
    templateId: entry.templateId,
    level: safeLevel,
    star,
    slot: entry.slot,
  }));
  return buildConfiguredEnemyUnits(tables, entries, prefix);
}

/* -------------------------------------------------------------------------- */
/* 封神榜神格                                                                  */
/* -------------------------------------------------------------------------- */

/** 原版 Character.getGodListSlotMinLvl 的初始最小值（所有槽位类型均未拥有时）。 */
const GOD_ACHIEVEMENT_GROUP_MIN_INITIAL_LEVEL = 1000;

interface GodAchievementGroupTier {
  index: number;
  needLevel: number;
  rows: Wp14aGodChengjiu[];
}

/** 读取 god_list_chengjius 中某个 group 的全部阶（按 index 升序，阶内按 id 升序）。 */
function collectGodAchievementGroupTiers(
  config: Wp14aGodListConfig,
  group: number,
): GodAchievementGroupTier[] {
  const byIndex = new Map<number, Wp14aGodChengjiu[]>();
  for (const row of config.chengjius) {
    if (row.group !== group) continue;
    const bucket = byIndex.get(row.index);
    if (bucket) bucket.push(row);
    else byIndex.set(row.index, [row]);
  }
  return [...byIndex.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([index, rows]) => ({
      index,
      // 原版同阶 4 行 needlevel 相同；若配置不一致，按最严格一行取最大值。
      needLevel: rows.reduce((max, row) => Math.max(max, row.needlevel), 0),
      rows: rows.slice().sort((a, b) => a.id - b.id),
    }));
}

/** 配置中存在的全部成就分组（升序）。 */
export function listGodAchievementGroupIds(config: Wp14aGodListConfig): number[] {
  const groups = new Set<number>();
  for (const row of config.chengjius) groups.add(row.group);
  return [...groups].sort((a, b) => a - b);
}

/**
 * 原版 Character.getGodListSlotMinLvl(group)：
 * - 槽位按 `floor(sort_id / 100) === group` 归属分组；
 * - 按 slot_type 归并，未拥有（slotLevels 无该槽记录）的 slot_type 记为 0；
 * - 同一 slot_type 对应多个槽位（rank1/rank2）时原版哈希字典覆盖顺序不确定，
 *   这里确定性地取已拥有槽位的最高等级；
 * - 返回组内全部 slot_type 等级的最小值。
 */
export function calcGodAchievementGroupMinSlotLevel(
  config: Wp14aGodListConfig,
  slotLevels: Readonly<Record<string, number>>,
  group: number,
): number {
  const levelByType = new Map<number, number>();
  for (const slot of config.slot_templates) {
    if (Math.floor(slot.sort_id / 100) !== group) continue;
    const owned = Object.prototype.hasOwnProperty.call(slotLevels, String(slot.id));
    if (!owned) {
      if (!levelByType.has(slot.slot_type)) levelByType.set(slot.slot_type, 0);
      continue;
    }
    const maxLevel = getGodSlotMaxLevel(config, slot.id);
    const raw = Math.floor(slotLevels[String(slot.id)] ?? 0);
    const level = Math.max(0, Math.min(maxLevel, raw));
    levelByType.set(slot.slot_type, Math.max(levelByType.get(slot.slot_type) ?? 0, level));
  }
  if (levelByType.size === 0) return 0;
  let min = GOD_ACHIEVEMENT_GROUP_MIN_INITIAL_LEVEL;
  for (const level of levelByType.values()) min = Math.min(min, level);
  return min;
}

/**
 * 构建单个成就分组视图：
 * - level 为从第 1 阶起连续完整激活的阶数（原版 m_group.level）；
 * - 未激活阶只有在所有前序阶已激活时才可能 READY；
 * - READY 需要组内最小神格槽等级 >= 该阶 needlevel。
 */
export function buildGodAchievementGroupView(
  config: Wp14aGodListConfig,
  group: number,
  claimedIds: readonly number[],
  slotLevels: Readonly<Record<string, number>>,
): Wp14aGodAchievementGroupView {
  const tiers = collectGodAchievementGroupTiers(config, group);
  const claimed = new Set(claimedIds);
  const minSlotLevel = calcGodAchievementGroupMinSlotLevel(config, slotLevels, group);
  let level = 0;
  let prefixComplete = true;
  const tierViews: Wp14aGodAchievementGroupTierView[] = tiers.map((tier) => {
    const activated = tier.rows.every((row) => claimed.has(row.id));
    let state: Wp14aGodAchievementGroupTierView['state'];
    if (activated) {
      state = 'ACTIVATED';
      if (prefixComplete) level += 1;
    } else if (!prefixComplete) {
      state = 'LOCKED_PREV';
    } else if (minSlotLevel >= tier.needLevel) {
      state = 'READY';
    } else {
      state = 'LOCKED_LEVEL';
    }
    prefixComplete = prefixComplete && activated;
    return {
      index: tier.index,
      needLevel: tier.needLevel,
      achievementIds: tier.rows.map((row) => row.id),
      state,
    };
  });
  const nextTier = tiers[level] ?? null;
  return {
    group,
    level,
    maxLevel: tiers.length,
    minSlotLevel,
    nextNeedLevel: nextTier ? nextTier.needLevel : null,
    canActivate: nextTier !== null && minSlotLevel >= nextTier.needLevel,
    tiers: tierViews,
  };
}

async function buildGodListResponse(
  repos: Repositories,
  tables: LoadedTables,
  config: Wp14aGodListWorldConfig,
  playerId: string,
): Promise<Wp14aGodListStateResponse> {
  const [state, heroRows, wallet] = await Promise.all([
    loadGodListPersistedState(repos, playerId),
    repos.heroes.listByPlayer(playerId),
    loadGodElementWallet(repos, playerId),
  ]);
  const summary = summarizeGodListBonuses(config.godList, state);
  const heroById = new Map(heroRows.map((row) => [row.id, row]));
  const equippedHeroBySlot = (slotId: number): Wp14aGodSlotView['equippedHero'] => {
    const heroId = state.equippedSlots[String(slotId)];
    if (!heroId) return null;
    const heroRow = heroById.get(heroId);
    if (!heroRow) return null;
    return {
      heroId: heroRow.id,
      templateId: heroRow.templateId,
      name: tables.heroesById.get(heroRow.templateId)?.name ?? heroRow.templateId,
    };
  };
  const slots = [...config.godList.slot_templates]
    .sort((a, b) => a.sort_id - b.sort_id || a.id - b.id)
    .map((slot) =>
      buildGodSlotView(
        config,
        slot,
        state.slotLevels[String(slot.id)] ?? 0,
        equippedHeroBySlot(slot.id),
      ),
    );
  const achievementGroups = listGodAchievementGroupIds(config.godList).map((group) =>
    buildGodAchievementGroupView(
      config.godList,
      group,
      state.claimedAchievementIds,
      state.slotLevels,
    ),
  );
  const groupViewById = new Map(achievementGroups.map((view) => [view.group, view]));
  const claimedSet = new Set(state.claimedAchievementIds);
  const achievements: Wp14aGodAchievementView[] = config.godList.chengjius
    .slice()
    .sort((a, b) => a.id - b.id)
    .map((row) => {
      const groupMinLevel = groupViewById.get(row.group)?.minSlotLevel ?? 0;
      const prevTierClaimed =
        row.index <= 1 ||
        config.godList.chengjius
          .filter((item) => item.group === row.group && item.index === row.index - 1)
          .every((item) => claimedSet.has(item.id));
      return buildGodAchievementView(row, state.claimedAchievementIds, groupMinLevel, prevTierClaimed);
    });
  return {
    summary,
    slots,
    achievements,
    achievementGroups,
    elements: config.godList.element_templates.map(buildGodElementView),
    materials: config.godList.element_templates
      .slice()
      .sort((a, b) => a.id - b.id)
      .map((el): Wp14aGodMaterialHolding => ({
        elementId: el.id,
        elementType: el.element_type,
        elementRank: el.element_rank,
        quality: el.quality,
        label: buildGodElementView(el).label,
        amount: wallet[el.id] ?? 0,
      })),
    framePositions: config.godList.frame_positions.map((row) => ({
      id: row.id,
      group: row.group,
      x: row.x,
      y: row.y,
    })),
    linePositions: config.godList.line_positions.map((row) => ({
      id: row.id,
      group: row.group,
      x: row.x,
      y: row.y,
    })),
    skillUpgradeRows: config.godList.slot_upgrade_skill.map((row) => ({ ...row })),
  };
}

export async function getGodListState(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
): Promise<Wp14aGodListStateResponse> {
  const config = await getWp14aConfig(tables);
  return buildGodListResponse(repos, tables, config, playerId);
}

export async function equipGodSlot(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  slotId: number,
  heroId: string,
  now: number,
): Promise<Wp14aGodSlotMutationResponse> {
  await repos.players.findByIdForUpdate(playerId);
  const config = await getWp14aConfig(tables);
  const slot = config.godList.slot_templates.find((row) => row.id === slotId);
  if (!slot) throw appError('NOT_FOUND', `未找到神格槽: ${slotId}`, { slotId });
  const heroRows = await repos.heroes.listByPlayer(playerId);
  const heroRow = heroRows.find((row) => row.id === heroId);
  if (!heroRow) throw appError('HERO_NOT_OWNED', '未拥有该武将，无法装备到神格槽', { heroId });
  const allowed = getAllowedGodSlotTemplateIds(config, slotId);
  if (allowed.length > 0 && !allowed.includes(heroRow.templateId)) {
    throw appError('PREREQUISITE_NOT_MET', '该武将不可装备到此神格槽', {
      slotId,
      heroTemplateId: heroRow.templateId,
    });
  }
  const state = await loadGodListPersistedState(repos, playerId);
  for (const [equippedSlotId, equippedHeroId] of Object.entries(state.equippedSlots)) {
    if (equippedSlotId !== String(slotId) && equippedHeroId === heroId) {
      throw appError('CONFLICT', '该武将已装备在其它神格槽', { slotId: Number(equippedSlotId) });
    }
  }
  const nextEquips = { ...state.equippedSlots, [String(slotId)]: heroId };
  await repos.wp14a.godList.upsert({
    playerId,
    slotLevelsJson: JSON.stringify(state.slotLevels),
    slotEquipsJson: JSON.stringify(nextEquips),
    updatedAt: now,
  });
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const summary = summarizeGodListBonuses(config.godList, {
    slotLevels: state.slotLevels,
    equippedSlots: nextEquips,
    claimedAchievementIds: state.claimedAchievementIds,
  });
  const heroDef = tables.heroesById.get(heroRow.templateId);
  const view = buildGodSlotView(config, slot, state.slotLevels[String(slotId)] ?? 0, {
    heroId: heroRow.id,
    templateId: heroRow.templateId,
    name: heroDef?.name ?? heroRow.templateId,
  });
  return { slot: view, summary, cost: null, materials: [], playerState };
}

export async function unequipGodSlot(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  slotId: number,
  now: number,
): Promise<Wp14aGodSlotMutationResponse> {
  await repos.players.findByIdForUpdate(playerId);
  const config = await getWp14aConfig(tables);
  const slot = config.godList.slot_templates.find((row) => row.id === slotId);
  if (!slot) throw appError('NOT_FOUND', `未找到神格槽: ${slotId}`, { slotId });
  const state = await loadGodListPersistedState(repos, playerId);
  if (!state.equippedSlots[String(slotId)]) {
    throw appError('PREREQUISITE_NOT_MET', '该神格槽尚未装备武将', { slotId });
  }
  const nextEquips = { ...state.equippedSlots };
  delete nextEquips[String(slotId)];
  await repos.wp14a.godList.upsert({
    playerId,
    slotLevelsJson: JSON.stringify(state.slotLevels),
    slotEquipsJson: JSON.stringify(nextEquips),
    updatedAt: now,
  });
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const summary = summarizeGodListBonuses(config.godList, {
    slotLevels: state.slotLevels,
    equippedSlots: nextEquips,
    claimedAchievementIds: state.claimedAchievementIds,
  });
  return {
    slot: buildGodSlotView(config, slot, state.slotLevels[String(slotId)] ?? 0, null),
    summary,
    cost: null,
    materials: [],
    playerState,
  };
}

export async function upgradeGodSlot(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  slotId: number,
  now: number,
  options?: { useStone?: boolean },
): Promise<Wp14aGodSlotMutationResponse> {
  await repos.players.findByIdForUpdate(playerId);
  const config = await getWp14aConfig(tables);
  const slot = config.godList.slot_templates.find((row) => row.id === slotId);
  if (!slot) throw appError('NOT_FOUND', `未找到神格槽: ${slotId}`, { slotId });
  const state = await loadGodListPersistedState(repos, playerId);
  const currentLevel = Math.max(
    0,
    Math.min(
      getGodSlotMaxLevel(config.godList, slotId),
      Math.floor(state.slotLevels[String(slotId)] ?? 0),
    ),
  );
  if (currentLevel >= getGodSlotMaxLevel(config.godList, slotId)) {
    throw appError('CONFLICT', '神格槽已达最高等级', {
      slotId,
      maxLevel: getGodSlotMaxLevel(config.godList, slotId),
    });
  }
  const cost = calcGodSlotUpgradeCost(config.godList, slotId, currentLevel);
  if (!cost) throw appError('CONFLICT', '未找到下一级升级配置', { slotId, level: currentLevel });
  // R3-C Ch.27：原版 CSGodListSlotUpgrade_0x742(idslot) → SCGodListSlotUpgrade_0x742.costs，
  // 消耗来自 god_list_slot_upgrade_resources（need_treasure=182 → treasure_types id 91 god_list_element，
  // param0=元素 id、param1=数量）；原版升级只扣这组材料，不扣铜钱/灵气（GodListTrainUI.cs:363-416）。
  // 同元素多行已合并；材料钱包存于 wp7 通用货币表 god_element:<elementId>（对应原版 m_godListElements）。
  const neededMaterials: Wp14aGodMaterialNeed[] = calcGodSlotUpgradeMaterials(config, slotId, currentLevel);
  if (cost.materialRows > 0 && neededMaterials.length === 0) {
    throw appError('CONFLICT', '神格槽升级材料配置无法解析', { slotId, level: currentLevel });
  }
  let stoneSpent = 0;
  if (neededMaterials.length > 0) {
    const wallet = await loadGodElementWallet(repos, playerId);
    const missing = neededMaterials.filter((need) => (wallet[need.elementId] ?? 0) < need.amount);
    if (missing.length > 0 && !options?.useStone) {
      const first = missing[0]!;
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `神格材料不足：「${first.label}」需要 ${first.amount}，当前 ${wallet[first.elementId] ?? 0}`,
        {
          resource: godElementCurrencyKey(first.elementId),
          elementId: first.elementId,
          required: first.amount,
          available: wallet[first.elementId] ?? 0,
          slotId,
          targetLevel: currentLevel + 1,
          missing: missing.map((need) => ({
            elementId: need.elementId,
            required: need.amount,
            available: wallet[need.elementId] ?? 0,
          })),
        },
      );
    }

    if (missing.length > 0 && options?.useStone) {
      // Wave 6A（T6A-4）：神格石直接补足缺口，不向元素表写入零余额中转行，依赖事务保证原子性。
      const stoneNeeded = missing.reduce(
        (sum, need) =>
          sum + (need.amount - (wallet[need.elementId] ?? 0)) * GOD_SLOT_STONE_PER_ELEMENT_UNIT,
        0,
      );
      const paidStone = await repos.wp7.currencies.trySpend(playerId, 'stone', stoneNeeded, now);
      if (!paidStone) {
        const stoneAll = await repos.wp7.currencies.listByPlayer(playerId);
        throw appError(
          'INSUFFICIENT_RESOURCES',
          `神格材料不足且神格石不足以补足：需神格石 ${stoneNeeded}，当前 ${stoneAll['stone'] ?? 0}`,
          {
            resource: 'stone',
            required: stoneNeeded,
            available: stoneAll['stone'] ?? 0,
            slotId,
            targetLevel: currentLevel + 1,
            missing: missing.map((need) => ({
              elementId: need.elementId,
              required: need.amount,
              available: wallet[need.elementId] ?? 0,
            })),
          },
        );
      }
      stoneSpent = stoneNeeded;
    }

    // 事务内已持玩家行锁，仅扣减玩家实际拥有的元素份额，任一扣减失败即抛错由事务整体回滚。
    for (const need of neededMaterials) {
      const owned = Math.min(wallet[need.elementId] ?? 0, need.amount);
      if (owned <= 0) continue;
      const ok = await repos.wp7.currencies.trySpend(
        playerId,
        godElementCurrencyKey(need.elementId),
        owned,
        now,
      );
      if (!ok) {
        throw appError('INSUFFICIENT_RESOURCES', `神格材料不足：「${need.label}」需要 ${need.amount}`, {
          resource: godElementCurrencyKey(need.elementId),
          elementId: need.elementId,
          required: need.amount,
          slotId,
          targetLevel: currentLevel + 1,
        });
      }
    }
  }
  const nextLevels = { ...state.slotLevels, [String(slotId)]: currentLevel + 1 };
  await repos.wp14a.godList.upsert({
    playerId,
    slotLevelsJson: JSON.stringify(nextLevels),
    slotEquipsJson: JSON.stringify(state.equippedSlots),
    updatedAt: now,
  });
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const summary = summarizeGodListBonuses(config.godList, {
    slotLevels: nextLevels,
    equippedSlots: state.equippedSlots,
    claimedAchievementIds: state.claimedAchievementIds,
  });
  const heroRows = state.equippedSlots[String(slotId)]
    ? await repos.heroes.listByPlayer(playerId)
    : [];
  const equippedRow = heroRows.find((row) => row.id === state.equippedSlots[String(slotId)]);
  const equippedHero = equippedRow
    ? {
        heroId: equippedRow.id,
        templateId: equippedRow.templateId,
        name: tables.heroesById.get(equippedRow.templateId)?.name ?? equippedRow.templateId,
      }
    : null;
  return {
    slot: buildGodSlotView(config, slot, currentLevel + 1, equippedHero),
    summary,
    cost,
    materials: neededMaterials,
    stoneSpent,
    playerState,
  };
}

export async function claimGodAchievement(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  achievementId: number,
  now: number,
): Promise<Wp14aGodAchievementClaimResponse> {
  await repos.players.findByIdForUpdate(playerId);
  const config = await getWp14aConfig(tables);
  const achievement = config.godList.chengjius.find((row) => row.id === achievementId);
  if (!achievement) {
    throw appError('NOT_FOUND', `未找到神格成就: ${achievementId}`, { achievementId });
  }
  const state = await loadGodListPersistedState(repos, playerId);
  if (state.claimedAchievementIds.includes(achievementId)) {
    throw appError('CONFLICT', '该神格成就已领取', { achievementId });
  }
  const groupMinSlotLevel = calcGodAchievementGroupMinSlotLevel(
    config.godList,
    state.slotLevels,
    achievement.group,
  );
  if (groupMinSlotLevel < achievement.needlevel) {
    throw appError(
      'PREREQUISITE_NOT_MET',
      `第 ${achievement.group} 组神格槽最低等级达到 ${achievement.needlevel} 方可领取`,
      {
        achievementId,
        group: achievement.group,
        requiredLevel: achievement.needlevel,
        minSlotLevel: groupMinSlotLevel,
      },
    );
  }
  if (achievement.index > 1) {
    const prevTierRows = config.godList.chengjius.filter(
      (row) => row.group === achievement.group && row.index === achievement.index - 1,
    );
    const claimedSet = new Set(state.claimedAchievementIds);
    if (!prevTierRows.every((row) => claimedSet.has(row.id))) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `请先激活第 ${achievement.group} 组第 ${achievement.index - 1} 阶神格成就，不可跳阶领取`,
        {
          achievementId,
          group: achievement.group,
          index: achievement.index,
          requiredPrevIndex: achievement.index - 1,
        },
      );
    }
  }
  await repos.wp14a.godClaims.insertClaim(playerId, achievementId, now);
  const nextClaimed = [...state.claimedAchievementIds, achievementId].sort((a, b) => a - b);
  const summary = summarizeGodListBonuses(config.godList, {
    slotLevels: state.slotLevels,
    equippedSlots: state.equippedSlots,
    claimedAchievementIds: nextClaimed,
  });
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    achievement: buildGodAchievementView(achievement, nextClaimed, groupMinSlotLevel, true),
    summary,
    playerState,
  };
}

/**
 * 原版 CSGodListChengJiuActive_0x81D(group)：按分组一键激活下一阶。
 *
 * 语义对齐原版 GodListChengJiuUI / FormGeneral.apply_god_list_chengjiu：
 * - 每次只激活当前连续进度的下一阶，前阶未激活不可跳阶；
 * - 该阶全部成就行（4 条属性）在同一事务内一并写入 p9_wp14a_god_claims；
 * - 门槛为 getGodListSlotMinLvl(group) >= 该阶 needlevel；
 * - 激活无资源消耗，激活后立即汇入 summarizeGodListBonuses → settlePlayerState 战力。
 */
export async function activateGodAchievementGroup(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  group: number,
  now: number,
): Promise<Wp14aGodAchievementGroupActivateResponse> {
  await repos.players.findByIdForUpdate(playerId);
  const config = await getWp14aConfig(tables);
  const tiers = collectGodAchievementGroupTiers(config.godList, group);
  if (tiers.length === 0) {
    throw appError('NOT_FOUND', `未找到神格成就分组: ${group}`, { group });
  }
  const state = await loadGodListPersistedState(repos, playerId);
  const currentView = buildGodAchievementGroupView(
    config.godList,
    group,
    state.claimedAchievementIds,
    state.slotLevels,
  );
  const nextTier = tiers[currentView.level] ?? null;
  if (!nextTier) {
    throw appError('CONFLICT', '该分组神格成就已全部激活', {
      group,
      level: currentView.level,
      maxLevel: currentView.maxLevel,
    });
  }
  if (currentView.minSlotLevel < nextTier.needLevel) {
    throw appError(
      'PREREQUISITE_NOT_MET',
      `该分组神格槽最低等级达到 ${nextTier.needLevel} 方可激活第 ${nextTier.index} 阶`,
      {
        group,
        tierIndex: nextTier.index,
        requiredLevel: nextTier.needLevel,
        minSlotLevel: currentView.minSlotLevel,
      },
    );
  }
  const claimed = new Set(state.claimedAchievementIds);
  const insertedIds: number[] = [];
  for (const row of nextTier.rows) {
    if (claimed.has(row.id)) continue;
    await repos.wp14a.godClaims.insertClaim(playerId, row.id, now);
    insertedIds.push(row.id);
  }
  const nextClaimed = [...state.claimedAchievementIds, ...insertedIds].sort((a, b) => a - b);
  const summary = summarizeGodListBonuses(config.godList, {
    slotLevels: state.slotLevels,
    equippedSlots: state.equippedSlots,
    claimedAchievementIds: nextClaimed,
  });
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const nextView = buildGodAchievementGroupView(
    config.godList,
    group,
    nextClaimed,
    state.slotLevels,
  );
  return {
    group: nextView,
    tier: {
      index: nextTier.index,
      needLevel: nextTier.needLevel,
      achievementIds: nextTier.rows.map((row) => row.id),
      achievements: nextTier.rows.map((row) =>
        buildGodAchievementView(row, nextClaimed, nextView.minSlotLevel, true),
      ),
    },
    summary,
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 世界 16 城 / 资源点                                                        */
/* -------------------------------------------------------------------------- */

function defaultWorldDaily(playerId: string, dateKey: string, now: number): Wp14aWorldDailyRow {
  return {
    id: 0,
    playerId,
    dateKey,
    patrolCount: 0,
    occupyCount: 0,
    plunderCount: 0,
    resourceOccupyCount: 0,
    resourceCollectCount: 0,
    updatedAt: now,
  };
}

async function loadWorldDaily(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<Wp14aWorldDailyRow> {
  const dateKey = utcDateString(now);
  return (await repos.wp14a.worldDaily.findByPlayerDate(playerId, dateKey)) ?? defaultWorldDaily(playerId, dateKey, now);
}

async function saveWorldDaily(repos: Repositories, row: Wp14aWorldDailyRow): Promise<void> {
  await repos.wp14a.worldDaily.upsert({
    playerId: row.playerId,
    dateKey: row.dateKey,
    patrolCount: row.patrolCount,
    occupyCount: row.occupyCount,
    plunderCount: row.plunderCount,
    resourceOccupyCount: row.resourceOccupyCount,
    resourceCollectCount: row.resourceCollectCount,
    updatedAt: row.updatedAt,
  });
}

function toWorldDailyView(row: Wp14aWorldDailyRow): Wp14aWorldDaily {
  return {
    date: row.dateKey,
    patrolCount: row.patrolCount,
    patrolLimit: WP14A_WORLD_DAILY_LIMITS.patrol,
    occupyCount: row.occupyCount,
    occupyLimit: WP14A_WORLD_DAILY_LIMITS.occupy,
    plunderCount: row.plunderCount,
    plunderLimit: WP14A_WORLD_DAILY_LIMITS.plunder,
    resourceOccupyCount: row.resourceOccupyCount,
    resourceOccupyLimit: WP14A_WORLD_DAILY_LIMITS.resourceOccupy,
    resourceCollectCount: row.resourceCollectCount,
  };
}

function toWorldCityView(
  config: Wp14aGodListWorldConfig,
  city: Wp14aGodListWorldConfig['world']['city_templates'][number],
  state: Wp14aWorldCityStateRow | null | undefined,
  playerId: string,
  playerLevel: number,
): Wp14aWorldCityView {
  const luckId = getWorldCityLuckId(city.id);
  const luck = config.world.city_lucks.find((row) => row.id === luckId);
  return {
    id: city.id,
    name: city.name,
    levelLimit: city.level_limit,
    icon: city.icon,
    posX: city.posx,
    posY: city.posy,
    posZ: city.posz,
    pvp: city.pvp === true,
    luckId,
    luckName: luck?.name ?? `气运${luckId}`,
    luckDesc: luck?.desc ?? '',
    ownerPlayerId: state?.ownerPlayerId ?? null,
    ownerName: state?.ownerName ?? null,
    occupiedAt: state?.occupiedAt ?? null,
    prosperity: state?.prosperity ?? 0,
    portalIds: parseCityPortalIds(city),
    isOwner: state?.ownerPlayerId === playerId,
    levelMet: playerLevel >= city.level_limit,
  };
}

function toWorldResourceNodeView(
  config: Wp14aGodListWorldConfig,
  portal: Wp14aGodListWorldConfig['world']['resource_portals'][number],
  state: Wp14aWorldResourceStateRow | null | undefined,
  playerId: string,
  playerLevel: number,
  now: number,
): Wp14aWorldResourceNodeView | null {
  const mapping = resolveWorldResourceNode(config, portal.id);
  if (!mapping) return null;
  const lastCollectAt = state?.lastCollectAt ?? state?.occupiedAt ?? null;
  let pendingRawUnits = 0;
  if (state?.ownerPlayerId === playerId && lastCollectAt !== null) {
    pendingRawUnits = calcResourceProduction(
      mapping.template,
      Math.max(0, now - lastCollectAt),
      mapping.luckId,
    ).rawUnits;
  }
  return {
    id: portal.id,
    worldResourceId: mapping.worldResource.id,
    templateId: mapping.template.id,
    name: mapping.template.name,
    level: mapping.worldResource.level,
    requiredLevel: mapping.requiredLevel,
    resourceTypeId: mapping.resourceType.id,
    resourceTypeName: mapping.resourceType.name,
    resourceTypeDesc: mapping.resourceType.desc,
    modelName: mapping.template.model_name,
    yield: mapping.template.yield,
    finishTimeSec: mapping.template.finish_time,
    posX: portal.posx,
    posY: portal.posy,
    posZ: portal.posz,
    assignedCityId: mapping.assignedCityId,
    luckId: mapping.luckId,
    ownerPlayerId: state?.ownerPlayerId ?? null,
    ownerName: state?.ownerName ?? null,
    occupiedAt: state?.occupiedAt ?? null,
    lastCollectAt,
    pendingRawUnits,
    isOwner: state?.ownerPlayerId === playerId,
    levelMet: playerLevel >= mapping.requiredLevel,
  };
}

export async function getWorldMap(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<Wp14aWorldMapResponse> {
  const [config, player, cityStates, daily] = await Promise.all([
    getWp14aConfig(tables),
    repos.players.findById(playerId),
    repos.wp14a.worldCity.listStates(),
    loadWorldDaily(repos, playerId, now),
  ]);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const cityStateById = new Map(cityStates.map((row) => [row.cityId, row]));
  const cities = config.world.city_templates
    .slice()
    .sort((a, b) => a.id - b.id)
    .map((city) => toWorldCityView(config, city, cityStateById.get(city.id), playerId, player.level));
  const lucks = getActiveWorldCityLucks(config.world);
  const recentReports = await listRecentReports(repos, playerId);
  return {
    date: utcDateString(now),
    playerLevel: player.level,
    cities,
    lucks,
    daily: toWorldDailyView(daily),
    recentReports,
  };
}

export async function getWorldResources(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<Wp14aWorldResourcesResponse> {
  const [config, player, resourceStates, daily] = await Promise.all([
    getWp14aConfig(tables),
    repos.players.findById(playerId),
    repos.wp14a.worldResource.listStates(),
    loadWorldDaily(repos, playerId, now),
  ]);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const stateById = new Map(resourceStates.map((row) => [row.resourceId, row]));
  const resources = config.world.resource_portals
    .slice()
    .sort((a, b) => a.id - b.id)
    .map((portal) =>
      toWorldResourceNodeView(config, portal, stateById.get(portal.id), playerId, player.level, now),
    )
    .filter((node): node is Wp14aWorldResourceNodeView => node !== null);
  return {
    date: utcDateString(now),
    playerLevel: player.level,
    resources,
    daily: toWorldDailyView(daily),
    recentReports: await listRecentReports(repos, playerId),
  };
}

export async function patrolWorldCity(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  cityId: number,
  now: number,
  seed: number,
): Promise<Wp14aWorldCityActionResponse> {
  const config = await getWp14aConfig(tables);
  const city = config.world.city_templates.find((row) => row.id === cityId);
  if (!city) throw appError('NOT_FOUND', `未找到世界城池: ${cityId}`, { cityId });
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.level < city.level_limit) {
    throw appError('PREREQUISITE_NOT_MET', `主公等级达到 ${city.level_limit} 级方可巡查${city.name}`, {
      cityId,
      requiredLevel: city.level_limit,
      currentLevel: player.level,
    });
  }
  const daily = await loadWorldDaily(repos, playerId, now);
  if (daily.patrolCount >= WP14A_WORLD_DAILY_LIMITS.patrol) {
    throw appError('PREREQUISITE_NOT_MET', `今日城池巡查次数已用完（${WP14A_WORLD_DAILY_LIMITS.patrol} 次）`);
  }
  const luckId = getWorldCityLuckId(city.id);
  const base = calcWorldCityPatrolReward(city, luckId);
  const rewards: Reward[] = [];
  if (base.copper > 0) rewards.push({ type: 'COPPER', amount: base.copper });
  if (base.spirit > 0) rewards.push({ type: 'SPIRIT', amount: base.spirit });
  const roll = Math.floor(createSeededRng(seed >>> 0).next() * 100);
  const bonus = rollWorldCityPatrolLuck(luckId, roll);
  if (bonus) rewards.push(bonus);
  await applyRewards(repos, tables, playerId, rewards, now);
  daily.patrolCount += 1;
  daily.updatedAt = now;
  await saveWorldDaily(repos, daily);
  const cityState = await repos.wp14a.worldCity.findByCityId(cityId);
  const nextCityState: Wp14aWorldCityStateRow = {
    cityId,
    ownerPlayerId: cityState?.ownerPlayerId ?? null,
    ownerName: cityState?.ownerName ?? null,
    occupiedAt: cityState?.occupiedAt ?? null,
    prosperity: (cityState?.prosperity ?? 0) + 1,
    updatedAt: now,
  };
  await repos.wp14a.worldCity.upsert(nextCityState);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    won: true,
    rewards,
    battleReport: null,
    reportId: null,
    city: toWorldCityView(config, city, nextCityState, playerId, playerState.player.level),
    daily: toWorldDailyView(daily),
    playerState,
  };
}

async function loadAttackerBattleContext(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
): Promise<{ units: BattleUnitSnapshot[]; player: PlayerRow; spiritBeast?: BattleSpiritBeastSnapshot }> {
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const ctx = await loadPlayerBattleContext(repos, tables, playerId, techSpirit, {
    fairyId: player.fairyId ?? null,
  });
  if (ctx.units.length === 0) throw appError('FORMATION_INVALID', '请先布阵再出战');
  return { units: ctx.units, player, ...(ctx.spiritBeast ? { spiritBeast: ctx.spiritBeast } : {}) };
}

export async function occupyWorldCity(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  cityId: number,
  now: number,
  seed: number,
): Promise<Wp14aWorldCityActionResponse> {
  const config = await getWp14aConfig(tables);
  const city = config.world.city_templates.find((row) => row.id === cityId);
  if (!city) throw appError('NOT_FOUND', `未找到世界城池: ${cityId}`, { cityId });
  const initialCityState = await repos.wp14a.worldCity.findByCityId(cityId);
  const playerIds = [playerId];
  if (initialCityState?.ownerPlayerId) playerIds.push(initialCityState.ownerPlayerId);
  const locked = await lockPlayersInOrder(repos, playerIds);
  const player = locked.get(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.level < city.level_limit) {
    throw appError('PREREQUISITE_NOT_MET', `主公等级达到 ${city.level_limit} 级方可占领${city.name}`, {
      cityId,
      requiredLevel: city.level_limit,
      currentLevel: player.level,
    });
  }
  const daily = await loadWorldDaily(repos, playerId, now);
  if (daily.occupyCount >= WP14A_WORLD_DAILY_LIMITS.occupy) {
    throw appError('PREREQUISITE_NOT_MET', `今日城池占领次数已用完（${WP14A_WORLD_DAILY_LIMITS.occupy} 次）`);
  }
  const cityState = await repos.wp14a.worldCity.findByCityId(cityId);
  if (cityState?.ownerPlayerId === playerId) {
    throw appError('CONFLICT', '你已经占领了这座城池', { cityId });
  }
  const attacker = await loadAttackerBattleContext(repos, tables, playerId);
  const oldOwnerId = cityState?.ownerPlayerId ?? null;
  let defenderUnits: BattleUnitSnapshot[];
  let defenderSpiritBeast: BattleSpiritBeastSnapshot | undefined;
  if (oldOwnerId) {
    const defender = await loadOpponentUnits(repos, tables, oldOwnerId, {});
    defenderUnits =
      defender.units.length > 0
        ? defender.units
        : buildNeutralGarrison(tables, city.level_limit, `world_city_${cityId}`);
    defenderSpiritBeast = defender.units.length > 0 ? defender.spiritBeast : undefined;
  } else {
    defenderUnits = buildNeutralGarrison(tables, city.level_limit, `world_city_${cityId}`);
  }
  const battleReport = simulateBattle({
    mode: oldOwnerId ? 'PVP' : 'PVE',
    seed: seed >>> 0,
    units: [...attacker.units, ...defenderUnits],
    ...(attacker.spiritBeast || defenderSpiritBeast
      ? {
          spiritBeasts: {
            ...(attacker.spiritBeast ? { PLAYER: attacker.spiritBeast } : {}),
            ...(defenderSpiritBeast ? { ENEMY: defenderSpiritBeast } : {}),
          },
        }
      : {}),
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';
  daily.occupyCount += 1;
  daily.updatedAt = now;
  await saveWorldDaily(repos, daily);
  const rewards: Reward[] = won ? [{ type: 'COPPER', amount: 500 + city.level_limit * 15 }] : [];
  if (rewards.length > 0) await applyRewards(repos, tables, playerId, rewards, now);
  let nextCityState: Wp14aWorldCityStateRow = cityState ?? {
    cityId,
    ownerPlayerId: null,
    ownerName: null,
    occupiedAt: null,
    prosperity: 0,
    updatedAt: now,
  };
  if (won) {
    nextCityState = {
      cityId,
      ownerPlayerId: playerId,
      ownerName: attacker.player.name,
      occupiedAt: now,
      prosperity: Math.max(1, nextCityState.prosperity),
      updatedAt: now,
    };
    await repos.wp14a.worldCity.upsert(nextCityState);
  } else if (cityState) {
    nextCityState = { ...cityState, updatedAt: now };
    await repos.wp14a.worldCity.upsert(nextCityState);
  }
  const reportSummary = await saveBattleReport(repos, {
    kind: 'WORLD_CITY_OCCUPY',
    attackerPlayerId: playerId,
    defenderPlayerId: oldOwnerId,
    targetId: `city:${cityId}`,
    attackerWon: won,
    seed: seed >>> 0,
    rewards,
    report: battleReport,
    now,
  });
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    won,
    rewards,
    battleReport,
    reportId: reportSummary.id,
    city: toWorldCityView(config, city, nextCityState, playerId, playerState.player.level),
    daily: toWorldDailyView(daily),
    playerState,
  };
}

export async function plunderWorldCity(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  cityId: number,
  now: number,
  seed: number,
): Promise<Wp14aWorldCityActionResponse> {
  const config = await getWp14aConfig(tables);
  const city = config.world.city_templates.find((row) => row.id === cityId);
  if (!city) throw appError('NOT_FOUND', `未找到世界城池: ${cityId}`, { cityId });
  const cityStateBefore = await repos.wp14a.worldCity.findByCityId(cityId);
  if (!cityStateBefore?.ownerPlayerId) {
    throw appError('PREREQUISITE_NOT_MET', '无主城池无法掠夺', { cityId });
  }
  if (cityStateBefore.ownerPlayerId === playerId) {
    throw appError('CONFLICT', '不能掠夺自己占领的城池', { cityId });
  }
  const locked = await lockPlayersInOrder(repos, [playerId, cityStateBefore.ownerPlayerId]);
  const player = locked.get(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.level < city.level_limit) {
    throw appError('PREREQUISITE_NOT_MET', `主公等级达到 ${city.level_limit} 级方可掠夺${city.name}`, {
      cityId,
      requiredLevel: city.level_limit,
      currentLevel: player.level,
    });
  }
  const daily = await loadWorldDaily(repos, playerId, now);
  if (daily.plunderCount >= WP14A_WORLD_DAILY_LIMITS.plunder) {
    throw appError('PREREQUISITE_NOT_MET', `今日城池掠夺次数已用完（${WP14A_WORLD_DAILY_LIMITS.plunder} 次）`);
  }
  const cityState = await repos.wp14a.worldCity.findByCityId(cityId);
  if (!cityState?.ownerPlayerId || cityState.ownerPlayerId === playerId) {
    throw appError('CONFLICT', '城池归属已变化，请刷新后重试', { cityId });
  }
  const attacker = await loadAttackerBattleContext(repos, tables, playerId);
  const defender = await loadOpponentUnits(repos, tables, cityState.ownerPlayerId, {});
  if (defender.units.length === 0) {
    throw appError('PREREQUISITE_NOT_MET', '目标城池没有可出战的防守阵容');
  }
  const battleReport = simulateBattle({
    mode: 'PVP',
    seed: seed >>> 0,
    units: [...attacker.units, ...defender.units],
    ...(attacker.spiritBeast || defender.spiritBeast
      ? {
          spiritBeasts: {
            ...(attacker.spiritBeast ? { PLAYER: attacker.spiritBeast } : {}),
            ...(defender.spiritBeast ? { ENEMY: defender.spiritBeast } : {}),
          },
        }
      : {}),
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';
  const luckId = getWorldCityLuckId(city.id);
  const rewards: Reward[] = won
    ? [{ type: 'COPPER', amount: calcWorldCityPlunderReward(city, luckId).copper }]
    : [];
  if (rewards.length > 0) await applyRewards(repos, tables, playerId, rewards, now);
  daily.plunderCount += 1;
  daily.updatedAt = now;
  await saveWorldDaily(repos, daily);
  const nextCityState: Wp14aWorldCityStateRow = {
    ...cityState,
    prosperity: won ? Math.max(0, cityState.prosperity - 1) : cityState.prosperity,
    updatedAt: now,
  };
  await repos.wp14a.worldCity.upsert(nextCityState);
  const reportSummary = await saveBattleReport(repos, {
    kind: 'WORLD_CITY_PLUNDER',
    attackerPlayerId: playerId,
    defenderPlayerId: cityState.ownerPlayerId,
    targetId: `city:${cityId}`,
    attackerWon: won,
    seed: seed >>> 0,
    rewards,
    report: battleReport,
    now,
  });
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    won,
    rewards,
    battleReport,
    reportId: reportSummary.id,
    city: toWorldCityView(config, city, nextCityState, playerId, playerState.player.level),
    daily: toWorldDailyView(daily),
    playerState,
  };
}

export async function occupyWorldResource(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  portalId: number,
  now: number,
  seed: number,
): Promise<Wp14aWorldResourceOccupyResponse> {
  const config = await getWp14aConfig(tables);
  const portal = config.world.resource_portals.find((row) => row.id === portalId);
  const mapping = resolveWorldResourceNode(config, portalId);
  if (!portal || !mapping) {
    throw appError('NOT_FOUND', `未找到世界资源点: ${portalId}`, { portalId });
  }
  const initial = await repos.wp14a.worldResource.findByResourceId(portalId);
  const locked = await lockPlayersInOrder(
    repos,
    initial?.ownerPlayerId ? [playerId, initial.ownerPlayerId] : [playerId],
  );
  const player = locked.get(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.level < mapping.requiredLevel) {
    throw appError('PREREQUISITE_NOT_MET', `主公等级达到 ${mapping.requiredLevel} 级方可占领该资源点`, {
      portalId,
      requiredLevel: mapping.requiredLevel,
      currentLevel: player.level,
    });
  }
  const daily = await loadWorldDaily(repos, playerId, now);
  if (daily.resourceOccupyCount >= WP14A_WORLD_DAILY_LIMITS.resourceOccupy) {
    throw appError(
      'PREREQUISITE_NOT_MET',
      `今日资源点占领次数已用完（${WP14A_WORLD_DAILY_LIMITS.resourceOccupy} 次）`,
    );
  }
  const current = await repos.wp14a.worldResource.findByResourceId(portalId);
  if (current?.ownerPlayerId === playerId) {
    throw appError('CONFLICT', '你已经占领了该资源点', { portalId });
  }
  const attacker = await loadAttackerBattleContext(repos, tables, playerId);
  const oldOwnerId = current?.ownerPlayerId ?? null;
  let defenderUnits: BattleUnitSnapshot[];
  let defenderSpiritBeast: BattleSpiritBeastSnapshot | undefined;
  if (oldOwnerId) {
    const defender = await loadOpponentUnits(repos, tables, oldOwnerId, {});
    defenderUnits =
      defender.units.length > 0
        ? defender.units
        : buildNeutralGarrison(tables, mapping.requiredLevel, `world_resource_${portalId}`);
    defenderSpiritBeast = defender.units.length > 0 ? defender.spiritBeast : undefined;
  } else {
    defenderUnits = buildNeutralGarrison(tables, mapping.requiredLevel, `world_resource_${portalId}`);
  }
  const battleReport = simulateBattle({
    mode: oldOwnerId ? 'PVP' : 'PVE',
    seed: seed >>> 0,
    units: [...attacker.units, ...defenderUnits],
    ...(attacker.spiritBeast || defenderSpiritBeast
      ? {
          spiritBeasts: {
            ...(attacker.spiritBeast ? { PLAYER: attacker.spiritBeast } : {}),
            ...(defenderSpiritBeast ? { ENEMY: defenderSpiritBeast } : {}),
          },
        }
      : {}),
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';
  daily.resourceOccupyCount += 1;
  daily.updatedAt = now;
  await saveWorldDaily(repos, daily);
  let nextState: Wp14aWorldResourceStateRow = current ?? {
    resourceId: portalId,
    ownerPlayerId: null,
    ownerName: null,
    occupiedAt: null,
    lastCollectAt: null,
    updatedAt: now,
  };
  if (won) {
    nextState = {
      resourceId: portalId,
      ownerPlayerId: playerId,
      ownerName: attacker.player.name,
      occupiedAt: now,
      lastCollectAt: now,
      updatedAt: now,
    };
    await repos.wp14a.worldResource.upsert(nextState);
  } else if (current) {
    nextState = { ...current, updatedAt: now };
    await repos.wp14a.worldResource.upsert(nextState);
  }
  const rewards: Reward[] = [];
  const reportSummary = await saveBattleReport(repos, {
    kind: 'WORLD_RESOURCE_OCCUPY',
    attackerPlayerId: playerId,
    defenderPlayerId: oldOwnerId,
    targetId: `resource:${portalId}`,
    attackerWon: won,
    seed: seed >>> 0,
    rewards,
    report: battleReport,
    now,
  });
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const resourceView = toWorldResourceNodeView(
    config,
    portal,
    nextState,
    playerId,
    playerState.player.level,
    now,
  );
  if (!resourceView) throw appError('INTERNAL_ERROR', '资源点视图构建失败');
  return {
    won,
    rewards,
    battleReport,
    reportId: reportSummary.id,
    resource: resourceView,
    daily: toWorldDailyView(daily),
    playerState,
  };
}

export async function collectWorldResource(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  portalId: number,
  now: number,
): Promise<Wp14aWorldResourceCollectResponse> {
  const config = await getWp14aConfig(tables);
  const portal = config.world.resource_portals.find((row) => row.id === portalId);
  const mapping = resolveWorldResourceNode(config, portalId);
  if (!portal || !mapping) {
    throw appError('NOT_FOUND', `未找到世界资源点: ${portalId}`, { portalId });
  }
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const state = await repos.wp14a.worldResource.findByResourceId(portalId);
  if (!state || state.ownerPlayerId !== playerId) {
    throw appError('PREREQUISITE_NOT_MET', '尚未占领该资源点', { portalId });
  }
  const lastCollectAt = state.lastCollectAt ?? state.occupiedAt;
  if (lastCollectAt === null) {
    throw appError('PREREQUISITE_NOT_MET', '资源点尚未开始产出', { portalId });
  }
  const elapsedMs = Math.max(0, now - lastCollectAt);
  const productionReport = calcResourceProduction(mapping.template, elapsedMs, mapping.luckId);
  const reward = worldResourceReward(productionReport);
  if (!reward || reward.amount <= 0) {
    throw appError('PREREQUISITE_NOT_MET', '资源尚未产出，请稍后再来领取', {
      portalId,
      elapsedMs,
      pendingRawUnits: productionReport.rawUnits,
    });
  }
  const rewards: Reward[] = [reward];
  await applyRewards(repos, tables, playerId, rewards, now);
  const nextState: Wp14aWorldResourceStateRow = {
    ...state,
    lastCollectAt: now,
    updatedAt: now,
  };
  await repos.wp14a.worldResource.upsert(nextState);
  const daily = await loadWorldDaily(repos, playerId, now);
  daily.resourceCollectCount += 1;
  daily.updatedAt = now;
  await saveWorldDaily(repos, daily);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const resourceView = toWorldResourceNodeView(
    config,
    portal,
    nextState,
    playerId,
    playerState.player.level,
    now,
  );
  if (!resourceView) throw appError('INTERNAL_ERROR', '资源点视图构建失败');
  return {
    rewards,
    productionReport,
    resource: resourceView,
    daily: toWorldDailyView(daily),
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 押镖完整化                                                                  */
/* -------------------------------------------------------------------------- */

function defaultConvoyRow(playerId: string, now: number): Wp14aConvoyStateRow {
  return {
    playerId,
    lastResetDate: utcDateString(now),
    status: 'IDLE',
    runId: null,
    quality: 1,
    routeSegment: 0,
    totalSegments: 16,
    auto: false,
    guarded: false,
    startedAt: null,
    endsAt: null,
    cargoCopper: 0,
    baseReward: 0,
    dailyStarts: 0,
    dailyRaidsDone: 0,
    dailyRaidsReceived: 0,
    totalRuns: 0,
    totalCargoEarned: 0,
    lastRefreshAt: null,
    protectUntil: null,
    attackCdUntil: null,
    defenseCdUntil: null,
    updatedAt: now,
  };
}

function upsertConvoyRow(repos: Repositories, row: Wp14aConvoyStateRow): Promise<void> {
  return repos.wp14a.convoy.upsert({
    playerId: row.playerId,
    lastResetDate: row.lastResetDate,
    status: row.status,
    runId: row.runId,
    quality: row.quality,
    routeSegment: row.routeSegment,
    totalSegments: row.totalSegments,
    auto: row.auto,
    guarded: row.guarded,
    startedAt: row.startedAt,
    endsAt: row.endsAt,
    cargoCopper: row.cargoCopper,
    baseReward: row.baseReward,
    dailyStarts: row.dailyStarts,
    dailyRaidsDone: row.dailyRaidsDone,
    dailyRaidsReceived: row.dailyRaidsReceived,
    totalRuns: row.totalRuns,
    totalCargoEarned: row.totalCargoEarned,
    lastRefreshAt: row.lastRefreshAt,
    protectUntil: row.protectUntil,
    attackCdUntil: row.attackCdUntil,
    defenseCdUntil: row.defenseCdUntil,
    updatedAt: row.updatedAt,
  });
}

async function normalizeConvoyRow(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<Wp14aConvoyStateRow> {
  const dateKey = utcDateString(now);
  const existing = await repos.wp14a.convoy.findByPlayerId(playerId);
  if (!existing) {
    const fresh = defaultConvoyRow(playerId, now);
    await upsertConvoyRow(repos, fresh);
    return fresh;
  }
  if (existing.lastResetDate !== dateKey) {
    const reset: Wp14aConvoyStateRow = {
      ...existing,
      lastResetDate: dateKey,
      dailyStarts: 0,
      dailyRaidsDone: 0,
      dailyRaidsReceived: 0,
      ...(existing.status === 'IDLE'
        ? { quality: 1, lastRefreshAt: null, protectUntil: null, auto: false, guarded: false }
        : {}),
      updatedAt: now,
    };
    await upsertConvoyRow(repos, reset);
    return reset;
  }
  return existing;
}

function advanceConvoyRow(
  row: Wp14aConvoyStateRow,
  config: Wp14aConvoyConfig,
  now: number,
): Wp14aConvoyStateRow {
  if (row.status === 'IDLE') return row;
  if (row.status === 'ARRIVED') {
    return row.routeSegment === 16 ? row : { ...row, routeSegment: 16, updatedAt: now };
  }
  if (row.startedAt === null) return row;
  const params = getConvoyParams(config);
  const totalMs = getConvoyTotalDurationMs(params);
  const endsAt = row.startedAt + totalMs;
  if (now >= endsAt) {
    return {
      ...row,
      status: 'ARRIVED',
      routeSegment: 16,
      endsAt,
      updatedAt: now,
    };
  }
  const segment = resolveConvoyRouteSegment(
    row.startedAt,
    now,
    getConvoySegmentDurationMs(params),
  );
  if (segment === row.routeSegment && row.endsAt === endsAt) return row;
  return { ...row, routeSegment: segment, endsAt, updatedAt: now };
}

function toConvoyParamsView(params: ReturnType<typeof getConvoyParams>): Wp14aConvoyParamsView {
  const segmentDurationMs = getConvoySegmentDurationMs(params);
  return {
    convoyTimes: params.convoy_times,
    robTimes: params.rob_times,
    npcBuyGold: params.npc_buy_gold,
    topNpcBuyGold: params.top_npc_buy_gold,
    cargoMin: params.cargo_min,
    attackCdSec: params.attack_cd,
    defenceCdRate: params.defence_cd_rate,
    buyRobCost: params.buy_rob_cost,
    refreshCdSec: params.refresh_cd,
    refreshAttackGold: params.refresh_attack_gold,
    autoCost: params.auto_cost,
    autoCostMax: params.auto_cost_max,
    startProtectSec: params.start_protect,
    autoVip: params.auto_vip,
    segmentDurationMs,
    totalDurationMs: getConvoyTotalDurationMs(params),
  };
}

function toConvoyStateView(
  config: Wp14aConvoyConfig,
  row: Wp14aConvoyStateRow,
  playerLevel: number,
  now: number,
): Wp14aConvoyStateView {
  const params = getConvoyParams(config);
  const segmentDurationMs = getConvoySegmentDurationMs(params);
  const routeSegment =
    row.status === 'IDLE'
      ? 0
      : row.status === 'ARRIVED'
        ? 16
        : resolveConvoyRouteSegment(row.startedAt, now, segmentDurationMs);
  const npc = buildConvoyNpcView(config, playerLevel, row.quality);
  return {
    date: utcDateString(now),
    status: row.status === 'ARRIVED' || row.status === 'ESCORTING' ? row.status : 'IDLE',
    runId: row.runId,
    quality: npc.quality,
    npc,
    totalSegments: row.totalSegments,
    routeSegment,
    auto: row.auto,
    guarded: row.guarded,
    startedAt: row.startedAt,
    endsAt: row.endsAt,
    cargoCopper: row.cargoCopper,
    baseReward: row.baseReward,
    dailyStarts: row.dailyStarts,
    dailyStartsLimit: params.convoy_times,
    dailyRaidsDone: row.dailyRaidsDone,
    dailyRaidsLimit: params.rob_times,
    dailyRaidsReceived: row.dailyRaidsReceived,
    dailyRaidsReceivedLimit: params.defence_cd_rate,
    lastRefreshAt: row.lastRefreshAt,
    refreshCdUntil: row.lastRefreshAt === null ? null : row.lastRefreshAt + params.refresh_cd * 1000,
    protectUntil: row.protectUntil,
    attackCdUntil: row.attackCdUntil,
    defenseCdUntil: row.defenseCdUntil,
    clearCdCostGold: params.refresh_attack_gold,
  };
}

async function performConvoyClaim(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  row: Wp14aConvoyStateRow,
  now: number,
): Promise<{ row: Wp14aConvoyStateRow; rewards: Reward[] }> {
  if (row.status !== 'ARRIVED' || !row.runId) {
    throw appError('PREREQUISITE_NOT_MET', '镖车尚未抵达终点，暂不可领取奖励');
  }
  if (await repos.wp14a.convoyClaims.has(playerId, row.runId)) {
    throw appError('CONFLICT', '该趟镖车奖励已领取', { runId: row.runId });
  }
  const cargo = Math.max(0, row.cargoCopper);
  const rewards: Reward[] = cargo > 0 ? [{ type: 'COPPER', amount: cargo }] : [];
  await repos.wp14a.convoyClaims.insert({
    playerId,
    runId: row.runId,
    rewardsJson: JSON.stringify(rewards),
    claimedAt: now,
  });
  if (rewards.length > 0) await applyRewards(repos, tables, playerId, rewards, now);
  const next: Wp14aConvoyStateRow = {
    ...row,
    status: 'IDLE',
    runId: null,
    quality: 1,
    routeSegment: 0,
    auto: false,
    guarded: false,
    startedAt: null,
    endsAt: null,
    cargoCopper: 0,
    baseReward: 0,
    totalRuns: row.totalRuns + 1,
    totalCargoEarned: row.totalCargoEarned + cargo,
    lastRefreshAt: null,
    protectUntil: null,
    updatedAt: now,
  };
  await upsertConvoyRow(repos, next);
  return { row: next, rewards };
}

async function refreshAndAutoClaim(
  repos: Repositories,
  tables: LoadedTables,
  config: Wp14aConvoyConfig,
  playerId: string,
  now: number,
): Promise<{
  row: Wp14aConvoyStateRow;
  autoClaimed: boolean;
  autoClaimRewards: Reward[];
}> {
  let row = await normalizeConvoyRow(repos, playerId, now);
  const advanced = advanceConvoyRow(row, config, now);
  const advancedChanged =
    advanced.status !== row.status ||
    advanced.routeSegment !== row.routeSegment ||
    advanced.endsAt !== row.endsAt;
  row = advanced;
  if (advancedChanged) await upsertConvoyRow(repos, row);
  if (row.status === 'ARRIVED' && row.auto) {
    const claimed = await performConvoyClaim(repos, tables, playerId, row, now);
    return { row: claimed.row, autoClaimed: true, autoClaimRewards: claimed.rewards };
  }
  return { row, autoClaimed: false, autoClaimRewards: [] };
}

export async function getConvoyView(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<Wp14aConvoyViewResponse> {
  const config = await getWp14aConfig(tables);
  const { row, autoClaimed, autoClaimRewards } = await refreshAndAutoClaim(
    repos,
    tables,
    config.convoy,
    playerId,
    now,
  );
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const playerLevel = playerState.player.level;
  const params = getConvoyParams(config.convoy);
  const segmentDurationMs = getConvoySegmentDurationMs(params);
  const escortingRows = await repos.wp14a.convoy.listEscorting();
  const queue = escortingRows
    .filter((entry) => entry.playerId !== playerId)
    .map((entry) => {
      const npc = buildConvoyNpcView(config.convoy, entry.level, entry.quality);
      return {
        playerId: entry.playerId,
        name: entry.name,
        level: entry.level,
        combatPower: entry.combatPower,
        quality: entry.quality,
        qualityName: npc.tierName,
        cargoCopper: entry.cargoCopper,
        routeSegment: resolveConvoyRouteSegment(entry.startedAt, now, segmentDurationMs),
        endsAt: entry.endsAt ?? (entry.startedAt ?? now),
        protected:
          isConvoyProtected(entry.protectUntil, now) ||
          entry.dailyRaidsReceived >= params.defence_cd_rate,
      };
    });
  return {
    date: utcDateString(now),
    state: toConvoyStateView(config.convoy, row, playerLevel, now),
    params: toConvoyParamsView(params),
    npcBracket: getConvoyNpcBracketViews(config.convoy, playerLevel),
    queue,
    recentReports: await listRecentReports(repos, playerId),
    playerState,
    autoClaimed,
    autoClaimRewards,
  };
}

export async function startConvoy(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  auto: boolean,
  now: number,
): Promise<Wp14aConvoyStartResponse> {
  const config = await getWp14aConfig(tables);
  const params = getConvoyParams(config.convoy);
  let row = await normalizeConvoyRow(repos, playerId, now);
  row = advanceConvoyRow(row, config.convoy, now);
  if (row.status !== 'IDLE') {
    throw appError('CONFLICT', row.status === 'ARRIVED' ? '请先领取上一趟镖车奖励' : '当前已有镖车在押运中', {
      status: row.status,
    });
  }
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (row.dailyStarts >= params.convoy_times) {
    throw appError('PREREQUISITE_NOT_MET', `今日押镖次数已用完（${params.convoy_times} 次）`);
  }
  const costGold = auto && player.vipLevel < params.auto_vip ? params.auto_cost : 0;
  if (costGold > 0) {
    await spendCurrencies(repos, playerId, { gold: costGold }, now, {
      productKind: 'wp14a_convoy_start',
      productRefId: `day:${utcDateString(now)}:run:${row.dailyStarts + 1}`,
      idempotencyKey: `p97-consume:wp14a:convoy-start:${utcDateString(now)}:${row.dailyStarts + 1}`,
    });
  }
  const cargo = getConvoyStartCargo(config.convoy, player.level, row.quality);
  const totalMs = getConvoyTotalDurationMs(params);
  const next: Wp14aConvoyStateRow = {
    ...row,
    status: 'ESCORTING',
    runId: randomUUID(),
    routeSegment: 0,
    totalSegments: 16,
    auto,
    guarded: false,
    startedAt: now,
    endsAt: now + totalMs,
    cargoCopper: cargo,
    baseReward: cargo,
    dailyStarts: row.dailyStarts + 1,
    protectUntil: now + params.start_protect * 1000,
    updatedAt: now,
  };
  await upsertConvoyRow(repos, next);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    state: toConvoyStateView(config.convoy, next, playerState.player.level, now),
    costGold,
    playerState,
  };
}

export async function refreshConvoyNpc(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  buyRed: boolean,
  now: number,
  seed: number,
): Promise<Wp14aConvoyRefreshNpcResponse> {
  const config = await getWp14aConfig(tables);
  const params = getConvoyParams(config.convoy);
  let row = await normalizeConvoyRow(repos, playerId, now);
  row = advanceConvoyRow(row, config.convoy, now);
  if (row.status !== 'IDLE') {
    throw appError('PREREQUISITE_NOT_MET', '押运途中不可刷新镖局商队', { status: row.status });
  }
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (row.lastRefreshAt !== null && now < row.lastRefreshAt + params.refresh_cd * 1000) {
    throw appError('CONFLICT', '商队刷新冷却中', {
      remainingMs: row.lastRefreshAt + params.refresh_cd * 1000 - now,
    });
  }
  const costGold = buyRed ? params.top_npc_buy_gold : params.npc_buy_gold;
  await spendCurrencies(repos, playerId, { gold: costGold }, now, {
    productKind: 'wp14a_convoy_refresh',
    productRefId: buyRed ? 'red' : 'normal',
    idempotencyKey: `p97-consume:wp14a:convoy-refresh:${buyRed ? 'red' : 'normal'}:${utcDateString(now)}:${row.lastRefreshAt ?? 0}:${now}`,
  });
  const previousQuality = Math.max(1, Math.min(6, row.quality));
  const nextQuality = buyRed
    ? 6
    : rollConvoyNpcQuality(
        config.convoy,
        previousQuality,
        Math.floor(createSeededRng(seed >>> 0).next() * 100),
      );
  const next: Wp14aConvoyStateRow = {
    ...row,
    quality: nextQuality,
    lastRefreshAt: now,
    updatedAt: now,
  };
  await upsertConvoyRow(repos, next);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    state: toConvoyStateView(config.convoy, next, playerState.player.level, now),
    previousQuality,
    costGold,
    playerState,
  };
}

export async function escortConvoy(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<Wp14aConvoyEscortResponse> {
  await repos.players.findByIdForUpdate(playerId);
  const config = await getWp14aConfig(tables);
  const params = getConvoyParams(config.convoy);
  let row = await normalizeConvoyRow(repos, playerId, now);
  row = advanceConvoyRow(row, config.convoy, now);
  if (row.status !== 'ESCORTING') {
    throw appError('PREREQUISITE_NOT_MET', '当前没有正在押运的镖车可派遣护送守卫', { status: row.status });
  }
  if (row.guarded) throw appError('CONFLICT', '当前镖车已有护送守卫');
  await spendCurrencies(repos, playerId, { gold: params.auto_cost }, now, {
    productKind: 'wp14a_convoy_guard',
    productRefId: row.runId ?? 'run',
    idempotencyKey: `p97-consume:wp14a:convoy-guard:${row.runId ?? 'run'}`,
  });
  const next: Wp14aConvoyStateRow = {
    ...row,
    guarded: true,
    protectUntil: Math.max(row.protectUntil ?? 0, now + params.start_protect * 1000),
    updatedAt: now,
  };
  await upsertConvoyRow(repos, next);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    state: toConvoyStateView(config.convoy, next, playerState.player.level, now),
    costGold: params.auto_cost,
    playerState,
  };
}

export async function raidConvoy(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  targetPlayerId: string,
  now: number,
  seed: number,
): Promise<Wp14aConvoyRaidResponse> {
  if (targetPlayerId === playerId) throw appError('CONFLICT', '不能劫自己的镖车');
  const config = await getWp14aConfig(tables);
  const params = getConvoyParams(config.convoy);
  const locked = await lockPlayersInOrder(repos, [playerId, targetPlayerId]);
  if (!locked.has(playerId)) throw appError('NOT_FOUND', '玩家不存在');
  if (!locked.has(targetPlayerId)) throw appError('NOT_FOUND', '目标玩家不存在', { targetPlayerId });
  let attackerRow = await normalizeConvoyRow(repos, playerId, now);
  let targetRow = await normalizeConvoyRow(repos, targetPlayerId, now);
  attackerRow = advanceConvoyRow(attackerRow, config.convoy, now);
  targetRow = advanceConvoyRow(targetRow, config.convoy, now);
  if (attackerRow.dailyRaidsDone >= params.rob_times) {
    throw appError('PREREQUISITE_NOT_MET', `今日劫镖次数已用完（${params.rob_times} 次）`);
  }
  if (attackerRow.attackCdUntil !== null && now < attackerRow.attackCdUntil) {
    throw appError('CONFLICT', '劫镖冷却中', { remainingMs: attackerRow.attackCdUntil - now });
  }
  if (targetRow.status !== 'ESCORTING' || targetRow.endsAt === null || now >= targetRow.endsAt) {
    throw appError('PREREQUISITE_NOT_MET', '目标镖车已抵达终点或不在押运中', { targetPlayerId });
  }
  if (isConvoyProtected(targetRow.protectUntil, now)) {
    throw appError('PREREQUISITE_NOT_MET', '目标镖车处于保护期内，无法劫镖', {
      protectUntil: targetRow.protectUntil,
    });
  }
  if (targetRow.dailyRaidsReceived >= params.defence_cd_rate) {
    throw appError('PREREQUISITE_NOT_MET', '目标镖车今日受劫次数已达上限，处于保护状态', {
      limit: params.defence_cd_rate,
    });
  }
  const attacker = await loadAttackerBattleContext(repos, tables, playerId);
  const target = await loadOpponentUnits(repos, tables, targetPlayerId, {});
  if (target.units.length === 0) throw appError('PREREQUISITE_NOT_MET', '目标玩家没有可出战的防守阵容');
  const defenderUnits = targetRow.guarded
    ? target.units.map((unit) => ({
        ...unit,
        maxHp: Math.ceil(unit.maxHp * 1.25),
        atk: unit.atk * 1.25,
        def: (unit.def ?? 0) * 1.25,
      }))
    : target.units;
  const battleReport = simulateBattle({
    mode: 'PVP',
    seed: seed >>> 0,
    units: [...attacker.units, ...defenderUnits],
    ...(attacker.spiritBeast || target.spiritBeast
      ? {
          spiritBeasts: {
            ...(attacker.spiritBeast ? { PLAYER: attacker.spiritBeast } : {}),
            ...(target.spiritBeast ? { ENEMY: target.spiritBeast } : {}),
          },
        }
      : {}),
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';
  const loot = won
    ? calcConvoyRaidLoot(
        targetRow.cargoCopper,
        tables.gameConfig.yabiao.raidLootPct,
        tables.gameConfig.yabiao.defenderLossPct,
      )
    : { lootCopper: 0, burnCopper: 0, remainingCargo: targetRow.cargoCopper };
  const rewards: Reward[] = loot.lootCopper > 0 ? [{ type: 'COPPER', amount: loot.lootCopper }] : [];
  if (rewards.length > 0) await applyRewards(repos, tables, playerId, rewards, now);
  const nextTarget: Wp14aConvoyStateRow = {
    ...targetRow,
    cargoCopper: loot.remainingCargo,
    dailyRaidsReceived: targetRow.dailyRaidsReceived + 1,
    updatedAt: now,
  };
  const nextAttacker: Wp14aConvoyStateRow = {
    ...attackerRow,
    dailyRaidsDone: attackerRow.dailyRaidsDone + 1,
    attackCdUntil: now + params.attack_cd * 1000,
    updatedAt: now,
  };
  await upsertConvoyRow(repos, nextTarget);
  await upsertConvoyRow(repos, nextAttacker);
  const reportSummary = await saveBattleReport(repos, {
    kind: 'CONVOY_RAID',
    attackerPlayerId: playerId,
    defenderPlayerId: targetPlayerId,
    targetId: `convoy:${targetRow.runId ?? targetPlayerId}`,
    attackerWon: won,
    seed: seed >>> 0,
    rewards,
    report: battleReport,
    now,
  });
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    won,
    battleReport,
    rewards,
    lootCopper: loot.lootCopper,
    burnedCopper: loot.burnCopper,
    targetPlayerId,
    reportId: reportSummary.id,
    state: toConvoyStateView(config.convoy, nextAttacker, playerState.player.level, now),
    playerState,
  };
}

export async function claimConvoy(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<Wp14aConvoyClaimResponse> {
  await repos.players.findByIdForUpdate(playerId);
  const config = await getWp14aConfig(tables);
  let row = await normalizeConvoyRow(repos, playerId, now);
  row = advanceConvoyRow(row, config.convoy, now);
  if (row.status !== 'ARRIVED') {
    throw appError('PREREQUISITE_NOT_MET', '镖车尚未抵达终点', {
      status: row.status,
      endsAt: row.endsAt,
      remainingMs: row.endsAt === null ? 0 : Math.max(0, row.endsAt - now),
    });
  }
  const claimed = await performConvoyClaim(repos, tables, playerId, row, now);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    rewards: claimed.rewards,
    state: toConvoyStateView(config.convoy, claimed.row, playerState.player.level, now),
    playerState,
  };
}

export async function clearConvoyCd(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<Wp14aConvoyClearCdResponse> {
  await repos.players.findByIdForUpdate(playerId);
  const config = await getWp14aConfig(tables);
  const params = getConvoyParams(config.convoy);
  let row = await normalizeConvoyRow(repos, playerId, now);
  row = advanceConvoyRow(row, config.convoy, now);
  const refreshCdUntil =
    row.lastRefreshAt === null ? null : row.lastRefreshAt + params.refresh_cd * 1000;
  const hasActiveCd =
    (row.attackCdUntil !== null && now < row.attackCdUntil) ||
    (row.defenseCdUntil !== null && now < row.defenseCdUntil) ||
    (refreshCdUntil !== null && now < refreshCdUntil);
  if (!hasActiveCd) {
    throw appError('CONFLICT', '当前没有需要清除的冷却');
  }
  const costGold = params.refresh_attack_gold;
  await spendCurrencies(repos, playerId, { gold: costGold }, now, {
    productKind: 'wp14a_convoy_clear_cd',
    productRefId: `day:${utcDateString(now)}`,
    idempotencyKey: `p97-consume:wp14a:convoy-clear-cd:${now}:${row.lastRefreshAt ?? 0}:${row.attackCdUntil ?? 0}:${row.defenseCdUntil ?? 0}`,
  });
  const next: Wp14aConvoyStateRow = {
    ...row,
    lastRefreshAt: null,
    attackCdUntil: null,
    defenseCdUntil: null,
    updatedAt: now,
  };
  await upsertConvoyRow(repos, next);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    state: toConvoyStateView(config.convoy, next, playerState.player.level, now),
    costGold,
    playerState,
  };
}

async function buildConvoyRanking(
  repos: Repositories,
  config: Wp14aConvoyConfig,
): Promise<{ entries: Wp14aConvoyRankEntry[]; myRank: number | null }> {
  const rows = await repos.wp14a.convoy.listForRanking();
  const scored = rows
    .map((row) => ({
      ...row,
      score: calcConvoyRankScore({
        totalCargoEarned: row.totalCargoEarned,
        totalRuns: row.totalRuns,
        combatPower: row.combatPower,
      }),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.totalCargoEarned - a.totalCargoEarned ||
        a.playerId.localeCompare(b.playerId),
    );
  return {
    entries: scored.map((entry, index) => ({
      rank: index + 1,
      playerId: entry.playerId,
      name: entry.name,
      level: entry.level,
      combatPower: entry.combatPower,
      totalRuns: entry.totalRuns,
      totalCargoEarned: entry.totalCargoEarned,
      score: entry.score,
      rewards: getConvoyRankRewards(config, index + 1),
    })),
    myRank: null,
  };
}

export async function getConvoyRank(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<Wp14aConvoyRankResponse> {
  const config = await getWp14aConfig(tables);
  await normalizeConvoyRow(repos, playerId, now);
  const ranking = await buildConvoyRanking(repos, config.convoy);
  const mine = ranking.entries.find((entry) => entry.playerId === playerId);
  if (!mine) throw appError('INTERNAL_ERROR', '押镖排名未找到当前玩家');
  const dateKey = utcDateString(now);
  const claimed = await repos.wp14a.convoyRankClaims.findByPlayerDate(playerId, dateKey);
  return {
    date: dateKey,
    myRank: mine.rank,
    entries: ranking.entries.slice(0, 100),
    claimedToday: claimed !== null,
    canClaim: claimed === null,
  };
}

export async function claimConvoyRank(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<Wp14aConvoyRankClaimResponse> {
  await repos.players.findByIdForUpdate(playerId);
  const config = await getWp14aConfig(tables);
  await normalizeConvoyRow(repos, playerId, now);
  const dateKey = utcDateString(now);
  const existing = await repos.wp14a.convoyRankClaims.findByPlayerDate(playerId, dateKey);
  if (existing) throw appError('CONFLICT', '今日押镖排名奖励已领取', { date: dateKey });
  const ranking = await buildConvoyRanking(repos, config.convoy);
  const mine = ranking.entries.find((entry) => entry.playerId === playerId);
  if (!mine) throw appError('INTERNAL_ERROR', '押镖排名未找到当前玩家');
  await repos.wp14a.convoyRankClaims.insert({
    playerId,
    dateKey,
    rank: mine.rank,
    rewardsJson: JSON.stringify(mine.rewards),
    claimedAt: now,
  });
  const rewards = mine.rewards.map((reward) => ({ ...reward }));
  if (rewards.length > 0) await applyRewards(repos, tables, playerId, rewards, now);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    date: dateKey,
    rank: mine.rank,
    rewards,
    playerState,
  };
}
