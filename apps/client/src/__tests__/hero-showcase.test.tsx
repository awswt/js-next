import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { HeroState, HeroVisualEntry } from '@js/shared';

// 槽位依赖 WebGL / Live2D 运行时，SSR 单测用轻量替身捕获 UI 实际下发的 surface/tier 契约。
vi.mock('../ui/visual/HeroVisualSlot', async () => {
  const React = await import('react');
  return {
    HeroVisualSlot: (props: { heroId: string; surface?: string; tier?: string }) =>
      React.createElement('div', {
        'data-testid': 'mock-hero-visual-slot',
        'data-hero-id': props.heroId,
        'data-surface': props.surface ?? '',
        'data-tier': props.tier ?? '',
      }),
  };
});

// 3D 背景粒子走 Canvas，SSR 阶段无需真实渲染。
vi.mock('../scenes/hero/HeroBackdropCanvas', () => ({
  HeroBackdropCanvas: () => null,
}));

import { resolveHeroVisual } from '../assets/hero-visual-resolver';
import { buildHeroDisplayList } from '../assets/hero-visuals';
import { HeroStagePanel } from '../ui/panels/HeroStagePanel';
import { HeroModelGallery } from '../ui/visual/HeroModelGallery';
import { HeroShowcaseSlot, HeroVisualModeSwitch } from '../ui/visual/HeroVisualShowcase';
import {
  SHOWCASE_DEFAULT_ORDER,
  SHOWCASE_MODE_LABELS,
  STAGE_DEFAULT_ORDER,
  ascensionTierFromStar,
  buildHeroShowcasePlan,
  describeShowcaseRuntimeStatus,
  filterHeroGalleryItems,
  resolveShowcaseSelection,
  type ShowcaseMode,
} from '../ui/visual/hero-showcase';

const SAMPLE_OWNED: HeroState = {
  id: 'h-main',
  templateId: 'hero_main',
  name: '云策',
  title: '天命掌门',
  faction: 'SHEN',
  quality: 'GOD',
  heroClass: 'WARRIOR',
  level: 12,
  exp: 0,
  star: 2,
  isMainHero: true,
  equipment: {},
  amuletId: null,
  skillIds: [],
  stats: {
    hp: 1500,
    atk: 260,
    def: 120,
    speed: 110,
    critRate: 0.1,
    critDamage: 1.5,
    dodgeRate: 0.05,
    blockRate: 0.05,
    dmgBonus: 0,
    dmgReduction: 0,
    initRage: 0,
  },
};

const FULL_ENTRY: HeroVisualEntry = {
  revision: 'test-rev',
  source: 'runtime-bundle',
  portrait2d: {
    tier1: '/assets/heroes/test/normal.png',
    tier2: '/assets/heroes/test/ascended.png',
    tier3: '/assets/heroes/test/divine.png',
    avatar: '/assets/heroes/test/avatar.png',
  },
  live2d: { runtime: 'layer-rig-v1', entry: '/assets/heroes/test/live2d/rig.json' },
  model3d: { entry: '/assets/heroes/test/model.glb' },
};

const PORTRAIT_ONLY_ENTRY: HeroVisualEntry = {
  revision: 'test-rev',
  source: 'runtime-bundle',
  portrait2d: { tier1: '/assets/heroes/test/normal.png', avatar: '/assets/heroes/test/avatar.png' },
};

const MODEL_ONLY_ENTRY: HeroVisualEntry = {
  revision: 'test-rev',
  source: 'runtime-bundle',
  model3d: { entry: '/assets/heroes/test/model.glb' },
};

function buttonTag(html: string, testId: string): string {
  const match = html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>`));
  if (!match) throw new Error(`未找到按钮 ${testId}`);
  return match[0];
}

function mockSlotTag(html: string): string {
  const match = html.match(/<div[^>]*data-testid="mock-hero-visual-slot"[^>]*>/);
  if (!match) throw new Error('未找到 mock HeroVisualSlot');
  return match[0];
}

function attr(tag: string, name: string): string {
  const match = tag.match(new RegExp(`${name}="([^"]*)"`));
  if (!match) throw new Error(`未找到属性 ${name}`);
  return match[1]!;
}

