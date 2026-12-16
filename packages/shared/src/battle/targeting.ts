/**
 * 九宫格目标选择（纯函数）。
 *
 * 坐标只使用 rank / lane / slot（D4）：
 * - rank：0=前排，1=中排，2=后排
 * - lane：0=上路，1=中路，2=下路
 * - slot = rank * 3 + lane
 */
import type { SkillRange } from '../types/enums.js';
import type { BattleSide } from './types.js';

export const GRID_RANKS = 3;
export const GRID_LANES = 3;
export const GRID_SLOTS = GRID_RANKS * GRID_LANES;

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
  hp: number;
  maxHp: number;
  alive: boolean;
}

function oppositeSide(side: BattleSide): BattleSide {
  return side === 'PLAYER' ? 'ENEMY' : 'PLAYER';
}

function aliveUnitsOfSide<T extends TargetableUnit>(units: readonly T[], side: BattleSide): T[] {
  return units.filter((unit) => unit.side === side && unit.alive).sort((a, b) => a.slot - b.slot);
}

/** 同路从 rank 0→2 找第一个存活敌人；若同路全灭，按 lane 0→2、每路 rank 0→2 扫描。 */
function findFrontPrimary<T extends TargetableUnit>(enemies: readonly T[], casterLane: number): T | undefined {
  const sameLane = enemies.find((unit) => slotToLane(unit.slot) === casterLane);
  if (sameLane) return sameLane;
  for (let lane = 0; lane < GRID_LANES; lane += 1) {
    for (let rank = 0; rank < GRID_RANKS; rank += 1) {
      const found = enemies.find((unit) => slotToLane(unit.slot) === lane && slotToRank(unit.slot) === rank);
      if (found) return found;
    }
  }
  return undefined;
}

/** 同路从 rank 2→0 找第一个存活敌人；若同路全灭，按 lane 0→2、每路 rank 2→0 扫描。 */
function findBackPrimary<T extends TargetableUnit>(enemies: readonly T[], casterLane: number): T | undefined {
  const sameLane = [...enemies].reverse().find((unit) => slotToLane(unit.slot) === casterLane);
  if (sameLane) return sameLane;
  for (let lane = 0; lane < GRID_LANES; lane += 1) {
    for (let rank = GRID_RANKS - 1; rank >= 0; rank -= 1) {
      const found = enemies.find((unit) => slotToLane(unit.slot) === lane && slotToRank(unit.slot) === rank);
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
  const casterLane = slotToLane(caster.slot);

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
      const rank = slotToRank(primary.slot);
      return takeMax(
        enemies.filter((unit) => slotToRank(unit.slot) === rank),
        maxTargets,
      );
    }
    case 'LANE': {
      const primary = findFrontPrimary(enemies, casterLane);
      if (!primary) return [];
      const lane = slotToLane(primary.slot);
      return takeMax(
        enemies.filter((unit) => slotToLane(unit.slot) === lane),
        maxTargets,
      );
    }
    case 'ALL':
      return takeMax(enemies, maxTargets);
    default:
      return [];
  }
}
