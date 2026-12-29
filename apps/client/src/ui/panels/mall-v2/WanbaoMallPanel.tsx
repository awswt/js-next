import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Coins,
  Compass,
  Crown,
  Flame,
  Hammer,
  History,
  RefreshCw,
  Shield,
  Sparkles,
  Store,
  Swords,
  Wheat,
  X,
} from 'lucide-react';
import type {
  DivinityStateResponse,
  MallGoodView,
  MallOverviewResponse,
  MallRechargeTierView,
  P97LimitedShopCatalogResponse,
  P97LimitedShopItemView,
  PaymentRuntimeConfig,
  PrivilegeCardType,
  VipMeResponse,
  Wp7BuybackListResponse,
  Wp7ShopCatalogResponse,
  Wp7ShopOfferView,
  Wp7ShopType,
  Wp7VipPrivilegesResponse,
  Wp7WealthExchangeState,
} from '@js/shared';
import { formatCompactNumber, formatNumber } from '../../../lib/format';
import { divinityApi } from '../../../net/divinity-api';
import { ApiClientError, cdkApi, configApi, vipApi } from '../../../net/http';
import { makeMallRequestId, p10PlayerMallApi } from '../../../net/p10-player-mall-api';
import { p97LimitedShopApi } from '../../../net/p97-limited-shops-api';
import { makeRequestId, wp7ShopApi } from '../../../net/wp7-shop-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import {
  QuantityStepper,
  RewardIconRow,
  ScrollSheet,
  ToggleSwitch,
  TreasureCard,
} from '../../kit';
import { YuanbaoIcon } from '../../kit/YuanbaoIcon';
import { FOCUS_RING } from '../../lib/styles';
import { PracticeExchangeSection } from '../practice/PracticeExchangeSection';
import { BlackMarketShelf } from './BlackMarketShelf';
import { MallFeaturedView } from './MallFeaturedView';
import { MallPrivilegeScrollView } from './MallPrivilegeScrollView';
import { MallTreasureVaultView } from './MallTreasureVaultView';
import {
  PACK_IMAGE_BY_CATEGORY,
  SCROLL_GHOST_BTN,
  SCROLL_SEAL_BTN,
  buildOfferQuotaLabel,
  cleanOfferDisplayName,
  formatCostOption,
  formatCountdownClock,
  formatMallPrice,
  formatRewardsSummary,
  formatTimeCompact,
  grantToDisplayItem,
  isLimitedItemClean,
  isOfferClean,
  normalizeMallLabel,
  parseOfferOriginalPrice,
  resolveLimitedItemImage,
  resolveOfferImage,
  wp7QualityToItemQuality,
} from './mall-v2-shared';

function pickOfferFallbackIcon(name: string) {
  if (/护符|神符/.test(name)) return <Shield size={20} strokeWidth={1.8} aria-hidden="true" />;
  if (/装备|神兵|兵器|战印/.test(name)) return <Swords size={20} strokeWidth={1.8} aria-hidden="true" />;
  if (/矿镐|采石|玄铁|锤/.test(name)) return <Hammer size={20} strokeWidth={1.8} aria-hidden="true" />;
  if (/元宝|金/.test(name)) return <YuanbaoIcon size={20} />;
  if (/铜钱/.test(name)) return <Coins size={20} strokeWidth={1.8} aria-hidden="true" />;
  if (/体力|粮/.test(name)) return <Wheat size={20} strokeWidth={1.8} aria-hidden="true" />;
  if (/声望|封神|官职/.test(name)) return <Award size={20} strokeWidth={1.8} aria-hidden="true" />;
  if (/灵气|精魄|神晶/.test(name)) return <Sparkles size={20} strokeWidth={1.8} aria-hidden="true" />;
  return <Crown size={20} strokeWidth={1.8} aria-hidden="true" />;
}

export type WanbaoMallTab =
  | 'featured'
  | 'privilege'
  | 'limited'
  | 'market'
  | 'vault'
  | 'exchange';

export type WanbaoExchangeSubTab = 'mystery' | 'exchange' | 'workshop';

type InternalMallTab = WanbaoMallTab | 'back';

export interface WanbaoMallPanelProps {
  initialTab?: WanbaoMallTab | 'back';
  initialExchangeSubTab?: WanbaoExchangeSubTab;
  onClose?: () => void;
}

const NAV_ITEMS: ReadonlyArray<{
  key: WanbaoMallTab;
  label: string;
  compactLabel: string;
  icon: typeof Store;
}> = [
  { key: 'featured', label: '精选推荐', compactLabel: '精选推荐', icon: Sparkles },
  { key: 'privilege', label: '特权玉牌', compactLabel: '特权玉牌', icon: Crown },
  { key: 'limited', label: '限时特惠', compactLabel: '限时特惠', icon: Flame },
  { key: 'market', label: '珍宝坊市', compactLabel: '珍宝坊市', icon: Store },
  { key: 'vault', label: '元宝宝库', compactLabel: '元宝宝库', icon: Coins },
  { key: 'exchange', label: '行商与兑换', compactLabel: '行商兑换', icon: Compass },
];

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

