/**
 * Phase 9.7 WP18 authoritative live-ops service.
 *
 * All prices, eligibility, weighted outcomes, claim uniqueness and reward
 * settlement are decided on the server.  Payment gating and recharge/window
 * persistence are delegated to the shared p97-payment-channels service.
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { and, eq, gte, lt, sql } from 'drizzle-orm';
import {
  INITIAL_MAIN_HERO_DIVINE_SOUL,
  INITIAL_MAIN_HERO_PRACTICE,
  PAYMENT_DISABLED_REASON,
  P97MonetizationSeedSchema,
  PaymentOrderIntentSchema,
  canonicalizeHeroGid,
  canonicalizeHeroTemplateId,
  createSeededRng,
  goldToRechargeCents,
  pickByChance,
  parseWp10InstanceCurrencyId,
  rechargeCentsToGold,
  resolveTreasureCost,
  resolveTreasureReward,
  treasureLabel,
  type P97ActionResponse,
  type P97CostTimesClaimRequest,
  type P97FirstRechargeClaimRequest,
  type P97GrouponClaimRequest,
  type P97GrouponJoinRequest,
  type P97LiveOpsStateResponse,
  type PaymentDefaultEventWindow,
  type P97LotteryDrawRequest,
  type P97MonetizationSeed,
  type P97OfferView,
  type P97RawRewardView,
  type P97RechargeChestClaimRequest,
  type P97SpGeneralDrawRequest,
  type P97WalletView,
  type CreatePaymentOrderRequest,
  type PaymentFulfillCallbackResponse,
  type PaymentOrderIntent,
  type PaymentProductKind,
  type Reward,
} from '@js/shared';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import type { SchemaDialect } from '../db/schema.js';
import {
  ensureP97MonetizationSchema,
  ensureGrouponPool,
  getP97MonetizationTables,
} from '../db/p97-monetization-events.schema.js';
import {
  createP97PaymentRepository,
  ensureP97PaymentSchema,
  getP97PaymentTables,
  type PaymentOrderIntentRow,
} from '../db/p97-payment-events.schema.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { getMallGoodsConfig, getOpsFeatureFlags } from './ops-runtime-config.js';
import {
  isGoodInWindow,
  readMallGoodQuotaInTx,
  settleMallGoodPurchaseInTx,
} from './p10-player-mall.js';
import { recordPlayerConsumeInTx } from './p97-consume-ledger.js';
import {
  assertPaymentChannelEnabled,
  fulfillPaymentOrderIntentWithEffects,
  isEventWindowOpen,
  isPaymentChannelsEnabled,
  listEventWindowViews,
} from './p97-payment-channels.js';
import { applyRewards } from './rewards.js';

export { recordPlayerConsume } from './p97-consume-ledger.js';

const SEED_FILE = 'p97-monetization-events.json';
const CONFIG_CACHE = new Map<string, Promise<P97MonetizationSeed>>();
const MS_PER_DAY = 86_400_000;
export const P97_GROUPON_JOIN_GOLD_COST = 100;

const EVENT_LABELS = Object.freeze({
  first_recharge: '首充与首单',
  growth_fund: '成长基金',
  gift_bag: '原版礼包',
  groupon: '全服团购',
  recharge_activity: '累充活动',
  consume_activity: '消费返利',
  cost_times: '消费次数回馈',
  sp_general_event: '限时神将',
  lottery_event: '皇彩抽奖',
  packgeneral: '限时神将礼包',
} as const);

const SP_GENERAL_HERO_TEMPLATES: Readonly<Record<number, string>> = Object.freeze({
  282: 'hero_gen_84',
});
const PACK_GENERAL_HERO_TEMPLATES: Readonly<Record<number, string>> = Object.freeze({
  2568: 'hero_gen_1284',
});

export const P97_RECHARGE_SKU_CENTS: Readonly<Record<string, number>> = Object.freeze({
  pack_60: 600,
  pack_300: 3000,
  pack_680: 6800,
  pack_1000: 10000,
  pack_2000: 20000,
});

export const P97_MONETIZATION_EVENT_WINDOWS: readonly PaymentDefaultEventWindow[] = Object.freeze(
  (Object.keys(EVENT_LABELS) as Array<keyof typeof EVENT_LABELS>).map((eventKey) => ({
    eventKey,
    enabled: true,
    startsAt: 0,
    endsAt: null,
    waveId: eventKey === 'cost_times' ? '26' : eventKey === 'packgeneral' ? '2' : null,
  })),
);

interface RawRewardInput {
  treasureType: number;
  amount: number;
  param0?: number;
}

interface ClaimScope {
  eventKey: string;
  periodKey: string;
  slotKey: string;
  sourceTable: string;
}

interface WalletPeriodStarts {
  rechargeStartsAt: number;
  consumeMonthStartsAt: number;
  consumeDayStartsAt: number;
}

interface ActivityPeriod {
  start: number;
  end: number;
  periodKey: string;
  active: boolean;
}

function first<T>(rows: readonly T[]): T | null {
  return rows[0] ?? null;
}

function resolveConfigPath(tablesDir: string): string {
  const candidate = path.join(tablesDir, SEED_FILE);
  if (path.isAbsolute(candidate)) return candidate;
  return path.resolve(SERVER_ROOT, candidate);
}

export function loadP97MonetizationConfig(tablesDir: string): Promise<P97MonetizationSeed> {
  const resolved = resolveConfigPath(tablesDir);
  const cached = CONFIG_CACHE.get(resolved);
  if (cached) return cached;
  const pending = readFile(resolved, 'utf8')
    .then((raw) => P97MonetizationSeedSchema.parse(JSON.parse(raw) as unknown))
    .catch((error: unknown) => {
      CONFIG_CACHE.delete(resolved);
      throw error;
    });
  CONFIG_CACHE.set(resolved, pending);
  return pending;
}

export function utcDateKeyP97(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function utcMonthKeyP97(now: number): string {
  return new Date(now).toISOString().slice(0, 7);
}

function utcMonthRange(now: number): { start: number; end: number } {
  const date = new Date(now);
  return {
    start: Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1),
    end: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1),
  };
}

function utcDayRange(now: number): { start: number; end: number } {
  const date = new Date(now);
  const start = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
  );
  return { start, end: start + MS_PER_DAY };
}

function resolveActivityPeriod(
  eventKey: keyof typeof EVENT_LABELS,
  unit: 'month' | 'day',
  windows: ReadonlyMap<string, { startsAt: number | null; endsAt: number | null; source: string; active: boolean }>,
  now: number,
): ActivityPeriod {
  const calendar = unit === 'month' ? utcMonthRange(now) : utcDayRange(now);
  const window = windows.get(eventKey);
  const start = Math.max(calendar.start, window?.startsAt ?? calendar.start);
  const end = Math.min(calendar.end, window?.endsAt ?? calendar.end);
  const baseKey =
    unit === 'month'
      ? `month:${utcMonthKeyP97(now)}`
      : `day:${utcDateKeyP97(now)}`;
  const hasWindowBounds =
    window?.source === 'gm_override' &&
    (window.startsAt !== null || window.endsAt !== null);
  return {
    start,
    end,
    periodKey: hasWindowBounds ? `${baseKey}:${start}-${end}` : baseKey,
    active: window?.active === true,
  };
}

function defaultWalletPeriodStarts(now: number): WalletPeriodStarts {
  const month = utcMonthRange(now);
  const day = utcDayRange(now);
  return {
    rechargeStartsAt: month.start,
    consumeMonthStartsAt: month.start,
    consumeDayStartsAt: day.start,
  };
}

function rawView(input: RawRewardInput): P97RawRewardView {
  return {
    treasureType: input.treasureType,
    amount: input.amount,
    ...(input.param0 !== undefined ? { param0: input.param0 } : {}),
    label: treasureLabel(input.treasureType),
  };
}

function toRawViews(inputs: readonly RawRewardInput[]): P97RawRewardView[] {
  // ref: 已解码种子中 treasure_type<=0（如 -1）为「空奖励槽」哨兵，视图层不输出（P97RawRewardViewSchema.treasureType 为正整数）。
  return inputs
    .filter((input) => input.amount > 0 && input.treasureType > 0)
    .map((entry) => rawView(entry));
}

function toPreviewRewards(inputs: readonly RawRewardInput[]): Reward[] {
  const merged = new Map<string, Reward>();
  for (const input of inputs) {
    if (input.amount <= 0 || input.treasureType <= 0) continue;
    const resolved = resolveTreasureReward(input.treasureType, input.amount, input.param0);
    if (!resolved.ok) continue;
    const { kind, key } = resolved.grant;
    let reward: Reward | null = null;
    if (
      kind === 'COPPER' ||
      kind === 'GOLD' ||
      kind === 'SPIRIT' ||
      kind === 'STAMINA' ||
      kind === 'FRIENDSHIP' ||
      kind === 'PLAYER_EXP'
    ) {
      reward = { type: kind, amount: input.amount };
    } else if (kind === 'ITEM') {
      reward = { type: 'ITEM', itemId: key, amount: input.amount };
    } else if (
      kind === 'CURRENCY' ||
      kind === 'PRACTICE' ||
      kind === 'DIVINE_SOUL'
    ) {
      reward = {
        type: 'CURRENCY',
        currencyId: key,
        currencyLabel: resolved.grant.label,
        amount: input.amount,
      };
    }
    if (!reward) continue;
    const mergeKey =
      reward.type === 'ITEM'
        ? `ITEM:${reward.itemId ?? ''}`
        : reward.type === 'CURRENCY'
          ? `CURRENCY:${reward.currencyId ?? ''}`
          : reward.type;
    const existing = merged.get(mergeKey);
    merged.set(
      mergeKey,
      existing ? { ...existing, amount: existing.amount + reward.amount } : reward,
    );
  }
  return [...merged.values()];
}

async function applyRawRewards(
  repos: Repositories,
  ctx: AppContext,
  playerId: string,
  inputs: readonly RawRewardInput[],
  now: number,
): Promise<Reward[]> {
  const rewardList: Reward[] = [];
  let practice = 0;
  let divineSoul = 0;
  const currencies = new Map<string, number>();
  for (const input of inputs) {
    // ref: 已解码种子中 treasure_type<=0（如 -1）为空奖励槽哨兵，领奖通道与视图层统一跳过。
    if (input.amount <= 0 || input.treasureType <= 0) continue;
    const resolved = resolveTreasureReward(input.treasureType, input.amount, input.param0);
    if (!resolved.ok) {
      throw appError(
        'INTERNAL_ERROR',
        `原版奖励类型 ${input.treasureType} 尚未映射，拒绝静默丢失奖励`,
      );
    }
    const grant = resolved.grant;
    if (grant.kind === 'PRACTICE') practice += grant.amount;
    else if (grant.kind === 'DIVINE_SOUL') divineSoul += grant.amount;
    else if (grant.kind === 'CURRENCY') {
      if (parseWp10InstanceCurrencyId(grant.key)) {
        // Ch.03：实例类奖励交给 applyRewards 落成 wp10 实体实例。
        rewardList.push({
          type: 'CURRENCY',
          currencyId: grant.key,
          currencyLabel: grant.label,
          amount: grant.amount,
        });
      } else {
        currencies.set(grant.key, (currencies.get(grant.key) ?? 0) + grant.amount);
      }
    } else if (grant.kind === 'ITEM') {
      if (!ctx.tables.itemsById.has(grant.key)) {
        throw appError('INTERNAL_ERROR', `奖励道具 ${grant.key} 不存在`);
      }
      rewardList.push({ type: 'ITEM', itemId: grant.key, amount: grant.amount });
    } else {
      rewardList.push({ type: grant.kind, amount: grant.amount });
    }
  }
  if (rewardList.length > 0) {
    await applyRewards(repos, ctx.tables, playerId, rewardList, now, ctx.vipConfig);
  }
  if (practice > 0 || divineSoul > 0) {
    const current = await repos.mainHero.getCurrencies(playerId);
    await repos.mainHero.upsertCurrencies(
      playerId,
      (current?.practice ?? INITIAL_MAIN_HERO_PRACTICE) + practice,
      (current?.divineSoul ?? INITIAL_MAIN_HERO_DIVINE_SOUL) + divineSoul,
      now,
    );
  }
  for (const [key, delta] of currencies) {
    await repos.wp7.currencies.add(playerId, key, delta, now);
  }
  return toPreviewRewards(inputs);
}

async function deductGold(
  repos: Repositories,
  playerId: string,
  amount: number,
  now: number,
): Promise<void> {
  if (amount <= 0) return;
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.gold < amount) {
    throw appError('INSUFFICIENT_RESOURCES', `元宝不足（需要 ${amount}，当前 ${player.gold}）`);
  }
  await repos.players.update(playerId, {
    gold: player.gold - amount,
    updatedAt: now,
  });
}

async function deductRawCost(
  repos: Repositories,
  playerId: string,
  treasureType: number,
  amount: number,
  now: number,
): Promise<void> {
  const resolved = resolveTreasureCost(treasureType, amount);
  if (!resolved.ok) {
    throw appError('INTERNAL_ERROR', resolved.reason);
  }
  const grant = resolved.grant;
  if (grant.kind === 'GOLD') {
    await deductGold(repos, playerId, grant.amount, now);
    return;
  }
  if (grant.kind === 'COPPER' || grant.kind === 'SPIRIT' || grant.kind === 'STAMINA') {
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const field = grant.kind.toLowerCase() as 'copper' | 'spirit' | 'stamina';
    if (player[field] < grant.amount) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `${grant.label}不足（需要 ${grant.amount}，当前 ${player[field]}）`,
      );
    }
    await repos.players.update(playerId, {
      [field]: player[field] - grant.amount,
      updatedAt: now,
    });
    return;
  }
  if (grant.kind === 'CURRENCY') {
    const ok = await repos.wp7.currencies.trySpend(playerId, grant.key, grant.amount, now);
    if (!ok) {
      const current = await repos.wp7.currencies.get(playerId, grant.key);
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `${grant.label}不足（需要 ${grant.amount}，当前 ${current}）`,
      );
    }
    return;
  }
  if (grant.kind === 'PRACTICE' || grant.kind === 'DIVINE_SOUL') {
    const current = await repos.mainHero.getCurrencies(playerId);
    const currentPractice = current?.practice ?? INITIAL_MAIN_HERO_PRACTICE;
    const currentDivineSoul = current?.divineSoul ?? INITIAL_MAIN_HERO_DIVINE_SOUL;
    const practice = grant.kind === 'PRACTICE' ? grant.amount : 0;
    const divine = grant.kind === 'DIVINE_SOUL' ? grant.amount : 0;
    if (currentPractice < practice || currentDivineSoul < divine) {
      throw appError('INSUFFICIENT_RESOURCES', `${grant.label}不足`);
    }
    await repos.mainHero.upsertCurrencies(
      playerId,
      currentPractice - practice,
      currentDivineSoul - divine,
      now,
    );
    return;
  }
  throw appError('INTERNAL_ERROR', `不支持的活动支付类型 ${grant.kind}`);
}

async function buildWallet(
  tx: DbExecutor,
  ctx: AppContext,
  playerId: string,
  now: number,
  periods: WalletPeriodStarts = defaultWalletPeriodStarts(now),
): Promise<P97WalletView> {
  const repos = createRepositories(tx);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const { playerConsumeLedger } = getP97MonetizationTables(ctx.db.dialect);
  const { playerRechargeLedger } = getP97PaymentTables(ctx.db.dialect);
  const consumeRows = await tx
    .select({
      amount: playerConsumeLedger.amount,
      createdAt: playerConsumeLedger.createdAt,
    })
    .from(playerConsumeLedger)
    // ref: audit P1-1 — 消费返利账本只统计真实元宝（gold）消费；非元宝资源（铜钱/战魂/道具）不得计入消费返利。
    .where(and(eq(playerConsumeLedger.playerId, playerId), eq(playerConsumeLedger.spendKind, 'gold')));
  const rechargeRows = await tx
    .select({
      amount: playerRechargeLedger.amountCents,
      createdAt: playerRechargeLedger.createdAt,
    })
    .from(playerRechargeLedger)
    .where(eq(playerRechargeLedger.playerId, playerId));
  const periodRechargeRows = rechargeRows.filter(
    (row) => row.createdAt >= periods.rechargeStartsAt && row.createdAt < now + 1,
  );
  const periodConsumeRows = consumeRows.filter(
    (row) => row.createdAt >= periods.consumeMonthStartsAt && row.createdAt < now + 1,
  );
  const dayConsumeRows = consumeRows.filter(
    (row) => row.createdAt >= periods.consumeDayStartsAt && row.createdAt < now + 1,
  );
  return {
    gold: Math.max(0, player.gold),
    copper: Math.max(0, player.copper),
    spirit: Math.max(0, player.spirit),
    level: Math.max(1, player.level),
    vipLevel: ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth),
    rechargeCents: rechargeRows.reduce((sum, row) => sum + row.amount, 0),
    rechargeCount: rechargeRows.length,
    consumeUnits: consumeRows.reduce((sum, row) => sum + row.amount, 0),
    periodRechargeCents: periodRechargeRows.reduce((sum, row) => sum + row.amount, 0),
    periodRechargeCount: periodRechargeRows.length,
    periodConsumeUnits: periodConsumeRows.reduce((sum, row) => sum + row.amount, 0),
    periodConsumeCount: periodConsumeRows.length,
    dayConsumeUnits: dayConsumeRows.reduce((sum, row) => sum + row.amount, 0),
    dayConsumeCount: dayConsumeRows.length,
  };
}

function claimMapKey(
  scope: Pick<ClaimScope, 'eventKey' | 'periodKey' | 'slotKey'>,
): string {
  return `${scope.eventKey}|${scope.periodKey}|${scope.slotKey}`;
}

async function readClaimScopes(
  tx: DbExecutor,
  playerId: string,
  dialect?: SchemaDialect,
): Promise<Set<string>> {
  const { playerEventTierClaims } = getP97MonetizationTables(dialect);
  const rows = await tx
    .select({
      eventKey: playerEventTierClaims.eventKey,
      periodKey: playerEventTierClaims.periodKey,
      slotKey: playerEventTierClaims.slotKey,
    })
    .from(playerEventTierClaims)
    .where(eq(playerEventTierClaims.playerId, playerId));
  return new Set(rows.map(claimMapKey));
}

function isClaimedSet(claimed: ReadonlySet<string>, scope: ClaimScope): boolean {
  return claimed.has(claimMapKey(scope));
}

function offer(input: {
  scope: ClaimScope;
  title: string;
  description: string;
  rawRewards: readonly RawRewardInput[];
  claimed: ReadonlySet<string>;
  eligible: boolean;
  paymentRequired?: boolean;
  reason?: string;
}): P97OfferView {
  const claimed = isClaimedSet(input.claimed, input.scope);
  const eligible = input.eligible && !claimed;
  return {
    eventKey: input.scope.eventKey,
    periodKey: input.scope.periodKey,
    slotKey: input.scope.slotKey,
    sourceTable: input.scope.sourceTable,
    title: input.title,
    description: input.description,
    rawRewards: toRawViews(input.rawRewards),
    rewards: toPreviewRewards(input.rawRewards),
    eligible,
    claimed,
    claimable: eligible,
    paymentRequired: input.paymentRequired ?? false,
    ...(input.reason ? { reason: input.reason } : {}),
  };
}

function firstRechargeRaw(
  row: P97MonetizationSeed['tables']['first_recharge_awards'][number],
): RawRewardInput[] {
  const rewards: RawRewardInput[] = [
    {
      treasureType: row.treasure1_type,
      amount: row.treasure1_param1,
      ...(row.treasure1_param0 !== undefined ? { param0: row.treasure1_param0 } : {}),
    },
  ];
  if (
    row.treasure2_type !== undefined &&
    row.treasure2_type > 0 &&
    row.treasure2_param1 !== undefined &&
    row.treasure2_param1 > 0
  ) {
    rewards.push({ treasureType: row.treasure2_type, amount: row.treasure2_param1 });
  }
  return rewards;
}

function groupRechargeChests(config: P97MonetizationSeed) {
  const rows = [...config.tables.recharge_activity_items].sort(
    (a, b) => a.idchest - b.idchest || a.id - b.id,
  );
  const grouped = new Map<
    number,
    { chestId: number; requirement: number; rewards: RawRewardInput[] }
  >();
  for (const row of rows) {
    const entry = grouped.get(row.idchest) ?? {
      chestId: row.idchest,
      requirement: row.requirement,
      rewards: [],
    };
    entry.rewards.push({ treasureType: row.treasure_type, amount: row.param1 });
    grouped.set(row.idchest, entry);
  }
  for (const single of config.tables.recharge_activity_singles) {
    const entry = grouped.get(single.idchest);
    if (entry) entry.rewards.push({ treasureType: single.treasure_type, amount: single.param1 });
  }
  for (const entry of grouped.values()) {
    const gold = config.tables.recharge_activity_golds.find(
      (row) => row.requirement === entry.requirement,
    );
    if (gold) entry.rewards.unshift({ treasureType: 7, amount: gold.bonus });
  }
  return [...grouped.values()].sort((a, b) => a.requirement - b.requirement || a.chestId - b.chestId);
}

function consumeRankRows(config: P97MonetizationSeed) {
  return [...config.tables.consume_activity_templates]
    .sort((a, b) => a.idrank - b.idrank)
    .map((template) => ({
      ...template,
      rewards: config.tables.consume_activity_bonuss
        .filter((bonus) => bonus.consume_rank === template.idrank)
        .sort((a, b) => a.id - b.id)
        .map((bonus) => ({
          treasureType: bonus.treasure_type,
          amount: bonus.param1,
          ...(bonus.param0 !== undefined ? { param0: bonus.param0 } : {}),
        })),
    }));
}

function groupCostTimes(config: P97MonetizationSeed) {
  const groups = new Map<
    number,
    Array<{
      id: number;
      costTimesType: number;
      times: number;
      rewards: RawRewardInput[];
    }>
  >();
  for (const row of [...config.tables.cost_times_templates].sort(
    (a, b) => a.idwave - b.idwave || a.times - b.times || a.idcost_times - b.idcost_times,
  )) {
    const rewards = config.tables.cost_times_bonuss
      .filter((bonus) => bonus.idcost_times === row.idcost_times)
      .map((bonus) => ({
        treasureType: bonus.treasure_type,
        amount: bonus.param1,
        ...(bonus.param0 !== undefined ? { param0: bonus.param0 } : {}),
      }));
    const list = groups.get(row.idwave) ?? [];
    list.push({
      id: row.idcost_times,
      costTimesType: row.cost_times_type,
      times: row.times,
      rewards,
    });
    groups.set(row.idwave, list);
  }
  return groups;
}

async function effectiveWindows(ctx: AppContext, now: number) {
  const views = await listEventWindowViews(ctx, P97_MONETIZATION_EVENT_WINDOWS, now);
  return new Map(views.map((view) => [view.eventKey, view]));
}

async function assertEventOpen(
  ctx: AppContext,
  eventKey: keyof typeof EVENT_LABELS,
  now: number,
): Promise<void> {
  const open = await isEventWindowOpen(ctx, eventKey, P97_MONETIZATION_EVENT_WINDOWS, now);
  if (!open) throw appError('EVENT_EXPIRED', `${EVENT_LABELS[eventKey]}当前未开放`);
}

async function insertClaimAndApply(input: {
  ctx: AppContext;
  tx: DbExecutor;
  repos: Repositories;
  playerId: string;
  now: number;
  scope: ClaimScope;
  rawRewards: readonly RawRewardInput[];
  message: string;
  beforeApply?: () => Promise<void>;
}): Promise<P97ActionResponse> {
  const { playerEventTierClaims } = getP97MonetizationTables(input.ctx.db.dialect);
  const rawViews = toRawViews(input.rawRewards);
  const claimId = `p97c_${randomUUID()}`;
  const alreadyClaimed = first(
    await input.tx
      .select({ id: playerEventTierClaims.id })
      .from(playerEventTierClaims)
      .where(
        and(
          eq(playerEventTierClaims.playerId, input.playerId),
          eq(playerEventTierClaims.eventKey, input.scope.eventKey),
          eq(playerEventTierClaims.periodKey, input.scope.periodKey),
          eq(playerEventTierClaims.slotKey, input.scope.slotKey),
        ),
      )
      .limit(1),
  );
  if (alreadyClaimed) {
    throw appError('EVENT_ALREADY_CLAIMED', '该档奖励已领取，请勿重复操作');
  }
  try {
    await input.tx.insert(playerEventTierClaims).values({
      id: claimId,
      playerId: input.playerId,
      eventKey: input.scope.eventKey,
      periodKey: input.scope.periodKey,
      slotKey: input.scope.slotKey,
      sourceTable: input.scope.sourceTable,
      rawRewardsJson: JSON.stringify(rawViews),
      appliedRewardsJson: '[]',
      createdAt: input.now,
    });
  } catch (error) {
    if (error instanceof Error && /unique|constraint/i.test(error.message)) {
      throw appError('EVENT_ALREADY_CLAIMED', '该档奖励已领取，请勿重复操作');
    }
    throw error;
  }
  if (input.beforeApply) await input.beforeApply();
  const applied = await applyRawRewards(
    input.repos,
    input.ctx,
    input.playerId,
    input.rawRewards,
    input.now,
  );
  await input.tx
    .update(playerEventTierClaims)
    .set({ appliedRewardsJson: JSON.stringify(applied) })
    .where(eq(playerEventTierClaims.id, claimId));
  const wallet = await buildWallet(input.tx, input.ctx, input.playerId, input.now);
  return {
    eventKey: input.scope.eventKey,
    slotKey: input.scope.slotKey,
    rawRewards: rawViews,
    rewards: applied,
    wallet,
    idempotentReplay: false,
    message: input.message,
  };
}

async function rechargeTotalInTx(
  tx: DbExecutor,
  playerId: string,
  dialect?: SchemaDialect,
): Promise<number> {
  const { playerRechargeLedger } = getP97PaymentTables(dialect);
  const rows = await tx
    .select({ amount: playerRechargeLedger.amountCents })
    .from(playerRechargeLedger)
    .where(eq(playerRechargeLedger.playerId, playerId));
  return rows.reduce((sum, row) => sum + row.amount, 0);
}

async function rechargeStatsInTx(
  tx: DbExecutor,
  playerId: string,
  period: { start: number; end: number },
  dialect?: SchemaDialect,
): Promise<{ amount: number; count: number }> {
  const { playerRechargeLedger } = getP97PaymentTables(dialect);
  const rows = await tx
    .select({ amount: playerRechargeLedger.amountCents })
    .from(playerRechargeLedger)
    .where(
      and(
        eq(playerRechargeLedger.playerId, playerId),
        gte(playerRechargeLedger.createdAt, period.start),
        lt(playerRechargeLedger.createdAt, period.end),
      ),
    );
  return {
    amount: rows.reduce((sum, row) => sum + row.amount, 0),
    count: rows.length,
  };
}

async function consumeStatsInTx(
  tx: DbExecutor,
  playerId: string,
  period: { start: number; end: number },
  dialect?: SchemaDialect,
): Promise<{ amount: number; count: number }> {
  const { playerConsumeLedger } = getP97MonetizationTables(dialect);
  const rows = await tx
    .select({ amount: playerConsumeLedger.amount })
    .from(playerConsumeLedger)
    .where(
      and(
        eq(playerConsumeLedger.playerId, playerId),
        // ref: audit P1-1 — 消费返利档位判定仅累计 spendKind='gold' 的元宝消费。
        eq(playerConsumeLedger.spendKind, 'gold'),
        gte(playerConsumeLedger.createdAt, period.start),
        lt(playerConsumeLedger.createdAt, period.end),
      ),
    );
  return {
    amount: rows.reduce((sum, row) => sum + row.amount, 0),
    count: rows.length,
  };
}

/* -------------------------------------------------------------------------- */
/* State projection                                                            */
/* -------------------------------------------------------------------------- */

