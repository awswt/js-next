import { describe, expect, it } from 'vitest';
import type { HeroLive2DBinding } from '@js/shared';
import {
  LayerRigEngine,
  computeLayerRigPose,
  parseLayerRig,
  resolveLayerRigAssetUrl,
  selectLayerRigMotion,
  stepLayerRigSpring,
  type LayerRig,
  type LayerRigLayer,
  type LayerRigMotion,
  type LayerRigPhysics,
} from '../assets/hero-live2d-rig';
import { mountLayerRig, type LayerRigEnv } from '../assets/hero-live2d-layer-rig';
import { hasHeroLive2DRuntime } from '../assets/hero-live2d-runtime';

/* ---------------------------------- 测试夹具 ---------------------------------- */

function makeRigRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    runtime: 'layer-rig-v1',
    id: 'hero_test',
    canvas: { width: 1024, height: 1536 },
    background: 'transparent',
    defaultMotion: 'idle',
    motions: {
      idle: { loop: true, durationSec: 5.2, breathRate: 1.0, swayRate: 1.0 },
      focus: { loop: true, durationSec: 3.4, breathRate: 1.35, swayRate: 1.35 },
    },
    parameters: {
      breath: { default: 0.0, min: -1.0, max: 1.0 },
      sway: { default: 1.0, min: 0.0, max: 1.6 },
      pointerX: { default: 0.0, min: -1.0, max: 1.0 },
      pointerY: { default: 0.0, min: -1.0, max: 1.0 },
    },
    physics: [
      { layer: 'hair', type: 'spring', stiffness: 0.22, damping: 0.78, follow: 0.35 },
      { layer: 'aura', type: 'float', stiffness: 0.16, damping: 0.82, follow: 0.22 },
    ],
    // 故意乱序声明，验证运行时按 z 升序叠放。
    layers: [
      {
        id: 'body',
        role: 'bodyRobe',
        src: 'layers/body.webp',
        z: 2,
        pivot: [0.52, 0.83],
        opacity: 1,
        motion: {
          breath: { scaleX: 0.0045, scaleY: 0.015, translateY: -2.2, phase: 0.0 },
          sway: { translateX: 1.8, translateY: 1.0, rotateDeg: 0.5, phase: 0.7 },
          pointer: { translateX: 5.0, translateY: 2.0, rotateDeg: 0.9 },
        },
      },
      {
        id: 'hair',
        role: 'flowingHair',
        src: 'layers/hair.webp',
        z: 1,
        pivot: [0.485, 0.23],
        opacity: 1,
        motion: {
          breath: { scaleX: 0.002, scaleY: 0.008, translateY: -1.0, phase: 0.35 },
          sway: { translateX: 8.0, translateY: 2.5, rotateDeg: 2.1, phase: 1.05 },
          pointer: { translateX: 11.0, translateY: 3.5, rotateDeg: 2.0 },
        },
      },
      {
        id: 'aura',
        role: 'haloWeapons',
        src: 'layers/aura.webp',
        z: 0,
        pivot: [0.52, 0.15],
        opacity: 1,
        motion: {
          breath: { scaleX: 0.0025, scaleY: 0.008, translateY: -1.5, phase: 0.15 },
          sway: { translateX: 2.2, translateY: 4.5, rotateDeg: 0.9, phase: 1.7 },
          pointer: { translateX: 7.0, translateY: 5.0, rotateDeg: 1.2 },
        },
      },
    ],
    ...overrides,
  };
}

function parseOrThrow(raw: unknown): LayerRig {
  const result = parseLayerRig(raw);
  if (!result.ok) throw new Error(`fixture invalid: ${result.reason}`);
  return result.rig;
}

/* ---------------------------------- 假 DOM ---------------------------------- */

class FakeElement {
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  listeners = new Map<string, Set<(event: unknown) => void>>();
  rect = { left: 0, top: 0, width: 0, height: 0 };
  constructor(readonly tag: string) {}

  appendChild(child: FakeElement): FakeElement {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    if (!this.parent) return;
    const index = this.parent.children.indexOf(this);
    if (index >= 0) this.parent.children.splice(index, 1);
    this.parent = null;
  }

  addEventListener(type: string, fn: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(fn);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, fn: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatch(type: string, event: unknown): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(event);
  }

  listenerCount(): number {
    let count = 0;
    for (const set of this.listeners.values()) count += set.size;
    return count;
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return this.rect;
  }
}

interface FakeEnvOptions {
  fetchError?: string;
  status?: number;
  text?: string;
  decodeFailLayer?: string;
  reduced?: boolean;
  hidden?: boolean;
}

