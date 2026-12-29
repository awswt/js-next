import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { MessageCircle, RefreshCw, Send } from 'lucide-react';
import type { P97CreationAnnouncement, P97CreationWelcomeResponse } from '@js/shared';
import { formatTimeOfDay } from '../../lib/format';
import { playerApi } from '../../net/http';
import { wp15SocialApi } from '../../net/wp15-social-api';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useSocialStore } from '../../stores/social-store';
import { useUiStore } from '../../stores/ui-store';
import { FloatingDrawer, SealButton } from '../kit';
import { ChatBattleReportCard } from '../wave7/ChatBattleReportCard';
import { openReportReplay } from './wp15/Wp15Shared';

export interface ChatDrawerProps {
  open: boolean;
  onClose: () => void;
}

export interface ChatAnnouncementIdentityInput {
  isAuthenticated: boolean;
  authUserId: string | null;
  authPlayerId: string | null;
  snapshotPlayerId: string | null;
  playerName: string | null;
}

export interface ChatAnnouncementIdentity {
  key: string;
  authUserId: string;
  playerId: string;
  playerName: string;
}

/**
 * 只有认证身份与玩家快照指向同一角色时才允许拉取/展示创建播报，
 * 避免账号切换的中间态把新 token 与旧角色名拼在一起。
 */
export function resolveChatAnnouncementIdentity(
  input: ChatAnnouncementIdentityInput,
): ChatAnnouncementIdentity | null {
  if (
    !input.isAuthenticated ||
    !input.authUserId ||
    !input.authPlayerId ||
    !input.snapshotPlayerId ||
    input.authPlayerId !== input.snapshotPlayerId ||
    !input.playerName
  ) {
    return null;
  }
  return {
    key: JSON.stringify([input.authUserId, input.authPlayerId, input.playerName]),
    authUserId: input.authUserId,
    playerId: input.authPlayerId,
    playerName: input.playerName,
  };
}

export function creationWelcomeMatchesIdentity(
  identity: ChatAnnouncementIdentity,
  response: Pick<P97CreationWelcomeResponse, 'playerId' | 'playerName'>,
): boolean {
  return response.playerId === identity.playerId && response.playerName === identity.playerName;
}

function formatChatTime(timestamp: number): string {
  return formatTimeOfDay(timestamp);
}