export async function getLiveOpsState(
  ctx: AppContext,
  playerId: string,
): Promise<P97LiveOpsStateResponse> {
  await ensureP97PaymentSchema(ctx.db);
  await ensureP97MonetizationSchema(ctx.db);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const now = ctx.now();
  const windows = await effectiveWindows(ctx, now);
  const rechargePeriod = resolveActivityPeriod('recharge_activity', 'month', windows, now);
  const consumeMonthPeriod = resolveActivityPeriod('consume_activity', 'month', windows, now);
  const consumeDayPeriod = resolveActivityPeriod('consume_activity', 'day', windows, now);
  const costPeriod = resolveActivityPeriod('cost_times', 'month', windows, now);
  const grouponPeriod = resolveActivityPeriod('groupon', 'month', windows, now);
  const spGeneralPeriod = resolveActivityPeriod('sp_general_event', 'day', windows, now);
  const lotteryPeriod = resolveActivityPeriod('lottery_event', 'day', windows, now);
  const tables = getP97MonetizationTables(ctx.db.dialect);

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const claimed = await readClaimScopes(tx, playerId, ctx.db.dialect);
    const wallet = await buildWallet(tx, ctx, playerId, now, {
      rechargeStartsAt: rechargePeriod.start,
      consumeMonthStartsAt: consumeMonthPeriod.start,
      consumeDayStartsAt: consumeDayPeriod.start,
    });
    const funds = await tx
      .select()
      .from(tables.playerFundState)
      .where(eq(tables.playerFundState.playerId, playerId));
    const fundByFundId = new Map(funds.map((row) => [row.fundId, row]));
    const { playerRechargeLedger, paymentOrderIntents } = getP97PaymentTables(ctx.db.dialect);
    const rechargeLedgerRows = await tx
      .select({
        source: playerRechargeLedger.source,
        amountCents: playerRechargeLedger.amountCents,
        productKind: playerRechargeLedger.productKind,
        productRefId: playerRechargeLedger.productRefId,
      })
      .from(playerRechargeLedger)
      .where(eq(playerRechargeLedger.playerId, playerId));
    const pendingOrderRows = await tx
      .select({
        orderId: paymentOrderIntents.orderId,
        productKind: paymentOrderIntents.productKind,
        productRefId: paymentOrderIntents.productRefId,
      })
      .from(paymentOrderIntents)
      .where(
        and(
          eq(paymentOrderIntents.playerId, playerId),
          eq(paymentOrderIntents.status, 'pending'),
        ),
      );
    const pendingOrderByProduct = new Map(
      pendingOrderRows.map((row) => [`${row.productKind}:${row.productRefId}`, row.orderId]),
    );
    const mockFundCreditCentsByRef = new Map<string, number>();
    for (const row of rechargeLedgerRows) {
      if (row.source === 'gm_mock' && row.productKind === 'growth_fund') {
        mockFundCreditCentsByRef.set(
          row.productRefId,
          (mockFundCreditCentsByRef.get(row.productRefId) ?? 0) + row.amountCents,
        );
      }
    }
    const fundedByMockCredit = new Set(
      config.tables.fund_templates
        .filter(
          (fund) =>
            (mockFundCreditCentsByRef.get(String(fund.id)) ?? 0) >=
            goldToRechargeCents(fund.cost),
        )
        .map((fund) => String(fund.id)),
    );
    const fundActivation = (
      fundId: number,
      purchased: boolean,
      pendingOrderId: string | null,
    ) => {
      if (purchased) return { activationAvailable: false };
      if (!windows.get('growth_fund')?.active) {
        return {
          activationAvailable: false,
          activationReason: '成长基金活动当前未开放',
        };
      }
      if (pendingOrderId) {
        return {
          activationAvailable: false,
          activationReason: '存在待支付订单，等待受信支付回调后自动激活',
        };
      }
      if (isPaymentChannelsEnabled(ctx)) {
        return {
          activationAvailable: true,
          activationReason: '付费通道已开启，可购买并激活',
        };
      }
      if (fundedByMockCredit.has(String(fundId))) {
        return {
          activationAvailable: true,
          activationReason: '已检测到匹配的 GM 测试额度，可免支付激活',
        };
      }
      return {
        activationAvailable: false,
        activationReason: '付费通道暂未开放，且未检测到匹配的 GM 测试额度',
      };
    };
    const offers: P97OfferView[] = [];
    const firstRechargeWindowActive = windows.get('first_recharge')?.active === true;

    for (const track of ['news', 'standard'] as const) {
      const rows =
        track === 'news'
          ? config.tables.first_recharge_award_news
          : config.tables.first_recharge_awards;
      for (const row of rows) {
        const scope: ClaimScope = {
          eventKey: 'first_recharge',
          periodKey: `account:${track}`,
          slotKey: `tier:${row.id}`,
          sourceTable:
            track === 'news' ? 'first_recharge_award_news' : 'first_recharge_awards',
        };
        const levelOk = wallet.level >= (row.require_level ?? 1);
        const rechargeOk = wallet.rechargeCount > 0;
        offers.push(
          offer({
            scope,
            title: `${track === 'news' ? '新版' : '标准'}首充 · Lv.${row.require_level ?? 1} 档`,
            description: '首次充值后按主公等级解锁对应原版档位',
            rawRewards: firstRechargeRaw(row),
            claimed,
            eligible: firstRechargeWindowActive && levelOk && rechargeOk,
            paymentRequired: true,
            ...(!firstRechargeWindowActive
              ? { reason: '活动当前未开放' }
              : !rechargeOk
                ? { reason: '需先完成首次入账' }
                : !levelOk
                  ? { reason: `需主公等级 Lv.${row.require_level ?? 1}` }
                  : {}),
          }),
        );
      }
    }

    const firstOrderRewards = config.tables.first_order_bonuss
      .slice()
      .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
      .map((row) => ({
        treasureType: row.treasure_type,
        amount: row.param1,
        ...(row.param0 !== undefined ? { param0: row.param0 } : {}),
      }));
    offers.push(
      offer({
        scope: {
          eventKey: 'first_order_bonus',
          periodKey: 'account',
          slotKey: 'bundle',
          sourceTable: 'first_order_bonuss',
        },
        title: '首单加赠礼',
        description: '首次入账后一次领取全部 8 项原版赠礼',
        rawRewards: firstOrderRewards,
        claimed,
        eligible: firstRechargeWindowActive && wallet.rechargeCount > 0,
        paymentRequired: true,
        ...(!firstRechargeWindowActive
          ? { reason: '活动当前未开放' }
          : wallet.rechargeCount <= 0
            ? { reason: '需先完成首笔入账' }
            : {}),
      }),
    );

    for (const template of [...config.tables.gift_templates].sort((a, b) => a.id - b.id)) {
      const rewards = config.tables.gift_template_bonuss
        .filter((row) => row.idgift_template === template.id)
        .map((row) => ({ treasureType: row.idtreasure_type, amount: row.param1 }));
      offers.push(
        offer({
          scope: {
            eventKey: 'gift_template',
            periodKey: `account:${template.id}`,
            slotKey: `template:${template.id}`,
            sourceTable: 'gift_template_bonuss',
          },
          title: `CDK 礼包映射 · ${template.name}`,
          description: '原版礼包模板全量保留，可通过活动 CDK 入口核验后领取',
          rawRewards: rewards,
          claimed,
          eligible: false,
          reason: '仅可通过官方 CDK 兑换入口使用，禁止按模板 ID 直接领奖',
        }),
      );
    }

    const rechargeChests: P97LiveOpsStateResponse['rechargeChests'] = [];
    const rechargeWindowActive = windows.get('recharge_activity')?.active === true;
    const periodRechargeGold = rechargeCentsToGold(wallet.periodRechargeCents);
    for (const chest of groupRechargeChests(config)) {
      const scope: ClaimScope = {
        eventKey: 'recharge_activity',
        periodKey: rechargePeriod.periodKey,
        slotKey: `chest:${chest.chestId}`,
        sourceTable: 'recharge_activity_items',
      };
      const claimedFlag = isClaimedSet(claimed, scope);
      const eligible = rechargeWindowActive && periodRechargeGold >= chest.requirement;
      rechargeChests.push({
        chestId: chest.chestId,
        requirement: chest.requirement,
        rawRewards: toRawViews(chest.rewards),
        rewards: toPreviewRewards(chest.rewards),
        claimed: claimedFlag,
        claimable: eligible && !claimedFlag,
        ...(!claimedFlag && !rechargeWindowActive
          ? { unavailableReason: '活动当前未开放' }
          : !claimedFlag && periodRechargeGold < chest.requirement
            ? {
                unavailableReason: `本期还差 ${Math.max(0, chest.requirement - periodRechargeGold)} 元宝`,
              }
            : {}),
      });
      offers.push(
        offer({
          scope,
          title: `累充 ${chest.requirement} 奖励箱`,
          description: `本期累计充值 ${periodRechargeGold} 元宝 · ${chest.rewards.length} 项原版奖励`,
          rawRewards: chest.rewards,
          claimed,
          eligible,
          paymentRequired: true,
          ...(!rechargeWindowActive
            ? { reason: '活动当前未开放' }
            : !eligible
              ? { reason: `还差 ${Math.max(0, chest.requirement - periodRechargeGold)} 元宝` }
              : {}),
        }),
      );
    }

    const consumeRanks: P97LiveOpsStateResponse['consumeRanks'] = [];
    const consumeWindowActive = windows.get('consume_activity')?.active === true;
    for (const rank of consumeRankRows(config)) {
      const scope: ClaimScope = {
        eventKey: 'consume_activity',
        periodKey: consumeMonthPeriod.periodKey,
        slotKey: `rank:${rank.idrank}`,
        sourceTable: 'consume_activity_bonuss',
      };
      const claimedFlag = isClaimedSet(claimed, scope);
      const eligible =
        consumeWindowActive && wallet.periodConsumeUnits >= rank.require_consume;
      consumeRanks.push({
        rank: rank.idrank,
        requireConsume: rank.require_consume,
        rechargeBonus: rank.recharge_bonus,
        rawRewards: toRawViews(rank.rewards),
        rewards: toPreviewRewards(rank.rewards),
        eligible,
        claimable: eligible && !claimedFlag,
        claimed: claimedFlag,
        ...(!claimedFlag && !consumeWindowActive
          ? { unavailableReason: '活动当前未开放' }
          : !claimedFlag && wallet.periodConsumeUnits < rank.require_consume
            ? {
                unavailableReason: `本期还差 ${Math.max(0, rank.require_consume - wallet.periodConsumeUnits)} 元宝消费`,
              }
            : {}),
      });
      offers.push(
        offer({
          scope,
          title: `消费 ${rank.require_consume} 档返利`,
          description: `本期消费 ${wallet.periodConsumeUnits} · ${wallet.periodConsumeCount} 笔 · 额外返利 ${rank.recharge_bonus}`,
          rawRewards: rank.rewards,
          claimed,
          eligible,
          ...(!consumeWindowActive
            ? { reason: '活动当前未开放' }
            : !eligible
              ? { reason: `还差 ${Math.max(0, rank.require_consume - wallet.periodConsumeUnits)}` }
              : {}),
        }),
      );
    }

    const costTimes = groupCostTimes(config);
    const selectedWave = Number(windows.get('cost_times')?.waveId ?? '26');
    const currentCostWave = costTimes.get(selectedWave) ?? costTimes.values().next().value ?? [];
    const costWindowActive = windows.get('cost_times')?.active === true;
    for (const tier of currentCostWave) {
      offers.push(
        offer({
          scope: {
            eventKey: 'cost_times',
            periodKey: costPeriod.periodKey,
            slotKey: `tier:${tier.id}`,
            sourceTable: 'cost_times_bonuss',
          },
          title: `消费次数 · 第 ${tier.times} 次`,
          description: `波次 ${selectedWave} · 类型 ${tier.costTimesType} · 本期 ${wallet.periodConsumeCount} 笔`,
          rawRewards: tier.rewards,
          claimed,
          eligible: costWindowActive && wallet.periodConsumeCount >= tier.times,
          ...(!costWindowActive
            ? { reason: '活动当前未开放' }
            : wallet.periodConsumeCount < tier.times
              ? { reason: `还差 ${tier.times - wallet.periodConsumeCount} 次` }
            : {}),
        }),
      );
    }

    for (const template of [...config.tables.fund_templates].sort((a, b) => a.id - b.id)) {
      const state = fundByFundId.get(template.id);
      const pendingOrderId =
        pendingOrderByProduct.get(`growth_fund:${template.id}`) ?? null;
      const purchasedAt = state?.purchasedAt ?? null;
      const elapsedDay =
        purchasedAt === null
          ? 0
          : Math.min(template.return_day, Math.floor((now - purchasedAt) / MS_PER_DAY) + 1);
      const byDay = new Map<number, RawRewardInput[]>();
      for (const row of config.tables.fund_returns.filter((entry) => entry.idfund === template.id)) {
        const list = byDay.get(row.day) ?? [];
        list.push({ treasureType: row.treasure_type, amount: row.param1 });
        byDay.set(row.day, list);
      }
      const scopeBase = {
        eventKey: `growth_fund:${template.id}`,
        periodKey: state ? `purchase:${state.purchasedAt}` : `inactive:${playerId}`,
        sourceTable: 'fund_returns',
      };
      const days = [...byDay.entries()]
        .sort(([a], [b]) => a - b)
        .map(([day, rawRewards]) => {
          const scope: ClaimScope = { ...scopeBase, slotKey: `day:${day}` };
          const claimedFlag = isClaimedSet(claimed, scope);
          const unlocked = state !== undefined && day <= elapsedDay;
          return {
            day,
            rawRewards: toRawViews(rawRewards),
            rewards: toPreviewRewards(rawRewards),
            unlocked,
            claimable: unlocked && !claimedFlag,
            claimed: claimedFlag,
          };
        });
      const fundView = {
        id: template.id,
        cost: template.cost,
        returnDay: template.return_day,
        purchased: state !== undefined,
        purchasedAt,
        days,
      };
      for (const day of days) {
        offers.push(
          offer({
            scope: {
              ...scopeBase,
              slotKey: `day:${day.day}`,
            },
            title: `成长基金 ${template.id} · 第 ${day.day} 日`,
            description: `购买后按服务端天数解锁 · 第 ${elapsedDay}/${template.return_day} 日`,
            rawRewards: byDay.get(day.day) ?? [],
            claimed,
            eligible:
              windows.get('growth_fund')?.active === true &&
              fundView.purchased &&
              day.day <= elapsedDay,
            paymentRequired: true,
            ...(windows.get('growth_fund')?.active !== true
              ? { reason: '活动当前未开放' }
              : !fundView.purchased
                ? {
                    reason: pendingOrderId
                      ? '存在待支付订单，等待回调后自动激活'
                      : '需先激活基金',
                  }
                : day.day > elapsedDay
                  ? { reason: `第 ${day.day} 日解锁` }
                  : {}),
          }),
        );
      }
    }

    for (const groupon of [...config.tables.groupon_new_templates].sort(
      (a, b) => a.groupon_type - b.groupon_type || a.rank - b.rank || a.id - b.id,
    )) {
      offers.push(
        offer({
          scope: {
            eventKey: 'groupon',
            periodKey: grouponPeriod.periodKey,
            slotKey: `tier:${groupon.id}`,
            sourceTable: 'groupon_new_templates',
          },
          title: `团购类型 ${groupon.groupon_type} · 第 ${groupon.rank} 档`,
          description: `需全服 ${groupon.need_num} 人，个人 ${groupon.self_need_num ?? 1} 次`,
          rawRewards: [
            {
              treasureType: groupon.award_type,
              amount: groupon.award_param,
              ...(groupon.groupon_type === 2 ? { param0: 1 } : {}),
            },
          ],
          claimed,
          eligible: false,
          reason: '全服进度达到后开放领取',
        }),
      );
    }

    for (const setting of config.tables.lottery_event_settings) {
      offers.push(
        offer({
          scope: {
            eventKey: 'lottery_event',
            periodKey: lotteryPeriod.periodKey,
            slotKey: `reward:${setting.id}`,
            sourceTable: 'lottery_event_settings',
          },
          title: `皇彩大奖 · ${setting.desc}`,
          description: '周年皇彩抽奖原版头奖配置',
          rawRewards: [
            {
              treasureType: setting.bonus_type,
              amount: setting.bonus_param1,
              ...(setting.bonus_param0 !== undefined
                ? { param0: setting.bonus_param0 }
                : {}),
            },
          ],
          claimed,
          eligible: false,
          reason: '请从皇彩抽奖页签参与',
        }),
      );
    }

    const groupsByType = new Map<
      number,
      P97LiveOpsStateResponse['groupon'][number]['tiers']
    >();
    for (const tier of config.tables.groupon_new_templates) {
      const list = groupsByType.get(tier.groupon_type) ?? [];
      const claimScope: ClaimScope = {
        eventKey: 'groupon',
        periodKey: grouponPeriod.periodKey,
        slotKey: `tier:${tier.id}`,
        sourceTable: 'groupon_new_templates',
      };
      const rawRewards = [{ treasureType: tier.award_type, amount: tier.award_param }];
      list.push({
        id: tier.id,
        rank: tier.rank,
        needNum: tier.need_num,
        selfNeedNum: tier.self_need_num ?? 1,
        poolCount: 0,
        rawRewards: toRawViews(rawRewards),
        rewards: toPreviewRewards(rawRewards),
        claimable: false,
        claimed: isClaimedSet(claimed, claimScope),
      });
      groupsByType.set(tier.groupon_type, list);
    }
    const groupon: P97LiveOpsStateResponse['groupon'] = [];
    const grouponWindowActive = windows.get('groupon')?.active === true;
    const { grouponPools } = getP97MonetizationTables(ctx.db.dialect);
    const poolRows = await tx
      .select()
      .from(grouponPools)
      .where(eq(grouponPools.periodKey, grouponPeriod.periodKey));
    const poolCountByType = new Map(
      poolRows.map((row) => [row.grouponType, row.participantCount]),
    );
    for (const [grouponType, tiers] of [...groupsByType.entries()].sort(([a], [b]) => a - b)) {
      const poolCount = poolCountByType.get(grouponType) ?? 0;
      const selfContribution = [...claimed].filter((key) =>
        key.startsWith(`groupon_join:${grouponType}|${grouponPeriod.periodKey}|`),
      ).length;
      const maxContribution = Math.max(
        ...tiers.map((tier) => tier.selfNeedNum),
        1,
      );
      const canJoin =
        grouponWindowActive &&
        selfContribution < maxContribution &&
        wallet.gold >= P97_GROUPON_JOIN_GOLD_COST;
      groupon.push({
        grouponType,
        joined: selfContribution > 0,
        selfContribution,
        maxContribution,
        canJoin,
        ...(!canJoin
          ? {
              joinUnavailableReason: !grouponWindowActive
                ? '活动当前未开放'
                : selfContribution >= maxContribution
                  ? '本期个人团购助力已达上限'
                  : `元宝不足（需 ${P97_GROUPON_JOIN_GOLD_COST} 元宝）`,
            }
          : {}),
        tiers: tiers
          .map((tier) => ({
            ...tier,
            poolCount,
            claimable:
              grouponWindowActive &&
              !tier.claimed &&
              poolCount >= tier.needNum &&
              selfContribution >= tier.selfNeedNum,
            ...(!tier.claimed
              ? !grouponWindowActive
                ? { unavailableReason: '活动当前未开放' }
                : poolCount < tier.needNum
                  ? { unavailableReason: `全服还差 ${tier.needNum - poolCount} 人` }
                  : selfContribution < tier.selfNeedNum
                    ? {
                        unavailableReason: `个人还差 ${tier.selfNeedNum - selfContribution} 次助力`,
                      }
                    : {}
              : {}),
          }))
          .sort((a, b) => a.rank - b.rank || a.id - b.id),
      });
    }

    const packShop = config.tables.packgeneral_shops[0];
    const packTime = config.tables.packgeneral_times[0];
    if (!packShop || !packTime) throw appError('INTERNAL_ERROR', '限时神将礼包配置缺失');
    const packTemplateId =
      PACK_GENERAL_HERO_TEMPLATES[packShop.iconid ?? 0] ??
      `hero_gen_${canonicalizeHeroGid(packShop.iconid ?? 0)}`;
    const packHero = ctx.tables.heroesById.get(packTemplateId);
    if (!packHero) {
      throw appError('INTERNAL_ERROR', `限时礼包武将模板 ${packTemplateId} 不存在`);
    }
    const packScope: ClaimScope = {
      eventKey: 'packgeneral',
      periodKey: 'account',
      slotKey: `shop:${packShop.id}`,
      sourceTable: 'packgeneral_shops',
    };
    const packPurchased = isClaimedSet(claimed, packScope);
    const packWindowActive = windows.get('packgeneral')?.active === true;
    const packPurchaseAvailable =
      !packPurchased &&
      packWindowActive &&
      wallet.gold >= packShop.price;

    const windowsResponse = Object.entries(EVENT_LABELS)
      .map(([eventKey, label]) => {
        const view = windows.get(eventKey);
        if (!view) return null;
        const waveId = Number(view.waveId);
        return {
          eventKey: eventKey as keyof typeof EVENT_LABELS,
          label,
          active: view.active,
          enabled: view.enabled,
          startsAt: view.startsAt ?? 0,
          endsAt: view.endsAt ?? Number.MAX_SAFE_INTEGER,
          source: view.source,
          ...(Number.isInteger(waveId) && waveId > 0 ? { waveId } : {}),
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    const fundViews: P97LiveOpsStateResponse['funds'] = config.tables.fund_templates
      .slice()
      .sort((a, b) => a.id - b.id)
      .map((template) => {
        const state = fundByFundId.get(template.id);
        const pendingOrderId =
          pendingOrderByProduct.get(`growth_fund:${template.id}`) ?? null;
        const purchasedAt = state?.purchasedAt ?? null;
        const elapsedDay =
          purchasedAt === null
            ? 0
            : Math.min(template.return_day, Math.floor((now - purchasedAt) / MS_PER_DAY) + 1);
        const byDay = new Map<number, RawRewardInput[]>();
        for (const row of config.tables.fund_returns.filter((entry) => entry.idfund === template.id)) {
          const list = byDay.get(row.day) ?? [];
          list.push({ treasureType: row.treasure_type, amount: row.param1 });
          byDay.set(row.day, list);
        }
        return {
          id: template.id,
          cost: template.cost,
          returnDay: template.return_day,
          purchased: state !== undefined,
          purchasedAt,
          ...fundActivation(
            template.id,
            state !== undefined,
            pendingOrderId,
          ),
          paymentPending: pendingOrderId !== null,
          pendingOrderId,
          days: [...byDay.entries()]
            .sort(([a], [b]) => a - b)
            .map(([day, rawRewards]) => {
              const claimedFlag = isClaimedSet(claimed, {
                eventKey: `growth_fund:${template.id}`,
                periodKey: state ? `purchase:${state.purchasedAt}` : `inactive:${playerId}`,
                slotKey: `day:${day}`,
                sourceTable: 'fund_returns',
              });
              const unlocked = state !== undefined && day <= elapsedDay;
              const windowActive = windows.get('growth_fund')?.active === true;
              const claimable = unlocked && windowActive && !claimedFlag;
              return {
                day,
                rawRewards: toRawViews(rawRewards),
                rewards: toPreviewRewards(rawRewards),
                unlocked,
                claimable,
                claimed: claimedFlag,
                ...(!claimedFlag && !claimable
                  ? {
                      unavailableReason: !state
                        ? '需先激活基金'
                        : !windowActive
                          ? '活动当前未开放'
                          : `第 ${day} 日尚未解锁`,
                    }
                  : {}),
              };
            }),
        };
      });

    const giftBags: P97LiveOpsStateResponse['giftBags'] = config.tables.gift_bags
      .slice()
      .sort((a, b) => a.id - b.id)
      .map((bag) => {
        const rawRewards = config.tables.gift_bag_items
          .filter((row) => row.idgift_bag === bag.id)
          .sort((a, b) => a.id - b.id)
          .map((row) => ({
            treasureType: row.treasure_type,
            amount: row.param1,
            ...(row.param0 !== undefined ? { param0: row.param0 } : {}),
          }));
        const purchased = isClaimedSet(claimed, {
          eventKey: 'gift_bag',
          periodKey: 'account',
          slotKey: `bag:${bag.id}`,
          sourceTable: 'gift_bag_items',
        });
        const pendingOrderId =
          pendingOrderByProduct.get(`gift_bag:${bag.id}`) ?? null;
        const unlocked = wallet.vipLevel >= (bag.required_vip_level ?? 0);
        const windowActive = windows.get('gift_bag')?.active === true;
        const paymentRequired = (bag.cost ?? 0) > 0;
        const purchaseAvailable =
          !purchased &&
          windowActive &&
          unlocked &&
          pendingOrderId === null &&
          (!paymentRequired || isPaymentChannelsEnabled(ctx));
        const unavailableReason = purchased
          ? undefined
          : pendingOrderId
            ? '存在待支付订单，等待受信支付回调'
            : !windowActive
              ? '活动当前未开放'
              : !unlocked
                ? `需 VIP ${bag.required_vip_level ?? 0} 解锁`
                : paymentRequired && !isPaymentChannelsEnabled(ctx)
                  ? PAYMENT_DISABLED_REASON
                  : undefined;
        return {
          id: bag.id,
          cost: bag.cost ?? 0,
          requiredVipLevel: bag.required_vip_level ?? 0,
          rawRewards: toRawViews(rawRewards),
          rewards: toPreviewRewards(rawRewards),
          unlocked,
          purchased,
          purchaseAvailable,
          paymentPending: pendingOrderId !== null,
          pendingOrderId,
          ...(unavailableReason ? { unavailableReason } : {}),
          paymentRequired,
        };
      });

    const consumeLotteryPeriod = consumeDayPeriod;
    const consumeLotteryClaimed = isClaimedSet(claimed, {
      eventKey: 'consume_lottery',
      periodKey: consumeLotteryPeriod.periodKey,
      slotKey: 'draw',
      sourceTable: 'gold_consume_lotterys',
    });
    const consumeLottery: P97LiveOpsStateResponse['consumeLottery'] = {
      chances: [...config.tables.gold_consume_lotterys]
        .sort((a, b) => a.id - b.id)
        .map((row) => ({
          id: row.id,
          chance: row.chance,
          rawReward: rawView({
            treasureType: row.idtreasure_type,
            amount: row.param1,
          }),
        })),
      drawnToday: consumeLotteryClaimed,
      claimable:
        consumeLotteryPeriod.active &&
        wallet.dayConsumeCount > 0 &&
        !consumeLotteryClaimed,
      ...(!consumeLotteryClaimed
        ? !consumeLotteryPeriod.active
          ? { unavailableReason: '活动当前未开放' }
          : wallet.dayConsumeCount <= 0
            ? { unavailableReason: '今日需先产生一笔真实元宝消费' }
            : {}
        : {}),
    };

    return {
      serverTime: now,
      paymentChannelsEnabled: isPaymentChannelsEnabled(ctx),
      paymentDisabledReason: PAYMENT_DISABLED_REASON,
      windows: windowsResponse,
      wallet,
      offers,
      funds: fundViews,
      giftBags,
      rechargeChests,
      consumeRanks,
      consumeLottery,
      costTimes: [...costTimes.entries()]
        .sort(([a], [b]) => a - b)
        .map(([waveId, tiers]) => ({
          waveId,
          tiers: tiers.map((tier) => {
            const claimedFlag = isClaimedSet(claimed, {
              eventKey: 'cost_times',
              periodKey: costPeriod.periodKey,
              slotKey: `tier:${tier.id}`,
              sourceTable: 'cost_times_bonuss',
            });
            const claimable =
              costWindowActive &&
              !claimedFlag &&
              wallet.periodConsumeCount >= tier.times;
            return {
              id: tier.id,
              costTimesType: tier.costTimesType,
              times: tier.times,
              rawRewards: toRawViews(tier.rewards),
              rewards: toPreviewRewards(tier.rewards),
              claimable,
              claimed: claimedFlag,
              ...(!claimedFlag && !costWindowActive
                ? { unavailableReason: '活动当前未开放' }
                : !claimedFlag && wallet.periodConsumeCount < tier.times
                  ? {
                      unavailableReason: `本期还差 ${tier.times - wallet.periodConsumeCount} 次消费`,
                    }
                  : {}),
            };
          }),
        })),
      groupon,
      spGeneral: {
        settings: config.tables.sp_general_event_settings,
        chances: [...config.tables.sp_general_event_type_chances]
          .sort((a, b) => a.id_event_type - b.id_event_type)
          .map((row) => {
            const chance = row.chance ?? 0;
            const drawnToday = isClaimedSet(claimed, {
              eventKey: 'sp_general_event',
              periodKey: spGeneralPeriod.periodKey,
              slotKey: 'daily_draw',
              sourceTable: 'sp_general_event_type_chances',
            });
            return {
              id: row.id_event_type,
              eventType: row.id_event_type,
              desc: row.desc,
              chance,
              claimed: drawnToday,
              claimable:
                chance > 0 &&
                !drawnToday &&
                windows.get('sp_general_event')?.active === true,
              ...(!drawnToday && chance <= 0
                ? { unavailableReason: '原版未配置概率权重，当前不可参与' }
                : !drawnToday && windows.get('sp_general_event')?.active !== true
                  ? { unavailableReason: '活动当前未开放' }
                  : {}),
            };
          }),
      },
      lottery: {
        settings: config.tables.lottery_event_settings,
        chances: [...config.tables.lottery_event_type_chances]
          .sort((a, b) => a.id - b.id)
          .map((row) => {
            const chance = row.chance ?? 0;
            const drawnToday = isClaimedSet(claimed, {
              eventKey: 'lottery_event',
              periodKey: lotteryPeriod.periodKey,
              slotKey: 'daily_draw',
              sourceTable: 'lottery_event_type_chances',
            });
            return {
              id: row.id,
              eventType: row.event_type,
              desc: row.desc,
              chance,
              // ref: 已解码种子中 cost_treasure_type=-1 表示「不消耗宝物」，视图按 P97ChanceViewSchema.costTreasureType 正整数契约省略该字段。
              ...(row.cost_treasure_type !== undefined && row.cost_treasure_type > 0
                ? { costTreasureType: row.cost_treasure_type }
                : {}),
              ...(row.cost_treasure_param1 !== undefined
                ? { costAmount: row.cost_treasure_param1 }
                : {}),
              claimed: drawnToday,
              claimable:
                chance > 0 &&
                !drawnToday &&
                windows.get('lottery_event')?.active === true,
              ...(!drawnToday && chance <= 0
                ? { unavailableReason: '原版未配置概率权重，当前不可参与' }
                : !drawnToday && windows.get('lottery_event')?.active !== true
                  ? { unavailableReason: '活动当前未开放' }
                  : {}),
            };
          }),
      },
      packgeneral: {
        shop: packShop,
        time: packTime,
        paymentRequired: false as const,
        purchased: packPurchased,
        purchaseAvailable: packPurchaseAvailable,
        generalTemplateId: packTemplateId,
        generalName: packHero.name,
        ...(!packPurchased && !packWindowActive
          ? { unavailableReason: '活动当前未开放' }
          : !packPurchased && wallet.gold < packShop.price
            ? { unavailableReason: `元宝不足（需要 ${packShop.price}，当前 ${wallet.gold}）` }
            : {}),
      },
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Claims and gameplay actions                                                 */
/* -------------------------------------------------------------------------- */

export async function claimFirstRecharge(
  ctx: AppContext,
  playerId: string,
  input: P97FirstRechargeClaimRequest,
): Promise<P97ActionResponse> {
  await ensureP97PaymentSchema(ctx.db);
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  await assertEventOpen(ctx, 'first_recharge', now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const rows =
    input.track === 'standard'
      ? config.tables.first_recharge_awards
      : config.tables.first_recharge_award_news;
  const row = rows.find((entry) => entry.id === input.tierId);
  if (!row) throw appError('EVENT_NOT_FOUND', '首充档位不存在');
  const periodKey = `account:${input.track}`;
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (player.level < (row.require_level ?? 1)) {
      throw appError('PREREQUISITE_NOT_MET', `需主公等级 Lv.${row.require_level ?? 1}`);
    }
    const rechargeTotal = await rechargeTotalInTx(tx, playerId, ctx.db.dialect);
    if (rechargeTotal <= 0) {
      throw appError('PREREQUISITE_NOT_MET', '需先完成首次入账');
    }
    const scope: ClaimScope = {
      eventKey: 'first_recharge',
      periodKey,
      slotKey: `tier:${row.id}`,
      sourceTable:
        input.track === 'standard' ? 'first_recharge_awards' : 'first_recharge_award_news',
    };
    return insertClaimAndApply({
      ctx,
      tx,
      repos,
      playerId,
      now,
      scope,
      rawRewards: firstRechargeRaw(row),
      message: '首充档位奖励已领取',
    });
  });
}

export async function claimFirstOrderBonus(
  ctx: AppContext,
  playerId: string,
): Promise<P97ActionResponse> {
  await ensureP97PaymentSchema(ctx.db);
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  await assertEventOpen(ctx, 'first_recharge', now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const rawRewards = config.tables.first_order_bonuss
    .slice()
    .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
    .map((row) => ({
      treasureType: row.treasure_type,
      amount: row.param1,
      ...(row.param0 !== undefined ? { param0: row.param0 } : {}),
    }));
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const rechargeTotal = await rechargeTotalInTx(tx, playerId, ctx.db.dialect);
    if (rechargeTotal <= 0) throw appError('PREREQUISITE_NOT_MET', '需先完成首笔入账');
    return insertClaimAndApply({
      ctx,
      tx,
      repos,
      playerId,
      now,
      scope: {
        eventKey: 'first_order_bonus',
        periodKey: 'account',
        slotKey: 'bundle',
        sourceTable: 'first_order_bonuss',
      },
      rawRewards,
      message: '首单加赠礼已领取',
    });
  });
}

type P97PaymentOrderInput = Pick<
  CreatePaymentOrderRequest,
  'productKind' | 'productRefId' | 'idempotencyKey'
> &
  Partial<Pick<CreatePaymentOrderRequest, 'amountCents' | 'currency'>>;

interface P97ResolvedPaymentSku {
  productKind: PaymentProductKind;
  productRefId: string;
  amountCents: number;
  currency: string;
  label: string;
}

function parseNumericProductRef(raw: string, label: string): number {
  if (!/^\d+$/.test(raw)) {
    throw appError('VALIDATION_ERROR', `${label}引用非法`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw appError('VALIDATION_ERROR', `${label}引用非法`);
  }
  return value;
}

async function resolveP97PaymentSku(
  ctx: AppContext,
  input: Pick<CreatePaymentOrderRequest, 'productKind' | 'productRefId'>,
): Promise<P97ResolvedPaymentSku> {
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  if (input.productKind === 'growth_fund') {
    const fundId = parseNumericProductRef(input.productRefId, '成长基金');
    const fund = config.tables.fund_templates.find((row) => row.id === fundId);
    if (!fund) throw appError('EVENT_NOT_FOUND', '成长基金档位不存在');
    if (fund.cost <= 0) {
      throw appError('VALIDATION_ERROR', '成长基金未配置服务端价格');
    }
    return {
      productKind: input.productKind,
      productRefId: String(fundId),
      amountCents: goldToRechargeCents(fund.cost),
      currency: 'CNY',
      label: `成长基金 ${fundId}`,
    };
  }
  if (input.productKind === 'gift_bag') {
    const bagId = parseNumericProductRef(input.productRefId, '原版礼包');
    const bag = config.tables.gift_bags.find((row) => row.id === bagId);
    if (!bag) throw appError('EVENT_NOT_FOUND', '原版礼包不存在');
    if ((bag.cost ?? 0) <= 0) {
      throw appError('VALIDATION_ERROR', '免费礼包无需创建支付订单');
    }
    return {
      productKind: input.productKind,
      productRefId: String(bagId),
      amountCents: goldToRechargeCents(bag.cost ?? 0),
      currency: 'CNY',
      label: `原版礼包 ${bagId}`,
    };
  }
  if (
    input.productKind === 'direct_recharge' ||
    input.productKind === 'first_recharge' ||
    input.productKind === 'recharge_activity' ||
    input.productKind === 'christmas_recharge'
  ) {
    const amountCents = P97_RECHARGE_SKU_CENTS[input.productRefId];
    if (!amountCents) {
      throw appError('VALIDATION_ERROR', '支付 SKU 不存在或未配置服务端价格');
    }
    return {
      productKind: input.productKind,
      productRefId: input.productRefId,
      amountCents,
      currency: 'CNY',
      label: `充值档位 ${input.productRefId}`,
    };
  }
  throw appError('VALIDATION_ERROR', '该商品类型不支持法币支付下单');
}

function paymentOrderFromRow(
  row: PaymentOrderIntentRow | null,
): PaymentOrderIntent {
  if (!row) throw appError('NOT_FOUND', '支付订单不存在');
  return PaymentOrderIntentSchema.parse({
    orderId: row.orderId,
    playerId: row.playerId,
    productKind: row.productKind,
    productRefId: row.productRefId,
    amountCents: row.amountCents,
    currency: row.currency,
    status: row.status,
    idempotencyKey: row.idempotencyKey,
    fulfilledAt: row.fulfilledAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

export async function createP97PaymentOrder(
  ctx: AppContext,
  playerId: string,
  input: P97PaymentOrderInput,
): Promise<PaymentOrderIntent> {
  assertPaymentChannelEnabled(ctx);
  await ensureP97PaymentSchema(ctx.db);
  await ensureP97MonetizationSchema(ctx.db);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const now = ctx.now();
  const mallGood =
    input.productKind === 'mall_good'
      ? (await getMallGoodsConfig(ctx.db.db)).goods.find((row) => row.id === input.productRefId) ??
        null
      : null;
  const sku =
    input.productKind === 'mall_good'
      ? (() => {
          if (!mallGood) throw appError('EVENT_NOT_FOUND', '商城礼包不存在');
          if (mallGood.priceCurrency !== 'rmb') {
            throw appError('VALIDATION_ERROR', '该礼包为游戏内货币售卖，不支持人民币直购下单');
          }
          return {
            productKind: input.productKind,
            productRefId: mallGood.id,
            amountCents: mallGood.price,
            currency: 'CNY',
            label: `商城礼包 ${mallGood.name}`,
          };
        })()
      : await resolveP97PaymentSku(ctx, input);
  const nowWindows = await effectiveWindows(ctx, now);
  const opsFlags =
    sku.productKind === 'mall_good' ? await getOpsFeatureFlags(ctx.db.db) : null;

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const repo = createP97PaymentRepository(tx, ctx.db.dialect);
    const existing = await repo.findOrderByPlayerIdempotency(
      playerId,
      input.idempotencyKey,
    );
    if (existing) {
      if (
        existing.productKind !== sku.productKind ||
        existing.productRefId !== sku.productRefId ||
        existing.amountCents !== sku.amountCents ||
        existing.currency !== sku.currency
      ) {
        throw appError('CONFLICT', '幂等键已绑定其他支付 SKU');
      }
      return paymentOrderFromRow(existing);
    }

    if (sku.productKind === 'growth_fund') {
      if (nowWindows.get('growth_fund')?.active !== true) {
        throw appError('EVENT_EXPIRED', '成长基金活动当前未开放');
      }
      const fundId = Number(sku.productRefId);
      const { playerFundState } = getP97MonetizationTables(ctx.db.dialect);
      const state = first(
        await tx
          .select({ id: playerFundState.id })
          .from(playerFundState)
          .where(
            and(
              eq(playerFundState.playerId, playerId),
              eq(playerFundState.fundId, fundId),
            ),
          )
          .limit(1),
      );
      if (state) throw appError('EVENT_ALREADY_CLAIMED', '成长基金已激活');
      const pendingOrder = await repo.findPendingOrderByProduct(
        playerId,
        sku.productKind,
        sku.productRefId,
      );
      if (pendingOrder) return paymentOrderFromRow(pendingOrder);
    }

    if (sku.productKind === 'gift_bag') {
      if (nowWindows.get('gift_bag')?.active !== true) {
        throw appError('EVENT_EXPIRED', '原版礼包活动当前未开放');
      }
      const bagId = Number(sku.productRefId);
      const bag = config.tables.gift_bags.find((row) => row.id === bagId);
      if (!bag) throw appError('EVENT_NOT_FOUND', '原版礼包不存在');
      const vipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
      if (vipLevel < (bag.required_vip_level ?? 0)) {
        throw appError(
          'PREREQUISITE_NOT_MET',
          `需 VIP ${bag.required_vip_level ?? 0} 解锁该礼包`,
        );
      }
      const { playerEventTierClaims } = getP97MonetizationTables(ctx.db.dialect);
      const claimed = first(
        await tx
          .select({ id: playerEventTierClaims.id })
          .from(playerEventTierClaims)
          .where(
            and(
              eq(playerEventTierClaims.playerId, playerId),
              eq(playerEventTierClaims.eventKey, 'gift_bag'),
              eq(playerEventTierClaims.periodKey, 'account'),
              eq(playerEventTierClaims.slotKey, `bag:${bagId}`),
            ),
          )
          .limit(1),
      );
      if (claimed) throw appError('EVENT_ALREADY_CLAIMED', '该原版礼包已购买');
      const pendingOrder = await repo.findPendingOrderByProduct(
        playerId,
        sku.productKind,
        sku.productRefId,
      );
      if (pendingOrder) return paymentOrderFromRow(pendingOrder);
    }

    if (sku.productKind === 'mall_good') {
      if (!mallGood) throw appError('EVENT_NOT_FOUND', '商城礼包不存在');
      const good = mallGood;
      if (opsFlags?.playerMallEnabled !== true) {
        throw appError('FORBIDDEN', '玩家商城暂未开放');
      }
      if (!isGoodInWindow(good, now)) {
        throw appError('SHOP_ITEM_UNAVAILABLE', '礼包不存在或已下架');
      }
      if (player.level < good.minLevel) {
        throw appError('PREREQUISITE_NOT_MET', `需要主公达到 Lv.${good.minLevel}`);
      }
      const quota = await readMallGoodQuotaInTx(tx, playerId, good, now);
      if (quota.remainingCount !== null && quota.remainingCount <= 0) {
        throw appError(
          'SHOP_LIMIT_REACHED',
          `该礼包本周期限购 ${good.limitCount} 次（已购 ${quota.purchasedCount}）`,
        );
      }
      const pendingOrder = await repo.findPendingOrderByProduct(
        playerId,
        sku.productKind,
        sku.productRefId,
      );
      if (pendingOrder) {
        if (
          pendingOrder.amountCents === sku.amountCents &&
          pendingOrder.currency === sku.currency
        ) {
          return paymentOrderFromRow(pendingOrder);
        }
        await repo.cancelPendingOrder(pendingOrder.orderId, now);
      }
    }

    const inserted = await repo.insertOrderIfAbsent({
      orderId: `po_${randomUUID()}`,
      playerId,
      productKind: sku.productKind,
      productRefId: sku.productRefId,
      amountCents: sku.amountCents,
      currency: sku.currency,
      status: 'pending',
      idempotencyKey: input.idempotencyKey,
      fulfilledAt: null,
      createdAt: now,
      updatedAt: now,
    });
    if (inserted) return paymentOrderFromRow(inserted);
    const raced = await repo.findOrderByPlayerIdempotency(
      playerId,
      input.idempotencyKey,
    );
    if (!raced) throw appError('CONFLICT', '支付订单幂等键冲突，请重试');
    return paymentOrderFromRow(raced);
  });
}

export async function fulfillP97PaymentOrder(
  ctx: AppContext,
  orderId: string,
): Promise<PaymentFulfillCallbackResponse> {
  await ensureP97PaymentSchema(ctx.db);
  await ensureP97MonetizationSchema(ctx.db);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const now = ctx.now();
  const result = await fulfillPaymentOrderIntentWithEffects(
    ctx,
    orderId,
    async (tx, order, fulfilledAt) => {
      if (order.productKind === 'growth_fund') {
        const fundId = parseNumericProductRef(order.productRefId, '成长基金');
        const fund = config.tables.fund_templates.find((row) => row.id === fundId);
        if (!fund) throw appError('EVENT_NOT_FOUND', '成长基金档位不存在');
        const { playerFundState } = getP97MonetizationTables(ctx.db.dialect);
        const inserted = await tx
          .insert(playerFundState)
          .values({
            id: `pf_${randomUUID()}`,
            playerId: order.playerId,
            fundId,
            activatedByOrderId: order.orderId,
            source: 'payment_callback',
            purchasedAt: fulfilledAt,
            createdAt: fulfilledAt,
            updatedAt: fulfilledAt,
          })
          .onConflictDoNothing()
          .returning({ id: playerFundState.id });
        if (inserted.length === 0) {
          throw appError('CONFLICT', '成长基金已激活，支付订单不可重复履约');
        }
        return { fundActivated: true };
      }
      if (order.productKind === 'gift_bag') {
        const bagId = parseNumericProductRef(order.productRefId, '原版礼包');
        const bag = config.tables.gift_bags.find((row) => row.id === bagId);
        if (!bag) throw appError('EVENT_NOT_FOUND', '原版礼包不存在');
        const repos = createRepositories(tx);
        const player = await repos.players.findByIdForUpdate(order.playerId);
        if (!player) throw appError('NOT_FOUND', '玩家不存在');
        const vipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
        if (vipLevel < (bag.required_vip_level ?? 0)) {
          throw appError(
            'PREREQUISITE_NOT_MET',
            `需 VIP ${bag.required_vip_level ?? 0} 解锁该礼包`,
          );
        }
        const rawRewards = config.tables.gift_bag_items
          .filter((row) => row.idgift_bag === bagId)
          .sort((a, b) => a.id - b.id)
          .map((row) => ({
            treasureType: row.treasure_type,
            amount: row.param1,
            ...(row.param0 !== undefined ? { param0: row.param0 } : {}),
          }));
        await insertClaimAndApply({
          ctx,
          tx,
          repos,
          playerId: order.playerId,
          now: fulfilledAt,
          scope: {
            eventKey: 'gift_bag',
            periodKey: 'account',
            slotKey: `bag:${bagId}`,
            sourceTable: 'gift_bag_items',
          },
          rawRewards,
          message: `原版礼包 #${bagId} 支付回调履约成功`,
        });
        return { giftBagClaimed: true };
      }
      if (order.productKind === 'mall_good') {
        const mallGoodsCfg = await getMallGoodsConfig(tx);
        const good = mallGoodsCfg.goods.find((row) => row.id === order.productRefId);
        if (!good) throw appError('EVENT_NOT_FOUND', '商城礼包不存在');
        if (good.priceCurrency !== 'rmb') {
          throw appError('VALIDATION_ERROR', '该礼包为游戏内货币售卖，不支持人民币直购下单');
        }
        const repos = createRepositories(tx);
        const player = await repos.players.findByIdForUpdate(order.playerId);
        if (!player) throw appError('NOT_FOUND', '玩家不存在');
        const quota = await readMallGoodQuotaInTx(tx, order.playerId, good, fulfilledAt);
        if (quota.remainingCount !== null && quota.remainingCount <= 0) {
          throw appError(
            'SHOP_LIMIT_REACHED',
            `该礼包本周期限购 ${good.limitCount} 次（已购 ${quota.purchasedCount}）`,
          );
        }
        await settleMallGoodPurchaseInTx({
          ctx,
          tx,
          repos,
          playerId: order.playerId,
          good,
          quantity: 1,
          requestId: `pay:${order.orderId}`,
          priceCurrency: 'rmb',
          totalCost: order.amountCents,
          periodKey: quota.periodKey,
          purchasedCountBefore: quota.purchasedCount,
          now: fulfilledAt,
        });
        return { mallGoodPurchased: true };
      }
      if (
        order.productKind === 'direct_recharge' ||
        order.productKind === 'first_recharge' ||
        order.productKind === 'recharge_activity' ||
        order.productKind === 'christmas_recharge'
      ) {
        const creditedGold = rechargeCentsToGold(order.amountCents);
        if (creditedGold > 0) {
          const repos = createRepositories(tx);
          const player = await repos.players.findByIdForUpdate(order.playerId);
          if (!player) throw appError('NOT_FOUND', '玩家不存在');
          await applyRewards(
            repos,
            ctx.tables,
            order.playerId,
            [
              { type: 'GOLD', amount: creditedGold },
              { type: 'VIP_GROWTH', amount: creditedGold },
            ],
            fulfilledAt,
            ctx.vipConfig,
          );
          return {
            goldCredited: creditedGold,
            vipGrowthCredited: creditedGold,
          };
        }
      }
      return {};
    },
    now,
  );
  return {
    order: result.order,
    idempotent: result.idempotent,
    ...(result.effect ? { effects: result.effect } : {}),
  };
}

export async function activateFund(
  ctx: AppContext,
  playerId: string,
  fundId: number,
  requestId: string,
): Promise<P97ActionResponse> {
  await ensureP97PaymentSchema(ctx.db);
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  await assertEventOpen(ctx, 'growth_fund', now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const fund = config.tables.fund_templates.find((entry) => entry.id === fundId);
  if (!fund) throw appError('EVENT_NOT_FOUND', '成长基金档位不存在');
  const tables = getP97MonetizationTables(ctx.db.dialect);
  const existing = first(
    await ctx.db.db
      .select()
      .from(tables.playerFundState)
      .where(
        and(
          eq(tables.playerFundState.playerId, playerId),
          eq(tables.playerFundState.fundId, fundId),
        ),
      )
      .limit(1),
  );
  if (existing) {
    const wallet = await ctx.db.withTransaction((tx) =>
      buildWallet(tx, ctx, playerId, now),
    );
    return {
      eventKey: `growth_fund:${fundId}`,
      slotKey: 'activate',
      rawRewards: [],
      rewards: [],
      wallet,
      idempotentReplay: true,
      message: '成长基金已激活',
    };
  }

  if (isPaymentChannelsEnabled(ctx)) {
    const order = await createP97PaymentOrder(ctx, playerId, {
      productKind: 'growth_fund',
      productRefId: String(fundId),
      idempotencyKey: `fund:${fundId}:${requestId}`,
    });
    const wallet = await ctx.db.withTransaction((tx) =>
      buildWallet(tx, ctx, playerId, now),
    );
    return {
      eventKey: `growth_fund:${fundId}`,
      slotKey: 'activate',
      rawRewards: [],
      rewards: [],
      wallet,
      idempotentReplay: false,
      message:
        order.status === 'pending'
          ? '成长基金支付订单已创建，等待受信支付回调后激活'
          : '成长基金支付已确认，正在同步激活状态',
      paymentOrderId: order.orderId,
      paymentStatus: order.status === 'fulfilled' ? 'fulfilled' : 'pending',
    };
  }

  const { playerRechargeLedger } = getP97PaymentTables(ctx.db.dialect);
  const mockCredits = await ctx.db.db
    .select({ amountCents: playerRechargeLedger.amountCents })
    .from(playerRechargeLedger)
    .where(
      and(
        eq(playerRechargeLedger.playerId, playerId),
        eq(playerRechargeLedger.source, 'gm_mock'),
        eq(playerRechargeLedger.productKind, 'growth_fund'),
        eq(playerRechargeLedger.productRefId, String(fundId)),
      ),
    );
  const mockCreditCents = mockCredits.reduce((sum, row) => sum + row.amountCents, 0);
  if (mockCreditCents < goldToRechargeCents(fund.cost)) {
    assertPaymentChannelEnabled(ctx);
  }
  const inserted = await ctx.db.withTransaction(async (tx) => {
    const { playerFundState } = getP97MonetizationTables(ctx.db.dialect);
    return tx
      .insert(playerFundState)
      .values({
        id: `pf_${randomUUID()}`,
        playerId,
        fundId,
        activatedByOrderId: null,
        source: 'gm_mock',
        purchasedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: playerFundState.id });
  });
  const idempotentReplay = inserted.length === 0;
  const wallet = await ctx.db.withTransaction((tx) => buildWallet(tx, ctx, playerId, now));
  return {
    eventKey: `growth_fund:${fundId}`,
    slotKey: 'activate',
    rawRewards: [],
    rewards: [],
    wallet,
    idempotentReplay,
    message: idempotentReplay ? '成长基金已激活' : '已使用 GM 测试额度激活成长基金',
  };
}

export async function claimFundDay(
  ctx: AppContext,
  playerId: string,
  fundId: number,
  day: number,
): Promise<P97ActionResponse> {
  await ensureP97PaymentSchema(ctx.db);
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  await assertEventOpen(ctx, 'growth_fund', now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const fund = config.tables.fund_templates.find((entry) => entry.id === fundId);
  if (!fund) throw appError('EVENT_NOT_FOUND', '成长基金档位不存在');
  const rewards = config.tables.fund_returns
    .filter((row) => row.idfund === fundId && row.day === day)
    .sort((a, b) => a.id - b.id)
    .map((row) => ({ treasureType: row.treasure_type, amount: row.param1 }));
  if (rewards.length === 0) throw appError('EVENT_NOT_FOUND', '基金日奖励档位不存在');
  const tables = getP97MonetizationTables(ctx.db.dialect);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.findByIdForUpdate(playerId);
    const fundState = first(
      await tx
        .select()
        .from(tables.playerFundState)
        .where(
          and(
            eq(tables.playerFundState.playerId, playerId),
            eq(tables.playerFundState.fundId, fundId),
          ),
        )
        .limit(1),
    );
    if (!fundState) throw appError('PREREQUISITE_NOT_MET', '需先激活成长基金');
    const elapsedDay = Math.floor((now - fundState.purchasedAt) / MS_PER_DAY) + 1;
    if (day > elapsedDay) throw appError('PREREQUISITE_NOT_MET', `第 ${day} 日尚未解锁`);
    return insertClaimAndApply({
      ctx,
      tx,
      repos,
      playerId,
      now,
      scope: {
        eventKey: `growth_fund:${fundId}`,
        periodKey: `purchase:${fundState.purchasedAt}`,
        slotKey: `day:${day}`,
        sourceTable: 'fund_returns',
      },
      rawRewards: rewards,
      message: `成长基金第 ${day} 日奖励已领取`,
    });
  });
}

export async function purchaseGiftBag(
  ctx: AppContext,
  playerId: string,
  bagId: number,
  requestId: string,
): Promise<P97ActionResponse> {
  await ensureP97PaymentSchema(ctx.db);
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  await assertEventOpen(ctx, 'gift_bag', now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const bag = config.tables.gift_bags.find((entry) => entry.id === bagId);
  if (!bag) throw appError('EVENT_NOT_FOUND', '原版礼包不存在');
  const rawRewards = config.tables.gift_bag_items
    .filter((row) => row.idgift_bag === bagId)
    .sort((a, b) => a.id - b.id)
    .map((row) => ({
      treasureType: row.treasure_type,
      amount: row.param1,
      ...(row.param0 !== undefined ? { param0: row.param0 } : {}),
    }));

  await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const vipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
    if (vipLevel < (bag.required_vip_level ?? 0)) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `需 VIP ${bag.required_vip_level ?? 0} 解锁`,
      );
    }
    const { playerEventTierClaims } = getP97MonetizationTables(ctx.db.dialect);
    const claimed = first(
      await tx
        .select({ id: playerEventTierClaims.id })
        .from(playerEventTierClaims)
        .where(
          and(
            eq(playerEventTierClaims.playerId, playerId),
            eq(playerEventTierClaims.eventKey, 'gift_bag'),
            eq(playerEventTierClaims.periodKey, 'account'),
            eq(playerEventTierClaims.slotKey, `bag:${bagId}`),
          ),
        )
        .limit(1),
    );
    if (claimed) throw appError('EVENT_ALREADY_CLAIMED', '该原版礼包已购买');
  });

  if ((bag.cost ?? 0) <= 0) {
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.players.findByIdForUpdate(playerId);
      return insertClaimAndApply({
        ctx,
        tx,
        repos,
        playerId,
        now,
        scope: {
          eventKey: 'gift_bag',
          periodKey: 'account',
          slotKey: `bag:${bagId}`,
          sourceTable: 'gift_bag_items',
        },
        rawRewards,
        message: `原版免费礼包 #${bagId} 已领取`,
      });
    });
  }

  if (!isPaymentChannelsEnabled(ctx)) {
    assertPaymentChannelEnabled(ctx);
  }
  const order = await createP97PaymentOrder(ctx, playerId, {
    productKind: 'gift_bag',
    productRefId: String(bagId),
    idempotencyKey: `gift-bag:${bagId}:${requestId}`,
  });
  const wallet = await ctx.db.withTransaction((tx) =>
    buildWallet(tx, ctx, playerId, now),
  );
  return {
    eventKey: 'gift_bag',
    slotKey: `bag:${bagId}`,
    rawRewards: [],
    rewards: [],
    wallet,
    idempotentReplay: false,
    message:
      order.status === 'pending'
        ? `原版礼包 #${bagId} 支付订单已创建，等待受信支付回调后发奖`
        : `原版礼包 #${bagId} 支付已确认，正在同步发奖状态`,
    paymentOrderId: order.orderId,
    paymentStatus: order.status === 'fulfilled' ? 'fulfilled' : 'pending',
  };
}

