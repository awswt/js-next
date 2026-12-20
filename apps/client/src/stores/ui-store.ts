import { create } from 'zustand';
import { z } from 'zod';
import type {
  BuildingType,
  CityEventInteractResponse,
  PlayerCheckinResponse,
} from '@js/shared';
import { UI_STORAGE_KEY, readStorageItem, writeStorageItem } from '../net/endpoints';

export const QUALITY_LEVELS = ['ultra', 'balanced', 'saver'] as const;
export type QualityLevel = (typeof QUALITY_LEVELS)[number];

export const QUALITY_META: Record<
  QualityLevel,
  { label: string; hint: string; shadowMapSize: number; bloom: boolean; bloomIntensity: number }
> = {
  ultra: {
    label: '极致',
    hint: '2048 阴影 · 高亮泛光 · 完整云海',
    shadowMapSize: 2048,
    bloom: true,
    bloomIntensity: 0.85,
  },
  balanced: {
    label: '流畅',
    hint: '1024 阴影 · 轻度泛光 · 均衡帧率',
    shadowMapSize: 1024,
    bloom: true,
    bloomIntensity: 0.55,
  },
  saver: {
    label: '省电',
    hint: '512 阴影 · 关闭泛光 · 移动端友好',
    shadowMapSize: 512,
    bloom: false,
    bloomIntensity: 0,
  },
};

export const ACTIVE_SCENES = ['capital', 'battle'] as const;
export type ActiveScene = (typeof ACTIVE_SCENES)[number];

export type WsStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export type ModalEntry =
  | { id: string; type: 'auth' }
  | { id: string; type: 'building'; buildingType: BuildingType }
  | { id: string; type: 'event'; result: CityEventInteractResponse }
  | { id: string; type: 'checkin'; result: PlayerCheckinResponse }
  | { id: string; type: 'quality' }
  | { id: string; type: 'hero-stage'; initialTemplateId?: string }
  | { id: string; type: 'campaign' }
  | { id: string; type: 'recruit' }
  | { id: string; type: 'roster' }
  | { id: string; type: 'equipment' }
  | { id: string; type: 'growth' }
  | { id: string; type: 'arena' }
  | { id: string; type: 'pvp' }
  | { id: string; type: 'social' }
  | { id: string; type: 'artifact-gem' }
  | { id: string; type: 'p7-pve-towers'; initialTab?: 'tower' | 'sealDevil' | 'trials' }
  | { id: string; type: 'more' }
  | { id: string; type: 'gm' }
  | { id: string; type: 'soon'; title: string; detail?: string };

export type ModalInput =
  | { type: 'auth' }
  | { type: 'building'; buildingType: BuildingType }
  | { type: 'event'; result: CityEventInteractResponse }
  | { type: 'checkin'; result: PlayerCheckinResponse }
  | { type: 'quality' }
  | { type: 'hero-stage'; initialTemplateId?: string }
  | { type: 'campaign' }
  | { type: 'recruit' }
  | { type: 'roster' }
  | { type: 'equipment' }
  | { type: 'growth' }
  | { type: 'arena' }
  | { type: 'pvp' }
  | { type: 'social' }
  | { type: 'artifact-gem' }
  | { type: 'p7-pve-towers'; initialTab?: 'tower' | 'sealDevil' | 'trials' }
  | { type: 'more' }
  | { type: 'gm' }
  | { type: 'soon'; title: string; detail?: string };

export type ToastTone = 'success' | 'error' | 'info' | 'reward';

export interface ToastMessage {
  id: string;
  tone: ToastTone;
  title: string;
  message?: string;
}

export type ToastInput = Omit<ToastMessage, 'id'> & { durationMs?: number };

interface UiState {
  activeScene: ActiveScene;
  modalStack: ModalEntry[];
  gameplayMenuOpen: boolean;
  quality: QualityLevel;
  toasts: ToastMessage[];
  wsStatus: WsStatus;
  openModal: (entry: ModalInput) => string;
  closeModal: (id?: string) => void;
  closeAllModals: () => void;
  setGameplayMenuOpen: (open: boolean) => void;
  toggleGameplayMenu: () => void;
  setScene: (scene: ActiveScene) => void;
  setQuality: (quality: QualityLevel) => void;
  pushToast: (toast: ToastInput) => string;
  dismissToast: (id: string) => void;
  setWsStatus: (status: WsStatus) => void;
}

