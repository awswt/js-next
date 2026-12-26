import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownUp, Clock3, Coins, Flame, RefreshCw, Sparkles, X } from 'lucide-react';
import type {
  P97LimitedShopCatalogResponse,
  P97LimitedShopItemView,
  PaymentRuntimeConfig,
  Wp7BuybackListResponse,
  Wp7DepotStateResponse,
  Wp7GodCollectStateResponse,
  Wp7PracticeExchangeCatalogResponse,
  Wp7RewardGrantView,
  Wp7ShopCatalogResponse,
  Wp7ShopOfferView,
  Wp7ShopType,
  Wp7VipPrivilegesResponse,
  Wp7WealthExchangeState,
} from '@js/shared';
import { formatNumber } from '../../lib/format';
import { getTreasureIconUrl } from '../../lib/reward-display';
import { configApi } from '../../net/http';
import { p97LimitedShopApi } from '../../net/p97-limited-shops-api';
import { makeRequestId, wp7ShopApi } from '../../net/wp7-shop-api';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { PaymentGateNotice } from '../components/PaymentGateNotice';
import { QuantityStepper, ToggleSwitch } from '../kit';
import { FOCUS_RING } from '../lib/styles';

export type ShopTab =
  | 'limited'
  | 'market'
  | 'mystery'
  | 'exchange'
  | 'diamond'
  | 'vip'
  | 'workshop'
  | 'back';

export interface ShopPanelProps {
  initialTab?: ShopTab;
  onClose?: () => void;
}

const TABS: ReadonlyArray<{ key: ShopTab; label: string }> = [
  { key: 'limited', label: '限时特惠' },
  { key: 'market', label: '市场' },
  { key: 'mystery', label: '神秘商店' },
  { key: 'exchange', label: '兑换商店' },
  { key: 'diamond', label: '金钻商店' },
  { key: 'vip', label: 'VIP 权益' },
  { key: 'workshop', label: '资源工坊' },
  { key: 'back', label: '回购' },
];

const PANEL_SURFACE =
  'bg-[linear-gradient(160deg,rgba(30,44,66,0.97),rgba(15,24,40,0.98))] shadow-[0_18px_48px_rgba(4,10,22,0.55)]';
const CARD =
  'rounded-xl border border-[rgba(236,217,173,0.22)] bg-[rgba(21,32,50,0.72)]';
const PRIMARY_BTN =
  'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[linear-gradient(180deg,#f7e5b6,#d9b56f)] px-4 text-[13px] font-bold text-[#2a1c06] transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40';
const GHOST_BTN =
  'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[rgba(236,217,173,0.3)] bg-[rgba(15,24,40,0.6)] px-3.5 text-[13px] font-semibold text-[#f2ecdd] transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40';

export function formatGrantText(grant: Wp7RewardGrantView): string {
  return `${grant.label} ×${formatNumber(grant.amount)}`;
}

function formatCostOptions(option: readonly Wp7RewardGrantView[]): string {
  return option.map(formatGrantText).join(' + ');
}

function formatRewardSummary(grants: readonly Wp7RewardGrantView[]): string {
  return grants.map(formatGrantText).join(' · ');
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':');
}

export function startLimitedShopCountdown(params: {
  serverNow: number;
  endsAt: number;
  onTick: (clock: number) => void;
  onExpire: () => void;
}): () => void {
  let clock = params.serverNow;
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  if (clock >= params.endsAt) {
    params.onExpire();
    stop();
    return stop;
  }

  timer = setInterval(() => {
    if (stopped) return;
    clock = Math.min(params.endsAt, clock + 1000);
    params.onTick(clock);
    if (clock >= params.endsAt) {
      stop();
      params.onExpire();
    }
  }, 1000);
  return stop;
}

