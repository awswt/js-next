/**
 * Phase 9.5 WP7 共享经济规则（纯函数，零 I/O）。
 *
 * - 原版 `treasure_types` 宝藏类型 → 重制版资源 / 货币 / 道具的单一映射；
 * - 神秘商店按等级/VIP 资格与 `refresh_ratio` 权重做确定性抽取（同 seed 同结果）；
 * - 招财（金币→铜钱，每日 VIP 次数、暴击）、战魂兑换、天神赐宝、背包扩容的纯计算。
 */
import { createSeededRng } from '../math/prng.js';
import {
  ORIGINAL_TREASURE_REWARD_SPECS,
  type OriginalTreasureRewardSpec,
} from './wp12-content.js';
import { parseWp10InstanceCurrencyId } from './wp10-instance-rewards.js';
import type { Reward } from '../schemas/tables.schema.js';

/* -------------------------------------------------------------------------- */
/* 1. 原版宝藏类型 → 重制版奖励映射                                            */
/* -------------------------------------------------------------------------- */

export const WP7_REWARD_KINDS = [
  'COPPER',
  'GOLD',
  'SPIRIT',
  'STAMINA',
  'FRIENDSHIP',
  'PLAYER_EXP',
  'PRACTICE',
  'DIVINE_SOUL',
  'CURRENCY',
  'ITEM',
] as const;
export type Wp7RewardKind = (typeof WP7_REWARD_KINDS)[number];

export interface Wp7RewardGrant {
  readonly kind: Wp7RewardKind;
  readonly key: string;
  readonly label: string;
  readonly amount: number;
}

type TreasureSpec =
  | { mode: 'supported'; kind: Wp7RewardKind; key: string; label: string }
  | { mode: 'unsupported'; reason: string };

const CURRENCY = (key: string, label: string): TreasureSpec => ({ mode: 'supported', kind: 'CURRENCY', key, label });
const UNSUPPORTED = (reason: string): TreasureSpec => ({ mode: 'unsupported', reason });

