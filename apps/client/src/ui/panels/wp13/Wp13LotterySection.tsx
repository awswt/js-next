import { useEffect, useState } from 'react';
import { Dices, Gift, History } from 'lucide-react';
import type {
  PlayerStateResponse,
  Wave6cGuildLotteryDrawResponse,
  Wave6cGuildLotteryStateResponse,
} from '@js/shared';
import { formatDateTime, formatNumber, formatRewards } from '../../../lib/format';
import { wave6cGuildApi } from '../../../net/wave6c-guild-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import {
  WP13_CARD,
  WP13_SUBCARD,
  Wp13Error,
  Wp13Loading,
  Wp13RewardText,
  Wp13SectionTitle,
  Wp13Stat,
} from './wp13-ui';

const QUALITY_STAR = '★';

function QualityBadge({ quality }: { quality: number }) {
  return (
    <span
      className="shrink-0 rounded-full border border-gold-300/30 bg-gold-300/10 px-2 py-0.5 text-[11px] text-gold-100"
      aria-label={`品质 ${quality}`}
    >
      {QUALITY_STAR.repeat(Math.max(1, Math.min(5, quality)))}
    </span>
  );
}

export function Wp13LotterySection({
  initialState,
  initialResult,
}: {
  /** 仅测试/快照注入；正常运行时从权威服务端读取 */
  initialState?: Wave6cGuildLotteryStateResponse;
  initialResult?: Wave6cGuildLotteryDrawResponse;
}) {
  const [state, setState] = useState<Wave6cGuildLotteryStateResponse | null>(initialState ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState ? 'ready' : 'loading',
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<Wave6cGuildLotteryDrawResponse | null>(
    initialResult ?? null,
  );

  const load = async () => {
    setStatus((previous) => (previous === 'ready' ? previous : 'loading'));
    try {
      const next = await wave6cGuildApi.getLotteryState();
      setState(next);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  };

  useEffect(() => {
    if (!initialState) void load();
    // Props are only used by tests/story snapshots.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyPlayerState = (response: { playerState?: PlayerStateResponse | null }) => {
    if (response.playerState) usePlayerStore.getState().applySnapshot(response.playerState);
  };

  const draw = (times: number, key: string) =>
    (async () => {
      if (busy) return;
      setBusy(key);
      try {
        const response = await wave6cGuildApi.drawLottery(times);
        setLastResult(response);
        applyPlayerState(response);
        useUiStore.getState().pushToast({
          tone: 'reward',
          title: `帮派抽奖 ${response.results.length} 连完成`,
          message: `消耗同盟贡献 ${formatNumber(response.contributionSpent)} · 今日剩余 ${response.dailyRemaining} 次`,
        });
        try {
          const next = await wave6cGuildApi.getLotteryState();
          setState(next);
        } catch {
          // 抽奖已成功，刷新失败时保留已有展示
        }
      } catch {
        // HTTP 层统一提示错误
      } finally {
        setBusy(null);
      }
    })();

  if (status === 'loading') return <Wp13Loading label="正在读取帮派抽奖…" />;
  if (status === 'error' || !state) {
    return <Wp13Error message="帮派抽奖数据加载失败" onRetry={() => void load()} />;
  }

  const totalRatio = state.pool.reduce((sum, row) => sum + row.ratio, 0) || 1;
  const singleCount = state.singleDrawCount;
  const multiCount = state.multiDrawCount;
  const singleBlockedByTimes = state.dailyRemaining < singleCount;
  const singleBlockedByContribution = state.contribution < state.singleCost;
  const multiBlockedByTimes = state.dailyRemaining < multiCount;
  const multiBlockedByContribution = state.contribution < state.multiCost;

  return (
    <div
      className="h-full min-h-0 space-y-3 overflow-y-auto pr-1"
      data-testid="wp13-lottery-section"
    >
      <div className={WP13_CARD}>
        <Wp13SectionTitle
          title={`${state.guildName} · 帮派抽奖`}
          detail={`同盟等级 Lv.${state.guildLevel} 对应奖池 · 每日 0 点重置次数（${state.weekKey} 本周已抽 ${state.weekDraws} 次）`}
          action={<Gift size={16} className="text-gold-200" aria-hidden="true" />}
        />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Wp13Stat
            label="今日次数"
            value={`${state.dailyUsed}/${state.dailyLimit}`}
            hint={`剩余 ${state.dailyRemaining} 次`}
          />
          <Wp13Stat
            label="同盟贡献"
            value={formatNumber(state.contribution)}
            hint={`单抽消耗 ${formatNumber(state.costPerDraw)}`}
          />
          <Wp13Stat
            label="单抽"
            value={`${singleCount} 抽`}
            hint={`消耗 ${formatNumber(state.singleCost)} 贡献`}
          />
          <Wp13Stat
            label="连抽"
            value={`${multiCount} 抽`}
            hint={`消耗 ${formatNumber(state.multiCost)} 贡献`}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <SealButton
            variant="primary"
            data-testid="wp13-lottery-draw-single"
            loading={busy === 'single'}
            disabled={
              Boolean(busy) || singleBlockedByTimes || singleBlockedByContribution
            }
            onClick={() => void draw(singleCount, 'single')}
          >
            <Dices size={15} aria-hidden="true" />
            单抽 · 消耗 {formatNumber(state.singleCost)} 贡献
          </SealButton>
          <SealButton
            variant="secondary"
            data-testid="wp13-lottery-draw-multi"
            loading={busy === 'multi'}
            disabled={Boolean(busy) || multiBlockedByTimes || multiBlockedByContribution}
            onClick={() => void draw(multiCount, 'multi')}
          >
            <Dices size={15} aria-hidden="true" />
            {multiCount} 连抽 · 消耗 {formatNumber(state.multiCost)} 贡献
          </SealButton>
        </div>
        {singleBlockedByTimes || multiBlockedByTimes ? (
          <p className="mt-2 text-[12px] text-cinnabar-400" data-testid="wp13-lottery-times-exhausted">
            今日剩余次数不足（剩余 {state.dailyRemaining} 次，连抽需 {multiCount} 次）
          </p>
        ) : null}
        {!singleBlockedByTimes &&
        (singleBlockedByContribution || multiBlockedByContribution) ? (
          <p className="mt-2 text-[12px] text-cinnabar-400" data-testid="wp13-lottery-contribution-low">
            同盟贡献不足（当前 {formatNumber(state.contribution)}，单抽需{" "}
            {formatNumber(state.singleCost)}）
          </p>
        ) : null}
      </div>

      <div className={`${WP13_CARD} space-y-2`}>
        <Wp13SectionTitle title="本次抽奖结果" detail="奖励由服务端按奖池权重确定性抽取后直接发放" />
        {lastResult ? (
          <div className="space-y-2" data-testid="wp13-lottery-result">
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {lastResult.results.map((result, index) => (
                <li
                  key={`${result.rowId}-${index}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold-300/20 bg-gold-300/[0.06] px-3 py-2 text-[12px]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <QualityBadge quality={result.quality} />
                    <span className="text-mist-100">#{result.rowId}</span>
                  </span>
                  <span className="text-gold-100">{formatRewards([result.reward])}</span>
                </li>
              ))}
            </ul>
            <div className={WP13_SUBCARD}>
              <div className="text-[11px] text-mist-400">本次共获得</div>
              <Wp13RewardText rewards={lastResult.rewards} />
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-mist-400 tabular-nums">
                <span>消耗贡献 {formatNumber(lastResult.contributionSpent)}</span>
                <span>剩余贡献 {formatNumber(lastResult.contributionAfter)}</span>
                <span>今日剩余 {lastResult.dailyRemaining} 次</span>
                <span>帮派公告 {lastResult.noticesWritten} 条</span>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-[12px] text-mist-400" data-testid="wp13-lottery-result-empty">
            还没有本次抽奖结果，点击上方按钮试试手气。
          </p>
        )}
      </div>

      <div className={`${WP13_CARD} space-y-2`} data-testid="wp13-lottery-pool">
        <Wp13SectionTitle
          title="当前奖池"
          detail={`Lv.${state.guildLevel} 奖池共 ${state.pool.length} 项，按权重随机`}
        />
        {state.pool.length === 0 ? (
          <p className="text-[12px] text-mist-400">当前同盟等级暂无可用奖池。</p>
        ) : (
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {state.pool.map((row) => {
              const percent = (row.ratio / totalRatio) * 100;
              return (
                <li
                  key={row.rowId}
                  className="rounded-xl border border-white/8 bg-white/[0.025] px-3 py-2 text-[12px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <QualityBadge quality={row.quality} />
                      <span className="min-w-0 truncate text-mist-100">
                        {formatRewards([row.reward])}
                      </span>
                    </span>
                    <span className="shrink-0 text-gold-100 tabular-nums">
                      {percent.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-mist-400">
                    <span>权重 {row.ratio}</span>
                    {row.param1 > 0 ? <span>参数 {row.param1}</span> : null}
                    {row.message ? <span className="text-gold-200">会发帮派公告</span> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className={`${WP13_CARD} space-y-2`} data-testid="wp13-lottery-history">
        <Wp13SectionTitle
          title="最近抽奖记录"
          detail="帮派内最近通过的抽奖公告"
          action={<History size={15} className="text-gold-200" aria-hidden="true" />}
        />
        {state.recent.length === 0 ? (
          <p className="text-[12px] text-mist-400">还没有帮派抽奖记录。</p>
        ) : (
          <ul className="space-y-1.5">
            {state.recent.map((item) => (
              <li
                key={item.id}
                className="rounded-xl border border-white/8 bg-white/[0.025] px-3 py-2 text-[12px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-mist-100">{item.playerName}</span>
                  <span className="shrink-0 text-[11px] text-mist-400 tabular-nums">
                    {formatDateTime(item.createdAt)}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {item.results.map((result, index) => (
                    <span
                      key={`${result.rowId}-${index}`}
                      className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-gold-100"
                    >
                      #{result.rowId} {formatRewards([result.reward])}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
