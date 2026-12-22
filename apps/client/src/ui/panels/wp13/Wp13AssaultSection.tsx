import { useEffect, useState } from 'react';
import { BatteryCharging, Castle, Swords } from 'lucide-react';
import type { Wp13AssaultBattleResponse, Wp13AssaultStateResponse } from '@js/shared';
import { formatNumber, formatRewards } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { Wp13Error, Wp13Loading, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';

export function Wp13AssaultSection({
  initialState,
}: {
  initialState?: Wp13AssaultStateResponse;
}) {
  const [state, setState] = useState<Wp13AssaultStateResponse | null>(initialState ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState ? 'ready' : 'loading',
  );
  const [selectedLevel, setSelectedLevel] = useState(initialState?.profile.maxLevel ?? 1);
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<Wp13AssaultBattleResponse | null>(null);

  const load = async () => {
    try {
      const next = await wp13Api.assaultState();
      setState(next);
      setSelectedLevel(next.profile.maxLevel);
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

  const battle = (level: number) =>
    run(`battle:${level}`, async () => {
      const response = await wp13Api.assaultBattle(level);
      setLast(response);
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `要塞第 ${level} 层 · 积分 +${response.scoreGained}`,
        message: `${response.doubled ? '双倍生效 · ' : ''}${formatRewards(response.rewards)}`,
      });
    });

  const buyStamina = () =>
    run('stamina', async () => {
      const response = await wp13Api.assaultBuyStamina();
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
    });

  const buyDouble = () =>
    run('double', async () => {
      const response = await wp13Api.assaultBuyDouble();
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
    });

  const claimDaily = () =>
    run('daily', async () => {
      const response = await wp13Api.assaultClaim();
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: '要塞每日积分奖励已领取',
        message: formatRewards(response.rewards),
      });
    });

  const claimLevel = (level: number) =>
    run(`claim:${level}`, async () => {
      const response = await wp13Api.assaultClaim(level);
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `要塞第 ${level} 层通关奖励`,
        message: formatRewards(response.rewards),
      });
    });

  if (status === 'loading' && !state) return <Wp13Loading label="正在读取要塞征讨…" />;
  if (status === 'error' && !state) return <Wp13Error message="要塞数据加载失败" onRetry={() => void load()} />;
  if (!state) return null;

  const selected = state.levels.find((item) => item.level === selectedLevel) ?? state.levels[0] ?? null;
  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="wp13-assault-section">
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Wp13Stat label="最高解锁" value={`第 ${state.profile.maxLevel} 层`} hint={`${state.seasonKey}`} />
        <Wp13Stat label="累计积分" value={formatNumber(state.profile.score)} />
        <Wp13Stat label="要塞体力" value={formatNumber(state.profile.stamina)} hint={`今日 ${state.profile.battlesToday} 场`} />
        <Wp13Stat label="双倍剩余" value={formatNumber(state.profile.doubleRemaining)} hint="每场双倍积分/奖励" />
        <Wp13Stat label="每日奖励" value={state.dailyClaim.claimed ? '已领取' : state.dailyClaim.claimable ? '可领取' : '待挑战'} />
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
        <section className={WP13_CARD}>
          <Wp13SectionTitle title="十层据点" detail="层层推进，积分达到目标解锁下一层" />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {state.levels.map((level) => (
              <button
                key={level.level}
                type="button"
                aria-pressed={level.level === selectedLevel}
                onClick={() => setSelectedLevel(level.level)}
                className={`min-h-[84px] rounded-xl border px-2.5 py-2 text-left ${
                  level.level === selectedLevel
                    ? 'border-gold-200/70 bg-gold-300/12'
                    : level.unlocked
                      ? 'border-jade-300/30 bg-jade-400/7'
                      : 'border-white/8 bg-white/[0.02] opacity-65'
                }`}
                data-testid={`wp13-assault-level-${level.level}`}
              >
                <div className="flex items-center justify-between text-[13px] font-semibold text-mist-100">
                  <span>第 {level.level} 层</span>
                  {level.cleared ? <span className="text-[10px] text-jade-300">已通</span> : null}
                </div>
                <div className="mt-1 text-[11px] text-mist-400">
                  目标 {formatNumber(level.scoreTarget)} · 体力 {level.staminaCost}
                </div>
                <div className="text-[11px] text-gold-200/80">
                  {level.unlocked ? `怪物 ${level.monsterCount}` : '未解锁'}
                </div>
              </button>
            ))}
          </div>
        </section>

        <div className="flex flex-col gap-3">
          <section className={WP13_CARD}>
            <Wp13SectionTitle title="要塞行动" detail={selected ? `第 ${selected.level} 层 · Boss 概率 ${selected.bossChance}%` : ''} />
            {selected ? (
              <>
                <div className={`${WP13_SUBCARD} mb-2 text-[12px] text-mist-300`}>
                  预计积分 {formatNumber(selected.scoreTarget)} · 消耗体力 {selected.staminaCost} · 奖励预览{' '}
                  {formatRewards(selected.rewardPreview)}
                </div>
                <div className="grid gap-2">
                  <SealButton
                    loading={busy === `battle:${selected.level}`}
                    disabled={busy !== null || !selected.unlocked}
                    onClick={() => void battle(selected.level)}
                  >
                    <Swords size={15} aria-hidden="true" />
                    挑战第 {selected.level} 层
                  </SealButton>
                  <SealButton
                    variant="secondary"
                    loading={busy === `claim:${selected.level}`}
                    disabled={busy !== null || !selected.cleared}
                    onClick={() => void claimLevel(selected.level)}
                  >
                    领取本层通关奖励
                  </SealButton>
                </div>
              </>
            ) : null}
            {last ? (
              <div className="mt-2 rounded-xl border border-gold-200/20 bg-gold-300/8 p-2.5 text-[12px] text-mist-200">
                第 {last.level} 层：积分 +{last.scoreGained} {last.doubled ? '（双倍）' : ''} · 解锁至第{' '}
                {last.unlockedLevel} 层 · {formatRewards(last.rewards)}
              </div>
            ) : null}
          </section>

          <section className={WP13_CARD}>
            <Wp13SectionTitle title="补给与每日结算" />
            <div className="grid grid-cols-2 gap-2">
              <SealButton
                variant="secondary"
                loading={busy === 'stamina'}
                disabled={busy !== null}
                onClick={() => void buyStamina()}
              >
                <BatteryCharging size={14} aria-hidden="true" />
                +200 体力（50 金币）
              </SealButton>
              <SealButton
                variant="secondary"
                loading={busy === 'double'}
                disabled={busy !== null || state.profile.doubleRemaining >= 3}
                onClick={() => void buyDouble()}
              >
                <Castle size={14} aria-hidden="true" />
                双倍次数（50 金币）
              </SealButton>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-white/10 p-2.5">
              <div>
                <div className="text-[12px] font-semibold text-gold-100">每日积分奖励</div>
                <div className="text-[11px] text-mist-400">{formatRewards(state.dailyClaim.rewards)}</div>
              </div>
              <SealButton
                variant="secondary"
                loading={busy === 'daily'}
                disabled={busy !== null || !state.dailyClaim.claimable || state.dailyClaim.claimed}
                onClick={() => void claimDaily()}
                className="px-3"
              >
                {state.dailyClaim.claimed ? '今日已领' : '领取'}
              </SealButton>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
