/**
 * Wave R6B T6B-5：31 地宫（皇陵探宝）12 条原版协议 + 32 洞天福地加速/突发事件的权威服务。
 *
 * 原版对齐（source of truth：js-origin 客户端 GraveChestUI / GraveChooseUI / GraveLevelUI 与
 * data/tables/seed/p7-dongtian-grave.json 的导出表）：
 * - 0x341 LoadCampaign：消耗 1 次今日挑战次数，生成 6 支部队（5 普通 + 1 首领）的战役进度；
 * - 0x342 Battle：逐支挑战部队（idtroop），胜利推进 finish，击败首领后通关并解锁宝箱；
 * - 0x343 Load：返回当前地宫全局状态（购买次数 / 5 格宝箱 / 开箱轮次 / 超级宝箱 / 活动宝箱 / 口袋）；
 * - 0x344 BuyTimes：按 grave_buy_prices[vip 上限内] 花费元宝购买今日挑战次数；
 * - 0x345 Auto：按次数自动连续出征，可自动购买次数（autobuy）、接受卖白绿/卖蓝参数；
 * - 0x34D Surrender：放弃当前战役（reseted=1，需重新进入）；
 * - 0x34E OpenChest：按 grave_chest_costs 花费铜钱开箱，5 格开完自动进入下一轮并消耗下一档费用；
 * - 0x34F RefreshChest：chest_times>=3 且 chest_open>=5 时可花费一次购买次数价格刷新 5 格宝箱；
 * - 0x350 Disenchant：分解口袋中的宝石/护符实例，按原版 disenchantRewards 产出材料；
 * - 0x351 LootAll：一键将口袋全部物品发放到角色；
 * - 0x35B SuperChest：按 grave_superchest_costs 递增花费元宝开启超级宝箱；
 * - 0x3DC EventChest：仅限原版活动冢（origId 21~23），按 grave_event_chest_costs 阶梯计费，
 *   单抽/十连，累计次数达到 grave_event_bonuss.times 时发放该档全部里程碑奖励（上限 500）。
 *
 * 说明：原版服务端的宝箱内容/活动宝箱单抽内容生成逻辑不在客户端反编译源码内，本适配层采用
 * 「配置驱动 + 确定性种子」：宝箱内容来自该冢 chestRewards（青铜×1 / 白银×2 / 黄金×3，黄金额外
 * 产出一枚宝石实例口袋物品）；活动宝箱以 grave_event_bonuss 里程碑表为唯一奖励来源。所有随机
 * 结果由路由传入的 nextSeed() 派生，可确定性测试。
 */
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  createSeededRng,
  simulateBattle,
  type BattleReport,
  type PlayerStateResponse,
  type Reward,
} from '@js/shared';
import { DEFAULT_TABLES_DIR, SERVER_ROOT, TableLoadError, type LoadedTables } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import {
  getP7DongtianGraveTables,
  type P7GraveCampaignRow,
  type P7GraveInfoRow,
} from '../db/p7-dongtian-grave.schema.js';
import type { Repositories } from '../db/repositories.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { settlePlayerState, utcDateString } from './player-state.js';
import { recordActivityQuestEvent, recordQuestEvent } from './quests.js';
import { applyRewards, mergeRewards } from './rewards.js';
import {
  challengeGrave,
  loadP7DongtianGraveConfig,
  parseEventRow,
  parseNumberMap,
  rollDrops,
  toDispatchView,
  type DongtianGraveConfig,
  type P7DispatchEventView,
  type P7DispatchView,
  type P7ExploreResult,
} from './p7-dongtian-grave.js';

/* -------------------------------------------------------------------------- */
/* 0. 原版导出表加载（仅本文件使用的地宫宝箱/活动/购买表）                         */
/* -------------------------------------------------------------------------- */

const RawGraveTablesSchema = z.object({
  rules: z
    .object({
      graveChestsPerRound: z.number().int().positive(),
      gravePocketMax: z.number().int().positive(),
      graveEventOrigIds: z.array(z.number().int()),
      graveEventOpen: z.boolean(),
      maxRounds: z.number().int().positive(),
      disenchantRewards: z
        .record(z.string(), z.object({ itemId: z.string().min(1), amount: z.number().int().positive() }))
        .optional(),
    })
    .passthrough(),
  treasureRewards: z.record(
    z.string(),
    z.union([
      z.object({ kind: z.literal('currency'), currency: z.string().min(1) }),
      z.object({ kind: z.literal('item'), itemId: z.string().min(1) }),
      z.object({ kind: z.literal('instance'), instanceKind: z.string().min(1) }),
    ]),
  ),
  graveBuyPrices: z.array(z.object({ time: z.number().int(), gold: z.number().int().min(0) })).min(1),
  graveChestCosts: z.array(z.object({ time: z.number().int(), money: z.number().int().min(0) })).min(1),
  graveSuperChestCosts: z.array(z.object({ time: z.number().int(), gold: z.number().int().min(0) })).min(1),
  graveChestChances: z
    .array(
      z.object({
        chestid: z.number().int(),
        bronze: z.number().min(0),
        silver: z.number().min(0).optional(),
        gold: z.number().min(0).optional(),
      }),
    )
    .min(1),
  graveEventChestCosts: z
    .array(
      z.object({
        id: z.number().int(),
        times_lowerbound: z.number().int(),
        times_higherbound: z.number().int(),
        gold: z.number().int().min(0).optional(),
      }),
    )
    .min(1),
  graveEventBonuses: z.array(
    z.object({
      id: z.number().int(),
      times: z.number().int().positive(),
      treasure_type: z.number().int(),
      param0: z.number().int().optional(),
      param1: z.number().int().min(1),
    }),
  ),
  vipGraveBuyTimes: z.array(z.number().int().min(0)).min(1),
});

type RawGraveTables = z.infer<typeof RawGraveTablesSchema>;

const rawTablesCache = new Map<string, Promise<RawGraveTables>>();

async function readRawFile(tablesDir: string, filename: string): Promise<unknown> {
  const candidates = [path.join(tablesDir, filename), path.resolve(SERVER_ROOT, DEFAULT_TABLES_DIR, filename)];
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return JSON.parse(await readFile(candidate, 'utf8')) as unknown;
    } catch (error) {
      lastError = error;
    }
  }
  throw new TableLoadError(`无法读取配置表 ${filename}`, { cause: lastError });
}

function loadRawGraveTables(tables: LoadedTables): Promise<RawGraveTables> {
  const key = tables.dir;
  let pending = rawTablesCache.get(key);
  if (!pending) {
    pending = readRawFile(tables.dir, 'p7-dongtian-grave.json').then((json) => {
      const parsed = RawGraveTablesSchema.safeParse(json);
      if (!parsed.success) {
        throw new TableLoadError(
          `p7-dongtian-grave.json 原版表校验失败: ${parsed.error.issues
            .slice(0, 4)
            .map((i) => `${i.path.join('.')}: ${i.message}`)
            .join('; ')}`,
        );
      }
      for (const [k, def] of Object.entries(parsed.data.rules.disenchantRewards ?? {})) {
        if (!tables.itemsById.has(def.itemId)) {
          throw new TableLoadError(
            `p7-dongtian-grave.json disenchantRewards.${k} 引用未知道具: ${def.itemId}`,
          );
        }
      }
      for (const [k, def] of Object.entries(parsed.data.treasureRewards)) {
        if (def.kind === 'item' && !tables.itemsById.has(def.itemId)) {
          throw new TableLoadError(
            `p7-dongtian-grave.json treasureRewards.${k} 引用未知道具: ${def.itemId}`,
          );
        }
      }
      return parsed.data;
    });
    pending.catch(() => rawTablesCache.delete(key));
    rawTablesCache.set(key, pending);
  }
  return pending;
}

