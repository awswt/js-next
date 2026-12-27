/**
 * WP14B pure rules. All time gates use the authoritative server timestamp supplied by callers;
 * none of these helpers read a browser clock or mutable global state.
 */
import type { Reward } from '../schemas/tables.schema.js';
import type {
  Wp14bCalendarEvent,
  Wp14bConfig,
  Wp14bEventWindow,
  Wp14bFriendLotteryChestAmountRow,
  Wp14bFriendLotteryItemRow,
  Wp14bFriendLotteryLevelRow,
  Wp14bOnlineLotteryRankRow,
  Wp14bOnlineLotteryTemplateRow,
  Wp14bRawReward,
  Wp14bRegisterAwardRow,
  Wp14bRegisterAwardTemplateRow,
  Wp14bTables,
} from '../schemas/wp14b-social-events.schema.js';
import {
  WP14B_FLOWER_COUNTS,
  type Wp14bChatChannel,
  type Wp14bFlowerCount,
  type Wp14bRegisterTrack,
} from '../schemas/wp14b-social-events.schema.js';
import { resolveOriginalTreasureReward } from './wp12-content.js';

type FriendLotteryLevelRow = Wp14bFriendLotteryLevelRow;
type FriendLotteryItemRow = Wp14bFriendLotteryItemRow;
type FriendLotteryChestRow = Wp14bFriendLotteryChestAmountRow;
type OnlineLotteryRankRow = Wp14bOnlineLotteryRankRow;
type OnlineLotteryTemplateRow = Wp14bOnlineLotteryTemplateRow;

export const WP14B_MS_PER_DAY = 86_400_000;
export const FRIENDSHIP_CAP = 50;
export const FRIEND_LOTTERY_DRAW_COST = 10;
export const FRIEND_LOTTERY_EXP_PER_DRAW = 25;
export const FRIEND_LOTTERY_MAX_DAILY_DRAWS = 10;
export const FRIEND_CHEST_UPGRADE_MIN_EXP = 100;
export const SOCIAL_VISIT_FRIEND_EXP = 10;
export const SOCIAL_ASSIST_FRIEND_EXP = 15;
export const SOCIAL_ASSIST_DAILY_TOTAL_CAP = 12;
export const SOCIAL_STAMINA_GIFT_AMOUNT = 10;
export const MAX_ONLINE_STEP_SEC = 12 * 60 * 60;
export const RETURN_MIN_OFFLINE_DAYS = 7;
export const MAX_SOCIAL_FLOWERS_PER_DAY = 99;

export interface FlowerRule {
  readonly count: Wp14bFlowerCount;
  readonly reputation: number;
  readonly friendship: number;
}

/** 1 / 9 / 99 roses map to fixed target reputation and sender friendship. */
export const FLOWER_RULES: Readonly<Record<Wp14bFlowerCount, FlowerRule>> = Object.freeze({
  1: Object.freeze({ count: 1, reputation: 1, friendship: 1 }),
  9: Object.freeze({ count: 9, reputation: 10, friendship: 10 }),
  99: Object.freeze({ count: 99, reputation: 120, friendship: 120 }),
});

export function resolveFlowerGift(count: number): FlowerRule | null {
  if (!(WP14B_FLOWER_COUNTS as readonly number[]).includes(count)) return null;
  return FLOWER_RULES[count as Wp14bFlowerCount];
}

export function formatFlowerBroadcast(senderName: string, targetName: string, count: number): string {
  const rule = resolveFlowerGift(count);
  if (!rule) return '';
  return `${senderName} 向 ${targetName} 献上 ${count} 朵玫瑰，声望远播（+${rule.reputation}）`;
}

/* -------------------------------------------------------------------------- */
/* Reward mapping                                                              */
/* -------------------------------------------------------------------------- */

/** 18（声望）与 67（友情经验）走专用入账通道，不在通用 Reward 里重复发放。 */
export const WP14B_DEDICATED_TREASURE_TYPES: readonly number[] = Object.freeze([18, 67]);

