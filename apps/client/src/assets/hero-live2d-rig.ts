/**
 * layer-rig-v1 纯逻辑内核：rig 校验、资源 URL 解析、动作选择、弹簧物理与逐层姿态计算。
 *
 * 本文件不依赖 DOM，可在 Node 单测中直接驱动；浏览器挂载与 RAF 调度见 `hero-live2d-layer-rig.ts`。
 * 姿态公式与美术工坊 `preview.html` 原型保持一致，但把所有位移从「设计稿像素」换算为
 * 「相对画布百分比」，保证 1024x1536 设计稿在任意容器尺寸（手机竖屏 / 桌面舞台）下比例一致。
 */

export const LAYER_RIG_RUNTIME = 'layer-rig-v1' as const;
export const LAYER_RIG_SCHEMA_VERSION = 1 as const;

export interface LayerRigCanvas {
  width: number;
  height: number;
}

export interface LayerRigBreathMotion {
  scaleX: number;
  scaleY: number;
  translateY: number;
  phase: number;
}

export interface LayerRigSwayMotion {
  translateX: number;
  translateY: number;
  rotateDeg: number;
  phase: number;
}

export interface LayerRigPointerMotion {
  translateX: number;
  translateY: number;
  rotateDeg: number;
}

export interface LayerRigLayerMotion {
  breath: LayerRigBreathMotion;
  sway: LayerRigSwayMotion;
  pointer: LayerRigPointerMotion;
}

export interface LayerRigLayer {
  /** 原始声明顺序，用于 z 相同时稳定排序。 */
  index: number;
  id: string;
  role: string;
  /** 相对 rig.json 所在目录的安全相对路径（如 `layers/hair.webp`）。 */
  src: string;
  z: number;
  pivot: readonly [number, number];
  opacity: number;
  motion: LayerRigLayerMotion;
}

export interface LayerRigMotion {
  id: string;
  loop: boolean;
  durationSec: number;
  breathRate: number;
  swayRate: number;
}

export interface LayerRigPhysics {
  layer: string;
  type: string;
  stiffness: number;
  damping: number;
  follow: number;
}

export interface LayerRigParameterRange {
  default: number;
  min: number;
  max: number;
}

export interface LayerRigParameters {
  breath: LayerRigParameterRange;
  sway: LayerRigParameterRange;
  pointerX: LayerRigParameterRange;
  pointerY: LayerRigParameterRange;
}

export interface LayerRig {
  schemaVersion: typeof LAYER_RIG_SCHEMA_VERSION;
  runtime: typeof LAYER_RIG_RUNTIME;
  id: string;
  canvas: LayerRigCanvas;
  background: 'transparent';
  defaultMotion: string;
  motions: Readonly<Record<string, LayerRigMotion>>;
  parameters: LayerRigParameters;
  physics: Readonly<Record<string, LayerRigPhysics>>;
  /** 已按 z 升序（同 z 保持声明顺序）的绘制序列。 */
  layers: readonly LayerRigLayer[];
}

export type LayerRigParseResult = { ok: true; rig: LayerRig } | { ok: false; reason: string };

