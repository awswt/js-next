import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Coins, Crown, Gift, RefreshCw, Sparkles, Swords, Trophy } from 'lucide-react';
import type {
  AnecdoteAutoActionResponse,
  AnecdoteAutoStatus,
  AnecdoteMode,
  AnecdoteRecordsResponse,
  AnecdoteStageView,
  AnecdoteStateResponse,
  BattleReport,
  Reward,
} from '@js/shared';
import { anecdoteApi } from '../../../net/anecdote-api';
import { formatNumber, formatRewards } from '../../../lib/format';
import { buildSpectateTemplateMap } from '../../../scenes/battle/spectate';
import { usePlayerStore } from '../../../stores/player-store';
import { useSpectateStore } from '../../../stores/spectate-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import { D9_TRANSITION } from './pve-towers-parts';

const MODE_LABEL: Record<AnecdoteMode, string> = {
  anecdote: '英雄外传',
  elite: '精英外传',
};

const AUTO_STATUS_LABEL: Record<AnecdoteAutoStatus, string> = {
  IDLE: '已停止',
  RUNNING: '托管中',
  FINISHED: '已完成',
};

const CARD_BASE = 'rounded-xl border px-3 py-2';
const BTN_GOLD = `inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg border border-[rgba(232,201,130,0.55)] bg-[#e8c982]/16 px-2.5 text-[12px] font-semibold text-[#e8c982] disabled:opacity-45 ${D9_TRANSITION} ${FOCUS_RING}`;
const BTN_GHOST = `inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg border border-[rgba(236,217,173,0.28)] px-2.5 text-[12px] text-[#d5dceb] disabled:opacity-45 ${D9_TRANSITION} ${FOCUS_RING}`;

function rewardSummary(rewards: readonly Reward[]): string {
  return rewards.length > 0 ? formatRewards(rewards) : '无奖励';
}

