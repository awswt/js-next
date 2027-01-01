/**
 * Phase 9.5 WP7 权威服务端逻辑：多商店 / 神秘商店 / 兑换商店 / 回购 /
 * 招财（金币→铜钱）/ 仓库扩容 / VIP 权益。
 *
 * 约定：
 * - 所有写操作都在 `withTransaction` 中先锁定玩家行，再校验幂等 requestId；
 * - 扣费、发奖、限额计数器与购买账本同一事务提交，防并发重复领取；
 * - 随机结果一律来自 `ctx.nextSeed()`（可复现 + 持久化 rollSeed），不使用 Math.random；
 * - 无任何充值/支付逻辑：VIP 等级由 player.vipGrowth（签到/CDK/免费玩法来源）推导。
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  INITIAL_MAIN_HERO_DIVINE_SOUL,
  INITIAL_MAIN_HERO_PRACTICE,
  MYSTERY_DAILY_REFRESH_LIMIT,
  MYSTERY_SPECIAL_STOCK_SIZE,
  MYSTERY_STOCK_SIZE,
  WEALTH_EXCHANGE_BASE_COPPER,
  WEALTH_EXCHANGE_BASE_CRIT_CHANCE,
  WEALTH_EXCHANGE_GOLD_COST,
  WEALTH_EXCHANGE_MODE2_CRIT_CHANCE,
  WP7_BUYBACK_WINDOW_MS,
  WP7_DEPOT_BASE_SLOTS,
  WP7_DEPOT_SLOTS_PER_TIER,
  Wave6cBlackMarketStateSchema,
  Wp7BuyResponseSchema,
  Wp7BuybackResponseSchema,
  Wp7DepotExpandResponseSchema,
  Wp7ShopActionResponseSchema,
  Wp7TablesDataSchema,
  Wp7WealthExchangeResponseSchema,
  calcBuybackPrice,
  calcDepotSlots,
  calcWealthExchange,
  createSeededRng,
  mysterySpecialDayOffsetForTime,
  parseWp10InstanceCurrencyId,
  resolveActiveMysterySpecialDay,
  resolveNextMysterySpecialDay,
  resolveTreasureCost,
  resolveTreasureReward,
  rollMysteryStock,
  rollSpecialStock,
  type Reward,
  type Wp7BuyRequest,
  type Wp7BuyResponse,
  type Wp7BuybackEntry,
  type Wp7BuybackListResponse,
  type Wp7BuybackRequest,
  type Wp7BuybackResponse,
  type Wp7DepotExpandResponse,
  type Wp7DepotStateResponse,
  type Wp7DepotTier,
  type Wp7MysteryRefreshRequest,
  type Wp7MysteryShopItemTemplate,
  type Wp7MysteryShopSpecialDay,
  type Wp7MysteryShopSpecialItemTemplate,
  type Wp7MysteryStateView,
  type Wp7RewardGrantView,
  type Wp7ShopActionResponse,
  type Wp7ShopCatalogResponse,
  type Wp7ShopOfferView,
  type Wp7ShopType,
  type Wp7TablesData,
  type Wp7VipPrivilegeRow,
  type Wp7VipPrivilegesResponse,
  type Wp7WalletSnapshot,
  type Wp7WealthExchangeResponse,
  type Wp7WealthExchangeState,
  type Wave6cBlackMarketOffer,
  type Wave6cBlackMarketState,
  type Wave6cPatrolConfig,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import type { PlayerRow, Wp7ShopPurchaseRow } from '../db/schema.js';
import { appError } from '../lib/errors.js';
import { applyRewards } from './rewards.js';
import { loadWave6cPatrolConfig } from './wp12-content.js';
import { recordQuestEvent } from './quests.js';

type MysteryTemplateRow = Wp7MysteryShopItemTemplate;
type MysterySpecialTemplateRow = Wp7MysteryShopSpecialItemTemplate;
type MysterySpecialDayRow = Wp7MysteryShopSpecialDay;

const DEFAULT_WP7_TABLES_PATH = path.resolve(SERVER_ROOT, '../../data/tables/seed/wp7-shops-economy.json');
const tablesCache = new Map<string, Wp7TablesData>();

export async function loadWp7Tables(tablesDir?: string): Promise<Wp7TablesData> {
  const envPath = process.env.WP7_TABLES_FILE?.trim();
  const candidate = tablesDir ? path.join(tablesDir, 'wp7-shops-economy.json') : null;
  const resolved = envPath
    ? path.resolve(envPath)
    : candidate && existsSync(candidate)
      ? candidate
      : DEFAULT_WP7_TABLES_PATH;
  const cached = tablesCache.get(resolved);
  if (cached) return cached;
  const raw = await readFile(resolved, 'utf8');
  const parsed = Wp7TablesDataSchema.parse(JSON.parse(raw) as unknown);
  tablesCache.set(resolved, parsed);
  return parsed;
}

function utcDateKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/* -------------------------------------------------------------------------- */
/* 1. 钱包与奖励/扣费底层                                                       */
/* -------------------------------------------------------------------------- */

async function readHeroCurrencies(
  repos: Repositories,
  playerId: string,
): Promise<{ practice: number; divineSoul: number }> {
  const row = await repos.mainHero.getCurrencies(playerId);
  return {
    practice: row?.practice ?? INITIAL_MAIN_HERO_PRACTICE,
    divineSoul: row?.divineSoul ?? INITIAL_MAIN_HERO_DIVINE_SOUL,
  };
}

async function buildWalletSnapshot(
  ctx: AppContext,
  repos: Repositories,
  playerId: string,
  knownPlayer?: PlayerRow,
): Promise<Wp7WalletSnapshot> {
  const player = knownPlayer ?? (await repos.players.findById(playerId));
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const heroCurrencies = await readHeroCurrencies(repos, playerId);
  const currencies = await repos.wp7.currencies.listByPlayer(playerId);
  const sortedCurrencies: Record<string, number> = {};
  for (const key of Object.keys(currencies).sort()) sortedCurrencies[key] = currencies[key] ?? 0;
  return {
    level: Math.max(1, player.level),
    vipLevel: ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth),
    vipGrowth: player.vipGrowth,
    copper: Math.max(0, player.copper),
    gold: Math.max(0, player.gold),
    spirit: Math.max(0, player.spirit),
    stamina: Math.max(0, player.stamina),
    maxStamina: Math.max(1, player.maxStamina),
    friendship: Math.max(0, player.friendship),
    exp: Math.max(0, player.exp),
    practice: heroCurrencies.practice,
    divineSoul: heroCurrencies.divineSoul,
    currencies: sortedCurrencies,
  };
}

/** 在同一事务内把 WP7 奖励发放到对应资产（资源/经验/战魂/圣魂/货币/道具）。 */
async function applyGrants(
  exec: DbExecutor,
  repos: Repositories,
  ctx: AppContext,
  playerId: string,
  grants: readonly Wp7RewardGrantView[],
  now: number,
): Promise<void> {
  const rewardList: Reward[] = [];
  let practiceDelta = 0;
  let divineDelta = 0;
  const currencyDeltas = new Map<string, number>();
  for (const grant of grants) {
    if (grant.amount <= 0) continue;
    switch (grant.kind) {
      case 'COPPER':
        rewardList.push({ type: 'COPPER', amount: grant.amount });
        break;
      case 'GOLD':
        rewardList.push({ type: 'GOLD', amount: grant.amount });
        break;
      case 'SPIRIT':
        rewardList.push({ type: 'SPIRIT', amount: grant.amount });
        break;
      case 'STAMINA':
        rewardList.push({ type: 'STAMINA', amount: grant.amount });
        break;
      case 'FRIENDSHIP':
        rewardList.push({ type: 'FRIENDSHIP', amount: grant.amount });
        break;
      case 'PLAYER_EXP':
        rewardList.push({ type: 'PLAYER_EXP', amount: grant.amount });
        break;
      case 'PRACTICE':
        practiceDelta += grant.amount;
        break;
      case 'DIVINE_SOUL':
        divineDelta += grant.amount;
        break;
      case 'CURRENCY':
        if (parseWp10InstanceCurrencyId(grant.key)) {
          // Ch.03：实例类奖励（装备/护符/法宝/宝石/符石）交给 applyRewards 落成 wp10 实体实例。
          rewardList.push({
            type: 'CURRENCY',
            currencyId: grant.key,
            currencyLabel: grant.label,
            amount: grant.amount,
          });
        } else {
          currencyDeltas.set(grant.key, (currencyDeltas.get(grant.key) ?? 0) + grant.amount);
        }
        break;
      case 'ITEM':
        if (ctx.tables.itemsById.has(grant.key)) {
          rewardList.push({ type: 'ITEM', itemId: grant.key, amount: grant.amount });
        }
        break;
      default:
        break;
    }
  }
  if (rewardList.length > 0) {
    await applyRewards(repos, ctx.tables, playerId, rewardList, now, ctx.vipConfig);
  }
  if (practiceDelta !== 0 || divineDelta !== 0) {
    const current = await readHeroCurrencies(repos, playerId);
    await repos.mainHero.upsertCurrencies(
      playerId,
      current.practice + practiceDelta,
      current.divineSoul + divineDelta,
      now,
    );
  }
  for (const [key, delta] of currencyDeltas) {
    await repos.wp7.currencies.add(playerId, key, delta, now);
  }
}

