/**
 * PARITY-F01 名将试炼（campaign type=3 / campaign_copy_* / trial_battle_bonuss / server_open_trial_awards）
 * 共享 Zod 契约。种子真源：data/tables/seed/trial.json（scripts/extract/build-trial.py 生成）。
 */
import { z } from 'zod';
import { BattleReportSchema } from '../battle/types.js';
import { RewardListSchema } from './api.schema.js';
import { evalTrialFormula } from '../formulas/trial.js';

export const TRIAL_CAMPAIGN_TYPE = 3;
export const TRIAL_SLOT_COUNT = 5;
export const TRIAL_STAMINA_MAX = 4;
export const TRIAL_RAPID_GOLD_COST = 40;
export const TRIAL_RAPID_VIP_FREE_LEVEL = 5;
export const TRIAL_CHEST_COUNT = 5;
/** 每日试炼层数上限（1..6 层；通关第 5 层后进入 BOSS 层）。 */
export const TRIAL_MAX_LEVEL = 6;
/** ref: TrialUI.cs:147 快速通关按钮仅在 VIPLEVEL >= 4 时显示。 */
export const TRIAL_RAPID_VIP_MIN_LEVEL = 4;

const FormulaString = z.string().min(1).superRefine((value, ctx) => {
  try {
    evalTrialFormula(value, 1);
  } catch (error) {
    ctx.addIssue({ code: 'custom', message: error instanceof Error ? error.message : '试炼奖励公式非法' });
  }
});

export const TrialTroopArmySchema = z.object({
  location: z.number().int().min(0),
  captain: z.boolean(),
  idarmy: z.number().int().positive(),
  armyName: z.string().min(1),
  idname: z.number().int().min(0),
  heroId: z.string().min(1),
  soldiers: z.number().int().positive().optional(),
});
export type TrialTroopArmy = z.infer<typeof TrialTroopArmySchema>;

export const TrialStageTroopSchema = z.object({
  id: z.number().int().positive(),
  idtroop: z.number().int().min(0).max(9),
  name: z.string().min(1),
  difficulty: z.number().int().min(0),
  ratio: z.number(),
  armys: z.array(TrialTroopArmySchema).min(1),
});

export const TrialStageSchema = z.object({
  campaignId: z.number().int().positive(),
  categoryId: z.number().int().min(0),
  troops: z.array(TrialStageTroopSchema).length(3, '每个试炼分类必须恰好 3 个 troop'),
});

export const TrialCampaignRowSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  troopCount: z.number().int().positive(),
});

export const TrialCategoryRowSchema = z.object({
  campaignId: z.number().int().positive(),
  categoryId: z.number().int().min(0),
  name: z.string().min(1),
});

export const TrialBonusLevelSchema = z.object({
  level: z.number().int().min(1).max(5),
  exp: FormulaString,
  stone_amount: FormulaString,
  stone_amount_max: FormulaString,
  enchant: z.number().int().min(0),
  enchant_amount: FormulaString,
  enchant_amount_max: FormulaString,
  money: z.number().int().min(0),
  money_amount: FormulaString,
  money_amount_max: FormulaString,
  fruit: z.number().int().min(0),
  fruit_amount: FormulaString,
  fruit_amount_max: FormulaString,
});

export const TrialServerOpenAwardSchema = z.object({
  day: z.number().int().min(0),
  exp: z.number().int().positive(),
});

export const TrialSeedSchema = z.object({
  meta: z.object({
    source: z.string().min(1),
    sourceSha256: z.string().min(1),
    tableCounts: z.object({
      campaigns: z.number().int(),
      campaign_copy_categorys: z.number().int(),
      campaign_copy_troops: z.number().int(),
      campaign_copy_troop_armys: z.number().int(),
      trial_battle_bonuss: z.number().int(),
      server_open_trial_awards: z.number().int(),
    }),
  }),
  campaigns: z.array(TrialCampaignRowSchema).length(7),
  categories: z.array(TrialCategoryRowSchema).length(60),
  stages: z.array(TrialStageSchema).length(60),
  bonusLevels: z.array(TrialBonusLevelSchema).length(5),
  serverOpenAwards: z.array(TrialServerOpenAwardSchema).length(14),
});

