/**
 * WP0 星灵/主角星阶原表计算。
 *
 * - `star_techs` 按原始 196 行逐条计算，不构造旧版“3 级近似模型”；
 * - `army_stars` 按原始 760 行（4 形态 × 190 阶）逐条计算，不合成额外行；
 * - 数值全部直接来自行内 `bonus*_type/bonus*_param` 或 `type/param`。
 */
import type {
  ArmyStarRow,
  ArmyStarStartRow,
  StarTechRow,
} from '../schemas/battle-parity.schema.js';

export type StarTechBonusSlot = 1 | 2 | 3;

export interface StarTechBonusGrant {
  sourceId: number;
  sourceValue: number;
  slot: StarTechBonusSlot;
  type: string;
  param: number;
}

export interface StarTechRowState {
  row: StarTechRow;
  unlocked: boolean;
  eligible: boolean;
  reason: 'OK' | 'LOCKED' | 'REQUIRE_PRACTICE' | 'PREREQUISITE';
}

export interface StarTechCalculation {
  rows: StarTechRowState[];
  bonuses: StarTechBonusGrant[];
  numericTotals: Record<string, number>;
  grantedSkills: StarTechBonusGrant[];
  eligibleCount: number;
}

export interface ArmyStarBonusGrant {
  sourceId: number;
  value: number;
  type: string;
  param: number;
  practice: number;
  reqLevel: number | null;
  isAll: boolean;
}

export interface ArmyStarDivineSoulUnlock {
  value: number;
  rowId: number;
  divineSoul: number;
}

export interface ArmyStarCalculation {
  armyId: number;
  requestedLevel: number;
  effectiveLevel: number;
  maxLevel: number;
  formRows: ArmyStarRow[];
  activeRows: ArmyStarRow[];
  nextRow: ArmyStarRow | null;
  bonuses: ArmyStarBonusGrant[];
  numericTotals: Record<string, number>;
  grantedSkills: ArmyStarBonusGrant[];
  currentPracticeCost: number | null;
  nextPracticeCost: number | null;
  cumulativePracticeCostToLevel: number;
  currentReqLevel: number | null;
  nextReqLevel: number | null;
  divineSoulUnlocks: ArmyStarDivineSoulUnlock[];
  activeDivineSoulMax: number;
  isAllRows: ArmyStarRow[];
}

function addBonus(
  bonuses: StarTechBonusGrant[],
  numericTotals: Record<string, number>,
  grantedSkills: StarTechBonusGrant[],
  row: StarTechRow,
  slot: StarTechBonusSlot,
  type: string | undefined,
  param: number | undefined,
): void {
  if (!type || param === undefined) return;
  const grant: StarTechBonusGrant = {
    sourceId: row.id,
    sourceValue: row.value,
    slot,
    type,
    param,
  };
  bonuses.push(grant);
  if (type === 'skill') {
    grantedSkills.push(grant);
    return;
  }
  // army_type 的 param 是部队系 ID，不能当作可累加数值；其余 spec_* 等按原值累加。
  if (type === 'army_type') return;
  numericTotals[type] = (numericTotals[type] ?? 0) + param;
}

/**
 * 按原始 `value` 序列计算星灵 196 行。
 *
 * 原表没有单独的前置外键；`value=1..196` 是原表自带的逐级序号，
 * 因此这里以“上一 value 行已满足条件”为前置，不编造额外前置表。
 * 调用方传入已解锁 id 与当前 `require_practice`。
 */
export function calculateStarTechState(
  rows: readonly StarTechRow[],
  input: { practice: number; unlockedIds: readonly number[] },
): StarTechCalculation {
  const unlocked = new Set(input.unlockedIds);
  const sorted = [...rows].sort((a, b) => a.value - b.value || a.id - b.id);
  const valueRows = new Map<number, StarTechRow>();
  for (const row of sorted) valueRows.set(row.value, row);
  const eligibleValues = new Set<number>();
  const stateRows: StarTechRowState[] = [];
  const bonuses: StarTechBonusGrant[] = [];
  const numericTotals: Record<string, number> = {};
  const grantedSkills: StarTechBonusGrant[] = [];

  for (const row of sorted) {
    let eligible = false;
    let reason: StarTechRowState['reason'] = 'LOCKED';
    if (unlocked.has(row.id)) {
      if (input.practice < row.require_practice) {
        reason = 'REQUIRE_PRACTICE';
      } else if (row.value > 1 && valueRows.has(row.value - 1) && !eligibleValues.has(row.value - 1)) {
        reason = 'PREREQUISITE';
      } else {
        eligible = true;
        reason = 'OK';
        eligibleValues.add(row.value);
        addBonus(bonuses, numericTotals, grantedSkills, row, 1, row.bonus1_type, row.bonus1_param);
        addBonus(bonuses, numericTotals, grantedSkills, row, 2, row.bonus2_type, row.bonus2_param);
        addBonus(bonuses, numericTotals, grantedSkills, row, 3, row.bonus3_type, row.bonus3_param);
      }
    }
    stateRows.push({ row, unlocked: unlocked.has(row.id), eligible, reason });
  }

  return {
    rows: stateRows,
    bonuses,
    numericTotals,
    grantedSkills,
    eligibleCount: stateRows.filter((item) => item.eligible).length,
  };
}

