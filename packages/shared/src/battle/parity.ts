/**
 * WP0 原版战斗内核配置的只读索引与纯查询函数。
 *
 * 不在此模块做文件 I/O；调用方（服务端/测试）将已通过 Zod 校验的
 * `battle-parity.json` 传入 `createBattleParityIndex`。
 */
import type {
  ArmyCategoryRow,
  ArmyNameRow,
  ArmyRow,
  ArmySchoolRow,
  ArmySizeRow,
  ArmyStarRow,
  ArmyStarStartRow,
  ArmyTemplateRow,
  BattleBufferEffectRow,
  BattleBufferRow,
  BattleCdRow,
  BattleEffectRow,
  BattleFieldRow,
  BattleFieldType,
  BattleParityData,
  BattleReportStorageRow,
  BattleTypeRow,
  BattleValueCategoryRow,
  BattleValueRankRow,
  BattleValueRow,
  BuffTableRow,
  CooldownRow,
  ExpRequireCharacterRow,
  ExpRequireRow,
  PassiveEffectTypeRow,
  SkillAnimationOverrideRow,
  SkillAnimationRow,
  SkillRow,
  SkillSoundRow,
  SpecialityRow,
  StarTechRow,
  TroopAnimationRow,
} from '../schemas/battle-parity.schema.js';
import type { BattleSpecialitySnapshot } from './types.js';
import {
  classifyPassiveEffect,
  decodePassiveCondition,
  resolveSpecialityTraits,
  type ParityShieldGrant,
  type PassiveEffectCategory,
  type ResolvedParityTraits,
  type SpecialityEffectDescriptor,
} from './parity-effects.js';

export type BattleFieldTieBreaker = 'SEED' | 'PLAYER_ON_TIE';
export type BattleFieldParamKey =
  | 'wallHp'
  | 'defenderDamageReduction'
  | 'attackerDamageBonus'
  | 'reinforcementRage';

export interface BattleFieldBehavior {
  preBattleHooks: readonly string[];
  inBattleHooks: readonly string[];
  tieBreaker: BattleFieldTieBreaker;
  acceptedParams: readonly BattleFieldParamKey[];
}

/**
 * 24 类原版战斗场的钩子路由。
 *
 * 原表 `battle_fields` 只给出 id/field/type/desc，没有可直接套用的数值加成列；
 * 因而这里只定义各模式的确定性行为路由（先后手、城墙/增伤/援军钩子），
 * 数值必须由调用方明确传入参数，严禁引擎暗填近似数值。
 */
