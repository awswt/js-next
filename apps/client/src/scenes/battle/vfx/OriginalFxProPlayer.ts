import {
  AdditiveBlending,
  AnimationAction,
  AnimationClip,
  AnimationMixer,
  Camera,
  Color,
  DoubleSide,
  Group,
  LoopOnce,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  ShaderMaterial,
  Texture,
  Vector3,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { markSharedAsset } from '../../../assets/asset-registry';
import { resolvePublicAssetUrl } from '../../../net/endpoints';
import type { HeroNormalVfxKind, HeroUltVfxKind, HeroVfxProfile } from './hero-vfx-profiles';
import ORIGINAL_VFX_PRO_RAW from './original-vfx-pro.generated.json';
import {
  collectSkillVfxAssets,
  dispatchSkillVfx,
  findSkillVfxAssetByStem,
  resolveSpiritFallbackVfxStems,
  type SkillVfxAsset,
  type SkillVfxQuery,
  type SkillVfxRole,
} from './vfx-catalog';
import {
  computeSafeUnityFxBounds,
  createUnityVfxController,
  prebakeUnityNodeTracks,
  type UnityFxMeta,
  type UnityPrebakedTracks,
  type UnityVfxController,
} from './UnityVfxRuntime';

interface NormalFxEntry {
  fxId: string;
  glbUrl: string;
  unityMetaUrl?: string;
  keepSolid?: boolean;
  durationSec: number;
  targetRadius: number;
  yOffset: number;
  hdrBoost: number;
  flowSpeed: number;
  anchor: string;
  sparkBoost: number;
}

interface UltFxEntry {
  castFxId: string;
  castGlbUrl: string;
  castUnityMetaUrl?: string;
  castKeepSolid?: boolean;
  castDurationSec: number;
  impactFxId: string;
  impactGlbUrl: string;
  impactUnityMetaUrl?: string;
  impactKeepSolid?: boolean;
  impactDurationSec: number;
  targetRadius: number;
  yOffset: number;
  hdrBoost: number;
  flowSpeed: number;
  sparkBoost: number;
}

interface HeroSignatureFxEntry {
  fxId: string;
  glbUrl: string;
  unityMetaUrl?: string;
  keepSolid?: boolean;
  durationSec: number;
  targetRadius: number;
  yOffset: number;
  hdrBoost: number;
  flowSpeed: number;
  sparkBoost: number;
}

interface OriginalVfxProManifest {
  schemaVersion: string;
  glbCount: number;
  totalBytes: number;
  particleTexBaseUrl?: string;
  normal: Record<HeroNormalVfxKind, NormalFxEntry>;
  ult: Record<HeroUltVfxKind, UltFxEntry>;
  heroSignatures?: Record<string, HeroSignatureFxEntry>;
  preloadUrls: string[];
}

/**
 * 核心武将专属原版 P0 签名大招绑定表：
 * 优先命中原版 APK 中对应的专属烘焙 GLB，仍经 PRO_VFX_FRAG 做现代 HDR/色板/消散风格化适配。
 */
const HERO_SIGNATURE_BINDINGS: Readonly<Record<string, string>> = {
  hero_gen_67: 'shenguanyu_cleave',
  hero_gen_2: 'nezha_ring',
  hero_main: 'zhujiao_lkp',
  hero_main_female: 'zhujiao_lkp',
  hero_gen_96: 'luori_strike',
  hero_gen_3003: 'luori_strike',
  hero_gen_1261: 'luori_strike',
  hero_gen_68: 'taishan_crush',
  hero_gen_86: 'great_impact',
  hero_gen_238: 'taishan_crush',
  hero_gen_101: 'tianjue_art',
  hero_gen_1208: 'tianjue_art',
  hero_gen_1258: 'tianjue_art',
  hero_gen_1275: 'wuse_crimson',
  hero_gen_60: 'wuse_crimson',
  hero_gen_3004: 'wuse_crimson',
  hero_gen_77: 'wuse_crimson',
};

const MANIFEST = ORIGINAL_VFX_PRO_RAW as unknown as OriginalVfxProManifest;

interface CachedFxAsset {
  scene: Group;
  animations: AnimationClip[];
  normalizeScale: number;
  centerOffset: Vector3;
}

interface ActiveFxInstance {
  poolKey: string;
  root: Group;
  clone: Group;
  cached: CachedFxAsset;
  mixer: AnimationMixer;
  actions: AnimationAction[];
  materials: ShaderMaterial[];
  unityCtrl: UnityVfxController | null;
  age: number;
  delay: number;
  duration: number;
  playbackSpan: number;
  baseScale: number;
}

const PRO_VFX_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vec3 nW = mat3(modelMatrix) * normal;
    float nLen = length(nW);
    vNormalW = nLen > 1e-4 ? (nW / nLen) : vec3(0.0, 1.0, 0.0);
    vec3 vD = cameraPosition - worldPos.xyz;
    float vLen = length(vD);
    vViewDir = vLen > 1e-4 ? (vD / vLen) : vec3(0.0, 0.0, 1.0);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const PRO_VFX_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform float uTime;
  uniform float uProgress;
  uniform float uFlowSpeed;
  uniform float uHdrBoost;
  uniform vec3 uOuterColor;
  uniform vec3 uHotColor;

  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    // Subtle animated UV energy flow so baked 2013 FX meshes surge like modern shaders
    vec2 flowUv = vUv;
    float wave = vnoise(vUv * 4.5 + vec2(uTime * uFlowSpeed * 0.55, -uTime * uFlowSpeed * 0.85));
    flowUv += (wave - 0.5) * 0.045;

    vec4 tex = vec4(1.0);
    if (uHasMap > 0.5) {
      tex = texture2D(uMap, flowUv);
    } else {
      float r = length(vUv - vec2(0.5)) * 2.0;
      float radial = smoothstep(1.0, 0.12, r);
      tex = vec4(vec3(radial), radial);
    }

    float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    // Luma-keyed alpha converts legacy black-backed Unity FX textures into clean glowing additive energy
    float baseAlpha = uHasMap > 0.5 ? max(tex.a * smoothstep(0.04, 0.22, luma), smoothstep(0.10, 0.55, luma)) : tex.a;

    // Safe Fresnel energy rim (guarded against zero-length normals / negative pow base -> NaN in Bloom mipmapBlur)
    float nLen = length(vNormalW);
    vec3 nDir = nLen > 1e-4 ? (vNormalW / nLen) : vec3(0.0, 1.0, 0.0);
    float vLen = length(vViewDir);
    vec3 vDir = vLen > 1e-4 ? (vViewDir / vLen) : vec3(0.0, 0.0, 1.0);
    float ndotv = clamp(abs(dot(nDir, vDir)), 0.0, 1.0);
    float fresnel = pow(max(0.0, 1.0 - ndotv), 1.75);

    // Ease-in (0..10%) + soft energy dissolve fade-out (72..100%)
    float fadeIn = smoothstep(0.0, 0.10, uProgress);
    float dissolveMask = smoothstep(0.72, 1.0, uProgress);
    float dissolveEdge = smoothstep(dissolveMask - 0.12, dissolveMask + 0.08, wave * 0.7 + luma * 0.5);
    float fadeOut = 1.0 - smoothstep(0.78, 1.0, uProgress);
    float alpha = baseAlpha * fadeIn * mix(1.0, dissolveEdge, smoothstep(0.68, 0.95, uProgress)) * fadeOut;

    if (alpha < 0.004) discard;

    // Pro dual-tone color grading: 无 Bloom 直出下对高光做软压缩，兼顾仙侠透亮感与抗锯齿柔边
    vec3 graded = mix(uOuterColor, uHotColor, smoothstep(0.25, 0.88, luma + fresnel * 0.35));
    vec3 detailTint = mix(vec3(luma), tex.rgb, 0.22);
    vec3 finalRgb = mix(detailTint * graded * 1.32, graded * (0.55 + 0.72 * luma), 0.58) + uHotColor * fresnel * 0.42;
    finalRgb *= min(uHdrBoost, 2.2) * (0.94 + 0.12 * sin(uTime * 14.0 + wave * 6.2831));
    finalRgb = finalRgb / (vec3(1.0) + finalRgb * 0.28);
    finalRgb = clamp(finalRgb, vec3(0.0), vec3(2.4));

    gl_FragColor = vec4(finalRgb, clamp(alpha, 0.0, 1.0));
  }
