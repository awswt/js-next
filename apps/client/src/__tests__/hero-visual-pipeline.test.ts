import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import type { AnimationClip } from 'three';
import {
  HERO_VISUAL_INDEX_SCHEMA_VERSION,
  HeroVisualPolicySchema,
  type HeroVisualEntry,
  type HeroVisualPolicy,
} from '@js/shared';
import {
  HERO_VISUAL_INDEX,
  getHeroLive2DBinding,
  getHeroModel3DBinding,
  getHeroModel3DUrl,
  getHeroVisualEntry,
  getHeroVisualIndex,
  hasHeroModel3D,
  parseHeroVisualIndex,
} from '../assets/hero-visual-registry';
import {
  getHeroVisualPolicy,
  resolveHeroVisual,
  selectHeroPortrait2D,
} from '../assets/hero-visual-resolver';
import {
  hasHeroLive2DRuntime,
  mountHeroLive2D,
  registerHeroLive2DRuntime,
  unregisterHeroLive2DRuntime,
} from '../assets/hero-live2d-runtime';
import { resolveHeroActionClipNames } from '../scenes/battle/hero3d/HeroGlbCache';
import { HeroVisualSlot } from '../ui/visual/HeroVisualSlot';

const completeEntry: HeroVisualEntry = {
  revision: 'test-rev-1',
  source: 'runtime-bundle',
  portrait2d: {
    tier1: '/anime-heroes/portraits/hero_test_t1.webp',
    tier2: '/anime-heroes/portraits/hero_test_t2.webp',
    avatar: '/anime-heroes/avatars/hero_test.webp',
  },
  live2d: {
    runtime: 'cubism4',
    entry: '/anime-heroes/live2d/hero_test/hero_test.model3.json',
    fit: { scale: 1.05, offsetY: -2 },
  },
  model3d: {
    entry: '/assets/models/heroes/hero_test.glb',
    actions: { idle: { clip: 'Idle_Loop' }, attack: { clip: 'Attack_01' } },
  },
};

afterEach(() => {
  unregisterHeroLive2DRuntime('layer-rig-v1');
  unregisterHeroLive2DRuntime('cubism4');
});

describe('hero-visual 注册表与契约', () => {
  it('基线索引通过契约校验，条目与立绘/3D 文件来自扫描结果', () => {
    const index = getHeroVisualIndex();
    expect(index).toBe(HERO_VISUAL_INDEX);
    expect(index.schemaVersion).toBe(HERO_VISUAL_INDEX_SCHEMA_VERSION);
    expect(Object.keys(index.heroes).length).toBeGreaterThanOrEqual(390);
    expect(getHeroVisualEntry('hero_main')).not.toBeNull();
    for (const [id, entry] of Object.entries(index.heroes)) {
      expect(entry.revision.length).toBeGreaterThan(0);
      if (entry.portrait2d?.tier1) expect(entry.portrait2d.tier1).toBe(`/anime-heroes/portraits/${id}_t1.webp`);
      if (entry.model3d) expect(entry.model3d.entry.startsWith('/assets/models/heroes/')).toBe(true);
    }
  });

  it('精确按 templateId 查模型，未知 ID 与原型链键返回 null，绝不借用他人模型', () => {
    expect(hasHeroModel3D('hero_main')).toBe(true);
    expect(hasHeroModel3D('hero_gen_2')).toBe(true);
    expect(getHeroModel3DUrl('hero_gen_2')).toBe('/assets/models/heroes/hero_gen_2.glb');
    expect(getHeroModel3DBinding('hero_gen_2')?.entry).toBe('/assets/models/heroes/hero_gen_2.glb');
    expect(hasHeroModel3D('unknown_hero_999')).toBe(false);
    expect(getHeroModel3DUrl('unknown_hero_999')).toBeNull();
    expect(getHeroVisualEntry('__proto__')).toBeNull();
    expect(getHeroVisualEntry('toString')).toBeNull();
    expect(getHeroModel3DBinding('')).toBeNull();
  });

  it('Live2D 绑定读取在无绑定或未知 ID 时安全返回 null', () => {
    expect(getHeroLive2DBinding('unknown_hero_999')).toBeNull();
    const idsWithLive2D = Object.entries(HERO_VISUAL_INDEX.heroes).filter(([, entry]) => entry.live2d);
    for (const [id, entry] of idsWithLive2D) {
      expect(getHeroLive2DBinding(id)).toEqual(entry.live2d);
    }
  });

  it('parseHeroVisualIndex 拒绝错误版本/结构并返回 null', () => {
    expect(parseHeroVisualIndex(null)).toBeNull();
    expect(parseHeroVisualIndex({ schemaVersion: 2, generatedAt: 'now', heroes: {} })).toBeNull();
    expect(parseHeroVisualIndex({ schemaVersion: 1, generatedAt: 'now', heroes: { 'bad id!': completeEntry } })).toBeNull();
    const minimal = {
      schemaVersion: 1,
      generatedAt: '2026-12-19T00:00:00.000Z',
      heroes: { hero_test: completeEntry },
    };
    expect(parseHeroVisualIndex(minimal)?.heroes.hero_test?.live2d?.runtime).toBe('cubism4');
  });
});