function formatClearMs(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

export interface AnecdoteBoardProps {
  state: AnecdoteStateResponse;
  activeMode: AnecdoteMode;
  selectedId: number | null;
  records: AnecdoteRecordsResponse | null;
  autoCount: number;
  busyKey: string | null;
  onAutoCountChange: (count: number) => void;
  onSelectMode: (mode: AnecdoteMode) => void;
  onSelectStage: (campaignId: number) => void;
  onChallenge: (stage: AnecdoteStageView) => void;
  onClaimReward: (stage: AnecdoteStageView) => void;
  onBuyHeroTry: () => void;
  onAutoStart: (stage: AnecdoteStageView) => void;
  onAutoStop: (campaignId: number) => void;
  onAutoFinish: (campaignId: number) => void;
  onAutoRefresh: () => void;
}

/** 纯展示看板（SSR 可测）：所有数值来自服务端状态投影，不在前端计算进度或发奖。 */
export function AnecdoteBoard({
  state,
  activeMode,
  selectedId,
  records,
  autoCount,
  busyKey,
  onAutoCountChange,
  onSelectMode,
  onSelectStage,
  onChallenge,
  onClaimReward,
  onBuyHeroTry,
  onAutoStart,
  onAutoStop,
  onAutoFinish,
  onAutoRefresh,
}: AnecdoteBoardProps) {
  const busy = busyKey !== null;
  const { hero } = state;
  const stages = state.campaigns.filter((stage) => stage.mode === activeMode);
  const selected = stages.find((stage) => stage.id === selectedId) ?? stages[0] ?? null;
  const shownRecords =
    selected && records && records.campaignId === selected.id ? records : null;
  const hasRunningAuto = state.auto.some((task) => task.status === 'RUNNING');
  const heroTriesExhausted = hero.tries <= 0;
  const buyDisabled = busy || hero.boughtToday >= hero.dailyLimit;

  return (
    <div
      data-testid="anecdote-panel"
      className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden text-[#f8f5ec]"
    >
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[rgba(236,217,173,0.2)] bg-[rgba(18,28,44,0.45)] px-3 py-1.5">
        <span className="inline-flex items-center gap-1.5 font-display text-[15px] font-bold text-[#fcf0cf]">
          <Crown size={15} aria-hidden="true" className="text-[#e8c982]" />
          外传战役
        </span>
        <nav aria-label="外传战役分区" className="flex flex-wrap items-center gap-1">
          {(['anecdote', 'elite'] as const).map((mode) => {
            const active = mode === activeMode;
            const count = state.campaigns.filter((stage) => stage.mode === mode).length;
            return (
              <button
                key={mode}
                type="button"
                data-testid={`anecdote-mode-${mode}`}
                aria-selected={active}
                onClick={() => onSelectMode(mode)}
                className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-[12px] font-semibold sm:text-[13px] ${D9_TRANSITION} ${FOCUS_RING} ${
                  active
                    ? 'bg-[#e8c982]/16 text-[#e8c982]'
                    : 'text-[#d5dceb]/75 hover:bg-white/[0.06] hover:text-[#f8f5ec]'
                }`}
              >
                <span>{MODE_LABEL[mode]}</span>
                <span className="tabular text-[11px] text-[#d5dceb]/65">{count}</span>
              </button>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {hasRunningAuto ? (
            <button
              type="button"
              data-testid="anecdote-auto-refresh"
              disabled={busy}
              onClick={onAutoRefresh}
              className={BTN_GHOST}
            >
              <RefreshCw size={13} aria-hidden="true" />
              刷新托管
            </button>
          ) : null}
          <span className="inline-flex items-center gap-1 rounded-lg border border-[rgba(236,217,173,0.2)] bg-ink-950/32 px-2 py-1 text-[12px] text-[#d5dceb]/85">
            <Sparkles size={12} aria-hidden="true" className="text-[#e8c982]" />
            英雄次数
            <span className="tabular font-semibold text-[#5ec4b6]">{hero.tries}</span>
          </span>
        </div>
      </header>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <section
          data-testid="anecdote-hero-summary"
          className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-[rgba(236,217,173,0.2)] bg-ink-950/32 px-3 py-2 text-[12px]"
        >
          <span className="font-display text-[14px] font-bold text-[#fcf0cf]">英雄外传 · 每日挑战</span>
          <span className="text-[#d5dceb]/85">
            剩余次数 <span className="tabular text-[#5ec4b6]">{hero.tries}</span>
            <span className="text-[#d5dceb]/55">（每日 {hero.dailyFreeTries} 次）</span>
          </span>
          <span className="text-[#d5dceb]/85">
            今日已购 <span className="tabular text-[#e8c982]">{hero.boughtToday}/{hero.dailyLimit}</span>
          </span>
          <span className="text-[#d5dceb]/70">
            首次通关消耗 1 次 · 次数耗尽后每 {hero.costGold} 元宝购买 1 次
          </span>
          <button
            type="button"
            data-testid="anecdote-hero-buy"
            disabled={buyDisabled}
            onClick={onBuyHeroTry}
            className={`ml-auto ${BTN_GOLD}`}
          >
            <Coins size={13} aria-hidden="true" />
            购买次数（{formatNumber(hero.costGold)} 元宝）
          </button>
        </section>

        <div data-testid="anecdote-stage-list" className="mt-2 grid gap-2 xl:grid-cols-2">
          {stages.map((stage) => {
            const isSelected = selected?.id === stage.id;
            const cleared = stage.progress.cleared;
            const challengeDisabled = busy || (stage.consumesHeroTry && heroTriesExhausted);
            const claimDisabled = busy || !stage.rewardClaimable;
            const auto = stage.auto;
            const startDisabled = busy || !cleared;
            return (
              <article
                key={stage.id}
                data-testid={`anecdote-stage-${stage.id}`}
                aria-current={isSelected ? 'true' : undefined}
                className={`${CARD_BASE} ${
                  isSelected
                    ? 'border-[#e8c982]/55 bg-[rgba(46,38,20,0.36)]'
                    : cleared
                      ? 'border-[rgba(94,196,182,0.32)] bg-[rgba(20,44,46,0.28)]'
                      : 'border-[rgba(236,217,173,0.22)] bg-ink-950/32'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    data-testid={`anecdote-view-${stage.id}`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectStage(stage.id)}
                    className={`min-w-0 text-left ${FOCUS_RING}`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-semibold text-[#f8f5ec]">{stage.name}</span>
                      {cleared ? (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#5ec4b6]/16 px-1.5 py-0.5 text-[10px] font-semibold text-[#5ec4b6]">
                          <Check size={11} aria-hidden="true" />
                          已通关
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[#d5dceb]/75">
                      Lv.{stage.level} · 粮草 ×{stage.staminaCost} · 敌 {stage.enemies.length} 将
                      {stage.progress.bestRounds !== null
                        ? ` · 最佳 ${stage.progress.bestRounds} 回合 / ${formatClearMs(stage.progress.bestClearMs ?? 0)}`
                        : ''}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[#d5dceb]/60">
                      通关掉落 {rewardSummary(stage.clearRewards)}
                    </div>
                  </button>
                  <button
                    type="button"
                    data-testid={`anecdote-challenge-${stage.id}`}
                    disabled={challengeDisabled}
                    onClick={() => onChallenge(stage)}
                    className={`${BTN_GOLD} shrink-0`}
                  >
                    <Swords size={13} aria-hidden="true" />
                    {cleared ? '再次挑战' : stage.consumesHeroTry ? '挑战（-1 次数）' : '挑战'}
                  </button>
                </div>

                {stage.rewardId !== null ? (
                  <div
                    data-testid={`anecdote-reward-${stage.id}`}
                    className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-[rgba(232,201,130,0.28)] bg-[#e8c982]/[0.07] px-2 py-1.5 text-[11px] text-[#f2e3c0]"
                  >
                    <Gift size={12} aria-hidden="true" className="shrink-0 text-[#e8c982]" />
                    <span className="font-semibold text-[#e8c982]">通关奖励（开服第 {stage.rewardDays} 天开放）</span>
                    <span className="min-w-0 flex-1 truncate text-[#d5dceb]/85">{rewardSummary(stage.rewardRewards)}</span>
                    {stage.rewardClaimed ? (
                      <span className="inline-flex items-center gap-0.5 text-[#5ec4b6]">
                        <Check size={12} aria-hidden="true" />
                        已领取
                      </span>
                    ) : (
                      <button
                        type="button"
                        data-testid={`anecdote-claim-${stage.id}`}
                        disabled={claimDisabled}
                        onClick={() => onClaimReward(stage)}
                        className={BTN_GOLD}
                      >
                        {stage.rewardClaimable ? '领取' : '未达成'}
                      </button>
                    )}
                  </div>
                ) : null}

                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-[rgba(236,217,173,0.16)] bg-ink-950/28 px-2 py-1.5 text-[11px] text-[#d5dceb]/85">
                  {auto ? (
                    <>
                      <span className="font-semibold text-[#e8c982]">托管</span>
                      <span
                        data-testid={`anecdote-auto-status-${stage.id}`}
                        className={auto.status === 'RUNNING' ? 'text-[#5ec4b6]' : 'text-[#d5dceb]/70'}
                      >
                        {AUTO_STATUS_LABEL[auto.status]}
                      </span>
                      <span className="tabular">
                        进度 {auto.completedCount}/{auto.targetCount}
                      </span>
                      <span className="text-[#d5dceb]/60">每 {auto.intervalSec}s 一轮</span>
                      {auto.pendingRewards.length > 0 ? (
                        <span className="min-w-0 flex-1 truncate text-[#d5dceb]/65">
                          累计 {rewardSummary(auto.pendingRewards)}
                        </span>
                      ) : null}
                      <div className="ml-auto flex items-center gap-1.5">
                        {auto.status === 'RUNNING' ? (
                          <>
                            <button
                              type="button"
                              data-testid={`anecdote-auto-stop-${stage.id}`}
                              disabled={busy}
                              onClick={() => onAutoStop(stage.id)}
                              className={BTN_GHOST}
                            >
                              停止
                            </button>
                            <button
                              type="button"
                              data-testid={`anecdote-auto-finish-${stage.id}`}
                              disabled={busy}
                              onClick={() => onAutoFinish(stage.id)}
                              className={BTN_GOLD}
                            >
                              <Sparkles size={12} aria-hidden="true" />
                              立即完成
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            data-testid={`anecdote-auto-start-${stage.id}`}
                            disabled={startDisabled}
                            onClick={() => onAutoStart(stage)}
                            className={BTN_GHOST}
                          >
                            再次托管
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="font-semibold text-[#e8c982]">托管</span>
                      <span className="text-[#d5dceb]/65">通关后可开启，按间隔自动结算</span>
                      <div className="ml-auto flex items-center gap-1.5">
                        <div className="inline-flex items-center gap-1 text-[#d5dceb]/70">
                          次数
                          <div className="inline-flex items-center overflow-hidden rounded-md border border-[rgba(236,217,173,0.28)] bg-ink-950/50">
                            <button
                              type="button"
                              aria-label="减少托管次数"
                              data-testid={`anecdote-auto-count-dec-${stage.id}`}
                              disabled={autoCount <= 1}
                              onClick={() => onAutoCountChange(Math.max(1, autoCount - 1))}
                              className="inline-flex h-7 w-6 items-center justify-center text-[12px] text-[#d5dceb] disabled:opacity-40"
                            >
                              −
                            </button>
                            <span
                              data-testid={`anecdote-auto-count-${stage.id}`}
                              className="w-8 text-center tabular text-[11px] text-[#f8f5ec]"
                            >
                              {autoCount}
                            </span>
                            <button
                              type="button"
                              aria-label="增加托管次数"
                              data-testid={`anecdote-auto-count-inc-${stage.id}`}
                              disabled={autoCount >= 100}
                              onClick={() => onAutoCountChange(Math.min(100, autoCount + 1))}
                              className="inline-flex h-7 w-6 items-center justify-center text-[12px] text-[#d5dceb] disabled:opacity-40"
                            >
                              +
                            </button>
                          </div>
                        </div>
                        <button
                          type="button"
                          data-testid={`anecdote-auto-start-${stage.id}`}
                          disabled={startDisabled}
                          onClick={() => onAutoStart(stage)}
                          className={BTN_GHOST}
                        >
                          托管
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        <section
          data-testid="anecdote-records"
          className="mt-2 rounded-xl border border-[rgba(236,217,173,0.2)] bg-ink-950/32 px-3 py-2"
        >
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#e8c982]">
            <Trophy size={13} aria-hidden="true" />
            首通榜
            {selected ? <span className="text-[#d5dceb]/70">· {selected.name}</span> : null}
          </div>
          {shownRecords && shownRecords.records.length > 0 ? (
            <>
              <ol className="mt-1.5 space-y-1">
                {shownRecords.records.map((record) => (
                  <li
                    key={`${record.rank}:${record.playerId}`}
                    data-testid={`anecdote-record-${record.rank}`}
                    className={`flex items-center gap-2 rounded-lg px-2 py-1 text-[11px] ${
                      record.isSelf ? 'bg-[#e8c982]/12 text-[#fcf0cf]' : 'text-[#d5dceb]/85'
                    }`}
                  >
                    <span className="w-6 shrink-0 tabular font-bold text-[#e8c982]">#{record.rank}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {record.playerName || '无名主公'}
                      {record.isSelf ? <span className="ml-1 text-[#5ec4b6]">（我）</span> : null}
                    </span>
                    <span className="shrink-0 tabular">{record.bestRounds} 回合</span>
                    <span className="w-14 shrink-0 text-right tabular text-[#d5dceb]/65">
                      {formatClearMs(record.bestClearMs)}
                    </span>
                  </li>
                ))}
              </ol>
              {shownRecords.self && !shownRecords.records.some((r) => r.isSelf) ? (
                <div
                  data-testid="anecdote-record-self"
                  className="mt-1.5 flex items-center gap-2 rounded-lg bg-white/[0.04] px-2 py-1 text-[11px] text-[#fcf0cf]"
                >
                  <span className="w-6 shrink-0 tabular font-bold text-[#e8c982]">#{shownRecords.self.rank}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {shownRecords.self.playerName || '无名主公'}
                    <span className="ml-1 text-[#5ec4b6]">（我）</span>
                  </span>
                  <span className="shrink-0 tabular">{shownRecords.self.bestRounds} 回合</span>
                </div>
              ) : null}
            </>
          ) : (
            <div className="mt-1.5 text-[11px] text-[#d5dceb]/60">暂无首通记录，成为第一个通关者。</div>
          )}
        </section>
      </div>
    </div>
  );
}

export const ANECDOTE_AUTO_POLL_MS = 10_000;

/** 是否存在已到期（nextTickAt <= serverTime）的进行中托管任务。 */
export function hasDueRunningAnecdoteAuto(
  state: Pick<AnecdoteStateResponse, 'auto' | 'serverTime'>,
): boolean {
  return state.auto.some(
    (task) =>
      task.status === 'RUNNING' && task.nextTickAt !== null && task.nextTickAt <= state.serverTime,
  );
}

/** 把托管刷新结果并回面板状态：刷新服务端时间、任务列表与对应关卡的 auto。 */
export function mergeAnecdoteAutoResponse(
  prev: AnecdoteStateResponse,
  res: AnecdoteAutoActionResponse,
): AnecdoteStateResponse {
  const byCampaign = new Map(res.tasks.map((task) => [task.campaignId, task]));
  return {
    ...prev,
    serverTime: res.serverTime,
    auto: res.tasks,
    campaigns: prev.campaigns.map((stage) => {
      const task = byCampaign.get(stage.id);
      return task ? { ...stage, auto: task } : stage;
    }),
  };
}

export interface AnecdoteAutoPoller {
  trigger: () => void;
  dispose: () => void;
}

/**
 * 托管轮询器：按固定间隔静默结算到期轮次，同一时刻最多一个在途请求；
 * dispose 后不再触发并清理定时器（组件卸载时调用）。
 */
export function createAnecdoteAutoPoller(
  refresh: () => Promise<void>,
  options: { intervalMs?: number; isBlocked?: () => boolean } = {},
): AnecdoteAutoPoller {
  const intervalMs = options.intervalMs ?? ANECDOTE_AUTO_POLL_MS;
  const isBlocked = options.isBlocked ?? (() => false);
  let inFlight = false;
  let disposed = false;
  const trigger = () => {
    if (disposed || inFlight || isBlocked()) return;
    inFlight = true;
    void refresh()
      .catch(() => {})
      .finally(() => {
        inFlight = false;
      });
  };
  const timer = globalThis.setInterval(trigger, intervalMs);
  return {
    trigger,
    dispose: () => {
      disposed = true;
      globalThis.clearInterval(timer);
    },
  };
}

export interface AnecdotePanelProps {
  initialMode?: AnecdoteMode;
  onLaunchBattle?: (report: BattleReport) => void;
}

/** 外传与精英战役容器：从 `/api/v1/anecdote/*` 拉取状态，所有写操作走权威服务端。 */
export function AnecdotePanel({ initialMode, onLaunchBattle }: AnecdotePanelProps) {
  const applySnapshot = usePlayerStore((s) => s.applySnapshot);
  const pushToast = useUiStore((s) => s.pushToast);

  const [state, setState] = useState<AnecdoteStateResponse | null>(null);
  const [activeMode, setActiveMode] = useState<AnecdoteMode>(initialMode ?? 'elite');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [records, setRecords] = useState<AnecdoteRecordsResponse | null>(null);
  const [autoCount, setAutoCount] = useState(3);
  const [refreshTick, setRefreshTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const autoRefreshInFlightRef = useRef(false);
  const busyRef = useRef(false);
  const stateGenerationRef = useRef(0);

  const stages = useMemo(
    () => (state ? state.campaigns.filter((stage) => stage.mode === activeMode) : []),
    [state, activeMode],
  );
  const selectedStage = stages.find((stage) => stage.id === selectedId) ?? stages[0] ?? null;
  const selectedStageId = selectedStage?.id ?? null;
  const hasRunningAuto = state?.auto.some((task) => task.status === 'RUNNING') ?? false;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 静默结算到期托管轮次：不弹提示，失败降级等待下一轮轮询或手动刷新。
  const silentAutoRefresh = useCallback(async () => {
    if (autoRefreshInFlightRef.current) return;
    autoRefreshInFlightRef.current = true;
    const requestGeneration = stateGenerationRef.current;
    try {
      const res = await anecdoteApi.autoRefresh();
      if (!mountedRef.current || requestGeneration !== stateGenerationRef.current) return;
      applySnapshot(res.playerState);
      setState((prev) => (prev ? mergeAnecdoteAutoResponse(prev, res) : prev));
      setRefreshTick((tick) => tick + 1);
    } catch {
      // 静默降级：网络或服务端错误不打断面板操作。
    } finally {
      autoRefreshInFlightRef.current = false;
    }
  }, [applySnapshot]);

  const loadAll = useCallback(async () => {
    const requestGeneration = stateGenerationRef.current + 1;
    stateGenerationRef.current = requestGeneration;
    setLoading(true);
    setLoadError(false);
    try {
      const next = await anecdoteApi.getState();
      if (requestGeneration !== stateGenerationRef.current) return;
      setState(next);
      if (hasDueRunningAnecdoteAuto(next)) void silentAutoRefresh();
    } catch {
      if (requestGeneration === stateGenerationRef.current) setLoadError(true);
    } finally {
      if (requestGeneration === stateGenerationRef.current) setLoading(false);
    }
  }, [silentAutoRefresh]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // 有 RUNNING 托管时每 10s 静默结算一次；卸载或任务全部结束时清理定时器。
  useEffect(() => {
    if (!hasRunningAuto) return;
    const poller = createAnecdoteAutoPoller(silentAutoRefresh, {
      isBlocked: () => !mountedRef.current || busyRef.current,
    });
    return () => poller.dispose();
  }, [hasRunningAuto, silentAutoRefresh]);

  useEffect(() => {
    if (selectedStageId === null) {
      setRecords(null);
      return;
    }
    let cancelled = false;
    void anecdoteApi
      .getRecords(selectedStageId)
      .then((next) => {
        if (!cancelled) setRecords(next);
      })
      .catch(() => {
        if (!cancelled) setRecords(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedStageId, refreshTick, state !== null]);

  const launchBattle = useCallback(
    (report: BattleReport, title: string, stageName: string) => {
      if (onLaunchBattle) {
        onLaunchBattle(report);
        return;
      }
      const heroes = usePlayerStore.getState().snapshot?.heroes ?? [];
      useSpectateStore.getState().open({
        source: 'arena',
        title,
        chapterName: '外传战役',
        stageName,
        difficulty: 'ELITE',
        won: report.summary.winnerSide === 'PLAYER',
        rewards: [],
        opponentName: stageName,
        report,
        authoritativeReport: report,
        templateByUnitId: buildSpectateTemplateMap(report, heroes),
      });
    },
    [onLaunchBattle],
  );

  const runAction = useCallback(
    async (key: string, fn: () => Promise<void>) => {
      if (busyRef.current) return;
      busyRef.current = true;
      stateGenerationRef.current += 1;
      setBusyKey(key);
      try {
        await fn();
      } catch {
        // apiRequest 已统一提示错误
      } finally {
        busyRef.current = false;
        setBusyKey(null);
      }
    },
    [],
  );

  const afterWrite = useCallback(async () => {
    await loadAll();
    setRefreshTick((tick) => tick + 1);
  }, [loadAll]);

  if (loading && !state) {
    return (
      <div
        data-testid="anecdote-panel"
        className="flex h-full flex-1 items-center justify-center text-[13px] text-[#d5dceb]"
      >
        正在调取外传战役卷宗…
      </div>
    );
  }
  if (loadError || !state) {
    return (
      <div
        data-testid="anecdote-panel"
        className="flex h-full flex-1 flex-col items-center justify-center gap-3 text-center"
      >
        <p className="text-[13px] text-[#e05a47]">外传战役加载失败，请重试</p>
        <SealButton variant="secondary" onClick={() => void loadAll()} className="px-4">
          <RefreshCw size={15} aria-hidden="true" />
          重新加载
        </SealButton>
      </div>
    );
  }

  const handleChallenge = (stage: AnecdoteStageView) => {
    void runAction(`challenge:${stage.id}`, async () => {
      const res = await anecdoteApi.challenge(stage.id);
      applySnapshot(res.playerState);
      pushToast({
        tone: res.won ? 'reward' : 'info',
        title: res.won ? `${stage.name} 通关` : `${stage.name} 未通关`,
        message: res.won
          ? `${res.rounds} 回合 · ${rewardSummary(res.rewards)}`
          : `坚持 ${res.rounds} 回合 · 未能击败守军`,
      });
      launchBattle(res.battleReport, `外传战役 · ${stage.name}`, stage.name);
      await afterWrite();
    });
  };

  const handleClaimReward = (stage: AnecdoteStageView) => {
    if (stage.rewardId === null) return;
    const rewardId = stage.rewardId;
    void runAction(`claim:${rewardId}`, async () => {
      const res = await anecdoteApi.claimReward(rewardId);
      applySnapshot(res.playerState);
      pushToast({ tone: 'reward', title: '外传奖励已领取', message: rewardSummary(res.rewards) });
      await afterWrite();
    });
  };

  const handleBuyHeroTry = () => {
    void runAction('hero-buy', async () => {
      const res = await anecdoteApi.buyHeroTry();
      applySnapshot(res.playerState);
      pushToast({
        tone: 'success',
        title: '已购买英雄挑战次数',
        message: `消耗 ${formatNumber(res.goldSpent)} 元宝 · 当前剩余 ${res.hero.tries} 次`,
      });
      await afterWrite();
    });
  };

  const handleAutoStart = (stage: AnecdoteStageView) => {
    const count = Math.min(100, Math.max(1, Math.floor(Number.isFinite(autoCount) ? autoCount : 1)));
    void runAction(`auto-start:${stage.id}`, async () => {
      const res = await anecdoteApi.autoStart(stage.id, count);
      applySnapshot(res.playerState);
      pushToast({
        tone: 'info',
        title: '托管已开启',
        message: `${stage.name} · 目标 ${res.task?.targetCount ?? count} 次`,
      });
      await afterWrite();
    });
  };

  const handleAutoStop = (campaignId: number) => {
    void runAction(`auto-stop:${campaignId}`, async () => {
      const res = await anecdoteApi.autoStop(campaignId);
      applySnapshot(res.playerState);
      pushToast({
        tone: 'info',
        title: '托管已停止',
        message: `已结算 ${res.roundsSettled} 轮${res.rewards.length > 0 ? ` · ${rewardSummary(res.rewards)}` : ''}`,
      });
      await afterWrite();
    });
  };

  const handleAutoFinish = (campaignId: number) => {
    void runAction(`auto-finish:${campaignId}`, async () => {
      const res = await anecdoteApi.autoFinish(campaignId);
      applySnapshot(res.playerState);
      pushToast({
        tone: 'reward',
        title: '托管已立即完成',
        message: `消耗 ${formatNumber(res.goldSpent)} 元宝 · ${rewardSummary(res.rewards)}`,
      });
      await afterWrite();
    });
  };

  const handleAutoRefresh = () => {
    void runAction('auto-refresh', async () => {
      const res = await anecdoteApi.autoRefresh();
      applySnapshot(res.playerState);
      pushToast({
        tone: 'info',
        title: '托管已刷新',
        message: `已结算 ${res.roundsSettled} 轮${res.rewards.length > 0 ? ` · ${rewardSummary(res.rewards)}` : ''}`,
      });
      await afterWrite();
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <AnecdoteBoard
        state={state}
        activeMode={activeMode}
        selectedId={selectedStageId}
        records={records}
        autoCount={autoCount}
        busyKey={busyKey}
        onAutoCountChange={(count) => setAutoCount(Number.isFinite(count) ? count : 1)}
        onSelectMode={(mode) => {
          setActiveMode(mode);
          setSelectedId(null);
          setRecords(null);
        }}
        onSelectStage={(campaignId) => setSelectedId(campaignId)}
        onChallenge={handleChallenge}
        onClaimReward={handleClaimReward}
        onBuyHeroTry={handleBuyHeroTry}
        onAutoStart={handleAutoStart}
        onAutoStop={handleAutoStop}
        onAutoFinish={handleAutoFinish}
        onAutoRefresh={handleAutoRefresh}
      />
    </div>
  );
}
