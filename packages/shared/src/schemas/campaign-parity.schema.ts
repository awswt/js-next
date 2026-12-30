/**
 * Phase 9.5 WP1 + WP2：征战原版配置与领取契约。
 *
 * 单一数据源：`data/tables/seed/campaign-parity.json`，由 `scripts/extract/build-campaign-parity.py`
 * 从只读原表 `raw_assets/_decoded_tables.pkl` 幂等生成（待 D-05 专项迁移至 device）。文件内明确记录原版装备 ID → items.json 的映射，
 * 任何未知装备或 treasure_type 都会在提取阶段直接失败。
 */
import { z } from 'zod';
import { RewardSchema } from './tables.schema.js';
import { PlayerStateResponseSchema } from './api.schema.js';
import {
  CampaignConditionKindSchema,
  CampaignConditionStateViewSchema,
  CampaignConditionTypeSchema,
  CampaignTroopConditionSchema,
} from './campaign-condition.schema.js';

const IdSchema = z.string().min(1).max(96);
const PositiveInt = z.number().int().positive();
const NonNegativeInt = z.number().int().min(0);
const ChapterSchema = z.number().int().min(1).max(999);
const CampaignRewardListSchema = z.array(RewardSchema);

/* -------------------------------------------------------------------------- */
/* 1. 原版配置投影文件                                                          */
/* -------------------------------------------------------------------------- */

export const CAMPAIGN_PARITY_FILE = 'campaign-parity.json' as const;

export const CampaignStarAwardDefinitionSchema = z
  .object({
    id: IdSchema,
    sourceId: PositiveInt,
    needStars: PositiveInt,
    sourceType: z.string().min(1).max(32),
    reward: RewardSchema,
    originalParam: PositiveInt.nullable(),
  })
  .strict();
export type CampaignStarAwardDefinition = z.infer<typeof CampaignStarAwardDefinitionSchema>;

export const CampaignChestDefinitionSchema = z
  .object({
    id: IdSchema,
    sourceId: PositiveInt,
    campaignId: PositiveInt,
    chapter: ChapterSchema,
    chestIndex: PositiveInt,
    name: z.string().min(1).max(32),
    kind: z.enum(['GOLD', 'SILVER']),
    dropIds: z.array(IdSchema).min(1),
    rewards: CampaignRewardListSchema.min(1),
  })
  .strict();
export type CampaignChestDefinition = z.infer<typeof CampaignChestDefinitionSchema>;

export const CampaignChestDropDefinitionSchema = z
  .object({
    id: IdSchema,
    sourceId: PositiveInt,
    chestId: IdSchema,
    campaignId: PositiveInt,
    chestIndex: PositiveInt,
    treasureType: z.number().int().positive(),
    sourceParam0: PositiveInt.nullable(),
    sourceParam1: PositiveInt,
    reward: RewardSchema,
  })
  .strict();
export type CampaignChestDropDefinition = z.infer<typeof CampaignChestDropDefinitionSchema>;

export const CampaignBountyDefinitionSchema = z
  .object({
    id: IdSchema,
    sourceId: PositiveInt,
    campaignId: PositiveInt,
    chapter: ChapterSchema,
    troopIndex: PositiveInt,
    stageId: IdSchema,
    description: z.string().min(1).max(100),
    sourceAwardType: z.string().min(1).max(16),
    sourceAwardParam: PositiveInt.nullable(),
    reward: RewardSchema,
  })
  .strict();
export type CampaignBountyDefinition = z.infer<typeof CampaignBountyDefinitionSchema>;

export const CampaignEquipmentMappingSchema = z
  .object({
    originalEquipmentId: PositiveInt,
    itemId: IdSchema,
    itemName: z.string().min(1).max(64),
    usedBy: z.array(z.enum(['starAward', 'chestDrop'])).min(1),
  })
  .strict();
export type CampaignEquipmentMapping = z.infer<typeof CampaignEquipmentMappingSchema>;

export const CampaignParityCountsSchema = z
  .object({
    starAwards: NonNegativeInt,
    chests: NonNegativeInt,
    chestDrops: NonNegativeInt,
    bounties: NonNegativeInt,
    conditionTypes: NonNegativeInt,
    specialConditions: NonNegativeInt,
    equipmentMappings: NonNegativeInt,
  })
  .strict();
export type CampaignParityCounts = z.infer<typeof CampaignParityCountsSchema>;