`;

function extractPrimaryTexture(mat: unknown): Texture | null {
  if (!mat || typeof mat !== 'object') return null;
  const candidate = mat as MeshBasicMaterial | MeshStandardMaterial;
  return candidate.map ?? (candidate as MeshStandardMaterial).emissiveMap ?? null;
}

function createProVfxMaterial(
  sourceMap: Texture | null,
  outerHex: string,
  hotHex: string,
  hdrBoost: number,
  flowSpeed: number,
): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: PRO_VFX_VERT,
    fragmentShader: PRO_VFX_FRAG,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uMap: { value: sourceMap },
      uHasMap: { value: sourceMap ? 1.0 : 0.0 },
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uFlowSpeed: { value: flowSpeed },
      uHdrBoost: { value: hdrBoost },
      uOuterColor: { value: new Color(outerHex) },
      uHotColor: { value: new Color(hotHex) },
    },
  });
}

const MAX_ACTIVE_FX = 10;
// 串行低并发预热并让出帧间隙：防止进战首秒并发 Blob/createObjectURL/createImageBitmap 形成 LongTask。
const MAX_CONCURRENT_PRELOADS = 1;
const PRELOAD_GAP_MS = 45;
const MAX_POOL_PER_KEY = 2;
const MAX_TOTAL_POOLED_FX = 18;

// 模块级共享缓存：跨场次复用已下载/解析的特效 GLB 网格、骨骼动画、贴图、紧凑 unity_meta.json 与预烘焙局部轨迹。
// 核心 34 套（upgraded_pro）与技能批次（skill_fx）统一归一化为 `/assets/...` 键共享同一缓存，避免双份 GPU 驻留。
const sharedFxLoader = new GLTFLoader();
const sharedFxCache = new Map<string, CachedFxAsset>();
const sharedFxInflight = new Map<string, Promise<CachedFxAsset | null>>();
const sharedMetaCache = new Map<string, UnityFxMeta>();
const sharedMetaInflight = new Map<string, Promise<UnityFxMeta | null>>();
const sharedPrebakedTracks = new Map<string, UnityPrebakedTracks>();
const pendingPrebakePairs = new Map<string, { glbUrl: string; metaUrl: string }>();

type IdleWarmTask = () => void;
const idleWarmQueue: IdleWarmTask[] = [];
let idleWarmScheduled = false;

/** 单任务串行空闲调度：把 VFX 预烘焙与对象池预建拆到逐帧空闲槽，避免多个任务挤在同一帧形成长任务。 */
function scheduleIdleWarmDrain(): void {
  if (idleWarmScheduled || idleWarmQueue.length === 0) return;
  idleWarmScheduled = true;
  const runOne = () => {
    idleWarmScheduled = false;
    const task = idleWarmQueue.shift();
    if (task) {
      try {
        task();
      } catch {
        // 单个预热任务失败不影响后续队列
      }
    }
    if (idleWarmQueue.length > 0) scheduleIdleWarmDrain();
  };
  if (typeof window === 'undefined') {
    runOne();
    return;
  }
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(runOne, { timeout: 150 });
  } else {
    window.setTimeout(runOne, 16);
  }
}

function enqueueIdleWarmTask(task: IdleWarmTask, highPriority = false): void {
  if (highPriority) idleWarmQueue.unshift(task);
  else idleWarmQueue.push(task);
  scheduleIdleWarmDrain();
}

function getOrPrebakeTracks(
  glbUrl: string,
  metaUrl: string,
  cached: CachedFxAsset,
  unityMeta: UnityFxMeta,
): UnityPrebakedTracks {
  const key = `${glbUrl}|${metaUrl}`;
  const existing = sharedPrebakedTracks.get(key);
  if (existing) return existing;
  const baked = prebakeUnityNodeTracks(cached.scene, cached.animations, unityMeta);
  sharedPrebakedTracks.set(key, baked);
  return baked;
}

function schedulePrebakeIfReady(glbUrl: string, metaUrl: string | undefined): void {
  if (!metaUrl) return;
  const key = `${glbUrl}|${metaUrl}`;
  if (sharedPrebakedTracks.has(key)) return;
  const cached = sharedFxCache.get(glbUrl);
  const meta = sharedMetaCache.get(metaUrl);
  if (cached && meta) {
    pendingPrebakePairs.delete(key);
    const run = () => {
      if (sharedPrebakedTracks.has(key)) return;
      getOrPrebakeTracks(glbUrl, metaUrl, cached, meta);
    };
    enqueueIdleWarmTask(run);
    return;
  }
  pendingPrebakePairs.set(key, { glbUrl, metaUrl });
}

function flushReadyPrebakePairs(): void {
  for (const [key, pair] of pendingPrebakePairs) {
    if (sharedPrebakedTracks.has(key)) {
      pendingPrebakePairs.delete(key);
      continue;
    }
    if (sharedFxCache.has(pair.glbUrl) && sharedMetaCache.has(pair.metaUrl)) {
      schedulePrebakeIfReady(pair.glbUrl, pair.metaUrl);
    }
  }
}
const catalogPreloadQueue: string[] = [];
const catalogPreloadQueuedSet = new Set<string>();
let activeCatalogPreloads = 0;
const preloadQueue: string[] = [];
const preloadQueuedSet = new Set<string>();
let activePreloads = 0;

function normalizeFxAssetUrl(pathOrUrl: string): string {
  return pathOrUrl.startsWith('/assets/') ? pathOrUrl : `/assets/${pathOrUrl}`;
}

/** 技能级 VFX 角色播放风格（与核心普通/绝技特效同一量纲；数值全部显式配置）。 */
const SKILL_FX_ROLE_STYLE: Readonly<
  Record<
    SkillVfxRole,
    {
      anchor: 'actor' | 'center';
      radius: number;
      yOffset: number;
      hdrBoost: number;
      flowSpeed: number;
      hot: boolean;
    }
  >
> = {
  handle: { anchor: 'actor', radius: 2.3, yOffset: 0.35, hdrBoost: 2.0, flowSpeed: 1.35, hot: false },
  attack: { anchor: 'center', radius: 2.9, yOffset: 0.15, hdrBoost: 2.15, flowSpeed: 1.4, hot: true },
  fly: { anchor: 'center', radius: 2.6, yOffset: 0.2, hdrBoost: 2.0, flowSpeed: 1.55, hot: false },
  hit: { anchor: 'center', radius: 3.2, yOffset: 0.15, hdrBoost: 2.35, flowSpeed: 1.5, hot: true },
};

function loadSharedFxMeta(url: string | undefined): Promise<UnityFxMeta | null> {
  if (!url) return Promise.resolve(null);
  const existing = sharedMetaCache.get(url);
  if (existing) return Promise.resolve(existing);
  const pending = sharedMetaInflight.get(url);
  if (pending) return pending;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return Promise.resolve(null);

  const promise = fetch(resolvePublicAssetUrl(url))
    .then(async (resp) => {
      if (!resp.ok) return null;
      const meta = (await resp.json()) as UnityFxMeta;
      sharedMetaCache.set(url, meta);
      flushReadyPrebakePairs();
      return meta;
    })
    .catch(() => null)
    .finally(() => {
      sharedMetaInflight.delete(url);
    });
  sharedMetaInflight.set(url, promise);
  return promise;
}

function loadSharedFxAsset(url: string): Promise<CachedFxAsset | null> {
  const existing = sharedFxCache.get(url);
  if (existing) return Promise.resolve(existing);
  const pending = sharedFxInflight.get(url);
  if (pending) return pending;

  let settled = false;
  const promise = new Promise<CachedFxAsset | null>((resolve) => {
    const finish = (value: CachedFxAsset | null) => {
      if (settled) return;
      settled = true;
      sharedFxInflight.delete(url);
      resolve(value);
    };
    try {
      sharedFxLoader.load(
        resolvePublicAssetUrl(url),
        (gltf: GLTF) => {
          try {
            const scene = gltf.scene;
            const { maxDim, center } = computeSafeUnityFxBounds(scene);
            markSharedAsset(scene);
            const cached: CachedFxAsset = {
              scene,
              animations: gltf.animations ?? [],
              normalizeScale: 1.0 / maxDim,
              centerOffset: center,
            };
            sharedFxCache.set(url, cached);
            flushReadyPrebakePairs();
            finish(cached);
          } catch (error) {
            // 单个粒子包结构异常只跳过该特效，不向战斗帧继续冒泡。
            console.warn('[OriginalFxProPlayer] 特效资源解析失败，已跳过该粒子：', url, error);
            finish(null);
          }
        },
        undefined,
        () => {
          // 缺失/404/解析失败：静默降级为无此烘焙粒子，保留其余程序化特效与战斗流程。
          finish(null);
        },
      );
    } catch (error) {
      // 某些运行环境会在发起加载时同步抛错（离线/相对地址/缓存层异常），同样按缺席处理。
      console.warn('[OriginalFxProPlayer] 特效资源加载启动失败，已跳过该粒子：', url, error);
      finish(null);
    }
  });
  if (!settled) sharedFxInflight.set(url, promise);
  return promise;
}

/**
 * 懒加载技能级 GLB（复用统一 `sharedFxCache` 与 `sharedFxInflight`）：
 * - 入参为相对 `public/assets` 的 `vfx/upgraded_pro/...` 或 `vfx/skill_fx/...`，归一化为 `/assets/...` 键；
 * - 核心 34 套若已被核心档案加载，此处直接命中缓存、零重复请求与零双份 GPU 内存。
 */
function loadCatalogFxAsset(glbPath: string): Promise<CachedFxAsset | null> {
  return loadSharedFxAsset(normalizeFxAssetUrl(glbPath));
}

function drainCatalogPreloadQueue(): void {
  while (activeCatalogPreloads < MAX_CONCURRENT_PRELOADS && catalogPreloadQueue.length > 0) {
    const nextUrl = catalogPreloadQueue.shift()!;
    catalogPreloadQueuedSet.delete(nextUrl);
    if (sharedFxCache.has(nextUrl) || sharedFxInflight.has(nextUrl)) continue;
    activeCatalogPreloads += 1;
    void loadSharedFxAsset(nextUrl).finally(() => {
      activeCatalogPreloads = Math.max(0, activeCatalogPreloads - 1);
      if (catalogPreloadQueue.length > 0) {
        if (typeof window !== 'undefined') window.setTimeout(drainCatalogPreloadQueue, PRELOAD_GAP_MS);
        else drainCatalogPreloadQueue();
      }
    });
  }
}

function enqueueCatalogPreloadPaths(paths: Iterable<string>): void {
  if (typeof window === 'undefined') return;
  for (const path of paths) {
    if (!path) continue;
    const url = normalizeFxAssetUrl(path);
    if (
      sharedFxCache.has(url) ||
      sharedFxInflight.has(url) ||
      preloadQueuedSet.has(url) ||
      catalogPreloadQueuedSet.has(url)
    ) {
      continue;
    }
    catalogPreloadQueuedSet.add(url);
    catalogPreloadQueue.push(url);
  }
  drainCatalogPreloadQueue();
}

function drainPreloadQueue(): void {
  while (activePreloads < MAX_CONCURRENT_PRELOADS && preloadQueue.length > 0) {
    const nextUrl = preloadQueue.shift()!;
    preloadQueuedSet.delete(nextUrl);
    if (sharedFxCache.has(nextUrl) || sharedFxInflight.has(nextUrl)) continue;
    activePreloads += 1;
    void loadSharedFxAsset(nextUrl).finally(() => {
      activePreloads = Math.max(0, activePreloads - 1);
      if (preloadQueue.length > 0) {
        if (typeof window !== 'undefined') window.setTimeout(drainPreloadQueue, PRELOAD_GAP_MS);
        else drainPreloadQueue();
      }
    });
  }
}

function enqueuePreloadUrls(urls: Iterable<string>): void {
  if (typeof window === 'undefined') return;
  for (const url of urls) {
    if (!url || sharedFxCache.has(url) || sharedFxInflight.has(url) || preloadQueuedSet.has(url)) continue;
    preloadQueuedSet.add(url);
    preloadQueue.push(url);
  }
  drainPreloadQueue();
}

/** 根据本场参战武将的 VFX 配置集合，仅收集本场实际可能用到的特效 GLB 列表（去重）。 */
export function collectFxUrlsForProfiles(profiles: readonly HeroVfxProfile[]): string[] {
  const urls = new Set<string>();
  for (const profile of profiles) {
    const normalEntry = MANIFEST.normal[profile.normalKind];
    if (normalEntry?.glbUrl) urls.add(normalEntry.glbUrl);
    const ultEntry = MANIFEST.ult[profile.ultKind];
    if (ultEntry) {
      if (ultEntry.castGlbUrl) urls.add(ultEntry.castGlbUrl);
      const sigKey = HERO_SIGNATURE_BINDINGS[profile.templateId];
      const sigEntry = sigKey ? MANIFEST.heroSignatures?.[sigKey] : undefined;
      const impactUrl = sigEntry?.glbUrl ?? ultEntry.impactGlbUrl;
      if (impactUrl) urls.add(impactUrl);
    }
  }
  return Array.from(urls);
}

/**
 * 原版烘焙 3D 战斗特效 → 现代 Pro 级渲染器：
 * - 加载 `public/assets/vfx/original_pro/*.glb` 真实原版 3D 网格与 TRS 对象动画；
 * - 模块级共享缓存 + 并发限流预热，跨场次零重复下载与解析；
 * - 自动替换老旧材质为 HDR Bloom + UV 流动扰动 + Fresnel + 软溶解 Shader；
 * - 自动按包围盒归一化尺度并按战斗节拍时间缩放播放，零 GC 泄露。
 */
