/**
 * Phase 9.5 WP13 · 驰援（营救）共享规则公式。
 *
 * 所有期望值来自原版真源（js-origin）：
 * - RescueUI.cs:505-541 / 619-756 / 1136-1181 / 1255-1574（协议与界面分支）
 * - Database/Rescue.cs（每日五更重置、活动开关）
 * - device 配置表 rescue_settingss / rescue_resource_templates / rescue_daily_bonuss /
 *   rescue_bonus_templates / rescue_refresh_levelup_chances / rescue_shop_items
 *
 * 未在原版客户端出现服务端实现的部分在函数注释中显式标注 inferred。
 */
import type { Reward } from '../schemas/tables.schema.js';

export type RescueRow = Readonly<Record<string, unknown>>;

export const RESCUE_TOKEN_KEYS = ['green', 'blue', 'purple', 'orange'] as const;
export type RescueTokenKey = (typeof RESCUE_TOKEN_KEYS)[number];

export interface RescueTokens {
  green: number;
  blue: number;
  purple: number;
  orange: number;
}

/** 信物品质 → 原版 treasure_type（rescue_resource_templates：1→80 绿、2→81 蓝、3→82 紫、4→83 橙）。 */
export const RESCUE_TOKEN_TREASURE_TYPES: Readonly<Record<RescueTokenKey, number>> = Object.freeze({
  green: 80,
  blue: 81,
  purple: 82,
  orange: 83,
});

/** 当前期商店期数：原版由 GameEvent.ge_params 的 shop_id 下发；js-next 暂无活动日历表，默认取 device 表 shopid=3（41 行）。 */
export const RESCUE_DEFAULT_SHOP_ID = 3;
/** 升星上限：rescue_bonus_templates.level 最大 12（GetMaxstarnum(4)=12）。 */
export const RESCUE_MAX_BONUS_LEVEL = 12;
/** 普通关卡数量：Finishnum() 统计 slot 1..10。 */
export const RESCUE_NORMAL_QUEST_COUNT = 10;

export interface RescueSettings {
  refightFreeTimes: number;
  refreshFreeTimes: number;
  oneClickVipRequire: number;
  goldRefight: number;
  goldRefresh: number;
  goldOneClick: number;
}

export interface RescueResourceRow {
  quality: number;
  treasureType: number;
  value: number;
  questCost: number;
}

export interface RescueShopItem {
  id: number;
  shopid: number;
  quality: number;
  costTreasureType: number;
  cost: number;
  treasureType: number;
  param0: number;
  param1: number;
  purchaseLimit: number;
  advertisement: number;
}

export class RescueRuleError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'RescueRuleError';
    this.code = code;
  }
}

function intOf(row: RescueRow | undefined, key: string, fallback = 0): number {
  if (!row) return fallback;
  const value = Number(row[key]);
  return Number.isFinite(value) ? Math.floor(value) : fallback;
}

export function rescueTokenKeyForTreasureType(treasureType: number): RescueTokenKey | null {
  const t = Math.floor(Number(treasureType));
  if (t === 80) return 'green';
  if (t === 81) return 'blue';
  if (t === 82) return 'purple';
  if (t === 83) return 'orange';
  return null;
}

export function rescueTreasureTypeForTokenKey(key: RescueTokenKey): number {
  return RESCUE_TOKEN_TREASURE_TYPES[key];
}

export function rescueTokenReward(key: RescueTokenKey, amount: number): Reward {
  return { type: 'CURRENCY', currencyId: `rescue_token_${key}`, amount: Math.max(1, Math.floor(amount)) };
}

/** rescue_settingss 单行 → 共享设置（id=1）。 */
export function parseRescueSettings(rows: readonly RescueRow[]): RescueSettings {
  const row = rows.find((item) => intOf(item, 'id', 1) === 1) ?? rows[0];
  return {
    refightFreeTimes: intOf(row, 'refight_free_times', 2),
    refreshFreeTimes: intOf(row, 'refresh_free_times', 3),
    oneClickVipRequire: intOf(row, 'one_click_vip_require', 6),
    goldRefight: intOf(row, 'gold_refight', 10),
    goldRefresh: intOf(row, 'gold_refresh', 60),
    goldOneClick: intOf(row, 'gold_one_click', 2000),
  };
}

