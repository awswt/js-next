import type {
  BattleActionType,
  BattleEvent,
  BattleReport,
  BattleSide,
  BattleUnitResult,
  BuffType,
  TurnActionFrame,
} from '@js/shared';

/** 九宫格坐标参数：前/中/后排（rank 0..2）与上/中/下路（lane 0..2）。 */
export const GRID_RANK_COUNT = 3;
export const GRID_LANE_COUNT = 3;

/** 战场站位世界坐标常量（PLAYER 在左侧 -X，ENEMY 在右侧 +X；lane 映射 Z 纵深）。 */
export const ARENA_DECK_Y = 0.28;
export const RANK_X_OFFSETS = [2.35, 4.25, 6.15] as const;
export const LANE_Z_OFFSETS = [-2.85, 0, 2.85] as const;

export interface SlotGridCoord {
  rank: number;
  lane: number;
}

export function decodeBattleSlot(slot: number): SlotGridCoord {
  const clamped = Math.max(0, Math.min(8, Math.floor(Number.isFinite(slot) ? slot : 0)));
  return {
    rank: Math.floor(clamped / GRID_LANE_COUNT),
    lane: clamped % GRID_LANE_COUNT,
  };
}

/**
 * 依据 D4 坐标系（slot = rank * 3 + lane）把单位映射到 3D 九宫格坐标。
 * PLAYER 在左侧（-X），rank=0 靠中线前排、rank=2 靠后排；ENEMY 在右侧（+X）镜像对称。
 */
export function slotToBattleWorldPosition(side: BattleSide, slot: number): [number, number, number] {
  const { rank, lane } = decodeBattleSlot(slot);
  const rankDist = RANK_X_OFFSETS[rank] ?? RANK_X_OFFSETS[0];
  const laneZ = LANE_Z_OFFSETS[lane] ?? 0;
  const x = side === 'PLAYER' ? -rankDist : rankDist;
  return [x, ARENA_DECK_Y, laneZ];
}

export interface BattleUnitFrameState {
  id: string;
  side: BattleSide;
  slot: number;
  name: string;
  hp: number;
  maxHp: number;
  rage: number;
  maxRage: number;
  alive: boolean;
  /** 当前生效的 Buff 类型计数（只读展示用，用于光环与头顶标记） */
  activeBuffs: readonly BuffType[];
  hasShield: boolean;
  hasPositiveBuff: boolean;
  hasNegativeBuff: boolean;
  isStunned: boolean;
}

export interface FlattenedBattleAction {
  globalIndex: number;
  round: number;
  action: TurnActionFrame;
}

export interface BattlePlaybackSnapshot {
  roundNumber: number;
  unitsById: Record<string, BattleUnitFrameState>;
}

export interface BattlePlaybackTimeline {
  unitsMeta: readonly BattleUnitResult[];
  actions: readonly FlattenedBattleAction[];
  /** actionIndex === -1（开场待机） */
  openingSnapshot: BattlePlaybackSnapshot;
  /** actionIndex === i（0 <= i < actions.length） */
  actionSnapshots: readonly BattlePlaybackSnapshot[];
  /** actionIndex >= actions.length（终局态，严格对齐 report.finalUnits） */
  finalSnapshot: BattlePlaybackSnapshot;
}

interface MutableUnitState {
  id: string;
  side: BattleSide;
  slot: number;
  name: string;
  hp: number;
  maxHp: number;
  rage: number;
  maxRage: number;
  alive: boolean;
  buffCounts: Map<BuffType, number>;
}

const POSITIVE_BUFF_SET = new Set<BuffType>([
  'ATK_UP',
  'DEF_UP',
  'CRIT_UP',
  'DODGE_UP',
  'SHIELD',
  'RAGE_UP',
  'RAGE_BOOST',
  'HEAL_OVER_TIME',
]);

const NEGATIVE_BUFF_SET = new Set<BuffType>([
  'ATK_DOWN',
  'DEF_DOWN',
  'CRIT_DOWN',
  'DODGE_DOWN',
  'RAGE_DOWN',
  'POISON',
  'POISON_DOT',
  'BURN_DOT',
  'STUN',
  'SILENCE',
]);

export function isPositiveBuffType(buffType: BuffType): boolean {
  return POSITIVE_BUFF_SET.has(buffType);
}

export function isNegativeBuffType(buffType: BuffType): boolean {
  return NEGATIVE_BUFF_SET.has(buffType);
}