export class OriginalFxProPlayer {
  public readonly group = new Group();
  private readonly active: ActiveFxInstance[] = [];
  private readonly pool = new Map<string, ActiveFxInstance[]>();
  private readonly poolLru: ActiveFxInstance[] = [];
  private readonly prewarmRequested = new Set<string>();
  private disposed = false;

  constructor() {
    this.group.name = 'OriginalFxProLayer';
  }

  public preloadAll(): void {
    enqueuePreloadUrls(MANIFEST.preloadUrls);
  }

  /** 仅按本场参战武将集合限流预热所需特效 GLB 与伴随 unity_meta.json，避免开战瞬间并发拉取全部特效。 */
  public preloadForProfiles(profiles: readonly HeroVfxProfile[]): void {
    if (this.disposed) return;
    enqueuePreloadUrls(collectFxUrlsForProfiles(profiles));
    for (const profile of profiles) {
      const normalEntry = MANIFEST.normal[profile.normalKind];
      if (normalEntry) {
        if (normalEntry.unityMetaUrl) {
          void loadSharedFxMeta(normalEntry.unityMetaUrl);
          schedulePrebakeIfReady(normalEntry.glbUrl, normalEntry.unityMetaUrl);
        }
        this.requestPrewarm(normalEntry.glbUrl, normalEntry.unityMetaUrl, Boolean(normalEntry.keepSolid), true);
      }
      const ultEntry = MANIFEST.ult[profile.ultKind];
      if (ultEntry) {
        if (ultEntry.castUnityMetaUrl) {
          void loadSharedFxMeta(ultEntry.castUnityMetaUrl);
          schedulePrebakeIfReady(ultEntry.castGlbUrl, ultEntry.castUnityMetaUrl);
        }
        this.requestPrewarm(ultEntry.castGlbUrl, ultEntry.castUnityMetaUrl, Boolean(ultEntry.castKeepSolid), true);
        const sigKey = HERO_SIGNATURE_BINDINGS[profile.templateId];
        const sigEntry = sigKey ? MANIFEST.heroSignatures?.[sigKey] : undefined;
        const impactGlbUrl = sigEntry?.glbUrl ?? ultEntry.impactGlbUrl;
        const impactMetaUrl = sigEntry?.unityMetaUrl ?? ultEntry.impactUnityMetaUrl;
        const impactKeepSolid = sigEntry ? Boolean(sigEntry.keepSolid) : Boolean(ultEntry.impactKeepSolid);
        if (impactMetaUrl) {
          void loadSharedFxMeta(impactMetaUrl);
          schedulePrebakeIfReady(impactGlbUrl, impactMetaUrl);
        }
        this.requestPrewarm(impactGlbUrl, impactMetaUrl, impactKeepSolid, false);
      }
    }
  }

