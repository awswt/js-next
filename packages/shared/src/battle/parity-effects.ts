/**
 * WP0 原版特技/被动效果的数据驱动解析（纯函数）。
 *
 * 原始字段：specialitys.effect1..3 + effectX_param1..5。
 * 这里只解析当前战斗内核可执行的效果码；未接入的效果码会保留在快照中，
 * 由后续 WP 按原表继续接入，绝不生成近似规则。
 */

export const PASSIVE_EFFECT_CATEGORIES = [
  'CHASE',
  'COUNTER',
  'REVIVE',
  'LIFESTEAL',
  'EXECUTE',
  'SHIELD',
  'CONTROL',
  'AURA',
  'DEATH_TRIGGER',
  'PRE_BATTLE',
  'STAT',
  'TRIGGER',
] as const;
export type PassiveEffectCategory = (typeof PASSIVE_EFFECT_CATEGORIES)[number];

export const KEY_PASSIVE_CATEGORIES = [
  'CHASE',
  'COUNTER',
  'REVIVE',
  'LIFESTEAL',
  'EXECUTE',
  'SHIELD',
  'CONTROL',
  'AURA',
] as const satisfies readonly PassiveEffectCategory[];

/**
 * 已被战斗内核消费（含 parity.ts 战前免疫/开场护盾提示）的原版 effectKind 清单。
 * 供覆盖率门禁与审计脚本共享，新增实现时必须同步登记。
 */
export const IMPLEMENTED_SPECIALITY_EFFECT_KINDS = [
  'spec_hp',
  'spec_hp_perc',
  'spec_attack',
  'spec_attack_perc',
  'spec_defence',
  'spec_defence_perc',
  'spec_spell_perc',
  'spec_crit',
  'spec_crit_reduce',
  'spec_hit',
  'spec_dodge',
  'spec_block',
  'spec_modify_damage_crit',
  'spec_modify_damage_final',
  'spec_modify_final_dam',
  'spec_damage_reduce',
  'spec_modify_dam_vs_type',
  'spec_modify_dam_vs_school',
  'spec_modify_dam_vs_school_be_hit',
  'spec_modify_dam_with_buff',
  'spec_stronger_overtime',
  'spec_stronger_kill_num',
  'spec_stronger_death_num',
  'spec_stronger_rage_num',
  'spec_recover_troop',
  'spec_damage_limit',
  'spec_damage_limit_by_maxhp',
  'spec_blockbreak',
  'spec_recover_after_fatal_hit',
  'spec_chase',
  'spec_counter',
  'spec_vampire',
  'spec_execution',
  'spec_revive_friend_when_dead',
  'spec_recover_all_friends_when_dead',
  'spec_formation_hp_percent',
  'spec_calc_rage_when_be_hit',
  'spec_calc_rage_when_action',
  'spec_immune_rage_down',
  'spec_increase_rage_when_actor_handle',
  'spec_initiative',
  'spec_fatal_hit_buff',
  'spec_low_hp_recover',
  'spec_reflect_damage',
  'spec_immune_buff',
] as const;

export interface SpecialityEffectDescriptor {
  slot: 1 | 2 | 3;
  kind: string;
  params: readonly string[];
}

export interface ParityShieldGrant {
  amount: number;
  duration: number;
  sourceSkillId?: number;
  buffTableId?: number;
  trigger?: 'BATTLE_START' | 'FATAL_HIT';
}

export interface SpecialityResolutionHints {
  immunities?: readonly string[];
  startShields?: readonly ParityShieldGrant[];
  fatalShield?: ParityShieldGrant;
}

export interface LowHpRecoverTrait {
  thresholdPct: number;
  healPct: number;
  cleanse: boolean;
  oncePerRound: boolean;
}

export interface ReflectDamageTrait {
  pct: number;
  cap: number;
  damageType: string;
}