const UiPersistedSchema = z.object({
  quality: z.enum(QUALITY_LEVELS),
  activeScene: z.enum(ACTIVE_SCENES),
});

function detectDefaultQuality(): QualityLevel {
  try {
    if (typeof window === 'undefined') return 'balanced';
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const narrow = window.innerWidth > 0 && window.innerWidth <= 1024;
    return coarse || narrow ? 'balanced' : 'ultra';
  } catch {
    return 'balanced';
  }
}

function loadPersistedUi(): { quality: QualityLevel; activeScene: ActiveScene } {
  const fallback = { quality: detectDefaultQuality(), activeScene: 'capital' as ActiveScene };
  const raw = readStorageItem(UI_STORAGE_KEY);
  if (!raw) return fallback;
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = UiPersistedSchema.safeParse(parsed);
    if (!result.success) return fallback;
    return result.data;
  } catch {
    return fallback;
  }
}

function persistUi(state: Pick<UiState, 'quality' | 'activeScene'>): void {
  writeStorageItem(UI_STORAGE_KEY, JSON.stringify({ quality: state.quality, activeScene: state.activeScene }));
}

let sequence = 0;
function nextId(prefix: string): string {
  sequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${sequence.toString(36)}`;
}

function modalKey(entry: ModalInput | ModalEntry): string {
  switch (entry.type) {
    case 'building':
      return `building:${entry.buildingType}`;
    case 'event':
      return `event:${entry.result.event.id}`;
    case 'checkin':
      return 'checkin';
    case 'soon':
      return `soon:${entry.title}`;
    default:
      return entry.type;
  }
}

const initialPersisted = loadPersistedUi();

export const useUiStore = create<UiState>()((set, get) => ({
  activeScene: initialPersisted.activeScene,
  modalStack: [],
  gameplayMenuOpen: false,
  quality: initialPersisted.quality,
  toasts: [],
  wsStatus: 'idle',

  openModal: (entry) => {
    // 兼容旧版 openModal({ type: 'more' }) 调用：直接弹出右侧可收纳玩法抽屉而非平铺模态窗。
    if (entry.type === 'more') {
      set({ gameplayMenuOpen: true });
      return 'gameplay-menu-drawer';
    }
    const id = nextId('modal');
    const key = modalKey(entry);
    const nextEntry = { ...entry, id } as ModalEntry;
    set((state) => ({
      gameplayMenuOpen: false,
      modalStack: [...state.modalStack.filter((item) => modalKey(item) !== key), nextEntry],
    }));
    return id;
  },

  closeModal: (id) => {
    set((state) => {
      if (state.modalStack.length === 0) return state;
      // 防御：若被直接写成 onClick={closeModal}，React 会把事件对象当作首参传入；非字符串一律按“关闭栈顶”处理。
      const targetId = typeof id === 'string' ? id : undefined;
      if (!targetId) return { modalStack: state.modalStack.slice(0, -1) };
      return { modalStack: state.modalStack.filter((item) => item.id !== targetId) };
    });
  },

  closeAllModals: () => set({ modalStack: [], gameplayMenuOpen: false }),

  setGameplayMenuOpen: (gameplayMenuOpen) => set({ gameplayMenuOpen }),

  toggleGameplayMenu: () => set((state) => ({ gameplayMenuOpen: !state.gameplayMenuOpen })),

  setScene: (scene) => {
    set({ activeScene: scene });
    persistUi({ quality: get().quality, activeScene: scene });
  },

  setQuality: (quality) => {
    set({ quality });
    persistUi({ quality, activeScene: get().activeScene });
  },

  pushToast: (toast) => {
    const id = nextId('toast');
    const message: ToastMessage = { id, tone: toast.tone, title: toast.title };
    if (toast.message !== undefined) message.message = toast.message;
    set((state) => ({ toasts: [...state.toasts.slice(-2), message] }));
    const duration = toast.durationMs ?? (toast.tone === 'error' ? 5200 : 3400);
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        get().dismissToast(id);
      }, duration);
    }
    return id;
  },

  dismissToast: (id) => {
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
  },

  setWsStatus: (wsStatus) => set({ wsStatus }),
}));
