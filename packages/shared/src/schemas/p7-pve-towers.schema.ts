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

export const SealDevilConfigSchema = z.object({
  dailyChallenges: PositiveInt,
  inspireMaxStacks: PositiveInt,
  inspireCostGold: NonNegativeInt,
  inspireAtkPctPerStack: PositiveInt,
  bosses: z.array(SealDevilBossConfigSchema).min(1),
  damageTiers: z.array(SealDevilDamageTierConfigSchema).min(1),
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
