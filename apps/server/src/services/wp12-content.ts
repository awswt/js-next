/**
 * Phase 9.5 WP12：内容与主城经营服务层（权威结算）。
 *
 * - 数据全部来自 `data/tables/seed/wp12-content.json`（42 张原版表）与当前玩家持久化状态；
 * - 所有资源扣减、奖励发放、事件/巡查/翻牌/好友交互均在 `withTransaction` 中完成；
 * - 发奖统一走 `applyRewards`；随机数一律来自 `ctx.nextSeed()`，时间一律来自 `ctx.now()`；
 * - 领奖/互动表均有唯一约束，重复领取返回 `EVENT_ALREADY_CLAIMED`（409）而不重复发奖。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gte, inArray, lt, sql, type SQL } from 'drizzle-orm';
import {
  INITIAL_MAIN_HERO_DIVINE_SOUL,
  INITIAL_MAIN_HERO_PRACTICE,
  WP12_FLIP_DAILY_BUY_LIMIT,
  WP12_FLIP_DAILY_FREE_SLOTS,
  ORIGINAL_TREASURE_REWARD_SPECS,
  Wave6cPatrolConfigSchema,
  Wave6cPatrolSlotBuyResponseSchema,
  Wave6cPatrolSlotsViewSchema,
  Wave6cTalismanExchangeResultSchema,
  Wave6cTrainingStateSchema,
  Wp12ContentFileSchema,
  buildBattleGuides,
  buildCityEventRewardBundle,
  buildGrowthGuideViews,
  calcAreaOpenLevel,
  calcAreaPatrolBonus,
  calcAreaUnlockCost,
  calcBuildingBuildCost,
  calcBuildingLimit,
  calcBuildingUpgrade,
  calcFlipBuyCost,
  calcHarvestCooldownSec,
  calcInteractDropBundle,
  calcPatrolReward,
  calcProduceOutcome,
  calcPuzzleDrawCost,
  evaluateCodexDraw,
  findTreasureKind,
  formatNewHintLabel,
  grantOriginalTreasure,
  isPatrolEventSupported,
  listCityEventBranches,
  listCityEventStages,
  mergeRewardBundles,
  pickCityEvent,
  pickHarvestTreasure,
  pickInteractDrop,
  pickPatrolEvent,
  recommendGrowthGuides,
  resolveCityEventOutcome,
  resolveCodexProgress,
  resolveCodexRewardTiers,
  resolveLevelStoryUnlocks,
  resolveSpecialCardDraw,
  resolveStoryTriggerAdvance,
  resolveUnlockTips,
  seedToRoll,
  simulateBattle,
  type BattleReport,
  type Reward,
  type Wp12AreaView,
  type Wp12CityBuildingView,
  type Wp12CityEventView,
  type Wp12CodexClaimResponse,
  type Wp12CodexDrawRequest,
  type Wp12CodexDrawResponse,
  type Wp12CodexStateResponse,
  type Wp12CodexTemplateView,
  type Wp12CodexTreasureView,
  type Wp12ContentFile,
  type Wp12ContentOverviewResponse,
  type Wp12FlipBuyResponse,
  type Wp12FlipDrawRequest,
  type Wp12FlipDrawResponse,
  type Wp12FlipKind,
  type Wp12FlipRefreshResponse,
  type Wp12FlipStateView,
  type Wp12FriendCapitalResponse,
  type Wp12FriendInteractResponse,
  type Wp12GrowthGuideView,
  type Wp12GuidesResponse,
  type Wp12PatrolChooseResponse,
  type Wp12PatrolSessionView,
  type Wp12PatrolStartResponse,
  type Wp12PatrolStateResponse,
  type Wp12PlacedBuilding,
  type Wp12StoryAdvanceResponse,
  type Wp12StoryProgressItem,
  type Wp12StoryStateResponse,
  type Wp12StoryUnlockedSection,
  type Wp12TipSeenResponse,
  type Wp12TriggerType,
  type Wp12Wallet,
  type Wave6cPatrolConfig,
  type Wave6cPatrolSlotBuyResponse,
  type Wave6cPatrolSlotsView,
  type Wave6cTalismanExchangeResult,
  type Wave6cTrainingState,
  type Wp12UnlockTipView,
  Wp12ContentOverviewResponseSchema,
  Wp12CodexStateResponseSchema,
  Wp12CodexDrawResponseSchema,
  Wp12CodexClaimResponseSchema,
  Wp12GuidesResponseSchema,
  Wp12TipSeenResponseSchema,
  Wp12StoryStateResponseSchema,
  Wp12StoryAdvanceResponseSchema,
  Wp12CityStateResponseSchema,
  Wp12AreaUnlockResponseSchema,
  Wp12CityBuildResponseSchema,
  Wp12CityUpgradeResponseSchema,
  Wp12CityProduceResponseSchema,
  Wp12CityHarvestResponseSchema,
  Wp12CityEventStartResponseSchema,
  Wp12CityEventChooseResponseSchema,
  Wp12PatrolStateResponseSchema,
  Wp12PatrolStartResponseSchema,
  Wp12PatrolChooseResponseSchema,
  Wp12FlipDrawResponseSchema,
  Wp12FlipBuyResponseSchema,
  Wp12FlipRefreshResponseSchema,
  Wp12FriendCapitalResponseSchema,
  Wp12FriendInteractResponseSchema,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import { recordQuestEvent } from './quests.js';
import {
  battleReplays,
  p9Wp12CityAreas,
  p9Wp12CityBuildings,
  p9Wp12CityEvents,
  p9Wp12CodexClaims,
  p9Wp12CodexPieces,
  p9Wp12FlipState,
  p9Wp12FriendInteractions,
  p9Wp12PatrolSessions,
  p9Wp12StoryProgress,
  p9Wp12StoryUnlocks,
  p9Wp12TipSeen,
  players,
} from '../db/schema.js';
import type {
  BattleReplayRow,
  P9Wp12CityBuildingRow,
  P9Wp12CityEventRow,
  P9Wp12FlipStateRow,
  P9Wp12PatrolSessionRow,
} from '../db/schema.js';
import { appError } from '../lib/errors.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { buildConfiguredEnemyUnits } from './arena.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { settlePlayerState, utcDateString } from './player-state.js';
import { applyRewards } from './rewards.js';

type Repos = ReturnType<typeof createRepositories>;

const BUILDING_DRAWING_CURRENCY = 'building_drawing';
const BUILDING_MATERIAL_CURRENCY = 'building_material';

function walletFromRow(row: {
  copper: number;
  gold: number;
  spirit: number;
  stamina: number;
  friendship: number;
  exp: number;
  level: number;
}): Wp12Wallet {
  return {
    copper: Math.max(0, Math.floor(row.copper)),
    gold: Math.max(0, Math.floor(row.gold)),
    spirit: Math.max(0, Math.floor(row.spirit)),
    stamina: Math.max(0, Math.floor(row.stamina)),
    friendship: Math.max(0, Math.floor(row.friendship)),
    exp: Math.max(0, Math.floor(row.exp)),
    level: Math.max(1, Math.floor(row.level)),
  };
}

async function readCityMaterials(repos: Repos, playerId: string) {
  const currencies = await repos.wp7.currencies.listByPlayer(playerId);
  return {
    buildingDrawing: Math.max(0, Math.floor(currencies[BUILDING_DRAWING_CURRENCY] ?? 0)),
    buildingMaterial: Math.max(0, Math.floor(currencies[BUILDING_MATERIAL_CURRENCY] ?? 0)),
  };
}

async function readWallet(exec: DbExecutor, playerId: string): Promise<Wp12Wallet> {
  const rows = await exec
    .select()
    .from(players)
    .where(eq(players.id, playerId))
    .limit(1);
  const row = rows[0];
  if (!row) throw appError('NOT_FOUND', '玩家不存在');
  return walletFromRow(row);
}

/* -------------------------------------------------------------------------- */
/* 种子加载（只读缓存）                                                        */
/* -------------------------------------------------------------------------- */

const contentCache = new Map<string, Promise<Wp12ContentFile>>();

function assertWp12TreasureMappings(data: Wp12ContentFile): void {
  const referenced = new Set<number>();
  const record = (value: unknown): void => {
    if (typeof value === 'number' && Number.isInteger(value)) referenced.add(value);
  };
  for (const item of data.treasureKinds) record(item.id);
  for (const item of data.city.cityEventRewards) record(item.type);
  for (const item of data.city.interactDrops) record(item.idTreasureType);
  for (const item of data.city.harvestTreasures) record(item.treasureType);
  for (const item of data.city.returns) record(item.treasureType);
  for (const item of data.patrol.areaBonuses) record(item.idTreasureType);
  for (const item of data.treasureCodex.templates) record(item.treasureType);
  for (const item of data.treasureCodex.treasures) record(item.treasureType);
  const missing = [...referenced]
    .filter((treasureType) => treasureType > 0 && !ORIGINAL_TREASURE_REWARD_SPECS[treasureType])
    .sort((a, b) => a - b);
  if (missing.length > 0) {
    throw appError('INTERNAL_ERROR', 'WP12 内容表包含未映射原版资源类型', {
      treasureTypes: missing,
    });
  }
}

async function resolveContentPath(tablesDir: string): Promise<string> {
  const candidates = [
    path.join(tablesDir, 'wp12-content.json'),
    path.resolve(SERVER_ROOT, '../../data/tables/seed/wp12-content.json'),
  ];
  for (const candidate of candidates) {
    try {
      await readFile(candidate, { encoding: 'utf8' });
      return candidate;
    } catch {
      // 继续尝试兜底路径
    }
  }
  throw appError('INTERNAL_ERROR', '未找到 WP12 内容表 wp12-content.json');
}

function freezeDeep<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) freezeDeep(child);
  }
  return value;
}

export function loadWp12Content(tablesDir: string): Promise<Wp12ContentFile> {
  const cached = contentCache.get(tablesDir);
  if (cached) return cached;
  const promise = (async () => {
    const filePath = await resolveContentPath(tablesDir);
    const rawText = await readFile(filePath, 'utf8');
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawText);
    } catch {
      throw appError('INTERNAL_ERROR', 'WP12 内容表 wp12-content.json JSON 解析失败');
    }
    const parsed = Wp12ContentFileSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw appError('INTERNAL_ERROR', 'WP12 内容表 wp12-content.json 校验失败', {
        issue: parsed.error.issues[0]?.message,
      });
    }
    assertWp12TreasureMappings(parsed.data);
    return freezeDeep(parsed.data);
  })().catch((error: unknown) => {
    contentCache.delete(tablesDir);
    throw error;
  });
  contentCache.set(tablesDir, promise);
  return promise;
}

/* -------------------------------------------------------------------------- */
/* 视图映射                                                                    */
/* -------------------------------------------------------------------------- */

function buildingTypeName(data: Wp12ContentFile, typeId: number): string {
  const found = data.city.buildingTypes.find((row) => typeof row.id === 'number' && row.id === typeId);
  return found?.name ?? `type_${typeId}`;
}

function toCityBuildingView(data: Wp12ContentFile, building: Wp12ContentFile['city']['buildings'][number]): Wp12CityBuildingView {
  return {
    id: building.id,
    name: building.name,
    type: building.type,
    typeName: buildingTypeName(data, building.type),
    icon: building.icon ?? null,
    modelName: building.modelName,
    limit: building.limit,
    openLevel: Math.max(1, building.openLevel ?? 1),
    area: building.area ?? null,
    buildTime: building.buildTime ?? null,
    materialConsume: building.materialConsume ?? null,
    buildCost: calcBuildingBuildCost(data.city.upgrades, building.id),
    interact: Boolean(building.interact),
    desc: building.desc ?? null,
  };
}

function defaultAreaIds(data: Wp12ContentFile): Set<number> {
  return new Set(
    data.city.areas
      .filter((area) => area.openGold === undefined && area.openLevel === undefined)
      .map((area) => area.id),
  );
}

function toAreaViews(data: Wp12ContentFile, unlockedIds: ReadonlySet<number>): Wp12AreaView[] {
  return data.city.areas.map((area) => ({
    id: area.id,
    name: area.name,
    openLevel: calcAreaOpenLevel(area),
    openGold: calcAreaUnlockCost(area),
    unlocked: unlockedIds.has(area.id),
  }));
}

