/**
 * 仙缘（VIP）成长值阈值、等级计算、权益清单与免费里程碑/每日福利（前后端共享单一数据源）。
 *
 * 约定（Phase 9 WP6 + Sprint 5）：
 * - 成长值仅来源于每日签到与官方兑换码，提供免费等级里程碑礼包与每日免费福利，严禁任何充值/支付逻辑。
 * - 尚未实装的权益条目诚实标注 previewOnly，不伪造未实装的数值加成。
 */
import type { RewardType } from '../types/enums.js';

/** VIP 0..10 所需累计仙缘成长值阈值。 */
export const VIP_GROWTH_THRESHOLDS = Object.freeze([
  0, // VIP 0
  100, // VIP 1
  300, // VIP 2
  600, // VIP 3
  1000, // VIP 4
  1500, // VIP 5
  2100, // VIP 6
  2800, // VIP 7
  3600, // VIP 8
  4500, // VIP 9
  5500, // VIP 10
] as const);

export const MAX_VIP_LEVEL = VIP_GROWTH_THRESHOLDS.length - 1;

export const REWARD_TYPE_LABELS: Readonly<Record<RewardType, string>> = Object.freeze({
  COPPER: '铜钱',
  GOLD: '金币',
  SPIRIT: '灵气',
  STAMINA: '粮草',
  FRIENDSHIP: '友情点',
  PLAYER_EXP: '主角经验',
  HERO_EXP: '武将经验',
  ITEM: '道具',
  CURRENCY: '珍宝资源',
  VIP_GROWTH: '仙缘成长值',
});

export function calcVipLevelFromGrowth(growth: number): number {
  const safeGrowth = Number.isFinite(growth) ? Math.max(0, Math.floor(growth)) : 0;
  let level = 0;
  for (let i = 1; i < VIP_GROWTH_THRESHOLDS.length; i += 1) {
    const threshold = VIP_GROWTH_THRESHOLDS[i];
    if (threshold !== undefined && safeGrowth >= threshold) {
      level = i;
    } else {
      break;
    }
  }
  return level;
}

export function getVipGrowthFloorForLevel(level: number): number {
  const clamped = Math.min(MAX_VIP_LEVEL, Math.max(0, Math.floor(Number.isFinite(level) ? level : 0)));
  return VIP_GROWTH_THRESHOLDS[clamped] ?? 0;
}

export function calcVipNextLevelGrowth(level: number): number | null {
  const safeLevel = Math.max(0, Math.floor(Number.isFinite(level) ? level : 0));
  if (safeLevel >= MAX_VIP_LEVEL) return null;
  return VIP_GROWTH_THRESHOLDS[safeLevel + 1] ?? null;
}

export interface VipProgressSnapshot {
  level: number;
  growth: number;
  currentLevelGrowth: number;
  nextLevelGrowth: number | null;
  progressPct: number;
}

export function calcVipProgress(growth: number, minLevel = 0): VipProgressSnapshot {
  const safeGrowth = Number.isFinite(growth) ? Math.max(0, Math.floor(growth)) : 0;
  const computedLevel = calcVipLevelFromGrowth(safeGrowth);
  const level = Math.min(MAX_VIP_LEVEL, Math.max(computedLevel, Math.max(0, Math.floor(minLevel))));
  const currentLevelGrowth = getVipGrowthFloorForLevel(level);
  const nextLevelGrowth = calcVipNextLevelGrowth(level);

  let progressPct = 100;
  if (nextLevelGrowth !== null) {
    const span = Math.max(1, nextLevelGrowth - currentLevelGrowth);
    const gained = Math.max(0, safeGrowth - currentLevelGrowth);
    progressPct = Math.min(100, Math.max(0, Math.floor((gained / span) * 100)));
  }

  return {
    level,
    growth: safeGrowth,
    currentLevelGrowth,
    nextLevelGrowth,
    progressPct,
  };
}

export interface VipBenefitDefinition {
  readonly id: string;
  readonly title: string;
  readonly desc: string;
  readonly requiredLevel: number;
  readonly previewOnly: boolean;
}

