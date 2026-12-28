import { useMemo, useState } from 'react';
import { PackageCheck, ShoppingBag } from 'lucide-react';
import type { MallGoodView, MallOverviewResponse } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import {
  CATEGORY_LABEL,
  CURRENCY_LABEL,
  LIMIT_CYCLE_LABEL,
  MALL_CARD,
  MALL_GHOST_BTN,
  MALL_PRIMARY_BTN,
  formatMallPrice,
  formatRewardList,
} from './mall-shared';

interface MallGoodsTabProps {
  overview: MallOverviewResponse;
  busyKey: string | null;
  onBuy: (good: MallGoodView, quantity: number) => void;
}

const CATEGORIES = ['all', 'daily_boost', 'growth', 'limited', 'privilege'] as const;

export function MallGoodsTab({ overview, busyKey, onBuy }: MallGoodsTabProps) {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('all');
  const [confirmGood, setConfirmGood] = useState<MallGoodView | null>(null);

  const visibleGoods = useMemo(
    () =>
      overview.goods.filter(
        (g) => g.enabled !== false && (category === 'all' ? true : g.category === category),
      ),
    [category, overview.goods],
  );

  const readWallet = (currency: MallGoodView['priceCurrency']) =>
    currency === 'rmb' ? 0 : (overview.wallet[currency] ?? 0);

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {/* 分类筛选 */}
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="礼包分类">
        {CATEGORIES.map((cat) => {
          const active = category === cat;
          return (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCategory(cat)}
              className={`min-h-[36px] rounded-md border px-2.5 text-[12px] font-semibold transition ${
                active
                  ? 'border-[#f2d58f] bg-[rgba(242,213,143,0.18)] text-[#fae7b5]'
                  : 'border-[rgba(236,217,173,0.2)] bg-[rgba(14,22,38,0.6)] text-[#c8c0ad] hover:border-[rgba(236,217,173,0.45)]'
              }`}
            >
              {CATEGORY_LABEL[cat]}
            </button>
          );
        })}
      </div>

      {/* 横屏多列网格（640px 下 2 列，宽屏 3 列） */}
      {visibleGoods.length === 0 ? (
        <div className={`${MALL_CARD} flex flex-col items-center justify-center py-8 text-[12px] text-[#b8b09c]`}>
          <ShoppingBag size={20} className="mb-1.5 opacity-60" aria-hidden="true" />
          当前分类暂无上架礼包
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
          {visibleGoods.map((good) => {
            const isRmb = good.priceCurrency === 'rmb';
            const balance = readWallet(good.priceCurrency);
            const affordable = isRmb ? true : balance >= good.price;
            const isBusy = busyKey === `buy:${good.id}`;
            const disabled = busyKey !== null || !good.canBuy || !affordable;
            const btnLabel = isBusy
              ? '购买中…'
              : !good.canBuy
                ? good.remainingCount === 0
                  ? '已售罄'
                  : '暂不可购'
                : !affordable
                  ? `${CURRENCY_LABEL[good.priceCurrency]}不足`
                    : isRmb
                      ? '人民币直购'
                      : '购买';

            return (
              <div
                key={good.id}
                data-testid={`mall-good-${good.id}`}
                className={`${MALL_CARD} flex min-w-0 flex-col justify-between gap-2 p-2.5`}
              >
                <div className="min-w-0">
                  <div className="flex items-start justify-between gap-1.5">
                    <h4 className="truncate text-[13px] font-bold text-[#f7e9c4]">{good.name}</h4>
                    {good.badge ? (
                      <span className="shrink-0 rounded bg-[rgba(217,181,111,0.22)] px-1.5 py-0.5 text-[10px] font-semibold text-[#f7e5b6]">
                        {good.badge}
                      </span>
                    ) : null}
                  </div>
                  {good.description ? (
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[#b9b2a1]">
                      {good.description}
                    </p>
                  ) : null}
                  <div className="mt-1.5 rounded bg-[rgba(10,16,28,0.55)] px-2 py-1 text-[11px] text-[#e6d6a8]">
                    <PackageCheck size={12} className="mr-1 inline align-text-bottom text-[#e8c673]" aria-hidden="true" />
                    {formatRewardList(good.rewards)}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[rgba(236,217,173,0.14)] pt-2">
                  <div className="min-w-0">
                    <div className="tabular text-[13px] font-bold text-[#f7d887]">
                      {formatMallPrice(good.priceCurrency, good.price)}
                    </div>
                    <div className="tabular text-[10px] text-[#a7a08f]">
                      {good.remainingCount !== null
                        ? `${LIMIT_CYCLE_LABEL[good.limitCycle]} ${good.purchasedCount}/${good.limitCount}`
                        : '不限购'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => setConfirmGood(good)}
                    className={`${MALL_PRIMARY_BTN} shrink-0`}
                  >
                    {btnLabel}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 轻量购买确认弹层 */}
      {confirmGood ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="确认购买礼包"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(6,10,18,0.72)] p-3"
          onClick={() => setConfirmGood(null)}
        >
          <div
            className="w-full max-w-[340px] rounded-xl border border-[rgba(242,213,143,0.4)] bg-[#142034] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[14px] font-bold text-[#f7e5b6]">确认购买「{confirmGood.name}」</h3>
            <p className="mt-1.5 text-[12px] text-[#d5cbb3]">
              奖励内容：{formatRewardList(confirmGood.rewards)}
            </p>
            <p className="mt-1 tabular text-[12px] font-semibold text-[#f2d58f]">
              {confirmGood.priceCurrency === 'rmb' ? '需支付：' : '需消耗：'}
              {formatMallPrice(confirmGood.priceCurrency, confirmGood.price)}
            </p>
            <div className="mt-3.5 flex justify-end gap-2">
              <button
                type="button"
                className={MALL_GHOST_BTN}
                onClick={() => setConfirmGood(null)}
              >
                取消
              </button>
              <button
                type="button"
                className={MALL_PRIMARY_BTN}
                disabled={busyKey !== null}
                onClick={() => {
                  const target = confirmGood;
                  setConfirmGood(null);
                  onBuy(target, 1);
                }}
              >
                确认支付
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