function addBuffCount(counts: Map<BuffType, number>, buffType: BuffType): void {
  if (buffType === 'SHIELD') {
    counts.set(buffType, (counts.get(buffType) ?? 0) + 1);
  } else {
    counts.set(buffType, 1);
  }
}

function removeBuffCount(counts: Map<BuffType, number>, buffType: BuffType): void {
  const prev = counts.get(buffType) ?? 0;
  if (prev <= 1) {
    counts.delete(buffType);
  } else {
    counts.set(buffType, prev - 1);
  }
}

function freezeUnitMap(
  mutableUnits: Map<string, MutableUnitState>,
): Record<string, BattleUnitFrameState> {
  const out: Record<string, BattleUnitFrameState> = {};
  for (const [id, unit] of mutableUnits.entries()) {
    const activeBuffs = Array.from(unit.buffCounts.keys());
    const hasShield = (unit.buffCounts.get('SHIELD') ?? 0) > 0;
    const isStunned = (unit.buffCounts.get('STUN') ?? 0) > 0;
    let hasPositiveBuff = false;
    let hasNegativeBuff = false;
    for (const buffType of activeBuffs) {
      if (isPositiveBuffType(buffType)) hasPositiveBuff = true;
      if (isNegativeBuffType(buffType)) hasNegativeBuff = true;
    }
    out[id] = {
      id: unit.id,
      side: unit.side,
      slot: unit.slot,
      name: unit.name,
      hp: unit.hp,
      maxHp: unit.maxHp,
      rage: unit.rage,
      maxRage: unit.maxRage,
      alive: unit.alive,
      activeBuffs,
      hasShield,
      hasPositiveBuff,
      hasNegativeBuff,
      isStunned,
    };
  }
  return out;
}

function applySingleEvent(
  mutableUnits: Map<string, MutableUnitState>,
  event: BattleEvent,
): void {
  switch (event.kind) {
    case 'DAMAGE': {
      const target = mutableUnits.get(event.targetId);
      if (!target) return;
      target.hp = Math.max(0, Math.min(target.maxHp, event.hpAfter));
      if (event.killed || target.hp <= 0) {
        target.hp = 0;
        target.alive = false;
        target.buffCounts.clear();
      }
      break;
    }
    case 'DOT': {
      const target = mutableUnits.get(event.targetId);
      if (!target) return;
      target.hp = Math.max(0, Math.min(target.maxHp, event.hpAfter));
      if (event.killed || target.hp <= 0) {
        target.hp = 0;
        target.alive = false;
        target.buffCounts.clear();
      }
      break;
    }
    case 'HEAL':
    case 'HOT': {
      const target = mutableUnits.get(event.targetId);
      if (!target) return;
      target.hp = Math.max(0, Math.min(target.maxHp, event.hpAfter));
      break;
    }
    case 'RAGE_CHANGED': {
      const target = mutableUnits.get(event.targetId);
      if (!target) return;
      target.rage = Math.max(0, Math.min(target.maxRage, event.rageAfter));
      break;
    }
    case 'BUFF_APPLIED': {
      const target = mutableUnits.get(event.targetId);
      if (!target || !target.alive) return;
      addBuffCount(target.buffCounts, event.buffType);
      break;
    }
    case 'BUFF_EXPIRED': {
      const target = mutableUnits.get(event.targetId);
      if (!target) return;
      removeBuffCount(target.buffCounts, event.buffType);
      break;
    }
    case 'DODGE':
    case 'STUN_SKIPPED':
      break;
  }
}

function inferInitialRageMap(
  report: BattleReport,
  flattenedActions: readonly FlattenedBattleAction[],
): Map<string, number> {
  const firstRageByUnit = new Map<string, number>();

  const inspectEvents = (events: readonly BattleEvent[]): void => {
    for (const event of events) {
      if (event.kind !== 'RAGE_CHANGED') continue;
      if (firstRageByUnit.has(event.targetId)) continue;
      // RAGE_CHANGED.amount 为实际差值（rageAfter - before），由此可精确反推开场怒气
      const before = Math.max(0, Math.min(report.maxRage, event.rageAfter - event.amount));
      firstRageByUnit.set(event.targetId, before);
    }
  };

  inspectEvents(report.setupEvents);
  for (const item of flattenedActions) {
    inspectEvents(item.action.events);
  }

  const out = new Map<string, number>();
  for (const unit of report.finalUnits) {
    out.set(unit.id, firstRageByUnit.get(unit.id) ?? unit.rage);
  }
  return out;
}