const MAX_CANVAS_EDGE = 16384;
const MAX_LAYERS = 64;
const MAX_MOTION_DURATION_SEC = 3600;
const DEFAULT_PARAMETERS: LayerRigParameters = {
  breath: { default: 0, min: -1, max: 1 },
  sway: { default: 1, min: 0, max: 1.6 },
  pointerX: { default: 0, min: -1, max: 1 },
  pointerY: { default: 0, min: -1, max: 1 },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function numberOr(value: unknown, fallback: number): number {
  return finiteNumber(value) ?? fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 层资源相对路径白名单：禁止绝对路径、盘符、协议、反斜杠、查询串与 `.`/`..` 段。 */
export function isSafeLayerSrc(value: string): boolean {
  if (!value || value.length > 320) return false;
  if (value.startsWith('/') || value.includes('\\')) return false;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return false;
  if (value.includes('?') || value.includes('#')) return false;
  const segments = value.split('/');
  return segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

function parseLayerMotion(raw: unknown): LayerRigLayerMotion {
  const rec = isRecord(raw) ? raw : {};
  const breath = isRecord(rec.breath) ? rec.breath : {};
  const sway = isRecord(rec.sway) ? rec.sway : {};
  const pointer = isRecord(rec.pointer) ? rec.pointer : {};
  return {
    breath: {
      scaleX: numberOr(breath.scaleX, 0),
      scaleY: numberOr(breath.scaleY, 0),
      translateY: numberOr(breath.translateY, 0),
      phase: numberOr(breath.phase, 0),
    },
    sway: {
      translateX: numberOr(sway.translateX, 0),
      translateY: numberOr(sway.translateY, 0),
      rotateDeg: numberOr(sway.rotateDeg, 0),
      phase: numberOr(sway.phase, 0),
    },
    pointer: {
      translateX: numberOr(pointer.translateX, 0),
      translateY: numberOr(pointer.translateY, 0),
      rotateDeg: numberOr(pointer.rotateDeg, 0),
    },
  };
}

function parseMotion(id: string, raw: unknown): LayerRigMotion | null {
  if (!isRecord(raw)) return null;
  const duration = finiteNumber(raw.durationSec);
  if (duration === null || duration <= 0 || duration > MAX_MOTION_DURATION_SEC) return null;
  return {
    id,
    loop: typeof raw.loop === 'boolean' ? raw.loop : true,
    durationSec: duration,
    breathRate: clamp(numberOr(raw.breathRate, 1), 0, 16),
    swayRate: clamp(numberOr(raw.swayRate, 1), 0, 16),
  };
}

function parseParameterRange(raw: unknown, fallback: LayerRigParameterRange): LayerRigParameterRange {
  if (!isRecord(raw)) return { ...fallback };
  const a = finiteNumber(raw.min);
  const b = finiteNumber(raw.max);
  const min = a === null ? fallback.min : a;
  const max = b === null ? fallback.max : b;
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const def = finiteNumber(raw.default);
  return { min: lo, max: hi, default: clamp(def ?? fallback.default, lo, hi) };
}

function parsePhysicsSpec(raw: unknown, fallbackLayer?: string): LayerRigPhysics | null {
  if (!isRecord(raw)) return null;
  const layer = typeof raw.layer === 'string' && raw.layer.length > 0 ? raw.layer : fallbackLayer;
  if (!layer || layer.length > 64) return null;
  return {
    layer,
    type: typeof raw.type === 'string' && raw.type.length > 0 ? raw.type : 'spring',
    stiffness: clamp(numberOr(raw.stiffness, 0.2), 0, 1),
    damping: clamp(numberOr(raw.damping, 0.75), 0, 1),
    follow: clamp(numberOr(raw.follow, 0.3), 0, 1),
  };
}

/**
 * 兼容两种 physics 写法：
 * - 工坊实际导出：`physics: [{ layer, type, stiffness, damping, follow }, ...]`
 * - 简写形式：`physics: { springs: { hair: { ... } } }` 或 `{ hair: { ... } }`
 */
function parsePhysics(raw: unknown): Record<string, LayerRigPhysics> {
  const out: Record<string, LayerRigPhysics> = {};
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const spec = parsePhysicsSpec(item);
      if (spec) out[spec.layer] = spec;
    }
    return out;
  }
  if (isRecord(raw)) {
    const springs = isRecord(raw.springs) ? raw.springs : raw;
    for (const [key, value] of Object.entries(springs)) {
      const spec = parsePhysicsSpec(value, key);
      if (spec) out[spec.layer] = spec;
    }
  }
  return out;
}

/**
 * 严格校验并归一化 rig.json。任何结构错误都返回可读 reason，绝不抛异常。
 */
export function parseLayerRig(raw: unknown): LayerRigParseResult {
  if (!isRecord(raw)) return { ok: false, reason: 'rig-not-object' };
  if (raw.runtime !== LAYER_RIG_RUNTIME) {
    return { ok: false, reason: `unsupported-runtime:${String(raw.runtime)}` };
  }
  if (raw.schemaVersion !== LAYER_RIG_SCHEMA_VERSION) {
    return { ok: false, reason: `unsupported-schema-version:${String(raw.schemaVersion)}` };
  }
  if (raw.background !== undefined && raw.background !== 'transparent') {
    return { ok: false, reason: 'background-not-transparent' };
  }

  const canvasRaw = raw.canvas;
  if (!isRecord(canvasRaw)) return { ok: false, reason: 'canvas-missing' };
  const width = finiteNumber(canvasRaw.width);
  const height = finiteNumber(canvasRaw.height);
  if (
    width === null ||
    height === null ||
    width <= 0 ||
    height <= 0 ||
    width > MAX_CANVAS_EDGE ||
    height > MAX_CANVAS_EDGE
  ) {
    return { ok: false, reason: 'canvas-invalid' };
  }

  if (!Array.isArray(raw.layers) || raw.layers.length === 0) {
    return { ok: false, reason: 'layers-empty' };
  }
  if (raw.layers.length > MAX_LAYERS) {
    return { ok: false, reason: 'layers-too-many' };
  }

  const seenIds = new Set<string>();
  const layers: LayerRigLayer[] = [];
  for (let i = 0; i < raw.layers.length; i += 1) {
    const item = raw.layers[i];
    if (!isRecord(item)) return { ok: false, reason: `layer-${i}-not-object` };

    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id || id.length > 64) return { ok: false, reason: `layer-${i}-id-invalid` };
    if (seenIds.has(id)) return { ok: false, reason: `layer-duplicate-id:${id}` };
    seenIds.add(id);

    if (typeof item.src !== 'string' || !isSafeLayerSrc(item.src)) {
      return { ok: false, reason: `layer-${id}-src-invalid` };
    }

    const pivotRaw = item.pivot;
    if (!Array.isArray(pivotRaw) || pivotRaw.length !== 2) {
      return { ok: false, reason: `layer-${id}-pivot-invalid` };
    }
    const pivotX = finiteNumber(pivotRaw[0]);
    const pivotY = finiteNumber(pivotRaw[1]);
    if (pivotX === null || pivotY === null) {
      return { ok: false, reason: `layer-${id}-pivot-invalid` };
    }
    if (pivotX < 0 || pivotX > 1 || pivotY < 0 || pivotY > 1) {
      return { ok: false, reason: `layer-${id}-pivot-out-of-range` };
    }

    let z = 0;
    if (item.z !== undefined) {
      const parsedZ = finiteNumber(item.z);
      if (parsedZ === null) return { ok: false, reason: `layer-${id}-z-invalid` };
      z = parsedZ;
    }
    const opacityRaw = finiteNumber(item.opacity);

    layers.push({
      index: i,
      id,
      role: typeof item.role === 'string' ? item.role : '',
      src: item.src,
      z,
      pivot: [pivotX, pivotY],
      opacity: opacityRaw === null ? 1 : clamp(opacityRaw, 0, 1),
      motion: parseLayerMotion(item.motion),
    });
  }

  // z 升序即绘制顺序；z 相同保持数组声明顺序（稳定排序）。
  layers.sort((a, b) => a.z - b.z || a.index - b.index);

  const motions: Record<string, LayerRigMotion> = {};
  if (isRecord(raw.motions)) {
    for (const [key, value] of Object.entries(raw.motions)) {
      const motion = parseMotion(key, value);
      if (motion) motions[key] = motion;
    }
  }

  const paramsRaw = isRecord(raw.parameters) ? raw.parameters : {};
  const parameters: LayerRigParameters = {
    breath: parseParameterRange(paramsRaw.breath, DEFAULT_PARAMETERS.breath),
    sway: parseParameterRange(paramsRaw.sway, DEFAULT_PARAMETERS.sway),
    pointerX: parseParameterRange(paramsRaw.pointerX, DEFAULT_PARAMETERS.pointerX),
    pointerY: parseParameterRange(paramsRaw.pointerY, DEFAULT_PARAMETERS.pointerY),
  };

  const defaultMotion =
    typeof raw.defaultMotion === 'string' && raw.defaultMotion.length > 0 ? raw.defaultMotion : 'idle';

  return {
    ok: true,
    rig: {
      schemaVersion: LAYER_RIG_SCHEMA_VERSION,
      runtime: LAYER_RIG_RUNTIME,
      id: typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : 'layer-rig',
      canvas: { width, height },
      background: 'transparent',
      defaultMotion,
      motions,
      parameters,
      physics: parsePhysics(raw.physics),
      layers,
    },
  };
}

