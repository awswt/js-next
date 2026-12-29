/**
 * Wave 7A 共享浮层状态（01 冷却 / 42 冥想 / 41 木人机关）。
 * 独立于 ui-store.ts 的 ModalInput 联合，避免并发改动触发 ModalHost 旧测试。
 */
import { create } from 'zustand';

interface Wave7aUiState {
  cooldownPanelOpen: boolean;
  meditationManualOpen: boolean;
  woodWarOpen: boolean;
  openCooldownPanel: () => void;
  closeCooldownPanel: () => void;
  openMeditationManual: () => void;
  closeMeditationManual: () => void;
  openWoodWar: () => void;
  closeWoodWar: () => void;
}

export const useWave7aUiStore = create<Wave7aUiState>((set) => ({
  cooldownPanelOpen: false,
  meditationManualOpen: false,
  woodWarOpen: false,
  openCooldownPanel: () => set({ cooldownPanelOpen: true }),
  closeCooldownPanel: () => set({ cooldownPanelOpen: false }),
  openMeditationManual: () => set({ meditationManualOpen: true }),
  closeMeditationManual: () => set({ meditationManualOpen: false }),
  openWoodWar: () => set({ woodWarOpen: true }),
  closeWoodWar: () => set({ woodWarOpen: false }),
}));