function toPlacedView(data: Wp12ContentFile, row: P9Wp12CityBuildingRow): Wp12PlacedBuilding {
  const building = data.city.buildings.find((item) => item.id === row.buildingId);
  const plan = building ? calcBuildingUpgrade(data.city.upgrades, row.buildingId, row.level) : null;
  return {
    id: row.id,
    buildingId: row.buildingId,
    name: building?.name ?? `building_${row.buildingId}`,
    type: building?.type ?? 0,
    modelName: building?.modelName ?? '',
    areaId: row.areaId,
    level: row.level,
    nextLevel: plan?.nextLevel ?? null,
    nextUpgradeCost: plan?.cost ?? null,
    productIds: data.city.products.filter((p) => p.idBuilding === row.buildingId).map((p) => p.id),
    lastProducedAt: row.lastProducedAt,
    lastHarvestAt: row.lastHarvestAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function parseChoiceIds(raw: string): number[] {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is number => typeof item === 'number' && Number.isInteger(item));
  } catch {
    return [];
  }
}

function toCityEventView(data: Wp12ContentFile, row: P9Wp12CityEventRow): Wp12CityEventView {
  const event = data.city.cityEvents.find((item) => item.id === row.eventId);
  if (!event) throw appError('INTERNAL_ERROR', `城市事件配置缺失: ${row.eventId}`);
  const stages = listCityEventStages(data.city.cityEventStages, row.eventId);
  const stageCount = Math.max(1, stages.length);
  const status = row.status === 'DONE' ? 'DONE' : 'ACTIVE';
  const stageIndex = Math.min(row.stageIndex, stageCount);
  const stageDesc = stages[stageIndex]?.desc ?? stages[stages.length - 1]?.desc ?? event.desc;
  const options =
    status === 'ACTIVE' && stageIndex < stageCount
      ? listCityEventBranches(data.city.cityEventBranches, row.eventId, stageIndex).map((branch) => ({
          branchId: branch.id,
          desc: branch.desc,
          score: branch.score,
        }))
      : [];
  const resultRow = row.resultId === null ? null : data.city.cityEventResults.find((item) => item.id === row.resultId) ?? null;
  return {
    instanceId: row.id,
    eventId: row.eventId,
    desc: event.desc,
    npcDesc: event.npcDesc,
    assetName: event.assetName,
    buildingGroup: event.idBuilding,
    stageIndex,
    stageCount,
    stageDesc,
    score: row.score,
    status,
    options,
    chosenBranchIds: parseChoiceIds(row.choicesJson),
    result: resultRow ? { id: resultRow.id, desc: resultRow.desc, score: resultRow.score } : null,
    startedAt: row.startedAt,
    updatedAt: row.updatedAt,
  };
}

function toWalletOnMissing(): never {
  throw appError('NOT_FOUND', '玩家不存在');
}

/* -------------------------------------------------------------------------- */
/* 概览                                                                        */
/* -------------------------------------------------------------------------- */

export async function getWp12Overview(ctx: AppContext): Promise<Wp12ContentOverviewResponse> {
  const data = await loadWp12Content(ctx.tables.dir);
  const params = data.treasureCodex.params ?? { id: 1, cost: 0, goldCost: 0 };
  const payload: Wp12ContentOverviewResponse = {
    meta: {
      tableCounts: data.meta.tableCounts,
      totalTableRows: data.meta.totalTableRows,
      serializedCounts: data.meta.serializedCounts,
      skippedRows: data.meta.skippedRows,
      missing: data.meta.missing,
    },
    puzzle: {
      params,
      templates: data.treasureCodex.templates,
      treasures: data.treasureCodex.treasures,
    },
    guides: data.guides,
    storyTriggers: {
      triggers: data.storyTriggers.triggers,
      types: data.storyTriggers.types,
      levelScenarios: data.storyTriggers.levelScenarios,
      specialScenarios: data.storyTriggers.specialScenarios,
      bindingCount: data.storyTriggers.sectionBindings.length,
    },
    city: {
      buildingCount: data.city.buildings.length,
      buildings: data.city.buildings.slice(0, 60).map((building) => toCityBuildingView(data, building)),
      buildingTypes: data.city.buildingTypes,
      areas: data.city.areas,
      eventCount: data.city.cityEvents.length,
      interactDropCount: data.city.interactDrops.length,
      productCount: data.city.products.length,
    },
    patrol: data.patrol,
    treasureKinds: data.treasureKinds,
  };
  return Wp12ContentOverviewResponseSchema.parse(payload);
}

/* -------------------------------------------------------------------------- */
/* 珍宝图鉴 / 拼图                                                             */
/* -------------------------------------------------------------------------- */

function asPuzzleParams(data: Wp12ContentFile): { id: number; cost: number; goldCost: number } {
  return data.treasureCodex.params ?? { id: 1, cost: 0, goldCost: 0 };
}

async function buildCodexState(exec: DbExecutor, data: Wp12ContentFile, playerId: string): Promise<Wp12CodexStateResponse> {
  const params = asPuzzleParams(data);
  const templates = data.treasureCodex.templates;
  const treasures = data.treasureCodex.treasures;
  const pieceRows = await exec.select().from(p9Wp12CodexPieces).where(eq(p9Wp12CodexPieces.playerId, playerId));
  const claimRows = await exec.select().from(p9Wp12CodexClaims).where(eq(p9Wp12CodexClaims.playerId, playerId));
  const owned: Record<string, number> = {};
  for (const row of pieceRows) owned[String(row.templateId)] = row.pieces;
  const progress = resolveCodexProgress(templates, owned);
  const claimedIds = claimRows.map((row) => row.rewardId);
  const tiers = resolveCodexRewardTiers(treasures, progress.completedCount, claimedIds);
  const tierByReward = new Map(tiers.map((tier) => [tier.id, tier]));
  const claimedSet = new Set(claimedIds);
  const templateViews: Wp12CodexTemplateView[] = templates.map((tpl) => {
    const view: Wp12CodexTemplateView = {
      id: tpl.id,
      size: tpl.size,
      quality: tpl.quality,
      saleRate: tpl.saleRate,
      pieces: progress.pieces[String(tpl.id)] ?? 0,
      unlocked: progress.unlockedIds.includes(tpl.id),
    };
    if (tpl.param0 !== undefined) view.param0 = tpl.param0;
    if (tpl.param1 !== undefined) view.param1 = tpl.param1;
    if (tpl.treasureType !== undefined) view.treasureType = tpl.treasureType;
    if (tpl.requireDays !== undefined) view.requireDays = tpl.requireDays;
    if (tpl.displayName !== undefined) view.displayName = tpl.displayName;
    if (tpl.iconKind !== undefined) view.iconKind = tpl.iconKind;
    if (tpl.iconKey !== undefined) view.iconKey = tpl.iconKey;
    return view;
  });
  const treasureViews: Wp12CodexTreasureView[] = treasures.map((treasure) => {
    const tier = tierByReward.get(treasure.id);
    return {
      id: treasure.id,
      treasureType: treasure.treasureType,
      treasureName: findTreasureKind(data.treasureKinds, treasure.treasureType)?.name ?? `treasure_${treasure.treasureType}`,
      param1: treasure.param1,
      requiredCompleted: tier?.requiredCompleted ?? treasure.id,
      unlocked: tier?.unlocked ?? false,
      claimed: claimedSet.has(treasure.id),
    };
  });
  const wallet = await readWallet(exec, playerId);
  return Wp12CodexStateResponseSchema.parse({
    params,
    templates: templateViews,
    treasures: treasureViews,
    completedCount: progress.completedCount,
    claimedRewardIds: [...claimedIds].sort((a, b) => a - b),
    wallet,
  });
}

export async function getWp12CodexState(ctx: AppContext, playerId: string): Promise<Wp12CodexStateResponse> {
  const data = await loadWp12Content(ctx.tables.dir);
  return buildCodexState(ctx.db.db, data, playerId);
}

export async function drawWp12Codex(
  ctx: AppContext,
  playerId: string,
  input: Wp12CodexDrawRequest,
): Promise<Wp12CodexDrawResponse> {
  const data = await loadWp12Content(ctx.tables.dir);
  const params = asPuzzleParams(data);
  const cost = calcPuzzleDrawCost(params, input.currency);
  const now = ctx.now();

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    if (input.currency === 'COPPER' && player.copper < cost) {
      throw appError('INSUFFICIENT_RESOURCES', '铜钱不足，无法抽取拼图', { required: cost, current: player.copper });
    }
    if (input.currency === 'GOLD' && player.gold < cost) {
      throw appError('INSUFFICIENT_RESOURCES', '金币不足，无法抽取拼图', { required: cost, current: player.gold });
    }

    const pieceRows = await tx.select().from(p9Wp12CodexPieces).where(eq(p9Wp12CodexPieces.playerId, playerId));
    const owned: Record<string, number> = {};
    for (const row of pieceRows) owned[String(row.templateId)] = row.pieces;
    const roll = seedToRoll(ctx.nextSeed());
    const outcome = evaluateCodexDraw(data.treasureCodex.templates, owned, input.templateId, roll);
    if (!outcome) throw appError('NOT_FOUND', '拼图模板不存在', { templateId: input.templateId ?? null });

    // 先扣费（同事务内失败自动回滚）
    if (cost > 0) {
      await repos.players.update(
        playerId,
        input.currency === 'COPPER'
          ? { copper: player.copper - cost, updatedAt: now }
          : { gold: player.gold - cost, updatedAt: now },
      );
      if (input.currency === 'GOLD') {
        await repos.p97Consume.recordGold(playerId, {
          amount: cost,
          productKind: 'wp12_codex_draw',
          productRefId: `template:${outcome.template.id}`,
          idempotencyKey: `p97-consume:wp12:codex-draw:${randomUUID()}`,
          now,
        });
      }
    }

    const existing = pieceRows.find((row) => row.templateId === outcome.template.id);
    if (!outcome.duplicate) {
      if (existing) {
        await tx
          .update(p9Wp12CodexPieces)
          .set({ pieces: outcome.pieces, unlocked: outcome.unlockedNow || existing.unlocked, updatedAt: now })
          .where(and(eq(p9Wp12CodexPieces.playerId, playerId), eq(p9Wp12CodexPieces.templateId, outcome.template.id)));
      } else {
        await tx.insert(p9Wp12CodexPieces).values({
          playerId,
          templateId: outcome.template.id,
          pieces: outcome.pieces,
          unlocked: outcome.unlockedNow,
          updatedAt: now,
        });
      }
    }

    const after = await buildCodexState(tx, data, playerId);
    const templateView = after.templates.find((item) => item.id === outcome.template.id);
    if (!templateView) throw appError('INTERNAL_ERROR', '拼图状态刷新失败');
    return Wp12CodexDrawResponseSchema.parse({
      currency: input.currency,
      cost,
      template: templateView,
      duplicate: outcome.duplicate,
      unlockedNow: outcome.unlockedNow,
      completedCount: after.completedCount,
      wallet: after.wallet,
    });
  });
}

export async function claimWp12CodexReward(
  ctx: AppContext,
  playerId: string,
  input: { rewardId: number },
): Promise<Wp12CodexClaimResponse> {
  const data = await loadWp12Content(ctx.tables.dir);
  const treasure = data.treasureCodex.treasures.find((item) => item.id === input.rewardId);
  if (!treasure) throw appError('NOT_FOUND', '图鉴珍宝奖励不存在', { rewardId: input.rewardId });
  const now = ctx.now();

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();

    const pieceRows = await tx.select().from(p9Wp12CodexPieces).where(eq(p9Wp12CodexPieces.playerId, playerId));
    const completedCount = pieceRows.filter((row) => row.unlocked).length;
    const claimRows = await tx.select().from(p9Wp12CodexClaims).where(eq(p9Wp12CodexClaims.playerId, playerId));
    const claimedIds = claimRows.map((row) => row.rewardId);
    const tier = resolveCodexRewardTiers(data.treasureCodex.treasures, completedCount, claimedIds).find(
      (item) => item.id === input.rewardId,
    );
    if (!tier || !tier.unlocked) {
      throw appError('PREREQUISITE_NOT_MET', `需先完成 ${treasure.id} 个拼图方可领取该图鉴奖励`, {
        rewardId: treasure.id,
        requiredCompleted: treasure.id,
        completedCount,
      });
    }
    if (tier.claimed) {
      throw appError('EVENT_ALREADY_CLAIMED', '该图鉴奖励已领取', { rewardId: treasure.id });
    }

    const bundle = mergeRewardBundles([
      grantOriginalTreasure(data.treasureKinds, treasure.treasureType, treasure.param1),
    ]);
    if (bundle.rewards.length > 0) {
      await applyRewards(repos, ctx.tables, playerId, bundle.rewards, now);
    }
    await tx.insert(p9Wp12CodexClaims).values({
      playerId,
      rewardId: treasure.id,
      rewardsJson: JSON.stringify(bundle),
      claimedAt: now,
    });
    const wallet = await readWallet(tx, playerId);
    return Wp12CodexClaimResponseSchema.parse({
      rewardId: treasure.id,
      completedCount,
      claimedAt: now,
      rewards: bundle.rewards,
      unmapped: bundle.unmapped,
      wallet,
    });
  });
}

