import { useEffect, useState } from 'react';
import { RefreshCw, Swords, Trophy } from 'lucide-react';
import type { Wp13PointRaceChallengeResponse, Wp13PointRaceStateResponse } from '@js/shared';
import { formatNumber, formatRewards } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { openReportReplay } from '../wp15/Wp15Shared';
import { Wp13Error, Wp13Loading, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';

export function Wp13PointRaceSection({
  initialState,
}: {
  initialState?: Wp13PointRaceStateResponse;
} = {}) {
  const [state, setState] = useState<Wp13PointRaceStateResponse | null>(initialState ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState ? 'ready' : 'loading',
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<Wp13PointRaceChallengeResponse | null>(null);

  const load = async () => {
    try {
      setState(await wp13Api.pointraceState());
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

  const challenge = (opponentId: string, name: string) =>
    run(`fight:${opponentId}`, async () => {
      const response = await wp13Api.pointraceChallenge(opponentId);
      setLast(response);
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      openReportReplay(response.battleReport, {
        won: response.won,
        title: `积分赛 · ${name}`,
        opponentName: name,
        source: 'wp13',
        chapterName: '军团与跨服竞技',
        rewards: response.rewards,
      });
      useUiStore.getState().pushToast({
        tone: response.won ? 'reward' : 'info',
        title: response.won ? `击败 ${name}` : `不敌 ${name}`,
        message: `积分 ${response.pointsDelta >= 0 ? '+' : ''}${response.pointsDelta} · ${formatRewards(response.rewards)}`,
      });
    });

  const refresh = () =>
    run('refresh', async () => {
      const response = await wp13Api.pointraceRefresh();
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
    });

  const claim = () =>
    run('claim', async () => {
      const response = await wp13Api.pointraceClaim();
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `积分赛第 ${response.level} 档奖励`,
        message: formatRewards(response.rewards),
      });
    });

  if (status === 'loading' && !state) return <Wp13Loading label="正在读取分组积分赛…" />;
  if (status === 'error' && !state) return <Wp13Error message="积分赛加载失败" onRetry={() => void load()} />;
  if (!state) return null;

  const profile = state.profile;
  const canClaim = profile.claimableLevel > profile.claimedLevel;
  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="wp13-pointrace-section">
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Wp13Stat label="赛季" value={state.seasonKey} />
        <Wp13Stat label="积分" value={formatNumber(profile.points)} hint={`第 ${profile.rank} 名`} />
        <Wp13Stat label="赛段等级" value={`Lv.${profile.level}`} hint={`已领至 ${profile.claimedLevel}`} />
        <Wp13Stat label="今日次数" value={`${profile.fightsToday}/10`} hint={`刷新 ${profile.refreshUsed}/3`} />
        <Wp13Stat label="奖励预览" value={`${profile.claimableLevel} 档`} hint={formatRewards(profile.tierReward)} />
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <section className={WP13_CARD}>
          <Wp13SectionTitle
            title="本组对手"
            detail="积分赛刷新与挑战结果均写入唯一 battle 记录"
            action={
              <SealButton variant="secondary" loading={busy === 'refresh'} disabled={busy !== null || profile.refreshUsed >= 3} onClick={() => void refresh()}>
                <RefreshCw size={14} aria-hidden="true" />
                刷新（200 铜钱）
              </SealButton>
            }
          />
          <div className="grid gap-2 sm:grid-cols-3">
            {state.opponents.map((opponent, index) => (
              <article key={opponent.id} className={WP13_SUBCARD} data-testid={`wp13-pointrace-opponent-${index}`}>
                <div className="text-[13px] font-semibold text-gold-100">{opponent.name}</div>
                <div className="mt-1 text-[11px] text-mist-400">
                  Lv.{opponent.level} · 战力 {formatNumber(opponent.power)}
                </div>
                <SealButton
                  variant="secondary"
                  loading={busy === `fight:${opponent.id}`}
                  disabled={busy !== null || profile.fightsToday >= 10}
                  onClick={() => void challenge(opponent.id, opponent.name)}
                  className="mt-2 w-full"
                >
                  <Swords size={14} aria-hidden="true" />
                  挑战
                </SealButton>
              </article>
            ))}
          </div>
          {last ? (
            <div className="mt-3 rounded-xl border border-gold-200/20 bg-gold-300/8 p-3 text-[12px] text-mist-100">
              {last.won ? '胜利' : '落败'} · {last.opponentName} · 积分 {last.pointsDelta >= 0 ? '+' : ''}
              {last.pointsDelta} · {formatRewards(last.rewards)}
            </div>
          ) : null}
        </section>

        <section className={WP13_CARD}>
          <Wp13SectionTitle title="赛段奖励" detail="pointrace_bonuss 14 档" />
          <div className={`${WP13_SUBCARD} mb-2 flex items-center justify-between gap-2`}>
            <div>
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-gold-100">
                <Trophy size={14} aria-hidden="true" />
                当前 {profile.level} 档
              </div>
              <div className="text-[11px] text-mist-400">{formatRewards(profile.tierReward)}</div>
            </div>
            <SealButton
              loading={busy === 'claim'}
              disabled={busy !== null || !canClaim}
              onClick={() => void claim()}
              className="px-3"
            >
              {canClaim ? '领取' : '已领取'}
            </SealButton>
          </div>
          <p className="text-[12px] text-mist-400">
            积分每达到 100 提升一档（最高 14 档）。每次挑战消耗 1 次每日次数，失败扣分但不会低于 0。
          </p>
        </section>
      </div>
    </div>
  );
}
