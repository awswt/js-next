/**
 * layer-rig-v1 浏览器运行时：拉取 rig.json → 校验 → 解码各层纹理 → 按 z 叠放并用 RAF 驱动姿态。
 *
 * 设计要点：
 * - 零新依赖：纯 TypeScript + 原生 DOM/CSS（img 层 + transform），背景始终透明；
 * - 舞台按 rig.canvas 宽高比等比适配任意容器尺寸（ResizeObserver / window.resize 兜底）；
 * - 帧循环只写 `img.style.transform`（无 React setState），隐藏标签页 / 减弱动效 / 非循环动作结束即停帧；
 * - 所有 DOM 操作经 `LayerRigEnvironment` 注入，生产走 `createBrowserLayerRigEnvironment()`，
 *   单测可在 Node 环境注入假环境验证加载、指针、可见性与销毁全路径；
 * - 任何失败都返回 `{ ok: false, reason }`，由 HeroLive2DView 回报上层自动降级，不崩 UI。
 */
import type { HeroLive2DBinding } from '@js/shared';
import {
  LayerRigEngine,
  formatPivotPercent,
  parseLayerRig,
  resolveLayerRigAssetUrl,
  type LayerRigCanvas,
  type LayerRigLayer,
} from './hero-live2d-rig';
import {
  registerHeroLive2DRuntime,
  type HeroLive2DMountResult,
} from './hero-live2d-runtime';

export interface LayerRigEnv {
  fetchText(
    url: string,
    init?: { signal?: AbortSignal },
  ): Promise<{ ok: boolean; status: number; text: string }>;
  createRoot(): HTMLDivElement;
  createStage(canvas: LayerRigCanvas): HTMLDivElement;
  createLayerImage(src: string, layerId: string): HTMLImageElement;
  decodeImage(img: HTMLImageElement): Promise<void>;
  removeElement(el: HTMLElement): void;
  measureHost(host: HTMLElement): { width: number; height: number };
  getRect(el: HTMLElement): { left: number; top: number; width: number; height: number };
  observeResize(el: HTMLElement, cb: () => void): () => void;
  listen(target: HTMLElement, type: string, handler: (event: PointerEvent) => void): () => void;
  requestFrame(cb: (now: number) => void): number;
  cancelFrame(id: number): void;
  isHidden(): boolean;
  onVisibilityChange(cb: () => void): () => void;
  prefersReducedMotion(): boolean;
  onReducedMotionChange(cb: () => void): () => void;
  createAbortController(): AbortController | null;
}

export function createBrowserLayerRigEnvironment(): LayerRigEnv {
  return {
    fetchText: async (url, init) => {
      const response = await fetch(url, init?.signal ? { signal: init.signal } : undefined);
      return { ok: response.ok, status: response.status, text: await response.text() };
    },
    createRoot: () => {
      const root = document.createElement('div');
      root.dataset.layerRigRoot = 'true';
      Object.assign(root.style, {
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: 'transparent',
        // 保留纵向页面滚动，横向拖动仍能收到 pointermove 控制视线。
        touchAction: 'pan-y',
      });
      return root;
    },
    createStage: (canvas) => {
      const stage = document.createElement('div');
      stage.dataset.layerRigStage = 'true';
      Object.assign(stage.style, {
        position: 'absolute',
        left: '0px',
        top: '0px',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: 'transparent',
      });
      stage.style.aspectRatio = `${canvas.width} / ${canvas.height}`;
      return stage;
    },
    createLayerImage: (src, layerId) => {
      const img = document.createElement('img');
      img.alt = layerId;
      img.draggable = false;
      img.dataset.layerRigLayer = layerId;
      Object.assign(img.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        width: '100%',
        height: '100%',
        maxWidth: 'none',
        maxHeight: 'none',
        objectFit: 'contain',
        objectPosition: 'center',
        pointerEvents: 'none',
        userSelect: 'none',
        display: 'block',
        background: 'transparent',
        willChange: 'transform',
      });
      img.src = src;
      return img;
    },
    decodeImage: async (img) => {
      if (typeof img.decode === 'function') {
        try {
          await img.decode();
          return;
        } catch (error) {
          if (img.naturalWidth > 0) return;
          throw error;
        }
      }
      if (img.complete) {
        if (img.naturalWidth > 0) return;
        throw new Error('image-load-failed');
      }
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => {
          img.removeEventListener('load', onLoad);
          img.removeEventListener('error', onError);
        };
        const onLoad = () => {
          cleanup();
          resolve();
        };
        const onError = () => {
          cleanup();
          reject(new Error('image-load-failed'));
        };
        img.addEventListener('load', onLoad);
        img.addEventListener('error', onError);
      });
    },
    removeElement: (el) => {
      el.remove();
    },
    measureHost: (host) => {
      const rect = host.getBoundingClientRect();
      return {
        width: rect.width > 0 ? rect.width : host.clientWidth,
        height: rect.height > 0 ? rect.height : host.clientHeight,
      };
    },
    getRect: (el) => {
      const rect = el.getBoundingClientRect();
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    },
    observeResize: (el, cb) => {
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(() => cb());
        observer.observe(el);
        return () => observer.disconnect();
      }
      window.addEventListener('resize', cb);
      return () => window.removeEventListener('resize', cb);
    },
    listen: (target, type, handler) => {
      const listener = handler as EventListener;
      target.addEventListener(type, listener, { passive: true });
      return () => target.removeEventListener(type, listener);
    },
    requestFrame: (cb) => requestAnimationFrame(cb),
    cancelFrame: (id) => cancelAnimationFrame(id),
    isHidden: () => (typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false),
    onVisibilityChange: (cb) => {
      if (typeof document === 'undefined') return () => {};
      document.addEventListener('visibilitychange', cb);
      return () => document.removeEventListener('visibilitychange', cb);
    },
    prefersReducedMotion: () =>
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : false,
    onReducedMotionChange: (cb) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
      const query = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (typeof query.addEventListener === 'function') {
        query.addEventListener('change', cb);
        return () => query.removeEventListener('change', cb);
      }
      return () => {};
    },
    createAbortController: () => (typeof AbortController !== 'undefined' ? new AbortController() : null),
  };
}

