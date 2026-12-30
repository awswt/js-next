/**
 * Q-02/Q-03/Q-04 橙将幻境（campaign_type=13，/orange-fairy/*）共享 Zod 契约。
 *
 * 真源（均为 js-origin 已解码 device 表 / C# 源码，禁止编造）：
 * - 战役与节点：campaigns / campaign_troops / campaign_troop_armys / campaign_troop_conditions
 * - 节点三档奖励：campaign_troop_drops（star_level 0/1/2，默认 0）
 * - 战役宝箱奖励：campaign_drops（star_level 0/1/2，默认 0）
 *   证据：FairyUI.cs:130-136 使用 m_campaign.drops 且 `if (drop.star_level == num)`
 *   证据：FairyUI.cs:179-214 发 CSFairyChest_0x40B(1035) `{idcampaign, star_level: byte num}`，
 *         回包 result==0 后 `campaign.data_.star_level |= (byte)(1 << (int)star_level)`
 * - 宝箱达成聚合：Campaign.cs:164-190 `makeStarLevel()`：star_level 初始 7，
 *   任一节点缺 bit0 → &=254、缺 bit1 → &=253、缺 bit2 → &=251。
 * - 节点星位（TooltipDraw_FairyCond.cs:11-63 / texts.json 321-328）：
 *   bit0(1)=通关（获胜）；bit1(2)=挑战（获胜且 campaign_troop_conditions 全满足）；
 *   bit2(4)=完美（获胜且我方无阵亡）。
 * - 任务链：general_quests 1..15，神将 212→247→1220（产品默认顺序，显式写入
 *   ORANGE_FAIRY_PRODUCT_CHAIN_ORDER / seed.productChainOrder）。此顺序与初始开放链是
 *   产品拍板默认值，非原包静态值（见 backlog v2 §6.2 决策 1：原版由服务端登录包
 *   gens_finished/gens_notfinished 与 SCGeneralQuestFinish 回包 endgen 运行时下发）。
 */
import { z } from 'zod';
import { PlayerStateResponseSchema, RewardListSchema, TimestampSchema } from './api.schema.js';
import { BattleReportSchema } from '../battle/types.js';

/** 橙将幻境在 campaigns.idcampaign_type 中的原值。 */
export const ORANGE_FAIRY_CAMPAIGN_TYPE = 13;

/** 三条神将幻境链的稳定 ID（按产品默认顺序 212→247→1220）。 */
export const ORANGE_FAIRY_CHAIN_IDS = ['guanyu', 'yangjian', 'doumuyuanjun'] as const;
export const OrangeFairyChainIdSchema = z.enum(ORANGE_FAIRY_CHAIN_IDS);
export type OrangeFairyChainId = z.infer<typeof OrangeFairyChainIdSchema>;

/**
 * 产品拍板默认开放顺序：关圣帝君(212)→二郎真君(247)→斗姆元君(1220)。
 * 非原包静态值（见 backlog v2 §6.2 决策 1）。
 */
export const ORANGE_FAIRY_PRODUCT_CHAIN_ORDER: readonly OrangeFairyChainId[] = Object.freeze([
  'guanyu',
  'yangjian',
  'doumuyuanjun',
]);

/** 初始开放链：产品拍板默认，非原包静态值（见 backlog v2 §6.2 决策 1）。 */
export const ORANGE_FAIRY_DEFAULT_OPEN_CHAIN_ID: OrangeFairyChainId = 'guanyu';

/** 宝箱领取记录：wp9_claims.claimKind='orange_fairy_chest'，claimKey=`${campaignId}:${chestIndex}`。 */
export const ORANGE_FAIRY_CHEST_CLAIM_KIND = 'orange_fairy_chest';
/**
 * 节点三档奖励发放账本（审计 P2-1）：wp9_claims.claimKind='orange_fairy_node_reward'，
 * claimKey=`${campaignId}:${troopId}:${starLevel}`（starLevel 0/1/2 对应 bit 1/2/4）。
 * 达成即自动发放一次，与 wp9_claims (player_id, claim_kind, claim_key) 唯一键共同保障幂等。
 */
export const ORANGE_FAIRY_NODE_REWARD_CLAIM_KIND = 'orange_fairy_node_reward';
/** 任务链领取记录：wp9_claims.claimKind='general_quest'，claimKey=String(questId)。 */
export const GENERAL_QUEST_CLAIM_KIND = 'general_quest';