export type TrialSeed = z.infer<typeof TrialSeedSchema>;
export type TrialBonusLevel = z.infer<typeof TrialBonusLevelSchema>;
export type TrialStage = z.infer<typeof TrialStageSchema>;

export interface TrialSeedCheckOptions {
  /** 合法 heroId 集合（heroes.json，排除 hero_main）；未提供时仅做 heroId != hero_main 检查。 */
  heroesById?: ReadonlyMap<string, unknown> | ReadonlySet<string> | readonly string[];
}

function hasHero(heroes: NonNullable<TrialSeedCheckOptions['heroesById']>, id: string): boolean {
  if ('has' in heroes && typeof heroes.has === 'function') return heroes.has(id);
  return (heroes as readonly string[]).includes(id);
}

/** seed 语义校验：外键、唯一 (campaignId, categoryId)、每组 3 troop、army heroId 合法。 */
export function validateTrialSeed(input: unknown, options: TrialSeedCheckOptions = {}): TrialSeed {
  const seed = TrialSeedSchema.parse(input);
  const issues: string[] = [];
  const campaignIds = new Set(seed.campaigns.map((c) => c.id));
  const catKeys = new Set<string>();
  for (const cat of seed.categories) {
    if (!campaignIds.has(cat.campaignId)) issues.push(`category ${cat.categoryId} 引用未知 campaign ${cat.campaignId}`);
    const key = `${cat.campaignId}:${cat.categoryId}`;
    if (catKeys.has(key)) issues.push(`重复分类 ${key}`);
    catKeys.add(key);
  }
  for (const stage of seed.stages) {
    if (!campaignIds.has(stage.campaignId)) issues.push(`stage 引用未知 campaign ${stage.campaignId}`);
    if (!catKeys.has(`${stage.campaignId}:${stage.categoryId}`)) {
      issues.push(`stage 引用未登记分类 ${stage.campaignId}:${stage.categoryId}`);
    }
    const troopIds = new Set(stage.troops.map((t) => t.idtroop));
    if (troopIds.size !== 3) issues.push(`stage ${stage.campaignId}:${stage.categoryId} troop 不唯一`);
    for (const troop of stage.troops) {
      for (const army of troop.armys) {
        if (army.heroId === 'hero_main') issues.push(`army ${army.idarmy} 不能指向 hero_main`);
        if (options.heroesById && !hasHero(options.heroesById, army.heroId)) {
          issues.push(`army ${army.idarmy} heroId ${army.heroId} 不存在于 heroes`);
        }
      }
    }
  }
  const stageKeys = new Set(seed.stages.map((s) => `${s.campaignId}:${s.categoryId}`));
  for (const key of catKeys) {
    if (!stageKeys.has(key)) issues.push(`分类 ${key} 缺少 stages`);
  }
  if (issues.length > 0) {
    throw new Error(`trial.json 校验失败: ${issues.slice(0, 8).join('; ')}`);
  }
  return seed;
}

/** 兼容 parse / validate 两个命名。 */
export function parseTrialSeed(input: unknown, heroesById?: TrialSeedCheckOptions['heroesById']): TrialSeed {
  return validateTrialSeed(input, { heroesById });
}

/* ------------------------------- API 契约 ------------------------------- */

export const TrialBattleRequestSchema = z.object({
  campaignId: z.number().int().positive(),
  categoryId: z.number().int().min(0),
  idtroop: z.number().int().min(0).max(9),
  requestId: z.string().min(1).max(64).optional(),
});
export type TrialBattleRequest = z.infer<typeof TrialBattleRequestSchema>;

const TrialRequestIdSchema = z.string().min(1).max(64).optional();
export const TrialChestRequestSchema = z.object({ requestId: TrialRequestIdSchema }).strict();
export const TrialBossBattleRequestSchema = z.object({ requestId: TrialRequestIdSchema }).strict();
export const TrialRapidRequestSchema = z.object({ requestId: TrialRequestIdSchema }).strict();
export const TrialServerOpenClaimRequestSchema = z.object({ requestId: TrialRequestIdSchema }).strict();