const TREASURE_LABELS: Readonly<Record<number, string>> = Object.freeze({
  0: '将领',
  4: '钱币',
  5: '灵气',
  7: '金币',
  8: '经验值',
  9: '灵兽仙果',
  10: '强化石',
  11: '体力',
  18: '声望',
  20: '兵种',
  30: '铭石',
  36: '法宝',
  38: '蓝魂',
  39: '紫魂',
  40: '橙魂',
  46: '宝石精华',
  51: '技能点',
  54: '特殊宝石',
  55: '灵兽技能碎片',
  60: '符石',
  63: '高阶铭石',
  66: '友情点',
  67: '友情经验',
  122: '活动代币',
  126: '活动积分',
  128: '灵兽培养材料',
  134: '高阶灵兽材料',
  138: '高级材料',
  144: '圣诞雪晶',
  146: '每日登录信物',
});

const STRING_TREASURE_ALIAS: Readonly<Record<string, number>> = Object.freeze({
  金币: 7,
  铜钱: 4,
  灵气: 5,
  体力: 11,
  强化石: 10,
  声望: 18,
  友情点: 66,
  gold: 7,
  money: 4,
  material: 10,
});

export function normalizeTreasureType(kind: number | string): number {
  if (typeof kind === 'number') return Number.isFinite(kind) ? Math.max(0, Math.trunc(kind)) : 0;
  const trimmed = kind.trim();
  const parsed = Number(trimmed);
  if (Number.isFinite(parsed) && trimmed.length > 0) return Math.max(0, Math.trunc(parsed));
  return STRING_TREASURE_ALIAS[trimmed] ?? STRING_TREASURE_ALIAS[trimmed.toLowerCase()] ?? 0;
}

export function treasureLabel(treasureType: number): string {
  return TREASURE_LABELS[treasureType] ?? `材料 #${treasureType}`;
}

export function makeRawReward(
  treasureType: number | string,
  amount: number,
  param0?: number,
): Wp14bRawReward {
  const normalizedType = normalizeTreasureType(treasureType);
  const safeAmount = Number.isFinite(amount) ? Math.max(0, Math.trunc(amount)) : 0;
  return {
    treasureType: normalizedType,
    ...(param0 !== undefined && Number.isFinite(param0) ? { param0: Math.trunc(param0) } : {}),
    amount: safeAmount,
    label: treasureLabel(normalizedType),
  };
}

export function treasureToReward(treasureType: number, amount: number): Reward | null {
  const safeAmount = Number.isFinite(amount) ? Math.trunc(amount) : 0;
  if (safeAmount <= 0) return null;
  return resolveOriginalTreasureReward(treasureType, safeAmount);
}

/**
 * 按原版 treasure_types 全量映射为可入账 Reward（按 type/currencyId/itemId 合并）。
 * 18/67 由声望与友情经验专用通道处理；其余资源号若未登记则抛错，禁止静默发空奖。
 */
export function rawRewardsToRewards(rawRewards: readonly Wp14bRawReward[]): Reward[] {
  const merged = new Map<string, Reward>();
  for (const raw of rawRewards) {
    if (!Number.isFinite(raw.amount) || raw.amount <= 0) continue;
    if (WP14B_DEDICATED_TREASURE_TYPES.includes(raw.treasureType)) continue;
    const reward = treasureToReward(raw.treasureType, raw.amount);
    if (!reward) {
      throw new RangeError(
        `WP14B 原版资源类型 ${raw.treasureType}（${raw.label || treasureLabel(raw.treasureType)}）尚未映射，拒绝静默发空奖`,
      );
    }
    const key =
      reward.type === 'ITEM'
        ? `ITEM:${reward.itemId ?? ''}`
        : reward.type === 'CURRENCY'
          ? `CURRENCY:${reward.currencyId ?? ''}`
          : reward.type;
    const existing = merged.get(key);
    if (existing) merged.set(key, { ...existing, amount: existing.amount + reward.amount });
    else merged.set(key, { ...reward });
  }
  return [...merged.values()];
}

