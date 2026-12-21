import { create } from 'zustand';
import type { ChatMessageState, WsServerMessage } from '@js/shared';
import { phase5Api } from '../net/phase5-api';
import { sendGameMessage } from '../net/socket-bridge';
import { useUiStore } from './ui-store';

const MAX_MESSAGES = 100;
const DEFAULT_HISTORY_ERROR = '世界频道暂时无法连接，请稍后重试';

export type ChatHistoryStatus = 'idle' | 'loading' | 'ready' | 'error';

function resolveHistoryError(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message.trim();
  return DEFAULT_HISTORY_ERROR;
}

interface SocialStoreState {
  messages: ChatMessageState[];
  loaded: boolean;
  loading: boolean;
  sending: boolean;
  historyStatus: ChatHistoryStatus;
  historyError: string | null;
  /** 从权威服务端拉取最近世界频道历史消息 */
  fetchHistory: () => Promise<void>;
  /** 历史消息加载失败后的重试入口 */
  retryHistory: () => Promise<void>;
  /** 通过 WS 发送世界频道消息（服务端负责敏感词/长度/限流校验） */
  sendChat: (content: string) => boolean;
  /** App WS 分发入口：仅处理 chat:message */
  handleWsMessage: (message: WsServerMessage) => void;
}

export const useSocialStore = create<SocialStoreState>()((set, get) => ({
  messages: [],
  loaded: false,
  loading: false,
  sending: false,
  historyStatus: 'idle',
  historyError: null,

  fetchHistory: async () => {
    if (get().loading) return;
    set({ loading: true, historyStatus: 'loading', historyError: null });
    try {
      const response = await phase5Api.chatHistory();
      set({
        messages: response.messages.slice(-MAX_MESSAGES),
        loaded: true,
        historyStatus: 'ready',
        historyError: null,
      });
    } catch (error) {
      set({ historyStatus: 'error', historyError: resolveHistoryError(error) });
    } finally {
      set({ loading: false });
    }
  },

  retryHistory: async () => {
    if (get().loading) return;
    await get().fetchHistory();
  },

  sendChat: (content) => {
    const text = content.trim();
    if (text.length === 0) return false;
    const ok = sendGameMessage({ type: 'chat:send', content: text });
    if (!ok) {
      useUiStore.getState().pushToast({
        tone: 'error',
        title: '灵脉连接中',
        message: '世界频道需要在线连接，请稍候片刻再发送',
      });
    }
    return ok;
  },

  handleWsMessage: (message) => {
    if (message.type !== 'chat:message') return;
    set((state) => {
      if (state.messages.some((item) => item.id === message.message.id)) return state;
      return { messages: [...state.messages, message.message].slice(-MAX_MESSAGES) };
    });
  },
}));
