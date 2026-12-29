/**
 * 阶段 7 · 06 洛书阵核拼图共享纯函数（T7-B1）。
 * 权威出处：PHASE-7-TASK-LIST.md §三 T7-B1（第 2306–2483 行）。
 * 形状旋转、坐标归一化、摆盘校验、主位共鸣判定、属性加成计算与叠加到战斗单位。
 */
import type { FormationEffectKey, FormationEffects } from './formations.js';
import type { BattleUnitSnapshot } from '../battle/types.js';

export const FORMATION_CORE_ATTR_LABELS: Readonly<Record<FormationEffectKey, string>> = {
  dmgBonus: '伤害加成',
  dmgReduction: '伤害减免',
  hitRate: '命中率',
  critRate: '暴击率',
  blockRate: '格挡率',
  dodgeRate: '闪避率',
  critResist: '抗暴率',
  initiative: '先制',
  counterRate: '反击率',
};

const ALL_KEYS: readonly FormationEffectKey[] = [
  'critRate', 'hitRate', 'dmgReduction', 'blockRate', 'dodgeRate',
  'dmgBonus', 'critResist', 'counterRate', 'initiative',
];

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

export type Coord = readonly [number, number];

/** 顺时针旋转 rotated 次（0..3），并归一化使最小 x、最小 y 为 0（屏幕坐标 x 向右、y 向下）。 */
export function rotateShapeOffsets(shape: readonly (readonly [number, number])[], rotated: number): Array<[number, number]> {
  const turns = ((Math.floor(rotated) % 4) + 4) % 4;
  let pts: Array<[number, number]> = shape.map(([x, y]) => [x, y] as [number, number]);
  for (let t = 0; t < turns; t += 1) {
    pts = pts.map(([x, y]) => [-y, x] as [number, number]);
  }
  const minX = Math.min(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  return pts
    .map(([x, y]) => [x - minX, y - minY] as [number, number])
    .sort((a, b) => (a[1] - b[1]) || (a[0] - b[0]));
}

export function computeOccupiedCells(
  nodeX: number,
  nodeY: number,
  shape: readonly (readonly [number, number])[],
  rotated: number,
): Array<[number, number]> {
  return rotateShapeOffsets(shape, rotated).map(([dx, dy]) => [nodeX + dx, nodeY + dy] as [number, number]);
}

export interface BoardCellDef {
  x: number;
  y: number;
  location: number;
  isMain: boolean;
}

export interface PlacedPieceLike {
  pieceUid: string;
  pieceId: number;
  nodeX: number;
  nodeY: number;
  rotated: number;
  placed: number;
}

export type PlacementCheck =
  | { ok: true; cells: Array<[number, number]>; isFullMain: boolean }
  | { ok: false; reason: 'OUT_OF_BOUNDS' | 'CELL_OCCUPIED'; message: string; cells: Array<[number, number]> };

export function validatePlacement(input: {
  nodeX: number;
  nodeY: number;
  rotated: number;
  shape: readonly (readonly [number, number])[];
  ignorePieceUid: string;
  otherPlacedPieces: ReadonlyArray<PlacedPieceLike>;
  shapesByPieceId: Readonly<Record<number, readonly (readonly [number, number])[]>>;
  boardCells: readonly BoardCellDef[];
}): PlacementCheck {
  const cells = computeOccupiedCells(input.nodeX, input.nodeY, input.shape, input.rotated);
  const validSet = new Set(input.boardCells.map((c) => `${c.x},${c.y}`));
  for (const [x, y] of cells) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || !validSet.has(`${x},${y}`)) {
      return { ok: false, reason: 'OUT_OF_BOUNDS', message: '棋子超出洛书棋盘边界，请调整位置', cells };
    }
  }
  const occupiedByOthers = new Set<string>();
  for (const p of input.otherPlacedPieces) {
    if (p.placed !== 1 || p.pieceUid === input.ignorePieceUid) continue;
    const sh = input.shapesByPieceId[p.pieceId];
    if (!sh) continue;
    for (const [cx, cy] of computeOccupiedCells(p.nodeX, p.nodeY, sh, p.rotated)) {
      occupiedByOthers.add(`${cx},${cy}`);
    }
  }
  for (const [x, y] of cells) {
    if (occupiedByOthers.has(`${x},${y}`)) {
      return { ok: false, reason: 'CELL_OCCUPIED', message: '该位置与其他阵核棋子重叠，请换一格放置', cells };
    }
  }
  const mainMap = new Map(input.boardCells.map((c) => [`${c.x},${c.y}`, c.isMain] as const));
  const isFullMain = cells.every(([x, y]) => mainMap.get(`${x},${y}`) === true);
  return { ok: true, cells, isFullMain };
}

export function emptyFormationCoreEffects(): Record<FormationEffectKey, number> {
  return { critRate: 0, hitRate: 0, dmgReduction: 0, blockRate: 0, dodgeRate: 0, dmgBonus: 0, critResist: 0, counterRate: 0, initiative: 0 };
}

