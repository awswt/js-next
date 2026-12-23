/**
 * Phase 5 养成服务：聚贤馆招募、武将升级/升星/图鉴、装备全链路、护符、星灵、科技、灵兽。
 * 所有函数都在路由层的事务中执行，先 settle 再结算，最后再次 settle 返回权威快照。
 */
import { randomUUID } from 'node:crypto';
import {
  QUALITIES,
  WP7_BUYBACK_WINDOW_MS,
  calcBuybackPrice,
  findAmuletRow,
  findFairyRow,
  findRecruitPool,
  createSeededRng,
  computeHeroCombatPower,
  computeHeroStats,
  type Affix,
  type AmuletEquipResponse,
  type AmuletsResponse,
  type AutoEquipResponse,
  type CodexEntry,
  type CodexResponse,
  type EnhanceResponse,
  type EquipmentInstanceState,
  type EquipmentSlotName,
  type EquipResponse,
  type FairiesResponse,
  type FairyDeployResponse,
  type FragmentState,
  type HeroAscendResponse,
  type HeroLevelUpResponse,
  type InventoryItemState,
  type InventoryViewResponse,
  type PlayerStateResponse,
  type Quality,
  type RecruitResponse,
  type ReforgeResponse,
  type Reward,
  type SellResponse,
  type StarSpiritActivateResponse,
  type TechResearchResponse,
  type UnequipRequest,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import { syncMainHeroProgression } from './main-hero.js';
import type {
  ArenaClaimRow,
  PlayerAmuletRow,
  PlayerBuildingRow,
  PlayerEquipmentRow,
  PlayerFormationRow,
  PlayerHeroRow,
  PlayerRow,
  PlayerTechSpiritRow,
} from '../db/schema.js';
import { syntheticFormationRow } from '../db/phase5-repos.js';
import {
  collectHeroEquipmentBonuses,
  buildPlayerModifierSet,
  computeHeroStatsForRow,
  emptyTechSpiritState,
  parseEquipmentJson,
  parseTechSpiritRow,
  summarizeBuildingEffects,
  type BuildingEffectSummary,
  type TechSpiritState,
} from '../domain/player-modifiers.js';
import { appError, parseStoredJson } from '../lib/errors.js';
import { settlePlayerState } from './player-state.js';
import { applyRewards } from './rewards.js';

/* ------------------------------ 通用工具 ---------------------------------- */

export function utcDay(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export async function settle(repos: Repositories, tables: LoadedTables, playerId: string, now: number): Promise<PlayerStateResponse> {
  return settlePlayerState(repos, tables, playerId, now);
}

interface ChargeConsumeMeta {
  productKind: string;
  productRefId: string;
  idempotencyKey?: string;
}

/** 校验余额并扣除铜钱/元宝/灵玉/友情点；只接受这四种资源类型。 */
export async function chargeRewards(
  repos: Repositories,
  playerId: string,
  rewards: readonly Reward[],
  now: number,
  consumeMeta?: ChargeConsumeMeta,
): Promise<void> {
  if (rewards.length === 0) return;
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const totals = { COPPER: 0, GOLD: 0, SPIRIT: 0, FRIENDSHIP: 0 };
  for (const reward of rewards) {
    if (reward.type === 'COPPER' || reward.type === 'GOLD' || reward.type === 'SPIRIT' || reward.type === 'FRIENDSHIP') {
      totals[reward.type] += reward.amount;
    } else {
      throw appError('VALIDATION_ERROR', `不支持的消耗类型: ${reward.type}`);
    }
  }
  assertAffordable(player, totals);
  await repos.players.update(playerId, {
    copper: player.copper - totals.COPPER,
    gold: player.gold - totals.GOLD,
    spirit: player.spirit - totals.SPIRIT,
    friendship: player.friendship - totals.FRIENDSHIP,
    updatedAt: now,
  });
  player.copper -= totals.COPPER;
  player.gold -= totals.GOLD;
  player.spirit -= totals.SPIRIT;
  player.friendship -= totals.FRIENDSHIP;
  if (totals.GOLD > 0) {
    await repos.p97Consume.recordGold(playerId, {
      amount: totals.GOLD,
      productKind: consumeMeta?.productKind ?? 'phase5_charge',
      productRefId: consumeMeta?.productRefId ?? '',
      idempotencyKey:
        consumeMeta?.idempotencyKey ?? `p97-consume:${consumeMeta?.productKind ?? 'phase5'}:${randomUUID()}`,
      now,
    });
  }
}

function assertAffordable(player: PlayerRow, cost: { COPPER?: number; GOLD?: number; SPIRIT?: number; FRIENDSHIP?: number }): void {
  const checks: [string, number, number][] = [
    ['铜钱', cost.COPPER ?? 0, player.copper],
    ['元宝', cost.GOLD ?? 0, player.gold],
    ['灵玉', cost.SPIRIT ?? 0, player.spirit],
    ['友情点', cost.FRIENDSHIP ?? 0, player.friendship],
  ];
  for (const [label, need, have] of checks) {
    if (need > have) {
      throw appError('INSUFFICIENT_RESOURCES', `${label}不足（需要 ${need}，当前 ${have}）`, { resource: label, required: need, available: have });
    }
  }
}

export function qualityRank(quality: string): number {
  return QUALITIES.indexOf(quality as Quality) + 1;
}

function parseExtraStats(raw: string): Affix[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: Affix[] = [];
    for (const item of parsed) {
      if (item && typeof item === 'object' && typeof (item as Affix).stat === 'string' && typeof (item as Affix).value === 'number') {
        out.push({ stat: (item as Affix).stat, value: (item as Affix).value });
      }
    }
    return out;
  } catch {
    return [];
  }
}

const STAT_SCORE_WEIGHT: Record<string, number> = {
  HP: 0.25,
  ATK: 2.5,
  DEF: 2.5,
  SPEED: 3,
  CRIT_RATE: 600,
  CRIT_DAMAGE: 200,
  DODGE_RATE: 400,
  BLOCK_RATE: 400,
};

function affixScore(affixes: readonly Affix[]): number {
  return affixes.reduce((sum, affix) => sum + affix.value * (STAT_SCORE_WEIGHT[affix.stat] ?? 1), 0);
}

/* ------------------------------ 装备实例视图 ------------------------------ */

export function toEquipmentState(
  tables: LoadedTables,
  row: PlayerEquipmentRow,
  equipEnhancePct = 0,
): EquipmentInstanceState {
  const item = tables.itemsById.get(row.itemId);
  if (!item || item.category !== 'EQUIPMENT' || !item.slot) {
    throw appError('INTERNAL_ERROR', `装备实例 ${row.id} 引用了无效的装备模板 ${row.itemId}`);
  }
  const extraStats = parseExtraStats(row.extraStatsJson);
  const enhanceBonusMultiplier = 1 + Math.max(0, equipEnhancePct) / 100;
  const factor = 1 + (item.enhanceGrowthPct / 100) * row.enhanceLevel * enhanceBonusMultiplier;
  const baseScore = item.bonuses.reduce((sum, bonus) => sum + bonus.value * factor * (STAT_SCORE_WEIGHT[bonus.stat] ?? 1), 0);
  return {
    id: row.id,
    itemId: row.itemId,
    name: item.name,
    slot: item.slot as EquipmentSlotName,
    quality: item.quality as Quality,
    basePrice: item.basePrice,
    enhanceLevel: row.enhanceLevel,
    extraStats,
    equippedHeroId: row.equippedHeroId ?? null,
    powerScore: Math.round(baseScore + affixScore(extraStats)),
  };
}

export async function listEquipmentViews(repos: Repositories, tables: LoadedTables, playerId: string): Promise<EquipmentInstanceState[]> {
  const [rows, buildings] = await Promise.all([
    repos.p5.equipment.listByPlayer(playerId),
    repos.buildings.listByPlayer(playerId),
  ]);
  const { equipEnhancePct } = summarizeBuildingEffects(tables, buildings);
  return rows.map((row) => toEquipmentState(tables, row, equipEnhancePct));
}

/** 由装备实例行重建某武将的 equipmentJson（按槽位索引，保留客户端依赖的 itemId/enhanceLevel/extraStats）。 */
function buildHeroEquipmentRecord(tables: LoadedTables, rows: readonly PlayerEquipmentRow[], heroId: string): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const row of rows) {
    if (row.equippedHeroId !== heroId) continue;
    const item = tables.itemsById.get(row.itemId);
    if (!item || !item.slot) continue;
    record[item.slot] = { itemId: row.itemId, enhanceLevel: row.enhanceLevel, extraStats: parseExtraStats(row.extraStatsJson) };
  }
  return record;
}

