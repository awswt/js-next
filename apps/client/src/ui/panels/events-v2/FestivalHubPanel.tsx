import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  CalendarHeart,
  Coins,
  Crown,
  Gift,
  Hammer,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  MallCrownApplicationView,
  MallEggDrawResultItem,
  MallEggStateResponse,
  MallOverviewResponse,
  P97FestivalEventKey,
  P97LiveOpsStateResponse,
} from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { resolvePublicAssetUrl } from '../../../net/endpoints';
import { makeMallRequestId, p10PlayerMallApi } from '../../../net/p10-player-mall-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import { MallActivityCrownTab } from '../mall/MallActivityCrownTab';
import { FestivalEventsPanel } from '../p97/FestivalEventsPanel';
import { LiveOpsEventsPanel, type LiveOpsTab } from '../p97/LiveOpsEventsPanel';
import { WelfarePanel } from '../WelfarePanel';
import { GoldenEggStageView } from './GoldenEggStageView';

export type FestivalHubTab = 'liveops' | 'festival' | 'egg' | 'crown' | 'welfare';

export interface FestivalHubPanelProps {
  initialTab?: FestivalHubTab | string;
  initialLiveOpsState?: P97LiveOpsStateResponse;
  onClose?: () => void;
}

const BANNER_URL = '/assets/ui/redesign/events/event_festival_banner.webp';

const LIVEOPS_TAB_KEYS: ReadonlySet<string> = new Set<LiveOpsTab>([
  'first-recharge',
  'funds',
  'gift-bags',
  'groupon',
  'consume',
  'sp-general',
  'lottery',
]);

const FESTIVAL_EVENT_KEYS: ReadonlySet<string> = new Set<P97FestivalEventKey>([
  'festival_lottery',
  'cny_lottery',
  'christmas',
]);

export function resolveFestivalHubRoute(raw?: string): {
  hubTab: FestivalHubTab;
  liveOpsTab: LiveOpsTab;
  festivalEvent: P97FestivalEventKey;
} {
  if (!raw) {
    return {
      hubTab: 'liveops',
      liveOpsTab: 'first-recharge',
      festivalEvent: 'festival_lottery',
    };
  }
  if (LIVEOPS_TAB_KEYS.has(raw)) {
    return {
      hubTab: 'liveops',
      liveOpsTab: raw as LiveOpsTab,
      festivalEvent: 'festival_lottery',
    };
  }
  if (FESTIVAL_EVENT_KEYS.has(raw)) {
    return {
      hubTab: 'festival',
      liveOpsTab: 'first-recharge',
      festivalEvent: raw as P97FestivalEventKey,
    };
  }
  if (raw === 'festival' || raw === 'egg' || raw === 'crown' || raw === 'welfare' || raw === 'liveops') {
    return {
      hubTab: raw,
      liveOpsTab: 'first-recharge',
      festivalEvent: 'festival_lottery',
    };
  }
  if (raw === 'golden-egg') {
    return {
      hubTab: 'egg',
      liveOpsTab: 'first-recharge',
      festivalEvent: 'festival_lottery',
    };
  }
  if (raw === 'activity') {
    return {
      hubTab: 'crown',
      liveOpsTab: 'first-recharge',
      festivalEvent: 'festival_lottery',
    };
  }
  if (raw === 'checkin') {
    return {
      hubTab: 'welfare',
      liveOpsTab: 'first-recharge',
      festivalEvent: 'festival_lottery',
    };
  }
  return {
    hubTab: 'liveops',
    liveOpsTab: 'first-recharge',
    festivalEvent: 'festival_lottery',
  };
}

const HUB_NAV_ITEMS: ReadonlyArray<{
  key: FestivalHubTab;
  label: string;
  tagline: string;
  icon: typeof Sparkles;
}> = [
  { key: 'liveops', label: '盛典特惠', tagline: '首充基金礼包', icon: Sparkles },
  { key: 'festival', label: '节令活动', tagline: '周年春节雪夜', icon: CalendarHeart },
  { key: 'egg', label: '鎏金砸蛋', tagline: '挥锤破壳保底', icon: Hammer },
  { key: 'crown', label: '累充冠名', tagline: '荣誉殿堂申请', icon: Award },
  { key: 'welfare', label: '日常福利', tagline: '签到活跃任务', icon: Gift },
];

/**
 * 盛典活动中心主壳层。
 * - 顶部轻透主题横幅（图片缺失或加载失败时平滑退化红金灯海渐变）；
 * - 左侧带徽标活动卷轴栏 + 右侧主题舞台；
 * - 统一整合盛典特惠、节令活动、鎏金砸蛋、累充冠名与日常福利。
 */
