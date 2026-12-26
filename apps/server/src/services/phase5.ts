/**
 * Phase 5 养成服务：聚贤馆招募、武将升级/升星/图鉴、装备全链路、护符、星灵、科技、灵兽。
 * 所有函数都在路由层的事务中执行，先 settle 再结算，最后再次 settle 返回权威快照。
 */
import { randomUUID } from 'node:crypto';
import {
  QUALITIES,
  WP7_BUYBACK_WINDOW_MS,
  calcBuybackPrice,
  findRecruitPool,
  createSeededRng,
  computeHeroCombatPower,
  computeHeroStats,
  type Affix,
  type CodexEntry,
  type CodexResponse,
  type FragmentState,
  type HeroAscendResponse,
  type HeroLevelUpResponse,
  type InventoryItemState,
  type InventoryViewResponse,
  type PlayerStateResponse,
  type Quality,
  type RecruitResponse,
  type Reward,
  type SellResponse,
  type StarSpiritActivateResponse,
  type TechResearchResponse,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import { syncMainHeroProgression } from './main-hero.js';
import type {
  ArenaClaimRow,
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

/* ------------------------------ 背包（道具栏） ---------------------------- */

export function sortInventory(items: InventoryItemState[], by: 'QUALITY' | 'CATEGORY' | 'QUANTITY'): { items: InventoryItemState[]; orderKey: string } {
  const sortedItems = [...items].sort((a, b) => {
    if (by === 'CATEGORY') return a.itemId.localeCompare(b.itemId) || a.id - b.id;
    if (by === 'QUANTITY') return b.quantity - a.quantity || a.id - b.id;
    return b.quantity - a.quantity || a.itemId.localeCompare(b.itemId);
  });
  return { items: sortedItems, orderKey: by };
}

function toInventoryItemStates(rows: readonly { id: number; itemId: string; quantity: number; enhanceLevel: number; extraStatsJson: string }[]): InventoryItemState[] {
  return rows.map((row) => ({ id: row.id, itemId: row.itemId, quantity: row.quantity, enhanceLevel: row.enhanceLevel, extraStats: parseEquipmentJson(row.extraStatsJson) }));
}

export async function getInventoryView(repos: Repositories, tables: LoadedTables, playerId: string, by: 'QUALITY' | 'CATEGORY' | 'QUANTITY', now: number): Promise<InventoryViewResponse> {
  await settle(repos, tables, playerId, now);
  const items = await repos.inventory.listByPlayer(playerId);
  return sortInventory(toInventoryItemStates(items), by);
}

/** 道具栏出售（仅 ITEM）：登记 WP7 坊市折价回购窗口；旧 4 槽装备实例已下线，EQUIPMENT 一律拒绝。 */
export async function sellFromInventory(repos: Repositories, tables: LoadedTables, playerId: string, body: { kind: 'ITEM' | 'EQUIPMENT'; targetId: string; quantity?: number }, now: number): Promise<SellResponse> {
  await settle(repos, tables, playerId, now);
  const cfg = tables.gameConfig.equipment;
  if (body.kind !== 'ITEM') throw appError('VALIDATION_ERROR', '旧 4 槽装备实例已下线，装备请使用炼器阁（WP10）');
  const row = await repos.inventory.findByPlayerItem(playerId, body.targetId, 0);
  if (!row || row.quantity <= 0) throw appError('NOT_FOUND', '背包中没有该道具', { itemId: body.targetId });
  const item = tables.itemsById.get(body.targetId);
  if (!item) throw appError('INTERNAL_ERROR', '道具模板不存在');
  if (item.category === 'EQUIPMENT') throw appError('VALIDATION_ERROR', '旧装备模板已下线，请使用炼器阁（WP10）');
  const qty = body.quantity ?? 1;
  if (qty > row.quantity) throw appError(
'VALIDATION_ERROR'
, `出售数量超过持有数量（持有 ${row.quantity}）`, { available: row.quantity });
  const copperGained = Math.max(1, Math.floor((item.basePrice * cfg.sellRatePct) / 100)) * qty;
  if (row.quantity - qty <= 0) await repos.p5.growth.deleteInventoryRow(playerId, row.id);
  else await repos.p5.growth.updateInventoryQuantity(playerId, row.id, row.quantity - qty, now);
  await applyRewards(repos, tables, playerId, [{ type: 'COPPER', amount: copperGained }], now);
  // WP7 回购：出售给坊市的道具登记折价回购窗口（卖出返 40%，24 小时内可按原价 60% 回购）。
  if (item.basePrice > 0) {
    await repos.wp7.buyback.insert({
      id: randomUUID(),
      playerId,
      itemId: body.targetId,
      quantity: qty,
      paidCopper: copperGained,
      backPrice: calcBuybackPrice(item.basePrice, qty),
      soldAt: now,
      expiresAt: now + WP7_BUYBACK_WINDOW_MS,
      boughtBackAt: null,
    });
  }
  const stateAfter = await settle(repos, tables, playerId, now);
  const invRows = await repos.inventory.listByPlayer(playerId);
  return { kind: body.kind, targetId: body.targetId, quantitySold: qty, copperGained, items: toInventoryItemStates(invRows), playerState: stateAfter };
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
export type { PlayerEquipmentRow, ArenaClaimRow, PlayerTechSpiritRow, BuildingEffectSummary, TechSpiritState };