  /**
   * Ch.80：按本场实际出现的技能（skillId / skillName）预热 `skill_animations` 命中的已内置技能级
   * GLB 与紧凑 meta（限流并发，不触碰 cdn 目录分片）。
   */
  public preloadForSkills(queries: readonly SkillVfxQuery[]): void {
    if (this.disposed) return;
    const assets = collectSkillVfxAssets(queries);
    enqueueCatalogPreloadPaths(assets.map((asset) => asset.glbPath));
    for (const asset of assets) {
      const metaUrl = normalizeFxAssetUrl(asset.metaPath);
      void loadSharedFxMeta(metaUrl);
      schedulePrebakeIfReady(normalizeFxAssetUrl(asset.glbPath), metaUrl);
      this.requestPrewarm(normalizeFxAssetUrl(asset.glbPath), metaUrl, Boolean(asset.keepSolid), false);
    }
  }

  /**
   * 预热本场灵兽技能对应的 3D 特效（含 skill-vfx-index 精确命中与回退 zhao_* 灵兽特效 + 9dragon_hit 保底）。
   */
  public preloadForSpiritSkills(skillNames: readonly (string | null | undefined)[]): void {
    if (this.disposed) return;
    const paths = new Set<string>();
    const assetsToMeta: SkillVfxAsset[] = [];
    for (const rawName of skillNames) {
      const name = (rawName ?? '').trim();
      const dispatch = name ? dispatchSkillVfx(null, name) : null;
      if (dispatch && dispatch.cues.length > 0) {
        for (const cue of dispatch.cues) {
          paths.add(cue.asset.glbPath);
          assetsToMeta.push(cue.asset);
        }
      } else {
        for (const stem of resolveSpiritFallbackVfxStems(name)) {
          const asset = findSkillVfxAssetByStem(stem);
          if (asset) {
            paths.add(asset.glbPath);
            assetsToMeta.push(asset);
          }
        }
      }
    }
    const fallbackDragon = findSkillVfxAssetByStem('9dragon_hit');
    if (fallbackDragon) {
      paths.add(fallbackDragon.glbPath);
      assetsToMeta.push(fallbackDragon);
    }
    enqueueCatalogPreloadPaths(paths);
    for (const asset of assetsToMeta) {
      const metaUrl = normalizeFxAssetUrl(asset.metaPath);
      void loadSharedFxMeta(metaUrl);
      schedulePrebakeIfReady(normalizeFxAssetUrl(asset.glbPath), metaUrl);
      this.requestPrewarm(normalizeFxAssetUrl(asset.glbPath), metaUrl, Boolean(asset.keepSolid), false);
    }
  }