/* -------------------------------------------------------------------------- */
/* 1. 原版宝藏类型 → Reward 适配                                                */
/* -------------------------------------------------------------------------- */

function treasureToReward(
  raw: RawGraveTables,
  treasureType: number,
  param0: number | undefined,
  param1: number,
): Reward {
  const def = raw.treasureRewards[String(treasureType)];
  const amount = Math.max(1, param1);
  if (def?.kind === 'currency') {
    if (def.currency === 'COPPER' || def.currency === 'SPIRIT' || def.currency === 'GOLD') {
      return { type: def.currency, amount };
    }
    return { type: 'CURRENCY', currencyId: def.currency, amount };
  }
  if (def?.kind === 'item') {
    return { type: 'ITEM', itemId: def.itemId, amount };
  }
  if (def?.kind === 'instance') {
    return { type: 'CURRENCY', currencyId: `instance:${def.instanceKind}`, currencyLabel: def.instanceKind, amount };
  }
  // 未收录宝藏类型（如 91 号原版宝具）：落为通用原版货币，避免丢失原版表数值。
  return {
    type: 'CURRENCY',
    currencyId: `treasure_${treasureType}_${param0 ?? 0}`,
    currencyLabel: `原版宝具 ${param0 ?? treasureType}`,
    amount,
  };
}

function isGemOrAmuletReward(reward: Reward): boolean {
  return (
    reward.type === 'CURRENCY' &&
    (reward.currencyId === 'instance:gem' || reward.currencyId === 'instance:amulet')
  );
}

function scaleRewards(rewards: readonly Reward[], multiplier: number): Reward[] {
  return rewards.map((reward) => ({
    ...reward,
    amount: Math.max(1, Math.floor(reward.amount * multiplier)),
  }));
}

/* -------------------------------------------------------------------------- */
/* 2. 地宫全局状态（p7_grave_info）与口袋物品                                     */
/* -------------------------------------------------------------------------- */

export interface P7GravePocketItem {
  id: number;
  label: string;
  rewards: Reward[];
  disenchantable: boolean;
}

interface GraveInfoState {
  dateKey: string;
  buytimes: number;
  chests: number[];
  chestOpen: number;
  chestTimes: number;
  superchestTimes: number;
  eventChestTimes: number;
  eventMilestoneIdx: number;
  pocket: P7GravePocketItem[];
  nextPocketId: number;
}

function toCount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function parseChestArray(raw: string | null | undefined, size: number): number[] {
  const out: number[] = Array.from({ length: size }, () => 0);
  if (!raw) return out;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return out;
    for (let i = 0; i < size; i += 1) {
      const v = Number(parsed[i]);
      if (v === 1 || v === 2 || v === 3) out[i] = v;
    }
    return out;
  } catch {
    return out;
  }
}

function isRewardLike(value: unknown): value is Reward {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  return typeof rec.type === 'string' && typeof rec.amount === 'number' && rec.amount > 0;
}

function parsePocket(raw: string | null | undefined): P7GravePocketItem[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const items: P7GravePocketItem[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      const id = toCount(rec.id);
      const rewards = Array.isArray(rec.rewards) ? rec.rewards.filter(isRewardLike) : [];
      if (id <= 0 || rewards.length === 0) continue;
      items.push({
        id,
        label: typeof rec.label === 'string' && rec.label.length > 0 ? rec.label : `口袋物品 #${id}`,
        rewards,
        disenchantable: rewards.some(isGemOrAmuletReward),
      });
    }
    return items;
  } catch {
    return [];
  }
}

function defaultGraveInfo(today: string): GraveInfoState {
  return {
    dateKey: today,
    buytimes: 0,
    chests: [0, 0, 0, 0, 0],
    chestOpen: 0,
    chestTimes: 0,
    superchestTimes: 0,
    eventChestTimes: 0,
    eventMilestoneIdx: 0,
    pocket: [],
    nextPocketId: 1,
  };
}

function stateFromRow(row: P7GraveInfoRow, today: string, chestSize: number): GraveInfoState {
  const chests = parseChestArray(row.chestsJson, chestSize);
  if (row.dateKey === today) {
    return {
      dateKey: today,
      buytimes: toCount(row.buytimes),
      chests,
      chestOpen: toCount(row.chestOpen),
      chestTimes: toCount(row.chestTimes),
      superchestTimes: toCount(row.superchestTimes),
      eventChestTimes: toCount(row.eventChestTimes),
      eventMilestoneIdx: toCount(row.eventMilestoneIdx),
      pocket: parsePocket(row.pocketJson),
      nextPocketId: Math.max(1, toCount(row.nextPocketId)),
    };
  }
  // 跨天：每日计数与普通/超级宝箱轮次重置；活动宝箱累计进度与口袋物品跨天保留。
  const fresh = defaultGraveInfo(today);
  return {
    ...fresh,
    eventChestTimes: toCount(row.eventChestTimes),
    eventMilestoneIdx: toCount(row.eventMilestoneIdx),
    pocket: parsePocket(row.pocketJson),
    nextPocketId: Math.max(1, toCount(row.nextPocketId)),
  };
}

async function readGraveInfo(
  exec: DbExecutor,
  playerId: string,
  today: string,
  chestSize: number,
): Promise<GraveInfoState> {
  const t = getP7DongtianGraveTables();
  const rows = await exec.select().from(t.graveInfo).where(eq(t.graveInfo.playerId, playerId)).limit(1);
  const row = rows[0];
  return row ? stateFromRow(row, today, chestSize) : defaultGraveInfo(today);
}

async function writeGraveInfo(exec: DbExecutor, playerId: string, state: GraveInfoState, now: number): Promise<void> {
  const t = getP7DongtianGraveTables();
  const values = {
    playerId,
    dateKey: state.dateKey,
    buytimes: state.buytimes,
    chestsJson: JSON.stringify(state.chests),
    chestOpen: state.chestOpen,
    chestTimes: state.chestTimes,
    superchestTimes: state.superchestTimes,
    eventChestTimes: state.eventChestTimes,
    eventMilestoneIdx: state.eventMilestoneIdx,
    pocketJson: JSON.stringify(state.pocket),
    nextPocketId: state.nextPocketId,
    updatedAt: now,
  };
  const existing = await exec
    .select({ playerId: t.graveInfo.playerId })
    .from(t.graveInfo)
    .where(eq(t.graveInfo.playerId, playerId))
    .limit(1);
  if (existing[0]) {
    await exec.update(t.graveInfo).set(values).where(eq(t.graveInfo.playerId, playerId));
  } else {
    await exec.insert(t.graveInfo).values(values);
  }
}

function pushPocketItem(state: GraveInfoState, label: string, rewards: Reward[]): P7GravePocketItem {
  const item: P7GravePocketItem = {
    id: state.nextPocketId,
    label,
    rewards,
    disenchantable: rewards.some(isGemOrAmuletReward),
  };
  state.nextPocketId += 1;
  state.pocket.push(item);
  return item;
}

/* -------------------------------------------------------------------------- */
/* 3. 配置派生工具                                                              */
/* -------------------------------------------------------------------------- */