export const TrialSlotViewSchema = z.object({
  campaignId: z.number().int(),
  categoryId: z.number().int(),
  idcampaign: z.number().int(),
  idcategory: z.number().int(),
  name: z.string(),
  icon: z.string(),
  exp: z.number().int(),
  unlocked: z.boolean(),
  cleared: z.boolean(),
});
export type TrialSlotView = z.infer<typeof TrialSlotViewSchema>;

export const TrialBonusPreviewSchema = z.object({
  level: z.number().int(),
  exp: z.number().int(),
  enchantpick: z.string(),
  money: z.string(),
  gold: z.string(),
  stone: z.string(),
});

export const TrialStateResponseSchema = z.object({
  curLevel: z.number().int(),
  trialRank: z.number().int(),
  stamina: z.number().int(),
  staminaMax: z.number().int(),
  chestGot: z.number().int(),
  boss: z.object({ id: z.number().int(), killed: z.boolean(), cd: z.number().int(), loseTimes: z.number().int() }).nullable(),
  slots: z.array(TrialSlotViewSchema),
  bonus: TrialBonusPreviewSchema,
  serverOpen: z
    .object({
      day: z.number().int(),
      exp: z.number().int(),
      claimable: z.boolean(),
      qualified: z.boolean().optional(),
      claimed: z.boolean().optional(),
    })
    .nullable(),
});
export type TrialStateResponse = z.infer<typeof TrialStateResponseSchema>;

export const TrialCampaignResponseSchema = z.object({
  campaignId: z.number().int(),
  categoryId: z.number().int(),
  name: z.string(),
  finish: z.boolean(),
  troops: z.array(z.object({
    idtroop: z.number().int(),
    name: z.string(),
    difficulty: z.number().int(),
    ratio: z.number(),
    finished: z.boolean(),
    armys: z.array(z.object({
      location: z.number().int(),
      captain: z.boolean(),
      armyName: z.string(),
      heroId: z.string(),
      currentSoldiers: z.number().int().min(0),
    })),
  })),
});
export type TrialCampaignResponse = z.infer<typeof TrialCampaignResponseSchema>;

export const TrialBattleResponseSchema = z.object({
  result: z.number().int(),
  idtroop: z.number().int(),
  iswin: z.boolean(),
  report: BattleReportSchema,
  exp: z.number().int(),
  killall: z.boolean(),
  cooldown: z.number().int(),
  soldiers: z.array(z.object({ location: z.number().int(), currentSoldiers: z.number().int() })),
  stamina: z.number().int(),
});
export type TrialBattleResponse = z.infer<typeof TrialBattleResponseSchema>;

export const TrialChestResponseSchema = z.object({
  exp: z.number().int(),
  stone: z.number().int(),
  enchantpick: z.number().int(),
  money: z.number().int(),
  gold: z.number().int(),
  operate: z.number().int(),
  chestGot: z.number().int(),
  rewards: RewardListSchema,
});
export type TrialChestResponse = z.infer<typeof TrialChestResponseSchema>;

export const TrialRapidResponseSchema = z.object({
  exp: z.number().int(),
  stone: z.number().int(),
  enchantpick: z.number().int(),
  money: z.number().int(),
  gold: z.number().int(),
  operate: z.number().int(),
  chestGot: z.number().int(),
  rewards: RewardListSchema,
});
export type TrialRapidResponse = z.infer<typeof TrialRapidResponseSchema>;

export const TrialBossBattleResponseSchema = z.object({
  result: z.number().int(),
  idtroop: z.number().int(),
  iswin: z.boolean(),
  report: BattleReportSchema,
  cooldown: z.number().int(),
  /** BOSS 胜利后晋级后的试炼段位（trial_rank）。 */
  trialRank: z.number().int().min(0),
  /** BOSS 胜利发放的试炼奖励（失败为空数组）。 */
  rewards: RewardListSchema,
});
export type TrialBossBattleResponse = z.infer<typeof TrialBossBattleResponseSchema>;

export const TrialServerOpenClaimResponseSchema = z.object({
  operate: z.number().int(),
  day: z.number().int(),
  exp: z.number().int(),
  claimed: z.boolean(),
});
export type TrialServerOpenClaimResponse = z.infer<typeof TrialServerOpenClaimResponseSchema>;