  /**
   * 空闲期预建 1 个池化特效实例（含 unity_ctrl 控制器 / 粒子缓冲 / 预热节点轨迹），
   * 把首次出招帧上的同步构建与预烘焙前移到进战后的空闲窗口，消除出招瞬间长任务。
   */
  private requestPrewarm(
    glbUrl: string,
    metaUrl: string | undefined,
    keepSolid: boolean,
    highPriority: boolean,
  ): void {
    if (this.disposed) return;
    const requestKey = `${glbUrl}|${metaUrl ?? ''}|${keepSolid ? '1' : '0'}`;
    if (this.prewarmRequested.has(requestKey)) return;
    this.prewarmRequested.add(requestKey);
    enqueueIdleWarmTask(() => {
      void this.preparePrewarm(glbUrl, metaUrl, keepSolid, requestKey);
    }, highPriority);
  }

  private async preparePrewarm(
    glbUrl: string,
    metaUrl: string | undefined,
    keepSolid: boolean,
    requestKey: string,
  ): Promise<void> {
    if (this.disposed) {
      this.prewarmRequested.delete(requestKey);
      return;
    }
    const cached = sharedFxCache.get(glbUrl) ?? (await this.loadAsset(glbUrl).catch(() => null));
    if (!cached) {
      this.prewarmRequested.delete(requestKey);
      return;
    }
    const meta = metaUrl
      ? sharedMetaCache.get(metaUrl) ?? (await loadSharedFxMeta(metaUrl).catch(() => null))
      : null;
    if (this.disposed) {
      this.prewarmRequested.delete(requestKey);
      return;
    }
    const unityMeta = meta ?? null;
    const poolKey = `${glbUrl}|${unityMeta ? (metaUrl ?? 'meta') : ''}|${keepSolid ? '1' : '0'}`;
    if ((this.pool.get(poolKey)?.length ?? 0) > 0 || this.poolLru.length >= MAX_TOTAL_POOLED_FX) return;
    // 真正构建放到独立空闲槽位串行执行，避免多个资源同时就绪后集中在同一帧
    enqueueIdleWarmTask(() => {
      if (this.disposed) return;
      if ((this.pool.get(poolKey)?.length ?? 0) > 0 || this.poolLru.length >= MAX_TOTAL_POOLED_FX) return;
      if (unityMeta && metaUrl && !sharedPrebakedTracks.has(`${glbUrl}|${metaUrl}`)) {
        getOrPrebakeTracks(glbUrl, metaUrl, cached, unityMeta);
      }
      const inst = this.acquireOrCreateInstance(
        glbUrl,
        cached,
        unityMeta,
        metaUrl,
        keepSolid,
        '#ffffff',
        '#ffffff',
        0,
        -999,
        0,
        0,
        1,
        1,
        0,
        1,
        1,
        0.4,
      );
      this.releaseInstance(inst);
    });
  }

  private loadAsset(url: string): Promise<CachedFxAsset | null> {
    if (this.disposed) return Promise.resolve(null);
    return loadSharedFxAsset(normalizeFxAssetUrl(url));
  }

  public spawnNormal(
    profile: HeroVfxProfile,
    x: number,
    y: number,
    z: number,
    rotY: number,
    qualityScale: number,
    delay = 0.06,
  ): void {
    const entry = MANIFEST.normal[profile.normalKind];
    if (!entry) return;
    this.spawnByUrl(
      entry.glbUrl,
      profile.outerHex,
      profile.hotHex,
      x,
      y + entry.yOffset,
      z,
      rotY,
      entry.targetRadius * qualityScale,
      Math.min(Math.max(entry.durationSec, 0.45), 1.15),
      delay,
      entry.hdrBoost,
      entry.flowSpeed,
      entry.unityMetaUrl,
      Boolean(entry.keepSolid),
    );
  }