/* -------------------------------------------------------------------------- */
/* 引导（解锁预告 / 变强指引 / 名言 / 战斗内引导）                             */
/* -------------------------------------------------------------------------- */

function toGuideView(help: Wp12ContentFile['guides']['newbieHelps'][number]): Wp12GrowthGuideView {
  const mapped = buildGrowthGuideViews([help])[0];
  if (!mapped) throw appError('INTERNAL_ERROR', '变强指引映射失败');
  return {
    id: mapped.id,
    name: mapped.name,
    descSimple: mapped.descSimple,
    descDetail: mapped.descDetail,
    sort: mapped.sort,
    category: mapped.category ?? null,
    ui: mapped.ui ?? null,
    targetModal: mapped.targetModal,
    targetLabel: mapped.targetLabel,
  };
}

export async function getWp12Guides(ctx: AppContext, playerId: string): Promise<Wp12GuidesResponse> {
  const data = await loadWp12Content(ctx.tables.dir);
  const exec = ctx.db.db;
  const repos = createRepositories(exec);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const seenRows = await exec.select().from(p9Wp12TipSeen).where(eq(p9Wp12TipSeen.playerId, playerId));
  const seenTipIds = seenRows.map((row) => row.tipId).sort((a, b) => a - b);
  const { tips, nextTip } = resolveUnlockTips(data.guides.systemTips, data.guides.tipIcons, player.level, seenTipIds);
  const helps = data.guides.newbieHelps.map((help) => toGuideView(help));
  const recommended = recommendGrowthGuides(data.guides.newbieHelps, { weakest: 'EQUIPMENT' }).map((help) =>
    toGuideView(help),
  );
  const payload: Wp12GuidesResponse = {
    playerLevel: Math.max(1, player.level),
    tips,
    nextTip,
    tipIcons: data.guides.tipIcons,
    newbieHelps: helps,
    recommendedHelps: recommended,
    quotes: data.guides.quotes,
    newhints: data.guides.newhints.map((hint) => ({ id: hint.id, key: hint.key, label: formatNewHintLabel(hint.key) })),
    battleGuides: buildBattleGuides(data.storyTriggers.sectionBindings, player.name),
    seenTipIds,
  };
  return Wp12GuidesResponseSchema.parse(payload);
}

export async function markWp12TipSeen(
  ctx: AppContext,
  playerId: string,
  input: { tipId: number },
): Promise<Wp12TipSeenResponse> {
  const data = await loadWp12Content(ctx.tables.dir);
  if (!data.guides.systemTips.some((tip) => tip.id === input.tipId)) {
    throw appError('NOT_FOUND', '解锁预告不存在', { tipId: input.tipId });
  }
  const now = ctx.now();
  await ctx.db.withTransaction(async (tx) => {
    const existing = await tx
      .select()
      .from(p9Wp12TipSeen)
      .where(and(eq(p9Wp12TipSeen.playerId, playerId), eq(p9Wp12TipSeen.tipId, input.tipId)))
      .limit(1);
    if (existing.length === 0) {
      await tx.insert(p9Wp12TipSeen).values({ playerId, tipId: input.tipId, seenAt: now });
    }
  });
  const rows = await ctx.db.db.select().from(p9Wp12TipSeen).where(eq(p9Wp12TipSeen.playerId, playerId));
  return Wp12TipSeenResponseSchema.parse({
    seenTipIds: rows.map((row) => row.tipId).sort((a, b) => a - b),
  });
}

/* -------------------------------------------------------------------------- */
/* 剧情 11 触发器进度                                                          */
/* -------------------------------------------------------------------------- */

async function readStoryState(exec: DbExecutor, data: Wp12ContentFile, playerId: string): Promise<Wp12StoryStateResponse> {
  const progressRows = await exec
    .select()
    .from(p9Wp12StoryProgress)
    .where(eq(p9Wp12StoryProgress.playerId, playerId))
    .orderBy(asc(p9Wp12StoryProgress.lastTriggeredAt), asc(p9Wp12StoryProgress.id));
  const unlockRows = await exec
    .select()
    .from(p9Wp12StoryUnlocks)
    .where(eq(p9Wp12StoryUnlocks.playerId, playerId))
    .orderBy(asc(p9Wp12StoryUnlocks.id));
  const progress: Wp12StoryProgressItem[] = progressRows.map((row) => ({
    triggerType: row.triggerType as Wp12TriggerType,
    triggerKey: row.triggerKey,
    count: row.count,
    lastTriggeredAt: row.lastTriggeredAt,
  }));
  const sections: Wp12StoryUnlockedSection[] = unlockRows.map((row) => ({
    scenarioId: row.scenarioId,
    sectionId: row.sectionId,
    triggerType: row.triggerType,
    triggerKey: row.triggerKey,
  }));
  const scenarioIds = [...new Set(unlockRows.map((row) => row.scenarioId))].sort((a, b) => a - b);
  return Wp12StoryStateResponseSchema.parse({
    triggers: data.storyTriggers.triggers,
    types: data.storyTriggers.types,
    levelScenarios: data.storyTriggers.levelScenarios,
    specialScenarios: data.storyTriggers.specialScenarios,
    bindingCount: data.storyTriggers.sectionBindings.length,
    bindings: data.storyTriggers.sectionBindings,
    progress,
    unlockedScenarioIds: scenarioIds,
    unlockedSections: sections,
  });
}

export async function getWp12StoryState(ctx: AppContext, playerId: string): Promise<Wp12StoryStateResponse> {
  const data = await loadWp12Content(ctx.tables.dir);
  return readStoryState(ctx.db.db, data, playerId);
}

export async function advanceWp12StoryTrigger(
  ctx: AppContext,
  playerId: string,
  input: { triggerType: Wp12TriggerType; triggerKey: string },
): Promise<Wp12StoryAdvanceResponse> {
  const data = await loadWp12Content(ctx.tables.dir);
  const key = input.triggerKey.trim();
  if (!key) throw appError('VALIDATION_ERROR', '触发器 key 不能为空');
  const now = ctx.now();

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();

    const existing = await tx
      .select()
      .from(p9Wp12StoryProgress)
      .where(
        and(
          eq(p9Wp12StoryProgress.playerId, playerId),
          eq(p9Wp12StoryProgress.triggerType, input.triggerType),
          eq(p9Wp12StoryProgress.triggerKey, key),
        ),
      )
      .limit(1);
    const firstTime = existing.length === 0;
    if (firstTime) {
      await tx.insert(p9Wp12StoryProgress).values({
        playerId,
        triggerType: input.triggerType,
        triggerKey: key,
        count: 1,
        lastTriggeredAt: now,
      });
    } else {
      await tx
        .update(p9Wp12StoryProgress)
        .set({ count: (existing[0]?.count ?? 0) + 1, lastTriggeredAt: now })
        .where(eq(p9Wp12StoryProgress.id, existing[0]!.id));
    }

    const unlockRows = await tx.select().from(p9Wp12StoryUnlocks).where(eq(p9Wp12StoryUnlocks.playerId, playerId));
    const unlockKey = (scenarioId: number, sectionId: number): string => `${scenarioId}:${sectionId}`;
    const owned = new Set(unlockRows.map((row) => unlockKey(row.scenarioId, row.sectionId)));
    const match = resolveStoryTriggerAdvance(data.storyTriggers.sectionBindings, input.triggerType, key);

    let inserted = 0;
    for (const scenarioId of match.scenarioIds) {
      for (const binding of data.storyTriggers.sectionBindings) {
        if (binding.scenarioId !== scenarioId) continue;
        const matchedBinding = binding.triggers.some(
          (token) => token.triggerType === input.triggerType && token.triggerKey === key,
        );
        if (!matchedBinding) continue;
        if (owned.has(unlockKey(binding.scenarioId, binding.sectionId))) continue;
        await tx.insert(p9Wp12StoryUnlocks).values({
          playerId,
          scenarioId: binding.scenarioId,
          sectionId: binding.sectionId,
          triggerType: input.triggerType,
          triggerKey: key,
          unlockedAt: now,
        });
        owned.add(unlockKey(binding.scenarioId, binding.sectionId));
        inserted += 1;
      }
    }

    const leveled = resolveLevelStoryUnlocks(data.storyTriggers.levelScenarios, player.level);
    const leveledScenarioIds: number[] = [];
    for (const item of leveled) {
      leveledScenarioIds.push(item.scenarioId);
      const levelKey = unlockKey(item.scenarioId, 0);
      if (owned.has(levelKey)) continue;
      await tx.insert(p9Wp12StoryUnlocks).values({
        playerId,
        scenarioId: item.scenarioId,
        sectionId: 0,
        triggerType: 'levelup',
        triggerKey: String(item.level),
        unlockedAt: now,
      });
      owned.add(levelKey);
      inserted += 1;
    }

    const state = await readStoryState(tx, data, playerId);
    const response: Wp12StoryAdvanceResponse = {
      triggerType: input.triggerType,
      triggerKey: key,
      firstTime,
      matchedSectionIds: match.sectionIds,
      matchedScenarioIds: match.scenarioIds,
      leveledScenarioIds: leveled.length > 0 ? leveled.map((item) => item.scenarioId) : [],
      unlockedScenarioIds: state.unlockedScenarioIds,
      progress: state.progress,
    };
    void inserted;
    return Wp12StoryAdvanceResponseSchema.parse(response);
  });
}

/* -------------------------------------------------------------------------- */
/* 主城建筑 / 区域 / 生产 / 收获                                               */
/* -------------------------------------------------------------------------- */

async function unlockedAreaIdSet(exec: DbExecutor, data: Wp12ContentFile, playerId: string): Promise<Set<number>> {
  const rows = await exec.select().from(p9Wp12CityAreas).where(eq(p9Wp12CityAreas.playerId, playerId));
  const set = defaultAreaIds(data);
  for (const row of rows) set.add(row.areaId);
  return set;
}

async function readPlacedBuildings(exec: DbExecutor, playerId: string): Promise<P9Wp12CityBuildingRow[]> {
  return exec
    .select()
    .from(p9Wp12CityBuildings)
    .where(eq(p9Wp12CityBuildings.playerId, playerId))
    .orderBy(asc(p9Wp12CityBuildings.id));
}

async function findActiveCityEvent(exec: DbExecutor, playerId: string): Promise<P9Wp12CityEventRow | null> {
  const rows = await exec
    .select()
    .from(p9Wp12CityEvents)
    .where(and(eq(p9Wp12CityEvents.playerId, playerId), eq(p9Wp12CityEvents.status, 'ACTIVE')))
    .orderBy(desc(p9Wp12CityEvents.id))
    .limit(1);
  return rows[0] ?? null;
}

export async function getWp12CityState(ctx: AppContext, playerId: string) {
  const data = await loadWp12Content(ctx.tables.dir);
  const exec = ctx.db.db;
  const repos = createRepositories(exec);
  const player = await repos.players.findById(playerId);
  if (!player) toWalletOnMissing();
  const unlockedIds = await unlockedAreaIdSet(exec, data, playerId);
  const placedRows = await readPlacedBuildings(exec, playerId);
  const activeRow = await findActiveCityEvent(exec, playerId);
  const allEvents = await exec.select().from(p9Wp12CityEvents).where(eq(p9Wp12CityEvents.playerId, playerId));
  const materials = await readCityMaterials(repos, playerId);
  const typeNames: Record<string, string> = {};
  for (const row of data.city.buildingTypes) {
    if (typeof row.id === 'number') typeNames[String(row.id)] = row.name;
  }
  const payload = {
    playerLevel: Math.max(1, player.level),
    wallet: walletFromRow(player),
    materials,
    areas: toAreaViews(data, unlockedIds),
    buildings: data.city.buildings.map((building) => toCityBuildingView(data, building)),
    placed: placedRows.map((row) => toPlacedView(data, row)),
    activeEvent: activeRow ? toCityEventView(data, activeRow) : null,
    completedEventCount: allEvents.filter((row) => row.status === 'DONE').length,
    harvestCooldownSec: calcHarvestCooldownSec(data.city.harvests),
    buildingTypeNames: typeNames,
  };
  return Wp12CityStateResponseSchema.parse(payload);
}