/** rescue_resource_templates 4 行 → 升序档位。 */
export function parseRescueResourceRows(rows: readonly RescueRow[]): RescueResourceRow[] {
  return rows
    .map((row) => ({
      quality: intOf(row, 'id_quality'),
      treasureType: intOf(row, 'treasure_type'),
      value: intOf(row, 'vaule'),
      questCost: intOf(row, 'quest_cost'),
    }))
    .filter((row) => row.quality > 0)
    .sort((a, b) => a.quality - b.quality);
}

/** rescue_shop_items 行 → 规范化商品（缺省字段为 0，seed 中 0 值字段会被省略）。 */
export function parseRescueShopItems(rows: readonly RescueRow[]): RescueShopItem[] {
  return rows.map((row) => ({
    id: intOf(row, 'id'),
    shopid: intOf(row, 'shopid'),
    quality: intOf(row, 'quality'),
    costTreasureType: intOf(row, 'cost_treasure_type'),
    cost: intOf(row, 'cost'),
    treasureType: intOf(row, 'treasure_type'),
    param0: intOf(row, 'param0'),
    param1: intOf(row, 'param1'),
    purchaseLimit: intOf(row, 'purchase_limit'),
    advertisement: intOf(row, 'advertisement'),
  }));
}

/** 商店按当期期数过滤（RescueUI.cs:866-905 只消费服务器按 shop_id 过滤后的当期商品）。 */
export function resolveRescueShopItems(rows: readonly RescueRow[], shopId: number): RescueShopItem[] {
  return parseRescueShopItems(rows).filter((item) => item.shopid === shopId);
}

/**
 * 关卡星级与品质档位（RescueUI.cs:1068-1070 observed）：
 * tier = (bonus_level - 1) / 3 + 1（1..4）；stars = ceil(bonus_level / 2)。
 */
export function rescueBonusTierForLevel(level: number): number {
  const safe = Math.min(RESCUE_MAX_BONUS_LEVEL, Math.max(1, Math.floor(level)));
  return Math.floor((safe - 1) / 3) + 1;
}

export function rescueStarsForBonusLevel(level: number): number {
  const safe = Math.min(RESCUE_MAX_BONUS_LEVEL, Math.max(1, Math.floor(level)));
  return Math.ceil(safe / 2);
}

/** 关卡奖励信物品质 = 该 bonus_level 所在档位（RescueUI.cs:787-822 DrawOneCampTre_phone）。 */
export function rescueTokenKeyForBonusLevel(
  level: number,
  resourceRows: readonly RescueRow[],
): RescueTokenKey {
  const tier = rescueBonusTierForLevel(level);
  const row = parseRescueResourceRows(resourceRows).find((entry) => entry.quality === tier);
  const key = rescueTokenKeyForTreasureType(row?.treasureType ?? 0);
  if (!key) throw new RescueRuleError('INTERNAL_ERROR', `驰援奖励档位 ${tier} 缺少信物映射`);
  return key;
}

/** 该 bonus_level 下 rescue_bonus_templates 的 number 取值区间（界面展示范围，RescueUI.cs:1091-1102）。 */
export function rescueBonusRange(rows: readonly RescueRow[], level: number): { min: number; max: number } {
  const numbers = rows
    .filter((row) => intOf(row, 'level') === level && intOf(row, 'number') > 0)
    .map((row) => intOf(row, 'number'));
  if (numbers.length === 0) return { min: 0, max: 0 };
  return { min: Math.min(...numbers), max: Math.max(...numbers) };
}

/**
 * 按 chance 权重抽取该 bonus_level 的奖励数量（rescue_bonus_templates 每级 chance 合计 100）。
 * rng 返回 [0, 1) 的确定性随机数（服务端用 ctx.nextSeed() 派生）。
 */
export function pickRescueBonus(rows: readonly RescueRow[], level: number, rng: () => number): number {
  const candidates = rows
    .filter((row) => intOf(row, 'level') === level && intOf(row, 'number') > 0 && intOf(row, 'chance') > 0)
    .map((row) => ({ number: intOf(row, 'number'), chance: intOf(row, 'chance') }));
  if (candidates.length === 0) throw new RescueRuleError('INTERNAL_ERROR', `驰援奖励表缺少 level=${level} 的档位`);
  const total = candidates.reduce((sum, entry) => sum + entry.chance, 0);
  let roll = rng() * total;
  for (const entry of candidates) {
    roll -= entry.chance;
    if (roll < 0) return entry.number;
  }
  return candidates[candidates.length - 1]!.number;
}

