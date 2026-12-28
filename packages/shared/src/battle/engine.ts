/**
 * 九宫格怒气回合制战斗引擎 — 纯函数、零 I/O、100% 确定性。
 *
 * 同一输入 + 同一 seed → 字节级一致的 BattleReport（不依赖 Math.random / Date / 全局状态）。
 * 详细规则见 IMPLEMENTATION_PLAN.md 2.1 与 DESIGN.md。
 */
import { createSeededRng, type SeededRng } from '../math/prng.js';
import { applyFormationToBattleUnit, getFormationEffects } from '../formulas/formations.js';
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
  type BattleFieldReport,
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
  applyBuffLifecycle,
  buildActiveBuff,
  dispelBuffs,
  expireTurnBuffs,
  getEffectiveAtk,
  getEffectiveBlockRate,
  getEffectiveCritRate,
  getEffectiveDef,
  getEffectiveDodgeRate,
  absorbAndApplyDamage,
  hasControl,
  isImmuneToBuff,
  isRageBuffType,
  resolveTurnStartTicks,
} from './buffs.js';
import { getBattleFieldBehavior } from './parity.js';
import { resolveSpecialitySnapshotTraits } from './parity.js';
import {
  createEmptyParityTraits,
  mergeParityTraits,
  type ResolvedParityTraits,
} from './parity-effects.js';
import { selectTargets, unitBattleRow } from './targeting.js';

export { DEFAULT_MAX_ROUNDS, DEFAULT_MAX_RAGE };