export const CampaignParityFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    source: z.string().min(1).max(200),
    counts: CampaignParityCountsSchema,
    starAwards: z.array(CampaignStarAwardDefinitionSchema).length(35),
    chests: z.array(CampaignChestDefinitionSchema).length(16),
    chestDrops: z.array(CampaignChestDropDefinitionSchema).length(40),
    bounties: z.array(CampaignBountyDefinitionSchema).length(15),
    conditionTypes: z.array(CampaignConditionTypeSchema).length(5),
    specialConditions: z.array(CampaignTroopConditionSchema).length(473),
    equipmentMappings: z.array(CampaignEquipmentMappingSchema).min(17),
  })
  .strict()
  .superRefine((file, ctx) => {
    const assertUnique = <T>(rows: readonly T[], getKey: (row: T) => string | number, path: string) => {
      const seen = new Set<string | number>();
      rows.forEach((row, index) => {
        const key = getKey(row);
        if (seen.has(key)) {
          ctx.addIssue({
            code: 'custom',
            path: [path, index],
            message: `配置唯一键重复: ${String(key)}`,
          });
        }
        seen.add(key);
      });
    };

    assertUnique(file.starAwards, (row) => row.id, 'starAwards');
    assertUnique(file.starAwards, (row) => row.sourceId, 'starAwards');
    assertUnique(file.chests, (row) => row.id, 'chests');
    assertUnique(file.chests, (row) => row.sourceId, 'chests');
    assertUnique(file.chestDrops, (row) => row.id, 'chestDrops');
    assertUnique(file.chestDrops, (row) => row.sourceId, 'chestDrops');
    assertUnique(file.bounties, (row) => row.id, 'bounties');
    assertUnique(file.bounties, (row) => row.sourceId, 'bounties');
    assertUnique(file.conditionTypes, (row) => row.id, 'conditionTypes');
    assertUnique(file.specialConditions, (row) => row.id, 'specialConditions');
    assertUnique(file.specialConditions, (row) => row.sourceId, 'specialConditions');
    assertUnique(file.equipmentMappings, (row) => row.originalEquipmentId, 'equipmentMappings');

    if (
      file.counts.starAwards !== file.starAwards.length ||
      file.counts.chests !== file.chests.length ||
      file.counts.chestDrops !== file.chestDrops.length ||
      file.counts.bounties !== file.bounties.length ||
      file.counts.conditionTypes !== file.conditionTypes.length ||
      file.counts.specialConditions !== file.specialConditions.length ||
      file.counts.equipmentMappings !== file.equipmentMappings.length
    ) {
      ctx.addIssue({ code: 'custom', path: ['counts'], message: 'counts 必须与实际数组长度一致' });
    }

    const conditionTypeIds = new Set(file.conditionTypes.map((row) => row.id));
    file.specialConditions.forEach((row, index) => {
      if (!conditionTypeIds.has(row.conditionType)) {
        ctx.addIssue({
          code: 'custom',
          path: ['specialConditions', index, 'conditionType'],
          message: `未知条件类型: ${row.conditionType}`,
        });
      }
    });

    const chestById = new Map(file.chests.map((row) => [row.id, row]));
    const dropById = new Map(file.chestDrops.map((row) => [row.id, row]));
    const dropsByChest = new Map<string, string[]>();
    file.chestDrops.forEach((drop, index) => {
      const chest = chestById.get(drop.chestId);
      if (!chest) {
        ctx.addIssue({
          code: 'custom',
          path: ['chestDrops', index, 'chestId'],
          message: `宝箱掉落引用了未知宝箱: ${drop.chestId}`,
        });
        return;
      }
      if (drop.campaignId !== chest.campaignId || drop.chestIndex !== chest.chestIndex) {
        ctx.addIssue({
          code: 'custom',
          path: ['chestDrops', index],
          message: '宝箱掉落的 campaignId/chestIndex 与所属宝箱不一致',
        });
      }
      dropsByChest.set(drop.chestId, [...(dropsByChest.get(drop.chestId) ?? []), drop.id]);
    });
    file.chests.forEach((chest, index) => {
      const expected = dropsByChest.get(chest.id) ?? [];
      if (chest.dropIds.length !== expected.length || chest.dropIds.some((id) => !expected.includes(id))) {
        ctx.addIssue({
          code: 'custom',
          path: ['chests', index, 'dropIds'],
          message: '宝箱 dropIds 必须与 chestDrops 一一对应',
        });
      }
      for (const dropId of chest.dropIds) {
        if (!dropById.has(dropId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['chests', index, 'dropIds'],
            message: `宝箱引用了未知掉落: ${dropId}`,
          });
        }
      }
    });
  });
export type CampaignParityFile = z.infer<typeof CampaignParityFileSchema>;

/* -------------------------------------------------------------------------- */
/* 2. 星级奖励 / 章节附加信息 API 契约                                          */
/* -------------------------------------------------------------------------- */

export const CampaignChapterStarSummarySchema = z
  .object({
    chapter: ChapterSchema,
    chapterName: z.string().min(1),
    earned: NonNegativeInt,
    max: NonNegativeInt,
    clearedStages: NonNegativeInt,
    totalStages: NonNegativeInt,
  })
  .strict();
export type CampaignChapterStarSummary = z.infer<typeof CampaignChapterStarSummarySchema>;

export const CampaignStarAwardViewSchema = z
  .object({
    id: IdSchema,
    sourceId: PositiveInt,
    needStars: PositiveInt,
    reward: RewardSchema,
    label: z.string().min(1),
    claimed: z.boolean(),
    claimable: z.boolean(),
    reachableInMainline: z.boolean(),
  })
  .strict();
export type CampaignStarAwardView = z.infer<typeof CampaignStarAwardViewSchema>;