type PlayerRow = NonNullable<Awaited<ReturnType<Repositories['players']['findByIdForUpdate']>>>;

function vipBuyCap(raw: RawGraveTables, vipLevel: number): number {
  const index = Math.max(0, Math.min(raw.vipGraveBuyTimes.length - 1, Math.floor(vipLevel)));
  return raw.vipGraveBuyTimes[index] ?? 0;
}

function rollChests(raw: RawGraveTables, chestTimes: number, seed: number): number[] {
  const rng = createSeededRng(seed);
  const row = raw.graveChestChances[Math.min(chestTimes, raw.graveChestChances.length - 1)];
  const bronze = row?.bronze ?? 100;
  const silver = row?.silver ?? 0;
  const gold = row?.gold ?? 0;
  const total = Math.max(1, bronze + silver + gold);
  const chests: number[] = [];
  for (let i = 0; i < 5; i += 1) {
    const roll = rng.next() * total;
    if (roll < bronze) chests.push(1);
    else if (roll < bronze + silver) chests.push(2);
    else chests.push(3);
  }
  return chests;
}

function singleEventCost(raw: RawGraveTables, counter: number): number {
  for (const row of raw.graveEventChestCosts) {
    if (counter < row.times_higherbound) return row.gold ?? 0;
  }
  return 0;
}

function eventCap(raw: RawGraveTables): number {
  return raw.graveEventChestCosts.reduce((max, row) => Math.max(max, row.times_higherbound), 0);
}

function chestCostAt(raw: RawGraveTables, chestTimes: number): number | null {
  const row = raw.graveChestCosts[chestTimes];
  return row ? row.money : null;
}

function superChestCostAt(raw: RawGraveTables, superchestTimes: number): number {
  const row = raw.graveSuperChestCosts[Math.min(superchestTimes, raw.graveSuperChestCosts.length - 1)];
  return row ? row.gold : 0;
}

function buildCampaignView(
  row: P7GraveCampaignRow | null | undefined,
  config: DongtianGraveConfig,
): P7GraveCampaignView | null {
  if (!row) return null;
  const grave = config.graves.find((g) => g.id === row.graveId);
  const troopCount = grave?.troopCount ?? 6;
  return {
    graveId: row.graveId,
    name: grave?.name ?? row.graveId,
    finish: toCount(row.finish),
    soldier: toCount(row.soldier),
    showBoss: toCount(row.showBoss) === 1,
    reseted: toCount(row.reseted) === 1,
    troopCount,
    bossTroopId: grave?.bossTroopId ?? troopCount,
  };
}

async function findCampaignRow(exec: DbExecutor, playerId: string): Promise<P7GraveCampaignRow | null> {
  const t = getP7DongtianGraveTables();
  const rows = await exec.select().from(t.graveCampaign).where(eq(t.graveCampaign.playerId, playerId)).limit(1);
  return rows[0] ?? null;
}

async function findGraveClear(
  exec: DbExecutor,
  playerId: string,
  graveId: string,
): Promise<{ clears: number; firstClearedAt: number | null; pendingChests: number; chestsClaimed: number }> {
  const t = getP7DongtianGraveTables();
  const rows = await exec
    .select()
    .from(t.graveClears)
    .where(and(eq(t.graveClears.playerId, playerId), eq(t.graveClears.graveId, graveId)))
    .limit(1);
  const row = rows[0];
  return {
    clears: toCount(row?.clears),
    firstClearedAt: row?.firstClearedAt != null ? Number(row.firstClearedAt) : null,
    pendingChests: toCount(row?.pendingChests),
    chestsClaimed: toCount(row?.chestsClaimed),
  };
}

async function upsertGraveClear(
  exec: DbExecutor,
  playerId: string,
  graveId: string,
  values: { clears: number; firstClearedAt: number | null; pendingChests: number; chestsClaimed: number },
  now: number,
): Promise<void> {
  const t = getP7DongtianGraveTables();
  const existing = await exec
    .select({ id: t.graveClears.id })
    .from(t.graveClears)
    .where(and(eq(t.graveClears.playerId, playerId), eq(t.graveClears.graveId, graveId)))
    .limit(1);
  if (existing[0]) {
    await exec
      .update(t.graveClears)
      .set({ ...values, updatedAt: now })
      .where(eq(t.graveClears.id, existing[0].id));
  } else {
    await exec.insert(t.graveClears).values({ playerId, graveId, ...values, updatedAt: now });
  }
}

async function readDailyUsed(exec: DbExecutor, playerId: string, today: string): Promise<number> {
  const t = getP7DongtianGraveTables();
  const rows = await exec.select().from(t.graveProgress).where(eq(t.graveProgress.playerId, playerId)).limit(1);
  const row = rows[0];
  return row && row.dateKey === today ? toCount(row.dailyChallengesUsed) : 0;
}

async function writeDailyUsed(exec: DbExecutor, playerId: string, today: string, used: number, now: number): Promise<void> {
  const t = getP7DongtianGraveTables();
  const rows = await exec
    .select({ playerId: t.graveProgress.playerId })
    .from(t.graveProgress)
    .where(eq(t.graveProgress.playerId, playerId))
    .limit(1);
  if (rows[0]) {
    await exec
      .update(t.graveProgress)
      .set({ dateKey: today, dailyChallengesUsed: used, updatedAt: now })
      .where(eq(t.graveProgress.playerId, playerId));
  } else {
    await exec.insert(t.graveProgress).values({ playerId, dateKey: today, dailyChallengesUsed: used, updatedAt: now });
  }
}

function requireGrave(config: DongtianGraveConfig, graveId: string) {
  const grave = config.graves.find((g) => g.id === graveId);
  if (!grave) throw appError('NOT_FOUND', `未找到皇陵：${graveId}`);
  return grave;
}

async function requirePlayer(repos: Repositories, playerId: string): Promise<PlayerRow> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return player;
}

async function recordGraveGoldSpend(
  repos: Repositories,
  playerId: string,
  amount: number,
  productKind: string,
  productRefId: string,
  now: number,
): Promise<void> {
  if (amount <= 0) return;
  await repos.p97Consume.recordGold(playerId, {
    amount,
    productKind,
    productRefId,
    idempotencyKey: `p97-consume:${productKind}:${randomUUID()}`,
    now,
  });
}

/* -------------------------------------------------------------------------- */
/* 4. 视图类型                                                                  */
/* -------------------------------------------------------------------------- */

export interface P7GraveCampaignView {
  graveId: string;
  name: string;
  finish: number;
  soldier: number;
  showBoss: boolean;
  reseted: boolean;
  troopCount: number;
  bossTroopId: number;
}

export interface P7GraveStatusResult {
  date: string;
  buytimes: number;
  vipBuyCap: number;
  times: number;
  dailyUsed: number;
  dailyLimit: number;
  chests: number[];
  chestOpen: number;
  chestTimes: number;
  chestSize: number;
  nextChestCost: number | null;
  superchestTimes: number;
  nextSuperChestCost: number;
  eventChestTimes: number;
  nextEventChestCost: number;
  eventCap: number;
  eventAvailable: boolean;
  eventOrigIds: number[];
  pocket: P7GravePocketItem[];
  pocketMax: number;
  nextBuytimesCost: number | null;
  campaign: P7GraveCampaignView | null;
  playerState: PlayerStateResponse;
}

