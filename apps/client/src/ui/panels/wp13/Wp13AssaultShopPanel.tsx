import { useCallback, useEffect, useMemo, useState } from 'react';
import { ShoppingBag, Sparkles } from 'lucide-react';
import type { Wp13AssaultShopStateResponse, Wp13AssaultShopItemView } from '@js/shared';
import { formatNumber, formatReward } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { makeRequestId } from '../wp15/Wp15Shared';
import { Wp13Error, Wp13Loading, WP13_CARD, WP13_SUBCARD } from './wp13-ui';

type BuyCount = 1 | 10;

const QUALITY_LABEL: Record<number, string> = {
  1: '普通',
  2: '优秀',
  3: '精良',
  4: '史诗',
  5: '传说',
};

function btnCls(active: boolean): string {
  return 'rounded border px-3 py-1 text-xs ' + (active ? 'border-gold-400 bg-gold-500/20 text-gold-200' : 'border-mist-700 text-mist-300');
}

export function Wp13AssaultShopPanel({ initialData }: { initialData?: Wp13AssaultShopStateResponse } = {}) {
  const pushToast = useUiStore((store) => store.pushToast);
  const [data, setData] = useState<Wp13AssaultShopStateResponse | null>(initialData ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(initialData ? 'ready' : 'loading');
  const [selectedQuality, setSelectedQuality] = useState<number>(0);
  const [buyCount, setBuyCount] = useState<BuyCount>(1);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const res = await wp13Api.assaultShopState();
      setData(res);
      setStatus('ready');
    } catch (err) {
      setStatus('error');
      pushToast({ tone: 'error', title: '强袭商店加载失败', message: err instanceof Error ? err.message : '网络异常' });
    }
  }, [pushToast]);

  useEffect(() => {
    if (!initialData) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const qualities = useMemo(() => (data?.groups ?? []).map((g) => g.quality), [data]);
  const activeQuality = selectedQuality !== 0 && qualities.includes(selectedQuality)
    ? selectedQuality
    : (qualities[qualities.length - 1] ?? 0);
  const activeGroup = data?.groups.find((g) => g.quality === activeQuality) ?? null;

  const onBuy = async (item: Wp13AssaultShopItemView) => {
    if (!data || busyId !== null) return;
    setBusyId(item.id);
    try {
      const res = await wp13Api.assaultShopBuy(item.id, buyCount, makeRequestId('assault_shop'));
      const nextBought = item.bought + res.count;
      setData({
        ...data,
        assaultScore: res.assaultScore,
        groups: data.groups.map((g) => ({
          ...g,
          items: g.items.map((it) => it.id !== item.id ? it : {
            ...it,
            bought: nextBought,
            remaining: res.remaining,
            soldOut: res.remaining !== null && res.remaining <= 0,
            affordable: res.assaultScore >= it.costAssaultScore * buyCount,
          }),
        })),
      });
      pushToast({
        tone: 'reward',
        title: '购买成功（消耗 ' + formatNumber(res.cost) + ' 积分）',
        message: res.rewards.map((r) => formatReward(r)).join(' · ') || '商品 #' + item.id,
      });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: '兑换失败',
        message: err instanceof Error ? err.message : '购买请求被拒绝',
      });
    } finally {
      setBusyId(null);
    }
  };

  if (status === 'loading' && !data) return <Wp13Loading label="正在读取强袭商店…" />;
  if (status === 'error' && !data) return <Wp13Error message="强袭商店数据加载失败" onRetry={() => void load()} />;
  if (!data) return null;

  return (
    <div data-testid="wp13-assault-shop">
      <div className={WP13_CARD + ' mb-3'}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-mist-200">
            <ShoppingBag size={16} className="text-gold-300" aria-hidden="true" />
            <span>当前可消费强袭积分</span>
            <strong className="text-lg text-gold-300" data-testid="assault-shop-score">{formatNumber(data.assaultScore)}</strong>
            <span className="text-xs text-mist-400">累计积分 {formatNumber(data.score)}（不清零）</span>
          </div>
          <div className="flex items-center gap-2" role="group" aria-label="购买数量">
            {([1, 10] as const).map((n) => (
              <button
                key={n}
                type="button"
                data-testid={'assault-shop-count-' + n}
                className={btnCls(buyCount === n)}
                onClick={() => setBuyCount(n)}
              >
                购买×{n}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="商品品质">
          {data.groups.map((g) => (
            <button
              key={g.quality}
              type="button"
              role="tab"
              aria-selected={g.quality === activeQuality}
              data-testid={'assault-shop-quality-' + g.quality}
              className={btnCls(g.quality === activeQuality)}
              onClick={() => setSelectedQuality(g.quality)}
            >
              {(QUALITY_LABEL[g.quality] ?? '品质' + g.quality)}（{g.items.length}）
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {(activeGroup?.items ?? []).map((item) => {
          const disabled = busyId !== null || item.soldOut || item.levelLocked || data.assaultScore < item.costAssaultScore * buyCount;
          return (
            <div key={item.id} className={WP13_SUBCARD + ' flex flex-col gap-2'} data-testid={'assault-shop-item-' + item.id}>
              <div className="flex items-center justify-between text-xs text-mist-300">
                <span className="flex items-center gap-1 text-gold-200"><Sparkles size={12} aria-hidden="true" />{(QUALITY_LABEL[item.quality] ?? '品质' + item.quality)}</span>
                <span>限购：{item.purchaseLimit === 0 ? '不限' : ('已购 ' + item.bought + '/' + item.purchaseLimit)}</span>
              </div>
              <div className="text-sm text-mist-100" data-testid={'assault-shop-reward-' + item.id}>{formatReward(item.rewardPreview)}</div>
              <div className="text-xs text-mist-400">
                {item.levelLocked ? <span className="text-cinnabar-400">需要等级 {item.reqLevel}</span> : '等级要求 ' + item.reqLevel}
                {' · '}单价 {formatNumber(item.costAssaultScore)}
              </div>
              <SealButton
                variant="primary"
                loading={busyId === item.id}
                disabled={disabled}
                data-testid={'assault-shop-buy-' + item.id}
                onClick={() => void onBuy(item)}
              >
                {item.soldOut ? '已售罄' : item.levelLocked ? '等级不足' : '兑换×' + buyCount}
              </SealButton>
            </div>
          );
        })}
      </div>
    </div>
  );
}