/**
 * 解析动作：首选动作 → rig.defaultMotion → 'idle' → 首个合法动作 → null（静态中性姿势）。
 * 工坊包缺少 idle / 动作表损坏时返回 null，调用方仍渲染各层静态叠放，不黑屏。
 */
export function selectLayerRigMotion(rig: LayerRig, preferredId?: string | null): LayerRigMotion | null {
  const order: Array<string | null | undefined> = [preferredId, rig.defaultMotion, 'idle', ...Object.keys(rig.motions)];
  const seen = new Set<string>();
  for (const id of order) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const motion = rig.motions[id];
    if (motion) return motion;
  }
  return null;
}

/**
 * 把 rig.json 内的相对 `src` 解析为与 entry 同目录的站内 URL（或绝对 URL）。
 * 例：entry=`/anime-heroes/live2d/hero_x/rig.json`，src=`layers/hair.webp`
 *   → `/anime-heroes/live2d/hero_x/layers/hair.webp`
 */
export function resolveLayerRigAssetUrl(entryUrl: string, relativeSrc: string): string | null {
  if (!entryUrl || !isSafeLayerSrc(relativeSrc)) return null;
  const cleanEntry = entryUrl.split('#')[0]?.split('?')[0] ?? '';
  const lastSlash = cleanEntry.lastIndexOf('/');
  if (lastSlash < 0) return null;
  const baseDir = cleanEntry.slice(0, lastSlash + 1);
  const encoded = relativeSrc
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${baseDir}${encoded}`;
}

/** 数值百分比格式化：0.485 → '48.5%'。 */
export function formatPivotPercent(value: number): string {
  if (!Number.isFinite(value)) return '50%';
  return `${Number((value * 100).toFixed(3))}%`;
}

export interface LayerRigSample {
  /** 累计动画时间（秒）。 */
  time: number;
  /** 指针坐标，已归一化到 [-1, 1]。 */
  pointerX: number;
  pointerY: number;
  /** rig.parameters.breath 取值。 */
  breath: number;
  /** rig.parameters.sway 取值。 */
  sway: number;
}

export interface LayerRigPose {
  layerId: string;
  scaleX: number;
  scaleY: number;
  /** 设计稿坐标系下的像素位移（供调试/测试断言）。 */
  translateXPx: number;
  translateYPx: number;
  rotateDeg: number;
  transformOrigin: string;
  transform: string;
}

const REST_TRANSFORM = 'translate3d(0%, 0%, 0) rotate(0deg) scale(1, 1)';

/** 静态中性姿态：无动作 / prefers-reduced-motion / 动画结束停帧时使用。 */
export function restLayerRigPose(layer: LayerRigLayer): LayerRigPose {
  return {
    layerId: layer.id,
    scaleX: 1,
    scaleY: 1,
    translateXPx: 0,
    translateYPx: 0,
    rotateDeg: 0,
    transformOrigin: `${formatPivotPercent(layer.pivot[0])} ${formatPivotPercent(layer.pivot[1])}`,
    transform: REST_TRANSFORM,
  };
}

/**
 * 单层姿态公式（与工坊 preview.html 同源）：
 *   breathWave = sin(t · 2π / duration · breathRate + phase.breath)
 *   swayWave   = sin(t · 2π / duration · swayRate · 0.8 + phase.sway)
 *   floatWave  = sin(t · 2π / duration · 0.55 + phase.breath)
 *   scaleX = 1 + breath.scaleX·breathWave + breathInput·0.004
 *   scaleY = 1 + breath.scaleY·breathWave + breathInput·0.012
 *   tx = sway.translateX·swayWave·swayInput + floatWave·0.7
 *        + pointer.translateX·px + pointer.translateX·0.16·py
 *   ty = breath.translateY·(0.5 + 0.5·breathWave) + sway.translateY·floatWave·swayInput
 *        + pointer.translateY·py
 *   deg = sway.rotateDeg·swayWave·swayInput + pointer.rotateDeg·(px + py·0.35)
 * 输出前把 px 位移换算为画布百分比，并围绕 pivot 缩放/旋转。
 */
export function computeLayerRigPose(
  layer: LayerRigLayer,
  motion: LayerRigMotion | null,
  sample: LayerRigSample,
  canvas: LayerRigCanvas,
): LayerRigPose {
  if (!motion) return restLayerRigPose(layer);
  const m = layer.motion;
  const angular = (2 * Math.PI) / motion.durationSec;

  const breathWave = Math.sin(sample.time * angular * motion.breathRate + m.breath.phase);
  const swayWave = Math.sin(sample.time * angular * motion.swayRate * 0.8 + m.sway.phase);
  const floatWave = Math.sin(sample.time * angular * 0.55 + m.breath.phase);

  const scaleX = 1 + m.breath.scaleX * breathWave + sample.breath * 0.004;
  const scaleY = 1 + m.breath.scaleY * breathWave + sample.breath * 0.012;
  const translateXPx =
    m.sway.translateX * swayWave * sample.sway +
    floatWave * 0.7 +
    m.pointer.translateX * sample.pointerX +
    m.pointer.translateX * 0.16 * sample.pointerY;
  const translateYPx =
    m.breath.translateY * (0.5 + 0.5 * breathWave) +
    m.sway.translateY * floatWave * sample.sway +
    m.pointer.translateY * sample.pointerY;
  const rotateDeg =
    m.sway.rotateDeg * swayWave * sample.sway + m.pointer.rotateDeg * (sample.pointerX + sample.pointerY * 0.35);

  const txPct = (translateXPx / canvas.width) * 100;
  const tyPct = (translateYPx / canvas.height) * 100;
  const transform =
    `translate3d(${txPct.toFixed(4)}%, ${tyPct.toFixed(4)}%, 0) ` +
    `rotate(${rotateDeg.toFixed(3)}deg) ` +
    `scale(${scaleX.toFixed(5)}, ${scaleY.toFixed(5)})`;

  return {
    layerId: layer.id,
    scaleX,
    scaleY,
    translateXPx,
    translateYPx,
    rotateDeg,
    transformOrigin: `${formatPivotPercent(layer.pivot[0])} ${formatPivotPercent(layer.pivot[1])}`,
    transform,
  };
}

export interface LayerRigSpringState {
  value: number;
  velocity: number;
}

/**
 * 半隐式阻尼弹簧（按 60fps 归一化步长，dt 上限 0.05s；damping=1 时钳制到 0.98 防止发散）。
 * physics 中列出的图层（hair/ribbons/aura 等）用它平滑指针跟随，产生比普通层更慢的拖尾。
 */
export function stepLayerRigSpring(
  state: LayerRigSpringState,
  target: number,
  physics: LayerRigPhysics,
  dtSec: number,
): void {
  const dt = clamp(Number.isFinite(dtSec) ? dtSec : 0, 0, 0.05);
  if (dt <= 0) return;
  const step = dt * 60;
  const damping = clamp(physics.damping, 0, 0.98);
  const gain = clamp(physics.stiffness, 0, 1) * clamp(physics.follow, 0, 1);
  const accel = (target - state.value) * gain * step;
  state.velocity = (state.velocity + accel) * Math.pow(damping, step);
  state.value += state.velocity * step;
}

export interface LayerRigEngineOptions {
  /** 首选动作名（缺省走 rig.defaultMotion → idle → 首个动作）。 */
  motion?: string | null;
  /** 减弱动效：不推进时间，所有层输出静态中性姿态。 */
  reducedMotion?: boolean;
}

const POINTER_SMOOTHING_RATE = 8;
const MAX_FRAME_DT_SEC = 0.05;

/**
 * 帧驱动引擎：不触碰 DOM，只维护时间、指针目标/平滑值、各层弹簧与当前动作，
 * 每次 `samplePoses()` 返回与 `rig.layers` 同序的姿态列表。
 */
export class LayerRigEngine {
  readonly rig: LayerRig;
  reducedMotion: boolean;
  private motion: LayerRigMotion | null;
  private readonly springs = new Map<string, { x: LayerRigSpringState; y: LayerRigSpringState }>();
  private time = 0;
  private pointerX = 0;
  private pointerY = 0;
  private targetX = 0;
  private targetY = 0;
  private breath: number;
  private sway: number;

  constructor(rig: LayerRig, options: LayerRigEngineOptions = {}) {
    this.rig = rig;
    this.reducedMotion = options.reducedMotion === true;
    this.motion = selectLayerRigMotion(rig, options.motion ?? null);
    this.breath = rig.parameters.breath.default;
    this.sway = rig.parameters.sway.default;
    for (const layer of rig.layers) {
      const physics = rig.physics[layer.id];
      if (physics && physics.type !== 'none') {
        this.springs.set(layer.id, {
          x: { value: 0, velocity: 0 },
          y: { value: 0, velocity: 0 },
        });
      }
    }
  }

  get activeMotion(): LayerRigMotion | null {
    return this.motion;
  }

  get elapsedSec(): number {
    return this.time;
  }

  get hasSpringLayer(): boolean {
    return this.springs.size > 0;
  }

  /** 非循环动作播完后为 true，运行时据此停止 RAF（保留最后一帧）。 */
  get finished(): boolean {
    return this.motion !== null && !this.motion.loop && this.time >= this.motion.durationSec;
  }

  /** 切换动作；未知动作名返回 false 并保持当前动作。 */
  setMotion(id: string | null): boolean {
    if (id === null) {
      const fallback = selectLayerRigMotion(this.rig);
      if (this.motion !== fallback) {
        this.motion = fallback;
        this.time = 0;
      }
      return true;
    }
    const next = this.rig.motions[id];
    if (!next) return false;
    if (this.motion !== next) {
      this.motion = next;
      this.time = 0;
    }
    return true;
  }

  /** 写入归一化指针目标（相对舞台矩形，[-1, 1]）；非有限值按 0 处理。 */
  setPointerTarget(x: number, y: number): void {
    const nx = Number.isFinite(x) ? clamp(x, -1, 1) : 0;
    const ny = Number.isFinite(y) ? clamp(y, -1, 1) : 0;
    this.targetX = nx;
    this.targetY = ny;
  }

  setParameter(name: 'breath' | 'sway', value: number): void {
    if (!Number.isFinite(value)) return;
    const range = this.rig.parameters[name];
    const next = clamp(value, range.min, range.max);
    if (name === 'breath') this.breath = next;
    else this.sway = next;
  }

  /** 推进一帧；dt 被钳制到 [0, 0.05] 秒，避免切回标签页时姿态跳变。 */
  advance(dtSec: number): void {
    // 减弱动效下冻结时间与物理状态，恢复后从原进度继续。
    if (this.reducedMotion) return;
    const dt = clamp(Number.isFinite(dtSec) ? dtSec : 0, 0, MAX_FRAME_DT_SEC);
    if (dt > 0 && this.motion) {
      if (this.motion.loop) this.time += dt;
      else this.time = Math.min(this.motion.durationSec, this.time + dt);
    }
    const k = Math.min(1, dt * POINTER_SMOOTHING_RATE);
    this.pointerX += (this.targetX - this.pointerX) * k;
    this.pointerY += (this.targetY - this.pointerY) * k;
    for (const [layerId, spring] of this.springs) {
      const physics = this.rig.physics[layerId];
      if (!physics) continue;
      stepLayerRigSpring(spring.x, this.targetX, physics, dt);
      stepLayerRigSpring(spring.y, this.targetY, physics, dt);
    }
  }

  /** 当前帧所有层的姿态（与 rig.layers 顺序一致）。 */
  samplePoses(): LayerRigPose[] {
    if (this.reducedMotion || !this.motion) {
      return this.rig.layers.map((layer) => restLayerRigPose(layer));
    }
    const motion = this.motion;
    return this.rig.layers.map((layer) => {
      const spring = this.springs.get(layer.id);
      const sample: LayerRigSample = {
        time: this.time,
        pointerX: spring ? spring.x.value : this.pointerX,
        pointerY: spring ? spring.y.value : this.pointerY,
        breath: this.breath,
        sway: this.sway,
      };
      return computeLayerRigPose(layer, motion, sample, this.rig.canvas);
    });
  }
}
