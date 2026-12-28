/**
 * Phase 10 WP30 · 内置横屏玩家商城服务端核心逻辑。
 *
 * - 全部价格、限购、特权跨日、砸金蛋保底与发奖 100% 在服务端事务内完成；
 * - 统一使用 ctx.now() 与 ctx.nextSeed()（禁止 Math.random）；
 * - 严禁硬编码支付开关，充值档位下单走既有 PAYMENT_CHANNELS_ENABLED fail-closed。
 */
import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import {
  PAYMENT_DISABLED_REASON,
  createSeededRng,
  type EggPoolConfig,
  type EggPoolItem,
  type MallBuyRequest,
  type MallBuyResponse,
  type MallCrownApplyRequest,
  type MallCurrencyType,
  type MallEggDrawRequest,
  type MallEggDrawResponse,
  type MallEggDrawResultItem,
  type MallEggStateResponse,
  type MallGoodConfig,
  type MallGoodPriceCurrency,
  type MallLedgerResponse,
  type MallLimitCycle,
  type MallOverviewResponse,
  type MallPrivilegeActionRequest,
  type MallPrivilegeActionResponse,
  type Reward,
} from '@js/shared';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import {
  p97PlayerConsumeLedger,
  p97PlayerRechargeLedger,
  playerCrownApplications,
  playerEggLogs,
  playerEggState,
  playerMallPurchases,
  playerPrivilegeCards,
  type PlayerRow,
} from '../db/schema.js';
import { appError } from '../lib/errors.js';
import {
  getEggPoolConfig,
  getMallGoodsConfig,
  getOpsFeatureFlags,
  getPrivilegeCardsConfig,
  getRechargeTiersConfig,
} from './ops-runtime-config.js';
import { recordPlayerConsumeInTx } from './p97-consume-ledger.js';
import { isPaymentChannelsEnabled } from './p97-payment-channels.js';
import { applyRewards } from './rewards.js';

const DAY_MS = 86_400_000;

function dateKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function weekKey(now: number): string {
  const d = new Date(now);
  const utcDay = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() - utcDay + 1);
  return `W-${d.toISOString().slice(0, 10)}`;
}

export function periodKeyForCycle(cycle: MallLimitCycle, now: number): string {
  switch (cycle) {
    case 'daily':
      return `D-${dateKey(now)}`;
    case 'weekly':
      return weekKey(now);
    case 'lifetime':
      return 'LIFETIME';
    case 'none':
    default:
      return 'NONE';
  }
}

function readBalance(player: PlayerRow, currency: MallCurrencyType): number {
  switch (currency) {
    case 'gold':
      return player.gold;
    case 'copper':
      return player.copper;
    case 'spirit':
      return player.spirit;
    case 'friendship':
    default:
      return player.friendship;
  }
}

function currencyLabel(currency: MallCurrencyType): string {
  switch (currency) {
    case 'gold':
      return '金币';
    case 'copper':
      return '铜钱';
    case 'spirit':
      return '灵气';
    case 'friendship':
    default:
      return '友情点';
  }
}

async function deductCurrencyInTx(
  repos: Repositories,
  player: PlayerRow,
  currency: MallCurrencyType,
  amount: number,
  now: number,
): Promise<void> {
  const bal = readBalance(player, currency);
  if (bal < amount) {
    throw appError('INSUFFICIENT_RESOURCES', `${currencyLabel(currency)}不足（需要 ${amount}，当前 ${bal}）`);
  }
  const patch: Partial<PlayerRow> = { updatedAt: now };
  if (currency === 'gold') patch.gold = player.gold - amount;
  else if (currency === 'copper') patch.copper = player.copper - amount;
  else if (currency === 'spirit') patch.spirit = player.spirit - amount;
  else patch.friendship = player.friendship - amount;
  await repos.players.update(player.id, patch);
}

function toWalletSnapshot(ctx: AppContext, player: PlayerRow) {
  const vip = ctx.vipConfig.calcProgress(player.vipGrowth);
  return {
    copper: Math.max(0, player.copper),
    gold: Math.max(0, player.gold),
    spirit: Math.max(0, player.spirit),
    friendship: Math.max(0, player.friendship),
    vipLevel: vip.level,
    vipGrowth: vip.growth,
  };
}

