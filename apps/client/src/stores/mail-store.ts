import { create } from 'zustand';
import type {
  MailClaimAllResponse,
  MailClaimResponse,
  MailListResponse,
  MailView,
} from '@js/shared';
import { mailApi } from '../net/quests-mail-api';
import { usePlayerStore } from './player-store';

interface MailStoreState {
  mails: MailView[];
  total: number;
  unreadCount: number;
  loading: boolean;
  loaded: boolean;
  busyId: string | null;
  error: string | null;
  load: (options?: { silent?: boolean }) => Promise<MailListResponse | null>;
  syncUnread: () => Promise<number>;
  readMail: (mailId: string) => Promise<boolean>;
  claimMail: (mailId: string) => Promise<MailClaimResponse | null>;
  claimAll: () => Promise<MailClaimAllResponse | null>;
  clearRead: () => Promise<number | null>;
  reset: () => void;
}

function applyMailUpdate(mails: readonly MailView[], updated: MailView): MailView[] {
  return mails.map((mail) => (mail.id === updated.id ? updated : mail));
}

export const useMailStore = create<MailStoreState>()((set, get) => ({
  mails: [],
  total: 0,
  unreadCount: 0,
  loading: false,
  loaded: false,
  busyId: null,
  error: null,

  load: async (options) => {
    set({ loading: true, error: null });
    try {
      const response = await mailApi.list({ page: 1, pageSize: 60 });
      set({
        mails: response.mails,
        total: response.total,
        unreadCount: response.unreadCount,
        loading: false,
        loaded: true,
        error: null,
      });
      return response;
    } catch {
      set({
        loading: false,
        loaded: true,
        error: options?.silent ? null : '邮件读取失败，请稍后重试',
      });
      return null;
    }
  },

  syncUnread: async () => {
    try {
      const response = await mailApi.list({ page: 1, pageSize: 1 });
      set({ unreadCount: response.unreadCount });
      return response.unreadCount;
    } catch {
      return get().unreadCount;
    }
  },

  readMail: async (mailId) => {
    if (get().busyId) return false;
    set({ busyId: mailId, error: null });
    try {
      const response = await mailApi.read(mailId);
      set((state) => ({
        mails: applyMailUpdate(state.mails, response.mail),
        unreadCount: response.unreadCount,
        busyId: null,
      }));
      return true;
    } catch {
      set({ busyId: null, error: '标记已读失败，请稍后重试' });
      return false;
    }
  },

  claimMail: async (mailId) => {
    if (get().busyId) return null;
    set({ busyId: mailId, error: null });
    try {
      const response = await mailApi.claim(mailId);
      usePlayerStore.getState().applySnapshot(response.playerState);
      set((state) => ({
        mails: applyMailUpdate(state.mails, response.mail),
        unreadCount: response.unreadCount,
        busyId: null,
      }));
      return response;
    } catch {
      set({ busyId: null, error: '附件领取失败，请稍后重试' });
      return null;
    }
  },

  claimAll: async () => {
    if (get().busyId) return null;
    set({ busyId: 'all', error: null });
    try {
      const response = await mailApi.claimAll();
      usePlayerStore.getState().applySnapshot(response.playerState);
      set((state) => {
        const updatedById = new Map(response.mails.map((mail) => [mail.id, mail]));
        return {
          mails: state.mails.map((mail) => updatedById.get(mail.id) ?? mail),
          unreadCount: response.unreadCount,
          busyId: null,
        };
      });
      return response;
    } catch {
      set({ busyId: null, error: '一键领取失败，请稍后重试' });
      return null;
    }
  },

  clearRead: async () => {
    if (get().busyId) return null;
    set({ busyId: 'clear', error: null });
    try {
      const response = await mailApi.clearRead();
      set((state) => ({
        mails: state.mails.filter(
          (mail) => !mail.isRead || (mail.attachments.length > 0 && !mail.isClaimed),
        ),
        total: Math.max(0, state.total - response.deletedCount),
        unreadCount: response.unreadCount,
        busyId: null,
      }));
      return response.deletedCount;
    } catch {
      set({ busyId: null, error: '清理已读邮件失败，请稍后重试' });
      return null;
    }
  },

  reset: () =>
    set({
      mails: [],
      total: 0,
      unreadCount: 0,
      loading: false,
      loaded: false,
      busyId: null,
      error: null,
    }),
}));