export const BATTLE_FIELD_BEHAVIORS: Readonly<Record<BattleFieldType, BattleFieldBehavior>> = {
  siege: {
    preBattleHooks: ['defender_wall'],
    inBattleHooks: ['wall_shield_absorb', 'defender_entrenchment'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: ['wallHp', 'defenderDamageReduction'],
  },
  duel: {
    preBattleHooks: ['seed_tiebreak'],
    inBattleHooks: ['pvp_timeout_chain'],
    tieBreaker: 'SEED',
    acceptedParams: [],
  },
  patrol_area: {
    preBattleHooks: ['pve_player_tiebreak'],
    inBattleHooks: ['pve_timeout', 'area_patrol_rule'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: ['attackerDamageBonus'],
  },
  arena: {
    preBattleHooks: ['seed_tiebreak'],
    inBattleHooks: ['pvp_timeout_chain', 'arena_ranking_rule'],
    tieBreaker: 'SEED',
    acceptedParams: [],
  },
  tournament: {
    preBattleHooks: ['seed_tiebreak'],
    inBattleHooks: ['pvp_timeout_chain', 'tournament_bracket_rule'],
    tieBreaker: 'SEED',
    acceptedParams: [],
  },
  patrol_capital: {
    preBattleHooks: ['pve_player_tiebreak'],
    inBattleHooks: ['pve_timeout', 'capital_patrol_rule'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: ['attackerDamageBonus'],
  },
  rob: {
    preBattleHooks: ['seed_tiebreak', 'loot_objective'],
    inBattleHooks: ['pvp_timeout_chain', 'loot_objective'],
    tieBreaker: 'SEED',
    acceptedParams: ['attackerDamageBonus'],
  },
  nation_war: {
    preBattleHooks: ['seed_tiebreak', 'reinforcement_slots'],
    inBattleHooks: ['pvp_timeout_chain', 'nation_objective'],
    tieBreaker: 'SEED',
    acceptedParams: ['reinforcementRage'],
  },
  resource: {
    preBattleHooks: ['seed_tiebreak', 'resource_claim'],
    inBattleHooks: ['pvp_timeout_chain', 'resource_claim'],
    tieBreaker: 'SEED',
    acceptedParams: ['attackerDamageBonus'],
  },
  guild_war: {
    preBattleHooks: ['seed_tiebreak', 'guild_objective'],
    inBattleHooks: ['pvp_timeout_chain', 'guild_objective'],
    tieBreaker: 'SEED',
    acceptedParams: ['reinforcementRage'],
  },
  guild_raid: {
    preBattleHooks: ['seed_tiebreak', 'raid_boss_objective'],
    inBattleHooks: ['pvp_timeout_chain', 'raid_boss_objective'],
    tieBreaker: 'SEED',
    acceptedParams: ['reinforcementRage'],
  },
  create: {
    preBattleHooks: ['bootstrap_only'],
    inBattleHooks: [],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: [],
  },
  divinity: {
    preBattleHooks: ['seed_tiebreak', 'divinity_rule'],
    inBattleHooks: ['pvp_timeout_chain', 'divinity_rule'],
    tieBreaker: 'SEED',
    acceptedParams: ['attackerDamageBonus'],
  },
  trial: {
    preBattleHooks: ['pve_player_tiebreak'],
    inBattleHooks: ['pve_timeout', 'trial_objective'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: ['attackerDamageBonus'],
  },
  sealdevil: {
    preBattleHooks: ['pve_player_tiebreak'],
    inBattleHooks: ['pve_timeout', 'sealdevil_objective'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: ['attackerDamageBonus'],
  },
  digongtan: {
    preBattleHooks: ['pve_player_tiebreak'],
    inBattleHooks: ['pve_timeout', 'digongtan_objective'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: [],
  },
  sealmonster: {
    preBattleHooks: ['pve_player_tiebreak'],
    inBattleHooks: ['pve_timeout', 'sealmonster_objective'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: ['attackerDamageBonus'],
  },
  convoy: {
    preBattleHooks: ['pve_player_tiebreak', 'convoy_escort'],
    inBattleHooks: ['pve_timeout', 'convoy_escort'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: ['attackerDamageBonus'],
  },
  shenjianglu: {
    preBattleHooks: ['pve_player_tiebreak'],
    inBattleHooks: ['pve_timeout', 'shenjianglu_objective'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: [],
  },
  earthpavilion12: {
    preBattleHooks: ['pve_player_tiebreak'],
    inBattleHooks: ['pve_timeout', 'earthpavilion_12_rule'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: [],
  },
  earthpavilion34: {
    preBattleHooks: ['pve_player_tiebreak'],
    inBattleHooks: ['pve_timeout', 'earthpavilion_34_rule'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: [],
  },
  earthpavilion5: {
    preBattleHooks: ['pve_player_tiebreak'],
    inBattleHooks: ['pve_timeout', 'earthpavilion_5_rule'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: [],
  },
  AssaultStrongHol: {
    preBattleHooks: ['pve_player_tiebreak', 'stronghold_wave'],
    inBattleHooks: ['pve_timeout', 'stronghold_wave'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: ['attackerDamageBonus'],
  },
  duizesi: {
    preBattleHooks: ['pve_player_tiebreak'],
    inBattleHooks: ['pve_timeout', 'duizesi_objective'],
    tieBreaker: 'PLAYER_ON_TIE',
    acceptedParams: [],
  },
};

export interface BattleFieldProfile extends BattleFieldBehavior {
  id: number;
  type: BattleFieldType;
  fieldMask: number | null;
  desc: string;
}

export function getBattleFieldBehavior(type: BattleFieldType): BattleFieldBehavior {
  return BATTLE_FIELD_BEHAVIORS[type];
}

export interface ParsedPassiveEffectType extends PassiveEffectTypeRow {
  category: PassiveEffectCategory;
  conditionBits: number[];
}

export interface BattleParityIndex {
  data: BattleParityData;
  tableCounts: Record<string, number>;
  armyTemplatesById: Map<number, ArmyTemplateRow>;
  armysById: Map<number, ArmyRow>;
  armysByTemplateId: Map<number, ArmyRow[]>;
  armySchoolsById: Map<number, ArmySchoolRow>;
  armyTemplatesBySchoolId: Map<number, ArmyTemplateRow[]>;
  armySizesById: Map<number, ArmySizeRow>;
  armyTemplatesBySizeId: Map<number, ArmyTemplateRow[]>;
  armyCategorysById: Map<number, ArmyCategoryRow>;
  armyCategorysByName: Map<string, ArmyCategoryRow>;
  armyNamesById: Map<number, ArmyNameRow>;
  armyStarStartsByArmyId: Map<number, ArmyStarStartRow>;
  armyStarsById: Map<number, ArmyStarRow>;
  armyStarsByForm: Map<number, ArmyStarRow[]>;
  starTechsById: Map<number, StarTechRow>;
  starTechsByValue: Map<number, StarTechRow>;
  skillsById: Map<number, SkillRow>;
  specialitysById: Map<number, SpecialityRow>;
  passiveEffectTypesById: Map<number, PassiveEffectTypeRow>;
  passiveEffectTypesByName: Map<string, PassiveEffectTypeRow>;
  buffTablesById: Map<number, BuffTableRow>;
  battleBuffersById: Map<number, BattleBufferRow>;
  battleBufferEffectsByBufferId: Map<number, BattleBufferEffectRow[]>;
  battleCdsById: Map<number, BattleCdRow>;
  battleEffectsById: Map<number, BattleEffectRow>;
  battleFieldsById: Map<number, BattleFieldRow>;
  battleFieldsByType: Map<BattleFieldType, BattleFieldRow>;
  battleReportStoragesById: Map<number, BattleReportStorageRow>;
  battleTypesById: Map<number, BattleTypeRow>;
  battleValueCategorysById: Map<number, BattleValueCategoryRow>;
  battleValueCategorysByName: Map<string, BattleValueCategoryRow>;
  battleValueRanksById: Map<number, BattleValueRankRow>;
  battleValueRanksByName: Map<string, BattleValueRankRow>;
  battleValuesById: Map<number, BattleValueRow>;
  battleValuesSorted: BattleValueRow[];
  cooldownsById: Map<number, CooldownRow>;
  expRequiresByLevel: Map<number, ExpRequireRow>;
  expRequireCharactersByLevel: Map<number, ExpRequireCharacterRow>;
  skillAnimationsById: Map<number, SkillAnimationRow>;
  skillAnimations: SkillAnimationRow[];
  skillAnimationOverridesById: Map<number, SkillAnimationOverrideRow>;
  skillAnimationOverridesBySkillId: Map<number, SkillAnimationOverrideRow[]>;
  skillSoundsById: Map<number, SkillSoundRow>;
  skillSounds: SkillSoundRow[];
  troopAnimationsById: Map<number, TroopAnimationRow>;
}

function pushToArrayMap<T>(map: Map<number, T[]>, key: number | undefined, value: T): void {
  if (key === undefined) return;
  const bucket = map.get(key);
  if (bucket) bucket.push(value);
  else map.set(key, [value]);
}

function byNumericId<T extends { id?: number }>(rows: readonly T[]): Map<number, T> {
  const map = new Map<number, T>();
  for (const row of rows) {
    if (typeof row.id === 'number') map.set(row.id, row);
  }
  return map;
}

export function createBattleParityIndex(data: BattleParityData): BattleParityIndex {
  const t = data.tables;
  const armysByTemplateId = new Map<number, ArmyRow[]>();
  for (const row of t.armys) pushToArrayMap(armysByTemplateId, row.idarmy_template, row);

  const armyTemplatesBySchoolId = new Map<number, ArmyTemplateRow[]>();
  const armyTemplatesBySizeId = new Map<number, ArmyTemplateRow[]>();
  for (const row of t.army_templates) {
    pushToArrayMap(armyTemplatesBySchoolId, row.army_school, row);
    pushToArrayMap(armyTemplatesBySizeId, row.idarmy_size, row);
  }

  const armyStarsById = byNumericId(t.army_stars);
  const armyStarStartsByArmyId = new Map<number, ArmyStarStartRow>();
  const armyStarsByForm = new Map<number, ArmyStarRow[]>();
  for (const start of t.army_star_starts) {
    armyStarStartsByArmyId.set(start.armyid, start);
    const rows = t.army_stars
      .filter((row) => row.id >= start.start_id && row.id <= start.max_id)
      .sort((a, b) => a.value - b.value || a.id - b.id);
    armyStarsByForm.set(start.armyid, rows);
  }

  const battleBufferEffectsByBufferId = new Map<number, BattleBufferEffectRow[]>();
  for (const row of t.battle_buffer_effects) {
    pushToArrayMap(battleBufferEffectsByBufferId, row.idbuffer, row);
  }

  const battleFieldsById = byNumericId(t.battle_fields);
  const battleFieldsByType = new Map<BattleFieldType, BattleFieldRow>();
  for (const row of t.battle_fields) battleFieldsByType.set(row.type, row);

  const skillAnimationOverridesBySkillId = new Map<number, SkillAnimationOverrideRow[]>();
  for (const row of t.skill_animation_overrides) {
    pushToArrayMap(skillAnimationOverridesBySkillId, row.idskill, row);
  }

  return {
    data,
    tableCounts: { ...data.meta.tableCounts },
    armyTemplatesById: byNumericId(t.army_templates),
    armysById: byNumericId(t.armys),
    armysByTemplateId,
    armySchoolsById: byNumericId(t.army_schools),
    armyTemplatesBySchoolId,
    armySizesById: byNumericId(t.army_sizes),
    armyTemplatesBySizeId,
    armyCategorysById: byNumericId(t.army_categorys),
    armyCategorysByName: new Map(t.army_categorys.map((row) => [row.name, row])),
    armyNamesById: byNumericId(t.army_names),
    armyStarStartsByArmyId,
    armyStarsById,
    armyStarsByForm,
    starTechsById: byNumericId(t.star_techs),
    starTechsByValue: new Map(t.star_techs.map((row) => [row.value, row])),
    skillsById: byNumericId(t.skills),
    specialitysById: byNumericId(t.specialitys),
    passiveEffectTypesById: byNumericId(t.passive_effect_types),
    passiveEffectTypesByName: new Map(t.passive_effect_types.map((row) => [row.name, row])),
    buffTablesById: byNumericId(t.buff_tables),
    battleBuffersById: byNumericId(t.battle_buffers),
    battleBufferEffectsByBufferId,
    battleCdsById: byNumericId(t.battle_cds),
    battleEffectsById: byNumericId(t.battle_effects),
    battleFieldsById,
    battleFieldsByType,
    battleReportStoragesById: byNumericId(t.battle_report_storages),
    battleTypesById: byNumericId(t.battle_types),
    battleValueCategorysById: byNumericId(t.battle_value_categorys),
    battleValueCategorysByName: new Map(t.battle_value_categorys.map((row) => [row.name, row])),
    battleValueRanksById: byNumericId(t.battle_value_ranks),
    battleValueRanksByName: new Map(t.battle_value_ranks.map((row) => [row.desc, row])),
    battleValuesById: byNumericId(t.battle_values),
    battleValuesSorted: [...t.battle_values].sort(
      (a, b) => a.battle_value - b.battle_value || a.id - b.id,
    ),
    cooldownsById: new Map(t.cooldowns.map((row) => [row.idcooldown, row])),
    expRequiresByLevel: new Map(t.exp_requires.map((row) => [row.level, row])),
    expRequireCharactersByLevel: new Map(
      t.exp_require_characters.map((row) => [row.level, row]),
    ),
    skillAnimationsById: byNumericId(t.skill_animations),
    skillAnimations: t.skill_animations,
    skillAnimationOverridesById: byNumericId(t.skill_animation_overrides),
    skillAnimationOverridesBySkillId,
    skillSoundsById: byNumericId(t.skill_sounds),
    skillSounds: t.skill_sounds,
    troopAnimationsById: byNumericId(t.troop_animations),
  };
}

export interface ArmyTemplateProfile {
  template: ArmyTemplateRow;
  school: ArmySchoolRow | null;
  size: ArmySizeRow | null;
  counter: {
    skillId: number | null;
    skillType: number | null;
    backSkillId: number | null;
    backSkillType: number | null;
    backRatio: number | null;
  };
  growth: {
    attack: number | null;
    defence: number | null;
    spell: number | null;
  };
}

/**
 * `army_templates.army_school` 在原表使用偶数编码：2/4/.../20 对应
 * `army_schools.id` 1..10（刀/骑/枪/弓/机械/妖魔/仙法/神兽/辅助/英雄）。
 * 极少数特殊行（缺失或 16340 哨兵）返回 null，不做臆造映射。
 */
export function normalizeArmyTemplateSchoolId(rawSchool: number): number | null {
  if (!Number.isInteger(rawSchool)) return null;
  if (rawSchool >= 2 && rawSchool <= 20 && rawSchool % 2 === 0) return rawSchool / 2;
  if (rawSchool >= 1 && rawSchool <= 9 && rawSchool % 2 === 1) return rawSchool;
  return null;
}

export function getArmyTemplateProfile(
  index: BattleParityIndex,
  templateId: number,
): ArmyTemplateProfile | null {
  const template = index.armyTemplatesById.get(templateId);
  if (!template) return null;
  const normalizedSchoolId =
    template.army_school === undefined
      ? null
      : normalizeArmyTemplateSchoolId(template.army_school);
  return {
    template,
    school:
      normalizedSchoolId === null
        ? null
        : index.armySchoolsById.get(normalizedSchoolId) ?? null,
    size:
      template.idarmy_size === undefined
        ? null
        : index.armySizesById.get(template.idarmy_size) ?? null,
    counter: {
      skillId: template.counter_skill_id ?? null,
      skillType: template.counter_skill_type ?? null,
      backSkillId: template.counterback_skill_id ?? null,
      backSkillType: template.counterback_skill_type ?? null,
      backRatio: template.counterback_skill_ratio ?? null,
    },
    growth: {
      attack: template.attack_modify_grow ?? null,
      defence: template.defence_modify_grow ?? null,
      spell: template.spell_modify_grow ?? null,
    },
  };
}

export function isValidArmySchoolAndSize(
  index: BattleParityIndex,
  rawArmySchool: number,
  sizeId: number,
): boolean {
  const size = index.armySizesById.get(sizeId);
  const schoolId = normalizeArmyTemplateSchoolId(rawArmySchool);
  return (
    schoolId !== null &&
    index.armySchoolsById.has(schoolId) &&
    size !== undefined &&
    Number.isInteger(size.x) &&
    Number.isInteger(size.y) &&
    size.x >= 2 &&
    size.x <= 8 &&
    size.y >= 2 &&
    size.y <= 8 &&
    size.x % 2 === 0 &&
    size.y % 2 === 0
  );
}

export function parseSpecialityEffects(
  row: Pick<
    SpecialityRow,
    | 'effect1'
    | 'effect2'
    | 'effect3'
    | 'effect1_param1'
    | 'effect1_param2'
    | 'effect1_param3'
    | 'effect1_param4'
    | 'effect1_param5'
    | 'effect2_param1'
    | 'effect2_param2'
    | 'effect2_param3'
    | 'effect2_param4'
    | 'effect2_param5'
    | 'effect3_param1'
    | 'effect3_param2'
    | 'effect3_param3'
    | 'effect3_param4'
    | 'effect3_param5'
  >,
): SpecialityEffectDescriptor[] {
  const out: SpecialityEffectDescriptor[] = [];
  const raw = row as unknown as Record<string, unknown>;
  for (const slot of [1, 2, 3] as const) {
    const kind = raw[`effect${slot}`];
    if (typeof kind !== 'string' || kind.length === 0) continue;
    const params: string[] = [];
    for (let paramIndex = 1; paramIndex <= 5; paramIndex += 1) {
      const value = raw[`effect${slot}_param${paramIndex}`];
      if (value === undefined) continue;
      params.push(typeof value === 'string' ? value : String(value));
    }
    out.push({ slot, kind, params });
  }
  return out;
}

export function parsePassiveEffectType(row: PassiveEffectTypeRow): ParsedPassiveEffectType {
  return {
    ...row,
    category: classifyPassiveEffect(row.name),
    conditionBits: decodePassiveCondition(row.condition),
  };
}

export function getBattleFieldProfile(
  index: BattleParityIndex,
  type: BattleFieldType,
): BattleFieldProfile | null {
  const row = index.battleFieldsByType.get(type);
  if (!row) return null;
  return {
    id: row.id,
    type: row.type,
    fieldMask: row.field ?? null,
    desc: row.desc,
    ...BATTLE_FIELD_BEHAVIORS[type],
  };
}

export function buffImmunityTag(buffName: string | undefined, buffId: number): string {
  const name = buffName ?? '';
  if (name.includes('封技')) return 'SILENCE';
  if (name.includes('束缚') || name.includes('混乱')) return 'STUN';
  if (name.includes('毒')) return 'POISON';
  if (name.includes('斩杀')) return 'EXECUTE';
  if (name.includes('抽怒') || name.includes('怒气降低')) return 'RAGE_DOWN';
  if (name.includes('驱散')) return 'DISPEL';
  return `BUFF:${buffId}`;
}

function parseInteger(value: string | undefined): number | null {
  if (value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
}

function collectResolutionHints(effects: readonly SpecialityEffectDescriptor[], index: BattleParityIndex): {
  immunities: string[];
  startShields: ParityShieldGrant[];
  fatalShield?: ParityShieldGrant;
} {
  const immunities = new Set<string>();
  const startShields: ParityShieldGrant[] = [];
  let fatalShield: ParityShieldGrant | undefined;

  for (const effect of effects) {
    if (effect.kind === 'spec_immune_buff') {
      const buffId = parseInteger(effect.params[0]);
      if (buffId === null) continue;
      immunities.add(buffImmunityTag(index.buffTablesById.get(buffId)?.name, buffId));
    } else if (effect.kind === 'spec_act_skill_before_battle') {
      const skillId = parseInteger(effect.params[0]);
      if (skillId === null) continue;
      const skill = index.skillsById.get(skillId);
      if (!skill || skill.buff_id === undefined || (skill.damage_addition ?? 0) <= 0) continue;
      const buff = index.buffTablesById.get(skill.buff_id);
      if (!buff || !(buff.name.includes('盾') || buff.name.includes('吸收'))) continue;
      startShields.push({
        amount: Math.max(0, Math.floor(skill.damage_addition ?? 0)),
        duration: Math.max(0, Math.floor(skill.buffer_duration ?? 0)),
        sourceSkillId: skillId,
        buffTableId: skill.buff_id,
        trigger: 'BATTLE_START',
      });
    } else if (effect.kind === 'spec_fatal_hit_buff') {
      const buffId = parseInteger(effect.params[0]);
      const amount = parseInteger(effect.params[2]) ?? 0;
      if (buffId === null || amount <= 0) continue;
      const buff = index.buffTablesById.get(buffId);
      if (!buff || !(buff.name.includes('盾') || buff.name.includes('吸收'))) continue;
      fatalShield = {
        amount,
        duration: Math.max(0, parseInteger(effect.params[1]) ?? 0),
        buffTableId: buffId,
        trigger: 'FATAL_HIT',
      };
    }
  }

  return { immunities: [...immunities], startShields, fatalShield };
}

/** 将原表 specialitys 行转换成可 JSON 序列化的战斗快照（解析 linked skill/buff）。 */
export function toBattleSpecialitySnapshot(
  row: SpecialityRow,
  index: BattleParityIndex,
): BattleSpecialitySnapshot {
  const effects = parseSpecialityEffects(row);
  const hints = collectResolutionHints(effects, index);
  return {
    id: row.id,
    ...(row.name ? { name: row.name } : {}),
    ...(row.desc !== undefined ? { description: row.desc } : {}),
    effects: effects.map((effect) => ({
      slot: effect.slot,
      kind: effect.kind,
      params: [...effect.params],
    })),
    immunities: hints.immunities,
    startShields: hints.startShields,
    ...(hints.fatalShield ? { fatalShield: hints.fatalShield } : {}),
  };
}

export function resolveSpecialitySnapshotTraits(
  snapshot: BattleSpecialitySnapshot,
): ResolvedParityTraits {
  return resolveSpecialityTraits(snapshot.effects, {
    immunities: snapshot.immunities,
    startShields: snapshot.startShields,
    fatalShield: snapshot.fatalShield,
  });
}

export function getSpecialitySnapshot(
  index: BattleParityIndex,
  specialityId: number,
): BattleSpecialitySnapshot | null {
  const row = index.specialitysById.get(specialityId);
  return row ? toBattleSpecialitySnapshot(row, index) : null;
}

export function resolveSpecialityRow(
  index: BattleParityIndex,
  specialityId: number,
): { snapshot: BattleSpecialitySnapshot; traits: ResolvedParityTraits } | null {
  const snapshot = getSpecialitySnapshot(index, specialityId);
  if (!snapshot) return null;
  return { snapshot, traits: resolveSpecialitySnapshotTraits(snapshot) };
}

export function getExpRequirement(
  index: BattleParityIndex,
  level: number,
  kind: 'character' | 'world' = 'character',
): number | null {
  const row =
    kind === 'character'
      ? index.expRequireCharactersByLevel.get(level)
      : index.expRequiresByLevel.get(level);
  return row?.exp ?? null;
}