/**
 * 升星增量：rescue_refresh_levelup_chances（id_levelup 1..10，chance 68/15/10/1…）。
 * inferred：原版服务端逻辑不可见；表名与字段指向“升星提升级数 → 概率”，据此按 chance 权重抽增量。
 */
export function rollRescueLevelup(rows: readonly RescueRow[], rng: () => number): number {
  const candidates = rows
    .filter((row) => intOf(row, 'id_levelup') > 0 && intOf(row, 'chance') > 0)
    .map((row) => ({ delta: intOf(row, 'id_levelup'), chance: intOf(row, 'chance') }))
    .sort((a, b) => a.delta - b.delta);
  if (candidates.length === 0) return 1;
  const total = candidates.reduce((sum, entry) => sum + entry.chance, 0);
  let roll = rng() * total;
  for (const entry of candidates) {
    roll -= entry.chance;
    if (roll < 0) return entry.delta;
  }
  return candidates[0]!.delta;
}

/** 升星后的 bonus_level（钳制到 12；已满星不再提升）。 */
export function nextRescueBonusLevel(current: number, levelupRows: readonly RescueRow[], rng: () => number): number {
  const safe = Math.min(RESCUE_MAX_BONUS_LEVEL, Math.max(1, Math.floor(current)));
  if (safe >= RESCUE_MAX_BONUS_LEVEL) return safe;
  return Math.min(RESCUE_MAX_BONUS_LEVEL, safe + rollRescueLevelup(levelupRows, rng));
}

/**
 * 刷新扣费：免费刷新（refresh_free_times=3）用完后每次扣 gold_refresh=60 金币（RescueUI.cs:505-527）。
 * 金币 = 原版 Global.character_.gold，js-next 对应 GOLD（元宝）。
 */
export function resolveRescueRefresh(settings: RescueSettings, usedFree: number): { free: boolean; goldCost: number } {
  const used = Math.max(0, Math.floor(usedFree));
  if (used < settings.refreshFreeTimes) return { free: true, goldCost: 0 };
  return { free: false, goldCost: settings.goldRefresh };
}

/** 再战扣费：免费再战（refight_free_times=2）用完后每次扣 gold_refight=10 金币（RescureFormationUI.cs:1280-1322）。 */
export function resolveRescueRefight(settings: RescueSettings, usedFree: number): { free: boolean; goldCost: number } {
  const used = Math.max(0, Math.floor(usedFree));
  if (used < settings.refightFreeTimes) return { free: true, goldCost: 0 };
  return { free: false, goldCost: settings.goldRefight };
}

/**
 * 一键完成：RescueUI.cs:528-541 observed —— VIPLEVEL >= one_click_vip_require(6) 才可用，
 * 且使用需确认扣 gold_one_click=2000 金币；VIP<6 直接提示不可用（load_str(35003)）。
 * 注意：任务单 §5.3 写的“VIP<6 扣 2000、VIP≥6 免费”与原版相反，按 AGENTS.md §5.7 原版 C# 优先。
 */
export function resolveRescueOneClick(settings: RescueSettings, vipLevel: number): { allowed: boolean; goldCost: number } {
  const vip = Math.max(0, Math.floor(vipLevel));
  if (vip < settings.oneClickVipRequire) return { allowed: false, goldCost: 0 };
  return { allowed: true, goldCost: settings.goldOneClick };
}

/**
 * 信物兑换（RescueUI.cs:1136-1181 observed）：
 * qualityId 为被消耗的高一档品质（2=蓝、3=紫、4=橙），times 为次数；
 * 消耗 = template[qualityId] 的 treasure_type × times；
 * 获得 = template[qualityId-1] 的 treasure_type × (template[qualityId].vaule / template[qualityId-1].vaule) × times。
 * 比例：quality 2 → 2/1=2；quality 3 → 4/2=2；quality 4 → 20/4=5。
 */