/** 旧版 WP7 静态表仅作为统一映射未覆盖编号的兼容兜底。 */
const WP7_LEGACY_TREASURE_SPECS: Readonly<Record<number, TreasureSpec>> = Object.freeze({
  3: UNSUPPORTED('原版装备模板尚未映射到重制版装备实例'),
  4: { mode: 'supported', kind: 'COPPER', key: 'copper', label: '铜钱' },
  5: { mode: 'supported', kind: 'SPIRIT', key: 'spirit', label: '灵气' },
  6: { mode: 'supported', kind: 'PRACTICE', key: 'practice', label: '战魂' },
  7: { mode: 'supported', kind: 'GOLD', key: 'gold', label: '金币' },
  8: { mode: 'supported', kind: 'PLAYER_EXP', key: 'exp', label: '经验值' },
  9: CURRENCY('spirit_food', '灵兽仙果'),
  10: CURRENCY('enchant_stone', '强化石'),
  11: { mode: 'supported', kind: 'STAMINA', key: 'stamina', label: '体力' },
  12: CURRENCY('energy', '活力'),
  13: CURRENCY('relic', '文物古籍'),
  14: CURRENCY('jewel', '珠宝'),
  15: CURRENCY('jade', '火玉'),
  16: CURRENCY('iron', '铁'),
  17: CURRENCY('glass', '琉璃'),
  18: CURRENCY('reputation', '声望'),
  19: CURRENCY('nation_reputation', '军衔值'),
  21: CURRENCY('nation_contribution', '战功'),
  22: CURRENCY('reforge', '灵石'),
  23: CURRENCY('guild_contribution', '同盟贡献'),
  24: CURRENCY('weapon_material', '武器矿石'),
  25: CURRENCY('weapon_soul', '武器木'),
  26: CURRENCY('weapon_gem', '武器宝石'),
  27: CURRENCY('armor_material', '盔甲矿石'),
  28: CURRENCY('armor_soul', '盔甲木'),
  29: CURRENCY('armor_gem', '盔甲宝石'),
  30: CURRENCY('stone', '铭石'),
  31: CURRENCY('food_demand', '食物民需'),
  32: CURRENCY('goods_demand', '日用品民需'),
  33: CURRENCY('magic_demand', '魔法物品民需'),
  35: CURRENCY('guild_exp', '同盟经验'),
  36: UNSUPPORTED('原版法宝模板尚未映射到重制版法宝实例'),
  37: CURRENCY('enchant_pick', '银采石镐'),
  38: CURRENCY('soul_blue', '蓝魂'),
  39: CURRENCY('soul_purple', '紫魂'),
  40: CURRENCY('soul_orange', '橙魂'),
  41: CURRENCY('soul_red', '红魂'),
  42: UNSUPPORTED('原版宝石模板与重制版宝石实例尚未对齐'),
  43: UNSUPPORTED('原版护符模板与重制版护符实例尚未对齐'),
  44: CURRENCY('formation_slots', '出阵人数'),
  45: CURRENCY('gem_shard', '宝石碎片'),
  46: CURRENCY('gem_essence', '宝石精华'),
  47: CURRENCY('skill_point', '技能点'),
  48: CURRENCY('fruit1', '虬龙珠'),
  49: CURRENCY('fruit2', '蛟龙珠'),
  50: CURRENCY('fruit3', '青龙珠'),
  51: CURRENCY('fruit4', '黑龙珠'),
  52: CURRENCY('fruit5', '黄龙珠'),
  53: UNSUPPORTED('原版灵兽技能模板尚未映射'),
  54: UNSUPPORTED('原版特定宝石模板与重制版宝石实例尚未对齐'),
  55: CURRENCY('spirit_skill_money', '灵兽技能碎片'),
  56: CURRENCY('hero_token', '英雄帖'),
  57: { mode: 'supported', kind: 'ITEM', key: 'item_mat_xuantie', label: '玄铁' },
  58: CURRENCY('skytower_stamina', '八卦体力'),
  59: CURRENCY('nation_resource', '战略资源'),
  60: UNSUPPORTED('原版符文模板与重制版符文实例尚未对齐'),
  61: CURRENCY('diamond', '金钻'),
  62: CURRENCY('anecdote_hero_times', '英雄挑战次数'),
  63: CURRENCY('high_stone', '高阶铭石'),
  64: CURRENCY('building_drawing', '建造图纸'),
  65: CURRENCY('building_material', '建材'),
  66: { mode: 'supported', kind: 'FRIENDSHIP', key: 'friendship', label: '友情点' },
  67: CURRENCY('friend_exp', '友情经验'),
  68: CURRENCY('honor_point', '荣誉点'),
  69: CURRENCY('tech_book', '兵书残卷'),
  70: CURRENCY('assault_score', '征讨积分'),
  71: CURRENCY('assault_stamina', '征讨体力'),
  72: CURRENCY('coupon', '抵扣券'),
  73: CURRENCY('lottery_ticket', '抽奖券'),
  74: CURRENCY('dragon_soul', '龙灵'),
  75: CURRENCY('spirit_essence_blue', '蓝色精魄'),
  76: CURRENCY('spirit_essence_purple', '紫色精魄'),
  77: CURRENCY('spirit_essence_orange', '橙色精魄'),
  78: CURRENCY('craft_point', '争霸积分'),
  79: CURRENCY('craft_bet_point', '争霸竞猜积分'),
  80: CURRENCY('rescue_token_green', '绿色信物'),
  81: CURRENCY('rescue_token_blue', '蓝色信物'),
  82: CURRENCY('rescue_token_purple', '紫色信物'),
  83: CURRENCY('rescue_token_orange', '橙色信物'),
  84: UNSUPPORTED('原版特殊护符模板尚未映射'),
  85: CURRENCY('random_rune', '随机符石'),
  86: CURRENCY('laketemple_stamina', '兑泽寺体力'),
  87: CURRENCY('laketemple_point', '兑泽积分'),
  88: CURRENCY('amulet_forge_tool', '天工宝具'),
  89: CURRENCY('spirit_exp', '灵兽经验'),
  90: UNSUPPORTED('封神位系统尚未开放'),
  91: CURRENCY('god_list_element', '神性'),
  92: CURRENCY('general_public_exp', '将星录经验'),
  93: CURRENCY('formation_set', '洛书'),
  94: { mode: 'supported', kind: 'DIVINE_SOUL', key: 'divine_soul', label: '圣魂' },
  95: CURRENCY('general_card', '将领卡牌'),
  96: CURRENCY('general_seal', '将印'),
  97: CURRENCY('avatar', '头像'),
  98: CURRENCY('card_lottery_ticket', '将令'),
  99: CURRENCY('ladder_gift', '神赐'),
});