  public spawnUlt(
    profile: HeroVfxProfile,
    actorX: number,
    actorY: number,
    actorZ: number,
    centerX: number,
    centerY: number,
    centerZ: number,
    rotY: number,
    qualityScale: number,
  ): void {
    const entry = MANIFEST.ult[profile.ultKind];
    if (!entry) return;
    // 1. 施法者脚下/周身原版蓄力起手特效
    this.spawnByUrl(
      entry.castGlbUrl,
      profile.outerHex,
      profile.accentHex,
      actorX,
      actorY + 0.35,
      actorZ,
      rotY,
      2.6 * qualityScale,
      0.85,
      0.0,
      entry.hdrBoost * 0.9,
      entry.flowSpeed,
      entry.castUnityMetaUrl,
      Boolean(entry.castKeepSolid),
    );
    // 2. 目标区域原版 Pro 级终结爆发特效（优先命中核心武将专属 P0 签名 GLB，若已同步 unityMetaUrl 则同步驱动原版粒子与拖尾）
    const sigKey = HERO_SIGNATURE_BINDINGS[profile.templateId];
    const sigEntry = sigKey ? MANIFEST.heroSignatures?.[sigKey] : undefined;
    const impactUrl = sigEntry?.glbUrl ?? entry.impactGlbUrl;
    const impactMetaUrl = sigEntry?.unityMetaUrl ?? entry.impactUnityMetaUrl;
    const impactKeepSolid = sigEntry ? Boolean(sigEntry.keepSolid) : Boolean(entry.impactKeepSolid);
    const impactYOffset = sigEntry?.yOffset ?? entry.yOffset;
    const impactRadius = (sigEntry?.targetRadius ?? entry.targetRadius) * qualityScale * 1.18;
    const impactDuration = Math.min(Math.max(sigEntry?.durationSec ?? entry.impactDurationSec, 0.95), 1.65);
    const impactHdr = (sigEntry?.hdrBoost ?? entry.hdrBoost) * 1.15;
    const impactFlow = sigEntry?.flowSpeed ?? entry.flowSpeed;

    this.spawnByUrl(
      impactUrl,
      profile.outerHex,
      profile.hotHex,
      centerX,
      centerY + impactYOffset,
      centerZ,
      rotY,
      impactRadius,
      impactDuration,
      0.16,
      impactHdr,
      impactFlow,
      impactMetaUrl,
      impactKeepSolid,
    );
  }

  /**
   * 从对象池复用或新建单个特效实例：
   * - 命中池中闲置实例时零 clone(true)、零新 ShaderMaterial、零粒子缓冲分配、零轨迹烘焙；
   * - 首次构建时注入 `sharedPrebakedTracks` 30fps 局部轨迹缓存，消除帧内 60Hz 暴力烘焙阻塞。
   */
  private acquireOrCreateInstance(
    glbUrl: string,
    cached: CachedFxAsset,
    unityMeta: UnityFxMeta | null,
    metaUrl: string | undefined,
    keepSolid: boolean,
    outerHex: string,
    hotHex: string,
    x: number,
    y: number,
    z: number,
    rotY: number,
    targetRadius: number,
    duration: number,
    delay: number,
    hdrBoost: number,
    flowSpeed: number,
    minFallbackDur: number,
  ): ActiveFxInstance {
    const poolKey = `${glbUrl}|${unityMeta ? (metaUrl ?? 'meta') : ''}|${keepSolid ? '1' : '0'}`;
    const bucket = this.pool.get(poolKey);
    let inst = bucket?.pop();
    if (inst) {
      const lruIdx = this.poolLru.indexOf(inst);
      if (lruIdx >= 0) this.poolLru.splice(lruIdx, 1);
    }

    const baseScale = cached.normalizeScale * targetRadius;
    const offX = -cached.centerOffset.x * cached.normalizeScale * targetRadius;
    const offY = -cached.centerOffset.y * cached.normalizeScale * targetRadius * 0.45;
    const offZ = -cached.centerOffset.z * cached.normalizeScale * targetRadius;

    if (inst) {
      inst.clone.position.set(offX, offY, offZ);
      inst.clone.scale.setScalar(baseScale);
      inst.root.position.set(x, y, z);
      inst.root.rotation.y = rotY;
      inst.root.visible = delay <= 0;
      inst.age = 0;
      inst.delay = delay;
      inst.duration = duration;
      inst.baseScale = baseScale;
      if (!inst.root.parent) this.group.add(inst.root);

      if (inst.unityCtrl) {
        inst.playbackSpan = Math.max(0.35, inst.unityCtrl.loopEnd - inst.unityCtrl.loopStart);
        for (const action of inst.actions) {
          action.reset().play();
        }
        inst.mixer.setTime(inst.unityCtrl.loopStart);
        inst.unityCtrl.update(inst.unityCtrl.loopStart, null, true);
      } else {
        inst.playbackSpan = duration;
        for (const mat of inst.materials) {
          (mat.uniforms.uOuterColor?.value as Color | undefined)?.set(outerHex);
          (mat.uniforms.uHotColor?.value as Color | undefined)?.set(hotHex);
          if (mat.uniforms.uHdrBoost) mat.uniforms.uHdrBoost.value = hdrBoost;
          if (mat.uniforms.uFlowSpeed) mat.uniforms.uFlowSpeed.value = flowSpeed;
          if (mat.uniforms.uTime) mat.uniforms.uTime.value = 0;
          if (mat.uniforms.uProgress) mat.uniforms.uProgress.value = 0;
        }
        for (const action of inst.actions) {
          action.timeScale = Math.max(
            0.5,
            Math.min(3.0, action.getClip().duration / Math.max(duration, minFallbackDur)),
          );
          action.reset().play();
        }
      }
      return inst;
    }

    const clone = cached.scene.clone(true);
    const materials: ShaderMaterial[] = [];
    const root = new Group();
    clone.position.set(offX, offY, offZ);
    clone.scale.setScalar(baseScale);
    root.add(clone);
    root.position.set(x, y, z);
    root.rotation.y = rotY;
    root.visible = delay <= 0;
    this.group.add(root);

    const mixer = new AnimationMixer(clone);
    const actions: AnimationAction[] = [];
    let unityCtrl: UnityVfxController | null = null;
    let playbackSpan = duration;

    if (unityMeta) {
      const prebakedTracks = metaUrl ? getOrPrebakeTracks(glbUrl, metaUrl, cached, unityMeta) : null;
      unityCtrl = createUnityVfxController(clone, unityMeta, {
        particleTexBaseUrl: MANIFEST.particleTexBaseUrl ?? '/assets/vfx/upgraded_particles/',
        keepSolid,
        modernEnhanced: true,
        renderOrderBase: 19,
        prebakedTracks,
      });
      root.add(unityCtrl.fxGroup);
      if (!prebakedTracks) {
        unityCtrl.bakeNodeTracks(mixer, cached.animations);
      }
      playbackSpan = Math.max(0.35, unityCtrl.loopEnd - unityCtrl.loopStart);
      for (const clip of cached.animations) {
        if (clip.duration <= 0.02) continue;
        const action = mixer.clipAction(clip);
        action.setLoop(LoopOnce, 1);
        action.clampWhenFinished = true;
        action.reset().play();
        actions.push(action);
      }
      unityCtrl.update(unityCtrl.loopStart, null, true);
    } else {
      clone.traverse((obj: Object3D) => {
        if ((obj as Mesh).isMesh) {
          const mesh = obj as Mesh;
          mesh.frustumCulled = false;
          mesh.renderOrder = 19;
          const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          const tex = extractPrimaryTexture(srcMat);
          const proMat = createProVfxMaterial(tex, outerHex, hotHex, hdrBoost, flowSpeed);
          mesh.material = proMat;
          materials.push(proMat);
        }
      });
      for (const clip of cached.animations) {
        if (clip.duration <= 0.02) continue;
        const action = mixer.clipAction(clip);
        action.setLoop(LoopOnce, 1);
        action.clampWhenFinished = true;
        action.timeScale = Math.max(0.5, Math.min(3.0, clip.duration / Math.max(duration, minFallbackDur)));
        action.play();
        actions.push(action);
      }
    }

    inst = {
      poolKey,
      root,
      clone,
      cached,
      mixer,
      actions,
      materials,
      unityCtrl,
      age: 0,
      delay,
      duration,
      playbackSpan,
      baseScale,
    };
    return inst;
  }

