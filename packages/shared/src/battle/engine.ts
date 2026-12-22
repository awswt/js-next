/**
 * 九宫格怒气回合制战斗引擎 — 纯函数、零 I/O、100% 确定性。
 *
 * 同一输入 + 同一 seed → 字节级一致的 BattleReport（不依赖 Math.random / Date / 全局状态）。
 * 详细规则见 IMPLEMENTATION_PLAN.md 2.1 与 DESIGN.md。
 */
import { createSeededRng, type SeededRng } from '../math/prng.js';
import type { SkillEffect } from '../schemas/tables.schema.js';
import {
  BLOCK_DAMAGE_MULTIPLIER,
  DAMAGE_VARIANCE_MAX,
  DAMAGE_VARIANCE_MIN,
  DEFENSE_DAMAGE_FACTOR,
  DEFAULT_MAX_RAGE,
  DEFAULT_MAX_ROUNDS,
  ENGINE_VERSION,
  RAGE_ON_HIT_TAKEN,
  RAGE_ON_NORMAL_ATTACK_HIT,
  ULTIMATE_RAGE_THRESHOLD,
  BattleInputSchema,
  BattleReportSchema,
  type ActiveBuff,
  type BattleEvent,
  type BattleInput,
  type BattleMode,
  type BattleOutcomeReason,
  type BattleReport,
  type BattleRoundFrame,
  type BattleSide,
  type BattleSkill,
  type BattleSpiritBeastSnapshot,
  type BattleSpiritSkill,
  type BattleSummary,
  type BattleUnitResult,
  type BattleUnitSnapshot,
  type BattleUnitState,
  type SpiritActionFrame,
  type TurnActionFrame,
} from './types.js';
import {
  applyBuff,
  buildActiveBuff,
  expireTurnBuffs,
  getEffectiveAtk,
  getEffectiveBlockRate,
  getEffectiveCritRate,
  getEffectiveDef,
  getEffectiveDodgeRate,
  absorbAndApplyDamage,
  hasControl,
  isRageBuffType,
  resolveTurnStartTicks,
} from './buffs.js';
import { selectTargets } from './targeting.js';

export { DEFAULT_MAX_ROUNDS, DEFAULT_MAX_RAGE };

/**
 * 纯数据结构深拷贝（不依赖 DOM/Node 的 structuredClone 全局类型）。
 * 战斗输入与事件都是 JSON 风格纯数据；克隆保证配置表冻结对象不被修改、引擎零副作用。
 */
function clonePlain<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => clonePlain(item)) as T;
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      out[key] = clonePlain(child);
    }
    return out as T;
  }
  return value;
}

function normalizeUnit(snapshot: BattleUnitSnapshot, maxRage: number): BattleUnitState {
  return {
    id: snapshot.id,
    side: snapshot.side,
    slot: snapshot.slot,
    ...(snapshot.templateId !== undefined ? { templateId: snapshot.templateId } : {}),
    name: snapshot.name ?? snapshot.id,
    maxHp: snapshot.maxHp,
    hp: snapshot.maxHp,
    atk: snapshot.atk,
    def: snapshot.def ?? 0,
    speed: snapshot.speed,
    critRate: snapshot.critRate ?? 0,
    critDamage: snapshot.critDamage ?? 1.5,
    blockRate: snapshot.blockRate ?? 0,
    dodgeRate: snapshot.dodgeRate ?? 0,
    dmgBonus: snapshot.dmgBonus ?? 0,
    dmgReduction: Math.min(0.95, Math.max(0, snapshot.dmgReduction ?? 0)),
    initRage: Math.min(maxRage, Math.max(0, snapshot.initRage ?? 0)),
    rage: Math.min(maxRage, Math.max(0, snapshot.initRage ?? 0)),
    alive: true,
    buffs: [],
    normalSkill: clonePlain(snapshot.normalSkill),
    ...(snapshot.ultimateSkill ? { ultimateSkill: clonePlain(snapshot.ultimateSkill) } : {}),
    passiveSkills: (snapshot.passiveSkills ?? []).map((skill) => clonePlain(skill)),
  };
}

function totalSpeed(units: readonly BattleUnitState[], side: BattleSide): number {
  return units.filter((unit) => unit.side === side).reduce((sum, unit) => sum + unit.speed, 0);
}

/* -------------------------------------------------------------------------- */
/* WP3 灵兽开场技能（回合开始、先于武将行动）                                    */
/* -------------------------------------------------------------------------- */