export function ChatDrawer({ open, onClose }: ChatDrawerProps) {
  const messages = useSocialStore((state) => state.messages);
  const loaded = useSocialStore((state) => state.loaded);
  const loading = useSocialStore((state) => state.loading);
  const sending = useSocialStore((state) => state.sending);
  const historyStatus = useSocialStore((state) => state.historyStatus);
  const historyError = useSocialStore((state) => state.historyError);
  const fetchHistory = useSocialStore((state) => state.fetchHistory);
  const retryHistory = useSocialStore((state) => state.retryHistory);
  const sendChat = useSocialStore((state) => state.sendChat);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const authUserId = useAuthStore((state) => state.user?.id ?? null);
  const authPlayerId = useAuthStore((state) => state.playerId);
  const snapshotPlayerId = usePlayerStore((state) => state.snapshot?.player.id ?? null);
  const playerName = usePlayerStore((state) => state.snapshot?.player.name ?? null);
  const [text, setText] = useState('');
  const [announcements, setAnnouncements] = useState<P97CreationAnnouncement[]>([]);
  const listNodeRef = useRef<HTMLDivElement | null>(null);
  const fetchAttemptedRef = useRef(false);
  const announcementIdentity = useMemo(
    () =>
      resolveChatAnnouncementIdentity({
        isAuthenticated,
        authUserId,
        authPlayerId,
        snapshotPlayerId,
        playerName,
      }),
    [authPlayerId, authUserId, isAuthenticated, playerName, snapshotPlayerId],
  );

  const scrollToLatest = useCallback((node: HTMLDivElement | null) => {
    const scroller = node?.parentElement;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, []);

  const listCallbackRef = useCallback(
    (node: HTMLDivElement | null) => {
      listNodeRef.current = node;
      if (node) {
        scrollToLatest(node);
        window.requestAnimationFrame(() => scrollToLatest(node));
      }
    },
    [scrollToLatest],
  );

  useEffect(() => {
    if (!open) {
      fetchAttemptedRef.current = false;
      return;
    }
    if (loaded || loading || fetchAttemptedRef.current) return;
    fetchAttemptedRef.current = true;
    void fetchHistory();
  }, [fetchHistory, loaded, loading, open]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      scrollToLatest(listNodeRef.current);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [messages, open, scrollToLatest]);

  useEffect(() => {
    let active = true;
    setAnnouncements((current) => (current.length === 0 ? current : []));
    if (!open || !announcementIdentity) {
      return () => {
        active = false;
      };
    }
    void playerApi
      .welcomeEvent()
      .then((result) => {
        if (
          active &&
          creationWelcomeMatchesIdentity(announcementIdentity, result)
        ) {
          setAnnouncements(result.announcements);
        }
      })
      .catch(() => {
        // 欢迎播报加载失败不阻断聊天与既有消息展示。
      });
    return () => {
      active = false;
    };
  }, [announcementIdentity, open]);

  const submitChat = (event?: FormEvent) => {
    event?.preventDefault();
    const content = text.trim();
    if (!content || sending) return;
    if (sendChat(content)) setText('');
  };

  // ref: PHASE-7-TASK-LIST §四 T7-C1 7.C：聊天战报卡片点击观看回放（带分享 token）
  const watchChatReport = async (reportId: string, token: string) => {
    try {
      const response = await wp15SocialApi.viewReport(reportId, token);
      if (response.status === 'OK' && response.report) {
        openReportReplay(response.report, {
          won: response.report.summary.winnerSide === 'PLAYER',
          title: '好友分享的战报',
          opponentName: '对手',
        });
      } else {
        useUiStore.getState().pushToast({
          tone: 'info',
          title: response.status === 'EXPIRED' ? '分享链接已过期' : '战报无法回放',
          message: response.message || '战报不存在',
        });
      }
    } catch {
      useUiStore.getState().pushToast({ tone: 'error', title: '战报不存在', message: '链接已失效或战报不可观看' });
    }
  };

  return (
    <FloatingDrawer
      open={open}
      side="left"
      title="世界聊天"
      width={340}
      onClose={onClose}
      footer={
        <form onSubmit={submitChat} className="flex items-end gap-2">
          <label htmlFor="hud-world-chat-input" className="sr-only">
            输入世界聊天内容
          </label>
          <textarea
            id="hud-world-chat-input"
            value={text}
            rows={1}
            maxLength={200}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submitChat();
              }
            }}
            placeholder="输入聊天内容…"
            className="thin-scroll min-h-[44px] min-w-0 flex-1 resize-none border-b border-gold-300/30 bg-transparent px-2 py-2 text-[14px] leading-[20px] text-mist-100 outline-none placeholder:text-mist-500 focus-visible:border-gold-200/70 focus-visible:bg-white/[0.04]"
          />
          <SealButton
            type="submit"
            variant="secondary"
            loading={sending}
            loadingLabel="发送中"
            disabled={sending || text.trim().length === 0}
            className="shrink-0"
          >
            <Send size={16} aria-hidden="true" />
            发送
          </SealButton>
        </form>
      }
    >
      {announcements.length > 0 ? (
        <section
          aria-label="系统播报"
          data-testid="chat-system-announcements"
          className="mb-3 rounded-xl border border-jade-400/25 bg-jade-500/10 p-2.5"
        >
          <div className="mb-1 flex items-center gap-1.5 text-[12px] font-semibold text-jade-200">
            <span className="rounded-full border border-jade-400/35 px-1.5 py-0.5 text-[12px]">
              系统
            </span>
            创角播报
          </div>
          <div className="space-y-1">
            {announcements.map((announcement) => (
              <p
                key={announcement.eventId}
                className="break-words text-[12px] leading-5 text-mist-200"
              >
                {announcement.segments.map((segment, index) => (
                  <span
                    key={`${announcement.eventId}-${index}`}
                    style={segment.color ? { color: segment.color } : undefined}
                  >
                    {segment.text}
                  </span>
                ))}
              </p>
            ))}
          </div>
        </section>
      ) : null}
      {!loaded && loading ? (
        <div className="flex min-h-40 items-center justify-center text-[12px] text-mist-300">
          正在连接世界频道…
        </div>
      ) : historyStatus === 'error' && messages.length === 0 ? (
        <div className="flex min-h-40 flex-col items-center justify-center gap-3 text-center text-mist-300">
          <p className="text-[13px] text-cinnabar-400">
            {historyError ?? '历史消息加载失败，请检查灵脉连接后重试。'}
          </p>
          <SealButton
            variant="secondary"
            loading={loading}
            onClick={() => void retryHistory()}
            className="px-4"
          >
            <RefreshCw size={15} aria-hidden="true" />
            重试加载
          </SealButton>
        </div>
      ) : messages.length === 0 ? (
        <div className="flex min-h-40 flex-col items-center justify-center gap-2 text-center text-mist-300">
          <MessageCircle size={22} className="text-gold-200/80" aria-hidden="true" />
          <p className="text-[14px]">世界频道还很安静，来说第一句话吧。</p>
        </div>
      ) : (
        <div
          ref={listCallbackRef}
          role="log"
          aria-live="polite"
          aria-label="世界频道消息"
          className="-mr-2 space-y-1 pr-2"
        >
          {messages.map((message) => (
            <article
              key={message.id}
              className="relative py-2 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-gradient-to-r after:from-transparent after:via-gold-300/20 after:to-transparent"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[12px] font-semibold text-gold-200">
                  {message.senderName}
                </span>
                <time className="shrink-0 text-[12px] tabular-nums text-mist-500">
                  {formatChatTime(message.createdAt)}
                </time>
              </div>
              <p className="mt-0.5 break-words text-[14px] leading-5 text-mist-100">
                {message.content}
              </p>
              {message.battleReport ? (
                <ChatBattleReportCard
                  card={message.battleReport}
                  onWatch={(reportId, token) => void watchChatReport(reportId, token)}
                />
              ) : null}
            </article>
          ))}
        </div>
      )}
    </FloatingDrawer>
  );
}