/** 扣费（同一事务内）：不足时抛 INSUFFICIENT_RESOURCES，整个事务回滚。 */
async function deductCosts(
  exec: DbExecutor,
  repos: Repositories,
  player: PlayerRow,
  costs: readonly Wp7RewardGrantView[],
  now: number,
  consumeMeta?: {
    productKind: string;
    productRefId: string;
    idempotencyKey: string;
  },
): Promise<void> {
  let copper = player.copper;
  let gold = player.gold;
  let spirit = player.spirit;
  let stamina = player.stamina;
  let friendship = player.friendship;
  let exp = player.exp;
  let practiceSpend = 0;
  let divineSpend = 0;
  let goldSpent = 0;
  const currencySpends: Wp7RewardGrantView[] = [];
  const itemSpends: Wp7RewardGrantView[] = [];

  for (const cost of costs) {
    switch (cost.kind) {
      case 'COPPER':
        copper -= cost.amount;
        if (copper < 0) {
          throw appError('INSUFFICIENT_RESOURCES', `铜钱不足（需要 ${cost.amount}，当前 ${player.copper}）`);
        }
        break;
      case 'GOLD':
        gold -= cost.amount;
        goldSpent += cost.amount;
        if (gold < 0) {
          throw appError('INSUFFICIENT_RESOURCES', `金币不足（需要 ${cost.amount}，当前 ${player.gold}）`);
        }
        break;
      case 'SPIRIT':
        spirit -= cost.amount;
        if (spirit < 0) {
          throw appError('INSUFFICIENT_RESOURCES', `灵气不足（需要 ${cost.amount}，当前 ${player.spirit}）`);
        }
        break;
      case 'STAMINA':
        stamina -= cost.amount;
        if (stamina < 0) {
          throw appError('INSUFFICIENT_RESOURCES', `体力不足（需要 ${cost.amount}，当前 ${player.stamina}）`);
        }
        break;
      case 'FRIENDSHIP':
        friendship -= cost.amount;
        if (friendship < 0) {
          throw appError('INSUFFICIENT_RESOURCES', `友情点不足（需要 ${cost.amount}，当前 ${player.friendship}）`);
        }
        break;
      case 'PLAYER_EXP':
        exp -= cost.amount;
        if (exp < 0) {
          throw appError('INSUFFICIENT_RESOURCES', `经验不足（需要 ${cost.amount}，当前 ${player.exp}）`);
        }
        break;
      case 'PRACTICE':
        practiceSpend += cost.amount;
        break;
      case 'DIVINE_SOUL':
        divineSpend += cost.amount;
        break;
      case 'CURRENCY':
        if (parseWp10InstanceCurrencyId(cost.key)) {
          throw appError('SHOP_ITEM_UNAVAILABLE', `实例类奖励「${cost.label}」不可作为货币支付`);
        }
        currencySpends.push(cost);
        break;
      case 'ITEM':
        itemSpends.push(cost);
        break;
      default:
        throw appError('SHOP_ITEM_UNAVAILABLE', `不支持的支付类型：${String(cost.kind)}`);
    }
  }

  if (
    copper !== player.copper ||
    gold !== player.gold ||
    spirit !== player.spirit ||
    stamina !== player.stamina ||
    friendship !== player.friendship ||
    exp !== player.exp
  ) {
    await repos.players.update(player.id, { copper, gold, spirit, stamina, friendship, exp, updatedAt: now });
  }

  if (practiceSpend > 0 || divineSpend > 0) {
    const current = await readHeroCurrencies(repos, player.id);
    if (current.practice < practiceSpend) {
      throw appError('INSUFFICIENT_RESOURCES', `战魂不足（需要 ${practiceSpend}，当前 ${current.practice}）`);
    }
    if (current.divineSoul < divineSpend) {
      throw appError('INSUFFICIENT_RESOURCES', `圣魂不足（需要 ${divineSpend}，当前 ${current.divineSoul}）`);
    }
    await repos.mainHero.upsertCurrencies(
      player.id,
      current.practice - practiceSpend,
      current.divineSoul - divineSpend,
      now,
    );
  }

  for (const spend of currencySpends) {
    const ok = await repos.wp7.currencies.trySpend(player.id, spend.key, spend.amount, now);
    if (!ok) {
      const current = await repos.wp7.currencies.get(player.id, spend.key);
      throw appError('INSUFFICIENT_RESOURCES', `${spend.label}不足（需要 ${spend.amount}，当前 ${current}）`);
    }
  }

  for (const spend of itemSpends) {
    const row = await repos.inventory.findByPlayerItem(player.id, spend.key, 0);
    if (!row || row.quantity < spend.amount) {
      throw appError('INSUFFICIENT_RESOURCES', `${spend.label}不足（需要 ${spend.amount}）`);
    }
    if (row.quantity - spend.amount <= 0) {
      await repos.p5.growth.deleteInventoryRow(player.id, row.id);
    } else {
      await repos.p5.growth.updateInventoryQuantity(player.id, row.id, row.quantity - spend.amount, now);
    }
  }
  if (goldSpent > 0) {
    await repos.p97Consume.recordGold(player.id, {
      amount: goldSpent,
      productKind: consumeMeta?.productKind ?? 'wp7_shop',
      productRefId: consumeMeta?.productRefId ?? '',
      idempotencyKey:
        consumeMeta?.idempotencyKey ?? `p97-consume:wp7:${randomUUID()}`,
      now,
    });
  }
  void exec;
}

/** 在给定余额下，一组支付项最多能买多少份（上限 99）。 */
async function maxAffordableQuantity(
  repos: Repositories,
  player: PlayerRow,
  costs: readonly Wp7RewardGrantView[],
): Promise<number> {
  const hero = await readHeroCurrencies(repos, player.id);
  const wallet = await repos.wp7.currencies.listByPlayer(player.id);
  let best = 99;
  for (const cost of costs) {
    let available = 0;
    switch (cost.kind) {
      case 'COPPER':
        available = player.copper;
        break;
      case 'GOLD':
        available = player.gold;
        break;
      case 'SPIRIT':
        available = player.spirit;
        break;
      case 'STAMINA':
        available = player.stamina;
        break;
      case 'FRIENDSHIP':
        available = player.friendship;
        break;
      case 'PLAYER_EXP':
        available = player.exp;
        break;
      case 'PRACTICE':
        available = hero.practice;
        break;
      case 'DIVINE_SOUL':
        available = hero.divineSoul;
        break;
      case 'CURRENCY':
        available = wallet[cost.key] ?? 0;
        break;
      case 'ITEM': {
        const row = await repos.inventory.findByPlayerItem(player.id, cost.key, 0);
        available = row?.quantity ?? 0;
        break;
      }
      default:
        return 0;
    }
    best = Math.min(best, Math.floor(available / Math.max(1, cost.amount)));
    if (best <= 0) return 0;
  }
  return Math.max(0, best);
}

function multiplyGrants(grants: readonly Wp7RewardGrantView[], quantity: number): Wp7RewardGrantView[] {
  return grants.map((grant) => ({ ...grant, amount: grant.amount * quantity }));
}

