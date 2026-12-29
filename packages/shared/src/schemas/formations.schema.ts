/**
 * Phase 9.5 WP4 — 阵型 parity 数据文件与客户端/服务端共用 API 契约。
 *
 * 注意：本文件只依赖 formulas/formations 与 zod，不引用 api.schema.ts，
 * 避免与 api.schema.ts（引用本文件的阵型选项/阵容预设 Schema）形成循环依赖。
 */
import { z } from 'zod';
import {
  DEFAULT_FORMATION_TEMPLATE_ID,
  FORMATION_EFFECT_KEYS,
  FORMATION_SPECIALITIES,
  FORMATION_TEMPLATE_IDS,
} from '../formulas/formations.js';

const IdSchema = z.string().min(1).max(96);
const NonNegInt = z.number().int().min(0);
const PosInt = z.number().int().positive();

/* -------------------------------------------------------------------------- */
/* 1. data/tables/seed/formations-parity.json（提取产物）                      */
/* -------------------------------------------------------------------------- */

export const FormationSpecialitySchema = z.enum(FORMATION_SPECIALITIES);
export type FormationSpecialityValue = z.infer<typeof FormationSpecialitySchema>;

export const FormationModifierKeySchema = z.enum(FORMATION_EFFECT_KEYS);
export type FormationModifierKeyValue = z.infer<typeof FormationModifierKeySchema>;

export const FormationTemplateIdSchema = z.enum(FORMATION_TEMPLATE_IDS);
export type FormationTemplateIdValue = z.infer<typeof FormationTemplateIdSchema>;

const FormationLocationRowShape = {
  location1: PosInt,
  location2: PosInt,
  location3: PosInt,
  location4: PosInt,
  location5: PosInt,
  location6: PosInt,
  location7: PosInt,
  location8: PosInt,
} as const;

export const FormationTemplateParityRowSchema = z
  .object({
    id: z.number().int().min(1).max(8),
    name: z.string().min(1).max(32),
    speciality: FormationSpecialitySchema,
    /** 原表 addition 为百分数（15 = +15%） */
    addition: z.number().min(0).max(100),
    icon: NonNegInt,
    ...FormationLocationRowShape,
    desc: z.string().min(1).max(400),
  })
  .strict();
export type FormationTemplateParityRow = z.infer<typeof FormationTemplateParityRowSchema>;

export const NewbieFormationParityRowSchema = z
  .object({
    id: PosInt,
    spot1: PosInt.optional(),
    spot2: PosInt.optional(),
    spot3: PosInt.optional(),
    spot4: PosInt.optional(),
    spot5: PosInt.optional(),
    spot6: PosInt.optional(),
    spot7: PosInt.optional(),
    spot8: PosInt.optional(),
  })
  .strict();
export type NewbieFormationParityRow = z.infer<typeof NewbieFormationParityRowSchema>;

export const FormationsParityFileSchema = z
  .object({
    meta: z
      .object({
        schemaVersion: z.literal(1),
        source: z.string().min(1),
        notes: z.array(z.string().min(1)),
        tableCounts: z
          .object({
            formation_templates: NonNegInt,
            newbie_formations: NonNegInt,
          })
          .strict(),
      })
      .strict(),
    formationTemplates: z.array(FormationTemplateParityRowSchema).length(8),
    newbieFormations: z.array(NewbieFormationParityRowSchema).length(16),
  })
  .strict()
  .superRefine((file, ctx) => {
    const templateIds = file.formationTemplates.map((row) => row.id);
    if (new Set(templateIds).size !== templateIds.length) {
      ctx.addIssue({ code: 'custom', path: ['formationTemplates'], message: 'formation_templates 存在重复 id' });
    }
    const newbieIds = file.newbieFormations.map((row) => row.id);
    if (new Set(newbieIds).size !== newbieIds.length) {
      ctx.addIssue({ code: 'custom', path: ['newbieFormations'], message: 'newbie_formations 存在重复 id' });
    }
    if (file.meta.tableCounts.formation_templates !== file.formationTemplates.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['meta', 'tableCounts', 'formation_templates'],
        message: 'tableCounts.formation_templates 与实际行数不一致',
      });
    }
    if (file.meta.tableCounts.newbie_formations !== file.newbieFormations.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['meta', 'tableCounts', 'newbie_formations'],
        message: 'tableCounts.newbie_formations 与实际行数不一致',
      });
    }
  });
export type FormationsParityFile = z.infer<typeof FormationsParityFileSchema>;

/* -------------------------------------------------------------------------- */
/* 2. 效果与只读配置投影                                                        */
/* -------------------------------------------------------------------------- */

export const FormationEffectsSchema = z.object({
  critRate: z.number().min(0).max(1),
  hitRate: z.number().min(0).max(1),
  dmgReduction: z.number().min(0).max(1),
  blockRate: z.number().min(0).max(1),
  dodgeRate: z.number().min(0).max(1),
  dmgBonus: z.number().min(0).max(1),
  critResist: z.number().min(0).max(1),
  counterRate: z.number().min(0).max(1),
  initiative: z.number().min(0).max(1),
});
export type FormationEffectsValue = z.infer<typeof FormationEffectsSchema>;

