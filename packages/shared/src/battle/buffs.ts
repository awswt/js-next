/**
 * Buff / Debuff 生命周期管理器（只读取入参快照，操作战斗内部可变状态）。
 *
 * 规则：
 * - 百分比增减益：同名同类不叠加，刷新为较长持续时间并保留更强数值（value 更大者）；
 * - 护盾：多来源可叠加，各自独立消耗；
 * - DOT / HOT：同名同类刷新为较长持续时间并保留更强每回合数值；
 * - 眩晕 / 沉默：不叠加，刷新为较长持续时间；
 * - 怒气增减（RAGE_UP / RAGE_BOOST / RAGE_DOWN）：即时结算，不进入持续 Buff 列表。
 * - remainingTurns 表示目标【自己未来承受的回合数】：限时效果在受影响单位自己的回合末衰减，
 *   因此无论施法者速度高低，duration=1 的眩晕都恰好跳过目标 1 次行动、DOT/HOT 恰好结算 1 次；
 *   remainingTurns = 0 表示永久（直到战斗结束）。
 */
import { DOT_BUFF_TYPES, type BuffType } from '../types/enums.js';
import type { ActiveBuff, BattleUnitState } from './types.js';

const PERCENT_BUFF_TYPES: readonly BuffType[] = [
  'ATK_UP',
  'ATK_DOWN',
  'DEF_UP',
  'DEF_DOWN',
  'CRIT_UP',
  'CRIT_DOWN',
  'DODGE_UP',
  'DODGE_DOWN',
];
const CONTROL_BUFF_TYPES: readonly BuffType[] = ['STUN', 'SILENCE'];
const TICK_BUFF_TYPES: readonly BuffType[] = ['HEAL_OVER_TIME', ...DOT_BUFF_TYPES];
const POSITIVE_BUFF_TYPES: readonly BuffType[] = [
  'ATK_UP',
  'DEF_UP',
  'CRIT_UP',
  'DODGE_UP',
  'SHIELD',
  'RAGE_UP',
  'RAGE_BOOST',
  'HEAL_OVER_TIME',
];
const NEGATIVE_BUFF_TYPES: readonly BuffType[] = [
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
];
export type BuffPolarity = 'POSITIVE' | 'NEGATIVE';

export function getBuffPolarity(buffType: BuffType): BuffPolarity {
  return (POSITIVE_BUFF_TYPES as readonly string[]).includes(buffType)
    ? 'POSITIVE'
    : 'NEGATIVE';
}

export function isNegativeBuffType(buffType: BuffType): boolean {
  return (NEGATIVE_BUFF_TYPES as readonly string[]).includes(buffType);
}

export function isPositiveBuffType(buffType: BuffType): boolean {
  return (POSITIVE_BUFF_TYPES as readonly string[]).includes(buffType);
}

export function isDotBuffType(buffType: BuffType): boolean {
  return (DOT_BUFF_TYPES as readonly string[]).includes(buffType);
}

export function isHotBuffType(buffType: BuffType): boolean {
  return buffType === 'HEAL_OVER_TIME';
}

export function isControlBuffType(buffType: BuffType): boolean {
  return (CONTROL_BUFF_TYPES as readonly string[]).includes(buffType);
}

export function isPercentBuffType(buffType: BuffType): boolean {
  return (PERCENT_BUFF_TYPES as readonly string[]).includes(buffType);
}

export function isRageBuffType(buffType: BuffType): boolean {
  return buffType === 'RAGE_UP' || buffType === 'RAGE_BOOST' || buffType === 'RAGE_DOWN';
}

export function isTimedActiveBuff(buffType: BuffType): boolean {
  return buffType === 'SHIELD' || isPercentBuffType(buffType) || isControlBuffType(buffType) || isHotBuffType(buffType) || isDotBuffType(buffType);
}

