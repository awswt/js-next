import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasHeroLive2DRuntime,
  mountHeroLive2D,
  unregisterHeroLive2DRuntime,
} from '../assets/hero-live2d-runtime';
import {
  parseWebglRigV2Manifest,
  computeEyeBlinkScaleY,
  computeMouthMotionScaleY,
} from '../assets/hero-live2d-webgl-rig-v2-manifest';
import { installWebglRigV2Runtime, loadRigLayerTextures, mountWebglRigV2 } from '../assets/hero-live2d-webgl-rig-v2';

/**
 * Node 测试环境 DOM 垫片：本仓库未安装 jsdom 且任务约束零新增 npm 依赖，
 * 用最小元素实现支撑挂载健壮性 / 降级清理用例（无 WebGL 上下文，getContext 恒返回 null）。
 */
interface FakeElement {
  tagName: string;
  style: Record<string, string> & { cssText: string };
  dataset: Record<string, string>;
  parentNode: FakeElement | null;
  children: FakeElement[];
  childElementCount: number;
  textContent: string;
  appendChild<T extends FakeElement>(child: T): T;
  removeChild<T extends FakeElement>(child: T): T;
  remove(): void;
  addEventListener(): void;
  removeEventListener(): void;
  setAttribute(): void;
  getContext(): null;
  getBoundingClientRect(): { width: number; height: number; top: number; left: number };
}

