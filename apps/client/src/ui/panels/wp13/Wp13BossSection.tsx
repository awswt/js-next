/**
 * Wave 6C · T6C-5 帮派 Boss「同盟演习」面板区块。
 * - 独立组件：由 Wp13GuildNationPanel 的「同盟殿堂」页签挂载（本文件不改动宿主面板）。
 * - 服务端权威：次数、共享血量、伤害、掉落与领奖全由 /api/v1/guild/boss/* 裁决，前端只展示与发送意图。
 * - 战报回放：复用既有 openReportReplay（spectate-store + SpectateBattleOverlay 3D 回放）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Award, RefreshCw, Shield, Swords } from 'lucide-react';
import type { GuildBossChallengeResponse, GuildBossStateResponse, Reward } from '@js/shared';
import { wave6cGuildBossApi, type Wave6cGuildBossApi } from '../../../net/wave6c-guild-boss-api';
import { SealButton } from '../../kit';
import { openReportReplay } from '../wp15/Wp15Shared';

const CARD = 'rounded-2xl border border-gold-300/22 bg-ink-950/48 p-3';

export interface Wp13BossSectionProps {
  /** 可注入 API（单测/Storybook 用）；默认走真实 REST 客户端。 */
  api?: Wave6cGuildBossApi;
  /** 预置状态：传入即跳过首屏加载（且不触发网络）。 */
  initialState?: GuildBossStateResponse | null;
  /** 预置错误提示（单测/Storybook 展示错误态用）。 */
  initialError?: string | null;
  /** 战报回放钩子；默认调用既有的 openReportReplay。 */
  replay?: (result: GuildBossChallengeResponse) => void;
}

/** 默认回放：复用既有 3D 战报回放（openReportReplay → spectate-store → SpectateBattleOverlay）。 */
export function defaultBossReplay(result: GuildBossChallengeResponse): void {
  openReportReplay(result.report, {
    won: result.killed,
    title: result.killed ? '同盟演习 · 讨伐成功' : '同盟演习 · 战报回放',
    opponentName: result.bossName,
    source: 'wp13',
    rewards: result.rewards,
  });
}

