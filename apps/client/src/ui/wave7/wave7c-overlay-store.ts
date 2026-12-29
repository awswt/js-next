/**
 * T7-C2 63 好友详情/装备/成就查看弹窗状态（zustand）。
 * ref: PHASE-7-TASK-LIST.md §四 T7-C2 6. store 3178-3197 行（逐字实现）
 */
import { create } from 'zustand';

interface Wave7cOverlayState {
  inspectTarget: { playerId: string; name: string } | null;
  openInspect: (playerId: string, name?: string) => void;
  closeInspect: () => void;
}

export const useWave7cOverlayStore = create<Wave7cOverlayState>()((set) => ({
  inspectTarget: null,
  openInspect: (playerId, name) => {
    const id = playerId.trim();
    if (!id) return;
    set({ inspectTarget: { playerId: id, name: (name ?? '').trim() } });
  },
  closeInspect: () => set({ inspectTarget: null }),
}));
