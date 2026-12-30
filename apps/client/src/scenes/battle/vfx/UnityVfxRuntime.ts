/**
 * Unity 原版特效元数据与粒子/拖尾确定性运行时播放器（移植自验收台实测验证的 buildUnityVfxController）
 *
 * 覆盖能力：
 * 1. normalizeUnityFxObject：跳过 MCamera / camera_16_9 过场摄像机子树及非有限值或 |coord| >= 1e4 离群节点；
 * 2. keepSolid 判断：对 scene_fx / char_fx 保留实体着色器材质，不强转加法混合；
 * 3. 节点级材质克隆与 _TintColor / _TintColor.a / _Color.a / _MainTex.offset 曲线回放；
 * 4. nodeTransformClips 缺失位姿/缩放曲线补轨与 restScale 恢复；
 * 5. InstancedBufferGeometry 确定性 Shuriken ParticleSystem 与旧版 EllipsoidParticleEmitter 粒子层；
 * 6. 60fps 采样、48 段双边 Billboard TrailRenderer 拖尾丝带。
 */
import {
  AdditiveBlending,
  AnimationClip,
  AnimationMixer,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Camera,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  Object3D,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
} from 'three';
import { resolvePublicAssetUrl } from '../../../net/endpoints';

export type UnityCurveKey = readonly [number, number];
export type UnityVec3Key = readonly [number, number, number, number];
export type UnityQuatKey = readonly [number, number, number, number, number];

export interface UnityMinMaxCurve {
  s?: number;
  k?: number;
  min?: readonly UnityCurveKey[];
  max?: readonly UnityCurveKey[];
}

export interface UnityGradient {
  c?: readonly (readonly [number, number, number, number])[];
  a?: readonly (readonly [number, number])[];
}

export interface UnityColorState {
  s?: number;
  minColor?: readonly [number, number, number, number];
  maxColor?: readonly [number, number, number, number];
  min?: UnityGradient;
  max?: UnityGradient;
}

export interface UnityFloatCurve {
  path: string;
  attr: string;
  matSlot?: number;
  keys?: readonly UnityCurveKey[];
}

export interface UnityClipMeta {
  name: string;
  duration?: number;
  floatCurves?: readonly UnityFloatCurve[];
}

export interface UnityMaterialMeta {
  shader?: string;
  isAdditive?: boolean;
  tintColor?: readonly [number, number, number, number];
  texScale?: readonly [number, number];
  texOffset?: readonly [number, number];
}

export interface UnityRendererMeta {
  mode?: number;
  stretchMode?: number;
  texFile?: string;
  isAdditive?: boolean;
  tintColor?: readonly [number, number, number, number];
  lengthScale?: number;
  velocityScale?: number;
  maxSize?: number;
  uvTilesX?: number;
  uvTilesY?: number;
  uvCycles?: number;
}

export interface UnityShapeMeta {
  enabled?: boolean;
  type?: number;
  radius?: number;
  angle?: number;
  box?: readonly [number, number, number];
  randomDirection?: boolean;
}

export interface UnityParticleSystemMeta {
  path: string;
  active?: boolean;
  enabled?: boolean;
  delay?: number;
  length?: number;
  looping?: boolean;
  moveWithTransform?: boolean;
  init?: {
    maxNum?: number;
    lifetime?: UnityMinMaxCurve;
    speed?: UnityMinMaxCurve;
    size?: UnityMinMaxCurve;
    rotation?: UnityMinMaxCurve;
    gravity?: number;
    color?: UnityColorState;
  };
  emission?: {
    enabled?: boolean;
    rate?: { k?: number };
    bursts?: readonly (readonly [number, number])[];
  };
  shape?: UnityShapeMeta;
  velocity?: { enabled?: boolean; inWorldSpace?: boolean; x?: UnityMinMaxCurve; y?: UnityMinMaxCurve; z?: UnityMinMaxCurve };
  force?: { enabled?: boolean; x?: UnityMinMaxCurve; y?: UnityMinMaxCurve; z?: UnityMinMaxCurve };
  sizeOverLife?: { enabled?: boolean; curve?: UnityMinMaxCurve };
  rotOverLife?: { enabled?: boolean; curve?: UnityMinMaxCurve };
  colorOverLife?: { enabled?: boolean; gradient?: UnityColorState };
  uv?: {
    enabled?: boolean;
    tilesX?: number;
    tilesY?: number;
    randomRow?: boolean;
    cycles?: number;
    frame?: UnityMinMaxCurve;
  };
  renderer?: UnityRendererMeta;
}

export interface UnityLegacyParticleMeta {
  path: string;
  active?: boolean;
  enabled?: boolean;
  oneShot?: boolean;
  minEmission?: number;
  maxEmission?: number;
  minEnergy?: number;
  maxEnergy?: number;
  minSize?: number;
  maxSize?: number;
  sizeGrow?: number;
  rndRotation?: boolean;
  angularVelocity?: number;
  rndAngularVelocity?: number;
  ellipsoid?: readonly [number, number, number];
  minEmitterRange?: number;
  localVelocity?: readonly [number, number, number];
  worldVelocity?: readonly [number, number, number];
  rndVelocity?: readonly [number, number, number];
  worldSpace?: boolean;
  force?: readonly [number, number, number];
  animateColor?: boolean;
  colorAnim?: readonly (readonly [number, number, number, number])[];
  renderer?: UnityRendererMeta;
}

export interface UnityTrailMeta {
  path: string;
  enabled?: boolean;
  time?: number;
  startWidth?: number;
  endWidth?: number;
  colors?: readonly (readonly [number, number, number, number])[];
  renderer?: UnityRendererMeta;
}

export interface UnityNodeTransformClipMeta {
  path?: string;
  goName?: string;
  isRoot?: boolean;
  missingInGlb?: boolean;
  coordMode?: string;
  duration?: number;
  wrap?: number;
  pos?: readonly UnityVec3Key[];
  rot?: readonly UnityQuatKey[];
  scale?: readonly UnityVec3Key[];
  restScale?: readonly [number, number, number];
}

export interface UnityFxMeta {
  mainClip?: string;
  hasDissolveAlpha?: boolean;
  clips?: readonly UnityClipMeta[];
  materials?: Readonly<Record<string, UnityMaterialMeta>>;
  particleSystems?: readonly UnityParticleSystemMeta[];
  legacyParticles?: readonly UnityLegacyParticleMeta[];
  trails?: readonly UnityTrailMeta[];
  nodeTransformClips?: readonly UnityNodeTransformClipMeta[];
  particleTexUpgraded?: readonly string[];
  particleTexFileMap?: Readonly<Record<string, string>>;
}

export interface UnityPrebakedTracks {
  readonly sampleFps: number;
  readonly loopStart: number;
  readonly loopEnd: number;
  readonly fullDur: number;
  readonly tracksByPath: ReadonlyMap<string, { readonly pos: readonly Vector3[]; readonly quat: readonly Quaternion[] }>;
}

export interface UnityVfxControllerOptions {
  /** 共享 2× 粒子贴图目录（默认 /assets/vfx/upgraded_particles/），优先按 particleTexFileMap 查找去重文件名 */
  particleTexBaseUrl?: string;
  /** 是否保留 scene_fx / char_fx 的实体着色器材质 */
  keepSolid?: boolean;
  /** 目标世界缩放倍率覆盖（不传时从 root.scale 与顶层节点自动推导） */
  unitScale?: number;
  /** 现代清透辉光增强开关 */
  modernEnhanced?: boolean;
  /** 自定义渲染层级 */
  renderOrderBase?: number;
  /** 外部预烘焙的相对根节点局部轨迹缓存（命中时跳过帧内 bakeNodeTracks，对象池跨位置复用无偏移） */
  prebakedTracks?: UnityPrebakedTracks | null;
}

export interface UnityVfxController {
  readonly loopStart: number;
  readonly loopEnd: number;
  readonly fullDur: number;
  readonly psCount: number;
  readonly legacyCount: number;
  readonly trailCount: number;
  readonly fxGroup: Group;
  bakeNodeTracks(mixer: AnimationMixer | null, clips: readonly AnimationClip[]): void;
  update(t: number, camera?: Camera | null, modernEnhanced?: boolean): void;
  /** 归还对象池时清空粒子/拖尾缓冲并重置材质曲线状态 */
  reset(): void;
  dispose(): void;
}

const CAM_RIG_RE = /^mcamera|camera_16_9/i;
const PROXY_MESH_RE = /bip\d|spine|collider|dummy|hit_box/i;
const SOLID_SHADER_RE = /diffuse|cutout|alphatest|vertexlit|bumped|specular|standard|unlit/;
const BLEND_NOT_ADD_RE = /alpha\s*blend|stencil|softedge|cutout|alphatest/;

function normKey(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9/]/g, '');
}

function stripBlenderDup(s: string): string {
  return (s || '').replace(/\.\d{3}$/, '');
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function evalUnityCurve(keys: readonly UnityCurveKey[] | undefined, t: number): number {
  if (!keys || keys.length === 0) return 0;
  if (t <= keys[0]![0]) return keys[0]![1];
  const last = keys[keys.length - 1]!;
  if (t >= last[0]) return last[1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i]!;
    const [t1, v1] = keys[i + 1]!;
    if (t >= t0 && t <= t1) {
      const span = t1 - t0;
      if (span <= 1e-6) return v1;
      return v0 + (v1 - v0) * ((t - t0) / span);
    }
  }
  return last[1];
}

function evalUnityMinMax(mm: UnityMinMaxCurve | undefined, t: number, r01: number): number {
  if (!mm) return 0;
  const s = mm.s ?? 0;
  const k = mm.k ?? 1;
  if (s === 0) return k;
  if (s === 1) return k * evalUnityCurve(mm.max, t);
  if (s === 2) {
    const vmax = mm.max?.[0]?.[1] ?? 1;
    const vmin = mm.min?.[0]?.[1] ?? 0;
    return k * (vmin + (vmax - vmin) * r01);
  }
  const vmax = evalUnityCurve(mm.max, t);
  const vmin = evalUnityCurve(mm.min, t);
  return k * (vmin + (vmax - vmin) * r01);
}

