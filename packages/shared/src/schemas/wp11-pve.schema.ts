/**
 * Phase 9.5 WP11 共享契约：高阶 PVE 副本群（木人巷 / 200 层镇妖塔 / 试炼塔 46 关 / 八卦塔 /
 * 地阁 / 斩妖训练 / 兑泽寺）。
 *
 * - 配置表 Schema 校验 data/tables/seed/wp11-pve.json（保留原始表快照 + 可玩派生配置）；
 * - API 请求/响应 Schema 为前后端单一数据源；
 * - 战斗复用 @js/shared 的确定性九宫格引擎（BattleReportSchema）。
 */
import { z } from 'zod';
import { QUALITIES } from '../types/enums.js';
import { BattleReportSchema } from '../battle/types.js';
import { PlayerStateResponseSchema } from './api.schema.js';
import { RewardSchema } from './tables.schema.js';

const IdSchema = z.string().min(1);
const PositiveInt = z.number().int().positive();
const NonNegativeInt = z.number().int().min(0);
const SlotSchema = z.number().int().min(0).max(8);

/* -------------------------------------------------------------------------- */
/* 1. 配置表 Schema（data/tables/seed/wp11-pve.json）                          */
/* -------------------------------------------------------------------------- */

export const WP11_PVE_MODES = [
  'dummy',
  'zhenyaota',
  'trials',
  'bagua',
  'earthPavilion',
  'sealMonster',
  'lakeTemple',
] as const;
export type Wp11PveMode = (typeof WP11_PVE_MODES)[number];

export const WP11_MODE_LABELS: Readonly<Record<Wp11PveMode, string>> = Object.freeze({
  dummy: '木人巷',
  zhenyaota: '镇妖塔',
  trials: '试炼塔',
  bagua: '八卦塔',
  earthPavilion: '地阁',
  sealMonster: '斩妖训练',
  lakeTemple: '兑泽寺',
});

export const Wp11EnemySchema = z.object({
  heroId: IdSchema,
  level: PositiveInt,
  slot: SlotSchema,
  star: PositiveInt.default(1),
});
export type Wp11Enemy = z.infer<typeof Wp11EnemySchema>;

export const Wp11EnemyViewSchema = Wp11EnemySchema.extend({
  name: z.string().min(1),
});
export type Wp11EnemyView = z.infer<typeof Wp11EnemyViewSchema>;

export const Wp11ChestItemSchema = z.object({
  id: IdSchema,
  reward: RewardSchema,
  weight: PositiveInt,
  quality: z.enum(QUALITIES),
  isSpecial: z.boolean().default(false),
});
export type Wp11ChestItem = z.infer<typeof Wp11ChestItemSchema>;

export const Wp11StageConditionSchema = z.object({
  type: PositiveInt,
  param: NonNegativeInt,
  levelupType: PositiveInt,
  levelupParam: NonNegativeInt,
  maxLevel: PositiveInt,
});
export type Wp11StageCondition = z.infer<typeof Wp11StageConditionSchema>;

export const Wp11StageSchema = z
  .object({
    id: IdSchema,
    index: PositiveInt,
    name: z.string().min(1).max(80),
    recommendedLevel: PositiveInt,
    recommendedPower: PositiveInt,
    staminaCost: NonNegativeInt,
    enemies: z.array(Wp11EnemySchema).min(1).max(9),
    firstClearRewards: z.array(RewardSchema).min(1),
    repeatRewards: z.array(RewardSchema).min(1),
    maxTurn: PositiveInt.optional(),
    startHp: PositiveInt.optional(),
    godTurnNum: PositiveInt.optional(),
    turnLimit: PositiveInt.optional(),
    expReward: NonNegativeInt.optional(),
    condition: Wp11StageConditionSchema.optional(),
    chestPool: z.array(Wp11ChestItemSchema).optional(),
    sourceId: NonNegativeInt.optional(),
    sourceLevel: NonNegativeInt.optional(),
    sourceCampaignId: NonNegativeInt.optional(),
  })
  .superRefine((stage, ctx) => {
    const slots = new Set<number>();
    stage.enemies.forEach((enemy, idx) => {
      if (slots.has(enemy.slot)) {
        ctx.addIssue({
          code: 'custom',
          path: ['enemies', idx, 'slot'],
          message: `${stage.id} 敌方槽位重复: ${enemy.slot}`,
        });
      }
      slots.add(enemy.slot);
    });
    if (stage.chestPool) {
      const ids = new Set<string>();
      stage.chestPool.forEach((item, idx) => {
        if (ids.has(item.id)) {
          ctx.addIssue({ code: 'custom', path: ['chestPool', idx, 'id'], message: `${stage.id} 宝箱项 ID 重复: ${item.id}` });
        }
        ids.add(item.id);
      });
    }
  });
