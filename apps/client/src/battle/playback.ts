/**
 * Phase 4 战斗回放纯函数层。
 *
 * 权威引擎（packages/shared/src/battle）产出的 BattleReport 是唯一事实来源；
 * 本模块只负责把「战报 → 线性动作序列 / 任意时刻的单位状态 / 演出文案」做确定性投影，
 * 不做任何伤害、掉落或胜负计算，便于单测与复用。
 */
import type {
  BattleEvent,
  BattleReport,
  BattleSide,
  SpiritActionFrame,
  TurnActionFrame,
} from '@js/shared';

export const PLAYBACK_SPEEDS = [1, 2, 3] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

/** 各动作类型在 1x 速度下的基础节拍（毫秒） */
export const BASE_ACTION_MS = 760;
export const ULTIMATE_ACTION_MS = 1180;
export const STUN_ACTION_MS = 520;
export const SPIRIT_ACTION_MS = 860;

export interface FlatAction {
  /** 全局线性序号（从 0 开始，跨回合连续） */
  index: number;
  round: number;
  action: TurnActionFrame;
}

/** 统一播放步：每回合先按引擎顺序播放灵兽开场技能，再播放武将动作。 */
export interface PlaybackStep {
  /** 全局线性序号（从 0 开始，跨回合连续） */
  index: number;
  round: number;
  kind: 'SPIRIT' | 'HERO';
  /** kind === 'HERO' 时为武将动作帧，否则为 null */
  action: TurnActionFrame | null;
  /** kind === 'SPIRIT' 时为灵兽施法帧，否则为 null */
  spiritAction: SpiritActionFrame | null;
}

export interface UnitVitals {
  id: string;
  side: BattleSide;
  slot: number;
  name: string;
  hp: number;
  maxHp: number;
  rage: number;
  alive: boolean;
}

export type VitalsMap = Record<string, UnitVitals>;

export type ActionTone = 'normal' | 'ultimate' | 'stun';

export interface ActionDescription {
  actorName: string;
  headline: string;
  detail: string;
  tone: ActionTone;
  targetIds: string[];
}

/** 将战报的回合帧展平为线性动作序列（保持引擎原始顺序）。 */
export function flattenActions(report: BattleReport): FlatAction[] {
  const flat: FlatAction[] = [];
  for (const round of report.rounds) {
    for (const action of round.actions) {
      flat.push({ index: flat.length, round: round.round, action });
    }
  }
  return flat;
}

/** 将战报展平为「灵兽开场技能 + 武将动作」的完整线性回放步序列。 */
export function flattenPlaybackSteps(report: BattleReport): PlaybackStep[] {
  const steps: PlaybackStep[] = [];
  for (const round of report.rounds) {
    for (const spiritAction of round.spiritActions ?? []) {
      steps.push({
        index: steps.length,
        round: round.round,
        kind: 'SPIRIT',
        action: null,
        spiritAction,
      });
    }
    for (const action of round.actions) {
      steps.push({
        index: steps.length,
        round: round.round,
        kind: 'HERO',
        action,
        spiritAction: null,
      });
    }
  }
  return steps;
}

/** 灵兽施法步在 1x 速度下的停留时长（毫秒）。 */
export function spiritDurationMs(speed: number): number {
  const divisor = speed > 0 ? speed : 1;
  return Math.max(160, Math.round(SPIRIT_ACTION_MS / divisor));
}

/** 该动作在当前播放速度下的停留时长（毫秒）。 */
export function actionDurationMs(action: TurnActionFrame, speed: number): number {
  let base: number;
  switch (action.actionType) {
    case 'ULTIMATE_SKILL':
      base = ULTIMATE_ACTION_MS;
      break;
    case 'STUN_SKIP':
    case 'DEFEATED_BY_DOT':
      base = STUN_ACTION_MS;
      break;
    default:
      base = BASE_ACTION_MS;
  }
  const divisor = speed > 0 ? speed : 1;
  return Math.max(140, Math.round(base / divisor));
}

/** 从最终结果构造开场初始状态：满血、怒气为初始值（通常 0），随后由开场事件与动作事件推进。 */
export function initialVitals(report: BattleReport): VitalsMap {
  const map: VitalsMap = {};
  for (const unit of report.finalUnits) {
    map[unit.id] = {
      id: unit.id,
      side: unit.side,
      slot: unit.slot,
      name: unit.name,
      hp: unit.maxHp,
      maxHp: unit.maxHp,
      rage: 0,
      alive: true,
    };
  }
  return map;
}

