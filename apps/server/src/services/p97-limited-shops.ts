import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  INITIAL_MAIN_HERO_DIVINE_SOUL,
  INITIAL_MAIN_HERO_PRACTICE,
  P97LimitedShopBuyResponseSchema,
  P97LimitedShopSeedSchema,
  parseWp10InstanceCurrencyId,
  resolveTreasureReward,
  type EventWindowView,
  type PaymentDefaultEventWindow,
  type P97LimitedShopBuyRequest,
  type P97LimitedShopBuyResponse,
  type P97LimitedShopCatalogResponse,
  type P97LimitedShopItemView,
  type P97LimitedShopSeed,
  type P97ShopLimitItemSourceRow,
  type Reward,
  type Wp7RewardGrant,
} from '@js/shared';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { AppContext } from '../context.js';
import {
  createP97LimitedShopRepository,
  ensureP97LimitedShopSchema,
  type LimitedShopPurchaseRow,
} from '../db/p97-limited-shops.schema.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { getEffectiveEventWindow } from './p97-payment-channels.js';
import { recordPlayerConsumeInTx } from './p97-consume-ledger.js';
import { applyRewards } from './rewards.js';

export const LIMITED_SHOP_EVENT_KEY = 'shop_limit' as const;
export const LIMITED_SHOP_CYCLE_MS = 86_400_000;
const DEFAULT_TABLES_PATH = path.resolve(
  SERVER_ROOT,
  '../../data/tables/seed/p97-limited-shops.json',
);
const seedCache = new Map<string, P97LimitedShopSeed>();

export interface ScheduledLimitedShopWave {
  waveId: number;
  startsAt: number;
  endsAt: number;
}

export type LimitedShopWindowResolver = (
  ctx: AppContext,
  fallback: PaymentDefaultEventWindow,
  now: number,
) => Promise<EventWindowView | null> | EventWindowView | null;

export interface P97LimitedShopServiceOptions {
  resolveWindow?: LimitedShopWindowResolver;
  paymentChannelsEnabled?: boolean;
}

export async function loadP97LimitedShopSeed(
  tablesDir?: string,
): Promise<P97LimitedShopSeed> {
  const envPath = process.env.P97_LIMITED_SHOPS_FILE?.trim();
  const candidate = tablesDir ? path.join(tablesDir, 'p97-limited-shops.json') : null;
  const resolved = envPath
    ? path.resolve(envPath)
    : candidate && existsSync(candidate)
      ? candidate
      : DEFAULT_TABLES_PATH;
  const cached = seedCache.get(resolved);
  if (cached) return cached;
  const raw = await readFile(resolved, 'utf8');
  const parsed = P97LimitedShopSeedSchema.parse(JSON.parse(raw) as unknown);
  seedCache.set(resolved, parsed);
  return parsed;
}

export function resolveScheduledLimitedShopWave(
  seed: P97LimitedShopSeed,
  now: number,
): ScheduledLimitedShopWave {
  const limits = seed.tables.shop_limits
    .slice()
    .sort((left, right) => left.start_time - right.start_time);
  const firstStartMs = seed.meta.firstWaveStartSeconds * 1000;
  const cycleMs =
    seed.meta.lastWaveEndSeconds * 1000 - seed.meta.firstWaveStartSeconds * 1000;
  if (cycleMs <= 0 || limits.length === 0) {
    throw new Error('限时商店原版波次配置为空');
  }
  const elapsed = now - firstStartMs;
  const cycleIndex = Math.floor(elapsed / cycleMs);
  const withinCycle = elapsed - cycleIndex * cycleMs;
  const dayIndex = Math.min(
    limits.length - 1,
    Math.floor(withinCycle / LIMITED_SHOP_CYCLE_MS),
  );
  const wave = limits[dayIndex];
  if (!wave) throw new Error('限时商店波次下标越界');
  const startsAt = firstStartMs + cycleIndex * cycleMs + dayIndex * LIMITED_SHOP_CYCLE_MS;
  return { waveId: wave.id, startsAt, endsAt: startsAt + LIMITED_SHOP_CYCLE_MS };
}

