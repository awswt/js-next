import { useEffect, useState } from 'react';
import { Flame, Gift, Heart, Swords } from 'lucide-react';
import type { Wp13BrawlFightResponse, Wp13BrawlStateResponse } from '@js/shared';
import { formatNumber, formatRewards } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { openReportReplay } from '../wp15/Wp15Shared';
import { Wp13Error, Wp13Loading, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';

export function Wp13BrawlSection({
  initialState,
}: {
  initialState?: Wp13BrawlStateResponse;
}) {
  const [state, setState] = useState<Wp13BrawlStateResponse | null>(initialState ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState ? 'ready' : 'loading',
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<Wp13BrawlFightResponse | null>(null);

  const load = async () => {
    try {
      setState(await wp13Api.brawlState());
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

  const join = () =>
    run('join', async () => {
      setState(await wp13Api.brawlJoin());
    });

  const fight = () =>
    run('fight', async () => {
      const response = await wp13Api.brawlFight();
      setLast(response);
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      openReportReplay(response.battleReport, {
        won: response.won,
        title: `乱斗第 ${response.roundNo} 场`,
        opponentName: '乱斗守卫',
        source: 'wp13',
        chapterName: '军团与跨服竞技',
        rewards: response.rewards,
      });
      useUiStore.getState().pushToast({
        tone: response.won ? 'reward' : 'info',
        title: `第 ${response.roundNo} 场${response.won ? '胜利' : '落败'}`,
        message: `积分 +${response.scoreGained} · ${formatRewards(response.rewards)}`,
      });
    });

  const hearten = () =>
    run('hearten', async () => {
      const response = await wp13Api.brawlHearten();
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: `乱斗鼓舞 Lv.${response.level}`,
        message: response.effect,
      });
    });

  const claim = (kind: 'WIN' | 'STREAK' | 'RANK') =>
    run(`claim:${kind}`, async () => {
      const response = await wp13Api.brawlClaim(kind);
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: '乱斗奖励已领取',
        message: formatRewards(response.rewards),
      });
    });

  if (status === 'loading' && !state) return <Wp13Loading label="正在读取今日乱斗…" />;
  if (status === 'error' && !state) return <Wp13Error message="乱斗数据加载失败" onRetry={() => void load()} />;
  if (!state) return null;

  const profile = state.profile;
  const progress = Math.min(100, (profile.roundNo / profile.roundTotal) * 100);
  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="wp13-brawl-section">
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Wp13Stat label="今日进度" value={`${profile.roundNo}/${profile.roundTotal}`} hint={profile.finished ? '今日已完成' : profile.active ? '进行中' : '待报名'} />
        <Wp13Stat label="胜场" value={formatNumber(profile.wins)} />
        <Wp13Stat label="连胜 / 最高" value={`${profile.streak} / ${profile.bestStreak}`} />
        <Wp13Stat label="乱斗积分" value={formatNumber(profile.score)} hint={`预估排名 #${profile.rankPreview}`} />
        <Wp13Stat label="鼓舞等级" value={`Lv.${profile.heartenLevel}/${state.heartenMaxLevel}`} hint={`下次 ${state.heartenCost} 金币`} />
      </div>

      <div className="mb-3 h-2 w-full overflow-hidden rounded-full bg-white/8">
        <div className="h-full rounded-full bg-gold-300 transition-[width]" style={{ width: `${progress}%` }} />
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
        <section className={WP13_CARD}>
          <Wp13SectionTitle
            title="比武大乱斗 · 25 场"
            detail="自动报名、鼓舞、连胜与最终排名奖励全部由服务端结算"
            action={
              <div className="flex gap-1.5">
                {!profile.active && !profile.finished ? (
                  <SealButton loading={busy === 'join'} disabled={busy !== null} onClick={() => void join()}>
                    自动报名
                  </SealButton>
                ) : null}
                <SealButton
                  loading={busy === 'fight'}
                  disabled={busy !== null || profile.finished}
                  onClick={() => void fight()}
                >
                  <Swords size={15} aria-hidden="true" />
                  {profile.finished ? '已完成' : '进行下一场'}
                </SealButton>
              </div>
            }
          />
          <div className="flex flex-wrap items-center gap-2">
            <SealButton
              variant="secondary"
              loading={busy === 'hearten'}
              disabled={busy !== null || profile.heartenLevel >= state.heartenMaxLevel}
              onClick={() => void hearten()}
            >
              <Heart size={15} aria-hidden="true" />
              鼓舞（{state.heartenCost} 金币）
            </SealButton>
            <span className="text-[12px] text-mist-400">
              鼓舞提高后续场次积分，不影响已结算奖励。
            </span>
          </div>
          {last ? (
            <div className="mt-3 rounded-xl border border-gold-200/20 bg-gold-300/8 p-3 text-[12px] text-mist-100">
              <div className="font-semibold text-gold-100">
                第 {last.roundNo} 场 · {last.won ? '胜利' : '落败'}
              </div>
              <div className="mt-1 text-mist-300">
                积分 +{last.scoreGained} · {formatRewards(last.rewards)}
              </div>
            </div>
          ) : null}
        </section>

        <section className={WP13_CARD}>
          <Wp13SectionTitle title="乱斗奖励" detail="每项每日只能领取一次" />
          <div className="space-y-2">
            {[
              { kind: 'WIN' as const, title: '胜场奖励', unlocked: profile.wins >= 1, claimed: profile.winClaimed, rewards: state.rewards.win },
              { kind: 'STREAK' as const, title: '连胜奖励', unlocked: profile.bestStreak >= 2, claimed: profile.streakClaimed, rewards: state.rewards.streak },
              { kind: 'RANK' as const, title: '排名奖励', unlocked: profile.finished, claimed: profile.rankClaimed, rewards: state.rewards.rank },
            ].map((item) => (
              <div key={item.kind} className={`${WP13_SUBCARD} flex flex-wrap items-center justify-between gap-2`}>
                <div>
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-gold-100">
                    {item.kind === 'RANK' ? <Gift size={14} aria-hidden="true" /> : <Flame size={14} aria-hidden="true" />}
                    {item.title}
                  </div>
                  <div className="text-[11px] text-mist-400">{formatRewards(item.rewards)}</div>
                </div>
                <SealButton
                  variant="secondary"
                  loading={busy === `claim:${item.kind}`}
                  disabled={busy !== null || item.claimed || !item.unlocked}
                  onClick={() => void claim(item.kind)}
                  className="px-3"
                >
                  {item.claimed ? '已领取' : item.unlocked ? '领取' : '未达成'}
                </SealButton>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