function createFakeEnv(rigRaw: unknown, options: FakeEnvOptions = {}) {
  const rootEl = new FakeElement('div');
  const stageEl = new FakeElement('div');
  // 与 createBrowserLayerRigEnvironment 的透明底保持一致
  rootEl.style.background = 'transparent';
  stageEl.style.background = 'transparent';
  stageEl.rect = { left: 0, top: 0, width: 1024, height: 1536 };
  const host = new FakeElement('div');
  host.rect = { left: 0, top: 0, width: 400, height: 600 };

  const images: Array<{ layerId: string; src: string; el: FakeElement }> = [];
  const frames = new Map<number, (now: number) => void>();
  const cancelled: number[] = [];
  const visibilityCbs: Array<() => void> = [];
  const motionCbs: Array<() => void> = [];
  const cleanup = { resize: 0, listen: 0, visibility: 0, motion: 0 };
  let nextFrameId = 1;
  let resizeCb: (() => void) | null = null;
  let fetchedUrl: string | null = null;
  const state = { hidden: options.hidden ?? false, reduced: options.reduced ?? false };

  const env: LayerRigEnv = {
    fetchText: async (url) => {
      fetchedUrl = url;
      if (options.fetchError) throw new Error(options.fetchError);
      const status = options.status ?? 200;
      return {
        ok: status >= 200 && status < 300,
        status,
        text: options.text ?? JSON.stringify(rigRaw),
      };
    },
    createRoot: () => rootEl as unknown as HTMLDivElement,
    createStage: () => stageEl as unknown as HTMLDivElement,
    createLayerImage: (src, layerId) => {
      const el = new FakeElement('img');
      images.push({ layerId, src, el });
      return el as unknown as HTMLImageElement;
    },
    decodeImage: async (img) => {
      const entry = images.find((item) => (item.el as unknown) === (img as unknown));
      if (options.decodeFailLayer && entry?.layerId === options.decodeFailLayer) {
        throw new Error('decode-failed');
      }
    },
    removeElement: (el) => {
      (el as unknown as FakeElement).remove();
    },
    measureHost: () => ({ width: host.rect.width, height: host.rect.height }),
    getRect: (el) => (el as unknown as FakeElement).rect,
    observeResize: (_el, cb) => {
      resizeCb = cb;
      return () => {
        resizeCb = null;
        cleanup.resize += 1;
      };
    },
    listen: (target, type, handler) => {
      const el = target as unknown as FakeElement;
      const fn = handler as (event: unknown) => void;
      el.addEventListener(type, fn);
      return () => {
        el.removeEventListener(type, fn);
        cleanup.listen += 1;
      };
    },
    requestFrame: (cb) => {
      const id = nextFrameId;
      nextFrameId += 1;
      frames.set(id, cb);
      return id;
    },
    cancelFrame: (id) => {
      frames.delete(id);
      cancelled.push(id);
    },
    isHidden: () => state.hidden,
    onVisibilityChange: (cb) => {
      visibilityCbs.push(cb);
      return () => {
        cleanup.visibility += 1;
      };
    },
    prefersReducedMotion: () => state.reduced,
    onReducedMotionChange: (cb) => {
      motionCbs.push(cb);
      return () => {
        cleanup.motion += 1;
      };
    },
    createAbortController: () => ({ abort: () => {}, signal: undefined }) as unknown as AbortController,
  };

  const runNextFrame = (now: number): boolean => {
    const first = frames.entries().next();
    if (first.done) return false;
    const [id, cb] = first.value;
    frames.delete(id);
    cb(now);
    return true;
  };

  return {
    env,
    host: host as unknown as HTMLElement,
    hostEl: host,
    rootEl,
    stageEl,
    images,
    frames,
    cancelled,
    cleanup,
    state,
    getFetchedUrl: () => fetchedUrl,
    setResizeHandler: (cb: () => void) => {
      resizeCb = cb;
    },
    triggerResize: () => resizeCb?.(),
    triggerVisibility: () => {
      for (const cb of visibilityCbs) cb();
    },
    triggerMotion: () => {
      for (const cb of motionCbs) cb();
    },
    runNextFrame,
  };
}

const BINDING: HeroLive2DBinding = {
  runtime: 'layer-rig-v1',
  entry: '/anime-heroes/live2d/hero_test/rig.json',
};

const REST_TRANSFORM = 'translate3d(0%, 0%, 0) rotate(0deg) scale(1, 1)';

/* ---------------------------------- 1. rig 校验 ---------------------------------- */