function evalUnityGradient(grad: UnityGradient | undefined, t: number): [number, number, number, number] {
  if (!grad) return [1, 1, 1, 1];
  const cs = grad.c && grad.c.length > 0 ? grad.c : ([[0, 1, 1, 1]] as const);
  const as = grad.a && grad.a.length > 0 ? grad.a : ([[0, 1]] as const);
  const tt = Math.max(0, Math.min(1, t));
  let r = cs[0]![1];
  let g = cs[0]![2];
  let b = cs[0]![3];
  const lastC = cs[cs.length - 1]!;
  if (tt >= lastC[0]) {
    r = lastC[1];
    g = lastC[2];
    b = lastC[3];
  } else {
    for (let i = 0; i < cs.length - 1; i++) {
      const c0 = cs[i]!;
      const c1 = cs[i + 1]!;
      if (tt >= c0[0] && tt <= c1[0]) {
        const span = c1[0] - c0[0];
        const f = span > 1e-6 ? (tt - c0[0]) / span : 0;
        r = c0[1] + (c1[1] - c0[1]) * f;
        g = c0[2] + (c1[2] - c0[2]) * f;
        b = c0[3] + (c1[3] - c0[3]) * f;
        break;
      }
    }
  }
  let a = as[0]![1];
  const lastA = as[as.length - 1]!;
  if (tt >= lastA[0]) {
    a = lastA[1];
  } else {
    for (let i = 0; i < as.length - 1; i++) {
      const a0 = as[i]!;
      const a1 = as[i + 1]!;
      if (tt >= a0[0] && tt <= a1[0]) {
        const span = a1[0] - a0[0];
        const f = span > 1e-6 ? (tt - a0[0]) / span : 0;
        a = a0[1] + (a1[1] - a0[1]) * f;
        break;
      }
    }
  }
  return [r, g, b, a];
}

function evalUnityColorState(cs: UnityColorState | undefined, t: number, r01: number): [number, number, number, number] {
  if (!cs) return [1, 1, 1, 1];
  const s = cs.s ?? 0;
  if (s === 0) {
    const c = cs.maxColor ?? [1, 1, 1, 1];
    return [c[0], c[1], c[2], c[3]];
  }
  if (s === 1) return evalUnityGradient(cs.max, t);
  if (s === 2) {
    const c0 = cs.minColor ?? [1, 1, 1, 1];
    const c1 = cs.maxColor ?? [1, 1, 1, 1];
    return [
      c0[0] + (c1[0] - c0[0]) * r01,
      c0[1] + (c1[1] - c0[1]) * r01,
      c0[2] + (c1[2] - c0[2]) * r01,
      c0[3] + (c1[3] - c0[3]) * r01,
    ];
  }
  const g0 = evalUnityGradient(cs.min, t);
  const g1 = evalUnityGradient(cs.max, t);
  return [
    g0[0] + (g1[0] - g0[0]) * r01,
    g0[1] + (g1[1] - g0[1]) * r01,
    g0[2] + (g1[2] - g0[2]) * r01,
    g0[3] + (g1[3] - g0[3]) * r01,
  ];
}

function evalLegacyColor5(
  cols: readonly (readonly [number, number, number, number])[] | undefined,
  age01: number,
): [number, number, number, number] {
  if (!cols || cols.length === 0) return [1, 1, 1, 1];
  const n = cols.length;
  const x = Math.max(0, Math.min(1, age01)) * (n - 1);
  const i0 = Math.min(n - 1, Math.floor(x));
  const i1 = Math.min(n - 1, i0 + 1);
  const f = x - i0;
  const c0 = cols[i0]!;
  const c1 = cols[i1]!;
  return [
    c0[0] + (c1[0] - c0[0]) * f,
    c0[1] + (c1[1] - c0[1]) * f,
    c0[2] + (c1[2] - c0[2]) * f,
    c0[3] + (c1[3] - c0[3]) * f,
  ];
}

function evalUnityVec3Keys(keys: readonly UnityVec3Key[] | undefined, t: number): [number, number, number] | null {
  if (!keys || keys.length === 0) return null;
  if (t <= keys[0]![0]) return [keys[0]![1], keys[0]![2], keys[0]![3]];
  const last = keys[keys.length - 1]!;
  if (t >= last[0]) return [last[1], last[2], last[3]];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]!;
    const b = keys[i + 1]!;
    if (t >= a[0] && t <= b[0]) {
      const span = b[0] - a[0];
      const f = span > 1e-6 ? (t - a[0]) / span : 0;
      return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f];
    }
  }
  return [last[1], last[2], last[3]];
}

const _qa = new Quaternion();
const _qb = new Quaternion();

function evalUnityQuatKeys(keys: readonly UnityQuatKey[] | undefined, t: number, outQ: Quaternion): boolean {
  if (!keys || keys.length === 0) return false;
  if (t <= keys[0]![0]) {
    outQ.set(keys[0]![1], keys[0]![2], keys[0]![3], keys[0]![4]).normalize();
    return true;
  }
  const last = keys[keys.length - 1]!;
  if (t >= last[0]) {
    outQ.set(last[1], last[2], last[3], last[4]).normalize();
    return true;
  }
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]!;
    const b = keys[i + 1]!;
    if (t >= a[0] && t <= b[0]) {
      const span = b[0] - a[0];
      const f = span > 1e-6 ? (t - a[0]) / span : 0;
      _qa.set(a[1], a[2], a[3], a[4]).normalize();
      _qb.set(b[1], b[2], b[3], b[4]).normalize();
      if (_qa.dot(_qb) < 0) _qb.set(-_qb.x, -_qb.y, -_qb.z, -_qb.w);
      outQ.copy(_qa).slerp(_qb, f).normalize();
      return true;
    }
  }
  outQ.set(last[1], last[2], last[3], last[4]).normalize();
  return true;
}

function getGlbRelSegments(obj: Object3D, root: Object3D): string[] {
  const parts: string[] = [];
  let cur: Object3D | null = obj;
  while (cur && cur !== root) {
    if (cur.name) parts.unshift(cur.name);
    cur = cur.parent;
  }
  if (parts.length > 0) parts.shift();
  return parts;
}

function findGlbNodeByPath(root: Object3D, targetPath: string): Object3D | null {
  const rawSegs = (targetPath || '').split('/').filter(Boolean);
  if (rawSegs.length === 0) return null;
  const targetSegs = rawSegs.map((s) => normKey(s));
  const targetJoined = targetSegs.join('/');
  const leaf = targetSegs[targetSegs.length - 1]!;
  let best: Object3D | null = null;
  let bestScore = -1;
  root.traverse((obj) => {
    if (obj === root) return;
    const segs = getGlbRelSegments(obj, root);
    if (segs.length === 0) return;
    const baseSegs = segs.map((s) => normKey(stripBlenderDup(s)));
    const exactSegs = segs.map((s) => normKey(s));
    if (exactSegs[exactSegs.length - 1] !== leaf && baseSegs[baseSegs.length - 1] !== leaf) return;
    let score = 0;
    if (exactSegs.join('/') === targetJoined) score = 100;
    else if (baseSegs.join('/') === targetJoined) score = 90;
    else {
      let ti = targetSegs.length - 1;
      let si = baseSegs.length - 1;
      while (ti >= 0 && si >= 0 && (exactSegs[si] === targetSegs[ti] || baseSegs[si] === targetSegs[ti])) {
        score += 10;
        ti -= 1;
        si -= 1;
      }
      if (segs.length === targetSegs.length) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = obj;
    }
  });
  return best;
}

/**
 * 统计特效安全包围盒并过滤过场摄像机子树（如 MCamera_16_9 位于 -200,200,200）
 * 与非有限值 / 极端离群脏值（max(|center|) >= 1e4）。
 */
export function computeSafeUnityFxBounds(root: Object3D): { maxDim: number; center: Vector3; box: Box3 } {
  root.traverse((o) => {
    if ((o as Mesh).isMesh) o.frustumCulled = false;
  });
  root.updateMatrixWorld(true);

  const isUnderCamRig = (obj: Object3D): boolean => {
    let cur: Object3D | null = obj;
    while (cur && cur !== root) {
      if (CAM_RIG_RE.test(cur.name || '')) return true;
      cur = cur.parent;
    }
    return false;
  };

  const visibleSkinned: Mesh[] = [];
  const visibleMeshes: Mesh[] = [];
  const nonCamMeshes: Mesh[] = [];

  root.traverse((o) => {
    if (!(o as Mesh).isMesh) return;
    let cur: Object3D | null = o;
    while (cur && cur !== root) {
      if (!cur.visible) return;
      cur = cur.parent;
    }
    const mesh = o as Mesh;
    visibleMeshes.push(mesh);
    if (!isUnderCamRig(o)) nonCamMeshes.push(mesh);
    if ((o as Mesh & { isSkinnedMesh?: boolean }).isSkinnedMesh) visibleSkinned.push(mesh);
  });

  const baseRaw = nonCamMeshes.length > 0 ? nonCamMeshes : visibleMeshes;
  const tmpBox = new Box3();
  const tmpCenter = new Vector3();

  const isSaneMesh = (m: Mesh): boolean => {
    tmpBox.setFromObject(m);
    if (tmpBox.isEmpty()) return false;
    tmpBox.getCenter(tmpCenter);
    return (
      Number.isFinite(tmpCenter.x) &&
      Number.isFinite(tmpCenter.y) &&
      Number.isFinite(tmpCenter.z) &&
      Math.max(Math.abs(tmpCenter.x), Math.abs(tmpCenter.y), Math.abs(tmpCenter.z)) < 1e4
    );
  };

  const saneAll = baseRaw.filter(isSaneMesh);
  const saneSkinned = visibleSkinned.filter(isSaneMesh);
  let pickList = saneAll.length > 0 ? saneAll : baseRaw;
  if (saneSkinned.length > 0) {
    // 仅当蒙皮网格本身占场景主体 >= 15% 时才优先作为缩放基准，避免微小装饰鸟把整座场景拉爆飞出视野
    const bSkin = new Box3();
    const bAll = new Box3();
    const sSkin = new Vector3();
    const sAll = new Vector3();
    for (const m of saneSkinned) {
      tmpBox.setFromObject(m);
      if (!tmpBox.isEmpty()) bSkin.union(tmpBox);
    }
    for (const m of pickList) {
      tmpBox.setFromObject(m);
      if (!tmpBox.isEmpty()) bAll.union(tmpBox);
    }
    bSkin.getSize(sSkin);
    bAll.getSize(sAll);
    const skinDim = Math.max(sSkin.x, sSkin.y, sSkin.z);
    const allDim = Math.max(sAll.x, sAll.y, sAll.z);
    if (allDim <= 1e-5 || skinDim >= allDim * 0.15) {
      pickList = saneSkinned;
    }
  }
  const box = new Box3();
  for (const m of pickList) {
    tmpBox.setFromObject(m);
    if (!tmpBox.isEmpty()) box.union(tmpBox);
  }
  if (box.isEmpty()) box.setFromObject(root);

  const size = new Vector3();
  const center = new Vector3();
  if (!box.isEmpty()) {
    box.getSize(size);
    box.getCenter(center);
  }
  const maxDim = Math.max(size.x, size.y, size.z, 0.25);
  return { maxDim, center, box };
}