function parseStoredResult<T>(row: Wp7ShopPurchaseRow, schema: z.ZodType<T>): T {
  let raw: unknown;
  try {
    raw = JSON.parse(row.resultJson) as unknown;
  } catch {
    throw appError('INTERNAL_ERROR', '幂等记录损坏，无法重放结果');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw appError('INTERNAL_ERROR', '幂等记录结构非法，无法重放结果');
  return parsed.data;
}

interface PurchaseRecordInput {
  id: string;
  playerId: string;
  requestId: string;
  shopType: string;
  offerId: string;
  quantity: number;
  cost: Wp7RewardGrantView[];
  rewards: Wp7RewardGrantView[];
  result: unknown;
  dateKey: string;
  now: number;
}

async function recordPurchase(repos: Repositories, input: PurchaseRecordInput): Promise<void> {
  await repos.wp7.purchases.insert({
    id: input.id,
    playerId: input.playerId,
    requestId: input.requestId,
    shopType: input.shopType,
    offerId: input.offerId,
    quantity: input.quantity,
    costJson: JSON.stringify(input.cost),
    rewardsJson: JSON.stringify(input.rewards),
    resultJson: JSON.stringify(input.result),
    dateKey: input.dateKey,
    createdAt: input.now,
  });
}

/* -------------------------------------------------------------------------- */
/* 2. 商品草稿 / 装饰（等级·VIP·限额·未映射模板标注）                            */
/* -------------------------------------------------------------------------- */

type TreasureLabelMap = Map<number, string>;

function buildTreasureLabels(seed: Wp7TablesData): TreasureLabelMap {
  const map: TreasureLabelMap = new Map();
  for (const row of seed.treasureTypes) {
    map.set(row.id, row.desc?.trim() || row.name);
  }
  return map;
}

function describeTreasure(type: number | undefined, labels: TreasureLabelMap): string {
  if (type === undefined) return '未知奖励';
  const label = labels.get(type);
  return label ? `${label} #${type}` : `原版宝藏 #${type}`;
}

interface MappedReward {
  grants: Wp7RewardGrantView[];
  ok: boolean;
  reason?: string;
}

function mapRewardForOffer(
  treasureType: number | undefined,
  amount: number,
  labels: TreasureLabelMap,
  param0?: number,
): MappedReward {
  const safeAmount = Math.max(1, Math.floor(amount));
  if (treasureType === undefined) {
    return {
      grants: [{ kind: 'CURRENCY', key: 'legacy_unknown', label: '未知原版奖励（未映射）', amount: safeAmount }],
      ok: false,
      reason: '原版商品缺少宝藏类型，无法映射到重制版奖励',
    };
  }
  const resolved = resolveTreasureReward(treasureType, safeAmount, param0);
  if (resolved.ok) {
    return { grants: [{ ...resolved.grant }], ok: true };
  }
  return {
    grants: [
      {
        kind: 'CURRENCY',
        key: `legacy_${treasureType}`,
        label: `${describeTreasure(treasureType, labels)}（未映射）`,
        amount: safeAmount,
      },
    ],
    ok: false,
    reason: resolved.reason,
  };
}

interface MappedCost {
  grants: Wp7RewardGrantView[];
  ok: boolean;
  reason?: string;
}

function mapCostForOffer(
  treasureType: number | undefined,
  amount: number,
  labels: TreasureLabelMap,
): MappedCost {
  const safeAmount = Math.max(1, Math.floor(amount));
  if (treasureType === undefined) {
    return {
      grants: [{ kind: 'CURRENCY', key: 'legacy_unknown', label: '未知原版货币（未映射）', amount: safeAmount }],
      ok: false,
      reason: '原版商品缺少支付货币类型',
    };
  }
  const resolved = resolveTreasureCost(treasureType, safeAmount);
  if (resolved.ok) return { grants: [{ ...resolved.grant }], ok: true };
  return {
    grants: [
      {
        kind: 'CURRENCY',
        key: `legacy_${treasureType}`,
        label: `${describeTreasure(treasureType, labels)}（未映射）`,
        amount: safeAmount,
      },
    ],
    ok: false,
    reason: resolved.reason,
  };
}

function stripColorTags(text: string): string {
  return text.replace(/#c=[0-9a-fA-F]+/g, '').trim();
}

function formatGrantText(grant: Wp7RewardGrantView): string {
  return `${grant.label} ×${grant.amount}`;
}

function formatGrantList(grants: readonly Wp7RewardGrantView[]): string {
  return grants.map(formatGrantText).join(' + ');
}

interface OfferDraft {
  offerId: string;
  shopType: Wp7ShopType;
  name: string;
  description?: string;
  icon?: string;
  quality?: number;
  rewards: Wp7RewardGrantView[];
  costOptions: Wp7RewardGrantView[][];
  costOptionReasons: Array<string | undefined>;
  mappingAvailable: boolean;
  mappingReason?: string;
  requiredLevel?: number;
  requiredVipLevel?: number;
  maxVipLevel?: number;
  dailyLimit: number | null;
  wave?: number;
  templateId?: number;
  specialDayOffset?: number;
  /** 神秘商店已购状态（不入每日计数器） */
  purchasedOverride?: boolean;
}

function decorateOffer(
  draft: OfferDraft,
  player: PlayerRow,
  vipLevel: number,
  counters: ReadonlyMap<string, number>,
): Wp7ShopOfferView {
  const counterKey = `limit:${draft.shopType}:${draft.offerId}`;
  const purchasedToday = draft.purchasedOverride ? 1 : (counters.get(counterKey) ?? 0);
  const remainingToday =
    draft.dailyLimit === null ? null : Math.max(0, draft.dailyLimit - purchasedToday);

  let requirementReason: string | undefined;
  if (draft.requiredLevel !== undefined && player.level < draft.requiredLevel) {
    requirementReason = `需要主公等级 Lv.${draft.requiredLevel}`;
  } else if (draft.requiredVipLevel !== undefined && vipLevel < draft.requiredVipLevel) {
    requirementReason = `需要仙缘 VIP ${draft.requiredVipLevel}`;
  } else if (draft.maxVipLevel !== undefined && vipLevel > draft.maxVipLevel) {
    requirementReason = `仙缘等级超过该商品上限 VIP ${draft.maxVipLevel}`;
  }

  const limitReason = draft.purchasedOverride
    ? '该神秘商品本周期已购买'
    : remainingToday !== null && remainingToday <= 0
      ? '今日已达购买上限'
      : undefined;
  const unavailableReason = draft.mappingReason ?? requirementReason ?? limitReason;
  const available = draft.mappingAvailable && requirementReason === undefined && limitReason === undefined;

  const offer: Wp7ShopOfferView = {
    offerId: draft.offerId,
    shopType: draft.shopType,
    name: draft.name,
    rewards: draft.rewards,
    costOptions: draft.costOptions,
    available,
    dailyLimit: draft.dailyLimit,
    purchasedToday,
    remainingToday,
  };
  if (draft.description !== undefined && draft.description.length > 0) offer.description = draft.description;
  if (draft.icon !== undefined && draft.icon.length > 0) offer.icon = draft.icon;
  if (draft.quality !== undefined) offer.quality = draft.quality;
  if (unavailableReason !== undefined) offer.unavailableReason = unavailableReason;
  if (draft.requiredLevel !== undefined) offer.requiredLevel = draft.requiredLevel;
  if (draft.requiredVipLevel !== undefined && draft.requiredVipLevel > 0) {
    offer.requiredVipLevel = draft.requiredVipLevel;
  }
  if (draft.maxVipLevel !== undefined) offer.maxVipLevel = draft.maxVipLevel;
  if (draft.wave !== undefined) offer.wave = draft.wave;
  if (draft.templateId !== undefined) offer.templateId = draft.templateId;
  if (draft.specialDayOffset !== undefined) offer.specialDayOffset = draft.specialDayOffset;
  return offer;
}

function buildShopDrafts(seed: Wp7TablesData, shopType: Exclude<Wp7ShopType, 'mystery'>, labels: TreasureLabelMap): OfferDraft[] {
  switch (shopType) {
    case 'market':
    case 'diamond': {
      const wantedDiamond = shopType === 'diamond';
      return seed.shops
        .filter((row) => {
          const isDiamond = row.category !== undefined && row.category >= 100;
          return wantedDiamond ? isDiamond : !isDiamond;
        })
        .sort((a, b) => (a.sortId ?? a.id) - (b.sortId ?? b.id) || a.id - b.id)
        .map((row) => {
          const reward = mapRewardForOffer(row.treasureType, row.param1, labels, row.param0);
          const cost = mapCostForOffer(row.costType, row.cost, labels);
          const cleanName = row.name ? stripColorTags(row.name) : '';
          const cleanTooltip = row.tooltip ? stripColorTags(row.tooltip) : '';
          const requiredLevel = row.unlockLevel ?? (row.unlock !== undefined && row.unlock > 1 ? row.unlock : undefined);
          return {
            offerId: `shop:${row.id}`,
            shopType,
            name: cleanName || `${formatGrantList(reward.grants)}`,
            description: cleanTooltip && cleanTooltip !== cleanName ? cleanTooltip : undefined,
            icon: row.icon,
            rewards: reward.grants,
            costOptions: [cost.grants],
            costOptionReasons: [cost.reason],
            mappingAvailable: reward.ok && cost.ok,
            mappingReason: reward.reason ?? cost.reason,
            requiredLevel,
            dailyLimit: null,
          } satisfies OfferDraft;
        });
    }
    case 'simple': {
      return seed.simpleShopItems.map((row) => {
        const reward = mapRewardForOffer(row.treasureType, row.param1, labels, row.param0);
        const cost = mapCostForOffer(row.costType, row.costParam1, labels);
        return {
          offerId: `simple:${row.id}`,
          shopType,
          name: `${reward.grants[0]?.label ?? '商品'} ×${row.param1}`,
          description: `原版简易商店 #${row.shopType} · 支付：${formatGrantList(cost.grants)}`,
          quality: row.quality,
          rewards: reward.grants,
          costOptions: [cost.grants],
          costOptionReasons: [cost.reason],
          mappingAvailable: reward.ok && cost.ok,
          mappingReason: reward.reason ?? cost.reason,
          dailyLimit: null,
        } satisfies OfferDraft;
      });
    }
    case 'special': {
      return seed.specialItemShops.map((row) => {
        const reward = mapRewardForOffer(row.treasureType, row.param1, labels, row.param0);
        const cost = mapCostForOffer(61, row.price, labels);
        return {
          offerId: `special:${row.id}`,
          shopType,
          name: '特殊商店 · 法宝特惠',
          description: `原价 ${row.originPrice} 金钻 · Lv.${row.requiredLevel} 开放 · 每日限购 ${row.limit}`,
          rewards: reward.grants,
          costOptions: [cost.grants],
          costOptionReasons: [cost.reason],
          mappingAvailable: reward.ok && cost.ok,
          mappingReason: reward.reason ?? cost.reason,
          requiredLevel: row.requiredLevel,
          dailyLimit: row.limit,
        } satisfies OfferDraft;
      });
    }
    case 'vip_daily': {
      return seed.vipDailyShops.map((row) => {
        const reward = mapRewardForOffer(row.treasureType, row.param1, labels, row.param0);
        const cost = mapCostForOffer(7, row.price, labels);
        return {
          offerId: `vip_daily:${row.id}`,
          shopType,
          name: `VIP 每日 · ${reward.grants[0]?.label ?? '商品'} ×${row.param1}`,
          description: `原价 ${row.originalPrice} 金币 · 每日限购 1 次`,
          quality: row.quality,
          rewards: reward.grants,
          costOptions: [cost.grants],
          costOptionReasons: [cost.reason],
          mappingAvailable: reward.ok && cost.ok,
          mappingReason: reward.reason ?? cost.reason,
          requiredVipLevel: row.vipLevel ?? 0,
          dailyLimit: 1,
        } satisfies OfferDraft;
      });
    }
    case 'exchange': {
      return seed.exchangeShops.map((shop) => {
        const reward = mapRewardForOffer(shop.right.treasureType, shop.right.param1, labels, shop.right.param0);
        const costOptions = shop.lefts.map((left) => mapCostForOffer(left.treasureType, left.param1, labels));
        const costsOk = costOptions.every((option) => option.ok);
        const firstReason = costOptions.find((option) => !option.ok)?.reason;
        return {
          offerId: `exchange:${shop.id}`,
          shopType,
          name: `兑换商店 · ${reward.grants[0]?.label ?? '商品'} ×${shop.right.param1}`,
          description: `第 ${shop.wave} 波 · 可选支付：${costOptions
            .map((option) => formatGrantList(option.grants))
            .join(' / ')}`,
          rewards: reward.grants,
          costOptions: costOptions.map((option) => option.grants),
          costOptionReasons: costOptions.map((option) => option.reason),
          mappingAvailable: reward.ok && costsOk,
          mappingReason: reward.reason ?? firstReason,
          requiredLevel: shop.level !== undefined && shop.level > 1 ? shop.level : undefined,
          dailyLimit: null,
          wave: shop.wave,
        } satisfies OfferDraft;
      });
    }
  }
}

const SHOP_TITLES: Record<Wp7ShopType, { title: string; subtitle: string }> = {
  market: { title: '坊市 · 常规市场', subtitle: '宝石护符 · 护符兑换 · 封神位' },
  simple: { title: '坊市 · 简易商店', subtitle: '神赐与争霸积分兑换' },
  diamond: { title: '坊市 · 金钻商店', subtitle: 'Lv.80 开放 · 资源与符石' },
  mystery: { title: '坊市 · 神秘商店', subtitle: '每日刷新 · 特殊日限定' },
  exchange: { title: '坊市 · 兑换商店', subtitle: '左栏支付 · 右栏奖励 · 批量兑换' },
  special: { title: '坊市 · 特殊商店', subtitle: 'Lv.80 限量特惠' },
  vip_daily: { title: '坊市 · VIP 每日商店', subtitle: '仙缘等级专享折扣' },
};

/* -------------------------------------------------------------------------- */
/* 3. 神秘商店状态                                                             */
/* -------------------------------------------------------------------------- */

interface MysteryStockEntry {
  stockId: string;
  templateId: number;
  purchased: boolean;
}

interface ParsedMysteryState {
  row: {
    dateKey: string;
    refreshCount: number;
    rollSeed: number;
    specialDayOffset: number | null;
    specialRollSeed: number | null;
  };
  stock: MysteryStockEntry[];
  specialStock: MysteryStockEntry[];
}

function parseStockEntries(raw: string): MysteryStockEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const entries: MysteryStockEntry[] = [];
  for (const item of parsed) {
    if (
      item !== null &&
      typeof item === 'object' &&
      typeof (item as MysteryStockEntry).stockId === 'string' &&
      typeof (item as MysteryStockEntry).templateId === 'number'
    ) {
      entries.push({
        stockId: (item as MysteryStockEntry).stockId,
        templateId: (item as MysteryStockEntry).templateId,
        purchased: Boolean((item as MysteryStockEntry).purchased),
      });
    }
  }
  return entries;
}

function makeStockEntries(templates: readonly { id: number }[], prefix: string, sequence: number): MysteryStockEntry[] {
  return templates.map((template, index) => ({
    stockId: `${prefix}-${sequence}-${index}-${template.id}`,
    templateId: template.id,
    purchased: false,
  }));
}

/** 解码版特殊日库存的 stockId 前缀标记；旧 seed 打出的库存为 `ms-…`。 */
const SPECIAL_STOCK_PREFIX_V2 = 'ms2';

/**
 * ref: 审计 P1-2（WP7 解码种子存量兼容）— mysteryShopSpecialItemTemplates 解码后
 * 行 id 为旧未解码值的 1/2（旧 2/4/… → 新 1/2/…），旧翻倍 id 2..168 与新 id 1..168
 * 重叠无法逐条按合法性判定，因此以 stockId 前缀 `ms2-` 区分：新版本打出的库存已带标记
 * 原样保留；未带标记的旧库存整批按 id/2 映射并回写为 `ms2-…`。
 */
function normalizeLegacySpecialStock(
  entries: MysteryStockEntry[],
  templates: Wp7TablesData['mysteryShopSpecialItemTemplates'],
): { entries: MysteryStockEntry[]; changed: boolean } {
  const validIds = new Set(templates.map((template) => template.id));
  let changed = false;
  const normalized = entries.map((entry) => {
    if (entry.stockId.startsWith(`${SPECIAL_STOCK_PREFIX_V2}-`)) return entry;
    // 仅迁移旧版 `ms-…` 形态；其他未知形态原样保留，避免反复除以 2
    if (!entry.stockId.startsWith('ms-')) return entry;
    const halved = entry.templateId % 2 === 0 ? entry.templateId / 2 : NaN;
    if (Number.isInteger(halved) && validIds.has(halved)) {
      changed = true;
      return {
        ...entry,
        templateId: halved,
        stockId: entry.stockId.replace(/^ms-/, `${SPECIAL_STOCK_PREFIX_V2}-`),
      };
    }
    return entry;
  });
  return { entries: normalized, changed };
}

async function ensureMysteryState(
  ctx: AppContext,
  repos: Repositories,
  player: PlayerRow,
  seed: Wp7TablesData,
  now: number,
): Promise<ParsedMysteryState> {
  const dateKey = utcDateKey(now);
  const existing = await repos.wp7.mystery.find(player.id);
  const vipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
  if (existing && existing.dateKey === dateKey) {
    const normalized = normalizeLegacySpecialStock(
      parseStockEntries(existing.specialStockJson),
      seed.mysteryShopSpecialItemTemplates,
    );
    if (normalized.changed) {
      await repos.wp7.mystery.upsert({
        playerId: player.id,
        dateKey: existing.dateKey,
        refreshCount: existing.refreshCount,
        rollSeed: existing.rollSeed,
        specialDayOffset: existing.specialDayOffset,
        stockJson: existing.stockJson,
        specialStockJson: JSON.stringify(normalized.entries),
        specialRollSeed: existing.specialRollSeed,
        updatedAt: now,
      });
    }
    return {
      row: {
        dateKey: existing.dateKey,
        refreshCount: existing.refreshCount,
        rollSeed: existing.rollSeed,
        specialDayOffset: existing.specialDayOffset,
        specialRollSeed: existing.specialRollSeed,
      },
      stock: parseStockEntries(existing.stockJson),
      specialStock: normalized.entries,
    };
  }

  const rollSeed = ctx.nextSeed();
  const picked = rollMysteryStock(seed.mysteryShopItemTemplates, player.level, vipLevel, MYSTERY_STOCK_SIZE, rollSeed);
  const stock = makeStockEntries(picked, 'm', 0);
  const activeDay = resolveActiveMysterySpecialDay(seed.mysteryShopSpecialDays, now);
  let specialStock: MysteryStockEntry[] = [];
  let specialRollSeed: number | null = null;
  let specialDayOffset: number | null = null;
  if (activeDay) {
    specialDayOffset = activeDay.dayOffset;
    specialRollSeed = ctx.nextSeed();
    const specialPicked = rollSpecialStock(
      seed.mysteryShopSpecialItemTemplates,
      activeDay.dayOffset,
      MYSTERY_SPECIAL_STOCK_SIZE,
      specialRollSeed,
    );
    specialStock = makeStockEntries(specialPicked, SPECIAL_STOCK_PREFIX_V2, 0);
  }
  await repos.wp7.mystery.upsert({
    playerId: player.id,
    dateKey,
    refreshCount: 0,
    rollSeed,
    specialDayOffset,
    stockJson: JSON.stringify(stock),
    specialStockJson: JSON.stringify(specialStock),
    specialRollSeed,
    updatedAt: now,
  });
  return {
    row: { dateKey, refreshCount: 0, rollSeed, specialDayOffset, specialRollSeed },
    stock,
    specialStock,
  };
}

function specialDayLabel(type: number): string {
  return `神秘特殊日 · 类型 ${type}`;
}

function buildMysteryStateView(
  state: ParsedMysteryState,
  seed: Wp7TablesData,
  now: number,
): Wp7MysteryStateView {
  const dayByOffset = new Map<number, MysterySpecialDayRow>();
  for (const day of seed.mysteryShopSpecialDays) {
    if (!dayByOffset.has(day.dayOffset)) dayByOffset.set(day.dayOffset, day);
  }
  const active =
    state.row.specialDayOffset !== null ? dayByOffset.get(state.row.specialDayOffset) ?? null : null;
  const specialDay = active
    ? { dayOffset: active.dayOffset, type: active.type, label: specialDayLabel(active.type) }
    : null;
  const sortedDays = seed.mysteryShopSpecialDays
    .slice()
    .sort((a, b) => a.dayOffset - b.dayOffset || a.id - b.id);
  const currentOffset = mysterySpecialDayOffsetForTime(now);
  const after = sortedDays.filter((day) => day.dayOffset >= currentOffset);
  const before = sortedDays.filter((day) => day.dayOffset < currentOffset);
  const upcoming = [...after, ...before].slice(0, 3).map((day) => ({
    dayOffset: day.dayOffset,
    type: day.type,
    label: specialDayLabel(day.type),
  }));
  return {
    dateKey: state.row.dateKey,
    refreshCount: state.row.refreshCount,
    maxRefreshes: MYSTERY_DAILY_REFRESH_LIMIT,
    rollSeed: state.row.rollSeed,
    specialDay,
    upcomingSpecialDays: upcoming,
  };
}

function findMysteryTemplate(seed: Wp7TablesData, templateId: number): MysteryTemplateRow | undefined {
  return seed.mysteryShopItemTemplates.find((row) => row.id === templateId);
}

function findMysterySpecialTemplate(seed: Wp7TablesData, templateId: number): MysterySpecialTemplateRow | undefined {
  return seed.mysteryShopSpecialItemTemplates.find((row) => row.id === templateId);
}

function buildMysteryOfferDraft(
  entry: MysteryStockEntry,
  seed: Wp7TablesData,
  labels: TreasureLabelMap,
  specialDayOffset?: number,
): OfferDraft | null {
  if (specialDayOffset !== undefined) {
    const template = findMysterySpecialTemplate(seed, entry.templateId);
    if (!template) return null;
    const reward = mapRewardForOffer(template.treasureType, template.param1, labels, template.param0);
    const cost = mapCostForOffer(template.costType, template.cost, labels);
    return {
      offerId: `mystery:${entry.stockId}`,
      shopType: 'mystery',
      name: `特殊日限定 · ${reward.grants[0]?.label ?? '商品'} ×${template.param1}`,
      description: `${specialDayLabel(seed.mysteryShopSpecialDays.find((d) => d.dayOffset === specialDayOffset)?.type ?? 0)} · 原价 ${template.originCost}`,
      quality: template.quality,
      rewards: reward.grants,
      costOptions: [cost.grants],
      costOptionReasons: [cost.reason],
      mappingAvailable: reward.ok && cost.ok,
      mappingReason: reward.reason ?? cost.reason,
      dailyLimit: 1,
      templateId: template.id,
      specialDayOffset,
      purchasedOverride: entry.purchased,
    };
  }
  const template = findMysteryTemplate(seed, entry.templateId);
  if (!template) return null;
  const reward = mapRewardForOffer(template.treasureType, template.param1, labels, template.param0);
  const cost = mapCostForOffer(template.costType, template.cost, labels);
  return {
    offerId: `mystery:${entry.stockId}`,
    shopType: 'mystery',
    name: `神秘商品 · ${reward.grants[0]?.label ?? '商品'} ×${template.param1}`,
    description: `原价 ${template.originCost} · 今日限购 1 次`,
    quality: template.color >= 2 && template.color <= 4 ? template.color + 1 : undefined,
    rewards: reward.grants,
    costOptions: [cost.grants],
    costOptionReasons: [cost.reason],
    mappingAvailable: reward.ok && cost.ok,
    mappingReason: reward.reason ?? cost.reason,
    requiredVipLevel: template.lowerVip ?? 0,
    maxVipLevel: template.upperVip,
    dailyLimit: 1,
    templateId: template.id,
    purchasedOverride: entry.purchased,
  };
}

/* -------------------------------------------------------------------------- */
/* 3.1 Wave 6C T6C-2：黑市（刷新确定性生成折扣货架与限购，配置缺失 fail-closed）     */
/* -------------------------------------------------------------------------- */

const BLACK_MARKET_OFFER_PREFIX = 'black:';
const BLACK_MARKET_COUNTER_PREFIX = 'black:';

/**
 * P2-5：黑市周期由配置 refreshHours 真实驱动（不再固定为 UTC 日切）：
 * periodStart = floor(now / periodMs) * periodMs，expiresAt = periodStart + periodMs，
 * 恒满足 now < expiresAt；24h 周期与 UTC 日切边界等价。
 */
function blackMarketCycle(cfg: { refreshHours: number }, now: number): {
  periodIndex: number;
  periodStart: number;
  expiresAt: number;
  dateKey: string;
} {
  const periodMs = cfg.refreshHours * 3_600_000;
  const periodIndex = Math.floor(now / periodMs);
  const periodStart = periodIndex * periodMs;
  return {
    periodIndex,
    periodStart,
    expiresAt: periodStart + periodMs,
    dateKey: `cycle-${periodIndex}`,
  };
}

function mixBlackMarketSeed(seed: number, salt: number): number {
  let x = (seed ^ salt) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

function discountBlackMarketAmount(amount: number, rate: number): number {
  return Math.max(1, Math.ceil(amount * rate));
}

interface BuiltBlackMarketState {
  view: Wave6cBlackMarketState;
  costsByOfferId: Map<string, Wp7RewardGrantView[]>;
  rewardsByOfferId: Map<string, Wp7RewardGrantView[]>;
}

/**
 * 基于神秘商店已持久化的 rollSeed（确定性种子）生成黑市货架：
 * - 触发判定：`createSeededRng(mix(rollSeed, salt)).chance(triggerRate)`，同一 rollSeed 恒同结果；
 * - 货架：`rollMysteryStock` 按 shelfSize 取模板，折扣率 discountRate（向上取整、下限 1）；
 * - 限购：每件 stockLimit，已购计数存 wp7 每日计数器键 `black:<stockId>`（不新增表）。
 */
function buildBlackMarketState(
  cfg: NonNullable<Wave6cPatrolConfig['blackMarket']>,
  seed: Wp7TablesData,
  player: PlayerRow,
  labels: TreasureLabelMap,
  counters: ReadonlyMap<string, number>,
  rollSeed: number,
  refreshCount: number,
  vipLevel: number,
  now: number,
): BuiltBlackMarketState {
  const costsByOfferId = new Map<string, Wp7RewardGrantView[]>();
  const rewardsByOfferId = new Map<string, Wp7RewardGrantView[]>();
  const cycle = blackMarketCycle(cfg, now);
  const { dateKey, expiresAt } = cycle;
  // 周期索引 + 刷新次数一并混入种子：跨周期（过期）或刷新后即使底层 rollSeed 不变也必然重掷触发/货架。
  const periodSeed = mixBlackMarketSeed(rollSeed, cycle.periodIndex >>> 0);
  const epochSeed = mixBlackMarketSeed(periodSeed, (refreshCount + 1) >>> 0);
  const triggerSeed = mixBlackMarketSeed(epochSeed, 0x626c6163);
  const triggerRng = createSeededRng(triggerSeed);
  const active = triggerRng.chance(cfg.triggerRate ?? 1);
  const offers: Wave6cBlackMarketOffer[] = [];
  if (active) {
    const shelfSize = cfg.shelfSize ?? MYSTERY_STOCK_SIZE;
    const shelfSeed = mixBlackMarketSeed(triggerSeed, 0x7368656c);
    const picked = rollMysteryStock(
      seed.mysteryShopItemTemplates,
      player.level,
      vipLevel,
      shelfSize,
      shelfSeed,
    );
    picked.forEach((template, index) => {
      // 周期索引进入 stockId：过期进入新周期后限购计数键自动换新（重置该周期限购库存）。
      const stockId = `b-${cycle.periodIndex}-${refreshCount}-${index}-${template.id}`;
      const entry: MysteryStockEntry = { stockId, templateId: template.id, purchased: false };
      const base = buildMysteryOfferDraft(entry, seed, labels);
      if (!base) return;
      const originalGrants = base.costOptions[0] ?? [];
      if (originalGrants.length === 0) return;
      const discountedGrants: Wp7RewardGrantView[] = originalGrants.map((grant) => ({
        ...grant,
        amount: discountBlackMarketAmount(grant.amount, cfg.discountRate),
      }));
      if (discountedGrants.some((grant) => grant.amount <= 0)) return;
      const purchased = counters.get(`${BLACK_MARKET_COUNTER_PREFIX}${stockId}`) ?? 0;
      const remaining = Math.max(0, cfg.stockLimit - purchased);
      const offerId = `${BLACK_MARKET_OFFER_PREFIX}${stockId}`;
      offers.push({
        stockId,
        offerId,
        templateId: template.id,
        name: base.name,
        description: base.description ?? `黑市限时折扣 ${Math.round(cfg.discountRate * 100)}%`,
        rewards: base.rewards,
        originalCost: originalGrants,
        cost: discountedGrants,
        discountRate: cfg.discountRate,
        stockLimit: cfg.stockLimit,
        purchased,
        remaining,
        soldOut: remaining <= 0,
      });
      costsByOfferId.set(offerId, discountedGrants);
      rewardsByOfferId.set(offerId, base.rewards);
    });
  }
  const view = Wave6cBlackMarketStateSchema.parse({
    active,
    trigger: cfg.trigger,
    dateKey,
    refreshCount,
    rollSeed,
    discountRate: cfg.discountRate,
    stockLimit: cfg.stockLimit,
    refreshHours: cfg.refreshHours,
    expiresAt,
    offers,
  });
  return { view, costsByOfferId, rewardsByOfferId };
}

async function resolveBlackMarketForCatalog(
  ctx: AppContext,
  seed: Wp7TablesData,
  player: PlayerRow,
  labels: TreasureLabelMap,
  counters: ReadonlyMap<string, number>,
  state: ParsedMysteryState,
  vipLevel: number,
  now: number,
): Promise<Wave6cBlackMarketState | undefined> {
  const wave6cConfig = await loadWave6cPatrolConfig(ctx.tables.dir);
  const cfg = wave6cConfig?.blackMarket;
  if (!cfg) return undefined;
  if (!cfg.enabled) {
    const cycle = blackMarketCycle(cfg, now);
    return Wave6cBlackMarketStateSchema.parse({
      active: false,
      trigger: cfg.trigger,
      dateKey: cycle.dateKey,
      refreshCount: state.row.refreshCount,
      rollSeed: state.row.rollSeed,
      discountRate: cfg.discountRate,
      stockLimit: cfg.stockLimit,
      refreshHours: cfg.refreshHours,
      expiresAt: cycle.expiresAt,
      offers: [],
    });
  }
  return buildBlackMarketState(
    cfg,
    seed,
    player,
    labels,
    counters,
    state.row.rollSeed,
    state.row.refreshCount,
    vipLevel,
    now,
  ).view;
}

/* -------------------------------------------------------------------------- */
/* 4. 商店目录                                                                 */
/* -------------------------------------------------------------------------- */

async function buildCatalog(
  ctx: AppContext,
  repos: Repositories,
  player: PlayerRow,
  seed: Wp7TablesData,
  shopType: Wp7ShopType,
  now: number,
  presetMystery?: ParsedMysteryState,
): Promise<Wp7ShopCatalogResponse> {
  const labels = buildTreasureLabels(seed);
  const vipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
  const dateKey = utcDateKey(now);
  const counters = await repos.wp7.counters.listByDate(player.id, dateKey);
  const wallet = await buildWalletSnapshot(ctx, repos, player.id, player);
  const meta = SHOP_TITLES[shopType];
  const response: Wp7ShopCatalogResponse = {
    shopType,
    title: meta.title,
    subtitle: meta.subtitle,
    wallet,
    offers: [],
    specialOffers: [],
  };

  if (shopType === 'mystery') {
    const state = presetMystery ?? (await ensureMysteryState(ctx, repos, player, seed, now));
    const offers: Wp7ShopOfferView[] = [];
    for (const entry of state.stock) {
      const draft = buildMysteryOfferDraft(entry, seed, labels);
      if (draft) offers.push(decorateOffer(draft, player, vipLevel, counters));
    }
    const specialOffers: Wp7ShopOfferView[] = [];
    if (state.row.specialDayOffset !== null) {
      for (const entry of state.specialStock) {
        const draft = buildMysteryOfferDraft(entry, seed, labels, state.row.specialDayOffset);
        if (draft) specialOffers.push(decorateOffer(draft, player, vipLevel, counters));
      }
    }
    response.offers = offers;
    response.specialOffers = specialOffers;
    response.mystery = buildMysteryStateView(state, seed, now);
    const blackMarket = await resolveBlackMarketForCatalog(
      ctx,
      seed,
      player,
      labels,
      counters,
      state,
      vipLevel,
      now,
    );
    if (blackMarket) response.blackMarket = blackMarket;
    return response;
  }

  const drafts = buildShopDrafts(seed, shopType, labels);
  response.offers = drafts.map((draft) => decorateOffer(draft, player, vipLevel, counters));
  return response;
}

export async function getShopCatalog(
  ctx: AppContext,
  playerId: string,
  shopType: Wp7ShopType,
  now: number,
): Promise<Wp7ShopCatalogResponse> {
  const seed = await loadWp7Tables(ctx.tables.dir);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepos(tx);
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    return buildCatalog(ctx, repos, player, seed, shopType, now);
  });
}

