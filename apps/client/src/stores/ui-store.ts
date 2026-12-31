import { create } from 'zustand';
import { z } from 'zod';
import {
  BUILDING_TYPE_LABELS,
  GAMEPLAY_FEATURE_LABELS,
  getBuildingUnlockLevel,
  getGameplayUnlockLevel,
  isBuildingUnlocked,
  isGameplayUnlocked,
} from '@js/shared';
import type {
  BuildingType,
  CityEventInteractResponse,
  GameplayFeatureKey,
  PlayerCheckinResponse,
  ResourceKey,
  Wp15SocialTab,
} from '@js/shared';
import { UI_STORAGE_KEY, readStorageItem, writeStorageItem } from '../net/endpoints';
import type { Wp13PanelTab } from '../ui/panels/wp13/Wp13GuildNationPanel';
import type { LiveOpsTab } from '../ui/panels/p97/LiveOpsEventsPanel';
import type { FestivalHubTab } from '../ui/panels/events-v2/FestivalHubPanel';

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

export type PlayerHubTab = 'account' | 'audio-video' | 'cdk' | 'vip' | 'ledger';
export type GrowthTabKey = 'star' | 'fairy' | 'tech' | 'progression' | 'practice-exchange';
export type Wp14bSocialTab = 'events' | 'friends' | 'chat' | 'lottery';

export type ShopModalTab =
  | 'featured'
  | 'privilege'
  | 'limited'
  | 'market'
  | 'vault'
  | 'exchange'
  | 'mystery'
  | 'diamond'
  | 'vip'
  | 'workshop'
  | 'back';
export type Wp12Tab = 'codex' | 'guides' | 'story' | 'city' | 'patrol';

export type ModalEntry =
  | { id: string; type: 'auth' }
  | { id: string; type: 'player-hub'; initialTab?: PlayerHubTab }
  | { id: string; type: 'building'; buildingType: BuildingType }
  | { id: string; type: 'event'; result: CityEventInteractResponse }
  | { id: string; type: 'checkin'; result: PlayerCheckinResponse }
  | { id: string; type: 'quality' }
  | {
      id: string;
      type: 'hero-stage';
      initialTemplateId?: string;
      initialCollectionOpen?: boolean;
    }
  | { id: string; type: 'campaign'; initialMode?: 'map' | 'formation' }
  | { id: string; type: 'recruit' }
  | { id: string; type: 'equipment' }
  | { id: string; type: 'growth'; initialTab?: GrowthTabKey }
  | { id: string; type: 'arena' }
  | { id: string; type: 'pvp' }
  | { id: string; type: 'social'; initialTab?: 'chat' | 'welfare' }
  | { id: string; type: 'wp14b-social'; initialTab?: Wp14bSocialTab }
  | { id: string; type: 'p97-liveops'; initialTab?: LiveOpsTab | FestivalHubTab }
  | { id: string; type: 'adventure'; initialTab?: 'maze' | 'yabiao' | 'quiz' | 'dongtian' | 'guildnation' }
  | { id: string; type: 'artifact-gem' }
  | { id: string; type: 'wp10-equipment' }
  | { id: string; type: 'p7-pve-towers'; initialTab?: 'tower' | 'sealDevil' | 'trials' | 'dungeons' }
  | { id: string; type: 'heaven-expedition' }
  | { id: string; type: 'trial-maze' }
  | { id: string; type: 'trial' }
  | { id: string; type: 'anecdote' }
  | { id: string; type: 'mail' }
  | { id: string; type: 'shop'; initialTab?: ShopModalTab }
  | { id: string; type: 'player-mall'; initialTab?: 'goods' | 'recharge' | 'privilege' | 'vip' | 'activity' | 'egg' }
  | { id: string; type: 'wp9-hub' }
  | { id: string; type: 'wp12'; initialTab?: Wp12Tab }
  | { id: string; type: 'wp15-social'; initialTab?: Wp15SocialTab }
  | { id: string; type: 'wp13'; initialTab?: Wp13PanelTab }
  | { id: string; type: 'premium-quests'; initialLine?: 'mingyue' | 'zhaoyun' }
  | { id: string; type: 'orange-fairy'; initialCampaignId?: number }
  | { id: string; type: 'god-list'; initialTab?: 'god' | 'divinity' }
  | { id: string; type: 'world-map' }
  | { id: string; type: 'convoy' };