/** 将技能表中的效果值转换为可执行的持续 Buff。 */
export function buildActiveBuff(
  buffType: BuffType,
  value: number,
  duration: number,
  sourceId: string,
  sourceAtk: number,
  sourceMaxHp: number,
  meta: Partial<
    Pick<ActiveBuff, 'id' | 'stacks' | 'maxStacks' | 'dispellable' | 'trigger' | 'sourceSpecialityId'>
  > = {},
): ActiveBuff {
  let shieldAmount = 0;
  let tickAmount = 0;
  if (buffType === 'SHIELD') {
    shieldAmount = Math.max(0, Math.floor(sourceMaxHp * value));
  } else if (isDotBuffType(buffType) || isHotBuffType(buffType)) {
    tickAmount = Math.max(0, Math.floor(sourceAtk * value));
  }
  const buff: ActiveBuff = {
    buffType,
    value: isControlBuffType(buffType) ? 0 : value,
    remainingTurns: Math.max(0, Math.floor(duration)),
    sourceId,
    shieldAmount,
    tickAmount,
  };
  if (meta.id !== undefined) buff.id = meta.id;
  if (meta.stacks !== undefined) buff.stacks = Math.max(1, Math.floor(meta.stacks));
  if (meta.maxStacks !== undefined) buff.maxStacks = Math.max(1, Math.floor(meta.maxStacks));
  if (meta.dispellable !== undefined) buff.dispellable = meta.dispellable;
  if (meta.trigger !== undefined) buff.trigger = meta.trigger;
  if (meta.sourceSpecialityId !== undefined) buff.sourceSpecialityId = meta.sourceSpecialityId;
  return buff;
}

function mergeDuration(existing: number, incoming: number): number {
  if (existing === 0 || incoming === 0) return 0;
  return Math.max(existing, incoming);
}

/**
 * 应用 Buff 到目标单位（原地修改 target.buffs）。
 * @returns 是否真的生效（例如 0 点护盾不生效）
 */
export function applyBuff(target: BattleUnitState, incoming: ActiveBuff): boolean {
  if (!target.alive) return false;
  const { buffType } = incoming;

  if (buffType === 'SHIELD') {
    if (incoming.shieldAmount <= 0) return false;
    if (incoming.id) {
      const same = target.buffs.find((buff) => buff.buffType === 'SHIELD' && buff.id === incoming.id);
      if (same) {
        same.shieldAmount += incoming.shieldAmount;
        same.remainingTurns = mergeDuration(same.remainingTurns, incoming.remainingTurns);
        if (incoming.stacks !== undefined) {
          same.stacks = Math.min(
            incoming.maxStacks ?? same.maxStacks ?? Number.MAX_SAFE_INTEGER,
            (same.stacks ?? 1) + Math.max(1, Math.floor(incoming.stacks)),
          );
        }
        return true;
      }
    }
    // 护盾可叠加，每个来源独立存在
    target.buffs.push({ ...incoming });
    return true;
  }

  const existing = target.buffs.find((buff) =>
    incoming.id ? buff.id === incoming.id : buff.buffType === buffType,
  );
  if (!existing) {
    target.buffs.push({ ...incoming });
    return true;
  }

  if (incoming.stacks !== undefined) {
    const maxStacks = incoming.maxStacks ?? existing.maxStacks ?? Number.MAX_SAFE_INTEGER;
    existing.stacks = Math.min(
      maxStacks,
      (existing.stacks ?? 1) + Math.max(1, Math.floor(incoming.stacks)),
    );
    if (existing.maxStacks === undefined && incoming.maxStacks !== undefined) {
      existing.maxStacks = incoming.maxStacks;
    }
    existing.remainingTurns = mergeDuration(existing.remainingTurns, incoming.remainingTurns);
    if (incoming.sourceId) existing.sourceId = incoming.sourceId;
    return true;
  }

  if (isControlBuffType(buffType)) {
    existing.remainingTurns = mergeDuration(existing.remainingTurns, incoming.remainingTurns);
    existing.value = 0;
    existing.sourceId = incoming.sourceId;
    return true;
  }

  if (isPercentBuffType(buffType)) {
    // 同类增减益取更强数值并刷新持续时间
    if (incoming.value > existing.value) {
      existing.value = incoming.value;
      existing.sourceId = incoming.sourceId;
    }
    existing.remainingTurns = mergeDuration(existing.remainingTurns, incoming.remainingTurns);
    return true;
  }

  if (isDotBuffType(buffType) || isHotBuffType(buffType)) {
    if (incoming.tickAmount > existing.tickAmount) {
      existing.tickAmount = incoming.tickAmount;
      existing.value = incoming.value;
      existing.sourceId = incoming.sourceId;
    }
    existing.remainingTurns = mergeDuration(existing.remainingTurns, incoming.remainingTurns);
    return true;
  }

  return false;
}

