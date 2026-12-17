/**
 * Phase 5 玩法数值配置总表（data/tables/seed/game-config.json，单行数组）。
 *
 * 所有养成、竞技、社交日常的可调数值都放在这份 JSON 中，前后端共用同一份 Zod Schema；
 * 代码中只保留公式结构，不硬编码平衡参数。
 */
import { z } from 'zod';
import { QUALITIES } from '../types/enums.js';
import { RewardSchema, STAT_KEYS } from './tables.schema.js';

const IdSchema = z.string().min(1);
const NonNegative = z.number().min(0);
const PositiveInt = z.number().int().positive();
const NonNegativeInt = z.number().int().min(0);
const Percent = z.number().min(0).max(1000);

/* ------------------------------ 招募 -------------------------------------- */

export const RecruitPoolSchema = z.object({
  id: IdSchema,
  name: z.string().min(1).max(24),
  description: z.string().min(1).max(120),
  currency: z.enum(['COPPER', 'GOLD', 'SPIRIT', 'FRIENDSHIP']),
  singleCost: PositiveInt,
  tenCost: PositiveInt,
  /** 是否享受聚贤馆建筑 reduce 折扣（RECRUIT_DISCOUNT_PCT） */
  applyRecruitDiscount: z.boolean(),
  weights: z.array(z.object({ quality: z.enum(QUALITIES), weight: NonNegative })).min(1),
  /** 保底：每累计 every 抽必出 minQuality 及以上品质（自然抽出高品时计数清零） */
  pity: z
    .object({ every: PositiveInt, minQuality: z.enum(QUALITIES) })
    .nullable(),
  /** 十连至少出现一名该品质及以上武将（null 表示无十连保底） */
  tenGuaranteeQuality: z.enum(QUALITIES).nullable(),
  excludeTemplateIds: z.array(IdSchema),
});
export type RecruitPool = z.infer<typeof RecruitPoolSchema>;

/* ------------------------------ 武将成长 ---------------------------------- */

export const AscendStepSchema = z.object({
  /** 当前星级（升到 star+1 的消耗） */
  star: PositiveInt,
  fragments: NonNegativeInt,
  spirit: NonNegativeInt,
  copper: NonNegativeInt,
});

export const GrowthConfigSchema = z.object({
  heroLevel: z.object({
    copperBase: NonNegativeInt,
    copperPerLevel: NonNegativeInt,
    /** 单次升级最多连升级数（接口每次只升 1 级，此值用于 UI 预览上限） */
    maxLevelCap: PositiveInt,
  }),
  ascend: z.object({
    maxStar: PositiveInt,
    steps: z.array(AscendStepSchema).min(1),
  }),
  duplicateFragments: z.array(z.object({ quality: z.enum(QUALITIES), amount: PositiveInt })).min(1),
  codex: z.object({
    /** 收集图鉴里程碑：拥有的不同武将模板数达到 ownedCount 时激活全队百分比加成 */
    tiers: z.array(
      z.object({
        ownedCount: PositiveInt,
        atkPct: NonNegative,
        hpPct: NonNegative,
        defPct: NonNegative,
      }),
    ),
  }),
});
export type GrowthConfig = z.infer<typeof GrowthConfigSchema>;

/* ------------------------------ 装备 -------------------------------------- */

export const AffixSchema = z.object({
  stat: z.enum(STAT_KEYS),
  value: z.number(),
});
export type Affix = z.infer<typeof AffixSchema>;

