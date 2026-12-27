import type {
  CdkRewardItem,
  MallGoodPriceCurrency,
  MallGoodsCategory,
  P97LimitedShopItemView,
  Reward,
  Wp7RewardGrantView,
  Wp7ShopOfferView,
} from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { resolveItemIcon } from '../../../lib/p7-assets';
import type { ItemQuality, RewardDisplayItem } from '../../kit';

/** 万宝天阁美术资源前缀（由用户通过本地审图服务同步，加载失败时平滑退化）。 */
export const MALL_ASSET_BASE = '/assets/ui/redesign/mall';

/** 主推橱窗 2.5D 三平面视差层。 */
export const MALL_HERO_LAYERS = {
  scene: `${MALL_ASSET_BASE}/mall_hero_scene.webp`,
  mid: `${MALL_ASSET_BASE}/mall_hero_mid.webp`,
  near: `${MALL_ASSET_BASE}/mall_hero_near.webp`,
} as const;

/** 无图礼匣按分类映射的实体器物图。 */
export const PACK_IMAGE_BY_CATEGORY: Readonly<Record<MallGoodsCategory, string>> = {
  daily_boost: `${MALL_ASSET_BASE}/pack_daily_pouch.webp`,
  growth: `${MALL_ASSET_BASE}/pack_growth_case.webp`,
  limited: `${MALL_ASSET_BASE}/pack_limited_relic.webp`,
  privilege: `${MALL_ASSET_BASE}/pack_growth_case.webp`,
};

/** 灵玉宝库 6 档递增器物插画。 */
export const VAULT_TIER_IMAGES: readonly string[] = [
  `${MALL_ASSET_BASE}/tier_01_coins.webp`,
  `${MALL_ASSET_BASE}/tier_02_jade_dish.webp`,
  `${MALL_ASSET_BASE}/tier_03_porcelain_box.webp`,
  `${MALL_ASSET_BASE}/tier_04_crimson_chest.webp`,
  `${MALL_ASSET_BASE}/tier_05_treasure_bowl.webp`,
  `${MALL_ASSET_BASE}/tier_06_dragon_vault.webp`,
];

/** 3 枚竖立实体特权玉牌。 */
export const PRIVILEGE_CARD_IMAGES = {
  weekly: `${MALL_ASSET_BASE}/card_weekly_jade.webp`,
  monthly: `${MALL_ASSET_BASE}/card_monthly_gold.webp`,
  lifetime: `${MALL_ASSET_BASE}/card_lifetime_dragon.webp`,
} as const;

