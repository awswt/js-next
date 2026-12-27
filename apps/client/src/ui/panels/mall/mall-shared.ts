import type { MallGoodPriceCurrency, Reward } from '@js/shared';
import { formatNumber } from '../../../lib/format';

export const MALL_SURFACE =
  'bg-[linear-gradient(160deg,rgba(19,30,48,0.98),rgba(10,16,28,0.99))] text-[#f3edde]';

export const MALL_CARD =
  'rounded-lg border border-[rgba(236,217,173,0.22)] bg-[rgba(22,34,54,0.78)]';

export const MALL_PRIMARY_BTN =
  'inline-flex min-h-[36px] items-center justify-center gap-1 rounded-md bg-[linear-gradient(180deg,#f7e5b6,#d9b56f)] px-3 text-[12px] font-bold text-[#2a1c06] transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45';

export const MALL_GHOST_BTN =
  'inline-flex min-h-[36px] items-center justify-center gap-1 rounded-md border border-[rgba(236,217,173,0.3)] bg-[rgba(14,22,38,0.72)] px-3 text-[12px] font-semibold text-[#f3edde] transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45';

export const CURRENCY_LABEL: Record<MallGoodPriceCurrency, string> = {
  gold: '金币',
  copper: '铜钱',
  spirit: '灵气',
  friendship: '友情点',
  rmb: '人民币',
};

/** 礼包定价文案：人民币直购价以「分」入库，展示统一为 ¥x.xx。 */
export function formatMallPrice(currency: MallGoodPriceCurrency, price: number): string {
  if (currency === 'rmb') return `¥${(price / 100).toFixed(2)}`;
  return `${formatNumber(price)} ${CURRENCY_LABEL[currency]}`;
}

const REWARD_LABEL: Record<string, string> = {
  COPPER: '铜钱',
  GOLD: '金币',
  SPIRIT: '灵气',
  STAMINA: '体力',
  FRIENDSHIP: '友情点',
  PLAYER_EXP: '经验',
  VIP_GROWTH: '仙缘成长',
  ITEM: '道具',
  HERO: '武将',
};

export function formatRewardBrief(reward: Reward): string {
  const label = REWARD_LABEL[reward.type] ?? reward.type;
  return `${label} ×${formatNumber(reward.amount)}`;
}

export function formatRewardList(rewards: readonly Reward[]): string {
  return rewards.map(formatRewardBrief).join(' · ');
}

export function formatTimeShort(ms: number): string {
  const d = new Date(ms);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export const LIMIT_CYCLE_LABEL: Record<string, string> = {
  daily: '日限',
  weekly: '周限',
  lifetime: '终生限',
  none: '不限购',
};

export const CATEGORY_LABEL: Record<string, string> = {
  all: '全部礼包',
  daily_boost: '每日提升',
  growth: '成长助力',
  limited: '限时特惠',
  privilege: '特权专属',
};