export function isGoodInWindow(good: MallGoodConfig, now: number): boolean {
  if (!good.enabled) return false;
  if (good.startsAt !== undefined && good.startsAt !== null && now < good.startsAt) return false;
  if (good.expiresAt !== undefined && good.expiresAt !== null && now > good.expiresAt) return false;
  return true;
}

export interface MallGoodQuotaSnapshot {
  periodKey: string;
  purchasedCount: number;
  remainingCount: number | null;
}

/** 在事务内读取某礼包当前周期的已购数量与剩余额度（与 overview 同口径）。 */
export async function readMallGoodQuotaInTx(
  tx: DbExecutor,
  playerId: string,
  good: MallGoodConfig,
  now: number,
): Promise<MallGoodQuotaSnapshot> {
  const periodKey = periodKeyForCycle(good.limitCycle, now);
  if (good.limitCycle === 'none' || good.limitCount === 0) {
    return { periodKey, purchasedCount: 0, remainingCount: null };
  }
  const prior = await tx
    .select({ quantity: playerMallPurchases.quantity })
    .from(playerMallPurchases)
    .where(
      and(
        eq(playerMallPurchases.playerId, playerId),
        eq(playerMallPurchases.goodId, good.id),
        eq(playerMallPurchases.periodKey, periodKey),
      ),
    );
  const purchasedCount = prior.reduce((sum, row) => sum + row.quantity, 0);
  return {
    periodKey,
    purchasedCount,
    remainingCount: Math.max(0, good.limitCount - purchasedCount),
  };
}

export interface MallGoodSettlementInput {
  ctx: AppContext;
  tx: DbExecutor;
  repos: Repositories;
  playerId: string;
  good: MallGoodConfig;
  quantity: number;
  requestId: string;
  priceCurrency: MallGoodPriceCurrency;
  totalCost: number;
  periodKey: string;
  purchasedCountBefore: number;
  now: number;
}

/**
 * 礼包成交落库：发奖、写 player_mall_purchases 并返回 MallBuyResponse。
 * 调用方负责完成前置校验、扣费（游戏内货币）或支付订单履约（rmb）。
 */
export async function settleMallGoodPurchaseInTx(
  input: MallGoodSettlementInput,
): Promise<MallBuyResponse> {
  const {
    ctx,
    tx,
    repos,
    playerId,
    good,
    quantity,
    requestId,
    priceCurrency,
    totalCost,
    periodKey,
    purchasedCountBefore,
    now,
  } = input;

  const expandedRewards: Reward[] = good.rewards.map((r) => ({
    ...r,
    amount: r.amount * quantity,
  }));
  await applyRewards(repos, ctx.tables, playerId, expandedRewards, now, ctx.vipConfig);

  const fresh = await repos.players.findById(playerId);
  if (!fresh) throw appError('NOT_FOUND', '玩家不存在');

  const purchasedCount = purchasedCountBefore + quantity;
  const remainingCount =
    good.limitCycle === 'none' || good.limitCount === 0
      ? null
      : Math.max(0, good.limitCount - purchasedCount);

  const purchaseId = `mp_${randomUUID()}`;
  const response: MallBuyResponse = {
    purchaseId,
    requestId,
    goodId: good.id,
    quantity,
    priceCurrency,
    totalCost,
    rewards: expandedRewards,
    wallet: toWalletSnapshot(ctx, fresh),
    purchasedCount,
    remainingCount,
    idempotentReplay: false,
  };

  await tx.insert(playerMallPurchases).values({
    id: purchaseId,
    playerId,
    goodId: good.id,
    periodKey,
    quantity,
    priceCurrency,
    totalCost,
    rewardsJson: JSON.stringify(expandedRewards),
    resultJson: JSON.stringify(response),
    requestId,
    createdAt: now,
  });

  return response;
}