/** 取某主角四形态（army_star_starts.armyid）对应的原始星阶行。 */
export function getArmyStarFormRows(
  rows: readonly ArmyStarRow[],
  starts: readonly ArmyStarStartRow[],
  armyId: number,
): ArmyStarRow[] {
  const start = starts.find((item) => item.armyid === armyId);
  if (!start) throw new RangeError(`未知主角星阶形态 armyId=${armyId}`);
  return rows
    .filter((row) => row.id >= start.start_id && row.id <= start.max_id)
    .sort((a, b) => a.value - b.value || a.id - b.id);
}

/**
 * 按原始 `army_stars` 行与 `army_star_starts` 形态区间计算 190 阶成长。
 * `level` 是原表 `value` 的 1..190 阶；不使用派生 3 级模型。
 */
export function calculateArmyStarState(
  rows: readonly ArmyStarRow[],
  starts: readonly ArmyStarStartRow[],
  input: { armyId: number; level: number },
): ArmyStarCalculation {
  const formRows = getArmyStarFormRows(rows, starts, input.armyId);
  if (formRows.length === 0) throw new RangeError(`armyId=${input.armyId} 没有星阶行`);
  const maxLevel = Math.max(...formRows.map((row) => row.value));
  const effectiveLevel = Math.min(maxLevel, Math.max(0, Math.floor(input.level)));
  const activeRows = formRows.filter((row) => row.value <= effectiveLevel);
  const nextRow = formRows.find((row) => row.value > effectiveLevel) ?? null;
  const bonuses: ArmyStarBonusGrant[] = [];
  const numericTotals: Record<string, number> = {};
  const grantedSkills: ArmyStarBonusGrant[] = [];

  for (const row of activeRows) {
    const grant: ArmyStarBonusGrant = {
      sourceId: row.id,
      value: row.value,
      type: row.type,
      param: row.param,
      practice: row.practice,
      reqLevel: row.reqlevel ?? null,
      isAll: row.isall === true,
    };
    bonuses.push(grant);
    if (row.type === 'skill') {
      grantedSkills.push(grant);
    } else {
      numericTotals[row.type] = (numericTotals[row.type] ?? 0) + row.param;
    }
  }

  const lastActive = activeRows.at(-1) ?? null;
  const divineSoulUnlocks = formRows
    .filter((row) => row.divine_soul !== undefined)
    .map((row) => ({ value: row.value, rowId: row.id, divineSoul: row.divine_soul! }));
  const activeDivineSoulMax = Math.max(
    0,
    ...activeRows.map((row) => row.divine_soul ?? 0),
  );

  return {
    armyId: input.armyId,
    requestedLevel: input.level,
    effectiveLevel,
    maxLevel,
    formRows,
    activeRows,
    nextRow,
    bonuses,
    numericTotals,
    grantedSkills,
    currentPracticeCost: lastActive?.practice ?? null,
    nextPracticeCost: nextRow?.practice ?? null,
    cumulativePracticeCostToLevel: activeRows.reduce((sum, row) => sum + row.practice, 0),
    currentReqLevel: lastActive?.reqlevel ?? null,
    nextReqLevel: nextRow?.reqlevel ?? null,
    divineSoulUnlocks,
    activeDivineSoulMax,
    isAllRows: activeRows.filter((row) => row.isall === true),
  };
}

export function summarizeStarTechBonusTypes(
  calc: StarTechCalculation,
): Record<string, number> {
  return { ...calc.numericTotals };
}