async function syncHeroEquipment(repos: Repositories, tables: LoadedTables, playerId: string, heroId: string, rows: readonly PlayerEquipmentRow[], now: number): Promise<void> {
  const record = buildHeroEquipmentRecord(tables, rows, heroId);
  await repos.heroes.update(heroId, { equipmentJson: JSON.stringify(record), updatedAt: now });
  void playerId;
}

async function requireOwnedHero(repos: Repositories, playerId: string, heroId: string): Promise<PlayerHeroRow> {
  const hero = await repos.heroes.findById(heroId);
  if (!hero || hero.playerId !== playerId) throw appError('HERO_NOT_OWNED', '该武将不属于当前玩家', { heroId });
  return hero;
}

/* ------------------------------ 聚贤馆招募 -------------------------------- */

function rollQualityFrom(rng: ReturnType<typeof createSeededRng>, pool: NonNullable<ReturnType<typeof findRecruitPool>>, minQuality: Quality | null): Quality {
  const minRank = minQuality ? qualityRank(minQuality) : 0;
  const entries = pool.weights.filter((entry) => entry.weight > 0 && qualityRank(entry.quality) >= minRank);
  const usable = entries.length > 0 ? entries : pool.weights.filter((entry) => entry.weight > 0);
  const total = usable.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = rng.next() * total;
  for (const entry of usable) {
    roll -= entry.weight;
    if (roll < 0) return entry.quality as Quality;
  }
  return usable[usable.length - 1]!.quality as Quality;
}

function parseRecruitState(raw: string): Record<string, { pulls: number; pity: number }> {
  const out: Record<string, { pulls: number; pity: number }> = {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [poolId, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (value && typeof value === 'object') {
          const record = value as Record<string, unknown>;
          const pulls = typeof record.pulls === 'number' && Number.isFinite(record.pulls) ? Math.max(0, Math.floor(record.pulls)) : 0;
          const pity = typeof record.pity === 'number' && Number.isFinite(record.pity) ? Math.max(0, Math.floor(record.pity)) : 0;
          out[poolId] = { pulls, pity };
        }
      }
    }
  } catch {
    // 损坏的保底记录按全新卡池处理
  }
  return out;
}