export function hasControl(target: BattleUnitState, buffType: 'STUN' | 'SILENCE'): boolean {
  return target.alive && target.buffs.some((buff) => buff.buffType === buffType);
}

/** 有效攻击力：基础攻击 × (1 + ATK_UP - ATK_DOWN)，同类不叠加。 */
export function getEffectiveAtk(unit: BattleUnitState): number {
  let pct = 0;
  for (const buff of unit.buffs) {
    const value = buff.value * (buff.stacks ?? 1);
    if (buff.buffType === 'ATK_UP') pct += value;
    else if (buff.buffType === 'ATK_DOWN') pct -= value;
  }
  return Math.max(0, unit.atk * Math.max(0, 1 + pct));
}

/** 有效防御力：基础防御 × (1 + DEF_UP - DEF_DOWN)。 */
export function getEffectiveDef(unit: BattleUnitState): number {
  let pct = 0;
  for (const buff of unit.buffs) {
    const value = buff.value * (buff.stacks ?? 1);
    if (buff.buffType === 'DEF_UP') pct += value;
    else if (buff.buffType === 'DEF_DOWN') pct -= value;
  }
  return Math.max(0, unit.def * Math.max(0, 1 + pct));
}

export function getEffectiveCritRate(unit: BattleUnitState): number {
  let delta = 0;
  for (const buff of unit.buffs) {
    const value = buff.value * (buff.stacks ?? 1);
    if (buff.buffType === 'CRIT_UP') delta += value;
    else if (buff.buffType === 'CRIT_DOWN') delta -= value;
  }
  return Math.min(1, Math.max(0, unit.critRate + delta));
}

export function getEffectiveDodgeRate(unit: BattleUnitState): number {
  let delta = 0;
  for (const buff of unit.buffs) {
    const value = buff.value * (buff.stacks ?? 1);
    if (buff.buffType === 'DODGE_UP') delta += value;
    else if (buff.buffType === 'DODGE_DOWN') delta -= value;
  }
  return Math.min(1, Math.max(0, unit.dodgeRate + delta));
}

export function getEffectiveBlockRate(unit: BattleUnitState): number {
  return Math.min(1, Math.max(0, unit.blockRate));
}

export function getTotalShield(unit: BattleUnitState): number {
  return unit.buffs.reduce((sum, buff) => sum + (buff.buffType === 'SHIELD' ? buff.shieldAmount : 0), 0);
}

/**
 * 护盾吸收 + 生命扣减 + 阵亡判定。原地修改单位状态。
 * @param amount 护盾结算前的最终伤害（整数，>=1）
 */
export function absorbAndApplyDamage(
  target: BattleUnitState,
  amount: number,
): { hpDamage: number; shieldAbsorbed: number; killed: boolean } {
  let remaining = Math.max(0, Math.floor(amount));
  let shieldAbsorbed = 0;

  for (const buff of target.buffs) {
    if (buff.buffType !== 'SHIELD' || buff.shieldAmount <= 0 || remaining <= 0) continue;
    const absorbed = Math.min(buff.shieldAmount, remaining);
    buff.shieldAmount -= absorbed;
    shieldAbsorbed += absorbed;
    remaining -= absorbed;
  }
  if (shieldAbsorbed > 0) {
    target.buffs = target.buffs.filter((buff) => buff.buffType !== 'SHIELD' || buff.shieldAmount > 0);
  }

  let hpDamage = Math.min(target.hp, remaining);
  // WP10「英雄意志」：每场一次致命伤害保底 1 HP（消耗后失效）。
  if (target.hp - hpDamage <= 0 && target.fatalGuardOnce && !target.fatalGuardUsed) {
    target.fatalGuardUsed = true;
    hpDamage = Math.max(0, target.hp - 1);
    target.hp = 1;
    target.alive = true;
    return { hpDamage, shieldAbsorbed, killed: false };
  }
  target.hp -= hpDamage;
  const killed = target.hp <= 0;
  if (killed) {
    target.hp = 0;
    target.alive = false;
  }
  return { hpDamage, shieldAbsorbed, killed };
}

