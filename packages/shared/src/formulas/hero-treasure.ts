import type { HeroTreasureItemState } from '../schemas/hero-treasure.schema.js';

export const HERO_TREASURE_EXPECTED_COUNT = 100;
export const HERO_TREASURE_TREASURE_TYPE = 54;
// ref: Assembly-CSharp-firstpass/Database/Character.cs:3682-3685 gem_slot_max() = 16 + gem_slot * 4；
// js-next 未移植角色级 gem_slot 扩容（AmuletUI.sc_gem_slot_open），故 gem_slot 恒为 0，槽位上限取基数 16。
export const HERO_TREASURE_GEM_SLOT_BASE_MAX = 16;
export const HERO_TREASURE_HERO_TOKEN = 'hero_token';
export const HERO_TREASURE_MSG_NO_TOKEN = '所需英雄帖不足，是否前往获取';
export const HERO_TREASURE_MSG_SLOT_FULL = '宝石背包已满！无法进行兑换';

const MS_PER_DAY = 86_400_000;

export interface HeroTreasureShopRow {
  id: number;
  treasureType: number;
  param0: number;
  param1: number;
  openTime: number;
  cost: number;
  quality: number;
  twomonthTime?: number;
}

export interface HeroTreasureItemView {
  id: number;
  quality: number;
  gemType: number;
  gemTemplate: number;
  cost: number;
  openTime: number;
  twomonthTime?: number;
  param0: number;
  param1: number;
  treasureType: number;
  unlocked: boolean;
  purchased: boolean;
  affordable: boolean;
  slotAvailable: boolean;
  rewardLabel: string;
  state: HeroTreasureItemState;
}

export type HeroTreasureAvailabilityReason = 'OK' | 'CRAFT_LOCKED' | 'SERVER_DAYS_LOCKED' | 'PURCHASED';

export interface HeroTreasureAvailability {
  unlocked: boolean;
  reason: HeroTreasureAvailabilityReason;
  state: 'PURCHASED' | 'LOCKED_CRAFT' | 'LOCKED_SERVER_DAYS' | 'BUYABLE';
}

export interface HeroTreasureAvailabilityOptions {
  craftMatch: number;
  serverOpenDays: number;
  serverOpenTimeSec: number | null;
  purchasedIds: ReadonlySet<number> | readonly number[];
}

function toNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * 将 seed 的 hero_shops 行统一为 camelCase 视图。
 * param0/param1 已由 scripts/extract/build-wp13-guild.py 在数据层 ZigZag 解码，
 * 与 js-origin device/hero_shops.json 真值一致，运行时禁止再解码。
 */