export function buildLimitedShopDefaultWindow(
  seed: P97LimitedShopSeed,
  now: number,
): PaymentDefaultEventWindow {
  const scheduled = resolveScheduledLimitedShopWave(seed, now);
  return {
    eventKey: LIMITED_SHOP_EVENT_KEY,
    enabled: true,
    startsAt: scheduled.startsAt,
    endsAt: scheduled.endsAt,
    waveId: String(scheduled.waveId),
  };
}

function normalizeWindow(
  view: EventWindowView | null,
  fallback: PaymentDefaultEventWindow,
): EventWindowView {
  if (view) {
    return {
      ...view,
      startsAt: view.startsAt ?? fallback.startsAt,
      endsAt: view.endsAt ?? fallback.endsAt,
      waveId: view.waveId ?? fallback.waveId ?? null,
    };
  }
  return {
    eventKey: LIMITED_SHOP_EVENT_KEY,
    enabled: false,
    startsAt: fallback.startsAt,
    endsAt: fallback.endsAt,
    waveId: fallback.waveId ?? null,
    source: 'schedule',
    active: false,
    updatedAt: null,
  };
}

async function resolveEffectiveWindow(
  ctx: AppContext,
  fallback: PaymentDefaultEventWindow,
  now: number,
  options: P97LimitedShopServiceOptions,
): Promise<EventWindowView> {
  const view = options.resolveWindow
    ? await options.resolveWindow(ctx, fallback, now)
    : await getEffectiveEventWindow(ctx, LIMITED_SHOP_EVENT_KEY, [fallback], now);
  return normalizeWindow(view, fallback);
}

function resolveWaveId(
  view: EventWindowView,
  seed: P97LimitedShopSeed,
  scheduled: ScheduledLimitedShopWave,
): { waveId: number; valid: boolean } {
  const byId = new Map(seed.tables.shop_limits.map((row) => [row.id, row]));
  if (view.waveId === null) return { waveId: scheduled.waveId, valid: true };
  const parsed =
    view.waveId !== null && /^\d+$/.test(view.waveId) ? Number(view.waveId) : NaN;
  if (Number.isSafeInteger(parsed) && byId.has(parsed)) {
    return { waveId: parsed, valid: true };
  }
  return { waveId: scheduled.waveId, valid: false };
}

function waveItems(
  seed: P97LimitedShopSeed,
  waveId: number,
): P97ShopLimitItemSourceRow[] {
  return seed.tables.shop_limit_items
    .filter((item) => item.idshop_limit === waveId)
    .sort((left, right) => left.id - right.id);
}

/**
 * 当前阶段按原版 `treasure_type` 折叠至对应通用钱包/道具（不按 `param0` 细分子项），
 * `param0` 仍随目录视图透传保留，便于后续按需扩展细粒度道具/将魂映射。
 */
function resolveItemReward(item: P97ShopLimitItemSourceRow) {
  return resolveTreasureReward(item.treasure_type, item.param1, item.param0);
}

function formatGrant(grant: Wp7RewardGrant): string {
  return `${grant.label} ×${grant.amount}`;
}

function buildItemView(
  item: P97ShopLimitItemSourceRow,
  active: boolean,
  purchased: boolean,
  gold: number,
): P97LimitedShopItemView {
  const resolved = resolveItemReward(item);
  const reward = resolved.ok ? resolved.grant : null;
  const unavailableReason = !active
    ? '限时特惠当前未开放'
    : purchased
      ? '本期该商品已购买'
      : !resolved.ok
        ? resolved.reason
        : null;
  const discountPct =
    item.original_price > 0
      ? Math.round(((item.original_price - item.price) * 100) / item.original_price)
      : 0;
  return {
    itemId: item.id,
    shopLimitId: item.idshop_limit,
    treasureType: item.treasure_type,
    param0: item.param0 ?? null,
    param1: item.param1,
    price: item.price,
    originalPrice: item.original_price,
    discountPct: Math.max(0, Math.min(100, discountPct)),
    quality: item.quality,
    name: reward ? `限时特惠 · ${reward.label}` : `原版限时特惠 #${item.id}`,
    description: reward
      ? `${formatGrant(reward)}，原价 ${item.original_price}，限时 ${item.price} 金币`
      : `原版宝藏类型 #${item.treasure_type}（数量 ${item.param1}），暂不可入账`,
    reward,
    available: active && !purchased && resolved.ok,
    purchased,
    canAfford: gold >= item.price,
    unavailableReason,
  };
}