describe('hero-showcase 纯 UI 选型', () => {
  it('全图鉴数据包含未拥有的 hero_gen_1208，已拥有过滤保留原入口', () => {
    const items = buildHeroDisplayList([SAMPLE_OWNED]);
    const all = filterHeroGalleryItems(items, 'all', '');
    const unowned = all.find((item) => item.templateId === 'hero_gen_1208');
    expect(unowned).toBeDefined();
    expect(unowned!.owned).toBe(false);
    expect(unowned!.catalog.name).toBe('琼霄');

    const owned = filterHeroGalleryItems(items, 'owned', '');
    expect(owned.map((item) => item.templateId)).toEqual(['hero_main']);
    expect(owned.some((item) => item.templateId === 'hero_gen_1208')).toBe(false);

    const nameHits = filterHeroGalleryItems(items, 'all', '琼霄').map((item) => item.templateId);
    expect(nameHits).toContain('hero_gen_1208');
    expect(nameHits.every((id) => items.find((item) => item.templateId === id)!.catalog.name.includes('琼霄'))).toBe(true);
    expect(filterHeroGalleryItems(items, 'all', '1208').map((item) => item.templateId)).toEqual(['hero_gen_1208']);
    // 筛选是纯函数，不修改源目录的拥有状态
    expect(items.find((item) => item.templateId === 'hero_gen_1208')!.owned).toBe(false);
    expect(items.find((item) => item.templateId === 'hero_main')!.owned).toBe(true);
  });

  it('三种形态齐全时都可点，默认优先 Live2D，切换后传给槽的 surface 让 resolver 得到对应 kind', () => {
    const plan = buildHeroShowcasePlan('hero_test', 'tier1', { entry: FULL_ENTRY });
    expect(plan.options.map((option) => [option.mode, option.available])).toEqual([
      ['live2d', true],
      ['model3d', true],
      ['portrait2d', true],
    ]);
    expect(plan.defaultMode).toBe('live2d');

    const expectedSurfaces: Record<ShowcaseMode, string> = {
      live2d: 'stage',
      model3d: 'model',
      portrait2d: 'portrait',
    };
    for (const mode of ['live2d', 'model3d', 'portrait2d'] as const) {
      const selection = resolveShowcaseSelection(plan, mode, SHOWCASE_DEFAULT_ORDER);
      expect(selection.mode).toBe(mode);
      expect(selection.surface).toBe(expectedSurfaces[mode]);
      const resolved = resolveHeroVisual(FULL_ENTRY, { surface: selection.surface!, tier: 'tier1' });
      expect(resolved.kind).toBe(mode);

      const html = renderToStaticMarkup(
        createElement(HeroShowcaseSlot, {
          heroId: 'hero_test',
          tier: 'tier1',
          selection,
        }),
      );
      const slotTag = mockSlotTag(html);
      expect(attr(slotTag, 'data-hero-id')).toBe('hero_test');
      expect(attr(slotTag, 'data-surface')).toBe(expectedSurfaces[mode]);
      expect(attr(slotTag, 'data-tier')).toBe('tier1');
    }
  });

  it('缺失 Live2D/3D 资源时对应模式禁用并给出原因，默认与回退均落到 2D 立绘', () => {
    const plan = buildHeroShowcasePlan('hero_test', 'tier2', { entry: PORTRAIT_ONLY_ENTRY });
    expect(plan.defaultMode).toBe('portrait2d');
    const live2d = plan.options.find((option) => option.mode === 'live2d')!;
    const model3d = plan.options.find((option) => option.mode === 'model3d')!;
    const portrait2d = plan.options.find((option) => option.mode === 'portrait2d')!;
    expect(live2d.available).toBe(false);
    expect(live2d.surface).toBeNull();
    expect(live2d.disabledReason).toContain('Live2D');
    expect(model3d.available).toBe(false);
    expect(model3d.disabledReason).toContain('3D');
    expect(portrait2d.available).toBe(true);

    // 请求不可用的 3D 时回退到 2D，且 tier 原样传给槽
    const fallback = resolveShowcaseSelection(plan, 'model3d', SHOWCASE_DEFAULT_ORDER);
    expect(fallback.mode).toBe('portrait2d');
    expect(fallback.surface).toBe('portrait');
    const html = renderToStaticMarkup(
      createElement(HeroVisualModeSwitch, {
        plan,
        value: fallback.mode,
        onChange: () => undefined,
      }),
    );
    const liveTag = buttonTag(html, 'visual-mode-live2d');
    expect(attr(liveTag, 'data-available')).toBe('false');
    expect(liveTag).toContain('disabled=""');
    expect(attr(liveTag, 'aria-label')).toContain('暂不可用');
    const modelTag = buttonTag(html, 'visual-mode-model3d');
    expect(attr(modelTag, 'data-available')).toBe('false');
    expect(modelTag).toContain('disabled=""');
    const portraitTag = buttonTag(html, 'visual-mode-portrait2d');
    expect(attr(portraitTag, 'data-available')).toBe('true');
    expect(portraitTag).not.toContain('disabled=""');
    expect(attr(portraitTag, 'aria-pressed')).toBe('true');
    expect(html).toContain(SHOWCASE_MODE_LABELS.portrait2d);

    const slotHtml = renderToStaticMarkup(
      createElement(HeroShowcaseSlot, { heroId: 'hero_test', tier: 'tier2', selection: fallback }),
    );
    const slotTag = mockSlotTag(slotHtml);
    expect(attr(slotTag, 'data-surface')).toBe('portrait');
    expect(attr(slotTag, 'data-tier')).toBe('tier2');
  });

  it('仅有 3D 时默认 3D，缺 Live2D/2D 时按钮禁用；完全无条目时给空占位不借用他人立绘', () => {
    const modelOnly = buildHeroShowcasePlan('hero_test', 'tier1', { entry: MODEL_ONLY_ENTRY });
    expect(modelOnly.defaultMode).toBe('model3d');
    expect(modelOnly.options.find((option) => option.mode === 'live2d')!.available).toBe(false);
    expect(modelOnly.options.find((option) => option.mode === 'portrait2d')!.available).toBe(false);
    const requestedLive = resolveShowcaseSelection(modelOnly, 'live2d', SHOWCASE_DEFAULT_ORDER);
    expect(requestedLive.mode).toBe('model3d');
    expect(requestedLive.surface).toBe('model');

    const missing = buildHeroShowcasePlan('hero_missing', 'tier1', { entry: null });
    expect(missing.hasEntry).toBe(false);
    expect(missing.defaultMode).toBeNull();
    expect(missing.options.every((option) => !option.available && option.disabledReason)).toBe(true);
    const noneSelected = resolveShowcaseSelection(missing, 'portrait2d', SHOWCASE_DEFAULT_ORDER);
    expect(noneSelected).toEqual({ mode: null, option: null, surface: null });
    const html = renderToStaticMarkup(
      createElement(HeroShowcaseSlot, {
        heroId: 'hero_missing',
        tier: 'tier1',
        selection: noneSelected,
      }),
    );
    expect(html).toContain('data-testid="hero-showcase-unavailable"');
    expect(html).toContain('该武将暂无可展示形象');
    expect(html).not.toContain('mock-hero-visual-slot');
  });

  it('运行时回退提示与阶位映射', () => {
    const liveFallback = describeShowcaseRuntimeStatus('live2d', 'portrait2d');
    expect(liveFallback.fellBack).toBe(true);
    expect(liveFallback.text).toContain('已自动回退为2D 立绘');
    expect(describeShowcaseRuntimeStatus('model3d', 'model3d')).toEqual({
      text: '拖拽 360° 旋转 · 滚轮/双指缩放',
      fellBack: false,
    });
    expect(describeShowcaseRuntimeStatus('live2d', 'none').fellBack).toBe(true);
    expect(describeShowcaseRuntimeStatus(null, null).fellBack).toBe(false);
    expect(ascensionTierFromStar(1)).toBe('tier1');
    expect(ascensionTierFromStar(3)).toBe('tier2');
    expect(ascensionTierFromStar(5)).toBe('tier3');
  });
});