export async function unlockWp12CityArea(ctx: AppContext, playerId: string, areaId: number) {
  const data = await loadWp12Content(ctx.tables.dir);
  const area = data.city.areas.find((item) => item.id === areaId);
  if (!area) throw appError('NOT_FOUND', '主城区域不存在', { areaId });
  const now = ctx.now();

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    const existing = await tx
      .select()
      .from(p9Wp12CityAreas)
      .where(and(eq(p9Wp12CityAreas.playerId, playerId), eq(p9Wp12CityAreas.areaId, areaId)))
      .limit(1);
    if (existing.length > 0) throw appError('EVENT_ALREADY_CLAIMED', '该区域已解锁', { areaId });
    const requiredLevel = calcAreaOpenLevel(area);
    if (player.level < requiredLevel) {
      throw appError('PREREQUISITE_NOT_MET', `需要主公等级 Lv.${requiredLevel} 才能解锁${area.name}`, {
        requiredLevel,
        currentLevel: player.level,
      });
    }
    const cost = calcAreaUnlockCost(area);
    if (player.gold < cost) {
      throw appError('INSUFFICIENT_RESOURCES', '金币不足，无法解锁该区域', { required: cost, current: player.gold });
    }
    if (cost > 0) {
      await repos.players.update(playerId, { gold: player.gold - cost, updatedAt: now });
      await repos.p97Consume.recordGold(playerId, {
        amount: cost,
        productKind: 'wp12_city_area',
        productRefId: `area:${areaId}`,
        idempotencyKey: `p97-consume:wp12:area:${areaId}`,
        now,
      });
    }
    await tx.insert(p9Wp12CityAreas).values({ playerId, areaId, unlockedAt: now });
    const unlockedIds = await unlockedAreaIdSet(tx, data, playerId);
    const unlockedArea = toAreaViews(data, unlockedIds).find((item) => item.id === areaId);
    if (!unlockedArea) throw appError('INTERNAL_ERROR', '区域状态刷新失败');
    const wallet = await readWallet(tx, playerId);
    return Wp12AreaUnlockResponseSchema.parse({ area: unlockedArea, goldSpent: cost, wallet });
  });
}

export async function buildWp12CityBuilding(
  ctx: AppContext,
  playerId: string,
  input: { buildingId: number; areaId?: number },
) {
  const data = await loadWp12Content(ctx.tables.dir);
  const building = data.city.buildings.find((item) => item.id === input.buildingId);
  if (!building) throw appError('NOT_FOUND', '建筑不存在', { buildingId: input.buildingId });
  const now = ctx.now();

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    const requiredLevel = Math.max(1, building.openLevel ?? 1);
    if (player.level < requiredLevel) {
      throw appError('PREREQUISITE_NOT_MET', `需要主公等级 Lv.${requiredLevel} 才能建造${building.name}`, {
        requiredLevel,
        currentLevel: player.level,
      });
    }
    const unlockedIds = await unlockedAreaIdSet(tx, data, playerId);
    const areaId = input.areaId ?? building.area ?? [...unlockedIds].sort((a, b) => a - b)[0];
    if (areaId === undefined) throw appError('VALIDATION_ERROR', '未指定可用区域');
    if (!unlockedIds.has(areaId)) {
      throw appError('PREREQUISITE_NOT_MET', '目标区域尚未解锁', { areaId });
    }
    if (building.area !== undefined && input.areaId !== undefined && input.areaId !== building.area) {
      throw appError('VALIDATION_ERROR', `${building.name} 只能建造在所属区域`, { areaId: building.area });
    }
    const placedRows = await readPlacedBuildings(tx, playerId);
    const sameBuilding = placedRows.filter((row) => row.buildingId === building.id);
    if (sameBuilding.length >= calcBuildingLimit(building)) {
      throw appError('CONFLICT', `${building.name} 已达建造上限`, { limit: building.limit });
    }
    if (sameBuilding.some((row) => row.areaId === areaId)) {
      throw appError('CONFLICT', '该区域已建造同名建筑', { buildingId: building.id, areaId });
    }
    const cost = calcBuildingBuildCost(data.city.upgrades, building.id);
    const materialCost = Math.max(0, Math.floor(building.materialConsume ?? 0));
    const materialsBefore = await readCityMaterials(repos, playerId);
    if (player.copper < cost) {
      throw appError('INSUFFICIENT_RESOURCES', '铜钱不足，无法建造', { required: cost, current: player.copper });
    }
    if (materialsBefore.buildingMaterial < materialCost) {
      throw appError('INSUFFICIENT_RESOURCES', '建材不足，无法建造', {
        required: materialCost,
        current: materialsBefore.buildingMaterial,
      });
    }
    if (cost > 0) {
      await repos.players.update(playerId, { copper: player.copper - cost, updatedAt: now });
    }
    if (materialCost > 0) {
      const spent = await repos.wp7.currencies.trySpend(
        playerId,
        BUILDING_MATERIAL_CURRENCY,
        materialCost,
        now,
      );
      if (!spent) {
        const current = await repos.wp7.currencies.get(playerId, BUILDING_MATERIAL_CURRENCY);
        throw appError('INSUFFICIENT_RESOURCES', '建材不足，无法建造', {
          required: materialCost,
          current,
        });
      }
    }
    const [inserted] = await tx
      .insert(p9Wp12CityBuildings)
      .values({
        playerId,
        buildingId: building.id,
        areaId,
        level: 1,
        lastProducedAt: 0,
        lastHarvestAt: 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!inserted) throw appError('INTERNAL_ERROR', '建筑落库失败');
    const buildReturn = data.city.returns.find((item) => item.idBuilding === building.id);
    if (buildReturn) {
      const returnBundles = [];
      const returnMaterial = Number(buildReturn.material);
      if (Number.isFinite(returnMaterial) && returnMaterial > 0) {
        returnBundles.push(grantOriginalTreasure(data.treasureKinds, 65, returnMaterial));
      }
      const returnTreasureType = Number(buildReturn.treasureType);
      const returnParam1 = Number(buildReturn.param1);
      if (
        Number.isFinite(returnTreasureType) &&
        Number.isFinite(returnParam1) &&
        returnParam1 > 0
      ) {
        returnBundles.push(
          grantOriginalTreasure(data.treasureKinds, returnTreasureType, returnParam1),
        );
      }
      const returnBundle = mergeRewardBundles(returnBundles);
      if (returnBundle.rewards.length > 0) {
        await applyRewards(repos, ctx.tables, playerId, returnBundle.rewards, now);
      }
    }
    const wallet = await readWallet(tx, playerId);
    const materials = await readCityMaterials(repos, playerId);
    return Wp12CityBuildResponseSchema.parse({
      placed: toPlacedView(data, inserted),
      copperSpent: cost,
      materialSpent: materialCost,
      wallet,
      materials,
    });
  });
}

async function lockPlacedBuilding(
  tx: DbExecutor,
  playerId: string,
  instanceId: number,
): Promise<P9Wp12CityBuildingRow> {
  const rows = await tx
    .select()
    .from(p9Wp12CityBuildings)
    .where(and(eq(p9Wp12CityBuildings.id, instanceId), eq(p9Wp12CityBuildings.playerId, playerId)))
    .limit(1);
  const row = rows[0];
  if (!row) throw appError('NOT_FOUND', '建筑实例不存在', { instanceId });
  return row;
}

export async function upgradeWp12CityBuilding(ctx: AppContext, playerId: string, instanceId: number) {
  const data = await loadWp12Content(ctx.tables.dir);
  const now = ctx.now();

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    const row = await lockPlacedBuilding(tx, playerId, instanceId);
    const plan = calcBuildingUpgrade(data.city.upgrades, row.buildingId, row.level);
    if (!plan) throw appError('BUILDING_MAX_LEVEL', '该建筑已达到最高等级', { instanceId, level: row.level });
    if (player.copper < plan.cost) {
      throw appError('INSUFFICIENT_RESOURCES', '铜钱不足，无法升级建筑', { required: plan.cost, current: player.copper });
    }
    if (plan.cost > 0) {
      await repos.players.update(playerId, { copper: player.copper - plan.cost, updatedAt: now });
    }
    await tx
      .update(p9Wp12CityBuildings)
      .set({ level: plan.nextLevel, updatedAt: now })
      .where(eq(p9Wp12CityBuildings.id, instanceId));
    const refreshed = await lockPlacedBuilding(tx, playerId, instanceId);
    const wallet = await readWallet(tx, playerId);
    return Wp12CityUpgradeResponseSchema.parse({
      placed: toPlacedView(data, refreshed),
      copperSpent: plan.cost,
      wallet,
    });
  });
}

export async function produceWp12CityBuilding(
  ctx: AppContext,
  playerId: string,
  instanceId: number,
  input: { productId?: number },
) {
  const data = await loadWp12Content(ctx.tables.dir);
  const now = ctx.now();

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    const row = await lockPlacedBuilding(tx, playerId, instanceId);
    const product =
      input.productId !== undefined
        ? data.city.products.find((item) => item.id === input.productId && item.idBuilding === row.buildingId)
        : data.city.products.find((item) => item.idBuilding === row.buildingId);
    if (!product) throw appError('NOT_FOUND', '该建筑没有可选的生产配方', { instanceId, productId: input.productId ?? null });
    const outcome = calcProduceOutcome(product);
    if (outcome.rewards.length === 0 && outcome.unmapped.length === 0) {
      throw appError('VALIDATION_ERROR', '该配方没有可结算的产出', { productId: product.id });
    }
    if (row.lastProducedAt > 0 && now - row.lastProducedAt < outcome.durationMs) {
      throw appError('CONFLICT', '生产尚未完成，请稍后再试', {
        readyAt: row.lastProducedAt + outcome.durationMs,
      });
    }
    if (player.spirit < outcome.manaCost) {
      throw appError('INSUFFICIENT_RESOURCES', '灵气不足，无法生产', {
        required: outcome.manaCost,
        current: player.spirit,
      });
    }
    if (outcome.manaCost > 0) {
      await repos.players.update(playerId, { spirit: player.spirit - outcome.manaCost, updatedAt: now });
    }
    const bundle = mergeRewardBundles([{ rewards: outcome.rewards, unmapped: outcome.unmapped }]);
    if (bundle.rewards.length > 0) {
      await applyRewards(repos, ctx.tables, playerId, bundle.rewards, now);
    }
    await tx
      .update(p9Wp12CityBuildings)
      .set({ lastProducedAt: now, updatedAt: now })
      .where(eq(p9Wp12CityBuildings.id, instanceId));
    const refreshed = await lockPlacedBuilding(tx, playerId, instanceId);
    const wallet = await readWallet(tx, playerId);
    return Wp12CityProduceResponseSchema.parse({
      placed: toPlacedView(data, refreshed),
      productId: product.id,
      productName: product.name,
      manaSpent: outcome.manaCost,
      readyAt: now + outcome.durationMs,
      rewards: bundle.rewards,
      unmapped: bundle.unmapped,
      wallet,
    });
  });
}

export async function harvestWp12CityBuilding(ctx: AppContext, playerId: string, instanceId: number) {
  const data = await loadWp12Content(ctx.tables.dir);
  const now = ctx.now();
  const cooldownSec = calcHarvestCooldownSec(data.city.harvests);

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    const row = await lockPlacedBuilding(tx, playerId, instanceId);
    if (row.lastHarvestAt > 0 && now - row.lastHarvestAt < cooldownSec * 1000) {
      throw appError('CONFLICT', '收获冷却中，请稍后再试', { readyAt: row.lastHarvestAt + cooldownSec * 1000 });
    }
    const roll = seedToRoll(ctx.nextSeed());
    const drop = pickHarvestTreasure(data.city.harvestTreasures, row.buildingId, roll);
    const harvestConfig = data.city.harvests.find((item) => item.id === row.buildingId);
    const materialReturn = Math.max(0, Math.floor(harvestConfig?.materialReturn ?? 0));
    if (!drop && materialReturn <= 0) {
      throw appError('NOT_FOUND', '该建筑暂无可收获产出', { instanceId, buildingId: row.buildingId });
    }
    const bundles = [];
    if (drop) {
      bundles.push(grantOriginalTreasure(data.treasureKinds, drop.treasureType, drop.param1));
    }
    if (materialReturn > 0) {
      bundles.push(grantOriginalTreasure(data.treasureKinds, 65, materialReturn));
    }
    const bundle = mergeRewardBundles(bundles);
    if (bundle.rewards.length === 0 && bundle.unmapped.length === 0) {
      throw appError('VALIDATION_ERROR', '收获掉落为空', { dropId: drop?.id ?? 0 });
    }
    if (bundle.rewards.length > 0) {
      await applyRewards(repos, ctx.tables, playerId, bundle.rewards, now);
    }
    await tx
      .update(p9Wp12CityBuildings)
      .set({ lastHarvestAt: now, updatedAt: now })
      .where(eq(p9Wp12CityBuildings.id, instanceId));
    await recordQuestEvent(repos, ctx.tables, playerId, { activityId: 1, now });
    const refreshed = await lockPlacedBuilding(tx, playerId, instanceId);
    const wallet = await readWallet(tx, playerId);
    return Wp12CityHarvestResponseSchema.parse({
      placed: toPlacedView(data, refreshed),
      dropId: drop?.id ?? 0,
      treasureName: drop
        ? (findTreasureKind(data.treasureKinds, drop.treasureType)?.name ?? `treasure_${drop.treasureType}`)
        : (findTreasureKind(data.treasureKinds, 65)?.name ?? BUILDING_MATERIAL_CURRENCY),
      cooldownSec,
      rewards: bundle.rewards,
      unmapped: bundle.unmapped,
      wallet,
    });
  });
}