export function resolveRescueResourceExchange(
  rows: readonly RescueRow[],
  qualityId: number,
  times: number,
): { qualityId: number; times: number; costTreasureType: number; costAmount: number; bonusTreasureType: number; bonusAmount: number } {
  const quality = Math.floor(Number(qualityId));
  const count = Math.floor(Number(times));
  if (!Number.isFinite(quality) || quality < 2 || quality > 4) {
    throw new RescueRuleError('VALIDATION_ERROR', '信物兑换品质必须为 2/3/4');
  }
  if (!Number.isFinite(count) || count < 1 || count > 9999) {
    throw new RescueRuleError('VALIDATION_ERROR', '信物兑换次数必须为正整数');
  }
  const table = parseRescueResourceRows(rows);
  const source = table.find((row) => row.quality === quality);
  const target = table.find((row) => row.quality === quality - 1);
  if (!source || !target || target.value <= 0 || source.value <= 0) {
    throw new RescueRuleError('INTERNAL_ERROR', '驰援资源兑换表缺少相邻品质档位');
  }
  if (source.value % target.value !== 0) {
    throw new RescueRuleError('INTERNAL_ERROR', '驰援资源兑换比例不是整数');
  }
  return {
    qualityId: quality,
    times: count,
    costTreasureType: source.treasureType,
    costAmount: count,
    bonusTreasureType: target.treasureType,
    bonusAmount: (source.value / target.value) * count,
  };
}

/**
 * 每日嘉奖档位：rescue_daily_bonuss 按 day 取行（day1 绿 4000 / day2 蓝 2000 / day4 橙 200）。
 * day 推进规则原版服务端不可见（inferred：按活动天推进，1..9 钳制）。
 */
export function resolveRescueDailyBonus(
  rows: readonly RescueRow[],
  day: number,
): { day: number; treasureType: number; tokenType: RescueTokenKey; amount: number } | null {
  const safeDay = Math.min(9, Math.max(1, Math.floor(Number(day) || 1)));
  const row = rows.find((item) => intOf(item, 'day') === safeDay);
  if (!row) return null;
  const treasureType = intOf(row, 'treasure_type');
  const key = rescueTokenKeyForTreasureType(treasureType);
  const amount = intOf(row, 'param1');
  if (!key || amount <= 0) return null;
  return { day: safeDay, treasureType, tokenType: key, amount };
}

/**
 * 商店购买校验（RescueUI.cs:866-905 / 1317-1348 observed 消费与限购展示）：
 * 商品必须属于当期 shopid；消耗 cost_treasure_type 信物 cost 个；
 * purchase_limit=0 不限购，>0 时限购（按当期累计已购 bought 判定）。
 */
export function resolveRescueShopBuy(
  rows: readonly RescueRow[],
  itemId: number,
  input: { shopId: number; tokens: RescueTokens; bought: number },
): { item: RescueShopItem; tokenKey: RescueTokenKey; cost: number; boughtAfter: number } {
  const item = parseRescueShopItems(rows).find((entry) => entry.id === Math.floor(itemId));
  if (!item) throw new RescueRuleError('NOT_FOUND', '驰援商品不存在');
  if (item.shopid !== input.shopId) throw new RescueRuleError('NOT_FOUND', '该商品不在当期驰援商店中');
  const tokenKey = rescueTokenKeyForTreasureType(item.costTreasureType);
  if (!tokenKey) throw new RescueRuleError('VALIDATION_ERROR', `驰援商品 ${item.id} 的消耗货币 ${item.costTreasureType} 不是信物`);
  const bought = Math.max(0, Math.floor(input.bought));
  if (item.purchaseLimit > 0 && bought >= item.purchaseLimit) {
    throw new RescueRuleError('SHOP_LIMIT_REACHED', '该驰援商品已达限购上限');
  }
  const owned = Math.max(0, Math.floor(input.tokens[tokenKey]));
  if (owned < item.cost) {
    throw new RescueRuleError('INSUFFICIENT_RESOURCES', `信物不足（需要 ${item.cost}，当前 ${owned}）`);
  }
  return { item, tokenKey, cost: item.cost, boughtAfter: bought + 1 };
}

/** 普通关（1..10）通关数（Database/Rescue.cs Finishnum）。 */
export function rescueNormalClearedCount(clearedQuestIds: readonly number[]): number {
  const set = new Set(clearedQuestIds.map((id) => Math.floor(Number(id))));
  let count = 0;
  for (let id = 1; id <= RESCUE_NORMAL_QUEST_COUNT; id += 1) if (set.has(id)) count += 1;
  return count;
}