/** 灵兽基础攻击：仅由等级派生，保证战报 100% 可复现。 */
export function spiritBattleAttack(level: number): number {
  return 300 + Math.max(1, Math.floor(level)) * 20;
}

/** 灵兽基础生命：用于护盾/治疗类技能换算。 */
export function spiritBattleMaxHp(level: number): number {
  return 4000 + Math.max(1, Math.floor(level)) * 80;
}

interface SpiritResolutionContext {
  units: BattleUnitState[];
  rng: SeededRng;
  maxRage: number;
  totals: Record<BattleSide, number>;
}

function bySlotThenId(a: BattleUnitState, b: BattleUnitState): number {
  if (a.slot !== b.slot) return a.slot - b.slot;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function selectSpiritTargets(skill: BattleSpiritSkill, side: BattleSide, units: readonly BattleUnitState[]): BattleUnitState[] {
  const allies = units.filter((unit) => unit.alive && unit.side === side).sort(bySlotThenId);
  const enemies = units.filter((unit) => unit.alive && unit.side !== side).sort(bySlotThenId);
  switch (skill.target) {
    case 'ALL_ENEMY':
      return enemies;
    case 'ALL_ALLY':
      return allies;
    case 'FRONT_ROW_ENEMY': {
      if (enemies.length === 0) return [];
      const minRank = Math.min(...enemies.map((unit) => Math.floor(unit.slot / 3)));
      return enemies.filter((unit) => Math.floor(unit.slot / 3) === minRank);
    }
    case 'SINGLE_ENEMY':
      return enemies.length > 0 ? [enemies[0]!] : [];
    case 'SINGLE_ALLY': {
      if (allies.length === 0) return [];
      const sorted = [...allies].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || bySlotThenId(a, b));
      return [sorted[0]!];
    }
    case 'SELF':
      return allies.slice(0, 1);
    default:
      return [];
  }
}

/** 过滤超出灵格总消耗上限的技能槽；保留原 0..4 槽位下标用于轮换记录。 */
function selectCastableSpiritSlots(
  beast: BattleSpiritBeastSnapshot,
): Array<{ skill: BattleSpiritSkill; slotIndex: number }> {
  const out: Array<{ skill: BattleSpiritSkill; slotIndex: number }> = [];
  let totalCost = 0;
  beast.skills.slice(0, 5).forEach((skill, slotIndex) => {
    if (beast.maxEnergyCost !== undefined && totalCost + skill.cost > beast.maxEnergyCost) return;
    totalCost += skill.cost;
    out.push({ skill, slotIndex });
  });
  return out;
}

function sideOfSourceId(sourceId: string, units: readonly BattleUnitState[]): BattleSide | null {
  const unit = units.find((candidate) => candidate.id === sourceId);
  if (unit) return unit.side;
  if (sourceId.startsWith('spirit:PLAYER:')) return 'PLAYER';
  if (sourceId.startsWith('spirit:ENEMY:')) return 'ENEMY';
  return null;
}

