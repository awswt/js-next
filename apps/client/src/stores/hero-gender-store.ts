import { create } from 'zustand';
import { z } from 'zod';
import { apiRequest } from '../net/http';

export type MainHeroGender = 'MALE' | 'FEMALE';

const STORAGE_KEY = 'js-next:hero-main-gender';

const GenderResponseSchema = z.object({
  gender: z.enum(['MALE', 'FEMALE']),
});

function readStoredGender(): MainHeroGender {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'FEMALE') return 'FEMALE';
  } catch {
    // ignore storage errors in test/headless envs
  }
  return 'MALE';
}

function writeStoredGender(gender: MainHeroGender): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, gender);
  } catch {
    // ignore
  }
}

interface HeroGenderState {
  gender: MainHeroGender;
  synced: boolean;
  saving: boolean;
  syncFromServer: () => Promise<void>;
  setGender: (gender: MainHeroGender) => Promise<void>;
}

export const useHeroGenderStore = create<HeroGenderState>((set, get) => ({
  gender: readStoredGender(),
  synced: false,
  saving: false,
  async syncFromServer() {
    if (get().synced) return;
    try {
      const res = await apiRequest('/p7/hero-main/gender', {
        schema: GenderResponseSchema,
      });
      writeStoredGender(res.gender);
      set({ gender: res.gender, synced: true });
    } catch {
      set({ synced: true });
    }
  },
  async setGender(gender: MainHeroGender) {
    if (get().saving) return;
    writeStoredGender(gender);
    set({ gender, saving: true });
    try {
      const res = await apiRequest('/p7/hero-main/gender', {
        method: 'POST',
        body: { gender },
        schema: GenderResponseSchema,
      });
      writeStoredGender(res.gender);
      set({ gender: res.gender, synced: true, saving: false });
    } catch {
      set({ saving: false });
    }
  },
}));

/** 将主角 templateId 按当前性别解析为对应视觉资产 ID（hero_main <-> hero_main_female）。 */
export function resolveHeroVisualId(templateId: string, gender: MainHeroGender): string {
  if (templateId === 'hero_main' && gender === 'FEMALE') {
    return 'hero_main_female';
  }
  return templateId;
}
