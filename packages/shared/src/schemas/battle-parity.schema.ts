/**
 * WP0 原版战斗内核 30 表快照 — Zod 单一数据源。
 *
 * 字段名保持 `raw_assets/_decoded_tables.pkl` 原样（包括 `aritfact_value` 等历史拼写，待 D-05 专项迁移至 device），
 * 仅对真实存在的字段建模；源表中部分行缺失的键在 Schema 中为 optional，
 * 不补造默认值。数据文件：data/tables/seed/battle-parity.json。
 */
import { z } from 'zod';

export const BATTLE_PARITY_SCHEMA_VERSION = '1.0.0' as const;
export const BATTLE_PARITY_WP = 'WP0' as const;

export const BATTLE_PARITY_TABLE_NAMES = [
  'army_categorys',
  'army_names',
  'army_schools',
  'army_sizes',
  'army_star_starts',
  'army_stars',
  'army_templates',
  'armys',
  'battle_buffer_effects',
  'battle_buffers',
  'battle_cds',
  'battle_effects',
  'battle_fields',
  'battle_report_storages',
  'battle_types',
  'battle_value_categorys',
  'battle_value_ranks',
  'battle_values',
  'buff_tables',
  'cooldowns',
  'exp_require_characters',
  'exp_requires',
  'passive_effect_types',
  'skill_animation_overrides',
  'skill_animations',
  'skill_sounds',
  'skills',
  'specialitys',
  'star_techs',
  'troop_animations',
] as const;
export type BattleParityTableName = (typeof BATTLE_PARITY_TABLE_NAMES)[number];

export const BATTLE_PARITY_EXPECTED_COUNTS = {
  army_categorys: 376,
  army_names: 2371,
  army_schools: 10,
  army_sizes: 16,
  army_star_starts: 4,
  army_stars: 760,
  army_templates: 551,
  armys: 11730,
  battle_buffer_effects: 48,
  battle_buffers: 19,
  battle_cds: 15,
  battle_effects: 562,
  battle_fields: 24,
  battle_report_storages: 1,
  battle_types: 3,
  battle_value_categorys: 8,
  battle_value_ranks: 8,
  battle_values: 110,
  buff_tables: 294,
  cooldowns: 6,
  exp_require_characters: 120,
  exp_requires: 110,
  passive_effect_types: 84,
  skill_animation_overrides: 19,
  skill_animations: 541,
  skill_sounds: 291,
  skills: 3165,
  specialitys: 1415,
  star_techs: 196,
  troop_animations: 222,
} as const satisfies Record<BattleParityTableName, number>;

export const BATTLE_FIELD_TYPES = [
  'siege',
  'duel',
  'patrol_area',
  'arena',
  'tournament',
  'patrol_capital',
  'rob',
  'nation_war',
  'resource',
  'guild_war',
  'guild_raid',
  'create',
  'divinity',
  'trial',
  'sealdevil',
  'digongtan',
  'sealmonster',
  'convoy',
  'shenjianglu',
  'earthpavilion12',
  'earthpavilion34',
  'earthpavilion5',
  'AssaultStrongHol',
  'duizesi',
] as const;
export type BattleFieldType = (typeof BATTLE_FIELD_TYPES)[number];

const Int = z.number().int();
const Num = z.number();
const Text = z.string();
const Flag = z.boolean();

const ArmyCategoryRowSchema = z
  .object({
    id: Int.optional(),
    name: Text,
    desc: Text,
  })
  .strict();

const ArmyNameRowSchema = z.object({ id: Int, text_chs: Text }).strict();

const ArmySchoolRowSchema = z.object({ id: Int, name: Text }).strict();

const ArmySizeRowSchema = z.object({ id: Int, x: Int, y: Int }).strict();

const ArmyStarStartRowSchema = z.object({ armyid: Int, start_id: Int, max_id: Int }).strict();

const ArmyStarRowSchema = z
  .object({
    id: Int,
    type: Text,
    param: Int,
    practice: Int,
    tooltip: Int,
    value: Int,
    isall: Flag.optional(),
    reqlevel: Int.optional(),
    divine_soul: Int.optional(),
  })
  .strict();