export function reputationFromRawRewards(rawRewards: readonly Wp14bRawReward[]): number {
  return rawRewards
    .filter((raw) => raw.treasureType === 18)
    .reduce((sum, raw) => sum + raw.amount, 0);
}

export function friendExpFromRawRewards(rawRewards: readonly Wp14bRawReward[]): number {
  return rawRewards
    .filter((raw) => raw.treasureType === 67)
    .reduce((sum, raw) => sum + raw.amount, 0);
}

/* -------------------------------------------------------------------------- */
/* Authoritative UTC clock helpers                                             */
/* -------------------------------------------------------------------------- */

export function wp14bUtcDateKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function utcWeekday(nowMs: number): number {
  return new Date(nowMs).getUTCDay();
}

export function utcDayStart(nowMs: number): number {
  const date = new Date(nowMs);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function utcMinuteOfDay(nowMs: number): number {
  const date = new Date(nowMs);
  return date.getUTCHours() * 60 + date.getUTCMinutes();
}

export function accountAgeDays(createdAt: number, nowMs: number): number {
  return Math.max(0, Math.floor(Math.max(0, nowMs - createdAt) / WP14B_MS_PER_DAY));
}

/** 1-based elapsed day: registration day is day 1. */
export function elapsedDayNumber(createdAt: number, nowMs: number): number {
  return accountAgeDays(createdAt, nowMs) + 1;
}

/** 1-based week index: first 7 days are week 1. */
export function serverWeekIndex(createdAt: number, nowMs: number): number {
  return Math.floor(accountAgeDays(createdAt, nowMs) / 7) + 1;
}

export interface OnlineCounter {
  dateKey: string;
  seconds: number;
  lastSeenAt: number;
}

/**
 * Advance an online counter using authoritative request timestamps.
 * A day rollover resets the counter; each delta is capped to prevent offline-time farming.
 */
export function advanceOnlineCounter(
  current: OnlineCounter | null,
  nowMs: number,
  createdFallback = nowMs,
): OnlineCounter & { gainedSeconds: number } {
  const dateKey = wp14bUtcDateKey(nowMs);
  if (!current) {
    const initialSeen = Math.min(nowMs, Math.max(createdFallback, nowMs));
    return { dateKey, seconds: 0, lastSeenAt: initialSeen, gainedSeconds: 0 };
  }
  if (current.dateKey !== dateKey) {
    return { dateKey, seconds: 0, lastSeenAt: nowMs, gainedSeconds: 0 };
  }
  const elapsedMs = Math.max(0, nowMs - current.lastSeenAt);
  const gainedSeconds = Math.min(MAX_ONLINE_STEP_SEC, Math.floor(elapsedMs / 1000));
  return {
    dateKey,
    seconds: current.seconds + gainedSeconds,
    lastSeenAt: Math.max(current.lastSeenAt, nowMs),
    gainedSeconds,
  };
}

/* -------------------------------------------------------------------------- */
/* Event windows, calendar and boost multipliers                               */
/* -------------------------------------------------------------------------- */

interface TimerClock {
  hour: number;
  minute: number;
}

function timerClock(tables: Wp14bTables, desc: string, fallbackHour: number, fallbackMinute = 0): TimerClock {
  const found = tables.event_timers.find((entry) => entry.desc === desc);
  return {
    hour: found?.hour ?? fallbackHour,
    minute: found?.minute ?? fallbackMinute,
  };
}

function utcAt(dayStart: number, clock: TimerClock): number {
  return dayStart + (clock.hour * 60 + clock.minute) * 60_000;
}

function nextWeekdayStart(nowMs: number, weekdays: readonly number[], clock: TimerClock): number {
  const today = utcDayStart(nowMs);
  for (let offset = 0; offset < 8; offset += 1) {
    const candidate = today + offset * WP14B_MS_PER_DAY;
    if (weekdays.includes(new Date(candidate).getUTCDay())) {
      const at = utcAt(candidate, clock);
      if (at > nowMs || offset === 0) return at;
    }
  }
  return today + WP14B_MS_PER_DAY;
}

function eventText(tables: Wp14bTables, id: number, fallbackName: string, fallbackDesc: string): {
  label: string;
  description: string;
} {
  const def = tables.event_descs.find((entry) => entry.id === id);
  return { label: def?.name ?? fallbackName, description: def?.desc ?? fallbackDesc };
}

export function resolveEventWindows(tables: Wp14bTables, nowMs: number): Wp14bEventWindow[] {
  const todayStart = utcDayStart(nowMs);
  const dailyStart = timerClock(tables, 'daily_start', 8);
  const dailyEnd = timerClock(tables, 'daily_end', 23);
  const brawl = timerClock(tables, 'brawl', 19, 50);
  const sdStart = timerClock(tables, 'sd_start', 18);
  const sdEnd = timerClock(tables, 'sd_end', 20);
  const quiz = eventText(tables, 1, '答题', '每日答题活动');
  const brawlText = eventText(tables, 2, '比武大会', '每日比武大会');
  const sealText = eventText(tables, 3, '封魔季节', '封魔季限时增益');
  const revengeText = eventText(tables, 4, '复仇魔王', '每日复仇魔王挑战');
  const warText = eventText(tables, 5, '跨服战', '每周三、周日跨服战');

  const windows: Array<Omit<Wp14bEventWindow, 'open'>> = [];
  const pushDaily = (key: string, label: string, startsAt: number, endsAtRaw: number, description: string) => {
    const endsAt = endsAtRaw > startsAt ? endsAtRaw : endsAtRaw + WP14B_MS_PER_DAY;
    windows.push({ key, label, startsAt, endsAt, description });
    return { startsAt, endsAt };
  };

  pushDaily('quiz', quiz.label, utcAt(todayStart, dailyStart), utcAt(todayStart, dailyEnd), quiz.description);
  pushDaily('brawl', brawlText.label, utcAt(todayStart, brawl), utcAt(todayStart, dailyEnd), brawlText.description);
  pushDaily('seal_devil', sealText.label, utcAt(todayStart, sdStart), utcAt(todayStart, sdEnd), sealText.description);
  pushDaily('revenge_demon', revengeText.label, todayStart + 12 * 3_600_000, todayStart + 22 * 3_600_000, revengeText.description);

  const warClock: TimerClock = { hour: 20, minute: 45 };
  const warStart = nextWeekdayStart(nowMs, [0, 3], warClock);
  windows.push({
    key: 'cross_server_war',
    label: warText.label,
    startsAt: warStart,
    endsAt: warStart + 2 * 3_600_000 + 15 * 60_000,
    description: warText.description,
  });

  return windows.map((entry) => ({
    ...entry,
    open: nowMs >= entry.startsAt && nowMs < entry.endsAt,
  }));
}

function calendarTimestampToMs(raw: number): number {
  return raw < 100_000_000_000 ? raw * 1000 : raw;
}

export function resolveCalendarEvents(tables: Wp14bTables, nowMs: number): Wp14bCalendarEvent[] {
  const labels: Readonly<Record<Wp14bCalendarEvent['key'], string>> = {
    money_god: '财神日',
    anniversary: '周年庆',
    national_day: '国庆节',
  };
  const events: Wp14bCalendarEvent[] = [];
  for (const row of tables.calendars) {
    for (const key of ['money_god', 'anniversary', 'national_day'] as const) {
      const raw = row[key];
      if (raw === undefined) continue;
      const at = calendarTimestampToMs(raw);
      const dayStart = utcDayStart(at);
      events.push({
        key,
        label: labels[key],
        year: row.year,
        at: dayStart,
        active: nowMs >= dayStart && nowMs < dayStart + WP14B_MS_PER_DAY,
      });
    }
  }
  return events.sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
}

export function resolveEventMultipliers(
  tables: Wp14bTables,
  nowMs: number,
): { sealDevilRewardPct: number; anniversary: number; festival: number; moneyGod: number } {
  const sealDevilOpen = resolveEventWindows(tables, nowMs).some(
    (entry) => entry.key === 'seal_devil' && entry.open,
  );
  const calendars = resolveCalendarEvents(tables, nowMs);
  const active = (key: Wp14bCalendarEvent['key']) => calendars.some((event) => event.key === key && event.active);
  return {
    sealDevilRewardPct: sealDevilOpen ? 50 : 0,
    anniversary: active('anniversary') ? 2 : 1,
    festival: active('national_day') ? 2 : 1,
    moneyGod: active('money_god') ? 2 : 1,
  };
}

export function isWeekendUtc(nowMs: number): boolean {
  const weekday = utcWeekday(nowMs);
  return weekday === 0 || weekday === 6;
}

/* -------------------------------------------------------------------------- */
/* Friendship lottery                                                          */
/* -------------------------------------------------------------------------- */

export function clampFriendship(value: number): number {
  return Math.max(0, Math.min(FRIENDSHIP_CAP, Math.trunc(value)));
}

export function resolveFriendLotteryProgress(
  levels: readonly FriendLotteryLevelRow[],
  friendExp: number,
): { level: number; expRequired: number; nextLevelExp: number | null } {
  const sorted = [...levels].sort((a, b) => a.level - b.level);
  let active = sorted[0] ?? { level: 1, exp: 0 };
  for (const entry of sorted) {
    if (friendExp >= (entry.exp ?? 0)) active = entry;
  }
  const next = sorted.find((entry) => entry.level > active.level);
  return {
    level: active.level,
    expRequired: active.exp ?? 0,
    nextLevelExp: next ? (next.exp ?? 0) : null,
  };
}

export function resolveFriendChestProgress(
  rows: readonly FriendLotteryChestRow[],
  friendship: number,
): { level: number; friendNeed: number; nextFriendNeed: number | null } {
  const sorted = [...rows].sort((a, b) => a.friend_need - b.friend_need || a.id - b.id);
  const capped = clampFriendship(friendship);
  let active = sorted[0] ?? { id: 1, friend_need: 0 };
  for (const entry of sorted) {
    if (capped >= entry.friend_need) active = entry;
  }
  const next = sorted.find((entry) => entry.id > active.id);
  return {
    level: active.id,
    friendNeed: active.friend_need,
    nextFriendNeed: next ? next.friend_need : null,
  };
}

export function friendLotteryChestPoolWeights(row: FriendLotteryChestRow): number[] {
  return [row.ratio1 ?? 0, row.ratio2 ?? 0, row.ratio3 ?? 0, row.ratio4 ?? 0, row.ratio5 ?? 0];
}

/** Roll the friend chest reward pool level (1..5) from the ratio1..ratio5 weights of the paid tier. */
export function pickFriendChestPoolLevel(row: FriendLotteryChestRow, roll: number): number {
  const index = wp14bPickWeightedIndex(friendLotteryChestPoolWeights(row), roll);
  return index >= 0 ? index + 1 : 1;
}

export function wp14bPickWeightedIndex(weights: readonly number[], roll: number): number {
  if (weights.length === 0) return -1;
  const safe = weights.map((weight) => (Number.isFinite(weight) && weight > 0 ? weight : 0));
  const total = safe.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) return -1;
  const normalizedRoll = Number.isFinite(roll) ? Math.min(0.999999999999, Math.max(0, roll)) : 0;
  let remaining = normalizedRoll * total;
  for (let index = 0; index < safe.length; index += 1) {
    remaining -= safe[index]!;
    if (remaining < 0) return index;
  }
  return safe.length - 1;
}