export type ModalInput =
  | { type: 'auth' }
  | { type: 'player-hub'; initialTab?: PlayerHubTab }
  | { type: 'building'; buildingType: BuildingType }
  | { type: 'event'; result: CityEventInteractResponse }
  | { type: 'checkin'; result: PlayerCheckinResponse }
  | { type: 'quality' }
  | {
      type: 'hero-stage';
      initialTemplateId?: string;
      initialCollectionOpen?: boolean;
    }
  | { type: 'campaign'; initialMode?: 'map' | 'formation' }
  | { type: 'recruit' }
  | { type: 'roster' }
  | { type: 'equipment' }
  | { type: 'growth'; initialTab?: GrowthTabKey }
  | { type: 'arena' }
  | { type: 'pvp' }
  | { type: 'social'; initialTab?: 'chat' | 'welfare' }
  | { type: 'wp14b-social'; initialTab?: Wp14bSocialTab }
  | { type: 'p97-liveops'; initialTab?: LiveOpsTab | FestivalHubTab }
  | { type: 'adventure'; initialTab?: 'maze' | 'yabiao' | 'quiz' | 'dongtian' | 'guildnation' }
  | { type: 'artifact-gem' }
  | { type: 'wp10-equipment' }
  | { type: 'p7-pve-towers'; initialTab?: 'tower' | 'sealDevil' | 'trials' | 'dungeons' }
  | { type: 'heaven-expedition' }
  | { type: 'trial-maze' }
  | { type: 'trial' }
  | { type: 'anecdote' }
  | { type: 'mail' }
  | { type: 'shop'; initialTab?: ShopModalTab }
  | { type: 'player-mall'; initialTab?: 'goods' | 'recharge' | 'privilege' | 'vip' | 'activity' | 'egg' }
  | { type: 'wp9-hub' }
  | { type: 'wp12'; initialTab?: Wp12Tab }
  | { type: 'wp15-social'; initialTab?: Wp15SocialTab }
  | { type: 'wp13'; initialTab?: Wp13PanelTab }
  | { type: 'premium-quests'; initialLine?: 'mingyue' | 'zhaoyun' }
  | { type: 'orange-fairy'; initialCampaignId?: number }
  | { type: 'god-list'; initialTab?: 'god' | 'divinity' }
  | { type: 'world-map' }
  | { type: 'convoy' }
  | { type: 'more' };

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
  worldChatOpen: boolean;
  /** 顶栏资源说明弹层；由原生返回键与顶栏共享，保证返回只关闭弹层而不退出游戏。 */
  resourcePopover: ResourceKey | null;
  quality: QualityLevel;
  toasts: ToastMessage[];
  wsStatus: WsStatus;
  openModal: (entry: ModalInput) => string;
  closeModal: (id?: string) => void;
  closeAllModals: () => void;
  setGameplayMenuOpen: (open: boolean) => void;
  toggleGameplayMenu: () => void;
  setWorldChatOpen: (open: boolean) => void;
  setResourcePopover: (resource: ResourceKey | null) => void;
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
    default:
      return entry.type;
  }
}

let gameplayLevelProvider: (() => number | null) | null = null;

/** 注入当前主公等级读取器（由 player-store 注册，避免 ui-store <-> player-store 循环依赖）。 */
export function setGameplayLevelProvider(provider: (() => number | null) | null): void {
  gameplayLevelProvider = provider;
}

const MODAL_TO_GAMEPLAY_FEATURE: Partial<Record<ModalInput['type'], GameplayFeatureKey>> = {
  roster: 'roster',
  growth: 'growth',
  adventure: 'adventure',
  // 旧 4 槽神兵行囊已下线：'equipment' 模态改落 WP10 炼器阁面板，门禁按 wp10-equipment-tech（Lv.25）判定。
  equipment: 'wp10-equipment-tech',
  recruit: 'recruit',
  social: 'social',
  'wp14b-social': 'social',
  'p97-liveops': 'social',
  arena: 'arena',
  pvp: 'pvp',
  // 旧 P7 神器/宝石/符文已下线：'artifact-gem' 模态改落 WP10 炼器阁面板，门禁按 wp10-equipment-tech（Lv.25）判定。
  'artifact-gem': 'wp10-equipment-tech',
  'p7-pve-towers': 'p7-pve-towers',
  'god-list': 'god-list',
  'world-map': 'world-map',
  convoy: 'convoy',
  mail: 'mail',
  shop: 'shop',
  wp12: 'treasure-codex',
  // 审计 P1-4：深度养成弹窗同样受 GAMEPLAY_UNLOCK_RULES 硬锁约束，低等级直达入口只弹解锁提示、不入栈。
  'wp10-equipment': 'wp10-equipment-tech',
  'wp9-hub': 'wp9-hero-depth',
};