export interface BuffTickResult {
  kind: 'DOT' | 'HOT';
  buff: ActiveBuff;
  amount: number;
  hpAfter: number;
  killed: boolean;
}

/**
 * 回合初结算目标身上的 DOT / HOT（按 buffs 顺序依次进行）。
 * DOT 扣血可致死；死亡后停止后续结算；HOT 不会超过最大生命。
 */
export function resolveTurnStartTicks(target: BattleUnitState): BuffTickResult[] {
  const ticks: BuffTickResult[] = [];
  if (!target.alive) return ticks;

  for (const buff of target.buffs) {
    if (!target.alive) break;
    if (buff.trigger !== undefined && buff.trigger !== 'TURN_START') continue;
    if (isDotBuffType(buff.buffType)) {
      const tick = buff.tickAmount * (buff.stacks ?? 1);
      const amount = Math.min(target.hp, Math.max(0, Math.floor(tick)));
      if (amount <= 0) continue;
      target.hp -= amount;
      const killed = target.hp <= 0;
      if (killed) {
        target.hp = 0;
        target.alive = false;
      }
      ticks.push({ kind: 'DOT', buff, amount, hpAfter: target.hp, killed });
    } else if (isHotBuffType(buff.buffType)) {
      const tick = buff.tickAmount * (buff.stacks ?? 1);
      const amount = Math.min(target.maxHp - target.hp, Math.max(0, Math.floor(tick)));
      if (amount <= 0) continue;
      target.hp += amount;
      ticks.push({ kind: 'HOT', buff, amount, hpAfter: target.hp, killed: false });
    }
  }
  return ticks;
}

/**
 * 受影响单位自身回合结束时衰减：所有剩余回合数 > 0 的 Buff 递减 1。
 * 这样持续时间按“目标实际经历的回合”计数，不受行动速度顺序影响：
 * - 敌方在目标行动前/后施加的 STUN(1) 都会让目标恰好跳过 1 次行动；
 * - DOT/HOT(duration=N) 都会在目标接下来的 N 个回合开始时各结算一次；
 * - 友方增益(duration=N) 让目标接下来的 N 次行动享受加成。
 *
 * `graceBuffs` 是引擎内部的本回合自施法宽限集合：单位在自己回合内刚刚施加给
 * 自己的正向/持续 Buff 不在当回合末立即扣 1，保证 duration=N 的自增益真正覆盖
 * 之后的 N 个自身回合（只宽限一次，下次自身回合末正常衰减）。
 * 永久 Buff（remainingTurns=0）不受影响。
 * @returns 本回合到期的 Buff 列表（已从 target.buffs 移除）
 */
export function expireTurnBuffs(target: BattleUnitState, graceBuffs?: WeakSet<ActiveBuff>): ActiveBuff[] {
  const expired: ActiveBuff[] = [];
  const kept: ActiveBuff[] = [];
  for (const buff of target.buffs) {
    if (buff.remainingTurns > 0) {
      if (graceBuffs?.delete(buff)) {
        kept.push(buff);
        continue;
      }
      buff.remainingTurns -= 1;
      if (buff.remainingTurns === 0) {
        expired.push(buff);
        continue;
      }
    }
    kept.push(buff);
  }
  target.buffs = kept;
  return expired;
}

export type BuffApplyOutcome = 'APPLIED' | 'STACKED' | 'REFRESHED' | 'IMMUNE' | 'REJECTED';

export interface BuffApplyLifecycleResult {
  applied: boolean;
  outcome: BuffApplyOutcome;
  buff?: ActiveBuff;
}