describe('形象品鉴全图鉴（HeroModelGallery SSR）', () => {
  it('默认全图鉴列出未拥有的 hero_gen_1208，带未拥有标识且不改变已拥有数据', () => {
    const html = renderToStaticMarkup(
      createElement(HeroModelGallery, {
        heroes: [SAMPLE_OWNED],
        initialSelectedId: 'hero_gen_1208',
        initialMode: 'portrait2d',
      }),
    );
    expect(html).toContain('data-testid="gallery-hero-hero_gen_1208"');
    expect(html).toContain('data-testid="gallery-hero-hero_main"');
    expect(html).toContain('data-testid="model-unowned-badge"');
    expect(html).toContain('未拥有 · 图鉴');
    expect(html).toContain('data-testid="model-unowned-note"');
    expect(html).not.toContain('data-testid="model-owned-badge"');
    expect(attr(buttonTag(html, 'gallery-scope-all'), 'aria-pressed')).toBe('true');

    const slotTag = mockSlotTag(html);
    expect(attr(slotTag, 'data-hero-id')).toBe('hero_gen_1208');
    expect(attr(slotTag, 'data-surface')).toBe('portrait');
    expect(attr(slotTag, 'data-tier')).toBe('tier1');

    // 三模式按钮清晰可见；可用性与真实索引（数据驱动）一致
    const plan = buildHeroShowcasePlan('hero_gen_1208', 'tier1');
    for (const mode of ['live2d', 'model3d', 'portrait2d'] as const) {
      const tag = buttonTag(html, `visual-mode-${mode}`);
      const available = plan.options.find((option) => option.mode === mode)!.available;
      expect(attr(tag, 'data-available')).toBe(available ? 'true' : 'false');
      expect(tag.includes('disabled=""')).toBe(!available);
    }
    expect(html).toContain('Live2D');
    expect(html).toContain('3D 模型');
    expect(html).toContain('2D 立绘');
  });

  it('全图鉴选中 3D 时槽位收到 model surface；默认选择保留已拥有角色入口', () => {
    const html3d = renderToStaticMarkup(
      createElement(HeroModelGallery, {
        heroes: [SAMPLE_OWNED],
        initialSelectedId: 'hero_gen_1208',
        initialMode: 'model3d',
      }),
    );
    const slot3d = mockSlotTag(html3d);
    expect(attr(slot3d, 'data-hero-id')).toBe('hero_gen_1208');
    expect(attr(slot3d, 'data-surface')).toBe('model');

    const defaultHtml = renderToStaticMarkup(createElement(HeroModelGallery, { heroes: [SAMPLE_OWNED] }));
    expect(attr(mockSlotTag(defaultHtml), 'data-hero-id')).toBe('hero_main');
    expect(defaultHtml).toContain('data-testid="model-owned-badge"');
    expect(defaultHtml).not.toContain('data-testid="model-unowned-badge"');
    expect(defaultHtml).toContain('data-testid="gallery-hero-hero_gen_1208"');
    // 切到「已拥有」入口仍然存在
    expect(buttonTag(defaultHtml, 'gallery-scope-owned')).toBeTruthy();
  });

  it('请求 Live2D 时按真实索引数据驱动：已注册则走 stage，未注册/不可用则按优先级回退', () => {
    const plan = buildHeroShowcasePlan('hero_gen_1208', 'tier1');
    const expected = resolveShowcaseSelection(plan, 'live2d', SHOWCASE_DEFAULT_ORDER);
    const html = renderToStaticMarkup(
      createElement(HeroModelGallery, {
        heroes: [SAMPLE_OWNED],
        initialSelectedId: 'hero_gen_1208',
        initialMode: 'live2d',
      }),
    );
    const slotTag = mockSlotTag(html);
    expect(attr(slotTag, 'data-hero-id')).toBe('hero_gen_1208');
    expect(attr(slotTag, 'data-surface')).toBe(expected.surface);
  });
});

