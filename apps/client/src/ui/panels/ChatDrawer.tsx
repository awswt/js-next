import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { MessageCircle, RefreshCw, Send } from 'lucide-react';
import { useSocialStore } from '../../stores/social-store';
import { FloatingDrawer, SealButton } from '../kit';

export interface ChatDrawerProps {
  open: boolean;
  onClose: () => void;
}

function formatChatTime(timestamp: number): string {
  const date = new Date(timestamp);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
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
  const [text, setText] = useState('');
  const listNodeRef = useRef<HTMLDivElement | null>(null);
  const fetchAttemptedRef = useRef(false);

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

  const submitChat = (event?: FormEvent) => {
    event?.preventDefault();
    const content = text.trim();
    if (!content || sending) return;
    if (sendChat(content)) setText('');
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
            </article>
          ))}
        </div>
      )}
    </FloatingDrawer>
  );
}