const WALLET_SPECS: Readonly<
  Partial<Record<Extract<OriginalTreasureRewardSpec['type'], 'COPPER' | 'GOLD' | 'SPIRIT' | 'STAMINA' | 'FRIENDSHIP' | 'PLAYER_EXP'>, TreasureSpec>>
> = Object.freeze({
  COPPER: { mode: 'supported', kind: 'COPPER', key: 'copper', label: '铜钱' },
  GOLD: { mode: 'supported', kind: 'GOLD', key: 'gold', label: '金币' },
  SPIRIT: { mode: 'supported', kind: 'SPIRIT', key: 'spirit', label: '灵气' },
  STAMINA: { mode: 'supported', kind: 'STAMINA', key: 'stamina', label: '体力' },
  FRIENDSHIP: { mode: 'supported', kind: 'FRIENDSHIP', key: 'friendship', label: '友情点' },
  PLAYER_EXP: { mode: 'supported', kind: 'PLAYER_EXP', key: 'exp', label: '经验值' },
});

function toWp7TreasureSpec(spec: OriginalTreasureRewardSpec): TreasureSpec {
  if (spec.type === 'PROGRESS') {
    return UNSUPPORTED('只读活动任务进度，不可作为商店交易项');
  }
  if (spec.type === 'CURRENCY') {
    if (spec.currencyId === 'practice') {
      return { mode: 'supported', kind: 'PRACTICE', key: 'practice', label: spec.currencyLabel };
    }
    if (spec.currencyId === 'divine_soul') {
      return {
        mode: 'supported',
        kind: 'DIVINE_SOUL',
        key: 'divine_soul',
        label: spec.currencyLabel,
      };
    }
    return { mode: 'supported', kind: 'CURRENCY', key: spec.currencyId, label: spec.currencyLabel };
  }
  if (spec.type === 'ITEM') {
    return { mode: 'supported', kind: 'ITEM', key: spec.itemId, label: spec.label };
  }
  return WALLET_SPECS[spec.type] ?? UNSUPPORTED('奖励类型尚未映射');
}

const ALL_TREASURE_IDS = new Set(
  [...Object.keys(WP7_LEGACY_TREASURE_SPECS), ...Object.keys(ORIGINAL_TREASURE_REWARD_SPECS)].map(Number),
);

/** 统一原版资源映射（与 WP12/WP16–WP18 共用同一份契约）。 */
export const WP7_TREASURE_SPECS: Readonly<Record<number, TreasureSpec>> = Object.freeze(
  Object.fromEntries(
    [...ALL_TREASURE_IDS].sort((a, b) => a - b).map((id) => {
      const unified = ORIGINAL_TREASURE_REWARD_SPECS[id];
      return [id, unified ? toWp7TreasureSpec(unified) : (WP7_LEGACY_TREASURE_SPECS[id] ?? UNSUPPORTED('未映射'))];
    }),
  ),
) as Readonly<Record<number, TreasureSpec>>;

export type TreasureResolution =
  | { ok: true; grant: Wp7RewardGrant }
  | { ok: false; reason: string };

/** 把统一宝藏映射产物 Wp7RewardGrant 转成协议层 Reward；试炼宝箱与强袭商店共用此唯一转换器。 */
export function rewardGrantToReward(grant: Wp7RewardGrant): Reward {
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
      return { type: 'CURRENCY', amount: grant.amount, currencyId: grant.key, currencyLabel: grant.label };
  }
}