export async function claimRechargeChest(
  ctx: AppContext,
  playerId: string,
  input: P97RechargeChestClaimRequest,
): Promise<P97ActionResponse> {
  await ensureP97PaymentSchema(ctx.db);
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  const windows = await effectiveWindows(ctx, now);
  if (windows.get('recharge_activity')?.active !== true) {
    throw appError('EVENT_EXPIRED', `${EVENT_LABELS.recharge_activity}当前未开放`);
  }
  const period = resolveActivityPeriod('recharge_activity', 'month', windows, now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const chest = groupRechargeChests(config).find((entry) => entry.chestId === input.chestId);
  if (!chest) throw appError('EVENT_NOT_FOUND', '累充奖励箱不存在');
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.findByIdForUpdate(playerId);
    const rechargeTotal = await rechargeStatsInTx(tx, playerId, period, ctx.db.dialect);
    const rechargeGold = rechargeCentsToGold(rechargeTotal.amount);
    if (rechargeGold < chest.requirement) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `本期累计充值不足（需要 ${chest.requirement} 元宝，当前 ${rechargeGold} 元宝）`,
      );
    }
    return insertClaimAndApply({
      ctx,
      tx,
      repos,
      playerId,
      now,
      scope: {
        eventKey: 'recharge_activity',
        periodKey: period.periodKey,
        slotKey: `chest:${chest.chestId}`,
        sourceTable: 'recharge_activity_items',
      },
      rawRewards: chest.rewards,
      message: `累充 ${chest.requirement} 奖励已领取`,
    });
  });
}

