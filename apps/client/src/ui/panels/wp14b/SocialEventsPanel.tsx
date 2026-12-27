import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatDateTime, formatTimeOfDay } from '../../../lib/format';
import {
  CalendarDays,
  Check,
  Gift,
  Heart,
  MessageCircle,
  RefreshCw,
  Send,
  Sparkles,
  Trophy,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import type {
  ChatChannelsResponse,
  ChatMessagesResponse,
  EventStateResponse,
  FriendLotteryChestOpenResponse,
  FriendLotteryDrawResponse,
  FriendLotteryStateResponse,
  SocialFriendsResponse,
  Wp14bChatChannel,
  Wp14bEventOffer,
  Wp14bFriendCard,
  Wp14bRankingEntry,
  Wp14bRawReward,
  PlayerStateResponse,
} from '@js/shared';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import {
  claimEventOffer,
  claimRankingEntry,
  wp14bSocialEventsApi,
} from '../../../net/wp14b-social-events-api';
import { SealButton, StageShell } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import { FestivalEventsPanel } from '../p97/FestivalEventsPanel';

export type Wp14bPanelTab = 'friends' | 'chat' | 'lottery' | 'events' | 'festivals';

export interface Wp14bSocialEventsPanelProps {
  initialTab?: Wp14bPanelTab;
}

const PANEL_TABS = [
  { key: 'events', label: '活动中心' },
  { key: 'festivals', label: '节日抽奖' },
  { key: 'friends', label: '好友社交' },
  { key: 'chat', label: '频道私聊' },
  { key: 'lottery', label: '友情抽奖' },
] as const;

const ACTION_BUTTON = `inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg border border-gold-300/30 bg-white/[0.05] px-3 text-[12px] font-semibold text-mist-100 hover:border-gold-200/70 hover:bg-white/[0.09] disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`;
const CHIP = 'inline-flex items-center rounded-full border border-gold-300/20 bg-white/[0.05] px-2 py-1 text-[12px] text-mist-200';

function formatRawRewards(rewards: readonly Wp14bRawReward[]): string {
  if (rewards.length === 0) return '随机奖励';
  return rewards
    .slice(0, 4)
    .map((reward) => `${reward.label}×${reward.amount}`)
    .join('、');
}

function pushRewardToast(message: string): void {
  useUiStore.getState().pushToast({ tone: 'reward', title: '奖励已到账', message });
}

function refreshAfterPlayerState(result: { playerState?: PlayerStateResponse }): void {
  if (result.playerState) usePlayerStore.getState().applySnapshot(result.playerState);
}

function FriendCardView({
  card,
  busyKey,
  onAction,
}: {
  card: Wp14bFriendCard;
  busyKey: string | null;
  onAction: (key: string, action: () => Promise<void>) => void;
}) {
  const actionId = (name: string) => `${name}:${card.playerId}`;
  const disabled = busyKey !== null;
  return (
    <article
      className="rounded-xl border border-gold-300/15 bg-ink-950/35 p-3"
      data-testid={`wp14b-friend-${card.playerId}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate text-[14px] font-semibold text-gold-100">{card.name}</h4>
          <p className="mt-0.5 text-[12px] text-mist-300">
            Lv.{card.level} · 声望 {card.reputation} · 战力 {card.combatPower}
          </p>
        </div>
        <span className={CHIP}>{card.friend ? '好友' : card.online ? '在线' : '离线'}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {card.friend ? (
          <>
            {([1, 9, 99] as const).map((count) => (
              <button
                key={count}
                type="button"
                disabled={disabled}
                onClick={() =>
                  onAction(actionId(`flower${count}`), async () => {
                    const result = await wp14bSocialEventsApi.sendFlower({
                      targetPlayerId: card.playerId,
                      count,
                    });
                    refreshAfterPlayerState(result);
                    useUiStore.getState().pushToast({
                      tone: 'reward',
                      title: `送出 ${count} 朵玫瑰`,
                      message: result.broadcast.message,
                    });
                  })
                }
                className={ACTION_BUTTON}
              >
                <Heart size={14} aria-hidden="true" />
                送{count}朵
              </button>
            ))}
            {(
              [
                [
                  'visit',
                  '拜访',
                  async () => {
                    refreshAfterPlayerState(await wp14bSocialEventsApi.visit(card.playerId));
                  },
                ],
                [
                  'assist-monster',
                  '助战小妖',
                  async () => {
                    refreshAfterPlayerState(
                      await wp14bSocialEventsApi.assist({
                        targetPlayerId: card.playerId,
                        kind: 'MONSTER',
                      }),
                    );
                  },
                ],
                [
                  'assist-elite',
                  '助战老妖',
                  async () => {
                    refreshAfterPlayerState(
                      await wp14bSocialEventsApi.assist({
                        targetPlayerId: card.playerId,
                        kind: 'ELITE',
                      }),
                    );
                  },
                ],
                [
                  'assist-demon',
                  '助战魔头',
                  async () => {
                    refreshAfterPlayerState(
                      await wp14bSocialEventsApi.assist({
                        targetPlayerId: card.playerId,
                        kind: 'DEMON',
                      }),
                    );
                  },
                ],
                [
                  'assist-mutant',
                  '助战魔王',
                  async () => {
                    refreshAfterPlayerState(
                      await wp14bSocialEventsApi.assist({
                        targetPlayerId: card.playerId,
                        kind: 'MUTANT',
                      }),
                    );
                  },
                ],
                [
                  'stamina',
                  '送体力',
                  async () => {
                    refreshAfterPlayerState(await wp14bSocialEventsApi.giftStamina(card.playerId));
                  },
                ],
              ] as Array<[string, string, () => Promise<void>]>
            ).map(([key, label, action]) => (
              <button
                key={key}
                type="button"
                disabled={disabled}
                onClick={() => onAction(actionId(key), action)}
                className={ACTION_BUTTON}
              >
                {label}
              </button>
            ))}
          </>
        ) : null}
        {!card.following && !card.blocked ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onAction(actionId('follow'), async () => {
                await wp14bSocialEventsApi.follow(card.playerId);
              })
            }
            className={ACTION_BUTTON}
          >
            <UserPlus size={14} aria-hidden="true" />
            关注
          </button>
        ) : null}
        {card.following ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onAction(actionId('unfollow'), async () => {
                await wp14bSocialEventsApi.unfollow(card.playerId);
              })
            }
            className={ACTION_BUTTON}
          >
            取消关注
          </button>
        ) : null}
        {card.blocked ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onAction(actionId('unblock'), async () => {
                await wp14bSocialEventsApi.unblock(card.playerId);
              })
            }
            className={ACTION_BUTTON}
          >
            解除屏蔽
          </button>
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onAction(actionId('block'), async () => {
                await wp14bSocialEventsApi.block(card.playerId);
              })
            }
            className={ACTION_BUTTON}
          >
            屏蔽
          </button>
        )}
        {busyKey?.includes(card.playerId) ? (
          <span className="inline-flex min-h-[44px] items-center text-[12px] text-gold-200">处理中…</span>
        ) : null}
      </div>
    </article>
  );
}

function FriendsSection() {
  const [data, setData] = useState<SocialFriendsResponse | null>(null);
  const [view, setView] = useState<'friends' | 'following' | 'followers' | 'blocked' | 'discover'>(
    'friends',
  );
  const [targetId, setTargetId] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await wp14bSocialEventsApi.friends());
    } catch {
      // http layer already notifies
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runAction = (
    key: string,
    action: () => Promise<void>,
  ): void => {
    if (busyKey) return;
    setBusyKey(key);
    void action()
      .catch(() => undefined)
      .finally(() => {
        setBusyKey(null);
        void load();
      });
  };

  const cards =
    view === 'friends'
      ? data?.friends
      : view === 'following'
        ? data?.following
        : view === 'followers'
          ? data?.followers
          : view === 'blocked'
            ? data?.blocked
            : data?.directory;

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-3 overflow-y-auto p-3 md:grid-cols-[minmax(270px,0.78fr)_minmax(0,1.22fr)] md:overflow-hidden">
      <section className="flex min-h-0 flex-col rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
        <div className="flex items-center gap-2">
          <UsersRound size={18} className="text-gold-200" aria-hidden="true" />
          <h3 className="text-[16px] font-semibold text-gold-100">好友与关系</h3>
        </div>
        {data ? (
          <p className="mt-1 text-[12px] text-mist-300">
            声望 {data.self.reputation} · 好友 {data.friends.length} · 今日拜访 {data.daily.visits} · 送花{' '}
            {data.daily.flowersSent} · 收到协助 {data.daily.assistsReceived}
          </p>
        ) : (
          <p className="mt-1 text-[12px] text-mist-300">正在读取社交关系…</p>
        )}
        <div className="mt-3 flex gap-2">
          <input
            value={targetId}
            onChange={(event) => setTargetId(event.target.value.trim())}
            placeholder="输入玩家 ID 关注"
            className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-gold-300/20 bg-white/[0.04] px-3 text-[13px] text-mist-100 outline-none placeholder:text-mist-500 focus:border-gold-200/70"
          />
          <button
            type="button"
            className={ACTION_BUTTON}
            disabled={targetId.length === 0 || busyKey !== null}
            onClick={() =>
              runAction('follow-manual', async () => {
                await wp14bSocialEventsApi.follow(targetId);
                setTargetId('');
              })
            }
          >
            关注
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {(
            [
              ['friends', `好友 ${data?.friends.length ?? 0}`],
              ['following', `关注 ${data?.following.length ?? 0}`],
              ['followers', `粉丝 ${data?.followers.length ?? 0}`],
              ['blocked', `黑名单 ${data?.blocked.length ?? 0}`],
              ['discover', '发现玩家'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              className={`${ACTION_BUTTON} ${view === key ? 'border-gold-200 bg-gold-300/15 text-gold-100' : ''}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          <h4 className="text-[13px] font-semibold text-gold-200">好友动态</h4>
          <div className="mt-1 space-y-1.5">
            {(data?.events ?? []).slice(0, 6).map((event, index) => (
              <p
                key={`${event.createdAt}-${index}`}
                className="rounded-lg bg-white/[0.04] px-2 py-1.5 text-[12px] text-mist-300"
              >
                {event.message}
              </p>
            ))}
            {(!data || data.events.length === 0) && (
              <p className="text-[12px] text-mist-400">暂无好友动态。</p>
            )}
          </div>
          <h4 className="mt-3 text-[13px] font-semibold text-gold-200">最近送花</h4>
          <div className="mt-1 space-y-1.5">
            {(data?.recentFlowers ?? []).slice(0, 5).map((gift) => (
              <p key={gift.id} className="text-[12px] text-mist-300">
                {gift.senderName} → {gift.targetName}：{gift.count} 朵（声望 +{gift.reputation}）
              </p>
            ))}
          </div>
        </div>
      </section>

      <section className="flex min-h-0 flex-col rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[16px] font-semibold text-gold-100">
            {view === 'friends'
              ? '我的好友'
              : view === 'following'
                ? '我的关注'
                : view === 'followers'
                  ? '关注我的玩家'
                  : view === 'blocked'
                    ? '黑名单'
                    : '发现玩家'}
          </h3>
          <SealButton variant="secondary" onClick={() => void load()} className="px-3">
            <RefreshCw size={14} aria-hidden="true" />
            刷新
          </SealButton>
        </div>
        <div className="mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
          {(cards ?? []).map((card) => (
            <FriendCardView key={card.playerId} card={card} busyKey={busyKey} onAction={runAction} />
          ))}
          {data && (cards?.length ?? 0) === 0 ? (
            <p className="rounded-xl border border-dashed border-gold-300/20 p-5 text-center text-[13px] text-mist-300">
              当前列表为空。关注玩家 ID 或等待对方回关后成为好友。
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function ChatSection() {
  const selfId = usePlayerStore((state) => state.snapshot?.player.id);
  const [channels, setChannels] = useState<ChatChannelsResponse | null>(null);
  const [friends, setFriends] = useState<Wp14bFriendCard[]>([]);
  const [channel, setChannel] = useState<Wp14bChatChannel>('world');
  const [targetId, setTargetId] = useState('');
  const [messages, setMessages] = useState<ChatMessagesResponse | null>(null);
  const [content, setContent] = useState('');
  const [emoteId, setEmoteId] = useState<number | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const loadMessages = useCallback(
    async (nextChannel = channel, nextTarget = targetId) => {
      const needsTarget = nextChannel === 'friend' || nextChannel === 'private';
      if (needsTarget && nextTarget.length === 0) {
        setMessages({ channel: nextChannel, targetPlayerId: null, messages: [] });
        return;
      }
      try {
        setMessages(
          await wp14bSocialEventsApi.chatMessages(
            nextChannel,
            needsTarget ? nextTarget : undefined,
          ),
        );
      } catch {
        setMessages(null);
      }
    },
    [channel, targetId],
  );

  useEffect(() => {
    void Promise.all([wp14bSocialEventsApi.chatChannels(), wp14bSocialEventsApi.friends()])
      .then(([channelData, social]) => {
        setChannels(channelData);
        setFriends(social.friends);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void loadMessages(channel, targetId);
  }, [channel, targetId, loadMessages]);

  const selectedRule = channels?.channels.find((entry) => entry.key === channel);
  const emoteLabel = (id: number) => channels?.emotes.find((emote) => emote.id === id)?.label ?? `#${id}`;
  const decorate = (text: string) =>
    text.replace(/\[emote:(\d+)\]/g, (_match, rawId: string) => `[${emoteLabel(Number(rawId))}]`);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (busy || !selectedRule?.postable) return;
    if ((selectedRule.requiresTarget && !targetId) || (content.trim().length === 0 && emoteId === undefined)) {
      return;
    }
    setBusy(true);
    try {
      const result = await wp14bSocialEventsApi.sendChat({
        channel,
        ...(selectedRule.requiresTarget ? { targetPlayerId: targetId } : {}),
        ...(content.trim().length > 0 ? { content: content.trim() } : {}),
        ...(emoteId !== undefined ? { emoteId } : {}),
      });
      setMessages((previous) => ({
        channel,
        targetPlayerId: result.message.targetPlayerId,
        messages: [...(previous?.messages ?? []), result.message],
      }));
      setContent('');
      setEmoteId(undefined);
    } catch {
      // http layer already notifies
    } finally {
      setBusy(false);
    }
  };

  const reportMessage = async (senderPlayerId: string, messageId: number) => {
    if (busy) return;
    setBusy(true);
    try {
      await wp14bSocialEventsApi.reportChat({
        targetPlayerId: senderPlayerId,
        messageId,
        reason: '不当聊天内容',
      });
      useUiStore.getState().pushToast({ tone: 'success', title: '举报已记录' });
    } catch {
      // http layer already notifies
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {(channels?.channels ?? []).map((entry) => (
          <button
            key={entry.key}
            type="button"
            onClick={() => setChannel(entry.key)}
            className={`${ACTION_BUTTON} ${channel === entry.key ? 'border-gold-200 bg-gold-300/15 text-gold-100' : ''}`}
          >
            {entry.desc}
            {entry.readOnly ? '（只读）' : ''}
          </button>
        ))}
        <button type="button" className={ACTION_BUTTON} onClick={() => void loadMessages()}>
          <RefreshCw size={14} aria-hidden="true" />
          刷新
        </button>
      </div>
      {(selectedRule?.requiresTarget ?? false) ? (
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={targetId}
            onChange={(event) => setTargetId(event.target.value.trim())}
            placeholder="目标玩家 ID"
            className="min-h-[44px] min-w-[180px] flex-1 rounded-lg border border-gold-300/20 bg-white/[0.04] px-3 text-[13px] text-mist-100 outline-none placeholder:text-mist-500 focus:border-gold-200/70"
          />
          {friends.slice(0, 6).map((friend) => (
            <button
              key={friend.playerId}
              type="button"
              onClick={() => setTargetId(friend.playerId)}
              className={`${ACTION_BUTTON} ${targetId === friend.playerId ? 'border-gold-200 text-gold-100' : ''}`}
            >
              {friend.name}
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden md:grid-cols-[minmax(0,1fr)_240px]">
        <section className="flex min-h-0 flex-col rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold text-gold-100">
              {selectedRule?.desc ?? '频道'} · 最近消息
            </h3>
            {messages && (
              <span className="text-[12px] text-mist-400">{messages.messages.length} 条</span>
            )}
          </div>
          <div className="mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1" data-testid="wp14b-chat-log">
            {(messages?.messages ?? []).map((message) => (
              <article key={message.id} className="rounded-xl bg-white/[0.045] px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[13px] font-semibold text-gold-200">
                    {message.senderName}
                  </span>
                  <div className="flex items-center gap-2">
                    <time className="text-[12px] tabular-nums text-mist-500">
                      {formatTimeOfDay(message.createdAt)}
                    </time>
                    {message.senderPlayerId !== selfId && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void reportMessage(message.senderPlayerId, message.id)}
                        className="min-h-[32px] text-[12px] text-cinnabar-300 hover:text-cinnabar-200"
                      >
                        举报
                      </button>
                    )}
                  </div>
                </div>
                <p className="mt-1 break-words text-[13px] leading-5 text-mist-100">
                  {decorate(message.content)}
                </p>
              </article>
            ))}
            {(!messages || messages.messages.length === 0) && (
              <p className="flex min-h-[140px] items-center justify-center text-center text-[13px] text-mist-300">
                {selectedRule?.requiresTarget && !targetId
                  ? '选择或输入目标玩家后读取私聊记录。'
                  : '当前频道暂无消息。'}
              </p>
            )}
          </div>
          {selectedRule?.postable ? (
            <form onSubmit={(event) => void submit(event)} className="mt-3 flex items-end gap-2">
              <input
                value={content}
                onChange={(event) => setContent(event.target.value)}
                maxLength={channels?.limits.maxLength ?? 200}
                placeholder="输入聊天内容（表情码可单独发送）"
                className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-gold-300/20 bg-white/[0.04] px-3 text-[13px] text-mist-100 outline-none placeholder:text-mist-500 focus:border-gold-200/70"
              />
              <SealButton
                type="submit"
                variant="secondary"
                loading={busy}
                disabled={busy || (content.trim().length === 0 && emoteId === undefined)}
                className="shrink-0"
              >
                <Send size={15} aria-hidden="true" />
                发送
              </SealButton>
            </form>
          ) : (
            <p className="mt-2 text-[12px] text-mist-400">系统频道由服务端发布公告，仅支持读取。</p>
          )}
        </section>

        <aside className="flex min-h-0 flex-col rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
          <div className="flex items-center gap-2">
            <MessageCircle size={16} className="text-gold-200" aria-hidden="true" />
            <h3 className="text-[14px] font-semibold text-gold-100">表情码</h3>
          </div>
          <p className="mt-1 text-[12px] text-mist-400">
            限频：{channels?.limits.maxMessagesPerMinute ?? '-'} 条/分钟 · 间隔{' '}
            {Math.ceil((channels?.limits.minIntervalMs ?? 0) / 1000)} 秒
          </p>
          <div className="mt-2 grid min-h-0 flex-1 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
            {(channels?.emotes ?? []).map((emote) => (
              <button
                key={emote.id}
                type="button"
                onClick={() => setEmoteId(emoteId === emote.id ? undefined : emote.id)}
                className={`${ACTION_BUTTON} ${emoteId === emote.id ? 'border-gold-200 bg-gold-300/15 text-gold-100' : ''}`}
              >
                {emote.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[12px] text-mist-400">
            全部消息由服务端校验频道权限、黑名单与表情码。
          </p>
        </aside>
      </div>
    </div>
  );
}

function LotterySection() {
  const [state, setState] = useState<FriendLotteryStateResponse | null>(null);
  const [draws, setDraws] = useState<FriendLotteryDrawResponse | null>(null);
  const [chest, setChest] = useState<FriendLotteryChestOpenResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await wp14bSocialEventsApi.friendLottery());
    } catch {
      // http layer already notifies
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const draw = async (count: 1 | 5 | 10) => {
    if (busy) return;
    setBusy(`draw:${count}`);
    try {
      const result = await wp14bSocialEventsApi.drawFriendLottery({ count });
      setDraws(result);
      setChest(null);
      refreshAfterPlayerState(result);
      pushRewardToast(`友情抽奖 ${count} 次完成，友情经验 +${result.friendExpGained}`);
      await load();
    } catch {
      // http layer already notifies
    } finally {
      setBusy(null);
    }
  };

  const openChest = async () => {
    if (busy) return;
    setBusy('chest');
    try {
      const result = await wp14bSocialEventsApi.openFriendChest();
      setChest(result);
      setDraws(null);
      refreshAfterPlayerState(result);
      pushRewardToast(`开启友情宝箱·奖池 Lv.${result.poolLevel}，获得 ${formatRawRewards(result.result.rawRewards)}`);
      await load();
    } catch {
      // http layer already notifies
    } finally {
      setBusy(null);
    }
  };

  const chestWeights =
    state?.chestTiers.find((entry) => entry.level === state.chestLevel)?.weights ?? [];
  const chestWeightTotal = chestWeights.reduce((sum, weight) => sum + weight, 0);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-3">
          <p className="text-[12px] text-mist-300">当前友情点</p>
          <p className="mt-1 font-display text-[28px] font-bold text-gold-100">
            {state?.friendship ?? 0}
            <span className="ml-1 text-[14px] text-mist-300">/ {state?.friendshipCap ?? 50}</span>
          </p>
        </div>
        <div className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-3">
          <p className="text-[12px] text-mist-300">友情奖池等级</p>
          <p className="mt-1 font-display text-[28px] font-bold text-gold-100">Lv.{state?.level ?? 1}</p>
          <p className="text-[12px] text-mist-400">
            经验 {state?.friendExp ?? 0} · 下一档 {state?.nextLevelExp ?? '已满级'}
          </p>
        </div>
        <div className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-3">
          <p className="text-[12px] text-mist-300">友情宝箱</p>
          <p className="mt-1 font-display text-[28px] font-bold text-gold-100">
            {state?.chestLevel ?? 1} 级
          </p>
          <p className="text-[12px] text-mist-400">
            当前需求 {state?.chestNeed ?? 10} · 下一档 {state?.nextChestNeed ?? '已满级'}
          </p>
          {chestWeightTotal > 0 && (
            <p className="mt-1 text-[12px] text-mist-400">
              开箱概率{' '}
              {chestWeights
                .map((weight, index) => `Lv.${index + 1} ${Math.round((weight / chestWeightTotal) * 100)}%`)
                .join(' · ')}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <SealButton
          variant="secondary"
          loading={busy === 'draw:1'}
          disabled={busy !== null || (state?.drawsAvailable ?? 0) < 1}
          onClick={() => void draw(1)}
        >
          抽奖 1 次（{state?.drawCost ?? 10} 友情点）
        </SealButton>
        <SealButton
          variant="secondary"
          loading={busy === 'draw:5'}
          disabled={busy !== null || (state?.drawsAvailable ?? 0) < 5}
          onClick={() => void draw(5)}
        >
          五连抽（{(state?.drawCost ?? 10) * 5} 友情点）
        </SealButton>
        <SealButton
          loading={busy === 'chest'}
          disabled={busy !== null || (state?.friendship ?? 0) < (state?.chestNeed ?? 10)}
          onClick={() => void openChest()}
        >
          <Sparkles size={15} aria-hidden="true" />
          开启宝箱（{state?.chestNeed ?? 10} 友情点）
        </SealButton>
        <button type="button" className={ACTION_BUTTON} onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" />
          刷新
        </button>
      </div>

      {chest && (
        <section className="rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
          <h3 className="text-[15px] font-semibold text-gold-100">本次开箱结果</h3>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <article className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2">
              <span className="text-[13px] text-mist-100">
                {formatRawRewards(chest.result.rawRewards)}
              </span>
              <span className="shrink-0 text-[12px] text-gold-200">
                宝箱 {chest.tierId} 级 · Lv.{chest.result.level} · 品质 {chest.result.quality}
              </span>
            </article>
          </div>
        </section>
      )}

      <section className="min-h-[150px] rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
        <h3 className="text-[15px] font-semibold text-gold-100">本次抽奖结果</h3>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {(draws?.results ?? []).map((result, index) => (
            <article
              key={`${result.itemId}-${index}`}
              className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2"
            >
              <span className="text-[13px] text-mist-100">
                {formatRawRewards(result.rawRewards)}
              </span>
              <span className="shrink-0 text-[12px] text-gold-200">
                Lv.{result.level} · 品质 {result.quality}
              </span>
            </article>
          ))}
          {!draws && !chest && (
            <p className="text-[13px] text-mist-300">
              每日最多 10 次，消耗友情点必得奖池奖励；友情经验提升奖池等级；开启友情宝箱消耗当前档位友情点，按原版权重随机抽取 1–5 级奖池奖励。
            </p>
          )}
        </div>
      </section>

      {state && (
        <section className="rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
          <h3 className="text-[15px] font-semibold text-gold-100">奖池等级里程</h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {state.levels.map((entry) => (
              <span key={entry.level} className={CHIP}>
                Lv.{entry.level} · {entry.expRequired} 经验
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function groupEventKey(eventKey: string): string {
  if (eventKey.startsWith('seven-days')) return '七日登录';
  if (eventKey.startsWith('newbie')) return '新手成长';
  if (eventKey.startsWith('level')) return '等级礼';
  if (eventKey.startsWith('day') || eventKey.startsWith('everyday')) return '累计登录';
  if (eventKey.startsWith('online')) return '在线奖励';
  if (eventKey.startsWith('weekend')) return '周末活动';
  if (eventKey.startsWith('return')) return '回流礼';
  if (eventKey.startsWith('newyear')) return '新年活动';
  if (eventKey.startsWith('register')) return '注册活动';
  if (eventKey.startsWith('checkin')) return '签到奖励';
  return '非支付福利';
}

function EventsSection() {
  const [state, setState] = useState<EventStateResponse | null>(null);
  const [onlyClaimable, setOnlyClaimable] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await wp14bSocialEventsApi.eventState());
    } catch {
      // http layer already notifies
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const claimOffer = async (offer: Wp14bEventOffer) => {
    if (busy) return;
    setBusy(`${offer.eventKey}:${offer.slotKey}`);
    try {
      const result = await claimEventOffer(offer);
      refreshAfterPlayerState(result);
      pushRewardToast(result.message);
      await load();
    } catch {
      // http layer already notifies
    } finally {
      setBusy(null);
    }
  };

  const claimRanking = async (entry: Wp14bRankingEntry) => {
    if (busy) return;
    setBusy(`ranking:${entry.rankingType}`);
    try {
      const result = await claimRankingEntry(entry);
      refreshAfterPlayerState(result);
      pushRewardToast(result.message);
      await load();
    } catch {
      // http layer already notifies
    } finally {
      setBusy(null);
    }
  };

  const offers = (state?.offers ?? []).filter((offer) => !onlyClaimable || offer.claimable);
  const grouped = new Map<string, Wp14bEventOffer[]>();
  for (const offer of offers) {
    const key = groupEventKey(offer.eventKey);
    const list = grouped.get(key);
    if (list) list.push(offer);
    else grouped.set(key, [offer]);
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-hidden p-3">
      <section className="rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays size={18} className="text-gold-200" aria-hidden="true" />
            <h3 className="text-[16px] font-semibold text-gold-100">服务端时钟与活动窗口</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOnlyClaimable((value) => !value)}
              className={`${ACTION_BUTTON} ${onlyClaimable ? 'border-gold-200 bg-gold-300/15 text-gold-100' : ''}`}
            >
              {onlyClaimable ? '仅看可领' : '查看全部'}
            </button>
            <button type="button" className={ACTION_BUTTON} onClick={() => void load()}>
              <RefreshCw size={14} aria-hidden="true" />
              刷新
            </button>
          </div>
        </div>
        {state ? (
          <>
            <p className="mt-1 text-[12px] text-mist-300">
              当前时间 {formatDateTime(state.serverTime)} · 第{' '}
              {state.weekIndex} 周 · 注册第 {state.elapsedDays + 1} 天
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {state.windows.map((window) => (
                <span
                  key={window.key}
                  className={`${CHIP} ${window.open ? 'border-jade-300/60 text-jade-200' : ''}`}
                >
                  {window.label} · {window.open ? '开放中' : '未开放'}
                </span>
              ))}
              <span className={CHIP}>封魔季奖励 +{state.multipliers.sealDevilRewardPct}%</span>
              <span className={CHIP}>周年倍率 ×{state.multipliers.anniversary}</span>
            </div>
          </>
        ) : (
          <p className="mt-1 text-[12px] text-mist-300">正在读取活动状态…</p>
        )}
      </section>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden lg:grid-cols-[minmax(0,1.5fr)_minmax(250px,0.8fr)]">
        <section className="flex min-h-0 flex-col rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
          <div className="flex items-center gap-2">
            <Gift size={17} className="text-gold-200" aria-hidden="true" />
            <h3 className="text-[15px] font-semibold text-gold-100">活动一览</h3>
          </div>
          <div className="mt-2 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
            {[...grouped.entries()].map(([group, list]) => (
              <div key={group}>
                <h4 className="sticky top-0 z-10 bg-ink-950/90 py-1 text-[13px] font-semibold text-gold-200">
                  {group}
                </h4>
                <div className="space-y-1.5">
                  {list.map((offer) => {
                    const key = `${offer.eventKey}:${offer.slotKey}`;
                    return (
                      <article
                        key={key}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.04] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-mist-100">
                            {offer.title}
                          </p>
                          <p className="truncate text-[12px] text-mist-400">
                            {offer.description} · {formatRawRewards(offer.rawRewards)}
                            {offer.reason ? ` · ${offer.reason}` : ''}
                          </p>
                        </div>
                        {offer.claimed ? (
                          <span className="inline-flex shrink-0 items-center gap-1 text-[12px] text-jade-300">
                            <Check size={14} aria-hidden="true" />
                            已领
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={!offer.claimable || busy !== null}
                            onClick={() => void claimOffer(offer)}
                            className={`${ACTION_BUTTON} shrink-0`}
                          >
                            {busy === key ? '领取中' : '领取'}
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
            {state && offers.length === 0 && (
              <p className="py-8 text-center text-[13px] text-mist-300">当前没有符合条件的活动奖励。</p>
            )}
          </div>
        </section>

        <section className="flex min-h-0 flex-col rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
          <div className="flex items-center gap-2">
            <Trophy size={17} className="text-gold-200" aria-hidden="true" />
            <h3 className="text-[15px] font-semibold text-gold-100">每日排行结算</h3>
          </div>
          <p className="mt-1 text-[12px] text-mist-400">按服务端玩家数据实时排名，前 20 名发放邮件回执。</p>
          <div className="mt-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
            {(state?.rankings ?? []).map((entry) => (
              <article
                key={entry.rankingType}
                className="rounded-xl border border-white/5 bg-white/[0.04] px-3 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[13px] font-semibold text-mist-100">
                    {entry.name}
                  </span>
                  <span className="shrink-0 text-[12px] text-gold-200">
                    {entry.rank ? `第 ${entry.rank} 名` : entry.available ? '未上榜' : '未开放'}
                  </span>
                </div>
                <p className="text-[12px] text-mist-400">
                  分数 {entry.score} / 门槛 {entry.requirement} · 奖励 {entry.award ?? '-'}
                  {entry.reason ? ` · ${entry.reason}` : ''}
                </p>
                <div className="mt-1 flex justify-end">
                  {entry.claimed ? (
                    <span className="text-[12px] text-jade-300">已结算</span>
                  ) : (
                    <button
                      type="button"
                      disabled={!entry.claimable || busy !== null}
                      onClick={() => void claimRanking(entry)}
                      className={ACTION_BUTTON}
                    >
                      {busy === `ranking:${entry.rankingType}` ? '结算中' : '领取结算'}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export function Wp14bSocialEventsPanel({ initialTab = 'events' }: Wp14bSocialEventsPanelProps) {
  const closeModal = useUiStore((state) => state.closeModal);
  const [tab, setTab] = useState<Wp14bPanelTab>(initialTab);

  return (
    <div className="h-full min-h-0 w-full bg-[radial-gradient(ellipse_at_50%_5%,rgba(242,213,143,0.14),rgba(9,17,32,0.95)_55%,rgba(5,11,24,0.98))] backdrop-blur-md">
      <StageShell
        title="仙缘社交 · 活动中心"
        subtitle="好友送花 · 频道私聊 · 友情抽奖 · 长线活动"
        tabs={PANEL_TABS.map((entry) => ({ ...entry }))}
        activeTab={tab}
        onTabChange={(key) => setTab(key as Wp14bPanelTab)}
        onClose={() => closeModal()}
        resources={
          <span className="flex items-center gap-1 text-[12px] text-gold-100">
            <Heart size={14} aria-hidden="true" />
            仙缘聚会
          </span>
        }
        className="[&_button]:min-h-[44px]"
      >
        {tab === 'friends' ? <FriendsSection /> : null}
        {tab === 'chat' ? <ChatSection /> : null}
        {tab === 'lottery' ? <LotterySection /> : null}
        {tab === 'events' ? <EventsSection /> : null}
        {tab === 'festivals' ? <FestivalEventsPanel /> : null}
      </StageShell>
    </div>
  );
}
