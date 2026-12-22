import { useCallback, useEffect, useState } from 'react';
import { Check, Flame, Gift, Lock, RefreshCw, Sparkles } from 'lucide-react';
import type {
  BattleReport,
  Reward,
  Wp11ModeAction,
  Wp11ModeDetailResponse,
  Wp11ModeStateView,
  Wp11PveMode,
  Wp11PveStateResponse,
  Wp11StageView,
} from '@js/shared';
import { wp11PveApi } from '../../../net/wp11-pve-api';
import { formatNumber, formatRewards } from '../../../lib/format';
import { buildSpectateTemplateMap } from '../../../scenes/battle/spectate';
import { usePlayerStore } from '../../../stores/player-store';
import { useSpectateStore } from '../../../stores/spectate-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import { D9_TRANSITION } from './pve-towers-parts';

const CONDITION_TEXT: Record<number, string> = {
  1: 'n 回合内胜利',
  2: '大胜（存活达标）',
  3: '完胜（回合内全歼）',
  4: '阵亡上限',
  5: '击杀达标',
  6: '存活人数达标',
};

function rewardSummary(rewards: readonly Reward[]): string {
  return rewards.length > 0 ? formatRewards(rewards) : '无奖励';
}

function stageLocked(mode: Wp11ModeStateView, stage: Wp11StageView): boolean {
  return mode.tower && stage.index > mode.maxCleared + 1;
}

export interface Wp11PveBoardProps {
  state: Wp11PveStateResponse;
  activeMode: Wp11PveMode;
  detail: Wp11ModeDetailResponse | null;
  busyKey: string | null;
  onSelectMode: (mode: Wp11PveMode) => void;
  onChallenge: (stage: Wp11StageView) => void;
  onSweep: () => void;
  onClaim: (claimKey: string) => void;
  onAction: (action: Wp11ModeAction) => void;
}

