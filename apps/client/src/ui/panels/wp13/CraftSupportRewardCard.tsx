/**
 * 阶段 7 Wave 7D · T7-D3 争霸助威获胜奖励卡（CC-03 奖励文案纠偏）。
 * ref: PHASE-7-TASK-LIST.md T7-D3 §13.3（行 5490-5498）
 */
import { useCallback, useEffect, useState } from 'react';
import {
  BattleReportSchema,
  type CraftSupportRewardItem,
  type CraftSupportRewardListResponse,
} from '@js/shared';
import { craftBetApi } from '../../../net/wave7-craft-bet-api';
import { usePlayerStore } from '../../../stores/player-store';
import { errorMessage, makeRequestId, openReportReplay } from '../wp15/Wp15Shared';

export interface CraftSupportRewardCardViewProps {
  readonly data: CraftSupportRewardListResponse | null;
  readonly loading: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly banner: string | null;
  readonly onRefresh: () => void;
  readonly onClaimAll: () => void;
  readonly onClaim: (item: CraftSupportRewardItem) => void;
  readonly onReplay: (item: CraftSupportRewardItem) => void;
}

export function CraftSupportRewardCardView(props: CraftSupportRewardCardViewProps) {
  const { data, loading, busy, error, banner, onRefresh, onClaimAll, onClaim, onReplay } = props;
  const items = data?.items ?? [];
  const claimableCount = data?.claimableCount ?? 0;

  return (
    <section
      data-testid="craft-support-reward-card"
      className="rounded-xl border border-gold-400/25 bg-ink-800/70 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-[13px] font-semibold text-gold-100">助威获胜奖励</h4>
          <p className="text-[12px] text-mist-400">
            {data?.summaryText ?? (loading ? '正在读取助威奖励…' : '暂无助威记录')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="craft-support-refresh-btn"
            className="min-h-[44px] rounded-lg border border-gold-400/30 px-3 text-[12px] text-gold-100"
            disabled={loading || busy}
            onClick={onRefresh}
          >
            刷新
          </button>
          <button
            type="button"
            data-testid="craft-support-claim-all-btn"
            className="min-h-[44px] rounded-lg bg-gold-500 px-3 text-[12px] font-semibold text-ink-900 disabled:opacity-40"
            disabled={busy || claimableCount === 0}
            onClick={onClaimAll}
          >
            一键领取获胜奖励（{claimableCount}）
          </button>
        </div>
      </div>
      {banner ? (
        <div data-testid="craft-support-banner" className="mt-2 rounded-lg bg-emerald-900/40 px-3 py-2 text-[12px] text-emerald-200">
          {banner}
        </div>
      ) : null}
      {error ? <div className="mt-2 text-[12px] text-rose-300">{error}</div> : null}
      <ul className="mt-2 space-y-2">
        {items.slice(0, 10).map((item) => (
          <li
            key={item.supportId}
            data-testid={`craft-support-item-${item.supportId}`}
            className="rounded-lg border border-white/5 bg-ink-900/60 px-3 py-2 text-[12px]"
          >
            <div className="text-mist-100">
              第 {item.turn + 1} 回合 · 支持 {item.targetName}
            </div>
            <div className="text-mist-400">{item.rewardPreviewText}</div>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
              <span className="text-gold-200">{item.statusLabel}</span>
              <span className="flex gap-2">
                {item.canClaim ? (
                  <button
                    type="button"
                    data-testid={`craft-support-claim-btn-${item.supportId}`}
                    className="min-h-[44px] rounded-lg bg-gold-500 px-3 text-[12px] font-semibold text-ink-900 disabled:opacity-40"
                    disabled={busy}
                    onClick={() => onClaim(item)}
                  >
                    领取
                  </button>
                ) : null}
                {item.roundSettled ? (
                  <button
                    type="button"
                    data-testid={`craft-support-replay-btn-${item.supportId}`}
                    className="min-h-[44px] rounded-lg border border-gold-400/30 px-3 text-[12px] text-gold-100"
                    onClick={() => onReplay(item)}
                  >
                    回放本轮验证赛
                  </button>
                ) : null}
              </span>
            </div>
          </li>
        ))}
        {!loading && items.length === 0 ? (
          <li className="text-[12px] text-mist-400">暂无助威记录，快去为支持的选手助威吧。</li>
        ) : null}
      </ul>
    </section>
  );
}

export function CraftSupportRewardCard() {
  const [data, setData] = useState<CraftSupportRewardListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await craftBetApi.supportRewards();
      setData(res);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const claim = async (item?: CraftSupportRewardItem) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await craftBetApi.claimSupportRewards(
        item
          ? { requestId: makeRequestId('cs'), supportIds: [item.supportId] }
          : { requestId: makeRequestId('cs'), claimAll: true },
      );
      const labels = res.rewardLabels.length > 0 ? `：${res.rewardLabels.join('、')}` : '';
      setBanner(`${res.message}${labels}`);
      void usePlayerStore.getState().fetchState({ silent: true });
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const replay = async (item: CraftSupportRewardItem) => {
    setError(null);
    try {
      const res = await craftBetApi.supportReplay(item.supportId);
      const report = BattleReportSchema.parse(res.report);
      openReportReplay(report, {
        won: report.summary.winnerSide === 'PLAYER',
        title: '争霸助威 · 支持选手验证赛',
        opponentName: item.targetName,
        source: 'wp13',
        chapterName: '跨服争霸助威',
      });
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <CraftSupportRewardCardView
      data={data}
      loading={loading}
      busy={busy}
      error={error}
      banner={banner}
      onRefresh={() => void load()}
      onClaimAll={() => void claim()}
      onClaim={(item) => void claim(item)}
      onReplay={(item) => void replay(item)}
    />
  );
}