/* -------------------------------------------------------------------------- */
/* 城市事件                                                                    */
/* -------------------------------------------------------------------------- */

export async function startWp12CityEvent(
  ctx: AppContext,
  playerId: string,
  input: { buildingGroup?: number },
) {
  const data = await loadWp12Content(ctx.tables.dir);
  const now = ctx.now();

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    const existing = await findActiveCityEvent(tx, playerId);
    if (existing) {
      throw appError('CONFLICT', '已有进行中的城市事件', { instanceId: existing.id, eventId: existing.eventId });
    }
    const roll = seedToRoll(ctx.nextSeed());
    const event = pickCityEvent(data.city.cityEvents, roll, { buildingGroup: input.buildingGroup });
    if (!event) throw appError('NOT_FOUND', '没有可用的城市事件', { buildingGroup: input.buildingGroup ?? null });
    const [inserted] = await tx
      .insert(p9Wp12CityEvents)
      .values({
        playerId,
        eventId: event.id,
        stageIndex: 0,
        score: 0,
        choicesJson: '[]',
        status: 'ACTIVE',
        startedAt: now,
        updatedAt: now,
      })
      .returning();
    if (!inserted) throw appError('INTERNAL_ERROR', '城市事件落库失败');
    return Wp12CityEventStartResponseSchema.parse({ event: toCityEventView(data, inserted) });
  });
}

export async function chooseWp12CityEvent(ctx: AppContext, playerId: string, input: { branchId: number }) {
  const data = await loadWp12Content(ctx.tables.dir);
  const now = ctx.now();

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    const active = await findActiveCityEvent(tx, playerId);
    if (!active) throw appError('NOT_FOUND', '没有进行中的城市事件');
    const stages = listCityEventStages(data.city.cityEventStages, active.eventId);
    const stageCount = Math.max(1, stages.length);
    const currentStage = Math.min(active.stageIndex, stageCount - 1);
    const stageBranches = listCityEventBranches(data.city.cityEventBranches, active.eventId, currentStage);
    const branch = stageBranches.find((item) => item.id === input.branchId);
    if (!branch) {
      throw appError('VALIDATION_ERROR', '该选项不属于当前事件阶段', {
        eventId: active.eventId,
        stageIndex: currentStage,
        branchId: input.branchId,
      });
    }
    const chosen = [...parseChoiceIds(active.choicesJson), branch.id];
    const score = active.score + branch.score;
    const completed = chosen.length >= stageCount;

    if (!completed) {
      await tx
        .update(p9Wp12CityEvents)
        .set({ stageIndex: chosen.length, score, choicesJson: JSON.stringify(chosen), updatedAt: now })
        .where(eq(p9Wp12CityEvents.id, active.id));
      const updated = await findActiveCityEvent(tx, playerId);
      if (!updated) throw appError('INTERNAL_ERROR', '城市事件状态刷新失败');
      const wallet = await readWallet(tx, playerId);
      return Wp12CityEventChooseResponseSchema.parse({
        event: toCityEventView(data, updated),
        completed: false,
        rewards: [],
        unmapped: [],
        wallet,
      });
    }

    const outcome = resolveCityEventOutcome({
      eventId: active.eventId,
      stages: data.city.cityEventStages,
      branches: data.city.cityEventBranches,
      results: data.city.cityEventResults,
      chosenBranchIds: chosen,
    });
    const result = outcome.result;
    if (!result) throw appError('INTERNAL_ERROR', '城市事件结算失败', { eventId: active.eventId });
    const bundle = mergeRewardBundles([
      buildCityEventRewardBundle(data.city.cityEventRewards, result.id, data.treasureKinds),
    ]);
    if (bundle.rewards.length > 0) {
      await applyRewards(repos, ctx.tables, playerId, bundle.rewards, now);
    }
    await tx
      .update(p9Wp12CityEvents)
      .set({
        stageIndex: stageCount,
        score,
        choicesJson: JSON.stringify(chosen),
        status: 'DONE',
        resultId: result.id,
        rewardsJson: JSON.stringify(bundle),
        updatedAt: now,
        completedAt: now,
      })
      .where(eq(p9Wp12CityEvents.id, active.id));
    await recordQuestEvent(repos, ctx.tables, playerId, { activityId: 15, now });
    const updated = await findActiveCityEvent(tx, playerId);
    const doneRows = updated
      ? []
      : await tx
          .select()
          .from(p9Wp12CityEvents)
          .where(and(eq(p9Wp12CityEvents.id, active.id), eq(p9Wp12CityEvents.playerId, playerId)))
          .limit(1);
    const finalRow = doneRows[0];
    if (!finalRow) throw appError('INTERNAL_ERROR', '城市事件结算回读失败');
    const wallet = await readWallet(tx, playerId);
    return Wp12CityEventChooseResponseSchema.parse({
      event: toCityEventView(data, finalRow),
      completed: true,
      rewards: bundle.rewards,
      unmapped: bundle.unmapped,
      wallet,
    });
  });
}

/* -------------------------------------------------------------------------- */
/* 巡查 & 翻牌                                                                 */
/* -------------------------------------------------------------------------- */

function patrolReplayStageId(sessionId: number): string {
  return `wp12_patrol:${sessionId}`;
}

function buildPatrolEnemyUnits(
  tables: AppContext['tables'],
  playerLevel: number,
  difficulty: number,
  eventId: number,
): ReturnType<typeof buildConfiguredEnemyUnits> {
  const safeDifficulty = Math.max(1, Math.floor(difficulty));
  const enemyLevel = Math.max(1, playerLevel + safeDifficulty * 2);
  const enemyStar = Math.max(1, Math.min(5, 1 + Math.floor((safeDifficulty - 1) / 3)));
  const entries = tables.gameConfig.maze.guardPool.map((entry) => ({
    templateId: entry.templateId,
    level: Math.max(entry.level, enemyLevel),
    star: Math.max(entry.star, enemyStar),
    slot: entry.slot,
  }));
  if (entries.length === 0) throw appError('INTERNAL_ERROR', '巡查战斗未配置敌军');
  return buildConfiguredEnemyUnits(tables, entries, `wp12_patrol_${eventId}_${safeDifficulty}`);
}

function sessionView(
  data: Wp12ContentFile,
  row: P9Wp12PatrolSessionRow,
  replay?: Pick<BattleReplayRow, 'id' | 'won'> | null,
): Wp12PatrolSessionView {
  const event = data.patrol.events.find((item) => item.id === row.eventId);
  if (!event) throw appError('INTERNAL_ERROR', `巡查事件配置缺失: ${row.eventId}`);
  const selectedDifficulty =
    row.choice === 1 ? event.fightDifficulty1 : row.choice === 2 ? event.fightDifficulty2 : null;
  const resolvedBattle = row.status === 'DONE' && (selectedDifficulty ?? 0) > 0;
  const inferredWon = resolvedBattle ? (row.rewardAmount ?? 0) > 0 : null;
  return {
    id: row.id,
    eventId: row.eventId,
    eventName: event.name,
    desc: event.desc,
    choices: [
      {
        choice: 1,
        text: event.choice1,
        awardKind: event.awardKind1,
        formula: event.awardFormula1,
        fightDifficulty: event.fightDifficulty1 ?? null,
      },
      {
        choice: 2,
        text: event.choice2,
        awardKind: event.awardKind2,
        formula: event.awardFormula2,
        fightDifficulty: event.fightDifficulty2 ?? null,
      },
    ],
    status: row.status === 'DONE' ? 'DONE' : 'ACTIVE',
    choice: row.choice === 1 || row.choice === 2 ? row.choice : null,
    rewardAmount: row.rewardAmount ?? null,
    rewardKind: row.rewardKind ?? null,
    won: row.status === 'DONE' ? (replay?.won ?? inferredWon) : null,
    battleReplayId: replay?.id ?? null,
    startedAt: row.startedAt,
    resolvedAt: row.resolvedAt ?? null,
  };
}

function flipStateView(row: P9Wp12FlipStateRow): Wp12FlipStateView {
  const remaining = Math.max(0, row.freeSlots + row.boughtSlots - row.usedSlots);
  return {
    dateKey: row.dateKey,
    freeSlots: row.freeSlots,
    boughtSlots: row.boughtSlots,
    usedSlots: row.usedSlots,
    remainingSlots: remaining,
    refreshes: row.refreshes,
    drawsByKind: { mana: row.drawsMana, money: row.drawsMoney, enchant: row.drawsEnchant },
    drawedSinceSpecial: { mana: row.sinceMana, money: row.sinceMoney, enchant: row.sinceEnchant },
    nextBuyCost: calcFlipBuyCost(row.boughtSlots),
    buyLimit: WP12_FLIP_DAILY_BUY_LIMIT,
    dailyFreeSlots: WP12_FLIP_DAILY_FREE_SLOTS,
  };
}

async function getOrCreateFlipRow(
  tx: DbExecutor,
  playerId: string,
  dateKey: string,
  now: number,
): Promise<P9Wp12FlipStateRow> {
  const existing = await tx
    .select()
    .from(p9Wp12FlipState)
    .where(and(eq(p9Wp12FlipState.playerId, playerId), eq(p9Wp12FlipState.dateKey, dateKey)))
    .limit(1);
  if (existing[0]) return existing[0];
  await tx
    .insert(p9Wp12FlipState)
    .values({
      playerId,
      dateKey,
      freeSlots: WP12_FLIP_DAILY_FREE_SLOTS,
      boughtSlots: 0,
      usedSlots: 0,
      refreshes: 0,
      drawsMana: 0,
      drawsMoney: 0,
      drawsEnchant: 0,
      sinceMana: 0,
      sinceMoney: 0,
      sinceEnchant: 0,
      updatedAt: now,
    })
    .onConflictDoNothing();
  const created = await tx
    .select()
    .from(p9Wp12FlipState)
    .where(and(eq(p9Wp12FlipState.playerId, playerId), eq(p9Wp12FlipState.dateKey, dateKey)))
    .limit(1);
  const row = created[0];
  if (!row) throw appError('INTERNAL_ERROR', '翻牌状态初始化失败');
  return row;
}

export async function getWp12PatrolState(ctx: AppContext, playerId: string): Promise<Wp12PatrolStateResponse> {
  const data = await loadWp12Content(ctx.tables.dir);
  const exec = ctx.db.db;
  const repos = createRepositories(exec);
  const player = await repos.players.findById(playerId);
  if (!player) toWalletOnMissing();
  const now = ctx.now();
  const dateKey = utcDateString(now);
  const sessions = await exec
    .select()
    .from(p9Wp12PatrolSessions)
    .where(eq(p9Wp12PatrolSessions.playerId, playerId))
    .orderBy(desc(p9Wp12PatrolSessions.id))
    .limit(8);
  const replayRows =
    sessions.length > 0
      ? await exec
          .select({
            id: battleReplays.id,
            stageId: battleReplays.stageId,
            won: battleReplays.won,
          })
          .from(battleReplays)
          .where(
            and(
              eq(battleReplays.playerId, playerId),
              inArray(
                battleReplays.stageId,
                sessions.map((row) => patrolReplayStageId(row.id)),
              ),
            ),
          )
      : [];
  const replayByStageId = new Map(replayRows.map((replay) => [replay.stageId, replay]));
  const active = sessions.find((row) => row.status === 'ACTIVE') ?? null;
  const flipRows = await exec
    .select()
    .from(p9Wp12FlipState)
    .where(and(eq(p9Wp12FlipState.playerId, playerId), eq(p9Wp12FlipState.dateKey, dateKey)))
    .limit(1);
  const flipRow: P9Wp12FlipStateRow =
    flipRows[0] ?? {
      playerId,
      dateKey,
      freeSlots: WP12_FLIP_DAILY_FREE_SLOTS,
      boughtSlots: 0,
      usedSlots: 0,
      refreshes: 0,
      drawsMana: 0,
      drawsMoney: 0,
      drawsEnchant: 0,
      sinceMana: 0,
      sinceMoney: 0,
      sinceEnchant: 0,
      updatedAt: now,
    };
  const payload: Record<string, unknown> = {
    events: data.patrol.events,
    areaBonuses: data.patrol.areaBonuses,
    areaBonusValues: data.patrol.areaBonuses.map((bonus) => ({
      id: bonus.id,
      idTreasureType: bonus.idTreasureType,
      value: calcAreaPatrolBonus(bonus, player.level),
    })),
    specialCards: data.patrol.specialCards,
    activeSession: active
      ? sessionView(data, active, replayByStageId.get(patrolReplayStageId(active.id)))
      : null,
    recentSessions: sessions.map((row) =>
      sessionView(data, row, replayByStageId.get(patrolReplayStageId(row.id))),
    ),
    flip: flipStateView(flipRow),
    wallet: walletFromRow(player),
  };
  const wave6cConfig = await loadWave6cPatrolConfig(ctx.tables.dir);
  if (wave6cConfig) {
    payload.patrolSlots = await buildWp12PatrolSlotsView(exec, repos, playerId, wave6cConfig, now);
    payload.training = await buildWp12TrainingState(repos, playerId, wave6cConfig, now);
  }
  return Wp12PatrolStateResponseSchema.parse(payload);
}