export interface ResolvedParityTraits {
  hpFlat: number;
  hpPct: number;
  attackFlat: number;
  attackPct: number;
  defenceFlat: number;
  defencePct: number;
  spellPct: number;
  critDelta: number;
  critDamageAdd: number;
  dodgeDelta: number;
  blockDelta: number;
  hitDelta: number;
  critResistDelta: number;
  damageBonus: number;
  damageReduction: number;
  damageReductionByType: {
    physical: number;
    spell: number;
    fixed: number;
  };
  /** spec_modify_dam_vs_type：按攻击/受击伤害类型乘区（默认 1）。 */
  damageTakenTypeMultiplier: {
    physical: number;
    spell: number;
    fixed: number;
  };
  /** spec_modify_dam_vs_type：按攻击距离类型（近战/远程）区分受击乘区。 */
  damageTakenByAttackKind: {
    physical: { MELEE: number; RANGED: number };
    spell: { MELEE: number; RANGED: number };
    fixed: { MELEE: number; RANGED: number };
  };
  /** spec_modify_dam_vs_school：对指定兵种派系造成伤害倍率（key=army.schoolId，默认 1）。 */
  damageVsSchool: Record<number, number>;
  /** spec_modify_dam_vs_school_be_hit：受到指定兵种派系伤害倍率（默认 1）。 */
  damageTakenVsSchool: Record<number, number>;
  /** spec_modify_dam_with_buff：目标带负面/正面状态时的额外增伤（小数）。 */
  damageBonusVsNegativePct: number;
  damageBonusVsPositivePct: number;
  /** spec_stronger_overtime：每回合递增增伤（小数/回合）。 */
  overtimeDamagePctPerRound: number;
  /** spec_stronger_kill_num：每击杀一个单位增加伤害（小数/击杀）。 */
  damagePerKillPct: number;
  /** spec_stronger_death_num：我方每阵亡一人增加伤害（小数/阵亡）。 */
  damagePerAllyDeathPct: number;
  /** spec_stronger_death_num：我方每阵亡一人增加免伤（小数/阵亡）。 */
  damageReductionPerAllyDeathPct: number;
  /** spec_stronger_rage_num：每点怒气增加伤害（小数/点）。 */
  damagePerRagePct: number;
  /** spec_recover_troop：每回合行动前按最大生命回复比例。 */
  regenMaxHpPctPerRound: number;
  /** spec_damage_limit：按伤害类型固定减伤。 */
  flatDamageReduceByType: {
    physical: number;
    spell: number;
    fixed: number;
  };
  /** spec_damage_limit_by_maxhp：单段伤害上限（最大生命比例，0=不限制）。 */
  maxDamagePerHitPct: number;
  /** spec_blockbreak：无视目标格挡。 */
  ignoreBlock: boolean;
  /** spec_recover_after_fatal_hit：阵亡时自我复活一次，恢复最大生命比例。 */
  selfRevivePct: number;
  chaseCount: number;
  chaseChance: number;
  counterChance: number;
  vampiricPct: number;
  vampiricCap: number;
  executionThreshold: number;
  reviveFriendPct: number;
  recoverAllFriendsOnDeathPct: number;
  formationHpPct: number;
  ragePerTurn: number;
  initiative: number;
  fatalGuard: boolean;
  fatalShield?: ParityShieldGrant;
  startShields: ParityShieldGrant[];
  immunities: string[];
  immuneRageGain: boolean;
  immuneRageDown: boolean;
  rageGainBlocked: boolean;
  lowHpRecover?: LowHpRecoverTrait;
  reflect?: ReflectDamageTrait;
}