/** 把单条战斗事件套用到状态表（原地修改传入的可变副本）。 */
function applyEventToMutable(vitals: VitalsMap, event: BattleEvent): void {
  switch (event.kind) {
    case 'DAMAGE':
    case 'DOT': {
      const target = vitals[event.targetId];
      if (!target) return;
      target.hp = Math.max(0, Math.min(target.maxHp, event.hpAfter));
      target.alive = !event.killed && target.hp > 0;
      break;
    }
    case 'HEAL':
    case 'HOT': {
      const target = vitals[event.targetId];
      if (!target) return;
      target.hp = Math.max(0, Math.min(target.maxHp, event.hpAfter));
      if (target.hp > 0) target.alive = true;
      break;
    }
    case 'RAGE_CHANGED': {
      const target = vitals[event.targetId];
      if (target) target.rage = Math.max(0, event.rageAfter);
      break;
    }
    default:
      break;
  }
}

/** 把一条灵兽施法帧的全部事件套用到状态表。 */
export function applySpiritActionToVitals(vitals: VitalsMap, spiritAction: SpiritActionFrame): VitalsMap {
  const next = cloneVitals(vitals);
  for (const event of spiritAction.events) applyEventToMutable(next, event);
  return next;
}

function cloneVitals(vitals: VitalsMap): VitalsMap {
  const next: VitalsMap = {};
  for (const [id, unit] of Object.entries(vitals)) next[id] = { ...unit };
  return next;
}

/** 结算单个动作后的新状态（纯函数：不修改入参）。 */
export function applyActionToVitals(vitals: VitalsMap, action: TurnActionFrame): VitalsMap {
  const next = cloneVitals(vitals);
  for (const event of action.events) applyEventToMutable(next, event);
  const actor = next[action.actorId];
  if (actor) {
    actor.hp = Math.max(0, Math.min(actor.maxHp, action.actorHpAfter));
    actor.rage = Math.max(0, action.actorRageAfter);
    if (actor.hp === 0) actor.alive = false;
  }
  return next;
}

/**
 * 播放到第 actionIndex 个动作（含）时的单位状态。
 * actionIndex < 0 表示开场待机；超过末尾则停在最后一个动作结算后的状态。
 */
export function vitalsAt(report: BattleReport, actionIndex: number): VitalsMap {
  const steps = flattenPlaybackSteps(report);
  let vitals = initialVitals(report);
  for (const event of report.setupEvents) applyEventToMutable(vitals, event);
  const last = Math.min(actionIndex, steps.length - 1);
  for (let i = 0; i <= last; i += 1) {
    const step = steps[i];
    if (!step) continue;
    if (step.kind === 'SPIRIT' && step.spiritAction) {
      vitals = applySpiritActionToVitals(vitals, step.spiritAction);
    } else if (step.action) {
      vitals = applyActionToVitals(vitals, step.action);
    }
  }
  return vitals;
}

/** 把动作转成给 HUD 展示的文案（不依赖任何硬编码武将名）。 */
export function describeAction(
  action: TurnActionFrame,
  names: Readonly<Record<string, string>>,
): ActionDescription {
  const actorName = names[action.actorId] ?? '未知武将';
  switch (action.actionType) {
    case 'ULTIMATE_SKILL':
      return {
        actorName,
        headline: `${actorName} · ${action.skillName ?? '绝技'}`,
        detail: action.skillName ? `怒意贯虹，施展「${action.skillName}」` : '怒意贯虹，施展绝技',
        tone: 'ultimate',
        targetIds: [...action.targetIds],
      };
    case 'STUN_SKIP':
      return {
        actorName,
        headline: `${actorName} 陷入眩晕`,
        detail: '目眩神摇，本回合无法行动',
        tone: 'stun',
        targetIds: [],
      };
    case 'DEFEATED_BY_DOT':
      return {
        actorName,
        headline: `${actorName} 力竭倒下`,
        detail: '持续伤害结算后退出战场',
        tone: 'stun',
        targetIds: [],
      };
    default:
      return {
        actorName,
        headline: `${actorName} · 普通攻击`,
        detail: action.skillName ? `施展「${action.skillName}」` : '挥戈迎敌',
        tone: 'normal',
        targetIds: [...action.targetIds],
      };
  }
}

/** 把灵兽施法帧转成 HUD 展示文案。 */
export function describeSpiritAction(spiritAction: SpiritActionFrame): ActionDescription {
  const sideLabel = spiritAction.side === 'PLAYER' ? '我方灵兽' : '敌方灵兽';
  return {
    actorName: spiritAction.beastName,
    headline: `${sideLabel} · ${spiritAction.skillName}`,
    detail: `灵兽降临 · 第 ${spiritAction.slotIndex + 1} 槽 · ${spiritAction.targetIds.length > 0 ? `目标 ${spiritAction.targetIds.length}` : '辅助施法'}`,
    tone: 'ultimate',
    targetIds: [...spiritAction.targetIds],
  };
}