/** 把原版宝藏类型解析为重制版奖励；未映射模板类型明确返回失败原因。 */
export function resolveTreasureReward(treasureType: number, amount: number, param0?: number): TreasureResolution {
  const safeAmount = Math.floor(Number.isFinite(amount) ? amount : 0);
  if (safeAmount <= 0) return { ok: false, reason: '奖励数量必须为正整数' };
  const spec = WP7_TREASURE_SPECS[treasureType];
  if (!spec) return { ok: false, reason: `原版宝藏类型 ${treasureType} 尚未映射到重制版资产` };
  if (spec.mode === 'unsupported') return { ok: false, reason: spec.reason };
  if (treasureType === 91) {
    if (param0 === undefined || !Number.isInteger(param0) || param0 <= 0) {
      return { ok: false, reason: '神性奖励缺少元素类型 param0，无法入账对应元素钱包' };
    }
    return {
      ok: true,
      grant: { kind: spec.kind, key: `god_element:${param0}`, label: `${spec.label}·${param0}`, amount: safeAmount },
    };
  }
  return {
    ok: true,
    grant: { kind: spec.kind, key: spec.key, label: spec.label, amount: safeAmount },
  };
}

/**
 * 资源 / 货币类宝藏类型才可以作为商店或兑换的支付项。
 * Ch.03：装备/护符/法宝/宝石/符石属于「实例奖励」，不是可支付货币，明确拒绝。
 */
export function resolveTreasureCost(treasureType: number, amount: number): TreasureResolution {
  const resolved = resolveTreasureReward(treasureType, amount);
  if (!resolved.ok) return resolved;
  const instanceKind = parseWp10InstanceCurrencyId(resolved.grant.key);
  if (instanceKind) {
    return {
      ok: false,
      reason: `原版资源类型 ${treasureType}（${resolved.grant.label}）是实例类奖励，不可作为货币支付`,
    };
  }
  return resolved;
}

/* -------------------------------------------------------------------------- */
/* 2. 神秘商店资格 / 权重抽取 / 特殊日                                          */
/* -------------------------------------------------------------------------- */

export const MS_PER_DAY = 86_400_000;
export const MYSTERY_DAILY_REFRESH_LIMIT = 5;
export const MYSTERY_STOCK_SIZE = 6;
export const MYSTERY_SPECIAL_STOCK_SIZE = 3;
export const MYSTERY_SPECIAL_CYCLE_DAYS = 210;

export interface MysteryTemplateLike {
  readonly id: number;
  readonly refreshLowerLevel?: number;
  readonly refreshUpperLevel: number;
  readonly lowerVip?: number;
  readonly upperVip: number;
  readonly refreshRatio?: number;
}

export interface MysterySpecialTemplateLike {
  readonly id: number;
  readonly dayOffset: number;
  readonly recommended?: boolean;
}

/** 模板是否对当前等级 / VIP 等级开放（区间语义与原版表一致）。 */
export function isMysteryTemplateEligible(
  template: MysteryTemplateLike,
  level: number,
  vipLevel: number,
): boolean {
  const minLevel = template.refreshLowerLevel && template.refreshLowerLevel > 0 ? template.refreshLowerLevel : 1;
  const maxLevel = template.refreshUpperLevel > 0 ? template.refreshUpperLevel : 110;
  if (level < minLevel || level > maxLevel) return false;
  const minVip = template.lowerVip && template.lowerVip > 0 ? template.lowerVip : 0;
  const maxVip = template.upperVip > 0 ? template.upperVip : 20;
  return vipLevel >= minVip && vipLevel <= maxVip;
}

/**
 * 确定性按权重无放回抽取神秘商店货架（先按 id 升序稳定排序，保证同 seed 同结果）。
 */
export function rollMysteryStock<T extends MysteryTemplateLike>(
  templates: readonly T[],
  level: number,
  vipLevel: number,
  count: number,
  seed: number,
): T[] {
  const pool = templates
    .filter((template) => isMysteryTemplateEligible(template, level, vipLevel))
    .slice()
    .sort((a, b) => a.id - b.id);
  const rng = createSeededRng(seed);
  const picked: T[] = [];
  const target = Math.max(0, Math.floor(count));
  while (picked.length < target && pool.length > 0) {
    const weights = pool.map((template) => Math.max(1, template.refreshRatio ?? 1));
    const total = weights.reduce((sum, value) => sum + value, 0);
    let roll = rng.next() * total;
    let index = 0;
    for (; index < pool.length - 1; index += 1) {
      roll -= weights[index] ?? 0;
      if (roll < 0) break;
    }
    const [chosen] = pool.splice(Math.min(index, pool.length - 1), 1);
    if (chosen) picked.push(chosen);
  }
  return picked;
}

