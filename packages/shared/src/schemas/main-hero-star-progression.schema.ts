/**
 * R3-C 主角进阶契约：星灵科技（star_techs）+ 主动绝技战斗效果配置。
 *
 * 所有数值来自 `data/tables/seed/main-hero-progression.json`（逐行镜像原版
 * battle-parity.json 的 star_techs 196 行 + 主角主动绝技效果映射）。
 * 本文件只定义结构，不携带任何数值。
 */
import { z } from 'zod';
import { SkillEffectSchema } from './tables.schema.js';

export const MAIN_HERO_PROGRESSION_CONFIG_FILE = 'main-hero-progression.json';

const Int = z.number().int();

/** 原版 star_techs 单行（196 行，value 1..196；与 battle-parity.schema 的 StarTechRowSchema 同形）。 */
export const MainHeroStarTechRowSchema = z
  .object({
    id: Int.positive(),
    color: Int.optional(),
    name: z.string().min(1),
    require_practice: Int.nonnegative(),
    bonus1_type: z.string().min(1),
    bonus1_param: Int,
    value: Int.positive(),
    bonus2_type: z.string().min(1).optional(),
    bonus2_param: Int.optional(),
    bonus3_type: z.string().min(1).optional(),
    bonus3_param: Int.optional(),
  })
  .strict();
export type MainHeroStarTechRow = z.infer<typeof MainHeroStarTechRowSchema>;

export const MainHeroActiveSkillCombatSchema = z
  .object({
    effects: z.array(SkillEffectSchema),
  })
  .strict();
export type MainHeroActiveSkillCombat = z.infer<typeof MainHeroActiveSkillCombatSchema>;

export const MainHeroProgressionConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    meta: z.record(z.string(), z.unknown()).optional(),
    /** 天赋页详情预览门槛（0..1）：形态解锁进度达到该比例后，锁定页显示完整解锁条件预览。 */
    talentPagePreviewThreshold: z.number().min(0).max(1),
    starTechs: z.array(MainHeroStarTechRowSchema).min(1),
    /** 主角主动绝技 id → 战斗效果列表（覆盖 BattleSkill.effects）。 */
    activeSkillCombat: z.record(z.string(), MainHeroActiveSkillCombatSchema),
  })
  .strict();
export type MainHeroProgressionConfig = z.infer<typeof MainHeroProgressionConfigSchema>;

export const MainHeroStarTechSummarySchema = z.object({
  /** 当前修为（与主角货币 currencies.practice 同源，不因解锁星灵节点而扣除）。 */
  practice: Int.nonnegative(),
  /** 已连续达成的最高星灵节点 value（0 表示尚未点亮任何节点）。 */
  value: Int.nonnegative(),
  eligibleCount: Int.nonnegative(),
  totalCount: Int.nonnegative(),
  nextValue: Int.nullable(),
  nextName: z.string().nullable(),
  nextRequirePractice: Int.nullable(),
  numericTotals: z.record(z.string(), z.number()),
  grantedSkillIds: z.array(z.string()),
  talentPagePreviewThreshold: z.number().min(0).max(1),
});
export type MainHeroStarTechSummary = z.infer<typeof MainHeroStarTechSummarySchema>;

/** 形态解锁进度（供面板展示、天赋页 75% 预览门槛判定）。 */
export const MainHeroFormUnlockProgressSchema = z.object({
  formId: z.string().min(1),
  owned: z.boolean(),
  requiredLevel: Int.nonnegative(),
  requiredPractice: Int.nonnegative(),
  progress: z.number().min(0).max(1),
  previewUnlocked: z.boolean(),
});
export type MainHeroFormUnlockProgress = z.infer<typeof MainHeroFormUnlockProgressSchema>;

/** GET /main-hero/progression：星灵科技总览 + 四形态解锁进度。 */
export const MainHeroProgressionOverviewSchema = z.object({
  playerLevel: Int.min(1),
  practice: Int.nonnegative(),
  divineSoul: Int.nonnegative(),
  starTech: MainHeroStarTechSummarySchema,
  forms: z.array(MainHeroFormUnlockProgressSchema),
});
export type MainHeroProgressionOverview = z.infer<typeof MainHeroProgressionOverviewSchema>;