function createRepos(exec: DbExecutor): Repositories {
  return createRepositories(exec);
}

/* -------------------------------------------------------------------------- */
/* 5. 购买（通用 / 神秘商店 / 兑换商店）                                        */
/* -------------------------------------------------------------------------- */

async function buyStandard(
  ctx: AppContext,
  playerId: string,
  shopType: Exclude<Wp7ShopType, 'mystery' | 'exchange'>,
  body: Wp7BuyRequest,
  seed: Wp7TablesData,
  now: number,
): Promise<Wp7BuyResponse> {
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepos(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const replay = await repos.wp7.purchases.findByRequest(playerId, body.requestId);
    if (replay) return { ...parseStoredResult(replay, Wp7BuyResponseSchema), idempotentReplay: true };

    const labels = buildTreasureLabels(seed);
    const dateKey = utcDateKey(now);
    const vipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
    const counters = await repos.wp7.counters.listByDate(playerId, dateKey);
    const drafts = buildShopDrafts(seed, shopType, labels);
    const draft = drafts.find((item) => item.offerId === body.offerId);
    if (!draft) throw appError('NOT_FOUND', '商品不存在', { offerId: body.offerId, shopType });
    const offer = decorateOffer(draft, player, vipLevel, counters);
    if (!offer.available) {
      throw appError('SHOP_ITEM_UNAVAILABLE', offer.unavailableReason ?? '商品暂不可购买', {
        offerId: offer.offerId,
        reason: offer.unavailableReason,
      });
    }
    const optionIndex = body.optionIndex ?? 0;
    const costOption = draft.costOptions[optionIndex];
    if (!costOption) throw appError('VALIDATION_ERROR', '无效的支付选项');
    if (draft.costOptionReasons[optionIndex] !== undefined) {
      throw appError('SHOP_ITEM_UNAVAILABLE', draft.costOptionReasons[optionIndex] ?? '该支付方式尚未映射');
    }
    const quantity = body.quantity ?? 1;
    if (offer.dailyLimit !== null && offer.purchasedToday + quantity > offer.dailyLimit) {
      throw appError('SHOP_LIMIT_REACHED', '今日购买次数已达上限', {
        offerId: offer.offerId,
        dailyLimit: offer.dailyLimit,
        purchasedToday: offer.purchasedToday,
      });
    }
    const totalCost = multiplyGrants(costOption, quantity);
    const totalRewards = multiplyGrants(draft.rewards, quantity);
    await deductCosts(tx, repos, player, totalCost, now, {
      productKind: `wp7_shop_${shopType}`,
      productRefId: offer.offerId,
      idempotencyKey: `wp7:shop:${shopType}:${body.requestId}`,
    });
    await applyGrants(tx, repos, ctx, playerId, totalRewards, now);
    const purchasedToday =
      offer.dailyLimit === null
        ? offer.purchasedToday
        : await repos.wp7.counters.increment(playerId, dateKey, `limit:${shopType}:${offer.offerId}`, quantity, now);
    const purchaseId = randomUUID();
    const wallet = await buildWalletSnapshot(ctx, repos, playerId);
    const response: Wp7BuyResponse = {
      purchaseId,
      requestId: body.requestId,
      shopType,
      offerId: offer.offerId,
      quantity,
      cost: totalCost,
      rewards: totalRewards,
      wallet,
      purchasedToday,
      remainingToday: offer.dailyLimit === null ? null : Math.max(0, offer.dailyLimit - purchasedToday),
      idempotentReplay: false,
    };
    await recordPurchase(repos, {
      id: purchaseId,
      playerId,
      requestId: body.requestId,
      shopType,
      offerId: offer.offerId,
      quantity,
      cost: totalCost,
      rewards: totalRewards,
      result: response,
      dateKey,
      now,
    });
    return response;
  });
}