export type Wp11StageConfig = z.infer<typeof Wp11StageSchema>;

export const Wp11ModeBaseConfigSchema = z.object({
  openLevel: PositiveInt,
  dailyChallengeLimit: PositiveInt,
  sweepDailyLimit: NonNegativeInt,
  sweepStaminaCost: NonNegativeInt,
  tower: z.boolean(),
});

export const Wp11DamageMilestoneSchema = z.object({
  id: IdSchema,
  minDamage: PositiveInt,
  rewards: z.array(RewardSchema).min(1),
});
export type Wp11DamageMilestone = z.infer<typeof Wp11DamageMilestoneSchema>;

export const Wp11DummyConfigSchema = Wp11ModeBaseConfigSchema.extend({
  maxTurn: PositiveInt,
  refreshSeconds: PositiveInt,
  fastChallengeTimes: PositiveInt,
  damageMilestones: z.array(Wp11DamageMilestoneSchema).min(1),
  stages: z.array(Wp11StageSchema).min(1),
});
export type Wp11DummyConfig = z.infer<typeof Wp11DummyConfigSchema>;

export const Wp11ZhenyaotaConfigSchema = Wp11ModeBaseConfigSchema.extend({
  floors: z.array(Wp11StageSchema).min(1),
});
export type Wp11ZhenyaotaConfig = z.infer<typeof Wp11ZhenyaotaConfigSchema>;

export const Wp11TrialsConfigSchema = Wp11ModeBaseConfigSchema.extend({
  schedule: z.object({
    startTimestamp: NonNegativeInt,
    endTimestamp: NonNegativeInt,
  }),
  stages: z.array(Wp11StageSchema).min(1),
});
export type Wp11TrialsConfig = z.infer<typeof Wp11TrialsConfigSchema>;

export const Wp11BaguaTemplateSchema = z.object({
  index: PositiveInt,
  name: z.string().min(1),
  challengeLevel: PositiveInt,
  ground: PositiveInt,
  startFloor: PositiveInt,
  endFloor: PositiveInt,
  sourceCampaignId: NonNegativeInt,
});
export type Wp11BaguaTemplate = z.infer<typeof Wp11BaguaTemplateSchema>;

export const Wp11ChallengeTimeBuySchema = z.object({
  times: PositiveInt,
  needTreasure: NonNegativeInt,
  param: NonNegativeInt,
});
export type Wp11ChallengeTimeBuy = z.infer<typeof Wp11ChallengeTimeBuySchema>;
export const Wp11BaguaConfigSchema = Wp11ModeBaseConfigSchema.extend({
  goldChallengeTimes: PositiveInt,
  reviveNum: NonNegativeInt,
  lotteryItemNum: PositiveInt,
  removeCosts: z.array(NonNegativeInt).min(1),
  challengeTimeBuys: z.array(Wp11ChallengeTimeBuySchema),
  templates: z.array(Wp11BaguaTemplateSchema).min(1),
  stages: z.array(Wp11StageSchema).min(1),
});
export type Wp11BaguaConfig = z.infer<typeof Wp11BaguaConfigSchema>;

export const Wp11EarthPavilionConfigSchema = Wp11ModeBaseConfigSchema.extend({
  spiritBeastIds: z.array(IdSchema).min(1),
  stages: z.array(Wp11StageSchema).min(1),
});
export type Wp11EarthPavilionConfig = z.infer<typeof Wp11EarthPavilionConfigSchema>;