export async function claimConsumeRank(
  ctx: AppContext,
  playerId: string,
  rankId: number,
): Promise<P97ActionResponse> {
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  const windows = await effectiveWindows(ctx, now);
  if (windows.get('consume_activity')?.active !== true) {
    throw appError('EVENT_EXPIRED', `${EVENT_LABELS.consume_activity}当前未开放`);
  }
  const period = resolveActivityPeriod('consume_activity', 'month', windows, now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const rank = consumeRankRows(config).find((entry) => entry.idrank === rankId);
  if (!rank) throw appError('EVENT_NOT_FOUND', '消费返利档位不存在');
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.findByIdForUpdate(playerId);
    const consumed = await consumeStatsInTx(tx, playerId, period, ctx.db.dialect);
    if (consumed.amount < rank.require_consume) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `本期消费不足（需要 ${rank.require_consume}，当前 ${consumed.amount}）`,
      );
    }
    return insertClaimAndApply({
      ctx,
      tx,
      repos,
      playerId,
      now,
      scope: {
        eventKey: 'consume_activity',
        periodKey: period.periodKey,
        slotKey: `rank:${rank.idrank}`,
        sourceTable: 'consume_activity_bonuss',
      },
      rawRewards: rank.rewards,
      message: `消费 ${rank.require_consume} 档返利已领取`,
    });
  });
}