const ArmyTemplateRowSchema = z
  .object({
    id: Int,
    name: Text.optional(),
    desc_common: Text.optional(),
    desc_detail: Text.optional(),
    hitpoint: Num.optional(),
    damage_min: Num.optional(),
    damage_max: Num.optional(),
    physic_resist: Num.optional(),
    spell_resist: Num.optional(),
    skill: Int.optional(),
    attack_modify_grow: Num.optional(),
    defence_modify_grow: Num.optional(),
    spell_modify_grow: Num.optional(),
    recruit_price_modify: Num.optional(),
    army_school: Int.optional(),
    idarmy_size: Int.optional(),
    style: Int.optional(),
    model_num: Int.optional(),
    model_name_male: Text.optional(),
    model_name_female: Text.optional(),
    icon: Int.optional(),
    counter_skill_id: Int.optional(),
    counterback_skill_id: Int.optional(),
    counterback_skill_type: Int.optional(),
    counterback_skill_ratio: Num.optional(),
    counter_skill_type: Int.optional(),
    main_char_army: Flag.optional(),
    main_char_gift_skill: Int.optional(),
    spec1: Int.optional(),
    spec2: Int.optional(),
    spec3: Int.optional(),
  })
  .strict();

const ArmyRowSchema = z
  .object({
    id: Int,
    idarmy_template: Int.optional(),
    name: Text,
    icon: Int.optional(),
    strength: Int.optional(),
    leadership: Int.optional(),
    power: Int.optional(),
    soldier: Int.optional(),
    attack: Int.optional(),
    defence: Int.optional(),
    spell: Int.optional(),
    activeskill: Int.optional(),
    proficiency_level_add: Num.optional(),
    soldier_add: Num.optional(),
    attack_add: Num.optional(),
    defence_add: Num.optional(),
    spell_add: Num.optional(),
    rank_attack_add: Num.optional(),
    rank_defence_add: Num.optional(),
    hit: Int.optional(),
    resilience: Int.optional(),
    hit_add: Num.optional(),
    strength_add: Num.optional(),
    leadership_add: Num.optional(),
    power_add: Num.optional(),
    weapon_enchant: Int.optional(),
    weapon_enchant_add: Num.optional(),
    armor_enchant: Int.optional(),
    armor_enchant_add: Num.optional(),
    heroic: Int.optional(),
    heroic_add: Num.optional(),
    crit: Int.optional(),
    crit_add: Num.optional(),
    crit_resist: Int.optional(),
    crit_resist_add: Num.optional(),
    rank_attack: Int.optional(),
    rank_defence: Int.optional(),
    fixeddamage: Num.optional(),
    fixeddamage_add: Num.optional(),
    fixedprotection: Num.optional(),
    fixedprotection_add: Num.optional(),
    dodge: Int.optional(),
    dodge_add: Num.optional(),
    resilience_add: Num.optional(),
    spec1: Int.optional(),
    spec2: Int.optional(),
    spec3: Int.optional(),
    category: Int.optional(),
  })
  .strict();

const BattleBufferEffectRowSchema = z
  .object({ id: Int, idbuffer: Int, name: Text, param: Int })
  .strict();

const BattleBufferRowSchema = z
  .object({
    id: Int,
    type: Int,
    show_type: Int,
    stage_type: Int,
    icon: Int.optional(),
    sub_id: Int,
  })
  .strict();

const BattleCdRowSchema = z.object({ id: Int, cd_time: Int }).strict();

const BattleEffectRowSchema = z
  .object({
    id: Int,
    area_type: Int.optional(),
    name: Text,
    speed_scale: Num,
    mobile_scale: Num,
  })
  .strict();

const BattleFieldRowSchema = z
  .object({
    id: Int,
    field: Int.optional(),
    type: z.enum(BATTLE_FIELD_TYPES),
    desc: Text,
  })
  .strict();

const BattleReportStorageRowSchema = z
  .object({
    id: Int,
    character_recent_limit: Int,
    character_saved_limit: Int,
    store_period_length: Int,
  })
  .strict();

const BattleTypeRowSchema = z.object({ id: Int, name: Text, desc: Text }).strict();

const BattleValueCategoryRowSchema = z.object({ id: Int, name: Text, unlock: Text }).strict();

const BattleValueRankRowSchema = z
  .object({
    id: Int,
    desc: Text,
    rank_b: Num,
    rank_a: Num,
    rank_s: Num,
  })
  .strict();

const BattleValueRowSchema = z
  .object({
    id: Int,
    equip_value: Int,
    aritfact_value: Int,
    amulet_value: Int,
    startech_value: Int,
    spirit_value: Int,
    general_value: Int,
    battle_value: Int,
    armystar_value: Int.optional(),
    devinestar_value: Int.optional(),
  })
  .strict();