export const EquipmentConfigSchema = z.object({
  /** 强化上限 = min(maxEnhanceLevel, 铁匠铺等级 × maxEnhancePerForgeLevel) */
  maxEnhancePerForgeLevel: PositiveInt,
  maxEnhanceLevel: PositiveInt,
  /** 强化消耗铜钱 = round(basePrice × (enhanceCostFactorBase + enhanceCostFactorPerLevel × 当前强化等级)) */
  enhanceCostFactorBase: NonNegative,
  enhanceCostFactorPerLevel: NonNegative,
  /** 洗练基础消耗铜钱 = round(basePrice × reforgeCostFactor + reforgeCostPerLevel × 强化等级) */
  reforgeCostFactor: NonNegative,
  reforgeCostPerLevel: NonNegative,
  /** 每锁定一条词条额外增加的费用百分比（60 = +60%） */
  lockExtraPct: NonNegative,
  affixCount: PositiveInt,
  affixPool: z
    .array(
      z.object({
        stat: z.enum(STAT_KEYS),
        min: z.number(),
        max: z.number(),
        weight: NonNegative,
      }),
    )
    .min(1),
  sellRatePct: Percent,
  /** 新玩家建号赠送的初始装备模板 ID（引用 items.json 的 EQUIPMENT） */
  starterItems: z.array(IdSchema),
});
export type EquipmentConfig = z.infer<typeof EquipmentConfigSchema>;

/* ------------------------------ 护符 / 灵兽 -------------------------------- */

export const AmuletRowSchema = z.object({
  id: IdSchema,
  name: z.string().min(1).max(24),
  quality: z.enum(QUALITIES),
  bonuses: z.array(AffixSchema),
  /** 特殊效果：增伤/免伤（0.05 = +5%）、初始怒气（点数） */
  special: z.object({
    dmgBonus: NonNegative,
    dmgReduction: NonNegative,
    initRage: NonNegative,
  }),
  description: z.string().min(1).max(120),
});
export type AmuletRow = z.infer<typeof AmuletRowSchema>;

export const AmuletConfigSchema = z.object({
  starterAmuletId: IdSchema,
  list: z.array(AmuletRowSchema).min(1),
});

export const FairyRowSchema = z.object({
  id: IdSchema,
  name: z.string().min(1).max(24),
  quality: z.enum(QUALITIES),
  requiredPlayerLevel: PositiveInt,
  /** 助战光环：全队每名上阵武将获得的绝对值加成 */
  aura: z.array(AffixSchema),
  description: z.string().min(1).max(120),
});
export type FairyRow = z.infer<typeof FairyRowSchema>;

/* ------------------------------ 神将榜 ------------------------------------ */

export const ArenaNpcHeroSchema = z.object({
  templateId: IdSchema,
  level: PositiveInt,
  star: PositiveInt,
  slot: z.number().int().min(0).max(8),
});

export const ArenaConfigSchema = z.object({
  targetRange: PositiveInt,
  winRewards: z.array(RewardSchema),
  lossRewards: z.array(RewardSchema),
  dailyRewards: z
    .array(
      z.object({
        fromRank: PositiveInt,
        toRank: PositiveInt,
        rewards: z.array(RewardSchema),
      }),
    )
    .min(1),
  npcMirrors: z
    .array(
      z.object({
        id: IdSchema,
        name: z.string().min(1).max(24),
        level: PositiveInt,
        rank: PositiveInt,
        heroes: z.array(ArenaNpcHeroSchema).min(1),
      }),
    )
    .min(1),
});
export type ArenaConfig = z.infer<typeof ArenaConfigSchema>;

/* ------------------------------ 成就 -------------------------------------- */

export const ACHIEVEMENT_CONDITIONS = [
  'PLAYER_LEVEL',
  'COMBAT_POWER',
  'TOTAL_STAGE_CLEARS',
  'OWNED_HEROES',
  'TECH_LEVELS_TOTAL',
] as const;

export const AchievementRowSchema = z.object({
  id: IdSchema,
  name: z.string().min(1).max(24),
  description: z.string().min(1).max(120),
  condition: z.object({ kind: z.enum(ACHIEVEMENT_CONDITIONS), target: PositiveInt }),
  rewards: z.array(RewardSchema).min(1),
});
export type AchievementRow = z.infer<typeof AchievementRowSchema>;