function createFakeElement(tagName: string): FakeElement {
  const el: FakeElement = {
    tagName: tagName.toUpperCase(),
    style: { cssText: '' },
    dataset: {},
    parentNode: null,
    children: [],
    get childElementCount() {
      return this.children.length;
    },
    textContent: '',
    appendChild<T extends FakeElement>(child: T): T {
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    removeChild<T extends FakeElement>(child: T): T {
      const idx = el.children.indexOf(child);
      if (idx >= 0) el.children.splice(idx, 1);
      child.parentNode = null;
      return child;
    },
    remove(): void {
      el.parentNode?.removeChild(el);
    },
    addEventListener(): void {},
    removeEventListener(): void {},
    setAttribute(): void {},
    getContext(): null {
      return null;
    },
    getBoundingClientRect(): { width: number; height: number; top: number; left: number } {
      return { width: 360, height: 540, top: 0, left: 0 };
    },
  };
  return el;
}

function installFakeDom(): void {
  if (typeof (globalThis as { document?: unknown }).document !== 'undefined') return;
  const body = createFakeElement('body');
  const fakeDocument = {
    body,
    createElement: (tag: string) => createFakeElement(tag),
    createElementNS: (_ns: string, tag: string) => createFakeElement(tag),
  };
  Object.defineProperty(globalThis, 'document', { value: fakeDocument, configurable: true, writable: true });
  if (typeof (globalThis as { window?: unknown }).window === 'undefined') {
    Object.defineProperty(globalThis, 'window', {
      value: { location: { href: 'http://localhost/' }, devicePixelRatio: 1, addEventListener(): void {}, removeEventListener(): void {} },
      configurable: true,
      writable: true,
    });
  }
}

beforeEach(() => {
  installFakeDom();
});

const makeValidRig = () => ({
  schemaVersion: 1,
  runtime: 'webgl-rig-v2',
  templateId: 'hero_gen_1208',
  canvas: { width: 1024, height: 1536 },
  layers: [
    { id: 'body', role: 'body', src: 'layers/body.webp', z: 10, pivot: [0.5, 0.86] },
    { id: 'mouth', role: 'mouth', src: 'layers/mouth.webp', z: 21, pivot: [0.5, 0.3] },
    { id: 'eyes', role: 'eyes', src: 'layers/eyes.webp', z: 23, pivot: [0.5, 0.248] },
    { id: 'frontHair', role: 'frontHair', src: 'layers/frontHair.webp', z: 30, pivot: [0.5, 0.16], swayAmp: 13 },
  ],
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  // 每个测试后保证 webgl-rig-v2 恢复已注册状态，避免影响同文件其他测试
  installWebglRigV2Runtime();
});

describe('webgl-rig-v2 runtime registration', () => {
  it('模块导入后自动在注册表中注册 webgl-rig-v2', () => {
    expect(hasHeroLive2DRuntime('webgl-rig-v2')).toBe(true);
  });

  it('installWebglRigV2Runtime 返回的卸载函数与 unregister 均可生效', () => {
    const uninstall = installWebglRigV2Runtime();
    expect(hasHeroLive2DRuntime('webgl-rig-v2')).toBe(true);
    uninstall();
    expect(hasHeroLive2DRuntime('webgl-rig-v2')).toBe(false);
    installWebglRigV2Runtime();
    unregisterHeroLive2DRuntime('webgl-rig-v2');
    expect(hasHeroLive2DRuntime('webgl-rig-v2')).toBe(false);
    installWebglRigV2Runtime();
    expect(hasHeroLive2DRuntime('webgl-rig-v2')).toBe(true);
  });

  it('未安装运行时时 mountHeroLive2D 返回 runtime-not-installed 而不抛异常', async () => {
    unregisterHeroLive2DRuntime('webgl-rig-v2');
    const host = document.createElement('div');
    const res = await mountHeroLive2D(host, { runtime: 'webgl-rig-v2', entry: '/anime-heroes/live2d/hero_gen_1208/rig.json' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain('runtime-not-installed');
  });
});

describe('parseWebglRigV2Manifest (SPEC L40 反刚性晃动硬门)', () => {
  it('合法 rig 解析通过、按 z 升序排列并补齐默认运动参数', () => {
    const raw = makeValidRig();
    raw.layers.reverse();
    const res = parseWebglRigV2Manifest(raw);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.manifest.layers.map((l) => l.z)).toEqual([10, 21, 23, 30]);
      expect(res.manifest.motions.idle).toEqual({ breathPeriodSec: 4.6, swayPeriodSec: 5.8, blinkPeriodSec: 3.7 });
      expect(res.manifest.layers[0]?.mesh).toEqual({ cols: 8, rows: 12 });
    }
  });

  it('拒绝单张整图（图层数 < 4）刚性晃动冒充动态立绘', () => {
    const raw = makeValidRig();
    raw.layers = raw.layers.slice(0, 1);
    const res = parseWebglRigV2Manifest(raw);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('insufficient-independent-layers:1<4');
  });

  it('拒绝缺少独立嘴部层（即使总图层数 >= 4）', () => {
    const raw = makeValidRig();
    raw.layers = raw.layers.filter((l) => l.role !== 'mouth');
    raw.layers.push({ id: 'weapon', role: 'weapon', src: 'layers/weapon.webp', z: 40, pivot: [0.5, 0.5] });
    const res = parseWebglRigV2Manifest(raw);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('missing-independent-eye-or-mouth-layer');
  });

  it('拒绝缺少独立眼部层（即使总图层数 >= 4）', () => {
    const raw = makeValidRig();
    raw.layers = raw.layers.filter((l) => l.role !== 'eyes');
    raw.layers.push({ id: 'ornament', role: 'ornament', src: 'layers/ornament.webp', z: 50, pivot: [0.5, 0.5] });
    const res = parseWebglRigV2Manifest(raw);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('missing-independent-eye-or-mouth-layer');
  });

  it('拒绝越界路径 src、重复 z 值与非本运行时 rig', () => {
    const badPath = makeValidRig();
    (badPath.layers[0] as { src: string }).src = '../secret.png';
    expect(parseWebglRigV2Manifest(badPath).ok).toBe(false);

    const dupZ = makeValidRig();
    dupZ.layers = dupZ.layers.map((layer, idx) => (idx === 1 ? { ...layer, z: 10 } : layer));
    expect(parseWebglRigV2Manifest(dupZ).ok).toBe(false);

    const wrongRuntime = { ...makeValidRig(), runtime: 'layer-rig-v1' };
    expect(parseWebglRigV2Manifest(wrongRuntime).ok).toBe(false);
  });
});

describe('眼部与嘴部独立运动曲线（非整体同变换）', () => {
  it('眼睛在大部分周期睁开=1.0，在眨眼峰值瞬间闭合到约 0.08', () => {
    expect(computeEyeBlinkScaleY(1.0, 3.7)).toBe(1);
    expect(computeEyeBlinkScaleY(3.61, 3.7)).toBeCloseTo(0.08, 5);
    expect(computeEyeBlinkScaleY(1.0, 3.7)).not.toBeCloseTo(computeEyeBlinkScaleY(3.61, 3.7), 2);
  });

  it('嘴部微张随时间连续独立变化', () => {
    const v0 = computeMouthMotionScaleY(0, 4.6);
    const v1 = computeMouthMotionScaleY(1.15, 4.6);
    expect(v0).toBeCloseTo(1.0387, 3);
    expect(v1).toBeGreaterThan(v0);
    expect(Math.abs(v1 - v0)).toBeGreaterThan(0.001);
  });
});

describe('loadRigLayerTextures（贴图乱序完成不得错配图层）', () => {
  it('后发先至：贴图按下标落位到各自图层，material.map 不错配', async () => {
    const pending: Array<{ url: string; resolve: (t: { url: string; dispose(): void }) => void; reject: (e: Error) => void }> = [];
    const layers = [{ src: 'layers/body.webp' }, { src: 'layers/mouth.webp' }, { src: 'layers/eyes.webp' }];
    const promise = loadRigLayerTextures(layers, 'http://localhost/anime-heroes/a/rig.json', (url) =>
      new Promise<{ url: string; dispose(): void }>((resolve, reject) => pending.push({ url, resolve, reject })),
    );
    expect(pending.map((p) => p.url)).toEqual([
      'http://localhost/anime-heroes/a/layers/body.webp',
      'http://localhost/anime-heroes/a/layers/mouth.webp',
      'http://localhost/anime-heroes/a/layers/eyes.webp',
    ]);
    // 乱序完成：eyes(2) → body(0) → mouth(1)
    pending[2]!.resolve({ url: pending[2]!.url, dispose: () => undefined });
    await Promise.resolve();
    pending[0]!.resolve({ url: pending[0]!.url, dispose: () => undefined });
    await Promise.resolve();
    pending[1]!.resolve({ url: pending[1]!.url, dispose: () => undefined });
    const result = await promise;
    expect(result).not.toBeNull();
    expect(result!.map((t) => t?.url)).toEqual(layers.map((l) => `http://localhost/anime-heroes/a/${l.src}`));
  });

  it('任一贴图加载失败：等待全部 settle 后释放已加载贴图并返回 null', async () => {
    const disposed: string[] = [];
    const pending: Array<{ url: string; resolve: (t: { url: string; dispose(): void }) => void; reject: (e: Error) => void }> = [];
    const layers = [{ src: 'a.webp' }, { src: 'b.webp' }, { src: 'c.webp' }];
    const promise = loadRigLayerTextures(layers, 'http://localhost/rig.json', (url) =>
      new Promise<{ url: string; dispose(): void }>((resolve, reject) => pending.push({ url, resolve, reject })),
    );
    pending[0]!.resolve({ url: pending[0]!.url, dispose: () => disposed.push(pending[0]!.url) });
    pending[1]!.reject(new Error('404'));
    // 失败先至时，晚到的成功贴图必须回收，不能泄漏
    pending[2]!.resolve({ url: pending[2]!.url, dispose: () => disposed.push(pending[2]!.url) });
    const result = await promise;
    expect(result).toBeNull();
    expect(disposed.sort()).toEqual(['http://localhost/a.webp', 'http://localhost/c.webp']);
  });
});

describe('mountWebglRigV2 挂载健壮性与降级清理', () => {
  it('binding.runtime 非 webgl-rig-v2 时直接返回 runtime-mismatch 且不请求网络', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const host = document.createElement('div');
    const res = await mountWebglRigV2(host, { runtime: 'layer-rig-v1', entry: '/anime-heroes/live2d/hero_gen_1208/rig.json' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('runtime-mismatch:layer-rig-v1');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(host.childElementCount).toBe(0);
  });

  it('rig.json 不符合独立眼嘴层规范时返回 ok:false 且 host 无残留 DOM', async () => {
    const badRig = { ...makeValidRig(), layers: [makeValidRig().layers[0]] };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(badRig), { status: 200 })));
    const host = document.createElement('div');
    const res = await mountHeroLive2D(host, { runtime: 'webgl-rig-v2', entry: '/anime-heroes/live2d/hero_gen_1208/rig.json' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain('insufficient-independent-layers');
    expect(host.childElementCount).toBe(0);
  });

  it('rig.json HTTP 404 时返回 ok:false 且 host 无残留 DOM', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })));
    const host = document.createElement('div');
    const res = await mountHeroLive2D(host, { runtime: 'webgl-rig-v2', entry: '/anime-heroes/live2d/hero_gen_1208/rig.json' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('rig-fetch-failed:404');
    expect(host.childElementCount).toBe(0);
  });

  it('合法 rig 在 jsdom 无 WebGL 环境下优雅返回 ok:false（不抛出未捕获异常）且不残留 DOM', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(makeValidRig()), { status: 200 })));
    const host = document.createElement('div');
    document.body.appendChild(host);
    // jsdom 下 canvas.getContext('webgl2') 默认返回 null 或抛错，loader 必须内部捕获转成 ok:false 降级
    const res = await mountHeroLive2D(host, { runtime: 'webgl-rig-v2', entry: '/anime-heroes/live2d/hero_gen_1208/rig.json' });
    if (res.ok) {
      // 若未来测试环境配置了 headless-gl 支持真 WebGL，也应能正常销毁
      res.handle.destroy();
      res.handle.destroy(); // destroy 必须幂等
    } else {
      expect(res.reason.length).toBeGreaterThan(0);
      expect(host.childElementCount).toBe(0);
    }
    host.remove();
  });
});
