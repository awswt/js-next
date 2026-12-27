/**
 * Phase 7 WT-3 共享契约：通天塔 + 封魔/降魔 + 试炼副本（单人深度 PVE）。
 *
 * 约定：
 * - 前后端共用同一份 Zod Schema（单一数据源）；
 * - 敌方武将 ID 严格对齐 heroes.json，道具奖励 itemId 严格对齐 items.json；
 * - 战斗复用 @js/shared 的确定性九宫格战斗引擎（BattleReportSchema）。
 */
import { z } from 'zod';
import { FACTIONS, HERO_CLASSES, QUALITIES, STAGE_DIFFICULTIES } from '../types/enums.js';
import { BattleReportSchema } from '../battle/types.js';
import { PlayerStateResponseSchema } from './api.schema.js';
import { RewardSchema } from './tables.schema.js';

const IdSchema = z.string().min(1);
const PositiveInt = z.number().int().positive();
const NonNegativeInt = z.number().int().min(0);
const SlotSchema = z.number().int().min(0).max(8);

/* -------------------------------------------------------------------------- */
/* 1. 配置表 Schema（data/tables/seed/p7-pve-towers.json）                      */
/* -------------------------------------------------------------------------- */

export const P7EnemyUnitSchema = z.object({
  heroId: IdSchema,
  level: PositiveInt,
  slot: SlotSchema,
  star: PositiveInt.default(1),
});
export type P7EnemyUnit = z.infer<typeof P7EnemyUnitSchema>;

export const P7EnemyViewSchema = P7EnemyUnitSchema.extend({
  name: z.string().min(1),
  title: z.string().min(1),
  faction: z.enum(FACTIONS),
  heroClass: z.enum(HERO_CLASSES),
  quality: z.enum(QUALITIES),
});
export type P7EnemyView = z.infer<typeof P7EnemyViewSchema>;

export const TowerChestItemSchema = z.object({
  id: IdSchema,
  reward: RewardSchema,
  weight: PositiveInt,
  quality: z.enum(QUALITIES),
  isSpecial: z.boolean().default(false),
});
export type TowerChestItem = z.infer<typeof TowerChestItemSchema>;

export const TowerGroupConfigSchema = z.object({
  towerIndex: PositiveInt,
  name: z.string().min(1).max(32),
  challengeLevel: PositiveInt,
  ground: PositiveInt,
  sourceCampaignId: PositiveInt,
});
export type TowerGroupConfig = z.infer<typeof TowerGroupConfigSchema>;

export const TowerFloorConfigSchema = z
  .object({
    floor: PositiveInt,
    towerIndex: PositiveInt,
    towerName: z.string().min(1).max(32),
    name: z.string().min(1).max(40),
    recommendedPower: PositiveInt,
    staminaCost: NonNegativeInt,
    enemies: z.array(P7EnemyUnitSchema).min(1).max(9),
    firstClearRewards: z.array(RewardSchema).min(1),
    sweepRewards: z.array(RewardSchema).min(1),
    chestPool: z.array(TowerChestItemSchema),
    sourceCampaignId: PositiveInt,
    sourceTroopId: PositiveInt,
  })
  .superRefine((floor, ctx) => {
    const slots = new Set<number>();
    floor.enemies.forEach((enemy, index) => {
      if (slots.has(enemy.slot)) {
        ctx.addIssue({
          code: 'custom',
          path: ['enemies', index, 'slot'],
          message: `通天塔第 ${floor.floor} 层敌方槽位重复: ${enemy.slot}`,
        });
      }
      slots.add(enemy.slot);
    });
    const chestIds = new Set<string>();
    floor.chestPool.forEach((item, index) => {
      if (chestIds.has(item.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['chestPool', index, 'id'],
          message: `通天塔第 ${floor.floor} 层宝箱项 ID 重复: ${item.id}`,
        });
      }
      chestIds.add(item.id);
    });
  });
export type TowerFloorConfig = z.infer<typeof TowerFloorConfigSchema>;

export const TowerConfigSchema = z.object({
  dailyFreeChallenges: PositiveInt,
  sweepStaminaCost: NonNegativeInt,
  lotteryPickCount: PositiveInt,
  removeCostGoldByCount: z.array(NonNegativeInt).min(1),
  towers: z.array(TowerGroupConfigSchema).min(1),
  floors: z.array(TowerFloorConfigSchema).min(1),
});
export type TowerConfig = z.infer<typeof TowerConfigSchema>;