export async function recruitHeroes(repos: Repositories, tables: LoadedTables, playerId: string, poolId: string, count: 1 | 10, now: number, seed: number): Promise<RecruitResponse> {
  const cfg = tables.gameConfig;
  const pool = findRecruitPool(cfg, poolId);
  if (!pool) throw appError('NOT_FOUND', `未找到招募卡池: ${poolId}`, { poolId });
  await settle(repos, tables, playerId, now);
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const buildingRows = await repos.buildings.listByPlayer(playerId);
  const buildingEffects = summarizeBuildingEffects(tables, buildingRows);
  let price = count === 1 ? pool.singleCost : pool.tenCost;
  if (pool.applyRecruitDiscount) price = Math.max(1, Math.floor((price * (100 - buildingEffects.recruitDiscountPct)) / 100));
  const currencyKey = pool.currency === 'COPPER' ? 'copper' : pool.currency === 'GOLD' ? 'gold' : pool.currency === 'SPIRIT' ? 'spirit' : 'friendship';
  if (player[currencyKey] < price) {
    throw appError('INSUFFICIENT_RESOURCES', '招募所需资源不足', { currency: pool.currency, required: price, available: player[currencyKey] });
  }
  const allowed = tables.heroes.filter(
    (hero) => !pool.excludeTemplateIds.includes(hero.id) && pool.weights.some((entry) => entry.quality === hero.quality && entry.weight > 0),
  );
  if (allowed.length === 0) throw appError('INTERNAL_ERROR', '招募卡池没有可抽取的武将');

  const rng = createSeededRng(seed >>> 0);
  const stateMap = parseRecruitState(player.recruitStateJson);
  const state = stateMap[poolId] ?? { pulls: 0, pity: 0 };
  stateMap[poolId] = state;
  const heroRows = await repos.heroes.listByPlayer(playerId);
  const ownedTemplates = new Set(heroRows.map((row) => row.templateId));
  const fragmentDefs = cfg.growth.duplicateFragments;
  const results: RecruitResponse['results'] = [];
  const newRows: PlayerHeroRow[] = [];
  const fragmentDeltas = new Map<string, number>();
  const tenGuarantee = pool.tenGuaranteeQuality as Quality | null;
  let tenSatisfied = false;

  for (let i = 0; i < count; i += 1) {
    state.pulls += 1;
    state.pity += 1;
    let forcedMin: Quality | null = null;
    if (pool.pity && state.pity >= pool.pity.every) forcedMin = pool.pity.minQuality as Quality;
    const mustGuaranteeTen = count === 10 && i === 9 && tenGuarantee !== null && !tenSatisfied;
    if (mustGuaranteeTen) {
      forcedMin = forcedMin && qualityRank(forcedMin) >= qualityRank(tenGuarantee) ? forcedMin : tenGuarantee;
    }
    const quality = rollQualityFrom(rng, pool, forcedMin);
    if (pool.pity) {
      if (forcedMin !== null || qualityRank(quality) >= qualityRank(pool.pity.minQuality)) state.pity = 0;
    }
    if (tenGuarantee && qualityRank(quality) >= qualityRank(tenGuarantee)) tenSatisfied = true;
    const candidates = allowed.filter((hero) => hero.quality === quality);
    const poolCandidates = candidates.length > 0 ? candidates : allowed;
    const picked = poolCandidates[Math.min(poolCandidates.length - 1, Math.floor(rng.next() * poolCandidates.length))]!;
    if (ownedTemplates.has(picked.id)) {
      const amount = fragmentDefs.find((row) => row.quality === picked.quality)?.amount ?? 10;
      fragmentDeltas.set(picked.id, (fragmentDeltas.get(picked.id) ?? 0) + amount);
      results.push({ templateId: picked.id, name: picked.name, quality: picked.quality as Quality, isNew: false, heroId: null, fragments: amount });
    } else {
      ownedTemplates.add(picked.id);
      const newHero: PlayerHeroRow = {
        id: randomUUID(),
        playerId,
        templateId: picked.id,
        level: 1,
        star: 1,
        exp: 0,
        isMainHero: false,
        equipmentJson: '{}',
        amuletId: null,
        createdAt: now,
        updatedAt: now,
      };
      newRows.push(newHero);
      results.push({ templateId: picked.id, name: picked.name, quality: picked.quality as Quality, isNew: true, heroId: newHero.id, fragments: 0 });
    }
  }
  if (newRows.length > 0) await repos.heroes.createMany(newRows);
  for (const [templateId, delta] of fragmentDeltas) await repos.p5.fragments.add(playerId, templateId, delta, now);
  await repos.players.update(playerId, {
    [currencyKey]: player[currencyKey] - price,
    recruitStateJson: JSON.stringify(stateMap),
    updatedAt: now,
  });
  if (currencyKey === 'gold') {
    await repos.p97Consume.recordGold(playerId, {
      amount: price,
      productKind: 'recruit',
      productRefId: `pool:${poolId}:count:${count}`,
      idempotencyKey: `p97-consume:recruit:${randomUUID()}`,
      now,
    });
  }
  const stateAfter = await settle(repos, tables, playerId, now);
  const fragments = (await repos.p5.fragments.listByPlayer(playerId)).map((row) => ({ templateId: row.templateId, quantity: row.quantity }));
  return {
    poolId,
    results,
    cost: [{ type: pool.currency, amount: price }] as Reward[],
    pityCounter: state.pity,
    fragments,
    playerState: stateAfter,
  };
}

/* ------------------------------ 武将升级 / 升星 / 图鉴 -------------------- */

function heroCostCopper(growth: LoadedTables['gameConfig']['growth'], currentLevel: number): number {
  return Math.round(growth.heroLevel.copperBase + growth.heroLevel.copperPerLevel * (currentLevel - 1));
}

export async function levelUpHero(repos: Repositories, tables: LoadedTables, playerId: string, heroId: string, steps: number, now: number): Promise<HeroLevelUpResponse> {
  await settle(repos, tables, playerId, now);
  const heroRow = await requireOwnedHero(repos, playerId, heroId);
  const def = tables.heroesById.get(heroRow.templateId);
  if (!def) throw appError('INTERNAL_ERROR', '武将模板不存在');
  const growth = tables.gameConfig.growth;
  const buildingRows = await repos.buildings.listByPlayer(playerId);
  const effects = summarizeBuildingEffects(tables, buildingRows);
  const levelCap = Math.min(growth.heroLevel.maxLevelCap, effects.maxHeroLevel ?? growth.heroLevel.maxLevelCap);
  let player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  let level = heroRow.level;
  let gained = 0;
  const totalCost: Reward[] = [];
  let copperSum = 0;
  for (let i = 0; i < steps; i += 1) {
    if (level >= levelCap) break;
    const cost = heroCostCopper(growth, level);
    if (player.copper - copperSum < cost) break;
    copperSum += cost;
    level += 1;
    gained += 1;
  }
  if (gained === 0) {
    if (level >= levelCap) throw appError('PREREQUISITE_NOT_MET', `武将已达当前等级上限 ${levelCap} 级`, { levelCap });
    throw appError('INSUFFICIENT_RESOURCES', '铜钱不足，无法升级武将', { required: heroCostCopper(growth, level), available: player.copper });
  }
  await repos.heroes.update(heroId, { level, updatedAt: now });
  player = { ...player, copper: player.copper - copperSum };
  await repos.players.update(playerId, { copper: player.copper, updatedAt: now });
  totalCost.push({ type: 'COPPER', amount: copperSum });
  const stateAfter = await settle(repos, tables, playerId, now);
  const hero = stateAfter.heroes.find((row) => row.id === heroId);
  if (!hero) throw appError('INTERNAL_ERROR', '升级后的武将未出现在玩家快照中');
  return { hero, levelsGained: gained, cost: totalCost, playerState: stateAfter };
}