export function decodeHeroTreasureShopRow(raw: Record<string, unknown>): HeroTreasureShopRow {
  const row: HeroTreasureShopRow = {
    id: toNumber(raw.id),
    treasureType: toNumber(raw.treasure_type),
    param0: toNumber(raw.param0),
    param1: toNumber(raw.param1),
    openTime: toNumber(raw.open_time),
    cost: toNumber(raw.cost),
    quality: toNumber(raw.quality),
  };
  if (raw.twomonth_time !== undefined && raw.twomonth_time !== null) {
    const tw = toNumber(raw.twomonth_time);
    if (tw > 0) row.twomonthTime = tw;
  }
  return row;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * 对齐原版 ChestRoomUI.Getdays(seconds)（Assembly-CSharp-firstpass/ChestRoomUI.cs:145-155）：
 * 取下个月天数 + 下下个月天数；month+2 超过 12 时同样只取次年 1 月（原版 if 链的固有行为，11/12 月均为 62）。
 */
export function heroTreasureGetDays(serverOpenTimeSec: number): number {
  const seconds = Math.max(0, Math.floor(Number.isFinite(serverOpenTimeSec) ? serverOpenTimeSec : 0));
  const date = new Date(seconds * 1000);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  let y1 = year;
  let m1 = month + 1;
  if (m1 > 12) { m1 -= 12; y1 += 1; }
  const first = daysInMonth(y1, m1);
  let y2 = year;
  let m2 = month + 2;
  if (m2 > 12) { y2 += 1; m2 = 1; }
  const second = daysInMonth(y2, m2);
  return first + second;
}

/** 对齐原版 Global.CalcServerOpenDays()：开服至今的天数。 */
export function heroTreasureServerOpenDays(nowMs: number, serverOpenTimeSec: number): number {
  const openMs = Math.max(0, serverOpenTimeSec) * 1000;
  return Math.max(0, Math.floor((nowMs - openMs) / MS_PER_DAY));
}

const MS_PER_WEEK = 7 * MS_PER_DAY;

/**
 * 开服后已推进的跨服争霸届数：wp13 每个赛季以 ISO 周为键（teamfightSeasonKey，7 天一届），
 * 原版 craft_match 由服务端 SCPlayerInfo 下发（LoginUI.cs:1148），客户端不自增。
 * ref: 任务单 M0-06 / ChestRoomUI.cs:175 / Character.cs:73
 */
export function heroTreasureCraftMatchForOpen(nowMs: number, serverOpenTimeSec: number): number {
  if (!Number.isFinite(nowMs) || !Number.isFinite(serverOpenTimeSec) || serverOpenTimeSec <= 0) return 0;
  const openMs = serverOpenTimeSec * 1000;
  return Math.max(0, Math.floor((nowMs - openMs) / MS_PER_WEEK));
}

function hasPurchased(purchasedIds: ReadonlySet<number> | readonly number[], id: number): boolean {
  if (typeof (purchasedIds as ReadonlySet<number>).has === 'function') {
    return (purchasedIds as ReadonlySet<number>).has(id);
  }
  return (purchasedIds as readonly number[]).includes(id);
}

/** 对齐 ChestRoomUI.cs:175 的解锁条件：craft_match >= open_time && 开服天数 >= Getdays && 未兑换过。 */
export function resolveHeroTreasureAvailability(
  row: HeroTreasureShopRow,
  options: HeroTreasureAvailabilityOptions,
): HeroTreasureAvailability {
  if (hasPurchased(options.purchasedIds, row.id)) {
    return { unlocked: false, reason: 'PURCHASED', state: 'PURCHASED' };
  }
  if (Math.floor(options.craftMatch) < row.openTime) {
    return { unlocked: false, reason: 'CRAFT_LOCKED', state: 'LOCKED_CRAFT' };
  }
  if (options.serverOpenTimeSec !== null && options.serverOpenDays < heroTreasureGetDays(options.serverOpenTimeSec)) {
    return { unlocked: false, reason: 'SERVER_DAYS_LOCKED', state: 'LOCKED_SERVER_DAYS' };
  }
  return { unlocked: true, reason: 'OK', state: 'BUYABLE' };
}

export interface HeroTreasureBuyInput {
  heroToken: number;
  gemSlotUsed: number;
  gemSlotMax: number;
  purchased: boolean;
}

export type HeroTreasureBuyDecision =
  | { ok: true; cost: number }
  | { ok: false; errorCode: 'CONFLICT' | 'INSUFFICIENT_RESOURCES'; messageId: number; message: string };

/** 对齐 ChestRoomUI.cs:299-313：已购/英雄帖不足（texts#21067）/宝石槽位已满（texts#21068）。 */
export function resolveHeroTreasureBuy(row: HeroTreasureShopRow, input: HeroTreasureBuyInput): HeroTreasureBuyDecision {
  if (input.purchased) {
    return { ok: false, errorCode: 'CONFLICT', messageId: 0, message: '该秘宝已兑换' };
  }
  const cost = Math.max(0, Math.floor(row.cost));
  if (input.heroToken < cost) {
    return { ok: false, errorCode: 'INSUFFICIENT_RESOURCES', messageId: 21067, message: HERO_TREASURE_MSG_NO_TOKEN };
  }
  if (input.gemSlotUsed >= input.gemSlotMax) {
    return { ok: false, errorCode: 'CONFLICT', messageId: 21068, message: HERO_TREASURE_MSG_SLOT_FULL };
  }
  return { ok: true, cost };
}

export interface HeroTreasureGemNameMeta {
  readonly typeNames: ReadonlyMap<number, string>;
  readonly socketNames: ReadonlyMap<number, string>;
  readonly templateNames: ReadonlyMap<number, string>;
}

/**
 * 特殊宝石展示名：ref Gem.cs:26 `gem.name = gem_type.name + gem_socket.name + '宝石'`。
 * param0 低字节为 gem_type、高字节为 socket_type；缺失时回退 gem_templates[param1] 对应属性名。
 */
export function resolveHeroTreasureGemLabel(
  row: { param0: number; param1: number },
  names: HeroTreasureGemNameMeta,
): string {
  const typeName = names.typeNames.get(row.param0 & 0xff);
  const socketName = names.socketNames.get((row.param0 >>> 8) & 0xff);
  if (typeName && socketName) return `${typeName}${socketName}宝石`;
  return names.templateNames.get(row.param1) ?? `宝石 ${row.param1}`;
}