/**
 * 纯函数预编译整场战报时间轴：
 * - 不修改 report 原对象；
 * - 生成开场（-1）、每步动作（0..N-1）以及终局（>=N）的只读单位状态快照，供 O(1) 索引回放与任意倍速/跳帧。
 */
export function buildBattlePlaybackTimeline(report: BattleReport): BattlePlaybackTimeline {
  const actions: FlattenedBattleAction[] = [];
  for (const roundFrame of report.rounds) {
    for (const action of roundFrame.actions) {
      actions.push({
        globalIndex: actions.length,
        round: roundFrame.round,
        action,
      });
    }
  }

  const initialRages = inferInitialRageMap(report, actions);
  const mutableUnits = new Map<string, MutableUnitState>();
  for (const unit of report.finalUnits) {
    mutableUnits.set(unit.id, {
      id: unit.id,
      side: unit.side,
      slot: unit.slot,
      name: unit.name,
      hp: unit.maxHp,
      maxHp: unit.maxHp,
      rage: initialRages.get(unit.id) ?? 0,
      maxRage: report.maxRage,
      alive: true,
      buffCounts: new Map<BuffType, number>(),
    });
  }

  for (const setupEvent of report.setupEvents) {
    applySingleEvent(mutableUnits, setupEvent);
  }

  const openingSnapshot: BattlePlaybackSnapshot = {
    roundNumber: report.rounds[0]?.round ?? 1,
    unitsById: freezeUnitMap(mutableUnits),
  };

  const actionSnapshots: BattlePlaybackSnapshot[] = [];
  for (const item of actions) {
    for (const event of item.action.events) {
      applySingleEvent(mutableUnits, event);
    }
    const actor = mutableUnits.get(item.action.actorId);
    if (actor) {
      actor.hp = Math.max(0, Math.min(actor.maxHp, item.action.actorHpAfter));
      actor.rage = Math.max(0, Math.min(actor.maxRage, item.action.actorRageAfter));
      if (actor.hp <= 0) {
        actor.alive = false;
        actor.buffCounts.clear();
      }
    }
    actionSnapshots.push({
      roundNumber: item.round,
      unitsById: freezeUnitMap(mutableUnits),
    });
  }

  const finalMutable = new Map<string, MutableUnitState>();
  for (const unit of report.finalUnits) {
    const buffCounts = new Map<BuffType, number>();
    for (const buff of unit.buffs) {
      addBuffCount(buffCounts, buff.buffType);
    }
    finalMutable.set(unit.id, {
      id: unit.id,
      side: unit.side,
      slot: unit.slot,
      name: unit.name,
      hp: unit.hp,
      maxHp: unit.maxHp,
      rage: unit.rage,
      maxRage: report.maxRage,
      alive: unit.alive,
      buffCounts,
    });
  }

  const finalSnapshot: BattlePlaybackSnapshot = {
    roundNumber: report.summary.roundsPlayed,
    unitsById: freezeUnitMap(finalMutable),
  };

  return {
    unitsMeta: report.finalUnits,
    actions,
    openingSnapshot,
    actionSnapshots,
    finalSnapshot,
  };
}

export function getSnapshotForActionIndex(
  timeline: BattlePlaybackTimeline,
  actionIndex: number,
): BattlePlaybackSnapshot {
  if (actionIndex < 0) return timeline.openingSnapshot;
  if (actionIndex >= timeline.actions.length) return timeline.finalSnapshot;
  return timeline.actionSnapshots[actionIndex] ?? timeline.finalSnapshot;
}

export interface ActionPlaybackInfo {
  phase: 'opening' | 'acting' | 'finished';
  round: number;
  action: TurnActionFrame | null;
  actionType: BattleActionType | null;
}

export function getActionPlaybackInfo(
  timeline: BattlePlaybackTimeline,
  actionIndex: number,
): ActionPlaybackInfo {
  if (actionIndex < 0) {
    return {
      phase: 'opening',
      round: timeline.openingSnapshot.roundNumber,
      action: null,
      actionType: null,
    };
  }
  if (actionIndex >= timeline.actions.length) {
    return {
      phase: 'finished',
      round: timeline.finalSnapshot.roundNumber,
      action: null,
      actionType: null,
    };
  }
  const item = timeline.actions[actionIndex];
  if (!item) {
    return {
      phase: 'finished',
      round: timeline.finalSnapshot.roundNumber,
      action: null,
      actionType: null,
    };
  }
  return {
    phase: 'acting',
    round: item.round,
    action: item.action,
    actionType: item.action.actionType,
  };
}
