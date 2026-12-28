import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Gift,
  Grid3X3,
  List,
  LocateFixed,
  ShieldAlert,
  Sparkles,
  Star,
  Swords,
  X,
  Zap,
} from 'lucide-react';
import {
  CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND,
  CAMPAIGN_AUTO_INTERVAL_SEC,
  type CampaignAutoActionResponse,
  type CampaignAutoStateResponse,
  type ScenarioEntry,
} from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { formatNumber, formatRewards } from '../../lib/format';
import { getChapterMapUrl } from '../../lib/p7-assets';
import { campaignAutoApi } from '../../net/campaign-auto-api';
import { p7ScenariosApi } from '../../net/p7-scenarios-api';
import { FloatingDrawer, SealButton } from '../kit';
import { FOCUS_RING } from '../lib/styles';
import { CampaignAutoSection } from './campaign/CampaignAutoSection';
import { CampaignMapStage } from './campaign/CampaignMapStage';
import { CampaignStarAwardsModal } from './campaign/CampaignStarAwardsModal';
import { SAGA_RANGES } from './campaign/campaign-constants';
import { CAMPAIGN_AUTO_DEFAULT_COUNT } from './campaign/StageAutoConfig';
import { StageBriefingDrawer } from './campaign/StageBriefingDrawer';
import { useCampaignPanel } from './campaign/useCampaignPanel';
import { FormationPanel } from './FormationPanel';
import { ScenarioOverlay } from './p7/ScenarioOverlay';

const NAV_BUTTON =
  `inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-mist-100 hover:bg-white/10 hover:text-gold-100 disabled:cursor-not-allowed disabled:opacity-30 ${FOCUS_RING}`;

function summarizeAutoResponse(result: CampaignAutoActionResponse): string {
  const parts = [`本次结算 ${result.roundsSettled} 轮`];
  if (result.staminaSpent > 0) parts.push(`消耗体力 ${result.staminaSpent}`);
  if (result.goldSpent > 0) parts.push(`消耗元宝 ${result.goldSpent}`);
  if (result.rewards.length > 0) parts.push(`奖励 ${formatRewards(result.rewards)}`);
  return parts.join(' · ');
}

function autoErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请稍后重试';
}