export async function drawConsumeLottery(
  ctx: AppContext,
  playerId: string,
): Promise<P97ActionResponse> {
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  const windows = await effectiveWindows(ctx, now);
  if (windows.get('consume_activity')?.active !== true) {
    throw appError('EVENT_EXPIRED', `${EVENT_LABELS.consume_activity}当前未开放`);
  }
  const period = resolveActivityPeriod('consume_activity', 'day', windows, now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const rows = [...config.tables.gold_consume_lotterys].sort((a, b) => a.id - b.id);
  const chosen = pickByChance(rows, createSeededRng(ctx.nextSeed()).next());
  if (!chosen) throw appError('EVENT_NOT_FOUND', '消费抽奖奖池为空');
  const rawRewards: RawRewardInput[] = [
    { treasureType: chosen.idtreasure_type, amount: chosen.param1 },
  ];
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.findByIdForUpdate(playerId);
    const consumed = await consumeStatsInTx(tx, playerId, period, ctx.db.dialect);
    if (consumed.count <= 0) {
      throw appError('PREREQUISITE_NOT_MET', '今日需先产生一笔游戏内元宝消费');
    }
    const response = await insertClaimAndApply({
      ctx,
      tx,
      repos,
      playerId,
      now,
      scope: {
        eventKey: 'consume_lottery',
        periodKey: period.periodKey,
        slotKey: 'draw',
        sourceTable: 'gold_consume_lotterys',
      },
      rawRewards,
      message: `消费抽奖命中 ${treasureLabel(chosen.idtreasure_type)}×${chosen.param1}`,
    });
    return {
      ...response,
      draw: {
        outcomeType: chosen.id,
        desc: `${treasureLabel(chosen.idtreasure_type)}×${chosen.param1}`,
      },
    };
  });
}

