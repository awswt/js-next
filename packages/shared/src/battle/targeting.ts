/**
 * 战斗目标选择（纯函数）。
 *
 * 统一 4×4 坐标：
 * - 单位携带 gridRow / gridCol（0..3）时按 4×4 棋盘判定 row（前排=0）/ col（路）。
 * - 旧敌方/测试数据未携带 grid 时按 3×3 投影（row=floor(slot/3)、col=slot%3），保证旧输入结果不变。
 */
import type { SkillRange } from '../types/enums.js';
import { legacySlotGridCoord } from '../formulas/formations.js';
import type { BattleSide } from './types.js';

/** 旧 3×3 工具常量（保留导出兼容）；新战斗坐标以 4×4 为准。 */
export const GRID_RANKS = 3;
export const GRID_LANES = 3;
export const GRID_SLOTS = GRID_RANKS * GRID_LANES;
export const BATTLE_GRID_RANKS = 4;
export const BATTLE_GRID_LANES = 4;

export function isValidSlot(slot: number): boolean {
  return Number.isInteger(slot) && slot >= 0 && slot < GRID_SLOTS;
}

export function slotToRank(slot: number): number {
  if (!isValidSlot(slot)) throw new RangeError(`Invalid slot: ${slot}`);
  return Math.floor(slot / GRID_LANES);
}

export function slotToLane(slot: number): number {
  if (!isValidSlot(slot)) throw new RangeError(`Invalid slot: ${slot}`);
  return slot % GRID_LANES;
}

export function makeSlot(rank: number, lane: number): number {
  if (!Number.isInteger(rank) || rank < 0 || rank >= GRID_RANKS) {
    throw new RangeError(`Invalid rank: ${rank}`);
  }
  if (!Number.isInteger(lane) || lane < 0 || lane >= GRID_LANES) {
    throw new RangeError(`Invalid lane: ${lane}`);
  }
  return rank * GRID_LANES + lane;
}

export interface TargetableUnit {
  id: string;
  side: BattleSide;
  slot: number;
  gridRow?: number;
  gridCol?: number;
  hp: number;
  maxHp: number;
  alive: boolean;
}

/** 单位 4×4 棋盘坐标：优先显式 gridRow/gridCol，缺失时回退旧 3×3 槽位投影。 */
export function unitGridCoord(unit: Pick<TargetableUnit, 'slot' | 'gridRow' | 'gridCol'>): { row: number; col: number } {
  if (
    unit.gridRow !== undefined &&
    unit.gridCol !== undefined &&
    Number.isInteger(unit.gridRow) &&
    Number.isInteger(unit.gridCol) &&
    unit.gridRow >= 0 &&
    unit.gridRow < BATTLE_GRID_RANKS &&
    unit.gridCol >= 0 &&
    unit.gridCol < BATTLE_GRID_LANES
  ) {
    return { row: unit.gridRow, col: unit.gridCol };
  }
  return legacySlotGridCoord(unit.slot);
}

export function unitBattleRow(unit: Pick<TargetableUnit, 'slot' | 'gridRow' | 'gridCol'>): number {
  return unitGridCoord(unit).row;
}

export function unitBattleCol(unit: Pick<TargetableUnit, 'slot' | 'gridRow' | 'gridCol'>): number {
  return unitGridCoord(unit).col;
}

function oppositeSide(side: BattleSide): BattleSide {
  return side === 'PLAYER' ? 'ENEMY' : 'PLAYER';
}

function aliveUnitsOfSide<T extends TargetableUnit>(units: readonly T[], side: BattleSide): T[] {
  return units.filter((unit) => unit.side === side && unit.alive).sort((a, b) => a.slot - b.slot);
}