const BuffTableRowSchema = z
  .object({
    id: Int,
    name: Text,
    trigger_effect_id: Int.optional(),
    can_renew: Flag.optional(),
    level_effective: Int.optional(),
    type: Int,
    counter: Int.optional(),
    chase_skill_id: Int.optional(),
    be_chased_type: Int.optional(),
    effect_id: Int.optional(),
    hit_effect_id: Int.optional(),
    add_sound: Text.optional(),
    hit_sound: Text.optional(),
    hit_damage_type: Int.optional(),
    end_skill: Int.optional(),
    spec0: Int.optional(),
    trigger_skill: Int.optional(),
    caster_set: Flag.optional(),
    link_type: Int.optional(),
    be_dispeled_skill: Int.optional(),
    equal_id: Int.optional(),
  })
  .strict();

const CooldownRowSchema = z
  .object({
    idcooldown: Int,
    idconsume_tip: Int.optional(),
    name: Text,
    desc: Text,
    gold_consume: Int.optional(),
  })
  .strict();

const ExpRequireCharacterRowSchema = z.object({ level: Int, exp: Int }).strict();
const ExpRequireRowSchema = z.object({ level: Int, exp: Int.optional() }).strict();

const PassiveEffectTypeRowSchema = z.object({ id: Int, name: Text, condition: Int }).strict();

const SkillAnimationOverrideRowSchema = z
  .object({ id: Int, idskill: Int, variation: Int, idskill_animation: Int })
  .strict();

const SkillAnimationRowSchema = z
  .object({
    id: Int.optional(),
    skill_move_type: Int,
    distributed_delay_table: Text,
    skill_handle_animation: Int.optional(),
    skill_fly_effect_time: Num.optional(),
    skill_action_animation: Int.optional(),
    skill_handle_time: Num.optional(),
    skill_attack_effect_time: Num.optional(),
    skill_fly_effect_during_time: Num.optional(),
    skill_hit_effect: Int.optional(),
    skill_hit_effect_time: Num.optional(),
    skill_action_time: Num.optional(),
    skill_handle_effect: Int.optional(),
    skill_hit_delay_time: Num.optional(),
    skill_fly_effect_id: Int.optional(),
    skill_fly_effect_start_time: Num.optional(),
    damage_shake_camera: Flag.optional(),
    blow_away_when_dead: Flag.optional(),
    skill_attack_effect: Int.optional(),
    light_setting: Int.optional(),
    skill_transform_effect: Int.optional(),
    skill_transform_effect_time: Num.optional(),
    skill_transform_delay: Num.optional(),
  })
  .strict();

const SkillSoundRowSchema = z
  .object({
    id: Int.optional(),
    hit_effect: Text.optional(),
    fly_effect: Text.optional(),
    attack: Text.optional(),
    handle: Text.optional(),
  })
  .strict();

const SkillRowSchema = z
  .object({
    id: Int,
    name: Text,
    icon: Int.optional(),
    type: Int,
    desc_common: Text.optional(),
    desc_detail: Text.optional(),
    rage_get: Int.optional(),
    attack_distance: Int,
    damage_type: Int,
    target_select: Int,
    attack_area_type: Int,
    attack_area_value: Int.optional(),
    hitrate_modify: Num.optional(),
    critical_modify: Num.optional(),
    critical_rate_modify: Num.optional(),
    can_not_counter: Int.optional(),
    descpic: Text,
    buff_hit_limit: Int,
    subskill_ratio: Num.optional(),
    chase_skill_id: Int,
    good_buff_chase_skill_id: Int,
    rage_hit: Int.optional(),
    damage_modify: Num.optional(),
    idskill_animation: Int.optional(),
    combo_count: Int.optional(),
    combo_ratio: Num.optional(),
    rage_consume: Int.optional(),
    rage_cast: Int.optional(),
    rage_limit: Int.optional(),
    damage_addition: Int.optional(),
    damage_level_addition: Int.optional(),
    skill_sub1: Int.optional(),
    skill_sub2: Int.optional(),
    skill_sub3: Int.optional(),
    transform_idskill: Int.optional(),
    transform_idarmy: Int.optional(),
    spell_modify: Num.optional(),
    buffer_hitrate: Num.optional(),
    buffer_duration: Int.optional(),
    buff_id: Int.optional(),
    buff_param: Int.optional(),
    passive_skill: Int.optional(),
    target_select_onlyonce: Flag.optional(),
    isMainCharSkill: Flag.optional(),
    limited_army: Int.optional(),
    attack_modify: Num.optional(),
    defence_modify: Num.optional(),
    former_skill: Int.optional(),
  })
  .strict();