export function createEmptyParityTraits(): ResolvedParityTraits {
  return {
    hpFlat: 0,
    hpPct: 0,
    attackFlat: 0,
    attackPct: 0,
    defenceFlat: 0,
    defencePct: 0,
    spellPct: 0,
    critDelta: 0,
    critDamageAdd: 0,
    dodgeDelta: 0,
    blockDelta: 0,
    hitDelta: 0,
    critResistDelta: 0,
    damageBonus: 0,
    damageReduction: 0,
    damageReductionByType: { physical: 0, spell: 0, fixed: 0 },
    damageTakenTypeMultiplier: { physical: 1, spell: 1, fixed: 1 },
    damageTakenByAttackKind: {
      physical: { MELEE: 1, RANGED: 1 },
      spell: { MELEE: 1, RANGED: 1 },
      fixed: { MELEE: 1, RANGED: 1 },
    },
    damageVsSchool: {},
    damageTakenVsSchool: {},
    damageBonusVsNegativePct: 0,
    damageBonusVsPositivePct: 0,
    overtimeDamagePctPerRound: 0,
    damagePerKillPct: 0,
    damagePerAllyDeathPct: 0,
    damageReductionPerAllyDeathPct: 0,
    damagePerRagePct: 0,
    regenMaxHpPctPerRound: 0,
    flatDamageReduceByType: { physical: 0, spell: 0, fixed: 0 },
    maxDamagePerHitPct: 0,
    ignoreBlock: false,
    selfRevivePct: 0,
    chaseCount: 0,
    chaseChance: 0,
    counterChance: 0,
    vampiricPct: 0,
    vampiricCap: 0,
    executionThreshold: 0,
    reviveFriendPct: 0,
    recoverAllFriendsOnDeathPct: 0,
    formationHpPct: 0,
    ragePerTurn: 0,
    initiative: 0,
    fatalGuard: false,
    startShields: [],
    immunities: [],
    immuneRageGain: false,
    immuneRageDown: false,
    rageGainBlocked: false,
  };
}

function finiteParam(effect: SpecialityEffectDescriptor, index: number, fallback = 0): number {
  const raw = effect.params[index];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** 将原版百分比/比例参数统一为 0..1；原表里两套写法都存在。 */
function normalizeRatio(value: number, percentWhenAboveOne = true): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value > 1 && percentWhenAboveOne) return clamp01(value / 100);
  return clamp01(value);
}

function mergeShieldList(
  left: readonly ParityShieldGrant[] | undefined,
  right: readonly ParityShieldGrant[] | undefined,
): ParityShieldGrant[] {
  const out = [...(left ?? [])];
  for (const grant of right ?? []) out.push({ ...grant });
  return out;
}

type DamageSchoolKey = 'physical' | 'spell' | 'fixed';

function normalizeDamageKey(raw: string | undefined): DamageSchoolKey | null {
  const value = (raw ?? '').toLowerCase();
  if (value === 'physical' || value === 'physics') return 'physical';
  if (value === 'spell' || value === 'magical' || value === 'magic') return 'spell';
  if (value === 'fixed' || value === 'true') return 'fixed';
  return null;
}

function mergeSchoolMultiplier(
  target: Record<number, number>,
  schoolId: number,
  multiplier: number,
): void {
  if (!Number.isFinite(schoolId) || schoolId <= 0 || !Number.isFinite(multiplier) || multiplier <= 0) return;
  target[schoolId] = (target[schoolId] ?? 1) * multiplier;
}