export function pickFriendLotteryItem(
  rows: readonly FriendLotteryItemRow[],
  level: number,
  roll: number,
): FriendLotteryItemRow | null {
  const eligible = rows.filter((row) => row.level === level && row.ratio > 0);
  if (eligible.length === 0) return null;
  const index = wp14bPickWeightedIndex(
    eligible.map((entry) => entry.ratio),
    roll,
  );
  return index >= 0 ? eligible[index]! : null;
}

export function pickByChance<T extends { chance: number }>(rows: readonly T[], roll: number): T | null {
  if (rows.length === 0) return null;
  const index = wp14bPickWeightedIndex(
    rows.map((entry) => entry.chance),
    roll,
  );
  return index >= 0 ? rows[index]! : null;
}

export interface GoldConsumeLotteryProgress {
  readonly earned: number;
  readonly currentThreshold: number;
  readonly nextThreshold: number;
  readonly progressInTier: number;
  readonly remainingToNext: number;
}

/**
 * 原版金币抽奖按累计元宝消费里程碑发放次数：
 * 第 1–4 次门槛为 50 / 125 / 225 / 375，此后每 200 元宝增加一次。
 */
export function goldConsumeLotteryThreshold(drawNumber: number): number {
  if (!Number.isFinite(drawNumber) || drawNumber <= 0) return 0;
  const draw = Math.floor(drawNumber);
  if (draw === 1) return 50;
  if (draw === 2) return 125;
  if (draw === 3) return 225;
  if (draw === 4) return 375;
  return 375 + (draw - 4) * 200;
}