const NEGATIVE_BUFF_TYPES: ReadonlySet<string> = new Set([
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

const POSITIVE_BUFF_TYPES: ReadonlySet<string> = new Set([
  'ATK_UP',
  'DEF_UP',
  'CRIT_UP',
  'DODGE_UP',
  'RAGE_UP',
  'RAGE_BOOST',
  'HEAL_OVER_TIME',
  'SHIELD',
]);

function hasBuffOfPolarity(unit: BattleUnitState, polarity: 'NEGATIVE' | 'POSITIVE'): boolean {
  const allowed = polarity === 'NEGATIVE' ? NEGATIVE_BUFF_TYPES : POSITIVE_BUFF_TYPES;
  return unit.buffs.some((buff) => allowed.has(buff.buffType));
}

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
    ...(snapshot.gridRow !== undefined ? { gridRow: snapshot.gridRow } : {}),
    ...(snapshot.gridCol !== undefined ? { gridCol: snapshot.gridCol } : {}),
    ...(snapshot.attackKind !== undefined ? { attackKind: snapshot.attackKind } : {}),
    ...(snapshot.templateId !== undefined ? { templateId: snapshot.templateId } : {}),
    name: snapshot.name ?? snapshot.id,
    maxHp: snapshot.maxHp,
    hp: Math.max(1, Math.min(snapshot.maxHp, snapshot.initialHp ?? snapshot.maxHp)),
    atk: snapshot.atk,
    def: snapshot.def ?? 0,
    speed: snapshot.speed,
    critRate: snapshot.critRate ?? 0,
    critDamage: snapshot.critDamage ?? 1.5,
    blockRate: snapshot.blockRate ?? 0,
    dodgeRate: snapshot.dodgeRate ?? 0,
    hitRate: snapshot.hitRate ?? 0,
    critResist: snapshot.critResist ?? 0,
    counterRate: snapshot.counterRate ?? 0,
    dmgBonus: snapshot.dmgBonus ?? 0,
    dmgReduction: Math.min(0.95, Math.max(0, snapshot.dmgReduction ?? 0)),
    initRage: Math.min(maxRage, Math.max(0, snapshot.initRage ?? 0)),
    rage: Math.min(maxRage, Math.max(0, snapshot.initRage ?? 0)),
    alive: true,
    buffs: [],
    normalSkill: clonePlain(snapshot.normalSkill),
    ...(snapshot.ultimateSkill ? { ultimateSkill: clonePlain(snapshot.ultimateSkill) } : {}),
    passiveSkills: (snapshot.passiveSkills ?? []).map((skill) => clonePlain(skill)),
    ...(snapshot.army ? { army: clonePlain(snapshot.army) } : {}),
    specialities: clonePlain(snapshot.specialities ?? []),
    reviveTriggered: false,
    fatalGuardUsed: false,
    killCount: 0,
    selfReviveUsed: false,
    ...(snapshot.fatalGuardOnce ? { fatalGuardOnce: true } : {}),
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
      const minRank = Math.min(...enemies.map((unit) => unitBattleRow(unit)));
      return enemies.filter((unit) => unitBattleRow(unit) === minRank);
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

/**
 * 过滤超出灵格总消耗上限的技能槽与无实际战斗效果的被动/空槽；
 * 保留原 0..4 槽位下标用于轮换记录，避免灵兽轮次被空技能吃掉。
 */
function selectCastableSpiritSlots(
  beast: BattleSpiritBeastSnapshot,
): Array<{ skill: BattleSpiritSkill; slotIndex: number }> {
  const out: Array<{ skill: BattleSpiritSkill; slotIndex: number }> = [];
  let totalCost = 0;
  beast.skills.slice(0, 5).forEach((skill, slotIndex) => {
    const hasActiveEffect =
      skill.damageKind !== 'NONE' || Boolean(skill.buffType) || (skill.rageDelta ?? 0) !== 0;
    if (!hasActiveEffect) return;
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

/** 读取指定阵营的阵型效果 ID（formationId 为 PLAYER 简写；formations 显式覆盖）。 */
function formationTemplateOfSide(input: BattleInput, side: BattleSide): string | undefined {
  let templateId = side === 'PLAYER' ? input.formationId : undefined;
  for (const assignment of input.formations ?? []) {
    if (assignment.side === side) templateId = assignment.templateId;
  }
  return templateId;
}

/** 未显式指定先手时的确定性规则：总速度高者先手；同速 PVE 玩家先手 / PVP 由 seed 低位公平掷币。 */
function decideFirstMover(
  input: BattleInput,
  units: readonly BattleUnitState[],
  tieBreaker?: 'SEED' | 'PLAYER_ON_TIE',
): BattleSide {
  const playerInitiative = getFormationEffects(formationTemplateOfSide(input, 'PLAYER')).initiative;
  const enemyInitiative = getFormationEffects(formationTemplateOfSide(input, 'ENEMY')).initiative;
  const playerSpeed = totalSpeed(units, 'PLAYER') * (1 + playerInitiative);
  const enemySpeed = totalSpeed(units, 'ENEMY') * (1 + enemyInitiative);
  if (playerSpeed !== enemySpeed) return playerSpeed > enemySpeed ? 'PLAYER' : 'ENEMY';
  if (tieBreaker === 'PLAYER_ON_TIE' || (tieBreaker === undefined && input.mode === 'PVE')) {
    return 'PLAYER';
  }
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

type TraitMap = ReadonlyMap<string, ResolvedParityTraits>;

function buildParityTraitsMap(units: readonly BattleUnitState[]): Map<string, ResolvedParityTraits> {
  const traits = new Map<string, ResolvedParityTraits>();
  for (const unit of units) {
    let merged = createEmptyParityTraits();
    for (const speciality of unit.specialities) {
      merged = mergeParityTraits(merged, resolveSpecialitySnapshotTraits(speciality));
    }
    traits.set(unit.id, merged);
  }
  return traits;
}

function randomIndex(rng: SeededRng, length: number): number {
  if (length <= 1) return 0;
  return Math.min(length - 1, Math.max(0, Math.floor(rng.next() * length)));
}

/**
 * 战前特技/光环/护盾落点。无 specialities 的单位完全跳过，保证旧输入数值路径不变。
 */
function applyPreBattleParity(
  units: readonly BattleUnitState[],
  traitsMap: TraitMap,
  setupEvents: BattleEvent[],
): void {
  for (const unit of units) {
    if (unit.specialities.length === 0) continue;
    const traits = traitsMap.get(unit.id)!;
    unit.maxHp = Math.max(1, Math.floor((unit.maxHp + traits.hpFlat) * Math.max(0, 1 + traits.hpPct)));
    unit.hp = unit.maxHp;
    unit.atk = Math.max(0, (unit.atk + traits.attackFlat) * Math.max(0, 1 + traits.attackPct));
    unit.def = Math.max(0, (unit.def + traits.defenceFlat) * Math.max(0, 1 + traits.defencePct));
    unit.critRate = Math.min(1, Math.max(0, unit.critRate + traits.critDelta));
    unit.critResist = Math.min(1, Math.max(0, unit.critResist + traits.critResistDelta));
    unit.hitRate = Math.min(1, Math.max(0, unit.hitRate + traits.hitDelta));
    unit.dodgeRate = Math.min(1, Math.max(0, unit.dodgeRate + traits.dodgeDelta));
    unit.blockRate = Math.min(1, Math.max(0, unit.blockRate + traits.blockDelta));
    unit.dmgBonus = Math.max(0, unit.dmgBonus + traits.damageBonus);
    unit.dmgReduction = Math.min(0.95, Math.max(0, unit.dmgReduction + traits.damageReduction));
  }

  // 阵型/全队光环：每个来源按自身原表百分比给同阵营存活单位增加最大兵力。
  for (const source of units) {
    if (!source.alive) continue;
    const auraPct = traitsMap.get(source.id)?.formationHpPct ?? 0;
    if (auraPct <= 0) continue;
    for (const ally of units) {
      if (!ally.alive || ally.side !== source.side) continue;
      const bonus = Math.floor(ally.maxHp * auraPct);
      if (bonus <= 0) continue;
      ally.maxHp += bonus;
      ally.hp += bonus;
    }
  }

  for (const unit of units) {
    for (const speciality of unit.specialities) {
      for (let index = 0; index < speciality.startShields.length; index += 1) {
        const grant = speciality.startShields[index]!;
        if (grant.amount <= 0) continue;
        const incoming: ActiveBuff = {
          buffType: 'SHIELD',
          value: 0,
          remainingTurns: Math.max(0, Math.floor(grant.duration)),
          sourceId: unit.id,
          shieldAmount: Math.floor(grant.amount),
          tickAmount: 0,
          id: `start_shield:${speciality.id}:${index}`,
          dispellable: false,
          sourceSpecialityId: speciality.id,
        };
        const result = applyBuffLifecycle(unit, incoming);
        if (result.applied) {
          setupEvents.push({
            kind: 'BUFF_APPLIED',
            sourceId: unit.id,
            targetId: unit.id,
            buffType: 'SHIELD',
            value: 0,
            duration: incoming.remainingTurns,
          });
        }
      }
    }
  }
}

function applyInitialBuffs(
  units: readonly BattleUnitState[],
  snapshots: readonly BattleUnitSnapshot[],
  traitsMap: TraitMap,
  setupEvents: BattleEvent[],
): void {
  const snapshotById = new Map(snapshots.map((snapshot) => [snapshot.id, snapshot]));
  for (const unit of units) {
    const snapshot = snapshotById.get(unit.id);
    if (!snapshot?.initialBuffs?.length) continue;
    for (const rawBuff of snapshot.initialBuffs) {
      const incoming = clonePlain(rawBuff);
      const result = applyBuffLifecycle(unit, incoming, {
        immunities: traitsMap.get(unit.id)?.immunities,
      });
      if (result.applied) {
        setupEvents.push({
          kind: 'BUFF_APPLIED',
          sourceId: incoming.sourceId,
          targetId: unit.id,
          buffType: incoming.buffType,
          value: incoming.value,
          duration: incoming.remainingTurns,
        });
      }
    }
  }
}

function applyBattleFieldPreBattle(
  field: NonNullable<BattleInput['battleField']>,
  units: readonly BattleUnitState[],
  setupEvents: BattleEvent[],
  maxRage: number,
): { report: BattleFieldReport; tieBreaker: 'SEED' | 'PLAYER_ON_TIE' } {
  const behavior = getBattleFieldBehavior(field.type);
  const params = field.params ?? {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (!(behavior.acceptedParams as readonly string[]).includes(key)) {
      throw new RangeError(`战斗场 ${field.type} 不接受参数 ${key}`);
    }
  }
  const defenderSide: BattleSide = field.defenderSide ?? 'ENEMY';
  const attackerSide: BattleSide = defenderSide === 'ENEMY' ? 'PLAYER' : 'ENEMY';
  const defenders = units
    .filter((unit) => unit.side === defenderSide && unit.alive)
    .sort((a, b) => a.slot - b.slot);
  const attackers = units.filter((unit) => unit.side === attackerSide && unit.alive);
  const accepted = behavior.acceptedParams;
  const applied: BattleFieldReport['applied'] = {
    tieBreaker: behavior.tieBreaker,
  };

  if (accepted.includes('wallHp') && (params.wallHp ?? 0) > 0 && defenders.length > 0) {
    const totalWall = Math.floor(params.wallHp!);
    const base = Math.floor(totalWall / defenders.length);
    const remainder = totalWall % defenders.length;
    for (let index = 0; index < defenders.length; index += 1) {
      const unit = defenders[index]!;
      const amount = base + (index < remainder ? 1 : 0);
      if (amount <= 0) continue;
      const incoming: ActiveBuff = {
        buffType: 'SHIELD',
        value: 0,
        remainingTurns: 0,
        sourceId: `battle_field:${field.type}`,
        shieldAmount: amount,
        tickAmount: 0,
        id: `battle_field_wall:${field.type}`,
        dispellable: false,
      };
      const result = applyBuffLifecycle(unit, incoming);
      if (result.applied) {
        setupEvents.push({
          kind: 'BUFF_APPLIED',
          sourceId: incoming.sourceId,
          targetId: unit.id,
          buffType: 'SHIELD',
          value: 0,
          duration: 0,
        });
      }
    }
    applied.wallHp = totalWall;
  }

  if (
    accepted.includes('defenderDamageReduction') &&
    (params.defenderDamageReduction ?? 0) > 0
  ) {
    const reduction = Math.min(0.95, params.defenderDamageReduction!);
    for (const defender of defenders) {
      defender.dmgReduction = Math.min(0.95, defender.dmgReduction + reduction);
    }
    applied.defenderDamageReduction = reduction;
  }

  if (
    accepted.includes('attackerDamageBonus') &&
    (params.attackerDamageBonus ?? 0) > 0
  ) {
    const bonus = params.attackerDamageBonus!;
    for (const attacker of attackers) attacker.dmgBonus += bonus;
    applied.attackerDamageBonus = bonus;
  }

  if (
    accepted.includes('reinforcementRage') &&
    (params.reinforcementRage ?? 0) > 0
  ) {
    const gain = Math.floor(params.reinforcementRage!);
    for (const unit of units) {
      if (!unit.alive) continue;
      const before = unit.rage;
      unit.rage = Math.min(maxRage, unit.rage + gain);
      const actual = unit.rage - before;
      if (actual !== 0) {
        setupEvents.push({
          kind: 'RAGE_CHANGED',
          targetId: unit.id,
          amount: actual,
          rageAfter: unit.rage,
          reason: 'PASSIVE',
        });
      }
    }
    applied.reinforcementRage = gain;
  }

  return {
    tieBreaker: behavior.tieBreaker,
    report: {
      type: field.type,
      ...(field.fieldMask !== undefined ? { fieldMask: field.fieldMask } : {}),
      preBattleHooks: [...behavior.preBattleHooks],
      inBattleHooks: [...behavior.inBattleHooks],
      applied,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 怒气与 Buff 应用                                                            */
/* -------------------------------------------------------------------------- */

function changeRage(
  unit: BattleUnitState,
  delta: number,
  reason: 'NORMAL_ATTACK' | 'HIT_TAKEN' | 'SKILL' | 'ULTIMATE_COST' | 'PASSIVE',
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
  traitsMap?: TraitMap,
): void {
  if (!target.alive) return;
  if (effect.chance < 1 && effect.chance <= 0) return;
  const targetTraits = traitsMap?.get(target.id);

  if (isRageBuffType(effect.buffType)) {
    if (effect.buffType === 'RAGE_DOWN') {
      if (targetTraits?.immuneRageDown) return;
      changeRage(target, -Math.abs(effect.value), 'SKILL', events, maxRage);
    } else {
      if (targetTraits?.immuneRageGain || targetTraits?.rageGainBlocked) return;
      changeRage(target, Math.max(0, effect.value), 'SKILL', events, maxRage);
    }
    return;
  }
  if (isImmuneToBuff(effect.buffType, targetTraits?.immunities)) return;

  const duration = durationOverride ?? effect.duration;
  const buff = buildActiveBuff(
    effect.buffType,
    effect.value,
    duration,
    source.id,
    getEffectiveAtk(source),
    source.maxHp,
  );
  if (applyBuffLifecycle(target, buff, { immunities: targetTraits?.immunities }).applied) {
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
  traitsMap?: TraitMap,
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
      applyEffectToUnit(
        source,
        target,
        effect,
        events,
        maxRage,
        durationOverride,
        graceBuffs,
        traitsMap,
      );
    }
  }
}

/** 开局被动：按输入单位顺序、技能顺序、目标 slot 升序结算；被动持续效果视为永久（remainingTurns=0）。 */
function applyPassives(
  units: readonly BattleUnitState[],
  rng: SeededRng,
  maxRage: number,
  setupEvents: BattleEvent[],
  traitsMap: TraitMap,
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
          applyEffectToUnit(unit, target, effect, setupEvents, maxRage, 0, undefined, traitsMap);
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
  traits: TraitMap;
  round: number;
  depth: number;
  counteredPairs: Set<string>;
  /** 反击嵌套深度：仅 0 层允许触发反击，避免无限连锁。 */
  counterDepth?: number;
}

function handleDeathTriggers(fallen: BattleUnitState, ctx: SkillResolutionContext): void {
  const traits = ctx.traits.get(fallen.id);
  if (!traits || fallen.reviveTriggered) return;
  if (traits.reviveFriendPct <= 0 && traits.recoverAllFriendsOnDeathPct <= 0) return;
  fallen.reviveTriggered = true;

  if (traits.reviveFriendPct > 0) {
    const candidates = ctx.units.filter(
      (unit) => unit.id !== fallen.id && unit.side === fallen.side && !unit.alive,
    );
    if (candidates.length > 0) {
      const chosen = candidates[randomIndex(ctx.rng, candidates.length)]!;
      const restored = Math.max(
        1,
        Math.min(chosen.maxHp, Math.floor(chosen.maxHp * traits.reviveFriendPct)),
      );
      chosen.hp = restored;
      chosen.alive = true;
      ctx.events.push({
        kind: 'HEAL',
        sourceId: fallen.id,
        targetId: chosen.id,
        amount: restored,
        hpAfter: chosen.hp,
      });
    }
  }

  if (traits.recoverAllFriendsOnDeathPct > 0) {
    for (const ally of ctx.units) {
      if (!ally.alive || ally.side !== fallen.side || ally.id === fallen.id) continue;
      const amount = Math.min(
        ally.maxHp - ally.hp,
        Math.floor(fallen.maxHp * traits.recoverAllFriendsOnDeathPct),
      );
      if (amount <= 0) continue;
      ally.hp += amount;
      ctx.events.push({
        kind: 'HEAL',
        sourceId: fallen.id,
        targetId: ally.id,
        amount,
        hpAfter: ally.hp,
      });
    }
  }
}

/**
 * 对单个目标结算一次技能。
 * 伤害流水线（严格按序）：闪避 → 基础伤害 max(1, atk*mult - def*defFactor) → 增伤/免伤
 * → 暴击 → 格挡 → 浮动 0.95~1.05 → 向下取整并最小 1 → 护盾吸收 → 生命扣减 → 阵亡判定。
 * @returns hit=是否命中；killed=本次是否造成阵亡（供追击判定）
 */
function resolveOnTarget(
  source: BattleUnitState,
  target: BattleUnitState,
  skill: BattleSkill,
  ctx: SkillResolutionContext,
): { hit: boolean; killed: boolean } {
  if (!target.alive) return { hit: false, killed: false };
  const sourceTraits = ctx.traits.get(source.id);
  const targetTraits = ctx.traits.get(target.id);

  if (skill.damageType === 'PHYSICAL' || skill.damageType === 'MAGICAL') {
    // 1) 闪避判定（未命中不触发后续任何伤害、怒气或附带效果）
    //    命中加成按“抵消目标闪避率”结算；命中为 0 时概率与原实现完全一致。
    if (ctx.rng.chance(Math.max(0, getEffectiveDodgeRate(target) - source.hitRate))) {
      ctx.events.push({ kind: 'DODGE', sourceId: source.id, targetId: target.id });
      return { hit: false, killed: false };
    }

    // 2) 基础伤害（先应用攻防增减益，再计算 defFactor=0.5）
    const spellFactor =
      skill.damageType === 'MAGICAL' ? Math.max(0, 1 + (sourceTraits?.spellPct ?? 0)) : 1;
    const rawBase =
      getEffectiveAtk(source) * skill.multiplier * spellFactor -
      getEffectiveDef(target) * DEFENSE_DAMAGE_FACTOR;
    let damage = Math.max(1, rawBase);

    // 3) 增伤 / 免伤（DESIGN.md 3.3：同一乘区内按 (1 + 增伤% - 免伤%) 合并计算）
    const damageKey = skill.damageType === 'MAGICAL' ? 'spell' : 'physical';
    const sourceAllyDeaths = ctx.units.filter((unit) => unit.side === source.side && !unit.alive).length;
    const targetAllyDeaths = ctx.units.filter((unit) => unit.side === target.side && !unit.alive).length;
    let dynamicBonus = 0;
    if (sourceTraits) {
      dynamicBonus += sourceTraits.overtimeDamagePctPerRound * Math.max(0, ctx.round - 1);
      dynamicBonus += sourceTraits.damagePerKillPct * (source.killCount ?? 0);
      dynamicBonus += sourceTraits.damagePerAllyDeathPct * sourceAllyDeaths;
      dynamicBonus += sourceTraits.damagePerRagePct * source.rage;
      if (hasBuffOfPolarity(target, 'NEGATIVE')) dynamicBonus += sourceTraits.damageBonusVsNegativePct;
      if (hasBuffOfPolarity(target, 'POSITIVE')) dynamicBonus += sourceTraits.damageBonusVsPositivePct;
    }
    const typedReduction =
      skill.damageType === 'MAGICAL'
        ? targetTraits?.damageReductionByType.spell ?? 0
        : targetTraits?.damageReductionByType.physical ?? 0;
    const dynamicReduction =
      (targetTraits?.damageReductionPerAllyDeathPct ?? 0) * targetAllyDeaths;
    damage *= Math.max(
      0,
      1 + source.dmgBonus + dynamicBonus - target.dmgReduction - typedReduction - dynamicReduction,
    );
    if (targetTraits) {
      const attackKind = source.attackKind;
      const typeMultiplier =
        attackKind !== undefined
          ? targetTraits.damageTakenByAttackKind[damageKey][attackKind]
          : targetTraits.damageTakenTypeMultiplier[damageKey];
      damage *= typeMultiplier ?? 1;
      const fixedMultiplier =
        attackKind !== undefined
          ? targetTraits.damageTakenByAttackKind.fixed[attackKind]
          : targetTraits.damageTakenTypeMultiplier.fixed;
      damage *= fixedMultiplier ?? 1;
      const sourceSchool = source.army?.schoolId;
      if (sourceSchool !== undefined) {
        damage *= targetTraits.damageTakenVsSchool[sourceSchool] ?? 1;
      }
      const flatReduce =
        (targetTraits.flatDamageReduceByType[damageKey] ?? 0) +
        (targetTraits.flatDamageReduceByType.fixed ?? 0);
      if (flatReduce > 0) damage = Math.max(1, damage - flatReduce);
    }
    const targetSchool = target.army?.schoolId;
    if (targetSchool !== undefined && sourceTraits) {
      damage *= sourceTraits.damageVsSchool[targetSchool] ?? 1;
    }

    // 4) 暴击（默认 1.5x，可快照覆盖）
    const critical = ctx.rng.chance(Math.max(0, getEffectiveCritRate(source) - target.critResist));
    if (critical) damage *= Math.max(1, source.critDamage + (sourceTraits?.critDamageAdd ?? 0));

    // 5) 格挡（50% 减伤）
    const blocked = sourceTraits?.ignoreBlock
      ? false
      : ctx.rng.chance(getEffectiveBlockRate(target));
    if (blocked) damage *= BLOCK_DAMAGE_MULTIPLIER;

    // 6) 随机浮动（由种子 RNG 决定）
    damage *= ctx.rng.range(DAMAGE_VARIANCE_MIN, DAMAGE_VARIANCE_MAX);

    // 7) 单段伤害上限（spec_damage_limit_by_maxhp）→ 最终伤害取整，最小 1 点
    const hitCapPct = targetTraits?.maxDamagePerHitPct ?? 0;
    const cappedDamage = hitCapPct > 0 ? Math.min(damage, target.maxHp * hitCapPct) : damage;
    const finalAmount = Math.max(1, Math.floor(cappedDamage));

    // 8) 护盾吸收 → 生命扣减 → 阵亡判定
    const hpBefore = target.hp;
    const hitResult = absorbAndApplyDamage(target, finalAmount);
    let hpDamage = hitResult.hpDamage;
    const shieldAbsorbed = hitResult.shieldAbsorbed;
    let killed = hitResult.killed;
    let fatalGuardTriggered = false;
    let selfRevivedAmount = 0;

    if (killed && (targetTraits?.fatalGuard || target.fatalGuardOnce) && !target.fatalGuardUsed) {
      target.fatalGuardUsed = true;
      target.alive = true;
      target.hp = 1;
      hpDamage = Math.max(0, hpBefore - 1);
      killed = false;
      fatalGuardTriggered = true;
      const fatalShield = targetTraits?.fatalShield;
      if (fatalShield && fatalShield.amount > 0) {
        const incoming: ActiveBuff = {
          buffType: 'SHIELD',
          value: 0,
          remainingTurns: Math.max(0, Math.floor(fatalShield.duration)),
          sourceId: target.id,
          shieldAmount: Math.floor(fatalShield.amount),
          tickAmount: 0,
          id: `fatal_shield:${target.id}`,
          dispellable: true,
        };
        if (applyBuffLifecycle(target, incoming).applied) {
          ctx.events.push({
            kind: 'BUFF_APPLIED',
            sourceId: target.id,
            targetId: target.id,
            buffType: 'SHIELD',
            value: 0,
            duration: incoming.remainingTurns,
          });
        }
      }
    }

    if (killed && !fatalGuardTriggered && targetTraits?.selfRevivePct && !target.selfReviveUsed) {
      target.selfReviveUsed = true;
      target.alive = true;
      target.hp = Math.max(1, Math.min(target.maxHp, Math.floor(target.maxHp * targetTraits.selfRevivePct)));
      hpDamage = Math.max(0, hpBefore - target.hp);
      selfRevivedAmount = target.hp;
      killed = false;
    }

    if (
      !killed &&
      !fatalGuardTriggered &&
      target.alive &&
      sourceTraits &&
      sourceTraits.executionThreshold > 0 &&
      target.hp > 0 &&
      target.hp / target.maxHp < sourceTraits.executionThreshold &&
      !targetTraits?.immunities.includes('EXECUTE')
    ) {
      const remainingHp = target.hp;
      target.hp = 0;
      target.alive = false;
      hpDamage += remainingHp;
      killed = true;
    }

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
    if (selfRevivedAmount > 0) {
      ctx.events.push({
        kind: 'HEAL',
        sourceId: target.id,
        targetId: target.id,
        amount: selfRevivedAmount,
        hpAfter: target.hp,
      });
    }
    ctx.totals[source.side] += finalAmount;

    if (killed) {
      source.killCount = (source.killCount ?? 0) + 1;
      handleDeathTriggers(target, ctx);
    }

    // 9) 受击回怒 +25（存活才记录；可被原版怒气被动锁定）
    if (target.alive) {
      if (!targetTraits?.immuneRageGain && !targetTraits?.rageGainBlocked) {
        changeRage(target, RAGE_ON_HIT_TAKEN, 'HIT_TAKEN', ctx.events, ctx.maxRage);
      }
    }

    if (source.alive && sourceTraits && sourceTraits.vampiricPct > 0 && hpDamage > 0) {
      let heal = Math.floor(hpDamage * sourceTraits.vampiricPct);
      if (sourceTraits.vampiricCap > 0) heal = Math.min(heal, sourceTraits.vampiricCap);
      heal = Math.min(source.maxHp - source.hp, Math.max(0, heal));
      if (heal > 0) {
        source.hp += heal;
        ctx.events.push({
          kind: 'HEAL',
          sourceId: source.id,
          targetId: source.id,
          amount: heal,
          hpAfter: source.hp,
        });
      }
    }

    if (
      target.alive &&
      source.alive &&
      ctx.depth === 0 &&
      targetTraits?.reflect &&
      targetTraits.reflect.pct > 0 &&
      finalAmount > 0
    ) {
      let reflected = Math.floor(finalAmount * targetTraits.reflect.pct);
      if (targetTraits.reflect.cap > 0) reflected = Math.min(reflected, targetTraits.reflect.cap);
      if (reflected > 0) {
        const reflectedResult = absorbAndApplyDamage(source, reflected);
        ctx.events.push({
          kind: 'DAMAGE',
          sourceId: target.id,
          targetId: source.id,
          amount: reflected,
          hpDamage: reflectedResult.hpDamage,
          shieldAbsorbed: reflectedResult.shieldAbsorbed,
          critical: false,
          blocked: false,
          killed: reflectedResult.killed,
          hpAfter: source.hp,
        });
        ctx.totals[target.side] += reflected;
        if (reflectedResult.killed) handleDeathTriggers(source, ctx);
      }
    }

    if (target.alive && targetTraits?.lowHpRecover) {
      const recover = targetTraits.lowHpRecover;
      const canTrigger = !recover.oncePerRound || target.lowHpRecoverRound !== ctx.round;
      if (
        canTrigger &&
        target.hp > 0 &&
        target.hp / target.maxHp < recover.thresholdPct
      ) {
        target.lowHpRecoverRound = ctx.round;
        if (recover.cleanse) {
          const removed = dispelBuffs(target, {
            polarity: 'NEGATIVE',
            immunities: targetTraits.immunities,
          });
          for (const buff of removed) {
            ctx.events.push({
              kind: 'BUFF_EXPIRED',
              targetId: target.id,
              buffType: buff.buffType,
            });
          }
        }
        const heal = Math.min(
          target.maxHp - target.hp,
          Math.max(0, Math.floor(target.maxHp * recover.healPct)),
        );
        if (heal > 0) {
          target.hp += heal;
          ctx.events.push({
            kind: 'HEAL',
            sourceId: target.id,
            targetId: target.id,
            amount: heal,
            hpAfter: target.hp,
          });
        }
      }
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
    ctx.traits,
  );
  // 11) 统一反击：特技反击与阵型/属性反击合并为单次判定，杜绝同一次受击连续反击两次。
  //     概率取两者较高值（缺省均为 0 时不消耗随机数，保持旧输入 RNG 序列不变）。
  const counterChance = Math.max(targetTraits?.counterChance ?? 0, target.counterRate ?? 0);
  if (
    (skill.damageType === 'PHYSICAL' || skill.damageType === 'MAGICAL') &&
    (ctx.counterDepth ?? 0) === 0 &&
    target.alive &&
    source.alive &&
    counterChance > 0 &&
    !targetTraits?.immunities.includes('COUNTER')
  ) {
    const pairKey = `${source.id}->${target.id}`;
    if (!ctx.counteredPairs.has(pairKey)) {
      ctx.counteredPairs.add(pairKey);
      if (ctx.rng.chance(counterChance)) {
        resolveOnTarget(target, source, target.normalSkill, {
          ...ctx,
          depth: ctx.depth + 1,
          counterDepth: 1,
        });
      }
    }
  }
  return { hit: true, killed: !target.alive };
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

  const actorTraits = ctx.traits.get(actor.id);
  if (actorTraits && actorTraits.regenMaxHpPctPerRound > 0 && actor.hp < actor.maxHp) {
    const heal = Math.min(
      actor.maxHp - actor.hp,
      Math.floor(actor.maxHp * actorTraits.regenMaxHpPctPerRound),
    );
    if (heal > 0) {
      actor.hp += heal;
      events.push({
        kind: 'HEAL',
        sourceId: actor.id,
        targetId: actor.id,
        amount: heal,
        hpAfter: actor.hp,
      });
    }
  }
  if (
    actorTraits &&
    actorTraits.ragePerTurn > 0 &&
    !actorTraits.rageGainBlocked &&
    !actorTraits.immuneRageGain
  ) {
    changeRage(actor, actorTraits.ragePerTurn, 'PASSIVE', events, ctx.maxRage);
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
  let killedAny = false;

  for (const target of targets) {
    if (!actor.alive) break;
    if (!target.alive) continue;
    const result = resolveOnTarget(actor, target, skill, turnCtx);
    if (result.hit) anyHit = true;
    if (result.killed) killedAny = true;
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
      ctx.traits,
    );
  }

  // 原版 spec_chase：击杀后按参数概率/次数继续普攻；深度>0 时禁止递归追击。
  if (
    killedAny &&
    ctx.depth === 0 &&
    actor.alive &&
    actorTraits &&
    actorTraits.chaseCount > 0
  ) {
    for (let chase = 0; chase < actorTraits.chaseCount; chase += 1) {
      if (!actor.alive || battleIsOver(ctx.units)) break;
      if (!ctx.rng.chance(actorTraits.chaseChance)) break;
      const chaseTarget = selectTargets(ctx.units, actor.id, 'SINGLE_FRONT')[0];
      if (!chaseTarget) break;
      if (!targetIds.includes(chaseTarget.id)) targetIds.push(chaseTarget.id);
      const chaseResult = resolveOnTarget(actor, chaseTarget, actor.normalSkill, {
        ...turnCtx,
        depth: ctx.depth + 1,
      });
      if (!chaseResult.hit || !chaseResult.killed) break;
    }
  }

  if (anyHit) {
    if (actionType === 'NORMAL_ATTACK') {
      const gain = skill.rageGainOnHit ?? RAGE_ON_NORMAL_ATTACK_HIT;
      if (gain > 0 && !actorTraits?.rageGainBlocked && !actorTraits?.immuneRageGain) {
        changeRage(actor, gain, 'NORMAL_ATTACK', events, ctx.maxRage);
      }
    } else if ((skill.rageGainOnHit ?? 0) > 0) {
      if (!actorTraits?.rageGainBlocked && !actorTraits?.immuneRageGain) {
        changeRage(actor, skill.rageGainOnHit ?? 0, 'SKILL', events, ctx.maxRage);
      }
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
  const units = parsed.units.map((snapshot) => {
    const templateId = formationTemplateOfSide(parsed, snapshot.side);
    const adjusted = templateId ? applyFormationToBattleUnit(snapshot, templateId) : snapshot;
    return normalizeUnit(adjusted, maxRage);
  });
  const traitsMap = buildParityTraitsMap(units);
  const setupEvents: BattleEvent[] = [];
  applyPreBattleParity(units, traitsMap, setupEvents);
  const fieldResult = parsed.battleField
    ? applyBattleFieldPreBattle(parsed.battleField, units, setupEvents, maxRage)
    : undefined;
  applyInitialBuffs(units, parsed.units, traitsMap, setupEvents);
  const firstMover =
    parsed.firstMover ?? decideFirstMover(parsed, units, fieldResult?.tieBreaker);
  applyPassives(units, rng, maxRage, setupEvents, traitsMap);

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
      const ctx: SkillResolutionContext = {
        units,
        events: [],
        rng,
        maxRage,
        totals,
        graceBuffs,
        traits: traitsMap,
        round,
        depth: 0,
        counteredPairs: new Set<string>(),
      };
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
    ...(unit.gridRow !== undefined ? { gridRow: unit.gridRow } : {}),
    ...(unit.gridCol !== undefined ? { gridCol: unit.gridCol } : {}),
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
    ...(fieldResult ? { battleField: fieldResult.report } : {}),
  };

  // 输出也过一遍 Schema：保证事件/数值/枚举始终合法
  return BattleReportSchema.parse(report);
}