async function buyBlackMarketOffer(
  ctx: AppContext,
  tx: DbExecutor,
  repos: Repositories,
  player: PlayerRow,
  seed: Wp7TablesData,
  body: Wp7BuyRequest,
  now: number,
  labels: TreasureLabelMap,
  vipLevel: number,
  counters: ReadonlyMap<string, number>,
  dateKey: string,
  state: ParsedMysteryState,
): Promise<Wp7BuyResponse> {
  const wave6cConfig = await loadWave6cPatrolConfig(ctx.tables.dir);
  const cfg = wave6cConfig?.blackMarket;
  if (!cfg || !cfg.enabled) {
    throw appError('SHOP_ITEM_UNAVAILABLE', '黑市当前未开放', { offerId: body.offerId });
  }
  const built = buildBlackMarketState(
    cfg,
    seed,
    player,
    labels,
    counters,
    state.row.rollSeed,
    state.row.refreshCount,
    vipLevel,
    now,
  );
  const offer = built.view.offers.find((item) => item.offerId === body.offerId);
  if (!offer) throw appError('NOT_FOUND', '黑市货架中不存在该商品（可能已刷新）', { offerId: body.offerId });
  const paymentGrants = built.costsByOfferId.get(offer.offerId) ?? [];
  const rewardGrants = built.rewardsByOfferId.get(offer.offerId) ?? [];
  if (paymentGrants.length === 0 || rewardGrants.length === 0) {
    throw appError('SHOP_ITEM_UNAVAILABLE', '黑市商品映射不可用', { offerId: offer.offerId });
  }
  const quantity = body.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw appError('VALIDATION_ERROR', '购买数量无效', { quantity });
  }
  if (offer.soldOut || offer.purchased + quantity > offer.stockLimit) {
    throw appError(
      'SHOP_LIMIT_REACHED',
      offer.soldOut ? '该黑市商品本期限购已售罄' : '黑市商品购买数量超过剩余限购',
      {
        offerId: offer.offerId,
        stockLimit: offer.stockLimit,
        purchased: offer.purchased,
        remaining: offer.remaining,
        requested: quantity,
      },
    );
  }
  const totalCost = multiplyGrants(paymentGrants, quantity);
  const totalRewards = multiplyGrants(rewardGrants, quantity);
  await deductCosts(tx, repos, player, totalCost, now, {
    productKind: 'wp7_black_market',
    productRefId: offer.offerId,
    idempotencyKey: `wp7:black-market:${body.requestId}`,
  });
  await applyGrants(tx, repos, ctx, player.id, totalRewards, now);
  const purchased = await repos.wp7.counters.increment(
    player.id,
    dateKey,
    `${BLACK_MARKET_COUNTER_PREFIX}${offer.stockId}`,
    quantity,
    now,
  );
  const freshCounters = await repos.wp7.counters.listByDate(player.id, dateKey);
  const refreshed = buildBlackMarketState(
    cfg,
    seed,
    player,
    labels,
    freshCounters,
    state.row.rollSeed,
    state.row.refreshCount,
    vipLevel,
    now,
  ).view;
  const purchaseId = randomUUID();
  const wallet = await buildWalletSnapshot(ctx, repos, player.id);
  const response: Wp7BuyResponse = {
    purchaseId,
    requestId: body.requestId,
    shopType: 'mystery',
    offerId: offer.offerId,
    quantity,
    cost: totalCost,
    rewards: totalRewards,
    wallet,
    purchasedToday: purchased,
    remainingToday: Math.max(0, offer.stockLimit - purchased),
    idempotentReplay: false,
    blackMarket: refreshed,
  };
  await recordPurchase(repos, {
    id: purchaseId,
    playerId: player.id,
    requestId: body.requestId,
    shopType: 'mystery',
    offerId: offer.offerId,
    quantity,
    cost: totalCost,
    rewards: totalRewards,
    result: response,
    dateKey,
    now,
  });
  return response;
}