/** 节点三档星位（bit 掩码）。 */
export const ORANGE_FAIRY_STAR_BITS = [1, 2, 4] as const;
/** 宝箱档数（index 0..2）。 */
export const ORANGE_FAIRY_CHEST_COUNT = 3;

/* -------------------------------------------------------------------------- */
/* 1. Seed（data/tables/seed/orange-fairy.json）                               */
/* -------------------------------------------------------------------------- */

export const OrangeFairyRewardTierSchema = z
  .object({
    starLevel: z.number().int().min(0).max(2),
    rewards: RewardListSchema,
  })
  .strict();
export type OrangeFairyRewardTier = z.infer<typeof OrangeFairyRewardTierSchema>;

export const OrangeFairyEnemySchema = z
  .object({
    /** campaign_troop_armys.id */
    sourceId: z.number().int().positive(),
    /** campaign_troop_armys.idarmy */
    armyId: z.number().int().nonnegative(),
    /** 本工程 3x3 九宫格槽位 0..8（队长固定 4）。 */
    slot: z.number().int().min(0).max(8),
    captain: z.boolean(),
    /** 原版 campaign_troop_armys.location（可能缺省）。 */
    location: z.number().int().nonnegative().nullable(),
    /** campaign_troop_armys.army_name（原版小兵名）。 */
    armyName: z.string().min(1),
    /** 映射后的 heroes.json 武将模板 ID（如 hero_gen_67）。 */
    heroId: z.string().min(1),
    name: z.string().min(1),
    level: z.number().int().min(1),
    star: z.number().int().min(1),
  })
  .strict();
export type OrangeFairyEnemy = z.infer<typeof OrangeFairyEnemySchema>;

export const OrangeFairyConditionSchema = z
  .object({
    /** campaign_troop_conditions.id */
    sourceId: z.number().int().positive(),
    /** campaign_troop_conditions.condition_type（这 9 部全部为 2 = 指定武将必须出战）。 */
    conditionType: z.number().int().min(0).max(4),
    /** campaign_troop_conditions.param0（general_templates.id）。 */
    param0: z.number().int().nonnegative(),
  })
  .strict();
export type OrangeFairyCondition = z.infer<typeof OrangeFairyConditionSchema>;

export const OrangeFairyNodeSchema = z
  .object({
    troopId: z.number().int().positive(),
    name: z.string().min(1),
    level: z.number().int().min(1),
    boss: z.boolean(),
    start: z.boolean(),
    /** campaign_troops.next_troops 解析后的数字数组。 */
    nextTroops: z.array(z.number().int().positive()),
    enemies: z.array(OrangeFairyEnemySchema).min(1),
    conditions: z.array(OrangeFairyConditionSchema),
    /** 三档节点奖励（campaign_troop_drops，star_level 0/1/2）。 */
    rewardTiers: z.array(OrangeFairyRewardTierSchema).min(1),
  })
  .strict();
export type OrangeFairyNode = z.infer<typeof OrangeFairyNodeSchema>;

export const OrangeFairyChestSchema = z
  .object({
    index: z.number().int().min(0).max(2),
    /** 达成条件位：1<<index（Campaign.makeStarLevel 聚合位）。 */
    starBit: z.union([z.literal(1), z.literal(2), z.literal(4)]),
    rewards: RewardListSchema,
  })
  .strict()
  .superRefine((chest, ctx) => {
    if (chest.starBit !== 1 << chest.index) {
      ctx.addIssue({
        code: 'custom',
        path: ['starBit'],
        message: `chest.starBit 必须等于 1<<index（index=${chest.index}）`,
      });
    }
  });
export type OrangeFairyChest = z.infer<typeof OrangeFairyChestSchema>;

export const OrangeFairyCampaignSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string().min(1),
    chainId: OrangeFairyChainIdSchema,
    /** 对应 general_quests.id（2/3/4、7/8/9、12/13/14）。 */
    questId: z.number().int().positive(),
    /** campaigns.troop_count 真值。 */
    troopCount: z.number().int().min(1),
    troops: z.array(OrangeFairyNodeSchema).min(1),
    chests: z.array(OrangeFairyChestSchema).length(ORANGE_FAIRY_CHEST_COUNT),
  })
  .strict();