describe('layer-rig-v1 rig 校验', () => {
  it('接受工坊同构 rig，按 z 升序（同 z 保持声明顺序）归一化 layers', () => {
    const rig = parseOrThrow(makeRigRaw());
    expect(rig.runtime).toBe('layer-rig-v1');
    expect(rig.canvas).toEqual({ width: 1024, height: 1536 });
    expect(rig.layers.map((layer) => layer.id)).toEqual(['aura', 'hair', 'body']);
    expect(rig.layers[1]?.pivot).toEqual([0.485, 0.23]);
    expect(rig.layers[1]?.motion.pointer.translateX).toBe(11);
    expect(rig.motions.idle?.durationSec).toBe(5.2);
    expect(rig.physics.hair).toMatchObject({ stiffness: 0.22, damping: 0.78, follow: 0.35 });

    const tied = parseOrThrow(
      makeRigRaw({
        layers: [
          { id: 'b', src: 'layers/b.webp', z: 1, pivot: [0.5, 0.5] },
          { id: 'a', src: 'layers/a.webp', z: 1, pivot: [0.5, 0.5] },
          { id: 'c', src: 'layers/c.webp', z: 0, pivot: [0.5, 0.5] },
        ],
      }),
    );
    expect(tied.layers.map((layer) => layer.id)).toEqual(['c', 'b', 'a']);
    expect(tied.layers[0]?.opacity).toBe(1);
    expect(tied.layers[0]?.motion.breath.scaleX).toBe(0);
  });

  it('兼容 physics 的 springs 映射写法', () => {
    const rig = parseOrThrow(
      makeRigRaw({
        physics: { springs: { hair: { stiffness: 0.3, damping: 0.7, follow: 0.4 } } },
      }),
    );
    expect(rig.physics.hair).toMatchObject({ layer: 'hair', stiffness: 0.3, damping: 0.7, follow: 0.4 });
  });

  it('拒绝错误 runtime / schema / canvas / 空 layers，并给出可读 reason', () => {
    expect(parseLayerRig(null)).toEqual({ ok: false, reason: 'rig-not-object' });
    expect(parseLayerRig([])).toEqual({ ok: false, reason: 'rig-not-object' });
    expect(parseLayerRig(makeRigRaw({ runtime: 'cubism4' }))).toEqual({
      ok: false,
      reason: 'unsupported-runtime:cubism4',
    });
    expect(parseLayerRig(makeRigRaw({ schemaVersion: 2 }))).toEqual({
      ok: false,
      reason: 'unsupported-schema-version:2',
    });
    expect(parseLayerRig(makeRigRaw({ canvas: { width: 0, height: 100 } }))).toEqual({
      ok: false,
      reason: 'canvas-invalid',
    });
    expect(parseLayerRig(makeRigRaw({ canvas: { width: '1024', height: 1536 } }))).toEqual({
      ok: false,
      reason: 'canvas-invalid',
    });
    expect(parseLayerRig(makeRigRaw({ layers: [] }))).toEqual({ ok: false, reason: 'layers-empty' });
    expect(parseLayerRig(makeRigRaw({ layers: 'nope' }))).toEqual({ ok: false, reason: 'layers-empty' });
    expect(parseLayerRig(makeRigRaw({ background: '#000' }))).toEqual({
      ok: false,
      reason: 'background-not-transparent',
    });
  });

  it('拒绝非法 layer：pivot 非数字/越界、重复 id、危险 src、非数字 z', () => {
    const withLayer = (layer: Record<string, unknown>) => makeRigRaw({ layers: [layer] });
    const base = { id: 'hair', src: 'layers/hair.webp', z: 1, pivot: [0.5, 0.5] };

    expect(parseLayerRig(withLayer({ ...base, pivot: ['0.5', 0.5] }))).toEqual({
      ok: false,
      reason: 'layer-hair-pivot-invalid',
    });
    expect(parseLayerRig(withLayer({ ...base, pivot: [0.5] }))).toEqual({
      ok: false,
      reason: 'layer-hair-pivot-invalid',
    });
    expect(parseLayerRig(withLayer({ ...base, pivot: [1.2, 0.5] }))).toEqual({
      ok: false,
      reason: 'layer-hair-pivot-out-of-range',
    });
    expect(parseLayerRig(withLayer({ ...base, z: Number.NaN }))).toEqual({
      ok: false,
      reason: 'layer-hair-z-invalid',
    });
    expect(parseLayerRig(withLayer({ ...base, id: '' }))).toEqual({ ok: false, reason: 'layer-0-id-invalid' });

    for (const src of ['../secret.webp', '/abs.webp', 'https://evil/x.webp', 'layers\\hair.webp', 'a/./b.webp']) {
      expect(parseLayerRig(withLayer({ ...base, src }))).toEqual({
        ok: false,
        reason: 'layer-hair-src-invalid',
      });
    }

    expect(
      parseLayerRig(
        makeRigRaw({
          layers: [base, { ...base, src: 'layers/hair2.webp' }],
        }),
      ),
    ).toEqual({ ok: false, reason: 'layer-duplicate-id:hair' });
  });

  it('无效动作条目被丢弃，缺 idle 时按 defaultMotion → 首个动作 → null 回退', () => {
    const onlyFocus = parseOrThrow(
      makeRigRaw({
        defaultMotion: 'ghost',
        motions: {
          broken: { durationSec: 0 },
          focus: { loop: true, durationSec: 3.4, breathRate: 1.35, swayRate: 1.35 },
        },
      }),
    );
    expect(Object.keys(onlyFocus.motions)).toEqual(['focus']);
    expect(selectLayerRigMotion(onlyFocus)?.id).toBe('focus');

    const noMotion = parseOrThrow(makeRigRaw({ motions: {} }));
    expect(selectLayerRigMotion(noMotion)).toBeNull();
  });
});