export const Wp11SealMonsterConfigSchema = Wp11ModeBaseConfigSchema.extend({
  buffs: z.array(z.object({ buff: NonNegativeInt, exp: NonNegativeInt })).min(1),
  cds: z.array(z.object({ time: NonNegativeInt, cd: NonNegativeInt })).min(1),
  refreshGolds: z.array(z.object({ times: NonNegativeInt, gold: NonNegativeInt.optional() })).min(1),
  stages: z.array(Wp11StageSchema).min(1),
});
export type Wp11SealMonsterConfig = z.infer<typeof Wp11SealMonsterConfigSchema>;

export const Wp11LakeTempleConfigSchema = Wp11ModeBaseConfigSchema.extend({
  conditionTypes: z.array(z.object({ id: PositiveInt, desc: z.string().min(1) })).min(1),
  armySpecs: z.array(z.object({ id: PositiveInt, spec: z.string().min(1), param: NonNegativeInt })).min(1),
  stages: z.array(Wp11StageSchema).min(1),
});
export type Wp11LakeTempleConfig = z.infer<typeof Wp11LakeTempleConfigSchema>;

function validateStageSequence(
  stages: readonly Wp11StageConfig[],
  path: (string | number)[],
  ctx: z.RefinementCtx,
): void {
  stages.forEach((stage, idx) => {
    if (stage.index !== idx + 1) {
      ctx.addIssue({
        code: 'custom',
        path: [...path, idx, 'index'],
        message: `关卡序号必须从 1 连续递增（期望 ${idx + 1}，实际 ${stage.index}）`,
      });
    }
  });
}