let cachedFallbackGlowTex: Texture | null = null;
const sharedParticleTexLoader = new TextureLoader();
const sharedParticleTexCache = new Map<string, Texture>();

function getSharedFallbackGlowTexture(): Texture {
  if (cachedFallbackGlowTex) return cachedFallbackGlowTex;
  if (typeof document === 'undefined') {
    const t = new Texture();
    cachedFallbackGlowTex = t;
    return t;
  }
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.65)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new CanvasTexture(c);
  tex.needsUpdate = true;
  cachedFallbackGlowTex = tex;
  return tex;
}

function getSharedParticleTexture(url: string): Texture {
  const existing = sharedParticleTexCache.get(url);
  if (existing) return existing;
  if (typeof window === 'undefined' || typeof Image === 'undefined') return getSharedFallbackGlowTexture();
  const tex = sharedParticleTexLoader.load(
    resolvePublicAssetUrl(url),
    (loaded) => {
      loaded.colorSpace = SRGBColorSpace;
      loaded.needsUpdate = true;
    },
    undefined,
    () => {
      // 贴图缺席时保持默认白发光兜底，不中断战斗
    },
  );
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.colorSpace = SRGBColorSpace;
  sharedParticleTexCache.set(url, tex);
  return tex;
}

interface InstancedParticleLayer {
  mesh: Mesh;
  geo: InstancedBufferGeometry;
  mat: ShaderMaterial;
  centerSize: Float32Array;
  rotVel: Float32Array;
  colors: Float32Array;
  uvRect: Float32Array;
  commit(count: number): void;
  dispose(): void;
}

const PARTICLE_VERT = /* glsl */ `
  attribute vec4 aCenterSize;
  attribute vec4 aRotVel;
  attribute vec4 aColor;
  attribute vec4 aUvRect;
  varying vec2 vUv;
  varying vec4 vColor;
  uniform float uStretched;
  uniform float uLengthScale;
  uniform float uVelScale;
  void main() {
    vColor = aColor;
    vUv = position.xy + vec2(0.5, 0.5);
    vUv = vec2(vUv.x * aUvRect.z + aUvRect.x, vUv.y * aUvRect.w + aUvRect.y);
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float sz = aCenterSize.w;
    vec3 offset;
    if (uStretched > 0.5) {
      float speed = length(aRotVel.yzw);
      vec2 sv = vec2(dot(aRotVel.yzw, right), dot(aRotVel.yzw, up));
      float sl = length(sv);
      vec2 dir2 = sl > 1e-4 ? sv / sl : vec2(0.0, 1.0);
      vec2 perp2 = vec2(-dir2.y, dir2.x);
      float lenFactor = max(1.0, uLengthScale + speed * uVelScale * 0.25);
      vec2 p2 = perp2 * (position.x * sz) + dir2 * (position.y * sz * lenFactor);
      offset = right * p2.x + up * p2.y;
    } else {
      float c = cos(aRotVel.x);
      float s = sin(aRotVel.x);
      vec2 rp = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
      offset = (right * rp.x + up * rp.y) * sz;
    }
    vec3 worldPos = aCenterSize.xyz + offset;
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uBoost;
  varying vec2 vUv;
  varying vec4 vColor;
  void main() {
    vec4 tex = texture2D(uMap, vUv);
    vec3 rgb = tex.rgb * vColor.rgb * uBoost;
    // 无 Bloom 直出下对高光做温和软滚降，防止纯白截断与颗粒感
    rgb = rgb / (vec3(1.0) + rgb * 0.22);
    float a = tex.a * vColor.a;
    if (a < 0.004) discard;
    gl_FragColor = vec4(rgb, a);
  }
`;

function buildInstancedParticleLayer(
  maxCount: number,
  texture: Texture,
  isAdditive: boolean,
  stretched: boolean,
  lengthScale: number,
  velScale: number,
  renderOrder: number,
): InstancedParticleLayer {
  const cap = Math.max(1, maxCount);
  const baseGeo = new PlaneGeometry(1, 1);
  const geo = new InstancedBufferGeometry();
  geo.index = baseGeo.index;
  geo.attributes.position = baseGeo.attributes.position!;
  geo.attributes.uv = baseGeo.attributes.uv!;
  baseGeo.dispose();

  const centerSize = new Float32Array(cap * 4);
  const rotVel = new Float32Array(cap * 4);
  const colors = new Float32Array(cap * 4);
  const uvRect = new Float32Array(cap * 4);
  const aCS = new InstancedBufferAttribute(centerSize, 4).setUsage(DynamicDrawUsage);
  const aRV = new InstancedBufferAttribute(rotVel, 4).setUsage(DynamicDrawUsage);
  const aCol = new InstancedBufferAttribute(colors, 4).setUsage(DynamicDrawUsage);
  const aUv = new InstancedBufferAttribute(uvRect, 4).setUsage(DynamicDrawUsage);
  geo.setAttribute('aCenterSize', aCS);
  geo.setAttribute('aRotVel', aRV);
  geo.setAttribute('aColor', aCol);
  geo.setAttribute('aUvRect', aUv);
  geo.instanceCount = 0;

  const mat = new ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uBoost: { value: 1.0 },
      uStretched: { value: stretched ? 1.0 : 0.0 },
      uLengthScale: { value: Math.max(0.5, lengthScale || 2.0) },
      uVelScale: { value: velScale || 0.0 },
    },
    vertexShader: PARTICLE_VERT,
    fragmentShader: PARTICLE_FRAG,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: isAdditive ? AdditiveBlending : NormalBlending,
    toneMapped: false,
  });

  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;

  return {
    mesh,
    geo,
    mat,
    centerSize,
    rotVel,
    colors,
    uvRect,
    commit(count: number): void {
      geo.instanceCount = count;
      aCS.needsUpdate = true;
      aRV.needsUpdate = true;
      aCol.needsUpdate = true;
      aUv.needsUpdate = true;
    },
    dispose(): void {
      geo.dispose();
      mat.dispose();
    },
  };
}

function sampleShapeSpawn(shape: UnityShapeMeta | undefined, rng: () => number): { off: Vector3; dir: Vector3 } {
  const dir = new Vector3(0, 1, 0);
  const off = new Vector3(0, 0, 0);
  if (!shape || !shape.enabled) return { off, dir };
  const st = shape.type ?? 0;
  const rad = shape.radius ?? 0;
  const u = rng();
  const v = rng();
  const w = rng();
  if (st === 0 || st === 1 || st === 2 || st === 3) {
    const theta = u * Math.PI * 2;
    const zMin = st === 2 || st === 3 ? 0 : -1;
    const z = zMin + (1 - zMin) * v;
    const rr = Math.sqrt(Math.max(0, 1 - z * z));
    dir.set(rr * Math.cos(theta), z, rr * Math.sin(theta));
    const rDist = st === 1 || st === 3 ? rad : rad * Math.cbrt(w);
    off.copy(dir).multiplyScalar(rDist);
  } else if (st === 4 || st === 7 || st === 8 || st === 9) {
    const ang = ((shape.angle ?? 25) * Math.PI) / 180;
    const theta = u * Math.PI * 2;
    const rBase = st === 7 || st === 9 ? rad : rad * Math.sqrt(v);
    off.set(rBase * Math.cos(theta), rBase * Math.sin(theta), 0);
    const sinA = Math.sin(ang) * (rad > 1e-4 ? rBase / rad : Math.sqrt(v));
    const cosA = Math.sqrt(Math.max(0, 1 - sinA * sinA));
    dir.set(Math.cos(theta) * sinA, Math.sin(theta) * sinA, cosA).normalize();
  } else if (st === 5) {
    const bx = shape.box ?? [1, 1, 1];
    off.set((u - 0.5) * bx[0], (v - 0.5) * bx[1], (w - 0.5) * bx[2]);
    dir.set(0, 0, 1);
  } else if (st === 10 || st === 11) {
    const theta = u * Math.PI * 2;
    const rDist = st === 11 ? rad : rad * Math.sqrt(v);
    off.set(rDist * Math.cos(theta), rDist * Math.sin(theta), 0);
    dir.set(Math.cos(theta), Math.sin(theta), 0);
  } else {
    off.set((u - 0.5) * rad, (v - 0.5) * rad, (w - 0.5) * rad);
    dir.set(0, 1, 0);
  }
  if (shape.randomDirection) {
    const t2 = rng() * Math.PI * 2;
    const z2 = rng() * 2 - 1;
    const rr2 = Math.sqrt(Math.max(0, 1 - z2 * z2));
    dir.set(rr2 * Math.cos(t2), z2, rr2 * Math.sin(t2));
  }
  return { off, dir };
}

interface MeshCurveBinding {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  tex: Texture | null;
  baseTint: [number, number, number, number];
  baseOffset: [number, number];
  curves: Record<string, readonly UnityCurveKey[]>;
}

interface PsParticleSeed {
  spawnTime: number;
  life: number;
  speed: number;
  size0: number;
  rot0: number;
  col0: [number, number, number, number];
  off: Vector3;
  dir: Vector3;
  uvRow: number;
  sizeRng: number;
  rotRng: number;
  colRng: number;
  velRng: number;
  frcRng: number;
}