export async function ascendHero(repos: Repositories, tables: LoadedTables, playerId: string, heroId: string, now: number): Promise<HeroAscendResponse> {
  await settle(repos, tables, playerId, now);
  const heroRow = await requireOwnedHero(repos, playerId, heroId);
  const def = tables.heroesById.get(heroRow.templateId);
  if (!def) throw appError('INTERNAL_ERROR', '武将模板不存在');
  const ascendCfg = tables.gameConfig.growth.ascend;
  const step = ascendCfg.steps.find((row) => row.star === heroRow.star);
  if (!step) throw appError('PREREQUISITE_NOT_MET', `武将已达最高星级 ${ascendCfg.maxStar} 星`, { star: heroRow.star, maxStar: ascendCfg.maxStar });
  const fragmentRow = await repos.p5.fragments.findByPlayerTemplate(playerId, heroRow.templateId);
  const haveFragments = fragmentRow?.quantity ?? 0;
  if (haveFragments < step.fragments) {
    throw appError('PREREQUISITE_NOT_MET', `将魂不足（需要 ${step.fragments}，当前 ${haveFragments}）`, {
      templateId: heroRow.templateId,
      required: step.fragments,
      available: haveFragments,
    });
  }
  const cost: Reward[] = [
    { type: 'COPPER', amount: step.copper },
    { type: 'SPIRIT', amount: step.spirit },
  ];
  await chargeRewards(repos, playerId, cost, now, {
    productKind: 'hero_ascend',
    productRefId: heroId,
  });
  await repos.p5.fragments.add(playerId, heroRow.templateId, -step.fragments, now);
  await repos.heroes.update(heroId, { star: heroRow.star + 1, updatedAt: now });
  const stateAfter = await settle(repos, tables, playerId, now);
  const hero = stateAfter.heroes.find((row) => row.id === heroId);
  if (!hero) throw appError('INTERNAL_ERROR', '升星后的武将未出现在玩家快照中');
  return { hero, fromStar: heroRow.star, toStar: heroRow.star + 1, cost, playerState: stateAfter };
}

export async function getCodex(repos: Repositories, tables: LoadedTables, playerId: string): Promise<CodexResponse> {
  const [heroRows, fragmentRows] = await Promise.all([repos.heroes.listByPlayer(playerId), repos.p5.fragments.listByPlayer(playerId)]);
  const ownedByTemplate = new Map(heroRows.map((row) => [row.templateId, row]));
  const fragments = fragmentRows.map((row) => ({ templateId: row.templateId, quantity: row.quantity }));
  const fragmentByTemplate = new Map(fragments.map((row) => [row.templateId, row.quantity]));
  const entries: CodexEntry[] = tables.heroes.map((hero) => {
    const owned = ownedByTemplate.get(hero.id);
    return {
      templateId: hero.id,
      name: hero.name,
      title: hero.title ?? hero.name,
      quality: hero.quality as Quality,
      faction: hero.faction,
      heroClass: hero.heroClass,
      owned: Boolean(owned),
      level: owned ? owned.level : null,
      star: owned ? owned.star : null,
      fragments: fragmentByTemplate.get(hero.id) ?? 0,
      skillIds: hero.skillIds,
    };
  });
  const ownedCount = Math.max(1, ownedByTemplate.size);
  const tiers = tables.gameConfig.growth.codex.tiers.filter((tier) => tier.ownedCount > 0);
  let activeTier: CodexResponse['activeTier'] = null;
  let nextTier: CodexResponse['nextTier'] = null;
  for (const tier of tiers) {
    if (ownedByTemplate.size >= tier.ownedCount) activeTier = { ownedCount: tier.ownedCount, atkPct: tier.atkPct, hpPct: tier.hpPct, defPct: tier.defPct };
    else if (!nextTier) nextTier = { ownedCount: tier.ownedCount, atkPct: tier.atkPct, hpPct: tier.hpPct, defPct: tier.defPct };
  }
  return { entries, ownedCount, totalCount: tables.heroes.length, activeTier, nextTier, fragments };
}

/* ------------------------------ 装备操作 ---------------------------------- */

export async function equipItem(repos: Repositories, tables: LoadedTables, playerId: string, heroId: string, equipmentId: string, now: number): Promise<EquipResponse> {
  await settle(repos, tables, playerId, now);
  const hero = await requireOwnedHero(repos, playerId, heroId);
  const target = await repos.p5.equipment.findById(playerId, equipmentId);
  if (!target) throw appError('NOT_FOUND', '装备不存在', { equipmentId });
  const item = tables.itemsById.get(target.itemId);
  if (!item || item.category !== 'EQUIPMENT' || !item.slot) throw appError('INTERNAL_ERROR', '装备模板无效');
  if (target.equippedHeroId && target.equippedHeroId !== heroId) throw appError('CONFLICT', '该装备已被其他武将穿戴，请先卸下', { equippedHeroId: target.equippedHeroId });
  const rows = await repos.p5.equipment.listByPlayer(playerId);
  for (const row of rows) {
    if (row.equippedHeroId === heroId && row.id !== target.id && tables.itemsById.get(row.itemId)?.slot === item.slot) {
      await repos.p5.equipment.update(playerId, row.id, { equippedHeroId: null, updatedAt: now });
      row.equippedHeroId = null;
    }
  }
  await repos.p5.equipment.update(playerId, target.id, { equippedHeroId: heroId, updatedAt: now });
  target.equippedHeroId = heroId;
  await syncHeroEquipment(repos, tables, playerId, heroId, rows, now);
  const stateAfter = await settle(repos, tables, playerId, now);
  const heroState = stateAfter.heroes.find((row) => row.id === hero.id);
  if (!heroState) throw appError('INTERNAL_ERROR', '穿戴后的武将未出现在玩家快照中');
  return { hero: heroState, instances: await listEquipmentViews(repos, tables, playerId), playerState: stateAfter };
}

export async function unequipItem(repos: Repositories, tables: LoadedTables, playerId: string, body: UnequipRequest, now: number): Promise<EquipResponse> {
  await settle(repos, tables, playerId, now);
  const hero = await requireOwnedHero(repos, playerId, body.heroId);
  const rows = await repos.p5.equipment.listByPlayer(playerId);
  let changed = false;
  for (const row of rows) {
    if (row.equippedHeroId === hero.id && tables.itemsById.get(row.itemId)?.slot === body.slot) {
      await repos.p5.equipment.update(playerId, row.id, { equippedHeroId: null, updatedAt: now });
      row.equippedHeroId = null;
      changed = true;
    }
  }
  if (!changed) throw appError('NOT_FOUND', '该武将的对应槽位没有穿戴装备');
  await syncHeroEquipment(repos, tables, playerId, hero.id, rows, now);
  const stateAfter = await settle(repos, tables, playerId, now);
  const heroState = stateAfter.heroes.find((row) => row.id === hero.id);
  if (!heroState) throw appError('INTERNAL_ERROR', '卸下后的武将未出现在玩家快照中');
  return { hero: heroState, instances: await listEquipmentViews(repos, tables, playerId), playerState: stateAfter };
}

