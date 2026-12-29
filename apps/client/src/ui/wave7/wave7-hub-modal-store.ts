import { create } from 'zustand';

/** Wave 7E-1 共享浮层：同一时刻最多只打开一个弹窗，避免多层 z-[120] 遮罩叠加。 */
export type Wave7HubModalKind = 'secretary' | 'dianjiangtai' | 'club' | null;

interface Wave7HubModalState {
  readonly kind: Wave7HubModalKind;
  openModalKind: (kind: Exclude<Wave7HubModalKind, null>) => void;
  close: () => void;
}

export const useWave7HubModalStore = create<Wave7HubModalState>()((set) => ({
  kind: null,
  openModalKind: (kind) => set({ kind }),
  close: () => set({ kind: null }),
}));