/** 将单个特技的多个 effect 槽解析为可执行运行时特性。 */
export function resolveSpecialityTraits(
  effects: readonly SpecialityEffectDescriptor[],
  hints: SpecialityResolutionHints = {},
): ResolvedParityTraits {
  const traits = createEmptyParityTraits();
  traits.immunities = [...new Set(hints.immunities ?? [])];
  traits.startShields = [...(hints.startShields ?? [])].map((grant) => ({ ...grant }));
  if (hints.fatalShield) traits.fatalShield = { ...hints.fatalShield };

  for (const effect of effects) {
    const kind = effect.kind;
    if (!kind) continue;
    switch (kind) {
      case 'spec_hp':
        traits.hpFlat += finiteParam(effect, 0);
        break;
      case 'spec_hp_perc':
        traits.hpPct += finiteParam(effect, 0) / 100;
        break;
      case 'spec_attack':
        traits.attackFlat += finiteParam(effect, 0);
        break;
      case 'spec_attack_perc':
        traits.attackPct += finiteParam(effect, 0) / 100;
        break;
      case 'spec_defence':
        traits.defenceFlat += finiteParam(effect, 0);
        break;
      case 'spec_defence_perc':
        traits.defencePct += finiteParam(effect, 0) / 100;
        break;
      case 'spec_spell_perc':
        traits.spellPct += finiteParam(effect, 0) / 100;
        break;
      case 'spec_crit':
        traits.critDelta += finiteParam(effect, 0) / 100;
        break;
      case 'spec_crit_reduce':
        traits.critResistDelta += finiteParam(effect, 0) / 100;
        break;
      case 'spec_hit':
        traits.hitDelta += finiteParam(effect, 0) / 100;
        break;
      case 'spec_dodge':
        traits.dodgeDelta += finiteParam(effect, 0) / 100;
        break;
      case 'spec_block':
        traits.blockDelta += finiteParam(effect, 0) / 100;
        break;
      case 'spec_modify_damage_crit':
        traits.critDelta += finiteParam(effect, 0) / 100;
        traits.critDamageAdd += finiteParam(effect, 0) / 100;
        break;
      case 'spec_modify_damage_final':
      case 'spec_modify_final_dam':
        traits.damageBonus += finiteParam(effect, 0) / 100;
        break;
      case 'spec_damage_reduce': {
        const type = (effect.params[0] ?? '').toLowerCase();
        const value = finiteParam(effect, 1) / 100;
        if (type === 'physical') traits.damageReductionByType.physical += value;
        else if (type === 'spell' || type === 'magical') traits.damageReductionByType.spell += value;
        else if (type === 'fixed') traits.damageReductionByType.fixed += value;
        else traits.damageReduction += value;
        break;
      }
      case 'spec_modify_dam_vs_type': {
        const attackTag = (effect.params[0] ?? '').toLowerCase();
        const kind = normalizeDamageKey(effect.params[1]);
        const multiplier = finiteParam(effect, 2, 1);
        if (kind && multiplier > 0) {
          if (attackTag === 'range' || attackTag === 'ranged' || attackTag === 'remote') {
            traits.damageTakenByAttackKind[kind].RANGED *= multiplier;
          } else if (attackTag === 'melee' || attackTag === 'close') {
            traits.damageTakenByAttackKind[kind].MELEE *= multiplier;
          } else {
            traits.damageTakenTypeMultiplier[kind] *= multiplier;
            traits.damageTakenByAttackKind[kind].MELEE *= multiplier;
            traits.damageTakenByAttackKind[kind].RANGED *= multiplier;
          }
        }
        break;
      }
      case 'spec_modify_dam_vs_school': {
        const schoolId = finiteParam(effect, 0);
        const multiplier = finiteParam(effect, 1, 1);
        if (multiplier > 0) {
          mergeSchoolMultiplier(traits.damageVsSchool, schoolId, multiplier);
        }
        break;
      }
      case 'spec_modify_dam_vs_school_be_hit': {
        const schoolId = finiteParam(effect, 0);
        const multiplier = finiteParam(effect, 1, 1);
        if (multiplier > 0) mergeSchoolMultiplier(traits.damageTakenVsSchool, schoolId, multiplier);
        break;
      }
      case 'spec_modify_dam_with_buff': {
        const polarity = finiteParam(effect, 0, -1);
        const value = Math.max(0, finiteParam(effect, 2)) / 100;
        if (polarity === -1) traits.damageBonusVsNegativePct += value;
        else if (polarity === -2) traits.damageBonusVsPositivePct += value;
        break;
      }
      case 'spec_stronger_overtime':
        traits.overtimeDamagePctPerRound += Math.max(0, finiteParam(effect, 0)) / 100;
        break;
      case 'spec_stronger_kill_num':
        traits.damagePerKillPct += Math.max(0, finiteParam(effect, 0)) / 100;
        break;
      case 'spec_stronger_death_num':
        traits.damagePerAllyDeathPct += Math.max(0, finiteParam(effect, 0)) / 100;
        traits.damageReductionPerAllyDeathPct += Math.max(0, finiteParam(effect, 1)) / 100;
        break;
      case 'spec_stronger_rage_num':
        traits.damagePerRagePct += Math.max(0, finiteParam(effect, 0)) / 100;
        break;
      case 'spec_recover_troop': {
        const pct = finiteParam(effect, 1) > 0 ? finiteParam(effect, 1) : finiteParam(effect, 0);
        traits.regenMaxHpPctPerRound += Math.max(0, pct) / 100;
        break;
      }
      case 'spec_damage_limit': {
        const kind = normalizeDamageKey(effect.params[0]);
        const flat = Math.max(0, finiteParam(effect, 1));
        const capPct = Math.max(0, finiteParam(effect, 2));
        if (kind && flat > 0) traits.flatDamageReduceByType[kind] += flat;
        if (capPct > 0) traits.maxDamagePerHitPct = Math.min(traits.maxDamagePerHitPct || 1, capPct / 100);
        break;
      }
      case 'spec_damage_limit_by_maxhp': {
        const numeric = effect.params
          .map((value) => Number(value))
          .filter((value) => Number.isFinite(value) && value > 0);
        const pct = numeric[0] ?? 0;
        if (pct > 0) traits.maxDamagePerHitPct = Math.min(traits.maxDamagePerHitPct || 1, pct / 100);
        break;
      }
      case 'spec_blockbreak':
        traits.ignoreBlock = true;
        break;
      case 'spec_recover_after_fatal_hit':
        traits.selfRevivePct = Math.max(
          traits.selfRevivePct,
          normalizeRatio(finiteParam(effect, 0), true),
        );
        break;
      case 'spec_chase':
        traits.chaseCount += Math.max(0, Math.floor(finiteParam(effect, 0)));
        traits.chaseChance = Math.max(
          traits.chaseChance,
          normalizeRatio(finiteParam(effect, 1, 100), true),
        );
        break;
      case 'spec_counter':
        traits.counterChance = clamp01(
          traits.counterChance + normalizeRatio(finiteParam(effect, 0), true),
        );
        break;
      case 'spec_vampire':
        traits.vampiricPct += Math.max(0, finiteParam(effect, 0)) / 100;
        traits.vampiricCap = Math.max(0, finiteParam(effect, 1, traits.vampiricCap));
        break;
      case 'spec_execution':
        traits.executionThreshold = Math.max(
          traits.executionThreshold,
          normalizeRatio(finiteParam(effect, 0), true),
        );
        break;
      case 'spec_revive_friend_when_dead':
        traits.reviveFriendPct = Math.max(
          traits.reviveFriendPct,
          normalizeRatio(finiteParam(effect, 0), true),
        );
        break;
      case 'spec_recover_all_friends_when_dead':
        traits.recoverAllFriendsOnDeathPct += Math.max(0, finiteParam(effect, 0)) / 100;
        break;
      case 'spec_formation_hp_percent':
        traits.formationHpPct += Math.max(0, finiteParam(effect, 0)) / 100;
        break;
      case 'spec_calc_rage_when_be_hit':
        if (finiteParam(effect, 0) <= 0) traits.immuneRageGain = true;
        break;
      case 'spec_calc_rage_when_action':
        if (finiteParam(effect, 0) <= 0) traits.rageGainBlocked = true;
        break;
      case 'spec_immune_rage_down':
        traits.immuneRageDown = true;
        break;
      case 'spec_increase_rage_when_actor_handle':
        traits.ragePerTurn += Math.max(0, finiteParam(effect, 0));
        break;
      case 'spec_initiative':
        traits.initiative += finiteParam(effect, 0);
        break;
      case 'spec_fatal_hit_buff':
        traits.fatalGuard = true;
        break;
      case 'spec_low_hp_recover':
        traits.lowHpRecover = {
          thresholdPct: normalizeRatio(finiteParam(effect, 0), true),
          healPct: normalizeRatio(finiteParam(effect, 1), true),
          cleanse: finiteParam(effect, 2) > 0,
          oncePerRound: finiteParam(effect, 3) > 0,
        };
        break;
      case 'spec_reflect_damage':
        traits.reflect = {
          pct: Math.max(0, finiteParam(effect, 0)) / 100,
          cap: Math.max(0, finiteParam(effect, 1)),
          damageType: effect.params[2] ?? 'physical',
        };
        break;
      default:
        break;
    }
  }
  return traits;
}