export function OfferCard({
  offer,
  busy,
  highlighted = false,
  onBuy,
}: {
  offer: Wp7ShopOfferView;
  busy: boolean;
  highlighted?: boolean;
  onBuy: () => void;
}) {
  const disabled = busy || !offer.available;
  const limitText =
    offer.dailyLimit === null
      ? null
      : `今日 ${offer.purchasedToday}/${offer.dailyLimit}`;
  return (
    <article
      data-testid={`shop-offer-${offer.offerId}`}
      className={`${CARD} flex min-w-0 flex-col gap-1.5 p-3 ${highlighted ? 'border-[#e8c982]/55' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate text-[13px] font-bold leading-tight text-[#fbf6e8]">{offer.name}</h4>
          {offer.description ? (
            <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-[#a9b6cb]">{offer.description}</p>
          ) : null}
        </div>
        {limitText ? (
          <span className="tabular shrink-0 rounded-md border border-[rgba(236,217,173,0.25)] px-1.5 py-0.5 text-[11px] text-[#e8c982]">
            {limitText}
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1">
        {offer.rewards.map((reward, index) => {
          const iconSrc = getTreasureIconUrl(reward.key);
          return (
            <span
              key={`reward-${reward.kind}-${reward.key}-${index}`}
              className="inline-flex items-center gap-1 rounded-md border border-[#5ec4b6]/35 bg-[#5ec4b6]/10 px-1.5 py-0.5 text-[11px] font-semibold text-[#9fe6d6]"
            >
              {iconSrc ? (
                <img src={iconSrc} alt="" className="h-4 w-4 shrink-0 rounded-sm object-contain" loading="lazy" />
              ) : null}
              得 {formatGrantText(reward)}
            </span>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-1">
        {offer.costOptions.map((option, index) => (
          <span
            key={`cost-${index}`}
            className="rounded-md border border-[#e8c982]/30 bg-[#e8c982]/8 px-1.5 py-0.5 text-[11px] font-semibold text-[#efd9a3]"
          >
            付 {formatCostOptions(option)}
          </span>
        ))}
      </div>

      {!offer.available && offer.unavailableReason ? (
        <p className="text-[11px] leading-4 text-[#f39b8b]">{offer.unavailableReason}</p>
      ) : null}
      {offer.available && offer.requiredLevel && offer.requiredLevel > 1 ? (
        <p className="text-[11px] text-[#a9b6cb]">需要主公等级 Lv.{offer.requiredLevel}</p>
      ) : null}
      {offer.available && offer.requiredVipLevel && offer.requiredVipLevel > 0 ? (
        <p className="text-[11px] text-[#a9b6cb]">需要仙缘 VIP {offer.requiredVipLevel}</p>
      ) : null}

      <button
        type="button"
        onClick={onBuy}
        disabled={disabled}
        data-testid={`shop-buy-${offer.offerId}`}
        className={`${PRIMARY_BTN} mt-auto ${FOCUS_RING}`}
      >
        {busy ? '处理中…' : offer.available ? '购买' : '暂不可购'}
      </button>
    </article>
  );
}

export function LimitedShopCard({
  item,
  busy,
  windowOpen = true,
  onBuy,
}: {
  item: P97LimitedShopItemView;
  busy: boolean;
  windowOpen?: boolean;
  onBuy: () => void;
}) {
  const disabled = busy || !windowOpen || !item.available || !item.canAfford;
  const discountText =
    item.originalPrice > 0
      ? `${((item.price / item.originalPrice) * 10).toFixed(1)}折`
      : null;
  const buttonText = busy
    ? '购买中…'
    : !windowOpen
      ? '本期已结束'
      : item.purchased
        ? '本期已购买'
        : !item.available
          ? '暂不可购'
          : !item.canAfford
            ? '金币不足'
            : '立即购买';
  return (
    <article
      data-testid={`shop-limited-item-${item.itemId}`}
      className={`${CARD} flex min-w-0 flex-col gap-2 border-[rgba(232,201,130,0.34)] p-3`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate text-[13px] font-bold text-[#fbf6e8]">{item.name}</h4>
          <p className="mt-1 text-[11px] leading-4 text-[#a9b6cb]">{item.description}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className="rounded-md border border-[#e8c982]/30 bg-[#e8c982]/10 px-1.5 py-0.5 text-[11px] font-semibold text-[#e8c982]">
            品质 {item.quality}
          </span>
          {discountText ? (
            <span className="rounded-md border border-[#d66c5a]/35 bg-[#d66c5a]/12 px-1.5 py-0.5 text-[11px] font-bold text-[#ffc1b6]">
              {discountText}
            </span>
          ) : null}
        </div>
      </div>

      {item.reward ? (
        <div className="flex flex-wrap gap-1">
          <span className="inline-flex items-center gap-1 rounded-md border border-[#5ec4b6]/35 bg-[#5ec4b6]/10 px-2 py-0.5 text-[11px] font-semibold text-[#9fe6d6]">
            {getTreasureIconUrl(item.reward.key) ? (
              <img
                src={getTreasureIconUrl(item.reward.key)!}
                alt=""
                className="h-4 w-4 shrink-0 rounded-sm object-contain"
                loading="lazy"
              />
            ) : null}
            得 {formatGrantText(item.reward)}
          </span>
          {item.purchased ? (
            <span className="rounded-md border border-[#5ec4b6]/35 px-2 py-0.5 text-[11px] text-[#9fe6d6]">
              已购 1/1
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-end justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <span className="text-[11px] text-[#8f9db4] line-through">
            原价 {formatNumber(item.originalPrice)}
          </span>
          <span className="tabular text-[15px] font-bold text-[#f7e5b6]">
            {formatNumber(item.price)} 金币
          </span>
        </div>
        <span className="tabular text-[11px] text-[#c7d2e3]">限购 1 次</span>
      </div>

      {!item.available && item.unavailableReason ? (
        <p className="text-[11px] leading-4 text-[#f39b8b]">{item.unavailableReason}</p>
      ) : !item.canAfford ? (
        <p className="text-[11px] leading-4 text-[#f39b8b]">当前金币不足，可先参与免费玩法或活动积累。</p>
      ) : null}

      <button
        type="button"
        onClick={onBuy}
        disabled={disabled}
        data-testid={`shop-limited-buy-${item.itemId}`}
        className={`${PRIMARY_BTN} mt-auto ${FOCUS_RING}`}
      >
        {buttonText}
      </button>
    </article>
  );
}

function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-2 mt-1 flex items-baseline gap-2">
      <h3 className="font-display text-[13px] font-bold tracking-wide text-[#e8c982]">{title}</h3>
      {hint ? <span className="text-[11px] text-[#a9b6cb]">{hint}</span> : null}
    </div>
  );
}

function MetricChip({ label, value, tone = 'default' }: { label: string; value: string; tone?: 'default' | 'gold' | 'teal' }) {
  const toneClass =
    tone === 'gold' ? 'text-[#e8c982]' : tone === 'teal' ? 'text-[#9fe6d6]' : 'text-[#f8f5ec]';
  return (
    <div className="rounded-lg border border-[rgba(236,217,173,0.2)] bg-[rgba(15,24,40,0.55)] px-2.5 py-1.5">
      <div className="text-[10px] uppercase tracking-wider text-[#8f9db4]">{label}</div>
      <div className={`tabular mt-0.5 text-[13px] font-bold ${toneClass}`}>{value}</div>
    </div>
  );
}

export function ShopPanel({ initialTab = 'market', onClose }: ShopPanelProps) {
  const pushToast = useUiStore((state) => state.pushToast);
  const closeModal = useUiStore((state) => state.closeModal);

  const [tab, setTab] = useState<ShopTab>(initialTab);
  const [limited, setLimited] = useState<P97LimitedShopCatalogResponse | null>(null);
  const [limitedClock, setLimitedClock] = useState(0);
  const [catalogs, setCatalogs] = useState<Partial<Record<Wp7ShopType, Wp7ShopCatalogResponse>>>({});
  const [wealth, setWealth] = useState<Wp7WealthExchangeState | null>(null);
  const [practice, setPractice] = useState<Wp7PracticeExchangeCatalogResponse | null>(null);
  const [god, setGod] = useState<Wp7GodCollectStateResponse | null>(null);
  const [depot, setDepot] = useState<Wp7DepotStateResponse | null>(null);
  const [vip, setVip] = useState<Wp7VipPrivilegesResponse | null>(null);
  const [back, setBack] = useState<Wp7BuybackListResponse | null>(null);
  const [exchangeQty, setExchangeQty] = useState(1);
  const [exchangeAuto, setExchangeAuto] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [runtimeConfig, setRuntimeConfig] = useState<PaymentRuntimeConfig | null>(null);

  const handleClose = useCallback(() => {
    if (onClose) onClose();
    else closeModal();
  }, [onClose, closeModal]);

  const refreshPlayer = useCallback(() => {
    void usePlayerStore.getState().fetchState({ silent: true });
  }, []);

  const loadTab = useCallback(async (target: ShopTab) => {
    setLoading(true);
    setLoadError(false);
    try {
      switch (target) {
        case 'limited': {
          const [catalog, runtime] = await Promise.all([
            p97LimitedShopApi.catalog(),
            configApi.runtime().catch(() => null),
          ]);
          setLimited(catalog);
          setLimitedClock(catalog.serverNow);
          if (runtime) setRuntimeConfig(runtime);
          break;
        }
        case 'market': {
          const [market, simple] = await Promise.all([wp7ShopApi.catalog('market'), wp7ShopApi.catalog('simple')]);
          setCatalogs((prev) => ({ ...prev, market, simple }));
          break;
        }
        case 'mystery': {
          const mystery = await wp7ShopApi.catalog('mystery');
          setCatalogs((prev) => ({ ...prev, mystery }));
          break;
        }
        case 'exchange': {
          const exchange = await wp7ShopApi.catalog('exchange');
          setCatalogs((prev) => ({ ...prev, exchange }));
          break;
        }
        case 'diamond': {
          const diamond = await wp7ShopApi.catalog('diamond');
          setCatalogs((prev) => ({ ...prev, diamond }));
          break;
        }
        case 'vip': {
          const [vipDaily, privileges] = await Promise.all([
            wp7ShopApi.catalog('vip_daily'),
            wp7ShopApi.vipPrivileges(),
          ]);
          setCatalogs((prev) => ({ ...prev, vip_daily: vipDaily }));
          setVip(privileges);
          break;
        }
        case 'workshop': {
          const [wealthState, practiceCatalog, godState, depotState] = await Promise.all([
            wp7ShopApi.wealthState(),
            wp7ShopApi.practiceCatalog(),
            wp7ShopApi.godState(),
            wp7ShopApi.depotState(),
          ]);
          setWealth(wealthState);
          setPractice(practiceCatalog);
          setGod(godState);
          setDepot(depotState);
          break;
        }
        case 'back': {
          setBack(await wp7ShopApi.buybackList());
          break;
        }
      }
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTab(tab);
  }, [tab, loadTab]);

  useEffect(() => {
    if (tab !== 'limited' || !limited?.active || !limited.window) return undefined;
    return startLimitedShopCountdown({
      serverNow: limitedClock,
      endsAt: limited.window.endsAt,
      onTick: setLimitedClock,
      onExpire: () => {
        void loadTab('limited');
      },
    });
  }, [limited?.active, limited?.serverNow, limited?.window?.endsAt, loadTab, tab]);

  const runAction = useCallback(
    async (key: string, action: () => Promise<void>, onSuccess?: () => void) => {
      if (busyKey !== null) return;
      setBusyKey(key);
      try {
        await action();
        onSuccess?.();
      } catch {
        // apiRequest 已统一弹出错误 Toast
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey],
  );

  const handleBuy = useCallback(
    (shopType: Wp7ShopType, offer: Wp7ShopOfferView, options?: { quantity?: number; auto?: boolean }) => {
      void runAction(
        `buy:${offer.offerId}`,
        async () => {
          const result = await wp7ShopApi.buy(shopType, {
            offerId: offer.offerId,
            optionIndex: 0,
            ...(options?.quantity !== undefined ? { quantity: options.quantity } : {}),
            ...(options?.auto !== undefined ? { auto: options.auto } : {}),
            requestId: makeRequestId('buy'),
          });
          pushToast({
            tone: 'reward',
            title: options?.auto ? `自动兑换 ×${result.quantity} 成功` : `已购入 ${offer.name}`,
            message: formatRewardSummary(result.rewards),
          });
          refreshPlayer();
          await loadTab(tab);
        },
      );
    },
    [busyKey, loadTab, pushToast, refreshPlayer, runAction, tab],
  );

  const handleLimitedBuy = useCallback(
    (item: P97LimitedShopItemView) => {
      void runAction(`limited:${item.itemId}`, async () => {
        const result = await p97LimitedShopApi.buy(
          item.itemId,
          makeRequestId('limited-shop'),
        );
        pushToast({
          tone: 'reward',
          title: '限时特惠购买成功',
          message: `消耗金币 ${formatNumber(result.pricePaid)} · 获得 ${
            item.reward
              ? formatGrantText(item.reward)
              : `奖励 ×${result.rewards.length}`
          }`,
        });
        refreshPlayer();
        await loadTab('limited');
      });
    },
    [loadTab, pushToast, refreshPlayer, runAction],
  );

  const handleLimitedRefresh = useCallback(() => {
    if (loading) return;
    void loadTab('limited');
  }, [loadTab, loading]);

  const currentCatalog =
    tab === 'vip'
      ? catalogs.vip_daily
      : tab === 'market'
        ? catalogs.market
        : tab === 'mystery'
          ? catalogs.mystery
          : tab === 'exchange'
            ? catalogs.exchange
            : tab === 'diamond'
              ? catalogs.diamond
              : undefined;
  const wallet =
    catalogs.market?.wallet ??
    catalogs.mystery?.wallet ??
    catalogs.exchange?.wallet ??
    catalogs.diamond?.wallet ??
    catalogs.vip_daily?.wallet ??
    wealth?.wallet ??
    practice?.wallet ??
    god?.wallet ??
    depot?.wallet ??
    null;

  const mystery = catalogs.mystery;
  const limitedRemainingSec =
    limited?.window && limited.active
      ? Math.max(0, Math.ceil((limited.window.endsAt - limitedClock) / 1000))
      : 0;
  const exchangeOffers = useMemo(
    () => catalogs.exchange?.offers ?? [],
    [catalogs.exchange],
  );

  const handleRefreshMystery = () => {
    void runAction(
      'mystery:refresh',
      async () => {
        const res = await wp7ShopApi.refreshMystery(makeRequestId('mystery-refresh'));
        setCatalogs((prev) => ({ ...prev, mystery: res.catalog }));
        pushToast({
          tone: 'info',
          title: '神秘商店已刷新',
          message: `今日已刷新 ${res.catalog.mystery?.refreshCount ?? 0}/${res.catalog.mystery?.maxRefreshes ?? 0} 次`,
        });
        refreshPlayer();
      },
    );
  };

  const handleSpecialDay = () => {
    void runAction('mystery:special', async () => {
      const res = await wp7ShopApi.activateSpecialDay(makeRequestId('mystery-special'));
      setCatalogs((prev) => ({ ...prev, mystery: res.catalog }));
      const day = res.catalog.mystery?.specialDay;
      pushToast({
        tone: 'reward',
        title: '神秘特殊日已开启',
        message: day ? `${day.label} · 限定商品 ×${res.catalog.specialOffers.length}` : '特殊日已更新',
      });
      refreshPlayer();
    });
  };

  const handleBuyback = (buybackId: string, name: string) => {
    void runAction(`buyback:${buybackId}`, async () => {
      const res = await wp7ShopApi.buybackBuy(buybackId, makeRequestId('buyback'));
      pushToast({
        tone: 'reward',
        title: `已回购 ${name}`,
        message: `消耗铜钱 ${formatNumber(res.backPrice)} · 数量 ×${res.quantity}`,
      });
      refreshPlayer();
      await loadTab('back');
    });
  };

  const handleWealth = () => {
    void runAction('workshop:wealth', async () => {
      const res = await wp7ShopApi.wealthExchange(makeRequestId('wealth'));
      pushToast({
        tone: 'reward',
        title: res.crit ? '招财暴击！' : '招财成功',
        message: `消耗金币 ${res.goldCost} · 获得铜钱 ${formatNumber(res.copperGained)}（第 ${res.attempt}/${res.dailyLimit} 次）`,
      });
      refreshPlayer();
      await loadTab('workshop');
    });
  };

  const handlePractice = (mode: 'money' | 'exp' | 'gold', label: string) => {
    void runAction(`workshop:practice:${mode}`, async () => {
      const res = await wp7ShopApi.practiceExchange(mode, makeRequestId('practice'));
      pushToast({
        tone: 'reward',
        title: `${label}成功`,
        message: `${formatGrantText(res.reward)} · 今日 ${res.used}/${res.dailyLimit} 次`,
      });
      refreshPlayer();
      await loadTab('workshop');
    });
  };

  const handleGodCollect = () => {
    void runAction('workshop:god', async () => {
      const res = await wp7ShopApi.godCollect(makeRequestId('god'));
      pushToast({
        tone: 'reward',
        title: '天神赐宝',
        message: `获得铭石 ×${formatNumber(res.stone)} · 今日 ${res.timesUsed}/${res.dailyLimit} 次`,
      });
      refreshPlayer();
      await loadTab('workshop');
    });
  };

  const handleDepotExpand = () => {
    void runAction('workshop:depot', async () => {
      const res = await wp7ShopApi.depotExpand(makeRequestId('depot'));
      pushToast({
        tone: 'reward',
        title: `仓库扩容至 ${res.currentSlots} 格`,
        message: `消耗金币 ${res.goldCost} · 新增 ${res.slotsGained} 格`,
      });
      refreshPlayer();
      await loadTab('workshop');
    });
  };

  const busy = busyKey !== null;

  return (
    <section
      aria-label="坊市与资源工坊"
      data-testid="shop-panel"
      className={`hud-safe relative flex h-full w-full flex-col overflow-hidden text-[#f8f5ec] ${PANEL_SURFACE}`}
    >
      <header className="flex min-h-[48px] shrink-0 items-center justify-between gap-2 border-b border-[rgba(236,217,173,0.24)] bg-[rgba(25,36,54,0.62)] px-3">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles size={16} className="shrink-0 text-[#e8c982]" aria-hidden="true" />
          <h2 className="truncate font-display text-[15px] font-bold tracking-wider text-[#f3dfae]">坊市 · 资源工坊</h2>
          <button
            type="button"
            onClick={() => {
              handleClose();
              useUiStore.getState().openModal({ type: 'player-mall' });
            }}
            className={`shrink-0 rounded border border-[rgba(236,217,173,0.34)] bg-[rgba(242,213,143,0.12)] px-2 py-1 text-[11px] font-semibold text-[#f7e5b6] hover:border-[#f2d58f] ${FOCUS_RING}`}
          >
            尊享商城
          </button>
        </div>
        <nav aria-label="坊市分页" className="flex min-w-0 flex-1 items-stretch justify-end gap-0.5 overflow-x-auto">
          {TABS.map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`shop-tab-${item.key}`}
                onClick={() => setTab(item.key)}
                className={`relative inline-flex min-h-[48px] shrink-0 items-center px-2 text-[12px] font-bold sm:px-3 sm:text-[13px] ${FOCUS_RING} ${
                  active ? 'text-[#e8c982]' : 'text-[#c7d2e3]/75 hover:text-[#f8f5ec]'
                }`}
              >
                {item.label}
                {active ? (
                  <span aria-hidden="true" className="absolute inset-x-1.5 bottom-0 h-[2px] rounded-full bg-[#e8c982]" />
                ) : null}
              </button>
            );
          })}
        </nav>
        <button
          type="button"
          onClick={handleClose}
          aria-label="关闭坊市面板"
          data-testid="shop-close-btn"
          className={`inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-lg text-[#d5dceb] hover:bg-white/[0.08] hover:text-[#e8c982] ${FOCUS_RING}`}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2.5 thin-scroll">
        {wallet ? (
          <div className="mb-3 flex flex-wrap gap-1.5" data-testid="shop-wallet-strip">
            <MetricChip label="铜钱" value={formatNumber(wallet.copper)} tone="gold" />
            <MetricChip label="金币" value={formatNumber(wallet.gold)} tone="gold" />
            <MetricChip label="灵气" value={formatNumber(wallet.spirit)} />
            <MetricChip label="战魂" value={formatNumber(wallet.practice)} tone="teal" />
            <MetricChip label="金钻" value={formatNumber(wallet.currencies.diamond ?? 0)} tone="teal" />
            <MetricChip label="铭石" value={formatNumber(wallet.currencies.stone ?? 0)} tone="teal" />
            <MetricChip label="仙缘" value={`VIP ${wallet.vipLevel}`} tone="gold" />
          </div>
        ) : null}

        {loadError ? (
          <div className="rounded-lg border border-[#c65a4a]/40 bg-[#c65a4a]/10 p-3 text-[12px] text-[#f7b1a6]">
            坊市数据加载失败，请稍后重试。
          </div>
        ) : loading && !currentCatalog && !wealth && !limited ? (
          <div className="flex min-h-[160px] items-center justify-center text-[13px] text-[#a9b6cb]">坊市账册载入中…</div>
        ) : null}

        {tab === 'market' && !loadError ? (
          <div className="space-y-4" data-testid="shop-tab-content-market">
            <section>
              <SectionTitle title="简易商店" hint="神赐 / 争霸竞猜积分兑换（全部可购）" />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {(catalogs.simple?.offers ?? []).map((offer) => (
                  <OfferCard
                    key={offer.offerId}
                    offer={offer}
                    busy={busyKey === `buy:${offer.offerId}`}
                    onBuy={() => handleBuy('simple', offer)}
                  />
                ))}
              </div>
            </section>
            <section>
              <SectionTitle
                title="常规市场"
                hint="坊市常驻珍宝，按当前可购状态展示"
              />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {(catalogs.market?.offers ?? []).map((offer) => (
                  <OfferCard
                    key={offer.offerId}
                    offer={offer}
                    busy={busyKey === `buy:${offer.offerId}`}
                    onBuy={() => handleBuy('market', offer)}
                  />
                ))}
              </div>
            </section>
          </div>
        ) : null}

        {tab === 'mystery' && !loadError && mystery ? (
          <div className="space-y-3" data-testid="shop-tab-content-mystery">
            <div className={`${CARD} flex flex-wrap items-center justify-between gap-2 p-3`}>
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-[#fbf6e8]">{mystery.title}</div>
                <div className="mt-0.5 text-[11px] text-[#a9b6cb]">
                  今日刷新 <span className="tabular">{mystery.mystery?.refreshCount ?? 0}/{mystery.mystery?.maxRefreshes ?? 0}</span>
                </div>
                {mystery.mystery?.specialDay ? (
                  <div className="mt-1 text-[11px] font-semibold text-[#e8c982]">
                    当前特殊日：{mystery.mystery.specialDay.label}（第 {mystery.mystery.specialDay.dayOffset} 天）
                  </div>
                ) : (
                  <div className="mt-1 text-[11px] text-[#8f9db4]">
                    今日非特殊日
                    {mystery.mystery?.upcomingSpecialDays[0]
                      ? ` · 下个特殊日：第 ${mystery.mystery.upcomingSpecialDays[0].dayOffset} 天（${mystery.mystery.upcomingSpecialDays[0].label}）`
                      : ''}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleRefreshMystery}
                  disabled={busy || (mystery.mystery?.refreshCount ?? 0) >= (mystery.mystery?.maxRefreshes ?? 0)}
                  data-testid="shop-mystery-refresh"
                  className={`${GHOST_BTN} ${FOCUS_RING}`}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  {busyKey === 'mystery:refresh' ? '刷新中…' : '刷新货架'}
                </button>
                <button
                  type="button"
                  onClick={handleSpecialDay}
                  disabled={busy}
                  data-testid="shop-mystery-special-day"
                  className={`${PRIMARY_BTN} ${FOCUS_RING}`}
                >
                  <Sparkles size={14} aria-hidden="true" />
                  {busyKey === 'mystery:special' ? '开启中…' : '开启特殊日'}
                </button>
              </div>
            </div>

            {mystery.specialOffers.length > 0 ? (
              <section data-testid="shop-mystery-special-offers">
                <SectionTitle title="特殊日限定" hint="每件限购 1 次" />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {mystery.specialOffers.map((offer) => (
                    <OfferCard
                      key={offer.offerId}
                      offer={offer}
                      busy={busyKey === `buy:${offer.offerId}`}
                      highlighted
                      onBuy={() => handleBuy('mystery', offer)}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            <section>
              <SectionTitle title="今日货架" hint="每日 6 件 · 同一天同种子可复现" />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {mystery.offers.map((offer) => (
                  <OfferCard
                    key={offer.offerId}
                    offer={offer}
                    busy={busyKey === `buy:${offer.offerId}`}
                    onBuy={() => handleBuy('mystery', offer)}
                  />
                ))}
              </div>
            </section>
          </div>
        ) : null}

        {tab === 'exchange' && !loadError ? (
          <div className="space-y-3" data-testid="shop-tab-content-exchange">
            <div className={`${CARD} flex flex-wrap items-end gap-3 p-3`}>
              <div className="min-w-[220px] flex-1">
                <div className="mb-1 text-[12px] text-[#a9b6cb]">批量数量（1–99）</div>
                <QuantityStepper
                  value={exchangeQty}
                  min={1}
                  max={99}
                  tone="stage"
                  testId="shop-exchange-quantity"
                  ariaLabel="批量兑换数量"
                  onChange={setExchangeQty}
                />
              </div>
              <div className="min-w-[220px]" data-testid="shop-exchange-auto">
                <ToggleSwitch
                  checked={exchangeAuto}
                  onCheckedChange={setExchangeAuto}
                  label="自动兑换"
                  description="VIP6 解锁，按最大可负担数量批量兑换"
                />
              </div>
              <span className="ml-auto text-[11px] text-[#a9b6cb]">
                可购 {exchangeOffers.filter((offer) => offer.available).length}/{exchangeOffers.length} 项 · 左栏支付可选
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {exchangeOffers.map((offer) => (
                <OfferCard
                  key={offer.offerId}
                  offer={offer}
                  busy={busyKey === `buy:${offer.offerId}`}
                  onBuy={() =>
                    handleBuy(
                      'exchange',
                      offer,
                      exchangeAuto
                        ? { auto: true, ...(exchangeQty > 1 ? { quantity: exchangeQty } : {}) }
                        : { quantity: exchangeQty },
                    )
                  }
                />
              ))}
            </div>
          </div>
        ) : null}

        {tab === 'diamond' && !loadError && catalogs.diamond ? (
          <div className="space-y-2" data-testid="shop-tab-content-diamond">
            <SectionTitle title={catalogs.diamond.title} hint={catalogs.diamond.subtitle} />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {catalogs.diamond.offers.map((offer) => (
                <OfferCard
                  key={offer.offerId}
                  offer={offer}
                  busy={busyKey === `buy:${offer.offerId}`}
                  onBuy={() => handleBuy('diamond', offer)}
                />
              ))}
            </div>
          </div>
        ) : null}

        {tab === 'vip' && !loadError ? (
          <div className="space-y-3" data-testid="shop-tab-content-vip">
            {vip ? (
              <div className={`${CARD} p-3`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="text-[13px] font-bold text-[#fbf6e8]">
                    仙缘 VIP {vip.level} · 成长值 <span className="tabular">{formatNumber(vip.growth)}</span>
                    {vip.nextLevelGrowth !== null ? (
                      <span className="ml-1 text-[11px] font-normal text-[#a9b6cb]">/ 下一档 {formatNumber(vip.nextLevelGrowth)}</span>
                    ) : null}
                  </div>
                  <span className="rounded-md border border-[#5ec4b6]/35 bg-[#5ec4b6]/10 px-2 py-0.5 text-[11px] text-[#9fe6d6]">
                    仅签到 / CDK / 免费玩法产出，无充值
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  <MetricChip label="每日招财" value={`${vip.current.changeGoldTimes} 次`} tone="gold" />
                  <MetricChip label="天神赐宝" value={`${vip.current.godHarvestTimes} 次`} tone="teal" />
                  <MetricChip label="体力购买" value={`${vip.current.staminaBuyTimes} 次`} />
                  <MetricChip label="竞技场购买" value={`${vip.current.challengeBuyTimes} 次`} />
                </div>
                <p className="mt-2 text-[12px] text-[#a9b6cb]">
                  等级奖励 {vip.levelRewards.length} 档 · 每日礼 {vip.dailyGifts.length} 档 · 专属权益{' '}
                  {vip.levelPatchs.length} 档
                </p>
                <details className="mt-2">
                  <summary className="cursor-pointer text-[12px] font-semibold text-[#e8c982]">查看 11 档特权画卷</summary>
                  <div className="thin-scroll mt-2 flex gap-2 overflow-x-auto pb-1">
                    {vip.levels.map((row) => {
                      const active = row.vipLevel === vip.level;
                      return (
                        <article
                          key={row.vipLevel}
                          className={`min-w-[126px] shrink-0 rounded-xl border p-2.5 text-[12px] ${
                            active
                              ? 'border-[#e8c982]/65 bg-[#e8c982]/14 text-[#fbf0cf]'
                              : 'border-white/12 bg-white/[0.04] text-[#d5dceb]'
                          }`}
                        >
                          <div className="mb-1.5 font-display text-[13px] font-bold text-[#e8c982]">
                            VIP {row.vipLevel}
                          </div>
                          <div className="space-y-0.5 tabular-nums text-[12px]">
                            <div className="flex justify-between gap-2">
                              <span className="text-[#96a4bd]">招财</span>
                              <span>{row.changeGoldTimes} 次</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-[#96a4bd]">天神</span>
                              <span>{row.godHarvestTimes} 次</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-[#96a4bd]">体力</span>
                              <span>{row.staminaBuyTimes} 次</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-[#96a4bd]">挑战</span>
                              <span>{row.challengeBuyTimes} 次</span>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </details>
              </div>
            ) : null}
            <SectionTitle title="VIP 每日商店" hint="随仙缘等级解锁折扣商品，每日限购 1 次" />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(catalogs.vip_daily?.offers ?? []).map((offer) => (
                <OfferCard
                  key={offer.offerId}
                  offer={offer}
                  busy={busyKey === `buy:${offer.offerId}`}
                  onBuy={() => handleBuy('vip_daily', offer)}
                />
              ))}
            </div>
          </div>
        ) : null}

        {tab === 'workshop' && !loadError ? (
          <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2" data-testid="shop-tab-content-workshop">
            {wealth ? (
              <section className={`${CARD} p-3`}>
                <SectionTitle title="招财 · 金币换铜钱" hint={`每日 ${wealth.dailyLimit} 次`} />
                <div className="flex flex-wrap gap-1.5">
                  <MetricChip label="消耗金币" value={`${wealth.goldCost}`} tone="gold" />
                  <MetricChip label="基础铜钱" value={formatNumber(wealth.baseCopper)} tone="gold" />
                  <MetricChip label="暴击率" value={`${wealth.critChancePct}%`} tone="teal" />
                  <MetricChip label="暴击倍率" value={`×${wealth.critMultiplier}`} tone="teal" />
                  <MetricChip label="今日已用" value={`${wealth.used}/${wealth.dailyLimit}`} />
                </div>
                <button
                  type="button"
                  onClick={handleWealth}
                  disabled={busy || wealth.remaining <= 0}
                  data-testid="shop-wealth-btn"
                  className={`${PRIMARY_BTN} mt-2.5 w-full ${FOCUS_RING}`}
                >
                  <Coins size={15} aria-hidden="true" />
                  {busyKey === 'workshop:wealth' ? '招财中…' : wealth.remaining > 0 ? `招财（剩余 ${wealth.remaining} 次）` : '今日次数已用尽'}
                </button>
              </section>
            ) : null}

            {god ? (
              <section className={`${CARD} p-3`}>
                <SectionTitle title="天神赐宝 · 铭石" hint={`Lv.${god.unlockLevel} 开放`} />
                <div className="flex flex-wrap gap-1.5">
                  <MetricChip label="当前等级" value={`Lv.${god.level}`} />
                  <MetricChip label="基础产量" value={formatNumber(god.baseStone)} tone="teal" />
                  <MetricChip label="今日已领" value={`${god.timesUsed}/${god.dailyLimit}`} />
                </div>
                {god.unlocked ? null : (
                  <p className="mt-2 text-[11px] text-[#f39b8b]">主公达到 Lv.{god.unlockLevel} 后开放天神赐宝。</p>
                )}
                <button
                  type="button"
                  onClick={handleGodCollect}
                  disabled={busy || !god.unlocked || god.remaining <= 0 || god.baseStone <= 0}
                  data-testid="shop-god-btn"
                  className={`${PRIMARY_BTN} mt-2.5 w-full ${FOCUS_RING}`}
                >
                  <Flame size={15} aria-hidden="true" />
                  {busyKey === 'workshop:god' ? '领取中…' : god.unlocked ? `领取铭石 ×${formatNumber(god.baseStone)}` : '尚未开放'}
                </button>
              </section>
            ) : null}

            {practice ? (
              <section className={`${CARD} p-3 lg:col-span-2`}>
                <SectionTitle title="战魂兑换 · 铜钱 / 经验 / 金币" hint={`主公 Lv.${practice.level} · 仙缘 VIP ${practice.vipLevel}`} />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {practice.modes.map((mode) => (
                    <div
                      key={mode.mode}
                      className="flex flex-col gap-1.5 rounded-lg border border-[rgba(236,217,173,0.2)] bg-[rgba(15,24,40,0.55)] p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-bold text-[#fbf6e8]">{mode.label}</span>
                        <span className="tabular text-[11px] text-[#e8c982]">{mode.used}/{mode.dailyLimit}</span>
                      </div>
                      <p className="text-[11px] leading-4 text-[#a9b6cb]">{mode.description}</p>
                      {mode.cost && mode.reward ? (
                        <p className="text-[11px] text-[#9fe6d6]">
                          {formatGrantText(mode.cost)} → {formatGrantText(mode.reward)}
                        </p>
                      ) : null}
                      {!mode.available && mode.unavailableReason ? (
                        <p className="text-[11px] text-[#f39b8b]">{mode.unavailableReason}</p>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => handlePractice(mode.mode, mode.label)}
                        disabled={busy || !mode.available}
                        data-testid={`shop-practice-btn-${mode.mode}`}
                        className={`${PRIMARY_BTN} mt-auto w-full ${FOCUS_RING}`}
                      >
                        {busyKey === `workshop:practice:${mode.mode}` ? '兑换中…' : '兑换'}
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {depot ? (
              <section className={`${CARD} p-3 lg:col-span-2`}>
                <SectionTitle title="仓库扩容" hint={`当前 ${depot.currentSlots}/${depot.maxSlots} 格`} />
                <div className="flex flex-wrap gap-1.5">
                  <MetricChip label="基础格位" value={`${depot.baseSlots}`} />
                  <MetricChip label="已购档位" value={`${depot.purchasedTiers}/${depot.tiers.length}`} />
                  <MetricChip label="每档新增" value={`+${depot.slotsPerTier}`} tone="teal" />
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {depot.tiers.map((tier) => (
                    <span
                      key={tier.tier}
                      className={`rounded-md border px-2 py-1 text-[11px] ${
                        tier.purchased
                          ? 'border-[#5ec4b6]/40 bg-[#5ec4b6]/12 text-[#9fe6d6]'
                          : 'border-[rgba(236,217,173,0.22)] text-[#c7d2e3]'
                      }`}
                    >
                      #{tier.tier} · {tier.goldCost} 金币
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleDepotExpand}
                  disabled={busy || depot.purchasedTiers >= depot.tiers.length}
                  data-testid="shop-depot-btn"
                  className={`${PRIMARY_BTN} mt-2.5 w-full sm:w-auto ${FOCUS_RING}`}
                >
                  <ArrowDownUp size={15} aria-hidden="true" />
                  {busyKey === 'workshop:depot'
                    ? '扩容中…'
                    : depot.purchasedTiers >= depot.tiers.length
                      ? '已达最大仓库格位'
                      : `扩容 +${depot.slotsPerTier} 格（${depot.tiers[depot.purchasedTiers]?.goldCost ?? 0} 金币）`}
                </button>
              </section>
            ) : null}
          </div>
        ) : null}

        {tab === 'limited' && !loadError ? (
          <div className="space-y-3" data-testid="shop-tab-content-limited">
            <div className={`${CARD} p-3`} data-testid="limited-shop-summary">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <SectionTitle
                    title="原版限时特惠"
                    hint={
                      limited?.waveId
                        ? `第 ${limited.waveId} 期 · 每日一轮`
                        : '每日一轮 · 全量原版价格与奖励'
                    }
                  />
                  <p className="text-[11px] leading-4 text-[#a9b6cb]">
                    游戏内金币购买，每期每件限购 1 次；不使用任何法币支付通道。
                  </p>
                  {runtimeConfig && !runtimeConfig.paymentChannelsEnabled ? (
                    <PaymentGateNotice
                      paymentChannelsEnabled={runtimeConfig.paymentChannelsEnabled}
                      reason={runtimeConfig.paymentDisabledReason}
                      variant="inline"
                      className="mt-2"
                    />
                  ) : null}
                </div>
                {limited ? (
                  <div className="flex flex-wrap gap-1.5">
                    <MetricChip
                      label="本期剩余"
                      value={
                        limited.active
                          ? formatCountdown(limitedRemainingSec)
                          : '未开放'
                      }
                      tone={limited.active ? 'gold' : 'default'}
                    />
                    <MetricChip
                      label="当前金币"
                      value={formatNumber(limited.wallet.gold)}
                      tone="gold"
                    />
                    <MetricChip
                      label="当前铜钱"
                      value={formatNumber(limited.wallet.copper)}
                    />
                    <button
                      type="button"
                      onClick={handleLimitedRefresh}
                      disabled={loading || busy}
                      data-testid="limited-shop-refresh"
                      title="重新读取当前或下一期限时特惠"
                      className={`${GHOST_BTN} min-h-[38px] self-stretch px-3 text-[11px] ${FOCUS_RING}`}
                    >
                      <RefreshCw
                        size={13}
                        className={loading ? 'animate-spin' : ''}
                        aria-hidden="true"
                      />
                      {loading ? '刷新中…' : '刷新本期'}
                    </button>
                  </div>
                ) : null}
              </div>
              {limited && !limited.active ? (
                <p
                  role="status"
                  className="mt-2 rounded-lg border border-[#c65a4a]/35 bg-[#c65a4a]/10 px-3 py-2 text-[11px] text-[#f7b1a6]"
                >
                  本期限时特惠尚未开放；仍可浏览原版商品与折扣预览。
                </p>
              ) : limited?.window ? (
                <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[#a9b6cb]">
                  <Clock3 size={13} aria-hidden="true" />
                  <span>
                    活动排期：{limited.window.source === 'gm_override' ? '特别加开' : '常驻周期'}
                    {' · '}
                    {new Date(limited.window.startsAt).toLocaleString()} 至{' '}
                    {new Date(limited.window.endsAt).toLocaleString()}
                  </span>
                </div>
              ) : null}
            </div>

            {limited ? (
              <div
                className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4"
                data-testid="limited-shop-items"
              >
                {limited.items.map((item) => (
                  <LimitedShopCard
                    key={item.itemId}
                    item={item}
                    busy={busyKey === `limited:${item.itemId}`}
                    windowOpen={limited.active && limitedRemainingSec > 0}
                    onBuy={() => handleLimitedBuy(item)}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {tab === 'back' && !loadError ? (
          <div className="space-y-2" data-testid="shop-tab-content-back">
            <SectionTitle title="坊市回购" hint="出售给坊市后 24 小时内可按折价买回" />
            {(back?.entries ?? []).length === 0 ? (
              <p className="rounded-lg border border-[rgba(236,217,173,0.18)] bg-[rgba(15,24,40,0.5)] p-3 text-[12px] text-[#a9b6cb]">
                暂无可回购记录。在神兵行囊出售道具/装备后会自动登记回购窗口。
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(back?.entries ?? []).map((entry) => (
                  <article key={entry.id} className={`${CARD} flex items-center justify-between gap-2 p-2.5`}>
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-bold text-[#fbf6e8]">
                        {entry.name} ×{entry.quantity}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#a9b6cb]">
                        卖出所得 {formatNumber(entry.paidCopper)} 铜钱 · 回购价 {formatNumber(entry.backPrice)} 铜钱
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#8f9db4]">
                        {entry.active ? '窗口有效' : '已回购或已过期'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleBuyback(entry.id, entry.name)}
                      disabled={busy || !entry.active}
                      data-testid={`shop-buyback-${entry.id}`}
                      className={`${PRIMARY_BTN} shrink-0 ${FOCUS_RING}`}
                    >
                      {busyKey === `buyback:${entry.id}` ? '处理中…' : '回购'}
                    </button>
                  </article>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
