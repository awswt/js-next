import {
  AdditiveBlending,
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
  findSkillVfxAssetByGlbPath,
  type SkillVfxAsset,
  type SkillVfxQuery,
  type SkillVfxRole,
} from './vfx-catalog';
import {
  computeSafeUnityFxBounds,
  createUnityVfxController,
  type UnityFxMeta,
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

/** 已加载的目录技能级 GLB 资产（懒加载缓存键 = 相对 public/assets 的 glbPath）。 */
interface CatalogFxAsset extends CachedFxAsset {
  readonly keepSolid: boolean;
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
  hero_guanyu: 'shenguanyu_cleave',
  hero_gen_2: 'nezha_ring',
  hero_main: 'zhujiao_lkp',
  hero_main_female: 'zhujiao_lkp',
  hero_huangzhong: 'luori_strike',
  hero_sunshangxiang: 'luori_strike',
  hero_gen_1261: 'luori_strike',
  hero_zhangfei: 'taishan_crush',
  hero_lvbu: 'great_impact',
  hero_gen_238: 'taishan_crush',
  hero_zhugeliang: 'tianjue_art',
  hero_gen_1208: 'tianjue_art',
  hero_gen_1258: 'tianjue_art',
  hero_gen_1275: 'wuse_crimson',
  hero_gen_60: 'wuse_crimson',
  hero_gen_3004: 'wuse_crimson',
  hero_zhouyu: 'wuse_crimson',
};

const MANIFEST = ORIGINAL_VFX_PRO_RAW as unknown as OriginalVfxProManifest;

interface CachedFxAsset {
  scene: Group;
  animations: AnimationClip[];
  normalizeScale: number;
  centerOffset: Vector3;
}

interface ActiveFxInstance {
  root: Group;
  mixer: AnimationMixer;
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

    if (alpha < 0.015) discard;

    // Pro dual-tone HDR color grading: desaturate legacy 2013 RGB cast and remap into modern hero palette
    vec3 graded = mix(uOuterColor, uHotColor, smoothstep(0.25, 0.88, luma + fresnel * 0.35));
    vec3 detailTint = mix(vec3(luma), tex.rgb, 0.22);
    vec3 finalRgb = mix(detailTint * graded * 1.45, graded * (0.55 + 0.75 * luma), 0.58) + uHotColor * fresnel * 0.48;
    finalRgb *= uHdrBoost * (0.92 + 0.16 * sin(uTime * 14.0 + wave * 6.2831));
    finalRgb = clamp(finalRgb, vec3(0.0), vec3(6.0));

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
const MAX_CONCURRENT_PRELOADS = 3;

// 模块级共享缓存：跨场次复用已下载/解析的特效 GLB 网格、骨骼动画、贴图与紧凑 unity_meta.json。
const sharedFxLoader = new GLTFLoader();
const sharedFxCache = new Map<string, CachedFxAsset>();
const sharedFxInflight = new Map<string, Promise<CachedFxAsset | null>>();
const sharedMetaCache = new Map<string, UnityFxMeta>();
const sharedMetaInflight = new Map<string, Promise<UnityFxMeta | null>>();
/** 目录 tiered 技能级 GLB 的懒加载缓存（与核心 34 套共用底层 GLTFLoader 但独立队列/限流）。 */
const catalogFxCache = new Map<string, CatalogFxAsset>();
const catalogFxInflight = new Map<string, Promise<CatalogFxAsset | null>>();
const catalogPreloadQueue: string[] = [];
const catalogPreloadQueuedSet = new Set<string>();
let activeCatalogPreloads = 0;
const preloadQueue: string[] = [];
const preloadQueuedSet = new Set<string>();
let activePreloads = 0;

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
 * 懒加载技能级 GLB（带自身并发限流与缓存）：
 * - key 为相对 `public/assets` 的 `vfx/upgraded_pro/<file>.glb` 或 `vfx/skill_fx/<stem>__<stem>.glb`；
 * - 失败/404 一律返回 null 并静默降级，不阻塞战斗帧。
 */
function loadCatalogFxAsset(glbPath: string): Promise<CatalogFxAsset | null> {
  const existing = catalogFxCache.get(glbPath);
  if (existing) return Promise.resolve(existing);
  const pending = catalogFxInflight.get(glbPath);
  if (pending) return pending;

  let settled = false;
  const promise = new Promise<CatalogFxAsset | null>((resolve) => {
    const finish = (value: CatalogFxAsset | null) => {
      if (settled) return;
      settled = true;
      catalogFxInflight.delete(glbPath);
      resolve(value);
    };
    try {
      sharedFxLoader.load(
        resolvePublicAssetUrl(`/assets/${glbPath}`),
        (gltf: GLTF) => {
          try {
            const scene = gltf.scene;
            const { maxDim, center } = computeSafeUnityFxBounds(scene);
            markSharedAsset(scene);
            const asset = findSkillVfxAssetByGlbPath(glbPath);
            const cached: CatalogFxAsset = {
              scene,
              animations: gltf.animations ?? [],
              normalizeScale: 1 / maxDim,
              centerOffset: center,
              keepSolid: asset?.keepSolid ?? false,
            };
            catalogFxCache.set(glbPath, cached);
            finish(cached);
          } catch (error) {
            console.warn('[OriginalFxProPlayer] 技能特效目录资源解析失败，已跳过该粒子：', glbPath, error);
            finish(null);
          }
        },
        undefined,
        () => {
          finish(null);
        },
      );
    } catch (error) {
      console.warn('[OriginalFxProPlayer] 技能特效目录资源加载启动失败，已跳过该粒子：', glbPath, error);
      finish(null);
    }
  });
  if (!settled) catalogFxInflight.set(glbPath, promise);
  return promise;
}

function drainCatalogPreloadQueue(): void {
  while (activeCatalogPreloads < MAX_CONCURRENT_PRELOADS && catalogPreloadQueue.length > 0) {
    const nextPath = catalogPreloadQueue.shift()!;
    catalogPreloadQueuedSet.delete(nextPath);
    if (catalogFxCache.has(nextPath) || catalogFxInflight.has(nextPath)) continue;
    activeCatalogPreloads += 1;
    void loadCatalogFxAsset(nextPath).finally(() => {
      activeCatalogPreloads = Math.max(0, activeCatalogPreloads - 1);
      drainCatalogPreloadQueue();
    });
  }
}

function enqueueCatalogPreloadPaths(paths: Iterable<string>): void {
  if (typeof window === 'undefined') return;
  for (const path of paths) {
    if (!path || catalogFxCache.has(path) || catalogFxInflight.has(path) || catalogPreloadQueuedSet.has(path)) {
      continue;
    }
    catalogPreloadQueuedSet.add(path);
    catalogPreloadQueue.push(path);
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
      drainPreloadQueue();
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
      if (normalEntry?.unityMetaUrl) void loadSharedFxMeta(normalEntry.unityMetaUrl);
      const ultEntry = MANIFEST.ult[profile.ultKind];
      if (ultEntry) {
        if (ultEntry.castUnityMetaUrl) void loadSharedFxMeta(ultEntry.castUnityMetaUrl);
        const sigKey = HERO_SIGNATURE_BINDINGS[profile.templateId];
        const sigEntry = sigKey ? MANIFEST.heroSignatures?.[sigKey] : undefined;
        const impactMetaUrl = sigEntry?.unityMetaUrl ?? ultEntry.impactUnityMetaUrl;
        if (impactMetaUrl) void loadSharedFxMeta(impactMetaUrl);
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
      void loadSharedFxMeta(`/assets/${asset.metaPath}`);
    }
  }

  private loadAsset(url: string): Promise<CachedFxAsset | null> {
    if (this.disposed) return Promise.resolve(null);
    // 技能级 VFX（核心 `vfx/upgraded_pro/` 与压缩技能批次 `vfx/skill_fx/`）走独立懒加载缓存。
    if (url.startsWith('vfx/upgraded_pro/') || url.startsWith('vfx/skill_fx/')) return loadCatalogFxAsset(url);
    return loadSharedFxAsset(url);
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
    const cached = catalogFxCache.get(asset.glbPath);
    if (!cached) {
      void this.loadAsset(asset.glbPath);
      void loadSharedFxMeta(`/assets/${asset.metaPath}`);
      return false;
    }
    const metaUrl = `/assets/${asset.metaPath}`;
    const unityMeta = sharedMetaCache.get(metaUrl) ?? null;
    if (!unityMeta) void loadSharedFxMeta(metaUrl);

    if (this.active.length >= MAX_ACTIVE_FX) {
      const oldest = this.active.shift();
      if (oldest) this.cleanupInstance(oldest);
    }
    const clone = cached.scene.clone(true);
    const materials: ShaderMaterial[] = [];
    const root = new Group();
    const baseScale = cached.normalizeScale * targetRadius;
    clone.position.set(
      -cached.centerOffset.x * cached.normalizeScale * targetRadius,
      -cached.centerOffset.y * cached.normalizeScale * targetRadius * 0.45,
      -cached.centerOffset.z * cached.normalizeScale * targetRadius,
    );
    clone.scale.setScalar(baseScale);
    root.add(clone);
    root.position.set(x, y, z);
    root.rotation.y = rotY;
    root.visible = delay <= 0;
    this.group.add(root);

    const mixer = new AnimationMixer(clone);
    let unityCtrl: UnityVfxController | null = null;
    let playbackSpan = duration;
    if (unityMeta) {
      unityCtrl = createUnityVfxController(clone, unityMeta, {
        particleTexBaseUrl: MANIFEST.particleTexBaseUrl ?? '/assets/vfx/upgraded_particles/',
        keepSolid: cached.keepSolid,
        modernEnhanced: true,
        renderOrderBase: 19,
      });
      root.add(unityCtrl.fxGroup);
      unityCtrl.bakeNodeTracks(mixer, cached.animations);
      playbackSpan = Math.max(0.35, unityCtrl.loopEnd - unityCtrl.loopStart);
      for (const clip of cached.animations) {
        if (clip.duration <= 0.02) continue;
        const action = mixer.clipAction(clip);
        action.setLoop(LoopOnce, 1);
        action.clampWhenFinished = true;
        action.reset().play();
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
        action.timeScale = Math.max(0.5, Math.min(3.0, clip.duration / Math.max(duration, 0.4)));
        action.play();
      }
    }
    this.active.push({
      root,
      mixer,
      materials,
      unityCtrl,
      age: 0,
      delay,
      duration,
      playbackSpan,
      baseScale,
    });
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
      if (unityMetaUrl) void loadSharedFxMeta(unityMetaUrl);
      return;
    }

    const unityMeta = unityMetaUrl ? sharedMetaCache.get(unityMetaUrl) ?? null : null;
    if (unityMetaUrl && !unityMeta) {
      void loadSharedFxMeta(unityMetaUrl);
    }

    if (this.active.length >= MAX_ACTIVE_FX) {
      const oldest = this.active.shift();
      if (oldest) this.cleanupInstance(oldest);
    }

    const clone = cached.scene.clone(true);
    const materials: ShaderMaterial[] = [];

    const root = new Group();
    const baseScale = cached.normalizeScale * targetRadius;
    clone.position.set(
      -cached.centerOffset.x * cached.normalizeScale * targetRadius,
      -cached.centerOffset.y * cached.normalizeScale * targetRadius * 0.45,
      -cached.centerOffset.z * cached.normalizeScale * targetRadius,
    );
    clone.scale.setScalar(baseScale);
    root.add(clone);
    root.position.set(x, y, z);
    root.rotation.y = rotY;
    root.visible = delay <= 0;
    this.group.add(root);

    const mixer = new AnimationMixer(clone);
    let unityCtrl: UnityVfxController | null = null;
    let playbackSpan = duration;

    if (unityMeta) {
      unityCtrl = createUnityVfxController(clone, unityMeta, {
        particleTexBaseUrl: MANIFEST.particleTexBaseUrl ?? '/assets/vfx/upgraded_particles/',
        keepSolid,
        modernEnhanced: true,
        renderOrderBase: 19,
      });
      root.add(unityCtrl.fxGroup);
      unityCtrl.bakeNodeTracks(mixer, cached.animations);
      playbackSpan = Math.max(0.35, unityCtrl.loopEnd - unityCtrl.loopStart);
      for (const clip of cached.animations) {
        if (clip.duration <= 0.02) continue;
        const action = mixer.clipAction(clip);
        action.setLoop(LoopOnce, 1);
        action.clampWhenFinished = true;
        action.reset().play();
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
        action.timeScale = Math.max(0.5, Math.min(3.0, clip.duration / Math.max(duration, 0.35)));
        action.play();
      }
    }

    this.active.push({
      root,
      mixer,
      materials,
      unityCtrl,
      age: 0,
      delay,
      duration,
      playbackSpan,
      baseScale,
    });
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
        this.cleanupInstance(inst);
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

  private cleanupInstance(inst: ActiveFxInstance): void {
    inst.mixer.stopAllAction();
    inst.unityCtrl?.dispose();
    this.group.remove(inst.root);
    for (const mat of inst.materials) {
      mat.dispose();
    }
  }

  /** 清空当前所有活跃特效实例（切换新战报/再战时调用），保持播放器可继续复用。 */
  public clearActive(): void {
    for (const inst of this.active) {
      this.cleanupInstance(inst);
    }
    this.active.length = 0;
  }

  public dispose(): void {
    this.disposed = true;
    this.clearActive();
  }
}