interface LegacyParticleSeed {
  spawnTime: number;
  life: number;
  size0: number;
  rot0: number;
  angVel: number;
  off: Vector3;
  localVel: Vector3;
  worldVel: Vector3;
}

interface NodeCurveBinding {
  node: Object3D;
  pos: readonly UnityVec3Key[] | null;
  rot: readonly UnityQuatKey[] | null;
  scale: readonly UnityVec3Key[] | null;
  restScale: readonly [number, number, number] | null;
  coordMode: string;
  duration: number;
  wrap: number;
}

interface TrailRuntime {
  tr: UnityTrailMeta;
  node: Object3D;
  segs: number;
  positions: Float32Array;
  colors: Float32Array;
  geo: BufferGeometry;
  mat: MeshBasicMaterial;
  rInfo: UnityRendererMeta;
}

interface NodeTrack {
  pos: Vector3[];
  quat: Quaternion[];
}

const PREBAKE_SAMPLE_FPS = 30;

function computeUnityClipTiming(unityMeta: UnityFxMeta): {
  mainClip: UnityClipMeta;
  loopStart: number;
  loopEnd: number;
  fullDur: number;
} {
  const mainClip: UnityClipMeta =
    (unityMeta.clips ?? []).find((c) => c.name === unityMeta.mainClip) ??
    unityMeta.clips?.[0] ?? { name: 'default', duration: 2.0, floatCurves: [] };

  let firstActive = Infinity;
  let lastActive = 0;
  for (const fc of mainClip.floatCurves ?? []) {
    if (fc.attr.endsWith('.a')) {
      for (const [kt, kv] of fc.keys ?? []) {
        if (kv > 0.015) {
          if (kt < firstActive) firstActive = kt;
          if (kt > lastActive) lastActive = kt;
        }
      }
    }
  }
  const fullDurRaw = Math.max(0.5, mainClip.duration ?? 2.0);
  let ntDur = 0;
  for (const nt of unityMeta.nodeTransformClips ?? []) {
    ntDur = Math.max(ntDur, Number(nt.duration ?? 0));
  }
  const fullDur = Math.max(fullDurRaw, ntDur);

  let psFirst = Infinity;
  let psLast = 0;
  for (const ps of unityMeta.particleSystems ?? []) {
    if (ps.active === false || ps.enabled === false) continue;
    const d = Math.max(0, ps.delay ?? 0);
    const len = Math.max(0.05, ps.length ?? 1.0);
    const maxLife = Math.max(0.1, ps.init?.lifetime?.k ?? 0.5);
    if (d < psFirst) psFirst = d;
    let lastSpawn = d;
    if ((ps.emission?.rate?.k ?? 0) > 0) lastSpawn = d + len;
    for (const [bt] of ps.emission?.bursts ?? []) {
      lastSpawn = Math.max(lastSpawn, d + bt);
    }
    psLast = Math.max(psLast, lastSpawn + maxLife);
  }
  for (const lp of unityMeta.legacyParticles ?? []) {
    if (lp.active === false || lp.enabled === false) continue;
    psFirst = Math.min(psFirst, 0);
    psLast = Math.max(psLast, fullDur + Math.min(1.0, lp.maxEnergy ?? 0.8));
  }
  for (const tr of unityMeta.trails ?? []) {
    if (tr.enabled === false) continue;
    psFirst = Math.min(psFirst, 0);
    psLast = Math.max(psLast, fullDur + Math.min(0.6, tr.time ?? 0.4));
  }

  const loopStart = Number.isFinite(Math.min(firstActive, psFirst))
    ? Math.max(0, Math.min(firstActive, psFirst) - 0.08)
    : 0;
  const maxContentEnd = Math.max(
    lastActive > 0 ? lastActive + 0.25 : 0,
    psLast > 0 ? Math.min(psLast, fullDur + 2.2) : 0,
  );
  const loopEnd = maxContentEnd > loopStart + 0.1 ? Math.max(loopStart + 0.5, maxContentEnd) : fullDur;
  return { mainClip, loopStart, loopEnd, fullDur };
}

function buildNodeCurveBindings(root: Object3D, unityMeta: UnityFxMeta, fullDur: number): NodeCurveBinding[] {
  const nodeCurveBindings: NodeCurveBinding[] = [];
  if (!unityMeta.nodeTransformClips || unityMeta.nodeTransformClips.length === 0) return nodeCurveBindings;

  const origNodeByName = new Map<string, Object3D[]>();
  root.traverse((obj) => {
    if (obj === root) return;
    const rawName = obj.name || '';
    const baseName = stripBlenderDup(rawName);
    let list = origNodeByName.get(rawName);
    if (!list) {
      list = [];
      origNodeByName.set(rawName, list);
    }
    list.push(obj);
    if (baseName && baseName !== rawName) {
      let blist = origNodeByName.get(baseName);
      if (!blist) {
        blist = [];
        origNodeByName.set(baseName, blist);
      }
      blist.push(obj);
    }
  });

  const boundScaleNodes = new Set<Object3D>();
  for (const nt of unityMeta.nodeTransformClips) {
    const targetPath = nt.path ?? '';
    let targetObj = targetPath ? findGlbNodeByPath(root, targetPath) : null;
    if (!targetObj && nt.goName) {
      const cands = origNodeByName.get(nt.goName) ?? [];
      if (cands.length === 1) targetObj = cands[0]!;
      else if (cands.length > 1) {
        targetObj =
          cands.find((o) => normKey(getGlbRelSegments(o, root).join('/')) === normKey(targetPath)) ?? cands[0]!;
      }
    }
    if (!targetObj) continue;
    const useScale =
      Array.isArray(nt.scale) &&
      nt.scale.length > 0 &&
      (nt.isRoot === true || targetObj.scale.x === 0 || targetObj.scale.y === 0 || targetObj.scale.z === 0);
    const usePos = Array.isArray(nt.pos) && nt.pos.length > 0 && (nt.isRoot === true || nt.missingInGlb === true);
    const useRot = Array.isArray(nt.rot) && nt.rot.length > 0 && (nt.isRoot === true || nt.missingInGlb === true);
    const restScale = nt.restScale ?? null;
    const needRestScale =
      Boolean(restScale) &&
      targetObj.scale.x === 0 &&
      targetObj.scale.y === 0 &&
      targetObj.scale.z === 0 &&
      !useScale;
    if (!useScale && !usePos && !useRot && !needRestScale) continue;
    if (useScale && boundScaleNodes.has(targetObj)) continue;
    if (useScale) boundScaleNodes.add(targetObj);
    nodeCurveBindings.push({
      node: targetObj,
      pos: usePos ? (nt.pos ?? null) : null,
      rot: useRot ? (nt.rot ?? null) : null,
      scale: useScale ? (nt.scale ?? null) : null,
      restScale: needRestScale ? restScale : null,
      coordMode: nt.coordMode ?? 'blender_z',
      duration: Number(nt.duration ?? fullDur),
      wrap: Number(nt.wrap ?? 0),
    });
  }
  return nodeCurveBindings;
}

function applyNodeCurveBindingsAt(bindings: readonly NodeCurveBinding[], t: number, scratchQ: Quaternion): void {
  for (const nb of bindings) {
    const ct = nb.wrap === 2 && nb.duration > 1e-4 ? t % nb.duration : Math.min(t, nb.duration);
    if (nb.pos) {
      const pv = evalUnityVec3Keys(nb.pos, ct);
      if (pv) {
        if (nb.coordMode === 'blender_z') nb.node.position.set(-pv[0], pv[2], -pv[1]);
        else nb.node.position.set(-pv[0], pv[1], pv[2]);
      }
    }
    if (nb.rot && evalUnityQuatKeys(nb.rot, ct, scratchQ)) {
      if (nb.coordMode === 'blender_z') nb.node.quaternion.set(scratchQ.x, -scratchQ.z, scratchQ.y, scratchQ.w).normalize();
      else nb.node.quaternion.set(scratchQ.x, -scratchQ.y, -scratchQ.z, scratchQ.w).normalize();
    }
    if (nb.scale) {
      const sv = evalUnityVec3Keys(nb.scale, ct);
      if (sv) {
        if (nb.coordMode === 'blender_z') nb.node.scale.set(sv[0], sv[2], sv[1]);
        else nb.node.scale.set(sv[0], sv[1], sv[2]);
      }
    } else if (nb.restScale) {
      if (nb.coordMode === 'blender_z') nb.node.scale.set(nb.restScale[0], nb.restScale[2], nb.restScale[1]);
      else nb.node.scale.set(nb.restScale[0], nb.restScale[1], nb.restScale[2]);
    }
  }
}

/**
 * 在局部单位坐标系下按 30fps 预烘焙粒子/拖尾发射器轨迹（相对 GLB 根节点），供同资产所有池化实例共享。
 * 不污染 `sourceScene` 原始节点变换，且每个 `(glbUrl, metaUrl)` 仅需计算一次。
 */
