import type { HeroLive2DBinding } from '@js/shared';
import { registerHeroLive2DRuntime, type HeroLive2DMountResult } from './hero-live2d-runtime';
import {
  parseWebglRigV2Manifest,
  computeEyeBlinkScaleY,
  computeMouthMotionScaleY,
  type WebglRigV2Manifest,
  type WebglRigV2Layer,
} from './hero-live2d-webgl-rig-v2-manifest';

interface MountedLayer {
  config: WebglRigV2Layer;
  mesh: import('three').Mesh<import('three').PlaneGeometry, import('three').MeshBasicMaterial>;
  basePositions: Float32Array;
  pivotX: number;
  pivotY: number;
  phaseOffset: number;
}

/**
 * 并发加载全部图层纹理并按 manifest 下标落位（贴图乱序完成不得错配图层）。
 * 任一失败则等待全部 settle 后释放已加载贴图并返回 null（避免泄漏晚到贴图）。
 */
export async function loadRigLayerTextures<T extends { dispose(): void }>(
  layers: ReadonlyArray<{ src: string }>,
  resolvedRigUrl: string,
  load: (url: string) => Promise<T>,
): Promise<Array<T | undefined> | null> {
  const loadedTextures: Array<T | undefined> = new Array(layers.length);
  const settled = await Promise.allSettled(
    layers.map(async (layer, index) => {
      loadedTextures[index] = await load(new URL(layer.src, resolvedRigUrl).href);
    }),
  );
  if (settled.some((r) => r.status === 'rejected')) {
    for (const t of loadedTextures) t?.dispose();
    return null;
  }
  return loadedTextures;
}

/**
 * 挂载自研 WebGL2 分层网格动态立绘运行时 `webgl-rig-v2`（SPEC D-01，零商业 SDK 授权费）。
 * - 使用项目已有依赖 three（动态 import 按需分包，不增大首屏 bundle）；
 * - 各图层独立 pivot/呼吸/发丝裙摆柔性摆动/眼部独立眨眼/嘴部微动/指针视差；
 * - 缺独立眼嘴层或 WebGL 不可用时不留任何 DOM 节点，返回 { ok:false, reason } 由前端自动降级静态立绘。
 */