export async function startWp12Patrol(ctx: AppContext, playerId: string): Promise<Wp12PatrolStartResponse> {
  const data = await loadWp12Content(ctx.tables.dir);
  const wave6cConfig = await loadWave6cPatrolConfig(ctx.tables.dir);
  const now = ctx.now();

  const session = await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    const existing = await tx
      .select()
      .from(p9Wp12PatrolSessions)
      .where(and(eq(p9Wp12PatrolSessions.playerId, playerId), eq(p9Wp12PatrolSessions.status, 'ACTIVE')))
      .limit(1);
    if (existing[0]) {
      throw appError('CONFLICT', '已有进行中的城市巡查', { sessionId: existing[0].id });
    }
    if (wave6cConfig && wave6cConfig.patrol.enforceDailyLimit) {
      const rawPurchased = await repos.wp7.currencies.get(playerId, WAVE6C_PATROL_SLOT_KEY);
      const purchased = normalizePurchasedSlot(wave6cConfig, rawPurchased);
      // ref: audit P1-4 + T6C-1「未购时保持现有默认槽位行为，兼容旧存档」：
      // 未购买任何槽位（purchased=0）沿用基线行为（无新增每日次数上限，当天可顺序多次派发）；
      // 仅已购槽位玩家以「已购档位槽位数」作为每日派发上限。
      if (purchased > 0) {
        const tiers = sortedPatrolTiers(wave6cConfig);
        const limit = purchased;
        const usedToday = await countPatrolDispatchesToday(tx, playerId, now);
        if (usedToday >= limit) {
          const nextTier = tiers.find((tier) => tier.slot > purchased) ?? null;
          throw appError(
            'CONFLICT',
            `今日巡查派发次数已达上限（${limit} 次），购买巡查槽位可提升派发上限`,
            { usedToday, limit, nextSlot: nextTier?.slot ?? null, nextCost: nextTier?.cost ?? null },
          );
        }
      }
    }
    const roll = seedToRoll(ctx.nextSeed());
    const event = pickPatrolEvent(data.patrol.events.filter(isPatrolEventSupported), roll);
    if (!event) throw appError('NOT_FOUND', '没有可用的巡查事件');
    const [inserted] = await tx
      .insert(p9Wp12PatrolSessions)
      .values({ playerId, eventId: event.id, status: 'ACTIVE', startedAt: now })
      .returning();
    if (!inserted) throw appError('INTERNAL_ERROR', '巡查会话落库失败');
    return inserted;
  });
  return Wp12PatrolStartResponseSchema.parse({ session: sessionView(data, session) });
}

export async function chooseWp12Patrol(
  ctx: AppContext,
  playerId: string,
  input: { sessionId: number; choice: 1 | 2 },
): Promise<Wp12PatrolChooseResponse> {
  const data = await loadWp12Content(ctx.tables.dir);
  const now = ctx.now();

  const outcome = await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    const rows = await tx
      .select()
      .from(p9Wp12PatrolSessions)
      .where(and(eq(p9Wp12PatrolSessions.id, input.sessionId), eq(p9Wp12PatrolSessions.playerId, playerId)))
      .limit(1);
    const row = rows[0];
    if (!row) throw appError('NOT_FOUND', '巡查会话不存在', { sessionId: input.sessionId });
    if (row.status !== 'ACTIVE') {
      throw appError('EVENT_ALREADY_CLAIMED', '该巡查已结算，不能重复领取', { sessionId: row.id });
    }
    const event = data.patrol.events.find((item) => item.id === row.eventId);
    if (!event) throw appError('INTERNAL_ERROR', `巡查事件配置缺失: ${row.eventId}`);
    let reward;
    try {
      reward = calcPatrolReward(event, input.choice, player.level);
    } catch (error) {
      if (error instanceof RangeError) {
        throw appError('CONFLICT', error.message, {
          eventId: event.id,
          choice: input.choice,
          awardKind: input.choice === 1 ? event.awardKind1 : event.awardKind2,
        });
      }
      throw error;
    }
    const bundle = mergeRewardBundles([reward.bundle]);
    const fightDifficulty =
      (input.choice === 1 ? event.fightDifficulty1 : event.fightDifficulty2) ?? 0;
    let won: boolean | null = null;
    let battleReport: BattleReport | null = null;
    let replayId: string | null = null;
    if (fightDifficulty > 0) {
      await settlePlayerState(repos, ctx.tables, playerId, now);
      const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
      const battleContext = await loadPlayerBattleContext(repos, ctx.tables, playerId, techSpirit);
      if (battleContext.units.length === 0) {
        throw appError('FORMATION_INVALID', '请先布阵再处理巡查战斗');
      }
      const enemyUnits = buildPatrolEnemyUnits(ctx.tables, player.level, fightDifficulty, event.id);
      const seed = ctx.nextSeed();
      battleReport = simulateBattle({
        mode: 'PVE',
        seed,
        formationId: battleContext.formationTemplateId,
        units: [...battleContext.units, ...enemyUnits],
        ...(battleContext.spiritBeast
          ? { spiritBeasts: { PLAYER: battleContext.spiritBeast } }
          : {}),
      });
      won = battleReport.summary.winnerSide === 'PLAYER';
      replayId = randomUUID();
      await repos.replays.create({
        id: replayId,
        playerId,
        opponentId: `wp12_patrol_event_${event.id}`,
        mode: 'PVE',
        stageId: patrolReplayStageId(row.id),
        seed,
        won,
        reportJson: JSON.stringify(battleReport),
        rewardsJson: JSON.stringify(won ? bundle.rewards : []),
        createdAt: now,
      });
    }
    const rewardGranted = battleReport === null || won === true;
    const rewards = rewardGranted ? bundle.rewards : [];
    const unmapped = rewardGranted ? bundle.unmapped : [];
    const rewardAmount = rewardGranted ? reward.amount : 0;
    if (rewards.length > 0) {
      await applyRewards(repos, ctx.tables, playerId, rewards, now);
    }
    await tx
      .update(p9Wp12PatrolSessions)
      .set({
        status: 'DONE',
        choice: input.choice,
        rewardKind: reward.awardKind,
        rewardAmount,
        resolvedAt: now,
      })
      .where(and(eq(p9Wp12PatrolSessions.id, row.id), eq(p9Wp12PatrolSessions.status, 'ACTIVE')));
    if (rewardGranted) {
      await recordQuestEvent(repos, ctx.tables, playerId, { conditionTypes: [33, 48], now });
    }
    const refreshed = await tx
      .select()
      .from(p9Wp12PatrolSessions)
      .where(eq(p9Wp12PatrolSessions.id, row.id))
      .limit(1);
    const wallet = await readWallet(tx, playerId);
    return {
      session: sessionView(
        data,
        refreshed[0] ?? row,
        replayId !== null && won !== null ? { id: replayId, won } : null,
      ),
      rewardKind: reward.awardKind,
      rewardAmount,
      won,
      battleReport,
      replayId,
      rewards,
      unmapped,
      wallet,
    };
  });
  return Wp12PatrolChooseResponseSchema.parse(outcome);
}

export async function drawWp12Flip(
  ctx: AppContext,
  playerId: string,
  input: Wp12FlipDrawRequest,
): Promise<Wp12FlipDrawResponse> {
  const data = await loadWp12Content(ctx.tables.dir);
  const now = ctx.now();
  const dateKey = utcDateString(now);

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    const row = await getOrCreateFlipRow(tx, playerId, dateKey, now);
    const remaining = row.freeSlots + row.boughtSlots - row.usedSlots;
    if (remaining <= 0) {
      throw appError('CONFLICT', '今日翻牌次数已用完，可购买次数或明日再来', {
        freeSlots: row.freeSlots,
        boughtSlots: row.boughtSlots,
        usedSlots: row.usedSlots,
      });
    }
    const sinceMap: Record<Wp12FlipKind, number> = {
      mana: row.sinceMana,
      money: row.sinceMoney,
      enchant: row.sinceEnchant,
    };
    const roll = seedToRoll(ctx.nextSeed());
    const outcome = resolveSpecialCardDraw(
      data.patrol.specialCards,
      input.kind,
      sinceMap[input.kind],
      roll,
      player.level,
    );
    if (!outcome) throw appError('INTERNAL_ERROR', '翻牌配置缺失');
    const bundle = mergeRewardBundles([outcome.bundle]);
    if (bundle.rewards.length > 0) {
      await applyRewards(repos, ctx.tables, playerId, bundle.rewards, now);
    }
    const nextSince = outcome.special ? 0 : sinceMap[input.kind] + 1;
    const patch = {
      usedSlots: row.usedSlots + 1,
      updatedAt: now,
      ...(input.kind === 'mana'
        ? { drawsMana: row.drawsMana + 1, sinceMana: nextSince }
        : input.kind === 'money'
          ? { drawsMoney: row.drawsMoney + 1, sinceMoney: nextSince }
          : { drawsEnchant: row.drawsEnchant + 1, sinceEnchant: nextSince }),
    };
    await tx
      .update(p9Wp12FlipState)
      .set(patch)
      .where(and(eq(p9Wp12FlipState.playerId, playerId), eq(p9Wp12FlipState.dateKey, dateKey)));
    const updated = await getOrCreateFlipRow(tx, playerId, dateKey, now);
    const wallet = await readWallet(tx, playerId);
    return Wp12FlipDrawResponseSchema.parse({
      state: flipStateView(updated),
      card: {
        id: outcome.card.id,
        name: outcome.card.name,
        awardKind: outcome.card.awardKind,
        awardValue: outcome.card.awardValue,
        value: outcome.value,
      },
      tier: outcome.tier,
      special: outcome.special,
      rewards: bundle.rewards,
      unmapped: bundle.unmapped,
      wallet,
    });
  });
}

export async function buyWp12FlipSlot(ctx: AppContext, playerId: string): Promise<Wp12FlipBuyResponse> {
  const now = ctx.now();
  const dateKey = utcDateString(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    const row = await getOrCreateFlipRow(tx, playerId, dateKey, now);
    if (row.boughtSlots >= WP12_FLIP_DAILY_BUY_LIMIT) {
      throw appError('CONFLICT', '今日翻牌购买次数已达上限', { buyLimit: WP12_FLIP_DAILY_BUY_LIMIT });
    }
    const cost = calcFlipBuyCost(row.boughtSlots);
    if (player.copper < cost) {
      throw appError('INSUFFICIENT_RESOURCES', '铜钱不足，无法购买翻牌次数', { required: cost, current: player.copper });
    }
    await repos.players.update(playerId, { copper: player.copper - cost, updatedAt: now });
    await tx
      .update(p9Wp12FlipState)
      .set({ boughtSlots: row.boughtSlots + 1, updatedAt: now })
      .where(and(eq(p9Wp12FlipState.playerId, playerId), eq(p9Wp12FlipState.dateKey, dateKey)));
    const updated = await getOrCreateFlipRow(tx, playerId, dateKey, now);
    const wallet = await readWallet(tx, playerId);
    return Wp12FlipBuyResponseSchema.parse({ state: flipStateView(updated), copperSpent: cost, wallet });
  });
}

export async function refreshWp12FlipState(ctx: AppContext, playerId: string): Promise<Wp12FlipRefreshResponse> {
  const now = ctx.now();
  const dateKey = utcDateString(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    await getOrCreateFlipRow(tx, playerId, dateKey, now);
    const row = await getOrCreateFlipRow(tx, playerId, dateKey, now);
    if (row.refreshes >= 1) throw appError('CONFLICT', '今日已刷新过翻牌', { refreshes: row.refreshes });
    await tx
      .update(p9Wp12FlipState)
      .set({ usedSlots: 0, refreshes: row.refreshes + 1, updatedAt: now })
      .where(and(eq(p9Wp12FlipState.playerId, playerId), eq(p9Wp12FlipState.dateKey, dateKey)));
    const updated = await getOrCreateFlipRow(tx, playerId, dateKey, now);
    const wallet = await readWallet(tx, playerId);
    return Wp12FlipRefreshResponseSchema.parse({ state: flipStateView(updated), wallet });
  });
}