describe('hero-visual 表现层解析策略（data/tables 外置）', () => {
  it('默认策略覆盖所有表现层且配置合法', () => {
    const policy = getHeroVisualPolicy();
    expect(HeroVisualPolicySchema.safeParse(policy).success).toBe(true);
    expect(policy.surfaces.stage.slice(0, 2)).toEqual(['live2d', 'portrait2d']);
    expect(policy.surfaces.roster[0]).toBe('portrait2d');
    expect(policy.surfaces.battle[0]).toBe('model3d');
    expect(policy.surfaces.model).toEqual(['model3d', 'live2d', 'portrait2d']);
  });

  it('stage：Live2D 优先，缺席/不可用时回退高阶立绘，再尝试 3D', () => {
    expect(resolveHeroVisual(completeEntry, { surface: 'stage' })).toMatchObject({
      kind: 'live2d',
      binding: { runtime: 'cubism4' },
    });
    const tier2 = resolveHeroVisual(completeEntry, { surface: 'stage', tier: 'tier2', unavailableKinds: ['live2d'] });
    expect(tier2).toEqual({
      kind: 'portrait2d',
      url: '/anime-heroes/portraits/hero_test_t2.webp',
      tier: 'tier2',
    });
    const noLive2D = { ...completeEntry, portrait2d: undefined };
    const model = resolveHeroVisual(noLive2D, { surface: 'stage', unavailableKinds: ['live2d'] });
    expect(model).toMatchObject({ kind: 'model3d', binding: { entry: '/assets/models/heroes/hero_test.glb' } });
  });

  it('roster 卡片先静态立绘；model 品鉴页先 3D，再 Live2D，最后立绘', () => {
    expect(resolveHeroVisual(completeEntry, { surface: 'roster' })).toMatchObject({
      kind: 'portrait2d',
      tier: 'tier1',
    });
    expect(resolveHeroVisual(completeEntry, { surface: 'battle' }).kind).toBe('model3d');
    expect(resolveHeroVisual(completeEntry, { surface: 'model' }).kind).toBe('model3d');
    expect(resolveHeroVisual(completeEntry, { surface: 'model', unavailableKinds: ['model3d'] }).kind).toBe('live2d');
    expect(
      resolveHeroVisual(completeEntry, { surface: 'model', unavailableKinds: ['model3d', 'live2d'] }),
    ).toMatchObject({ kind: 'portrait2d', tier: 'tier1' });
  });

  it('全部形态缺席时返回 none（不抛异常、不借用其他武将）', () => {
    expect(resolveHeroVisual(null, { surface: 'stage' })).toEqual({ kind: 'none', reason: 'no-entry' });
    expect(resolveHeroVisual({ revision: 'empty', source: 'runtime-bundle' }, { surface: 'stage' })).toEqual({
      kind: 'none',
      reason: 'no-asset',
    });
    expect(
      resolveHeroVisual(completeEntry, {
        surface: 'model',
        unavailableKinds: ['model3d', 'live2d', 'portrait2d'],
      }),
    ).toEqual({ kind: 'none', reason: 'no-asset' });
  });

  it('selectHeroPortrait2D 按请求层级→tier1→tier2→tier3→avatar 去重回退', () => {
    expect(selectHeroPortrait2D(completeEntry.portrait2d, 'tier3')).toEqual({
      url: '/anime-heroes/portraits/hero_test_t1.webp',
      tier: 'tier1',
    });
    expect(selectHeroPortrait2D({ tier3: '/t3.webp', avatar: '/a.webp' }, 'tier2')).toEqual({
      url: '/t3.webp',
      tier: 'tier3',
    });
    expect(selectHeroPortrait2D({ avatar: '/a.webp' })).toEqual({ url: '/a.webp', tier: 'avatar' });
    expect(selectHeroPortrait2D({}, 'tier1')).toBeNull();
    expect(selectHeroPortrait2D(undefined)).toBeNull();
  });

  it('支持注入自定义策略覆盖默认顺序', () => {
    const custom: HeroVisualPolicy = {
      schemaVersion: 1,
      surfaces: {
        stage: ['portrait2d', 'live2d', 'model3d'],
        roster: ['live2d', 'model3d', 'portrait2d'],
        battle: ['portrait2d', 'model3d', 'live2d'],
        portrait: ['model3d', 'live2d', 'portrait2d'],
        model: ['portrait2d', 'model3d', 'live2d'],
      },
    };
    expect(resolveHeroVisual(completeEntry, { surface: 'stage', policy: custom }).kind).toBe('portrait2d');
    expect(resolveHeroVisual(completeEntry, { surface: 'model', policy: custom }).kind).toBe('portrait2d');
  });
});