/** 同列从前往后找第一个存活敌人；若同列全灭，按列 0→3、每列行 0→3 扫描。 */
function findFrontPrimary<T extends TargetableUnit>(enemies: readonly T[], casterLane: number): T | undefined {
  let sameLane: T | undefined;
  for (const unit of enemies) {
    if (unitBattleCol(unit) !== casterLane) continue;
    if (
      !sameLane ||
      unitBattleRow(unit) < unitBattleRow(sameLane) ||
      (unitBattleRow(unit) === unitBattleRow(sameLane) && unit.slot < sameLane.slot)
    ) {
      sameLane = unit;
    }
  }
  if (sameLane) return sameLane;
  for (let lane = 0; lane < BATTLE_GRID_LANES; lane += 1) {
    for (let rank = 0; rank < BATTLE_GRID_RANKS; rank += 1) {
      const found = enemies.find((unit) => unitBattleCol(unit) === lane && unitBattleRow(unit) === rank);
      if (found) return found;
    }
  }
  return undefined;
}

/** 同列从后往前找第一个存活敌人；若同列全灭，按列 0→3、每列行 3→0 扫描。 */
function findBackPrimary<T extends TargetableUnit>(enemies: readonly T[], casterLane: number): T | undefined {
  let sameLane: T | undefined;
  for (const unit of enemies) {
    if (unitBattleCol(unit) !== casterLane) continue;
    if (
      !sameLane ||
      unitBattleRow(unit) > unitBattleRow(sameLane) ||
      (unitBattleRow(unit) === unitBattleRow(sameLane) && unit.slot > sameLane.slot)
    ) {
      sameLane = unit;
    }
  }
  if (sameLane) return sameLane;
  for (let lane = 0; lane < BATTLE_GRID_LANES; lane += 1) {
    for (let rank = BATTLE_GRID_RANKS - 1; rank >= 0; rank -= 1) {
      const found = enemies.find((unit) => unitBattleCol(unit) === lane && unitBattleRow(unit) === rank);
      if (found) return found;
    }
  }
  return undefined;
}

function takeMax<T>(items: readonly T[], maxTargets?: number): T[] {
  if (maxTargets !== undefined && maxTargets > 0) {
    return items.slice(0, maxTargets);
  }
  return [...items];
}

/**
 * 选择技能目标。
 * - 敌方目标范围：SINGLE_FRONT / SINGLE_BACK / RANK / LANE / ALL
 * - 我方目标范围：HEAL_ALLY / BUFF_ALLY（未指定 maxTargets 时为全体存活友方；指定时按当前血量百分比从低到高）
 * - SELF：施法者本人
 */
export function selectTargets<T extends TargetableUnit>(
  units: readonly T[],
  casterId: string,
  range: SkillRange,
  maxTargets?: number,
): T[] {
  const caster = units.find((unit) => unit.id === casterId);
  if (!caster || !caster.alive) return [];

  if (range === 'SELF') return [caster];

  if (range === 'HEAL_ALLY' || range === 'BUFF_ALLY') {
    const allies = aliveUnitsOfSide(units, caster.side);
    if (maxTargets !== undefined && maxTargets > 0) {
      return [...allies]
        .sort((a, b) => {
          const ratioDiff = a.hp / a.maxHp - b.hp / b.maxHp;
          if (ratioDiff !== 0) return ratioDiff;
          return a.slot - b.slot;
        })
        .slice(0, maxTargets);
    }
    return allies;
  }

  const enemies = aliveUnitsOfSide(units, oppositeSide(caster.side));
  if (enemies.length === 0) return [];
  const casterLane = unitBattleCol(caster);

  switch (range) {
    case 'SINGLE_FRONT': {
      const primary = findFrontPrimary(enemies, casterLane);
      return primary ? [primary] : [];
    }
    case 'SINGLE_BACK': {
      const primary = findBackPrimary(enemies, casterLane);
      return primary ? [primary] : [];
    }
    case 'RANK': {
      const primary = findFrontPrimary(enemies, casterLane);
      if (!primary) return [];
      const rank = unitBattleRow(primary);
      return takeMax(
        enemies.filter((unit) => unitBattleRow(unit) === rank),
        maxTargets,
      );
    }
    case 'LANE': {
      const primary = findFrontPrimary(enemies, casterLane);
      if (!primary) return [];
      const lane = unitBattleCol(primary);
      return takeMax(
        enemies.filter((unit) => unitBattleCol(unit) === lane),
        maxTargets,
      );
    }
    case 'ALL':
      return takeMax(enemies, maxTargets);
    default:
      return [];
  }
}