export async function claimCostTimes(
  ctx: AppContext,
  playerId: string,
  input: P97CostTimesClaimRequest,
): Promise<P97ActionResponse> {
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  const windows = await effectiveWindows(ctx, now);
  if (windows.get('cost_times')?.active !== true) {
    throw appError('EVENT_EXPIRED', `${EVENT_LABELS.cost_times}当前未开放`);
  }
  const period = resolveActivityPeriod('cost_times', 'month', windows, now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const groups = groupCostTimes(config);
  const waveId = Number(windows.get('cost_times')?.waveId ?? '26');
  const tiers = [...groups.values()].flat();
  const tier = tiers.find((entry) => entry.id === input.tierId);
  if (!tier) throw appError('EVENT_NOT_FOUND', '消费次数档位不存在');
  const activeWave = groups.has(waveId) ? waveId : [...groups.keys()][0]!;
  if (!groups.get(activeWave)?.some((entry) => entry.id === input.tierId)) {
    throw appError('EVENT_EXPIRED', '该档位不属于当前活动波次');
  }
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.findByIdForUpdate(playerId);
    const consumed = await consumeStatsInTx(tx, playerId, period, ctx.db.dialect);
    if (consumed.count < tier.times) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `本期消费次数不足（需要 ${tier.times}，当前 ${consumed.count}）`,
      );
    }
    return insertClaimAndApply({
      ctx,
      tx,
      repos,
      playerId,
      now,
      scope: {
        eventKey: 'cost_times',
        periodKey: period.periodKey,
        slotKey: `tier:${tier.id}`,
        sourceTable: 'cost_times_bonuss',
      },
      rawRewards: tier.rewards,
      message: `消费次数第 ${tier.times} 档奖励已领取`,
    });
  });
}

