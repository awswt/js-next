import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Coins, Gem, Gift, Sparkles, X } from 'lucide-react';
import type { MallGoodView, MallGoodsCategory, MallOverviewResponse } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { resolvePublicAssetUrl } from '../../../net/endpoints';
import {
  ParallaxStage,
  QuantityStepper,
  RewardIconRow,
  ScrollSheet,
  TreasureCard,
} from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import {
  CURRENCY_LABEL,
  GOOD_CATEGORY_LABEL,
  LIMIT_CYCLE_LABEL,
  MALL_HERO_LAYERS,
  PACK_IMAGE_BY_CATEGORY,
  SCROLL_GHOST_BTN,
  SCROLL_SEAL_BTN,
  goodCategoryToQuality,
  rewardToDisplayItem,
} from './mall-v2-shared';

const CATEGORIES: ReadonlyArray<'all' | MallGoodsCategory> = [
  'all',
  'daily_boost',
  'growth',
  'limited',
  'privilege',
];

export interface MallFeaturedViewProps {
  overview: MallOverviewResponse;
  busyKey: string | null;
  onBuy: (good: MallGoodView, quantity: number) => void;
  onJumpTab: (tab: 'limited' | 'privilege' | 'vault') => void;
}

export function MallFeaturedView({
  overview,
  busyKey,
  onBuy,
  onJumpTab,
}: MallFeaturedViewProps) {
  const [category, setCategory] = useState<'all' | MallGoodsCategory>('all');
  const [selectedGood, setSelectedGood] = useState<MallGoodView | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [modalImgFailed, setModalImgFailed] = useState(false);

  const visibleGoods = useMemo(
    () =>
      overview.goods
        .filter((good) => good.enabled && (category === 'all' ? true : good.category === category))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [category, overview.goods],
  );

  const readWallet = (currency: MallGoodView['priceCurrency']) => overview.wallet[currency] ?? 0;

  const openConfirm = (good: MallGoodView) => {
    setSelectedGood(good);
    setQuantity(1);
    setModalImgFailed(false);
  };

  useEffect(() => {
    if (!selectedGood) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedGood(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedGood]);

  const maxBuyQty = useMemo(() => {
    if (!selectedGood) return 1;
    const balance = readWallet(selectedGood.priceCurrency);
    const affordableQty = Math.floor(balance / Math.max(1, selectedGood.price));
    const quotaCap = selectedGood.remainingCount === null ? 99 : selectedGood.remainingCount;
    return Math.max(1, Math.min(99, quotaCap, Math.max(1, affordableQty)));
  }, [selectedGood, overview.wallet]);

  const totalPrice = selectedGood ? selectedGood.price * quantity : 0;
  const selectedBalance = selectedGood ? readWallet(selectedGood.priceCurrency) : 0;
  const canConfirm = Boolean(
    selectedGood &&
      selectedGood.canBuy &&
      selectedBalance >= totalPrice &&
      busyKey === null,
  );

  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="shop-tab-content-featured">
      {/* 2.5D 主推橱窗（矮横屏自动收紧为单行横条，确保首屏直出商品货架） */}
      <ParallaxStage
        ariaLabel="万宝天阁主推橱窗"
        sceneSrc={MALL_HERO_LAYERS.scene}
        midSrc={MALL_HERO_LAYERS.mid}
        nearSrc={MALL_HERO_LAYERS.near}
        intensity={12}
        className="min-h-[46px] rounded-[12px] border border-[rgba(242,213,143,0.34)] lg:min-h-[144px]"
        fallbackGradient="radial-gradient(ellipse 82% 76% at 78% 44%, rgba(242,213,143,0.22), transparent 58%), linear-gradient(132deg, #1b2844 0%, #243658 58%, #342f34 100%)"
      >
        <div className="flex h-full min-h-[46px] items-center justify-between gap-2 bg-[linear-gradient(90deg,rgba(14,22,38,0.82)_0%,rgba(14,22,38,0.46)_60%,rgba(14,22,38,0.18)_100%)] px-3 py-1 lg:min-h-[144px] lg:p-5">
          <div className="min-w-0 max-w-[460px]">
            <h3 className="truncate font-display text-[16px] font-bold leading-tight tracking-wide text-[#fbf6e8] lg:text-[22px]">
              万宝天阁 · 四季奇珍
            </h3>
            <p className="mt-0.5 hidden line-clamp-2 text-[13px] leading-relaxed text-[#e6dec9] lg:block">
              严选每日补给、成长助力与珍藏礼匣；点击任意器物即可预览奖励明细并自由调节数量。
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
            <button
              type="button"
              onClick={() => onJumpTab('privilege')}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-[10px] border border-[rgba(242,213,143,0.45)] bg-[rgba(18,28,46,0.68)] px-3 text-[12px] font-semibold text-[#f7e5b6] transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#f2d58f] hover:bg-[rgba(28,42,68,0.82)] active:scale-[0.97] lg:min-h-[44px] lg:text-[13px] motion-reduce:transition-none ${FOCUS_RING}`}
            >
              <span>特权玉牌</span>
            </button>
            <button
              type="button"
              onClick={() => onJumpTab('limited')}
              className={`${SCROLL_SEAL_BTN} min-h-[40px] px-3 text-[12px] lg:min-h-[44px] lg:px-4 lg:text-[13px]`}
            >
              <span>限时特惠</span>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </ParallaxStage>

      {/* 象牙宣纸礼匣货架 */}
      <ScrollSheet
        title="精选礼匣货架"
        padding="sm"
        headerActions={
          <span className="tabular-nums text-[12px] font-medium text-[#5d6475]">
            共 {visibleGoods.length} 件珍宝
          </span>
        }
      >
        <div
          className="mb-1.5 flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label="精选礼匣分类"
        >
          {CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(cat)}
                className={`inline-flex min-h-[36px] items-center justify-center rounded-[8px] border px-2.5 text-[12px] font-semibold transition-[background-color,border-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] lg:min-h-[44px] lg:px-3 lg:text-[13px] motion-reduce:transition-none ${FOCUS_RING} ${
                  active
                    ? 'border-[#c74636] bg-[#c74636] text-[#fbf8f0]'
                    : 'border-[rgba(168,134,72,0.34)] bg-[#efe7d4] text-[#232938] hover:border-[#9a6c1c]'
                }`}
              >
                {GOOD_CATEGORY_LABEL[cat]}
              </button>
            );
          })}
        </div>

        {visibleGoods.length === 0 ? (
          <div className="scroll-tray flex flex-col items-center justify-center gap-2 rounded-[12px] px-4 py-10 text-center">
            <Gift size={26} className="text-[#9a6c1c]" aria-hidden="true" />
            <p className="text-[13px] font-semibold text-[#232938]">当前分类暂无上架礼匣</p>
            <p className="text-[12px] text-[#5d6475]">可切换其他分类或前往限时特惠查看本期珍藏。</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {visibleGoods.map((good) => {
              const balance = readWallet(good.priceCurrency);
              const affordable = balance >= good.price;
              const isBusy = busyKey === `buy:${good.id}`;
              const disabled = busyKey !== null || !good.canBuy || !affordable;
              const currencyText = CURRENCY_LABEL[good.priceCurrency];
              const quotaLabel =
                good.remainingCount !== null
                  ? `${LIMIT_CYCLE_LABEL[good.limitCycle]} ${good.purchasedCount}/${good.limitCount}`
                  : '不限购';
              const sealText =
                good.badge ??
                (good.originalPrice && good.originalPrice > good.price
                  ? `${((good.price / good.originalPrice) * 10).toFixed(1)}折`
                  : undefined);
              const actionLabel = isBusy
                ? '请购中…'
                : !good.canBuy
                  ? good.remainingCount === 0
                    ? '已售罄'
                    : (good.unavailableReason ?? '暂不可购')
                  : !affordable
                    ? `${currencyText}不足`
                    : `${formatNumber(good.price)} ${currencyText}`;

              return (
                <TreasureCard
                  key={good.id}
                  testId={`mall-good-${good.id}`}
                  name={good.name}
                  subtitle={good.description || '点击查看礼匣所含全部珍宝'}
                  imageSrc={PACK_IMAGE_BY_CATEGORY[good.category]}
                  quality={goodCategoryToQuality(good.category)}
                  quotaLabel={quotaLabel}
                  priceLabel={`${formatNumber(good.price)} ${currencyText}`}
                  actionLabel={actionLabel}
                  currencyIcon={
                    good.canBuy && affordable && !isBusy ? (
                      good.priceCurrency === 'copper' ? (
                        <Coins size={14} aria-hidden="true" />
                      ) : (
                        <Gem size={14} aria-hidden="true" />
                      )
                    ) : undefined
                  }
                  disabled={disabled}
                  onAction={() => openConfirm(good)}
                  {...(sealText ? { sealText } : {})}
                  {...(good.originalPrice && good.originalPrice > good.price
                    ? { originalPriceLabel: `${formatNumber(good.originalPrice)} ${currencyText}` }
                    : {})}
                />
              );
            })}
          </div>
        )}
      </ScrollSheet>

      {/* 象牙卷轴购买确认窗 */}
      {selectedGood ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`确认请购 ${selectedGood.name}`}
          data-testid="mall-confirm-dialog"
          onClick={() => setSelectedGood(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(12,18,30,0.68)] p-3 backdrop-blur-[2px]"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-[440px]"
          >
            <ScrollSheet
              title={selectedGood.name}
              padding="md"
              headerActions={
                <button
                  type="button"
                  aria-label="关闭确认窗"
                  onClick={() => setSelectedGood(null)}
                  className={`inline-flex h-[44px] w-[44px] items-center justify-center rounded-[10px] text-[#5d6475] transition-[background-color,color] duration-150 hover:bg-[#ebe3cf] hover:text-[#232938] motion-reduce:transition-none ${FOCUS_RING}`}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              }
            >
              <div className="flex items-start gap-3">
                <div className="scroll-tray flex h-[76px] w-[76px] shrink-0 items-center justify-center rounded-[12px]">
                  {!modalImgFailed ? (
                    <img
                      src={resolvePublicAssetUrl(PACK_IMAGE_BY_CATEGORY[selectedGood.category])}
                      alt=""
                      draggable={false}
                      onError={() => setModalImgFailed(true)}
                      className="h-[64px] w-[64px] select-none object-contain"
                    />
                  ) : (
                    <Gift size={32} className="text-[#9a6c1c]" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] leading-relaxed text-[#232938]">
                    {selectedGood.description || '开启后立即获得下列全部奖励。'}
                  </p>
                  <p className="mt-1 tabular-nums text-[12px] font-medium text-[#1d7a6e]">
                    {selectedGood.remainingCount !== null
                      ? `${LIMIT_CYCLE_LABEL[selectedGood.limitCycle]}：剩余 ${selectedGood.remainingCount} 份`
                      : '本期不限购'}
                  </p>
                </div>
              </div>

              <div className="scroll-tray mt-3 rounded-[12px] p-3">
                <div className="mb-2 text-[12px] font-semibold text-[#5d6475]">内含奖励</div>
                <RewardIconRow
                  items={selectedGood.rewards.map((reward, index) =>
                    rewardToDisplayItem(reward, index),
                  )}
                  tone="scroll"
                  size="sm"
                />
              </div>

              <div className="mt-3">
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium text-[#5d6475]">
                  <span>请购数量</span>
                  <span className="tabular-nums">单价 {formatNumber(selectedGood.price)} {CURRENCY_LABEL[selectedGood.priceCurrency]}</span>
                </div>
                <QuantityStepper
                  value={quantity}
                  min={1}
                  max={maxBuyQty}
                  tone="scroll"
                  disabled={maxBuyQty <= 1}
                  ariaLabel="礼匣请购数量"
                  testId="mall-confirm-quantity"
                  onChange={setQuantity}
                />
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-[rgba(168,134,72,0.28)] pt-3">
                <div className="min-w-0">
                  <div className="text-[12px] text-[#5d6475]">应付总额</div>
                  <div className="tabular-nums text-[18px] font-bold text-[#9a6c1c]">
                    {formatNumber(totalPrice)} {CURRENCY_LABEL[selectedGood.priceCurrency]}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[12px] text-[#5d6475]">当前拥有</div>
                  <div
                    className={`tabular-nums text-[14px] font-semibold ${
                      selectedBalance >= totalPrice ? 'text-[#1d7a6e]' : 'text-[#c74636]'
                    }`}
                  >
                    {formatNumber(selectedBalance)}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedGood(null)}
                  className={`${SCROLL_GHOST_BTN} ${FOCUS_RING}`}
                >
                  再看看
                </button>
                <button
                  type="button"
                  disabled={!canConfirm}
                  data-testid="mall-confirm-submit"
                  onClick={() => {
                    const target = selectedGood;
                    const qty = quantity;
                    setSelectedGood(null);
                    onBuy(target, qty);
                  }}
                  className={`${SCROLL_SEAL_BTN} min-w-[120px] ${FOCUS_RING}`}
                >
                  {busyKey !== null ? '处理中…' : '确认请购'}
                </button>
              </div>
            </ScrollSheet>
          </div>
        </div>
      ) : null}
    </div>
  );
}