export const Wp11PveGameConfigSchema = z
  .object({
    dummy: Wp11DummyConfigSchema,
    zhenyaota: Wp11ZhenyaotaConfigSchema,
    trials: Wp11TrialsConfigSchema,
    bagua: Wp11BaguaConfigSchema,
    earthPavilion: Wp11EarthPavilionConfigSchema,
    sealMonster: Wp11SealMonsterConfigSchema,
    lakeTemple: Wp11LakeTempleConfigSchema,
    campaignTypes: z.array(
      z.object({
        id: NonNegativeInt,
        name: z.string().min(1),
        desc: z.string(),
        chapter: z.boolean(),
        anecdote: z.boolean(),
        copy: z.boolean(),
      }),
    ),
    battleTypes: z.array(z.object({ id: NonNegativeInt, name: z.string(), desc: z.string() })),
    graves: z.array(
      z.object({
        id: NonNegativeInt,
        name: z.string().min(1),
        sourceCampaignId: NonNegativeInt,
        minLevel: NonNegativeInt,
        maxLevel: NonNegativeInt,
        soldierBase: NonNegativeInt,
      }),
    ),
    dongtians: z.array(
      z.object({
        id: NonNegativeInt,
        name: z.string().min(1),
        unlockLevel: NonNegativeInt,
        sourceCampaignId: NonNegativeInt,
        drops: z.array(NonNegativeInt),
      }),
    ),
    sealDevilCampaigns: z.array(
      z.object({
        sourceCampaignId: NonNegativeInt,
        stage: NonNegativeInt,
        step: NonNegativeInt,
        startLevel: NonNegativeInt,
        name: z.string().min(1),
      }),
    ),
    anecdotes: z.array(
      z.object({
        id: NonNegativeInt,
        days: NonNegativeInt,
        // ref: extracted/tables/device/campaign_types.json / quests 关联表：无奖励槽位用 -1 哨兵（ZigZag 已解码）
        awardTypes: z.array(z.number().int().min(-1)),
        awardParams: z.array(NonNegativeInt),
      }),
    ),
    heavens: z.array(
      z.object({
        id: NonNegativeInt,
        name: z.string().min(1),
        visibleLevel: NonNegativeInt,
        unlockLevel: NonNegativeInt,
        campaignCount: NonNegativeInt,
      }),
    ),
    baguaActivities: z.array(z.object({ id: NonNegativeInt, type: NonNegativeInt })),
    trialBattleBonuss: z.array(
      z.object({ level: NonNegativeInt, expExpr: z.string(), moneyExpr: z.string(), moneyMaxExpr: z.string() }),
    ),
    serverOpenTrialAwards: z.array(z.object({ day: NonNegativeInt, exp: NonNegativeInt })),
  })
  .superRefine((cfg, ctx) => {
    validateStageSequence(cfg.dummy.stages, ['dummy', 'stages'], ctx);
    validateStageSequence(cfg.zhenyaota.floors, ['zhenyaota', 'floors'], ctx);
    validateStageSequence(cfg.trials.stages, ['trials', 'stages'], ctx);
    validateStageSequence(cfg.bagua.stages, ['bagua', 'stages'], ctx);
    validateStageSequence(cfg.earthPavilion.stages, ['earthPavilion', 'stages'], ctx);
    validateStageSequence(cfg.sealMonster.stages, ['sealMonster', 'stages'], ctx);
    validateStageSequence(cfg.lakeTemple.stages, ['lakeTemple', 'stages'], ctx);

    // 八卦塔模板楼层必须无缝衔接
    let expectedStart = 1;
    cfg.bagua.templates.forEach((tmpl, idx) => {
      if (tmpl.startFloor !== expectedStart || tmpl.endFloor < tmpl.startFloor) {
        ctx.addIssue({
          code: 'custom',
          path: ['bagua', 'templates', idx, 'startFloor'],
          message: `八卦塔模板 ${tmpl.index} 楼层区间不连续（期望起始 ${expectedStart}）`,
        });
      }
      expectedStart = tmpl.endFloor + 1;
    });
    if (expectedStart - 1 !== cfg.bagua.stages.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['bagua', 'stages'],
        message: `八卦塔楼层数 ${cfg.bagua.stages.length} 与模板区间末层 ${expectedStart - 1} 不一致`,
      });
    }

    // 兑泽寺每关必须携带条件对象
    cfg.lakeTemple.stages.forEach((stage, idx) => {
      if (!stage.condition) {
        ctx.addIssue({
          code: 'custom',
          path: ['lakeTemple', 'stages', idx, 'condition'],
          message: '兑泽寺关卡缺少条件定义',
        });
      }
    });

    // 木人巷每关必须携带回合计时
    cfg.dummy.stages.forEach((stage, idx) => {
      if (stage.maxTurn === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['dummy', 'stages', idx, 'maxTurn'],
          message: '木人巷关卡缺少 maxTurn',
        });
      }
    });
  });
export type Wp11PveGameConfig = z.infer<typeof Wp11PveGameConfigSchema>;

export const Wp11PveMetaSchema = z.object({
  wp: z.literal('WP11'),
  generator: z.string().min(1),
  sourceTableCount: PositiveInt,
  tableCounts: z.record(z.string(), NonNegativeInt),
  totalRows: NonNegativeInt,
  missing: z.array(z.string()),
});
export type Wp11PveMeta = z.infer<typeof Wp11PveMetaSchema>;

export const Wp11PveSeedSchema = z.object({
  version: z.literal(1),
  source: z.literal('js-origin/extracted/tables/device'),
  meta: Wp11PveMetaSchema,
  tables: z.record(z.string(), z.array(z.unknown())),
  config: Wp11PveGameConfigSchema,
});
export type Wp11PveSeed = z.infer<typeof Wp11PveSeedSchema>;

/* -------------------------------------------------------------------------- */
/* 2. 状态投影视图                                                             */
/* -------------------------------------------------------------------------- */

/* -------------------------------------------------------------------------- */
/* Wave 6B：各高阶副本独占运行态视图（可选：仅对应模式返回）                      */
/* -------------------------------------------------------------------------- */

