import { create } from 'zustand';
import type {
  PvpMatchResult,
  PvpRoomView,
  WsServerMessage,
} from '@js/shared';
import { isGameSocketConnected, sendGameMessage } from '../net/socket-bridge';
import { useUiStore } from './ui-store';

export type PvpQueueStatus = 'IDLE' | 'QUEUED' | 'MATCHED';

interface PvpStoreState {
  phase: 'idle' | 'lobby' | 'searching' | 'room' | 'result';
  queueStatus: PvpQueueStatus;
  searchingCount: number;
  room: PvpRoomView | null;
  result: PvpMatchResult | null;
  error: string | null;
  /** 最近一次提交的盲选阵容 */
  lastSubmitted: Array<{ slot: number; heroId: string }> | null;
  joinQueue: () => boolean;
  leaveQueue: () => void;
  createRoom: () => boolean;
  joinRoom: (code: string) => boolean;
  leaveRoom: () => void;
  submitFormation: (formation: Array<{ slot: number; heroId: string }>) => boolean;
  clearResult: () => void;
  reset: () => void;
  handleWsMessage: (message: WsServerMessage) => void;
}

function requireOnline(): boolean {
  const ok = isGameSocketConnected();
  if (!ok) {
    useUiStore.getState().pushToast({
      tone: 'error',
      title: '灵脉连接中',
      message: '实时对战需要在线连接，请稍候片刻再试',
    });
  }
  return ok;
}

export const usePvpStore = create<PvpStoreState>()((set, get) => ({
  phase: 'idle',
  queueStatus: 'IDLE',
  searchingCount: 0,
  room: null,
  result: null,
  error: null,
  lastSubmitted: null,

  joinQueue: () => {
    if (!requireOnline()) return false;
    set({ phase: 'searching', error: null, result: null, room: null });
    return sendGameMessage({ type: 'pvp:queue:join' });
  },

  leaveQueue: () => {
    sendGameMessage({ type: 'pvp:queue:leave' });
    set({ phase: 'lobby', queueStatus: 'IDLE' });
  },

  createRoom: () => {
    if (!requireOnline()) return false;
    set({ error: null, result: null });
    return sendGameMessage({ type: 'pvp:room:create' });
  },

  joinRoom: (code) => {
    const trimmed = code.trim().toUpperCase();
    if (trimmed.length === 0) return false;
    if (!requireOnline()) return false;
    set({ error: null, result: null });
    return sendGameMessage({ type: 'pvp:room:join', roomCode: trimmed });
  },

  leaveRoom: () => {
    sendGameMessage({ type: 'pvp:room:leave' });
    const { result } = get();
    set({ phase: result ? 'result' : 'lobby', room: null, queueStatus: 'IDLE' });
  },

  submitFormation: (formation) => {
    if (formation.length === 0) return false;
    const ok = sendGameMessage({ type: 'pvp:formation:set', formation });
    if (ok) set({ lastSubmitted: formation });
    return ok;
  },

  clearResult: () => set({ result: null, phase: 'lobby' }),

  reset: () =>
    set({
      phase: 'idle',
      queueStatus: 'IDLE',
      searchingCount: 0,
      room: null,
      result: null,
      error: null,
      lastSubmitted: null,
    }),

  handleWsMessage: (message) => {
    switch (message.type) {
      case 'pvp:queue:status': {
        const status = message.status;
        set((state) => ({
          queueStatus: status,
          searchingCount: message.searchingCount ?? state.searchingCount,
          phase:
            status === 'QUEUED'
              ? 'searching'
              : status === 'MATCHED'
                ? state.room
                  ? 'room'
                  : state.phase
                : state.room
                  ? 'room'
                  : state.phase === 'searching'
                    ? 'lobby'
                    : state.phase,
        }));
        break;
      }
      case 'pvp:room:update': {
        const room = message.room;
        set({
          room,
          phase: room.phase === 'CLOSED' ? (get().result ? 'result' : 'lobby') : 'room',
          error: null,
        });
        break;
      }
      case 'pvp:room:closed': {
        set((state) => ({
          room: null,
          phase: state.result ? 'result' : 'lobby',
          error: message.reason,
        }));
        break;
      }
      case 'pvp:match:result': {
        set({ result: message.result, room: null, phase: 'result', error: null });
        break;
      }
      case 'pvp:error': {
        set({ error: message.message });
        if (get().phase === 'searching') set({ phase: 'lobby', queueStatus: 'IDLE' });
        useUiStore.getState().pushToast({ tone: 'error', title: '实时对战', message: message.message });
        break;
      }
      default:
        break;
    }
  },
}));