function resolveSpiritCast(
  side: BattleSide,
  beast: BattleSpiritBeastSnapshot,
  slotIndex: number,
  skill: BattleSpiritSkill,
  ctx: SpiritResolutionContext,
): SpiritActionFrame {
  const spiritId = `spirit:${side}:${beast.id}`;
  const spiritAtk = spiritBattleAttack(beast.level);
  const spiritHp = spiritBattleMaxHp(beast.level);
  const events: BattleEvent[] = [];
  const targets = selectSpiritTargets(skill, side, ctx.units);
  const targetIds = targets.map((target) => target.id);

  for (const target of targets) {
    if (!target.alive) continue;
    if (skill.damageKind === 'HEAL') {
      const amount = Math.max(0, Math.round(skill.flat + skill.perLevel * beast.level));
      const actual = Math.min(target.maxHp - target.hp, amount);
      if (actual > 0) {
        target.hp += actual;
        events.push({ kind: 'HEAL', sourceId: spiritId, targetId: target.id, amount: actual, hpAfter: target.hp });
      }
    } else if (skill.damageKind !== 'NONE') {
      let base = skill.flat + skill.perLevel * beast.level + skill.attackRatio * spiritAtk;
      if (skill.damageKind === 'PHYSICAL' || skill.damageKind === 'MAGICAL') {
        base = Math.max(1, base - getEffectiveDef(target) * DEFENSE_DAMAGE_FACTOR);
      }
      const amount = Math.max(1, Math.floor(base * ctx.rng.range(DAMAGE_VARIANCE_MIN, DAMAGE_VARIANCE_MAX)));
      const { hpDamage, shieldAbsorbed, killed } = absorbAndApplyDamage(target, amount);
      events.push({
        kind: 'DAMAGE',
        sourceId: spiritId,
        targetId: target.id,
        amount,
        hpDamage,
        shieldAbsorbed,
        critical: false,
        blocked: false,
        killed,
        hpAfter: target.hp,
      });
      ctx.totals[side] += amount;
    }

    if (skill.buffType && target.alive) {
      const value = skill.buffValue ?? 0;
      if (skill.buffType === 'RAGE_DOWN') {
        changeRage(target, -Math.abs(value), 'SKILL', events, ctx.maxRage);
      } else if (skill.buffType === 'RAGE_UP' || skill.buffType === 'RAGE_BOOST') {
        changeRage(target, Math.max(0, value), 'SKILL', events, ctx.maxRage);
      } else {
        const chance = skill.buffChance ?? 1;
        const rolled = chance >= 1 ? true : chance <= 0 ? false : ctx.rng.chance(chance);
        if (rolled) {
          const buff = buildActiveBuff(
            skill.buffType,
            value,
            skill.buffDuration ?? 2,
            spiritId,
            spiritAtk,
            spiritHp,
          );
          if (applyBuff(target, buff)) {
            events.push({
              kind: 'BUFF_APPLIED',
              sourceId: spiritId,
              targetId: target.id,
              buffType: buff.buffType,
              value: buff.value,
              duration: buff.remainingTurns,
            });
          }
        }
      }
    }
  }

  if (skill.rageDelta && skill.rageDelta !== 0) {
    const targetsEnemySide =
      skill.target === 'ALL_ENEMY' || skill.target === 'FRONT_ROW_ENEMY' || skill.target === 'SINGLE_ENEMY';
    const rageTargets = ctx.units
      .filter((unit) => unit.alive && (targetsEnemySide ? unit.side !== side : unit.side === side))
      .sort(bySlotThenId);
    for (const unit of rageTargets) {
      changeRage(unit, skill.rageDelta, 'SKILL', events, ctx.maxRage);
    }
  }

  return {
    spiritId,
    side,
    beastId: beast.beastId ?? 1,
    beastName: beast.name,
    slotIndex,
    skillId: skill.id,
    originalSkillId: skill.skillId,
    skillName: skill.name,
    skillType: skill.skillType,
    targetIds,
    events,
  };
}

/** 未显式指定先手时的确定性规则：总速度高者先手；同速 PVE 玩家先手 / PVP 由 seed 低位公平掷币。 */
function decideFirstMover(input: BattleInput, units: readonly BattleUnitState[]): BattleSide {
  const playerSpeed = totalSpeed(units, 'PLAYER');
  const enemySpeed = totalSpeed(units, 'ENEMY');
  if (playerSpeed !== enemySpeed) return playerSpeed > enemySpeed ? 'PLAYER' : 'ENEMY';
  if (input.mode === 'PVE') return 'PLAYER';
  return (input.seed & 1) === 0 ? 'PLAYER' : 'ENEMY';
}

function sideAlive(units: readonly BattleUnitState[], side: BattleSide): boolean {
  return units.some((unit) => unit.side === side && unit.alive);
}

function battleIsOver(units: readonly BattleUnitState[]): boolean {
  return !sideAlive(units, 'PLAYER') || !sideAlive(units, 'ENEMY');
}

function cloneEvent(event: BattleEvent): BattleEvent {
  return clonePlain(event);
}

/* -------------------------------------------------------------------------- */
/* 怒气与 Buff 应用                                                            */
/* -------------------------------------------------------------------------- */

function changeRage(
  unit: BattleUnitState,
  delta: number,
  reason: 'NORMAL_ATTACK' | 'HIT_TAKEN' | 'SKILL' | 'ULTIMATE_COST',
  events: BattleEvent[],
  maxRage: number,
): void {
  if (!unit.alive) return;
  const before = unit.rage;
  unit.rage = Math.min(maxRage, Math.max(0, before + delta));
  const actual = unit.rage - before;
  if (actual !== 0) {
    events.push({ kind: 'RAGE_CHANGED', targetId: unit.id, amount: actual, rageAfter: unit.rage, reason });
  }
}