/** 合并多个特技/被动的运行时特性（同类数值累加，互斥策略取更强/后者）。 */
export function mergeParityTraits(
  left: ResolvedParityTraits,
  right: ResolvedParityTraits,
): ResolvedParityTraits {
  const mergeSchoolMap = (
    a: Record<number, number>,
    b: Record<number, number>,
  ): Record<number, number> => {
    const out: Record<number, number> = { ...a };
    for (const [key, value] of Object.entries(b)) {
      const numericKey = Number(key);
      out[numericKey] = (out[numericKey] ?? 1) * value;
    }
    return out;
  };
  const positiveMin = (a: number, b: number): number => {
    if (a <= 0) return b;
    if (b <= 0) return a;
    return Math.min(a, b);
  };
  return {
    hpFlat: left.hpFlat + right.hpFlat,
    hpPct: left.hpPct + right.hpPct,
    attackFlat: left.attackFlat + right.attackFlat,
    attackPct: left.attackPct + right.attackPct,
    defenceFlat: left.defenceFlat + right.defenceFlat,
    defencePct: left.defencePct + right.defencePct,
    spellPct: left.spellPct + right.spellPct,
    critDelta: left.critDelta + right.critDelta,
    critDamageAdd: left.critDamageAdd + right.critDamageAdd,
    dodgeDelta: left.dodgeDelta + right.dodgeDelta,
    blockDelta: left.blockDelta + right.blockDelta,
    hitDelta: left.hitDelta + right.hitDelta,
    critResistDelta: left.critResistDelta + right.critResistDelta,
    damageBonus: left.damageBonus + right.damageBonus,
    damageReduction: left.damageReduction + right.damageReduction,
    damageReductionByType: {
      physical: left.damageReductionByType.physical + right.damageReductionByType.physical,
      spell: left.damageReductionByType.spell + right.damageReductionByType.spell,
      fixed: left.damageReductionByType.fixed + right.damageReductionByType.fixed,
    },
    damageTakenTypeMultiplier: {
      physical: left.damageTakenTypeMultiplier.physical * right.damageTakenTypeMultiplier.physical,
      spell: left.damageTakenTypeMultiplier.spell * right.damageTakenTypeMultiplier.spell,
      fixed: left.damageTakenTypeMultiplier.fixed * right.damageTakenTypeMultiplier.fixed,
    },
    damageTakenByAttackKind: {
      physical: {
        MELEE: left.damageTakenByAttackKind.physical.MELEE * right.damageTakenByAttackKind.physical.MELEE,
        RANGED: left.damageTakenByAttackKind.physical.RANGED * right.damageTakenByAttackKind.physical.RANGED,
      },
      spell: {
        MELEE: left.damageTakenByAttackKind.spell.MELEE * right.damageTakenByAttackKind.spell.MELEE,
        RANGED: left.damageTakenByAttackKind.spell.RANGED * right.damageTakenByAttackKind.spell.RANGED,
      },
      fixed: {
        MELEE: left.damageTakenByAttackKind.fixed.MELEE * right.damageTakenByAttackKind.fixed.MELEE,
        RANGED: left.damageTakenByAttackKind.fixed.RANGED * right.damageTakenByAttackKind.fixed.RANGED,
      },
    },
    damageVsSchool: mergeSchoolMap(left.damageVsSchool, right.damageVsSchool),
    damageTakenVsSchool: mergeSchoolMap(left.damageTakenVsSchool, right.damageTakenVsSchool),
    damageBonusVsNegativePct: left.damageBonusVsNegativePct + right.damageBonusVsNegativePct,
    damageBonusVsPositivePct: left.damageBonusVsPositivePct + right.damageBonusVsPositivePct,
    overtimeDamagePctPerRound: left.overtimeDamagePctPerRound + right.overtimeDamagePctPerRound,
    damagePerKillPct: left.damagePerKillPct + right.damagePerKillPct,
    damagePerAllyDeathPct: left.damagePerAllyDeathPct + right.damagePerAllyDeathPct,
    damageReductionPerAllyDeathPct:
      left.damageReductionPerAllyDeathPct + right.damageReductionPerAllyDeathPct,
    damagePerRagePct: left.damagePerRagePct + right.damagePerRagePct,
    regenMaxHpPctPerRound: left.regenMaxHpPctPerRound + right.regenMaxHpPctPerRound,
    flatDamageReduceByType: {
      physical: left.flatDamageReduceByType.physical + right.flatDamageReduceByType.physical,
      spell: left.flatDamageReduceByType.spell + right.flatDamageReduceByType.spell,
      fixed: left.flatDamageReduceByType.fixed + right.flatDamageReduceByType.fixed,
    },
    maxDamagePerHitPct: positiveMin(left.maxDamagePerHitPct, right.maxDamagePerHitPct),
    ignoreBlock: left.ignoreBlock || right.ignoreBlock,
    selfRevivePct: Math.max(left.selfRevivePct, right.selfRevivePct),
    chaseCount: Math.max(left.chaseCount, right.chaseCount),
    chaseChance: Math.max(left.chaseChance, right.chaseChance),
    counterChance: clamp01(left.counterChance + right.counterChance),
    vampiricPct: left.vampiricPct + right.vampiricPct,
    vampiricCap: Math.max(left.vampiricCap, right.vampiricCap),
    executionThreshold: Math.max(left.executionThreshold, right.executionThreshold),
    reviveFriendPct: Math.max(left.reviveFriendPct, right.reviveFriendPct),
    recoverAllFriendsOnDeathPct:
      left.recoverAllFriendsOnDeathPct + right.recoverAllFriendsOnDeathPct,
    formationHpPct: left.formationHpPct + right.formationHpPct,
    ragePerTurn: left.ragePerTurn + right.ragePerTurn,
    initiative: left.initiative + right.initiative,
    fatalGuard: left.fatalGuard || right.fatalGuard,
    ...(right.fatalShield ?? left.fatalShield
      ? { fatalShield: { ...(right.fatalShield ?? left.fatalShield)! } }
      : {}),
    startShields: mergeShieldList(left.startShields, right.startShields),
    immunities: [...new Set([...left.immunities, ...right.immunities])],
    immuneRageGain: left.immuneRageGain || right.immuneRageGain,
    immuneRageDown: left.immuneRageDown || right.immuneRageDown,
    rageGainBlocked: left.rageGainBlocked || right.rageGainBlocked,
    ...(right.lowHpRecover ?? left.lowHpRecover
      ? { lowHpRecover: { ...(right.lowHpRecover ?? left.lowHpRecover)! } }
      : {}),
    ...(right.reflect ?? left.reflect ? { reflect: { ...(right.reflect ?? left.reflect)! } } : {}),
  };
}