export function resolveGoldConsumeLotteryProgress(totalConsumed: number): GoldConsumeLotteryProgress {
  const total = Math.max(0, Math.floor(Number.isFinite(totalConsumed) ? totalConsumed : 0));
  let earned: number;
  if (total < 50) earned = 0;
  else if (total < 125) earned = 1;
  else if (total < 225) earned = 2;
  else if (total < 375) earned = 3;
  else earned = 4 + Math.floor((total - 375) / 200);
  const currentThreshold = goldConsumeLotteryThreshold(earned);
  const nextThreshold = goldConsumeLotteryThreshold(earned + 1);
  return {
    earned,
    currentThreshold,
    nextThreshold,
    progressInTier: total - currentThreshold,
    remainingToNext: nextThreshold - total,
  };
}

export function resolveOnlineLotteryRank(
  ranks: readonly OnlineLotteryRankRow[],
  playerLevel: number,
): OnlineLotteryRankRow | null {
  for (const entry of ranks) {
    const min = entry.min_level ?? 1;
    const max = entry.max_level ?? Number.MAX_SAFE_INTEGER;
    if (playerLevel >= min && playerLevel <= max) return entry;
  }
  return null;
}

export function resolveOnlineLotteryTemplates(
  templates: readonly OnlineLotteryTemplateRow[],
  ranks: readonly OnlineLotteryRankRow[],
  playerLevel: number,
  onlineSeconds: number,
): OnlineLotteryTemplateRow[] {
  const rank = resolveOnlineLotteryRank(ranks, playerLevel);
  if (!rank) return [];
  const rankLimit = rank.id === 8 ? 10 : rank.id;
  return templates.filter((entry) => entry.id <= rankLimit && entry.time <= onlineSeconds);
}

