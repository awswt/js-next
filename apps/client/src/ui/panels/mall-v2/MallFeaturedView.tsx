import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Coins, Crown, Flame, Gift, Sparkles, Wheat, X } from 'lucide-react';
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
import { YuanbaoIcon } from '../../kit/YuanbaoIcon';
import { FOCUS_RING } from '../../lib/styles';
import {
  CURRENCY_LABEL,
  GOOD_CATEGORY_LABEL,
  LIMIT_CYCLE_LABEL,
  MALL_HERO_LAYERS,
  PACK_IMAGE_BY_CATEGORY,
  SCROLL_GHOST_BTN,
  SCROLL_SEAL_BTN,
  formatMallPrice,
  goodCategoryToQuality,
  normalizeMallLabel,
  rewardToDisplayItem,
} from './mall-v2-shared';

function pickGoodFallbackIcon(category: MallGoodsCategory) {
  switch (category) {
    case 'daily_boost':
      return <Wheat size={22} strokeWidth={1.8} aria-hidden="true" />;
    case 'growth':
      return <Sparkles size={22} strokeWidth={1.8} aria-hidden="true" />;
    case 'limited':
      return <Flame size={22} strokeWidth={1.8} aria-hidden="true" />;
    case 'privilege':
      return <Crown size={22} strokeWidth={1.8} aria-hidden="true" />;
  }
}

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
  onJumpTab: (
    tab: 'limited' | 'privilege' | 'vault' | 'exchange',
    options?: { exchangeSubTab?: 'mystery' | 'exchange' | 'workshop' },
  ) => void;
  onOpenFestivalTab?: (
    tab: 'first-recharge' | 'funds' | 'gift-bags' | 'groupon' | 'consume' | 'sp-general' | 'lottery' | 'festival',
  ) => void;
}

const FESTIVAL_SHORTCUTS: ReadonlyArray<{
  tab: 'first-recharge' | 'funds' | 'groupon' | 'consume' | 'sp-general' | 'lottery' | 'festival';
  label: string;
}> = [
  { tab: 'first-recharge', label: '首单献礼' },
  { tab: 'funds', label: '成长基金' },
  { tab: 'groupon', label: '全服团购' },
  { tab: 'consume', label: '累充累消' },
  { tab: 'sp-general', label: '限时神将' },
  { tab: 'lottery', label: '皇彩轮盘' },
  { tab: 'festival', label: '节令活动' },
];