function enhanceLimit(tables: LoadedTables, buildingRows: readonly PlayerBuildingRow[]): number {
  const cfg = tables.gameConfig.equipment;
  const forge = buildingRows.find((row) => row.buildingType === 'FORGE');
  const forgeLevel = forge?.level ?? 1;
  return Math.min(cfg.maxEnhanceLevel, forgeLevel * cfg.maxEnhancePerForgeLevel);
}

export async function enhanceEquipment(repos: Repositories, tables: LoadedTables, playerId: string, equipmentId: string, now: number): Promise<EnhanceResponse> {
  await settle(repos, tables, playerId, now);
  const target = await repos.p5.equipment.findById(playerId, equipmentId);
  if (!target) throw appError('NOT_FOUND', '装备不存在', { equipmentId });
  const item = tables.itemsById.get(target.itemId);
  if (!item || item.category !== 'EQUIPMENT') throw appError('INTERNAL_ERROR', '装备模板无效');
  const cfg = tables.gameConfig.equipment;
  const buildings = await repos.buildings.listByPlayer(playerId);
  const limit = enhanceLimit(tables, buildings);
  if (target.enhanceLevel >= limit) {
    throw appError('PREREQUISITE_NOT_MET', `强化等级已达当前上限 ${limit} 级（提升铁匠铺等级可解锁更高强化）`, { limit, enhanceLevel: target.enhanceLevel });
  }
  const copper = Math.round(item.basePrice * (cfg.enhanceCostFactorBase + cfg.enhanceCostFactorPerLevel * target.enhanceLevel));
  const cost: Reward[] = [{ type: 'COPPER', amount: copper }];
  await chargeRewards(repos, playerId, cost, now, {
    productKind: 'equipment_enhance',
    productRefId: equipmentId,
  });
  const nextLevel = target.enhanceLevel + 1;
  await repos.p5.equipment.update(playerId, target.id, { enhanceLevel: nextLevel, updatedAt: now });
  let hero: EquipResponse['hero'] | null = null;
  if (target.equippedHeroId) {
    const rows = await repos.p5.equipment.listByPlayer(playerId);
    await syncHeroEquipment(repos, tables, playerId, target.equippedHeroId, rows, now);
  }
  const stateAfter = await settle(repos, tables, playerId, now);
  if (target.equippedHeroId) hero = stateAfter.heroes.find((row) => row.id === target.equippedHeroId) ?? null;
  const refreshed = await repos.p5.equipment.findById(playerId, target.id);
  if (!refreshed) throw appError('INTERNAL_ERROR', '强化后的装备实例丢失');
  const { equipEnhancePct } = summarizeBuildingEffects(tables, buildings);
  return { instance: toEquipmentState(tables, refreshed, equipEnhancePct), cost, hero, playerState: stateAfter };
}

export function rollAffixes(tables: LoadedTables, seed: number, previous: Affix[], lockIndices: readonly number[]): Affix[] {
  const cfg = tables.gameConfig.equipment;
  const lockSet = new Set(lockIndices);
  const rng = createSeededRng(seed >>> 0);
  const pool = cfg.affixPool.filter((entry) => entry.weight > 0);
  const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
  const out: Affix[] = [];
  for (let i = 0; i < cfg.affixCount; i += 1) {
    if (lockSet.has(i) && previous[i]) {
      out.push({ stat: previous[i]!.stat, value: previous[i]!.value });
      continue;
    }
    let roll = rng.next() * total;
    let picked = pool[pool.length - 1]!;
    for (const entry of pool) {
      roll -= entry.weight;
      if (roll < 0) {
        picked = entry;
        break;
      }
    }
    const raw = rng.range(picked.min, picked.max);
    const value = Math.round(raw * 1000) / 1000;
    out.push({ stat: picked.stat, value });
  }
  return out;
}

export async function reforgeEquipment(repos: Repositories, tables: LoadedTables, playerId: string, equipmentId: string, lockIndices: readonly number[] | undefined, now: number, seed: number): Promise<ReforgeResponse> {
  await settle(repos, tables, playerId, now);
  const target = await repos.p5.equipment.findById(playerId, equipmentId);
  if (!target) throw appError('NOT_FOUND', '装备不存在', { equipmentId });
  const item = tables.itemsById.get(target.itemId);
  if (!item || item.category !== 'EQUIPMENT') throw appError('INTERNAL_ERROR', '装备模板无效');
  const cfg = tables.gameConfig.equipment;
  const before = parseExtraStats(target.extraStatsJson);
  const locks = [...new Set(lockIndices ?? [])].sort((a, b) => a - b);
  for (const index of locks) {
    if (index < 0 || index >= cfg.affixCount || !before[index]) {
      throw appError('VALIDATION_ERROR', `锁定词条索引无效: ${index}`, { lockIndices: locks });
    }
  }
  if (locks.length >= cfg.affixCount) throw appError('VALIDATION_ERROR', '至少保留一条可重铸词条');
  const copper = Math.round(item.basePrice * (cfg.reforgeCostFactor + cfg.reforgeCostPerLevel * target.enhanceLevel) * (1 + (cfg.lockExtraPct * locks.length) / 100));
  const cost: Reward[] = [{ type: 'COPPER', amount: copper }];
  await chargeRewards(repos, playerId, cost, now, {
    productKind: 'equipment_reforge',
    productRefId: equipmentId,
  });
  const after = rollAffixes(tables, seed, before, locks);
  await repos.p5.equipment.update(playerId, target.id, { extraStatsJson: JSON.stringify(after), updatedAt: now });
  let hero: EquipResponse['hero'] | null = null;
  if (target.equippedHeroId) {
    const rows = await repos.p5.equipment.listByPlayer(playerId);
    await syncHeroEquipment(repos, tables, playerId, target.equippedHeroId, rows, now);
  }
  const stateAfter = await settle(repos, tables, playerId, now);
  if (target.equippedHeroId) hero = stateAfter.heroes.find((row) => row.id === target.equippedHeroId) ?? null;
  const refreshed = await repos.p5.equipment.findById(playerId, target.id);
  if (!refreshed) throw appError('INTERNAL_ERROR', '洗练后的装备实例丢失');
  const buildings = await repos.buildings.listByPlayer(playerId);
  const { equipEnhancePct } = summarizeBuildingEffects(tables, buildings);
  return { instance: toEquipmentState(tables, refreshed, equipEnhancePct), before, after, cost, hero, playerState: stateAfter };
}