/** 特殊日循环偏移：以 UTC 自然日对 210 天周期取模（与原版 day_offset 15..171 对齐）。 */
export function mysterySpecialDayOffsetForTime(nowMs: number): number {
  return Math.floor(Math.floor(nowMs / MS_PER_DAY) % MYSTERY_SPECIAL_CYCLE_DAYS);
}

export interface MysterySpecialDayLike {
  readonly id: number;
  readonly dayOffset: number;
  readonly type: number;
}

/** 当前 UTC 日期是否命中特殊日；未命中返回 null。 */
export function resolveActiveMysterySpecialDay<T extends MysterySpecialDayLike>(
  days: readonly T[],
  nowMs: number,
): T | null {
  const offset = mysterySpecialDayOffsetForTime(nowMs);
  return days.find((day) => day.dayOffset === offset) ?? null;
}

/** 下一个特殊日（按 dayOffset 向后查找，跨周期回绕）；用于手动开启特殊日。 */
export function resolveNextMysterySpecialDay<T extends MysterySpecialDayLike>(
  days: readonly T[],
  nowMs: number,
): T | null {
  if (days.length === 0) return null;
  const offset = mysterySpecialDayOffsetForTime(nowMs);
  const sorted = days.slice().sort((a, b) => a.dayOffset - b.dayOffset || a.id - b.id);
  return sorted.find((day) => day.dayOffset >= offset) ?? sorted[0] ?? null;
}

/** 给定 dayOffset 的候选特殊商品，按推荐/普通加权确定性抽取。 */
export function rollSpecialStock<T extends MysterySpecialTemplateLike>(
  templates: readonly T[],
  dayOffset: number,
  count: number,
  seed: number,
): T[] {
  const pool = templates
    .filter((template) => template.dayOffset === dayOffset)
    .slice()
    .sort((a, b) => a.id - b.id);
  const rng = createSeededRng(seed);
  const picked: T[] = [];
  const target = Math.max(0, Math.floor(count));
  while (picked.length < target && pool.length > 0) {
    const weights = pool.map((template) => (template.recommended ? 2 : 1));
    const total = weights.reduce((sum, value) => sum + value, 0);
    let roll = rng.next() * total;
    let index = 0;
    for (; index < pool.length - 1; index += 1) {
      roll -= weights[index] ?? 0;
      if (roll < 0) break;
    }
    const [chosen] = pool.splice(Math.min(index, pool.length - 1), 1);
    if (chosen) picked.push(chosen);
  }
  return picked;
}

/* -------------------------------------------------------------------------- */
/* 3. 招财（金币 → 铜钱，每日 VIP 次数 + 暴击）                                 */
/* -------------------------------------------------------------------------- */

export const WEALTH_EXCHANGE_GOLD_COST = 50;
export const WEALTH_EXCHANGE_BASE_COPPER = 100_000;
export const WEALTH_EXCHANGE_BASE_CRIT_CHANCE = 0.2;
export const WEALTH_EXCHANGE_MODE2_CRIT_CHANCE = 0.35;

export interface WealthExchangeOutcome {
  readonly goldCost: number;
  readonly copperGained: number;
  readonly crit: boolean;
  readonly critMultiplier: number;
}

/**
 * 招财结算：金币固定 50，基础铜钱 100,000；暴击率/倍率由 VIP 模板 changegold_mode 决定。
 * 同 seed + 同 mode 永远得到相同暴击结果。
 */
