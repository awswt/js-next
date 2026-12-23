import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isGameplayUnlocked } from '@js/shared';
import { onboardingApi } from '../net/http';
import { useOnboardingStore } from '../stores/onboarding-store';
import { FeatureUnlockBanner } from '../ui/onboarding/FeatureUnlockBanner';
import {
  computeBubblePosition,
  GuideSpotlightOverlay,
} from '../ui/onboarding/GuideSpotlightOverlay';
import { FEATURE_UNLOCK_META, GUIDE_SCRIPTS } from '../ui/onboarding/guide-scripts';

describe('Phase 9.6 WP4 & WP5: 新功能解锁庆典 + 语义锚点操作指引', () => {
  beforeEach(() => {
    useOnboardingStore.getState().clear();
    vi.spyOn(onboardingApi, 'ack').mockResolvedValue({
      onboarding: {
        newlyUnlocked: [],
        unseenFeatures: [],
        completedGuides: [],
        pendingGuideId: null,
      },
    });
  });

  it('10 条核心指引脚本全部就绪，且每个步骤均绑定语义锚点', () => {
    const ids = Object.keys(GUIDE_SCRIPTS);
    expect(ids.length).toBe(10);
    for (const id of ids) {
      const script = GUIDE_SCRIPTS[id];
      expect(script).toBeDefined();
      if (!script) continue;
      expect(script.steps.length).toBeGreaterThanOrEqual(1);
      for (const step of script.steps) {
        expect(step.target.length).toBeGreaterThan(0);
        expect(step.text.length).toBeGreaterThan(0);
      }
    }
    expect(FEATURE_UNLOCK_META.growth?.guideId).toBe('guide_growth_star');
    expect(FEATURE_UNLOCK_META.equipment?.guideId).toBe('guide_equipment_enhance');
    expect(FEATURE_UNLOCK_META.recruit?.guideId).toBe('guide_recruit_first');
  });

  it('FeatureUnlockBanner 正确渲染新玩法解锁庆典与【立即前往体验】/【稍后再看】按钮', () => {
    const html = renderToStaticMarkup(<FeatureUnlockBanner feature="growth" />);
    expect(html).toContain('data-testid="feature-unlock-banner"');
    expect(html).toContain('星灵科技');
    expect(html).toContain('立即前往体验');
    expect(html).toContain('稍后再看');
  });

  it('GuideSpotlightOverlay 渲染聚光灯遮罩、步骤文案、进度与右上角【跳过指引】安全出口', () => {
    const html = renderToStaticMarkup(
      <GuideSpotlightOverlay
        guideId="guide_growth_star"
        stepIndex={0}
        targetRect={{ left: 576, top: 150, width: 48, height: 56 }}
      />,
    );
    expect(html).toContain('data-testid="guide-spotlight-overlay"');
    expect(html).toContain('data-testid="guide-skip-btn"');
    expect(html).toContain('跳过指引');
    expect(html).toContain('1/2');
    expect(html).toContain('星灵科技');
  });

  it('computeBubblePosition 在 640×360 视口边缘自动翻转并钳制在视口内', () => {
    // 贴近顶部时 preferred='top' 应自动翻到下方，且水平不越界
    const topEdge = computeBubblePosition({ left: 10, top: 8, width: 48, height: 48 }, 640, 360, 'top');
    expect(topEdge.arrow).toBe('top');
    expect(topEdge.left).toBeGreaterThanOrEqual(10);
    expect(topEdge.top).toBeGreaterThan(56);

    // 贴近右下角（征战大按钮）时气泡完整留在 640×360 内
    const bottomRight = computeBubblePosition(
      { left: 560, top: 280, width: 64, height: 64 },
      640,
      360,
      'top',
    );
    expect(bottomRight.left + 248).toBeLessThanOrEqual(630);
    expect(bottomRight.top).toBeGreaterThanOrEqual(10);
  });

  it('onboardingStore 状态机：庆典确认 → 飞入 → 自动衔接指引 → 步进完成 & 跳过', () => {
    const store = useOnboardingStore.getState();
    store.syncFromServer({
      newlyUnlocked: ['growth'],
      unseenFeatures: ['growth'],
      completedGuides: [],
      pendingGuideId: 'guide_growth_star',
    });

    expect(useOnboardingStore.getState().activeUnlockFeature).toBe('growth');

    // 点击【立即前往体验】进入飞入阶段
    useOnboardingStore.getState().ackActiveUnlock(true);
    expect(useOnboardingStore.getState().activeUnlockFeature).toBeNull();
    expect(useOnboardingStore.getState().flyIn?.feature).toBe('growth');
    expect(useOnboardingStore.getState().flyIn?.launchGuideId).toBe('guide_growth_star');

    // 飞入结束自动进入 guide_growth_star 第 0 步
    useOnboardingStore.getState().finishFlyIn();
    expect(useOnboardingStore.getState().flyIn).toBeNull();
    expect(useOnboardingStore.getState().activeGuideId).toBe('guide_growth_star');
    expect(useOnboardingStore.getState().guideStepIndex).toBe(0);

    // 推进 2 步完成指引
    useOnboardingStore.getState().advanceGuideStep();
    expect(useOnboardingStore.getState().guideStepIndex).toBe(1);
    useOnboardingStore.getState().advanceGuideStep();
    expect(useOnboardingStore.getState().activeGuideId).toBeNull();
    expect(useOnboardingStore.getState().completedGuides).toContain('guide_growth_star');

    // markFeatureSeen 消除 NEW 红点
    useOnboardingStore.getState().markFeatureSeen('growth');
    expect(useOnboardingStore.getState().unseenFeatures).not.toContain('growth');

    // skipActiveGuide 可随时跳过
    useOnboardingStore.getState().startGuide('guide_arena_first');
    expect(useOnboardingStore.getState().activeGuideId).toBe('guide_arena_first');
    useOnboardingStore.getState().skipActiveGuide();
    expect(useOnboardingStore.getState().activeGuideId).toBeNull();
    expect(useOnboardingStore.getState().completedGuides).toContain('guide_arena_first');
  });

  it('回归校验：点【稍后再看】不强弹指引、旧快照不回滚已确认项、deferActiveGuide 不永久跳过、双轨关卡解锁生效', () => {
    const ackSpy = vi.mocked(onboardingApi.ack);
    ackSpy.mockClear();

    // 1. 点【稍后再看】后飞入结束不再自动拉起 pendingGuideId
    useOnboardingStore.getState().syncFromServer({
      newlyUnlocked: ['growth'],
      unseenFeatures: ['growth'],
      completedGuides: [],
      pendingGuideId: 'guide_growth_star',
    });
    useOnboardingStore.getState().ackActiveUnlock(false);
    expect(useOnboardingStore.getState().flyIn?.deferredByUser).toBe(true);
    useOnboardingStore.getState().finishFlyIn();
    expect(useOnboardingStore.getState().activeGuideId).toBeNull();

    // 2. 在途旧快照到达时，不复活本地已确认的 growth 庆典
    useOnboardingStore.getState().syncFromServer({
      newlyUnlocked: ['growth'],
      unseenFeatures: ['growth'],
      completedGuides: [],
      pendingGuideId: null,
    });
    expect(useOnboardingStore.getState().activeUnlockFeature).toBeNull();

    // 3. deferActiveGuide 仅本会话延后，不向服务端发 skipGuide
    ackSpy.mockClear();
    useOnboardingStore.getState().startGuide('guide_capital_collect');
    useOnboardingStore.getState().deferActiveGuide();
    expect(useOnboardingStore.getState().activeGuideId).toBeNull();
    expect(useOnboardingStore.getState().completedGuides).not.toContain('guide_capital_collect');
    expect(ackSpy).not.toHaveBeenCalled();

    // 4. 双轨解锁：Lv.4 未过 stage_1_3 时 enforceStage 拦截；过关或高 5 级老号放行
    expect(isGameplayUnlocked('growth', 4, { enforceStage: true, mainStageId: 'stage_1_2' })).toBe(
      false,
    );
    expect(isGameplayUnlocked('growth', 4, { enforceStage: true, mainStageId: 'stage_1_3' })).toBe(
      true,
    );
    expect(isGameplayUnlocked('growth', 10, { enforceStage: true, mainStageId: null })).toBe(true);
  });
});