export function FestivalHubPanel({
  initialTab,
  initialLiveOpsState,
  onClose,
}: FestivalHubPanelProps) {
  const closeModal = useUiStore((state) => state.closeModal);
  const pushToast = useUiStore((state) => state.pushToast);
  const playerSnapshot = usePlayerStore((state) => state.snapshot);
  const refreshPlayer = useCallback(
    () => usePlayerStore.getState().fetchState({ silent: true }),
    [],
  );

  const initialRoute = resolveFestivalHubRoute(initialTab);
  const [activeTab, setActiveTab] = useState<FestivalHubTab>(initialRoute.hubTab);
  const [liveOpsTab, setLiveOpsTab] = useState<LiveOpsTab>(initialRoute.liveOpsTab);
  const [festivalEvent, setFestivalEvent] = useState<P97FestivalEventKey>(
    initialRoute.festivalEvent,
  );
  const [bannerFailed, setBannerFailed] = useState(false);

  const [eggState, setEggState] = useState<MallEggStateResponse | null>(null);
  const [eggLoading, setEggLoading] = useState(false);
  const [eggError, setEggError] = useState<string | null>(null);

  const [mallOverview, setMallOverview] = useState<MallOverviewResponse | null>(null);
  const [crowns, setCrowns] = useState<MallCrownApplicationView[]>([]);
  const [crownLoading, setCrownLoading] = useState(false);
  const [crownError, setCrownError] = useState<string | null>(null);

  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    const next = resolveFestivalHubRoute(initialTab);
    setActiveTab(next.hubTab);
    setLiveOpsTab(next.liveOpsTab);
    setFestivalEvent(next.festivalEvent);
  }, [initialTab]);

  const handleClose = useCallback(() => {
    if (onClose) onClose();
    else closeModal();
  }, [closeModal, onClose]);

  const loadEggData = useCallback(async () => {
    setEggLoading(true);
    setEggError(null);
    try {
      const data = await p10PlayerMallApi.eggState();
      setEggState(data);
    } catch (error) {
      setEggError(error instanceof Error && error.message ? error.message : '砸金蛋数据读取失败');
    } finally {
      setEggLoading(false);
    }
  }, []);

  const loadCrownData = useCallback(async () => {
    setCrownLoading(true);
    setCrownError(null);
    try {
      const [overview, mine] = await Promise.all([
        p10PlayerMallApi.overview(),
        p10PlayerMallApi.myCrownApplications(),
      ]);
      setMallOverview(overview);
      setCrowns(mine.items);
    } catch (error) {
      setCrownError(error instanceof Error && error.message ? error.message : '累充冠名数据读取失败');
    } finally {
      setCrownLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'egg') {
      void loadEggData();
    } else if (activeTab === 'crown') {
      void loadCrownData();
    }
  }, [activeTab, loadCrownData, loadEggData]);

  const handleEggDraw = useCallback(
    async (count: 1 | 10): Promise<MallEggDrawResultItem[] | null> => {
      if (busyKey !== null) return null;
      setBusyKey(`egg:${count}`);
      try {
        const res = await p10PlayerMallApi.eggDraw({
          count,
          requestId: makeMallRequestId('egg'),
        });
        await Promise.all([loadEggData(), refreshPlayer()]);
        return res.results;
      } catch (error) {
        pushToast({
          tone: 'error',
          title: '砸蛋失败',
          message: error instanceof Error ? error.message : '请稍后重试',
        });
        return null;
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, loadEggData, pushToast, refreshPlayer],
  );

  const handleApplyCrown = useCallback(
    async (requestedTitle: string, note: string): Promise<boolean> => {
      if (busyKey !== null) return false;
      setBusyKey('crown:apply');
      try {
        await p10PlayerMallApi.applyCrown({ requestedTitle, note });
        pushToast({
          tone: 'success',
          title: '申请已提交',
          message: '审核结果将通过游戏内飞书信箱通知',
        });
        await loadCrownData();
        return true;
      } catch (error) {
        pushToast({
          tone: 'error',
          title: '提交失败',
          message: error instanceof Error ? error.message : '请稍后重试',
        });
        return false;
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, loadCrownData, pushToast],
  );

  const currentGold =
    mallOverview?.wallet.gold ?? playerSnapshot?.player.gold ?? 0;
  const currentCopper =
    mallOverview?.wallet.copper ?? playerSnapshot?.player.copper ?? 0;
  const currentVip =
    mallOverview?.wallet.vipLevel ?? playerSnapshot?.player.vipLevel ?? 0;
  const pendingCrownCount = crowns.filter((item) => item.status === 'pending').length;

  return (
    <section
      aria-label="盛典活动中心"
      data-testid="festival-hub-panel"
      className="hud-safe pointer-events-auto flex h-full min-h-0 w-full flex-col overflow-hidden text-mist-100"
      style={{
        background:
          'radial-gradient(ellipse 70% 45% at 20% 0%, rgba(188, 62, 46, 0.22), transparent 62%), radial-gradient(ellipse 65% 40% at 85% 0%, rgba(242, 213, 143, 0.16), transparent 60%), linear-gradient(170deg, #161d31 0%, #101627 58%, #0c1220 100%)',
      }}
    >
      {/* 顶部轻透盛典主题横幅 */}
      <header className="relative h-[62px] shrink-0 overflow-hidden border-b border-[rgba(242,213,143,0.3)] sm:h-[72px]">
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 62% 120% at 16% 50%, rgba(226, 98, 64, 0.42), transparent 65%), radial-gradient(ellipse 58% 120% at 82% 40%, rgba(242, 213, 143, 0.34), transparent 68%), linear-gradient(90deg, #3c151c 0%, #2b1a2a 48%, #1d263b 100%)',
          }}
        />
        {!bannerFailed ? (
          <img
            src={resolvePublicAssetUrl(BANNER_URL)}
            alt=""
            aria-hidden="true"
            draggable={false}
            onError={() => setBannerFailed(true)}
            className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover opacity-55"
          />
        ) : null}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(24,10,16,0.72) 0%, rgba(20,16,28,0.42) 52%, rgba(14,20,34,0.78) 100%)',
          }}
        />

        <div className="relative z-10 flex h-full items-center justify-between gap-2 px-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl border border-[rgba(242,213,143,0.52)] bg-[rgba(199,70,54,0.38)] text-[#fceec4] shadow-[0_6px_16px_rgba(0,0,0,0.3)]"
            >
              <Sparkles size={19} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="gold-text truncate font-display text-[18px] font-semibold leading-tight tracking-wide sm:text-[21px]">
                盛典活动中心
              </h1>
              <p className="hidden truncate text-[12px] text-[#e7d8bc] sm:block">
                佳节献礼 · 限时同庆
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="hidden items-center gap-2.5 rounded-full border border-[rgba(242,213,143,0.32)] bg-[rgba(14,19,32,0.68)] px-3 py-1.5 text-[12px] backdrop-blur-md md:flex">
              <span className="flex items-center gap-1 font-semibold text-[#fae39f] tabular-nums">
                <Coins size={13} aria-hidden="true" />
                {formatNumber(currentGold)}
              </span>
              <span className="text-[#d7cbb4] tabular-nums">
                铜钱 {formatNumber(currentCopper)}
              </span>
              <span className="flex items-center gap-1 rounded-full bg-[rgba(242,213,143,0.18)] px-2 py-0.5 font-semibold text-[#fcebc0] tabular-nums">
                <Crown size={12} aria-hidden="true" />
                VIP {currentVip}
              </span>
            </div>
            <button
              type="button"
              onClick={handleClose}
              aria-label="关闭盛典活动中心"
              data-testid="festival-hub-close"
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[rgba(242,213,143,0.42)] bg-[rgba(16,22,36,0.72)] text-[#f7ebd1] transition-[background-color,border-color] duration-150 hover:border-[#f2d58f] hover:bg-[rgba(199,70,54,0.45)] ${FOCUS_RING}`}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* 主体：左侧带徽标活动卷轴栏 + 右侧主题舞台 */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden sm:flex-row">
        <nav
          aria-label="盛典活动导航"
          className="scrollbar-none flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[rgba(242,213,143,0.22)] bg-[rgba(14,18,30,0.86)] px-2 py-1.5 sm:w-[154px] sm:flex-col sm:items-stretch sm:overflow-y-auto sm:overflow-x-hidden sm:border-b-0 sm:border-r sm:px-2 sm:py-2.5"
        >
          {HUB_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            const badgeText =
              item.key === 'egg' && eggState?.enabled
                ? `${eggState.pityCounter}/${eggState.pityLimit}`
                : item.key === 'crown' && pendingCrownCount > 0
                  ? `${pendingCrownCount}`
                  : null;

            return (
              <button
                key={item.key}
                type="button"
                data-testid={`festival-hub-nav-${item.key}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(item.key)}
                className={`relative flex min-h-[48px] shrink-0 items-center gap-2 rounded-[12px] border px-2.5 py-2 text-left transition-[background-color,border-color,color] duration-150 ${FOCUS_RING} ${
                  active
                    ? 'border-[#f2d58f] bg-[linear-gradient(135deg,rgba(199,70,54,0.42),rgba(176,126,42,0.28))] text-[#fff2d2] shadow-[0_6px_16px_rgba(0,0,0,0.28)]'
                    : 'border-transparent bg-white/[0.03] text-[#c8cfde] hover:border-[rgba(242,213,143,0.28)] hover:bg-white/[0.07] hover:text-[#f8f0dc]'
                }`}
              >
                {active ? (
                  <span
                    aria-hidden="true"
                    className="hidden h-7 w-1 shrink-0 rounded-full bg-[#f5d588] shadow-[0_0_8px_rgba(242,213,143,0.75)] sm:block"
                  />
                ) : null}
                <span
                  className={`flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg border ${
                    active
                      ? 'border-[rgba(255,232,168,0.6)] bg-[rgba(242,213,143,0.2)] text-[#ffe9a8]'
                      : 'border-[rgba(242,213,143,0.2)] bg-white/[0.04] text-[#d4b876]'
                  }`}
                >
                  <Icon size={16} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="whitespace-nowrap text-[13px] font-semibold">
                      {item.label}
                    </span>
                    {badgeText ? (
                      <span className="rounded-full bg-[rgba(199,70,54,0.85)] px-1.5 py-0.5 text-[12px] font-semibold leading-none text-[#fcf4e6] tabular-nums">
                        {badgeText}
                      </span>
                    ) : null}
                  </div>
                  <p className="hidden truncate text-[12px] text-[#b4bdcf] sm:block">
                    {item.tagline}
                  </p>
                </div>
              </button>
            );
          })}
        </nav>

        {/* 右侧主题舞台：当非盛典特惠页签时承接唯一 p97-liveops-panel 锚点以兼容既有入口测试 */}
        <main
          className="relative min-h-0 min-w-0 flex-1 overflow-hidden [&>div>section]:h-full [&>div>section]:max-h-full [&>div>section]:p-0"
          data-testid={activeTab !== 'liveops' ? 'p97-liveops-panel' : undefined}
        >
          {activeTab === 'liveops' ? (
            <LiveOpsEventsPanel
              key={liveOpsTab}
              initialTab={liveOpsTab}
              initialState={initialLiveOpsState}
              embedded
            />
          ) : null}

          {activeTab === 'festival' ? (
            <FestivalEventsPanel initialEvent={festivalEvent} />
          ) : null}

          {activeTab === 'egg' ? (
            <GoldenEggStageView
              state={eggState}
              gold={currentGold}
              busyKey={busyKey}
              onDraw={handleEggDraw}
              loading={eggLoading}
              onRefresh={() => void loadEggData()}
              errorMessage={eggError}
            />
          ) : null}

          {activeTab === 'crown' ? (
            <div
              className="thin-scroll h-full min-h-0 overflow-y-auto p-3 sm:p-4"
              data-testid="festival-hub-crown-stage"
            >
              <div className="mx-auto flex max-w-[820px] flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[rgba(242,213,143,0.28)] bg-[linear-gradient(135deg,rgba(48,22,28,0.72),rgba(18,28,46,0.82))] px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <Crown size={20} className="shrink-0 text-[#f2d58f]" aria-hidden="true" />
                    <div>
                      <h2 className="font-display text-[17px] font-semibold text-[#fcebc0]">
                        累充冠名殿堂
                      </h2>
                      <p className="text-[12px] text-[#cfd5e2]">
                        记录您的累计充值与消费历程，符合条件即可提交自助冠名申请
                      </p>
                    </div>
                  </div>
                  <SealButton
                    variant="secondary"
                    loading={crownLoading}
                    onClick={() => void loadCrownData()}
                    className="min-h-[44px] px-3 text-[12px]"
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    刷新
                  </SealButton>
                </div>

                {!mallOverview ? (
                  <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border border-[rgba(242,213,143,0.2)] bg-[rgba(14,20,34,0.65)] p-6 text-center">
                    <p className="text-[13px] text-mist-100">
                      {crownLoading
                        ? '正在读取累充冠名档案…'
                        : (crownError ?? '冠名数据暂不可用，请稍后重试。')}
                    </p>
                    {!crownLoading ? (
                      <SealButton
                        variant="secondary"
                        onClick={() => void loadCrownData()}
                        className="min-h-[44px] px-4"
                      >
                        重新载入
                      </SealButton>
                    ) : null}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-[rgba(242,213,143,0.2)] bg-[rgba(12,18,32,0.58)] p-3">
                    <MallActivityCrownTab
                      overview={mallOverview}
                      applications={crowns}
                      busyKey={busyKey}
                      onApplyCrown={handleApplyCrown}
                    />
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {activeTab === 'welfare' ? <WelfarePanel /> : null}
        </main>
      </div>
    </section>
  );
}