/* -------------------------------------------------------------------------- */
/* 好友主城交互                                                                */
/* -------------------------------------------------------------------------- */

export async function getWp12FriendCapital(ctx: AppContext, hostId: string): Promise<Wp12FriendCapitalResponse> {
  const data = await loadWp12Content(ctx.tables.dir);
  const exec = ctx.db.db;
  const host = await createRepositories(exec).players.findById(hostId);
  if (!host) throw appError('NOT_FOUND', '目标主公不存在', { playerId: hostId });
  const placedRows = await readPlacedBuildings(exec, hostId);
  const payload: Wp12FriendCapitalResponse = {
    playerId: hostId,
    name: host.name,
    level: Math.max(1, host.level),
    placed: placedRows.map((row) => ({
      buildingId: row.buildingId,
      name: data.city.buildings.find((item) => item.id === row.buildingId)?.name ?? `building_${row.buildingId}`,
      level: row.level,
      areaId: row.areaId,
    })),
  };
  return Wp12FriendCapitalResponseSchema.parse(payload);
}

export async function interactWithWp12FriendBuilding(
  ctx: AppContext,
  visitorId: string,
  hostId: string,
  buildingId: number,
): Promise<Wp12FriendInteractResponse> {
  if (visitorId === hostId) {
    throw appError('VALIDATION_ERROR', '不能在自己的主城进行好友主城交互');
  }
  const data = await loadWp12Content(ctx.tables.dir);
  if (!data.city.buildings.some((item) => item.id === buildingId)) {
    throw appError('NOT_FOUND', '建筑不存在', { buildingId });
  }
  if (!data.city.interactDrops.some((item) => item.idBuilding === buildingId)) {
    throw appError('NOT_FOUND', '该建筑不支持好友交互', { buildingId });
  }
  const now = ctx.now();
  const dateKey = utcDateString(now);

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const visitor = await repos.players.findByIdForUpdate(visitorId);
    if (!visitor) toWalletOnMissing();
    const host = await repos.players.findById(hostId);
    if (!host) throw appError('NOT_FOUND', '目标主公不存在', { playerId: hostId });
    const hostPlaced = await tx
      .select()
      .from(p9Wp12CityBuildings)
      .where(and(eq(p9Wp12CityBuildings.playerId, hostId), eq(p9Wp12CityBuildings.buildingId, buildingId)))
      .limit(1);
    if (hostPlaced.length === 0) {
      throw appError('NOT_FOUND', '好友主城尚未建造该建筑', { buildingId, hostId });
    }

    const existing = await tx
      .select()
      .from(p9Wp12FriendInteractions)
      .where(
        and(
          eq(p9Wp12FriendInteractions.visitorId, visitorId),
          eq(p9Wp12FriendInteractions.hostId, hostId),
          eq(p9Wp12FriendInteractions.buildingId, buildingId),
          eq(p9Wp12FriendInteractions.dateKey, dateKey),
        ),
      )
      .limit(1);
    if (existing[0]) {
      throw appError('EVENT_ALREADY_CLAIMED', '今日已与该建筑互动过', { buildingId, hostId, dateKey });
    }
    const roll = seedToRoll(ctx.nextSeed());
    const drop = pickInteractDrop(data.city.interactDrops, buildingId, roll);
    if (!drop) throw appError('NOT_FOUND', '该建筑没有可触发的互动掉落', { buildingId });
    const bundle = mergeRewardBundles([calcInteractDropBundle(drop, data.treasureKinds)]);
    if (bundle.rewards.length > 0) {
      await applyRewards(repos, ctx.tables, visitorId, bundle.rewards, now);
    }
    await tx.insert(p9Wp12FriendInteractions).values({
      visitorId,
      hostId,
      buildingId,
      dateKey,
      dropId: drop.id,
      rewardsJson: JSON.stringify(bundle),
      createdAt: now,
    });
    await recordQuestEvent(repos, ctx.tables, visitorId, { activityId: 10, now });
    const wallet = await readWallet(tx, visitorId);
    const payload: Wp12FriendInteractResponse = {
      hostPlayerId: hostId,
      buildingId,
      dateKey,
      dropId: drop.id,
      treasureName: findTreasureKind(data.treasureKinds, drop.idTreasureType)?.name ?? `treasure_${drop.idTreasureType}`,
      amount: drop.param1,
      rewards: bundle.rewards,
      unmapped: bundle.unmapped,
      wallet,
    };
    return Wp12FriendInteractResponseSchema.parse(payload);
  });
}

/* -------------------------------------------------------------------------- */
/* Wave 6C T6C-1：巡查槽位购买、练功房特训与特训符兑换（自设字段见配置表）          */
/* -------------------------------------------------------------------------- */

/** 已购巡查槽位档位持久化键（wp7 玩家货币表，值 = 已购最高档位槽位数；未购时不写行）。 */
export const WAVE6C_PATROL_SLOT_KEY = 'wp12_patrol_slots';
/** 每日特训已使用次数计数器键（wp7 每日计数器表，dateKey 为 UTC 日期）。 */
const WAVE6C_TRAINING_COUNTER_KEY = 'wp12_training_used';

const patrolConfigCache = new Map<string, Promise<Wave6cPatrolConfig | null>>();

/**
 * 加载 Wave 6C 巡查/特训/黑市配置表。
 * - 缺失文件返回 null（调用方 fail-closed 保持既有行为）；
 * - JSON 损坏或不符合 schema 时抛出 INTERNAL_ERROR；
 * - 环境变量 WAVE6C_PATROL_FILE 存在时仅读取该路径（供测试隔离，不回退仓库默认表）。
 */
export function loadWave6cPatrolConfig(tablesDir: string): Promise<Wave6cPatrolConfig | null> {
  const envPath = process.env.WAVE6C_PATROL_FILE?.trim();
  const cacheKey = envPath ? `env:${path.resolve(envPath)}` : `dir:${path.resolve(tablesDir)}`;
  const cached = patrolConfigCache.get(cacheKey);
  if (cached) return cached;
  const promise = (async (): Promise<Wave6cPatrolConfig | null> => {
    const candidates = envPath
      ? [path.resolve(envPath)]
      : [
          path.join(tablesDir, 'wave6c-patrol.json'),
          path.resolve(SERVER_ROOT, '../../data/tables/seed/wave6c-patrol.json'),
        ];
    let filePath: string | null = null;
    for (const candidate of candidates) {
      try {
        await readFile(candidate, 'utf8');
        filePath = candidate;
        break;
      } catch {
        // 尝试下一个候选路径
      }
    }
    if (!filePath) return null;
    const rawText = await readFile(filePath, 'utf8');
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawText) as unknown;
    } catch {
      throw appError('INTERNAL_ERROR', 'Wave 6C 巡查配置 wave6c-patrol.json JSON 解析失败');
    }
    const parsed = Wave6cPatrolConfigSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw appError('INTERNAL_ERROR', 'Wave 6C 巡查配置 wave6c-patrol.json 校验失败', {
        issue: parsed.error.issues[0]?.message,
      });
    }
    return freezeDeep(parsed.data);
  })().catch((error: unknown) => {
    patrolConfigCache.delete(cacheKey);
    throw error;
  });
  patrolConfigCache.set(cacheKey, promise);
  return promise;
}

/** 仅测试/热更使用：清空 Wave 6C 配置缓存。 */
export function clearWave6cPatrolConfigCache(): void {
  patrolConfigCache.clear();
}

function sortedPatrolTiers(config: Wave6cPatrolConfig) {
  return config.buyPatrolSlots.slice().sort((a, b) => a.slot - b.slot);
}

function normalizePurchasedSlot(config: Wave6cPatrolConfig, raw: number): number {
  const value = Math.max(0, Math.floor(raw));
  return sortedPatrolTiers(config).some((tier) => tier.slot === value) ? value : 0;
}

interface RawWriteOutcome {
  changes?: number | bigint;
  rowsAffected?: number;
  rowCount?: number | null;
}

/** 执行一条原生写入并返回受影响行数（兼容 SQLite run 的 changes 与 PostgreSQL execute 的 rowsAffected/rowCount）。 */
async function runRawAffecting(tx: DbExecutor, query: SQL): Promise<number> {
  const raw = tx as unknown as {
    run?: (q: SQL) => Promise<unknown>;
    execute?: (q: SQL) => Promise<unknown>;
  };
  let result: unknown;
  if (typeof raw.run === 'function') result = await raw.run(query);
  else if (typeof raw.execute === 'function') result = await raw.execute(query);
  else throw appError('INTERNAL_ERROR', '当前数据库事务执行器不支持原生写入');
  const outcome = (result ?? {}) as RawWriteOutcome;
  return Number(outcome.rowsAffected ?? outcome.changes ?? outcome.rowCount ?? 0);
}

/** 条件式相对原子扣减库存：仅当 `quantity >= amount` 时扣减，返回是否命中实际行。 */
async function decrementInventoryAtomic(
  tx: DbExecutor,
  playerId: string,
  inventoryId: number,
  itemId: string,
  amount: number,
  now: number,
): Promise<boolean> {
  const affected = await runRawAffecting(
    tx,
    sql`UPDATE player_inventory SET quantity = quantity - ${amount}, updated_at = ${now} WHERE id = ${inventoryId} AND player_id = ${playerId} AND item_id = ${itemId} AND quantity >= ${amount}`,
  );
  return affected >= 1;
}

async function deleteEmptyInventoryRow(tx: DbExecutor, playerId: string, inventoryId: number): Promise<void> {
  await runRawAffecting(
    tx,
    sql`DELETE FROM player_inventory WHERE id = ${inventoryId} AND player_id = ${playerId} AND quantity <= 0`,
  );
}

function wave6cDayBounds(now: number): { dayStart: number; dayEnd: number } {
  const [year, month, day] = utcDateString(now).split('-').map(Number) as [number, number, number];
  const dayStart = Date.UTC(year, month - 1, day);
  return { dayStart, dayEnd: dayStart + 86_400_000 };
}

async function countPatrolDispatchesToday(
  exec: DbExecutor,
  playerId: string,
  now: number,
): Promise<number> {
  const { dayStart, dayEnd } = wave6cDayBounds(now);
  const rows = await exec
    .select({ id: p9Wp12PatrolSessions.id })
    .from(p9Wp12PatrolSessions)
    .where(
      and(
        eq(p9Wp12PatrolSessions.playerId, playerId),
        gte(p9Wp12PatrolSessions.startedAt, dayStart),
        lt(p9Wp12PatrolSessions.startedAt, dayEnd),
      ),
    );
  return rows.length;
}

async function buildWp12PatrolSlotsView(
  exec: DbExecutor,
  repos: Repos,
  playerId: string,
  config: Wave6cPatrolConfig,
  now: number,
): Promise<Wave6cPatrolSlotsView> {
  const tiers = sortedPatrolTiers(config);
  const rawPurchased = await repos.wp7.currencies.get(playerId, WAVE6C_PATROL_SLOT_KEY);
  const purchasedSlot = normalizePurchasedSlot(config, rawPurchased);
  const currentSlots = Math.max(config.patrol.baseSlots, purchasedSlot);
  const nextTier = tiers.find((tier) => tier.slot > purchasedSlot) ?? null;
  const usedToday = await countPatrolDispatchesToday(exec, playerId, now);
  const currency = config.patrol.costCurrency;
  const currencyLabel =
    config.patrol.costCurrencyLabel ?? (currency === 'copper' ? '铜钱' : currency);
  return Wave6cPatrolSlotsViewSchema.parse({
    baseSlots: config.patrol.baseSlots,
    currentSlots,
    purchasedSlot: purchasedSlot > 0 ? purchasedSlot : null,
    currency,
    currencyLabel,
    // ref: audit P1-4 — 未购槽位的玩家不启用新增每日派发上限；已购后以已购槽位数为上限。
    dailyLimitEnabled: config.patrol.enforceDailyLimit && purchasedSlot > 0,
    dispatchesUsedToday: usedToday,
    dispatchesRemainingToday:
      config.patrol.enforceDailyLimit && purchasedSlot > 0
        ? Math.max(0, currentSlots - usedToday)
        : 0,
    tiers: tiers.map((tier) => ({
      slot: tier.slot,
      cost: tier.cost,
      status: tier.slot <= purchasedSlot ? 'owned' : nextTier?.slot === tier.slot ? 'next' : 'locked',
      owned: tier.slot <= purchasedSlot,
      next: nextTier?.slot === tier.slot,
    })),
    nextSlot: nextTier?.slot ?? null,
    nextCost: nextTier?.cost ?? null,
  });
}

