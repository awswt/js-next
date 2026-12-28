import { useCallback, useEffect, useState } from 'react';
import { Check, Clock, Gift, Lock, RefreshCw, Shield, Sparkles, Swords } from 'lucide-react';
import type {
  BattleReport,
  HeavenLayerView,
  HeavenView,
  Reward,
  Wave6bHeavenResetMode,
  Wave6bHeavenStateResponse,
} from '@js/shared';
import { heavenApi } from '../../../net/heaven-api';
import { formatRewards } from '../../../lib/format';
import { buildSpectateTemplateMap } from '../../../scenes/battle/spectate';
import { usePlayerStore } from '../../../stores/player-store';
import { useSpectateStore } from '../../../stores/spectate-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import { D9_TRANSITION } from './pve-towers-parts';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 将时间戳格式化为 UTC HH:mm（服务端每日刷新以 UTC 00:00 为准，前端不依赖本地时区）。 */
function formatUtcClock(ts: number): string {
  const date = new Date(ts);
  return `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())} UTC`;
}

function rewardSummary(rewards: readonly Reward[]): string {
  return rewards.length > 0 ? formatRewards(rewards) : '无奖励';
}

function stars(count: number): string {
  return '★'.repeat(Math.max(1, Math.min(5, count)));
}

function layerNodeState(layer: HeavenLayerView): 'cleared' | 'current' | 'locked' {
  if (layer.cleared) return 'cleared';
  if (layer.canChallenge) return 'current';
  return 'locked';
}

const NODE_STATE_CLASS: Record<'cleared' | 'current' | 'locked', string> = {
  cleared: 'border-[#5ec4b6]/55 bg-[#5ec4b6]/12 text-[#a8e6dc]',
  current: 'border-[#e8c982]/80 bg-[#e8c982]/16 text-[#fcf0cf] shadow-[0_0_18px_rgba(232,201,130,0.18)]',
  locked: 'border-[rgba(236,217,173,0.16)] bg-ink-950/32 text-[#d5dceb]/45',
};

export interface HeavenExpeditionBoardProps {
  state: Wave6bHeavenStateResponse;
  activeHeavenId: number;
  busyKey: string | null;
  onSelectHeaven: (heavenId: number) => void;
  onStart: (heavenId: number) => void;
  onBattle: (heavenId: number, layer: number) => void;
  onReset: (heavenId: number, mode: Wave6bHeavenResetMode) => void;
}

