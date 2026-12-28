/**
 * Wave 6C · T6C-2 商店黑市货架（万宝天阁 · 行商兑换 · 神秘商店页签内）。
 *
 * - 黑市由服务端在商店刷新时按配置（data/tables/seed/wave6c-patrol.json 的 blackMarket）确定性产出：
 *   折扣价（offer.cost）、原价（offer.originalCost）、限购（stockLimit/purchased/remaining/soldOut）全部以
 *   服务端返回的 blackMarket 状态为准，前端只做展示与发起购买意图。
 * - 配置缺失或 blackMarket 未返回时不渲染本货架（fail-closed，保持既有商店行为）。
 * - 不引入新依赖；WebView110 兼容（无 table 布局 / color-mix / :has / dvh）。
 */
import type { ReactNode } from 'react';
import type {
  Wave6cBlackMarketOffer,
  Wave6cBlackMarketState,
  Wp7ShopOfferView,
} from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { TreasureCard } from '../../kit';
import {
  cleanOfferDisplayName,
  formatCostOption,
  formatRewardsSummary,
  isOfferClean,
  resolveOfferImage,
  wp7QualityToItemQuality,
} from './mall-v2-shared';

export interface BlackMarketOfferActionState {
  /** 折后实付（如 `铜钱 80`） */
  priceLabel: string;
  /** 原价划线（如 `原价 铜钱 100`） */
  originalPriceLabel: string;
  /** 折数印章（如 `8 折`） */
  discountLabel: string;
  /** 限购进度（如 `黑市限购 1/2（剩余 1）`） */
  quotaLabel: string;
  /** 印章按钮文案 */
  actionLabel: string;
  disabled: boolean;
  soldOut: boolean;
}

/**
 * 推导黑市商品展示与可购态。
 * - 折扣按配置 discountRate 换算折数（0.8 → `8 折`），实付/原价均为服务端核算结果。
 * - 售罄（soldOut 或 remaining<=0）禁用并显示「已售罄」。
 */
export function resolveBlackMarketOfferAction(
  offer: Wave6cBlackMarketOffer,
  opts: { busy: boolean },
): BlackMarketOfferActionState {
  const discountPercent = Math.round(offer.discountRate * 100);
  const zheRaw = Math.round(discountPercent / 10 * 10) / 10;
  const discountLabel = `${zheRaw} 折`;
  const priceLabel = formatCostOption(offer.cost);
  const originalPriceLabel = `原价 ${formatCostOption(offer.originalCost)}`;
  const quotaLabel = `黑市限购 ${offer.purchased}/${offer.stockLimit}（剩余 ${offer.remaining}）`;
  const soldOut = offer.soldOut || offer.remaining <= 0;
  const actionLabel = soldOut ? '已售罄' : opts.busy ? '请购中…' : priceLabel;
  return {
    priceLabel,
    originalPriceLabel,
    discountLabel,
    quotaLabel,
    actionLabel,
    disabled: soldOut || opts.busy,
    soldOut,
  };
}

/**
 * 将黑市折扣商品映射为商店通用报价视图（Wp7ShopOfferView），
 * 复用既有请购确认窗与 handleBuyWp7Offer('mystery', ...) 的购买链路（offerId 带 `black:` 前缀，服务端按折扣价结算）。
 */
export function blackMarketOfferToShopOffer(offer: Wave6cBlackMarketOffer): Wp7ShopOfferView {
  return {
    offerId: offer.offerId,
    shopType: 'mystery',
    name: offer.name,
    description: offer.description,
    rewards: offer.rewards.map((grant) => ({ ...grant })),
    costOptions: [offer.cost.map((grant) => ({ ...grant }))],
    available: !offer.soldOut,
    ...(offer.soldOut ? { unavailableReason: '已售罄' } : {}),
    dailyLimit: offer.stockLimit,
    purchasedToday: offer.purchased,
    remainingToday: offer.remaining,
    templateId: offer.templateId,
  };
}

export interface BlackMarketShelfProps {
  state: Wave6cBlackMarketState;
  /** 当前进行中的操作键（与 handleBuyWp7Offer 的 `buy:${offerId}` 对应） */
  busyKey: string | null;
  /** 点击可购商品：进入既有请购确认窗 */
  onSelectOffer: (shopType: 'mystery', offer: Wp7ShopOfferView) => void;
  /** 可选：图片缺失时的图标渲染（复用面板既有图标选择） */
  renderFallbackIcon?: (name: string) => ReactNode;
}

export function BlackMarketShelf({
  state,
  busyKey,
  onSelectOffer,
  renderFallbackIcon,
}: BlackMarketShelfProps) {
  const discountPercent = Math.round(state.discountRate * 100);
  const zheRaw = Math.round(discountPercent / 10 * 10) / 10;
  // 黑市商品先映射为商店通用视图再走既有货架清洁规则（过滤无效文案/占位描述）
  const offers = state.offers
    .map((offer) => ({ offer, viewOffer: blackMarketOfferToShopOffer(offer) }))
    .filter(({ viewOffer }) => isOfferClean(viewOffer));
  return (
    <div
      className="mb-2 rounded-[10px] border border-[rgba(168,134,72,0.42)] bg-[#f4ead2] p-2"
      data-testid="shop-black-market"
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <h4 className="font-display text-[13px] font-semibold text-[#7c5312]">
          黑市 · 限时折扣
        </h4>
        <span className="text-[11px] text-[#5d6475]" data-testid="shop-black-market-meta">
          {state.active
            ? `${zheRaw} 折 · 每件限购 ${state.stockLimit} 件 · 第 ${state.refreshCount} 批`
            : '本批黑市未开市'}
        </span>
      </div>
      {offers.length === 0 ? (
        <div
          className="scroll-tray rounded-[8px] px-3 py-4 text-center text-[12px] text-[#5d6475]"
          data-testid="shop-black-market-empty"
        >
          {state.active ? '本批黑市货架已空。' : '本批未触发黑市，刷新行商后再来看看。'}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {offers.map(({ offer, viewOffer }) => {
            const action = resolveBlackMarketOfferAction(offer, {
              busy: busyKey === `buy:${offer.offerId}`,
            });
            const displayName = cleanOfferDisplayName(offer.name);
            const imageSrc = resolveOfferImage(viewOffer);
            return (
              <TreasureCard
                key={offer.offerId}
                testId={`shop-black-market-offer-${offer.stockId}`}
                name={displayName}
                subtitle={formatRewardsSummary(offer.rewards)}
                {...(renderFallbackIcon ? { fallbackIcon: renderFallbackIcon(displayName) } : {})}
                {...(imageSrc ? { imageSrc } : {})}
                quality={wp7QualityToItemQuality(undefined)}
                sealText={action.discountLabel}
                priceLabel={action.priceLabel}
                originalPriceLabel={action.originalPriceLabel}
                quotaLabel={action.quotaLabel}
                actionLabel={action.actionLabel}
                disabled={busyKey !== null || action.disabled}
                onAction={() => onSelectOffer('mystery', viewOffer)}
              />
            );
          })}
        </div>
      )}
      <p className="mt-1.5 text-[11px] leading-4 text-[#5d6475]">
        黑市折扣与限购由服务端按刷新批次确定性结算，售罄后本批不可再购；折扣商品实付为黑市折扣价。
      </p>
    </div>
  );
}