export async function joinGroupon(
  ctx: AppContext,
  playerId: string,
  input: P97GrouponJoinRequest,
): Promise<P97ActionResponse> {
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  const windows = await effectiveWindows(ctx, now);
  if (windows.get('groupon')?.active !== true) {
    throw appError('EVENT_EXPIRED', `${EVENT_LABELS.groupon}当前未开放`);
  }
  const period = resolveActivityPeriod('groupon', 'month', windows, now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const tiers = config.tables.groupon_new_templates.filter(
    (tier) => tier.groupon_type === input.grouponType,
  );
  if (tiers.length === 0) throw appError('EVENT_NOT_FOUND', '团购类型不存在');
  const maxContribution = Math.max(...tiers.map((tier) => tier.self_need_num ?? 1), 1);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const claimed = await readClaimScopes(tx, playerId, ctx.db.dialect);
    const contribution = [...claimed].filter((key) =>
      key.startsWith(`groupon_join:${input.grouponType}|${period.periodKey}|`),
    ).length;
    if (contribution >= maxContribution) {
      throw appError('EVENT_ALREADY_CLAIMED', '本期个人团购助力次数已达上限');
    }
    if (player.gold < P97_GROUPON_JOIN_GOLD_COST) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `元宝不足（参与团购需要 ${P97_GROUPON_JOIN_GOLD_COST}，当前 ${player.gold}）`,
      );
    }
    const scope: ClaimScope = {
      eventKey: `groupon_join:${input.grouponType}`,
      periodKey: period.periodKey,
      slotKey: `join:${contribution + 1}`,
      sourceTable: 'groupon_new_templates',
    };
    await insertClaimAndApply({
      ctx,
      tx,
      repos,
      playerId,
      now,
      scope,
      rawRewards: [],
      message: `团购类型 ${input.grouponType} 助力 +1`,
      beforeApply: async () => {
        await deductGold(repos, playerId, P97_GROUPON_JOIN_GOLD_COST, now);
        await recordPlayerConsumeInTx(
          tx,
          playerId,
          P97_GROUPON_JOIN_GOLD_COST,
          'gold',
          'groupon',
          `${input.grouponType}:${contribution + 1}`,
          `groupon-join:${input.grouponType}:${period.periodKey}:${contribution + 1}`,
          now,
          ctx.db.dialect,
        );
      },
    });
    const pool = await ensureGrouponPool(tx, input.grouponType, period.periodKey, now, ctx.db.dialect);
    const { grouponPools } = getP97MonetizationTables(ctx.db.dialect);
    const updated = await tx
      .update(grouponPools)
      .set({
        participantCount: sql`${grouponPools.participantCount} + 1`,
        updatedAt: now,
      })
      .where(eq(grouponPools.id, pool.id))
      .returning({ participantCount: grouponPools.participantCount });
    const participantCount =
      updated[0]?.participantCount ?? pool.participantCount + 1;
    const wallet = await buildWallet(tx, ctx, playerId, now);
    return {
      eventKey: scope.eventKey,
      slotKey: scope.slotKey,
      rawRewards: [],
      rewards: [],
      wallet,
      idempotentReplay: false,
      message: `团购类型 ${input.grouponType} 助力 +1，当前全服 ${participantCount}`,
    };
  });
}