/** v1 仙缘权益展示清单（诚实区分已生效展示项与后续版本预告项）。 */
export const VIP_BENEFIT_DEFINITIONS: readonly VipBenefitDefinition[] = Object.freeze([
  Object.freeze({
    id: 'vip1_emblem',
    title: '仙缘尊享徽章',
    desc: '角色中心展示 VIP 仙缘徽章与成长进度条',
    requiredLevel: 1,
    previewOnly: false,
  }),
  Object.freeze({
    id: 'vip2_checkin_bonus',
    title: '每日签到灵气增幅',
    desc: '每日签到额外附赠灵气资源，助力星灵修炼',
    requiredLevel: 2,
    previewOnly: true,
  }),
  Object.freeze({
    id: 'vip3_offline_cap',
    title: '云城离线收益延时',
    desc: '主城建筑离线挂机产出上限延长至 16 小时',
    requiredLevel: 3,
    previewOnly: true,
  }),
  Object.freeze({
    id: 'vip5_arena_attempts',
    title: '论剑台每日挑战扩容',
    desc: '每日免费论剑台挑战次数额外增加 2 次',
    requiredLevel: 5,
    previewOnly: true,
  }),
  Object.freeze({
    id: 'vip7_tower_sweep',
    title: '镇妖塔快速扫荡',
    desc: '已通关镇妖塔层数支持一键快速扫荡结算',
    requiredLevel: 7,
    previewOnly: true,
  }),
  Object.freeze({
    id: 'vip10_title',
    title: '九霄仙尊限定称号',
    desc: '解锁九霄仙尊专属称号与浮空城主城光环',
    requiredLevel: 10,
    previewOnly: true,
  }),
]);

export interface VipGiftRewardItem {
  readonly type: RewardType;
  readonly itemId?: string;
  readonly label: string;
  readonly amount: number;
}

export interface VipLevelGiftDef {
  readonly level: number;
  readonly rewards: readonly VipGiftRewardItem[];
}

export interface VipDailyGiftDef {
  readonly level: number;
  readonly rewards: readonly VipGiftRewardItem[];
}

/** VIP 1..10 一次性等级里程碑礼包（仅随仙缘等级免费领取，无任何充值/购买逻辑）。 */
export const VIP_LEVEL_GIFTS: readonly VipLevelGiftDef[] = Object.freeze([
  Object.freeze({
    level: 1,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 15000 }),
      Object.freeze({ type: 'SPIRIT', label: '灵气', amount: 1200 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 100 }),
    ]),
  }),
  Object.freeze({
    level: 2,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 30000 }),
      Object.freeze({ type: 'SPIRIT', label: '灵气', amount: 2500 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 200 }),
    ]),
  }),
  Object.freeze({
    level: 3,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 50000 }),
      Object.freeze({ type: 'SPIRIT', label: '灵气', amount: 4000 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 350 }),
    ]),
  }),
  Object.freeze({
    level: 4,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 80000 }),
      Object.freeze({ type: 'SPIRIT', label: '灵气', amount: 6500 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 500 }),
    ]),
  }),
  Object.freeze({
    level: 5,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 120000 }),
      Object.freeze({ type: 'SPIRIT', label: '灵气', amount: 10000 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 800 }),
    ]),
  }),
  Object.freeze({
    level: 6,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 160000 }),
      Object.freeze({ type: 'SPIRIT', label: '灵气', amount: 14000 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 1100 }),
    ]),
  }),
  Object.freeze({
    level: 7,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 220000 }),
      Object.freeze({ type: 'SPIRIT', label: '灵气', amount: 20000 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 1500 }),
    ]),
  }),
  Object.freeze({
    level: 8,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 300000 }),
      Object.freeze({ type: 'SPIRIT', label: '灵气', amount: 28000 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 2000 }),
    ]),
  }),
  Object.freeze({
    level: 9,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 400000 }),
      Object.freeze({ type: 'SPIRIT', label: '灵气', amount: 38000 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 2500 }),
    ]),
  }),
  Object.freeze({
    level: 10,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 550000 }),
      Object.freeze({ type: 'SPIRIT', label: '灵气', amount: 50000 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 3500 }),
    ]),
  }),
]);