export interface CoreTemplateInfo {
  id: number;
  pieceType: number;
  attribute: FormationEffectKey;
  baseValue: number;
  shape: readonly (readonly [number, number])[];
}

export interface CorePieceContributionInput {
  pieceId: number;
  level: number;
  nodeX: number;
  nodeY: number;
  rotated: number;
  placed: number;
}

/** 汇总玩家所有已放置棋子的最终 FormationEffects（9 键，无棋子时全 0）。 */
export function computeFormationCoreEffects(input: {
  pieces: readonly CorePieceContributionInput[];
  piecesById: Readonly<Record<number, CoreTemplateInfo>>;
  upgrades: ReadonlyArray<{ piece_type: number; idlevel: number; param: number }>;
  boardCells: readonly BoardCellDef[];
  mainNodeMultiplier: number;
  activeLimitBreak: number;
  limitBreakEffectMultPerStage: number;
}): FormationEffects {
  const acc = emptyFormationCoreEffects();
  const mainMap = new Map(input.boardCells.map((c) => [`${c.x},${c.y}`, c.isMain] as const));
  const lbMult = 1 + input.activeLimitBreak * input.limitBreakEffectMultPerStage;
  for (const p of input.pieces) {
    if (p.placed !== 1) continue;
    const tpl = input.piecesById[p.pieceId];
    if (!tpl) continue;
    const upRow = input.upgrades.find((u) => u.piece_type === tpl.pieceType && u.idlevel === p.level);
    if (!upRow) continue;
    const cells = computeOccupiedCells(p.nodeX, p.nodeY, tpl.shape, p.rotated);
    const isFullMain = cells.every(([x, y]) => mainMap.get(`${x},${y}`) === true);
    const val = tpl.baseValue * upRow.param * (isFullMain ? input.mainNodeMultiplier : 1) * lbMult;
    const key = tpl.attribute;
    acc[key] = round4(acc[key] + val);
  }
  return Object.freeze(acc);
}

/** 将阵核汇总加成叠加到战斗单位快照（全 0 时原样返回同一引用，字节级不变）。 */
export function applyFormationCoreEffectsToUnit(unit: BattleUnitSnapshot, effects: FormationEffects): BattleUnitSnapshot {
  if (ALL_KEYS.every((k) => effects[k] === 0)) return unit;
  const next: BattleUnitSnapshot = {
    ...unit,
    critRate: clamp01((unit.critRate ?? 0) + effects.critRate),
    blockRate: clamp01((unit.blockRate ?? 0) + effects.blockRate),
    dodgeRate: clamp01((unit.dodgeRate ?? 0) + effects.dodgeRate),
    dmgBonus: Math.max(0, (unit.dmgBonus ?? 0) + effects.dmgBonus),
    dmgReduction: Math.min(0.95, Math.max(0, (unit.dmgReduction ?? 0) + effects.dmgReduction)),
  };
  if (effects.hitRate > 0 || unit.hitRate !== undefined) next.hitRate = clamp01((unit.hitRate ?? 0) + effects.hitRate);
  if (effects.critResist > 0 || unit.critResist !== undefined) next.critResist = clamp01((unit.critResist ?? 0) + effects.critResist);
  if (effects.counterRate > 0 || unit.counterRate !== undefined) next.counterRate = clamp01((unit.counterRate ?? 0) + effects.counterRate);
  return next;
}

/** 单枚棋子最终属性小数（4 位小数），与 computeFormationCoreEffects 同一公式，供服务端/面板预览共用。 */
export function computePieceEffectValue(input: {
  baseValue: number;
  levelParam: number;
  isFullMain: boolean;
  mainNodeMultiplier: number;
  activeLimitBreak: number;
  limitBreakEffectMultPerStage: number;
}): number {
  const lbMult = 1 + input.activeLimitBreak * input.limitBreakEffectMultPerStage;
  return round4(input.baseValue * input.levelParam * (input.isFullMain ? input.mainNodeMultiplier : 1) * lbMult);
}

/** 确定性权重抽取（供凝练新棋子按 forgeWeights 选模板），同 seed 同权重必得同 pieceId。 */
export function pickWeightedPieceId(
  weights: ReadonlyArray<{ pieceId: number; weight: number }>,
  seed: number,
): number {
  const valid = weights.filter((w) => Number.isInteger(w.pieceId) && w.pieceId > 0 && w.weight > 0);
  const total = valid.reduce((sum, w) => sum + w.weight, 0);
  if (total <= 0) throw new Error('阵核凝练权重表为空');
  const normalized = Math.abs(Math.floor(seed)) % total;
  let acc = 0;
  for (const w of valid) {
    acc += w.weight;
    if (normalized < acc) return w.pieceId;
  }
  return valid[valid.length - 1]!.pieceId;
}