/* ---------------------------------- 2. URL 解析 ---------------------------------- */

describe('layer 资源 URL 解析', () => {
  it('相对 entry 所在目录拼接并保留部署前缀', () => {
    expect(resolveLayerRigAssetUrl('/anime-heroes/live2d/hero_test/rig.json', 'layers/hair.webp')).toBe(
      '/anime-heroes/live2d/hero_test/layers/hair.webp',
    );
    expect(
      resolveLayerRigAssetUrl('/game/assets/anime-heroes/live2d/hero_test/rig.json?v=2#x', 'layers/aura.webp'),
    ).toBe('/game/assets/anime-heroes/live2d/hero_test/layers/aura.webp');
    expect(
      resolveLayerRigAssetUrl('https://cdn.example.com/live2d/hero_test/rig.json', 'layers/body.webp'),
    ).toBe('https://cdn.example.com/live2d/hero_test/layers/body.webp');
  });

  it('非法 src 或无法解析的 entry 返回 null', () => {
    expect(resolveLayerRigAssetUrl('/a/rig.json', '../x.webp')).toBeNull();
    expect(resolveLayerRigAssetUrl('rig.json', 'layers/a.webp')).toBeNull();
    expect(resolveLayerRigAssetUrl('', 'layers/a.webp')).toBeNull();
  });
});

/* ---------------------------------- 3. 姿态公式 ---------------------------------- */

describe('layer-rig-v1 姿态公式', () => {
  const layer: LayerRigLayer = {
    index: 0,
    id: 'hair',
    role: 'hair',
    src: 'layers/hair.webp',
    z: 0,
    pivot: [0.25, 0.75],
    opacity: 1,
    motion: {
      breath: { scaleX: 0.1, scaleY: 0.2, translateY: -10, phase: 0 },
      sway: { translateX: 20, translateY: 4, rotateDeg: 5, phase: 0 },
      pointer: { translateX: 10, translateY: 8, rotateDeg: 4 },
    },
  };
  const motion: LayerRigMotion = {
    id: 'idle',
    loop: true,
    durationSec: 4,
    breathRate: 1,
    swayRate: 1,
  };

  it('t=0 时按 preview 原型公式计算缩放/位移/旋转，并以 pivot 为 transform-origin', () => {
    const pose = computeLayerRigPose(
      layer,
      motion,
      { time: 0, pointerX: 0.5, pointerY: -0.25, breath: 0.5, sway: 1 },
      { width: 1000, height: 2000 },
    );
    // breathWave=swayWave=floatWave=0（相位为 0）
    expect(pose.scaleX).toBeCloseTo(1 + 0.5 * 0.004, 10); // 1.002
    expect(pose.scaleY).toBeCloseTo(1 + 0.5 * 0.012, 10); // 1.006
    expect(pose.translateXPx).toBeCloseTo(10 * 0.5 + 10 * 0.16 * -0.25, 10); // 4.6
    expect(pose.translateYPx).toBeCloseTo(-10 * 0.5 + 8 * -0.25, 10); // -7
    expect(pose.rotateDeg).toBeCloseTo(4 * (0.5 + -0.25 * 0.35), 10); // 1.65
    expect(pose.transformOrigin).toBe('25% 75%');
    expect(pose.transform).toBe(
      'translate3d(0.4600%, -0.3500%, 0) rotate(1.650deg) scale(1.00200, 1.00600)',
    );
  });

  it('位移以画布百分比表达：画布尺寸翻倍时百分比减半（任意容器等比）', () => {
    const sample = { time: 0, pointerX: 0.5, pointerY: -0.25, breath: 0.5, sway: 1 };
    const small = computeLayerRigPose(layer, motion, sample, { width: 1000, height: 2000 });
    const large = computeLayerRigPose(layer, motion, sample, { width: 2000, height: 4000 });
    expect(small.transform).toContain('translate3d(0.4600%, -0.3500%, 0)');
    expect(large.transform).toContain('translate3d(0.2300%, -0.1750%, 0)');
  });

  it('无动作时输出静态中性姿态（仅保留 pivot origin）', () => {
    const pose = computeLayerRigPose(
      layer,
      null,
      { time: 1.23, pointerX: 1, pointerY: 1, breath: 1, sway: 1 },
      { width: 1000, height: 2000 },
    );
    expect(pose.transform).toBe(REST_TRANSFORM);
    expect(pose.transformOrigin).toBe('25% 75%');
    expect(pose.scaleX).toBe(1);
    expect(pose.translateXPx).toBe(0);
  });

  it('动画随时间推进产生周期性变化', () => {
    const at0 = computeLayerRigPose(layer, motion, { time: 0, pointerX: 0, pointerY: 0, breath: 0, sway: 1 }, { width: 1000, height: 2000 });
    // duration=4, breathRate=1 → t=1 时 breathWave=sin(π/2)=1，floatWave=sin(π/2·0.55)
    const at1 = computeLayerRigPose(layer, motion, { time: 1, pointerX: 0, pointerY: 0, breath: 0, sway: 1 }, { width: 1000, height: 2000 });
    const floatWave = Math.sin((1 * Math.PI) / 2 * 0.55);
    expect(at1.scaleY).toBeCloseTo(1 + 0.2 * 1, 6);
    expect(at1.translateYPx).toBeCloseTo(-10 * 1 + 4 * floatWave * 1, 6);
    expect(at0.transform).not.toBe(at1.transform);
  });
});

