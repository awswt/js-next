import { create } from 'zustand';

export type Wp8ExternalViewKey =
  | 'general-book'
  | 'general-star'
  | 'shengjie'
  | 'divine'
  | 'book-copy'
  | 'general-upgrades';

interface Wp8ViewNavState {
  readonly pendingView: Wp8ExternalViewKey | null;
  readonly nonce: number;
  requestView: (view: Wp8ExternalViewKey) => void;
  consumeView: () => void;
}

export const useWp8ViewNavStore = create<Wp8ViewNavState>()((set) => ({
  pendingView: null,
  nonce: 0,
  requestView: (view) => set((s) => ({ pendingView: view, nonce: s.nonce + 1 })),
  consumeView: () => set({ pendingView: null }),
}));

/** 统一供外部入口调用：先登记目标视图，再打开成长面板的 progression 页签。 */
export function openWp8ViewFromExternal(
  view: Wp8ExternalViewKey,
  openModal: (input: { type: 'growth'; initialTab: 'progression' }) => string,
): string {
  useWp8ViewNavStore.getState().requestView(view);
  return openModal({ type: 'growth', initialTab: 'progression' });
}