/** 镇妖塔：体力（tili）初始/上限、每日购买与指定层刷新次数。 */
export const WP11_ZHENYAOTA_TILI_MAX = 10;
export const WP11_ZHENYAOTA_TILI_PRICE = 20;
export const WP11_ZHENYAOTA_TILI_BUY_LIMIT = 5;
export const WP11_ZHENYAOTA_REFRESH_LIMIT = 3;
export const WP11_ZHENYAOTA_TILI_ITEM_ID = 'item_consumable_stamina';
export const WP11_ZHENYAOTA_TILI_ITEM_PER_UNIT = 1;

export const Wp11ZhenyaotaStateViewSchema = z.object({
  tili: NonNegativeInt,
  tiliMax: PositiveInt,
  tiliBoughtToday: NonNegativeInt,
  tiliBuyLimit: NonNegativeInt,
  tiliBuyPrice: NonNegativeInt,
  refreshesToday: NonNegativeInt,
  refreshLimit: NonNegativeInt,
});
export type Wp11ZhenyaotaStateView = z.infer<typeof Wp11ZhenyaotaStateViewSchema>;

/** 八卦塔：己方武将跨层剩余 HP（maxHp 为原始血量上限）、药水库存、一击必杀价格。 */
export const Wp11BaguaHeroHpViewSchema = z.object({
  heroId: IdSchema,
  name: z.string().min(1),
  hp: NonNegativeInt,
  maxHp: PositiveInt,
  dead: z.boolean(),
});
export type Wp11BaguaHeroHpView = z.infer<typeof Wp11BaguaHeroHpViewSchema>;

export const Wp11BaguaLotteryViewSchema = z.object({
  stageId: IdSchema,
  candidates: z.array(Wp11ChestItemSchema),
  removedIds: z.array(IdSchema),
});
export type Wp11BaguaLotteryView = z.infer<typeof Wp11BaguaLotteryViewSchema>;

export const WP11_BAGUA_HP_RECOVER_INIT = 0;
export const WP11_BAGUA_REVIVE_INIT = 1;
export const WP11_BAGUA_ONE_KILL_GOLD = 50;

export const Wp11BaguaStateViewSchema = z.object({
  heroes: z.array(Wp11BaguaHeroHpViewSchema),
  hpRecoverNum: NonNegativeInt,
  reviveNum: NonNegativeInt,
  oneKillGold: NonNegativeInt,
  lottery: Wp11BaguaLotteryViewSchema.nullable(),
});
export type Wp11BaguaStateView = z.infer<typeof Wp11BaguaStateViewSchema>;

/** 地阁：战败挂起态（isDead/retryTime/pendingStageId）与每层 5 步守军进度 step。 */
export const WP11_EARTH_STEP_MAX = 5;
export const WP11_EARTH_REVIVE_GOLD = 50;
export const WP11_EARTH_ONE_KILL_GOLD = 30;

export const Wp11EarthPavilionStateViewSchema = z.object({
  isDead: z.boolean(),
  step: NonNegativeInt,
  stepMax: PositiveInt,
  retryTime: NonNegativeInt,
  pendingStageId: IdSchema.nullable(),
  reviveGold: NonNegativeInt,
  oneKillGold: NonNegativeInt,
});
export type Wp11EarthPavilionStateView = z.infer<typeof Wp11EarthPavilionStateViewSchema>;

/** 镜湖神庙：当前层 tier、条件、奖励档位倍率、是否可跳级与刷奖/一击必杀价格。 */
export const WP11_LAKE_BONUS_MAX_RANK = 5;
export const WP11_LAKE_BONUS_STEP = 0.2;
export const WP11_LAKE_REFRESH_GOLD = 30;
export const WP11_LAKE_ONE_KILL_GOLD = 50;

export const Wp11LakeTempleStateViewSchema = z.object({
  tier: PositiveInt,
  conditionType: NonNegativeInt.optional(),
  conditionParam: NonNegativeInt.optional(),
  maxConditionLevel: PositiveInt.optional(),
  bonusRank: PositiveInt,
  bonusMult: z.number().min(0),
  isLevelup: z.boolean(),
  refreshedCount: NonNegativeInt,
  refreshGold: NonNegativeInt,
  refreshMax: NonNegativeInt,
  oneKillGold: NonNegativeInt,
});
export type Wp11LakeTempleStateView = z.infer<typeof Wp11LakeTempleStateViewSchema>;