async function buyMystery(
  ctx: AppContext,
  playerId: string,
  body: Wp7BuyRequest,
  seed: Wp7TablesData,
  now: number,
): Promise<Wp7BuyResponse> {
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepos(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const replay = await repos.wp7.purchases.findByRequest(playerId, body.requestId);
    if (replay) return { ...parseStoredResult(replay, Wp7BuyResponseSchema), idempotentReplay: true };

    const labels = buildTreasureLabels(seed);
    const dateKey = utcDateKey(now);
    const vipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
    const counters = await repos.wp7.counters.listByDate(playerId, dateKey);
    const state = await ensureMysteryState(ctx, repos, player, seed, now);
    if (body.offerId.startsWith(BLACK_MARKET_OFFER_PREFIX)) {
      return buyBlackMarketOffer(
        ctx,
        tx,
        repos,
        player,
        seed,
        body,
        now,
        labels,
        vipLevel,
        counters,
        dateKey,
        state,
      );
    }
    const prefix = 'mystery:';
    if (!body.offerId.startsWith(prefix)) throw appError('NOT_FOUND', '商品不存在', { offerId: body.offerId });
    const stockId = body.offerId.slice(prefix.length);
    const quantity = body.quantity ?? 1;
    if (quantity !== 1) throw appError('VALIDATION_ERROR', '神秘商店商品每次限购 1 件');

    const regular = state.stock.find((entry) => entry.stockId === stockId);
    const migratedStockId = stockId.startsWith('ms-')
      ? stockId.replace(/^ms-/, `${SPECIAL_STOCK_PREFIX_V2}-`)
      : null;
    const special = regular
      ? undefined
      : state.specialStock.find(
          (entry) => entry.stockId === stockId || (migratedStockId !== null && entry.stockId === migratedStockId),
        );
    const entry = regular ?? special;
    if (!entry) throw appError('NOT_FOUND', '神秘商店货架中不存在该商品（可能已刷新）', { offerId: body.offerId });
    if (entry.purchased) {
      throw appError('SHOP_LIMIT_REACHED', '该神秘商品本周期已购买', { offerId: body.offerId });
    }
    const draft = regular
      ? buildMysteryOfferDraft(entry, seed, labels)
      : buildMysteryOfferDraft(entry, seed, labels, state.row.specialDayOffset ?? 0);
    if (!draft) throw appError('NOT_FOUND', '神秘商品模板不存在', { offerId: body.offerId });
    const offer = decorateOffer(draft, player, vipLevel, counters);
    if (!offer.available) {
      throw appError('SHOP_ITEM_UNAVAILABLE', offer.unavailableReason ?? '商品暂不可购买', {
        offerId: body.offerId,
        reason: offer.unavailableReason,
      });
    }
    const totalCost = draft.costOptions[0] ?? [];
    const totalRewards = draft.rewards;
    await deductCosts(tx, repos, player, totalCost, now, {
      productKind: 'wp7_mystery',
      productRefId: offer.offerId,
      idempotencyKey: `wp7:mystery:${body.requestId}`,
    });
    await applyGrants(tx, repos, ctx, playerId, totalRewards, now);

    entry.purchased = true;
    await repos.wp7.mystery.upsert({
      playerId,
      dateKey: state.row.dateKey,
      refreshCount: state.row.refreshCount,
      rollSeed: state.row.rollSeed,
      specialDayOffset: state.row.specialDayOffset,
      stockJson: JSON.stringify(state.stock),
      specialStockJson: JSON.stringify(state.specialStock),
      specialRollSeed: state.row.specialRollSeed,
      updatedAt: now,
    });

    const purchaseId = randomUUID();
    const wallet = await buildWalletSnapshot(ctx, repos, playerId);
    const response: Wp7BuyResponse = {
      purchaseId,
      requestId: body.requestId,
      shopType: 'mystery',
      offerId: body.offerId,
      quantity: 1,
      cost: totalCost,
      rewards: totalRewards,
      wallet,
      purchasedToday: 1,
      remainingToday: 0,
      idempotentReplay: false,
    };
    await recordPurchase(repos, {
      id: purchaseId,
      playerId,
      requestId: body.requestId,
      shopType: 'mystery',
      offerId: body.offerId,
      quantity: 1,
      cost: totalCost,
      rewards: totalRewards,
      result: response,
      dateKey,
      now,
    });
    return response;
  });
}

const AUTO_EXCHANGE_MIN_VIP = 6;

async function buyExchange(
  ctx: AppContext,
  playerId: string,
  body: Wp7BuyRequest,
  seed: Wp7TablesData,
  now: number,
): Promise<Wp7BuyResponse> {
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepos(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const replay = await repos.wp7.purchases.findByRequest(playerId, body.requestId);
    if (replay) return { ...parseStoredResult(replay, Wp7BuyResponseSchema), idempotentReplay: true };

    const labels = buildTreasureLabels(seed);
    const dateKey = utcDateKey(now);
    const vipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
    const counters = await repos.wp7.counters.listByDate(playerId, dateKey);
    const drafts = buildShopDrafts(seed, 'exchange', labels);
    const draft = drafts.find((item) => item.offerId === body.offerId);
    if (!draft) throw appError('NOT_FOUND', '兑换商品不存在', { offerId: body.offerId });
    const offer = decorateOffer(draft, player, vipLevel, counters);
    if (!offer.available) {
      throw appError('SHOP_ITEM_UNAVAILABLE', offer.unavailableReason ?? '该兑换暂不可用', {
        offerId: body.offerId,
        reason: offer.unavailableReason,
      });
    }
    const auto = Boolean(body.auto);
    if (auto && vipLevel < AUTO_EXCHANGE_MIN_VIP) {
      throw appError('PREREQUISITE_NOT_MET', `VIP ${AUTO_EXCHANGE_MIN_VIP} 方可使用自动兑换`, {
        requiredVipLevel: AUTO_EXCHANGE_MIN_VIP,
        vipLevel,
      });
    }
    const remainingLimit =
      offer.dailyLimit === null ? 99 : Math.max(0, offer.dailyLimit - offer.purchasedToday);
    if (remainingLimit <= 0) {
      throw appError('SHOP_LIMIT_REACHED', '今日兑换次数已达上限', { offerId: body.offerId });
    }

    const mappedOptions = draft.costOptions
      .map((costs, index) => ({ index, costs, reason: draft.costOptionReasons[index] }))
      .filter((option) => option.reason === undefined);
    if (mappedOptions.length === 0) {
      throw appError('SHOP_ITEM_UNAVAILABLE', '该兑换的支付方式尚未映射');
    }

    let chosen = mappedOptions.find((option) => option.index === (body.optionIndex ?? 0));
    let quantity: number;
    if (auto) {
      let bestOption = mappedOptions[0]!;
      let bestMax = 0;
      for (const option of mappedOptions) {
        const max = await maxAffordableQuantity(repos, player, option.costs);
        if (max > bestMax) {
          bestMax = max;
          bestOption = option;
        }
      }
      const maxByLimit = Math.min(bestMax, remainingLimit, 99);
      if (body.quantity !== undefined) {
        if (body.quantity > remainingLimit) {
          throw appError('SHOP_LIMIT_REACHED', '今日兑换次数不足', {
            offerId: body.offerId,
            remainingToday: remainingLimit,
          });
        }
        quantity = body.quantity;
        chosen = mappedOptions.find((option) => {
          return option.index === (body.optionIndex ?? bestOption.index);
        }) ?? bestOption;
        const maxForChosen = await maxAffordableQuantity(repos, player, chosen.costs);
        if (maxForChosen < quantity) {
          throw appError('INSUFFICIENT_RESOURCES', '兑换所需资源不足', {
            requiredQuantity: quantity,
            affordableQuantity: maxForChosen,
          });
        }
      } else {
        if (maxByLimit <= 0) {
          if (bestMax <= 0) throw appError('INSUFFICIENT_RESOURCES', '兑换所需资源不足');
          throw appError('SHOP_LIMIT_REACHED', '今日兑换次数已达上限');
        }
        chosen = bestOption;
        quantity = maxByLimit;
      }
    } else {
      if (!chosen) throw appError('VALIDATION_ERROR', '无效的支付选项');
      quantity = body.quantity ?? 1;
      if (quantity > remainingLimit) {
        throw appError('SHOP_LIMIT_REACHED', '今日兑换次数不足', {
          offerId: body.offerId,
          remainingToday: remainingLimit,
        });
      }
    }
    const selected = chosen;
    const totalCost = multiplyGrants(selected.costs, quantity);
    const totalRewards = multiplyGrants(draft.rewards, quantity);
    await deductCosts(tx, repos, player, totalCost, now, {
      productKind: 'wp7_exchange',
      productRefId: draft.offerId,
      idempotencyKey: `wp7:exchange:${body.requestId}`,
    });
    await applyGrants(tx, repos, ctx, playerId, totalRewards, now);
    const purchasedToday = await repos.wp7.counters.increment(
      playerId,
      dateKey,
      `limit:exchange:${draft.offerId}`,
      quantity,
      now,
    );
    const purchaseId = randomUUID();
    const wallet = await buildWalletSnapshot(ctx, repos, playerId);
    const response: Wp7BuyResponse = {
      purchaseId,
      requestId: body.requestId,
      shopType: 'exchange',
      offerId: draft.offerId,
      quantity,
      cost: totalCost,
      rewards: totalRewards,
      wallet,
      purchasedToday,
      remainingToday: offer.dailyLimit === null ? null : Math.max(0, offer.dailyLimit - purchasedToday),
      idempotentReplay: false,
    };
    await recordPurchase(repos, {
      id: purchaseId,
      playerId,
      requestId: body.requestId,
      shopType: 'exchange',
      offerId: draft.offerId,
      quantity,
      cost: totalCost,
      rewards: totalRewards,
      result: response,
      dateKey,
      now,
    });
    return response;
  });
}