function toShopWindow(view: EventWindowView) {
  const waveId =
    view.waveId !== null && /^\d+$/.test(view.waveId) ? Number(view.waveId) : null;
  return {
    eventKey: LIMITED_SHOP_EVENT_KEY,
    active: view.active,
    startsAt: view.startsAt ?? 0,
    endsAt: view.endsAt ?? 0,
    source: view.source,
    waveId: waveId !== null && Number.isSafeInteger(waveId) ? waveId : null,
  } as const;
}

export async function getLimitedShopCatalog(
  ctx: AppContext,
  playerId: string,
  now: number,
  options: P97LimitedShopServiceOptions = {},
): Promise<P97LimitedShopCatalogResponse> {
  await ensureP97LimitedShopSchema(ctx.db);
  const seed = await loadP97LimitedShopSeed(ctx.tables.dir);
  const scheduled = resolveScheduledLimitedShopWave(seed, now);
  const fallback = buildLimitedShopDefaultWindow(seed, now);
  const view = await resolveEffectiveWindow(ctx, fallback, now, options);
  const waveChoice = resolveWaveId(view, seed, scheduled);
  const waveId = waveChoice.waveId;
  const active = view.active && waveChoice.valid;

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const purchases = await createP97LimitedShopRepository(
      tx,
      ctx.db.dialect,
    ).listByWave(playerId, waveId);
    const purchasedIds = new Set(purchases.map((row) => row.itemId));
    return {
      eventKey: LIMITED_SHOP_EVENT_KEY,
      active,
      serverNow: now,
      window: toShopWindow(view),
      waveId,
      wallet: { gold: player.gold, copper: player.copper },
      items: waveItems(seed, waveId).map((item) =>
        buildItemView(item, active, purchasedIds.has(item.id), player.gold),
      ),
    };
  });
}

function rewardToGrantResponse(grant: Wp7RewardGrant): Reward {
  switch (grant.kind) {
    case 'COPPER':
    case 'GOLD':
    case 'SPIRIT':
    case 'STAMINA':
    case 'FRIENDSHIP':
    case 'PLAYER_EXP':
      return { type: grant.kind, amount: grant.amount };
    case 'ITEM':
      return { type: 'ITEM', itemId: grant.key, amount: grant.amount };
    case 'CURRENCY':
    case 'PRACTICE':
    case 'DIVINE_SOUL':
      return {
        type: 'CURRENCY',
        amount: grant.amount,
        currencyId: grant.key,
        currencyLabel: grant.label,
      };
  }
}

async function applyLimitedShopGrant(
  repos: Repositories,
  ctx: AppContext,
  playerId: string,
  grant: Wp7RewardGrant,
  now: number,
): Promise<Reward> {
  if (grant.kind === 'CURRENCY') {
    if (parseWp10InstanceCurrencyId(grant.key)) {
      // Ch.03：实例类奖励（装备/护符/法宝/宝石/符石）必须落成 wp10 实体实例，不得写入钱包。
      const reward = rewardToGrantResponse(grant);
      await applyRewards(repos, ctx.tables, playerId, [reward], now, ctx.vipConfig);
      return reward;
    }
    await repos.wp7.currencies.add(playerId, grant.key, grant.amount, now);
    return rewardToGrantResponse(grant);
  }
  if (grant.kind === 'PRACTICE' || grant.kind === 'DIVINE_SOUL') {
    const current = await repos.mainHero.getCurrencies(playerId);
    const practice =
      (current?.practice ?? INITIAL_MAIN_HERO_PRACTICE) +
      (grant.kind === 'PRACTICE' ? grant.amount : 0);
    const divineSoul =
      (current?.divineSoul ?? INITIAL_MAIN_HERO_DIVINE_SOUL) +
      (grant.kind === 'DIVINE_SOUL' ? grant.amount : 0);
    await repos.mainHero.upsertCurrencies(playerId, practice, divineSoul, now);
    return rewardToGrantResponse(grant);
  }
  if (grant.kind === 'ITEM' && !ctx.tables.itemsById.has(grant.key)) {
    throw appError('SHOP_ITEM_UNAVAILABLE', `道具 ${grant.key} 不存在`);
  }
  const reward = rewardToGrantResponse(grant);
  await applyRewards(repos, ctx.tables, playerId, [reward], now, ctx.vipConfig);
  return reward;
}