export interface P7GraveCampaignLoadResult extends P7GraveCampaignView {
  campaignId: number | null;
  chests: number[];
  times: number;
  buytimes: number;
  dailyUsed: number;
  dailyLimit: number;
  playerState: PlayerStateResponse;
}

export interface P7GraveBattleResult {
  graveId: string;
  name: string;
  idtroop: number;
  isBoss: boolean;
  won: boolean;
  battleReport: BattleReport;
  rewards: Reward[];
  firstClear: boolean;
  cleared: boolean;
  endgrave: boolean;
  campaign: P7GraveCampaignView | null;
  times: number;
  buytimes: number;
  dailyUsed: number;
  dailyLimit: number;
  playerState: PlayerStateResponse;
}

export interface P7GraveBuyTimesResult {
  buytimes: number;
  goldCost: number;
  times: number;
  dailyUsed: number;
  dailyLimit: number;
  gold: number;
  playerState: PlayerStateResponse;
}

export interface P7GraveAutoResult {
  graveId: string;
  name: string;
  times: number;
  runtimes: number;
  buytimes: number;
  gold: number;
  goldSpent: number;
  qo: number;
  soldCount: number;
  bonuses: Array<{ won: boolean; rewards: Reward[] }>;
  totalRewards: Reward[];
  dailyUsed: number;
  dailyLimit: number;
  playerState: PlayerStateResponse;
}

export interface P7GraveSurrenderResult {
  graveId: string;
  reseted: boolean;
  campaign: P7GraveCampaignView | null;
  playerState: PlayerStateResponse;
}

export interface P7GraveChestOpenResult {
  graveId: string;
  quality: 'bronze' | 'silver' | 'gold';
  cost: number;
  chestOpen: number;
  chestTimes: number;
  chests: number[];
  pocketItem: P7GravePocketItem | null;
  pocket: P7GravePocketItem[];
  pocketMax: number;
  playerState: PlayerStateResponse;
}

export interface P7GraveChestRefreshResult {
  chests: number[];
  chestOpen: number;
  chestTimes: number;
  buytimes: number;
  goldCost: number;
  gold: number;
  playerState: PlayerStateResponse;
}

export interface P7GraveSuperChestResult {
  graveId: string;
  tier: number;
  goldCost: number;
  gold: number;
  pocketItem: P7GravePocketItem;
  pocket: P7GravePocketItem[];
  superchestTimes: number;
  playerState: PlayerStateResponse;
}

export interface P7GraveEventChestResult {
  graveId: string;
  draws: number;
  times: number;
  goldCost: number;
  gold: number;
  bonus: Reward[];
  otherBonus: Reward[];
  milestoneReached: number[];
  playerState: PlayerStateResponse;
}

export interface P7GraveDisenchantResult {
  pocketId: number;
  bonus: Reward[];
  pocket: P7GravePocketItem[];
  playerState: PlayerStateResponse;
}

export interface P7GraveLootAllResult {
  rewards: Reward[];
  pocket: P7GravePocketItem[];
  playerState: PlayerStateResponse;
}

export interface P7DongtianSpeedupResult {
  dispatch: P7DispatchView;
  goldCost: number;
  gold: number;
  playerState: PlayerStateResponse;
}

/* -------------------------------------------------------------------------- */
/* 5. 0x343 Load：地宫全局状态                                                   */
/* -------------------------------------------------------------------------- */