describe('HeroStagePanel 全图鉴舞台模式切换（SSR）', () => {
  it('hero_gen_1208 可在舞台选中，3D/2D 模式分别把 model/portrait surface 与 tier 传给槽', () => {
    const html3d = renderToStaticMarkup(
      createElement(HeroStagePanel, { initialTemplateId: 'hero_gen_1208', initialMode: 'model3d' }),
    );
    expect(html3d).toContain('data-testid="hero-stage-panel"');
    expect(html3d).toContain('琼霄');
    const slot3d = mockSlotTag(html3d);
    expect(attr(slot3d, 'data-hero-id')).toBe('hero_gen_1208');
    expect(attr(slot3d, 'data-surface')).toBe('model');
    expect(attr(slot3d, 'data-tier')).toBe('tier1');
    expect(html3d).toContain('data-testid="stage-visual-status"');
    for (const mode of ['live2d', 'model3d', 'portrait2d'] as const) {
      expect(buttonTag(html3d, `visual-mode-${mode}`)).toBeTruthy();
    }
    expect(buttonTag(html3d, 'visual-mode-model3d')).not.toContain('disabled=""');
    expect(buttonTag(html3d, 'visual-mode-portrait2d')).not.toContain('disabled=""');

    const html2d = renderToStaticMarkup(
      createElement(HeroStagePanel, { initialTemplateId: 'hero_gen_1208', initialMode: 'portrait2d' }),
    );
    const slot2d = mockSlotTag(html2d);
    expect(attr(slot2d, 'data-hero-id')).toBe('hero_gen_1208');
    expect(attr(slot2d, 'data-surface')).toBe('portrait');
    expect(attr(slot2d, 'data-tier')).toBe('tier1');

    const plan = buildHeroShowcasePlan('hero_gen_1208', 'tier1');
    const expectedLive = resolveShowcaseSelection(plan, 'live2d', STAGE_DEFAULT_ORDER);
    const htmlLive = renderToStaticMarkup(
      createElement(HeroStagePanel, { initialTemplateId: 'hero_gen_1208', initialMode: 'live2d' }),
    );
    const slotLive = mockSlotTag(htmlLive);
    expect(attr(slotLive, 'data-hero-id')).toBe('hero_gen_1208');
    expect(attr(slotLive, 'data-surface')).toBe(expectedLive.surface);
    const liveAvailable = plan.options.find((option) => option.mode === 'live2d')!.available;
    const liveTag = buttonTag(htmlLive, 'visual-mode-live2d');
    expect(attr(liveTag, 'data-available')).toBe(liveAvailable ? 'true' : 'false');
    expect(liveTag.includes('disabled=""')).toBe(!liveAvailable);
  });
});