export const SealDevilWaveConfigSchema = z
  .object({
    waveIndex: z.number().int().min(1).max(3),
    difficulty: z.enum(STAGE_DIFFICULTIES),
    name: z.string().min(1).max(40),
    recommendedPower: PositiveInt,
    staminaCost: NonNegativeInt,
    enemies: z.array(P7EnemyUnitSchema).min(1).max(9),
    clearRewards: z.array(RewardSchema).min(1),
    sourceCampaignId: PositiveInt,
    /** 原版 sealdevil_campaigns.start_level：队伍成员解锁/推荐等级（组队大厅红字与加入校验） */
    startLevel: PositiveInt,
  })
  .superRefine((wave, ctx) => {
    const slots = new Set<number>();
    wave.enemies.forEach((enemy, index) => {
      if (slots.has(enemy.slot)) {
        ctx.addIssue({
          code: 'custom',
          path: ['enemies', index, 'slot'],
          message: `封魔波次 ${wave.name} 敌方槽位重复: ${enemy.slot}`,
        });
      }
      slots.add(enemy.slot);
    });
  });
export type SealDevilWaveConfig = z.infer<typeof SealDevilWaveConfigSchema>;

export const SealDevilBossConfigSchema = z.object({
  id: IdSchema,
  stageOrder: PositiveInt,
  name: z.string().min(1).max(32),
  title: z.string().min(1).max(32),
  bossHeroId: IdSchema,
  unlockLevel: PositiveInt,
  description: z.string().min(1).max(200),
  waves: z.array(SealDevilWaveConfigSchema).min(1),
});
export type SealDevilBossConfig = z.infer<typeof SealDevilBossConfigSchema>;

export const SealDevilDamageTierConfigSchema = z.object({
  id: IdSchema,
  minDamage: PositiveInt,
  label: z.string().min(1).max(32),
  rewards: z.array(RewardSchema).min(1),
});
export type SealDevilDamageTierConfig = z.infer<typeof SealDevilDamageTierConfigSchema>;

export const SealDevilGroupConfigSchema = z.object({
  /** 队伍人数上限（原版 `member.Count + "/4"`，含队长） */
  maxMembers: PositiveInt,
  /** 组队大厅列表最多返回队伍数（原版 DrawList 限 8 行） */
  listLimit: PositiveInt,
  /** 组队邀请消息（原版 SCSealDevilMessage_0x221）最多返回条数 */
  messageLimit: PositiveInt,
});
export type SealDevilGroupConfig = z.infer<typeof SealDevilGroupConfigSchema>;

export const SealDevilConfigSchema = z.object({
  dailyChallenges: PositiveInt,
  inspireMaxStacks: PositiveInt,
  inspireCostGold: NonNegativeInt,
  inspireAtkPctPerStack: PositiveInt,
  bosses: z.array(SealDevilBossConfigSchema).min(1),
  damageTiers: z.array(SealDevilDamageTierConfigSchema).min(1),
  /** 36 封魔 · 多人组队开房协作副本配置 */
  group: SealDevilGroupConfigSchema,
});
export type SealDevilConfig = z.infer<typeof SealDevilConfigSchema>;

export const TRIAL_CATEGORIES = ['ELITE', 'HERO', 'SPECIAL'] as const;
export type TrialCategory = (typeof TRIAL_CATEGORIES)[number];

export const TrialStageConfigSchema = z
  .object({
    id: IdSchema,
    index: PositiveInt,
    name: z.string().min(1).max(40),
    category: z.enum(TRIAL_CATEGORIES),
    difficulty: z.enum(STAGE_DIFFICULTIES),
    bossHeroId: IdSchema,
    recommendedLevel: PositiveInt,
    recommendedPower: PositiveInt,
    staminaCost: NonNegativeInt,
    dailyLimit: PositiveInt,
    enemies: z.array(P7EnemyUnitSchema).min(1).max(9),
    firstClearRewards: z.array(RewardSchema).min(1),
    clearRewards: z.array(RewardSchema).min(1),
    description: z.string().min(1).max(200),
    sourceCampaignId: PositiveInt,
  })
  .superRefine((stage, ctx) => {
    const slots = new Set<number>();
    stage.enemies.forEach((enemy, index) => {
      if (slots.has(enemy.slot)) {
        ctx.addIssue({
          code: 'custom',
          path: ['enemies', index, 'slot'],
          message: `试炼 ${stage.id} 敌方槽位重复: ${enemy.slot}`,
        });
      }
      slots.add(enemy.slot);
    });
  });
export type TrialStageConfig = z.infer<typeof TrialStageConfigSchema>;

export const TrialsConfigSchema = z.object({
  defaultDailyLimit: PositiveInt,
  stages: z.array(TrialStageConfigSchema).min(1),
});
export type TrialsConfig = z.infer<typeof TrialsConfigSchema>;