export function MallFeaturedView({
  overview,
  busyKey,
  onBuy,
  onJumpTab,
  onOpenFestivalTab,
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

  const readWallet = (currency: MallGoodView['priceCurrency']) =>
    currency === 'rmb' ? 0 : (overview.wallet[currency] ?? 0);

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
    if (selectedGood.priceCurrency === 'rmb') return 1;
    const balance = readWallet(selectedGood.priceCurrency);
    const affordableQty = Math.floor(balance / Math.max(1, selectedGood.price));
    const quotaCap = selectedGood.remainingCount === null ? 99 : selectedGood.remainingCount;
    return Math.max(1, Math.min(99, quotaCap, Math.max(1, affordableQty)));
  }, [selectedGood, overview.wallet]);

  const totalPrice = selectedGood ? selectedGood.price * quantity : 0;
  const selectedIsRmb = selectedGood?.priceCurrency === 'rmb';
  const selectedBalance = selectedGood ? readWallet(selectedGood.priceCurrency) : 0;
  const canConfirm = Boolean(
    selectedGood &&
      selectedGood.canBuy &&
      (selectedIsRmb || selectedBalance >= totalPrice) &&
      busyKey === null,
  );

  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="shop-tab-content-featured">
      {/* 2.5D 主推橱窗：宽屏展示完整视差舞台；手机矮横屏自动收拢至象牙卷轴顶栏，确保首屏商品与购买键零裁切 */}
      <div className="hidden lg:block">
        <ParallaxStage
          ariaLabel="万宝天阁主推橱窗"
          sceneSrc={MALL_HERO_LAYERS.scene}
          midSrc={MALL_HERO_LAYERS.mid}
          nearSrc={MALL_HERO_LAYERS.near}
          intensity={12}
          className="min-h-[136px] rounded-[12px] border border-[rgba(242,213,143,0.34)]"
          fallbackGradient="radial-gradient(ellipse 82% 76% at 78% 44%, rgba(242,213,143,0.22), transparent 58%), linear-gradient(132deg, #1b2844 0%, #243658 58%, #342f34 100%)"
        >
          <div className="flex h-full min-h-[136px] items-center justify-between gap-3 bg-[linear-gradient(90deg,rgba(14,22,38,0.82)_0%,rgba(14,22,38,0.46)_60%,rgba(14,22,38,0.18)_100%)] p-5">
            <div className="min-w-0 max-w-[460px]">
              <h3 className="truncate font-display text-[22px] font-bold leading-tight tracking-wide text-[#fbf6e8]">
                万宝天阁 · 四季奇珍
              </h3>
              <p className="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-[#e6dec9]">
                严选每日补给、成长助力与珍藏礼匣；点击任意器物即可预览奖励明细并自由调节数量。
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => onJumpTab('privilege')}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-[10px] border border-[rgba(242,213,143,0.45)] bg-[rgba(18,28,46,0.68)] px-3.5 text-[13px] font-semibold text-[#f7e5b6] transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#f2d58f] hover:bg-[rgba(28,42,68,0.82)] active:scale-[0.97] motion-reduce:transition-none ${FOCUS_RING}`}
              >
                <span>特权玉牌</span>
              </button>
              <button
                type="button"
                onClick={() => onJumpTab('limited')}
                className={`${SCROLL_SEAL_BTN} min-h-[44px] px-4 text-[13px]`}
              >
                <span>限时特惠</span>
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        </ParallaxStage>
      </div>

      {/* 象牙宣纸礼匣货架 */}
      <ScrollSheet
        title="四季奇珍 · 精选礼匣"
        padding="sm"
        headerActions={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onJumpTab('privilege')}
              className={`${SCROLL_GHOST_BTN} px-2.5 text-[12px] lg:hidden ${FOCUS_RING}`}
            >
              <span>特权玉牌</span>
            </button>
            <button
              type="button"
              onClick={() => onJumpTab('limited')}
              className={`${SCROLL_SEAL_BTN} px-2.5 text-[12px] lg:hidden ${FOCUS_RING}`}
            >
              <span>限时特惠</span>
              <ChevronRight size={13} aria-hidden="true" />
            </button>
            <span className="hidden tabular-nums text-[12px] font-medium text-[#5d6475] lg:inline">
              共 {visibleGoods.length} 件珍宝
            </span>
          </div>
        }
      >
        {onOpenFestivalTab ? (
          <div
            data-testid="mall-festival-shortcuts"
            className="scroll-tray mb-2 flex flex-wrap items-center gap-1.5 rounded-[10px] px-2.5 py-2"
          >
            <span className="mr-1 shrink-0 text-[12px] font-semibold text-[#7c5312]">
              盛典直达
            </span>
            {FESTIVAL_SHORTCUTS.map((entry) => (
              <button
                key={entry.tab}
                type="button"
                data-testid={`mall-shortcut-${entry.tab}`}
                onClick={() => onOpenFestivalTab(entry.tab)}
                className={`${SCROLL_GHOST_BTN} min-h-[34px] px-2.5 text-[12px] lg:min-h-[38px] ${FOCUS_RING}`}
              >
                {entry.label}
              </button>
            ))}
            <button
              type="button"
              data-testid="mall-shortcut-cdk"
              onClick={() => onJumpTab('exchange', { exchangeSubTab: 'workshop' })}
              className={`${SCROLL_SEAL_BTN} min-h-[34px] px-2.5 text-[12px] lg:min-h-[38px] ${FOCUS_RING}`}
            >
              礼令/招财
            </button>
          </div>
        ) : null}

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
                className={`inline-flex min-h-[44px] items-center justify-center rounded-[8px] border px-2.5 text-[12px] font-semibold transition-[background-color,border-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] lg:px-3 lg:text-[13px] motion-reduce:transition-none ${FOCUS_RING} ${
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
              const isRmb = good.priceCurrency === 'rmb';
              const balance = readWallet(good.priceCurrency);
              const affordable = isRmb ? true : balance >= good.price;
              const isBusy = busyKey === `buy:${good.id}`;
              const disabled = busyKey !== null || !good.canBuy || !affordable;
              const currencyText = CURRENCY_LABEL[good.priceCurrency];
              const priceText = formatMallPrice(good.priceCurrency, good.price);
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
                    : isRmb
                      ? `${priceText} 直购`
                      : `${formatNumber(good.price)} ${currencyText}`;

              return (
                <TreasureCard
                  key={good.id}
                  testId={`mall-good-${good.id}`}
                  name={normalizeMallLabel(good.name)}
                  subtitle={normalizeMallLabel(good.description || '开启立得礼匣珍宝')}
                  imageSrc={PACK_IMAGE_BY_CATEGORY[good.category]}
                  fallbackIcon={pickGoodFallbackIcon(good.category)}
                  quality={goodCategoryToQuality(good.category)}
                  quotaLabel={quotaLabel}
                  priceLabel={priceText}
                  actionLabel={actionLabel}
                  currencyIcon={
                    good.canBuy && affordable && !isBusy && !isRmb ? (
                      good.priceCurrency === 'copper' ? (
                        <Coins size={14} aria-hidden="true" />
                      ) : (
                        <YuanbaoIcon size={15} />
                      )
                    ) : undefined
                  }
                  disabled={disabled}
                  onAction={() => openConfirm(good)}
                  {...(sealText ? { sealText } : {})}
                  {...(good.originalPrice && good.originalPrice > good.price
                    ? { originalPriceLabel: formatMallPrice(good.priceCurrency, good.originalPrice) }
                    : {})}
                />
              );
            })}
          </div>
        )}
      </ScrollSheet>

      {/* 象牙卷轴购买确认窗：矮横屏双栏紧凑布局，确保 640×360 下标题、关闭键与确认键 100% 落屏 */}
      {selectedGood ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`确认请购 ${normalizeMallLabel(selectedGood.name)}`}
          data-testid="mall-confirm-dialog"
          onClick={() => setSelectedGood(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(12,18,30,0.72)] p-2 backdrop-blur-[2px]"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="max-h-[92vh] w-full max-w-[540px] overflow-y-auto"
          >
            <ScrollSheet
              title={normalizeMallLabel(selectedGood.name)}
              padding="sm"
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
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_1.08fr]">
                {/* 左栏：器物与内含奖励 */}
                <div className="flex min-w-0 flex-col gap-2">
                  <div className="flex items-start gap-2.5">
                    <div className="scroll-tray flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-[10px]">
                      {!modalImgFailed ? (
                        <img
                          src={resolvePublicAssetUrl(PACK_IMAGE_BY_CATEGORY[selectedGood.category])}
                          alt=""
                          draggable={false}
                          onError={() => setModalImgFailed(true)}
                          className="h-[46px] w-[46px] select-none object-contain"
                        />
                      ) : (
                        <span className="text-[#9a6c1c]">
                          {pickGoodFallbackIcon(selectedGood.category)}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-[12px] leading-snug text-[#232938]">
                        {normalizeMallLabel(selectedGood.description || '开启后立即获得下列全部奖励。')}
                      </p>
                      <p className="mt-1 tabular-nums text-[12px] font-medium text-[#1d7a6e]">
                        {selectedGood.remainingCount !== null
                          ? `${LIMIT_CYCLE_LABEL[selectedGood.limitCycle]}：剩余 ${selectedGood.remainingCount} 份`
                          : '本期不限购'}
                      </p>
                    </div>
                  </div>

                  <div className="scroll-tray rounded-[10px] p-2">
                    <div className="mb-1.5 text-[12px] font-semibold text-[#5d6475]">内含奖励</div>
                    <RewardIconRow
                      items={selectedGood.rewards.map((reward, index) =>
                        rewardToDisplayItem(reward, index),
                      )}
                      tone="scroll"
                      size="xs"
                    />
                  </div>
                </div>

                {/* 右栏：数量调节、应付总额与唯一主按钮 */}
                <div className="flex min-w-0 flex-col justify-between gap-2 rounded-[10px] border border-[rgba(168,134,72,0.28)] bg-[#faf4e4] p-2.5">
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[12px] font-medium text-[#5d6475]">
                      <span>请购数量</span>
                      <span className="tabular-nums">
                        单价 {formatMallPrice(selectedGood.priceCurrency, selectedGood.price)}
                      </span>
                    </div>
                    {selectedIsRmb ? (
                      <div className="flex min-h-[44px] items-center rounded-[8px] border border-[rgba(168,134,72,0.24)] bg-[#f3ead6] px-2.5 text-[12px] text-[#5d6475]">
                        每笔支付订单固定 1 份，支付完成后自动到账
                      </div>
                    ) : (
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
                    )}
                  </div>

                  <div className="flex items-center justify-between border-t border-[rgba(168,134,72,0.24)] pt-2">
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#5d6475]">应付总额</div>
                      <div className="inline-flex items-center gap-1 tabular-nums text-[16px] font-bold text-[#9a6c1c]">
                        {selectedIsRmb ? null : selectedGood.priceCurrency === 'copper' ? (
                          <Coins size={15} aria-hidden="true" />
                        ) : (
                          <YuanbaoIcon size={16} />
                        )}
                        {formatMallPrice(selectedGood.priceCurrency, totalPrice)}
                      </div>
                    </div>
                    <div className="text-right">
                      {selectedIsRmb ? (
                        <>
                          <div className="text-[11px] text-[#5d6475]">支付方式</div>
                          <div className="text-[13px] font-semibold text-[#1d7a6e]">人民币直购</div>
                        </>
                      ) : (
                        <>
                          <div className="text-[11px] text-[#5d6475]">当前拥有</div>
                          <div
                            className={`tabular-nums text-[13px] font-semibold ${
                              selectedBalance >= totalPrice ? 'text-[#1d7a6e]' : 'text-[#c74636]'
                            }`}
                          >
                            {formatNumber(selectedBalance)}
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedGood(null)}
                      className={`${SCROLL_GHOST_BTN} px-3 ${FOCUS_RING}`}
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
                      className={`${SCROLL_SEAL_BTN} flex-1 px-3 ${FOCUS_RING}`}
                    >
                      {busyKey !== null ? '处理中…' : selectedIsRmb ? '生成支付订单' : '确认请购'}
                    </button>
                  </div>
                </div>
              </div>
            </ScrollSheet>
          </div>
        </div>
      ) : null}
    </div>
  );
}