function applyEffectToUnit(
  source: BattleUnitState,
  target: BattleUnitState,
  effect: SkillEffect,
  events: BattleEvent[],
  maxRage: number,
  durationOverride?: number,
  graceBuffs?: WeakSet<ActiveBuff>,
): void {
  if (!target.alive) return;
  if (effect.chance < 1 && effect.chance <= 0) return;

  if (isRageBuffType(effect.buffType)) {
    if (effect.buffType === 'RAGE_DOWN') {
      changeRage(target, -Math.abs(effect.value), 'SKILL', events, maxRage);
    } else {
      changeRage(target, Math.max(0, effect.value), 'SKILL', events, maxRage);
    }
    return;
  }

  const duration = durationOverride ?? effect.duration;
  const buff = buildActiveBuff(
    effect.buffType,
    effect.value,
    duration,
    source.id,
    getEffectiveAtk(source),
    source.maxHp,
  );
  if (applyBuff(target, buff)) {
    // 自身回合内施加给自己的限时 Buff：标记一次宽限，本回合末不衰减。
    if (graceBuffs && target.id === source.id && buff.remainingTurns > 0) {
      const applied =
        buff.buffType === 'SHIELD'
          ? target.buffs[target.buffs.length - 1]
          : target.buffs.find((item) => item.buffType === buff.buffType);
      if (applied) graceBuffs.add(applied);
    }
    events.push({
      kind: 'BUFF_APPLIED',
      sourceId: source.id,
      targetId: target.id,
      buffType: buff.buffType,
      value: buff.value,
      duration: buff.remainingTurns,
    });
  }
}

/** 可被效果选中的目标群：SELF=施法者，ALLY=施法者阵营存活友方，ENEMY=当前技能目标。 */
function resolveEffectTargets(
  source: BattleUnitState,
  primaryTarget: BattleUnitState,
  effectTarget: SkillEffect['target'],
  units: readonly BattleUnitState[],
): BattleUnitState[] {
  if (effectTarget === 'SELF') return source.alive ? [source] : [];
  if (effectTarget === 'ALLY') {
    return units.filter((unit) => unit.side === source.side && unit.alive).sort((a, b) => a.slot - b.slot);
  }
  return primaryTarget.alive ? [primaryTarget] : [];
}

function applySkillEffects(
  source: BattleUnitState,
  primaryTarget: BattleUnitState,
  skill: BattleSkill,
  units: readonly BattleUnitState[],
  events: BattleEvent[],
  rng: SeededRng,
  maxRage: number,
  durationOverride?: number,
  targetFilter: 'ENEMY_ONLY' | 'NON_ENEMY_ONLY' | 'ALL' = 'ALL',
  graceBuffs?: WeakSet<ActiveBuff>,
): void {
  for (const effect of skill.effects ?? []) {
    if (!source.alive) break;
    if (targetFilter === 'ENEMY_ONLY' && effect.target !== 'ENEMY') continue;
    if (targetFilter === 'NON_ENEMY_ONLY' && effect.target === 'ENEMY') continue;
    const possible = resolveEffectTargets(source, primaryTarget, effect.target, units);
    for (const target of possible) {
      if (!target.alive) continue;
      // chance=0 不消耗随机数；chance>=1 直接命中；其余按种子 RNG 掷骰
      const rolled = effect.chance >= 1 ? true : effect.chance <= 0 ? false : rng.chance(effect.chance);
      if (!rolled) continue;
      applyEffectToUnit(source, target, effect, events, maxRage, durationOverride, graceBuffs);
    }
  }
}