export const P7PveTowersConfigSchema = z
  .object({
    version: z.literal(1),
    source: z.string().min(1),
    tower: TowerConfigSchema,
    sealDevil: SealDevilConfigSchema,
    trials: TrialsConfigSchema,
  })
  .superRefine((cfg, ctx) => {
    // 1. 通天塔层数必须从 1 连续递增
    cfg.tower.floors.forEach((f, idx) => {
      if (f.floor !== idx + 1) {
        ctx.addIssue({
          code: 'custom',
          path: ['tower', 'floors', idx, 'floor'],
          message: `通天塔楼层必须从 1 连续递增（期望 ${idx + 1}，实际 ${f.floor}）`,
        });
      }
    });
    // 2. 封魔 Boss ID 唯一，伤害档位 ID 唯一且阈值递增
    const bossIds = new Set<string>();
    cfg.sealDevil.bosses.forEach((b, idx) => {
      if (bossIds.has(b.id)) {
        ctx.addIssue({ code: 'custom', path: ['sealDevil', 'bosses', idx, 'id'], message: `封魔 Boss ID 重复: ${b.id}` });
      }
      bossIds.add(b.id);
    });
    const tierIds = new Set<string>();
    let prevDamage = 0;
    cfg.sealDevil.damageTiers.forEach((tier, idx) => {
      if (tierIds.has(tier.id)) {
        ctx.addIssue({ code: 'custom', path: ['sealDevil', 'damageTiers', idx, 'id'], message: `伤害档位 ID 重复: ${tier.id}` });
      }
      tierIds.add(tier.id);
      if (tier.minDamage <= prevDamage) {
        ctx.addIssue({ code: 'custom', path: ['sealDevil', 'damageTiers', idx, 'minDamage'], message: '伤害档位 minDamage 必须严格递增' });
      }
      prevDamage = tier.minDamage;
    });
    // 2.1 原版 sealdevil_campaigns 一行对应一个 (idstage, idstep, idcampaign) 关卡映射，不可重复
    const campaignIds = new Set<number>();
    const stageStepKeys = new Set<string>();
    cfg.sealDevil.bosses.forEach((b, bossIdx) => {
      b.waves.forEach((wave, waveIdx) => {
        if (campaignIds.has(wave.sourceCampaignId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['sealDevil', 'bosses', bossIdx, 'waves', waveIdx, 'sourceCampaignId'],
            message: `封魔关卡 campaignId 重复: ${wave.sourceCampaignId}`,
          });
        }
        campaignIds.add(wave.sourceCampaignId);
        const key = `${b.stageOrder}:${wave.waveIndex}`;
        if (stageStepKeys.has(key)) {
          ctx.addIssue({
            code: 'custom',
            path: ['sealDevil', 'bosses', bossIdx, 'waves', waveIdx, 'waveIndex'],
            message: `封魔关卡 (idstage, idstep) 重复: ${key}`,
          });
        }
        stageStepKeys.add(key);
      });
    });
    if (cfg.sealDevil.group.maxMembers > 4) {
      ctx.addIssue({ code: 'custom', path: ['sealDevil', 'group', 'maxMembers'], message: '封魔组队人数上限不可超过 4 人（原版 4x4 阵型列位）' });
    }
    // 3. 试炼关卡 ID 唯一
    const trialIds = new Set<string>();
    cfg.trials.stages.forEach((t, idx) => {
      if (trialIds.has(t.id)) {
        ctx.addIssue({ code: 'custom', path: ['trials', 'stages', idx, 'id'], message: `试炼关卡 ID 重复: ${t.id}` });
      }
      trialIds.add(t.id);
    });
  });
export type P7PveTowersConfig = z.infer<typeof P7PveTowersConfigSchema>;

/* -------------------------------------------------------------------------- */
/* 2. 前端状态投影视图 Schema                                                  */
/* -------------------------------------------------------------------------- */

export const TowerFloorViewSchema = z.object({
  floor: PositiveInt,
  towerIndex: PositiveInt,
  towerName: z.string().min(1),
  name: z.string().min(1),
  recommendedPower: PositiveInt,
  staminaCost: NonNegativeInt,
  enemies: z.array(P7EnemyViewSchema).min(1),
  firstClearRewards: z.array(RewardSchema).min(1),
  sweepRewards: z.array(RewardSchema).min(1),
  hasChest: z.boolean(),
  chestPool: z.array(TowerChestItemSchema),
  cleared: z.boolean(),
  chestClaimed: z.boolean(),
  unlocked: z.boolean(),
});
export type TowerFloorView = z.infer<typeof TowerFloorViewSchema>;