export async function getMallOverview(
  ctx: AppContext,
  playerId: string,
  now: number,
): Promise<MallOverviewResponse> {
  const [goodsCfg, tiersCfg, cardsCfg, eggCfg, flags] = await Promise.all([
    getMallGoodsConfig(ctx.db.db),
    getRechargeTiersConfig(ctx.db.db),
    getPrivilegeCardsConfig(ctx.db.db),
    getEggPoolConfig(ctx.db.db),
    getOpsFeatureFlags(ctx.db.db),
  ]);

  const repos = createRepositories(ctx.db.db);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const [purchases, cardRows, eggRows, rechargeRows, consumeRows] = await Promise.all([
    ctx.db.db.select().from(playerMallPurchases).where(eq(playerMallPurchases.playerId, playerId)),
    ctx.db.db.select().from(playerPrivilegeCards).where(eq(playerPrivilegeCards.playerId, playerId)),
    ctx.db.db.select().from(playerEggState).where(eq(playerEggState.playerId, playerId)).limit(1),
    ctx.db.db.select().from(p97PlayerRechargeLedger).where(eq(p97PlayerRechargeLedger.playerId, playerId)),
    ctx.db.db.select().from(p97PlayerConsumeLedger).where(eq(p97PlayerConsumeLedger.playerId, playerId)),
  ]);

  const today = dateKey(now);
  const purchasedMap = new Map<string, number>();
  for (const p of purchases) {
    const k = `${p.goodId}@@${p.periodKey}`;
    purchasedMap.set(k, (purchasedMap.get(k) ?? 0) + p.quantity);
  }

  const cardByType = new Map(cardRows.map((c) => [c.cardType, c]));
  const rechargedTierIds = new Set(
    rechargeRows
      .filter((r) => r.productKind === 'direct_recharge')
      .map((r) => r.productRefId),
  );
  const vip = ctx.vipConfig.calcProgress(player.vipGrowth);
  const paymentChannelsEnabled = isPaymentChannelsEnabled(ctx);

  const goods = goodsCfg.goods
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((good) => {
      const pKey = periodKeyForCycle(good.limitCycle, now);
      const purchasedCount = good.limitCycle === 'none' ? 0 : (purchasedMap.get(`${good.id}@@${pKey}`) ?? 0);
      const remainingCount =
        good.limitCycle === 'none' || good.limitCount === 0
          ? null
          : Math.max(0, good.limitCount - purchasedCount);
      const inWindow = isGoodInWindow(good, now);
      let unavailableReason: string | null = null;
      if (!flags.playerMallEnabled) unavailableReason = '商城暂未开放';
      else if (!inWindow) unavailableReason = '该礼包当前不在上架时段';
      else if (player.level < good.minLevel) unavailableReason = `需要主公 Lv.${good.minLevel}`;
      else if (remainingCount !== null && remainingCount <= 0) unavailableReason = '已达本周期限购上限';
      else if (good.priceCurrency === 'rmb' && !paymentChannelsEnabled) {
        unavailableReason = PAYMENT_DISABLED_REASON;
      }
      return {
        ...good,
        purchasedCount,
        remainingCount,
        canBuy: unavailableReason === null,
        unavailableReason,
      };
    });

  const rechargeTiers = tiersCfg.tiers
    .filter((t) => t.enabled)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((tier) => ({
      ...tier,
      isFirstEligible: tier.firstDoubleEnabled && !rechargedTierIds.has(tier.id),
    }));

  const privilegeCards = cardsCfg.cards
    .filter((c) => c.enabled)
    .map((card) => {
      const row = cardByType.get(card.cardType);
      const active = Boolean(row && row.expiresAt > now);
      const remainingDays = active && row ? Math.max(1, Math.ceil((row.expiresAt - now) / DAY_MS)) : 0;
      const canClaimToday = active && row?.lastClaimDate !== today;
      return {
        ...card,
        active,
        expiresAt: row?.expiresAt ?? null,
        remainingDays,
        canClaimToday,
        lastClaimDate: row?.lastClaimDate ?? null,
      };
    });

  const eggState = eggRows[0];
  return {
    serverNow: now,
    paymentChannelsEnabled,
    paymentDisabledReason: PAYMENT_DISABLED_REASON,
    isProduction: process.env.NODE_ENV === 'production',
    flags,
    wallet: {
      level: Math.max(1, player.level),
      vipLevel: vip.level,
      vipGrowth: vip.growth,
      nextVipGrowth: vip.nextLevelGrowth,
      copper: Math.max(0, player.copper),
      gold: Math.max(0, player.gold),
      spirit: Math.max(0, player.spirit),
      friendship: Math.max(0, player.friendship),
    },
    goods,
    rechargeTiers,
    privilegeCards,
    eggSummary: {
      singleCostGold: eggCfg.singleCostGold,
      tenCostGold: eggCfg.tenCostGold,
      pityLimit: eggCfg.pityLimit,
      pityCounter: eggState?.pityCounter ?? 0,
      totalDraws: eggState?.totalDraws ?? 0,
      enabled: flags.eggEventEnabled,
    },
    activitySummary: {
      totalRechargeFen: rechargeRows.reduce((sum, r) => sum + r.amountCents, 0),
      totalGoldSpent: consumeRows
        .filter((r) => r.spendKind === 'gold')
        .reduce((sum, r) => sum + r.amount, 0),
    },
  };
}

