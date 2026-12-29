export interface WebglRigV2Layer {
  id: string;
  role: string;
  src: string;
  z: number;
  opacity: number;
  /** 归一化画布 pivot（0..1，左上角为 0,0；旋转/缩放围绕此点进行） */
  pivot: [number, number];
  mesh: { cols: number; rows: number };
  /** 呼吸缩放振幅（比例，如 0.012 表示 ±1.2%） */
  breathAmp: number;
  /** 柔性摆幅（像素，仅对发丝/衣袖/飘带类图层生效） */
  swayAmp: number;
  /** 指针视差跟随幅度（像素） */
  followPointer: number;
}

export interface WebglRigV2Manifest {
  schemaVersion: 1;
  runtime: 'webgl-rig-v2';
  templateId: string;
  canvas: { width: number; height: number };
  motions: { idle: { breathPeriodSec: number; swayPeriodSec: number; blinkPeriodSec: number } };
  layers: WebglRigV2Layer[];
}

export type WebglRigV2ParseResult =
  | { ok: true; manifest: WebglRigV2Manifest }
  | { ok: false; reason: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isSafeRelativeAssetPath(p: unknown): p is string {
  if (typeof p !== 'string' || p.length === 0 || p.length > 200) return false;
  if (p.startsWith('/') || p.startsWith('\\') || p.includes('..') || /^[a-z][a-z0-9+.-]*:/i.test(p)) return false;
  return /\.(webp|png)$/i.test(p);
}

function numInRange(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

/**
 * 严格解析并校验 webgl-rig-v2 的 rig.json。
 * SPEC D-01 / L40 红线：拒绝「整张图/五层同变换刚性晃动」，
 * 强制要求独立眼部层（role=eyes）、独立嘴部层（role=mouth）和身体层，总层数 >= 4。
 */
export function parseWebglRigV2Manifest(raw: unknown): WebglRigV2ParseResult {
  if (!isRecord(raw)) return { ok: false, reason: 'rig-root-not-object' };
  if (raw.schemaVersion !== 1) return { ok: false, reason: 'unsupported-rig-schema-version' };
  if (raw.runtime !== 'webgl-rig-v2') return { ok: false, reason: `rig-runtime-mismatch:${String(raw.runtime)}` };
  if (typeof raw.templateId !== 'string' || raw.templateId.length === 0) {
    return { ok: false, reason: 'missing-template-id' };
  }
  if (!isRecord(raw.canvas) || !Number.isInteger(raw.canvas.width) || !Number.isInteger(raw.canvas.height)
    || (raw.canvas.width as number) < 256 || (raw.canvas.height as number) < 256) {
    return { ok: false, reason: 'invalid-canvas-size' };
  }
  if (!Array.isArray(raw.layers)) return { ok: false, reason: 'layers-not-array' };

  const motionsRaw = isRecord(raw.motions) && isRecord(raw.motions.idle) ? raw.motions.idle : {};
  const breathPeriodSec = numInRange(motionsRaw.breathPeriodSec, 1, 20) ? motionsRaw.breathPeriodSec : 4.6;
  const swayPeriodSec = numInRange(motionsRaw.swayPeriodSec, 1, 30) ? motionsRaw.swayPeriodSec : 5.8;
  const blinkPeriodSec = numInRange(motionsRaw.blinkPeriodSec, 1.5, 15) ? motionsRaw.blinkPeriodSec : 3.7;

  const layers: WebglRigV2Layer[] = [];
  const seenIds = new Set<string>();
  const seenZ = new Set<number>();

  for (let i = 0; i < raw.layers.length; i += 1) {
    const item: unknown = raw.layers[i];
    if (!isRecord(item)) return { ok: false, reason: `layer-${i}-not-object` };
    if (typeof item.id !== 'string' || item.id.length === 0 || seenIds.has(item.id)) {
      return { ok: false, reason: `invalid-or-duplicate-layer-id:${String(item.id)}` };
    }
    if (typeof item.role !== 'string' || item.role.length === 0) {
      return { ok: false, reason: `invalid-layer-role:${item.id}` };
    }
    if (!isSafeRelativeAssetPath(item.src)) return { ok: false, reason: `unsafe-layer-src:${String(item.src)}` };
    if (typeof item.z !== 'number' || !Number.isInteger(item.z) || seenZ.has(item.z)) {
      return { ok: false, reason: `invalid-or-duplicate-layer-z:${item.id}` };
    }
    if (!Array.isArray(item.pivot) || item.pivot.length !== 2
      || !numInRange(item.pivot[0], 0, 1) || !numInRange(item.pivot[1], 0, 1)) {
      return { ok: false, reason: `invalid-pivot:${item.id}` };
    }
    seenIds.add(item.id);
    seenZ.add(item.z);

    const meshRaw = isRecord(item.mesh) ? item.mesh : {};
    const cols = Number.isInteger(meshRaw.cols) && numInRange(meshRaw.cols, 1, 32) ? meshRaw.cols : 8;
    const rows = Number.isInteger(meshRaw.rows) && numInRange(meshRaw.rows, 1, 48) ? meshRaw.rows : 12;

    layers.push({
      id: item.id,
      role: item.role,
      src: item.src,
      z: item.z,
      opacity: numInRange(item.opacity, 0, 1) ? item.opacity : 1,
      pivot: [item.pivot[0], item.pivot[1]],
      mesh: { cols, rows },
      breathAmp: numInRange(item.breathAmp, 0, 0.05) ? item.breathAmp : 0.012,
      swayAmp: numInRange(item.swayAmp, 0, 60) ? item.swayAmp : 2,
      followPointer: numInRange(item.followPointer, 0, 80) ? item.followPointer : 4,
    });
  }

  const roles = new Set(layers.map((l) => l.role));
  if (layers.length < 4) {
    return { ok: false, reason: `insufficient-independent-layers:${layers.length}<4` };
  }
  if (!roles.has('eyes') || !roles.has('mouth')) {
    return { ok: false, reason: 'missing-independent-eye-or-mouth-layer' };
  }
  if (!roles.has('body') && !roles.has('clothes') && !roles.has('faceBase')) {
    return { ok: false, reason: 'missing-body-layer' };
  }

  layers.sort((a, b) => a.z - b.z);
  return {
    ok: true,
    manifest: {
      schemaVersion: 1,
      runtime: 'webgl-rig-v2',
      templateId: raw.templateId,
      canvas: { width: raw.canvas.width as number, height: raw.canvas.height as number },
      motions: { idle: { breathPeriodSec, swayPeriodSec, blinkPeriodSec } },
      layers,
    },
  };
}

/** 眼部独立眨眼曲线：每个 blinkPeriodSec 末尾 0.18 秒快速闭眼再睁开，其余时间睁开（返回 0.08~1.0 的 scaleY）。 */
export function computeEyeBlinkScaleY(timeSec: number, blinkPeriodSec: number): number {
  if (blinkPeriodSec <= 0) return 1;
  const phase = ((timeSec % blinkPeriodSec) + blinkPeriodSec) % blinkPeriodSec;
  const startClose = blinkPeriodSec - 0.18;
  if (phase < startClose) return 1;
  const progress = (phase - startClose) / 0.18; // 0..1
  const closeness = progress < 0.5 ? progress / 0.5 : (1 - progress) / 0.5;
  return 1 - closeness * 0.92; // 最低 0.08（闭合），随后睁开回 1.0
}

/** 嘴部独立微张曲线：与呼吸相位关联但振幅独立于身体缩放（返回约 0.94~1.06 的 scaleY）。 */
export function computeMouthMotionScaleY(timeSec: number, breathPeriodSec: number): number {
  const safePeriod = breathPeriodSec > 0 ? breathPeriodSec : 4.6;
  return 1 + 0.06 * Math.sin((2 * Math.PI * timeSec) / safePeriod + 0.7);
}