class LayerDecodeError extends Error {
  constructor(
    readonly layerId: string,
    cause: unknown,
  ) {
    super(`layer-decode-failed:${layerId}`);
    this.name = 'LayerDecodeError';
    this.cause = cause;
  }
}

interface LayerNode {
  layer: LayerRigLayer;
  img: HTMLImageElement;
}

/**
 * 把 layer-rig-v1 rig 挂到 host 上。成功后 host 内出现 root → stage → 各层 img（按 z 升序）。
 * 失败时不留任何 DOM 节点，返回可读 reason。
 */
export async function mountLayerRig(
  host: HTMLElement,
  binding: HeroLive2DBinding,
  envOverrides?: Partial<LayerRigEnv>,
): Promise<HeroLive2DMountResult> {
  if (binding.runtime !== 'layer-rig-v1') {
    return { ok: false, reason: `runtime-mismatch:${binding.runtime}` };
  }
  const env: LayerRigEnv = { ...createBrowserLayerRigEnvironment(), ...envOverrides };

  let destroyed = false;
  let root: HTMLDivElement | null = null;
  let stage: HTMLDivElement | null = null;
  let engine: LayerRigEngine | null = null;
  let abort: AbortController | null = null;
  let rafId: number | null = null;
  let lastTs = 0;
  const nodes: LayerNode[] = [];
  const disposers: Array<() => void> = [];

  const cancelPendingFrame = () => {
    if (rafId !== null) {
      env.cancelFrame(rafId);
      rafId = null;
    }
  };

  const dispose = () => {
    if (destroyed) return;
    destroyed = true;
    cancelPendingFrame();
    try {
      abort?.abort();
    } catch {
      // 中止失败不影响销毁
    }
    abort = null;
    for (const off of disposers.splice(0)) {
      try {
        off();
      } catch {
        // 清理异常不向外抛
      }
    }
    if (root) {
      env.removeElement(root);
      root = null;
    }
    stage = null;
    engine = null;
    nodes.length = 0;
  };

  /* ------------------------------ 1. 拉取并校验 rig ------------------------------ */
  let payload: unknown;
  try {
    abort = env.createAbortController();
    const res = await env.fetchText(binding.entry, abort ? { signal: abort.signal } : undefined);
    if (destroyed) return { ok: false, reason: 'destroyed' };
    if (!res.ok) {
      dispose();
      return { ok: false, reason: `rig-fetch-failed:${res.status}` };
    }
    try {
      payload = JSON.parse(res.text) as unknown;
    } catch {
      dispose();
      return { ok: false, reason: 'rig-json-invalid' };
    }
  } catch (error) {
    const wasDestroyed = destroyed;
    dispose();
    if (wasDestroyed) return { ok: false, reason: 'destroyed' };
    return {
      ok: false,
      reason: `rig-fetch-failed:${error instanceof Error ? error.message : 'network-error'}`,
    };
  }

  const parsed = parseLayerRig(payload);
  if (!parsed.ok) {
    dispose();
    return { ok: false, reason: `rig-invalid:${parsed.reason}` };
  }
  const rig = parsed.rig;

  /* ------------------------------ 2. 创建图层并解码 ------------------------------ */
  root = env.createRoot();
  root.dataset.heroLive2dRuntime = rig.runtime;
  stage = env.createStage(rig.canvas);
  root.appendChild(stage);

  const resolved: Array<{ layer: LayerRigLayer; url: string; img: HTMLImageElement }> = [];
  for (const layer of rig.layers) {
    const url = resolveLayerRigAssetUrl(binding.entry, layer.src);
    if (!url) {
      dispose();
      return { ok: false, reason: `layer-src-unresolvable:${layer.id}` };
    }
    const img = env.createLayerImage(url, layer.id);
    img.style.opacity = String(layer.opacity);
    img.style.transformOrigin = `${formatPivotPercent(layer.pivot[0])} ${formatPivotPercent(layer.pivot[1])}`;
    // 绘制序号（已按 z 升序归一化），而非原始声明下标。
    img.style.zIndex = String(resolved.length);
    stage.appendChild(img);
    resolved.push({ layer, url, img });
  }

  try {
    await Promise.all(
      resolved.map(async ({ layer, img }) => {
        try {
          await env.decodeImage(img);
        } catch (error) {
          throw new LayerDecodeError(layer.id, error);
        }
      }),
    );
  } catch (error) {
    dispose();
    if (error instanceof LayerDecodeError) {
      return { ok: false, reason: `layer-decode-failed:${error.layerId}` };
    }
    return { ok: false, reason: 'layer-decode-failed' };
  }
  if (destroyed) return { ok: false, reason: 'destroyed' };

  for (const { layer, img } of resolved) nodes.push({ layer, img });

  /* ------------------------------ 3. 挂载 DOM 与布局 ------------------------------ */
  host.appendChild(root);

  const layout = () => {
    if (!root || !stage) return;
    const { width, height } = env.measureHost(host);
    if (!(width > 0) || !(height > 0)) return;
    const scale = Math.min(width / rig.canvas.width, height / rig.canvas.height);
    const stageWidth = rig.canvas.width * scale;
    const stageHeight = rig.canvas.height * scale;
    stage.style.width = `${stageWidth}px`;
    stage.style.height = `${stageHeight}px`;
    stage.style.left = `${(width - stageWidth) / 2}px`;
    stage.style.top = `${(height - stageHeight) / 2}px`;
  };
  layout();
  disposers.push(env.observeResize(host, layout));

  /* ------------------------------ 4. 引擎 / 指针 / 帧循环 ------------------------------ */
  engine = new LayerRigEngine(rig, { reducedMotion: env.prefersReducedMotion() });

  const applyPoses = () => {
    if (!engine) return;
    const poses = engine.samplePoses();
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      const pose = poses[i];
      if (!node || !pose) continue;
      node.img.style.transformOrigin = pose.transformOrigin;
      node.img.style.transform = pose.transform;
    }
  };

  const shouldAnimate = () =>
    !destroyed &&
    engine !== null &&
    !engine.reducedMotion &&
    !env.isHidden() &&
    engine.activeMotion !== null &&
    !engine.finished;

  const scheduleFrame = () => {
    if (rafId === null && shouldAnimate()) {
      rafId = env.requestFrame(onFrame);
    }
  };

  const onFrame = (now: number) => {
    rafId = null;
    if (destroyed || !engine) return;
    const dt = lastTs === 0 ? 0 : (now - lastTs) / 1000;
    lastTs = now;
    engine.advance(dt);
    applyPoses();
    scheduleFrame();
  };

  const updatePointer = (event: PointerEvent) => {
    if (!stage || !engine) return;
    const rect = env.getRect(stage);
    if (!(rect.width > 0) || !(rect.height > 0)) return;
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    engine.setPointerTarget(nx, ny);
  };
  const resetPointer = () => {
    engine?.setPointerTarget(0, 0);
  };

  disposers.push(env.listen(stage, 'pointermove', updatePointer));
  disposers.push(env.listen(stage, 'pointerdown', updatePointer));
  disposers.push(env.listen(stage, 'pointerleave', resetPointer));
  disposers.push(env.listen(stage, 'pointercancel', resetPointer));

  disposers.push(
    env.onVisibilityChange(() => {
      if (!engine) return;
      if (env.isHidden()) {
        cancelPendingFrame();
      } else {
        lastTs = 0;
        scheduleFrame();
      }
    }),
  );

  disposers.push(
    env.onReducedMotionChange(() => {
      if (!engine) return;
      engine.reducedMotion = env.prefersReducedMotion();
      if (engine.reducedMotion) {
        cancelPendingFrame();
        applyPoses();
      } else {
        lastTs = 0;
        scheduleFrame();
      }
    }),
  );

  applyPoses();
  scheduleFrame();

  return {
    ok: true,
    handle: {
      destroy: dispose,
    },
  };
}

/**
 * 把 layer-rig-v1 适配器注册进 `hero-live2d-runtime` 注册表。
 * 返回卸载函数（主要供测试隔离使用）。
 */
export function installLayerRigRuntime(): () => void {
  return registerHeroLive2DRuntime('layer-rig-v1', (host, binding) => mountLayerRig(host, binding));
}

// 模块被导入即完成注册（应用入口 main.tsx 做副作用导入）。
installLayerRigRuntime();