export function calcWealthExchange(seed: number, changeGoldMode: number): WealthExchangeOutcome {
  const rng = createSeededRng(seed);
  const critChance = changeGoldMode >= 2 ? WEALTH_EXCHANGE_MODE2_CRIT_CHANCE : WEALTH_EXCHANGE_BASE_CRIT_CHANCE;
  const crit = rng.next() < critChance;
  const critMultiplier = crit ? (changeGoldMode >= 2 ? 3 : 2) : 1;
  return {
    goldCost: WEALTH_EXCHANGE_GOLD_COST,
    copperGained: WEALTH_EXCHANGE_BASE_COPPER * critMultiplier,
    crit,
    critMultiplier,
  };
}

/* -------------------------------------------------------------------------- */
/* 4. 战魂兑换表查找 / 天神赐宝 / 背包扩容                                      */
/* -------------------------------------------------------------------------- */

export interface PracticeMoneyExchangeLike {
  readonly level: number;
  readonly times: number;
  readonly money: number;
  readonly practice: number;
}

export interface PracticeExchangeLike {
  readonly level: number;
  readonly exp: number;
  readonly practice: number;
  readonly practiceGold: number;
}

/** 按玩家等级取「不超过当前等级的最高档」对应的第 times 次铜钱兑换行。 */
export function resolvePracticeMoneyExchange<T extends PracticeMoneyExchangeLike>(
  rows: readonly T[],
  playerLevel: number,
  times: number,
): T | null {
  const eligible = rows.filter((row) => row.level <= playerLevel);
  if (eligible.length === 0) return null;
  const maxLevel = eligible.reduce((max, row) => Math.max(max, row.level), 0);
  return rows.find((row) => row.level === maxLevel && row.times === times) ?? null;
}

/** 按玩家等级取「不超过当前等级的最高档」经验/金币兑换行（60..110 连续）。 */
export function resolvePracticeExchange<T extends PracticeExchangeLike>(
  rows: readonly T[],
  playerLevel: number,
): T | null {
  const eligible = rows.filter((row) => row.level <= playerLevel);
  if (eligible.length === 0) return null;
  const maxLevel = eligible.reduce((max, row) => Math.max(max, row.level), 0);
  return rows.find((row) => row.level === maxLevel) ?? null;
}

export const PRACTICE_EXCHANGE_DAILY_LIMITS = Object.freeze({
  money: 20,
  exp: 1,
  gold: 10,
});

export const GOD_COLLECT_UNLOCK_LEVEL = 26;

export interface GodYieldLike {
  readonly level: number;
  readonly stone: number;
}

/** 天神赐宝：按玩家等级取不超过当前等级的最高档铭石产量。 */
export function resolveGodYield<T extends GodYieldLike>(rows: readonly T[], playerLevel: number): T | null {
  const eligible = rows.filter((row) => row.level <= playerLevel);
  if (eligible.length === 0) return null;
  const maxLevel = eligible.reduce((max, row) => Math.max(max, row.level), 0);
  return rows.find((row) => row.level === maxLevel) ?? null;
}

export const WP7_DEPOT_BASE_SLOTS = 20;
export const WP7_DEPOT_SLOTS_PER_TIER = 5;

export function calcDepotSlots(purchasedTiers: number): number {
  const tiers = Math.max(0, Math.floor(Number.isFinite(purchasedTiers) ? purchasedTiers : 0));
  return WP7_DEPOT_BASE_SLOTS + tiers * WP7_DEPOT_SLOTS_PER_TIER;
}

/* -------------------------------------------------------------------------- */
/* 5. 回购窗口                                                                  */
/* -------------------------------------------------------------------------- */

export const WP7_BUYBACK_WINDOW_MS = 24 * 60 * 60 * 1000;
/** 回购价 = 原价 60%（卖出返 40%，中间 20% 为折价窗口手续费）。 */
export const WP7_BUYBACK_PRICE_PCT = 60;

export function calcBuybackPrice(basePrice: number, quantity: number): number {
  const safeBase = Math.max(0, Math.floor(Number.isFinite(basePrice) ? basePrice : 0));
  const safeQty = Math.max(1, Math.floor(Number.isFinite(quantity) ? quantity : 1));
  return Math.max(1, Math.ceil((safeBase * safeQty * WP7_BUYBACK_PRICE_PCT) / 100));
}
