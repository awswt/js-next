import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Coins,
  Crown,
  Gem,
  Hammer,
  ReceiptText,
  ShoppingBag,
  Store,
  X,
} from 'lucide-react';
import type {
  MallCrownApplicationView,
  MallEggDrawResultItem,
  MallEggStateResponse,
  MallGoodView,
  MallLedgerResponse,
  MallOverviewResponse,
  MallRechargeTierView,
  PrivilegeCardType,
} from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { makeMallRequestId, p10PlayerMallApi } from '../../../net/p10-player-mall-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { FOCUS_RING } from '../../lib/styles';
import { MallActivityCrownTab } from './MallActivityCrownTab';
import { MallEggTab } from './MallEggTab';
import { MallGoodsTab } from './MallGoodsTab';
import { MallPrivilegeTab } from './MallPrivilegeTab';
import { MallRechargeTab } from './MallRechargeTab';
import { MallVipLedgerTab } from './MallVipLedgerTab';
import { MALL_SURFACE, formatMallPrice } from './mall-shared';

export type PlayerMallTab =
  | 'goods'
  | 'recharge'
  | 'privilege'
  | 'vip'
  | 'activity'
  | 'egg';

export interface PlayerMallPanelProps {
  initialTab?: PlayerMallTab;
  onClose?: () => void;
}

const NAV_ITEMS: ReadonlyArray<{ key: PlayerMallTab; label: string; icon: typeof ShoppingBag }> = [
  { key: 'goods', label: '礼包商城', icon: ShoppingBag },
  { key: 'recharge', label: '充值中心', icon: Gem },
  { key: 'privilege', label: '特权卡', icon: Crown },
  { key: 'vip', label: 'VIP 流水', icon: ReceiptText },
  { key: 'activity', label: '累充冠名', icon: Award },
  { key: 'egg', label: '砸金蛋', icon: Hammer },
];