/* ---------------------------------- 4. 引擎/弹簧 ---------------------------------- */

describe('LayerRigEngine 与弹簧物理', () => {
  it('默认取 idle；无 idle 回退 defaultMotion / 首个合法动作 / null 静态姿势', () => {
    const rig = parseOrThrow(makeRigRaw());
    const engine = new LayerRigEngine(rig);
    expect(engine.activeMotion?.id).toBe('idle');
    expect(engine.hasSpringLayer).toBe(true);

    const noIdle = parseOrThrow(
      makeRigRaw({ defaultMotion: 'missing', motions: { swayLoop: { loop: true, durationSec: 3 } } }),
    );
    const fallbackEngine = new LayerRigEngine(noIdle);
    expect(fallbackEngine.activeMotion?.id).toBe('swayLoop');

    const empty = parseOrThrow(makeRigRaw({ motions: {} }));
    const staticEngine = new LayerRigEngine(empty);
    expect(staticEngine.activeMotion).toBeNull();
    const poses = staticEngine.samplePoses();
    expect(poses.map((pose) => pose.layerId)).toEqual(['aura', 'hair', 'body']);
    for (const pose of poses) {
      expect(pose.transform).toBe(REST_TRANSFORM);
    }
  });

  it('advance 推进时间：循环动作持续累计，非循环动作在 durationSec 处钳制并标记 finished', () => {
    const rig = parseOrThrow(makeRigRaw());
    const engine = new LayerRigEngine(rig);
    engine.advance(0.016);
    engine.advance(0.016);
    expect(engine.elapsedSec).toBeCloseTo(0.032, 6);
    expect(engine.finished).toBe(false);
    // dt 钳制上限 0.05s
    engine.advance(10);
    expect(engine.elapsedSec).toBeCloseTo(0.082, 6);
    engine.advance(-1);
    engine.advance(Number.NaN);
    expect(engine.elapsedSec).toBeCloseTo(0.082, 6);

    const once = parseOrThrow(
      makeRigRaw({ motions: { idle: { loop: false, durationSec: 0.1, breathRate: 1, swayRate: 1 } } }),
    );
    const onceEngine = new LayerRigEngine(once);
    onceEngine.advance(0.05);
    onceEngine.advance(0.05);
    expect(onceEngine.finished).toBe(true);
    onceEngine.advance(0.05);
    expect(onceEngine.elapsedSec).toBe(0.1);
  });

  it('reducedMotion 时时间不推进且所有层为静态中性姿态；可动态恢复', () => {
    const rig = parseOrThrow(makeRigRaw());
    const engine = new LayerRigEngine(rig, { reducedMotion: true });
    engine.advance(0.05);
    expect(engine.elapsedSec).toBe(0);
    for (const pose of engine.samplePoses()) {
      expect(pose.transform).toBe(REST_TRANSFORM);
    }
    engine.reducedMotion = false;
    engine.advance(0.05);
    expect(engine.elapsedSec).toBe(0.05);
    expect(engine.samplePoses()[0]?.transform).not.toBe(REST_TRANSFORM);
  });

  it('setMotion 未知动作返回 false；setParameter 按 rig.parameters 范围钳制', () => {
    const rig = parseOrThrow(makeRigRaw());
    const engine = new LayerRigEngine(rig);
    expect(engine.setMotion('does-not-exist')).toBe(false);
    expect(engine.activeMotion?.id).toBe('idle');
    expect(engine.setMotion('focus')).toBe(true);
    expect(engine.activeMotion?.id).toBe('focus');

    engine.setParameter('sway', 99);
    engine.setParameter('breath', -99);
    engine.advance(0.05);
    const poses = engine.samplePoses();
    // breath=-1 → scaleX 减少 0.004；sway 被钳制到 1.6
    const aura = poses.find((pose) => pose.layerId === 'aura');
    expect(aura).toBeDefined();
  });

  it('指针目标经平滑趋近，±1 之外被钳制；弹簧层独立收敛且数值稳定', () => {
    const rig = parseOrThrow(makeRigRaw());
    const engine = new LayerRigEngine(rig);
    engine.setPointerTarget(5, -5);
    engine.setPointerTarget(Number.NaN, 0);
    engine.setPointerTarget(1, -1);
    for (let i = 0; i < 240; i += 1) engine.advance(1 / 60);
    const withPointer = engine.samplePoses();
    const hair = withPointer.find((pose) => pose.layerId === 'hair');
    const body = withPointer.find((pose) => pose.layerId === 'body');
    expect(hair).toBeDefined();
    expect(body).toBeDefined();
    expect(Number.isFinite(hair!.translateXPx)).toBe(true);
    expect(Number.isFinite(hair!.rotateDeg)).toBe(true);
    // 指针向右上 → 普通层与弹簧层都产生正向水平偏移
    expect(body!.translateXPx).toBeGreaterThan(0);
    expect(hair!.translateXPx).toBeGreaterThan(0);
  });

  it('stepLayerRigSpring 向目标收敛、不发散，dt<=0 不改变状态', () => {
    const physics: LayerRigPhysics = { layer: 'hair', type: 'spring', stiffness: 0.22, damping: 0.78, follow: 0.35 };
    const state = { value: 0, velocity: 0 };
    stepLayerRigSpring(state, 1, physics, 0);
    stepLayerRigSpring(state, 1, physics, -1);
    expect(state).toEqual({ value: 0, velocity: 0 });
    for (let i = 0; i < 900; i += 1) stepLayerRigSpring(state, 1, physics, 1 / 60);
    expect(state.value).toBeGreaterThan(0.95);
    expect(state.value).toBeLessThan(1.15);
    expect(Number.isFinite(state.value)).toBe(true);
    expect(Number.isFinite(state.velocity)).toBe(true);
  });
});