export async function autoEquip(repos: Repositories, tables: LoadedTables, playerId: string, now: number): Promise<AutoEquipResponse> {
  await settle(repos, tables, playerId, now);
  const buildings = await repos.buildings.listByPlayer(playerId);
  const heroRows = await repos.heroes.listByPlayer(playerId);
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const equipmentRows = await repos.p5.equipment.listByPlayer(playerId);
  const slotsOrder: EquipmentSlotName[] = ['WEAPON', 'ARMOR', 'ACCESSORY', 'MOUNT'];
  const modifierSet = buildPlayerModifierSet(tables, buildings, techSpirit);
  const used = new Set<string>();
  const assignments: AutoEquipResponse['assignments'] = [];
  const assignedByHero = new Map<string, Map<string, string>>();
  for (const heroRow of heroRows) {
    const def = tables.heroesById.get(heroRow.templateId);
    if (!def) continue;
    const baseRow: PlayerHeroRow = { ...heroRow, equipmentJson: '{}' };
    const baseStats = computeHeroStatsForRow(baseRow, tables, modifierSet);
    const heroAssigned = new Map<string, string>();
    for (const slot of slotsOrder) {
      let bestId: string | null = null;
      let bestScore = computeHeroCombatPower(baseStats) - 1;
      for (const row of equipmentRows) {
        if (used.has(row.id)) continue;
        const item = tables.itemsById.get(row.itemId);
        if (!item || item.slot !== slot) continue;
        const extraStats = parseExtraStats(row.extraStatsJson);
        const trial: PlayerHeroRow = {
          ...heroRow,
          equipmentJson: JSON.stringify({ [slot]: { itemId: row.itemId, enhanceLevel: row.enhanceLevel, extraStats } }),
        };
        try {
          const stats = computeHeroStatsForRow(trial, tables, modifierSet);
          const score = computeHeroCombatPower(stats);
          if (score > bestScore) {
            bestScore = score;
            bestId = row.id;
          }
        } catch {
          // 单件装备数值异常时跳过该候选
        }
      }
      if (bestId) {
        used.add(bestId);
        heroAssigned.set(slot, bestId);
        assignments.push({ heroId: heroRow.id, slot, equipmentId: bestId, replacedEquipmentId: equipmentRows.find((e) => e.equippedHeroId === heroRow.id && tables.itemsById.get(e.itemId)?.slot === slot)?.id ?? null });
      }
    }
    assignedByHero.set(heroRow.id, heroAssigned);
  }
  // 落库：先全部卸下，再按分配结果写回，避免同一件装备被多人穿戴
  for (const row of equipmentRows) {
    if (row.equippedHeroId !== null) {
      await repos.p5.equipment.update(playerId, row.id, { equippedHeroId: null, updatedAt: now });
      row.equippedHeroId = null;
    }
  }
  for (const [heroId, slotMap] of assignedByHero) {
    let changed = false;
    for (const equipmentId of slotMap.values()) {
      await repos.p5.equipment.update(playerId, equipmentId, { equippedHeroId: heroId, updatedAt: now });
      const row = equipmentRows.find((item) => item.id === equipmentId);
      if (row) row.equippedHeroId = heroId;
      changed = true;
    }
    if (changed) await syncHeroEquipment(repos, tables, playerId, heroId, equipmentRows, now);
  }
  // 未获得任何装备但此前穿有装备的武将也要清空
  for (const heroRow of heroRows) {
    if ((assignedByHero.get(heroRow.id)?.size ?? 0) > 0) continue;
    const record = parseEquipmentJson(heroRow.equipmentJson);
    if (Object.keys(record).length > 0) await repos.heroes.update(heroRow.id, { equipmentJson: '{}', updatedAt: now });
  }
  const stateAfter = await settle(repos, tables, playerId, now);
  return { assignments, instances: await listEquipmentViews(repos, tables, playerId), playerState: stateAfter };
}

/* ------------------------------ 背包视图 / 整理 / 出售 -------------------- */

export function sortInventory(items: InventoryItemState[], equipment: EquipmentInstanceState[], by: 'QUALITY' | 'CATEGORY' | 'QUANTITY'): { items: InventoryItemState[]; equipment: EquipmentInstanceState[]; orderKey: string } {
  const rank = (quality: string) => qualityRank(quality);
  const sortedItems = [...items].sort((a, b) => {
    if (by === 'CATEGORY') return a.itemId.localeCompare(b.itemId) || a.id - b.id;
    if (by === 'QUANTITY') return b.quantity - a.quantity || a.id - b.id;
    return b.quantity - a.quantity || a.itemId.localeCompare(b.itemId);
  });
  const sortedEquipment = [...equipment].sort((a, b) => {
    const qa = -rank(a.quality);
    const qb = -rank(b.quality);
    if (by === 'QUANTITY') return b.enhanceLevel - a.enhanceLevel || qa - qb || a.id.localeCompare(b.id);
    return qa - qb || b.powerScore - a.powerScore || a.id.localeCompare(b.id);
  });
  return { items: sortedItems, equipment: sortedEquipment, orderKey: by };
}

export async function getInventoryView(repos: Repositories, tables: LoadedTables, playerId: string, by: 'QUALITY' | 'CATEGORY' | 'QUANTITY', now: number): Promise<InventoryViewResponse> {
  await settle(repos, tables, playerId, now);
  const [items, equipment] = await Promise.all([repos.inventory.listByPlayer(playerId), listEquipmentViews(repos, tables, playerId)]);
  const itemStates: InventoryItemState[] = items.map((row) => ({ id: row.id, itemId: row.itemId, quantity: row.quantity, enhanceLevel: row.enhanceLevel, extraStats: parseEquipmentJson(row.extraStatsJson) }));
  return sortInventory(itemStates, equipment, by);
}