export async function mountWebglRigV2(
  host: HTMLElement,
  binding: HeroLive2DBinding,
): Promise<HeroLive2DMountResult> {
  if (binding.runtime !== 'webgl-rig-v2') {
    return { ok: false, reason: `runtime-mismatch:${binding.runtime}` };
  }

  let destroyed = false;
  let root: HTMLDivElement | null = null;
  const abort = new AbortController();
  let rafId: number | null = null;
  let resizeObserver: ResizeObserver | null = null;
  const cleanupFns: Array<() => void> = [];

  const disposeResources = (disposables: {
    geometries?: Array<{ dispose(): void }>;
    materials?: Array<{ dispose(): void; map?: { dispose(): void } | null }>;
    renderer?: { dispose(): void };
  } | null) => {
    if (!disposables) return;
    for (const g of disposables.geometries ?? []) {
      try { g.dispose(); } catch { /* ignore */ }
    }
    for (const m of disposables.materials ?? []) {
      try { m.map?.dispose(); } catch { /* ignore */ }
      try { m.dispose(); } catch { /* ignore */ }
    }
    try { disposables.renderer?.dispose(); } catch { /* ignore */ }
  };

  const disposeDomAndTimers = () => {
    if (destroyed) return;
    destroyed = true;
    abort.abort();
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (resizeObserver) {
      try { resizeObserver.disconnect(); } catch { /* ignore */ }
      resizeObserver = null;
    }
    for (const off of cleanupFns.splice(0)) {
      try { off(); } catch { /* ignore */ }
    }
    if (root && root.parentNode) {
      root.parentNode.removeChild(root);
    }
    root = null;
  };

  let resources: Parameters<typeof disposeResources>[0] = null;

  try {
    // 1. 拉取并严格校验 rig.json（含 SPEC L40 独立眼/嘴层硬门）
    const res = await fetch(binding.entry, { signal: abort.signal });
    if (!res.ok) {
      disposeDomAndTimers();
      return { ok: false, reason: `rig-fetch-failed:${res.status}` };
    }
    const raw: unknown = await res.json();
    if (destroyed) {
      disposeDomAndTimers();
      return { ok: false, reason: 'destroyed' };
    }
    const parsed = parseWebglRigV2Manifest(raw);
    if (!parsed.ok) {
      disposeDomAndTimers();
      return { ok: false, reason: parsed.reason };
    }
    const manifest: WebglRigV2Manifest = parsed.manifest;

    // 2. 按需动态加载 three（Vite 自动拆包，主入口零 Three 体积）
    const THREE = await import('three');
    if (destroyed) {
      disposeDomAndTimers();
      return { ok: false, reason: 'destroyed' };
    }

    const cw = manifest.canvas.width;
    const ch = manifest.canvas.height;

    root = document.createElement('div');
    root.dataset.testid = `webgl-rig-v2-${manifest.templateId}`;
    root.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;touch-action:none;';
    host.appendChild(root);

    let renderer: InstanceType<typeof THREE.WebGLRenderer>;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch (err) {
      disposeDomAndTimers();
      return { ok: false, reason: `webgl2-unavailable:${err instanceof Error ? err.message : 'context-error'}` };
    }

    renderer.setClearColor(0x000000, 0);
    const canvas = renderer.domElement as HTMLCanvasElement;
    canvas.style.cssText = 'display:block;width:100%;height:100%;';
    root.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-cw / 2, cw / 2, ch / 2, -ch / 2, -2000, 2000);
    camera.position.z = 100;

    const geometries: Array<InstanceType<typeof THREE.PlaneGeometry>> = [];
    const materials: Array<InstanceType<typeof THREE.MeshBasicMaterial>> = [];
    resources = { geometries, materials, renderer };

    // 3. 预加载所有图层纹理（失败整批降级并清理）；按 manifest 下标落位，避免乱序完成导致贴图错配
    const textureLoader = new THREE.TextureLoader();
    const resolvedRigUrl = new URL(binding.entry, window.location.href).href;
    const loadedTextures = await loadRigLayerTextures(manifest.layers, resolvedRigUrl, async (texUrl) => {
      const tex = await textureLoader.loadAsync(texUrl);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    });
    if (!loadedTextures) {
      disposeResources(resources);
      disposeDomAndTimers();
      return { ok: false, reason: 'layer-texture-load-failed' };
    }
    if (destroyed) {
      for (const t of loadedTextures) t?.dispose();
      disposeResources(resources);
      disposeDomAndTimers();
      return { ok: false, reason: 'destroyed' };
    }

    const mounted: MountedLayer[] = [];
    manifest.layers.forEach((layer, index) => {
      const geo = new THREE.PlaneGeometry(cw, ch, layer.mesh.cols, layer.mesh.rows);
      // 将局部原点平移到 pivot 点：geometry 顶点坐标以 pivot 为原点
      const pivotX = (layer.pivot[0] - 0.5) * cw;
      const pivotY = (0.5 - layer.pivot[1]) * ch;
      geo.translate(-pivotX, -pivotY, 0);

      const mat = new THREE.MeshBasicMaterial({
        map: loadedTextures[index]!,
        transparent: true,
        opacity: layer.opacity,
        depthTest: false,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pivotX, pivotY, index * 1.0 - manifest.layers.length);
      mesh.renderOrder = index;
      scene.add(mesh);

      const posAttr = geo.getAttribute('position');
      geometries.push(geo);
      materials.push(mat);
      mounted.push({
        config: layer,
        mesh,
        basePositions: new Float32Array(posAttr.array as ArrayLike<number>),
        pivotX,
        pivotY,
        phaseOffset: index * 0.83,
      });
    });

    // 4. 视口自适应（保持画布宽高比居中完整显示）
    const applyViewport = () => {
      const hw = host.clientWidth || cw;
      const hh = host.clientHeight || ch;
      const targetAspect = cw / ch;
      let viewW = hw;
      let viewH = hh;
      if (hw / hh > targetAspect) viewW = hh * targetAspect;
      else viewH = hw / targetAspect;
      renderer.setSize(Math.max(1, Math.round(viewW)), Math.max(1, Math.round(viewH)), false);
      camera.left = -cw / 2;
      camera.right = cw / 2;
      camera.top = ch / 2;
      camera.bottom = -ch / 2;
      camera.updateProjectionMatrix();
    };
    applyViewport();
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(applyViewport);
      resizeObserver.observe(host);
    }

    // 5. 指针视差平滑跟随
    let targetNx = 0;
    let targetNy = 0;
    let curNx = 0;
    let curNy = 0;
    const onPointerMove = (ev: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      targetNx = Math.max(-1, Math.min(1, ((ev.clientX - rect.left) / rect.width) * 2 - 1));
      targetNy = Math.max(-1, Math.min(1, ((ev.clientY - rect.top) / rect.height) * 2 - 1));
    };
    const onPointerLeave = () => {
      targetNx = 0;
      targetNy = 0;
    };
    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerleave', onPointerLeave);
    cleanupFns.push(() => {
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerleave', onPointerLeave);
    });

    // 6. 逐帧驱动：呼吸 / 柔性摆动 / 眼部眨眼 / 嘴部微动 / 指针视差（各层解耦独立计算）
    const { breathPeriodSec, swayPeriodSec, blinkPeriodSec } = manifest.motions.idle;
    const startMs = performance.now();
    const tick = (nowMs: number) => {
      if (destroyed) return;
      const t = (nowMs - startMs) / 1000;
      curNx += (targetNx - curNx) * 0.12;
      curNy += (targetNy - curNy) * 0.12;
      const breathSin = Math.sin((2 * Math.PI * t) / breathPeriodSec);
      const swaySin = Math.sin((2 * Math.PI * t) / swayPeriodSec);

      for (const item of mounted) {
        const { config, mesh } = item;
        const role = config.role;
        const parallaxX = curNx * config.followPointer * (cw / 1024);
        const parallaxY = -curNy * config.followPointer * (ch / 1536);
        mesh.position.x = item.pivotX + parallaxX;
        mesh.position.y = item.pivotY + parallaxY;

        if (role === 'eyes') {
          // 眼部层：独立眨眼 + 视线微移（眼球层独立平移更逼真）
          mesh.scale.y = computeEyeBlinkScaleY(t, blinkPeriodSec);
          mesh.position.x += curNx * 3.5 * (cw / 1024);
          mesh.position.y += -curNy * 2.0 * (ch / 1536);
        } else if (role === 'mouth') {
          mesh.scale.y = computeMouthMotionScaleY(t, breathPeriodSec);
        } else if (role === 'body' || role === 'clothes' || role === 'faceBase') {
          mesh.scale.y = 1 + config.breathAmp * breathSin;
          mesh.rotation.z = (swaySin * 0.4 * Math.PI) / 180;
        } else {
          // 发丝 / 衣袖 / 飘带：网格顶点柔性摆动（底部位移大、顶部 pivot 附近位移小）
          mesh.scale.y = 1 + config.breathAmp * breathSin;
          if (config.swayAmp > 0) {
            const posAttr = mesh.geometry.getAttribute('position');
            for (let vi = 0; vi < posAttr.count; vi += 1) {
              const bx = item.basePositions[vi * 3] ?? 0;
              const by = item.basePositions[vi * 3 + 1] ?? 0;
              // 局部 y 越小（越靠下方衣摆/发梢），摆动权重越大
              const downWeight = Math.max(0, Math.min(1, (ch * 0.45 - by) / (ch * 0.75)));
              const wave = Math.sin((2 * Math.PI * t) / swayPeriodSec + item.phaseOffset + (bx * 3) / cw);
              posAttr.setX(vi, bx + wave * config.swayAmp * downWeight * (cw / 1024));
            }
            posAttr.needsUpdate = true;
          }
        }
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return {
      ok: true,
      handle: {
        destroy: () => {
          disposeResources(resources);
          disposeDomAndTimers();
        },
      },
    };
  } catch (error) {
    disposeResources(resources);
    disposeDomAndTimers();
    return { ok: false, reason: error instanceof Error ? error.message : 'webgl-rig-v2-mount-failed' };
  }
}

/** 把 webgl-rig-v2 适配器注册进 hero-live2d-runtime 注册表；返回卸载函数供测试隔离。 */
export function installWebglRigV2Runtime(): () => void {
  return registerHeroLive2DRuntime('webgl-rig-v2', (host, binding) => mountWebglRigV2(host, binding));
}

// 模块被导入即完成注册（与 hero-live2d-layer-rig.ts 相同的入口副作用模式）。
installWebglRigV2Runtime();