  /**
   * Ch.80：技能级特效（`skill_animations` 四槽）播放单条 cue。
   * - 资产已就绪 → 播放 GLB 并返回 true；
   * - 尚未加载 → 触发懒加载并返回 false，由调用方当帧回退核心特效（绝不静默丢失特效）。
   */
  private spawnCatalogAsset(
    asset: SkillVfxAsset,
    outerHex: string,
    hotHex: string,
    x: number,
    y: number,
    z: number,
    rotY: number,
    targetRadius: number,
    duration: number,
    delay: number,
    hdrBoost: number,
    flowSpeed: number,
  ): boolean {
    if (this.disposed) return false;
    const glbUrl = normalizeFxAssetUrl(asset.glbPath);
    const metaUrl = normalizeFxAssetUrl(asset.metaPath);
    const cached = sharedFxCache.get(glbUrl);
    if (!cached) {
      void this.loadAsset(asset.glbPath);
      void loadSharedFxMeta(metaUrl);
      schedulePrebakeIfReady(glbUrl, metaUrl);
      return false;
    }
    const unityMeta = sharedMetaCache.get(metaUrl) ?? null;
    if (!unityMeta) {
      void loadSharedFxMeta(metaUrl);
      schedulePrebakeIfReady(glbUrl, metaUrl);
    }

    if (this.active.length >= MAX_ACTIVE_FX) {
      const oldest = this.active.shift();
      if (oldest) this.releaseInstance(oldest);
    }

    const inst = this.acquireOrCreateInstance(
      glbUrl,
      cached,
      unityMeta,
      metaUrl,
      asset.keepSolid,
      outerHex,
      hotHex,
      x,
      y,
      z,
      rotY,
      targetRadius,
      duration,
      delay,
      hdrBoost,
      flowSpeed,
      0.4,
    );
    this.active.push(inst);
    return true;
  }

  /**
   * Ch.80：按 `skillId` / `skillName` 从 `skill_animations` 四槽派发已内置的技能级特效。
   * - 命中且资产已就绪 → 按 handle/attack/fly/hit 时序与延迟播放并返回 true；
   * - 未命中、仅有目录索引（未内置）或资产尚未加载 → 返回 false，由调用方当帧回退核心特效。
   */
  public spawnSkillCatalog(
    skillId: string | null | undefined,
    skillName: string | null | undefined,
    actionType: 'NORMAL_ATTACK' | 'ULTIMATE_SKILL' | string,
    profile: HeroVfxProfile,
    actorX: number,
    actorY: number,
    actorZ: number,
    centerX: number,
    centerY: number,
    centerZ: number,
    rotY: number,
    qualityScale: number,
  ): boolean {
    const dispatch = dispatchSkillVfx(skillId, skillName);
    if (!dispatch) return false;
    const isUlt = actionType === 'ULTIMATE_SKILL';
    let spawned = false;
    for (const cue of dispatch.cues) {
      const style = SKILL_FX_ROLE_STYLE[cue.role];
      const useActorAnchor = style.anchor === 'actor';
      const anchorX = useActorAnchor ? actorX : centerX;
      const anchorY = (useActorAnchor ? actorY : centerY) + style.yOffset;
      const anchorZ = useActorAnchor ? actorZ : centerZ;
      const ready = this.spawnCatalogAsset(
        cue.asset,
        profile.outerHex,
        style.hot ? profile.hotHex : profile.accentHex,
        anchorX,
        anchorY,
        anchorZ,
        rotY,
        style.radius * qualityScale * (isUlt ? 1.08 : 1),
        cue.durationSec * (isUlt ? 1.12 : 1),
        cue.delayMs / 1000,
        style.hdrBoost,
        style.flowSpeed,
      );
      if (ready) spawned = true;
    }
    return spawned;
  }