const initialPersisted = loadPersistedUi();

export const useUiStore = create<UiState>()((set, get) => ({
  activeScene: initialPersisted.activeScene,
  modalStack: [],
  gameplayMenuOpen: false,
  worldChatOpen: false,
  resourcePopover: null,
  quality: initialPersisted.quality,
  toasts: [],
  wsStatus: 'idle',

  openModal: (entry) => {
    // 兼容旧版 openModal({ type: 'more' }) 调用：直接弹出右侧可收纳玩法抽屉而非平铺模态窗。
    if (entry.type === 'more') {
      set({ gameplayMenuOpen: true, worldChatOpen: false, resourcePopover: null });
      return 'gameplay-menu-drawer';
    }
    // Phase 9.6 WP1: 主城建筑硬锁守卫，防止未解锁建筑弹窗被直达打开。
    if (entry.type === 'building') {
      const currentLevel = gameplayLevelProvider?.() ?? null;
      if (currentLevel !== null && !isBuildingUnlocked(entry.buildingType, currentLevel)) {
        const requiredLevel = getBuildingUnlockLevel(entry.buildingType);
        const label = BUILDING_TYPE_LABELS[entry.buildingType] ?? entry.buildingType;
        get().pushToast({
          tone: 'info',
          title: `${label}尚未解锁`,
          message: `需要主公达到 Lv.${requiredLevel}（当前 Lv.${currentLevel}）`,
        });
        return '';
      }
    }
    // Phase 9 WP5a: 前端统一硬锁守卫，防止绕过 HUD/抽屉的直达入口（建筑弹窗、武将殿快捷按钮等）打开未解锁玩法。
    const featureKey = MODAL_TO_GAMEPLAY_FEATURE[entry.type];
    if (featureKey) {
      const currentLevel = gameplayLevelProvider?.() ?? null;
      if (currentLevel !== null && !isGameplayUnlocked(featureKey, currentLevel)) {
        const requiredLevel = getGameplayUnlockLevel(featureKey);
        const label = GAMEPLAY_FEATURE_LABELS[featureKey];
        get().pushToast({
          tone: 'info',
          title: `${label}尚未解锁`,
          message: `需要主公达到 Lv.${requiredLevel}（当前 Lv.${currentLevel}）`,
        });
        return '';
      }
    }
    // 旧 roster 入口统一收敛为武将殿，并直接展开全量图鉴抽屉。
    if (entry.type === 'roster') {
      const id = nextId('modal');
      const nextEntry: ModalEntry = {
        id,
        type: 'hero-stage',
        initialCollectionOpen: true,
      };
      set((state) => ({
        gameplayMenuOpen: false,
        worldChatOpen: false,
        resourcePopover: null,
        modalStack: [
          ...state.modalStack.filter((item) => modalKey(item) !== 'hero-stage'),
          nextEntry,
        ],
      }));
      return id;
    }
    const id = nextId('modal');
    const key = modalKey(entry);
    const nextEntry = { ...entry, id } as ModalEntry;
    set((state) => ({
      gameplayMenuOpen: false,
      worldChatOpen: false,
      resourcePopover: null,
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

  closeAllModals: () =>
    set({ modalStack: [], gameplayMenuOpen: false, worldChatOpen: false, resourcePopover: null }),

  setGameplayMenuOpen: (gameplayMenuOpen) =>
    set((state) => ({
      gameplayMenuOpen,
      worldChatOpen: gameplayMenuOpen ? false : state.worldChatOpen,
      resourcePopover: null,
    })),

  toggleGameplayMenu: () =>
    set((state) => {
      const gameplayMenuOpen = !state.gameplayMenuOpen;
      return {
        gameplayMenuOpen,
        worldChatOpen: gameplayMenuOpen ? false : state.worldChatOpen,
        resourcePopover: null,
      };
    }),

  setWorldChatOpen: (worldChatOpen) =>
    set((state) => ({
      worldChatOpen,
      gameplayMenuOpen: worldChatOpen ? false : state.gameplayMenuOpen,
      resourcePopover: null,
    })),

  setResourcePopover: (resourcePopover) => set({ resourcePopover }),

  setScene: (scene) => {
    set({ activeScene: scene, resourcePopover: null });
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
