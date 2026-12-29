/**
 * 阶段 7 Wave 7D · 58/59 通用商店面板（天梯密店 shopType=2 / 竞猜押注商店 shopType=1）。
 * ref: PHASE-7-TASK-LIST.md T7-D2 §9（行 3616-3624）与前端测试 #15（行 3674）
 */
import { useCallback, useEffect, useState } from 'react';
import type { SimpleShopListResponse } from '@js/shared';
import { formatNumber } from '../../lib/format';
import { wave7TeamfightShopApi } from '../../net/wave7-teamfight-shop-api';
import { useUiStore } from '../../stores/ui-store';
import { makeRequestId } from '../panels/wp15/Wp15Shared';
import { FOCUS_RING } from '../lib/styles';

function readErrorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : '兑换失败，请稍后重试';
}

export interface SimpleShopSectionViewProps {
  readonly shopType: 1 | 2;
  readonly data: SimpleShopListResponse | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly busyId: number | null;
  readonly successText: string | null;
  readonly onBuy: (id: number) => void;
  readonly onRetry: () => void;
}

export function SimpleShopSectionView({
  shopType,
  data,
  loading,
  error,
  busyId,
  successText,
  onBuy,
  onRetry,
}: SimpleShopSectionViewProps) {
  if (loading && !data) {
    return (
      <div data-testid={`simple-shop-section-${shopType}`} className="px-1 py-4 text-[12px] text-mist-300">
        正在读取商品列表…
      </div>
    );
  }
  if (error && !data) {
    return (
      <div data-testid={`simple-shop-section-${shopType}`} className="rounded-xl border border-red-400/30 bg-red-500/10 p-3 text-[12px] text-red-200">
        <div>商品列表加载失败：{error}</div>
        <button
          type="button"
          data-testid="simple-shop-retry"
          onClick={onRetry}
          className={`mt-2 inline-flex min-h-[44px] items-center rounded-lg border border-white/15 px-3 text-mist-100 ${FOCUS_RING}`}
        >
          重试
        </button>
      </div>
    );
  }
  if (!data) return null;

  return (
    <div data-testid={`simple-shop-section-${shopType}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
        <span className="text-[13px] font-semibold text-gold-100" data-testid="simple-shop-balance">
          {data.costLabel}：{formatNumber(data.balance)}
        </span>
        <button
          type="button"
          data-testid="simple-shop-refresh"
          onClick={onRetry}
          className={`inline-flex min-h-[44px] items-center rounded-lg border border-white/15 px-3 text-[12px] text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
        >
          刷新
        </button>
      </div>
      <div className="mb-2 rounded-lg border border-white/10 bg-ink-950/40 px-3 py-2 text-[12px] text-mist-300">
        {shopType === 2
          ? '参与天梯对战可获得神赐（胜利 +50 / 失败 +15）'
          : '参与争霸押注竞猜结算排名奖励可获得争霸竞猜积分'}
      </div>

      {error ? (
        <div
          data-testid="simple-shop-error"
          className="mb-2 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-200"
        >
          {error}
        </div>
      ) : null}

      {successText ? (
        <div
          data-testid="simple-shop-buy-success"
          className="mb-2 rounded-lg border border-emerald-300/30 bg-emerald-500/10 px-3 py-2 text-[12px] font-semibold text-emerald-100"
        >
          {successText}
        </div>
      ) : null}

      {data.items.length === 0 ? (
        <div className="py-4 text-center text-[12px] text-mist-400">当前商店暂无可兑换商品</div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {data.items.map((item) => (
            <div
              key={item.id}
              data-testid={`simple-shop-item-${item.id}`}
              className="rounded-xl border border-gold-300/20 bg-ink-950/50 p-3"
            >
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gold-300/40 bg-gold-500/15 text-[14px] font-bold text-gold-100"
                >
                  {item.rewardLabel.slice(0, 1)}
                </span>
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-gold-100">{item.rewardDisplayText}</div>
                  <div className="mt-0.5 text-[12px] text-mist-300">
                    消耗：{formatNumber(item.costAmount)} {item.costLabel}
                  </div>
                </div>
              </div>
              <button
                type="button"
                data-testid={`simple-shop-buy-${item.id}`}
                disabled={busyId !== null}
                onClick={() => onBuy(item.id)}
                className={`mt-2 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-gold-300/40 bg-gold-500/20 text-[13px] font-semibold text-gold-100 hover:bg-gold-500/30 disabled:opacity-50 ${FOCUS_RING}`}
              >
                {busyId === item.id ? '兑换中…' : '购买'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SimpleShopSection({ shopType }: { readonly shopType: 1 | 2 }) {
  const [data, setData] = useState<SimpleShopListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [successText, setSuccessText] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await wave7TeamfightShopApi.listItems(shopType));
    } catch (err) {
      setError(readErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [shopType]);

  useEffect(() => {
    void load();
  }, [load]);

  const buy = (id: number) => {
    if (busyId !== null) return;
    setBusyId(id);
    setError(null);
    void wave7TeamfightShopApi
      .buy({ id, requestId: makeRequestId('simple-shop') })
      .then((res) => {
        setSuccessText(`购买成功！获得 ${res.bonusDisplayText}`);
        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            balance: res.balanceAfter,
            items: prev.items.map((it) => ({
              ...it,
              balance: res.balanceAfter,
              canAfford: res.balanceAfter >= it.costAmount,
            })),
          };
        });
        useUiStore.getState().pushToast({
          tone: 'reward',
          title: '兑换成功',
          message: `获得 ${res.bonusDisplayText}`,
        });
      })
      .catch((err: unknown) => {
        const message = readErrorMessage(err);
        setSuccessText(null);
        setError(message);
        useUiStore.getState().pushToast({ tone: 'error', title: '兑换失败', message });
      })
      .finally(() => setBusyId(null));
  };

  return (
    <SimpleShopSectionView
      shopType={shopType}
      data={data}
      loading={loading}
      error={error}
      busyId={busyId}
      successText={successText}
      onBuy={buy}
      onRetry={() => void load()}
    />
  );
}