export const Wp11ModeStateViewSchema = z.object({
  mode: z.enum(WP11_PVE_MODES),
  label: z.string().min(1),
  unlocked: z.boolean(),
  openLevel: PositiveInt,
  tower: z.boolean(),
  totalStages: PositiveInt,
  maxCleared: NonNegativeInt,
  nextIndex: PositiveInt,
  nextStageId: IdSchema.nullable(),
  dailyUsed: NonNegativeInt,
  dailyLimit: PositiveInt,
  sweepUsed: NonNegativeInt,
  sweepLimit: NonNegativeInt,
  clearedCount: NonNegativeInt,
  claimedKeys: z.array(IdSchema),
  bestScore: NonNegativeInt,
  dailyExtra: z.record(z.string(), z.number()),
  zhenyaota: Wp11ZhenyaotaStateViewSchema.optional(),
  bagua: Wp11BaguaStateViewSchema.optional(),
  earthPavilion: Wp11EarthPavilionStateViewSchema.optional(),
  lakeTemple: Wp11LakeTempleStateViewSchema.optional(),
});
export type Wp11ModeStateView = z.infer<typeof Wp11ModeStateViewSchema>;

export const Wp11StageViewSchema = z.object({
  id: IdSchema,
  index: PositiveInt,
  name: z.string().min(1),
  recommendedLevel: PositiveInt,
  recommendedPower: PositiveInt,
  staminaCost: NonNegativeInt,
  enemies: z.array(Wp11EnemyViewSchema).min(1),
  firstClearRewards: z.array(RewardSchema).min(1),
  repeatRewards: z.array(RewardSchema).min(1),
  cleared: z.boolean(),
  clears: NonNegativeInt,
  bestScore: NonNegativeInt,
  firstClearClaimed: z.boolean(),
  chestClaimed: z.boolean(),
  maxTurn: PositiveInt.optional(),
  condition: Wp11StageConditionSchema.optional(),
  chestPool: z.array(Wp11ChestItemSchema).optional(),
});
export type Wp11StageView = z.infer<typeof Wp11StageViewSchema>;

export const Wp11PveStateResponseSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  playerLevel: PositiveInt,
  modes: z.array(Wp11ModeStateViewSchema),
});
export type Wp11PveStateResponse = z.infer<typeof Wp11PveStateResponseSchema>;

export const Wp11ModeDetailResponseSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mode: Wp11ModeStateViewSchema,
  stages: z.array(Wp11StageViewSchema),
  milestones: z.array(
    z.object({
      id: IdSchema,
      minDamage: PositiveInt,
      rewards: z.array(RewardSchema).min(1),
      reached: z.boolean(),
      claimed: z.boolean(),
    }),
  ),
  conditionTypes: z.array(z.object({ id: PositiveInt, desc: z.string().min(1) })).optional(),
  templates: z.array(Wp11BaguaTemplateSchema).optional(),
  buffs: z.array(z.object({ buff: NonNegativeInt, exp: NonNegativeInt })).optional(),
  refreshGolds: z.array(z.object({ times: NonNegativeInt, gold: NonNegativeInt.optional() })).optional(),
});
export type Wp11ModeDetailResponse = z.infer<typeof Wp11ModeDetailResponseSchema>;

export const Wp11DummyLeaderboardEntrySchema = z.object({
  rank: PositiveInt,
  playerId: IdSchema,
  name: z.string().min(1),
  bestScore: NonNegativeInt,
  maxCleared: NonNegativeInt,
});
export type Wp11DummyLeaderboardEntry = z.infer<typeof Wp11DummyLeaderboardEntrySchema>;

export const Wp11DummyLeaderboardResponseSchema = z.object({
  entries: z.array(Wp11DummyLeaderboardEntrySchema),
});
export type Wp11DummyLeaderboardResponse = z.infer<typeof Wp11DummyLeaderboardResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 3. REST 接口请求/响应 Schema                                                 */
/* -------------------------------------------------------------------------- */

