import { useEffect, useState } from 'react';
import { Gift, HeartHandshake, Swords } from 'lucide-react';
import type { Wp13RescueChallengeResponse, Wp13RescueStateResponse } from '@js/shared';
import { formatNumber, formatRewards } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { openReportReplay } from '../wp15/Wp15Shared';
import { Wp13Error, Wp13Loading, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';

const TOKEN_LABEL: Record<string, string> = {
  green: '翠色信物',
  blue: '蓝色信物',
  purple: '紫色信物',
  orange: '橙色信物',
};

export function Wp13RescueSection({
  initialState,
}: {
  initialState?: Wp13RescueStateResponse;
} = {}) {
  const [state, setState] = useState<Wp13RescueStateResponse | null>(initialState ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState ? 'ready' : 'loading',
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<Wp13RescueChallengeResponse | null>(null);

  const load = async () => {
    try {
      setState(await wp13Api.rescueState());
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

  const challenge = (questId: number) =>
    run(`quest:${questId}`, async () => {
      const response = await wp13Api.rescueChallenge(questId);
      setLast(response);
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      openReportReplay(response.battleReport, {
        won: response.won,
        title: `烽火驰援 · 第 ${response.questId} 营`,
        opponentName: `驰援守军 ${response.questId}`,
        source: 'wp13',
        chapterName: '军团与跨服竞技',
        rewards: response.rewards,
      });
      useUiStore.getState().pushToast({
        tone: response.won ? 'reward' : 'info',
        title: response.won ? `第 ${questId} 营救成功` : `第 ${questId} 营救失败`,
        message: `${response.tokenGained > 0 ? `${TOKEN_LABEL[response.tokenType]} +${response.tokenGained} · ` : ''}${formatRewards(response.rewards)}`,
      });
    });

  const claimDaily = () =>
    run('daily', async () => {
      const response = await wp13Api.rescueClaimDaily();
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: '驰援每日奖励已领取',
        message: formatRewards(response.rewards),
      });
      await load();
    });

  if (status === 'loading' && !state) return <Wp13Loading label="正在读取十二营救关卡…" />;
  if (status === 'error' && !state) return <Wp13Error message="驰援数据加载失败" onRetry={() => void load()} />;
  if (!state) return null;

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="wp13-rescue-section">
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-6">
        <Wp13Stat label="日期" value={state.dateKey} />
        {(['green', 'blue', 'purple', 'orange'] as const).map((key) => (
          <Wp13Stat key={key} label={TOKEN_LABEL[key]!} value={formatNumber(state.tokens[key])} />
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)]">
        <section className={WP13_CARD}>
          <Wp13SectionTitle title="烽火驰援 · 12 营" detail="每关每日一次，产出四色信物" />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {state.quests.map((quest) => (
              <div key={quest.id} className={`${WP13_SUBCARD} flex flex-col justify-between gap-2`} data-testid={`wp13-rescue-quest-${quest.id}`}>
                <div>
                  <div className="text-[13px] font-semibold text-mist-100">{quest.name}</div>
                  <div className="text-[11px] text-mist-400">
                    兵力 {quest.troopId} · 战场 {quest.battleField}
                  </div>
                  <div className="mt-1 text-[11px] text-gold-200/80">{formatRewards(quest.rewardPreview)}</div>
                </div>
                <SealButton
                  variant="secondary"
                  loading={busy === `quest:${quest.id}`}
                  disabled={busy !== null || quest.cleared}
                  onClick={() => void challenge(quest.id)}
                  className="w-full"
                >
                  <Swords size={14} aria-hidden="true" />
                  {quest.cleared ? '今日已通关' : '营救'}
                </SealButton>
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-col gap-3">
          <section className={WP13_CARD}>
            <Wp13SectionTitle title="每日驰援嘉奖" detail="通关任意一关后可领取一次" />
            <SealButton
              loading={busy === 'daily'}
              disabled={busy !== null || !state.dailyClaimable || state.dailyClaimed}
              onClick={() => void claimDaily()}
              className="w-full"
            >
              <Gift size={15} aria-hidden="true" />
              {state.dailyClaimed ? '今日已领取' : state.dailyClaimable ? '领取每日奖励' : '先通关一关'}
            </SealButton>
            {last ? (
              <div className="mt-2 rounded-xl border border-gold-200/20 bg-gold-300/8 p-2.5 text-[12px] text-mist-200">
                最近：第 {last.questId} 关 · {last.won ? '胜利' : '失败'}
                {last.tokenGained > 0 ? ` · ${TOKEN_LABEL[last.tokenType]} +${last.tokenGained}` : ''} ·{' '}
                {formatRewards(last.rewards)}
              </div>
            ) : null}
          </section>
          <section className={WP13_CARD}>
            <Wp13SectionTitle title="信物说明" />
            <div className="flex items-start gap-2 text-[12px] text-mist-300">
              <HeartHandshake size={18} className="mt-0.5 shrink-0 text-gold-200" aria-hidden="true" />
              <p>
                四色信物由 12 关轮流产出，可在后续版本用于资源兑换。当前每日结算按四色总价值发放铜钱与灵气。
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