/** 把动作内的关键事件提炼为 HUD 飘字摘要（例如暴击 / 击杀 / 治疗量）。 */
export function summarizeActionHighlights(action: TurnActionFrame): string[] {
  const highlights: string[] = [];
  let totalDamage = 0;
  let critCount = 0;
  let killCount = 0;
  let dodgeCount = 0;
  let healTotal = 0;
  for (const event of action.events) {
    if (event.kind === 'DAMAGE') {
      totalDamage += event.hpDamage;
      if (event.critical) critCount += 1;
      if (event.killed) killCount += 1;
    } else if (event.kind === 'DODGE') {
      dodgeCount += 1;
    } else if (event.kind === 'HEAL' || event.kind === 'HOT') {
      healTotal += event.amount;
    }
  }
  if (totalDamage > 0) highlights.push(`伤害 ${totalDamage}`);
  if (critCount > 0) highlights.push(`暴击 ×${critCount}`);
  if (killCount > 0) highlights.push(`击败 ×${killCount}`);
  if (dodgeCount > 0) highlights.push(`闪避 ×${dodgeCount}`);
  if (healTotal > 0) highlights.push(`治疗 +${healTotal}`);
  return highlights;
}

export interface UnitBattleStats {
  id: string;
  side: 'PLAYER' | 'ENEMY';
  slot: number;
  name: string;
  /** 造成的有效伤害（DAMAGE 扣血 + DOT 持续伤害，不含被护盾吸收部分） */
  damageDealt: number;
  /** 产生的治疗量（HEAL + HOT） */
  healingDone: number;
  /** 承受的伤害（扣血 + 被护盾吸收） */
  damageTaken: number;
  alive: boolean;
}

/**
 * 从权威 BattleReport.rounds 汇总每个单位的战斗数据，用于结算面板的战报数据条。
 * 纯展示用途：只读报告，不做任何战斗演算。
 */
export function computeUnitStats(report: BattleReport): UnitBattleStats[] {
  const stats = new Map<string, UnitBattleStats>();
  for (const unit of report.finalUnits) {
    stats.set(unit.id, {
      id: unit.id,
      side: unit.side,
      slot: unit.slot,
      name: unit.name,
      damageDealt: 0,
      healingDone: 0,
      damageTaken: 0,
      alive: unit.alive,
    });
  }
  const ensure = (id: string): UnitBattleStats | undefined => stats.get(id);
  const accumulate = (
    events: readonly BattleEvent[],
    resolveSource: (id: string) => UnitBattleStats | undefined,
  ): void => {
    for (const event of events) {
        if (event.kind === 'DAMAGE') {
          const source = resolveSource(event.sourceId);
          const target = ensure(event.targetId);
          if (source) source.damageDealt += event.hpDamage;
          if (target) target.damageTaken += event.hpDamage + event.shieldAbsorbed;
        } else if (event.kind === 'DOT') {
          const source = resolveSource(event.sourceId);
          const target = ensure(event.targetId);
          if (source) source.damageDealt += event.amount;
          if (target) target.damageTaken += event.amount;
        } else if (event.kind === 'HEAL' || event.kind === 'HOT') {
          const source = resolveSource(event.sourceId);
          if (source) source.healingDone += event.amount;
        }
    }
  };
  for (const round of report.rounds) {
    for (const spiritAction of round.spiritActions ?? []) {
      // 灵兽不进入武将战绩列表（避免污染存活人数/MVP）；其伤害仍计入受击武将的承伤。
      accumulate(spiritAction.events, ensure);
    }
    for (const action of round.actions) {
      accumulate(action.events, ensure);
    }
  }
  return [...stats.values()].sort((a, b) => {
    if (a.side !== b.side) return a.side === 'PLAYER' ? -1 : 1;
    return a.slot - b.slot;
  });
}

/** 单独汇总灵兽贡献（供结算面板可选展示，不混入武将战绩/存活/MVP 计算）。 */
export function computeSpiritStats(report: BattleReport): UnitBattleStats[] {
  const stats = new Map<string, UnitBattleStats>();
  const ensure = (spiritAction: SpiritActionFrame): UnitBattleStats => {
    const existing = stats.get(spiritAction.spiritId);
    if (existing) return existing;
    const created: UnitBattleStats = {
      id: spiritAction.spiritId,
      side: spiritAction.side,
      slot: -1,
      name: spiritAction.beastName,
      damageDealt: 0,
      healingDone: 0,
      damageTaken: 0,
      alive: false,
    };
    stats.set(spiritAction.spiritId, created);
    return created;
  };
  for (const round of report.rounds) {
    for (const spiritAction of round.spiritActions ?? []) {
      const source = ensure(spiritAction);
      for (const event of spiritAction.events) {
        if (event.kind === 'DAMAGE') source.damageDealt += event.hpDamage;
        else if (event.kind === 'DOT') source.damageDealt += event.amount;
        else if (event.kind === 'HEAL' || event.kind === 'HOT') source.healingDone += event.amount;
      }
    }
  }
  return [...stats.values()];
}
