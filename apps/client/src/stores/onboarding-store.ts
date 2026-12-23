import { create } from 'zustand';
import type { OnboardingAckRequest, OnboardingState } from '@js/shared';
import { onboardingApi } from '../net/http';
import { getFeatureUnlockMeta, getGuideScript } from '../ui/onboarding/guide-scripts';

export interface FlyInPayload {
  readonly feature: string;
  readonly target: string;
  readonly launchGuideId?: string | null;
  /** 玩家主动点击【稍后再看】时为 true，飞入结束后不再自动弹出 pendingGuideId */
  readonly deferredByUser?: boolean;
}

interface OnboardingStoreState {
  newlyUnlocked: string[];
  unseenFeatures: string[];
  completedGuides: string[];
  pendingGuideId: string | null;
  /** 本地已确认但尚未被服务端快照追平的乐观记录（防 fetchState 竞态回滚） */
  localAckedUnlocks: string[];
  localSeenFeatures: string[];
  localCompletedGuides: string[];
  /** 本次会话因条件目标暂未挂载（如无可收产出）而延后触发的指引 ID */
  deferredGuideIds: string[];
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
  deferActiveGuide: () => void;
  clear: () => void;
}

function pickNextUnlockFeature(queue: readonly string[]): string | null {
  for (const key of queue) {
    if (getFeatureUnlockMeta(key)) return key;
  }
  return null;
}

function appendUnique(list: readonly string[], item: string): string[] {
  return list.includes(item) ? [...list] : [...list, item];
}