export async function sellFromInventory(repos: Repositories, tables: LoadedTables, playerId: string, body: { kind: 'ITEM' | 'EQUIPMENT'; targetId: string; quantity?: number }, now: number): Promise<SellResponse> {
  await settle(repos, tables, playerId, now);
  const cfg = tables.gameConfig.equipment;
  let copperGained = 0;
  let quantitySold = 1;
  let soldItemId = body.targetId;
  let soldBasePrice = 0;
  if (body.kind === 'ITEM') {
    const row = await repos.inventory.findByPlayerItem(playerId, body.targetId, 0);
    if (!row || row.quantity <= 0) throw appError('NOT_FOUND', '背包中没有该道具', { itemId: body.targetId });
    const item = tables.itemsById.get(body.targetId);
    if (!item) throw appError('INTERNAL_ERROR', '道具模板不存在');
    if (item.category === 'EQUIPMENT') throw appError('VALIDATION_ERROR', '装备类模板请通过装备实例出售接口处理');
    const qty = body.quantity ?? 1;
    if (qty > row.quantity) throw appError('VALIDATION_ERROR', `出售数量超过持有数量（持有 ${row.quantity}）`, { available: row.quantity });
    copperGained = Math.max(1, Math.floor((item.basePrice * cfg.sellRatePct) / 100)) * qty;
    quantitySold = qty;
    soldItemId = body.targetId;
    soldBasePrice = item.basePrice;
    if (row.quantity - qty <= 0) await repos.p5.growth.deleteInventoryRow(playerId, row.id);
    else await repos.p5.growth.updateInventoryQuantity(playerId, row.id, row.quantity - qty, now);
  } else {
    const row = await repos.p5.equipment.findById(playerId, body.targetId);
    if (!row) throw appError('NOT_FOUND', '装备实例不存在', { equipmentId: body.targetId });
    if (row.equippedHeroId) throw appError('CONFLICT', '已穿戴的装备不能出售，请先卸下');
    const item = tables.itemsById.get(row.itemId);
    if (!item) throw appError('INTERNAL_ERROR', '装备模板不存在');
    const factor = 1 + (item.enhanceGrowthPct / 100) * row.enhanceLevel;
    copperGained = Math.max(1, Math.floor((item.basePrice * factor * cfg.sellRatePct) / 100));
    quantitySold = 1;
    soldItemId = row.itemId;
    soldBasePrice = item.basePrice;
    await repos.p5.equipment.remove(playerId, row.id);
  }
  await applyRewards(repos, tables, playerId, [{ type: 'COPPER', amount: copperGained }], now);
  // WP7 回购：出售给坊市的道具/装备登记折价回购窗口（卖出返 40%，24 小时内可按原价 60% 回购）。
  if (soldBasePrice > 0) {
    await repos.wp7.buyback.insert({
      id: randomUUID(),
      playerId,
      itemId: soldItemId,
      quantity: quantitySold,
      paidCopper: copperGained,
      backPrice: calcBuybackPrice(soldBasePrice, quantitySold),
      soldAt: now,
      expiresAt: now + WP7_BUYBACK_WINDOW_MS,
      boughtBackAt: null,
    });
  }
  const stateAfter = await settle(repos, tables, playerId, now);
  const [invRows, equipment] = await Promise.all([repos.inventory.listByPlayer(playerId), listEquipmentViews(repos, tables, playerId)]);
  const items: InventoryItemState[] = invRows.map((row) => ({ id: row.id, itemId: row.itemId, quantity: row.quantity, enhanceLevel: row.enhanceLevel, extraStats: parseEquipmentJson(row.extraStatsJson) }));
  return { kind: body.kind, targetId: body.targetId, quantitySold, copperGained, items, equipment, playerState: stateAfter };
}

/* ------------------------------ 护符 -------------------------------------- */

export function toAmuletViews(rows: readonly PlayerAmuletRow[]) {
  return rows.map((row) => ({ id: row.id, amuletId: row.amuletId, equippedHeroId: row.equippedHeroId ?? null }));
}

export async function listAmulets(repos: Repositories, playerId: string): Promise<AmuletsResponse> {
  return { owned: toAmuletViews(await repos.p5.amulets.listByPlayer(playerId)) };
}

export async function equipAmulet(repos: Repositories, tables: LoadedTables, playerId: string, heroId: string, amuletInstanceId: string | null, now: number): Promise<AmuletEquipResponse> {
  await settle(repos, tables, playerId, now);
  const hero = await requireOwnedHero(repos, playerId, heroId);
  const rows = await repos.p5.amulets.listByPlayer(playerId);
  const target = amuletInstanceId !== null ? rows.find((row) => row.id === amuletInstanceId) : null;
  if (amuletInstanceId !== null) {
    if (!target) throw appError('NOT_FOUND', '护符实例不存在', { amuletInstanceId });
    if (!findAmuletRow(tables.gameConfig, target.amuletId)) throw appError('INTERNAL_ERROR', '护符模板无效');
  }
  // 先卸下该武将当前护符
  for (const row of rows) {
    if (row.equippedHeroId === heroId) {
      await repos.p5.amulets.update(playerId, row.id, { equippedHeroId: null });
      row.equippedHeroId = null;
    }
  }
  if (target) {
    // 若该护符原由其他武将穿戴，同步清空原持有武将的 amuletId，防止多武将重复生效
    if (target.equippedHeroId && target.equippedHeroId !== heroId) {
      await repos.heroes.update(target.equippedHeroId, { amuletId: null, updatedAt: now });
    }
    await repos.p5.amulets.update(playerId, target.id, { equippedHeroId: heroId });
    target.equippedHeroId = heroId;
    await repos.heroes.update(heroId, { amuletId: target.amuletId, updatedAt: now });
  } else {
    await repos.heroes.update(heroId, { amuletId: null, updatedAt: now });
  }
  const stateAfter = await settle(repos, tables, playerId, now);
  const heroState = stateAfter.heroes.find((row) => row.id === hero.id);
  if (!heroState) throw appError('INTERNAL_ERROR', '护符操作后的武将未出现在玩家快照中');
  return { hero: heroState, owned: toAmuletViews(await repos.p5.amulets.listByPlayer(playerId)), playerState: stateAfter };
}

/* ------------------------------ 灵兽 -------------------------------------- */