export const TowerStateViewSchema = z.object({
  maxClearedFloor: NonNegativeInt,
  currentFloor: PositiveInt,
  dailyChallengesUsed: NonNegativeInt,
  dailyChallengesLimit: PositiveInt,
  sweepStaminaCost: NonNegativeInt,
  removeCostGoldByCount: z.array(NonNegativeInt).min(1),
  claimedChestFloors: z.array(PositiveInt),
  pendingChestFloor: PositiveInt.nullable(),
  removedChestItemIds: z.array(IdSchema),
  towers: z.array(TowerGroupConfigSchema),
  floors: z.array(TowerFloorViewSchema),
});
export type TowerStateView = z.infer<typeof TowerStateViewSchema>;

export const SealDevilWaveViewSchema = z.object({
  waveIndex: z.number().int().min(1).max(3),
  difficulty: z.enum(STAGE_DIFFICULTIES),
  name: z.string().min(1),
  recommendedPower: PositiveInt,
  staminaCost: NonNegativeInt,
  startLevel: PositiveInt,
  enemies: z.array(P7EnemyViewSchema).min(1),
  clearRewards: z.array(RewardSchema).min(1),
});
export type SealDevilWaveView = z.infer<typeof SealDevilWaveViewSchema>;

export const SealDevilBossViewSchema = z.object({
  id: IdSchema,
  stageOrder: PositiveInt,
  name: z.string().min(1),
  title: z.string().min(1),
  bossHeroId: IdSchema,
  bossName: z.string().min(1),
  unlockLevel: PositiveInt,
  unlocked: z.boolean(),
  description: z.string().min(1),
  waves: z.array(SealDevilWaveViewSchema).min(1),
});
export type SealDevilBossView = z.infer<typeof SealDevilBossViewSchema>;

export const SealDevilDamageTierViewSchema = z.object({
  id: IdSchema,
  minDamage: PositiveInt,
  label: z.string().min(1),
  rewards: z.array(RewardSchema).min(1),
  reached: z.boolean(),
  claimed: z.boolean(),
});
export type SealDevilDamageTierView = z.infer<typeof SealDevilDamageTierViewSchema>;

export const SealDevilStateViewSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  challengesUsed: NonNegativeInt,
  challengesLimit: PositiveInt,
  inspireStacks: NonNegativeInt,
  inspireMaxStacks: PositiveInt,
  inspireCostGold: NonNegativeInt,
  inspireAtkPctPerStack: PositiveInt,
  dailyDamageTotal: NonNegativeInt,
  claimedTierIds: z.array(IdSchema),
  bosses: z.array(SealDevilBossViewSchema),
  damageTiers: z.array(SealDevilDamageTierViewSchema),
});
export type SealDevilStateView = z.infer<typeof SealDevilStateViewSchema>;

export const TrialStageViewSchema = z.object({
  id: IdSchema,
  index: PositiveInt,
  name: z.string().min(1),
  category: z.enum(TRIAL_CATEGORIES),
  difficulty: z.enum(STAGE_DIFFICULTIES),
  bossHeroId: IdSchema,
  bossName: z.string().min(1),
  recommendedLevel: PositiveInt,
  recommendedPower: PositiveInt,
  staminaCost: NonNegativeInt,
  dailyLimit: PositiveInt,
  dailyUsed: NonNegativeInt,
  cleared: z.boolean(),
  clears: NonNegativeInt,
  enemies: z.array(P7EnemyViewSchema).min(1),
  firstClearRewards: z.array(RewardSchema).min(1),
  clearRewards: z.array(RewardSchema).min(1),
  description: z.string().min(1),
});
export type TrialStageView = z.infer<typeof TrialStageViewSchema>;

export const TrialsStateViewSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  stages: z.array(TrialStageViewSchema),
});
export type TrialsStateView = z.infer<typeof TrialsStateViewSchema>;

export const P7PveTowersStateResponseSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  tower: TowerStateViewSchema,
  sealDevil: SealDevilStateViewSchema,
  trials: TrialsStateViewSchema,
});
export type P7PveTowersStateResponse = z.infer<typeof P7PveTowersStateResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 3. REST 接口请求与响应 Schema                                               */
/* -------------------------------------------------------------------------- */

export const P7TowerChallengeRequestSchema = z
  .object({
    floor: PositiveInt,
  })
  .strict();
export type P7TowerChallengeRequest = z.infer<typeof P7TowerChallengeRequestSchema>;