export async function buyMallGood(
  ctx: AppContext,
  playerId: string,
  body: MallBuyRequest,
  now: number,
): Promise<MallBuyResponse> {
  const [goodsCfg, flags] = await Promise.all([
    getMallGoodsConfig(ctx.db.db),
    getOpsFeatureFlags(ctx.db.db),
  ]);

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const replayRows = await tx
      .select()
      .from(playerMallPurchases)
      .where(
        and(
          eq(playerMallPurchases.playerId, playerId),
          eq(playerMallPurchases.requestId, body.requestId),
        ),
      )
      .limit(1);
    const replay = replayRows[0];
    if (replay) {
      if (replay.goodId !== body.goodId) {
        throw appError('CONFLICT', '幂等 requestId 已被其他商品占用');
      }
      const parsed = JSON.parse(replay.resultJson) as MallBuyResponse;
      return { ...parsed, idempotentReplay: true };
    }

    if (!flags.playerMallEnabled) {
      throw appError('FORBIDDEN', '玩家商城暂未开放');
    }
    const good = goodsCfg.goods.find((g) => g.id === body.goodId);
    if (!good || !isGoodInWindow(good, now)) {
      throw appError('SHOP_ITEM_UNAVAILABLE', '礼包不存在或已下架');
    }
    const priceCurrency = good.priceCurrency;
    if (priceCurrency === 'rmb') {
      throw appError('VALIDATION_ERROR', '该礼包为人民币直购，请通过支付订单购买');
    }

    if (player.level < good.minLevel) {
      throw appError('PREREQUISITE_NOT_MET', `需要主公达到 Lv.${good.minLevel}`);
    }

    const quota = await readMallGoodQuotaInTx(tx, playerId, good, now);
    if (quota.remainingCount !== null && quota.purchasedCount + body.quantity > good.limitCount) {
      throw appError('SHOP_LIMIT_REACHED', `该礼包本周期限购 ${good.limitCount} 次（已购 ${quota.purchasedCount}）`);
    }

    const totalCost = good.price * body.quantity;
    await deductCurrencyInTx(repos, player, priceCurrency, totalCost, now);
    if (priceCurrency === 'gold') {
      await recordPlayerConsumeInTx(
        tx,
        playerId,
        totalCost,
        'gold',
        'player_mall',
        good.id,
        `mall-buy:${body.requestId}`,
        now,
        ctx.db.dialect,
      );
    }

    return settleMallGoodPurchaseInTx({
      ctx,
      tx,
      repos,
      playerId,
      good,
      quantity: body.quantity,
      requestId: body.requestId,
      priceCurrency,
      totalCost,
      periodKey: quota.periodKey,
      purchasedCountBefore: quota.purchasedCount,
      now,
    });
  });
}

const MAX_PRIVILEGE_STACK_DAYS = 90;
const MAX_PENDING_CROWN_APPLICATIONS = 3;

