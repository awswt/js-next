import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatTimeOfDay } from '../../../lib/format';
import { MessageCircle, RefreshCw, Send } from 'lucide-react';
import type {
  ChatChannelsResponse,
  ChatMessagesResponse,
  Wp14bChatChannel,
  Wp14bFriendCard,
} from '@js/shared';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { wp14bSocialEventsApi } from '../../../net/wp14b-social-events-api';
import { SealButton } from '../../kit';
import { ACTION_BUTTON } from './social-shared';

export function ChatSection() {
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