export async function buyFromShop(
  ctx: AppContext,
  playerId: string,
  shopType: Wp7ShopType,
  body: Wp7BuyRequest,
  now: number,
): Promise<Wp7BuyResponse> {
  const seed = await loadWp7Tables(ctx.tables.dir);
  if (shopType === 'mystery') return buyMystery(ctx, playerId, body, seed, now);
  if (shopType === 'exchange') return buyExchange(ctx, playerId, body, seed, now);
  return buyStandard(ctx, playerId, shopType, body, seed, now);
}

/* -------------------------------------------------------------------------- */
/* 6. 神秘商店刷新 / 特殊日                                                    */
/* -------------------------------------------------------------------------- */

export async function refreshMysteryShop(
  ctx: AppContext,
  playerId: string,
  body: Wp7MysteryRefreshRequest,
  now: number,
): Promise<Wp7ShopActionResponse> {
  const seed = await loadWp7Tables(ctx.tables.dir);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepos(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const replay = await repos.wp7.purchases.findByRequest(playerId, body.requestId);
    if (replay) {
      return { ...parseStoredResult(replay, Wp7ShopActionResponseSchema), idempotentReplay: true };
    }
    const state = await ensureMysteryState(ctx, repos, player, seed, now);
    if (state.row.refreshCount >= MYSTERY_DAILY_REFRESH_LIMIT) {
      throw appError('SHOP_REFRESH_LIMIT_REACHED', `神秘商店每日最多刷新 ${MYSTERY_DAILY_REFRESH_LIMIT} 次`, {
        maxRefreshes: MYSTERY_DAILY_REFRESH_LIMIT,
      });
    }
    const vipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
    const rollSeed = ctx.nextSeed();
    const picked = rollMysteryStock(seed.mysteryShopItemTemplates, player.level, vipLevel, MYSTERY_STOCK_SIZE, rollSeed);
    const nextState: ParsedMysteryState = {
      row: {
        ...state.row,
        refreshCount: state.row.refreshCount + 1,
        rollSeed,
      },
      stock: makeStockEntries(picked, 'm', state.row.refreshCount + 1),
      specialStock: state.specialStock,
    };
    await repos.wp7.mystery.upsert({
      playerId,
      dateKey: nextState.row.dateKey,
      refreshCount: nextState.row.refreshCount,
      rollSeed,
      specialDayOffset: nextState.row.specialDayOffset,
      stockJson: JSON.stringify(nextState.stock),
      specialStockJson: JSON.stringify(nextState.specialStock),
      specialRollSeed: nextState.row.specialRollSeed,
      updatedAt: now,
    });
    const catalog = await buildCatalog(ctx, repos, player, seed, 'mystery', now, nextState);
    const response: Wp7ShopActionResponse = { catalog, idempotentReplay: false };
    await recordPurchase(repos, {
      id: randomUUID(),
      playerId,
      requestId: body.requestId,
      shopType: 'mystery_refresh',
      offerId: 'refresh',
      quantity: 1,
      cost: [],
      rewards: [],
      result: response,
      dateKey: utcDateKey(now),
      now,
    });
    return response;
  });
}

export async function activateMysterySpecialDay(
  ctx: AppContext,
  playerId: string,
  body: { requestId: string; dayOffset?: number },
  now: number,
): Promise<Wp7ShopActionResponse> {
  const seed = await loadWp7Tables(ctx.tables.dir);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepos(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const replay = await repos.wp7.purchases.findByRequest(playerId, body.requestId);
    if (replay) {
      return { ...parseStoredResult(replay, Wp7ShopActionResponseSchema), idempotentReplay: true };
    }
    const state = await ensureMysteryState(ctx, repos, player, seed, now);
    let target: MysterySpecialDayRow | null;
    if (body.dayOffset !== undefined) {
      target = seed.mysteryShopSpecialDays.find((day) => day.dayOffset === body.dayOffset) ?? null;
      if (!target) throw appError('VALIDATION_ERROR', `不存在 dayOffset=${body.dayOffset} 的神秘特殊日`);
    } else {
      target = resolveNextMysterySpecialDay(seed.mysteryShopSpecialDays, now);
      if (!target) throw appError('INTERNAL_ERROR', '缺少神秘商店特殊日配置');
    }
    let nextState = state;
    if (state.row.specialDayOffset !== target.dayOffset || state.specialStock.length === 0) {
      const specialRollSeed = ctx.nextSeed();
      const picked = rollSpecialStock(
        seed.mysteryShopSpecialItemTemplates,
        target.dayOffset,
        MYSTERY_SPECIAL_STOCK_SIZE,
        specialRollSeed,
      );
      nextState = {
        row: {
          ...state.row,
          specialDayOffset: target.dayOffset,
          specialRollSeed,
        },
        stock: state.stock,
        specialStock: makeStockEntries(picked, SPECIAL_STOCK_PREFIX_V2, 0),
      };
      await repos.wp7.mystery.upsert({
        playerId,
        dateKey: nextState.row.dateKey,
        refreshCount: nextState.row.refreshCount,
        rollSeed: nextState.row.rollSeed,
        specialDayOffset: nextState.row.specialDayOffset,
        stockJson: JSON.stringify(nextState.stock),
        specialStockJson: JSON.stringify(nextState.specialStock),
        specialRollSeed,
        updatedAt: now,
      });
    }
    const catalog = await buildCatalog(ctx, repos, player, seed, 'mystery', now, nextState);
    const response: Wp7ShopActionResponse = { catalog, idempotentReplay: false };
    await recordPurchase(repos, {
      id: randomUUID(),
      playerId,
      requestId: body.requestId,
      shopType: 'mystery_special_day',
      offerId: `day:${target.dayOffset}`,
      quantity: 1,
      cost: [],
      rewards: [],
      result: response,
      dateKey: utcDateKey(now),
      now,
    });
    return response;
  });
}

/* -------------------------------------------------------------------------- */
/* 7. 回购                                                                     */
/* -------------------------------------------------------------------------- */

function toBuybackEntry(row: {
  id: string;
  itemId: string;
  quantity: number;
  paidCopper: number;
  backPrice: number;
  soldAt: number;
  expiresAt: number;
  boughtBackAt: number | null;
}, now: number, itemName: string): Wp7BuybackEntry {
  return {
    id: row.id,
    itemId: row.itemId,
    name: itemName,
    quantity: Math.max(1, row.quantity),
    paidCopper: Math.max(0, row.paidCopper),
    backPrice: Math.max(1, row.backPrice),
    soldAt: row.soldAt,
    expiresAt: row.expiresAt,
    active: row.boughtBackAt === null && row.expiresAt > now,
  };
}

export async function listBuyback(
  ctx: AppContext,
  playerId: string,
  now: number,
): Promise<Wp7BuybackListResponse> {
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepos(tx);
    const rows = await repos.wp7.buyback.listRecent(playerId, 30);
    const entries = rows.map((row) =>
      toBuybackEntry(row, now, ctx.tables.itemsById.get(row.itemId)?.name ?? row.itemId),
    );
    return { entries };
  });
}

export async function buybackItem(
  ctx: AppContext,
  playerId: string,
  body: Wp7BuybackRequest,
  now: number,
): Promise<Wp7BuybackResponse> {
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepos(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const replay = await repos.wp7.purchases.findByRequest(playerId, body.requestId);
    if (replay) return { ...parseStoredResult(replay, Wp7BuybackResponseSchema), idempotentReplay: true };

    const entry = await repos.wp7.buyback.findById(playerId, body.buybackId);
    if (!entry) throw appError('NOT_FOUND', '回购条目不存在', { buybackId: body.buybackId });
    if (entry.boughtBackAt !== null) {
      throw appError('BUYBACK_ALREADY_PURCHASED', '该物品已回购', { buybackId: body.buybackId });
    }
    if (entry.expiresAt <= now) {
      throw appError('BUYBACK_EXPIRED', '回购窗口已过期', {
        buybackId: body.buybackId,
        expiresAt: entry.expiresAt,
      });
    }
    if (player.copper < entry.backPrice) {
      throw appError('INSUFFICIENT_RESOURCES', `铜钱不足（需要 ${entry.backPrice}，当前 ${player.copper}）`);
    }
    await repos.players.update(playerId, { copper: player.copper - entry.backPrice, updatedAt: now });
    await repos.inventory.add(playerId, entry.itemId, Math.max(1, entry.quantity), now, 0);
    const marked = await repos.wp7.buyback.markBoughtBack(playerId, entry.id, now);
    if (!marked) throw appError('BUYBACK_ALREADY_PURCHASED', '该物品已回购');

    const wallet = await buildWalletSnapshot(ctx, repos, playerId);
    const response: Wp7BuybackResponse = {
      requestId: body.requestId,
      buybackId: entry.id,
      itemId: entry.itemId,
      quantity: Math.max(1, entry.quantity),
      backPrice: entry.backPrice,
      wallet,
      idempotentReplay: false,
    };
    await recordPurchase(repos, {
      id: randomUUID(),
      playerId,
      requestId: body.requestId,
      shopType: 'buyback',
      offerId: entry.id,
      quantity: response.quantity,
      cost: [{ kind: 'COPPER', key: 'copper', label: '铜钱', amount: entry.backPrice }],
      rewards: [{ kind: 'ITEM', key: entry.itemId, label: ctx.tables.itemsById.get(entry.itemId)?.name ?? entry.itemId, amount: response.quantity }],
      result: response,
      dateKey: utcDateKey(now),
      now,
    });
    return response;
  });
}

/* -------------------------------------------------------------------------- */
/* 8. 招财（金币 → 铜钱）                                                        */
/* -------------------------------------------------------------------------- */

function findVipTemplate(seed: Wp7TablesData, level: number) {
  const clamped = Math.max(0, Math.min(10, Math.floor(level)));
  const exact = seed.vipTemplates.find((row) => row.level === clamped);
  if (exact) return exact;
  const sorted = seed.vipTemplates.slice().sort((a, b) => a.level - b.level);
  return sorted.filter((row) => row.level <= clamped).pop() ?? sorted[0]!;
}

export async function getWealthExchangeState(
  ctx: AppContext,
  playerId: string,
  now: number,
): Promise<Wp7WealthExchangeState> {
  const seed = await loadWp7Tables(ctx.tables.dir);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepos(tx);
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const vipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
    const template = findVipTemplate(seed, vipLevel);
    const dailyLimit = Math.max(1, template.changeGoldTimes);
    const used = await repos.wp7.counters.get(playerId, utcDateKey(now), 'wealth');
    const wallet = await buildWalletSnapshot(ctx, repos, playerId, player);
    const critChancePct = Math.round(
      (template.changeGoldMode >= 2 ? WEALTH_EXCHANGE_MODE2_CRIT_CHANCE : WEALTH_EXCHANGE_BASE_CRIT_CHANCE) * 100,
    );
    return {
      goldCost: WEALTH_EXCHANGE_GOLD_COST,
      baseCopper: WEALTH_EXCHANGE_BASE_COPPER,
      critChancePct,
      critMultiplier: template.changeGoldMode >= 2 ? 3 : 2,
      dailyLimit,
      used,
      remaining: Math.max(0, dailyLimit - used),
      wallet,
    };
  });
}

