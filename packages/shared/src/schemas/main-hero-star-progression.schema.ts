/**
 * R3-C / Wave R5 主角进阶契约：星灵科技（star_techs 196 行）+ 星阶天赋（army_stars 760 行）
 * + 主动绝技战斗效果配置。
 *
 * 所有数值来自 `data/tables/seed/main-hero-progression.json`（逐行镜像原版
 * battle-parity.json 的 star_techs 196 行、army_star_starts 4 行、army_stars 760 行
 * + 主角主动绝技效果映射）。本文件只定义结构，不携带任何数值。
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

/** 原版 army_star_starts 单行（4 行；armyid 2002/2004/2006/2008 按行序归一化到主角形态 1001..1004）。 */
export const MainHeroArmyStarStartSchema = z
  .object({
    armyid: Int,
    start_id: Int,
    max_id: Int,
  })
  .strict();
export type MainHeroArmyStarStart = z.infer<typeof MainHeroArmyStarStartSchema>;

/** 原版 army_stars 单行（760 行 = 4 形态 × 190 阶，value 1..190）。 */
export const MainHeroArmyStarRowSchema = z
  .object({
    id: Int,
    type: z.string().min(1),
    param: Int,
    practice: Int.nonnegative(),
    tooltip: Int,
    value: Int.positive(),
    isall: z.boolean().optional(),
    reqlevel: Int.optional(),
    divine_soul: Int.optional(),
  })
  .strict();
export type MainHeroArmyStarRow = z.infer<typeof MainHeroArmyStarRowSchema>;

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
    /** 原版 army_star_starts：四形态星阶区间（按行序归一化到形态 1001..1004）。 */
    armyStarStarts: z.array(MainHeroArmyStarStartSchema).min(4),
    /** 原版 army_stars 760 行（逐行镜像，不构造派生行）。 */
    armyStars: z.array(MainHeroArmyStarRowSchema).min(760),
    /** 主角主动绝技 id → 战斗效果列表（覆盖 BattleSkill.effects）。 */
    activeSkillCombat: z.record(z.string(), MainHeroActiveSkillCombatSchema),
  })
  .strict();
export type MainHeroProgressionConfig = z.infer<typeof MainHeroProgressionConfigSchema>;

export const MainHeroStarTechSummarySchema = z.object({
  /** 已点亮的最高星灵节点 id（0 表示尚未点亮；节点 id 即界面「星灵科技 Lv」）。 */
  level: Int.nonnegative(),
  /** 当前可用修为余额（与主角货币 currencies.practice 同源；星灵参悟与天赋升星共用钱包）。 */
  practice: Int.nonnegative(),
  /** 已点亮的最高星灵节点 value（0 表示尚未点亮任何节点）。 */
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

/** POST /main-hero/star-tech/upgrade：参悟下一星灵节点（扣 require_practice 修为，原版 SCStarTechUpgrade 语义）。 */
export const MainHeroStarTechUpgradeResponseSchema = z.object({
  level: Int.nonnegative(),
  value: Int.nonnegative(),
  nodeId: Int.positive(),
  nodeName: z.string().min(1),
  nodeValue: Int.positive(),
  cost: Int.nonnegative(),
  currencies: z.object({
    practice: Int.nonnegative(),
    divineSoul: Int.nonnegative(),
  }),
  starTech: MainHeroStarTechSummarySchema,
  newlyUnlockedFormIds: z.array(z.string()),
  newlyUnlockedSkillIds: z.array(z.string()),
});
export type MainHeroStarTechUpgradeResponse = z.infer<typeof MainHeroStarTechUpgradeResponseSchema>;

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