export async function activatePrivilegeCard(
  ctx: AppContext,
  playerId: string,
  body: MallPrivilegeActionRequest,
  now: number,
): Promise<MallPrivilegeActionResponse> {
  const [cardsCfg, flags] = await Promise.all([
    getPrivilegeCardsConfig(ctx.db.db),
    getOpsFeatureFlags(ctx.db.db),
  ]);
  const privilegeGoodId = `privilege:${body.cardType}`;
  const idempotencyRequestId = body.requestId ? `pcard:${body.requestId}` : null;

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    if (idempotencyRequestId) {
      const replayRows = await tx
        .select()
        .from(playerMallPurchases)
        .where(
          and(
            eq(playerMallPurchases.playerId, playerId),
            eq(playerMallPurchases.requestId, idempotencyRequestId),
          ),
        )
        .limit(1);
      const replay = replayRows[0];
      if (replay) {
        if (replay.goodId !== privilegeGoodId) {
          throw appError('CONFLICT', '幂等 requestId 已被其他特权卡占用');
        }
        const parsed = JSON.parse(replay.resultJson) as MallPrivilegeActionResponse;
        return { ...parsed, idempotentReplay: true };
      }
    }

    if (!flags.playerMallEnabled) {
      throw appError('FORBIDDEN', '玩家商城暂未开放');
    }
    const cfg = cardsCfg.cards.find((c) => c.cardType === body.cardType && c.enabled);
    if (!cfg) throw appError('SHOP_ITEM_UNAVAILABLE', '特权卡暂未开放');

    const rows = await tx
      .select()
      .from(playerPrivilegeCards)
      .where(
        and(
          eq(playerPrivilegeCards.playerId, playerId),
          eq(playerPrivilegeCards.cardType, body.cardType),
        ),
      )
      .limit(1);
    const existing = rows[0];
    const baseTime = existing && existing.expiresAt > now ? existing.expiresAt : now;
    const expiresAt = baseTime + cfg.durationDays * DAY_MS;
    const maxStackDays = Math.min(MAX_PRIVILEGE_STACK_DAYS, cfg.durationDays * 3);
    if (expiresAt - now > maxStackDays * DAY_MS) {
      throw appError(
        'CONFLICT',
        `${cfg.name}最长累计有效期为 ${maxStackDays} 天，当前无需重复续费`,
      );
    }

    await deductCurrencyInTx(repos, player, cfg.priceCurrency, cfg.price, now);
    if (cfg.priceCurrency === 'gold') {
      await recordPlayerConsumeInTx(
        tx,
        playerId,
        cfg.price,
        'gold',
        'privilege_card',
        cfg.cardType,
        `pcard-buy:${body.requestId ?? randomUUID()}`,
        now,
        ctx.db.dialect,
      );
    }

    if (existing) {
      await tx
        .update(playerPrivilegeCards)
        .set({ expiresAt, source: 'purchase', updatedAt: now })
        .where(eq(playerPrivilegeCards.id, existing.id));
    } else {
      await tx.insert(playerPrivilegeCards).values({
        id: `pcard_${randomUUID()}`,
        playerId,
        cardType: body.cardType,
        expiresAt,
        lastClaimDate: null,
        source: 'purchase',
        createdAt: now,
        updatedAt: now,
      });
    }

    if (cfg.instantRewards.length > 0) {
      await applyRewards(repos, ctx.tables, playerId, cfg.instantRewards, now, ctx.vipConfig);
    }

    const fresh = await repos.players.findById(playerId);
    if (!fresh) throw appError('NOT_FOUND', '玩家不存在');
    const today = dateKey(now);
    const response: MallPrivilegeActionResponse = {
      cardType: body.cardType,
      active: true,
      expiresAt,
      remainingDays: Math.max(1, Math.ceil((expiresAt - now) / DAY_MS)),
      canClaimToday: existing?.lastClaimDate !== today,
      rewards: cfg.instantRewards,
      wallet: toWalletSnapshot(ctx, fresh),
    };

    if (idempotencyRequestId) {
      await tx.insert(playerMallPurchases).values({
        id: `mp_${randomUUID()}`,
        playerId,
        goodId: privilegeGoodId,
        periodKey: 'PRIVILEGE',
        quantity: 1,
        priceCurrency: cfg.priceCurrency,
        totalCost: cfg.price,
        rewardsJson: JSON.stringify(cfg.instantRewards),
        resultJson: JSON.stringify(response),
        requestId: idempotencyRequestId,
        createdAt: now,
      });
    }

    return response;
  });
}