export function formatNumber(value: number): string {
  return String(Math.max(0, Math.floor(value))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatBossReward(reward: Reward): string {
  const label = reward.currencyLabel ?? reward.currencyId ?? reward.itemId ?? reward.type;
  return `${label} ×${formatNumber(reward.amount)}`;
}

function formatDateTime(epochMs: number): string {
  const date = new Date(epochMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatRemain(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  if (minutes > 0) return `${minutes} 分`;
  return `${totalSec % 60} 秒`;
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message.trim().length > 0
    ? error.message.trim()
    : '操作失败，请稍后重试';
}

export function Wp13BossSection({
  api = wave6cGuildBossApi,
  initialState,
  initialError = null,
  replay = defaultBossReplay,
}: Wp13BossSectionProps = {}) {
  const [state, setState] = useState<GuildBossStateResponse | null>(initialState ?? null);
  const [loading, setLoading] = useState(initialState === undefined);
  const [error, setError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState<'challenge' | 'claim' | 'refresh' | null>(null);
  const [lastChallenge, setLastChallenge] = useState<GuildBossChallengeResponse | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const aliveRef = useRef(true);
  const skipInitialLoad = initialState !== undefined;

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fresh = await api.getState();
      if (aliveRef.current) setState(fresh);
    } catch (err) {
      if (aliveRef.current) setError(messageOf(err));
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (skipInitialLoad) return;
    void load();
  }, [load, skipInitialLoad]);

  const handleChallenge = async () => {
    if (!state || busy) return;
    setBusy('challenge');
    setError(null);
    setNotice(null);
    try {
      const result = await api.challenge({ campaignId: state.campaignId });
      if (aliveRef.current) {
        setLastChallenge(result);
        setNotice(
          `对「${result.bossName}」造成 ${formatNumber(result.damage)} 点伤害${
            result.killed ? '，BOSS 已被击败！' : '。'
          }`,
        );
      }
      try {
        replay(result);
      } catch {
        // 回放失败不影响战果展示，可稍后点「回放战报」重试。
      }
      try {
        const fresh = await api.getState();
        if (aliveRef.current) setState(fresh);
      } catch (refreshErr) {
        if (aliveRef.current) {
          setError(`战报已生成，但刷新状态失败：${messageOf(refreshErr)}`);
        }
      }
    } catch (err) {
      if (aliveRef.current) setError(messageOf(err));
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  };

  const handleClaim = async () => {
    if (!state || busy) return;
    setBusy('claim');
    setError(null);
    setNotice(null);
    try {
      const result = await api.claim(state.campaignId);
      if (aliveRef.current) {
        const rewardText =
          result.rewards.length > 0
            ? `：${result.rewards.map(formatBossReward).join('、')}`
            : '';
        setNotice(`讨伐奖励已领取${rewardText}`);
      }
      try {
        const fresh = await api.getState();
        if (aliveRef.current) setState(fresh);
      } catch (refreshErr) {
        if (aliveRef.current) {
          setError(`奖励已领取，但刷新状态失败：${messageOf(refreshErr)}`);
        }
      }
    } catch (err) {
      if (aliveRef.current) setError(messageOf(err));
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  };

  const handleRefresh = async () => {
    if (!state || busy) return;
    setBusy('refresh');
    setError(null);
    setNotice(null);
    try {
      const fresh = await api.refresh();
      if (aliveRef.current) {
        setState(fresh);
        setLastChallenge(null);
        setNotice(`演习已刷新：${fresh.campaignName} · ${fresh.bossName}`);
      }
    } catch (err) {
      if (aliveRef.current) setError(messageOf(err));
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  };

  const retryReplay = () => {
    if (!lastChallenge) return;
    try {
      replay(lastChallenge);
    } catch (err) {
      setError(`战报回放失败：${messageOf(err)}`);
    }
  };

  if (loading && !state) {
    return (
      <div className={`${CARD} mt-3`} data-testid="wp13-boss-section">
        <div
          className="flex min-h-[88px] items-center justify-center gap-2 text-[13px] text-mist-200"
          data-testid="boss-loading"
          role="status"
        >
          <RefreshCw size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          正在读取同盟演习情报…
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className={`${CARD} mt-3`} data-testid="wp13-boss-section">
        <div className="flex min-h-[88px] flex-col items-center justify-center gap-2 text-center" data-testid="boss-empty">
          <Shield size={20} className="text-gold-200/80" aria-hidden="true" />
          <p className="text-[13px] text-mist-200">暂无同盟演习数据，请先加入同盟后再来挑战。</p>
          {error ? (
            <p className="max-w-full break-words text-[12px] text-rose-200" role="alert" data-testid="boss-error">
              {error}
            </p>
          ) : null}
          <SealButton variant="secondary" onClick={() => void load()} data-testid="boss-retry" loading={loading} loadingLabel="加载中…">
            重新加载
          </SealButton>
        </div>
      </div>
    );
  }

  const expired = state.serverTime >= state.validUntil;
  const hpPercent =
    state.maxHp > 0 ? Math.min(100, Math.max(0, Math.round((state.hp / state.maxHp) * 100))) : 0;
  const challengeDisabled = busy !== null || state.killed || expired || state.remainingChallenges <= 0;
  const claimDisabled = busy !== null || !state.canClaim;
  const refreshDisabled = busy !== null || !state.canRefresh;
  const refreshHint = state.canRefresh
    ? 'BOSS 已击败或活动到期，可刷新演习。'
    : state.nextRefreshAt > state.serverTime
      ? `刷新冷却中，约 ${formatRemain(state.nextRefreshAt - state.serverTime)} 后可刷新。`
      : '活动仍在有效期内且 BOSS 未被击败，暂不可刷新。';
  const challengeHint = state.killed
    ? 'BOSS 已被击败，请刷新演习后再次挑战。'
    : expired
      ? '活动有效期已结束，请刷新演习。'
      : state.remainingChallenges <= 0
        ? '今日挑战次数已用完，次日恢复。'
        : `今日可挑战 ${state.remainingChallenges} 次。`;

  return (
    <div className={`${CARD} mt-3 space-y-3`} data-testid="wp13-boss-section">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Swords size={15} className="shrink-0 text-gold-200" aria-hidden="true" />
            <h3 className="break-words text-[14px] font-bold text-gold-100">同盟演习 · {state.bossName}</h3>
            <span className="rounded-full border border-gold-300/35 bg-gold-300/12 px-2 py-0.5 text-[11px] font-semibold text-gold-100">
              {state.campaignName}
            </span>
            {state.killed ? (
              <span
                className="rounded-full border border-jade-300/45 bg-jade-400/15 px-2 py-0.5 text-[11px] font-bold text-jade-100"
                data-testid="boss-killed-badge"
              >
                已击杀
              </span>
            ) : null}
          </div>
          {state.campaignDesc ? (
            <p className="mt-1 break-words text-[12px] leading-relaxed text-mist-300">{state.campaignDesc}</p>
          ) : null}
        </div>
        <span className="shrink-0 text-[11px] text-mist-300" data-testid="boss-validity">
          {expired ? `已于 ${formatDateTime(state.validUntil)} 过期` : `剩余有效期 ${formatRemain(state.validUntil - state.serverTime)}`}
        </span>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between gap-2 text-[12px]">
          <span className="min-w-0 truncate text-mist-200">共享血量</span>
          <span className="shrink-0 font-semibold tabular-nums text-gold-100" data-testid="boss-hp-text">
            {formatNumber(state.hp)} / {formatNumber(state.maxHp)}
          </span>
        </div>
        <div
          className="h-3 w-full overflow-hidden rounded-full border border-white/10 bg-ink-900/80"
          role="progressbar"
          aria-label="BOSS 共享血量"
          aria-valuemin={0}
          aria-valuemax={Math.max(1, state.maxHp)}
          aria-valuenow={state.hp}
          data-testid="boss-hp-bar"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-rose-500/80 via-rose-400/85 to-gold-300/90 transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${hpPercent}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.03] px-2 py-2">
          <div className="text-[11px] text-mist-300">今日剩余次数</div>
          <div className="mt-0.5 truncate text-[14px] font-bold tabular-nums text-gold-100" data-testid="boss-remaining">
            {state.remainingChallenges} / {state.dailyChallenges}
          </div>
        </div>
        <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.03] px-2 py-2">
          <div className="text-[11px] text-mist-300">我的累计伤害</div>
          <div className="mt-0.5 truncate text-[14px] font-bold tabular-nums text-gold-100" data-testid="boss-my-damage">
            {formatNumber(state.myDamage)}
          </div>
        </div>
        <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.03] px-2 py-2">
          <div className="text-[11px] text-mist-300">我的挑战次数</div>
          <div className="mt-0.5 truncate text-[14px] font-bold tabular-nums text-gold-100" data-testid="boss-my-hits">
            {state.myHits}
          </div>
        </div>
      </div>

      {notice ? (
        <p
          className="break-words rounded-xl border border-jade-300/35 bg-jade-400/12 px-3 py-2 text-[12px] leading-relaxed text-jade-100"
          role="status"
          aria-live="polite"
          data-testid="boss-notice"
        >
          {notice}
        </p>
      ) : null}
      {error ? (
        <p
          className="break-words rounded-xl border border-rose-400/35 bg-rose-500/12 px-3 py-2 text-[12px] leading-relaxed text-rose-100"
          role="alert"
          data-testid="boss-error"
        >
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="min-w-0">
          <SealButton
            variant="primary"
            className="w-full px-3"
            onClick={() => void handleChallenge()}
            disabled={challengeDisabled}
            loading={busy === 'challenge'}
            loadingLabel="挑战中…"
            data-testid="boss-challenge-btn"
          >
            <Swords size={15} aria-hidden="true" />
            挑战 BOSS
          </SealButton>
          <p className="mt-1 text-[11px] leading-snug text-mist-300">{challengeHint}</p>
        </div>
        <div className="min-w-0">
          <SealButton
            variant="secondary"
            className="w-full px-3"
            onClick={() => void handleClaim()}
            disabled={claimDisabled}
            loading={busy === 'claim'}
            loadingLabel="领取中…"
            data-testid="boss-claim-btn"
          >
            <Award size={15} aria-hidden="true" />
            {state.claimed ? '奖励已领取' : '领取讨伐奖励'}
          </SealButton>
          <p className="mt-1 text-[11px] leading-snug text-mist-300">
            {state.claimed
              ? '本次演习讨伐奖励已发放。'
              : state.killed
                ? state.myDamage > 0
                  ? 'BOSS 已击破，可领取参战奖励。'
                  : '未参与本次讨伐，无法领取奖励。'
                : '击败 BOSS 后方可领取参战奖励。'}
          </p>
        </div>
        <div className="min-w-0">
          <SealButton
            variant="secondary"
            className="w-full px-3"
            onClick={() => void handleRefresh()}
            disabled={refreshDisabled}
            loading={busy === 'refresh'}
            loadingLabel="刷新中…"
            data-testid="boss-refresh-btn"
          >
            <RefreshCw size={15} aria-hidden="true" />
            刷新演习
          </SealButton>
          <p className="mt-1 text-[11px] leading-snug text-mist-300" data-testid="boss-refresh-hint">
            {refreshHint}
          </p>
        </div>
      </div>

      {lastChallenge ? (
        <div
          className="rounded-xl border border-gold-300/25 bg-ink-900/55 p-2.5"
          data-testid="boss-last-result"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1 text-[12px] text-mist-200">
              <span className="font-semibold text-gold-100">最近一战</span>
              <span className="ml-2 tabular-nums">
                伤害 {formatNumber(lastChallenge.damage)} · 血量 {formatNumber(lastChallenge.hpAfter)} /{' '}
                {formatNumber(lastChallenge.maxHp)}
              </span>
              {lastChallenge.rewards.length > 0 ? (
                <div className="mt-1 break-words text-[11px] text-jade-100">
                  掉落：{lastChallenge.rewards.map(formatBossReward).join('、')}
                </div>
              ) : null}
            </div>
            <SealButton
              variant="secondary"
              className="shrink-0 px-3"
              onClick={retryReplay}
              data-testid="boss-replay-btn"
            >
              回放战报
            </SealButton>
          </div>
        </div>
      ) : null}

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <h4 className="text-[13px] font-semibold text-gold-100">伤害排名</h4>
          <span className="text-[11px] text-mist-300">共 {state.ranks.length} 人参战</span>
        </div>
        {state.ranks.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/12 px-3 py-3 text-center text-[12px] text-mist-300" data-testid="boss-ranks-empty">
            暂无伤害记录，快来成为第一个挑战者。
          </p>
        ) : (
          <ol className="space-y-1.5" data-testid="boss-ranks">
            {state.ranks.map((entry) => (
              <li
                key={`${entry.rank}-${entry.playerId}`}
                className="flex min-h-[36px] items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[12px]"
                data-testid={`boss-rank-${entry.rank}`}
              >
                <span className="inline-flex min-h-[24px] min-w-[28px] shrink-0 items-center justify-center rounded-lg border border-gold-300/35 bg-gold-300/12 px-1.5 font-bold tabular-nums text-gold-100">
                  {entry.rank}
                </span>
                <span className="min-w-0 flex-1 break-all text-mist-200">{entry.playerId}</span>
                <span className="shrink-0 font-semibold tabular-nums text-gold-100">
                  {formatNumber(entry.damage)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