/** 开局被动：按输入单位顺序、技能顺序、目标 slot 升序结算；被动持续效果视为永久（remainingTurns=0）。 */
function applyPassives(
  units: readonly BattleUnitState[],
  rng: SeededRng,
  maxRage: number,
  setupEvents: BattleEvent[],
): void {
  for (const unit of units) {
    if (!unit.alive) continue;
    for (const skill of unit.passiveSkills) {
      if (skill.type !== 'PASSIVE') continue;
      for (const effect of skill.effects ?? []) {
        if (!unit.alive) break;
        const possible = resolveEffectTargets(unit, unit, effect.target, units);
        for (const target of possible) {
          if (!target.alive) continue;
          const rolled = effect.chance >= 1 ? true : effect.chance <= 0 ? false : rng.chance(effect.chance);
          if (!rolled) continue;
          applyEffectToUnit(unit, target, effect, setupEvents, maxRage, 0);
        }
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/* 单次技能命中结算                                                            */
/* -------------------------------------------------------------------------- */

interface SkillResolutionContext {
  units: readonly BattleUnitState[];
  events: BattleEvent[];
  rng: SeededRng;
  maxRage: number;
  totals: Record<BattleSide, number>;
  graceBuffs: WeakSet<ActiveBuff>;
}

/**
 * 对单个目标结算一次技能。
 * 伤害流水线（严格按序）：闪避 → 基础伤害 max(1, atk*mult - def*defFactor) → 增伤/免伤
 * → 暴击 → 格挡 → 浮动 0.95~1.05 → 向下取整并最小 1 → 护盾吸收 → 生命扣减 → 阵亡判定。
 * @returns 是否命中（闪避返回 false；治疗/纯效果技能返回 true）
 */
function resolveOnTarget(
  source: BattleUnitState,
  target: BattleUnitState,
  skill: BattleSkill,
  ctx: SkillResolutionContext,
): boolean {
  if (!target.alive) return false;

  if (skill.damageType === 'PHYSICAL' || skill.damageType === 'MAGICAL') {
    // 1) 闪避判定（未命中不触发后续任何伤害、怒气或附带效果）
    if (ctx.rng.chance(getEffectiveDodgeRate(target))) {
      ctx.events.push({ kind: 'DODGE', sourceId: source.id, targetId: target.id });
      return false;
    }

    // 2) 基础伤害（先应用攻防增减益，再计算 defFactor=0.5）
    const rawBase = getEffectiveAtk(source) * skill.multiplier - getEffectiveDef(target) * DEFENSE_DAMAGE_FACTOR;
    let damage = Math.max(1, rawBase);

    // 3) 增伤 / 免伤（DESIGN.md 3.3：同一乘区内按 (1 + 增伤% - 免伤%) 合并计算）
    damage *= Math.max(0, 1 + source.dmgBonus - target.dmgReduction);

    // 4) 暴击（默认 1.5x，可快照覆盖）
    const critical = ctx.rng.chance(getEffectiveCritRate(source));
    if (critical) damage *= Math.max(1, source.critDamage);

    // 5) 格挡（50% 减伤）
    const blocked = ctx.rng.chance(getEffectiveBlockRate(target));
    if (blocked) damage *= BLOCK_DAMAGE_MULTIPLIER;

    // 6) 随机浮动（由种子 RNG 决定）
    damage *= ctx.rng.range(DAMAGE_VARIANCE_MIN, DAMAGE_VARIANCE_MAX);

    // 7) 最终伤害取整，最小 1 点
    const finalAmount = Math.max(1, Math.floor(damage));

    // 8) 护盾吸收 → 生命扣减 → 阵亡判定
    const { hpDamage, shieldAbsorbed, killed } = absorbAndApplyDamage(target, finalAmount);
    ctx.events.push({
      kind: 'DAMAGE',
      sourceId: source.id,
      targetId: target.id,
      amount: finalAmount,
      hpDamage,
      shieldAbsorbed,
      critical,
      blocked,
      killed,
      hpAfter: target.hp,
    });
    ctx.totals[source.side] += finalAmount;

    // 9) 受击回怒 +25（存活才记录）
    if (target.alive) {
      changeRage(target, RAGE_ON_HIT_TAKEN, 'HIT_TAKEN', ctx.events, ctx.maxRage);
    }
  } else if (skill.damageType === 'HEAL') {
    const healAmount = Math.max(
      0,
      Math.round(getEffectiveAtk(source) * skill.multiplier * Math.max(0, 1 + source.dmgBonus)),
    );
    const actualHeal = Math.min(target.maxHp - target.hp, healAmount);
    if (actualHeal > 0) {
      target.hp += actualHeal;
      ctx.events.push({ kind: 'HEAL', sourceId: source.id, targetId: target.id, amount: actualHeal, hpAfter: target.hp });
    }
  }

  // 10) 对命中目标施加的敌方 Debuff（即使主要目标已阵亡，SELF / ALLY 效果仍在技能结算末尾统一生效）
  applySkillEffects(
    source,
    target,
    skill,
    ctx.units,
    ctx.events,
    ctx.rng,
    ctx.maxRage,
    undefined,
    'ENEMY_ONLY',
    ctx.graceBuffs,
  );
  return true;
}

/* -------------------------------------------------------------------------- */
/* 单位回合行动                                                                */
/* -------------------------------------------------------------------------- */

function performTurn(
  actor: BattleUnitState,
  ctx: SkillResolutionContext,
): TurnActionFrame {
  const events: BattleEvent[] = [];
  const turnCtx: SkillResolutionContext = { ...ctx, events };

  // 回合初 DOT / HOT 跳字
  const ticks = resolveTurnStartTicks(actor);
  for (const tick of ticks) {
    if (tick.kind === 'DOT') {
      events.push({
        kind: 'DOT',
        sourceId: tick.buff.sourceId,
        targetId: actor.id,
        buffType: tick.buff.buffType as Extract<BattleEvent, { kind: 'DOT' }>['buffType'],
        amount: tick.amount,
        hpAfter: tick.hpAfter,
        killed: tick.killed,
      });
      const sourceUnit = ctx.units.find((unit) => unit.id === tick.buff.sourceId);
      if (sourceUnit) ctx.totals[sourceUnit.side] += tick.amount;
      else {
        const sourceSide = sideOfSourceId(tick.buff.sourceId, ctx.units);
        if (sourceSide) ctx.totals[sourceSide] += tick.amount;
      }
    } else {
      events.push({
        kind: 'HOT',
        sourceId: tick.buff.sourceId,
        targetId: actor.id,
        amount: tick.amount,
        hpAfter: tick.hpAfter,
      });
    }
  }

  // DOT 致死后不再行动
  if (!actor.alive) {
    return {
      actorId: actor.id,
      actorSide: actor.side,
      actorSlot: actor.slot,
      actionType: 'DEFEATED_BY_DOT',
      skillId: null,
      skillName: null,
      targetIds: [],
      events,
      actorHpAfter: actor.hp,
      actorRageAfter: actor.rage,
    };
  }

  // 眩晕：跳过本次行动（DOT/HOT 已结算）
  if (hasControl(actor, 'STUN')) {
    events.push({ kind: 'STUN_SKIPPED', actorId: actor.id });
    return {
      actorId: actor.id,
      actorSide: actor.side,
      actorSlot: actor.slot,
      actionType: 'STUN_SKIP',
      skillId: null,
      skillName: null,
      targetIds: [],
      events,
      actorHpAfter: actor.hp,
      actorRageAfter: actor.rage,
    };
  }

  // 满 100 怒气且未被沉默 → 消耗怒气释放绝技；否则普攻
  const canUltimate =
    actor.ultimateSkill !== undefined &&
    actor.rage >= ULTIMATE_RAGE_THRESHOLD &&
    !hasControl(actor, 'SILENCE');

  let actionType: 'NORMAL_ATTACK' | 'ULTIMATE_SKILL' = 'NORMAL_ATTACK';
  let skill: BattleSkill = actor.normalSkill;

  if (canUltimate && actor.ultimateSkill) {
    actionType = 'ULTIMATE_SKILL';
    skill = actor.ultimateSkill;
    // DESIGN.md 3.3：行动时怒气 >= 100 自动消耗全部怒气释放绝技。
    // 默认 maxRage=100 时等价于扣除 100；若输入显式放大 maxRage，则同样清空当前怒气。
    changeRage(actor, -actor.rage, 'ULTIMATE_COST', events, ctx.maxRage);
  }

  const targets = selectTargets(ctx.units, actor.id, skill.range, skill.maxTargets);
  const targetIds = targets.map((target) => target.id);
  let anyHit = false;

  for (const target of targets) {
    if (!actor.alive) break;
    if (!target.alive) continue;
    if (resolveOnTarget(actor, target, skill, turnCtx)) anyHit = true;
  }

  // SELF / ALLY 附带效果每个技能动作只结算一次，避免群攻技能按命中数重复叠盾或重复记录。
  if (actor.alive) {
    applySkillEffects(
      actor,
      actor,
      skill,
      ctx.units,
      events,
      ctx.rng,
      ctx.maxRage,
      undefined,
      'NON_ENEMY_ONLY',
      ctx.graceBuffs,
    );
  }

  if (anyHit) {
    if (actionType === 'NORMAL_ATTACK') {
      const gain = skill.rageGainOnHit ?? RAGE_ON_NORMAL_ATTACK_HIT;
      if (gain > 0) changeRage(actor, gain, 'NORMAL_ATTACK', events, ctx.maxRage);
    } else if ((skill.rageGainOnHit ?? 0) > 0) {
      changeRage(actor, skill.rageGainOnHit ?? 0, 'SKILL', events, ctx.maxRage);
    }
  }

  return {
    actorId: actor.id,
    actorSide: actor.side,
    actorSlot: actor.slot,
    actionType,
    skillId: skill.id,
    skillName: skill.name ?? skill.id,
    targetIds,
    events,
    actorHpAfter: actor.hp,
    actorRageAfter: actor.rage,
  };
}

/* -------------------------------------------------------------------------- */
/* 超时裁决与总结                                                              */
/* -------------------------------------------------------------------------- */

function sumHp(units: readonly BattleUnitState[], side: BattleSide): number {
  return units.filter((unit) => unit.side === side).reduce((sum, unit) => sum + unit.hp, 0);
}

function sumMaxHp(units: readonly BattleUnitState[], side: BattleSide): number {
  return units.filter((unit) => unit.side === side).reduce((sum, unit) => sum + unit.maxHp, 0);
}

function hpPercentage(units: readonly BattleUnitState[], side: BattleSide): number {
  const maxHp = sumMaxHp(units, side);
  if (maxHp <= 0) return 0;
  return (sumHp(units, side) / maxHp) * 100;
}

function decideTimeoutPVP(
  units: readonly BattleUnitState[],
  totals: Record<BattleSide, number>,
  firstMover: BattleSide,
): { winnerSide: BattleSide; reason: BattleOutcomeReason } {
  const playerAlive = units.filter((unit) => unit.side === 'PLAYER' && unit.alive).length;
  const enemyAlive = units.filter((unit) => unit.side === 'ENEMY' && unit.alive).length;

  // 1) 存活人数
  if (playerAlive !== enemyAlive) {
    return { winnerSide: playerAlive > enemyAlive ? 'PLAYER' : 'ENEMY', reason: 'PVP_TIMEOUT_SURVIVORS' };
  }
  // 2) 剩余总血量百分比
  const playerPct = hpPercentage(units, 'PLAYER');
  const enemyPct = hpPercentage(units, 'ENEMY');
  if (playerPct !== enemyPct) {
    return { winnerSide: playerPct > enemyPct ? 'PLAYER' : 'ENEMY', reason: 'PVP_TIMEOUT_HP_PCT' };
  }
  // 3) 累计总伤害
  if (totals.PLAYER !== totals.ENEMY) {
    return { winnerSide: totals.PLAYER > totals.ENEMY ? 'PLAYER' : 'ENEMY', reason: 'PVP_TIMEOUT_TOTAL_DAMAGE' };
  }
  // 4) firstMover
  return { winnerSide: firstMover, reason: 'PVP_TIMEOUT_FIRST_MOVER' };
}

function decideWinner(
  mode: BattleMode,
  units: readonly BattleUnitState[],
  totals: Record<BattleSide, number>,
  firstMover: BattleSide,
  timedOut: boolean,
): { winnerSide: BattleSide; reason: BattleOutcomeReason } {
  if (!timedOut) {
    const winnerSide: BattleSide = sideAlive(units, 'PLAYER') ? 'PLAYER' : 'ENEMY';
    return { winnerSide, reason: 'ANNIHILATION' };
  }
  if (mode === 'PVE') {
    // PVE 超时判攻方（玩家）失败
    return { winnerSide: 'ENEMY', reason: 'PVE_TIMEOUT' };
  }
  return decideTimeoutPVP(units, totals, firstMover);
}

/* -------------------------------------------------------------------------- */
/* 对外主入口                                                                  */
/* -------------------------------------------------------------------------- */

export function simulateBattle(input: BattleInput): BattleReport {
  const parsed = BattleInputSchema.parse(input);
  const maxRounds = parsed.maxRounds ?? DEFAULT_MAX_ROUNDS;
  const maxRage = parsed.maxRage ?? DEFAULT_MAX_RAGE;
  const rng = createSeededRng(parsed.seed);
  const graceBuffs = new WeakSet<ActiveBuff>();

  // 深拷贝初始快照并归一化，绝不修改调用方对象
  const units = parsed.units.map((snapshot) => normalizeUnit(snapshot, maxRage));
  const firstMover = parsed.firstMover ?? decideFirstMover(parsed, units);

  const setupEvents: BattleEvent[] = [];
  applyPassives(units, rng, maxRage, setupEvents);

  const totals: Record<BattleSide, number> = { PLAYER: 0, ENEMY: 0 };
  const rounds: BattleRoundFrame[] = [];
  let timedOut = false;

  for (let round = 1; round <= maxRounds; round += 1) {
    if (battleIsOver(units)) break;

    // WP3：回合开始先结算双方灵兽开场技能（先手方先施放；清场则不再进入武将行动）
    const spiritActions: SpiritActionFrame[] = [];
    if (parsed.spiritBeasts) {
      const castOrder: BattleSide[] = firstMover === 'PLAYER' ? ['PLAYER', 'ENEMY'] : ['ENEMY', 'PLAYER'];
      const spiritCtx: SpiritResolutionContext = { units, rng, maxRage, totals };
      for (const side of castOrder) {
        if (battleIsOver(units)) break;
        const beast = parsed.spiritBeasts[side];
        if (!beast) continue;
        const castable = selectCastableSpiritSlots(beast);
        if (castable.length === 0) continue;
        const chosen = castable[(round - 1) % castable.length]!;
        spiritActions.push(resolveSpiritCast(side, beast, chosen.slotIndex, chosen.skill, spiritCtx));
      }
    }

    // 行动队列：speed 降序 → firstMover 优先 → slot 升序 → id 字典序兜底
    const order = units
      .filter((unit) => unit.alive)
      .sort((a, b) => {
        if (b.speed !== a.speed) return b.speed - a.speed;
        const aFirst = a.side === firstMover ? 0 : 1;
        const bFirst = b.side === firstMover ? 0 : 1;
        if (aFirst !== bFirst) return aFirst - bFirst;
        if (a.slot !== b.slot) return a.slot - b.slot;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });

    const frame: BattleRoundFrame = {
      round,
      actions: [],
      ...(spiritActions.length > 0 ? { spiritActions } : {}),
    };
    for (const actor of order) {
      if (!actor.alive) continue;
      if (battleIsOver(units)) break;
      const ctx: SkillResolutionContext = { units, events: [], rng, maxRage, totals, graceBuffs };
      const action = performTurn(actor, ctx);
      // 衰减只作用于刚行动的单位：duration 按受影响单位自身回合计数，与速度顺序无关。
      for (const buff of expireTurnBuffs(actor, graceBuffs)) {
        action.events.push({ kind: 'BUFF_EXPIRED', targetId: actor.id, buffType: buff.buffType });
      }
      frame.actions.push(action);
      if (battleIsOver(units)) break;
    }

    rounds.push(frame);
    if (battleIsOver(units)) break;
    if (round === maxRounds) timedOut = true;
  }

  if (!timedOut && !battleIsOver(units)) timedOut = true;

  const { winnerSide, reason } = decideWinner(parsed.mode, units, totals, firstMover, timedOut);
  const loserSide: BattleSide = winnerSide === 'PLAYER' ? 'ENEMY' : 'PLAYER';

  const initialPlayerCount = units.filter((unit) => unit.side === 'PLAYER').length;
  const playerSurvivors = units.filter((unit) => unit.side === 'PLAYER' && unit.alive).length;
  const enemySurvivors = units.filter((unit) => unit.side === 'ENEMY' && unit.alive).length;
  const playerDeaths = initialPlayerCount - playerSurvivors;

  let stars = 0;
  if (winnerSide === 'PLAYER') {
    if (playerDeaths === 0) stars = 3;
    else if (playerDeaths <= 1) stars = 2;
    else stars = 1;
  }

  const summary: BattleSummary = {
    winnerSide,
    loserSide,
    outcomeReason: reason,
    roundsPlayed: rounds.length,
    stars,
    firstMover,
    playerSurvivors,
    enemySurvivors,
    playerHpPct: hpPercentage(units, 'PLAYER'),
    enemyHpPct: hpPercentage(units, 'ENEMY'),
    playerTotalDamage: totals.PLAYER,
    enemyTotalDamage: totals.ENEMY,
  };

  const finalUnits: BattleUnitResult[] = units.map((unit) => ({
    id: unit.id,
    side: unit.side,
    slot: unit.slot,
    name: unit.name,
    hp: unit.hp,
    maxHp: unit.maxHp,
    rage: unit.rage,
    alive: unit.alive,
    buffs: unit.buffs.map((buff) => ({ ...buff })),
  }));

  const report: BattleReport = {
    engineVersion: ENGINE_VERSION,
    mode: parsed.mode,
    seed: parsed.seed,
    firstMover,
    maxRounds,
    maxRage,
    setupEvents: setupEvents.map(cloneEvent),
    rounds: rounds.map((round) => ({
      round: round.round,
      actions: round.actions.map((action) => ({
        ...action,
        targetIds: [...action.targetIds],
        events: action.events.map(cloneEvent),
      })),
      ...(round.spiritActions
        ? {
            spiritActions: round.spiritActions.map((spiritAction) => ({
              ...spiritAction,
              targetIds: [...spiritAction.targetIds],
              events: spiritAction.events.map(cloneEvent),
            })),
          }
        : {}),
    })),
    finalUnits,
    summary,
  };

  // 输出也过一遍 Schema：保证事件/数值/枚举始终合法
  return BattleReportSchema.parse(report);
}