/* -------------------------------------------------------------------------- */
/* Chat validation                                                             */
/* -------------------------------------------------------------------------- */

export type ChatValidationResult =
  | { ok: true; content: string; emoteIds: number[] }
  | { ok: false; code: 'VALIDATION_ERROR'; message: string };

const EMOTE_TOKEN_RE = /\[emote:(\d+)\]/g;

export function extractEmoteIds(content: string): number[] {
  const ids: number[] = [];
  for (const match of content.matchAll(EMOTE_TOKEN_RE)) {
    const id = Number(match[1]);
    if (Number.isInteger(id) && id > 0) ids.push(id);
  }
  return [...new Set(ids)];
}

export function validateChatContent(
  input: { content?: string; emoteId?: number },
  emotes: readonly { id: number; codeChs: string }[],
  maxLength: number,
): ChatValidationResult {
  const validIds = new Set(emotes.map((emote) => emote.id));
  let content = (input.content ?? '').trim();
  if (input.emoteId !== undefined) {
    if (!validIds.has(input.emoteId)) {
      return { ok: false, code: 'VALIDATION_ERROR', message: `未知表情码: ${input.emoteId}` };
    }
    const token = `[emote:${input.emoteId}]`;
    content = content.length === 0 ? token : content.includes(token) ? content : `${content} ${token}`;
  }
  if (content.length === 0) return { ok: false, code: 'VALIDATION_ERROR', message: '聊天内容不能为空' };
  if (content.length > maxLength) {
    return { ok: false, code: 'VALIDATION_ERROR', message: `聊天内容不能超过 ${maxLength} 个字符` };
  }
  const emoteIds = extractEmoteIds(content);
  const invalid = emoteIds.filter((id) => !validIds.has(id));
  if (invalid.length > 0) {
    return { ok: false, code: 'VALIDATION_ERROR', message: `未知表情码: ${invalid.join(', ')}` };
  }
  return { ok: true, content, emoteIds };
}