export type OrangeFairyCampaign = z.infer<typeof OrangeFairyCampaignSchema>;

export const OrangeFairyChainSchema = z
  .object({
    id: OrangeFairyChainIdSchema,
    name: z.string().min(1),
    /** 产品默认顺序（0 起步；guanyu=0, yangjian=1, doumuyuanjun=2）。 */
    order: z.number().int().min(0).max(2),
    /** 神将模板 ID（general_templates.id / general_quests 终步 param0）。 */
    generalTemplateId: z.number().int().positive(),
    /** 神将对应 heroes.json 的模板 ID（hero_gen_<generalTemplateId>）。 */
    goddessHeroId: z.string().min(1),
    /** general_quests 链 5 步（1..5 / 6..10 / 11..15）。 */
    questIds: z.array(z.number().int().positive()).length(5),
    /** 终步（5/10/15），领取后触发 endgen 解锁下一链。 */
    finalQuestId: z.number().int().positive(),
    campaignIds: z.array(z.number().int().positive()).length(3),
  })
  .strict();
export type OrangeFairyChain = z.infer<typeof OrangeFairyChainSchema>;

export const OrangeFairySeedSchema = z
  .object({
    schemaVersion: z.literal(1),
    campaignType: z.literal(ORANGE_FAIRY_CAMPAIGN_TYPE),
    source: z
      .object({
        origin: z.string().min(1),
        zigzagDecoded: z.literal(true),
        tables: z.array(z.string().min(1)).min(1),
      })
      .strict(),
    /** 产品默认顺序（显式配置，避免把演示顺序误当成原版静态表规则）。 */
    productChainOrder: z.array(OrangeFairyChainIdSchema).length(3),
    /** 初始开放链。 */
    defaultOpenChainId: OrangeFairyChainIdSchema,
    /**
     * 推导说明（审计 P2-8）：种子中非原表真值字段的依据标注，仅信息用途。
     * 当前 enemyHeroMapping 说明敌方阵容 heroId 为启发式映射（原版 campaign_troop_armys
     * 仅存 idarmy/captain 等属性，真实兵种属性在 army_templates，由服务端另行映射）。
     */
    meta: z
      .object({
        derivationNotes: z
          .object({
            enemyHeroMapping: z.string().min(1),
          })
          .strict(),
      })
      .strict()
      .optional(),
    chains: z.array(OrangeFairyChainSchema).length(3),
    campaigns: z.array(OrangeFairyCampaignSchema).length(9),
  })
  .strict()
  .superRefine((seed, ctx) => {
    const chainIds = new Set(seed.chains.map((chain) => chain.id));
    const campaignIds = new Set<number>();
    for (const chain of seed.chains) {
      if (chain.goddessHeroId !== `hero_gen_${chain.generalTemplateId}`) {
        ctx.addIssue({
          code: 'custom',
          path: ['chains'],
          message: `链 ${chain.id} 的 goddessHeroId 必须为 hero_gen_${chain.generalTemplateId}`,
        });
      }
      for (const id of chain.campaignIds) {
        if (campaignIds.has(id)) {
          ctx.addIssue({ code: 'custom', path: ['campaigns'], message: `战役 ${id} 重复归属` });
        }
        campaignIds.add(id);
      }
    }
    for (const campaign of seed.campaigns) {
      if (!chainIds.has(campaign.chainId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['campaigns'],
          message: `战役 ${campaign.id} 的链 ${campaign.chainId} 不存在`,
        });
      }
      const chain = seed.chains.find((item) => item.id === campaign.chainId);
      if (chain && !chain.campaignIds.includes(campaign.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['campaigns'],
          message: `战役 ${campaign.id} 未登记在链 ${chain.id}.campaignIds`,
        });
      }
      if (campaign.troops.length !== campaign.troopCount) {
        ctx.addIssue({
          code: 'custom',
          path: ['campaigns'],
          message: `战役 ${campaign.id} 节点数 ${campaign.troops.length} 与 troopCount=${campaign.troopCount} 不一致`,
        });
      }
      const expectedChestBits = [1, 2, 4];
      campaign.chests.forEach((chest, index) => {
        if (chest.index !== index || chest.starBit !== expectedChestBits[index]) {
          ctx.addIssue({
            code: 'custom',
            path: ['campaigns'],
            message: `战役 ${campaign.id} 宝箱档位必须依次为 index 0/1/2 与 starBit 1/2/4`,
          });
        }
      });
    }
    for (const id of campaignIds) {
      if (!seed.campaigns.some((campaign) => campaign.id === id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['chains'],
          message: `链引用的战役 ${id} 不在 campaigns 中`,
        });
      }
    }
    if (seed.campaigns.length !== campaignIds.size) {
      ctx.addIssue({ code: 'custom', path: ['campaigns'], message: '存在重复或未归属链的战役' });
    }
  });