export async function claimPrivilegeCardDaily(
  ctx: AppContext,
  playerId: string,
  body: MallPrivilegeActionRequest,
  now: number,
): Promise<MallPrivilegeActionResponse> {
  const [cardsCfg, flags] = await Promise.all([
    getPrivilegeCardsConfig(ctx.db.db),
    getOpsFeatureFlags(ctx.db.db),
  ]);
  if (!flags.playerMallEnabled) {
    throw appError('FORBIDDEN', '玩家商城暂未开放');
  }
  const cfg = cardsCfg.cards.find((c) => c.cardType === body.cardType);
  if (!cfg) throw appError('SHOP_ITEM_UNAVAILABLE', '特权卡配置不存在');
  const today = dateKey(now);

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const rows = await tx
      .select()
      .from(playerPrivilegeCards)
      .where(
        and(
          eq(playerPrivilegeCards.playerId, playerId),
          eq(playerPrivilegeCards.cardType, body.cardType),
        ),
      )
      .limit(1);
    const card = rows[0];
    if (!card || card.expiresAt <= now) {
      throw appError('PREREQUISITE_NOT_MET', '尚未激活该特权卡或已过期');
    }
    if (card.lastClaimDate === today) {
      throw appError('EVENT_ALREADY_CLAIMED', '今日特权卡奖励已领取，请明日再来');
    }

    await tx
      .update(playerPrivilegeCards)
      .set({ lastClaimDate: today, updatedAt: now })
      .where(eq(playerPrivilegeCards.id, card.id));
    await applyRewards(repos, ctx.tables, playerId, cfg.dailyRewards, now, ctx.vipConfig);

    const fresh = await repos.players.findById(playerId);
    if (!fresh) throw appError('NOT_FOUND', '玩家不存在');
    return {
      cardType: body.cardType,
      active: true,
      expiresAt: card.expiresAt,
      remainingDays: Math.max(1, Math.ceil((card.expiresAt - now) / DAY_MS)),
      canClaimToday: false,
      rewards: cfg.dailyRewards,
      wallet: toWalletSnapshot(ctx, fresh),
    };
  });
}

function pickWeightedEggItem(pool: EggPoolConfig, rng: () => number, forceGrand: boolean): EggPoolItem {
  if (forceGrand) {
    const grand = pool.items.filter((i) => i.isGrandPrize);
    if (grand.length > 0) {
      const idx = Math.floor(rng() * grand.length) % grand.length;
      return grand[idx]!;
    }
  }
  const totalWeight = pool.items.reduce((sum, item) => sum + item.weight, 0);
  let roll = rng() * totalWeight;
  for (const item of pool.items) {
    roll -= item.weight;
    if (roll < 0) return item;
  }
  return pool.items[pool.items.length - 1]!;
}

export async function getEggState(
  ctx: AppContext,
  playerId: string,
): Promise<MallEggStateResponse> {
  const [poolCfg, flags] = await Promise.all([
    getEggPoolConfig(ctx.db.db),
    getOpsFeatureFlags(ctx.db.db),
  ]);
  const [stateRows, myLogs, grandLogs] = await Promise.all([
    ctx.db.db.select().from(playerEggState).where(eq(playerEggState.playerId, playerId)).limit(1),
    ctx.db.db
      .select()
      .from(playerEggLogs)
      .where(eq(playerEggLogs.playerId, playerId))
      .orderBy(desc(playerEggLogs.createdAt))
      .limit(20),
    ctx.db.db
      .select({
        id: playerEggLogs.id,
        playerId: playerEggLogs.playerId,
        label: playerEggLogs.label,
        createdAt: playerEggLogs.createdAt,
      })
      .from(playerEggLogs)
      .where(eq(playerEggLogs.isGrandPrize, true))
      .orderBy(desc(playerEggLogs.createdAt))
      .limit(10),
  ]);

  const repos = createRepositories(ctx.db.db);
  const nameMap = new Map<string, string>();
  for (const g of grandLogs) {
    if (!nameMap.has(g.playerId)) {
      const p = await repos.players.findById(g.playerId);
      nameMap.set(g.playerId, p?.name ?? '神秘主公');
    }
  }

  return {
    enabled: flags.eggEventEnabled,
    singleCostGold: poolCfg.singleCostGold,
    tenCostGold: poolCfg.tenCostGold,
    pityLimit: poolCfg.pityLimit,
    pityCounter: stateRows[0]?.pityCounter ?? 0,
    totalDraws: stateRows[0]?.totalDraws ?? 0,
    pool: poolCfg.items,
    recentLogs: myLogs.map((l) => ({
      id: l.id,
      poolItemId: l.poolItemId,
      label: l.label,
      rarity: l.rarity as 'common' | 'rare' | 'epic' | 'legend',
      isGrandPrize: Boolean(l.isGrandPrize),
      pityTriggered: Boolean(l.pityTriggered),
      rewards: JSON.parse(l.rewardsJson) as Reward[],
      createdAt: l.createdAt,
    })),
    globalGrandLogs: grandLogs.map((g) => ({
      id: g.id,
      playerName: nameMap.get(g.playerId) ?? '神秘主公',
      label: g.label,
      createdAt: g.createdAt,
    })),
  };
}