export const Wp11PveModeParamSchema = z.object({
  mode: z.enum(WP11_PVE_MODES),
});

export const Wp11ChallengeRequestSchema = z
  .object({
    targetId: IdSchema.optional(),
    targetIndex: PositiveInt.optional(),
  })
  .strict()
  .refine((v) => v.targetId !== undefined || v.targetIndex !== undefined, {
    message: '必须提供 targetId 或 targetIndex',
  });
export type Wp11ChallengeRequest = z.infer<typeof Wp11ChallengeRequestSchema>;

export const Wp11ChallengeResponseSchema = z.object({
  mode: z.enum(WP11_PVE_MODES),
  targetId: IdSchema,
  won: z.boolean(),
  completed: z.boolean(),
  firstClear: z.boolean(),
  conditionMet: z.boolean(),
  damageDealt: NonNegativeInt,
  turns: NonNegativeInt,
  battleReport: BattleReportSchema,
  rewards: z.array(RewardSchema),
  unlockedMilestoneIds: z.array(IdSchema),
  modeState: Wp11ModeStateViewSchema,
  stage: Wp11StageViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp11ChallengeResponse = z.infer<typeof Wp11ChallengeResponseSchema>;

export const Wp11SweepRequestSchema = z
  .object({
    toIndex: PositiveInt.optional(),
  })
  .strict();
export type Wp11SweepRequest = z.infer<typeof Wp11SweepRequestSchema>;

export const Wp11SweepResponseSchema = z.object({
  mode: z.enum(WP11_PVE_MODES),
  sweptIds: z.array(IdSchema).min(1),
  rewards: z.array(RewardSchema),
  modeState: Wp11ModeStateViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp11SweepResponse = z.infer<typeof Wp11SweepResponseSchema>;

export const Wp11ClaimRequestSchema = z
  .object({
    claimKey: IdSchema,
  })
  .strict();
export type Wp11ClaimRequest = z.infer<typeof Wp11ClaimRequestSchema>;

export const Wp11ClaimResponseSchema = z.object({
  mode: z.enum(WP11_PVE_MODES),
  claimKey: IdSchema,
  rewards: z.array(RewardSchema),
  modeState: Wp11ModeStateViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp11ClaimResponse = z.infer<typeof Wp11ClaimResponseSchema>;

export const WP11_MODE_ACTIONS = [
  'inspire',
  'buy_attempts',
  'refresh',
  'add_tili',
  'refresh_floor',
  'use_potion',
  'lottery_remove',
  'lottery_draw',
  'one_kill',
  'revive',
  'degrade',
  'giveup',
  'bonus_refresh',
] as const;
export type Wp11ModeAction = (typeof WP11_MODE_ACTIONS)[number];

export const Wp11ActionRequestSchema = z
  .object({
    action: z.enum(WP11_MODE_ACTIONS),
    num: PositiveInt.optional(),
    level: PositiveInt.optional(),
    potion: z.enum(['recover', 'revive']).optional(),
    heroId: IdSchema.optional(),
    stageId: IdSchema.optional(),
    targetIndex: PositiveInt.optional(),
    itemId: IdSchema.optional(),
    payWith: z.enum(['gold', 'item']).optional(),
    doRevive: z.boolean().optional(),
  })
  .strict();
export type Wp11ActionRequest = z.infer<typeof Wp11ActionRequestSchema>;

export const Wp11ActionResponseSchema = z.object({
  mode: z.enum(WP11_PVE_MODES),
  action: z.enum(WP11_MODE_ACTIONS),
  applied: z.boolean(),
  costGold: NonNegativeInt,
  modeState: Wp11ModeStateViewSchema,
  playerState: PlayerStateResponseSchema,
  rewards: z.array(RewardSchema).optional(),
  battleReport: BattleReportSchema.optional(),
  stage: Wp11StageViewSchema.optional(),
  drawnItemId: IdSchema.optional(),
});
export type Wp11ActionResponse = z.infer<typeof Wp11ActionResponseSchema>;
