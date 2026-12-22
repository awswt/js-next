/**
 * Phase 9.5 WP2：征战特殊通关条件契约（原版 campaign_troop_conditions / campaign_condition_types）。
 *
 * 原版共 5 类条件，ID 0..4：
 * - 0 / MAX_ROUNDS：限定回合内获胜
 * - 1 / MAX_UNITS：出战人数少于 N
 * - 2 / REQUIRE_HERO：指定武将必须出战
 * - 3 / REQUIRE_MAIN_FORM：主角必须使用指定形态/星域
 * - 4 / NO_DAMAGE_HERO：指定武将必须出战且未受到伤害
 */
import { z } from 'zod';

export const CAMPAIGN_CONDITION_KINDS = [
  'MAX_ROUNDS',
  'MAX_UNITS',
  'REQUIRE_HERO',
  'REQUIRE_MAIN_FORM',
  'NO_DAMAGE_HERO',
] as const;
export type CampaignConditionKind = (typeof CAMPAIGN_CONDITION_KINDS)[number];
export const CampaignConditionKindSchema = z.enum(CAMPAIGN_CONDITION_KINDS);

export const CAMPAIGN_CONDITION_KIND_BY_TYPE: Readonly<Record<number, CampaignConditionKind>> =
  Object.freeze({
    0: 'MAX_ROUNDS',
    1: 'MAX_UNITS',
    2: 'REQUIRE_HERO',
    3: 'REQUIRE_MAIN_FORM',
    4: 'NO_DAMAGE_HERO',
  });

export const CampaignConditionTypeSchema = z
  .object({
    id: z.number().int().min(0).max(4),
    name: z.string().min(1).max(32),
    kind: CampaignConditionKindSchema,
    descriptionTemplate: z.string().min(1).max(200),
    param0Name: z.string().min(1).max(16),
  })
  .strict()
  .superRefine((row, ctx) => {
    const expected = CAMPAIGN_CONDITION_KIND_BY_TYPE[row.id];
    if (expected !== row.kind) {
      ctx.addIssue({
        code: 'custom',
        path: ['kind'],
        message: `条件类型 ${row.id} 的 kind 必须为 ${expected}`,
      });
    }
  });
export type CampaignConditionType = z.infer<typeof CampaignConditionTypeSchema>;

export const CampaignTroopConditionSchema = z
  .object({
    /** 稳定条件键：condition_<原版行 id> */
    id: z.string().min(1).max(64),
    sourceId: z.number().int().positive(),
    campaignId: z.number().int().positive(),
    troopIndex: z.number().int().positive(),
    conditionType: z.number().int().min(0).max(4),
    kind: CampaignConditionKindSchema,
    param0: z.number().int().min(0),
    paramLabel: z.string().min(1).max(64),
    description: z.string().min(1).max(200),
    /** 绑定的当前版本关卡；未绑定表示原版外传/活动战役尚未接入主线。 */
    stageId: z.string().min(1).max(64).nullable(),
    chapter: z.number().int().positive().nullable(),
    stageIndex: z.number().int().min(1).max(6).nullable(),
  })
  .strict()
  .superRefine((row, ctx) => {
    const expectedKind = CAMPAIGN_CONDITION_KIND_BY_TYPE[row.conditionType];
    if (expectedKind !== row.kind) {
      ctx.addIssue({
        code: 'custom',
        path: ['kind'],
        message: `conditionType=${row.conditionType} 的 kind 必须为 ${expectedKind}`,
      });
    }
    const bound = row.stageId !== null;
    if (bound && (row.chapter === null || row.stageIndex === null)) {
      ctx.addIssue({ code: 'custom', path: ['stageId'], message: '已绑定关卡必须同时提供 chapter/stageIndex' });
    }
    if (!bound && (row.chapter !== null || row.stageIndex !== null)) {
      ctx.addIssue({ code: 'custom', path: ['stageId'], message: '未绑定关卡不得提供 chapter/stageIndex' });
    }
  });
export type CampaignTroopCondition = z.infer<typeof CampaignTroopConditionSchema>;

/** 挑战结算时返回的一条条件达成结果。 */
export const CampaignConditionResultSchema = z
  .object({
    conditionId: z.string().min(1),
    kind: CampaignConditionKindSchema,
    met: z.boolean(),
    description: z.string().min(1),
    actual: z.string().min(1),
    expected: z.string().min(1),
  })
  .strict();
export type CampaignConditionResult = z.infer<typeof CampaignConditionResultSchema>;

/** 章节附加信息中展示的持久化条件状态（一旦达成保持 met=true）。 */
export const CampaignConditionStateViewSchema = z
  .object({
    conditionId: z.string().min(1),
    kind: CampaignConditionKindSchema,
    description: z.string().min(1),
    param0: z.number().int().min(0),
    met: z.boolean(),
    attempts: z.number().int().min(0),
    lastEvaluatedAt: z.number().int().nonnegative().nullable(),
  })
  .strict();
export type CampaignConditionStateView = z.infer<typeof CampaignConditionStateViewSchema>;