const SpecialityRowSchema = z
  .object({
    id: Int,
    name: Text,
    icon: Int.optional(),
    desc: Text.optional(),
    effect1: Text.optional(),
    effect1_param1: Text.optional(),
    effect1_param2: Text.optional(),
    effect1_param3: Text.optional(),
    effect1_param4: Text,
    effect1_param5: Text,
    effect2: Text.optional(),
    effect2_param1: Text.optional(),
    effect2_param2: Text,
    effect2_param3: Text,
    effect2_param4: Text,
    effect2_param5: Text,
    effect3: Text.optional(),
    effect3_param1: Text,
    effect3_param2: Text,
    effect3_param3: Text,
    effect3_param4: Text,
    effect3_param5: Text,
    isMainCharSpec: Flag.optional(),
  })
  .strict();

const StarTechRowSchema = z
  .object({
    id: Int,
    color: Int.optional(),
    name: Text,
    require_practice: Int,
    bonus1_type: Text,
    bonus1_param: Int,
    value: Int,
    bonus2_type: Text.optional(),
    bonus2_param: Int.optional(),
    bonus3_type: Text.optional(),
    bonus3_param: Int.optional(),
  })
  .strict();

const TroopAnimationRowSchema = z
  .object({
    id: Int,
    desc: Text,
    name: Text,
    attack01_anim: Text,
    attack02_anim: Text,
    attack03_anim: Text,
    attack04_anim: Text,
    attack01_trigger_time: Num,
    attack02_trigger_time: Num,
    attack03_trigger_time: Num,
    attack04_trigger_time: Num,
    move_start: Num,
    move_end: Num,
    hit_sound01: Text.optional(),
    hit_sound02: Text.optional(),
    hit_sound03: Text.optional(),
    hit_sound04: Text.optional(),
  })
  .strict();

export const BattleParityTablesSchema = z
  .object({
    army_categorys: z.array(ArmyCategoryRowSchema),
    army_names: z.array(ArmyNameRowSchema),
    army_schools: z.array(ArmySchoolRowSchema),
    army_sizes: z.array(ArmySizeRowSchema),
    army_star_starts: z.array(ArmyStarStartRowSchema),
    army_stars: z.array(ArmyStarRowSchema),
    army_templates: z.array(ArmyTemplateRowSchema),
    armys: z.array(ArmyRowSchema),
    battle_buffer_effects: z.array(BattleBufferEffectRowSchema),
    battle_buffers: z.array(BattleBufferRowSchema),
    battle_cds: z.array(BattleCdRowSchema),
    battle_effects: z.array(BattleEffectRowSchema),
    battle_fields: z.array(BattleFieldRowSchema),
    battle_report_storages: z.array(BattleReportStorageRowSchema),
    battle_types: z.array(BattleTypeRowSchema),
    battle_value_categorys: z.array(BattleValueCategoryRowSchema),
    battle_value_ranks: z.array(BattleValueRankRowSchema),
    battle_values: z.array(BattleValueRowSchema),
    buff_tables: z.array(BuffTableRowSchema),
    cooldowns: z.array(CooldownRowSchema),
    exp_require_characters: z.array(ExpRequireCharacterRowSchema),
    exp_requires: z.array(ExpRequireRowSchema),
    passive_effect_types: z.array(PassiveEffectTypeRowSchema),
    skill_animation_overrides: z.array(SkillAnimationOverrideRowSchema),
    skill_animations: z.array(SkillAnimationRowSchema),
    skill_sounds: z.array(SkillSoundRowSchema),
    skills: z.array(SkillRowSchema),
    specialitys: z.array(SpecialityRowSchema),
    star_techs: z.array(StarTechRowSchema),
    troop_animations: z.array(TroopAnimationRowSchema),
  })
  .strict();

const HexSha256Schema = z.string().regex(/^[a-f0-9]{64}$/);

export const BattleParityMetaSchema = z
  .object({
    wp: z.literal(BATTLE_PARITY_WP),
    sourceFile: z.string().min(1),
    sourceSha256: HexSha256Schema,
    extractor: z.string().min(1),
    schema: z.string().min(1),
    tableCount: z.literal(BATTLE_PARITY_TABLE_NAMES.length),
    rowCount: z.number().int().min(0),
    tableCounts: z.record(z.string(), z.number().int().min(0)),
    payloadSha256: HexSha256Schema,
    hashScope: z.string().min(1),
    rowOrder: z.literal('source'),
    missingTables: z.array(z.string()),
    missingFieldCounts: z.record(z.string(), z.record(z.string(), z.number().int().min(0))),
    rowsWithMissingFields: z.record(z.string(), z.number().int().min(0)),
    notes: z.array(z.string().min(1)),
  })
  .strict();