export async function drawEgg(
  ctx: AppContext,
  playerId: string,
  body: MallEggDrawRequest,
  now: number,
  broadcastGrand?: (playerName: string, label: string) => void,
): Promise<MallEggDrawResponse> {
  const [poolCfg, flags] = await Promise.all([
    getEggPoolConfig(ctx.db.db),
    getOpsFeatureFlags(ctx.db.db),
  ]);
  if (!flags.eggEventEnabled) {
    throw appError('FORBIDDEN', '砸金蛋活动暂未开放');
  }
  const goldCost = body.count === 10 ? poolCfg.tenCostGold : poolCfg.singleCostGold;

  const outcome = await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const replayLogs = await tx
      .select()
      .from(playerEggLogs)
      .where(
        and(eq(playerEggLogs.playerId, playerId), eq(playerEggLogs.requestId, body.requestId)),
      );
    if (replayLogs.length > 0) {
      if (replayLogs.length !== body.count) {
        throw appError('CONFLICT', '幂等 requestId 已被不同抽取次数占用');
      }
      const [stateRows, consumeRows] = await Promise.all([
        tx
          .select()
          .from(playerEggState)
          .where(eq(playerEggState.playerId, playerId))
          .limit(1),
        tx
          .select({ amount: p97PlayerConsumeLedger.amount })
          .from(p97PlayerConsumeLedger)
          .where(eq(p97PlayerConsumeLedger.idempotencyKey, `egg-draw:${body.requestId}`))
          .limit(1),
      ]);
      const recordedGoldSpent = consumeRows[0]?.amount ?? goldCost;
      return {
        playerName: player.name,
        response: {
          requestId: body.requestId,
          count: body.count,
          goldSpent: recordedGoldSpent,
          results: replayLogs
            .sort((a, b) => a.drawIndex - b.drawIndex)
            .map((l) => ({
              poolItemId: l.poolItemId,
              label: l.label,
              rarity: l.rarity as 'common' | 'rare' | 'epic' | 'legend',
              isGrandPrize: Boolean(l.isGrandPrize),
              pityTriggered: Boolean(l.pityTriggered),
              rewards: JSON.parse(l.rewardsJson) as Reward[],
            })),
          pityCounter: stateRows[0]?.pityCounter ?? 0,
          totalDraws: stateRows[0]?.totalDraws ?? 0,
          gold: player.gold,
          idempotentReplay: true,
        } satisfies MallEggDrawResponse,
        grandLabels: [] as string[],
      };
    }

    await deductCurrencyInTx(repos, player, 'gold', goldCost, now);
    await recordPlayerConsumeInTx(
      tx,
      playerId,
      goldCost,
      'gold',
      'golden_egg',
      `draw_${body.count}`,
      `egg-draw:${body.requestId}`,
      now,
      ctx.db.dialect,
    );

    const stateRows = await tx
      .select()
      .from(playerEggState)
      .where(eq(playerEggState.playerId, playerId))
      .limit(1);
    let pityCounter = stateRows[0]?.pityCounter ?? 0;
    let totalDraws = stateRows[0]?.totalDraws ?? 0;

    const rng = createSeededRng(ctx.nextSeed());
    const results: MallEggDrawResultItem[] = [];
    const mergedRewards: Reward[] = [];
    const grandLabels: string[] = [];

    for (let i = 0; i < body.count; i += 1) {
      const nextPity = pityCounter + 1;
      const forceGrand = nextPity >= poolCfg.pityLimit;
      const picked = pickWeightedEggItem(poolCfg, () => rng.next(), forceGrand);
      const pityTriggered = forceGrand && picked.isGrandPrize;
      pityCounter = picked.isGrandPrize ? 0 : nextPity;
      totalDraws += 1;

      results.push({
        poolItemId: picked.id,
        label: picked.label,
        rarity: picked.rarity,
        isGrandPrize: picked.isGrandPrize,
        pityTriggered,
        rewards: picked.rewards,
      });
      mergedRewards.push(...picked.rewards);
      if (picked.isGrandPrize) grandLabels.push(picked.label);

      await tx.insert(playerEggLogs).values({
        id: `egg_${randomUUID()}`,
        playerId,
        requestId: body.requestId,
        drawIndex: i,
        poolItemId: picked.id,
        label: picked.label,
        rarity: picked.rarity,
        isGrandPrize: picked.isGrandPrize,
        pityTriggered,
        rewardsJson: JSON.stringify(picked.rewards),
        createdAt: now,
      });
    }

    if (stateRows[0]) {
      await tx
        .update(playerEggState)
        .set({ pityCounter, totalDraws, updatedAt: now })
        .where(eq(playerEggState.playerId, playerId));
    } else {
      await tx.insert(playerEggState).values({
        playerId,
        pityCounter,
        totalDraws,
        updatedAt: now,
      });
    }

    await applyRewards(repos, ctx.tables, playerId, mergedRewards, now, ctx.vipConfig);
    const fresh = await repos.players.findById(playerId);
    if (!fresh) throw appError('NOT_FOUND', '玩家不存在');

    return {
      playerName: fresh.name,
      response: {
        requestId: body.requestId,
        count: body.count,
        goldSpent: goldCost,
        results,
        pityCounter,
        totalDraws,
        gold: fresh.gold,
        idempotentReplay: false,
      } satisfies MallEggDrawResponse,
      grandLabels,
    };
  });

  if (poolCfg.broadcastGrandPrize && broadcastGrand && outcome.grandLabels.length > 0) {
    for (const label of outcome.grandLabels) {
      broadcastGrand(outcome.playerName, label);
    }
  }
  return outcome.response;
}