export const P7TowerChallengeResponseSchema = z.object({
  floor: PositiveInt,
  won: z.boolean(),
  firstClear: z.boolean(),
  chestUnlocked: z.boolean(),
  battleReport: BattleReportSchema,
  rewards: z.array(RewardSchema),
  tower: TowerStateViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7TowerChallengeResponse = z.infer<typeof P7TowerChallengeResponseSchema>;

export const P7TowerSweepRequestSchema = z
  .object({
    toFloor: PositiveInt.optional(),
  })
  .strict();
export type P7TowerSweepRequest = z.infer<typeof P7TowerSweepRequestSchema>;

export const P7TowerSweepResponseSchema = z.object({
  sweptFloors: z.array(PositiveInt).min(1),
  rewards: z.array(RewardSchema),
  tower: TowerStateViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7TowerSweepResponse = z.infer<typeof P7TowerSweepResponseSchema>;

export const P7TowerLotteryRemoveRequestSchema = z
  .object({
    floor: PositiveInt,
    itemId: IdSchema,
  })
  .strict();
export type P7TowerLotteryRemoveRequest = z.infer<typeof P7TowerLotteryRemoveRequestSchema>;

export const P7TowerLotteryRemoveResponseSchema = z.object({
  floor: PositiveInt,
  removedItemId: IdSchema,
  goldCost: NonNegativeInt,
  tower: TowerStateViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7TowerLotteryRemoveResponse = z.infer<typeof P7TowerLotteryRemoveResponseSchema>;

export const P7TowerLotteryDrawRequestSchema = z
  .object({
    floor: PositiveInt,
  })
  .strict();
export type P7TowerLotteryDrawRequest = z.infer<typeof P7TowerLotteryDrawRequestSchema>;

export const P7TowerLotteryDrawResponseSchema = z.object({
  floor: PositiveInt,
  drawnItem: TowerChestItemSchema,
  rewards: z.array(RewardSchema),
  tower: TowerStateViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7TowerLotteryDrawResponse = z.infer<typeof P7TowerLotteryDrawResponseSchema>;

export const P7SealDevilInspireRequestSchema = z.object({}).strict();
export type P7SealDevilInspireRequest = z.infer<typeof P7SealDevilInspireRequestSchema>;

export const P7SealDevilInspireResponseSchema = z.object({
  inspireStacks: PositiveInt,
  goldCost: NonNegativeInt,
  sealDevil: SealDevilStateViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7SealDevilInspireResponse = z.infer<typeof P7SealDevilInspireResponseSchema>;

export const P7SealDevilChallengeRequestSchema = z
  .object({
    bossId: IdSchema,
    waveIndex: z.number().int().min(1).max(3),
  })
  .strict();
export type P7SealDevilChallengeRequest = z.infer<typeof P7SealDevilChallengeRequestSchema>;

export const P7SealDevilChallengeResponseSchema = z.object({
  bossId: IdSchema,
  waveIndex: z.number().int().min(1).max(3),
  won: z.boolean(),
  damageDealt: NonNegativeInt,
  dailyDamageTotal: NonNegativeInt,
  battleReport: BattleReportSchema,
  rewards: z.array(RewardSchema),
  sealDevil: SealDevilStateViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7SealDevilChallengeResponse = z.infer<typeof P7SealDevilChallengeResponseSchema>;

export const P7SealDevilClaimRequestSchema = z
  .object({
    tierId: IdSchema,
  })
  .strict();
export type P7SealDevilClaimRequest = z.infer<typeof P7SealDevilClaimRequestSchema>;

export const P7SealDevilClaimResponseSchema = z.object({
  tierId: IdSchema,
  rewards: z.array(RewardSchema),
  sealDevil: SealDevilStateViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7SealDevilClaimResponse = z.infer<typeof P7SealDevilClaimResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 2.1 36 封魔 · 组队协作副本（原版 SealDevilGroupUI / SealDevilUI 协议映射）      */
/* -------------------------------------------------------------------------- */

export const SEAL_DEVIL_GROUP_STATUSES = ['waiting', 'ended'] as const;
export const SealDevilGroupStatusSchema = z.enum(SEAL_DEVIL_GROUP_STATUSES);
export type SealDevilGroupStatus = z.infer<typeof SealDevilGroupStatusSchema>;

/** 邀请范围：nearby=附近邀请（全队可发）/ global=全服邀请（仅队长可发），对应 CSSealDevilInvite_0x175.global_invite */
export const SEAL_DEVIL_GROUP_INVITE_SCOPES = ['nearby', 'global'] as const;
export const SealDevilGroupInviteScopeSchema = z.enum(SEAL_DEVIL_GROUP_INVITE_SCOPES);
export type SealDevilGroupInviteScope = z.infer<typeof SealDevilGroupInviteScopeSchema>;

/** 开战提示（非硬拒绝）：对应原版 cs_fight 的未全员准备 / 人数不足 4 人确认框 */
export const SEAL_DEVIL_GROUP_ADVISORIES = ['NOT_ALL_READY', 'MEMBER_COUNT_LT_4'] as const;
export const SealDevilGroupAdvisorySchema = z.enum(SEAL_DEVIL_GROUP_ADVISORIES);
export type SealDevilGroupAdvisory = z.infer<typeof SealDevilGroupAdvisorySchema>;

/** 原版 SDDetailMember（组队房间成员，含双将布阵 gen1/gen2 与落位） */
export const SealDevilGroupMemberViewSchema = z.object({
  /** 对应 SDDetailMember.id（玩家 id） */
  playerId: IdSchema,
  /** 对应 SDDetailMember.sid（单服固定 0） */
  sid: NonNegativeInt,
  /** 对应 SDDetailMember.name */
  name: z.string().min(1),
  /** 对应 SDDetailMember.pos：成员列位 0..3（4x4 阵型列） */
  pos: z.number().int().min(0).max(3),
  /** 对应 SDDetailMember.level */
  level: PositiveInt,
  /** 对应 SDDetailMember.gender（0=男，1=女） */
  gender: z.union([z.literal(0), z.literal(1)]),
  /** 对应 SDDetailMember.faceid（头像/模型资源标识） */
  faceId: z.string().min(1),
  /** 对应 SDDetailMember.toleave（详情中恒 false；离开/被踢时客户端用响应标记） */
  toLeave: z.boolean(),
  /** 对应 SDDetailMember.is_ready */
  isReady: z.boolean(),
  /** 队长标记（对应 idleader / 成员视角） */
  isLeader: z.boolean(),
  /** 主角（gen1）模板 id、名称、兵种与普攻技能：对应 gen1_armytype / gen1_skill / gen1_pos */
  gen1HeroId: IdSchema,
  gen1Name: z.string().min(1),
  gen1ArmyType: z.string().min(1),
  gen1Skill: z.string().min(1),
  gen1Pos: z.number().int().min(0).max(3),
  /** 副将（gen2）：对应 gen2_id（未上阵为 null，协议通道上按 0 处理）/ gen2_pos */
  gen2Id: z.string().min(1).nullable(),
  gen2Name: z.string().min(1).nullable(),
  gen2Pos: z.number().int().min(0).max(3),
  joinedAt: NonNegativeInt,
  /** 整队讨伐结束后是否已通过 ShowReward(0x174) 领取奖励 */
  rewardClaimed: z.boolean(),
  /** 当前是否可领取（ended && isWin && rewards 非空 && !rewardClaimed） */
  canClaim: z.boolean(),
});
export type SealDevilGroupMemberView = z.infer<typeof SealDevilGroupMemberViewSchema>;

/** 查看者自己的可上阵副将（原版 DrawGeneralSelect：form_generals_） */
export const SealDevilGroupGeneralOptionSchema = z.object({
  heroId: IdSchema,
  name: z.string().min(1),
  armyType: z.string().min(1),
  skill: z.string().min(1),
  /** 当前已上阵到的成员列位（本人），未上阵为 null */
  deployedPos: z.number().int().min(0).max(3).nullable(),
});
export type SealDevilGroupGeneralOption = z.infer<typeof SealDevilGroupGeneralOptionSchema>;

export const SealDevilGroupViewerSchema = z.object({
  playerId: IdSchema,
  isMember: z.boolean(),
  isLeader: z.boolean(),
  pos: z.number().int().min(0).max(3).nullable(),
  isReady: z.boolean(),
  rewardClaimed: z.boolean(),
  canClaim: z.boolean(),
});
export type SealDevilGroupViewer = z.infer<typeof SealDevilGroupViewerSchema>;

/** 整队讨伐后每个成员各自的一份战报（SCSealDevilBattleReport_0x172.report） */
export const SealDevilGroupReportSchema = z.object({
  playerId: IdSchema,
  name: z.string().min(1),
  pos: z.number().int().min(0).max(3),
  battleReport: BattleReportSchema,
  /** 共享 Boss 战报中该成员实际造成的生命伤害（不含 AI 援军与队友）。 */
  damageDealt: z.number().int().min(0).default(0),
  /** 该成员伤害占全队玩家伤害的比例（0..1）。 */
  damageShare: z.number().min(0).max(1).default(0),
});
export type SealDevilGroupReport = z.infer<typeof SealDevilGroupReportSchema>;

/** 队伍概要（对应 SealDevilGroupOne：idstage/idstep/leader/count） */
export const SealDevilGroupSummarySchema = z.object({
  id: IdSchema,
  /** 对应 idleader */
  leaderId: IdSchema,
  leaderName: z.string().min(1),
  /** 阶段 Boss（stageOrder 对应原版 idstage 1..8） */
  bossId: IdSchema,
  bossName: z.string().min(1),
  bossTitle: z.string().min(1),
  /** 对应 idstage */
  stage: z.number().int().min(1).max(8),
  /** 对应 idstep（1..3：普通/精英/英雄） */
  step: z.number().int().min(1).max(3),
  /** 对应 idcampaign（sealdevil_campaigns.idcampaign） */
  campaignId: PositiveInt,
  /** 对应 campaigns.name（原版战役名，如 组队·妖王（普通）） */
  waveName: z.string().min(1),
  difficulty: z.enum(STAGE_DIFFICULTIES),
  /** 对应 sealdevil_campaigns.start_level */
  startLevel: PositiveInt,
  status: SealDevilGroupStatusSchema,
  /** 对应 member.Count（1..maxMembers） */
  memberCount: z.number().int().min(1).max(4),
  maxMembers: PositiveInt,
  /** 整队讨伐结果（ended 前为 null） */
  isWin: z.boolean().nullable(),
  /** 整队奖励列表（SCSealDevilEnd_0x173.reward，未取胜为空；领取走 reward 确认接口） */
  rewards: z.array(RewardSchema),
  createdAt: NonNegativeInt,
  endedAt: NonNegativeInt.nullable(),
  isMember: z.boolean(),
  isLeader: z.boolean(),
});
export type SealDevilGroupSummary = z.infer<typeof SealDevilGroupSummarySchema>;

export const SealDevilGroupDetailSchema = SealDevilGroupSummarySchema.extend({
  members: z.array(SealDevilGroupMemberViewSchema).min(1),
  /** 整队战报（ended 后存在，按成员 pos 升序） */
  reports: z.array(SealDevilGroupReportSchema),
  /** 查看者已拥有、可上阵为副将的武将（选将栏 DrawGeneralSelect） */
  myGenerals: z.array(SealDevilGroupGeneralOptionSchema),
  viewer: SealDevilGroupViewerSchema,
});
export type SealDevilGroupDetail = z.infer<typeof SealDevilGroupDetailSchema>;

/** 对应 SCSealDevilMessage_0x221（sender_id, content） */
export const SealDevilGroupMessageViewSchema = z.object({
  id: z.string().min(1),
  scope: SealDevilGroupInviteScopeSchema,
  senderId: IdSchema,
  senderName: z.string().min(1),
  groupId: IdSchema,
  leaderId: IdSchema,
  content: z.string().min(1),
  createdAt: NonNegativeInt,
});
export type SealDevilGroupMessageView = z.infer<typeof SealDevilGroupMessageViewSchema>;

/** 对应 SCSealDevilGroups_0x169 + SCSealDevilMessage_0x221（HTTP 轮询承载） */
export const P7SealDevilGroupListResponseSchema = z.object({
  serverDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  groups: z.array(SealDevilGroupSummarySchema),
  messages: z.array(SealDevilGroupMessageViewSchema),
});
export type P7SealDevilGroupListResponse = z.infer<typeof P7SealDevilGroupListResponseSchema>;

/** 对应 CSSealDevilCreateGroup_0x16c{stage, step}；此处用配置里的 bossId + waveIndex 定位 (stage, step) */
export const P7SealDevilGroupCreateRequestSchema = z
  .object({
    bossId: IdSchema,
    waveIndex: z.number().int().min(1).max(3),
  })
  .strict();
export type P7SealDevilGroupCreateRequest = z.infer<typeof P7SealDevilGroupCreateRequestSchema>;

export const P7SealDevilGroupResponseSchema = z.object({
  group: SealDevilGroupDetailSchema,
});
export type P7SealDevilGroupResponse = z.infer<typeof P7SealDevilGroupResponseSchema>;

/** 对应 CSSealDevilJoin_0x16e{idleader}：支持队长 id（leaderId）或队伍 id（groupId） */
export const P7SealDevilGroupJoinRequestSchema = z
  .object({
    leaderId: IdSchema.optional(),
    groupId: IdSchema.optional(),
  })
  .strict()
  .refine((v) => Boolean(v.leaderId || v.groupId), { message: 'leaderId 与 groupId 至少提供一项' });
export type P7SealDevilGroupJoinRequest = z.infer<typeof P7SealDevilGroupJoinRequestSchema>;

/** 对应 CSSealDevilLeave_0x16f（空包） */
export const P7SealDevilGroupLeaveRequestSchema = z.object({}).strict();
export type P7SealDevilGroupLeaveRequest = z.infer<typeof P7SealDevilGroupLeaveRequestSchema>;

export const P7SealDevilGroupLeaveResponseSchema = z.object({
  left: z.literal(true),
  disbanded: z.boolean(),
  /** 离开的成员 id（SDDetailMember.toleave 语义：客户端据此从列表移除该成员） */
  toLeavePlayerId: IdSchema,
  /** 离开后的房间详情（解散时为 null） */
  group: SealDevilGroupDetailSchema.nullable(),
});
export type P7SealDevilGroupLeaveResponse = z.infer<typeof P7SealDevilGroupLeaveResponseSchema>;

/** 对应 CSSealDevilSetReady_0x17c{is_ready} */
export const P7SealDevilGroupReadyRequestSchema = z
  .object({
    ready: z.boolean(),
  })
  .strict();
export type P7SealDevilGroupReadyRequest = z.infer<typeof P7SealDevilGroupReadyRequestSchema>;

/** 队长踢人（对应 CSSealDevilLeaveGroupUI_0x16a，按审计要求补齐的队长移除成员语义） */
export const P7SealDevilGroupKickRequestSchema = z
  .object({
    playerId: IdSchema,
  })
  .strict();
export type P7SealDevilGroupKickRequest = z.infer<typeof P7SealDevilGroupKickRequestSchema>;

export const P7SealDevilGroupKickResponseSchema = z.object({
  removedPlayerId: IdSchema,
  group: SealDevilGroupDetailSchema,
});
export type P7SealDevilGroupKickResponse = z.infer<typeof P7SealDevilGroupKickResponseSchema>;

/** 对应 CSSealDevilInvite_0x175{global_invite:bool}（0 附近邀请 / 1 全服邀请） */
export const P7SealDevilGroupInviteRequestSchema = z
  .object({
    globalInvite: z.boolean(),
  })
  .strict();
export type P7SealDevilGroupInviteRequest = z.infer<typeof P7SealDevilGroupInviteRequestSchema>;

export const P7SealDevilGroupInviteResponseSchema = z.object({
  message: SealDevilGroupMessageViewSchema,
});
export type P7SealDevilGroupInviteResponse = z.infer<typeof P7SealDevilGroupInviteResponseSchema>;

/**
 * 对应 CSSealDevilSetGen_0x171{genid, pos}（布阵，不是改目标）：
 * genId === '0' → 调整主角自身（gen1）站位；否则 genId 必须是本人已拥有的武将模板 id（上阵/移动副将 gen2）。
 * pos 为目标行（0..3，原版 `(int)((6 - z) / 3)`），与本人所在成员列（member.pos）组成 4x4 阵型格。
 */
export const P7SealDevilGroupSetGenRequestSchema = z
  .object({
    genId: z.string().min(1).max(64),
    pos: z.number().int().min(0).max(3),
  })
  .strict();
export type P7SealDevilGroupSetGenRequest = z.infer<typeof P7SealDevilGroupSetGenRequestSchema>;

/** 对应 CSSealDevilFight_0x172{}：仅队长发起，整队一次讨伐 */
export const P7SealDevilGroupFightRequestSchema = z.object({}).strict();
export type P7SealDevilGroupFightRequest = z.infer<typeof P7SealDevilGroupFightRequestSchema>;

export const P7SealDevilGroupFightResponseSchema = z.object({
  group: SealDevilGroupDetailSchema,
  /** 整队是否获胜（全部成员战报均获胜；未取胜不发奖） */
  won: z.boolean(),
  /** 整队战报（SCSealDevilBattleReport_0x172.report，按成员 pos 升序） */
  reports: z.array(SealDevilGroupReportSchema).min(1),
  /** 整队奖励预览（SCSealDevilEnd_0x173.reward；尚未发放，成员各自 ShowReward 领取） */
  rewards: z.array(RewardSchema),
  /** 开战提示（未全员准备 / 人数不足 4），非拒绝理由 */
  advisories: z.array(SealDevilGroupAdvisorySchema),
  playerState: PlayerStateResponseSchema,
});
export type P7SealDevilGroupFightResponse = z.infer<typeof P7SealDevilGroupFightResponseSchema>;

/** 对应 CSSealDevilShowReward_0x174{}：玩家在结算弹窗点确认后领取奖励 */
export const P7SealDevilGroupRewardRequestSchema = z.object({}).strict();
export type P7SealDevilGroupRewardRequest = z.infer<typeof P7SealDevilGroupRewardRequestSchema>;

export const P7SealDevilGroupRewardResponseSchema = z.object({
  group: SealDevilGroupDetailSchema,
  rewards: z.array(RewardSchema).min(1),
  playerState: PlayerStateResponseSchema,
});
export type P7SealDevilGroupRewardResponse = z.infer<typeof P7SealDevilGroupRewardResponseSchema>;

export const P7TrialChallengeRequestSchema = z
  .object({
    trialId: IdSchema,
  })
  .strict();
export type P7TrialChallengeRequest = z.infer<typeof P7TrialChallengeRequestSchema>;

export const P7TrialChallengeResponseSchema = z.object({
  trialId: IdSchema,
  won: z.boolean(),
  firstClear: z.boolean(),
  battleReport: BattleReportSchema,
  rewards: z.array(RewardSchema),
  trials: TrialsStateViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7TrialChallengeResponse = z.infer<typeof P7TrialChallengeResponseSchema>;