/** 对 84 条 passive_effect_types 做语义归类；保持所有原值可被解析。 */
export function classifyPassiveEffect(name: string): PassiveEffectCategory {
  const value = name.toLowerCase();
  if (value === 'spec_counter') return 'COUNTER';
  if (value.includes('chase')) return 'CHASE';
  if (value.includes('revive') || value.includes('recover_after_fatal')) return 'REVIVE';
  if (value.includes('vampire') || value.includes('rage_leech')) return 'LIFESTEAL';
  if (value.includes('execution')) return 'EXECUTE';
  if (value.includes('absorb') || value.includes('damage_limit')) return 'SHIELD';
  if (value.includes('formation') || value === 'spec_recover_all_friends_when_dead') return 'AURA';
  if (
    value.includes('immune') ||
    value.includes('skill_seal') ||
    value.includes('counterbreak') ||
    value.includes('blockbreak') ||
    value.includes('anti_copy')
  ) {
    return 'CONTROL';
  }
  if (value.includes('when_dead') || value.includes('fatal_hit_buff')) return 'DEATH_TRIGGER';
  if (value.includes('act_skill_before') || value.includes('after_hit')) return 'PRE_BATTLE';
  if (
    value.includes('back_river') ||
    value.includes('stronger') ||
    value.includes('modify_dam') ||
    value.includes('modify_final') ||
    value.includes('reflect')
  ) {
    return 'TRIGGER';
  }
  return 'STAT';
}

export function decodePassiveCondition(condition: number): number[] {
  const bits: number[] = [];
  const normalized = Math.max(0, Math.floor(condition));
  for (let bit = 0; bit < 31; bit += 1) {
    const mask = 1 << bit;
    if ((normalized & mask) !== 0) bits.push(mask);
  }
  return bits;
}