export interface ChatChannelRule {
  readonly key: Wp14bChatChannel;
  readonly typeId: number;
  readonly postable: boolean;
  readonly requiresTarget: boolean;
  readonly requiresFriend: boolean;
}

export const CHAT_CHANNEL_RULES: readonly ChatChannelRule[] = Object.freeze([
  { key: 'system', typeId: 2, postable: false, requiresTarget: false, requiresFriend: false },
  { key: 'world', typeId: 6, postable: true, requiresTarget: false, requiresFriend: false },
  { key: 'friend', typeId: 8, postable: true, requiresTarget: true, requiresFriend: true },
  { key: 'private', typeId: 8, postable: true, requiresTarget: true, requiresFriend: false },
]);

export function resolveChatChannelRule(key: Wp14bChatChannel): ChatChannelRule {
  const found = CHAT_CHANNEL_RULES.find((entry) => entry.key === key);
  if (!found) throw new Error(`unknown chat channel: ${key}`);
  return found;
}

/* -------------------------------------------------------------------------- */
/* Claim window rules                                                          */
/* -------------------------------------------------------------------------- */

export function sevenDayUnlockedDay(createdAt: number, nowMs: number): number {
  return Math.min(7, Math.max(1, elapsedDayNumber(createdAt, nowMs)));
}

export function newYearWindow(nowMs: number): {
  open: boolean;
  periodKey: string;
  elapsedDay: number;
  startsAt: number;
  endsAt: number;
} {
  const date = new Date(nowMs);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  let startYear = year;
  if (month === 0) startYear = year - 1;
  const startsAt = Date.UTC(startYear, 11, 20);
  const endsAt = Date.UTC(startYear + 1, 0, 10);
  const open = nowMs >= startsAt && nowMs < endsAt;
  let elapsedDay = 0;
  if (open) elapsedDay = Math.floor((nowMs - startsAt) / WP14B_MS_PER_DAY) + 1;
  else if (month === 11 && day < 20) elapsedDay = 0;
  return { open, periodKey: `newyear:${startYear}`, elapsedDay, startsAt, endsAt };
}

export function resolveRegisterWindow(
  rows: Wp14bTables['register_awards'],
  elapsedDay: number,
): Wp14bRegisterAwardRow | null {
  return (
    [...rows]
      .sort((a, b) => a.startday - b.startday)
      .find((entry) => elapsedDay >= entry.startday && elapsedDay < entry.startday + entry.days) ?? null
  );
}

export function selectRegisterAwardTemplate(
  templates: readonly Wp14bRegisterAwardTemplateRow[],
  row: Pick<Wp14bRegisterAwardRow, 'award_start_id' | 'award_num'>,
): Wp14bRegisterAwardTemplateRow | null {
  const start = row.award_start_id ?? 0;
  const end = start + (row.award_num ?? 0);
  if (start <= 0 || end <= start) return null;
  const eligible = templates
    .filter((entry) => entry.id >= start && entry.id < end)
    .sort((a, b) => a.id - b.id);
  return eligible[0] ?? null;
}

