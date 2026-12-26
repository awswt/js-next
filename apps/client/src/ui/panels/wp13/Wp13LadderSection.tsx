import { useEffect, useState } from 'react';
import { Flame, Medal, Swords, Trophy } from 'lucide-react';
import type { Wp13LadderStateResponse } from '@js/shared';
import { formatNumber, formatRewards } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { openReportReplay } from '../wp15/Wp15Shared';
import { Wp13Error, Wp13Loading, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';

export function Wp13LadderSection({
  initialState,
}: {
  initialState?: Wp13LadderStateResponse;
} = {}) {
  const [state, setState] = useState<Wp13LadderStateResponse | null>(initialState ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState ? 'ready' : 'loading',
  );
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    try {
      setState(await wp13Api.ladderState());
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  };

  useEffect(() => {
    if (!initialState) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (key: string, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await action();
    } catch {
      // HTTP 层提示
    } finally {
      setBusy(null);
    }
  };

  const match = () =>
    run('match', async () => {
      const response = await wp13Api.ladderMatch();
      usePlayerStore.getState().applySnapshot(response.playerState);
      openReportReplay(response.battleReport, {
        won: response.won,
        title: `天梯对战 · ${response.opponent.name}`,
        opponentName: response.opponent.name,
        source: 'wp13',
        chapterName: '军团与跨服竞技',
        rewards: response.rewards,
      });
      useUiStore.getState().pushToast({
        tone: response.won ? 'reward' : 'info',
        title: response.won ? `击败 ${response.opponent.name}` : `不敌 ${response.opponent.name}`,
        message: `积分 ${formatNumber(response.scoreBefore)} → ${formatNumber(response.scoreAfter)}（${response.scoreDelta >= 0 ? '+' : ''}${response.scoreDelta}）· ${formatRewards(response.rewards)}`,
      });
      await load();
    });

  const claim = (kind: 'DAILY' | 'SEASON') =>
    run(`claim:${kind}`, async () => {
      const response = await wp13Api.ladderClaim(kind);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: kind === 'DAILY' ? '天梯每日奖励已领取' : '赛季结算奖励已领取',
        message: formatRewards(response.rewards),
      });
      await load();
    });

  if (status === 'loading' && !state) return <Wp13Loading label="正在读取天梯赛季…" />;
  if (status === 'error' && !state) return <Wp13Error message="天梯数据加载失败" onRetry={() => void load()} />;
  if (!state) return null;

  const profile = state.profile;
  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="wp13-ladder-section">
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Wp13Stat label="赛季" value={state.seasonKey} />
        <Wp13Stat label="天梯积分" value={formatNumber(profile.score)} hint={`第 ${profile.rank} 名`} />
        <Wp13Stat label="当前段位" value={profile.tier.name} hint={`${profile.tier.minScore}-${profile.tier.maxScore}`} />
        <Wp13Stat label="连胜纪录" value={`${profile.streak} / ${profile.bestStreak}`} hint={`今日 ${profile.matchesToday} 场`} />
        <Wp13Stat label="战绩" value={`${profile.wins} 胜 ${profile.losses} 负`} />
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <section className={WP13_CARD}>
          <Wp13SectionTitle
            title="天梯匹配"
            detail="同分辨率/同种子服务端模拟；积分、连胜与防守段位均来自真实配置"
            action={
              <SealButton loading={busy === 'match'} disabled={busy !== null} onClick={() => void match()}>
                <Swords size={15} aria-hidden="true" />
                匹配对战
              </SealButton>
            }
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <div className={`${WP13_SUBCARD} flex flex-col justify-between gap-2`}>
              <div>
                <div className="text-[12px] font-semibold text-gold-100">每日挑战奖励</div>
                <div className="text-[11px] text-mist-400">{formatRewards(state.dailyChallengeReward)}</div>
              </div>
              <SealButton
                variant="secondary"
                loading={busy === 'claim:DAILY'}
                disabled={busy !== null || profile.dailyClaimed}
                onClick={() => void claim('DAILY')}
              >
                {profile.dailyClaimed ? '今日已领' : '领取每日'}
              </SealButton>
            </div>
            <div className={`${WP13_SUBCARD} flex flex-col justify-between gap-2`}>
              <div>
                <div className="text-[12px] font-semibold text-gold-100">赛季结算</div>
                <div className="text-[11px] text-mist-400">按最终排名 1-100 发放</div>
              </div>
              <SealButton
                variant="secondary"
                loading={busy === 'claim:SEASON'}
                disabled={busy !== null || profile.seasonClaimed}
                onClick={() => void claim('SEASON')}
              >
                {profile.seasonClaimed ? '赛季已结' : '领取赛季'}
              </SealButton>
            </div>
          </div>

          <div className="mt-3">
            <Wp13SectionTitle title="最近战报" detail={`${state.recentMatches.length} 条`} />
            <div className="space-y-1.5">
              {state.recentMatches.map((item) => (
                <div key={item.id} className={`${WP13_SUBCARD} flex items-center justify-between text-[12px]`}>
                  <span className="flex items-center gap-1.5 text-mist-100">
                    <Flame size={13} className={item.won ? 'text-jade-300' : 'text-cinnabar-400'} aria-hidden="true" />
                    {item.won ? '胜' : '负'} · {item.opponentName}
                  </span>
                  <span className={item.scoreDelta >= 0 ? 'text-jade-300' : 'text-cinnabar-400'}>
                    {item.scoreDelta >= 0 ? '+' : ''}
                    {item.scoreDelta}
                  </span>
                </div>
              ))}
              {state.recentMatches.length === 0 ? (
                <p className="py-4 text-center text-[12px] text-mist-400">暂无天梯战报</p>
              ) : null}
            </div>
          </div>
        </section>

        <div className="flex flex-col gap-3">
          <section className={WP13_CARD}>
            <Wp13SectionTitle title="赛季排行榜" detail="前 20 名" />
            <div className="thin-scroll max-h-[220px] space-y-1 overflow-y-auto pr-1">
              {state.ranking.map((entry) => (
                <div key={entry.playerId} className={`${WP13_SUBCARD} flex items-center justify-between gap-2 text-[12px]`}>
                  <div className="flex min-w-0 items-center gap-2">
                    <Trophy size={13} className={entry.rank <= 3 ? 'text-gold-300' : 'text-mist-400'} aria-hidden="true" />
                    <span className="w-7 tabular-nums text-gold-200">#{entry.rank}</span>
                    <span className="truncate text-mist-100">{entry.name}</span>
                  </div>
                  <span className="shrink-0 text-gold-100">{formatNumber(entry.score)}</span>
                </div>
              ))}
            </div>
          </section>

          <section className={WP13_CARD}>
            <Wp13SectionTitle title="天梯段位" detail="pvp_colors 连续化边界" />
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {state.tiers.map((tier) => (
                <div
                  key={tier.id}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] ${
                    tier.id === profile.tier.id
                      ? 'border-gold-200/55 bg-gold-300/10 text-gold-100'
                      : 'border-white/10 text-mist-300'
                  }`}
                >
                  <div className="flex items-center gap-1">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: `#${tier.color}` }}
                      aria-hidden="true"
                    />
                    {tier.name}
                  </div>
                  <div className="tabular-nums text-mist-400">
                    {tier.minScore}-{tier.maxScore}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-mist-400">
              <Medal size={13} aria-hidden="true" />
              段位为展示投影，实际积分增减由 pvp_points + 连胜表服务端结算
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