export type OrangeFairySeed = z.infer<typeof OrangeFairySeedSchema>;

/* -------------------------------------------------------------------------- */
/* 2. 运行期状态契约                                                           */
/* -------------------------------------------------------------------------- */

export const OrangeFairyConditionKindSchema = z.enum([
  'MAX_ROUNDS',
  'MAX_UNITS',
  'REQUIRE_HERO',
  'REQUIRE_MAIN_FORM',
  'NO_DAMAGE_HERO',
]);
export type OrangeFairyConditionKind = z.infer<typeof OrangeFairyConditionKindSchema>;

export const OrangeFairyConditionStateSchema = z
  .object({
    sourceId: z.number().int().positive(),
    conditionType: z.number().int().min(0).max(4),
    kind: OrangeFairyConditionKindSchema,
    param0: z.number().int().nonnegative(),
    paramLabel: z.string().min(1),
    description: z.string().min(1),
  })
  .strict();
export type OrangeFairyConditionState = z.infer<typeof OrangeFairyConditionStateSchema>;

export const OrangeFairyRewardTierStateSchema = z
  .object({
    starLevel: z.number().int().min(0).max(2),
    starBit: z.union([z.literal(1), z.literal(2), z.literal(4)]),
    /** 该档是否已达成（节点 starLevel 含对应位）。 */
    achieved: z.boolean(),
    /** 是否已发奖（节点奖励在达成时自动发放一次，此字段与 achieved 同值）。 */
    claimed: z.boolean(),
    rewards: RewardListSchema,
  })
  .strict();
export type OrangeFairyRewardTierState = z.infer<typeof OrangeFairyRewardTierStateSchema>;

export const OrangeFairyNodeStateSchema = z
  .object({
    troopId: z.number().int().positive(),
    name: z.string().min(1),
    level: z.number().int().min(1),
    boss: z.boolean(),
    start: z.boolean(),
    nextTroops: z.array(z.number().int().positive()),
    /** 持久化的节点星位（bit0 通关 / bit1 挑战 / bit2 完美）。 */
    starLevel: z.number().int().min(0).max(7),
    cleared: z.boolean(),
    challengeBadge: z.boolean(),
    perfectBadge: z.boolean(),
    conditions: z.array(OrangeFairyConditionStateSchema),
    rewardTiers: z.array(OrangeFairyRewardTierStateSchema),
  })
  .strict();
export type OrangeFairyNodeState = z.infer<typeof OrangeFairyNodeStateSchema>;

export const OrangeFairyChestStateSchema = z
  .object({
    index: z.number().int().min(0).max(2),
    starBit: z.union([z.literal(1), z.literal(2), z.literal(4)]),
    achieved: z.boolean(),
    claimed: z.boolean(),
    claimedAt: TimestampSchema.nullable(),
    rewards: RewardListSchema,
  })
  .strict();
export type OrangeFairyChestState = z.infer<typeof OrangeFairyChestStateSchema>;

export const OrangeFairyCampaignStateSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string().min(1),
    chainId: OrangeFairyChainIdSchema,
    questId: z.number().int().positive(),
    /** 聚合星位（Campaign.makeStarLevel：bit0 全通关 / bit1 全挑战 / bit2 全完美）。 */
    starLevel: z.number().int().min(0).max(7),
    clearedCount: z.number().int().min(0),
    challengeCount: z.number().int().min(0),
    perfectCount: z.number().int().min(0),
    totalTroops: z.number().int().min(1),
    chests: z.array(OrangeFairyChestStateSchema).length(ORANGE_FAIRY_CHEST_COUNT),
    nodes: z.array(OrangeFairyNodeStateSchema).min(1),
  })
  .strict();
