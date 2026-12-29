import { useEffect, useState } from 'react';
import { Award, Droplets, Send, Sparkles, Sprout, Swords, UserPlus, Users } from 'lucide-react';
import type { PlayerStateResponse, Wave6cGuildTreeStateResponse } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { wave6cGuildApi } from '../../../net/wave6c-guild-api';
import { wave6cGuildBossApi } from '../../../net/wave6c-guild-boss-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { defaultBossReplay } from './Wp13BossSection';
import {
  WP13_CARD,
  WP13_SUBCARD,
  Wp13Error,
  Wp13Loading,
  Wp13RewardText,
  Wp13SectionTitle,
  Wp13Stat,
} from './wp13-ui';

const BLOCKED_REASON_LABEL: Record<string, string> = {
  NOT_PARTICIPANT: '加入许愿树后才可召唤',
  LEVEL_TOO_LOW: '许愿树等级不足',
  NOT_ENOUGH_PARTICIPANTS: '参与者人数不足',
  COOLDOWN: '树灵召唤冷却中',
};


export function Wp13TreeSection({
  initialState,
}: {
  /** 仅测试/快照注入；正常运行时从权威服务端读取 */
  initialState?: Wave6cGuildTreeStateResponse;
}) {
  const [state, setState] = useState<Wave6cGuildTreeStateResponse | null>(initialState ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState ? 'ready' : 'loading',
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [inviteeId, setInviteeId] = useState('');
  const [noticeText, setNoticeText] = useState('');
  const [lastMessage, setLastMessage] = useState<string | null>(null);
  const [claimedBossKey, setClaimedBossKey] = useState<string | null>(null);

  const load = async () => {
    setStatus((previous) => (previous === 'ready' ? previous : 'loading'));
    try {
      const next = await wave6cGuildApi.getTreeState();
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

  const run = async (key: string, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await action();
    } catch {
      // HTTP 层统一提示错误
    } finally {
      setBusy(null);
    }
  };

  const water = () =>
    run('water', async () => {
      const response = await wave6cGuildApi.waterTree();
      setState(response.state);
      applyPlayerState(response);
      setLastMessage(response.message);
      if (response.duplicate) {
        useUiStore.getState().pushToast({ tone: 'info', title: '今日已浇过水', message: response.message });
        return;
      }
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: response.levelUp ? '许愿树升级了！' : '浇水成功',
        message: `成长 +${formatNumber(response.growthGained)}`,
      });
    });

  const invite = () =>
    run('invite', async () => {
      const target = inviteeId.trim();
      if (!target) {
        useUiStore.getState().pushToast({ tone: 'info', title: '请输入要邀请的玩家 ID' });
        return;
      }
      const response = await wave6cGuildApi.inviteTreeMember(target);
      setState(response.state);
      applyPlayerState(response);
      setInviteeId('');
      useUiStore.getState().pushToast({ tone: 'success', title: '邀请已发送' });
    });

  const join = () =>
    run('join', async () => {
      const response = await wave6cGuildApi.joinTree();
      setState(response.state);
      applyPlayerState(response);
      useUiStore.getState().pushToast({ tone: 'success', title: '已加入许愿树' });
    });

  const summon = () =>
    run('summon', async () => {
      const response = await wave6cGuildApi.summonTree();
      setState(response.state);
      applyPlayerState(response);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: '树灵已现身',
        message: `Boss #${response.boss.bossId} 已生成，快去挑战！`,
      });
    });

  const postNotice = () =>
    run('notice', async () => {
      const text = noticeText.trim();
      if (!text) {
        useUiStore.getState().pushToast({ tone: 'info', title: '请输入公告内容' });
        return;
      }
      const response = await wave6cGuildApi.postTreeNotice(text);
      setState(response.state);
      setNoticeText('');
      useUiStore.getState().pushToast({ tone: 'success', title: '公告已发布' });
    });

  const challengeBoss = () => {
    const boss = state?.boss;
    if (!boss || !boss.active) return;
    return run('boss-challenge', async () => {
      const result = await wave6cGuildBossApi.challenge({ campaignId: boss.campaignId });
      setLastMessage(
        `对「${result.bossName}」造成 ${formatNumber(result.damage)} 点伤害${
          result.killed ? '，树灵已被击破！' : ''
        }`,
      );
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: result.killed ? '树灵已被击破！' : '挑战树灵完成',
        message: `造成 ${formatNumber(result.damage)} 点伤害`,
      });
      try {
        defaultBossReplay(result);
      } catch {
        // 回放失败不影响战果刷新
      }
      await load();
    });
  };

  const claimBossReward = () => {
    const boss = state?.boss;
    if (!boss || boss.hp > 0) return;
    const bossKey = `${boss.campaignId}:${boss.validUntil}`;
    return run('boss-claim', async () => {
      const result = await wave6cGuildBossApi.claim(boss.campaignId);
      setClaimedBossKey(bossKey);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: '树灵奖励已领取',
        message: result.rewards.length > 0 ? `获得 ${result.rewards.length} 项奖励` : '奖励已发放到账',
      });
      await load();
    });
  };

  if (status === 'loading') return <Wp13Loading label="正在读取许愿树…" />;
  if (status === 'error' || !state) {
    return <Wp13Error message="许愿树数据加载失败" onRetry={() => void load()} />;
  }

  const nextTotal = state.growthToNext === null ? null : state.growth + state.growthToNext;
  const progressPct =
    nextTotal && nextTotal > 0 ? Math.min(100, Math.round((state.growth / nextTotal) * 100)) : 100;
  const isMaxLevel = state.level >= state.maxLevel;
  const canWater = !state.water.wateredToday && !isMaxLevel && !busy;
  const bossKilled = Boolean(state.boss && state.boss.hp <= 0);
  const bossKey = state.boss ? `${state.boss.campaignId}:${state.boss.validUntil}` : null;
  const bossClaimed = bossKey !== null && claimedBossKey === bossKey;


  return (
    <div
      className="h-full min-h-0 space-y-3 overflow-y-auto pr-1"
      data-testid="wp13-tree-section"
    >
      <div className={WP13_CARD}>
        <Wp13SectionTitle
          title={`${state.guildName} · 许愿树`}
          detail={`每日 ${state.dateKey} 重置 · 每位成员每日限浇水 ${state.water.dailyLimitPerPlayer} 次（仅首次计次并发奖）`}
          action={
            state.hasJoined ? (
              <span className="rounded-full border border-gold-300/30 bg-gold-300/10 px-2.5 py-1 text-[11px] text-gold-100">
                已加入许愿树
              </span>
            ) : (
              <SealButton
                variant="primary"
                data-testid="wp13-tree-join"
                loading={busy === 'join'}
                disabled={Boolean(busy)}
                onClick={() => void join()}
              >
                <UserPlus size={15} aria-hidden="true" />
                加入许愿树
              </SealButton>
            )
          }
        />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Wp13Stat label="许愿树等级" value={`Lv.${state.level}`} hint={`上限 Lv.${state.maxLevel}`} />
          <Wp13Stat
            label="成长值"
            value={formatNumber(state.growth)}
            hint={state.growthToNext === null ? '已达最高等级' : `距下一级还差 ${formatNumber(state.growthToNext)}`}
          />
          <Wp13Stat
            label="参与者"
            value={`${state.participants.length}/${state.participantLimit}`}
            hint="邀请同帮派成员加入"
          />
          <Wp13Stat
            label="今日浇水"
            value={state.water.wateredToday ? '已完成' : '未浇水'}
          />
        </div>
        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between text-[11px] text-mist-300">
            <span>等级进度</span>
            <span className="tabular-nums">
              {nextTotal === null
                ? 'MAX'
                : `${formatNumber(state.growth)} / ${formatNumber(nextTotal)}`}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="许愿树等级进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPct}
            className="h-2 w-full overflow-hidden rounded-full bg-white/8"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-gold-300 to-gold-200 transition-[width] duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className={`${WP13_CARD} space-y-2`}>
          <Wp13SectionTitle
            title="浇水果实"
            detail="每次浇水消耗下方资源、提升成长值，首次浇水可得奖励"
          />
          <div className={WP13_SUBCARD}>
            <div className="text-[11px] text-mist-400">浇水消耗</div>
            <Wp13RewardText rewards={state.water.cost} />
          </div>
          <div className={WP13_SUBCARD}>
            <div className="text-[11px] text-mist-400">
              成长值 +{formatNumber(state.water.growth)} · 浇水奖励
            </div>
            <Wp13RewardText rewards={state.water.reward} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SealButton
              variant="primary"
              data-testid="wp13-tree-water"
              loading={busy === 'water'}
              disabled={!canWater}
              onClick={() => void water()}
            >
              <Droplets size={15} aria-hidden="true" />
              {isMaxLevel ? '已满级' : state.water.wateredToday ? '今日已浇水' : '浇水'}
            </SealButton>
            {isMaxLevel ? (
              <span className="text-[11px] text-mist-300">许愿树已达最高等级，无需继续浇水</span>
            ) : state.water.wateredToday ? (
              <span className="text-[11px] text-mist-300">今日已计次，重复浇水不再发奖</span>
            ) : null}
          </div>
          {lastMessage ? (
            <p className="text-[12px] text-gold-100" data-testid="wp13-tree-last-message">
              {lastMessage}
            </p>
          ) : null}

        </div>

        <div className={`${WP13_CARD} space-y-2`}>
          <Wp13SectionTitle
            title="邀请与加入"
            detail="邀请同帮派成员；被邀请人加入后可参与浇水与召唤"
          />
          <div className={WP13_SUBCARD}>
            <div className="text-[11px] text-mist-400">邀请成功奖励</div>
            <Wp13RewardText rewards={state.inviteReward} />
          </div>
          <div className={WP13_SUBCARD}>
            <div className="text-[11px] text-mist-400">加入成功奖励</div>
            <Wp13RewardText rewards={state.joinReward} />
          </div>
          {state.myInvitePending ? (
            <div className="rounded-xl border border-gold-300/30 bg-gold-300/10 px-3 py-2 text-[12px] text-gold-100">
              你有一条待处理的许愿树邀请
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={inviteeId}
              onChange={(event) => setInviteeId(event.target.value)}
              placeholder="输入同帮派玩家 ID"
              aria-label="被邀请玩家 ID"
              data-testid="wp13-tree-invite-input"
              maxLength={64}
              className="min-h-[44px] min-w-0 flex-1 rounded-full border border-white/12 bg-ink-950/60 px-4 text-[13px] text-mist-100 placeholder:text-mist-400 focus:border-gold-300/60 focus:outline-none"
            />
            <SealButton
              variant="secondary"
              data-testid="wp13-tree-invite"
              loading={busy === 'invite'}
              disabled={Boolean(busy) || !inviteeId.trim()}
              onClick={() => void invite()}
            >
              <UserPlus size={15} aria-hidden="true" />
              邀请
            </SealButton>
          </div>
        </div>
      </div>

      <div className={`${WP13_CARD} space-y-2`}>
        <Wp13SectionTitle
          title="树灵召唤"
          detail={`需 Lv.${state.summon.minLevel} 且 ≥${state.summon.minParticipants} 位参与者 · 冷却 ${Math.round(
            state.summon.cooldownMs / 1000,
          )} 秒`}
          action={
            <SealButton
              variant="primary"
              data-testid="wp13-tree-summon"
              loading={busy === 'summon'}
              disabled={Boolean(busy) || !state.summon.canSummon}
              onClick={() => void summon()}
            >
              <Sparkles size={15} aria-hidden="true" />
              {state.summon.cooldownRemainingMs > 0
                ? `冷却中 ${Math.ceil(state.summon.cooldownRemainingMs / 1000)}s`
                : '召唤树灵'}
            </SealButton>
          }
        />
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-mist-400">召唤消耗</span>
          <Wp13RewardText rewards={state.summon.cost} />
        </div>
        {!state.summon.canSummon ? (
          <p className="text-[12px] text-cinnabar-400" data-testid="wp13-tree-summon-blocked">
            {state.summon.blockedReason
              ? BLOCKED_REASON_LABEL[state.summon.blockedReason] ?? '暂不可召唤'
              : '暂不可召唤'}
            {state.summon.blockedReason === 'LEVEL_TOO_LOW'
              ? `（需 Lv.${state.summon.minLevel}）`
              : ''}
            {state.summon.blockedReason === 'NOT_ENOUGH_PARTICIPANTS'
              ? `（需 ${state.summon.minParticipants} 人）`
              : ''}
          </p>
        ) : null}
        {state.boss ? (
          <div className={WP13_SUBCARD} data-testid="wp13-tree-boss">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-gold-100">
                树灵 Boss #{state.boss.bossId}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] ${
                  state.boss.active
                    ? 'bg-gold-300/15 text-gold-100'
                    : bossKilled
                      ? 'bg-emerald-400/15 text-emerald-200'
                      : 'bg-white/8 text-mist-300'
                }`}
              >
                {state.boss.active ? '讨伐中' : bossKilled ? '已击破' : '已失效'}
              </span>
            </div>
            <div className="mt-1 text-[12px] text-mist-200 tabular-nums">
              生命 {formatNumber(state.boss.hp)} / {formatNumber(state.boss.maxHp)}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-mist-400">
              <span>击破奖励</span>
              <Wp13RewardText rewards={state.boss.rewards} />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <SealButton
                variant="primary"
                data-testid="wp13-tree-boss-challenge"
                loading={busy === 'boss-challenge'}
                disabled={Boolean(busy) || !state.boss.active}
                onClick={() => void challengeBoss()}
              >
                <Swords size={15} aria-hidden="true" />
                挑战树灵
              </SealButton>
              <SealButton
                variant="secondary"
                data-testid="wp13-tree-boss-claim"
                loading={busy === 'boss-claim'}
                disabled={Boolean(busy) || !bossKilled || bossClaimed}
                onClick={() => void claimBossReward()}
              >
                <Award size={15} aria-hidden="true" />
                {bossClaimed ? '已领取奖励' : '领取击破奖励'}
              </SealButton>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2 text-[12px] text-mist-400">
            <Sprout size={14} aria-hidden="true" />
            暂无激活的树灵 Boss
          </div>
        )}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className={`${WP13_CARD} space-y-2`} data-testid="wp13-tree-participants">
          <Wp13SectionTitle
            title="参与者"
            detail={`共 ${state.participants.length} 人`}
            action={<Users size={15} className="text-gold-200" aria-hidden="true" />}
          />
          {state.participants.length === 0 ? (
            <p className="text-[12px] text-mist-400">还没有成员加入许愿树，向同帮派成员发出邀请吧。</p>
          ) : (
            <ul className="space-y-1.5">
              {state.participants.map((participant) => (
                <li
                  key={participant.playerId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.025] px-3 py-1.5 text-[12px]"
                >
                  <span className="min-w-0 truncate text-mist-100">{participant.playerName}</span>
                  <span className="shrink-0 text-mist-400 tabular-nums">
                    浇水 {participant.waterTimes} 次 · 召唤 {participant.summonTimes} 次
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={`${WP13_CARD} space-y-2`}>
          <Wp13SectionTitle title="帮派公告" detail="发布后全帮成员可见（最多 120 字）" />
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={noticeText}
              onChange={(event) => setNoticeText(event.target.value)}
              placeholder="输入许愿树公告内容"
              aria-label="许愿树公告内容"
              data-testid="wp13-tree-notice-input"
              maxLength={120}
              className="min-h-[44px] min-w-0 flex-1 rounded-full border border-white/12 bg-ink-950/60 px-4 text-[13px] text-mist-100 placeholder:text-mist-400 focus:border-gold-300/60 focus:outline-none"
            />
            <SealButton
              variant="secondary"
              data-testid="wp13-tree-notice"
              loading={busy === 'notice'}
              disabled={Boolean(busy) || !noticeText.trim()}
              onClick={() => void postNotice()}
            >
              <Send size={15} aria-hidden="true" />
              发布
            </SealButton>
          </div>
        </div>
      </div>
    </div>
  );
}