export const BattleParityDataSchema = z
  .object({
    schemaVersion: z.literal(BATTLE_PARITY_SCHEMA_VERSION),
    meta: BattleParityMetaSchema,
    tables: BattleParityTablesSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    const actualNames = Object.keys(data.tables).sort();
    const expectedNames = [...BATTLE_PARITY_TABLE_NAMES].sort();
    if (actualNames.join('\u0000') !== expectedNames.join('\u0000')) {
      ctx.addIssue({
        code: 'custom',
        path: ['tables'],
        message: `tables 必须恰好包含 30 张 WP0 表，实际: ${actualNames.join(', ')}`,
      });
    }

    const countKeys = Object.keys(data.meta.tableCounts).sort();
    if (countKeys.join('\u0000') !== expectedNames.join('\u0000')) {
      ctx.addIssue({
        code: 'custom',
        path: ['meta', 'tableCounts'],
        message: 'meta.tableCounts 必须逐表记录 30 张表的行数',
      });
    }

    if (data.meta.tableCount !== BATTLE_PARITY_TABLE_NAMES.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['meta', 'tableCount'],
        message: `meta.tableCount 必须为 ${BATTLE_PARITY_TABLE_NAMES.length}`,
      });
    }

    let total = 0;
    for (const name of BATTLE_PARITY_TABLE_NAMES) {
      const actual = data.tables[name].length;
      const reported = data.meta.tableCounts[name];
      total += actual;
      if (reported !== actual) {
        ctx.addIssue({
          code: 'custom',
          path: ['meta', 'tableCounts', name],
          message: `meta.tableCounts.${name}=${String(reported)} 与 tables.${name}.length=${actual} 不一致`,
        });
      }
    }
    if (data.meta.rowCount !== total) {
      ctx.addIssue({
        code: 'custom',
        path: ['meta', 'rowCount'],
        message: `meta.rowCount=${data.meta.rowCount} 与表行数合计 ${total} 不一致`,
      });
    }
    if (data.meta.missingTables.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['meta', 'missingTables'],
        message: `WP0 必需表缺失：${data.meta.missingTables.join(', ')}`,
      });
    }
  });

export type BattleParityData = z.infer<typeof BattleParityDataSchema>;
export type BattleParityTables = z.infer<typeof BattleParityTablesSchema>;
export type ArmyCategoryRow = z.infer<typeof ArmyCategoryRowSchema>;
export type ArmyNameRow = z.infer<typeof ArmyNameRowSchema>;
export type ArmySchoolRow = z.infer<typeof ArmySchoolRowSchema>;
export type ArmySizeRow = z.infer<typeof ArmySizeRowSchema>;
export type ArmyStarStartRow = z.infer<typeof ArmyStarStartRowSchema>;
export type ArmyStarRow = z.infer<typeof ArmyStarRowSchema>;
export type ArmyTemplateRow = z.infer<typeof ArmyTemplateRowSchema>;
export type ArmyRow = z.infer<typeof ArmyRowSchema>;
export type BattleBufferEffectRow = z.infer<typeof BattleBufferEffectRowSchema>;
export type BattleBufferRow = z.infer<typeof BattleBufferRowSchema>;
export type BattleCdRow = z.infer<typeof BattleCdRowSchema>;
export type BattleEffectRow = z.infer<typeof BattleEffectRowSchema>;
export type BattleFieldRow = z.infer<typeof BattleFieldRowSchema>;
export type BattleReportStorageRow = z.infer<typeof BattleReportStorageRowSchema>;
export type BattleTypeRow = z.infer<typeof BattleTypeRowSchema>;
export type BattleValueCategoryRow = z.infer<typeof BattleValueCategoryRowSchema>;
export type BattleValueRankRow = z.infer<typeof BattleValueRankRowSchema>;
export type BattleValueRow = z.infer<typeof BattleValueRowSchema>;
export type BuffTableRow = z.infer<typeof BuffTableRowSchema>;
export type CooldownRow = z.infer<typeof CooldownRowSchema>;
export type ExpRequireCharacterRow = z.infer<typeof ExpRequireCharacterRowSchema>;
export type ExpRequireRow = z.infer<typeof ExpRequireRowSchema>;
export type PassiveEffectTypeRow = z.infer<typeof PassiveEffectTypeRowSchema>;
export type SkillAnimationOverrideRow = z.infer<typeof SkillAnimationOverrideRowSchema>;
export type SkillAnimationRow = z.infer<typeof SkillAnimationRowSchema>;
export type SkillSoundRow = z.infer<typeof SkillSoundRowSchema>;
export type SkillRow = z.infer<typeof SkillRowSchema>;
export type SpecialityRow = z.infer<typeof SpecialityRowSchema>;
export type StarTechRow = z.infer<typeof StarTechRowSchema>;
export type TroopAnimationRow = z.infer<typeof TroopAnimationRowSchema>;