function parsePurchaseResult(row: LimitedShopPurchaseRow): P97LimitedShopBuyResponse {
  let raw: unknown;
  try {
    raw = JSON.parse(row.resultJson) as unknown;
  } catch {
    throw new Error(`限时商店购买快照损坏: ${row.id}`);
  }
  const parsed = P97LimitedShopBuyResponseSchema.parse(raw);
  return { ...parsed, idempotentReplay: true };
}

export async function buyLimitedShopItem(
  ctx: AppContext,
  playerId: string,
  body: P97LimitedShopBuyRequest,
  now: number,
  options: P97LimitedShopServiceOptions = {},
): Promise<P97LimitedShopBuyResponse> {
  await ensureP97LimitedShopSchema(ctx.db);
  const seed = await loadP97LimitedShopSeed(ctx.tables.dir);
  const scheduled = resolveScheduledLimitedShopWave(seed, now);
  const fallback = buildLimitedShopDefaultWindow(seed, now);
  const view = await resolveEffectiveWindow(ctx, fallback, now, options);

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const shopRepo = createP97LimitedShopRepository(tx, ctx.db.dialect);
    const replay = await shopRepo.findByRequest(playerId, body.requestId);
    if (replay) {
      if (replay.itemId !== body.itemId) {
        throw appError('CONFLICT', '幂等请求 ID 已被其他限时商品占用', {
          requestId: body.requestId,
          expectedItemId: replay.itemId,
          receivedItemId: body.itemId,
        });
      }
      return parsePurchaseResult(replay);
    }

    if (!view.active) {
      throw appError('EVENT_EXPIRED', '限时特惠当前未开放');
    }
    const waveChoice = resolveWaveId(view, seed, scheduled);
    if (!waveChoice.valid) {
      throw appError('EVENT_NOT_FOUND', 'GM 覆盖的限时特惠波次不存在');
    }
    const waveId = waveChoice.waveId;
    const item = waveItems(seed, waveId).find((row) => row.id === body.itemId);
    if (!item) {
      throw appError('EVENT_NOT_FOUND', '该商品不属于当前限时特惠波次');
    }
    const existing = await shopRepo.findByWaveItem(playerId, waveId, item.id);
    if (existing) {
      throw appError('SHOP_LIMIT_REACHED', '本期该商品已购买，不可重复购买', {
        shopLimitId: waveId,
        itemId: item.id,
      });
    }
    const resolved = resolveItemReward(item);
    if (!resolved.ok) {
      throw appError('SHOP_ITEM_UNAVAILABLE', resolved.reason, {
        treasureType: item.treasure_type,
      });
    }
    if (player.gold < item.price) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `金币不足（需要 ${item.price}，当前 ${player.gold}）`,
      );
    }

    const purchaseId = `lsp_${randomUUID()}`;
    await repos.players.update(playerId, {
      gold: player.gold - item.price,
      updatedAt: now,
    });
    await recordPlayerConsumeInTx(
      tx,
      playerId,
      item.price,
      'gold',
      'limited_shop',
      `${waveId}:${item.id}`,
      `limited-shop:${body.requestId}`,
      now,
      ctx.db.dialect,
    );
    const appliedReward = await applyLimitedShopGrant(
      repos,
      ctx,
      playerId,
      resolved.grant,
      now,
    );
    const fresh = await repos.players.findById(playerId);
    if (!fresh) throw appError('NOT_FOUND', '玩家不存在');
    const cost: Wp7RewardGrant = {
      kind: 'GOLD',
      key: 'gold',
      label: '金币',
      amount: item.price,
    };
    const response: P97LimitedShopBuyResponse = {
      purchaseId,
      requestId: body.requestId,
      shopLimitId: waveId,
      itemId: item.id,
      pricePaid: item.price,
      cost,
      rewards: [appliedReward],
      wallet: { gold: fresh.gold, copper: fresh.copper },
      purchased: true,
      idempotentReplay: false,
    };
    await shopRepo.insert({
      id: purchaseId,
      playerId,
      shopLimitId: waveId,
      itemId: item.id,
      requestId: body.requestId,
      pricePaid: item.price,
      rewardsJson: JSON.stringify(response.rewards),
      resultJson: JSON.stringify(response),
      purchasedAt: now,
    });
    return response;
  });
}