export const CampaignStarAwardsResponseSchema = z
  .object({
    totalStars: NonNegativeInt,
    maxStars: NonNegativeInt,
    tableMaxStars: PositiveInt,
    claimableCount: NonNegativeInt,
    chapters: z.array(CampaignChapterStarSummarySchema),
    awards: z.array(CampaignStarAwardViewSchema),
  })
  .strict();
export type CampaignStarAwardsResponse = z.infer<typeof CampaignStarAwardsResponseSchema>;

export const ClaimCampaignStarAwardRequestSchema = z
  .object({
    awardId: z
      .union([z.string().trim().min(1).max(16), z.number().int().positive()])
      .transform((value) => String(value)),
  })
  .strict();
export type ClaimCampaignStarAwardRequest = z.infer<typeof ClaimCampaignStarAwardRequestSchema>;

export const ClaimAllCampaignStarAwardsRequestSchema = z.object({}).strict();
export type ClaimAllCampaignStarAwardsRequest = z.infer<typeof ClaimAllCampaignStarAwardsRequestSchema>;

export const ClaimedCampaignStarAwardSchema = z
  .object({
    awardId: IdSchema,
    needStars: PositiveInt,
    reward: RewardSchema,
  })
  .strict();
export type ClaimedCampaignStarAward = z.infer<typeof ClaimedCampaignStarAwardSchema>;

export const ClaimCampaignStarAwardResponseSchema = z
  .object({
    awarded: z.array(ClaimedCampaignStarAwardSchema),
    rewards: CampaignRewardListSchema,
    playerState: PlayerStateResponseSchema,
    starAwards: CampaignStarAwardsResponseSchema,
  })
  .strict();
export type ClaimCampaignStarAwardResponse = z.infer<typeof ClaimCampaignStarAwardResponseSchema>;

export const CampaignChapterExtrasQuerySchema = z
  .object({
    chapter: z.coerce.number().int().min(1).max(999),
  })
  .strict();
export type CampaignChapterExtrasQuery = z.infer<typeof CampaignChapterExtrasQuerySchema>;

export const CampaignChestViewSchema = z
  .object({
    id: IdSchema,
    sourceId: PositiveInt,
    chapter: ChapterSchema,
    chestIndex: PositiveInt,
    name: z.string().min(1),
    kind: z.enum(['GOLD', 'SILVER']),
    rewards: CampaignRewardListSchema,
    claimed: z.boolean(),
    claimable: z.boolean(),
  })
  .strict();
export type CampaignChestView = z.infer<typeof CampaignChestViewSchema>;

export const CampaignBountyViewSchema = z
  .object({
    id: IdSchema,
    sourceId: PositiveInt,
    chapter: ChapterSchema,
    stageId: IdSchema,
    description: z.string().min(1),
    reward: RewardSchema,
    claimed: z.boolean(),
    claimable: z.boolean(),
  })
  .strict();
export type CampaignBountyView = z.infer<typeof CampaignBountyViewSchema>;

export const CampaignStageExtrasViewSchema = z
  .object({
    stageId: IdSchema,
    stageName: z.string().min(1),
    stageIndex: PositiveInt,
    difficulty: z.enum(['NORMAL', 'ELITE', 'BOSS']),
    cleared: z.boolean(),
    stars: NonNegativeInt,
    conditions: z.array(CampaignConditionStateViewSchema),
  })
  .strict();
export type CampaignStageExtrasView = z.infer<typeof CampaignStageExtrasViewSchema>;

export const CampaignChapterExtrasResponseSchema = z
  .object({
    chapter: ChapterSchema,
    chapterName: z.string().min(1),
    stars: z.object({ earned: NonNegativeInt, max: NonNegativeInt }).strict(),
    totalStars: NonNegativeInt,
    maxStars: NonNegativeInt,
    chests: z.array(CampaignChestViewSchema),
    bounties: z.array(CampaignBountyViewSchema),
    stageExtras: z.array(CampaignStageExtrasViewSchema),
  })
  .strict();
export type CampaignChapterExtrasResponse = z.infer<typeof CampaignChapterExtrasResponseSchema>;

export const CampaignEntityIdParamsSchema = z
  .object({
    id: z.string().trim().min(1).max(96),
  })
  .strict();

export const ClaimCampaignChestResponseSchema = z
  .object({
    chestId: IdSchema,
    rewards: CampaignRewardListSchema,
    playerState: PlayerStateResponseSchema,
    chapterExtras: CampaignChapterExtrasResponseSchema,
  })
  .strict();
export type ClaimCampaignChestResponse = z.infer<typeof ClaimCampaignChestResponseSchema>;

export const ClaimCampaignBountyResponseSchema = z
  .object({
    bountyId: IdSchema,
    rewards: CampaignRewardListSchema,
    playerState: PlayerStateResponseSchema,
    chapterExtras: CampaignChapterExtrasResponseSchema,
  })
  .strict();
export type ClaimCampaignBountyResponse = z.infer<typeof ClaimCampaignBountyResponseSchema>;

/** 条件类型联合（供客户端图例与测试使用）。 */
export const CampaignConditionTypesSchema = z.array(CampaignConditionTypeSchema).length(5);
export const CampaignConditionKindViewSchema = CampaignConditionKindSchema;