export function WanbaoMallPanel({
  initialTab = 'featured',
  initialExchangeSubTab = 'mystery',
  onClose,
}: WanbaoMallPanelProps) {
  const pushToast = useUiStore((state) => state.pushToast);
  const closeModal = useUiStore((state) => state.closeModal);
  const openModal = useUiStore((state) => state.openModal);

  const [tab, setTab] = useState<InternalMallTab>(initialTab);
  const [exchangeSubTab, setExchangeSubTab] = useState<WanbaoExchangeSubTab>(initialExchangeSubTab);
  const [wealthState, setWealthState] = useState<Wp7WealthExchangeState | null>(null);
  const [divinityState, setDivinityState] = useState<DivinityStateResponse | null>(null);
  const [wealthLoadFailed, setWealthLoadFailed] = useState(false);
  const [divinityLoadMessage, setDivinityLoadMessage] = useState<string | null>(null);
  const [cdkCode, setCdkCode] = useState('');
  const [cdkMessage, setCdkMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [overview, setOverview] = useState<MallOverviewResponse | null>(null);
  const [runtimeConfig, setRuntimeConfig] = useState<PaymentRuntimeConfig | null>(null);
  const [limited, setLimited] = useState<P97LimitedShopCatalogResponse | null>(null);
  const [limitedClock, setLimitedClock] = useState(0);
  const [catalogs, setCatalogs] = useState<Partial<Record<Wp7ShopType, Wp7ShopCatalogResponse>>>({});
  const [vipPrivileges, setVipPrivileges] = useState<Wp7VipPrivilegesResponse | null>(null);
  const [vipMe, setVipMe] = useState<VipMeResponse | null>(null);
  const [back, setBack] = useState<Wp7BuybackListResponse | null>(null);
  const [exchangeQty, setExchangeQty] = useState(1);
  const [exchangeAuto, setExchangeAuto] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmOffer, setConfirmOffer] = useState<{
    shopType: Wp7ShopType;
    offer: Wp7ShopOfferView;
  } | null>(null);
  const [confirmOfferQty, setConfirmOfferQty] = useState(1);

  const handleClose = useCallback(() => {
    if (onClose) onClose();
    else closeModal();
  }, [closeModal, onClose]);

  const refreshPlayer = useCallback(() => {
    void usePlayerStore.getState().fetchState({ silent: true });
  }, []);

  const loadOverviewAndBadges = useCallback(async () => {
    const [overviewRes, backRes, runtimeRes] = await Promise.allSettled([
      p10PlayerMallApi.overview(),
      wp7ShopApi.buybackList(),
      configApi.runtime(),
    ]);
    if (overviewRes.status === 'fulfilled') setOverview(overviewRes.value);
    if (backRes.status === 'fulfilled') setBack(backRes.value);
    if (runtimeRes.status === 'fulfilled') setRuntimeConfig(runtimeRes.value);
    return overviewRes.status === 'fulfilled';
  }, []);

  const loadTabData = useCallback(
    async (target: InternalMallTab) => {
      setLoading(true);
      setLoadError(null);
      try {
        switch (target) {
          case 'featured':
          case 'vault': {
            const ok = await loadOverviewAndBadges();
            if (!ok) setLoadError('商城账册暂未联通，请稍后重试。');
            break;
          }
          case 'privilege': {
            const [ok, privRes, meRes, dailyRes] = await Promise.all([
              loadOverviewAndBadges(),
              wp7ShopApi.vipPrivileges().catch(() => null),
              vipApi.getMe(true).catch(() => null),
              wp7ShopApi.catalog('vip_daily').catch(() => null),
            ]);
            if (privRes) setVipPrivileges(privRes);
            if (meRes) setVipMe(meRes);
            if (dailyRes) setCatalogs((prev) => ({ ...prev, vip_daily: dailyRes }));
            if (!ok && !privRes && !meRes) setLoadError('特权玉牌数据载入失败，请稍后重试。');
            break;
          }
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
            const [market, simple, diamond] = await Promise.all([
              wp7ShopApi.catalog('market'),
              wp7ShopApi.catalog('simple'),
              wp7ShopApi.catalog('diamond').catch(() => null),
            ]);
            setCatalogs((prev) => ({
              ...prev,
              market,
              simple,
              ...(diamond ? { diamond } : {}),
            }));
            break;
          }
          case 'exchange': {
            const [mystery, exchange, wealth, divinityRes] = await Promise.all([
              wp7ShopApi.catalog('mystery'),
              wp7ShopApi.catalog('exchange'),
              wp7ShopApi.wealthState().catch(() => null),
              divinityApi
                .state({ silentError: true })
                .then((value) => ({ ok: true as const, value }))
                .catch((err: unknown) => ({
                  ok: false as const,
                  message: err instanceof Error ? err.message : '神格采矿尚未解锁或状态加载失败',
                })),
            ]);
            setCatalogs((prev) => ({ ...prev, mystery, exchange }));
            setWealthLoadFailed(wealth === null);
            if (wealth) setWealthState(wealth);
            if (divinityRes.ok) {
              setDivinityState(divinityRes.value);
              setDivinityLoadMessage(null);
            } else {
              setDivinityState(null);
              setDivinityLoadMessage(divinityRes.message);
            }
            break;
          }
          case 'back': {
            setBack(await wp7ShopApi.buybackList());
            break;
          }
        }
      } catch {
        setLoadError('万宝天阁数据载入失败，请稍后重试。');
      } finally {
        setLoading(false);
      }
    },
    [loadOverviewAndBadges],
  );

  useEffect(() => {
    void loadOverviewAndBadges();
  }, [loadOverviewAndBadges]);

  useEffect(() => {
    void loadTabData(tab);
  }, [loadTabData, tab]);

  useEffect(() => {
    if (tab !== 'limited' || !limited?.active || !limited.window) return undefined;
    return startLimitedShopCountdown({
      serverNow: limitedClock,
      endsAt: limited.window.endsAt,
      onTick: setLimitedClock,
      onExpire: () => {
        void loadTabData('limited');
      },
    });
  }, [limited?.active, limited?.serverNow, limited?.window?.endsAt, loadTabData, tab]);

  useEffect(() => {
    if (!confirmOffer) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setConfirmOffer(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmOffer]);

  const runAction = useCallback(
    async (key: string, action: () => Promise<void>) => {
      if (busyKey !== null) return;
      setBusyKey(key);
      try {
        await action();
      } catch {
        // apiRequest 已统一提示
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey],
  );

  const handleBuyGood = (good: MallGoodView, quantity: number) => {
    if (good.priceCurrency === 'rmb') {
      if (!overview?.paymentChannelsEnabled) return;
      void runAction(`buy:${good.id}`, async () => {
        const order = await p10PlayerMallApi.createPaymentOrder({
          productKind: 'mall_good',
          productRefId: good.id,
          amountCents: good.price,
          currency: 'CNY',
          idempotencyKey: makeMallRequestId('pay'),
        });
        pushToast({
          tone: 'info',
          title: '订单已生成',
          message: `单号 ${order.orderId.slice(0, 12)}（${formatMallPrice('rmb', order.amountCents)}）待支付完成`,
        });
      });
      return;
    }
    void runAction(`buy:${good.id}`, async () => {
      await p10PlayerMallApi.buy({
        goodId: good.id,
        quantity,
        requestId: makeMallRequestId('mall'),
      });
      pushToast({
        tone: 'reward',
        title: '请购成功',
        message: `已获得「${good.name}」×${quantity}`,
      });
      refreshPlayer();
      await loadOverviewAndBadges();
    });
  };

  const handleRechargeTier = (tier: MallRechargeTierView) => {
    if (!overview?.paymentChannelsEnabled) return;
    void runAction(`recharge:${tier.id}`, async () => {
      const order = await p10PlayerMallApi.createPaymentOrder({
        productKind: 'direct_recharge',
        productRefId: tier.id,
        amountCents: tier.rmbYuan * 100,
        currency: 'CNY',
        idempotencyKey: makeMallRequestId('pay'),
      });
      pushToast({
        tone: 'info',
        title: '订单已生成',
        message: `单号 ${order.orderId.slice(0, 12)}（¥${tier.rmbYuan}）待支付完成`,
      });
    });
  };

  const handleActivateCard = (cardType: PrivilegeCardType) => {
    void runAction(`pcard-act:${cardType}`, async () => {
      await p10PlayerMallApi.activatePrivilege({
        cardType,
        requestId: makeMallRequestId('pcard'),
      });
      pushToast({ tone: 'reward', title: '特权玉牌已激活', message: '立得奖励已入账' });
      refreshPlayer();
      await loadOverviewAndBadges();
    });
  };

  const handleClaimCard = (cardType: PrivilegeCardType) => {
    void runAction(`pcard-claim:${cardType}`, async () => {
      await p10PlayerMallApi.claimPrivilege({ cardType });
      pushToast({ tone: 'reward', title: '领取成功', message: '今日玉牌俸禄已入账' });
      refreshPlayer();
      await loadOverviewAndBadges();
    });
  };

  const handleClaimVipLevel = (level: number) => {
    void runAction(`vip:level:${level}`, async () => {
      const res = await vipApi.claimLevel(level, false);
      setVipMe(res.vip);
      pushToast({ tone: 'reward', title: `VIP ${level} 礼匣已领`, message: '奖励已发放到账' });
      refreshPlayer();
    });
  };

  const handleClaimVipDaily = () => {
    void runAction('vip:daily', async () => {
      const res = await vipApi.claimDaily(false);
      setVipMe(res.vip);
      pushToast({ tone: 'reward', title: '今日仙缘礼已领', message: '奖励已发放到账' });
      refreshPlayer();
    });
  };

  const handleBuyWp7Offer = (
    shopType: Wp7ShopType,
    offer: Wp7ShopOfferView,
    options?: { quantity?: number; auto?: boolean },
  ) => {
    void runAction(`buy:${offer.offerId}`, async () => {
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
        message: formatRewardsSummary(result.rewards),
      });
      // Wave 6C T6C-2：黑市折扣购买后以服务端返回的最新黑市状态（限购/售罄）即时刷新货架
      if (result.blackMarket !== undefined) {
        const blackMarket = result.blackMarket;
        setCatalogs((prev) =>
          prev.mystery ? { ...prev, mystery: { ...prev.mystery, blackMarket } } : prev,
        );
      }
      refreshPlayer();
      await loadTabData(tab);
    });
  };

  const handleLimitedBuy = (item: P97LimitedShopItemView) => {
    void runAction(`limited:${item.itemId}`, async () => {
      const result = await p97LimitedShopApi.buy(item.itemId, makeRequestId('limited-shop'));
      pushToast({
        tone: 'reward',
        title: '限时特惠请购成功',
        message: `消耗 ${formatNumber(result.pricePaid)} 元宝${
          item.reward ? ` · 获得 ${item.reward.label} ×${formatNumber(item.reward.amount)}` : ''
        }`,
      });
      refreshPlayer();
      await loadTabData('limited');
    });
  };

  const handleRefreshMystery = () => {
    void runAction('mystery:refresh', async () => {
      const res = await wp7ShopApi.refreshMystery(makeRequestId('mystery-refresh'));
      setCatalogs((prev) => ({ ...prev, mystery: res.catalog }));
      const blackMarket = res.catalog.blackMarket;
      pushToast({
        tone: 'info',
        title: '神秘行商已换新',
        message: `今日已刷新 ${res.catalog.mystery?.refreshCount ?? 0}/${res.catalog.mystery?.maxRefreshes ?? 0} 次${
          blackMarket
            ? blackMarket.active
              ? ` · 黑市开市：${blackMarket.offers.length} 件限时折扣`
              : ' · 本批黑市未开市'
            : ''
        }`,
      });
      refreshPlayer();
    });
  };

  const handleSpecialDay = () => {
    void runAction('mystery:special', async () => {
      const res = await wp7ShopApi.activateSpecialDay(makeRequestId('mystery-special'));
      setCatalogs((prev) => ({ ...prev, mystery: res.catalog }));
      const day = res.catalog.mystery?.specialDay;
      pushToast({
        tone: 'reward',
        title: '奇遇日已开启',
        message: day ? `${day.label} · 奇珍 ×${res.catalog.specialOffers.length}` : '奇遇货架已更新',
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
      await loadTabData('back');
    });
  };

  const handleWealthExchange = () => {
    void runAction('workshop:wealth', async () => {
      const res = await wp7ShopApi.wealthExchange(makeRequestId('wealth'));
      pushToast({
        tone: 'reward',
        title: res.crit ? '招财暴击！' : '招财成功',
        message: `消耗元宝 ${res.goldCost} · 获得铜钱 ${formatNumber(res.copperGained)}（第 ${res.attempt}/${res.dailyLimit} 次）`,
      });
      setWealthState((prev) =>
        prev
          ? {
              ...prev,
              used: res.attempt,
              dailyLimit: res.dailyLimit,
              remaining: Math.max(0, res.dailyLimit - res.attempt),
            }
          : prev,
      );
      refreshPlayer();
      const next = await wp7ShopApi.wealthState().catch(() => null);
      if (next) {
        setWealthState(next);
        setWealthLoadFailed(false);
      }
    });
  };

  const handleOpenDivinityMine = () => {
    openModal({ type: 'god-list', initialTab: 'divinity' });
  };

  const handleMallCdkSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = cdkCode.trim().toUpperCase();
    if (!normalized) {
      setCdkMessage({ tone: 'error', text: '请输入礼令兑换码' });
      return;
    }
    if (busyKey !== null) return;
    setBusyKey('workshop:cdk');
    setCdkMessage(null);
    try {
      const res = await cdkApi.redeem(
        { code: normalized, requestId: makeMallRequestId('cdk') },
        true,
      );
      setCdkCode('');
      setCdkMessage({
        tone: 'success',
        text: `兑换成功：获得 ${res.rewards.map((item) => `${item.label} ×${formatNumber(item.amount)}`).join('、') || '礼匣奖励'}`,
      });
      pushToast({ tone: 'reward', title: '礼令兑换成功', message: '奖励已发放到账' });
      refreshPlayer();
      await loadOverviewAndBadges();
    } catch (caught) {
      const text =
        caught instanceof ApiClientError && caught.message
          ? caught.message
          : '兑换码无效、已过期或已达使用上限';
      setCdkMessage({ tone: 'error', text });
    } finally {
      setBusyKey(null);
    }
  };

  const hasActiveBuyback = useMemo(
    () => (back?.entries ?? []).some((entry) => entry.active),
    [back?.entries],
  );

  const limitedRemainingSec =
    limited?.window && limited.active
      ? Math.max(0, Math.ceil((limited.window.endsAt - limitedClock) / 1000))
      : 0;

  const limitedCleanItems = useMemo(
    () => (limited?.items ?? []).filter(isLimitedItemClean),
    [limited?.items],
  );
  const marketOffers = useMemo(
    () => (catalogs.market?.offers ?? []).filter(isOfferClean),
    [catalogs.market?.offers],
  );
  const simpleOffers = useMemo(
    () => (catalogs.simple?.offers ?? []).filter(isOfferClean),
    [catalogs.simple?.offers],
  );
  const diamondOffers = useMemo(
    () => (catalogs.diamond?.offers ?? []).filter(isOfferClean),
    [catalogs.diamond?.offers],
  );
  const mysterySpecialOffers = useMemo(
    () => (catalogs.mystery?.specialOffers ?? []).filter(isOfferClean),
    [catalogs.mystery?.specialOffers],
  );
  const mysteryOffers = useMemo(
    () => (catalogs.mystery?.offers ?? []).filter(isOfferClean),
    [catalogs.mystery?.offers],
  );
  const exchangeOffers = useMemo(
    () => (catalogs.exchange?.offers ?? []).filter(isOfferClean),
    [catalogs.exchange?.offers],
  );

  const walletBar = overview?.wallet ??
    catalogs.market?.wallet ??
    catalogs.mystery?.wallet ??
    catalogs.exchange?.wallet ??
    catalogs.vip_daily?.wallet ??
    null;

  const openOfferConfirm = (shopType: Wp7ShopType, offer: Wp7ShopOfferView) => {
    const cap = offer.remainingToday === null ? 99 : Math.max(1, Math.min(99, offer.remainingToday));
    setConfirmOffer({ shopType, offer });
    setConfirmOfferQty(shopType === 'exchange' ? Math.min(exchangeQty, cap) : 1);
  };

  const renderOfferGrid = (
    shopType: Wp7ShopType,
    offers: readonly Wp7ShopOfferView[],
    emptyText: string,
  ) => {
    if (offers.length === 0) {
      return (
        <div className="scroll-tray rounded-[12px] px-4 py-8 text-center text-[13px] text-[#5d6475]">
          {emptyText}
        </div>
      );
    }
    const nameTotals = new Map<string, number>();
    for (const item of offers) {
      const base = cleanOfferDisplayName(item.name);
      nameTotals.set(base, (nameTotals.get(base) ?? 0) + 1);
    }
    const nameSeen = new Map<string, number>();

    return (
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {offers.map((offer) => {
          const firstCost = offer.costOptions[0];
          const priceLabel = firstCost ? formatCostOption(firstCost) : '查看详情';
          const quotaLabel = buildOfferQuotaLabel(offer);
          const rawBaseName = cleanOfferDisplayName(offer.name);
          const dupTotal = nameTotals.get(rawBaseName) ?? 1;
          const dupIdx = (nameSeen.get(rawBaseName) ?? 0) + 1;
          nameSeen.set(rawBaseName, dupIdx);
          const displayName =
            dupTotal > 1 ? `${rawBaseName} · 档${dupIdx}` : rawBaseName;

          const parsedOriginal = parseOfferOriginalPrice(offer.description);
          const rewardSummary = offer.rewards
            .map((r) => `${normalizeMallLabel(r.label)} ×${formatNumber(r.amount)}`)
            .join(' · ');
          const rawSubtitle = parsedOriginal.cleanSubtitle || rewardSummary;
          const displaySubtitle =
            rawSubtitle === rawBaseName ? `请购即得 ${rewardSummary}` : rawSubtitle;

          const imageSrc = resolveOfferImage(offer);
          const busy = busyKey === `buy:${offer.offerId}`;
          const actionLabel = busy
            ? '请购中…'
            : offer.available
              ? priceLabel
              : normalizeMallLabel(offer.unavailableReason ?? '暂不可购');
          return (
            <TreasureCard
              key={offer.offerId}
              testId={`shop-offer-${offer.offerId}`}
              name={displayName}
              subtitle={displaySubtitle}
              fallbackIcon={pickOfferFallbackIcon(displayName)}
              quality={wp7QualityToItemQuality(offer.quality)}
              priceLabel={priceLabel}
              actionLabel={actionLabel}
              disabled={busyKey !== null || !offer.available}
              onAction={() => {
                if (shopType === 'exchange' && exchangeAuto) {
                  handleBuyWp7Offer(shopType, offer, {
                    auto: true,
                    ...(exchangeQty > 1 ? { quantity: exchangeQty } : {}),
                  });
                } else {
                  openOfferConfirm(shopType, offer);
                }
              }}
              {...(imageSrc ? { imageSrc } : {})}
              {...(quotaLabel ? { quotaLabel } : {})}
              {...(parsedOriginal.originalPriceLabel
                ? { originalPriceLabel: parsedOriginal.originalPriceLabel }
                : {})}
            />
          );
        })}
      </div>
    );
  };

  return (
    <div
      className="flex h-full w-full items-center justify-center bg-[rgba(7,11,20,0.88)] sm:p-2"
      data-testid="wanbao-mall-frame"
    >
      <section
        aria-label="万宝天阁"
        data-testid="wanbao-mall-panel"
        className="hud-safe relative flex h-full max-h-[min(720px,100%,56.25vw)] w-full max-w-[1280px] flex-col overflow-hidden border-[rgba(242,213,143,0.3)] bg-[linear-gradient(155deg,#18243a_0%,#11192b_58%,#1e2433_100%)] text-[#f8f5ec] shadow-[0_24px_64px_rgba(0,0,0,0.62)] sm:rounded-[14px] sm:border"
      >
      {/* 顶部薄资源条 */}
      <header className="flex min-h-[44px] shrink-0 items-center justify-between gap-2 border-b border-[rgba(242,213,143,0.26)] bg-[rgba(14,22,38,0.88)] px-3 py-1">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles size={16} className="shrink-0 text-[#f2d58f]" aria-hidden="true" />
          <h2 className="truncate font-display text-[16px] font-bold tracking-wider text-[#fcf0cf] sm:text-[17px]">
            万宝天阁
          </h2>
        </div>

        <div className="flex min-w-0 items-center gap-2 text-[12px]">
          {walletBar ? (
            <div className="hidden items-center gap-2.5 sm:flex" data-testid="wanbao-wallet-strip">
              <span className="inline-flex items-center gap-1 tabular-nums text-[#f2d58f]" title={`元宝 ${formatNumber(walletBar.gold)}`}>
                <YuanbaoIcon size={14} />
                {formatCompactNumber(walletBar.gold)}
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums text-[#e8d5ab]" title={`铜钱 ${formatNumber(walletBar.copper)}`}>
                <Coins size={13} aria-hidden="true" />
                {formatCompactNumber(walletBar.copper)}
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums text-[#93ebd5]" title={`灵气 ${formatNumber(walletBar.spirit)}`}>
                <Sparkles size={13} aria-hidden="true" />
                {formatCompactNumber(walletBar.spirit)}
              </span>
              <span className="rounded-[6px] bg-[rgba(199,70,54,0.85)] px-2 py-0.5 font-bold tabular-nums text-[#fbf8f0]">
                VIP {walletBar.vipLevel}
              </span>
            </div>
          ) : null}

          <button
            type="button"
            onClick={handleClose}
            aria-label="关闭万宝天阁"
            data-testid="wanbao-mall-close-btn"
            className={`inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[10px] border border-[rgba(242,213,143,0.3)] text-[#e8dcc2] transition-[background-color,border-color,color] duration-150 hover:border-[#f2d58f] hover:bg-[rgba(255,255,255,0.06)] hover:text-[#fcf0cf] motion-reduce:transition-none ${FOCUS_RING}`}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* 主体：左侧窄竖排 6 栏 + 左下极简回购图标 | 右侧温润象牙宣纸内容区 */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="flex w-[108px] shrink-0 flex-col justify-between border-r border-[rgba(242,213,143,0.2)] bg-[rgba(12,18,30,0.9)] px-1 py-0.5 sm:w-[118px]">
          <nav
            aria-label="万宝天阁分页"
            role="tablist"
            className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto py-1 thin-scroll"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  ref={(node) => {
                    if (active && node) {
                      node.scrollIntoView({ block: 'nearest' });
                    }
                  }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={item.label}
                  title={item.label}
                  data-testid={`wanbao-mall-nav-${item.key}`}
                  onClick={() => setTab(item.key)}
                  className={`relative flex min-h-[40px] w-full shrink-0 items-center gap-1.5 rounded-[8px] border px-2 text-left text-[12px] font-semibold leading-tight transition-[background-color,border-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] lg:min-h-[44px] motion-reduce:transition-none ${FOCUS_RING} ${
                    active
                      ? 'border-[#f2d58f] bg-[linear-gradient(90deg,rgba(199,70,54,0.88),rgba(176,56,42,0.82))] text-[#fbf8f0] shadow-[0_4px_12px_rgba(120,30,22,0.3)]'
                      : 'border-transparent text-[#d5dceb] hover:bg-[rgba(255,255,255,0.06)] hover:text-[#fcf0cf]'
                  }`}
                >
                  <Icon size={14} className="shrink-0" aria-hidden="true" />
                  <span className="min-w-0 truncate sm:hidden">{item.compactLabel}</span>
                  <span className="hidden min-w-0 truncate sm:inline">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* 左下极简「回购」小图标（仅存在可回购记录时亮朱砂红点） */}
          <div className="mt-0.5 border-t border-[rgba(242,213,143,0.16)] pt-0.5">
            <button
              type="button"
              aria-label="坊市回购"
              title="坊市回购"
              data-testid="wanbao-mall-buyback-btn"
              onClick={() => setTab('back')}
              className={`relative flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-[8px] border text-[12px] font-semibold transition-[background-color,border-color,color] duration-150 lg:min-h-[44px] motion-reduce:transition-none ${FOCUS_RING} ${
                tab === 'back'
                  ? 'border-[#f2d58f] bg-[rgba(242,213,143,0.2)] text-[#fcf0cf]'
                  : 'border-[rgba(242,213,143,0.18)] bg-[rgba(255,255,255,0.03)] text-[#d5dceb] hover:border-[#f2d58f]/50 hover:text-[#fcf0cf]'
              }`}
            >
              <History size={15} aria-hidden="true" />
              <span>回购</span>
              {hasActiveBuyback ? (
                <span
                  aria-label="有可回购物品"
                  data-testid="wanbao-buyback-dot"
                  className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-[#c74636] ring-2 ring-[#11192b]"
                />
              ) : null}
            </button>
          </div>
        </aside>

        {/* 右侧温润象牙宣纸滚动内容区 */}
        <main className="scroll-thin min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-2 pr-3 sm:p-3 sm:pr-3.5">
          {loadError ? (
            <ScrollSheet title="暂未载入" padding="md">
              <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
                <p className="text-[14px] text-[#232938]">{loadError}</p>
                <button
                  type="button"
                  onClick={() => void loadTabData(tab)}
                  className={`${SCROLL_SEAL_BTN} ${FOCUS_RING}`}
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  <span>重新加载</span>
                </button>
              </div>
            </ScrollSheet>
          ) : null}

          {!loadError && tab === 'featured' ? (
            overview ? (
              <MallFeaturedView
                overview={overview}
                busyKey={busyKey}
                onBuy={handleBuyGood}
                onJumpTab={(nextTab, opts) => {
                  if (opts?.exchangeSubTab) setExchangeSubTab(opts.exchangeSubTab);
                  setTab(nextTab);
                }}
                onOpenFestivalTab={(nextFestivalTab) =>
                  openModal({ type: 'p97-liveops', initialTab: nextFestivalTab })
                }
              />
            ) : loading ? (
              <ScrollSheet padding="lg">
                <div className="flex min-h-[220px] items-center justify-center text-[14px] text-[#5d6475]">
                  天阁账册展开中…
                </div>
              </ScrollSheet>
            ) : null
          ) : null}

          {!loadError && tab === 'privilege' ? (
            overview ? (
              <MallPrivilegeScrollView
                overview={overview}
                vipPrivileges={vipPrivileges}
                vipMe={vipMe}
                vipDailyCatalog={catalogs.vip_daily ?? null}
                busyKey={busyKey}
                onActivateCard={handleActivateCard}
                onClaimCard={handleClaimCard}
                onClaimVipLevel={handleClaimVipLevel}
                onClaimVipDaily={handleClaimVipDaily}
                onBuyOffer={(offer) => openOfferConfirm('vip_daily', offer)}
              />
            ) : loading ? (
              <ScrollSheet padding="lg">
                <div className="flex min-h-[220px] items-center justify-center text-[14px] text-[#5d6475]">
                  玉牌与仙缘画卷展开中…
                </div>
              </ScrollSheet>
            ) : null
          ) : null}

          {!loadError && tab === 'vault' ? (
            overview ? (
              <MallTreasureVaultView
                overview={overview}
                busyKey={busyKey}
                onRecharge={handleRechargeTier}
              />
            ) : loading ? (
              <ScrollSheet padding="lg">
                <div className="flex min-h-[220px] items-center justify-center text-[14px] text-[#5d6475]">
                  元宝宝库清点中…
                </div>
              </ScrollSheet>
            ) : null
          ) : null}

          {!loadError && tab === 'limited' ? (
            <div className="flex min-w-0 flex-col gap-2" data-testid="shop-tab-content-limited">
              <ScrollSheet
                title="限时特惠"
                padding="sm"
                headerActions={
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums text-[12px] font-bold text-[#c74636]">
                      {limited?.active ? `余 ${formatCountdownClock(limitedRemainingSec)}` : '未开放'}
                    </span>
                    <button
                      type="button"
                      disabled={loading || busyKey !== null}
                      data-testid="limited-shop-refresh"
                      onClick={() => void loadTabData('limited')}
                      className={`${SCROLL_GHOST_BTN} px-2.5 text-[12px] ${FOCUS_RING}`}
                    >
                      <RefreshCw
                        size={13}
                        className={loading ? 'animate-spin motion-reduce:animate-none' : ''}
                        aria-hidden="true"
                      />
                      <span>刷新</span>
                    </button>
                  </div>
                }
              >
                <div
                  data-testid="limited-shop-summary"
                  className="scroll-tray mb-1.5 flex items-center justify-between gap-2 rounded-[8px] px-2.5 py-1 text-[11px] font-medium text-[#5d6475]"
                >
                  <p className="min-w-0 truncate">
                    元宝特惠直购 · 每件珍宝本期仅限请购 1 次
                  </p>
                  {limited?.window?.source === 'gm_override' ? (
                    <span className="shrink-0 font-semibold text-[#c74636]">特别加开</span>
                  ) : null}
                </div>

                {limited && !limited.active ? (
                  <p
                    role="status"
                    className="mb-2 rounded-[10px] border border-[rgba(199,70,54,0.34)] bg-[#fdf1ef] px-3 py-2 text-[13px] text-[#9b3024]"
                  >
                    本期特惠暂未开启，可先浏览珍宝预告。
                  </p>
                ) : null}

                {loading && !limited ? (
                  <div className="py-10 text-center text-[13px] text-[#5d6475]">特惠货架载入中…</div>
                ) : limitedCleanItems.length === 0 ? (
                  <div className="scroll-tray rounded-[12px] py-10 text-center text-[13px] text-[#5d6475]">
                    本期暂无可购特惠珍品，请稍后刷新查看。
                  </div>
                ) : (
                  <div
                    data-testid="limited-shop-items"
                    className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4"
                  >
                    {limitedCleanItems.map((item) => {
                      const windowOpen = Boolean(limited?.active && limitedRemainingSec > 0);
                      const busy = busyKey === `limited:${item.itemId}`;
                      const disabled = busyKey !== null || !windowOpen || !item.available || !item.canAfford;
                      const discountText =
                        item.originalPrice > 0 && item.price < item.originalPrice
                          ? `${((item.price / item.originalPrice) * 10).toFixed(1)}折`
                          : undefined;
                      const cleanName = cleanOfferDisplayName(
                        item.reward?.label ? item.reward.label : item.name,
                      );
                      const actionLabel = busy
                        ? '请购中…'
                        : !windowOpen
                          ? '本期已结束'
                          : item.purchased
                            ? '本期已购'
                            : !item.canAfford
                              ? '元宝不足'
                              : `${formatNumber(item.price)} 元宝`;

                      return (
                        <TreasureCard
                          key={item.itemId}
                          testId={`shop-limited-item-${item.itemId}`}
                          name={cleanName}
                          subtitle={
                            item.reward
                              ? `${normalizeMallLabel(item.reward.label)} ×${formatNumber(item.reward.amount)}`
                              : normalizeMallLabel(item.description)
                          }
                          imageSrc={resolveLimitedItemImage(item) ?? PACK_IMAGE_BY_CATEGORY.limited}
                          fallbackIcon={pickOfferFallbackIcon(cleanName)}
                          quality={wp7QualityToItemQuality(item.quality)}
                          quotaLabel={item.purchased ? '已购 1/1' : '限购 1 次'}
                          priceLabel={`${formatNumber(item.price)} 元宝`}
                          actionLabel={actionLabel}
                          currencyIcon={
                            windowOpen && !item.purchased && item.canAfford && !busy ? (
                              <YuanbaoIcon size={14} />
                            ) : undefined
                          }
                          disabled={disabled}
                          onAction={() => handleLimitedBuy(item)}
                          {...(discountText ? { sealText: discountText } : {})}
                          {...(item.originalPrice > item.price
                            ? { originalPriceLabel: `${formatNumber(item.originalPrice)} 元宝` }
                            : {})}
                        />
                      );
                    })}
                  </div>
                )}
              </ScrollSheet>
            </div>
          ) : null}

          {!loadError && tab === 'market' ? (
            <div className="flex min-w-0 flex-col gap-2.5" data-testid="shop-tab-content-market">
              <ScrollSheet
                title="常驻珍宝坊市"
                padding="sm"
                headerActions={
                  catalogs.market?.wallet?.currencies &&
                  Object.keys(catalogs.market.wallet.currencies).length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums text-[#5d6475]">
                      {Object.entries(catalogs.market.wallet.currencies)
                        .slice(0, 3)
                        .map(([key, amount]) => (
                          <span
                            key={key}
                            className="rounded-[6px] bg-[#efe7d4] px-2 py-0.5 font-semibold text-[#232938]"
                          >
                            {key === 'gem_essence' ? '宝石精华' : key} {formatCompactNumber(amount)}
                          </span>
                        ))}
                    </div>
                  ) : null
                }
              >
                {loading && !catalogs.market ? (
                  <div className="py-10 text-center text-[13px] text-[#5d6475]">坊市货架载入中…</div>
                ) : (
                  renderOfferGrid('market', marketOffers, '当前暂无可购坊市商品。')
                )}
              </ScrollSheet>

              {simpleOffers.length > 0 ? (
                <ScrollSheet title="游历积分兑换" padding="sm">
                  {renderOfferGrid('simple', simpleOffers, '暂无游历积分商品。')}
                </ScrollSheet>
              ) : null}

              {diamondOffers.length > 0 ? (
                <ScrollSheet title="秘宝藏阁" padding="sm">
                  {renderOfferGrid('diamond', diamondOffers, '暂无秘宝藏阁商品。')}
                </ScrollSheet>
              ) : null}
            </div>
          ) : null}

          {!loadError && tab === 'exchange' ? (
            <div className="flex min-w-0 flex-col gap-2" data-testid="shop-tab-content-exchange">
              <ScrollSheet
                title={
                  exchangeSubTab === 'mystery'
                    ? '神秘行商'
                    : exchangeSubTab === 'workshop'
                      ? '资源工坊'
                      : '珍品兑换'
                }
                padding="sm"
                headerActions={
                  <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="行商与兑换切换">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={exchangeSubTab === 'mystery'}
                      onClick={() => setExchangeSubTab('mystery')}
                      className={`inline-flex min-h-[38px] items-center rounded-[7px] px-2 text-[12px] font-bold lg:min-h-[44px] ${FOCUS_RING} ${
                        exchangeSubTab === 'mystery'
                          ? 'bg-[#c74636] text-[#fbf8f0]'
                          : 'bg-[#ebe2cc] text-[#232938] hover:bg-[#e1d4b6]'
                      }`}
                    >
                      行商
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={exchangeSubTab === 'exchange'}
                      onClick={() => setExchangeSubTab('exchange')}
                      className={`inline-flex min-h-[38px] items-center rounded-[7px] px-2 text-[12px] font-bold lg:min-h-[44px] ${FOCUS_RING} ${
                        exchangeSubTab === 'exchange'
                          ? 'bg-[#c74636] text-[#fbf8f0]'
                          : 'bg-[#ebe2cc] text-[#232938] hover:bg-[#e1d4b6]'
                      }`}
                    >
                      兑换({exchangeOffers.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={exchangeSubTab === 'workshop'}
                      data-testid="shop-exchange-subtab-workshop"
                      onClick={() => setExchangeSubTab('workshop')}
                      className={`inline-flex min-h-[38px] items-center rounded-[7px] px-2 text-[12px] font-bold lg:min-h-[44px] ${FOCUS_RING} ${
                        exchangeSubTab === 'workshop'
                          ? 'bg-[#c74636] text-[#fbf8f0]'
                          : 'bg-[#ebe2cc] text-[#232938] hover:bg-[#e1d4b6]'
                      }`}
                    >
                      资源工坊
                    </button>
                    {exchangeSubTab === 'mystery' ? (
                      <>
                        <button
                          type="button"
                          disabled={
                            busyKey !== null ||
                            (catalogs.mystery?.mystery?.refreshCount ?? 0) >=
                              (catalogs.mystery?.mystery?.maxRefreshes ?? 0)
                          }
                          data-testid="shop-mystery-refresh"
                          onClick={handleRefreshMystery}
                          className={`${SCROLL_GHOST_BTN} min-h-[38px] px-2 text-[12px] lg:min-h-[44px] ${FOCUS_RING}`}
                        >
                          <RefreshCw size={12} aria-hidden="true" />
                          <span>{busyKey === 'mystery:refresh' ? '换新…' : '换一批'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          data-testid="shop-mystery-special-day"
                          onClick={handleSpecialDay}
                          className={`${SCROLL_GHOST_BTN} min-h-[38px] border-[#9a6c1c] bg-[#f8ecd0] px-2 text-[12px] text-[#7c5312] lg:min-h-[44px] ${FOCUS_RING}`}
                        >
                          <Sparkles size={12} aria-hidden="true" />
                          <span>
                            {busyKey === 'mystery:special'
                              ? '开启…'
                              : catalogs.mystery?.mystery?.specialDay
                                ? '奇遇中'
                                : '奇遇日'}
                          </span>
                        </button>
                      </>
                    ) : null}
                  </div>
                }
              >
                {exchangeSubTab === 'mystery' ? (
                  <>
                    {catalogs.mystery?.mystery ? (
                      <div className="scroll-tray mb-1.5 flex items-center justify-between gap-2 rounded-[8px] px-2.5 py-1 text-[11px] text-[#232938]">
                        <span className="tabular-nums font-medium">
                          今日换新 {catalogs.mystery.mystery.refreshCount}/
                          {catalogs.mystery.mystery.maxRefreshes} 次
                        </span>
                        <span className="truncate text-[#5d6475]">
                          {catalogs.mystery.mystery.specialDay
                            ? '奇遇特惠已开启，限定奇珍限量上架'
                            : '每日精选奇珍限量上架'}
                        </span>
                      </div>
                    ) : null}

                    {mysterySpecialOffers.length > 0 ? (
                      <div className="mb-2" data-testid="shop-mystery-special-offers">
                        <h4 className="mb-1 font-display text-[13px] font-semibold text-[#9a6c1c]">
                          奇遇日限定
                        </h4>
                        {renderOfferGrid('mystery', mysterySpecialOffers, '暂无奇遇限定商品。')}
                      </div>
                    ) : null}

                    {catalogs.mystery?.blackMarket ? (
                      <BlackMarketShelf
                        state={catalogs.mystery.blackMarket}
                        busyKey={busyKey}
                        onSelectOffer={(shopType, offer) => openOfferConfirm(shopType, offer)}
                        renderFallbackIcon={(name) => pickOfferFallbackIcon(name)}
                      />
                    ) : null}

                    {loading && !catalogs.mystery ? (
                      <div className="py-8 text-center text-[13px] text-[#5d6475]">神秘行商赶路中…</div>
                    ) : (
                      renderOfferGrid('mystery', mysteryOffers, '今日行商暂未带来新奇珍。')
                    )}
                  </>
                ) : exchangeSubTab === 'workshop' ? (
                  <div data-testid="mall-workshop-panel" className="flex flex-col gap-3">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <article className="scroll-card flex flex-col justify-between gap-2.5 rounded-[12px] p-3">
                        <div>
                          <h4 className="font-display text-[15px] font-bold text-[#232938]">
                            礼令兑换
                          </h4>
                          <p className="mt-1 text-[12px] leading-snug text-[#5d6475]">
                            输入活动或运营发放的礼令兑换码，奖励即时发放至账号。
                          </p>
                        </div>
                        <form
                          onSubmit={(e) => void handleMallCdkSubmit(e)}
                          className="flex flex-col gap-2"
                          data-testid="mall-cdk-redeem-form"
                        >
                          <input
                            type="text"
                            value={cdkCode}
                            maxLength={48}
                            onChange={(e) => setCdkCode(e.target.value)}
                            placeholder="请输入兑换码"
                            aria-label="礼令兑换码"
                            className="min-h-[42px] w-full rounded-[8px] border border-[rgba(168,134,72,0.42)] bg-[#fbf8f0] px-3 text-[13px] uppercase text-[#232938] outline-none placeholder:text-[#8b8372] focus:border-[#c74636]"
                          />
                          {cdkMessage ? (
                            <p
                              role={cdkMessage.tone === 'error' ? 'alert' : 'status'}
                              className={`text-[12px] ${
                                cdkMessage.tone === 'error' ? 'text-[#9b3024]' : 'text-[#1d7a6e]'
                              }`}
                            >
                              {cdkMessage.text}
                            </p>
                          ) : null}
                          <button
                            type="submit"
                            disabled={busyKey !== null}
                            data-testid="mall-cdk-redeem-submit"
                            className={`${SCROLL_SEAL_BTN} w-full ${FOCUS_RING}`}
                          >
                            {busyKey === 'workshop:cdk' ? '兑换中…' : '立即兑换'}
                          </button>
                        </form>
                      </article>

                      <article className="scroll-card flex flex-col justify-between gap-2.5 rounded-[12px] p-3">
                        <div>
                          <h4 className="font-display text-[15px] font-bold text-[#232938]">
                            招财进宝
                          </h4>
                          <p className="mt-1 text-[12px] leading-snug text-[#5d6475]">
                            消耗少量元宝快速获取铜钱，有几率触发暴击翻倍。
                          </p>
                          {wealthState ? (
                            <p className="mt-2 tabular-nums text-[12px] font-medium text-[#7c5312]">
                              今日已用 {wealthState.used}/{wealthState.dailyLimit} 次 · {wealthState.goldCost} 元宝 → {formatNumber(wealthState.baseCopper)} 铜钱（暴击 {wealthState.critChancePct}%）
                            </p>
                          ) : wealthLoadFailed ? (
                            <p role="alert" className="mt-2 text-[12px] text-[#9b3024]">
                              招财状态同步失败，请稍后重新打开或刷新页签。
                            </p>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          data-testid="mall-wealth-btn"
                          disabled={
                            busyKey !== null ||
                            wealthLoadFailed ||
                            !wealthState ||
                            wealthState.remaining <= 0
                          }
                          onClick={handleWealthExchange}
                          className={`${SCROLL_SEAL_BTN} w-full ${FOCUS_RING}`}
                        >
                          {busyKey === 'workshop:wealth'
                            ? '招财中…'
                            : wealthLoadFailed
                              ? '暂不可用'
                              : !wealthState
                                ? '状态载入中…'
                                : wealthState.remaining <= 0
                                  ? '今日次数已满'
                                  : '招财进宝'}
                        </button>
                      </article>

                      <article className="scroll-card flex flex-col justify-between gap-2.5 rounded-[12px] p-3">
                        <div>
                          <h4 className="font-display text-[15px] font-bold text-[#232938]">
                            神格采矿
                          </h4>
                          <p className="mt-1 text-[12px] leading-snug text-[#5d6475]">
                            已统一并入封神榜神格采矿，挑战守军后可采集丰厚铭石奖励。
                          </p>
                          {divinityState ? (
                            <p className="mt-2 tabular-nums text-[12px] font-medium text-[#7c5312]">
                              今日已采 {divinityState.harvestTimesUsed}/{divinityState.dailyHarvestLimit} 次 · 基础单次铭石 ×{formatNumber(divinityState.baseStonePerHarvest)}
                            </p>
                          ) : divinityLoadMessage ? (
                            <p className="mt-2 text-[12px] text-[#5d6475]">
                              {divinityLoadMessage}
                            </p>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          data-testid="mall-divinity-entry-btn"
                          disabled={busyKey !== null}
                          onClick={handleOpenDivinityMine}
                          className={`${SCROLL_SEAL_BTN} w-full ${FOCUS_RING}`}
                        >
                          前往神格采矿
                        </button>
                      </article>
                    </div>

                    <section
                      aria-label="修为兑换"
                      data-testid="mall-practice-exchange-section"
                    >
                      <PracticeExchangeSection tone="scroll" />
                    </section>
                  </div>
                ) : (
                  <>
                    <div className="scroll-tray mb-1.5 flex flex-col gap-1.5 rounded-[10px] px-2.5 py-1.5 sm:flex-row sm:items-center">
                      <div className="min-w-0 flex-1">
                        <div className="mb-0.5 text-[11px] font-semibold text-[#5d6475]">
                          批量兑换数量（1–99）
                        </div>
                        <QuantityStepper
                          value={exchangeQty}
                          min={1}
                          max={99}
                          tone="scroll"
                          testId="shop-exchange-quantity"
                          ariaLabel="批量兑换数量"
                          onChange={setExchangeQty}
                        />
                      </div>
                      <div
                        data-testid="shop-exchange-auto"
                        className="rounded-[10px] bg-[#faf6ec] px-2.5 py-1 sm:w-[216px]"
                      >
                        <ToggleSwitch
                          checked={exchangeAuto}
                          onCheckedChange={setExchangeAuto}
                          label={<span className="text-[12px] font-semibold text-[#232938]">自动最大兑换</span>}
                          description={<span className="text-[11px] text-[#5d6475]">VIP 6 解锁批量顶格兑换</span>}
                        />
                      </div>
                    </div>

                    {loading && !catalogs.exchange ? (
                      <div className="py-8 text-center text-[13px] text-[#5d6475]">兑换名册展开中…</div>
                    ) : (
                      renderOfferGrid('exchange', exchangeOffers, '暂无可兑换物品。')
                    )}
                  </>
                )}
              </ScrollSheet>
            </div>
          ) : null}

          {!loadError && tab === 'back' ? (
            <div data-testid="shop-tab-content-back">
              <ScrollSheet
                title="坊市回购"
                padding="md"
                headerActions={
                  <button
                    type="button"
                    disabled={loading || busyKey !== null}
                    onClick={() => void loadTabData('back')}
                    className={`${SCROLL_GHOST_BTN} ${FOCUS_RING}`}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>刷新记录</span>
                  </button>
                }
              >
                <p className="mb-3 text-[13px] text-[#5d6475]">
                  售出物品在 24 小时内可按折价原样回购，过期后自动清理。
                </p>
                {loading && !back ? (
                  <div className="py-10 text-center text-[13px] text-[#5d6475]">回购账册核对中…</div>
                ) : (back?.entries ?? []).length === 0 ? (
                  <div className="scroll-tray flex flex-col items-center justify-center gap-2 rounded-[12px] px-4 py-10 text-center">
                    <History size={26} className="text-[#9a6c1c]" aria-hidden="true" />
                    <p className="text-[14px] font-semibold text-[#232938]">暂无可回购记录</p>
                    <p className="text-[12px] text-[#5d6475]">
                      在行囊出售道具或装备后，可在此找回。
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {(back?.entries ?? []).map((entry) => (
                      <article
                        key={entry.id}
                        className="scroll-card flex items-center justify-between gap-3 rounded-[12px] p-3"
                      >
                        <div className="min-w-0">
                          <h4 className="truncate text-[14px] font-bold text-[#232938]">
                            {entry.name} ×{entry.quantity}
                          </h4>
                          <p className="mt-1 tabular-nums text-[12px] text-[#5d6475]">
                            售得 {formatNumber(entry.paidCopper)} 铜钱 · 回购价{' '}
                            <span className="font-semibold text-[#9a6c1c]">
                              {formatNumber(entry.backPrice)}
                            </span>{' '}
                            铜钱
                          </p>
                          <p
                            className={`mt-0.5 text-[12px] font-medium ${
                              entry.active ? 'text-[#1d7a6e]' : 'text-[#5d6475]'
                            }`}
                          >
                            {entry.active ? `有效至 ${formatTimeCompact(entry.expiresAt)}` : '已失效'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyKey !== null || !entry.active}
                          data-testid={`shop-buyback-${entry.id}`}
                          onClick={() => handleBuyback(entry.id, entry.name)}
                          className={`${SCROLL_SEAL_BTN} shrink-0 ${FOCUS_RING}`}
                        >
                          {busyKey === `buyback:${entry.id}` ? '回购中…' : '回购'}
                        </button>
                      </article>
                    ))}
                  </div>
                )}
              </ScrollSheet>
            </div>
          ) : null}
        </main>
      </div>

      {/* 坊市 / 行商通用象牙卷轴请购确认窗（矮横屏双栏防爆屏） */}
      {confirmOffer ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`确认请购 ${cleanOfferDisplayName(confirmOffer.offer.name)}`}
          onClick={() => setConfirmOffer(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(12,18,30,0.72)] p-2 backdrop-blur-[2px]"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="max-h-[92vh] w-full max-w-[540px] overflow-y-auto"
          >
            <ScrollSheet
              title={cleanOfferDisplayName(confirmOffer.offer.name)}
              padding="sm"
              headerActions={
                <button
                  type="button"
                  aria-label="关闭确认窗"
                  onClick={() => setConfirmOffer(null)}
                  className={`inline-flex h-[44px] w-[44px] items-center justify-center rounded-[10px] text-[#5d6475] transition-[background-color,color] duration-150 hover:bg-[#ebe3cf] hover:text-[#232938] motion-reduce:transition-none ${FOCUS_RING}`}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              }
            >
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-2">
                  {confirmOffer.offer.description ? (
                    <p className="text-[12px] leading-snug text-[#232938]">
                      {normalizeMallLabel(confirmOffer.offer.description)}
                    </p>
                  ) : null}
                  <div className="scroll-tray rounded-[10px] p-2">
                    <div className="mb-1.5 text-[12px] font-semibold text-[#5d6475]">获得内容</div>
                    <RewardIconRow
                      items={confirmOffer.offer.rewards.map((reward, index) =>
                        grantToDisplayItem(reward, index),
                      )}
                      tone="scroll"
                      size="xs"
                    />
                  </div>
                </div>

                <div className="flex min-w-0 flex-col justify-between gap-2 rounded-[10px] border border-[rgba(168,134,72,0.28)] bg-[#faf4e4] p-2.5">
                  {confirmOffer.shopType === 'exchange' ? (
                    <div>
                      <div className="mb-1 text-[12px] font-semibold text-[#5d6475]">兑换数量</div>
                      <QuantityStepper
                        value={confirmOfferQty}
                        min={1}
                        max={
                          confirmOffer.offer.remainingToday === null
                            ? 99
                            : Math.max(1, Math.min(99, confirmOffer.offer.remainingToday))
                        }
                        tone="scroll"
                        onChange={setConfirmOfferQty}
                        ariaLabel="确认兑换数量"
                      />
                    </div>
                  ) : null}

                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-[#5d6475]">所需消耗</span>
                    <span className="tabular-nums font-bold text-[#9a6c1c]">
                      {confirmOffer.offer.costOptions[0]
                        ? formatCostOption(
                            confirmOffer.offer.costOptions[0].map((cost) => ({
                              ...cost,
                              amount: cost.amount * confirmOfferQty,
                            })),
                          )
                        : '—'}
                    </span>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmOffer(null)}
                      className={`${SCROLL_GHOST_BTN} px-3 ${FOCUS_RING}`}
                    >
                      再看看
                    </button>
                    <button
                      type="button"
                      disabled={busyKey !== null || !confirmOffer.offer.available}
                      onClick={() => {
                        const target = confirmOffer;
                        const qty = confirmOfferQty;
                        setConfirmOffer(null);
                        handleBuyWp7Offer(target.shopType, target.offer, { quantity: qty });
                      }}
                      className={`${SCROLL_SEAL_BTN} flex-1 px-3 ${FOCUS_RING}`}
                    >
                      确认请购
                    </button>
                  </div>
                </div>
              </div>
            </ScrollSheet>
          </div>
        </div>
      ) : null}
    </section>
    </div>
  );
}