export function prebakeUnityNodeTracks(
  sourceScene: Object3D,
  clips: readonly AnimationClip[],
  unityMeta: UnityFxMeta,
): UnityPrebakedTracks {
  const { loopStart, loopEnd, fullDur } = computeUnityClipTiming(unityMeta);
  const sampleFps = PREBAKE_SAMPLE_FPS;
  const tracksByPath = new Map<string, NodeTrack>();

  const candidatePaths: string[] = [];
  for (const ps of unityMeta.particleSystems ?? []) {
    if (ps.active !== false && ps.enabled !== false && ps.path) candidatePaths.push(ps.path);
  }
  for (const lp of unityMeta.legacyParticles ?? []) {
    if (lp.active !== false && lp.enabled !== false && lp.path) candidatePaths.push(lp.path);
  }
  for (const tr of unityMeta.trails ?? []) {
    if (tr.enabled !== false && tr.path) candidatePaths.push(tr.path);
  }
  if (candidatePaths.length === 0) {
    return { sampleFps, loopStart, loopEnd, fullDur, tracksByPath };
  }

  const bakeRoot = sourceScene.clone(true);
  bakeRoot.position.set(0, 0, 0);
  bakeRoot.quaternion.identity();
  bakeRoot.scale.set(1, 1, 1);

  const trackNodeEntries: Array<{ key: string; node: Object3D; rec: NodeTrack }> = [];
  const seenKeys = new Set<string>();
  for (const p of candidatePaths) {
    const node = findGlbNodeByPath(bakeRoot, p);
    if (!node) continue;
    const relKey = getGlbRelSegments(node, bakeRoot).join('/');
    if (seenKeys.has(relKey)) continue;
    seenKeys.add(relKey);
    const rec: NodeTrack = { pos: [], quat: [] };
    tracksByPath.set(relKey, rec);
    trackNodeEntries.push({ key: relKey, node, rec });
  }
  if (trackNodeEntries.length === 0) {
    return { sampleFps, loopStart, loopEnd, fullDur, tracksByPath };
  }

  const nodeBindings = buildNodeCurveBindings(bakeRoot, unityMeta, fullDur);
  const mixer = clips.length > 0 ? new AnimationMixer(bakeRoot) : null;
  if (mixer) {
    for (const c of clips) {
      if (c.duration <= 0.02) continue;
      mixer.clipAction(c).reset().play();
    }
  }

  const sampleCount = Math.max(2, Math.ceil(loopEnd * sampleFps) + 1);
  const scratchQ = new Quaternion();
  const wp = new Vector3();
  const wq = new Quaternion();
  const ws = new Vector3();
  for (let i = 0; i < sampleCount; i++) {
    const st = i / sampleFps;
    if (mixer) mixer.setTime(Math.min(st, fullDur));
    applyNodeCurveBindingsAt(nodeBindings, st, scratchQ);
    bakeRoot.updateMatrixWorld(true);
    for (const entry of trackNodeEntries) {
      entry.node.matrixWorld.decompose(wp, wq, ws);
      entry.rec.pos.push(wp.clone());
      entry.rec.quat.push(wq.clone());
    }
  }
  mixer?.stopAllAction();
  return { sampleFps, loopStart, loopEnd, fullDur, tracksByPath };
}