export async function getMallLedger(
  ctx: AppContext,
  playerId: string,
): Promise<MallLedgerResponse> {
  const repos = createRepositories(ctx.db.db);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const vip = ctx.vipConfig.calcProgress(player.vipGrowth);

  const [consumes, recharges] = await Promise.all([
    ctx.db.db
      .select()
      .from(p97PlayerConsumeLedger)
      .where(eq(p97PlayerConsumeLedger.playerId, playerId))
      .orderBy(desc(p97PlayerConsumeLedger.createdAt))
      .limit(50),
    ctx.db.db
      .select()
      .from(p97PlayerRechargeLedger)
      .where(eq(p97PlayerRechargeLedger.playerId, playerId))
      .orderBy(desc(p97PlayerRechargeLedger.createdAt))
      .limit(50),
  ]);

  return {
    vipLevel: vip.level,
    vipGrowth: vip.growth,
    nextVipGrowth: vip.nextLevelGrowth,
    consumeEntries: consumes.map((c) => ({
      id: c.id,
      amount: c.amount,
      currency: c.spendKind,
      productKind: c.productKind,
      productRefId: c.productRefId,
      createdAt: c.createdAt,
    })),
    rechargeEntries: recharges.map((r) => ({
      id: r.id,
      amountFen: r.amountCents,
      source: r.source,
      tierId: r.productRefId || null,
      createdAt: r.createdAt,
    })),
  };
}

export async function submitCrownApplication(
  ctx: AppContext,
  playerId: string,
  body: MallCrownApplyRequest,
  now: number,
) {
  const flags = await getOpsFeatureFlags(ctx.db.db);
  if (!flags.crownApplyEnabled) {
    throw appError('FORBIDDEN', '自助冠名申请暂未开放');
  }
  const repos = createRepositories(ctx.db.db);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const pendingRows = await ctx.db.db
    .select({ id: playerCrownApplications.id })
    .from(playerCrownApplications)
    .where(
      and(
        eq(playerCrownApplications.playerId, playerId),
        eq(playerCrownApplications.status, 'pending'),
      ),
    )
    .limit(MAX_PENDING_CROWN_APPLICATIONS);
  if (pendingRows.length >= MAX_PENDING_CROWN_APPLICATIONS) {
    throw appError(
      'CONFLICT',
      `当前待审核的冠名申请已达上限（${MAX_PENDING_CROWN_APPLICATIONS} 条），请等待审核后再提交`,
    );
  }

  const id = `crown_${randomUUID()}`;
  const row = {
    id,
    playerId,
    playerName: player.name,
    requestedTitle: body.requestedTitle,
    note: body.note ?? '',
    status: 'pending' as const,
    reviewNote: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.db.insert(playerCrownApplications).values(row);
  return row;
}

export async function listMyCrownApplications(ctx: AppContext, playerId: string) {
  const rows = await ctx.db.db
    .select()
    .from(playerCrownApplications)
    .where(eq(playerCrownApplications.playerId, playerId))
    .orderBy(desc(playerCrownApplications.createdAt))
    .limit(20);
  return rows;
}