/** 扩展 Buff 生命周期：先判免疫/驱散保护，再复用原 applyBuff 合并规则。 */
export function applyBuffLifecycle(
  target: BattleUnitState,
  incoming: ActiveBuff,
  options: { immunities?: readonly string[]; maxStacks?: number } = {},
): BuffApplyLifecycleResult {
  if (!target.alive) return { applied: false, outcome: 'REJECTED' };
  if (isImmuneToBuff(incoming.buffType, options.immunities)) {
    return { applied: false, outcome: 'IMMUNE' };
  }
  const before = target.buffs.find((buff) =>
    incoming.id ? buff.id === incoming.id : buff.buffType === incoming.buffType,
  );
  const beforeStacks = before ? (before.stacks ?? 1) : undefined;
  const normalized: ActiveBuff = { ...incoming };
  if (options.maxStacks !== undefined) {
    normalized.maxStacks = Math.max(1, Math.floor(options.maxStacks));
    normalized.stacks = Math.min(
      normalized.maxStacks,
      Math.max(1, Math.floor(normalized.stacks ?? 1)),
    );
  }
  const applied = applyBuff(target, normalized);
  if (!applied) return { applied: false, outcome: 'REJECTED' };
  const after = target.buffs.find((buff) =>
    normalized.id ? buff.id === normalized.id : buff.buffType === normalized.buffType,
  );
  if (!before) return { applied: true, outcome: 'APPLIED', ...(after ? { buff: after } : {}) };
  if (beforeStacks !== undefined && (after?.stacks ?? 1) > beforeStacks) {
    return { applied: true, outcome: 'STACKED', ...(after ? { buff: after } : {}) };
  }
  return { applied: true, outcome: 'REFRESHED', ...(after ? { buff: after } : {}) };
}

export function isImmuneToBuff(
  buffType: BuffType,
  immunities: readonly string[] | undefined,
): boolean {
  if (!immunities || immunities.length === 0) return false;
  const set = new Set(immunities);
  if (set.has(buffType)) return true;
  if (isControlBuffType(buffType) && set.has('CONTROL')) return true;
  if (isDotBuffType(buffType) && (set.has('DOT') || set.has('POISON'))) return true;
  if (buffType === 'RAGE_DOWN' && set.has('RAGE_DOWN')) return true;
  if (buffType === 'STUN' && set.has('STUN')) return true;
  if (buffType === 'SILENCE' && set.has('SILENCE')) return true;
  return false;
}

export interface DispelBuffOptions {
  polarity?: 'POSITIVE' | 'NEGATIVE' | 'ALL';
  maxCount?: number;
  immunities?: readonly string[];
  includeUndispellable?: boolean;
}

/**
 * 驱散/净化：默认移除全部可驱散 Buff；可按正负极性、最大数量与免疫标签过滤。
 * `dispellable === false` 的 Buff 默认保留（除非显式 includeUndispellable）。
 */
export function dispelBuffs(
  target: BattleUnitState,
  options: DispelBuffOptions = {},
): ActiveBuff[] {
  if (!target.alive) return [];
  if (options.immunities?.includes('DISPEL')) return [];
  const polarity = options.polarity ?? 'ALL';
  const maxCount = options.maxCount ?? Number.POSITIVE_INFINITY;
  const removed: ActiveBuff[] = [];
  const kept: ActiveBuff[] = [];
  for (const buff of target.buffs) {
    const polarityMatch =
      polarity === 'ALL' || getBuffPolarity(buff.buffType) === polarity;
    const protectedByFlag = buff.dispellable === false && !options.includeUndispellable;
    const protectedByImmunity = isImmuneToBuff(buff.buffType, options.immunities);
    if (
      removed.length < maxCount &&
      polarityMatch &&
      !protectedByFlag &&
      !protectedByImmunity
    ) {
      removed.push(buff);
    } else {
      kept.push(buff);
    }
  }
  target.buffs = kept;
  return removed;
}

export function shouldTriggerBuff(
  buff: ActiveBuff,
  phase: NonNullable<ActiveBuff['trigger']>,
): boolean {
  return buff.trigger === undefined || buff.trigger === phase;
}