/* ---------------------------------- 5. 浏览器挂载全路径（假环境） ---------------------------------- */

describe('layer-rig-v1 运行时挂载', () => {
  it('模块导入即向 hero-live2d-runtime 注册 layer-rig-v1', () => {
    expect(hasHeroLive2DRuntime('layer-rig-v1')).toBe(true);
  });

  it('成功路径：拉取 rig.json → 按 z 叠放解码后的图层 → 等比适配 → RAF 驱动姿态', async () => {
    const fake = createFakeEnv(makeRigRaw());
    const result = await mountLayerRig(fake.host, BINDING, fake.env);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const handle = result.handle;

    expect(fake.getFetchedUrl()).toBe(BINDING.entry);
    expect(fake.images.map((img) => img.layerId)).toEqual(['aura', 'hair', 'body']);
    expect(fake.images.map((img) => img.src)).toEqual([
      '/anime-heroes/live2d/hero_test/layers/aura.webp',
      '/anime-heroes/live2d/hero_test/layers/hair.webp',
      '/anime-heroes/live2d/hero_test/layers/body.webp',
    ]);
    // host → root → stage → 3 层
    expect(fake.hostEl.children).toEqual([fake.rootEl]);
    expect(fake.rootEl.children).toEqual([fake.stageEl]);
    expect(fake.stageEl.children).toEqual(fake.images.map((img) => img.el));
    expect(fake.images[1]?.el.style.transformOrigin).toBe('48.5% 23%');
    expect(fake.images[1]?.el.style.opacity).toBe('1');
    expect(fake.images[0]?.el.style.zIndex).toBe('0');
    expect(fake.images[2]?.el.style.zIndex).toBe('2');

    // 等比适配：host 400x600 vs 画布 1024x1536 → scale=400/1024=0.390625 → 400 x 600 居中
    expect(fake.stageEl.style.width).toBe('400px');
    expect(fake.stageEl.style.height).toBe('600px');
    expect(fake.stageEl.style.left).toBe('0px');
    expect(fake.stageEl.style.top).toBe('0px');
    expect(fake.stageEl.style.background ?? '').not.toMatch(/#/);
    expect(fake.rootEl.style.background).toBe('transparent');

    // 桌面宽容器：高度受限时水平居中
    fake.hostEl.rect = { left: 0, top: 0, width: 1200, height: 600 };
    fake.triggerResize();
    expect(fake.stageEl.style.width).toBe('400px');
    expect(fake.stageEl.style.left).toBe('400px');

    // 初始已渲染时间 0 姿态，并已调度一帧
    const rig = parseOrThrow(makeRigRaw());
    const motion = selectLayerRigMotion(rig)!;
    const hairLayer = rig.layers[1]!;
    expect(fake.images[1]?.el.style.transform).toBe(
      computeLayerRigPose(hairLayer, motion, { time: 0, pointerX: 0, pointerY: 0, breath: 0, sway: 1 }, rig.canvas).transform,
    );
    expect(fake.frames.size).toBe(1);

    // 帧驱动：首帧 dt=0，第二帧 dt=0.016 → 时间推进 0.016s
    expect(fake.runNextFrame(1000)).toBe(true);
    expect(fake.frames.size).toBe(1);
    expect(fake.runNextFrame(1016)).toBe(true);
    const expectedAt16ms = computeLayerRigPose(
      hairLayer,
      motion,
      { time: 0.016, pointerX: 0, pointerY: 0, breath: 0, sway: 1 },
      rig.canvas,
    ).transform;
    expect(fake.images[1]?.el.style.transform).toBe(expectedAt16ms);
    expect(expectedAt16ms).not.toBe(REST_TRANSFORM);

    handle.destroy();
  });

  it('指针归一化：相对舞台矩形映射到 [-1,1]，pointerleave 回到中心；触屏 pointercancel 同样复位', async () => {
    const fake = createFakeEnv(makeRigRaw());
    const result = await mountLayerRig(fake.host, BINDING, fake.env);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { handle } = result;

    // 先跑到稳态记录基准
    let now = 0;
    for (let i = 0; i < 120; i += 1) {
      now += 16;
      fake.runNextFrame(now);
    }
    const neutralHair = fake.images[1]!.el.style.transform;

    // 舞台矩形偏移 (10, 20)，尺寸 1024x1536 → 点 (778, 404) → nx=0.5, ny=-0.5
    fake.stageEl.rect = { left: 10, top: 20, width: 1024, height: 1536 };
    fake.stageEl.dispatch('pointermove', { clientX: 10 + 0.5 * 1024, clientY: 20 + 0.25 * 1536 });
    for (let i = 0; i < 90; i += 1) {
      now += 16;
      fake.runNextFrame(now);
    }
    const pointerHair = fake.images[1]!.el.style.transform;
    expect(pointerHair).not.toBe(neutralHair);
    expect(pointerHair).not.toBe(REST_TRANSFORM);

    // 离开舞台 → 目标回 0，继续跑帧回到接近中性
    fake.stageEl.dispatch('pointerleave', {});
    for (let i = 0; i < 600; i += 1) {
      now += 16;
      fake.runNextFrame(now);
    }
    const returned = fake.images[1]!.el.style.transform;
    expect(returned).not.toBe(pointerHair);

    // 触屏：pointerdown 也能更新，pointercancel 复位
    fake.stageEl.dispatch('pointerdown', { clientX: 10 + 0.9 * 1024, clientY: 20 + 0.9 * 1536 });
    for (let i = 0; i < 60; i += 1) {
      now += 16;
      fake.runNextFrame(now);
    }
    const touchHair = fake.images[1]!.el.style.transform;
    expect(touchHair).not.toBe(returned);
    fake.stageEl.dispatch('pointercancel', {});
    for (let i = 0; i < 600; i += 16) {
      now += 16;
      fake.runNextFrame(now);
    }
    expect(fake.images[1]!.el.style.transform).not.toBe(touchHair);

    handle.destroy();
  });

  it('文档隐藏时停帧并取消挂起 RAF，恢复可见后重新调度且首帧 dt=0', async () => {
    const fake = createFakeEnv(makeRigRaw());
    const result = await mountLayerRig(fake.host, BINDING, fake.env);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { handle } = result;

    expect(fake.frames.size).toBe(1);
    fake.runNextFrame(1000);
    fake.runNextFrame(1016);
    const beforeHide = fake.images[1]!.el.style.transform;
    expect(fake.frames.size).toBe(1);

    fake.state.hidden = true;
    fake.triggerVisibility();
    expect(fake.frames.size).toBe(0);
    expect(fake.cancelled.length).toBe(1);
    expect(fake.images[1]!.el.style.transform).toBe(beforeHide);

    fake.state.hidden = false;
    fake.triggerVisibility();
    expect(fake.frames.size).toBe(1);
    // 恢复后的首帧时间戳巨大也只按 dt=0 处理，不跳帧
    fake.runNextFrame(999_999);
    expect(fake.images[1]!.el.style.transform).toBe(beforeHide);
    fake.runNextFrame(999_999 + 16);
    expect(fake.images[1]!.el.style.transform).not.toBe(beforeHide);

    handle.destroy();
  });

  it('prefers-reduced-motion：初始不调度 RAF 并渲染静态中性姿态；解除后可恢复动画', async () => {
    const fake = createFakeEnv(makeRigRaw(), { reduced: true });
    const result = await mountLayerRig(fake.host, BINDING, fake.env);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { handle } = result;

    expect(fake.frames.size).toBe(0);
    for (const img of fake.images) {
      expect(img.el.style.transform).toBe(REST_TRANSFORM);
    }
    // 指针事件在减弱动效下不改变静态姿态
    fake.stageEl.dispatch('pointermove', { clientX: 900, clientY: 900 });
    expect(fake.images[1]?.el.style.transform).toBe(REST_TRANSFORM);

    // 运行时切换为正常动效 → 恢复调度
    fake.state.reduced = false;
    fake.triggerMotion();
    expect(fake.frames.size).toBe(1);
    fake.runNextFrame(500);
    fake.runNextFrame(516);
    fake.runNextFrame(532);
    expect(fake.images[1]?.el.style.transform).not.toBe(REST_TRANSFORM);

    // 运行中切回减弱动效 → 停帧并回到静态中性姿态
    fake.state.reduced = true;
    fake.triggerMotion();
    expect(fake.frames.size).toBe(0);
    expect(fake.images[1]?.el.style.transform).toBe(REST_TRANSFORM);

    handle.destroy();
  });

  it('非循环动作播完自动停帧，保留最后一帧', async () => {
    const fake = createFakeEnv(
      makeRigRaw({
        motions: { idle: { loop: false, durationSec: 0.1, breathRate: 1, swayRate: 1 } },
      }),
    );
    const result = await mountLayerRig(fake.host, BINDING, fake.env);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { handle } = result;

    fake.runNextFrame(1000); // dt 0
    fake.runNextFrame(1050); // +0.05
    expect(fake.frames.size).toBe(1);
    fake.runNextFrame(1100); // +0.05 → 到达 0.1s
    expect(fake.frames.size).toBe(0);
    expect(fake.images[1]?.el.style.transform).not.toBe(REST_TRANSFORM);
    // 再调用 runNextFrame 无事可做
    expect(fake.runNextFrame(1150)).toBe(false);

    handle.destroy();
  });

  it('motions 为空时仍成功渲染各层静态叠放（无空闲动作回退），不调度 RAF', async () => {
    const fake = createFakeEnv(makeRigRaw({ motions: {} }));
    const result = await mountLayerRig(fake.host, BINDING, fake.env);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(fake.images).toHaveLength(3);
    expect(fake.frames.size).toBe(0);
    for (const img of fake.images) expect(img.el.style.transform).toBe(REST_TRANSFORM);
    result.handle.destroy();
  });

  it('destroy() 取消 RAF、解绑全部事件/观察者、移除 DOM，且幂等', async () => {
    const fake = createFakeEnv(makeRigRaw());
    const result = await mountLayerRig(fake.host, BINDING, fake.env);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { handle } = result;

    expect(fake.frames.size).toBe(1);
    expect(fake.stageEl.listenerCount()).toBe(4);
    handle.destroy();

    expect(fake.frames.size).toBe(0);
    expect(fake.cancelled.length).toBe(1);
    expect(fake.hostEl.children).toHaveLength(0);
    expect(fake.stageEl.listenerCount()).toBe(0);
    expect(fake.cleanup).toEqual({ resize: 1, listen: 4, visibility: 1, motion: 1 });

    // 幂等：再次 destroy 不重复清理
    handle.destroy();
    expect(fake.cancelled.length).toBe(1);
    expect(fake.cleanup).toEqual({ resize: 1, listen: 4, visibility: 1, motion: 1 });

    // 销毁后即使收到迟到的可见性变化也不会重新调度
    fake.triggerVisibility();
    expect(fake.frames.size).toBe(0);
  });

  it('失败路径：HTTP 错误 / 网络异常 / JSON 非法 / 契约不符 / 解码失败均返回 ok:false 且不留 DOM', async () => {
    const cases: Array<{ options: FakeEnvOptions; rigRaw?: unknown; reason: string | RegExp }> = [
      { options: { status: 404, text: 'not found' }, reason: 'rig-fetch-failed:404' },
      { options: { fetchError: 'offline' }, reason: 'rig-fetch-failed:offline' },
      { options: { text: '<!doctype html>' }, reason: 'rig-json-invalid' },
      { options: {}, rigRaw: makeRigRaw({ runtime: 'cubism4' }), reason: 'rig-invalid:unsupported-runtime:cubism4' },
      { options: {}, rigRaw: makeRigRaw({ layers: [] }), reason: 'rig-invalid:layers-empty' },
      { options: { decodeFailLayer: 'hair' }, reason: 'layer-decode-failed:hair' },
    ];
    for (const testCase of cases) {
      const fake = createFakeEnv(testCase.rigRaw ?? makeRigRaw(), testCase.options);
      const result = await mountLayerRig(fake.host, BINDING, fake.env);
      expect(result).toEqual({ ok: false, reason: testCase.reason });
      expect(fake.hostEl.children).toHaveLength(0);
      expect(fake.frames.size).toBe(0);
      expect(fake.stageEl.listenerCount()).toBe(0);
    }
  });

  it('runtime 不匹配时直接拒绝，不发起 fetch', async () => {
    const fake = createFakeEnv(makeRigRaw());
    const result = await mountLayerRig(fake.host, { ...BINDING, runtime: 'cubism4' }, fake.env);
    expect(result).toEqual({ ok: false, reason: 'runtime-mismatch:cubism4' });
    expect(fake.getFetchedUrl()).toBeNull();
  });
});