/** 纯展示看板（SSR 可测）：所有数值来自服务端状态投影，不在前端计算进度或发奖。 */
export function Wp11PveBoard({
  state,
  activeMode,
  detail,
  busyKey,
  onSelectMode,
  onChallenge,
  onSweep,
  onClaim,
  onAction,
}: Wp11PveBoardProps) {
  const mode = state.modes.find((item) => item.mode === activeMode) ?? state.modes[0] ?? null;
  if (!mode) {
    return (
      <div data-testid="wp11-pve-panel" className="flex h-full flex-1 items-center justify-center text-[13px] text-[#d5dceb]">
        暂无可挑战的高阶副本
      </div>
    );
  }
  const stages = detail?.stages ?? [];
  const dailyRemain = Math.max(0, mode.dailyLimit - mode.dailyUsed);
  const sweepRemain = Math.max(0, mode.sweepLimit - mode.sweepUsed);
  const busy = busyKey !== null;

  return (
    <div data-testid="wp11-pve-panel" className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden text-[#f8f5ec]">
      <nav
        aria-label="高阶副本分区"
        className="flex shrink-0 flex-wrap items-center gap-1 border-b border-[rgba(236,217,173,0.2)] bg-[rgba(18,28,44,0.45)] px-2 py-1"
      >
        {state.modes.map((item) => {
          const active = item.mode === activeMode;
          return (
            <button
              key={item.mode}
              type="button"
              data-testid={`wp11-mode-${item.mode}`}
              aria-selected={active}
              onClick={() => onSelectMode(item.mode)}
              className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-[12px] font-semibold sm:text-[13px] ${D9_TRANSITION} ${FOCUS_RING} ${
                active ? 'bg-[#e8c982]/16 text-[#e8c982]' : 'text-[#d5dceb]/75 hover:bg-white/[0.06] hover:text-[#f8f5ec]'
              }`}
            >
              {!item.unlocked ? <Lock size={12} aria-hidden="true" /> : null}
              <span>{item.label}</span>
              <span className="tabular text-[11px] text-[#d5dceb]/65">
                {item.maxCleared}/{item.totalStages}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <div
          data-testid="wp11-mode-summary"
          className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-[rgba(236,217,173,0.2)] bg-ink-950/32 px-3 py-2 text-[12px]"
        >
          <span className="font-display text-[15px] font-bold text-[#fcf0cf]">{mode.label}</span>
          <span className="text-[#d5dceb]/80">
            进度 <span className="tabular text-[#e8c982]">{mode.maxCleared}/{mode.totalStages}</span>
          </span>
          <span className="text-[#d5dceb]/80">
            今日挑战 <span className="tabular text-[#5ec4b6]">{dailyRemain}/{mode.dailyLimit}</span>
          </span>
          <span className="text-[#d5dceb]/80">
            扫荡 <span className="tabular text-[#5ec4b6]">{sweepRemain}/{mode.sweepLimit}</span>
          </span>
          {activeMode === 'dummy' ? (
            <span className="text-[#d5dceb]/80">
              最高伤害 <span className="tabular text-[#e8c982]">{formatNumber(mode.bestScore)}</span>
            </span>
          ) : null}
          {!mode.unlocked ? (
            <span className="text-[#e05a47]">需要主公 Lv.{mode.openLevel} 开启</span>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            {mode.sweepLimit > 0 ? (
              <button
                type="button"
                data-testid="wp11-sweep-btn"
                disabled={busy || mode.maxCleared <= 0 || sweepRemain <= 0}
                onClick={onSweep}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[rgba(236,217,173,0.32)] px-2.5 text-[12px] text-[#e8c982] disabled:opacity-45 ${D9_TRANSITION} ${FOCUS_RING}`}
              >
                <RefreshCw size={13} aria-hidden="true" />
                {activeMode === 'dummy' ? '快速通关' : '一键扫荡'}
              </button>
            ) : null}
            {activeMode === 'sealMonster' ? (
              <>
                <button
                  type="button"
                  data-testid="wp11-action-inspire"
                  disabled={busy || !mode.unlocked}
                  onClick={() => onAction('inspire')}
                  className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[rgba(236,217,173,0.32)] px-2.5 text-[12px] text-[#e8c982] disabled:opacity-45 ${D9_TRANSITION} ${FOCUS_RING}`}
                >
                  <Sparkles size={13} aria-hidden="true" />
                  鼓舞 ×{mode.dailyExtra.buffStacks ?? 0}
                </button>
                <button
                  type="button"
                  data-testid="wp11-action-refresh"
                  disabled={busy || !mode.unlocked}
                  onClick={() => onAction('refresh')}
                  className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[rgba(236,217,173,0.32)] px-2.5 text-[12px] text-[#d5dceb] disabled:opacity-45 ${D9_TRANSITION} ${FOCUS_RING}`}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  刷新鼓舞
                </button>
              </>
            ) : null}
            {activeMode === 'bagua' ? (
              <button
                type="button"
                data-testid="wp11-action-buy_attempts"
                disabled={busy || !mode.unlocked}
                onClick={() => onAction('buy_attempts')}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[rgba(236,217,173,0.32)] px-2.5 text-[12px] text-[#e8c982] disabled:opacity-45 ${D9_TRANSITION} ${FOCUS_RING}`}
              >
                <Flame size={13} aria-hidden="true" />
                购买挑战次数 ×{mode.dailyExtra.extraAttempts ?? 0}
              </button>
            ) : null}
          </div>
        </div>

        {detail && detail.milestones.length > 0 ? (
          <div data-testid="wp11-milestones" className="mt-2 flex flex-wrap gap-2">
            {detail.milestones.map((milestone) => (
              <div
                key={milestone.id}
                data-testid={`wp11-milestone-${milestone.id}`}
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12px] ${
                  milestone.claimed
                    ? 'border-[rgba(94,196,182,0.36)] text-[#5ec4b6]'
                    : milestone.reached
                      ? 'border-[#e8c982]/60 text-[#e8c982]'
                      : 'border-[rgba(236,217,173,0.18)] text-[#d5dceb]/65'
                }`}
              >
                {milestone.claimed ? <Check size={13} aria-hidden="true" /> : <Gift size={13} aria-hidden="true" />}
                <span>
                  伤害 ≥ {formatNumber(milestone.minDamage)} · {rewardSummary(milestone.rewards)}
                </span>
                {!milestone.claimed ? (
                  <button
                    type="button"
                    data-testid={`wp11-claim-${milestone.id}`}
                    disabled={busy || !milestone.reached}
                    onClick={() => onClaim(`milestone:${milestone.id}`)}
                    className={`rounded-md bg-[#e8c982]/16 px-2 py-1 text-[11px] font-semibold text-[#e8c982] disabled:opacity-40 ${FOCUS_RING}`}
                  >
                    领取
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {detail && detail.templates && detail.templates.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-[#d5dceb]/75">
            {detail.templates.map((tmpl) => (
              <span
                key={tmpl.index}
                className="rounded-full border border-[rgba(236,217,173,0.2)] px-2 py-0.5 text-[#d5dceb]/80"
              >
                第{tmpl.index}重 {tmpl.name} · Lv.{tmpl.challengeLevel}（{tmpl.startFloor}-{tmpl.endFloor} 层）
              </span>
            ))}
          </div>
        ) : null}

        {detail === null ? (
          <div className="flex min-h-[160px] items-center justify-center text-[13px] text-[#d5dceb]">
            正在读取副本详情…
          </div>
        ) : (
          <div className="mt-2 space-y-1.5 pb-2">
            {stages.map((stage) => {
              const locked = stageLocked(mode, stage) || !mode.unlocked;
              const canChallenge = !locked && dailyRemain > 0 && !busy;
              const canClaimChest =
                activeMode === 'bagua' && stage.cleared && !stage.chestClaimed && (stage.chestPool?.length ?? 0) > 0;
              return (
                <article
                  key={stage.id}
                  data-testid={`wp11-stage-${stage.id}`}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 ${
                    stage.cleared
                      ? 'border-[rgba(94,196,182,0.32)] bg-[rgba(20,44,46,0.32)]'
                      : locked
                        ? 'border-[rgba(236,217,173,0.16)] bg-ink-950/24'
                        : 'border-[rgba(236,217,173,0.28)] bg-ink-950/36'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[12px] font-bold tabular ${
                        stage.cleared ? 'bg-[#5ec4b6]/18 text-[#5ec4b6]' : 'bg-[#e8c982]/14 text-[#e8c982]'
                      }`}
                    >
                      {stage.cleared ? <Check size={15} aria-hidden="true" /> : stage.index}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-semibold text-[#f8f5ec]">{stage.name}</span>
                        {locked ? <Lock size={12} aria-hidden="true" className="shrink-0 text-[#d5dceb]/55" /> : null}
                      </div>
                      <div className="truncate text-[11px] text-[#d5dceb]/75">
                        Lv.{stage.recommendedLevel} · 战力 {formatNumber(stage.recommendedPower)} · 敌 {stage.enemies.length} 将
                        {stage.maxTurn ? ` · ${stage.maxTurn} 回合` : ''}
                        {stage.condition
                          ? ` · 条件：${CONDITION_TEXT[stage.condition.type] ?? `类型${stage.condition.type}`}(${stage.condition.param})`
                          : ''}
                      </div>
                      <div className="truncate text-[11px] text-[#d5dceb]/60">
                        首通 {rewardSummary(stage.firstClearRewards)}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {canClaimChest ? (
                      <button
                        type="button"
                        data-testid={`wp11-chest-${stage.id}`}
                        disabled={busy}
                        onClick={() => onClaim(`chest:${stage.id}`)}
                        className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#e8c982]/50 px-2.5 text-[12px] font-semibold text-[#e8c982] disabled:opacity-45 ${FOCUS_RING}`}
                      >
                        <Gift size={13} aria-hidden="true" />
                        开宝箱
                      </button>
                    ) : null}
                    <button
                      type="button"
                      data-testid={`wp11-challenge-${stage.id}`}
                      disabled={!canChallenge}
                      onClick={() => onChallenge(stage)}
                      className={`inline-flex min-h-[36px] min-w-[76px] items-center justify-center rounded-lg border px-2.5 text-[12px] font-semibold disabled:opacity-45 ${D9_TRANSITION} ${FOCUS_RING} ${
                        stage.cleared
                          ? 'border-[rgba(94,196,182,0.4)] text-[#5ec4b6]'
                          : 'border-[#e8c982]/55 text-[#e8c982]'
                      }`}
                    >
                      {stage.cleared ? '再战' : '挑战'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export interface Wp11PvePanelProps {
  initialMode?: Wp11PveMode;
  onLaunchBattle?: (report: BattleReport) => void;
}

/** WP11 容器：从真实 `/api/v1/wp11/*` 拉取状态与详情，所有写操作走权威服务端。 */
export function Wp11PvePanel({ initialMode, onLaunchBattle }: Wp11PvePanelProps) {
  const applySnapshot = usePlayerStore((s) => s.applySnapshot);
  const pushToast = useUiStore((s) => s.pushToast);

  const [state, setState] = useState<Wp11PveStateResponse | null>(null);
  const [activeMode, setActiveMode] = useState<Wp11PveMode>(initialMode ?? 'dummy');
  const [detail, setDetail] = useState<Wp11ModeDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadDetail = useCallback(async (mode: Wp11PveMode) => {
    try {
      const next = await wp11PveApi.getModeDetail(mode);
      setDetail(next);
      setState((prev) =>
        prev ? { ...prev, modes: prev.modes.map((item) => (item.mode === mode ? next.mode : item)) } : prev,
      );
    } catch {
      setDetail(null);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const next = await wp11PveApi.getState();
      setState(next);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!state) return;
    void loadDetail(activeMode);
  }, [state !== null, activeMode, loadDetail]);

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
        chapterName: '高阶副本',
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
      if (busyKey) return;
      setBusyKey(key);
      try {
        await fn();
      } catch {
        // apiRequest 已统一提示错误
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey],
  );

  if (loading) {
    return (
      <div data-testid="wp11-pve-panel" className="flex h-full flex-1 items-center justify-center text-[13px] text-[#d5dceb]">
        正在调取高阶副本卷宗…
      </div>
    );
  }
  if (loadError || !state) {
    return (
      <div className="flex h-full flex-1 flex-col items-center justify-center gap-3 text-center">
        <p className="text-[13px] text-[#e05a47]">高阶副本加载失败，请重试</p>
        <SealButton variant="secondary" onClick={() => void loadAll()} className="px-4">
          <RefreshCw size={15} aria-hidden="true" />
          重新加载
        </SealButton>
      </div>
    );
  }

  const handleChallenge = (stage: Wp11StageView) => {
    void runAction(`challenge:${stage.id}`, async () => {
      const res = await wp11PveApi.challenge(activeMode, { targetId: stage.id });
      applySnapshot(res.playerState);
      setState((prev) =>
        prev ? { ...prev, modes: prev.modes.map((item) => (item.mode === res.modeState.mode ? res.modeState : item)) } : prev,
      );
      pushToast({
        tone: res.completed ? 'reward' : 'info',
        title: res.completed ? `${stage.name} 通关` : `${stage.name} 未完成`,
        message: res.completed
          ? `伤害 ${formatNumber(res.damageDealt)} · ${rewardSummary(res.rewards)}`
          : `伤害 ${formatNumber(res.damageDealt)} · 回合 ${res.turns}`,
      });
      await loadDetail(activeMode);
      launchBattle(res.battleReport, `高阶副本 · ${stage.name}`, stage.name);
    });
  };

  const handleSweep = () => {
    void runAction('sweep', async () => {
      const res = await wp11PveApi.sweep(activeMode);
      applySnapshot(res.playerState);
      setState((prev) =>
        prev ? { ...prev, modes: prev.modes.map((item) => (item.mode === res.modeState.mode ? res.modeState : item)) } : prev,
      );
      pushToast({
        tone: 'reward',
        title: `${activeMode === 'dummy' ? '快速通关' : '扫荡'}完成（${res.sweptIds.length} 层）`,
        message: rewardSummary(res.rewards),
      });
      await loadDetail(activeMode);
    });
  };

  const handleClaim = (claimKey: string) => {
    void runAction(`claim:${claimKey}`, async () => {
      const res = await wp11PveApi.claim(activeMode, claimKey);
      applySnapshot(res.playerState);
      setState((prev) =>
        prev ? { ...prev, modes: prev.modes.map((item) => (item.mode === res.modeState.mode ? res.modeState : item)) } : prev,
      );
      pushToast({ tone: 'reward', title: '奖励已领取', message: rewardSummary(res.rewards) });
      await loadDetail(activeMode);
    });
  };

  const handleAction = (action: Wp11ModeAction) => {
    void runAction(`action:${action}`, async () => {
      const res = await wp11PveApi.action(activeMode, action);
      applySnapshot(res.playerState);
      setState((prev) =>
        prev ? { ...prev, modes: prev.modes.map((item) => (item.mode === res.modeState.mode ? res.modeState : item)) } : prev,
      );
      pushToast({
        tone: 'success',
        title: action === 'inspire' ? '鼓舞成功' : action === 'refresh' ? '鼓舞已刷新' : '已购买挑战次数',
        message: res.costGold > 0 ? `消耗 ${res.costGold} 元宝` : '本次免费',
      });
      await loadDetail(activeMode);
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <Wp11PveBoard
        state={state}
        activeMode={activeMode}
        detail={detail}
        busyKey={busyKey}
        onSelectMode={(mode) => {
          setActiveMode(mode);
          setDetail(null);
        }}
        onChallenge={handleChallenge}
        onSweep={handleSweep}
        onClaim={handleClaim}
        onAction={handleAction}
      />
    </div>
  );
}