export type OrangeFairyCampaignState = z.infer<typeof OrangeFairyCampaignStateSchema>;

export const OrangeFairyChainStatusSchema = z.enum(['locked', 'open', 'completed']);
export type OrangeFairyChainStatus = z.infer<typeof OrangeFairyChainStatusSchema>;

export const OrangeFairyChainStateSchema = z
  .object({
    id: OrangeFairyChainIdSchema,
    name: z.string().min(1),
    order: z.number().int().min(0).max(2),
    generalTemplateId: z.number().int().positive(),
    goddessHeroId: z.string().min(1),
    questIds: z.array(z.number().int().positive()).length(5),
    finalQuestId: z.number().int().positive(),
    campaignIds: z.array(z.number().int().positive()).length(3),
    claimedQuestIds: z.array(z.number().int().positive()),
    claimedCount: z.number().int().min(0),
    totalQuests: z.number().int().min(1),
    /** 未开放 locked / 已开放 open / 已完成 completed。 */
    status: OrangeFairyChainStatusSchema,
    nextChainId: OrangeFairyChainIdSchema.nullable(),
  })
  .strict();
export type OrangeFairyChainState = z.infer<typeof OrangeFairyChainStateSchema>;

export const OrangeFairyStateResponseSchema = z
  .object({
    campaigns: z.array(OrangeFairyCampaignStateSchema).length(9),
    chains: z.array(OrangeFairyChainStateSchema).length(3),
    /** 已拥有的神将模板 ID（heroes.json 中 hero_gen_<id> 存在于 player_heroes），如 [212,247,1220]。 */
    ownedGenerals: z.array(z.number().int().positive()),
    /** 产品默认链顺序（显式回传，避免前端自猜）。 */
    productChainOrder: z.array(OrangeFairyChainIdSchema).length(3),
    player: PlayerStateResponseSchema.partial(),
    serverTime: TimestampSchema,
  })
  .strict();
export type OrangeFairyStateResponse = z.infer<typeof OrangeFairyStateResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 3. 接口请求/响应                                                            */
/* -------------------------------------------------------------------------- */

export const OrangeFairyNodeChallengeRequestSchema = z
  .object({
    campaignId: z.number().int().positive(),
    troopId: z.number().int().positive(),
  })
  .strict();
export type OrangeFairyNodeChallengeRequest = z.infer<
  typeof OrangeFairyNodeChallengeRequestSchema
>;

export const OrangeFairyNodeChallengeResponseSchema = z
  .object({
    won: z.boolean(),
    /** 挑战后的节点星位（幂等：已得位不会丢失）。 */
    starLevel: z.number().int().min(0).max(7),
    battleReport: BattleReportSchema,
    state: OrangeFairyStateResponseSchema,
  })
  .strict();
export type OrangeFairyNodeChallengeResponse = z.infer<
  typeof OrangeFairyNodeChallengeResponseSchema
>;

export const OrangeFairyChestClaimRequestSchema = z
  .object({
    campaignId: z.number().int().positive(),
    chestIndex: z.number().int().min(0).max(2),
  })
  .strict();
export type OrangeFairyChestClaimRequest = z.infer<typeof OrangeFairyChestClaimRequestSchema>;

export const OrangeFairyChestClaimResponseSchema = z
  .object({
    campaignId: z.number().int().positive(),
    chestIndex: z.number().int().min(0).max(2),
    /** 本次发放的宝箱奖励（campaign_drops 对应 star_level 行）。 */
    rewards: RewardListSchema,
    state: OrangeFairyStateResponseSchema,
  })
  .strict();
export type OrangeFairyChestClaimResponse = z.infer<typeof OrangeFairyChestClaimResponseSchema>;

/** 橙将幻境进度表单行（服务端 orange_fairy_progress）。 */
export const OrangeFairyProgressRowSchema = z
  .object({
    id: z.string().min(1),
    playerId: z.string().min(1),
    campaignId: z.number().int().positive(),
    troopId: z.number().int().positive(),
    starLevel: z.number().int().min(0).max(7),
    updatedAt: z.number().int().nonnegative(),
  })
  .strict();
export type OrangeFairyProgressRow = z.infer<typeof OrangeFairyProgressRowSchema>;