/* ------------------------------ 秘宝迷宫 ---------------------------------- */

export const MazeConfigSchema = z.object({
  width: z.number().int().min(3).max(9),
  height: z.number().int().min(3).max(9),
  startX: NonNegativeInt,
  startY: NonNegativeInt,
  stepsPerDay: PositiveInt,
  /** 未探索格权重（START/EXIT 单独布置；GUARD 战后变为已清理空地） */
  weights: z.object({
    EMPTY: NonNegative,
    TREASURE: NonNegative,
    BLESSING: NonNegative,
    GUARD: NonNegative,
  }),
  treasureRewards: z.array(RewardSchema).min(1),
  blessingRewards: z.array(RewardSchema).min(1),
  guardRewards: z.array(RewardSchema).min(1),
  clearRewards: z.array(RewardSchema).min(1),
  guardPool: z.array(z.object({ templateId: IdSchema, level: PositiveInt, star: PositiveInt, slot: z.number().int().min(0).max(8) })).min(1),
});
export type MazeConfig = z.infer<typeof MazeConfigSchema>;

/* ------------------------------ 押镖 -------------------------------------- */

export const YabiaoQualitySchema = z.object({
  id: IdSchema,
  name: z.string().min(1).max(24),
  durationSec: PositiveInt,
  rewardCopper: PositiveInt,
  requiredPlayerLevel: PositiveInt,
});
export type YabiaoQuality = z.infer<typeof YabiaoQualitySchema>;

export const YabiaoConfigSchema = z.object({
  qualities: z.array(YabiaoQualitySchema).min(1),
  dailyStartLimit: PositiveInt,
  dailyRaidLimit: PositiveInt,
  /** 同一镖车每日最多被劫次数，达到后进入保护状态 */
  dailyRaidsReceivedLimit: PositiveInt,
  /** 劫镖成功掠夺对方剩余镖银的百分比（25 = 25%） */
  raidLootPct: Percent,
  /** 被劫时镖车额外损失百分比（10 = 10%） */
  defenderLossPct: Percent,
});
export type YabiaoConfig = z.infer<typeof YabiaoConfigSchema>;

/* ------------------------------ 聊天 -------------------------------------- */

export const ChatConfigSchema = z.object({
  minIntervalMs: PositiveInt,
  maxLength: PositiveInt,
  historyLimit: PositiveInt,
  maxMessagesPerMinute: PositiveInt,
});

/* ------------------------------ 总表 -------------------------------------- */

export const GameConfigSchema = z.object({
  id: IdSchema,
  version: PositiveInt,
  recruit: z.object({ pools: z.array(RecruitPoolSchema).min(1) }),
  growth: GrowthConfigSchema,
  equipment: EquipmentConfigSchema,
  amulets: AmuletConfigSchema,
  fairies: z.array(FairyRowSchema),
  arena: ArenaConfigSchema,
  achievements: z.array(AchievementRowSchema),
  maze: MazeConfigSchema,
  yabiao: YabiaoConfigSchema,
  chat: ChatConfigSchema,
});
export type GameConfig = z.infer<typeof GameConfigSchema>;

export const GameConfigFileSchema = z.array(GameConfigSchema).length(1);
export const GAME_CONFIG_FILE = 'game-config.json';

export function findAmuletRow(config: GameConfig, amuletId: string): AmuletRow | undefined {
  return config.amulets.list.find((row) => row.id === amuletId);
}

export function findFairyRow(config: GameConfig, fairyId: string): FairyRow | undefined {
  return config.fairies.find((row) => row.id === fairyId);
}

export function findRecruitPool(config: GameConfig, poolId: string): RecruitPool | undefined {
  return config.recruit.pools.find((pool) => pool.id === poolId);
}

export function findYabiaoQuality(config: GameConfig, qualityId: string): YabiaoQuality | undefined {
  return config.yabiao.qualities.find((row) => row.id === qualityId);
}