export const CURRENCY_LABEL: Readonly<Record<MallGoodPriceCurrency, string>> = {
  gold: '元宝',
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

export const REWARD_TYPE_LABEL: Readonly<Record<string, string>> = {
  COPPER: '铜钱',
  GOLD: '元宝',
  SPIRIT: '灵气',
  STAMINA: '体力',
  FRIENDSHIP: '友情点',
  PLAYER_EXP: '主公经验',
  HERO_EXP: '武将经验',
  VIP_GROWTH: '仙缘成长',
  ITEM: '道具',
  CURRENCY: '资源',
};

export const LIMIT_CYCLE_LABEL: Readonly<Record<string, string>> = {
  daily: '今日限购',
  weekly: '本周限购',
  lifetime: '终生限购',
  none: '不限购',
};

export const GOOD_CATEGORY_LABEL: Readonly<Record<'all' | MallGoodsCategory, string>> = {
  all: '全部礼匣',
  daily_boost: '每日补给',
  growth: '成长助力',
  limited: '限时珍藏',
  privilege: '特权专属',
};

/** 象牙卷轴内统一辅助按钮（严格 >= 44×44px，禁用通用全属性过渡）。 */
export const SCROLL_GHOST_BTN =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-[10px] border border-[rgba(168,134,72,0.42)] bg-[#efe7d4] px-3.5 text-[13px] font-semibold text-[#232938] transition-[background-color,border-color,transform,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#9a6c1c] hover:bg-[#e5d9be] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none';

/** 朱砂印章主按钮（统一 >= 44×44px，配宣纸白字）。 */
export const SCROLL_SEAL_BTN =
  'seal-cta inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-[10px] px-4 text-[14px] font-bold transition-[transform,filter,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none';

export function goodCategoryToQuality(category: MallGoodsCategory): ItemQuality {
  switch (category) {
    case 'daily_boost':
      return 'BLUE';
    case 'growth':
      return 'GOLD';
    case 'limited':
      return 'RED';
    case 'privilege':
      return 'GOD';
  }
}

export function wp7QualityToItemQuality(quality?: number): ItemQuality {
  if (!quality || quality <= 2) return 'BLUE';
  if (quality === 3) return 'PURPLE';
  if (quality === 4) return 'GOLD';
  if (quality === 5) return 'RED';
  return 'GOD';
}

export function rewardTypeToQuality(type?: string): ItemQuality {
  switch (type) {
    case 'GOLD':
    case 'VIP_GROWTH':
      return 'GOLD';
    case 'DIVINE_SOUL':
      return 'RED';
    case 'SPIRIT':
    case 'PRACTICE':
      return 'PURPLE';
    case 'STAMINA':
    case 'COPPER':
      return 'BLUE';
    default:
      return 'GOLD';
  }
}

/** 仅当存在真实精准道具图标时返回 URL，避免无图条目全部退化为同一默认图标。 */
export function resolveExactItemUrl(itemId: string | number | null | undefined): string | undefined {
  if (itemId === null || itemId === undefined || itemId === '') return undefined;
  const resolved = resolveItemIcon(itemId);
  return resolved.isFallback ? undefined : resolved.url;
}

export function resolveOfferImage(offer: Wp7ShopOfferView): string | undefined {
  const fromIcon = resolveExactItemUrl(offer.icon);
  if (fromIcon) return fromIcon;
  const firstItemReward = offer.rewards.find((reward) => reward.kind === 'ITEM');
  if (firstItemReward) {
    const fromReward = resolveExactItemUrl(firstItemReward.key);
    if (fromReward) return fromReward;
  }
  if (offer.shopType === 'mystery' || offer.shopType === 'exchange') {
    return PACK_IMAGE_BY_CATEGORY.limited;
  }
  if (offer.shopType === 'diamond' || offer.shopType === 'vip_daily') {
    return PACK_IMAGE_BY_CATEGORY.growth;
  }
  return PACK_IMAGE_BY_CATEGORY.daily_boost;
}

export function resolveLimitedItemImage(item: P97LimitedShopItemView): string | undefined {
  if (item.reward?.kind === 'ITEM') {
    const exact = resolveExactItemUrl(item.reward.key);
    if (exact) return exact;
  }
  return PACK_IMAGE_BY_CATEGORY.limited;
}

export function rewardToDisplayItem(reward: Reward, index = 0): RewardDisplayItem {
  const label =
    reward.type === 'CURRENCY'
      ? (reward.currencyLabel ?? REWARD_TYPE_LABEL.CURRENCY ?? '资源')
      : (REWARD_TYPE_LABEL[reward.type] ?? reward.type);
  const imageSrc = reward.type === 'ITEM' ? resolveExactItemUrl(reward.itemId) : undefined;
  return {
    key: `${reward.type}-${reward.itemId ?? reward.currencyId ?? index}-${index}`,
    label,
    quantity: reward.amount,
    quality: rewardTypeToQuality(reward.type),
    type: reward.type,
    ...(imageSrc ? { imageSrc } : {}),
  };
}

export function normalizeMallLabel(raw: string): string {
  return raw
    .replace(/金币/g, '元宝')
    .replace(/原版资源\s*#\d+/g, '天工珍宝')
    .trim();
}

export function cleanOfferDisplayName(raw: string): string {
  const cleaned = normalizeMallLabel(raw)
    .replace(/^(?:限时特惠|神秘商品|特殊日限定)\s*[·・]\s*/, '')
    .trim();
  return cleaned || normalizeMallLabel(raw);
}

export function parseOfferOriginalPrice(desc?: string): {
  originalPriceLabel?: string;
  cleanSubtitle?: string;
} {
  if (!desc) return {};
  const normalized = normalizeMallLabel(desc);
  const match = normalized.match(/原价\s*(\d+(?:,\d+)*)/);
  const originalNum = match ? Number(match[1]!.replace(/,/g, '')) : null;
  const originalPriceLabel =
    originalNum && Number.isFinite(originalNum) ? `原价 ${formatNumber(originalNum)}` : undefined;
  const stripped = normalized
    .replace(/原价\s*\d+(?:,\d+)*/g, '')
    .replace(/今日限购\s*\d+\s*次/g, '')
    .replace(/^[·・\s，,]+|[·・\s，,]+$/g, '')
    .replace(/[·・]\s*[·・]/g, '·')
    .trim();
  return {
    ...(originalPriceLabel ? { originalPriceLabel } : {}),
    ...(stripped ? { cleanSubtitle: stripped } : {}),
  };
}

export function grantToDisplayItem(grant: Wp7RewardGrantView, index = 0): RewardDisplayItem {
  const imageSrc = grant.kind === 'ITEM' ? resolveExactItemUrl(grant.key) : undefined;
  return {
    key: `${grant.kind}-${grant.key}-${index}`,
    label: normalizeMallLabel(grant.label),
    quantity: grant.amount,
    quality: rewardTypeToQuality(grant.kind),
    type: grant.kind,
    ...(imageSrc ? { imageSrc } : {}),
  };
}

export function cdkRewardToDisplayItem(reward: CdkRewardItem, index = 0): RewardDisplayItem {
  const imageSrc = reward.type === 'ITEM' ? resolveExactItemUrl(reward.itemId) : undefined;
  return {
    key: `${reward.type}-${reward.itemId ?? index}-${index}`,
    label: normalizeMallLabel(reward.label),
    quantity: reward.amount,
    quality: rewardTypeToQuality(reward.type),
    type: reward.type,
    ...(imageSrc ? { imageSrc } : {}),
  };
}

export function formatGrantBrief(grant: Wp7RewardGrantView): string {
  return `${normalizeMallLabel(grant.label)} ×${formatNumber(grant.amount)}`;
}

export function formatCostOption(option: readonly Wp7RewardGrantView[]): string {
  return option.map(formatGrantBrief).join(' + ');
}

export function formatRewardsSummary(grants: readonly Wp7RewardGrantView[]): string {
  return grants.map(formatGrantBrief).join(' · ');
}

export function formatCountdownClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':');
}

export function formatTimeCompact(ms: number): string {
  const date = new Date(ms);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
}

/** 仅识别后端明确标注为暂未接入/缺模板的不可购条目并静默隐藏，保留等级/限购等正常商品。 */
const UNALIGNED_REASON_RE =
  /缺少宝藏类型|缺少支付货币类型|无法映射|暂不可入账|未对齐|未映射|尚未对齐|尚未接入/;

export function isOfferClean(offer: Wp7ShopOfferView): boolean {
  if (offer.available) return true;
  if (!offer.unavailableReason) return true;
  return !UNALIGNED_REASON_RE.test(offer.unavailableReason);
}

export function isLimitedItemClean(item: P97LimitedShopItemView): boolean {
  if (item.reward === null) return false;
  if (item.unavailableReason && UNALIGNED_REASON_RE.test(item.unavailableReason)) return false;
  return true;
}

export function buildOfferQuotaLabel(offer: Wp7ShopOfferView): string | undefined {
  if (offer.dailyLimit !== null) {
    return `今日 ${offer.purchasedToday}/${offer.dailyLimit}`;
  }
  if (offer.requiredLevel && offer.requiredLevel > 1) {
    return `需 Lv.${offer.requiredLevel}`;
  }
  if (offer.requiredVipLevel && offer.requiredVipLevel > 0) {
    return `需 VIP ${offer.requiredVipLevel}`;
  }
  return undefined;
}
