/**
 * Phase 5 观战回放会话 Store（P5-5 神将榜 / P5-6 实时 PK 共用）：
 * - 只保存观战展示会话；回放进度复用 Phase 4 的 battle-store 导演状态机；
 * - 打开时把「观战者视角展示副本」交给导演，关闭时清空导演，绝不改动权威战报对象。
 */
import { create } from 'zustand';
import type { SpectateSession } from '../scenes/battle/spectate';
import { useBattleStore } from './battle-store';

export interface SpectateStoreState {
  session: SpectateSession | null;
  open: (session: SpectateSession) => void;
  close: () => void;
  /** 登出/切换账号时仅丢弃观战会话，不触碰其它 Store 的生命周期 */
  reset: () => void;
}

export const useSpectateStore = create<SpectateStoreState>()((set) => ({
  session: null,
  open: (session) => {
    useBattleStore.getState().start(session.report, { templateByUnitId: session.templateByUnitId });
    set({ session });
  },
  close: () => {
    useBattleStore.getState().clear();
    set({ session: null });
  },
  reset: () => set({ session: null }),
}));