/** VIP 1..10 每日免费仙缘福利（按 UTC 自然日每日可领 1 次）。 */
export const VIP_DAILY_GIFTS: readonly VipDailyGiftDef[] = Object.freeze([
  Object.freeze({
    level: 1,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 6000 }),
      Object.freeze({ type: 'STAMINA', label: '粮草', amount: 30 }),
    ]),
  }),
  Object.freeze({
    level: 2,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 10000 }),
      Object.freeze({ type: 'STAMINA', label: '粮草', amount: 40 }),
      Object.freeze({ type: 'SPIRIT', label: '灵气', amount: 500 }),
    ]),
  }),
  Object.freeze({
    level: 3,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 16000 }),
      Object.freeze({ type: 'STAMINA', label: '粮草', amount: 50 }),
      Object.freeze({ type: 'SPIRIT', label: '灵气', amount: 900 }),
    ]),
  }),
  Object.freeze({
    level: 4,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 24000 }),
      Object.freeze({ type: 'STAMINA', label: '粮草', amount: 60 }),
      Object.freeze({ type: 'SPIRIT', label: '灵气', amount: 1400 }),
    ]),
  }),
  Object.freeze({
    level: 5,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 35000 }),
      Object.freeze({ type: 'STAMINA', label: '粮草', amount: 75 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 60 }),
    ]),
  }),
  Object.freeze({
    level: 6,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 48000 }),
      Object.freeze({ type: 'STAMINA', label: '粮草', amount: 90 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 90 }),
    ]),
  }),
  Object.freeze({
    level: 7,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 65000 }),
      Object.freeze({ type: 'STAMINA', label: '粮草', amount: 110 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 120 }),
    ]),
  }),
  Object.freeze({
    level: 8,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 85000 }),
      Object.freeze({ type: 'STAMINA', label: '粮草', amount: 130 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 160 }),
    ]),
  }),
  Object.freeze({
    level: 9,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 110000 }),
      Object.freeze({ type: 'STAMINA', label: '粮草', amount: 150 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 200 }),
    ]),
  }),
  Object.freeze({
    level: 10,
    rewards: Object.freeze([
      Object.freeze({ type: 'COPPER', label: '铜钱', amount: 150000 }),
      Object.freeze({ type: 'STAMINA', label: '粮草', amount: 180 }),
      Object.freeze({ type: 'GOLD', label: '金币', amount: 260 }),
    ]),
  }),
]);

export function getVipLevelGift(level: number): VipLevelGiftDef | null {
  return VIP_LEVEL_GIFTS.find((g) => g.level === level) ?? null;
}

export function getVipDailyGift(level: number): VipDailyGiftDef | null {
  if (level < 1) return null;
  const exact = VIP_DAILY_GIFTS.find((g) => g.level === level);
  if (exact) return exact;
  return VIP_DAILY_GIFTS[VIP_DAILY_GIFTS.length - 1] ?? null;
}

export interface VipLevelGiftSummary {
  level: number;
  rewards: Array<{ type: RewardType; itemId?: string; label: string; amount: number }>;
  unlocked: boolean;
  claimed: boolean;
}

export interface VipDailyGiftSummary {
  level: number;
  rewards: Array<{ type: RewardType; itemId?: string; label: string; amount: number }>;
  claimedToday: boolean;
}

export interface VipMeSummary {
  level: number;
  growth: number;
  nextLevelGrowth: number | null;
  progressPct: number;
  benefits: Array<{
    id: string;
    title: string;
    desc: string;
    requiredLevel: number;
    active: boolean;
    previewOnly: boolean;
  }>;
  claimedLevelGifts: number[];
  dailyClaimedToday: boolean;
  levelGifts: VipLevelGiftSummary[];
  dailyGift: VipDailyGiftSummary | null;
}

export function buildVipGiftsProjection(
  level: number,
  claimedLevelGifts: readonly number[] = [],
  dailyClaimedToday = false,
): {
  claimedLevelGifts: number[];
  dailyClaimedToday: boolean;
  levelGifts: VipLevelGiftSummary[];
  dailyGift: VipDailyGiftSummary | null;
} {
  const claimedSet = new Set(claimedLevelGifts);
  const levelGifts: VipLevelGiftSummary[] = VIP_LEVEL_GIFTS.map((gift) => ({
    level: gift.level,
    rewards: gift.rewards.map((r) => ({ ...r })),
    unlocked: level >= gift.level,
    claimed: claimedSet.has(gift.level),
  }));
  const dailyDef = getVipDailyGift(level);
  const dailyGift: VipDailyGiftSummary | null = dailyDef
    ? {
        level: dailyDef.level,
        rewards: dailyDef.rewards.map((r) => ({ ...r })),
        claimedToday: dailyClaimedToday,
      }
    : null;
  return {
    claimedLevelGifts: Array.from(claimedSet).sort((a, b) => a - b),
    dailyClaimedToday,
    levelGifts,
    dailyGift,
  };
}

export function buildVipMeSummary(
  growth: number,
  minLevel = 0,
  claimedLevelGifts: readonly number[] = [],
  dailyClaimedToday = false,
): VipMeSummary {
  const progress = calcVipProgress(growth, minLevel);
  const gifts = buildVipGiftsProjection(progress.level, claimedLevelGifts, dailyClaimedToday);
  return {
    level: progress.level,
    growth: progress.growth,
    nextLevelGrowth: progress.nextLevelGrowth,
    progressPct: progress.progressPct,
    benefits: VIP_BENEFIT_DEFINITIONS.map((item) => ({
      id: item.id,
      title: item.title,
      desc: item.desc,
      requiredLevel: item.requiredLevel,
      active: progress.level >= item.requiredLevel,
      previewOnly: item.previewOnly,
    })),
    ...gifts,
  };
}