export function returnGiftEligible(lastLoginAt: number, nowMs: number): boolean {
  if (!Number.isFinite(lastLoginAt) || !Number.isFinite(nowMs)) return false;
  return nowMs - lastLoginAt >= RETURN_MIN_OFFLINE_DAYS * WP14B_MS_PER_DAY;
}

/* -------------------------------------------------------------------------- */
/* Daily ranking                                                               */
/* -------------------------------------------------------------------------- */

export interface Wp14bRankingMetrics {
  level: number;
  exp: number;
  campaignClears: number;
  totalHeroLevels: number;
  pvpRank: number | null;
  pvpPower: number;
  guildLevel: number;
  guildReputation: number;
  copper: number;
  gold: number;
  spirit: number;
  friendship: number;
  combatPower: number;
}

export function resolveRankingScore(rankingType: number, metrics: Wp14bRankingMetrics): number {
  const safe = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0);
  switch (rankingType) {
    case 1:
    case 2:
      return safe(metrics.totalHeroLevels * 100 + metrics.level);
    case 3:
      return safe(metrics.copper + metrics.spirit);
    case 4:
    case 5:
    case 6:
      return safe(metrics.combatPower + metrics.totalHeroLevels * 10);
    case 7:
      return safe(metrics.gold);
    case 8:
      // PvP board: lower numerical rank is better, so invert it into a comparable score.
      return safe(
        metrics.combatPower +
          (metrics.pvpRank === null ? 0 : Math.max(0, 100_000 - metrics.pvpRank)),
      );
    case 9:
      return safe(metrics.copper + metrics.gold * 100);
    case 10:
      return safe(metrics.spirit + metrics.totalHeroLevels * 10);
    case 11:
      return safe(
        metrics.level * 100 +
          metrics.totalHeroLevels * 20 +
          metrics.guildLevel * 1000 +
          metrics.guildReputation,
      );
    case 12:
      return safe(metrics.copper + metrics.campaignClears * 1000);
    case 13:
      return safe(metrics.level * 100 + metrics.totalHeroLevels * 30);
    default:
      return safe(metrics.combatPower + metrics.guildReputation);
  }
}

export function resolveDailyRankingRequirement(
  rows: Wp14bTables['daily_ranking_requirements'],
  rankingType: number,
  weekIndex: number,
): Wp14bTables['daily_ranking_requirements'][number] | null {
  const candidates = rows.filter((entry) => entry.idranking_type === rankingType);
  const exact = candidates.find((entry) => entry.idweek === weekIndex);
  if (exact) return exact;
  const base = candidates.find((entry) => entry.idweek === undefined);
  if (base && weekIndex === 1) return base;
  if (base && candidates.every((entry) => entry.idweek === undefined)) return base;
  return null;
}

export function rankPlayersByScore(
  players: readonly { playerId: string; score: number }[],
): Array<{ playerId: string; score: number; rank: number }> {
  return [...players]
    .sort((a, b) => b.score - a.score || a.playerId.localeCompare(b.playerId))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export function resolveDailyRankingAward(
  awards: Wp14bTables['daily_ranking_awards'],
  rank: number | null,
): number | null {
  if (rank === null || rank <= 0) return null;
  return awards.find((entry) => entry.idrank === rank)?.award ?? null;
}

export function resolveRegisterTrackRows(
  tables: Wp14bTables,
  track: Wp14bRegisterTrack,
): Wp14bTables['register_awards'] {
  return track === 'NEWS' ? tables.register_award_news : tables.register_awards;
}

/** Validate the extracted file shape without dragging Node/zod runtime assumptions into callers. */
export function wp14bTableRowTotal(config: Wp14bConfig): number {
  return Object.values(config.tables).reduce((sum, rows) => sum + rows.length, 0);
}