export async function exchangeWealth(
  ctx: AppContext,
  playerId: string,
  requestId: string,
  now: number,
): Promise<Wp7WealthExchangeResponse> {
  const seed = await loadWp7Tables(ctx.tables.dir);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepos(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const replay = await repos.wp7.purchases.findByRequest(playerId, requestId);
    if (replay) {
      return { ...parseStoredResult(replay, Wp7WealthExchangeResponseSchema), idempotentReplay: true };
    }
    const dateKey = utcDateKey(now);
    const vipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
    const template = findVipTemplate(seed, vipLevel);
    const dailyLimit = Math.max(1, template.changeGoldTimes);
    const used = await repos.wp7.counters.get(playerId, dateKey, 'wealth');
    if (used >= dailyLimit) {
      throw appError('SHOP_LIMIT_REACHED', '今日招财次数已用尽，提升仙缘等级可增加次数', {
        dailyLimit,
        used,
      });
    }
    const outcome = calcWealthExchange(ctx.nextSeed(), template.changeGoldMode);
    if (player.gold < outcome.goldCost) {
      throw appError('INSUFFICIENT_RESOURCES', `金币不足（需要 ${outcome.goldCost}，当前 ${player.gold}）`);
    }
    await repos.players.update(playerId, {
      gold: player.gold - outcome.goldCost,
      copper: player.copper + outcome.copperGained,
      updatedAt: now,
    });
    await repos.p97Consume.recordGold(playerId, {
      amount: outcome.goldCost,
      productKind: 'wp7_wealth',
      productRefId: 'wealth',
      idempotencyKey: `wp7:wealth:${requestId}`,
      now,
    });
    const attempt = await repos.wp7.counters.increment(playerId, dateKey, 'wealth', 1, now);
    // ref: 原版 activitys.json id=4 招财进宝 note='消耗金币获得钱币'
    await recordQuestEvent(repos, ctx.tables, playerId, { activityId: 4, now });
    const wallet = await buildWalletSnapshot(ctx, repos, playerId);
    const response: Wp7WealthExchangeResponse = {
      requestId,
      attempt,
      dailyLimit,
      crit: outcome.crit,
      goldCost: outcome.goldCost,
      copperGained: outcome.copperGained,
      wallet,
      idempotentReplay: false,
    };
    await recordPurchase(repos, {
      id: randomUUID(),
      playerId,
      requestId,
      shopType: 'wealth',
      offerId: 'wealth',
      quantity: 1,
      cost: [{ kind: 'GOLD', key: 'gold', label: '金币', amount: outcome.goldCost }],
      rewards: [{ kind: 'COPPER', key: 'copper', label: `铜钱${outcome.crit ? '（暴击）' : ''}`, amount: outcome.copperGained }],
      result: response,
      dateKey,
      now,
    });
    return response;
  });
}

/* -------------------------------------------------------------------------- */
/* 11. 仓库扩容                                                                */
/* -------------------------------------------------------------------------- */

function buildDepotTiers(seed: Wp7TablesData, purchasedTiers: number): Wp7DepotTier[] {
  return seed.depotSlots.map((row, index) => ({
    tier: row.slot,
    goldCost: row.gold,
    slotsGained: WP7_DEPOT_SLOTS_PER_TIER,
    purchased: index < purchasedTiers,
  }));
}

export async function getDepotState(
  ctx: AppContext,
  playerId: string,
  now: number,
): Promise<Wp7DepotStateResponse> {
  const seed = await loadWp7Tables(ctx.tables.dir);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepos(tx);
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const depotRow = await repos.wp7.depot.find(playerId);
    const purchasedTiers = depotRow?.purchasedTiers ?? 0;
    const wallet = await buildWalletSnapshot(ctx, repos, playerId, player);
    return {
      baseSlots: WP7_DEPOT_BASE_SLOTS,
      slotsPerTier: WP7_DEPOT_SLOTS_PER_TIER,
      purchasedTiers,
      currentSlots: calcDepotSlots(purchasedTiers),
      maxSlots: calcDepotSlots(seed.depotSlots.length),
      tiers: buildDepotTiers(seed, purchasedTiers),
      wallet,
    };
  });
}

export async function expandDepot(
  ctx: AppContext,
  playerId: string,
  requestId: string,
  now: number,
): Promise<Wp7DepotExpandResponse> {
  const seed = await loadWp7Tables(ctx.tables.dir);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepos(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const replay = await repos.wp7.purchases.findByRequest(playerId, requestId);
    if (replay) {
      return { ...parseStoredResult(replay, Wp7DepotExpandResponseSchema), idempotentReplay: true };
    }
    const depotRow = await repos.wp7.depot.find(playerId);
    const purchasedTiers = depotRow?.purchasedTiers ?? 0;
    const nextTier = seed.depotSlots[purchasedTiers];
    if (!nextTier) {
      throw appError('SHOP_LIMIT_REACHED', '仓库已扩容至最大档位', {
        maxTiers: seed.depotSlots.length,
      });
    }
    if (player.gold < nextTier.gold) {
      throw appError('INSUFFICIENT_RESOURCES', `金币不足（需要 ${nextTier.gold}，当前 ${player.gold}）`);
    }
    await repos.players.update(playerId, { gold: player.gold - nextTier.gold, updatedAt: now });
    await repos.p97Consume.recordGold(playerId, {
      amount: nextTier.gold,
      productKind: 'wp7_depot',
      productRefId: `tier:${nextTier.slot}`,
      idempotencyKey: `wp7:depot:${requestId}`,
      now,
    });
    const newPurchased = purchasedTiers + 1;
    await repos.wp7.depot.upsert(playerId, newPurchased, now);
    const wallet = await buildWalletSnapshot(ctx, repos, playerId);
    const response: Wp7DepotExpandResponse = {
      requestId,
      tier: nextTier.slot,
      goldCost: nextTier.gold,
      slotsGained: WP7_DEPOT_SLOTS_PER_TIER,
      purchasedTiers: newPurchased,
      currentSlots: calcDepotSlots(newPurchased),
      wallet,
      idempotentReplay: false,
    };
    await recordPurchase(repos, {
      id: randomUUID(),
      playerId,
      requestId,
      shopType: 'depot',
      offerId: `tier:${nextTier.slot}`,
      quantity: 1,
      cost: [{ kind: 'GOLD', key: 'gold', label: '金币', amount: nextTier.gold }],
      rewards: [
        {
          kind: 'CURRENCY',
          key: 'depot_slots',
          label: `仓库格位 +${WP7_DEPOT_SLOTS_PER_TIER}`,
          amount: WP7_DEPOT_SLOTS_PER_TIER,
        },
      ],
      result: response,
      dateKey: utcDateKey(now),
      now,
    });
    return response;
  });
}

/* -------------------------------------------------------------------------- */
/* 12. VIP 权益（只读投影，无充值来源）                                          */
/* -------------------------------------------------------------------------- */

export async function getVipPrivileges(
  ctx: AppContext,
  playerId: string,
  now: number,
): Promise<Wp7VipPrivilegesResponse> {
  const seed = await loadWp7Tables(ctx.tables.dir);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepos(tx);
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const labels = buildTreasureLabels(seed);
    const progress = ctx.vipConfig.calcProgress(player.vipGrowth);
    const toRow = (row: Wp7TablesData['vipTemplates'][number]): Wp7VipPrivilegeRow => ({
      vipLevel: row.level,
      requiredGold: row.gold,
      changeGoldTimes: row.changeGoldTimes,
      changeGoldMode: row.changeGoldMode,
      godHarvestTimes: row.godHarvestTimes,
      staminaBuyTimes: row.staminaBuyTimes,
      energyBuyTimes: row.energyBuyTimes,
      challengeBuyTimes: row.challengeBuyTimes,
      trainingTimes: row.trainingTimes,
      patrolTimes: row.patrolTimes,
      spiritTrainingTimes: row.spiritTrainingTimes,
      goldenChantharvestTimes: row.goldenChantharvestTimes,
      graveBuyTimes: row.graveBuyTimes,
      sealmonsterRefreshTimes: row.sealmonsterRefreshTimes,
      puzzleTimes: row.puzzleTimes,
      resourceBuyTimes: row.resourceBuyTimes,
      buildingCdLimit: row.buildingCdLimit,
      generalSlot: row.generalSlot,
      trainingSlot: row.trainingSlot,
      desc: row.desc ?? '',
    });
    const levels = seed.vipTemplates
      .slice()
      .sort((a, b) => a.level - b.level)
      .map(toRow);
    const current = levels.find((row) => row.vipLevel === progress.level) ?? levels[0]!;
    const groupRewards = (
      rows: ReadonlyArray<{ vipLevel?: number; treasureType: number; param1: number; param0?: number }>,
      fallbackVipLevel = 0,
    ) => {
      const byLevel = new Map<number, Wp7RewardGrantView[]>();
      for (const row of rows) {
        const mapped = mapRewardForOffer(row.treasureType, row.param1, labels, row.param0);
        if (!mapped.ok) continue;
        const levelKey = row.vipLevel ?? fallbackVipLevel;
        const list = byLevel.get(levelKey) ?? [];
        list.push(...mapped.grants);
        byLevel.set(levelKey, list);
      }
      return [...byLevel.entries()]
        .sort(([a], [b]) => a - b)
        .map(([vipLevel, rewards]) => ({ vipLevel, rewards }));
    };
    const rewardsNews = groupRewards(seed.vipRewardsNews);
    const levelRewards = groupRewards(seed.vipRewardss);
    const dailyGifts = groupRewards(seed.vipDailyGifts);
    return {
      level: progress.level,
      growth: progress.growth,
      nextLevelGrowth: progress.nextLevelGrowth,
      current,
      levels,
      rewardsNews,
      levelRewards,
      dailyGifts,
      levelPatchs: seed.vipLevelPatchs,
      nonPaymentSourceOnly: true,
    };
  });
}

/* -------------------------------------------------------------------------- */
/* 13. 装备/道具出售时登记回购（由 phase5 sellFromInventory 调用）              */
/* -------------------------------------------------------------------------- */

export function buildSellBuybackRecord(params: {
  playerId: string;
  itemId: string;
  quantity: number;
  paidCopper: number;
  basePrice: number;
  now: number;
}): {
  id: string;
  playerId: string;
  itemId: string;
  quantity: number;
  paidCopper: number;
  backPrice: number;
  soldAt: number;
  expiresAt: number;
  boughtBackAt: null;
} {
  return {
    id: randomUUID(),
    playerId: params.playerId,
    itemId: params.itemId,
    quantity: Math.max(1, params.quantity),
    paidCopper: Math.max(0, params.paidCopper),
    backPrice: calcBuybackPrice(params.basePrice, params.quantity),
    soldAt: params.now,
    expiresAt: params.now + WP7_BUYBACK_WINDOW_MS,
    boughtBackAt: null,
  };
}