function mergeUnique(base: readonly string[], extra: readonly string[]): string[] {
  const seen = new Set(base);
  const out = [...base];
  for (const item of extra) {
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

export const useOnboardingStore = create<OnboardingStoreState>()((set, get) => {
  const sendAckAndReconcile = (payload: OnboardingAckRequest) => {
    void onboardingApi
      .ack(payload)
      .then((res) => {
        if (res?.onboarding) {
          get().syncFromServer(res.onboarding);
        }
      })
      .catch(() => undefined);
  };

  return {
    newlyUnlocked: [],
    unseenFeatures: [],
    completedGuides: [],
    pendingGuideId: null,
    localAckedUnlocks: [],
    localSeenFeatures: [],
    localCompletedGuides: [],
    deferredGuideIds: [],
    activeUnlockFeature: null,
    flyIn: null,
    activeGuideId: null,
    guideStepIndex: 0,

    syncFromServer: (onboarding) => {
      if (!onboarding) return;
      const state = get();

      // 服务端快照已追平的乐观记录自动退休，避免集合无限增长
      const remainingLocalAcked = state.localAckedUnlocks.filter((k) =>
        onboarding.newlyUnlocked.includes(k),
      );
      const remainingLocalSeen = state.localSeenFeatures.filter((k) =>
        onboarding.unseenFeatures.includes(k),
      );
      const remainingLocalCompleted = state.localCompletedGuides.filter(
        (k) => !onboarding.completedGuides.includes(k),
      );

      const ackedSet = new Set(remainingLocalAcked);
      const seenSet = new Set(remainingLocalSeen);
      const nextCompleted = mergeUnique(onboarding.completedGuides, remainingLocalCompleted);
      const completedSet = new Set(nextCompleted);

      const nextNewly = onboarding.newlyUnlocked.filter((k) => !ackedSet.has(k) && !seenSet.has(k));
      const nextUnseen = onboarding.unseenFeatures.filter((k) => !seenSet.has(k));
      const rawPending = onboarding.pendingGuideId ?? null;
      const nextPendingGuide =
        rawPending && !completedSet.has(rawPending) ? rawPending : null;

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
          localAckedUnlocks: remainingLocalAcked,
          localSeenFeatures: remainingLocalSeen,
          localCompletedGuides: remainingLocalCompleted,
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
          localAckedUnlocks: remainingLocalAcked,
          localSeenFeatures: remainingLocalSeen,
          localCompletedGuides: remainingLocalCompleted,
          activeUnlockFeature: nextUnlock,
        });
        return;
      }

      const canStartGuide =
        nextPendingGuide !== null &&
        !completedSet.has(nextPendingGuide) &&
        !state.deferredGuideIds.includes(nextPendingGuide) &&
        getGuideScript(nextPendingGuide) !== null;

      set({
        newlyUnlocked: nextNewly,
        unseenFeatures: nextUnseen,
        completedGuides: nextCompleted,
        pendingGuideId: nextPendingGuide,
        localAckedUnlocks: remainingLocalAcked,
        localSeenFeatures: remainingLocalSeen,
        localCompletedGuides: remainingLocalCompleted,
        activeGuideId: canStartGuide ? nextPendingGuide : null,
        guideStepIndex: 0,
      });
    },

    ackActiveUnlock: (goNow) => {
      const { activeUnlockFeature, newlyUnlocked, localAckedUnlocks } = get();
      if (!activeUnlockFeature) return;

      const meta = getFeatureUnlockMeta(activeUnlockFeature);
      const remaining = newlyUnlocked.filter((item) => item !== activeUnlockFeature);

      set({
        newlyUnlocked: remaining,
        localAckedUnlocks: appendUnique(localAckedUnlocks, activeUnlockFeature),
        activeUnlockFeature: null,
        flyIn: meta
          ? {
              feature: activeUnlockFeature,
              target: meta.flyTarget,
              launchGuideId: goNow ? (meta.guideId ?? null) : null,
              deferredByUser: !goNow,
            }
          : null,
      });

      sendAckAndReconcile({ ackUnlock: activeUnlockFeature });
    },

    finishFlyIn: () => {
      const { flyIn, newlyUnlocked, completedGuides, deferredGuideIds, pendingGuideId } = get();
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

      // 若玩家明确点击了【稍后再看】，飞入结束后不再强弹 pendingGuideId
      if (flyIn.deferredByUser) {
        set({
          flyIn: null,
          activeGuideId: null,
          guideStepIndex: 0,
        });
        return;
      }

      const fallbackGuide =
        pendingGuideId &&
        !completedGuides.includes(pendingGuideId) &&
        !deferredGuideIds.includes(pendingGuideId) &&
        getGuideScript(pendingGuideId)
          ? pendingGuideId
          : null;

      set({
        flyIn: null,
        activeGuideId: fallbackGuide,
        guideStepIndex: 0,
      });
    },

    markFeatureSeen: (feature) => {
      const { unseenFeatures, newlyUnlocked, localSeenFeatures, localAckedUnlocks } = get();
      if (!unseenFeatures.includes(feature) && !newlyUnlocked.includes(feature)) return;

      set({
        unseenFeatures: unseenFeatures.filter((item) => item !== feature),
        newlyUnlocked: newlyUnlocked.filter((item) => item !== feature),
        localSeenFeatures: appendUnique(localSeenFeatures, feature),
        localAckedUnlocks: appendUnique(localAckedUnlocks, feature),
      });

      sendAckAndReconcile({ markSeen: feature });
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
      const { activeGuideId, guideStepIndex, completedGuides, localCompletedGuides } = get();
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

      const nextCompleted = appendUnique(completedGuides, activeGuideId);

      set({
        activeGuideId: null,
        guideStepIndex: 0,
        completedGuides: nextCompleted,
        localCompletedGuides: appendUnique(localCompletedGuides, activeGuideId),
        pendingGuideId: null,
      });

      sendAckAndReconcile({ completeGuide: activeGuideId });
    },

    skipActiveGuide: () => {
      const { activeGuideId, completedGuides, localCompletedGuides } = get();
      if (!activeGuideId) return;

      const nextCompleted = appendUnique(completedGuides, activeGuideId);

      set({
        activeGuideId: null,
        guideStepIndex: 0,
        completedGuides: nextCompleted,
        localCompletedGuides: appendUnique(localCompletedGuides, activeGuideId),
        pendingGuideId: null,
      });

      sendAckAndReconcile({ skipGuide: activeGuideId });
    },

    deferActiveGuide: () => {
      const { activeGuideId, deferredGuideIds } = get();
      if (!activeGuideId) return;
      set({
        activeGuideId: null,
        guideStepIndex: 0,
        deferredGuideIds: appendUnique(deferredGuideIds, activeGuideId),
      });
    },

    clear: () =>
      set({
        newlyUnlocked: [],
        unseenFeatures: [],
        completedGuides: [],
        pendingGuideId: null,
        localAckedUnlocks: [],
        localSeenFeatures: [],
        localCompletedGuides: [],
        deferredGuideIds: [],
        activeUnlockFeature: null,
        flyIn: null,
        activeGuideId: null,
        guideStepIndex: 0,
      }),
  };
});