  /**
   * 播放灵兽专属 3D 技能特效（原版 zhao_* 升级特效 + 粒子/拖尾）：
   * 1. 优先命中 skill-vfx-index（覆盖 352/365 条灵兽技能名，如全军鼓舞/毁灭波动/寒冰波动等）；
   * 2. 未命中时按灵兽回退表派发已内置 zhao_* 3D 特效（如再生神术 → zhao_drheal1）；
   * 3. 若刚触发首次懒加载尚未就绪，则以核心升级 9dragon_hit / dragon_storm 3D 特效保底，绝不空窗。
   */
  public spawnSpiritSkill(
    skillName: string | null | undefined,
    profile: HeroVfxProfile,
    mountX: number,
    mountY: number,
    mountZ: number,
    centerX: number,
    centerY: number,
    centerZ: number,
    rotY: number,
    qualityScale: number,
  ): boolean {
    if (this.disposed) return false;
    const catalogHit = this.spawnSkillCatalog(
      null,
      skillName,
      'ULTIMATE_SKILL',
      profile,
      mountX,
      mountY,
      mountZ,
      centerX,
      centerY,
      centerZ,
      rotY,
      qualityScale * 1.18,
    );
    if (catalogHit) return true;

    let fallbackHit = false;
    const fallbackStems = resolveSpiritFallbackVfxStems(skillName);
    fallbackStems.forEach((stem, idx) => {
      const asset = findSkillVfxAssetByStem(stem);
      if (!asset) return;
      const isCast = idx === 0 && fallbackStems.length > 1;
      const ready = this.spawnCatalogAsset(
        asset,
        profile.outerHex,
        isCast ? profile.accentHex : profile.hotHex,
        isCast ? mountX : centerX,
        isCast ? mountY + 1.4 : centerY + 0.2,
        isCast ? mountZ : centerZ,
        rotY,
        (isCast ? 2.8 : 3.6) * qualityScale,
        isCast ? 0.85 : 1.2,
        isCast ? 0.0 : 0.14,
        isCast ? 2.1 : 2.4,
        1.45,
      );
      if (ready) fallbackHit = true;
    });
    if (fallbackHit) return true;

    const dragonAsset = findSkillVfxAssetByStem('9dragon_hit');
    if (dragonAsset) {
      const ready = this.spawnCatalogAsset(
        dragonAsset,
        profile.outerHex,
        profile.hotHex,
        centerX,
        centerY + 0.25,
        centerZ,
        rotY,
        3.8 * qualityScale,
        1.25,
        0.12,
        2.35,
        1.4,
      );
      if (ready) return true;
    }

    this.spawnUlt(
      profile,
      mountX,
      mountY,
      mountZ,
      centerX,
      centerY,
      centerZ,
      rotY,
      qualityScale,
    );
    return false;
  }

  private spawnByUrl(
    url: string,
    outerHex: string,
    hotHex: string,
    x: number,
    y: number,
    z: number,
    rotY: number,
    targetRadius: number,
    duration: number,
    delay: number,
    hdrBoost: number,
    flowSpeed: number,
    unityMetaUrl?: string,
    keepSolid = false,
  ): void {
    if (this.disposed) return;
    const cached = sharedFxCache.get(url);
    if (!cached) {
      // Trigger lazy load for next cast without stalling current frame
      void this.loadAsset(url);
      if (unityMetaUrl) {
        void loadSharedFxMeta(unityMetaUrl);
        schedulePrebakeIfReady(url, unityMetaUrl);
      }
      return;
    }

    const unityMeta = unityMetaUrl ? sharedMetaCache.get(unityMetaUrl) ?? null : null;
    if (unityMetaUrl && !unityMeta) {
      void loadSharedFxMeta(unityMetaUrl);
      schedulePrebakeIfReady(url, unityMetaUrl);
    }

    if (this.active.length >= MAX_ACTIVE_FX) {
      const oldest = this.active.shift();
      if (oldest) this.releaseInstance(oldest);
    }

    const inst = this.acquireOrCreateInstance(
      url,
      cached,
      unityMeta,
      unityMetaUrl,
      keepSolid,
      outerHex,
      hotHex,
      x,
      y,
      z,
      rotY,
      targetRadius,
      duration,
      delay,
      hdrBoost,
      flowSpeed,
      0.35,
    );
    this.active.push(inst);
  }

  public update(dt: number, camera: Camera | null = null): void {
    if (this.disposed || this.active.length === 0) return;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const inst = this.active[i]!;
      inst.age += dt;
      if (inst.age < inst.delay) {
        inst.root.visible = false;
        continue;
      }
      const localAge = inst.age - inst.delay;
      if (localAge >= inst.duration) {
        this.releaseInstance(inst);
        this.active.splice(i, 1);
        continue;
      }
      inst.root.visible = true;
      const progress = Math.min(1, localAge / inst.duration);
      if (inst.unityCtrl) {
        const timelineT = inst.unityCtrl.loopStart + progress * inst.playbackSpan;
        inst.mixer.setTime(Math.min(timelineT, inst.unityCtrl.fullDur));
        inst.unityCtrl.update(timelineT, camera, true);
      } else {
        inst.mixer.update(dt);
        for (const mat of inst.materials) {
          mat.uniforms.uTime!.value = localAge;
          mat.uniforms.uProgress!.value = progress;
        }
      }
    }
  }

  /** 播放完毕归还对象池（池满按 LRU 淘汰并销毁旧实例），消除高频出招的深克隆与着色器编译开销。 */
  private releaseInstance(inst: ActiveFxInstance): void {
    inst.mixer.stopAllAction();
    inst.unityCtrl?.reset();
    inst.root.visible = false;
    if (this.disposed) {
      this.destroyInstance(inst);
      return;
    }
    let bucket = this.pool.get(inst.poolKey);
    if (!bucket) {
      bucket = [];
      this.pool.set(inst.poolKey, bucket);
    }
    if (bucket.length >= MAX_POOL_PER_KEY) {
      this.destroyInstance(inst);
      return;
    }
    bucket.push(inst);
    this.poolLru.push(inst);
    while (this.poolLru.length > MAX_TOTAL_POOLED_FX) {
      const victim = this.poolLru.shift();
      if (!victim) break;
      const vBucket = this.pool.get(victim.poolKey);
      if (vBucket) {
        const idx = vBucket.indexOf(victim);
        if (idx >= 0) vBucket.splice(idx, 1);
      }
      this.destroyInstance(victim);
    }
  }

  private destroyInstance(inst: ActiveFxInstance): void {
    inst.mixer.stopAllAction();
    inst.unityCtrl?.dispose();
    this.group.remove(inst.root);
    for (const mat of inst.materials) {
      mat.dispose();
    }
  }

  /** 清空当前所有活跃特效实例（切换新战报/再战时调用），已建实例归还池中以加速下局首招。 */
  public clearActive(): void {
    for (const inst of this.active) {
      this.releaseInstance(inst);
    }
    this.active.length = 0;
  }

  public dispose(): void {
    this.disposed = true;
    for (const inst of this.active) {
      this.destroyInstance(inst);
    }
    this.active.length = 0;
    for (const inst of this.poolLru) {
      this.destroyInstance(inst);
    }
    this.poolLru.length = 0;
    this.pool.clear();
    this.prewarmRequested.clear();
  }
}