export async function claimGroupon(
  ctx: AppContext,
  playerId: string,
  input: P97GrouponClaimRequest,
): Promise<P97ActionResponse> {
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  const windows = await effectiveWindows(ctx, now);
  if (windows.get('groupon')?.active !== true) {
    throw appError('EVENT_EXPIRED', `${EVENT_LABELS.groupon}当前未开放`);
  }
  const period = resolveActivityPeriod('groupon', 'month', windows, now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const tier = config.tables.groupon_new_templates.find(
    (entry) =>
      entry.id === input.tierId && entry.groupon_type === input.grouponType,
  );
  if (!tier) throw appError('EVENT_NOT_FOUND', '团购档位不存在');
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.findByIdForUpdate(playerId);
    const claimed = await readClaimScopes(tx, playerId, ctx.db.dialect);
    const contribution = [...claimed].filter((key) =>
      key.startsWith(`groupon_join:${input.grouponType}|${period.periodKey}|`),
    ).length;
    const { grouponPools } = getP97MonetizationTables(ctx.db.dialect);
    const poolRows = await tx
      .select()
      .from(grouponPools)
      .where(
        and(
          eq(grouponPools.grouponType, input.grouponType),
          eq(grouponPools.periodKey, period.periodKey),
        ),
      )
      .limit(1);
    const poolCount = poolRows[0]?.participantCount ?? 0;
    const selfNeed = tier.self_need_num ?? 1;
    if (poolCount < tier.need_num || contribution < selfNeed) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `团购尚未达标（全服 ${poolCount}/${tier.need_num}，个人 ${contribution}/${selfNeed}）`,
      );
    }
    return insertClaimAndApply({
      ctx,
      tx,
      repos,
      playerId,
      now,
      scope: {
        eventKey: 'groupon',
        periodKey: period.periodKey,
        slotKey: `tier:${tier.id}`,
        sourceTable: 'groupon_new_templates',
      },
      rawRewards: [{ treasureType: tier.award_type, amount: tier.award_param }],
      message: `团购第 ${tier.rank} 档奖励已领取`,
    });
  });
}

async function grantHeroOrFragment(
  repos: Repositories,
  playerId: string,
  templateId: string,
  now: number,
): Promise<boolean> {
  const canonicalTemplateId = canonicalizeHeroTemplateId(templateId);
  const existing = await repos.heroes.findByPlayerAndTemplate(playerId, canonicalTemplateId);
  if (existing) {
    await repos.p5.fragments.add(playerId, canonicalTemplateId, 1, now);
    return false;
  }
  await repos.heroes.createMany([
    {
      id: `hero_${randomUUID()}`,
      playerId,
      templateId: canonicalTemplateId,
      level: 1,
      star: 1,
      exp: 0,
      isMainHero: false,
      equipmentJson: '{}',
      amuletId: null,
      createdAt: now,
      updatedAt: now,
    },
  ]);
  return true;
}

export async function drawSpGeneral(
  ctx: AppContext,
  playerId: string,
  _input: P97SpGeneralDrawRequest = {},
): Promise<P97ActionResponse> {
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  const windows = await effectiveWindows(ctx, now);
  if (windows.get('sp_general_event')?.active !== true) {
    throw appError('EVENT_EXPIRED', `${EVENT_LABELS.sp_general_event}当前未开放`);
  }
  const period = resolveActivityPeriod('sp_general_event', 'day', windows, now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const setting = config.tables.sp_general_event_settings[0];
  const shop = config.tables.packgeneral_shops[0];
  if (!setting || !shop) throw appError('INTERNAL_ERROR', '限时神将活动配置缺失');
  const eligibleChances = config.tables.sp_general_event_type_chances
    .filter((row) => (row.chance ?? 0) > 0)
    .map((row) => ({ ...row, chance: row.chance ?? 0 }));
  const outcome = pickByChance(eligibleChances, createSeededRng(ctx.nextSeed()).next());
  if (!outcome) {
    throw appError('EVENT_NOT_FOUND', '限时神将活动未配置有效概率权重');
  }
  const discountRate =
    outcome.id_event_type === 1
      ? 0
      : outcome.id_event_type === 2
        ? 0.1
        : outcome.id_event_type === 3
          ? 0.5
          : 1;
  const goldCost = Math.ceil(shop.price * discountRate);
  const templateId =
    SP_GENERAL_HERO_TEMPLATES[setting.generalid] ??
    `hero_gen_${canonicalizeHeroGid(setting.generalid)}`;
  if (!ctx.tables.heroesById.has(templateId)) {
    throw appError('INTERNAL_ERROR', `限时神将模板 ${templateId} 不存在`);
  }
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (player.gold < goldCost) {
      throw appError('INSUFFICIENT_RESOURCES', `元宝不足（需要 ${goldCost}，当前 ${player.gold}）`);
    }
    const scope: ClaimScope = {
      eventKey: 'sp_general_event',
      periodKey: period.periodKey,
      slotKey: 'daily_draw',
      sourceTable: 'sp_general_event_type_chances',
    };
    const response = await insertClaimAndApply({
      ctx,
      tx,
      repos,
      playerId,
      now,
      scope,
      rawRewards: [],
      message: `限时神将触发「${outcome.desc}」`,
      beforeApply: async () => {
        await deductGold(repos, playerId, goldCost, now);
        if (goldCost > 0) {
          await recordPlayerConsumeInTx(
            tx,
            playerId,
            goldCost,
            'gold',
            'sp_general_event',
            `outcome:${outcome.id_event_type}`,
            `sp-general:${period.periodKey}:daily_draw`,
            now,
            ctx.db.dialect,
          );
        }
        await grantHeroOrFragment(repos, playerId, templateId, now);
      },
    });
    return {
      ...response,
      draw: {
        outcomeType: outcome.id_event_type,
        desc: outcome.desc,
        ...(goldCost > 0 ? { costTreasureType: 7, costAmount: goldCost } : {}),
      },
    };
  });
}

export async function drawLotteryEvent(
  ctx: AppContext,
  playerId: string,
  _input: P97LotteryDrawRequest = {},
): Promise<P97ActionResponse> {
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  const windows = await effectiveWindows(ctx, now);
  if (windows.get('lottery_event')?.active !== true) {
    throw appError('EVENT_EXPIRED', `${EVENT_LABELS.lottery_event}当前未开放`);
  }
  const period = resolveActivityPeriod('lottery_event', 'day', windows, now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const setting = config.tables.lottery_event_settings[0];
  if (!setting) throw appError('INTERNAL_ERROR', '皇彩抽奖配置缺失');
  const eligible = config.tables.lottery_event_type_chances
    .filter((row) => (row.chance ?? 0) > 0)
    .map((row) => ({ ...row, chance: row.chance ?? 0 }));
  const outcome = pickByChance(eligible, createSeededRng(ctx.nextSeed()).next());
  if (!outcome) {
    throw appError('EVENT_NOT_FOUND', '皇彩抽奖未配置有效概率权重');
  }
  const rawRewards: RawRewardInput[] = [
    {
      treasureType: setting.bonus_type,
      amount: setting.bonus_param1,
      ...(setting.bonus_param0 !== undefined ? { param0: setting.bonus_param0 } : {}),
    },
  ];
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.findByIdForUpdate(playerId);
    const costType = outcome.cost_treasure_type;
    const costAmount =
      outcome.event_type === 1 ? 0 : outcome.cost_treasure_param1 ?? 0;
    let costKind: string | null = null;
    if (costType !== undefined && costAmount > 0) {
      const resolved = resolveTreasureCost(costType, costAmount);
      if (!resolved.ok) throw appError('INTERNAL_ERROR', resolved.reason);
      costKind = resolved.grant.kind;
    }
    const response = await insertClaimAndApply({
      ctx,
      tx,
      repos,
      playerId,
      now,
      scope: {
        eventKey: 'lottery_event',
        periodKey: period.periodKey,
        slotKey: 'daily_draw',
        sourceTable: 'lottery_event_type_chances',
      },
      rawRewards,
      message: `皇彩抽奖命中「${outcome.desc}」`,
      beforeApply: async () => {
        if (costType !== undefined && costAmount > 0) {
          await deductRawCost(repos, playerId, costType, costAmount, now);
          if (costKind === 'GOLD') {
            await recordPlayerConsumeInTx(
              tx,
              playerId,
              costAmount,
              'gold',
              'lottery_event',
              `outcome:${outcome.id}`,
              `lottery:${period.periodKey}:daily_draw`,
              now,
              ctx.db.dialect,
            );
          }
        }
      },
    });
    return {
      ...response,
      draw: {
        outcomeType: outcome.event_type,
        desc: outcome.desc,
        ...(costType !== undefined && costAmount > 0
          ? { costTreasureType: costType, costAmount }
          : {}),
      },
    };
  });
}

export async function purchasePackGeneral(
  ctx: AppContext,
  playerId: string,
  requestId: string,
): Promise<P97ActionResponse> {
  await ensureP97MonetizationSchema(ctx.db);
  const now = ctx.now();
  await assertEventOpen(ctx, 'packgeneral', now);
  const config = await loadP97MonetizationConfig(ctx.tables.dir);
  const shop = config.tables.packgeneral_shops[0];
  if (!shop) throw appError('INTERNAL_ERROR', '限时神将礼包配置缺失');
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.findByIdForUpdate(playerId);
    const templateId =
      PACK_GENERAL_HERO_TEMPLATES[shop.iconid ?? 0] ??
      `hero_gen_${canonicalizeHeroGid(shop.iconid ?? 0)}`;
    if (!ctx.tables.heroesById.has(templateId)) {
      throw appError('INTERNAL_ERROR', `限时礼包武将模板 ${templateId} 不存在`);
    }
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (player.gold < shop.price) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `元宝不足（需要 ${shop.price}，当前 ${player.gold}）`,
      );
    }
    const response = await insertClaimAndApply({
      ctx,
      tx,
      repos,
      playerId,
      now,
      scope: {
        eventKey: 'packgeneral',
        periodKey: 'account',
        slotKey: `shop:${shop.id}`,
        sourceTable: 'packgeneral_shops',
      },
      rawRewards: [],
      message: '已消耗元宝购买限时神将礼包',
      beforeApply: async () => {
        await deductGold(repos, playerId, shop.price, now);
        await recordPlayerConsumeInTx(
          tx,
          playerId,
          shop.price,
          'gold',
          'packgeneral',
          String(shop.id),
          `packgeneral:${shop.id}`,
          now,
          ctx.db.dialect,
        );
        await grantHeroOrFragment(repos, playerId, templateId, now);
      },
    });
    return response;
  });
}
