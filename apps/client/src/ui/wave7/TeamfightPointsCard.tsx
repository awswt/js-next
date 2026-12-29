/**
 * 阶段 7 Wave 7D · 57 团队争霸个人积分与赛季奖励卡片。
 * ref: PHASE-7-TASK-LIST.md T7-D2 §9（行 3614-3633）与前端测试 #14（行 3673）
 */
import { useCallback, useEffect, useState } from 'react';
import type { Wave7TeamfightPointsStateResponse } from '@js/shared';
import { formatNumber } from '../../lib/format';
import { wave7TeamfightShopApi } from '../../net/wave7-teamfight-shop-api';
import { useUiStore } from '../../stores/ui-store';
import { makeRequestId } from '../panels/wp15/Wp15Shared';
import { FOCUS_RING } from '../lib/styles';

function readErrorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : '操作失败，请稍后重试';
}

export interface TeamfightPointsCardViewProps {
  readonly state: Wave7TeamfightPointsStateResponse | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly busy: boolean;
  readonly lastClaimText: string | null;
  readonly onClaim: (seasonKey: string) => void;
  readonly onRetry: () => void;
}

export function TeamfightPointsCardView({
  state,
  loading,
  error,
  busy,
  lastClaimText,
  onClaim,
  onRetry,
}: TeamfightPointsCardViewProps) {
  if (loading && !state) {
    return (
      <div data-testid="teamfight-points-card" className="mt-2 rounded-xl border border-white/10 bg-white/5 p-3 text-[12px] text-mist-300">
        正在读取个人积分…
      </div>
    );
  }
  if (error && !state) {
    return (
      <div data-testid="teamfight-points-card" className="mt-2 rounded-xl border border-red-400/30 bg-red-500/10 p-3 text-[12px] text-red-200">
        <div>积分数据加载失败：{error}</div>
        <button
          type="button"
          data-testid="teamfight-points-retry"
          onClick={onRetry}
          className={`mt-2 inline-flex min-h-[44px] items-center rounded-lg border border-white/15 px-3 text-mist-100 ${FOCUS_RING}`}
        >
          重试
        </button>
      </div>
    );
  }
  if (!state) return null;

  return (
    <div data-testid="teamfight-points-card" className="mt-2 rounded-xl border border-white/10 bg-white/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12px] font-semibold text-gold-100">团队争霸个人积分</div>
        <div className="text-[11px] text-mist-400">赛季 {state.seasonKey}</div>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg border border-white/10 bg-ink-950/40 px-2 py-1.5">
          <div className="text-[11px] text-mist-400">本赛季个人积分</div>
          <div className="text-[15px] font-bold text-gold-200" data-testid="teamfight-my-points">
            {formatNumber(state.myPoints)}
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-ink-950/40 px-2 py-1.5">
          <div className="text-[11px] text-mist-400">当前排名</div>
          <div className="text-[15px] font-bold text-mist-100" data-testid="teamfight-my-rank">
            {state.myRank > 0 ? `第 ${state.myRank} 名` : '暂未上榜'}
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-ink-950/40 px-2 py-1.5">
          <div className="text-[11px] text-mist-400">当前连杀</div>
          <div className="text-[15px] font-bold text-mist-100" data-testid="teamfight-kill-streak">
            {state.killStreak}
          </div>
        </div>
      </div>

      {state.claimableSeasons.length > 0 ? (
        <div className="mt-2 space-y-1.5" data-testid="teamfight-claimable">
          {state.claimableSeasons.map((s) => (
            <div
              key={s.seasonKey}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gold-300/30 bg-gold-500/10 px-2.5 py-2"
            >
              <div className="min-w-0 text-[12px] text-gold-100">
                <div>上赛季 {s.seasonKey} · 第 {s.rank} 名</div>
                <div className="text-[11px] text-mist-300">
                  {s.rewards.map((r) => `${r.label} ×${formatNumber(r.amount)}`).join('、')}
                </div>
              </div>
              <button
                type="button"
                data-testid={`teamfight-claim-${s.seasonKey}`}
                disabled={busy}
                onClick={() => onClaim(s.seasonKey)}
                className={`inline-flex min-h-[44px] items-center rounded-lg border border-gold-300/40 bg-gold-500/20 px-3 text-[12px] font-semibold text-gold-100 disabled:opacity-50 ${FOCUS_RING}`}
              >
                领取奖励
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {lastClaimText ? (
        <div
          data-testid="teamfight-claim-result"
          className="mt-2 rounded-lg border border-emerald-300/30 bg-emerald-500/10 px-2.5 py-2 text-[12px] text-emerald-100"
        >
          {lastClaimText}
        </div>
      ) : null}

      <div className="mt-2">
        <div className="mb-1 text-[11px] font-semibold text-mist-300">个人积分榜</div>
        {state.topRankings.length === 0 ? (
          <div className="text-[12px] text-mist-400">本赛季暂无上榜主公，参与团队争霸即可获得积分。</div>
        ) : (
          <ul className="space-y-1" data-testid="teamfight-ranking-list">
            {state.topRankings.map((row) => (
              <li
                key={`${row.rank}-${row.memberId}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-ink-950/30 px-2 py-1 text-[12px]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="w-10 shrink-0 text-mist-400">第 {row.rank} 名</span>
                  <span className="truncate text-mist-100">{row.name}</span>
                </span>
                <span className="shrink-0 font-semibold text-gold-200">{formatNumber(row.points)} 分</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function formatTeamfightClaimText(
  res: {
    readonly seasonKey: string;
    readonly rank: number;
    readonly displayRewards: readonly { readonly label: string; readonly amount: number }[];
    readonly rewards: readonly { readonly label: string; readonly amount: number }[];
  },
): string {
  const list = res.displayRewards.length > 0 ? res.displayRewards : res.rewards;
  const rewardText = list.map((r) => `${r.label} ×${formatNumber(r.amount)}`).join('、');
  return `${res.seasonKey} 第 ${res.rank} 名奖励：${rewardText}`;
}

export function TeamfightPointsCard() {
  const [state, setState] = useState<Wave7TeamfightPointsStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastClaimText, setLastClaimText] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setState(await wave7TeamfightShopApi.pointsState());
    } catch (err) {
      setError(readErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const claim = (seasonKey: string) => {
    if (busy) return;
    setBusy(true);
    void wave7TeamfightShopApi
      .claimSeason(makeRequestId('tf-claim'), seasonKey)
      .then(async (res) => {
        const text = formatTeamfightClaimText(res);
        setLastClaimText(text);
        useUiStore.getState().pushToast({
          tone: 'reward',
          title: '赛季奖励领取成功',
          message: res.message || text,
        });
        await load();
      })
      .catch((err: unknown) => {
        useUiStore.getState().pushToast({ tone: 'error', title: '领取失败', message: readErrorMessage(err) });
      })
      .finally(() => setBusy(false));
  };

  return (
    <TeamfightPointsCardView
      state={state}
      loading={loading}
      error={error}
      busy={busy}
      lastClaimText={lastClaimText}
      onClaim={claim}
      onRetry={() => void load()}
    />
  );
}