async function readMainHeroCurrency(
  repos: Repos,
  playerId: string,
): Promise<{ practice: number; divineSoul: number }> {
  const row = await repos.mainHero.getCurrencies(playerId);
  return {
    practice: row?.practice ?? INITIAL_MAIN_HERO_PRACTICE,
    divineSoul: row?.divineSoul ?? INITIAL_MAIN_HERO_DIVINE_SOUL,
  };
}

async function buildWp12TrainingState(
  repos: Repos,
  playerId: string,
  config: Wave6cPatrolConfig,
  now: number,
): Promise<Wave6cTrainingState> {
  const cfg = config.trainingTalisman;
  const dateKey = utcDateString(now);
  const used = await repos.wp7.counters.get(playerId, dateKey, WAVE6C_TRAINING_COUNTER_KEY);
  const freeUsed = Math.min(cfg.freePerDay, Math.max(0, used));
  const item = await repos.inventory.findByPlayerItem(playerId, cfg.itemId, 0);
  const hero = await readMainHeroCurrency(repos, playerId);
  return Wave6cTrainingStateSchema.parse({
    dateKey,
    talismanItemId: cfg.itemId,
    talismanName: cfg.name,
    talismanDesc: cfg.desc,
    talismanOwned: Math.max(0, item?.quantity ?? 0),
    perTrainingCost: cfg.perTrainingCost,
    freePerDay: cfg.freePerDay,
    freeUsed,
    freeRemaining: Math.max(0, cfg.freePerDay - used),
    practiceBalance: Math.max(0, hero.practice),
    exchange: {
      costCurrency: cfg.exchange.costCurrency,
      costCurrencyLabel: cfg.exchange.costCurrencyLabel,
      costAmount: cfg.exchange.costAmount,
      receive: cfg.exchange.receive,
      maxPerCall: cfg.exchange.maxPerCall ?? 10,
      currencyOwned: Math.max(0, hero.practice),
    },
  });
}

/** POST /wp12/patrol/slots/buy：按档位递增购买巡查槽位（铜钱或其他 wp7 货币）。 */
export async function buyWp12PatrolSlot(
  ctx: AppContext,
  playerId: string,
  input: { slot: number },
): Promise<Wave6cPatrolSlotBuyResponse> {
  const config = await loadWave6cPatrolConfig(ctx.tables.dir);
  if (!config) throw appError('INTERNAL_ERROR', '未找到 Wave 6C 巡查配置 wave6c-patrol.json');
  const tiers = sortedPatrolTiers(config);
  const tier = tiers.find((item) => item.slot === input.slot);
  if (!tier) {
    throw appError('VALIDATION_ERROR', `无效的巡查槽位档位: ${String(input.slot)}`, {
      validSlots: tiers.map((item) => item.slot),
    });
  }
  const now = ctx.now();
  const currency = config.patrol.costCurrency;
  const currencyLabel =
    config.patrol.costCurrencyLabel ?? (currency === 'copper' ? '铜钱' : currency);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    const rawPurchased = await repos.wp7.currencies.get(playerId, WAVE6C_PATROL_SLOT_KEY);
    const purchased = normalizePurchasedSlot(config, rawPurchased);
    const nextTier = tiers.find((item) => item.slot > purchased) ?? null;
    if (!nextTier) {
      throw appError('CONFLICT', '已购买全部巡查槽位档位', { currentSlot: purchased });
    }
    if (tier.slot <= purchased) {
      throw appError('CONFLICT', `巡查槽位档位 ${tier.slot} 已购买，不能重复购买`, {
        requestedSlot: tier.slot,
        currentSlot: purchased,
      });
    }
    if (tier.slot !== nextTier.slot) {
      throw appError('CONFLICT', `巡查槽位必须按档位顺序购买，下一可购档位为 ${nextTier.slot}`, {
        requestedSlot: tier.slot,
        expectedSlot: nextTier.slot,
        currentSlot: purchased,
      });
    }
    if (currency === 'copper') {
      if (player.copper < tier.cost) {
        throw appError('INSUFFICIENT_RESOURCES', `铜钱不足（需要 ${tier.cost}，当前 ${player.copper}）`, {
          required: tier.cost,
          current: player.copper,
        });
      }
      await repos.players.update(playerId, { copper: player.copper - tier.cost, updatedAt: now });
    } else {
      const ok = await repos.wp7.currencies.trySpend(playerId, currency, tier.cost, now);
      if (!ok) {
        const current = await repos.wp7.currencies.get(playerId, currency);
        throw appError('INSUFFICIENT_RESOURCES', `${currencyLabel}不足（需要 ${tier.cost}，当前 ${current}）`, {
          required: tier.cost,
          current,
        });
      }
    }
    await repos.wp7.currencies.add(playerId, WAVE6C_PATROL_SLOT_KEY, tier.slot - purchased, now);
    const patrolSlots = await buildWp12PatrolSlotsView(tx, repos, playerId, config, now);
    return Wave6cPatrolSlotBuyResponseSchema.parse({
      purchaseId: randomUUID(),
      slot: tier.slot,
      cost: tier.cost,
      currency,
      currencyLabel,
      purchasedSlot: tier.slot,
      currentSlots: patrolSlots.currentSlots,
      patrolSlots,
    });
  });
}

/** GET /wp12/training/state：练功房特训状态（免费次数、特训符持有与兑换比）。 */
export async function getWp12TrainingState(
  ctx: AppContext,
  playerId: string,
): Promise<Wave6cTrainingState> {
  const config = await loadWave6cPatrolConfig(ctx.tables.dir);
  if (!config) throw appError('INTERNAL_ERROR', '未找到 Wave 6C 巡查配置 wave6c-patrol.json');
  const repos = createRepositories(ctx.db.db);
  const player = await repos.players.findById(playerId);
  if (!player) toWalletOnMissing();
  return buildWp12TrainingState(repos, playerId, config, ctx.now());
}

export interface TrainingTalismanGateResult {
  /** 本次训练的总次数（1..10）。 */
  times: number;
  /** 实际消耗的每日免费次数。 */
  freeUsed: number;
  /** 实际消耗的特训符张数。 */
  talismanSpent: number;
  /** 剩余每日免费次数（本次结算后）。 */
  freeRemaining: number;
  /** 本次结算后玩家持有的特训符张数（练功房真实道具库存）。 */
  talismanOwned: number;
}

/**
 * T6C-2 特训符消耗门：挂在真实练功房训练入口 POST /heroes/:id/training（action=train）的事务内，
 * 必须在 handleTrainingAction 之前调用（同事务回滚，扣符与训练成败原子一致）。
 *
 * - 每日前 freePerDay 次训练 0 消耗（按 times 逐次计，可跨免费/付费两段）；
 * - 超出后每次训练消耗 perTrainingCost 张特训符，库存不足抛 INSUFFICIENT_RESOURCES；
 * - P2-2：先取玩家行锁（与 handleTrainingAction 内部同一把玩家锁），库存/计数读写全在锁内串行；
 * - P1-1：特训符是非元宝道具，不写元宝消费返利账本 `player_consume_ledger`；
 * - 库存扣减使用条件式相对原子更新（`quantity >= N` 才扣并校验影响行数），不做绝对值覆盖。
 */
export async function consumeTrainingTalismanGate(
  tx: DbExecutor,
  repos: Repos,
  playerId: string,
  times: number,
  config: Wave6cPatrolConfig,
  now: number,
): Promise<TrainingTalismanGateResult> {
  const cfg = config.trainingTalisman;
  const lockedPlayer = await repos.players.findByIdForUpdate(playerId);
  if (!lockedPlayer) toWalletOnMissing();
  const dateKey = utcDateString(now);
  const used = await repos.wp7.counters.get(playerId, dateKey, WAVE6C_TRAINING_COUNTER_KEY);
  const freeLeft = Math.max(0, cfg.freePerDay - used);
  const freeUsed = Math.min(freeLeft, times);
  const paidTimes = Math.max(0, times - freeUsed);
  const talismanNeeded = paidTimes * cfg.perTrainingCost;
  let talismanSpent = 0;
  let talismanOwned = 0;
  if (talismanNeeded > 0) {
    const row = await repos.inventory.findByPlayerItem(playerId, cfg.itemId, 0);
    talismanOwned = row?.quantity ?? 0;
    if (!row || talismanOwned < talismanNeeded) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `特训符不足（今日免费训练次数已用完，本次训练需要 ${talismanNeeded} 张，当前 ${talismanOwned} 张）`,
        { required: talismanNeeded, current: talismanOwned, itemId: cfg.itemId },
      );
    }
    const decremented = await decrementInventoryAtomic(tx, playerId, row.id, cfg.itemId, talismanNeeded, now);
    if (!decremented) {
      const latest = await repos.inventory.findByPlayerItem(playerId, cfg.itemId, 0);
      const current = latest?.quantity ?? 0;
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `特训符不足（今日免费训练次数已用完，本次训练需要 ${talismanNeeded} 张，当前 ${current} 张）`,
        { required: talismanNeeded, current, itemId: cfg.itemId },
      );
    }
    if (talismanOwned - talismanNeeded <= 0) {
      await deleteEmptyInventoryRow(tx, playerId, row.id);
    }
    talismanSpent = talismanNeeded;
    talismanOwned -= talismanNeeded;
  } else {
    const row = await repos.inventory.findByPlayerItem(playerId, cfg.itemId, 0);
    talismanOwned = row?.quantity ?? 0;
  }
  await repos.wp7.counters.increment(playerId, dateKey, WAVE6C_TRAINING_COUNTER_KEY, times, now);
  return {
    times,
    freeUsed,
    talismanSpent,
    freeRemaining: Math.max(0, cfg.freePerDay - (used + times)),
    talismanOwned,
  };
}

/**
 * POST /wp12/training/talisman/exchange：用战魂按配置兑换比兑换特训符。
 * 配置的 costCurrency 目前只支持主将战魂（practice）；
 * 事务内按实际消耗的战魂总额上报任务事件 conditionType=39（真实历练消耗，供任务 2006 等使用）。
 */
export async function exchangeWp12TrainingTalisman(
  ctx: AppContext,
  playerId: string,
  input: { quantity: number },
): Promise<Wave6cTalismanExchangeResult> {
  const config = await loadWave6cPatrolConfig(ctx.tables.dir);
  if (!config) throw appError('INTERNAL_ERROR', '未找到 Wave 6C 巡查配置 wave6c-patrol.json');
  const cfg = config.trainingTalisman;
  const exchange = cfg.exchange;
  const maxPerCall = exchange.maxPerCall ?? 10;
  const quantity = Math.floor(input.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxPerCall) {
    throw appError('VALIDATION_ERROR', `单次兑换数量必须在 1-${maxPerCall} 之间`, {
      maxPerCall,
      quantity: input.quantity,
    });
  }
  if (exchange.costCurrency !== 'practice') {
    throw appError('INTERNAL_ERROR', `暂不支持的特训符兑换货币: ${exchange.costCurrency}`);
  }
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) toWalletOnMissing();
    const hero = await readMainHeroCurrency(repos, playerId);
    const costPaid = exchange.costAmount * quantity;
    if (hero.practice < costPaid) {
      throw appError('INSUFFICIENT_RESOURCES', `${exchange.costCurrencyLabel}不足（需要 ${costPaid}，当前 ${hero.practice}）`, {
        required: costPaid,
        current: hero.practice,
      });
    }
    await repos.mainHero.upsertCurrencies(playerId, hero.practice - costPaid, hero.divineSoul, now);
    const received = exchange.receive * quantity;
    await applyRewards(
      repos,
      ctx.tables,
      playerId,
      [{ type: 'ITEM', itemId: cfg.itemId, amount: received }],
      now,
    );
    // P1-6 hook：按实际消耗的战魂总额上报任务 39（历练消耗）事件，同事务提交/回滚。
    // ref: 原版 quests.json #2006「用1000历练向师门换取特训符。」condition_type=39；
    //      #2003「向师门捐献1000历练」、#3003「向国家捐献1000历练」是独立捐献动作，兑换特训符不代表捐献，
    //      因此按 questIds 只定向 #2006，不推进 #2003/#3003。
    // P1-1：战魂（practice）兑换不写元宝消费返利账本 player_consume_ledger。
    await recordQuestEvent(repos, ctx.tables, playerId, {
      conditionType: 39,
      questIds: [2006],
      delta: costPaid,
      now,
    });
    const training = await buildWp12TrainingState(repos, playerId, config, now);
    return Wave6cTalismanExchangeResultSchema.parse({
      quantity,
      costCurrency: exchange.costCurrency,
      costCurrencyLabel: exchange.costCurrencyLabel,
      costPaid,
      received,
      training,
    });
  });
}