export async function getGraveStatus(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<P7GraveStatusResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const raw = await loadRawGraveTables(tables);
  const today = utcDateString(now);
  const chestSize = raw.rules.graveChestsPerRound;
  const state = await readGraveInfo(exec, playerId, today, chestSize);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const player = playerState.player;
  const used = await readDailyUsed(exec, playerId, today);
  const baseLimit = config.rules.graveDailyLimit;
  const dailyLimit = baseLimit + state.buytimes;
  const campaignRow = await findCampaignRow(exec, playerId);
  return {
    date: today,
    buytimes: state.buytimes,
    vipBuyCap: vipBuyCap(raw, player.vipLevel),
    times: Math.max(0, dailyLimit - used),
    dailyUsed: used,
    dailyLimit,
    chests: state.chests,
    chestOpen: state.chestOpen,
    chestTimes: state.chestTimes,
    chestSize,
    nextChestCost: chestCostAt(raw, state.chestTimes),
    superchestTimes: state.superchestTimes,
    nextSuperChestCost: superChestCostAt(raw, state.superchestTimes),
    eventChestTimes: state.eventChestTimes,
    nextEventChestCost: singleEventCost(raw, state.eventChestTimes),
    eventCap: eventCap(raw),
    eventAvailable: raw.rules.graveEventOpen && raw.rules.graveEventOrigIds.length > 0,
    eventOrigIds: raw.rules.graveEventOrigIds,
    pocket: state.pocket,
    pocketMax: raw.rules.gravePocketMax,
    nextBuytimesCost: raw.graveBuyPrices[state.buytimes]?.gold ?? null,
    campaign: buildCampaignView(campaignRow, config),
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 6. 0x341 LoadCampaign                                                        */
/* -------------------------------------------------------------------------- */

async function assertGraveUnlocked(
  exec: DbExecutor,
  config: DongtianGraveConfig,
  playerId: string,
  playerLevel: number,
  graveId: string,
): Promise<DongtianGraveConfig['graves'][number]> {
  const index = config.graves.findIndex((g) => g.id === graveId);
  if (index < 0) throw appError('NOT_FOUND', `未找到皇陵：${graveId}`);
  const grave = config.graves[index] as DongtianGraveConfig['graves'][number];
  if (playerLevel < grave.minLevel) {
    throw appError(
      'PREREQUISITE_NOT_MET',
      `主公等级不足，进入「${grave.name}」需要 Lv.${grave.minLevel}（当前 Lv.${playerLevel}）`,
      {
        graveId,
        requiredLevel: grave.minLevel,
        currentLevel: playerLevel,
      },
    );
  }
  if (index > 0) {
    const prev = config.graves[index - 1] as DongtianGraveConfig['graves'][number];
    const prevClear = await findGraveClear(exec, playerId, prev.id);
    if (prevClear.firstClearedAt === null) {
      throw appError('STAGE_LOCKED', `请先通关「${prev.name}」后再进入「${grave.name}」`, {
        requiredGraveId: prev.id,
        graveId,
      });
    }
  }
  return grave;
}

export async function loadGraveCampaign(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  graveId: string,
  now: number,
  seed: number,
): Promise<P7GraveCampaignLoadResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const raw = await loadRawGraveTables(tables);
  const player = await requirePlayer(repos, playerId);
  const grave = await assertGraveUnlocked(exec, config, playerId, player.level, graveId);

  const today = utcDateString(now);
  const chestSize = raw.rules.graveChestsPerRound;
  const state = await readGraveInfo(exec, playerId, today, chestSize);
  const used = await readDailyUsed(exec, playerId, today);
  const dailyLimit = config.rules.graveDailyLimit + state.buytimes;
  if (used >= dailyLimit) {
    throw appError('CONFLICT', `今日皇陵探宝次数已用完（每日 ${config.rules.graveDailyLimit} 次 + 已购 ${state.buytimes} 次），可购买次数继续挑战`, {
      dailyUsed: used,
      dailyLimit,
      buytimes: state.buytimes,
    });
  }
  const dailyUsed = used + 1;
  await writeDailyUsed(exec, playerId, today, dailyUsed, now);

  // 进入新战役时重置胜利次数/放弃标记，并补齐 5 格宝箱。
  const troopCount = Math.max(1, grave.troopCount ?? 6);
  const bossTroopId = Math.max(1, Math.min(troopCount, grave.bossTroopId ?? troopCount));
  const t = getP7DongtianGraveTables();
  await exec
    .insert(t.graveCampaign)
    .values({
      playerId,
      graveId,
      finish: 0,
      soldier: grave.soldierBase ?? 0,
      showBoss: bossTroopId < troopCount || troopCount > 1 ? 1 : 0,
      reseted: 0,
      startedAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: t.graveCampaign.playerId,
      set: {
        graveId,
        finish: 0,
        soldier: grave.soldierBase ?? 0,
        showBoss: bossTroopId < troopCount || troopCount > 1 ? 1 : 0,
        reseted: 0,
        startedAt: now,
        updatedAt: now,
      },
    });
  if (state.chests.every((c) => c === 0) && state.chestOpen === 0) {
    state.chests = rollChests(raw, state.chestTimes, seed);
    await writeGraveInfo(exec, playerId, state, now);
  }
  const row = await findCampaignRow(exec, playerId);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const view = buildCampaignView(row, config);
  if (!view) throw appError('INTERNAL_ERROR', '创建地宫战役失败');
  return {
    ...view,
    campaignId: grave.campaignId ?? null,
    chests: state.chests,
    times: Math.max(0, dailyLimit - dailyUsed),
    buytimes: state.buytimes,
    dailyUsed,
    dailyLimit,
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 7. 0x342 Battle：挑战当前部队                                                 */
/* -------------------------------------------------------------------------- */

export async function battleGraveTroop(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  graveId: string,
  idtroop: number,
  now: number,
  seed: number,
): Promise<P7GraveBattleResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const raw = await loadRawGraveTables(tables);
  const grave = requireGrave(config, graveId);
  const player = await requirePlayer(repos, playerId);
  const campaignRow = await findCampaignRow(exec, playerId);
  if (!campaignRow || campaignRow.graveId !== graveId) {
    throw appError('CONFLICT', '当前没有进行中的该皇陵战役，请先进入地宫', { graveId });
  }
  if (toCount(campaignRow.reseted) === 1) {
    throw appError('CONFLICT', '已放弃本次地宫战役，请重新进入地宫', { graveId });
  }
  const troopCount = Math.max(1, grave.troopCount ?? 6);
  const bossTroopId = Math.max(1, Math.min(troopCount, grave.bossTroopId ?? troopCount));
  const finish = toCount(campaignRow.finish);
  const expectedTroop = finish + 1;
  if (expectedTroop > troopCount) {
    throw appError('CONFLICT', '本次地宫战役已结束，请重新进入地宫', { graveId });
  }
  if (idtroop !== expectedTroop) {
    throw appError('CONFLICT', `请按顺序挑战部队（当前应挑战第 ${expectedTroop} 支）`, {
      graveId,
      expectedTroop,
      idtroop,
    });
  }
  const isBoss = idtroop === bossTroopId;

  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const battleCtx = await loadPlayerBattleContext(repos, tables, playerId, techSpirit, {
    fairyId: player.fairyId ?? null,
  });
  if (battleCtx.units.length === 0) {
    throw appError('FORMATION_INVALID', '请先布阵再发起挑战');
  }
  const enemyUnits = buildEnemyUnits(grave.enemies, tables);
  const battleReport = simulateBattle({
    mode: 'PVE',
    seed,
    units: [...battleCtx.units, ...enemyUnits],
    ...(battleCtx.spiritBeast ? { spiritBeasts: { PLAYER: battleCtx.spiritBeast } } : {}),
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';
  const today = utcDateString(now);
  const maxPending = config.rules.graveChestMaxPending;
  const t = getP7DongtianGraveTables();
  const clear = await findGraveClear(exec, playerId, graveId);

  let rewards: Reward[] = [];
  let firstClear = false;
  let cleared = false;
  let endgrave = false;
  let nextCampaign: P7GraveCampaignView | null = null;

  if (won) {
    const dropRewards = rollDrops(grave.dropTable, seed);
    const isFinal = idtroop >= troopCount;
    if (isFinal) {
      firstClear = clear.firstClearedAt === null;
      cleared = true;
      endgrave = true;
      rewards = mergeRewards([
        ...dropRewards,
        ...(firstClear ? grave.firstClearRewards : []),
        ...grave.clearRewards,
      ]);
      await upsertGraveClear(
        exec,
        playerId,
        graveId,
        {
          clears: clear.clears + 1,
          firstClearedAt: clear.firstClearedAt ?? now,
          pendingChests: Math.min(maxPending, clear.pendingChests + 1),
          chestsClaimed: clear.chestsClaimed,
        },
        now,
      );
      await exec.delete(t.graveCampaign).where(eq(t.graveCampaign.playerId, playerId));
    } else {
      rewards = mergeRewards(dropRewards);
      await exec
        .update(t.graveCampaign)
        .set({ finish: idtroop, updatedAt: now })
        .where(eq(t.graveCampaign.playerId, playerId));
      const updatedRow = await findCampaignRow(exec, playerId);
      nextCampaign = buildCampaignView(updatedRow, config);
    }
  } else {
    const soldier = toCount(campaignRow.soldier);
    const lossPct = Math.max(0, Math.min(100, battleReport.summary.enemyHpPct));
    const loss = Math.max(1, Math.ceil((soldier * lossPct) / 100));
    const remain = Math.max(0, soldier - loss);
    if (remain <= 0) {
      endgrave = true;
      await exec.delete(t.graveCampaign).where(eq(t.graveCampaign.playerId, playerId));
    } else {
      await exec
        .update(t.graveCampaign)
        .set({ soldier: remain, updatedAt: now })
        .where(eq(t.graveCampaign.playerId, playerId));
      const updatedRow = await findCampaignRow(exec, playerId);
      nextCampaign = buildCampaignView(updatedRow, config);
    }
  }

  if (rewards.length > 0) {
    await applyRewards(repos, tables, playerId, rewards, now);
  }
  if (won && cleared) {
    await recordQuestEvent(repos, tables, playerId, { activityId: 17, uiButtonId: 50, conditionType: 36, now });
    // ref: 原版 activity_quest_templates id=15 tips='地宫打通第一关'；仅首座皇陵最终部队通关计数
    if (graveId === config.graves[0]?.id) {
      await recordActivityQuestEvent(repos, tables, playerId, { templateIds: [15], now });
    }
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const state = await readGraveInfo(exec, playerId, today, raw.rules.graveChestsPerRound);
  const used = await readDailyUsed(exec, playerId, today);
  const dailyLimit = config.rules.graveDailyLimit + state.buytimes;
  return {
    graveId,
    name: grave.name,
    idtroop,
    isBoss,
    won,
    battleReport,
    rewards,
    firstClear,
    cleared,
    endgrave,
    campaign: nextCampaign,
    times: Math.max(0, dailyLimit - used),
    buytimes: state.buytimes,
    dailyUsed: used,
    dailyLimit,
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 8. 0x344 BuyTimes                                                            */
/* -------------------------------------------------------------------------- */

export async function buyGraveTimes(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<P7GraveBuyTimesResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const raw = await loadRawGraveTables(tables);
  const player = await requirePlayer(repos, playerId);
  const today = utcDateString(now);
  const state = await readGraveInfo(exec, playerId, today, raw.rules.graveChestsPerRound);
  const cap = vipBuyCap(raw, player.vipLevel);
  if (state.buytimes >= cap) {
    throw appError('CONFLICT', `今日地宫购买次数已达上限（VIP 上限 ${cap} 次）`, {
      buytimes: state.buytimes,
      vipBuyCap: cap,
    });
  }
  const price = raw.graveBuyPrices[state.buytimes];
  if (!price) {
    throw appError('CONFLICT', '今日地宫购买次数已用尽（价格表已到末尾）', { buytimes: state.buytimes });
  }
  if (player.gold < price.gold) {
    throw appError('INSUFFICIENT_RESOURCES', `元宝不足（需要 ${price.gold}，当前 ${player.gold}）`, {
      resource: 'GOLD',
      required: price.gold,
      available: player.gold,
    });
  }
  await repos.players.update(playerId, { gold: player.gold - price.gold, updatedAt: now });
  await recordGraveGoldSpend(repos, playerId, price.gold, 'p7_grave_buy_times', today, now);
  state.buytimes += 1;
  await writeGraveInfo(exec, playerId, state, now);
  const used = await readDailyUsed(exec, playerId, today);
  const dailyLimit = config.rules.graveDailyLimit + state.buytimes;
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    buytimes: state.buytimes,
    goldCost: price.gold,
    times: Math.max(0, dailyLimit - used),
    dailyUsed: used,
    dailyLimit,
    gold: playerState.player.gold,
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 9. 0x345 Auto：自动连续出征                                                   */
/* -------------------------------------------------------------------------- */

export interface P7GraveAutoParams {
  autobuy: boolean;
  autosell: boolean;
  sellblue: boolean;
  times: number;
}

export async function autoGraveExpedition(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  graveId: string,
  params: P7GraveAutoParams,
  now: number,
  seed: number,
): Promise<P7GraveAutoResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const raw = await loadRawGraveTables(tables);
  const grave = requireGrave(config, graveId);
  // 事务内先独占玩家行锁，防止并发自动出征在读 state/used 时发生 TOCTOU 超限扣元宝。
  await requirePlayer(repos, playerId);
  const today = utcDateString(now);
  const maxRuns = Math.max(1, Math.min(raw.rules.maxRounds, Math.floor(params.times)));
  const baseLimit = config.rules.graveDailyLimit;
  const bonuses: Array<{ won: boolean; rewards: Reward[] }> = [];
  let goldSpent = 0;
  let runtimes = 0;
  let soldCount = 0;

  for (let i = 0; i < maxRuns; i += 1) {
    const state = await readGraveInfo(exec, playerId, today, raw.rules.graveChestsPerRound);
    const used = await readDailyUsed(exec, playerId, today);
    if (used >= baseLimit + state.buytimes) {
      if (!params.autobuy) break;
      const player = await repos.players.findByIdForUpdate(playerId);
      if (!player) throw appError('NOT_FOUND', '玩家不存在');
      const cap = vipBuyCap(raw, player.vipLevel);
      if (state.buytimes >= cap) break;
      const price = raw.graveBuyPrices[state.buytimes];
      if (!price || player.gold < price.gold) break;
      await repos.players.update(playerId, { gold: player.gold - price.gold, updatedAt: now });
      await recordGraveGoldSpend(repos, playerId, price.gold, 'p7_grave_auto_buy_times', graveId, now);
      goldSpent += price.gold;
      state.buytimes += 1;
      await writeGraveInfo(exec, playerId, state, now);
    }
    const result: P7ExploreResult = await challengeGrave(exec, repos, tables, playerId, graveId, now, seed + i, {
      autoSellBlue: params.autosell && params.sellblue,
    });
    runtimes += 1;
    soldCount += result.soldCount ?? 0;
    bonuses.push({ won: result.won === true, rewards: result.rewards });
    if (result.won !== true) break;
  }

  // ref: quests.id=5016 condition_type=66 condition_param0=1 desc_detail=进行1次自动探索
  if (runtimes > 0) {
    await recordQuestEvent(repos, tables, playerId, {
      conditionType: 66,
      questIds: [5016],
      delta: runtimes,
      now,
    });
  }

  const finalState = await readGraveInfo(exec, playerId, today, raw.rules.graveChestsPerRound);
  const used = await readDailyUsed(exec, playerId, today);
  const dailyLimit = baseLimit + finalState.buytimes;
  const totalRewards = mergeRewards(bonuses.flatMap((b) => b.rewards));
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    graveId,
    name: grave.name,
    times: Math.max(0, dailyLimit - used),
    runtimes,
    buytimes: finalState.buytimes,
    gold: playerState.player.gold,
    goldSpent,
    // qo 阈值回显与原版选项一致：0=不拆，1=绿及以下，3=绿蓝（含蓝）。
    // 当前道具品质枚举最低为 BLUE：autosell 单独开启无更低品质可卖，autosell+sellblue
    // 时把蓝品道具按坊市出售比例折算为铜钱（soldCount 为折算的蓝品件数）。
    qo: params.sellblue ? 3 : params.autosell ? 1 : 0,
    soldCount,
    bonuses,
    totalRewards,
    dailyUsed: used,
    dailyLimit,
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 10. 0x34D Surrender                                                          */
/* -------------------------------------------------------------------------- */

export async function surrenderGrave(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  graveId: string,
  now: number,
): Promise<P7GraveSurrenderResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  requireGrave(config, graveId);
  await requirePlayer(repos, playerId);
  const row = await findCampaignRow(exec, playerId);
  if (!row || row.graveId !== graveId) {
    throw appError('NOT_FOUND', `当前没有进行中的皇陵战役：${graveId}`);
  }
  const t = getP7DongtianGraveTables();
  await exec
    .update(t.graveCampaign)
    .set({ reseted: 1, updatedAt: now })
    .where(eq(t.graveCampaign.playerId, playerId));
  const updated = await findCampaignRow(exec, playerId);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return { graveId, reseted: true, campaign: buildCampaignView(updated, config), playerState };
}

/* -------------------------------------------------------------------------- */
/* 11. 0x34E OpenChest                                                          */
/* -------------------------------------------------------------------------- */

export async function openGraveChest(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  graveId: string,
  now: number,
  seed: number,
): Promise<P7GraveChestOpenResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const raw = await loadRawGraveTables(tables);
  const player = await requirePlayer(repos, playerId);
  const grave = await assertGraveUnlocked(exec, config, playerId, player.level, graveId);
  const today = utcDateString(now);
  const chestSize = raw.rules.graveChestsPerRound;
  const state = await readGraveInfo(exec, playerId, today, chestSize);
  if (state.chests.every((c) => c === 0) && state.chestOpen === 0) {
    state.chests = rollChests(raw, state.chestTimes, seed);
  }
  if (state.chestOpen >= chestSize) {
    throw appError('CONFLICT', '本轮宝箱已全部开启，请等待刷新或刷新宝箱', { chestOpen: state.chestOpen, chestSize });
  }
  if (state.pocket.length >= raw.rules.gravePocketMax) {
    throw appError('CONFLICT', `地宫口袋已满（${raw.rules.gravePocketMax} 件），请先拾取或分解`, {
      pocketCount: state.pocket.length,
      pocketMax: raw.rules.gravePocketMax,
    });
  }
  const cost = chestCostAt(raw, state.chestTimes);
  if (cost === null) {
    throw appError('CONFLICT', '今日宝箱开启轮次已用尽，可使用刷新宝箱继续', { chestTimes: state.chestTimes });
  }
  if (player.copper < cost) {
    throw appError('INSUFFICIENT_RESOURCES', `铜钱不足（开启宝箱需要 ${cost}，当前 ${player.copper}）`, {
      resource: 'COPPER',
      required: cost,
      available: player.copper,
    });
  }
  await repos.players.update(playerId, { copper: player.copper - cost, updatedAt: now });

  const qualityCode = state.chests[state.chestOpen] ?? 1;
  const quality: P7GraveChestOpenResult['quality'] =
    qualityCode === 3 ? 'gold' : qualityCode === 2 ? 'silver' : 'bronze';
  const multiplier = quality === 'gold' ? 3 : quality === 'silver' ? 2 : 1;
  const rng = createSeededRng(seed);
  const rewardList: Reward[] = scaleRewards(grave.chestRewards, multiplier);
  if (quality === 'gold') {
    const isGem = rng.next() < 0.5;
    rewardList.push({
      type: 'CURRENCY',
      currencyId: isGem ? 'instance:gem' : 'instance:amulet',
      currencyLabel: isGem ? '宝石实例' : '护符实例',
      amount: 1,
    });
  }
  const label = quality === 'gold' ? '黄金宝箱' : quality === 'silver' ? '白银宝箱' : '青铜宝箱';
  const pocketItem = pushPocketItem(state, label, mergeRewards(rewardList));
  state.chestOpen += 1;
  if (state.chestOpen >= chestSize) {
    state.chestTimes += 1;
    state.chestOpen = 0;
    state.chests = rollChests(raw, state.chestTimes, seed + 1);
  }
  await writeGraveInfo(exec, playerId, state, now);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    graveId,
    quality,
    cost,
    chestOpen: state.chestOpen,
    chestTimes: state.chestTimes,
    chests: state.chests,
    pocketItem,
    pocket: state.pocket,
    pocketMax: raw.rules.gravePocketMax,
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 12. 0x34F RefreshChest                                                       */
/* -------------------------------------------------------------------------- */

export async function refreshGraveChests(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
  seed: number,
): Promise<P7GraveChestRefreshResult> {
  const raw = await loadRawGraveTables(tables);
  const player = await requirePlayer(repos, playerId);
  const today = utcDateString(now);
  const state = await readGraveInfo(exec, playerId, today, raw.rules.graveChestsPerRound);
  if (state.chestTimes < 3 || state.chestOpen !== 0) {
    throw appError('CONFLICT', '需累计完整开启 3 轮宝箱后才能刷新宝箱', {
      chestTimes: state.chestTimes,
      chestOpen: state.chestOpen,
    });
  }
  const cap = vipBuyCap(raw, player.vipLevel);
  if (state.buytimes >= cap) {
    throw appError('CONFLICT', `今日地宫购买次数已达上限（VIP 上限 ${cap} 次）`, {
      buytimes: state.buytimes,
      vipBuyCap: cap,
    });
  }
  const price = raw.graveBuyPrices[state.buytimes];
  if (!price) {
    throw appError('CONFLICT', '今日刷新价格表已到末尾', { buytimes: state.buytimes });
  }
  if (player.gold < price.gold) {
    throw appError('INSUFFICIENT_RESOURCES', `元宝不足（刷新宝箱需要 ${price.gold}，当前 ${player.gold}）`, {
      resource: 'GOLD',
      required: price.gold,
      available: player.gold,
    });
  }
  await repos.players.update(playerId, { gold: player.gold - price.gold, updatedAt: now });
  await recordGraveGoldSpend(repos, playerId, price.gold, 'p7_grave_refresh_chests', today, now);
  state.buytimes += 1;
  state.chestOpen = 0;
  state.chestTimes = 0;
  state.chests = rollChests(raw, state.chestTimes, seed);
  await writeGraveInfo(exec, playerId, state, now);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    chests: state.chests,
    chestOpen: state.chestOpen,
    chestTimes: state.chestTimes,
    buytimes: state.buytimes,
    goldCost: price.gold,
    gold: playerState.player.gold,
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 13. 0x35B SuperChest                                                         */
/* -------------------------------------------------------------------------- */

export async function openGraveSuperChest(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  graveId: string,
  now: number,
  seed: number,
): Promise<P7GraveSuperChestResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const raw = await loadRawGraveTables(tables);
  const player = await requirePlayer(repos, playerId);
  const grave = await assertGraveUnlocked(exec, config, playerId, player.level, graveId);
  const today = utcDateString(now);
  const state = await readGraveInfo(exec, playerId, today, raw.rules.graveChestsPerRound);
  if (state.pocket.length >= raw.rules.gravePocketMax) {
    throw appError('CONFLICT', `地宫口袋已满（${raw.rules.gravePocketMax} 件），请先拾取或分解`, {
      pocketCount: state.pocket.length,
      pocketMax: raw.rules.gravePocketMax,
    });
  }
  const tier = Math.min(state.superchestTimes + 1, raw.graveSuperChestCosts.length);
  const cost = superChestCostAt(raw, state.superchestTimes);
  if (player.gold < cost) {
    throw appError('INSUFFICIENT_RESOURCES', `元宝不足（开启超级宝箱需要 ${cost}，当前 ${player.gold}）`, {
      resource: 'GOLD',
      required: cost,
      available: player.gold,
    });
  }
  await repos.players.update(playerId, { gold: player.gold - cost, updatedAt: now });
  await recordGraveGoldSpend(repos, playerId, cost, 'p7_grave_super_chest', graveId, now);
  const rng = createSeededRng(seed);
  const isGem = rng.next() < 0.5;
  const rewardList = scaleRewards(grave.chestRewards, 2);
  rewardList.push({
    type: 'CURRENCY',
    currencyId: isGem ? 'instance:gem' : 'instance:amulet',
    currencyLabel: isGem ? '宝石实例' : '护符实例',
    amount: 1,
  });
  const pocketItem = pushPocketItem(state, `超级宝箱 #${tier}`, mergeRewards(rewardList));
  state.superchestTimes += 1;
  await writeGraveInfo(exec, playerId, state, now);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    graveId,
    tier,
    goldCost: cost,
    gold: playerState.player.gold,
    pocketItem,
    pocket: state.pocket,
    superchestTimes: state.superchestTimes,
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 14. 0x3DC EventChest                                                         */
/* -------------------------------------------------------------------------- */

export async function openGraveEventChest(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  graveId: string,
  draws: 1 | 10,
  now: number,
): Promise<P7GraveEventChestResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const raw = await loadRawGraveTables(tables);
  const player = await requirePlayer(repos, playerId);
  const grave = await assertGraveUnlocked(exec, config, playerId, player.level, graveId);
  if (!raw.rules.graveEventOpen || !raw.rules.graveEventOrigIds.includes(grave.origId)) {
    throw appError('CONFLICT', `「${grave.name}」未开放地宫活动宝箱`, { graveId });
  }
  const today = utcDateString(now);
  const state = await readGraveInfo(exec, playerId, today, raw.rules.graveChestsPerRound);
  const cap = eventCap(raw);
  const counter = state.eventChestTimes;
  if (counter >= cap) {
    throw appError('CONFLICT', `活动宝箱累计次数已达上限（${cap} 次）`, { times: counter, cap });
  }
  if (draws === 10 && counter + 10 > cap) {
    throw appError('CONFLICT', `活动宝箱剩余次数不足十连（剩余 ${Math.max(0, cap - counter)} 次）`, {
      times: counter,
      cap,
    });
  }
  let cost = 0;
  for (let i = 0; i < draws; i += 1) {
    cost += singleEventCost(raw, counter + i);
  }
  if (player.gold < cost) {
    throw appError('INSUFFICIENT_RESOURCES', `元宝不足（活动宝箱需要 ${cost}，当前 ${player.gold}）`, {
      resource: 'GOLD',
      required: cost,
      available: player.gold,
    });
  }
  if (cost > 0) {
    await repos.players.update(playerId, { gold: player.gold - cost, updatedAt: now });
    await recordGraveGoldSpend(repos, playerId, cost, 'p7_grave_event_chest', graveId, now);
  }
  const newTimes = counter + draws;
  const otherBonus: Reward[] = [];
  const milestoneReached: number[] = [];
  for (const row of raw.graveEventBonuses) {
    if (row.times > counter && row.times <= newTimes) {
      milestoneReached.push(row.times);
      otherBonus.push(treasureToReward(raw, row.treasure_type, row.param0, row.param1));
    }
  }
  const mergedBonus = mergeRewards(otherBonus);
  state.eventChestTimes = newTimes;
  state.eventMilestoneIdx = raw.graveEventBonuses.filter((row) => row.times <= newTimes).length;
  await writeGraveInfo(exec, playerId, state, now);
  if (mergedBonus.length > 0) {
    await applyRewards(repos, tables, playerId, mergedBonus, now);
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    graveId,
    draws,
    times: newTimes,
    goldCost: cost,
    gold: playerState.player.gold,
    bonus: [],
    otherBonus: mergedBonus,
    milestoneReached: [...new Set(milestoneReached)].sort((a, b) => a - b),
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 15. 0x350 Disenchant / 0x351 LootAll                                         */
/* -------------------------------------------------------------------------- */

export async function disenchantGravePocketItem(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  pocketId: number,
  now: number,
): Promise<P7GraveDisenchantResult> {
  const raw = await loadRawGraveTables(tables);
  await requirePlayer(repos, playerId);
  const today = utcDateString(now);
  const state = await readGraveInfo(exec, playerId, today, raw.rules.graveChestsPerRound);
  const index = state.pocket.findIndex((item) => item.id === pocketId);
  if (index < 0) {
    throw appError('NOT_FOUND', `地宫口袋物品不存在：${pocketId}`);
  }
  const item = state.pocket[index] as P7GravePocketItem;
  const bonus: Reward[] = [];
  const disenchantTable = raw.rules.disenchantRewards ?? {};
  for (const reward of item.rewards) {
    if (reward.type !== 'CURRENCY') continue;
    const key = reward.currencyId === 'instance:gem' ? '42' : reward.currencyId === 'instance:amulet' ? '43' : null;
    if (!key) continue;
    const def = disenchantTable[key];
    if (!def) continue;
    for (let i = 0; i < reward.amount; i += 1) {
      bonus.push({ type: 'ITEM', itemId: def.itemId, amount: def.amount });
    }
  }
  const mergedBonus = mergeRewards(bonus);
  if (mergedBonus.length === 0) {
    throw appError('VALIDATION_ERROR', '该物品不可分解（仅宝石/护符可分解）', { pocketId });
  }
  state.pocket.splice(index, 1);
  await writeGraveInfo(exec, playerId, state, now);
  await applyRewards(repos, tables, playerId, mergedBonus, now);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return { pocketId, bonus: mergedBonus, pocket: state.pocket, playerState };
}

export async function lootAllGravePocket(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<P7GraveLootAllResult> {
  const raw = await loadRawGraveTables(tables);
  await requirePlayer(repos, playerId);
  const today = utcDateString(now);
  const state = await readGraveInfo(exec, playerId, today, raw.rules.graveChestsPerRound);
  if (state.pocket.length === 0) {
    throw appError('CONFLICT', '地宫口袋为空，没有可拾取的物品');
  }
  const rewards = mergeRewards(state.pocket.flatMap((item) => item.rewards));
  state.pocket = [];
  await writeGraveInfo(exec, playerId, state, now);
  await applyRewards(repos, tables, playerId, rewards, now);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return { rewards, pocket: [], playerState };
}

/* -------------------------------------------------------------------------- */
/* 16. 洞天派遣元宝加速                                                          */
/* -------------------------------------------------------------------------- */

/**
 * 元宝加速（p7 适配规则，原版仅有 `_character.next_dongtian_time` 字段无客户端协议）：
 * 立即完成进行中的派遣，花费元宝 = ceil(剩余秒数 / 60)，至少 1 元宝。
 */
export async function speedupDongtianDispatch(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  dispatchId: number,
  now: number,
): Promise<P7DongtianSpeedupResult> {
  const config = await loadP7DongtianGraveConfig(tables);
  const player = await requirePlayer(repos, playerId);
  const t = getP7DongtianGraveTables();
  const rows = await exec
    .select()
    .from(t.dongtianDispatches)
    .where(eq(t.dongtianDispatches.id, dispatchId))
    .limit(1);
  const row = rows[0];
  if (!row || row.playerId !== playerId) {
    throw appError('NOT_FOUND', `派遣记录不存在：${dispatchId}`);
  }
  if (row.status !== 'ACTIVE') {
    throw appError('CONFLICT', '该派遣已结算，无法加速', { dispatchId, status: row.status });
  }
  const finishAt = Number(row.finishAt);
  if (now >= finishAt) {
    throw appError('CONFLICT', '派遣已完成，可直接领取，无需加速', { dispatchId, finishAt });
  }
  const remainingSec = Math.ceil((finishAt - now) / 1000);
  const goldCost = Math.max(1, Math.ceil(remainingSec / 60));
  if (player.gold < goldCost) {
    throw appError('INSUFFICIENT_RESOURCES', `元宝不足（加速需要 ${goldCost}，当前 ${player.gold}）`, {
      resource: 'GOLD',
      required: goldCost,
      available: player.gold,
    });
  }
  await repos.players.update(playerId, { gold: player.gold - goldCost, updatedAt: now });
  await recordGraveGoldSpend(repos, playerId, goldCost, 'p7_dongtian_speedup', String(dispatchId), now);
  await exec
    .update(t.dongtianDispatches)
    .set({ finishAt: now, updatedAt: now })
    .where(eq(t.dongtianDispatches.id, dispatchId));
  const researchRows = await exec
    .select()
    .from(t.dongtianResearch)
    .where(eq(t.dongtianResearch.playerId, playerId))
    .limit(1);
  const levels = parseNumberMap(researchRows[0]?.levelsJson);
  const eventRows = await exec
    .select()
    .from(t.dispatchEvents)
    .where(eq(t.dispatchEvents.dispatchId, dispatchId))
    .limit(1);
  const event: P7DispatchEventView | null = eventRows[0] ? parseEventRow(eventRows[0]) : null;
  const updatedRows = await exec
    .select()
    .from(t.dongtianDispatches)
    .where(eq(t.dongtianDispatches.id, dispatchId))
    .limit(1);
  const updated = updatedRows[0] ?? { ...row, finishAt: now };
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    dispatch: toDispatchView(updated, config, levels, now, event),
    goldCost,
    gold: playerState.player.gold,
    playerState,
  };
}