export const FormationOptionSchema = z.object({
  id: FormationTemplateIdSchema,
  name: z.string().min(1),
  speciality: FormationSpecialitySchema,
  /** 原表百分数（15 = +15%） */
  addition: z.number().min(0).max(100),
  modifierKey: FormationModifierKeySchema,
  modifierValue: z.number().min(0).max(1),
  effectText: z.string().min(1),
  desc: z.string().min(1),
  icon: NonNegInt,
  locations: z.array(PosInt).length(8),
  requiredLevel: z.number().int().min(1),
  /** 原版科技树阵型节点 ID（tech_orig_16..23）与玩家当前科技等级 */
  requiredTechId: z.string().min(1).optional(),
  techLevel: z.number().int().min(0).optional(),
  unlocked: z.boolean(),
  effects: FormationEffectsSchema,
});
export type FormationOption = z.infer<typeof FormationOptionSchema>;

export const NewbieFormationPreviewSchema = z.object({
  id: PosInt,
  /** 原表 spot1..spot8 归一化为 8 槽位；原表缺失的 spot 保留 null（不伪造 0）。 */
  spots: z.array(PosInt.nullable()).length(8),
});
export type NewbieFormationPreview = z.infer<typeof NewbieFormationPreviewSchema>;

export const FormationOptionsResponseSchema = z.object({
  currentTemplateId: FormationTemplateIdSchema.default(DEFAULT_FORMATION_TEMPLATE_ID),
  luoshuLevel: NonNegInt,
  deploySlots: z.number().int().min(1).max(8).optional(),
  /** 仅建筑提供的出战位（未叠加阵型科技），供客户端切换阵型时动态重算上限 */
  baseDeploySlots: z.number().int().min(1).max(8).optional(),
  unlockSource: z.string().min(1),
  formations: z.array(FormationOptionSchema).length(8),
  newbieFormations: z.array(NewbieFormationPreviewSchema).length(16),
  luoshu: z.object({
    level: NonNegInt,
    reserved: z.boolean(), // CC-01：阶段7洛书阵核上线，预留标记改为布尔
    note: z.string().min(1),
  }),
});
export type FormationOptionsResponse = z.infer<typeof FormationOptionsResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 3. 多套阵容 / 洛书预设（formation_sets + formation_set_heroes）              */
/* -------------------------------------------------------------------------- */

const NullableInstanceIdSchema = z.string().min(1).max(96).nullable().optional();

export const FormationSetHeroInputSchema = z
  .object({
    slot: z.number().int().min(0).max(7),
    heroId: IdSchema,
    weaponEquipmentId: NullableInstanceIdSchema,
    armorEquipmentId: NullableInstanceIdSchema,
    amuletInstanceId: NullableInstanceIdSchema,
    artifactId: NullableInstanceIdSchema,
    godListSlotId: NullableInstanceIdSchema,
    /** WP10 装备/护符/法宝/符石实例（多实例装备最多 6 件；宝石随护符实例一并切换） */
    wp10EquipmentIds: z.array(IdSchema).max(6).nullable().optional(),
    wp10AmuletId: NullableInstanceIdSchema,
    wp10ArtifactId: NullableInstanceIdSchema,
    wp10RuneIds: z.array(IdSchema).max(4).nullable().optional(),
  })
  .strict();
export type FormationSetHeroInput = z.infer<typeof FormationSetHeroInputSchema>;

export const FormationSetHeroStateSchema = z.object({
  slot: z.number().int().min(0).max(7),
  heroId: IdSchema,
  weaponEquipmentId: IdSchema.nullable(),
  armorEquipmentId: IdSchema.nullable(),
  amuletInstanceId: IdSchema.nullable(),
  artifactId: IdSchema.nullable(),
  godListSlotId: IdSchema.nullable(),
  wp10EquipmentIds: z.array(IdSchema).max(6).optional(),
  wp10AmuletId: IdSchema.nullable().optional(),
  wp10ArtifactId: IdSchema.nullable().optional(),
  wp10RuneIds: z.array(IdSchema).max(4).optional(),
});
export type FormationSetHeroState = z.infer<typeof FormationSetHeroStateSchema>;

export const FormationSetSchema = z.object({
  id: IdSchema,
  idset: PosInt,
  name: z.string().min(1).max(40),
  formationTemplateId: FormationTemplateIdSchema,
  maincharArmyId: IdSchema.nullable(),
  maincharSkillId: IdSchema.nullable(),
  active: z.boolean(),
  heroes: z.array(FormationSetHeroStateSchema).max(9),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});
export type FormationSet = z.infer<typeof FormationSetSchema>;

export const FormationSetsResponseSchema = z.object({
  sets: z.array(FormationSetSchema),
  activeSetId: IdSchema.nullable(),
});
export type FormationSetsResponse = z.infer<typeof FormationSetsResponseSchema>;

export const FormationSetSaveRequestSchema = z
  .object({
    id: IdSchema.optional(),
    idset: PosInt.optional(),
    name: z.string().min(1, '阵容名称不能为空').max(40, '阵容名称最多 40 字'),
    formationTemplateId: FormationTemplateIdSchema.optional(),
    maincharArmyId: NullableInstanceIdSchema,
    maincharSkillId: NullableInstanceIdSchema,
    heroes: z.array(FormationSetHeroInputSchema).min(1, '阵容至少包含 1 名武将').max(9, '最多上阵 9 名武将'),
  })
  .strict();
export type FormationSetSaveRequest = z.infer<typeof FormationSetSaveRequestSchema>;

export const FormationSetSaveResponseSchema = z.object({
  set: FormationSetSchema,
  sets: z.array(FormationSetSchema),
});
export type FormationSetSaveResponse = z.infer<typeof FormationSetSaveResponseSchema>;

export const FormationSetParamsSchema = z.object({ id: IdSchema }).strict();
export type FormationSetParams = z.infer<typeof FormationSetParamsSchema>;