export function createUnityVfxController(
  root: Object3D,
  unityMeta: UnityFxMeta,
  options: UnityVfxControllerOptions = {},
): UnityVfxController {
  const particleBaseUrl = (options.particleTexBaseUrl ?? '/assets/vfx/upgraded_particles/').replace(/\/?$/, '/');
  const keepSolid = Boolean(options.keepSolid);
  const defaultModern = options.modernEnhanced ?? true;
  const renderOrderBase = options.renderOrderBase ?? 19;

  const { mainClip, loopStart, loopEnd, fullDur } = computeUnityClipTiming(unityMeta);
  const matMetaMap = unityMeta.materials ?? {};

  const ownedMaterials: Material[] = [];
  const ownedClonedTextures: Texture[] = [];
  const bindings: MeshCurveBinding[] = [];
  const slotCounterByPath = new Map<string, number>();

  const getRelPath = (obj: Object3D): string => getGlbRelSegments(obj, root).join('/');

  root.traverse((obj) => {
    if (!(obj as Mesh).isMesh) return;
    const mesh = obj as Mesh;
    let relPath = getRelPath(mesh);
    if (mesh.parent && mesh.parent !== root && mesh.parent.name && mesh.name.startsWith(`${mesh.parent.name}_`)) {
      relPath = getRelPath(mesh.parent);
    }
    const slotIdx = slotCounterByPath.get(relPath) ?? 0;
    slotCounterByPath.set(relPath, slotIdx + 1);

    const origMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const matName = origMat?.name ?? '';
    const uMat = matMetaMap[matName] ?? null;
    const origMap = (origMat as MeshBasicMaterial | undefined)?.map ?? null;
    const uShader = (uMat?.shader ?? '').toLowerCase();

    // 隐藏无贴图的占位/骨骼代理/丢贴图镂空材质网格（如 Blender 合成的 DefaultMaterial、*-Default、丢 _MainTex 的 AlphaTest-Diffuse）
    if (
      !origMap &&
      (!matName ||
        /^defaultmaterial(\.\d+)?$/i.test(matName) ||
        /-default(\.\d+)?$/i.test(matName) ||
        PROXY_MESH_RE.test(mesh.name || '') ||
        /alphatest|cutout/.test(uShader))
    ) {
      mesh.visible = false;
      return;
    }

    const isSolidKeep =
      keepSolid && !uShader.includes('particle') && !uShader.includes('add') && SOLID_SHADER_RE.test(uShader);
    if (isSolidKeep) return;

    // 先收集材质曲线，再判断是否需要独立 Texture 句柄（无 UV 偏移曲线且默认 repeat/offset 时直接共享 origMap，零克隆零上传）
    const myCurves: Record<string, readonly UnityCurveKey[]> = {};
    const pathCandidates = [relPath];
    let pCur: Object3D | null = mesh.parent;
    while (pCur && pCur !== root) {
      const pp = getRelPath(pCur);
      if (pp && !pathCandidates.includes(pp)) pathCandidates.push(pp);
      pCur = pCur.parent;
    }
    for (const cand of pathCandidates) {
      const normCand = normKey(stripBlenderDup(cand));
      const leafCand = normKey(stripBlenderDup(cand.split('/').pop() ?? ''));
      let matchedAny = false;
      for (const fc of mainClip.floatCurves ?? []) {
        const fSlot = fc.matSlot ?? 0;
        if (cand === relPath && fSlot !== slotIdx) continue;
        if (cand !== relPath && fSlot !== 0) continue;
        const fNorm = normKey(fc.path);
        const fLeaf = normKey((fc.path || '').split('/').pop() ?? '');
        if (
          fc.path === cand ||
          fNorm === normCand ||
          (cand === relPath && leafCand && fLeaf === leafCand && cand.includes('/'))
        ) {
          if (!myCurves[fc.attr] && fc.keys) {
            myCurves[fc.attr] = fc.keys;
            matchedAny = true;
          }
        }
      }
      if (matchedAny) break;
    }

    const scaleX = uMat?.texScale?.[0] ?? 1;
    const scaleY = uMat?.texScale?.[1] ?? 1;
    const offX = uMat?.texOffset?.[0] ?? 0;
    const offY = uMat?.texOffset?.[1] ?? 0;
    const hasUvCurve = Boolean(myCurves['_MainTex.offset.x'] || myCurves['_MainTex.offset.y']);
    const needCustomUv = hasUvCurve || scaleX !== 1 || scaleY !== 1 || offX !== 0 || offY !== 0;

    let tex: Texture | null = null;
    if (origMap) {
      if (needCustomUv) {
        // 仅克隆轻量句柄共享底层 GPU Texture Source；Three.js Texture.copy() 内部会调用 needsUpdate=true
        // 从而自增共享 source.version 触发 gl.texImage2D 重传，这里恢复原 source.version 以阻断冗余上传。
        const prevSourceVersion = origMap.source.version;
        tex = origMap.clone();
        tex.source.version = prevSourceVersion;
        tex.wrapS = RepeatWrapping;
        tex.wrapT = RepeatWrapping;
        tex.repeat.set(scaleX, scaleY);
        tex.offset.set(offX, offY);
        ownedClonedTextures.push(tex);
      } else {
        if (origMap.wrapS !== RepeatWrapping) origMap.wrapS = RepeatWrapping;
        if (origMap.wrapT !== RepeatWrapping) origMap.wrapT = RepeatWrapping;
        tex = origMap;
      }
    }

    const isBlendNotAdd = BLEND_NOT_ADD_RE.test(uShader) && !uShader.includes('add');
    const isAdd = uMat ? !isBlendNotAdd && uMat.isAdditive !== false : true;
    const bt = uMat?.tintColor ?? [1, 1, 1, 0.85];
    const baseTint: [number, number, number, number] = [bt[0], bt[1], bt[2], bt[3]];

    const basicMat = new MeshBasicMaterial({
      map: tex,
      color: new Color(baseTint[0], baseTint[1], baseTint[2]),
      transparent: true,
      opacity: baseTint[3],
      blending: isAdd ? AdditiveBlending : NormalBlending,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    mesh.material = basicMat;
    mesh.renderOrder = renderOrderBase;
    mesh.frustumCulled = false;
    ownedMaterials.push(basicMat);

    bindings.push({
      mesh,
      mat: basicMat,
      tex: needCustomUv ? tex : null,
      baseTint,
      baseOffset: [offX, offY],
      curves: myCurves,
    });
  });

  const fxGroup = new Group();
  fxGroup.name = 'UnityVfxParticlesAndTrails';

  const fileMap = unityMeta.particleTexFileMap ?? {};
  const resolveParticleTex = (texFile: string | undefined): Texture => {
    if (!texFile) return getSharedFallbackGlowTexture();
    const mapped = fileMap[texFile] ?? texFile;
    if (!mapped) return getSharedFallbackGlowTexture();
    return getSharedParticleTexture(`${particleBaseUrl}${encodeURIComponent(mapped)}`);
  };

  const computeUnitScale = (): number => {
    if (options.unitScale !== undefined) {
      return Math.max(0.01, Math.min(0.65, options.unitScale));
    }
    const glbTop = root.children[0];
    const derived =
      glbTop && glbTop.scale.y > 1e-4 && glbTop.scale.y < 10
        ? root.scale.y * glbTop.scale.y
        : glbTop
          ? root.scale.y * 0.01
          : 0.28;
    return Math.max(0.01, Math.min(0.65, derived));
  };

  const psRuntimes: Array<{
    ps: UnityParticleSystemMeta;
    node: Object3D | null;
    particles: PsParticleSeed[];
    layer: InstancedParticleLayer;
    rInfo: UnityRendererMeta;
  }> = [];
  const legacyRuntimes: Array<{
    lp: UnityLegacyParticleMeta;
    node: Object3D | null;
    particles: LegacyParticleSeed[];
    layer: InstancedParticleLayer;
    rInfo: UnityRendererMeta;
  }> = [];
  const trailRuntimes: TrailRuntime[] = [];
  const trackNodes = new Set<Object3D>();
  const sampleFps = options.prebakedTracks?.sampleFps ?? PREBAKE_SAMPLE_FPS;
  const sampleCount = Math.max(2, Math.ceil(loopEnd * sampleFps) + 1);
  const nodeTracks = new Map<Object3D, { readonly pos: readonly Vector3[]; readonly quat: readonly Quaternion[] }>();
  let tracksBaked = false;

  // Shuriken ParticleSystem
  for (let idx = 0; idx < (unityMeta.particleSystems ?? []).length; idx++) {
    const ps = unityMeta.particleSystems![idx]!;
    if (ps.active === false || ps.enabled === false) continue;
    const node = findGlbNodeByPath(root, ps.path);
    if (node) trackNodes.add(node);
    const rng = mulberry32(hashSeed(`ps:${ps.path}:${idx}`));
    const maxParticles = Math.min(260, Math.max(16, ps.init?.maxNum ?? 120));
    const spawns: number[] = [];
    const delay = Math.max(0, ps.delay ?? 0);
    const len = Math.max(0.05, ps.length ?? 1.0);
    const rate = Math.max(0, ps.emission?.rate?.k ?? 0);
    const emitEnd = ps.looping ? loopEnd : Math.min(loopEnd, delay + len);
    if (rate > 0 && ps.emission?.enabled !== false) {
      const dt = 1 / Math.min(rate, 140);
      for (let st = delay; st <= emitEnd && spawns.length < maxParticles; st += dt) {
        spawns.push(st);
      }
    }
    if (ps.emission?.enabled !== false) {
      const bursts = ps.emission?.bursts ?? [];
      const loopReps = ps.looping ? Math.max(1, Math.ceil((loopEnd - delay) / len)) : 1;
      for (let rep = 0; rep < loopReps; rep++) {
        for (const [bt, cnt] of bursts) {
          const st = delay + rep * len + bt;
          if (st > loopEnd + 0.01) continue;
          const c = Math.min(80, Math.max(0, cnt || 0));
          for (let j = 0; j < c && spawns.length < maxParticles; j++) spawns.push(st);
        }
      }
    }
    if (spawns.length === 0) continue;

    const particles: PsParticleSeed[] = spawns.map((spawnTime) => {
      const life = Math.max(0.05, evalUnityMinMax(ps.init?.lifetime, 0, rng()));
      const speed = evalUnityMinMax(ps.init?.speed, 0, rng());
      const size0 = Math.max(0.01, evalUnityMinMax(ps.init?.size, 0, rng()));
      const rot0 = evalUnityMinMax(ps.init?.rotation, 0, rng());
      const col0 = evalUnityColorState(ps.init?.color, 0, rng());
      const { off, dir } = sampleShapeSpawn(ps.shape, rng);
      const uvRow = ps.uv?.randomRow ? Math.floor(rng() * (ps.uv.tilesY ?? 1)) : 0;
      return {
        spawnTime,
        life,
        speed,
        size0,
        rot0,
        col0,
        off,
        dir,
        uvRow,
        sizeRng: rng(),
        rotRng: rng(),
        colRng: rng(),
        velRng: rng(),
        frcRng: rng(),
      };
    });

    const rInfo = ps.renderer ?? {};
    const layer = buildInstancedParticleLayer(
      particles.length,
      resolveParticleTex(rInfo.texFile),
      rInfo.isAdditive !== false,
      rInfo.mode === 1,
      rInfo.lengthScale ?? 2.0,
      rInfo.velocityScale ?? 0.0,
      renderOrderBase + 1,
    );
    fxGroup.add(layer.mesh);
    psRuntimes.push({ ps, node, particles, layer, rInfo });
  }

  // Legacy EllipsoidParticleEmitter
  for (let idx = 0; idx < (unityMeta.legacyParticles ?? []).length; idx++) {
    const lp = unityMeta.legacyParticles![idx]!;
    if (lp.active === false || lp.enabled === false) continue;
    const node = findGlbNodeByPath(root, lp.path);
    if (node) trackNodes.add(node);
    const emitCurve = (mainClip.floatCurves ?? []).find(
      (fc) => fc.attr.includes('m_Emit') && normKey(fc.path) === normKey(lp.path),
    );
    const rng = mulberry32(hashSeed(`leg:${lp.path}:${idx}`));
    const maxParticles = 180;
    const avgEmis = Math.max(0, ((lp.minEmission ?? 0) + (lp.maxEmission ?? 0)) * 0.5);
    const spawns: number[] = [];
    if (lp.oneShot) {
      const cnt = Math.min(maxParticles, Math.max(1, Math.round(avgEmis)));
      for (let i = 0; i < cnt; i++) spawns.push(0);
    } else {
      const rate = Math.min(90, Math.max(1, avgEmis));
      const dt = 1 / rate;
      for (let st = 0; st <= fullDur && spawns.length < maxParticles; st += dt) {
        if (!emitCurve || evalUnityCurve(emitCurve.keys, st) > 0.5) spawns.push(st);
      }
    }
    if (spawns.length === 0) continue;

    const ell = lp.ellipsoid ?? [0, 0, 0];
    const minR = lp.minEmitterRange ?? 0;
    const lv = lp.localVelocity ?? [0, 0, 0];
    const wv = lp.worldVelocity ?? [0, 0, 0];
    const rv = lp.rndVelocity ?? [0, 0, 0];

    const particles: LegacyParticleSeed[] = spawns.map((spawnTime) => {
      const life = Math.max(0.08, (lp.minEnergy ?? 0.5) + ((lp.maxEnergy ?? 1.0) - (lp.minEnergy ?? 0.5)) * rng());
      const size0 = Math.max(0.02, (lp.minSize ?? 0.5) + ((lp.maxSize ?? 1.0) - (lp.minSize ?? 0.5)) * rng());
      const rot0 = lp.rndRotation ? rng() * Math.PI * 2 : 0;
      const angVel = (((lp.angularVelocity ?? 0) + (lp.rndAngularVelocity ?? 0) * (rng() * 2 - 1)) * Math.PI) / 180;
      const th = rng() * Math.PI * 2;
      const z = rng() * 2 - 1;
      const rr = Math.sqrt(Math.max(0, 1 - z * z));
      const radF = minR + (1 - minR) * Math.cbrt(rng());
      const off = new Vector3(ell[0] * rr * Math.cos(th) * radF, ell[1] * z * radF, ell[2] * rr * Math.sin(th) * radF);
      const localVel = new Vector3(
        lv[0] + (rng() * 2 - 1) * rv[0],
        lv[1] + (rng() * 2 - 1) * rv[1],
        lv[2] + (rng() * 2 - 1) * rv[2],
      );
      const worldVel = new Vector3(wv[0], wv[1], wv[2]);
      return { spawnTime, life, size0, rot0, angVel, off, localVel, worldVel };
    });

    const rInfo = lp.renderer ?? {};
    const stretched = (rInfo.stretchMode ?? 0) === 1 || (rInfo.stretchMode ?? 0) === 3;
    const layer = buildInstancedParticleLayer(
      particles.length,
      resolveParticleTex(rInfo.texFile),
      rInfo.isAdditive !== false,
      stretched,
      rInfo.lengthScale ?? 2.0,
      rInfo.velocityScale ?? 0.0,
      renderOrderBase + 1,
    );
    fxGroup.add(layer.mesh);
    legacyRuntimes.push({ lp, node, particles, layer, rInfo });
  }

  // TrailRenderer（60fps 采样、48 段丝带）
  for (const tr of unityMeta.trails ?? []) {
    if (tr.enabled === false) continue;
    const node = findGlbNodeByPath(root, tr.path);
    if (!node) continue;
    trackNodes.add(node);
    const segs = 48;
    const positions = new Float32Array((segs + 1) * 2 * 3);
    const colors = new Float32Array((segs + 1) * 2 * 4);
    const uvs = new Float32Array((segs + 1) * 2 * 2);
    const indices: number[] = [];
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
      const u = i / segs;
      uvs[a * 2] = u;
      uvs[a * 2 + 1] = 0;
      uvs[b * 2] = u;
      uvs[b * 2 + 1] = 1;
    }
    uvs[segs * 4] = 1;
    uvs[segs * 4 + 1] = 0;
    uvs[segs * 4 + 2] = 1;
    uvs[segs * 4 + 3] = 1;

    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(positions, 3));
    geo.setAttribute('color', new BufferAttribute(colors, 4));
    geo.setAttribute('uv', new BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const rInfo = tr.renderer ?? {};
    const mat = new MeshBasicMaterial({
      map: resolveParticleTex(rInfo.texFile),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: rInfo.isAdditive !== false ? AdditiveBlending : NormalBlending,
      toneMapped: false,
    });
    const mesh = new Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = renderOrderBase;
    fxGroup.add(mesh);
    trailRuntimes.push({ tr, node, segs, positions, colors, geo, mat, rInfo });
  }

  // nodeTransformClips 补轨
  const nodeCurveBindings = buildNodeCurveBindings(root, unityMeta, fullDur);

  // 若已注入局部预烘焙轨迹，直接绑定（对象池与多实例零烘焙开销）
  if (options.prebakedTracks) {
    for (const node of trackNodes) {
      const rec = options.prebakedTracks.tracksByPath.get(getRelPath(node));
      if (rec) nodeTracks.set(node, rec);
    }
    tracksBaked = true;
  }

  const _ntQ = new Quaternion();
  const applyNodeTransformCurves = (t: number): void => {
    applyNodeCurveBindingsAt(nodeCurveBindings, t, _ntQ);
  };

  const _tmpP = new Vector3();
  const _tmpQ = new Quaternion();
  const _tmpP0 = new Vector3();
  const _tmpP1 = new Vector3();
  const _tmpDir = new Vector3();
  const _tmpToCam = new Vector3();
  const _tmpSide = new Vector3();
  const _tmpOff = new Vector3();
  const _tmpVel = new Vector3();
  const _tmpScale = new Vector3();
  const _rootWorldPos = new Vector3();
  const _rootWorldQuat = new Quaternion();
  const _rootWorldScale = new Vector3();
  const _invRootWorld = new Matrix4();
  const _relMat = new Matrix4();
  const _invFxWorld = new Matrix4();
  const _localCamPos = new Vector3();

  const bakeNodeTracks = (mixer: AnimationMixer | null, clips: readonly AnimationClip[]): void => {
    if (tracksBaked || trackNodes.size === 0) return;
    tracksBaked = true;
    if (mixer && clips.length > 0) {
      mixer.stopAllAction();
      for (const c of clips) {
        if (c.duration <= 0.02) continue;
        mixer.clipAction(c).reset().play();
      }
    }
    const wp = new Vector3();
    const wq = new Quaternion();
    const ws = new Vector3();
    for (const node of trackNodes) {
      nodeTracks.set(node, { pos: [], quat: [] });
    }
    // 烘焙成相对 root 自身的局部轨迹，保证池化重定位/旋转/缩放时仍保持空间一致
    root.updateMatrixWorld(true);
    _invRootWorld.copy(root.matrixWorld).invert();
    for (let i = 0; i < sampleCount; i++) {
      const st = i / sampleFps;
      if (mixer) mixer.setTime(Math.min(st, fullDur));
      applyNodeTransformCurves(st);
      root.updateMatrixWorld(true);
      for (const node of trackNodes) {
        _relMat.multiplyMatrices(_invRootWorld, node.matrixWorld);
        _relMat.decompose(wp, wq, ws);
        const rec = nodeTracks.get(node) as NodeTrack;
        rec.pos.push(wp.clone());
        rec.quat.push(wq.clone());
      }
    }
    if (mixer) {
      mixer.setTime(loopStart);
      root.updateMatrixWorld(true);
    }
  };

  const sampleNodeTransformLocal = (node: Object3D | null, t: number, outPos: Vector3, outQuat: Quaternion): boolean => {
    if (!node) {
      outPos.set(0, 1.0, 0);
      outQuat.identity();
      return false;
    }
    const rec = nodeTracks.get(node);
    if (!rec || rec.pos.length === 0) {
      node.matrixWorld.decompose(outPos, outQuat, _tmpScale);
      return false;
    }
    const fx = Math.max(0, Math.min(rec.pos.length - 1, t * sampleFps));
    const i0 = Math.floor(fx);
    const i1 = Math.min(rec.pos.length - 1, i0 + 1);
    const f = fx - i0;
    outPos.copy(rec.pos[i0]!).lerp(rec.pos[i1]!, f);
    outQuat.copy(rec.quat[i0]!).slerp(rec.quat[i1]!, f);
    return true;
  };

  const sampleNodeTransformWorld = (node: Object3D | null, t: number, outPos: Vector3, outQuat: Quaternion): void => {
    const isLocal = sampleNodeTransformLocal(node, t, outPos, outQuat);
    if (isLocal) {
      outPos.applyMatrix4(root.matrixWorld);
      outQuat.premultiply(_rootWorldQuat);
    }
  };

  const sampleNodeTransformTrail = (
    node: Object3D | null,
    t: number,
    useFxLocal: boolean,
    outPos: Vector3,
    outQuat: Quaternion,
  ): void => {
    const isLocal = sampleNodeTransformLocal(node, t, outPos, outQuat);
    if (!isLocal) return;
    if (useFxLocal) {
      outPos.applyMatrix4(root.matrix);
      outQuat.premultiply(root.quaternion);
    } else {
      outPos.applyMatrix4(root.matrixWorld);
      outQuat.premultiply(_rootWorldQuat);
    }
  };

  const update = (t: number, camera: Camera | null = null, modernEnhanced = defaultModern): void => {
    applyNodeTransformCurves(t);
    // 只刷新当前特效实例自身子树：root.parent 是所有特效共享的 player.group，
    // 对它 updateMatrixWorld(true) 会遍历全部池化/活跃兄弟实例，形成 O(N²) 矩阵计算。
    root.updateMatrixWorld(true);
    root.matrixWorld.decompose(_rootWorldPos, _rootWorldQuat, _rootWorldScale);
    const unitScale = computeUnitScale();

    for (const b of bindings) {
      let [r, g, bl, a] = b.baseTint;
      if (b.curves['_TintColor.r']) r = evalUnityCurve(b.curves['_TintColor.r'], t);
      if (b.curves['_TintColor.g']) g = evalUnityCurve(b.curves['_TintColor.g'], t);
      if (b.curves['_TintColor.b']) bl = evalUnityCurve(b.curves['_TintColor.b'], t);
      if (b.curves['_TintColor.a']) a = evalUnityCurve(b.curves['_TintColor.a'], t);
      if (b.curves['_Color.a']) a = evalUnityCurve(b.curves['_Color.a'], t);

      a = Math.max(0, Math.min(1, a));
      if (a <= 0.008) {
        b.mesh.visible = false;
        continue;
      }
      b.mesh.visible = true;

      if (b.tex) {
        const ox = b.curves['_MainTex.offset.x'] ? evalUnityCurve(b.curves['_MainTex.offset.x'], t) : b.baseOffset[0];
        const oy = b.curves['_MainTex.offset.y'] ? evalUnityCurve(b.curves['_MainTex.offset.y'], t) : b.baseOffset[1];
        b.tex.offset.set(ox, oy);
      }

      if (modernEnhanced) {
        const boost = 1.25;
        const rr = Math.min(1.0, Math.pow(Math.max(0, r), 0.92) * boost);
        const gg = Math.min(1.0, Math.pow(Math.max(0, g), 0.92) * boost);
        const bb = Math.min(1.0, Math.pow(Math.max(0, bl), 0.92) * boost);
        b.mat.color.setRGB(
          Math.min(1.0, rr + 0.06 * a),
          Math.min(1.0, gg + 0.08 * a),
          Math.min(1.0, bb + 0.08 * a),
        );
        b.mat.opacity = Math.min(0.95, a * 1.05);
      } else {
        const boost = 1.45;
        b.mat.color.setRGB(
          Math.min(1.0, Math.max(0, r) * boost),
          Math.min(1.0, Math.max(0, g) * boost),
          Math.min(1.0, Math.max(0, bl) * boost),
        );
        b.mat.opacity = Math.min(1.0, a);
      }
    }

    const boostMul = modernEnhanced ? 0.95 : 0.82;

    // 1. Shuriken ParticleSystem 更新
    for (const rt of psRuntimes) {
      const { ps, node, particles, layer, rInfo } = rt;
      const tint = rInfo.tintColor ?? [0.5, 0.5, 0.5, 0.5];
      const tintScale = rInfo.isAdditive !== false ? 2.0 : 1.0;
      const tr0 = Math.min(1.8, tint[0] * tintScale);
      const tg0 = Math.min(1.8, tint[1] * tintScale);
      const tb0 = Math.min(1.8, tint[2] * tintScale);
      const ta0 = Math.min(1.0, tint[3] * tintScale);
      const maxWorldSz = Math.max(1.8, (rInfo.maxSize ?? 0.5) * 4.4);
      const tilesX = Math.max(1, ps.uv?.tilesX ?? 1);
      const tilesY = Math.max(1, ps.uv?.tilesY ?? 1);
      const totalFrames = tilesX * tilesY;
      layer.mat.uniforms.uBoost!.value = rInfo.isAdditive !== false ? boostMul : 1.0;

      let count = 0;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i]!;
        const age = t - p.spawnTime;
        if (age < 0 || age > p.life) continue;
        const n = age / p.life;

        if (ps.moveWithTransform !== false) sampleNodeTransformWorld(node, t, _tmpP, _tmpQ);
        else sampleNodeTransformWorld(node, p.spawnTime, _tmpP, _tmpQ);

        _tmpOff.copy(p.off).applyQuaternion(_tmpQ).multiplyScalar(unitScale);
        _tmpVel.copy(p.dir).multiplyScalar(p.speed).applyQuaternion(_tmpQ);
        if (ps.velocity?.enabled) {
          const vx = evalUnityMinMax(ps.velocity.x, n, p.velRng);
          const vy = evalUnityMinMax(ps.velocity.y, n, p.velRng);
          const vz = evalUnityMinMax(ps.velocity.z, n, p.velRng);
          if (ps.velocity.inWorldSpace) {
            _tmpVel.x += vx;
            _tmpVel.y += vy;
            _tmpVel.z += vz;
          } else {
            _tmpDir.set(vx, vy, vz).applyQuaternion(_tmpQ);
            _tmpVel.add(_tmpDir);
          }
        }
        const dispX = _tmpVel.x * age * unitScale;
        const dispY = (_tmpVel.y * age - 0.5 * 9.81 * (ps.init?.gravity ?? 0) * age * age) * unitScale;
        const dispZ = _tmpVel.z * age * unitScale;
        let px = _tmpP.x + _tmpOff.x + dispX;
        let py = _tmpP.y + _tmpOff.y + dispY;
        let pz = _tmpP.z + _tmpOff.z + dispZ;
        if (ps.force?.enabled) {
          const fx = evalUnityMinMax(ps.force.x, n, p.frcRng);
          const fy = evalUnityMinMax(ps.force.y, n, p.frcRng);
          const fz = evalUnityMinMax(ps.force.z, n, p.frcRng);
          px += 0.5 * fx * age * age * unitScale;
          py += 0.5 * fy * age * age * unitScale;
          pz += 0.5 * fz * age * age * unitScale;
        }

        const sMul = ps.sizeOverLife?.enabled ? evalUnityMinMax(ps.sizeOverLife.curve, n, p.sizeRng) : 1.0;
        const sz = Math.min(maxWorldSz, Math.max(0.01, p.size0 * sMul * unitScale));
        const rot = p.rot0 + (ps.rotOverLife?.enabled ? evalUnityMinMax(ps.rotOverLife.curve, n, p.rotRng) * age : 0);

        const colL = ps.colorOverLife?.enabled ? evalUnityColorState(ps.colorOverLife.gradient, n, p.colRng) : ([1, 1, 1, 1] as const);
        const ca = p.col0[3] * colL[3] * ta0;
        if (ca <= 0.004) continue;

        let u0 = 0;
        let v0 = 0;
        let su = 1;
        let sv = 1;
        if (ps.uv?.enabled && totalFrames > 1) {
          const frameF = evalUnityMinMax(ps.uv.frame, n, 0) * (ps.uv.cycles ?? 1);
          const fi = Math.floor(Math.max(0, frameF) * totalFrames) % totalFrames;
          const colIdx = fi % tilesX;
          const rowIdx = ps.uv.randomRow ? p.uvRow : Math.floor(fi / tilesX) % tilesY;
          su = 1 / tilesX;
          sv = 1 / tilesY;
          u0 = colIdx * su;
          v0 = 1 - (rowIdx + 1) * sv;
        }

        const o = count * 4;
        layer.centerSize[o] = px;
        layer.centerSize[o + 1] = py;
        layer.centerSize[o + 2] = pz;
        layer.centerSize[o + 3] = sz;
        layer.rotVel[o] = rot;
        layer.rotVel[o + 1] = _tmpVel.x;
        layer.rotVel[o + 2] = _tmpVel.y;
        layer.rotVel[o + 3] = _tmpVel.z;
        layer.colors[o] = p.col0[0] * colL[0] * tr0;
        layer.colors[o + 1] = p.col0[1] * colL[1] * tg0;
        layer.colors[o + 2] = p.col0[2] * colL[2] * tb0;
        layer.colors[o + 3] = Math.min(1, ca);
        layer.uvRect[o] = u0;
        layer.uvRect[o + 1] = v0;
        layer.uvRect[o + 2] = su;
        layer.uvRect[o + 3] = sv;
        count += 1;
      }
      layer.commit(count);
    }

    // 2. Legacy 粒子更新
    for (const rt of legacyRuntimes) {
      const { lp, node, particles, layer, rInfo } = rt;
      const tint = rInfo.tintColor ?? [0.5, 0.5, 0.5, 0.5];
      const tintScale = rInfo.isAdditive !== false ? 2.0 : 1.0;
      const tr0 = Math.min(1.8, tint[0] * tintScale);
      const tg0 = Math.min(1.8, tint[1] * tintScale);
      const tb0 = Math.min(1.8, tint[2] * tintScale);
      const ta0 = Math.min(1.0, tint[3] * tintScale);
      const maxWorldSz = Math.max(1.8, (rInfo.maxSize ?? 0.5) * 4.4);
      const tilesX = Math.max(1, rInfo.uvTilesX ?? 1);
      const tilesY = Math.max(1, rInfo.uvTilesY ?? 1);
      const totalFrames = tilesX * tilesY;
      layer.mat.uniforms.uBoost!.value = rInfo.isAdditive !== false ? boostMul : 1.0;

      let count = 0;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i]!;
        const age = t - p.spawnTime;
        if (age < 0 || age > p.life) continue;
        const n = age / p.life;

        if (!lp.worldSpace) sampleNodeTransformWorld(node, t, _tmpP, _tmpQ);
        else sampleNodeTransformWorld(node, p.spawnTime, _tmpP, _tmpQ);

        _tmpOff.copy(p.off).applyQuaternion(_tmpQ).multiplyScalar(unitScale);
        _tmpVel.copy(p.localVel).applyQuaternion(_tmpQ).add(p.worldVel);
        const frc = lp.force ?? [0, 0, 0];
        const px = _tmpP.x + _tmpOff.x + (_tmpVel.x * age + 0.5 * frc[0] * age * age) * unitScale;
        const py = _tmpP.y + _tmpOff.y + (_tmpVel.y * age + 0.5 * frc[1] * age * age) * unitScale;
        const pz = _tmpP.z + _tmpOff.z + (_tmpVel.z * age + 0.5 * frc[2] * age * age) * unitScale;

        const szGrow = Math.max(0.08, 1 + (lp.sizeGrow ?? 0) * age);
        const sz = Math.min(maxWorldSz, Math.max(0.01, p.size0 * szGrow * unitScale));
        const rot = p.rot0 + p.angVel * age;
        const colL = lp.animateColor ? evalLegacyColor5(lp.colorAnim, n) : ([1, 1, 1, 1] as const);
        const ca = colL[3] * ta0;
        if (ca <= 0.004) continue;

        let u0 = 0;
        let v0 = 0;
        let su = 1;
        let sv = 1;
        if (totalFrames > 1) {
          const fi = Math.floor(n * (rInfo.uvCycles ?? 1) * totalFrames) % totalFrames;
          const colIdx = fi % tilesX;
          const rowIdx = Math.floor(fi / tilesX) % tilesY;
          su = 1 / tilesX;
          sv = 1 / tilesY;
          u0 = colIdx * su;
          v0 = 1 - (rowIdx + 1) * sv;
        }

        const o = count * 4;
        layer.centerSize[o] = px;
        layer.centerSize[o + 1] = py;
        layer.centerSize[o + 2] = pz;
        layer.centerSize[o + 3] = sz;
        layer.rotVel[o] = rot;
        layer.rotVel[o + 1] = _tmpVel.x;
        layer.rotVel[o + 2] = _tmpVel.y;
        layer.rotVel[o + 3] = _tmpVel.z;
        layer.colors[o] = colL[0] * tr0;
        layer.colors[o + 1] = colL[1] * tg0;
        layer.colors[o + 2] = colL[2] * tb0;
        layer.colors[o + 3] = Math.min(1, ca);
        layer.uvRect[o] = u0;
        layer.uvRect[o + 1] = v0;
        layer.uvRect[o + 2] = su;
        layer.uvRect[o + 3] = sv;
        count += 1;
      }
      layer.commit(count);
    }

    // 3. TrailRenderer 拖尾丝带更新
    const trailUseFxLocal = Boolean(fxGroup.parent && fxGroup.parent === root.parent);
    const rawCamPos = camera ? camera.position : _tmpP1.set(0, 6, 12);
    const camPos = trailUseFxLocal
      ? _localCamPos.copy(rawCamPos).applyMatrix4(_invFxWorld.copy(fxGroup.matrixWorld).invert())
      : rawCamPos;
    for (const rt of trailRuntimes) {
      const { tr, node, segs, positions, colors, geo, rInfo } = rt;
      const tLen = Math.max(0.05, tr.time ?? 0.5);
      const sw = Math.min(1.2, (tr.startWidth ?? 1.0) * unitScale * 0.5);
      const ew = Math.min(1.2, (tr.endWidth ?? 0.0) * unitScale * 0.5);
      const tint = rInfo.tintColor ?? [0.5, 0.5, 0.5, 0.5];
      const tintScale = rInfo.isAdditive !== false ? 2.0 : 1.0;
      const tr0 = Math.min(1.6, tint[0] * tintScale);
      const tg0 = Math.min(1.6, tint[1] * tintScale);
      const tb0 = Math.min(1.6, tint[2] * tintScale);
      const ta0 = Math.min(1.0, tint[3] * tintScale);

      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const st = Math.max(0, t - u * tLen);
        sampleNodeTransformTrail(node, st, trailUseFxLocal, _tmpP, _tmpQ);
        const stNext = Math.max(0, Math.min(fullDur, st - 0.015));
        sampleNodeTransformTrail(node, stNext, trailUseFxLocal, _tmpP0, _tmpQ);
        _tmpDir.copy(_tmpP).sub(_tmpP0);
        if (_tmpDir.lengthSq() < 1e-8) {
          const stPrev = Math.min(fullDur, st + 0.015);
          sampleNodeTransformTrail(node, stPrev, trailUseFxLocal, _tmpP0, _tmpQ);
          _tmpDir.copy(_tmpP0).sub(_tmpP);
        }
        if (_tmpDir.lengthSq() < 1e-8) _tmpDir.set(0, 1, 0);
        _tmpDir.normalize();
        _tmpToCam.copy(camPos).sub(_tmpP).normalize();
        _tmpSide.crossVectors(_tmpDir, _tmpToCam);
        if (_tmpSide.lengthSq() < 1e-6) _tmpSide.set(1, 0, 0);
        _tmpSide.normalize();
        const hw = (sw + (ew - sw) * u) * (t < 0.02 ? 0.0 : 1.0);
        const vi = i * 6;
        positions[vi] = _tmpP.x - _tmpSide.x * hw;
        positions[vi + 1] = _tmpP.y - _tmpSide.y * hw;
        positions[vi + 2] = _tmpP.z - _tmpSide.z * hw;
        positions[vi + 3] = _tmpP.x + _tmpSide.x * hw;
        positions[vi + 4] = _tmpP.y + _tmpSide.y * hw;
        positions[vi + 5] = _tmpP.z + _tmpSide.z * hw;

        const col = evalLegacyColor5(tr.colors, u);
        const fade = Math.max(0, Math.min(1, col[3] * ta0 * (1 - u * 0.25) * boostMul));
        const ci = i * 8;
        colors[ci] = col[0] * tr0;
        colors[ci + 1] = col[1] * tg0;
        colors[ci + 2] = col[2] * tb0;
        colors[ci + 3] = fade;
        colors[ci + 4] = col[0] * tr0;
        colors[ci + 5] = col[1] * tg0;
        colors[ci + 6] = col[2] * tb0;
        colors[ci + 7] = fade;
      }
      (geo.attributes.position as BufferAttribute).needsUpdate = true;
      (geo.attributes.color as BufferAttribute).needsUpdate = true;
    }
  };

  const reset = (): void => {
    for (const r of psRuntimes) r.layer.commit(0);
    for (const r of legacyRuntimes) r.layer.commit(0);
    for (const r of trailRuntimes) {
      r.positions.fill(0);
      r.colors.fill(0);
      (r.geo.attributes.position as BufferAttribute).needsUpdate = true;
      (r.geo.attributes.color as BufferAttribute).needsUpdate = true;
    }
    for (const b of bindings) {
      b.mesh.visible = false;
      if (b.tex) b.tex.offset.set(b.baseOffset[0], b.baseOffset[1]);
    }
  };

  const dispose = (): void => {
    for (const r of psRuntimes) r.layer.dispose();
    for (const r of legacyRuntimes) r.layer.dispose();
    for (const r of trailRuntimes) {
      r.geo.dispose();
      r.mat.dispose();
    }
    for (const m of ownedMaterials) m.dispose();
    for (const t of ownedClonedTextures) t.dispose();
    if (fxGroup.parent) fxGroup.parent.remove(fxGroup);
  };

  return {
    loopStart,
    loopEnd,
    fullDur,
    psCount: psRuntimes.length,
    legacyCount: legacyRuntimes.length,
    trailCount: trailRuntimes.length,
    fxGroup,
    bakeNodeTracks,
    update,
    reset,
    dispose,
  };
}