/** 纯展示看板（SSR 可测）：进度、解锁与可挑战层全部来自服务端状态投影。 */
export function HeavenExpeditionBoard({
  state,
  activeHeavenId,
  busyKey,
  onSelectHeaven,
  onStart,
  onBattle,
  onReset,
}: HeavenExpeditionBoardProps) {
  const heaven = state.heavens.find((item) => item.id === activeHeavenId) ?? state.heavens[0] ?? null;
  if (!heaven) {
    return (
      <div
        data-testid="heaven-expedition-panel"
        className="flex h-full flex-1 items-center justify-center text-[13px] text-[#d5dceb]"
      >
        暂无可征战的天界
      </div>
    );
  }
  const busy = busyKey !== null;
  const resetHourLabel = `${pad2(state.resetHourUtc)}:00 UTC`;
  const currentLayer: HeavenLayerView | null =
    heaven.layers.find((layer) => layer.canChallenge) ??
    heaven.layers.find((layer) => layer.level === heaven.currentLayer) ??
    null;

  return (
    <div
      data-testid="heaven-expedition-panel"
      className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden text-[#f8f5ec]"
    >
      <nav
        aria-label="天界分区"
        className="flex shrink-0 flex-wrap items-center gap-1 border-b border-[rgba(236,217,173,0.2)] bg-[rgba(18,28,44,0.45)] px-2 py-1"
      >
        {state.heavens.map((item) => {
          const active = item.id === heaven.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`heaven-tab-${item.id}`}
              data-active={active ? 'true' : 'false'}
              aria-selected={active}
              onClick={() => onSelectHeaven(item.id)}
              className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-[12px] font-semibold sm:text-[13px] ${D9_TRANSITION} ${FOCUS_RING} ${
                active ? 'bg-[#e8c982]/16 text-[#e8c982]' : 'text-[#d5dceb]/75 hover:bg-white/[0.06] hover:text-[#f8f5ec]'
              }`}
            >
              {!item.unlocked ? (
                <Lock size={12} aria-hidden="true" />
              ) : item.finished ? (
                <Check size={12} aria-hidden="true" />
              ) : (
                <Sparkles size={12} aria-hidden="true" />
              )}
              <span>{item.name}</span>
              <span className="tabular text-[11px] text-[#d5dceb]/65">
                {item.started ? `${item.clearedLayers.length}/${item.layerCount}` : `Lv.${item.unlockLevel}`}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <div
          data-testid={`heaven-summary-${heaven.id}`}
          className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-[rgba(236,217,173,0.2)] bg-ink-950/32 px-3 py-2 text-[12px]"
        >
          <span className="font-display text-[15px] font-bold text-[#fcf0cf]">{heaven.name}</span>
          <span className="text-[#d5dceb]/80">
            进度{' '}
            <span className="tabular text-[#e8c982]">
              {heaven.clearedLayers.length}/{heaven.layerCount}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 text-[#d5dceb]/80">
            <Clock size={12} aria-hidden="true" />
            每日 <span className="tabular text-[#5ec4b6]">{resetHourLabel}</span> 重置
            {heaven.started && heaven.nextRefreshAt > 0 ? (
              <span className="text-[#d5dceb]/55">· 下次 {formatUtcClock(heaven.nextRefreshAt)}</span>
            ) : null}
          </span>
          {!heaven.unlocked ? (
            <span className="text-[#e05a47]">需要主公 Lv.{heaven.unlockLevel} 解锁</span>
          ) : heaven.finished ? (
            <span className="text-[#5ec4b6]">已通关全部 {heaven.layerCount} 层</span>
          ) : null}

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {heaven.unlocked && !heaven.started ? (
              <button
                type="button"
                data-testid={`heaven-start-${heaven.id}`}
                disabled={busy}
                onClick={() => onStart(heaven.id)}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#e8c982]/55 bg-[#e8c982]/16 px-3 text-[12px] font-semibold text-[#fcf0cf] disabled:opacity-45 ${D9_TRANSITION} ${FOCUS_RING}`}
              >
                <Sparkles size={13} aria-hidden="true" />
                {busyKey === `start:${heaven.id}` ? '正在开启…' : '开启天界征战'}
              </button>
            ) : null}
            {heaven.started ? (
              <>
                <button
                  type="button"
                  data-testid={`heaven-reset-daily-${heaven.id}`}
                  disabled={busy}
                  onClick={() => onReset(heaven.id, 'daily')}
                  title={`每日 ${resetHourLabel} 自动刷新，也可手动检查刷新`}
                  className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[rgba(236,217,173,0.32)] px-2.5 text-[12px] text-[#e8c982] disabled:opacity-45 ${D9_TRANSITION} ${FOCUS_RING}`}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  {busyKey === `reset:${heaven.id}:daily` ? '检查中…' : '每日刷新'}
                </button>
                <button
                  type="button"
                  data-testid={`heaven-reset-gold-${heaven.id}`}
                  disabled={busy || !heaven.resettable}
                  onClick={() => onReset(heaven.id, 'gold')}
                  title={heaven.resettable ? '消耗元宝立即重置到第 1 层' : '当前没有可重置的进度'}
                  className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[rgba(236,217,173,0.32)] px-2.5 text-[12px] text-[#e8c982] disabled:opacity-45 ${D9_TRANSITION} ${FOCUS_RING}`}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  {busyKey === `reset:${heaven.id}:gold`
                    ? '重置中…'
                    : `元宝重置 · ${heaven.goldResetCost} 元宝`}
                </button>
              </>
            ) : null}
          </div>
        </div>

        {!heaven.unlocked ? (
          <div
            data-testid={`heaven-locked-${heaven.id}`}
            className="mt-3 flex items-center gap-2 rounded-xl border border-[#e05a47]/35 bg-[#e05a47]/10 px-3 py-2.5 text-[12px] text-[#f0b6aa]"
          >
            <Lock size={14} aria-hidden="true" />
            <span>
              {heaven.name} 需要主公达到 Lv.{heaven.unlockLevel} 解锁（共 {heaven.layerCount} 层）
            </span>
          </div>
        ) : null}

        {heaven.unlocked && !heaven.started ? (
          <div className="mt-3 rounded-xl border border-[rgba(236,217,173,0.2)] bg-[rgba(18,28,44,0.35)] px-3 py-2.5 text-[12px] text-[#d5dceb]/80">
            开启后从第 1 层起逐层挑战，每日 {resetHourLabel} 进度回卷到第 1 层。
          </div>
        ) : null}

        <section
          aria-label="层进度节点"
          className="mt-3 rounded-xl border border-[rgba(236,217,173,0.2)] bg-ink-950/32 p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[12px] font-semibold tracking-wide text-[#e8c982]">层进度节点</h3>
            <span className="text-[11px] text-[#d5dceb]/60">
              点击当前层节点即可开战 · 首通发放掉落
            </span>
          </div>
          <ol className="mt-2.5 flex items-stretch gap-2 overflow-x-auto pb-1">
            {heaven.layers.map((layer, index) => {
              const nodeState = layerNodeState(layer);
              const challengeable = heaven.unlocked && layer.canChallenge && !busy;
              return (
                <li key={layer.level} className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    data-testid={`heaven-layer-${heaven.id}-${layer.level}`}
                    data-state={nodeState}
                    aria-current={layer.canChallenge ? 'step' : undefined}
                    disabled={!challengeable}
                    onClick={() => onBattle(heaven.id, layer.level)}
                    className={`flex min-h-[52px] min-w-[72px] flex-col items-center justify-center gap-0.5 rounded-lg border px-2 py-1.5 text-center disabled:cursor-not-allowed ${D9_TRANSITION} ${FOCUS_RING} ${NODE_STATE_CLASS[nodeState]}`}
                  >
                    <span className="inline-flex items-center gap-1 text-[12px] font-semibold">
                      {nodeState === 'cleared' ? (
                        <Check size={12} aria-hidden="true" />
                      ) : nodeState === 'locked' ? (
                        <Lock size={11} aria-hidden="true" />
                      ) : null}
                      第{layer.level}层
                    </span>
                    <span className="tabular text-[10px] opacity-75">Lv.{layer.recommendedLevel}</span>
                  </button>
                  {index < heaven.layers.length - 1 ? (
                    <span className="h-px w-3 shrink-0 bg-[rgba(236,217,173,0.25)]" aria-hidden="true" />
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>

        {heaven.started && currentLayer && !heaven.finished ? (
          <article
            data-testid={`heaven-current-${heaven.id}`}
            className="mt-3 rounded-xl border border-[rgba(236,217,173,0.3)] bg-[rgba(18,28,44,0.45)] p-3"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1.5 font-display text-[14px] font-bold text-[#fcf0cf]">
                <Swords size={15} aria-hidden="true" className="text-[#e8c982]" />
                当前挑战 · 第 {currentLayer.level} 层
              </span>
              <span className="text-[12px] text-[#d5dceb]/80">{currentLayer.name}</span>
              <span className="text-[11px] text-[#d5dceb]/55">
                推荐 Lv.<span className="tabular">{currentLayer.recommendedLevel}</span> · 关卡 #
                <span className="tabular">{currentLayer.campaignId}</span>
              </span>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] text-[#d5dceb]/70">
                <Shield size={12} aria-hidden="true" />
                守军 {currentLayer.enemies.length} 位
              </span>
              {currentLayer.enemies.map((enemy) => (
                <span
                  key={`${enemy.slot}-${enemy.heroId}`}
                  className="inline-flex items-center gap-1 rounded-md border border-[rgba(236,217,173,0.18)] bg-ink-950/40 px-1.5 py-0.5 text-[11px] text-[#d5dceb]/85"
                >
                  <span className="tabular">Lv.{enemy.level}</span>
                  <span className="tabular text-[#e8c982]">{stars(enemy.star)}</span>
                  {enemy.slot === 4 ? <span className="text-[10px] text-[#e05a47]">队长</span> : null}
                </span>
              ))}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
              <span className="inline-flex items-center gap-1 text-[#d5dceb]/75">
                <Gift size={13} aria-hidden="true" className="text-[#e8c982]" />
                首通掉落
              </span>
              <span className="text-[#5ec4b6]">{rewardSummary(currentLayer.rewards)}</span>
              {heaven.clearedLayers.includes(currentLayer.level) ? (
                <span className="text-[11px] text-[#d5dceb]/55">已首通（本次不再发奖）</span>
              ) : null}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid={`heaven-battle-${heaven.id}`}
                disabled={busy || !currentLayer.canChallenge}
                onClick={() => onBattle(heaven.id, currentLayer.level)}
                className={`gold-cta inline-flex min-h-[40px] min-w-[132px] items-center justify-center gap-1.5 rounded-lg px-4 text-[13px] font-bold tracking-wider text-[#2e1e06] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 ${D9_TRANSITION} ${FOCUS_RING}`}
              >
                <Swords size={15} aria-hidden="true" />
                {busyKey === `battle:${heaven.id}:${currentLayer.level}` ? '战斗中…' : '一键开战'}
              </button>
              <span className="text-[11px] text-[#d5dceb]/55">
                每层结算 · 生成 3D 战斗回放
              </span>
            </div>
          </article>
        ) : null}

        {heaven.finished ? (
          <div
            data-testid={`heaven-finished-${heaven.id}`}
            className="mt-3 rounded-xl border border-[#5ec4b6]/40 bg-[#5ec4b6]/10 px-3 py-2.5 text-[12px] text-[#a8e6dc]"
          >
            {heaven.name} 今日 {heaven.layerCount} 层已全部通关。可等待每日 {resetHourLabel} 刷新，或消耗{' '}
            {heaven.goldResetCost} 元宝立即重置后再战。
          </div>
        ) : null}

        <p className="mt-3 text-[11px] leading-relaxed text-[#d5dceb]/50">
          掉落说明：首通发放该层掉落，重复挑战同层不再发奖；进度与掉落均由服务端事务结算。
        </p>
      </div>
    </div>
  );
}

export interface HeavenExpeditionPanelProps {
  initialHeavenId?: number;
  onLaunchBattle?: (report: BattleReport) => void;
}

/** T6B-8 容器：从真实 `/api/v1/heaven/*` 拉取状态，所有写操作走权威服务端并刷新玩家快照。 */
export function HeavenExpeditionPanel({ initialHeavenId, onLaunchBattle }: HeavenExpeditionPanelProps) {
  const applySnapshot = usePlayerStore((s) => s.applySnapshot);
  const pushToast = useUiStore((s) => s.pushToast);

  const [state, setState] = useState<Wave6bHeavenStateResponse | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(initialHeavenId ?? null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      setState(await heavenApi.getState());
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const launchBattle = useCallback(
    (report: BattleReport, heavenName: string, layer: number) => {
      if (onLaunchBattle) {
        onLaunchBattle(report);
        return;
      }
      const heroes = usePlayerStore.getState().snapshot?.heroes ?? [];
      useSpectateStore.getState().open({
        source: 'arena',
        title: `天界征战 · ${heavenName}`,
        chapterName: '天界征战',
        stageName: `第 ${layer} 层`,
        difficulty: 'ELITE',
        won: report.summary.winnerSide === 'PLAYER',
        rewards: [],
        opponentName: `${heavenName} 第 ${layer} 层`,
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
      <div
        data-testid="heaven-expedition-panel"
        className="flex h-full flex-1 items-center justify-center text-[13px] text-[#d5dceb]"
      >
        正在调取天界征战卷宗…
      </div>
    );
  }
  if (loadError || !state) {
    return (
      <div className="flex h-full flex-1 flex-col items-center justify-center gap-3 text-center">
        <p className="text-[13px] text-[#e05a47]">天界征战加载失败，请重试</p>
        <SealButton variant="secondary" onClick={() => void loadAll()} className="px-4">
          <RefreshCw size={15} aria-hidden="true" />
          重新加载
        </SealButton>
      </div>
    );
  }

  const fallbackId =
    state.heavens.find((item) => item.unlocked)?.id ?? state.heavens[0]?.id ?? 1;
  const activeHeavenId = selectedId ?? fallbackId;

  const handleStart = (heavenId: number) => {
    void runAction(`start:${heavenId}`, async () => {
      const res = await heavenApi.start(heavenId);
      applySnapshot(res.playerState);
      setState(res.state);
      const target = res.state.heavens.find((item) => item.id === heavenId);
      pushToast({
        tone: 'success',
        title: res.started ? `${target?.name ?? '天界征战'}已开启` : '该天界已开启',
        message: res.started
          ? `从第 1 层开始，共 ${target?.layerCount ?? 0} 层`
          : '直接挑战当前层即可',
      });
    });
  };

  const handleBattle = (heavenId: number, layer: number) => {
    void runAction(`battle:${heavenId}:${layer}`, async () => {
      const res = await heavenApi.battle(heavenId, { layer });
      applySnapshot(res.playerState);
      setState(res.state);
      const target = res.state.heavens.find((item) => item.id === heavenId);
      pushToast({
        tone: res.won ? 'reward' : 'info',
        title: res.won ? `第 ${res.layer} 层通关` : `第 ${res.layer} 层挑战失败`,
        message: res.won
          ? res.firstClear
            ? `首通掉落：${rewardSummary(res.rewards)}`
            : '已通关 · 本次无重复掉落'
          : '调整阵容后再战',
      });
      launchBattle(res.battleReport, target?.name ?? '无限幻境', res.layer);
    });
  };

  const handleReset = (heavenId: number, mode: Wave6bHeavenResetMode) => {
    void runAction(`reset:${heavenId}:${mode}`, async () => {
      const res = await heavenApi.reset(heavenId, mode);
      applySnapshot(res.playerState);
      setState(res.state);
      pushToast({
        tone: res.reset ? 'success' : 'info',
        title: res.reset
          ? mode === 'gold'
            ? '元宝重置完成'
            : '每日重置完成'
          : '当前无需重置',
        message: res.reset
          ? res.goldSpent > 0
            ? `进度已回到第 1 层 · 消耗 ${res.goldSpent} 元宝`
            : '进度已回到第 1 层'
          : mode === 'gold'
            ? '当前没有可重置的进度'
            : `每日 ${pad2(state.resetHourUtc)}:00 UTC 刷新，尚未到点`,
      });
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <HeavenExpeditionBoard
        state={state}
        activeHeavenId={activeHeavenId}
        busyKey={busyKey}
        onSelectHeaven={setSelectedId}
        onStart={handleStart}
        onBattle={handleBattle}
        onReset={handleReset}
      />
    </div>
  );
}