export function PlayerMallPanel({ initialTab = 'goods', onClose }: PlayerMallPanelProps) {
  const closeModal = useUiStore((s) => s.closeModal);
  const openModal = useUiStore((s) => s.openModal);
  const pushToast = useUiStore((s) => s.pushToast);
  const refreshPlayer = useCallback(
    () => usePlayerStore.getState().fetchState({ silent: true }),
    [],
  );

  const [tab, setTab] = useState<PlayerMallTab>(initialTab);
  const [overview, setOverview] = useState<MallOverviewResponse | null>(null);
  const [eggState, setEggState] = useState<MallEggStateResponse | null>(null);
  const [ledger, setLedger] = useState<MallLedgerResponse | null>(null);
  const [crowns, setCrowns] = useState<MallCrownApplicationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const handleClose = useCallback(() => {
    if (onClose) onClose();
    else closeModal();
  }, [closeModal, onClose]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await p10PlayerMallApi.overview();
      setOverview(data);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: '商城加载失败',
        message: err instanceof Error ? err.message : '请稍后重试',
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  const loadTabDetail = useCallback(
    async (activeTab: PlayerMallTab) => {
      try {
        if (activeTab === 'egg') {
          setEggState(await p10PlayerMallApi.eggState());
        } else if (activeTab === 'vip') {
          setLedger(await p10PlayerMallApi.ledger());
        } else if (activeTab === 'activity') {
          const res = await p10PlayerMallApi.myCrownApplications();
          setCrowns(res.items);
        }
      } catch {
        // 统一由 apiRequest toast 提示
      }
    },
    [],
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    void loadTabDetail(tab);
  }, [loadTabDetail, tab]);

  const handleBuyGood = async (good: MallGoodView, quantity: number) => {
    if (busyKey !== null) return;
    if (good.priceCurrency === 'rmb') {
      if (!overview?.paymentChannelsEnabled) return;
      setBusyKey(`buy:${good.id}`);
      try {
        const order = await p10PlayerMallApi.createPaymentOrder({
          productKind: 'mall_good',
          productRefId: good.id,
          amountCents: good.price,
          currency: 'CNY',
          idempotencyKey: makeMallRequestId('pay'),
        });
        pushToast({
          tone: 'info',
          title: '直购订单已创建',
          message: `订单 ${order.orderId.slice(0, 12)}（${formatMallPrice('rmb', order.amountCents)}）待支付完成`,
        });
      } catch (err) {
        pushToast({
          tone: 'error',
          title: '下单失败',
          message: err instanceof Error ? err.message : '请稍后重试',
        });
      } finally {
        setBusyKey(null);
      }
      return;
    }
    setBusyKey(`buy:${good.id}`);
    try {
      await p10PlayerMallApi.buy({
        goodId: good.id,
        quantity,
        requestId: makeMallRequestId('mall'),
      });
      pushToast({ tone: 'reward', title: '购买成功', message: `已获得「${good.name}」奖励` });
      await Promise.all([loadOverview(), refreshPlayer()]);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: '购买失败',
        message: err instanceof Error ? err.message : '请稍后重试',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRechargeTier = async (tier: MallRechargeTierView) => {
    if (busyKey !== null || !overview?.paymentChannelsEnabled) return;
    setBusyKey(`recharge:${tier.id}`);
    try {
      const order = await p10PlayerMallApi.createPaymentOrder({
        productKind: 'direct_recharge',
        productRefId: tier.id,
        amountCents: tier.rmbYuan * 100,
        currency: 'CNY',
        idempotencyKey: makeMallRequestId('pay'),
      });
      pushToast({
        tone: 'info',
        title: '充值订单已创建',
        message: `订单 ${order.orderId.slice(0, 12)}（¥${tier.rmbYuan}）待支付完成`,
      });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: '下单失败',
        message: err instanceof Error ? err.message : '请稍后重试',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleActivatePrivilege = async (cardType: PrivilegeCardType) => {
    if (busyKey !== null) return;
    setBusyKey(`pcard-act:${cardType}`);
    try {
      await p10PlayerMallApi.activatePrivilege({
        cardType,
        requestId: makeMallRequestId('pcard'),
      });
      pushToast({ tone: 'reward', title: '特权卡已激活', message: '立得奖励已发放' });
      await Promise.all([loadOverview(), refreshPlayer()]);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: '激活失败',
        message: err instanceof Error ? err.message : '请稍后重试',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleClaimPrivilege = async (cardType: PrivilegeCardType) => {
    if (busyKey !== null) return;
    setBusyKey(`pcard-claim:${cardType}`);
    try {
      await p10PlayerMallApi.claimPrivilege({ cardType });
      pushToast({ tone: 'reward', title: '领取成功', message: '今日特权卡奖励已入账' });
      await Promise.all([loadOverview(), refreshPlayer()]);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: '领取失败',
        message: err instanceof Error ? err.message : '请稍后重试',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleEggDraw = async (count: 1 | 10): Promise<MallEggDrawResultItem[] | null> => {
    if (busyKey !== null) return null;
    setBusyKey(`egg:${count}`);
    try {
      const res = await p10PlayerMallApi.eggDraw({
        count,
        requestId: makeMallRequestId('egg'),
      });
      await Promise.all([loadOverview(), loadTabDetail('egg'), refreshPlayer()]);
      return res.results;
    } catch (err) {
      pushToast({
        tone: 'error',
        title: '砸蛋失败',
        message: err instanceof Error ? err.message : '请稍后重试',
      });
      return null;
    } finally {
      setBusyKey(null);
    }
  };

  const handleApplyCrown = async (requestedTitle: string, note: string): Promise<boolean> => {
    if (busyKey !== null) return false;
    setBusyKey('crown:apply');
    try {
      await p10PlayerMallApi.applyCrown({ requestedTitle, note });
      pushToast({ tone: 'success', title: '申请已提交', message: '请等待运营审核通知' });
      await loadTabDetail('activity');
      return true;
    } catch (err) {
      pushToast({
        tone: 'error',
        title: '提交失败',
        message: err instanceof Error ? err.message : '请稍后重试',
      });
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section
      aria-label="玩家商城"
      data-testid="player-mall-panel"
      className={`flex h-full w-full flex-col overflow-hidden ${MALL_SURFACE}`}
    >
      {/* 顶部薄资源条（高 40px） */}
      <header className="flex h-[40px] shrink-0 items-center justify-between gap-2 border-b border-[rgba(236,217,173,0.22)] bg-[rgba(12,19,32,0.94)] px-3">
        <div className="flex min-w-0 items-center gap-2">
          <ShoppingBag size={16} className="shrink-0 text-[#f2d58f]" aria-hidden="true" />
          <h2 className="truncate font-display text-[14px] font-bold tracking-wider text-[#f7e5b6]">
            尊享商城
          </h2>
        </div>

        <div className="flex min-w-0 items-center gap-2 text-[11px]">
          {overview ? (
            <div className="hidden items-center gap-2.5 sm:flex">
              <span className="tabular flex items-center gap-1 text-[#f7d887]">
                <Coins size={12} aria-hidden="true" />
                {formatNumber(overview.wallet.gold)}
              </span>
              <span className="tabular text-[#d5cbb3]">铜钱 {formatNumber(overview.wallet.copper)}</span>
              <span className="tabular rounded bg-[rgba(242,213,143,0.18)] px-1.5 py-0.5 font-bold text-[#fae6b0]">
                VIP {overview.wallet.vipLevel}
              </span>
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => {
              handleClose();
              openModal({ type: 'shop', initialTab: 'market' });
            }}
            className={`inline-flex h-[30px] items-center gap-1 rounded border border-[rgba(236,217,173,0.28)] px-2 text-[11px] font-semibold text-[#e6d6a8] hover:border-[#f2d58f] ${FOCUS_RING}`}
          >
            <Store size={12} aria-hidden="true" />
            坊市
          </button>

          <button
            type="button"
            onClick={handleClose}
            aria-label="关闭玩家商城"
            className={`inline-flex h-[34px] w-[34px] items-center justify-center rounded border border-[rgba(236,217,173,0.28)] text-[#e8dcc2] hover:border-[#f2d58f] ${FOCUS_RING}`}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* 横屏三区主体：左侧紧凑垂直导航（104px）+ 右侧自适应内容滚动区 */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <nav
          aria-label="玩家商城分类"
          className="flex w-[104px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-[rgba(236,217,173,0.18)] bg-[rgba(11,18,30,0.92)] p-1.5"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                data-testid={`mall-nav-${item.key}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => setTab(item.key)}
                className={`flex min-h-[40px] w-full items-center gap-1.5 rounded-md border px-2 text-left text-[12px] font-semibold transition ${FOCUS_RING} ${
                  active
                    ? 'border-[#f2d58f] bg-[rgba(242,213,143,0.18)] text-[#fae7b5]'
                    : 'border-transparent text-[#beb7a6] hover:bg-[rgba(236,217,173,0.08)] hover:text-[#f2ecdd]'
                }`}
              >
                <Icon size={14} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <main className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-2.5">
          {loading && !overview ? (
            <div className="flex h-full min-h-[160px] items-center justify-center text-[12px] text-[#b9b2a1]">
              商城数据载入中…
            </div>
          ) : !overview ? (
            <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 text-[12px] text-[#d5b2a8]">
              商城加载失败，请重试。
              <button
                type="button"
                onClick={() => void loadOverview()}
                className="rounded border border-[rgba(242,213,143,0.4)] px-3 py-1.5 text-[#fae7b5]"
              >
                重新加载
              </button>
            </div>
          ) : (
            <>
              {tab === 'goods' ? (
                <MallGoodsTab overview={overview} busyKey={busyKey} onBuy={handleBuyGood} />
              ) : null}
              {tab === 'recharge' ? (
                <MallRechargeTab
                  overview={overview}
                  busyKey={busyKey}
                  onRecharge={handleRechargeTier}
                />
              ) : null}
              {tab === 'privilege' ? (
                <MallPrivilegeTab
                  overview={overview}
                  busyKey={busyKey}
                  onActivate={handleActivatePrivilege}
                  onClaim={handleClaimPrivilege}
                />
              ) : null}
              {tab === 'vip' ? (
                <MallVipLedgerTab ledger={ledger} loading={loading} />
              ) : null}
              {tab === 'activity' ? (
                <MallActivityCrownTab
                  overview={overview}
                  applications={crowns}
                  busyKey={busyKey}
                  onApplyCrown={handleApplyCrown}
                />
              ) : null}
              {tab === 'egg' ? (
                <MallEggTab
                  state={eggState}
                  gold={overview.wallet.gold}
                  busyKey={busyKey}
                  onDraw={handleEggDraw}
                />
              ) : null}
            </>
          )}
        </main>
      </div>
    </section>
  );
}
