import { create } from 'zustand';
import type { OnboardingState } from '@js/shared';
import { onboardingApi } from '../net/http';
import { getFeatureUnlockMeta, getGuideScript } from '../ui/onboarding/guide-scripts';

export interface FlyInPayload {
  readonly feature: string;
  readonly target: string;
  readonly launchGuideId?: string | null;
}

interface OnboardingStoreState {
  newlyUnlocked: string[];
  unseenFeatures: string[];
  completedGuides: string[];
  pendingGuideId: string | null;
  /** 阶段 1：正在展示的新功能解锁庆典弹窗 feature key */
  activeUnlockFeature: string | null;
  /** 阶段 2：480ms 图标弧线飞入动效状态 */
  flyIn: FlyInPayload | null;
  /** 阶段 3：当前执行中的语义锚点操作指引 */
  activeGuideId: string | null;
  guideStepIndex: number;

  syncFromServer: (onboarding: OnboardingState | null | undefined) => void;
  ackActiveUnlock: (goNow: boolean) => void;
  finishFlyIn: () => void;
  markFeatureSeen: (feature: string) => void;
  startGuide: (guideId: string) => void;
  advanceGuideStep: () => void;
  skipActiveGuide: () => void;
  clear: () => void;
}

function pickNextUnlockFeature(queue: readonly string[]): string | null {
  for (const key of queue) {
    if (getFeatureUnlockMeta(key)) return key;
  }
  return null;
}

export const useOnboardingStore = create<OnboardingStoreState>()((set, get) => ({
  newlyUnlocked: [],
  unseenFeatures: [],
  completedGuides: [],
  pendingGuideId: null,
  activeUnlockFeature: null,
  flyIn: null,
  activeGuideId: null,
  guideStepIndex: 0,

  syncFromServer: (onboarding) => {
    if (!onboarding) return;
    const state = get();
    const nextNewly = [...onboarding.newlyUnlocked];
    const nextUnseen = [...onboarding.unseenFeatures];
    const nextCompleted = [...onboarding.completedGuides];
    const nextPendingGuide = onboarding.pendingGuideId ?? null;

    const busy =
      state.activeUnlockFeature !== null ||
      state.flyIn !== null ||
      state.activeGuideId !== null;

    if (busy) {
      set({
        newlyUnlocked: nextNewly,
        unseenFeatures: nextUnseen,
        completedGuides: nextCompleted,
        pendingGuideId: nextPendingGuide,
      });
      return;
    }

    const nextUnlock = pickNextUnlockFeature(nextNewly);
    if (nextUnlock) {
      set({
        newlyUnlocked: nextNewly,
        unseenFeatures: nextUnseen,
        completedGuides: nextCompleted,
        pendingGuideId: nextPendingGuide,
        activeUnlockFeature: nextUnlock,
      });
      return;
    }

    const canStartGuide =
      nextPendingGuide !== null &&
      !nextCompleted.includes(nextPendingGuide) &&
      getGuideScript(nextPendingGuide) !== null;

    set({
      newlyUnlocked: nextNewly,
      unseenFeatures: nextUnseen,
      completedGuides: nextCompleted,
      pendingGuideId: nextPendingGuide,
      activeGuideId: canStartGuide ? nextPendingGuide : null,
      guideStepIndex: 0,
    });
  },

  ackActiveUnlock: (goNow) => {
    const { activeUnlockFeature, newlyUnlocked } = get();
    if (!activeUnlockFeature) return;

    const meta = getFeatureUnlockMeta(activeUnlockFeature);
    const remaining = newlyUnlocked.filter((item) => item !== activeUnlockFeature);

    set({
      newlyUnlocked: remaining,
      activeUnlockFeature: null,
      flyIn: meta
        ? {
            feature: activeUnlockFeature,
            target: meta.flyTarget,
            launchGuideId: goNow ? (meta.guideId ?? null) : null,
          }
        : null,
    });

    void onboardingApi.ack({ ackUnlock: activeUnlockFeature }).catch(() => undefined);
  },

  finishFlyIn: () => {
    const { flyIn, newlyUnlocked, completedGuides, pendingGuideId } = get();
    if (!flyIn) return;

    const launchGuide = flyIn.launchGuideId;
    if (launchGuide && !completedGuides.includes(launchGuide) && getGuideScript(launchGuide)) {
      set({
        flyIn: null,
        activeGuideId: launchGuide,
        guideStepIndex: 0,
      });
      return;
    }

    const nextUnlock = pickNextUnlockFeature(newlyUnlocked);
    if (nextUnlock) {
      set({
        flyIn: null,
        activeUnlockFeature: nextUnlock,
      });
      return;
    }

    const fallbackGuide =
      pendingGuideId && !completedGuides.includes(pendingGuideId) && getGuideScript(pendingGuideId)
        ? pendingGuideId
        : null;

    set({
      flyIn: null,
      activeGuideId: fallbackGuide,
      guideStepIndex: 0,
    });
  },

  markFeatureSeen: (feature) => {
    const { unseenFeatures, newlyUnlocked } = get();
    if (!unseenFeatures.includes(feature) && !newlyUnlocked.includes(feature)) return;

    set({
      unseenFeatures: unseenFeatures.filter((item) => item !== feature),
      newlyUnlocked: newlyUnlocked.filter((item) => item !== feature),
    });

    void onboardingApi.ack({ markSeen: feature }).catch(() => undefined);
  },

  startGuide: (guideId) => {
    if (!getGuideScript(guideId)) return;
    set({
      activeUnlockFeature: null,
      flyIn: null,
      activeGuideId: guideId,
      guideStepIndex: 0,
    });
  },

  advanceGuideStep: () => {
    const { activeGuideId, guideStepIndex, completedGuides } = get();
    if (!activeGuideId) return;
    const script = getGuideScript(activeGuideId);
    if (!script) {
      set({ activeGuideId: null, guideStepIndex: 0 });
      return;
    }

    const nextIdx = guideStepIndex + 1;
    if (nextIdx < script.steps.length) {
      set({ guideStepIndex: nextIdx });
      return;
    }

    const nextCompleted = completedGuides.includes(activeGuideId)
      ? completedGuides
      : [...completedGuides, activeGuideId];

    set({
      activeGuideId: null,
      guideStepIndex: 0,
      completedGuides: nextCompleted,
      pendingGuideId: null,
    });

    void onboardingApi.ack({ completeGuide: activeGuideId }).catch(() => undefined);
  },

  skipActiveGuide: () => {
    const { activeGuideId, completedGuides } = get();
    if (!activeGuideId) return;

    const nextCompleted = completedGuides.includes(activeGuideId)
      ? completedGuides
      : [...completedGuides, activeGuideId];

    set({
      activeGuideId: null,
      guideStepIndex: 0,
      completedGuides: nextCompleted,
      pendingGuideId: null,
    });

    void onboardingApi.ack({ skipGuide: activeGuideId }).catch(() => undefined);
  },

  clear: () =>
    set({
      newlyUnlocked: [],
      unseenFeatures: [],
      completedGuides: [],
      pendingGuideId: null,
      activeUnlockFeature: null,
      flyIn: null,
      activeGuideId: null,
      guideStepIndex: 0,
    }),
}));