export async function listFairies(repos: Repositories, tables: LoadedTables, playerId: string): Promise<FairiesResponse> {
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return { fairyId: player.fairyId ?? null, unlockedIds: tables.gameConfig.fairies.filter((row) => player.level >= row.requiredPlayerLevel).map((row) => row.id) };
}

export async function deployFairy(repos: Repositories, tables: LoadedTables, playerId: string, fairyId: string | null, now: number): Promise<FairyDeployResponse> {
  await settle(repos, tables, playerId, now);
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  let aura: Affix[] = [];
  if (fairyId !== null) {
    const fairy = findFairyRow(tables.gameConfig, fairyId);
    if (!fairy) throw appError('NOT_FOUND', `未找到灵兽: ${fairyId}`, { fairyId });
    if (player.level < fairy.requiredPlayerLevel) {
      throw appError('PREREQUISITE_NOT_MET', `主公等级达到 ${fairy.requiredPlayerLevel} 级方可契约 ${fairy.name}`, { requiredLevel: fairy.requiredPlayerLevel, level: player.level });
    }
    aura = fairy.aura.map((bonus) => ({ stat: bonus.stat, value: bonus.value }));
  }
  await repos.players.update(playerId, { fairyId, updatedAt: now });
  const stateAfter = await settle(repos, tables, playerId, now);
  return { fairyId, aura, playerState: stateAfter };
}

/* ------------------------------ 星灵 / 科技 ------------------------------- */

function parseLevelMap(raw: string | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isFinite(value)) out[key] = Math.min(1000, Math.max(0, Math.floor(value)));
    }
    return out;
  } catch {
    return {};
  }
}

export async function activateStarSpirit(repos: Repositories, tables: LoadedTables, playerId: string, nodeId: string, now: number): Promise<StarSpiritActivateResponse> {
  await settle(repos, tables, playerId, now);
  const def = tables.starSpiritsById.get(nodeId);
  if (!def) throw appError('NOT_FOUND', `未找到星灵节点: ${nodeId}`, { nodeId });
  const row = await repos.p5.growth.getTechSpirit(playerId);
  const techLevels = parseLevelMap(row?.techLevelsJson);
  const nodes = parseLevelMap(row?.starSpiritNodesJson);
  const current = nodes[nodeId] ?? 0;
  if (current >= def.maxLevel) throw appError('PREREQUISITE_NOT_MET', `${def.name} 已达最高等级 ${def.maxLevel}`, { nodeId, maxLevel: def.maxLevel });
  if (def.prerequisiteId && (nodes[def.prerequisiteId] ?? 0) < 1) {
    throw appError('PREREQUISITE_NOT_MET', `需先点亮前置星灵节点 ${def.prerequisiteId}`, { prerequisiteId: def.prerequisiteId });
  }
  const nextDef = def.levels[current]!;
  const cost: Reward[] = [{ type: 'SPIRIT', amount: nextDef.spiritCost }];
  await chargeRewards(repos, playerId, cost, now, {
    productKind: 'star_spirit_activate',
    productRefId: nodeId,
  });
  nodes[nodeId] = current + 1;
  await repos.p5.growth.upsertTechSpirit(playerId, JSON.stringify(techLevels), JSON.stringify(nodes), now);
  await syncMainHeroProgression(repos, playerId, now);
  const stateAfter = await settle(repos, tables, playerId, now);
  return { nodeId, level: current + 1, bonuses: nextDef.bonuses.map((bonus) => ({ stat: bonus.stat, value: bonus.value })), cost, playerState: stateAfter };
}

export async function researchTech(repos: Repositories, tables: LoadedTables, playerId: string, techId: string, now: number): Promise<TechResearchResponse> {
  await settle(repos, tables, playerId, now);
  const def = tables.techById.get(techId);
  if (!def) throw appError('NOT_FOUND', `未找到科技: ${techId}`, { techId });
  const row = await repos.p5.growth.getTechSpirit(playerId);
  const techLevels = parseLevelMap(row?.techLevelsJson);
  const nodes = parseLevelMap(row?.starSpiritNodesJson);
  const current = techLevels[techId] ?? 0;
  if (current >= def.maxLevel) throw appError('PREREQUISITE_NOT_MET', `${def.name} 已达最高等级 ${def.maxLevel}`, { techId, maxLevel: def.maxLevel });
  if (def.prerequisiteId && (techLevels[def.prerequisiteId] ?? 0) < 1) {
    throw appError('PREREQUISITE_NOT_MET', `需先研习前置科技 ${def.prerequisiteId}`, { prerequisiteId: def.prerequisiteId });
  }
  const nextDef = def.levels[current]!;
  const buildings = await repos.buildings.listByPlayer(playerId);
  const mainHallLevel = buildings.find((b) => b.buildingType === 'MAIN_HALL')?.level ?? 1;
  if (mainHallLevel < nextDef.requiredMainHallLevel) {
    throw appError('PREREQUISITE_NOT_MET', `主殿达到 ${nextDef.requiredMainHallLevel} 级方可研习`, { requiredMainHallLevel: nextDef.requiredMainHallLevel, mainHallLevel });
  }
  const cost: Reward[] = [{ type: 'COPPER', amount: nextDef.copperCost }];
  await chargeRewards(repos, playerId, cost, now, {
    productKind: 'tech_research',
    productRefId: techId,
  });
  techLevels[techId] = current + 1;
  await repos.p5.growth.upsertTechSpirit(playerId, JSON.stringify(techLevels), JSON.stringify(nodes), now);
  const stateAfter = await settle(repos, tables, playerId, now);
  return { techId, level: current + 1, maxLevel: def.maxLevel, bonusKind: def.bonusKind, bonusValuePct: (current + 1) * def.valuePerLevel, cost, playerState: stateAfter };
}

/* ------------------------------ 内部复用导出 ------------------------------ */

export function formationRowFromSlots(playerId: string, formation: readonly { slot: number; heroId: string }[], now: number): PlayerFormationRow {
  const slots: (string | null)[] = Array.from({ length: 9 }, () => null);
  for (const item of formation) slots[item.slot] = item.heroId;
  return syntheticFormationRow(playerId, slots, now) as PlayerFormationRow;
}

export { emptyTechSpiritState, parseTechSpiritRow };
export type { PlayerAmuletRow, PlayerEquipmentRow, ArenaClaimRow, PlayerTechSpiritRow, BuildingEffectSummary, TechSpiritState };