describe('Live2D 可缺席运行时注册表', () => {
  const binding = completeEntry.live2d!;

  it('未注册适配器时立即返回 unavailable，不抛异常', async () => {
    expect(hasHeroLive2DRuntime('layer-rig-v1')).toBe(false);
    const result = await mountHeroLive2D({} as HTMLElement, { ...binding, runtime: 'layer-rig-v1' });
    expect(result).toEqual({ ok: false, reason: 'runtime-not-installed:layer-rig-v1' });
  });

  it('注册/卸载适配器与 destroy 句柄生命周期正确', async () => {
    let mountCount = 0;
    let destroyCount = 0;
    const fakeHost = {} as HTMLElement;
    const unregister = registerHeroLive2DRuntime('layer-rig-v1', async (host, received) => {
      mountCount += 1;
      expect(host).toBe(fakeHost);
      expect(received.entry).toBe(binding.entry);
      return { ok: true, handle: { destroy: () => { destroyCount += 1; } } };
    });
    try {
      expect(hasHeroLive2DRuntime('layer-rig-v1')).toBe(true);
      const result = await mountHeroLive2D(fakeHost, { ...binding, runtime: 'layer-rig-v1' });
      expect(result.ok).toBe(true);
      if (result.ok) result.handle.destroy();
      expect(mountCount).toBe(1);
      expect(destroyCount).toBe(1);
    } finally {
      unregister();
    }
    expect(hasHeroLive2DRuntime('layer-rig-v1')).toBe(false);
  });

  it('适配器抛错被包裹为 ok:false 的 unavailable 结果', async () => {
    registerHeroLive2DRuntime('cubism4', async () => {
      throw new Error('pixi-init-failed');
    });
    const result = await mountHeroLive2D({} as HTMLElement, binding);
    expect(result).toEqual({ ok: false, reason: 'pixi-init-failed' });
  });
});

describe('HeroVisualSlot 展示槽', () => {
  it('已知武将按策略渲染静态立绘，未知武将渲染安全占位而不抛异常', () => {
    const portraitHtml = renderToStaticMarkup(
      createElement(HeroVisualSlot, { heroId: 'hero_main', surface: 'portrait', tier: 'tier2' }),
    );
    expect(portraitHtml).toContain('data-visual-kind="portrait2d"');
    expect(portraitHtml).toContain('src="/anime-heroes/portraits/hero_main_t2.webp"');

    const missingHtml = renderToStaticMarkup(
      createElement(HeroVisualSlot, { heroId: 'unknown_hero_999', surface: 'stage' }),
    );
    expect(missingHtml).toContain('data-visual-kind="none"');
    expect(missingHtml).toContain('data-testid="hero-visual-placeholder"');
    expect(missingHtml).toContain('unknown_hero_999');
  });
});

describe('3D 逻辑动作 → GLB 实际 clip 名映射', () => {
  const clip = (name: string) => ({ name }) as AnimationClip;

  it('无动画时返回空映射；显式 actions 优先，其余大小写不敏感匹配，缺失回退 idle', () => {
    expect(resolveHeroActionClipNames(completeEntry.model3d!, [])).toEqual({});
    const clips = [clip('Idle_Loop'), clip('Attack_01'), clip('Hit'), clip('Swing_Ult')];
    const resolved = resolveHeroActionClipNames(completeEntry.model3d!, clips);
    expect(resolved).toEqual({
      idle: 'Idle_Loop',
      showcase_idle: 'Idle_Loop',
      attack: 'Attack_01',
      hit: 'Hit',
      ultimate: 'Idle_Loop',
      die: 'Idle_Loop',
    });
  });

  it('显式动作名不存在时回退逻辑名匹配，再回退首个 clip；无绑定也能解析', () => {
    const clips = [clip('Open'), clip('attack')];
    const resolved = resolveHeroActionClipNames(
      { entry: '/assets/models/heroes/x.glb', actions: { attack: { clip: 'Missing' } } },
      clips,
    );
    expect(resolved).toEqual({
      idle: 'Open',
      showcase_idle: 'Open',
      attack: 'attack',
      hit: 'Open',
      ultimate: 'Open',
      die: 'Open',
    });
    expect(resolveHeroActionClipNames(null, [clip('Swing')]).attack).toBe('Swing');
  });
});