export function CampaignPanel({
  initialMode = 'map',
}: {
  initialMode?: 'map' | 'formation';
} = {}) {
  const closeModal = useUiStore((state) => state.closeModal);
  const pushToast = useUiStore((state) => state.pushToast);
  const playerName = usePlayerStore((state) => state.snapshot?.player.name ?? '云策');
  const playerSnapshot = usePlayerStore((state) => state.snapshot);
  const gold = usePlayerStore((state) => state.snapshot?.player.gold ?? 0);
  const [showFormation, setShowFormation] = useState(initialMode === 'formation');
  const [briefingOpen, setBriefingOpen] = useState(false);
  const autoOpenedRef = useRef(false);
  const [chapterChooserOpen, setChapterChooserOpen] = useState(false);
  const [starAwardsOpen, setStarAwardsOpen] = useState(false);
  const [autoState, setAutoState] = useState<CampaignAutoStateResponse | null>(null);
  const [autoLoading, setAutoLoading] = useState(false);
  const [autoSectionOpen, setAutoSectionOpen] = useState(true);
  const [autoTickMs, setAutoTickMs] = useState(0);
  const [autoCount, setAutoCount] = useState(CAMPAIGN_AUTO_DEFAULT_COUNT);
  const [autoStarting, setAutoStarting] = useState(false);
  const [autoBusyStageId, setAutoBusyStageId] = useState<string | null>(null);
  const [autoConfirmStopStageId, setAutoConfirmStopStageId] = useState<string | null>(null);
  const [autoActionText, setAutoActionText] = useState<string | null>(null);
  const autoRefreshingRef = useRef(false);
  const autoActionLockRef = useRef(false);
  const autoSeqRef = useRef(0);
  const autoAnchorLocalMsRef = useRef(0);
  const mountedRef = useRef(true);
  const [pendingScenario, setPendingScenario] = useState<{
    stageId: string;
    scenarios: ScenarioEntry[];
  } | null>(null);

  const {
    catalog,
    catalogStatus,
    catalogError,
    loadCatalog,
    chapters,
    currentChapter,
    chapterStages,
    chapterStars,
    totalStars,
    chapterExtras,
    starAwards,
    starAwardsLoading,
    refreshStarAwards,
    claimingStarAwardId,
    claimAllStarAwardsBusy,
    claimingChestId,
    claimingBountyId,
    claimStarAward,
    claimAllStarAwards,
    claimChest,
    claimBounty,
    getStars,
    selectedStage,
    selectStage,
    isCleared,
    isLocked,
    stamina,
    maxStamina,
    combatPower,
    stageLocked,
    stageCleared,
    staminaEnough,
    challenging,
    sweeping,
    anyPending,
    selectedStars,
    selectedReplayId,
    handleJumpLatest,
    handleChapterTab,
    challenge,
    sweep,
    watchReplay,
  } = useCampaignPanel();

  const autoTasks = autoState?.tasks ?? [];
  const autoRunningCount = autoTasks.filter((task) => task.status === 'RUNNING').length;
  const hasRunningAuto = autoRunningCount > 0;
  const autoRunningTask =
    autoTasks.find(
      (task) => task.stageId === selectedStage?.stageId && task.status === 'RUNNING',
    ) ?? null;
  const displayStamina = playerSnapshot ? stamina : (autoState?.stamina ?? stamina);
  const displayMaxStamina = playerSnapshot ? maxStamina : (autoState?.maxStamina ?? maxStamina);
  const autoServerTime = autoState?.serverTime ?? 0;
  const autoIntervalSec = autoState?.intervalSec ?? CAMPAIGN_AUTO_INTERVAL_SEC;
  const autoFinishGoldPerRound =
    autoState?.finishGoldPerRound ?? CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND;
  const autoStaminaCostByStage = useMemo(
    () =>
      Object.fromEntries(
        (catalog?.stages ?? []).map((stage) => [stage.stageId, stage.staminaCost]),
      ),
    [catalog],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applyAutoResponse = useCallback((result: CampaignAutoActionResponse, seq?: number) => {
    if (!mountedRef.current) return;
    if (seq !== undefined && seq !== autoSeqRef.current) return;
    usePlayerStore.getState().applySnapshot(result.playerState);
    autoAnchorLocalMsRef.current = Date.now();
    setAutoState((prev) => ({
      tasks: result.tasks,
      stamina: result.playerState.player.stamina,
      maxStamina: result.playerState.player.maxStamina,
      serverTime: result.serverTime,
      intervalSec: prev?.intervalSec ?? CAMPAIGN_AUTO_INTERVAL_SEC,
      finishGoldPerRound: prev?.finishGoldPerRound ?? CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND,
    }));
    setAutoTickMs(0);
  }, []);

  // 挂载时拉取托管任务状态；若有已到期的 RUNNING 任务立即刷新一次结算，失败静默降级
  useEffect(() => {
    let cancelled = false;
    const seq = ++autoSeqRef.current;
    setAutoLoading(true);
    void campaignAutoApi
      .getState()
      .then((state) => {
        if (cancelled || !mountedRef.current || seq !== autoSeqRef.current) return;
        autoAnchorLocalMsRef.current = Date.now();
        setAutoState(state);
        setAutoTickMs(0);
        const hasDueRunning = state.tasks.some(
          (task) =>
            task.status === 'RUNNING' &&
            task.nextTickAt !== null &&
            task.nextTickAt <= state.serverTime,
        );
        if (hasDueRunning && !autoRefreshingRef.current) {
          autoRefreshingRef.current = true;
          const refreshSeq = autoSeqRef.current;
          void campaignAutoApi
            .refresh()
            .then((result) => applyAutoResponse(result, refreshSeq))
            .catch(() => {})
            .finally(() => {
              autoRefreshingRef.current = false;
            });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled && mountedRef.current) setAutoLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [applyAutoResponse]);

  // 有 RUNNING 任务时每 10s 结算一次到期轮次，组件卸载或有新手动操作时自动作废过期轮询结果
  useEffect(() => {
    if (!hasRunningAuto) return;
    const timer = window.setInterval(() => {
      if (autoRefreshingRef.current || autoActionLockRef.current) return;
      autoRefreshingRef.current = true;
      const pollSeq = autoSeqRef.current;
      void campaignAutoApi
        .refresh()
        .then((result) => applyAutoResponse(result, pollSeq))
        .catch(() => {})
        .finally(() => {
          autoRefreshingRef.current = false;
        });
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [hasRunningAuto, applyAutoResponse]);

  // 本地 1Hz tick：基于本地单调锚点差值计算，切后台恢复后立刻对齐不滞后
  useEffect(() => {
    if (!hasRunningAuto) return;
    const syncTick = () => {
      if (autoAnchorLocalMsRef.current > 0) {
        setAutoTickMs(Math.max(0, Date.now() - autoAnchorLocalMsRef.current));
      }
    };
    const timer = window.setInterval(syncTick, 1000);
    document.addEventListener('visibilitychange', syncTick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', syncTick);
    };
  }, [hasRunningAuto]);

  const handleAutoStart = useCallback(
    async (stageId: string, count: number) => {
      if (autoActionLockRef.current) return;
      autoActionLockRef.current = true;
      const seq = ++autoSeqRef.current;
      const safeCount = Math.max(1, Math.min(100, Math.round(count)));
      setAutoStarting(true);
      setAutoActionText(null);
      try {
        const result = await campaignAutoApi.start({ stageId, count: safeCount });
        applyAutoResponse(result, seq);
        if (!mountedRef.current) return;
        setAutoSectionOpen(true);
        const startSummary = `已开启 ${safeCount} 轮自动征战，每 ${autoIntervalSec} 秒结算 1 轮`;
        setAutoActionText(startSummary);
        pushToast({
          tone: 'success',
          title: '自动征战已开启',
          message: `共 ${safeCount} 轮，每 ${autoIntervalSec} 秒结算 1 轮`,
        });
      } catch (error) {
        if (!mountedRef.current) return;
        const message = autoErrorMessage(error);
        setAutoActionText(message);
        pushToast({ tone: 'error', title: '开启托管失败', message });
      } finally {
        autoActionLockRef.current = false;
        if (mountedRef.current) setAutoStarting(false);
      }
    },
    [applyAutoResponse, autoIntervalSec, pushToast],
  );

  const handleAutoRefresh = useCallback(
    async (stageId: string) => {
      if (autoActionLockRef.current) return;
      autoActionLockRef.current = true;
      const seq = ++autoSeqRef.current;
      setAutoBusyStageId(stageId);
      try {
        const result = await campaignAutoApi.refresh(stageId);
        applyAutoResponse(result, seq);
        if (!mountedRef.current) return;
        const summary = `[${result.task?.stageName ?? '托管任务'}] ${summarizeAutoResponse(result)}`;
        setAutoActionText(summary);
        pushToast({
          tone: result.roundsSettled > 0 ? 'reward' : 'info',
          title: result.roundsSettled > 0 ? '刷新结算成功' : '暂未到结算时间',
          message: summary,
        });
      } catch (error) {
        if (!mountedRef.current) return;
        const message = autoErrorMessage(error);
        setAutoActionText(message);
        pushToast({ tone: 'error', title: '结算失败', message });
      } finally {
        autoActionLockRef.current = false;
        if (mountedRef.current) setAutoBusyStageId(null);
      }
    },
    [applyAutoResponse, pushToast],
  );

  const handleAutoStop = useCallback(
    async (stageId: string) => {
      if (autoActionLockRef.current) return;
      autoActionLockRef.current = true;
      const seq = ++autoSeqRef.current;
      setAutoBusyStageId(stageId);
      try {
        const result = await campaignAutoApi.stop(stageId);
        applyAutoResponse(result, seq);
        if (!mountedRef.current) return;
        setAutoConfirmStopStageId(null);
        const summary = `[${result.task?.stageName ?? '托管任务'}] 已停止托管（不扣剩余体力） · ${summarizeAutoResponse(result)}`;
        setAutoActionText(summary);
        pushToast({ tone: 'success', title: '托管已停止', message: summary });
      } catch (error) {
        if (!mountedRef.current) return;
        const message = autoErrorMessage(error);
        setAutoActionText(message);
        pushToast({ tone: 'error', title: '停止托管失败', message });
      } finally {
        autoActionLockRef.current = false;
        if (mountedRef.current) setAutoBusyStageId(null);
      }
    },
    [applyAutoResponse, pushToast],
  );

  const handleAutoFinish = useCallback(
    async (stageId: string) => {
      if (autoActionLockRef.current) return;
      const task = autoTasks.find((item) => item.stageId === stageId);
      if (!task || task.status !== 'RUNNING') return;
      const goldCost = task.remainingCount * autoFinishGoldPerRound;
      const staminaCost = task.remainingCount * (autoStaminaCostByStage[stageId] ?? 0);
      if (gold < goldCost || displayStamina < staminaCost) {
        const message = gold < goldCost ? '元宝不足，无法立即完成' : '体力不足，无法立即完成';
        setAutoActionText(message);
        pushToast({ tone: 'error', title: '无法立即完成', message });
        return;
      }
      autoActionLockRef.current = true;
      const seq = ++autoSeqRef.current;
      setAutoBusyStageId(stageId);
      try {
        const result = await campaignAutoApi.finish(stageId);
        applyAutoResponse(result, seq);
        if (!mountedRef.current) return;
        const summary = `[${result.task?.stageName ?? '托管任务'}] ${summarizeAutoResponse(result)}`;
        setAutoActionText(summary);
        pushToast({ tone: 'reward', title: '元宝立即完成', message: summary });
      } catch (error) {
        if (!mountedRef.current) return;
        const message = autoErrorMessage(error);
        setAutoActionText(message);
        pushToast({ tone: 'error', title: '立即完成失败', message });
      } finally {
        autoActionLockRef.current = false;
        if (mountedRef.current) setAutoBusyStageId(null);
      }
    },
    [
      autoTasks,
      autoFinishGoldPerRound,
      autoStaminaCostByStage,
      gold,
      displayStamina,
      applyAutoResponse,
      pushToast,
    ],
  );

  const handleChallengeWithScenario = useCallback(
    async (stageId: string) => {
      try {
        const res = await p7ScenariosApi.getStage(stageId, {
          trigger: 'PRE_BATTLE',
          includeFailure: false,
        });
        const viewedSet = new Set(res.viewedScenarioIds);
        const unread = res.preBattle.filter((item) => !viewedSet.has(item.id));
        if (unread.length > 0) {
          setPendingScenario({ stageId, scenarios: unread });
          return;
        }
      } catch {
        // 剧情查询失败时静默降级直进战斗，绝不阻断推图主链路
      }
      await challenge(stageId);
    },
    [challenge],
  );

  const openFormation = () => {
    setBriefingOpen(false);
    setChapterChooserOpen(false);
    setShowFormation(true);
  };

  // 进图默认自动定位并展开最新关战前简报，让主城 -> 征战 -> 出征 2 步直达
  useEffect(() => {
    if (initialMode !== 'map' || showFormation || autoOpenedRef.current) return;
    if (selectedStage) {
      autoOpenedRef.current = true;
      setBriefingOpen(true);
    }
  }, [initialMode, selectedStage, showFormation]);

  const selectStageAndBrief = (stageId: string) => {
    selectStage(stageId);
    setBriefingOpen(true);
  };

  const changeChapter = (chapter: number) => {
    handleChapterTab(chapter);
    setChapterChooserOpen(false);
    setBriefingOpen(false);
  };

  const currentChapterIndex = chapters.findIndex(
    (chapter) => chapter.chapter === currentChapter?.chapter,
  );
  const previousChapter =
    currentChapterIndex > 0 ? chapters[currentChapterIndex - 1] : undefined;
  const nextChapter =
    currentChapterIndex >= 0 ? chapters[currentChapterIndex + 1] : undefined;
  const currentStageId =
    chapterStages.find((stage) => !isCleared(stage.stageId) && !isLocked(stage))?.stageId ??
    chapterStages[chapterStages.length - 1]?.stageId;
  const extrasForChapter =
    chapterExtras?.chapter === currentChapter?.chapter ? chapterExtras : null;
  const selectedStageExtras = extrasForChapter?.stageExtras.find(
    (item) => item.stageId === selectedStage?.stageId,
  );

  return (
    <div
      data-testid="campaign-panel"
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#0b1326] text-mist-100 select-none hud-safe"
    >
      {showFormation ? (
        <FormationPanel
          onClose={() => {
            setShowFormation(false);
          }}
        />
      ) : (
        <>
          <img
            src={getChapterMapUrl(currentChapter?.chapter)}
            alt={currentChapter ? `第${currentChapter.chapter}章地图` : '征战章节地图'}
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_62%_at_50%_46%,rgba(8,16,32,0.04)_0%,rgba(8,16,32,0.26)_72%,rgba(5,11,24,0.58)_100%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-ink-950/58 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-ink-950/65 to-transparent"
          />

          <header className="pointer-events-none relative z-30 flex shrink-0 items-center gap-2 px-2 pt-2 sm:px-4">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Swords size={20} className="shrink-0 text-gold-200" aria-hidden="true" />
              <div className="min-w-0">
                <h1 className="gold-text truncate font-display text-[20px] font-semibold leading-tight tracking-wide">
                  征战天下
                </h1>
                <p className="truncate text-[12px] leading-4 text-mist-300">
                  {currentChapter
                    ? `第${currentChapter.chapter}章 · ${currentChapter.chapterName}`
                    : '云海舆图'}
                </p>
              </div>
            </div>

            <span
              data-testid="campaign-stamina"
              className="tabular hidden min-h-[36px] items-center gap-1.5 rounded-full bg-ink-950/42 px-3 text-[12px] text-mist-100 backdrop-blur-md sm:inline-flex"
            >
              <Zap size={14} className="text-gold-300" aria-hidden="true" />
              <b className="font-semibold text-gold-200">{displayStamina}</b>
              <span className="text-mist-300">/{displayMaxStamina}</span>
            </span>
            <button
              type="button"
              data-testid="campaign-auto-toggle"
              onClick={() => setAutoSectionOpen((open) => !open)}
              aria-label={`${autoSectionOpen ? '收起' : '展开'}托管任务，托管中 ${autoRunningCount} 个`}
              title="托管任务"
              className={`pointer-events-auto inline-flex min-h-[36px] items-center gap-1 rounded-full bg-ink-950/42 px-2.5 text-[12px] font-semibold text-gold-100 backdrop-blur-md hover:bg-ink-900/60 ${FOCUS_RING}`}
            >
              <List size={14} className="text-jade-300" aria-hidden="true" />
              <span>托管任务</span>
              {autoRunningCount > 0 ? (
                <span className="rounded-full bg-jade-500/25 px-1.5 text-jade-300">
                  {autoRunningCount}
                </span>
              ) : null}
            </button>
            <span
              data-testid="campaign-chapter-stars"
              className="tabular inline-flex min-h-[36px] items-center gap-1 rounded-full bg-ink-950/42 px-2.5 text-[12px] text-mist-100 backdrop-blur-md"
            >
              <Star size={13} className="fill-gold-300 text-gold-300" aria-hidden="true" />
              <b className="font-semibold text-gold-200">
                {chapterStars.earned}/{chapterStars.max}
              </b>
              <span className="text-mist-300">★</span>
            </span>
            <button
              type="button"
              data-testid="open-star-awards-btn"
              onClick={() => setStarAwardsOpen(true)}
              aria-label={`打开累计星级奖励，当前总星数 ${starAwards?.totalStars ?? totalStars}`}
              title="累计星级奖励"
              className={`pointer-events-auto relative inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-ink-950/42 px-2.5 text-[12px] font-semibold text-gold-100 backdrop-blur-md hover:bg-ink-900/60 ${FOCUS_RING}`}
            >
              <Gift size={14} className="text-gold-300" aria-hidden="true" />
              <span className="tabular">{starAwards?.totalStars ?? totalStars}★</span>
              {(starAwards?.claimableCount ?? 0) > 0 ? (
                <span
                  data-testid="star-awards-red-dot"
                  aria-label={`${starAwards?.claimableCount ?? 0} 档奖励可领取`}
                  className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border border-ink-950 bg-cinnabar-400 shadow-[0_0_8px_rgba(214,85,65,0.9)]"
                />
              ) : null}
            </button>
            <span className="tabular hidden min-h-[36px] items-center gap-1.5 rounded-full bg-ink-950/42 px-3 text-[12px] text-mist-100 backdrop-blur-md md:inline-flex">
              <Sparkles size={14} className="text-jade-300" aria-hidden="true" />
              <b className="font-semibold text-jade-300">{formatNumber(combatPower)}</b>
            </span>
            <SealButton
              variant="secondary"
              data-testid="open-formation-btn"
              onClick={openFormation}
              className="pointer-events-auto min-w-[84px] px-3"
            >
              <Grid3X3 size={16} aria-hidden="true" />
              布阵
            </SealButton>
            <button
              type="button"
              onClick={() => closeModal()}
              aria-label="关闭征战面板"
              title="关闭征战面板"
              className={`pointer-events-auto inline-flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full bg-ink-950/36 text-mist-100 backdrop-blur-md hover:bg-ink-900/60 hover:text-gold-100 ${FOCUS_RING}`}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </header>

          {autoSectionOpen ? (
            <div className="pointer-events-none absolute left-2 top-[64px] z-30 max-h-[66%] w-[min(360px,calc(100vw-24px))] overflow-y-auto pr-1 sm:left-4">
              <CampaignAutoSection
                tasks={autoTasks}
                stamina={displayStamina}
                maxStamina={displayMaxStamina}
                gold={gold}
                serverTime={autoServerTime}
                clockMs={autoServerTime + autoTickMs}
                intervalSec={autoIntervalSec}
                finishGoldPerRound={autoFinishGoldPerRound}
                staminaCostByStage={autoStaminaCostByStage}
                loading={autoLoading}
                busyStageId={autoBusyStageId}
                confirmingStopStageId={autoConfirmStopStageId}
                lastActionText={autoActionText}
                onRefresh={(stageId) => void handleAutoRefresh(stageId)}
                onStop={(stageId) => setAutoConfirmStopStageId(stageId)}
                onConfirmStop={(stageId) => void handleAutoStop(stageId)}
                onCancelStop={() => setAutoConfirmStopStageId(null)}
                onFinish={(stageId) => void handleAutoFinish(stageId)}
              />
            </div>
          ) : null}

          {catalogStatus === 'loading' && chapterStages.length === 0 ? (
            <div className="relative z-20 flex flex-1 flex-col items-center justify-center gap-3 text-mist-200">
              <Sparkles size={26} className="animate-spin text-gold-200" aria-hidden="true" />
              <p className="text-[14px]">正在展开征战舆图…</p>
            </div>
          ) : catalogStatus === 'error' && chapterStages.length === 0 ? (
            <div className="relative z-20 flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
              <ShieldAlert size={28} className="text-cinnabar-400" aria-hidden="true" />
              <p className="text-[14px] text-mist-100">{catalogError ?? '征战舆图加载失败'}</p>
              <SealButton variant="secondary" onClick={() => void loadCatalog(true)}>
                重新展开舆图
              </SealButton>
            </div>
          ) : (
            <>
              <div className="relative z-20 min-h-0 flex-1">
                <CampaignMapStage
                  stages={chapterStages}
                  selectedStageId={selectedStage?.stageId}
                  currentStageId={currentStageId}
                  isCleared={isCleared}
                  isLocked={isLocked}
                  getStars={getStars}
                  chests={extrasForChapter?.chests ?? []}
                  claimingChestId={claimingChestId}
                  onClaimChest={(chestId) => {
                    void claimChest(chestId);
                  }}
                  onSelect={selectStageAndBrief}
                />
              </div>

              {currentChapter ? (
                <div className="pointer-events-none relative z-30 flex shrink-0 justify-center pb-3">
                  <div className="pointer-events-auto inline-flex items-center gap-1 rounded-full bg-ink-950/58 p-1 text-mist-100 shadow-[0_12px_32px_rgba(4,10,22,0.32)] backdrop-blur-lg">
                    <button
                      type="button"
                      onClick={() => previousChapter && changeChapter(previousChapter.chapter)}
                      disabled={!previousChapter}
                      aria-label="上一章"
                      className={NAV_BUTTON}
                    >
                      <ChevronLeft size={19} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBriefingOpen(false);
                        setChapterChooserOpen(true);
                      }}
                      aria-label={`选择章节，当前第${currentChapter.chapter}章${currentChapter.chapterName}`}
                      className={`inline-flex min-h-[44px] min-w-[156px] items-center justify-center gap-2 rounded-full px-3 text-center hover:bg-white/8 ${FOCUS_RING}`}
                    >
                      <span className="font-display text-[14px] font-semibold text-gold-100">
                        第{currentChapter.chapter}章
                      </span>
                      <span className="max-w-[96px] truncate text-[12px] text-mist-200">
                        {currentChapter.chapterName}
                      </span>
                      <List size={15} className="text-gold-200/80" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleJumpLatest();
                        setBriefingOpen(true);
                      }}
                      aria-label="跳转到当前进度关卡"
                      title="跳转到当前进度"
                      className={NAV_BUTTON}
                    >
                      <LocateFixed size={18} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nextChapter && changeChapter(nextChapter.chapter)}
                      disabled={!nextChapter}
                      aria-label="下一章"
                      className={NAV_BUTTON}
                    >
                      <ChevronRight size={19} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          )}

          <StageBriefingDrawer
            open={briefingOpen && selectedStage !== undefined}
            stage={selectedStage}
            combatPower={combatPower}
            stageLocked={stageLocked}
            stageCleared={stageCleared}
            staminaEnough={staminaEnough}
            challenging={challenging}
            sweeping={sweeping}
            anyPending={anyPending}
            selectedStars={selectedStars}
            selectedReplayId={selectedReplayId}
            bounties={extrasForChapter?.bounties ?? []}
            conditions={selectedStageExtras?.conditions ?? []}
            claimingBountyId={claimingBountyId}
            autoCount={autoCount}
            autoStarting={autoStarting}
            autoIntervalSec={autoIntervalSec}
            autoStamina={displayStamina}
            autoTask={autoRunningTask}
            onClose={() => setBriefingOpen(false)}
            onFormation={openFormation}
            onReplay={(stageId) => {
              setBriefingOpen(false);
              void watchReplay(stageId);
            }}
            onSweep={(stageId) => void sweep(stageId, 1)}
            onChallenge={(stageId) => {
              setBriefingOpen(false);
              void handleChallengeWithScenario(stageId);
            }}
            onClaimBounty={(bountyId) => {
              void claimBounty(bountyId);
            }}
            onAutoCountChange={setAutoCount}
            onAutoStart={(stageId, count) => void handleAutoStart(stageId, count)}
          />

          <FloatingDrawer
            open={chapterChooserOpen}
            side="left"
            title="章节选择"
            width={340}
            onClose={() => setChapterChooserOpen(false)}
          >
            <div className="space-y-5">
              {SAGA_RANGES.map((saga) => {
                const sagaChapters = chapters.filter(
                  (chapter) => chapter.chapter >= saga.min && chapter.chapter <= saga.max,
                );
                if (sagaChapters.length === 0) return null;
                return (
                  <section key={saga.key} aria-labelledby={`chapter-saga-${saga.key}`}>
                    <h3
                      id={`chapter-saga-${saga.key}`}
                      className="mb-2 font-display text-[14px] font-semibold tracking-wide text-gold-100"
                    >
                      {saga.label}
                    </h3>
                    <div className="grid grid-cols-2 gap-1.5">
                      {sagaChapters.map((chapter) => {
                        const clearedCount = chapter.stages.filter((stage) =>
                          isCleared(stage.stageId),
                        ).length;
                        const active = chapter.chapter === currentChapter?.chapter;
                        return (
                          <button
                            key={chapter.chapter}
                            type="button"
                            data-testid={`chapter-tab-${chapter.chapter}`}
                            aria-current={active ? 'page' : undefined}
                            onClick={() => changeChapter(chapter.chapter)}
                            className={`min-h-[48px] rounded-xl px-2 py-1.5 text-left transition-[background-color,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                              active
                                ? 'bg-gold-300/18 text-gold-100'
                                : 'text-mist-200 hover:bg-white/[0.06]'
                            } ${FOCUS_RING}`}
                          >
                            <span className="block truncate text-[12px] font-semibold">
                              第{chapter.chapter}章
                            </span>
                            <span className="mt-0.5 flex items-center justify-between gap-2 text-[12px]">
                              <span className="truncate text-mist-300">
                                {chapter.chapterName}
                              </span>
                              <span className="shrink-0 tabular-nums text-gold-200/80">
                                {clearedCount}/{chapter.stages.length}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </FloatingDrawer>
        </>
      )}

      {pendingScenario ? (
        <ScenarioOverlay
          scenarios={pendingScenario.scenarios}
          playerName={playerName}
          onScenarioFinished={(scenario, { skipped }) => {
            void p7ScenariosApi.markRead(scenario.id, skipped);
          }}
          onComplete={({ skipped, completedIds }) => {
            for (const scenarioId of completedIds) {
              void p7ScenariosApi.markRead(scenarioId, skipped);
            }
            const nextStageId = pendingScenario.stageId;
            setPendingScenario(null);
            void challenge(nextStageId);
          }}
        />
      ) : null}

      <CampaignStarAwardsModal
        open={starAwardsOpen}
        data={starAwards}
        loading={starAwardsLoading}
        claimingAwardId={claimingStarAwardId}
        claimAllBusy={claimAllStarAwardsBusy}
        onClose={() => setStarAwardsOpen(false)}
        onClaim={(awardId) => {
          void claimStarAward(awardId);
        }}
        onClaimAll={() => {
          void claimAllStarAwards();
        }}
        onRetry={() => {
          void refreshStarAwards();
        }}
      />
    </div>
  );
}
