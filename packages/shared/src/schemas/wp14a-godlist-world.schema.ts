/**
 * Phase 9 WP14A：封神榜神格 / 世界 16 城与资源点 / 押镖完整化共享契约。
 *
 * 单一数据源：
 * - 配置表：data/tables/seed/wp14a-godlist-world.json（Python 幂等提取）
 * - API 入参与响应：前后端共用同一份 Zod Schema
 *
 * 架构红线：纯 TypeScript + Zod，不依赖 fs/node/window。
 */
import { z } from 'zod';
import { BattleReportSchema } from '../battle/types.js';
import { PlayerStateResponseSchema, RewardListSchema } from './api.schema.js';

const IdSchema = z.string().min(1).max(128);
const NonNegativeInt = z.number().int().min(0);
const PositiveInt = z.number().int().positive();
const NumericId = z.union([z.string().min(1), PositiveInt]);

export const WP14A_ROUTE_SEGMENT_COUNT = 16 as const;
export const WP14A_WORLD_CITY_COUNT = 16 as const;
export const WP14A_WORLD_RESOURCE_PORTAL_COUNT = 12 as const;
export const WP14A_GOD_SLOT_COUNT = 116 as const;

export const WP14A_TABLE_ORDER = [
  'god_list_slot_templates',
  'god_list_element_templates',
  'god_list_slot_upgrades',
  'god_list_slot_upgrade_resources',
  'god_list_slot_generals',
  'god_list_frame_positions',
  'god_list_line_positions',
  'god_list_chengjius',
  'god_list_slot_upgrade_skill',
  'world_city_templates',
  'world_city_lucks',
  'world_resource_portals',
  'world_resources',
  'resource_types',
  'resource_templates',
  'convoy_params',
  'convoy_npcs',
  'convoy_npc_chances',
  'convoy_incomes',
  'convoy_rank_awards',
] as const;
export type Wp14aTableName = (typeof WP14A_TABLE_ORDER)[number];

/* -------------------------------------------------------------------------- */
/* 1. 原始配置表行 Schema                                                      */
/* -------------------------------------------------------------------------- */

const PassthroughRow = z.object({ row_index: NonNegativeInt.optional() }).passthrough();

export const Wp14aGodSlotTemplateSchema = z
  .object({
    id: PositiveInt,
    upgrade_start_id: PositiveInt,
    upgrade_max_id: PositiveInt,
    slot_type: PositiveInt,
    slot_rank: PositiveInt,
    quality: PositiveInt,
    name: NumericId,
    sort_id: NonNegativeInt,
  })
  .passthrough();
export type Wp14aGodSlotTemplate = z.infer<typeof Wp14aGodSlotTemplateSchema>;

export const Wp14aGodElementTemplateSchema = z
  .object({
    id: PositiveInt,
    element_type: PositiveInt,
    element_rank: PositiveInt,
    quality: PositiveInt,
    name: NumericId,
  })
  .passthrough();
export type Wp14aGodElementTemplate = z.infer<typeof Wp14aGodElementTemplateSchema>;

export const Wp14aGodSlotUpgradeSchema = z
  .object({
    upgrade_id: PositiveInt.optional(),
    type: z.string().min(1),
    param: z.number(),
    spec_param: z.number().optional(),
    desc: NumericId.optional(),
    rank: PositiveInt.optional(),
    row_index: NonNegativeInt.optional(),
  })
  .passthrough();
export type Wp14aGodSlotUpgrade = z.infer<typeof Wp14aGodSlotUpgradeSchema>;

export const Wp14aGodSlotUpgradeResourceSchema = z
  .object({
    id: PositiveInt,
    upgrade_id: PositiveInt,
    need_treasure: PositiveInt,
    param0: PositiveInt,
    param1: PositiveInt,
  })
  .passthrough();
export type Wp14aGodSlotUpgradeResource = z.infer<typeof Wp14aGodSlotUpgradeResourceSchema>;

export const Wp14aGodSlotGeneralSchema = z
  .object({
    id: PositiveInt,
    slot_id: PositiveInt,
    general_id: PositiveInt.optional(),
    row_index: NonNegativeInt.optional(),
  })
  .passthrough();
export type Wp14aGodSlotGeneral = z.infer<typeof Wp14aGodSlotGeneralSchema>;

export const Wp14aGodPositionSchema = z
  .object({
    id: PositiveInt,
    group: PositiveInt,
    x: z.number(),
    y: z.number(),
  })
  .passthrough();
export type Wp14aGodPosition = z.infer<typeof Wp14aGodPositionSchema>;

export const Wp14aGodChengjiuSchema = z
  .object({
    id: PositiveInt,
    index: PositiveInt,
    group: PositiveInt,
    needlevel: PositiveInt,
    type: z.string().min(1),
    param: z.number(),
  })
  .passthrough();
export type Wp14aGodChengjiu = z.infer<typeof Wp14aGodChengjiuSchema>;

export const Wp14aGodSlotUpgradeSkillSchema = z
  .object({
    id: z.union([z.string(), z.number()]).optional(),
  })
  .passthrough();
export type Wp14aGodSlotUpgradeSkill = z.infer<typeof Wp14aGodSlotUpgradeSkillSchema>;

export const Wp14aWorldCityTemplateSchema = z
  .object({
    id: PositiveInt,
    level_limit: PositiveInt,
    name: z.string().min(1),
    icon: z.number(),
    posx: z.number(),
    posy: z.number(),
    posz: z.number(),
    resource_portals: z.string(),
    start: z.boolean().optional(),
    roty: z.number().optional(),
    pvp: z.boolean().optional(),
  })
  .passthrough();
export type Wp14aWorldCityTemplate = z.infer<typeof Wp14aWorldCityTemplateSchema>;

export const Wp14aWorldCityLuckSchema = z
  .object({
    id: PositiveInt.optional(),
    name: z.string().optional(),
    desc: z.string().optional(),
    row_index: NonNegativeInt.optional(),
  })
  .passthrough();
export type Wp14aWorldCityLuck = z.infer<typeof Wp14aWorldCityLuckSchema>;

export const Wp14aWorldResourcePortalSchema = z
  .object({
    id: PositiveInt,
    idworld_resource: PositiveInt,
    posx: z.number(),
    posy: z.number(),
    posz: z.number(),
  })
  .passthrough();
export type Wp14aWorldResourcePortal = z.infer<typeof Wp14aWorldResourcePortalSchema>;

export const Wp14aWorldResourceSchema = z
  .object({
    id: PositiveInt,
    level: PositiveInt,
    name: z.string().min(1),
    icon: z.number(),
    area_count: PositiveInt.optional(),
  })
  .passthrough();
export type Wp14aWorldResource = z.infer<typeof Wp14aWorldResourceSchema>;

export const Wp14aResourceTypeSchema = z
  .object({
    id: PositiveInt,
    name: z.string().min(1),
    desc: z.string(),
    color: z.string().min(1),
  })
  .passthrough();
export type Wp14aResourceType = z.infer<typeof Wp14aResourceTypeSchema>;

export const Wp14aResourceTemplateSchema = z
  .object({
    id: PositiveInt,
    rob_count: PositiveInt.optional(),
    rob_percent: PositiveInt.optional(),
    ratio: PositiveInt,
    name: z.string().min(1),
    type: PositiveInt,
    yield: PositiveInt,
    protect_time: PositiveInt.optional(),
    finish_time: PositiveInt,
    model_name: z.string().min(1),
  })
  .passthrough();
export type Wp14aResourceTemplate = z.infer<typeof Wp14aResourceTemplateSchema>;

export const Wp14aConvoyParamsSchema = z
  .object({
    id: PositiveInt,
    convoy_times: PositiveInt,
    rob_times: PositiveInt,
    npc_buy_gold: PositiveInt,
    top_npc_buy_gold: PositiveInt,
    cargo_min: PositiveInt,
    attack_cd: PositiveInt,
    defence_cd_rate: PositiveInt,
    buy_rob_cost: PositiveInt,
    refresh_cd: PositiveInt,
    begin_time1: PositiveInt,
    end_time1: PositiveInt,
    begin_time2: PositiveInt,
    end_time2: PositiveInt,
    refresh_attack_gold: PositiveInt,
    auto_cost: PositiveInt,
    auto_cost_max: PositiveInt,
    start_protect: PositiveInt,
    auto_vip: PositiveInt,
  })
  .passthrough();
export type Wp14aConvoyParams = z.infer<typeof Wp14aConvoyParamsSchema>;

export const Wp14aConvoyNpcSchema = z
  .object({
    id: PositiveInt.optional(),
    npc_level: NonNegativeInt.optional(),
    idarmy: PositiveInt,
    model_name: z.string().min(1),
    rune_award_num: PositiveInt,
    npc_name: NumericId,
    level_min: PositiveInt.optional(),
    level_max: PositiveInt,
    row_index: NonNegativeInt.optional(),
  })
  .passthrough();
export type Wp14aConvoyNpc = z.infer<typeof Wp14aConvoyNpcSchema>;

export const Wp14aConvoyNpcChanceSchema = z
  .object({
    npcnow: NonNegativeInt.optional(),
    chance_0: NonNegativeInt.optional(),
    chance_1: NonNegativeInt.optional(),
    chance_2: NonNegativeInt.optional(),
    chance_3: NonNegativeInt.optional(),
    chance_4: NonNegativeInt.optional(),
    row_index: NonNegativeInt.optional(),
  })
  .passthrough();
export type Wp14aConvoyNpcChance = z.infer<typeof Wp14aConvoyNpcChanceSchema>;

export const Wp14aConvoyIncomeSchema = z
  .object({
    level: PositiveInt,
    npc_1: PositiveInt,
    npc_2: PositiveInt,
    npc_3: PositiveInt,
    npc_4: PositiveInt,
    npc_5: PositiveInt,
    npc_6: PositiveInt,
  })
  .passthrough();
export type Wp14aConvoyIncome = z.infer<typeof Wp14aConvoyIncomeSchema>;

export const Wp14aConvoyRankAwardSchema = z
  .object({
    rank: PositiveInt,
    award1_type: PositiveInt,
    award1_param1: PositiveInt.optional(),
    award2_type: PositiveInt,
    award2_param1: PositiveInt.optional(),
    award3_type: PositiveInt,
    award3_param1: PositiveInt.optional(),
  })
  .passthrough();
export type Wp14aConvoyRankAward = z.infer<typeof Wp14aConvoyRankAwardSchema>;

/* -------------------------------------------------------------------------- */
/* 2. 整表配置 Schema                                                          */
/* -------------------------------------------------------------------------- */

export const Wp14aMissingRecordSchema = z
  .object({
    table: z.string().min(1),
    reason: z.string().min(1),
    rowIndex: NonNegativeInt.optional(),
  })
  .passthrough();
export type Wp14aMissingRecord = z.infer<typeof Wp14aMissingRecordSchema>;

export const Wp14aGodListConfigSchema = z.object({
  slot_templates: z.array(Wp14aGodSlotTemplateSchema).min(1),
  element_templates: z.array(Wp14aGodElementTemplateSchema).min(1),
  slot_upgrades: z.array(Wp14aGodSlotUpgradeSchema).min(1),
  slot_upgrade_resources: z.array(Wp14aGodSlotUpgradeResourceSchema).min(1),
  slot_generals: z.array(Wp14aGodSlotGeneralSchema).min(1),
  frame_positions: z.array(Wp14aGodPositionSchema).min(1),
  line_positions: z.array(Wp14aGodPositionSchema).min(1),
  chengjius: z.array(Wp14aGodChengjiuSchema).min(1),
  slot_upgrade_skill: z.array(Wp14aGodSlotUpgradeSkillSchema),
});
export type Wp14aGodListConfig = z.infer<typeof Wp14aGodListConfigSchema>;

export const Wp14aWorldConfigSchema = z.object({
  city_templates: z.array(Wp14aWorldCityTemplateSchema).min(1),
  city_lucks: z.array(Wp14aWorldCityLuckSchema).min(1),
  resource_portals: z.array(Wp14aWorldResourcePortalSchema).min(1),
  world_resources: z.array(Wp14aWorldResourceSchema).min(1),
  resource_types: z.array(Wp14aResourceTypeSchema).min(1),
  resource_templates: z.array(Wp14aResourceTemplateSchema).min(1),
});
export type Wp14aWorldConfig = z.infer<typeof Wp14aWorldConfigSchema>;

export const Wp14aConvoyConfigSchema = z.object({
  params: z.array(Wp14aConvoyParamsSchema).min(1),
  npcs: z.array(Wp14aConvoyNpcSchema).min(1),
  npc_chances: z.array(Wp14aConvoyNpcChanceSchema).min(1),
  incomes: z.array(Wp14aConvoyIncomeSchema).min(1),
  rank_awards: z.array(Wp14aConvoyRankAwardSchema).min(1),
});
export type Wp14aConvoyConfig = z.infer<typeof Wp14aConvoyConfigSchema>;

export const Wp14aGodListWorldConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    source: z.string().min(1),
    meta: z.object({
      tableCounts: z.record(z.string(), NonNegativeInt),
      totalRows: NonNegativeInt,
      missing: z.array(Wp14aMissingRecordSchema),
      derived: z
        .object({
          generalIdToHeroTemplate: z.record(z.string(), IdSchema),
        })
        .optional(),
    }),
    godList: Wp14aGodListConfigSchema,
    world: Wp14aWorldConfigSchema,
    convoy: Wp14aConvoyConfigSchema,
  })
  .superRefine((config, ctx) => {
    const assertUnique = <T>(
      items: readonly T[],
      getKey: (item: T) => number,
      path: (string | number)[],
      label: string,
    ) => {
      const seen = new Set<number>();
      items.forEach((item, index) => {
        const key = getKey(item);
        if (seen.has(key)) {
          ctx.addIssue({
            code: 'custom',
            path: [...path, index, 'id'],
            message: `${label} 存在重复 ID: ${key}`,
          });
        }
        seen.add(key);
      });
    };
    assertUnique(config.godList.slot_templates, (row) => row.id, ['godList', 'slot_templates'], '神格槽模板');
    assertUnique(config.godList.element_templates, (row) => row.id, ['godList', 'element_templates'], '神性元素模板');
    assertUnique(
      config.godList.slot_upgrade_resources,
      (row) => row.id,
      ['godList', 'slot_upgrade_resources'],
      '神格升级消耗',
    );
    assertUnique(config.godList.chengjius, (row) => row.id, ['godList', 'chengjius'], '神格成就');
    assertUnique(config.world.city_templates, (row) => row.id, ['world', 'city_templates'], '世界城池');
    assertUnique(config.world.resource_portals, (row) => row.id, ['world', 'resource_portals'], '世界资源点');
    assertUnique(config.world.resource_templates, (row) => row.id, ['world', 'resource_templates'], '资源模板');
    assertUnique(config.convoy.incomes, (row) => row.level, ['convoy', 'incomes'], '押镖收益');
    assertUnique(config.convoy.rank_awards, (row) => row.rank, ['convoy', 'rank_awards'], '押镖排名奖励');
  });
export type Wp14aGodListWorldConfig = z.infer<typeof Wp14aGodListWorldConfigSchema>;

/* -------------------------------------------------------------------------- */
/* 3. 封神榜 API Schema                                                        */
/* -------------------------------------------------------------------------- */

export const Wp14aGodSlotParamsSchema = z.object({
  slotId: z.coerce.number().int().positive(),
});
export type Wp14aGodSlotParams = z.infer<typeof Wp14aGodSlotParamsSchema>;

export const Wp14aGodAchievementParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
});
export type Wp14aGodAchievementParams = z.infer<typeof Wp14aGodAchievementParamsSchema>;

export const Wp14aGodAchievementGroupParamsSchema = z.object({
  group: z.coerce.number().int().positive(),
});
export type Wp14aGodAchievementGroupParams = z.infer<typeof Wp14aGodAchievementGroupParamsSchema>;

export const Wp14aGodEquipRequestSchema = z.object({ heroId: IdSchema }).strict();
export type Wp14aGodEquipRequest = z.infer<typeof Wp14aGodEquipRequestSchema>;
export const Wp14aGodEmptyRequestSchema = z.object({}).strict();
export type Wp14aGodEmptyRequest = z.infer<typeof Wp14aGodEmptyRequestSchema>;

/**
 * 神格槽升级请求：默认 useStone=false 严格只扣原版 god_element 元素材料（对齐 R3-C Ch.27）；
 * Wave 6A T6A-4 闭环允许玩家显式传 useStone=true 用神格石（stone）补足缺口。
 */
export const Wp14aGodSlotUpgradeRequestSchema = z
  .object({
    useStone: z.boolean().optional().default(false),
  })
  .strict();
export type Wp14aGodSlotUpgradeRequest = z.infer<typeof Wp14aGodSlotUpgradeRequestSchema>;

export const Wp14aGodBonusSummarySchema = z.object({
  hp: NonNegativeInt,
  atk: NonNegativeInt,
  def: NonNegativeInt,
  dmgBonus: z.number().min(0).max(0.5),
  dmgReduction: z.number().min(0).max(0.5),
  critRateBonus: z.number().min(0).max(0.2),
  skillCodes: z.array(z.string()),
  totalSlotLevels: NonNegativeInt,
  maxTotalSlotLevels: NonNegativeInt,
  equippedCount: NonNegativeInt,
  claimedAchievementCount: NonNegativeInt,
});
export type Wp14aGodBonusSummary = z.infer<typeof Wp14aGodBonusSummarySchema>;

export const Wp14aGodCostSchema = z.object({
  rawUnits: NonNegativeInt,
  materialRows: NonNegativeInt,
});
export type Wp14aGodCost = z.infer<typeof Wp14aGodCostSchema>;

/** R3-C Ch.27：神格槽下一级升级所需的元素材料（来自 slot_upgrade_resources 的 param0/param1）。 */
export const Wp14aGodMaterialNeedSchema = z.object({
  elementId: PositiveInt,
  elementType: PositiveInt,
  elementRank: PositiveInt,
  quality: PositiveInt,
  label: z.string().min(1),
  amount: PositiveInt,
});
export type Wp14aGodMaterialNeed = z.infer<typeof Wp14aGodMaterialNeedSchema>;

/** R3-C Ch.27：玩家当前持有的神格元素材料（钱包 god_element:<elementId>）。 */
export const Wp14aGodMaterialHoldingSchema = z.object({
  elementId: PositiveInt,
  elementType: PositiveInt,
  elementRank: PositiveInt,
  quality: PositiveInt,
  label: z.string().min(1),
  amount: NonNegativeInt,
});
export type Wp14aGodMaterialHolding = z.infer<typeof Wp14aGodMaterialHoldingSchema>;

export const Wp14aGodSlotViewSchema = z.object({
  id: PositiveInt,
  name: z.string().min(1),
  slotType: PositiveInt,
  slotRank: PositiveInt,
  quality: PositiveInt,
  sortId: NonNegativeInt,
  maxLevel: PositiveInt,
  level: NonNegativeInt,
  allowedTemplateIds: z.array(IdSchema),
  equippedHero: z
    .object({
      heroId: IdSchema,
      templateId: IdSchema,
      name: z.string().min(1),
    })
    .nullable(),
  nextUpgrade: z
    .object({
      level: PositiveInt,
      upgradeId: PositiveInt,
      cost: Wp14aGodCostSchema,
      effectSummary: z.array(z.object({ type: z.string(), param: z.number() })),
      materials: z.array(Wp14aGodMaterialNeedSchema),
      stoneUnitPrice: PositiveInt.optional(),
    })
    .nullable(),
});
export type Wp14aGodSlotView = z.infer<typeof Wp14aGodSlotViewSchema>;

export const Wp14aGodAchievementViewSchema = z.object({
  id: PositiveInt,
  group: PositiveInt,
  index: PositiveInt,
  needLevel: PositiveInt,
  type: z.string().min(1),
  param: z.number(),
  claimed: z.boolean(),
  claimable: z.boolean(),
});
export type Wp14aGodAchievementView = z.infer<typeof Wp14aGodAchievementViewSchema>;

/** 原版 CSGodListChengJiuActive_0x81D(group)：按分组逐阶激活，单阶状态四态。 */
export const Wp14aGodAchievementTierStateSchema = z.enum([
  'ACTIVATED',
  'READY',
  'LOCKED_PREV',
  'LOCKED_LEVEL',
]);
export type Wp14aGodAchievementTierState = z.infer<typeof Wp14aGodAchievementTierStateSchema>;

export const Wp14aGodAchievementGroupTierViewSchema = z.object({
  index: PositiveInt,
  needLevel: PositiveInt,
  achievementIds: z.array(PositiveInt),
  state: Wp14aGodAchievementTierStateSchema,
});
export type Wp14aGodAchievementGroupTierView = z.infer<typeof Wp14aGodAchievementGroupTierViewSchema>;

export const Wp14aGodAchievementGroupViewSchema = z.object({
  group: PositiveInt,
  /** 已连续激活的阶数（原版 m_group.level） */
  level: NonNegativeInt,
  maxLevel: PositiveInt,
  /** 原版 getGodListSlotMinLvl(group)：组内各神格槽类型等级最小值 */
  minSlotLevel: NonNegativeInt,
  nextNeedLevel: PositiveInt.nullable(),
  /** 下一阶是否可一键激活（客户端红点依据） */
  canActivate: z.boolean(),
  tiers: z.array(Wp14aGodAchievementGroupTierViewSchema),
});
export type Wp14aGodAchievementGroupView = z.infer<typeof Wp14aGodAchievementGroupViewSchema>;

export const Wp14aGodAchievementTierActivationViewSchema = z.object({
  index: PositiveInt,
  needLevel: PositiveInt,
  achievementIds: z.array(PositiveInt),
  achievements: z.array(Wp14aGodAchievementViewSchema),
});
export type Wp14aGodAchievementTierActivationView = z.infer<
  typeof Wp14aGodAchievementTierActivationViewSchema
>;

export const Wp14aGodElementViewSchema = z.object({
  id: PositiveInt,
  elementType: PositiveInt,
  elementRank: PositiveInt,
  quality: PositiveInt,
  label: z.string().min(1),
});
export type Wp14aGodElementView = z.infer<typeof Wp14aGodElementViewSchema>;

export const Wp14aGodPositionViewSchema = z.object({
  id: PositiveInt,
  group: PositiveInt,
  x: z.number(),
  y: z.number(),
});
export type Wp14aGodPositionView = z.infer<typeof Wp14aGodPositionViewSchema>;

export const Wp14aGodListStateResponseSchema = z.object({
  summary: Wp14aGodBonusSummarySchema,
  slots: z.array(Wp14aGodSlotViewSchema),
  achievements: z.array(Wp14aGodAchievementViewSchema),
  achievementGroups: z.array(Wp14aGodAchievementGroupViewSchema),
  elements: z.array(Wp14aGodElementViewSchema),
  materials: z.array(Wp14aGodMaterialHoldingSchema),
  framePositions: z.array(Wp14aGodPositionViewSchema),
  linePositions: z.array(Wp14aGodPositionViewSchema),
  skillUpgradeRows: z.array(PassthroughRow),
});
export type Wp14aGodListStateResponse = z.infer<typeof Wp14aGodListStateResponseSchema>;

export const Wp14aGodSlotMutationResponseSchema = z.object({
  slot: Wp14aGodSlotViewSchema,
  summary: Wp14aGodBonusSummarySchema,
  cost: Wp14aGodCostSchema.nullable(),
  materials: z.array(Wp14aGodMaterialNeedSchema),
  stoneSpent: NonNegativeInt.optional(),
  playerState: PlayerStateResponseSchema,
});
export type Wp14aGodSlotMutationResponse = z.infer<typeof Wp14aGodSlotMutationResponseSchema>;

export const Wp14aGodAchievementClaimResponseSchema = z.object({
  achievement: Wp14aGodAchievementViewSchema,
  summary: Wp14aGodBonusSummarySchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp14aGodAchievementClaimResponse = z.infer<typeof Wp14aGodAchievementClaimResponseSchema>;

export const Wp14aGodAchievementGroupActivateResponseSchema = z.object({
  group: Wp14aGodAchievementGroupViewSchema,
  tier: Wp14aGodAchievementTierActivationViewSchema,
  summary: Wp14aGodBonusSummarySchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp14aGodAchievementGroupActivateResponse = z.infer<
  typeof Wp14aGodAchievementGroupActivateResponseSchema
>;

/* -------------------------------------------------------------------------- */
/* 4. 世界 16 城 / 资源点 API Schema                                            */
/* -------------------------------------------------------------------------- */

export const Wp14aWorldCityParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
});
export type Wp14aWorldCityParams = z.infer<typeof Wp14aWorldCityParamsSchema>;

export const Wp14aWorldResourceParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
});
export type Wp14aWorldResourceParams = z.infer<typeof Wp14aWorldResourceParamsSchema>;

export const Wp14aWorldDailySchema = z.object({
  date: z.string().min(1),
  patrolCount: NonNegativeInt,
  patrolLimit: PositiveInt,
  occupyCount: NonNegativeInt,
  occupyLimit: PositiveInt,
  plunderCount: NonNegativeInt,
  plunderLimit: PositiveInt,
  resourceOccupyCount: NonNegativeInt,
  resourceOccupyLimit: PositiveInt,
  resourceCollectCount: NonNegativeInt,
});
export type Wp14aWorldDaily = z.infer<typeof Wp14aWorldDailySchema>;

export const Wp14aWorldCityLuckViewSchema = z.object({
  id: PositiveInt,
  name: z.string().min(1),
  desc: z.string().min(1),
});
export type Wp14aWorldCityLuckView = z.infer<typeof Wp14aWorldCityLuckViewSchema>;

export const Wp14aWorldCityViewSchema = z.object({
  id: PositiveInt,
  name: z.string().min(1),
  levelLimit: PositiveInt,
  icon: z.number(),
  posX: z.number(),
  posY: z.number(),
  posZ: z.number(),
  pvp: z.boolean(),
  luckId: PositiveInt,
  luckName: z.string().min(1),
  luckDesc: z.string(),
  ownerPlayerId: IdSchema.nullable(),
  ownerName: z.string().nullable(),
  occupiedAt: NonNegativeInt.nullable(),
  prosperity: NonNegativeInt,
  portalIds: z.array(PositiveInt),
  isOwner: z.boolean(),
  levelMet: z.boolean(),
});
export type Wp14aWorldCityView = z.infer<typeof Wp14aWorldCityViewSchema>;

export const Wp14aBattleReportSummarySchema = z.object({
  id: IdSchema,
  kind: z.string().min(1),
  attackerPlayerId: IdSchema,
  defenderPlayerId: IdSchema.nullable(),
  targetId: z.string().min(1),
  attackerWon: z.boolean(),
  seed: NonNegativeInt,
  rewards: RewardListSchema,
  createdAt: NonNegativeInt,
});
export type Wp14aBattleReportSummary = z.infer<typeof Wp14aBattleReportSummarySchema>;

export const Wp14aWorldMapResponseSchema = z.object({
  date: z.string().min(1),
  playerLevel: PositiveInt,
  cities: z.array(Wp14aWorldCityViewSchema),
  lucks: z.array(Wp14aWorldCityLuckViewSchema),
  daily: Wp14aWorldDailySchema,
  recentReports: z.array(Wp14aBattleReportSummarySchema),
});
export type Wp14aWorldMapResponse = z.infer<typeof Wp14aWorldMapResponseSchema>;

export const Wp14aWorldResourceNodeViewSchema = z.object({
  id: PositiveInt,
  worldResourceId: PositiveInt,
  templateId: PositiveInt,
  name: z.string().min(1),
  level: PositiveInt,
  requiredLevel: PositiveInt,
  resourceTypeId: PositiveInt,
  resourceTypeName: z.string().min(1),
  resourceTypeDesc: z.string().min(1),
  modelName: z.string().min(1),
  yield: PositiveInt,
  finishTimeSec: PositiveInt,
  posX: z.number(),
  posY: z.number(),
  posZ: z.number(),
  assignedCityId: PositiveInt.nullable(),
  luckId: PositiveInt.nullable(),
  ownerPlayerId: IdSchema.nullable(),
  ownerName: z.string().nullable(),
  occupiedAt: NonNegativeInt.nullable(),
  lastCollectAt: NonNegativeInt.nullable(),
  pendingRawUnits: NonNegativeInt,
  isOwner: z.boolean(),
  levelMet: z.boolean(),
});
export type Wp14aWorldResourceNodeView = z.infer<typeof Wp14aWorldResourceNodeViewSchema>;

export const Wp14aWorldResourcesResponseSchema = z.object({
  date: z.string().min(1),
  playerLevel: PositiveInt,
  resources: z.array(Wp14aWorldResourceNodeViewSchema),
  daily: Wp14aWorldDailySchema,
  recentReports: z.array(Wp14aBattleReportSummarySchema),
});
export type Wp14aWorldResourcesResponse = z.infer<typeof Wp14aWorldResourcesResponseSchema>;

export const Wp14aWorldCityActionResponseSchema = z.object({
  won: z.boolean(),
  rewards: RewardListSchema,
  battleReport: BattleReportSchema.nullable(),
  reportId: IdSchema.nullable(),
  city: Wp14aWorldCityViewSchema,
  daily: Wp14aWorldDailySchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp14aWorldCityActionResponse = z.infer<typeof Wp14aWorldCityActionResponseSchema>;

export const Wp14aWorldResourceOccupyResponseSchema = z.object({
  won: z.boolean(),
  rewards: RewardListSchema,
  battleReport: BattleReportSchema.nullable(),
  reportId: IdSchema.nullable(),
  resource: Wp14aWorldResourceNodeViewSchema,
  daily: Wp14aWorldDailySchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp14aWorldResourceOccupyResponse = z.infer<typeof Wp14aWorldResourceOccupyResponseSchema>;

export const Wp14aResourceProductionReportSchema = z.object({
  elapsedMs: NonNegativeInt,
  effectiveMs: NonNegativeInt,
  rawUnitsBeforeModifier: NonNegativeInt,
  rawUnits: NonNegativeInt,
  multiplier: z.number().min(0),
  rewardType: z.enum(['COPPER', 'SPIRIT']),
  rewardAmount: NonNegativeInt,
  luckId: PositiveInt.nullable(),
});
export type Wp14aResourceProductionReport = z.infer<typeof Wp14aResourceProductionReportSchema>;

export const Wp14aWorldResourceCollectResponseSchema = z.object({
  rewards: RewardListSchema,
  productionReport: Wp14aResourceProductionReportSchema,
  resource: Wp14aWorldResourceNodeViewSchema,
  daily: Wp14aWorldDailySchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp14aWorldResourceCollectResponse = z.infer<typeof Wp14aWorldResourceCollectResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 5. 押镖完整化 API Schema                                                    */
/* -------------------------------------------------------------------------- */

export const Wp14aConvoyRefreshNpcRequestSchema = z
  .object({ buyRed: z.boolean().optional() })
  .strict();
export type Wp14aConvoyRefreshNpcRequest = z.infer<typeof Wp14aConvoyRefreshNpcRequestSchema>;

export const Wp14aConvoyStartRequestSchema = z
  .object({ auto: z.boolean().optional() })
  .strict();
export type Wp14aConvoyStartRequest = z.infer<typeof Wp14aConvoyStartRequestSchema>;

export const Wp14aConvoyRaidRequestSchema = z.object({ targetPlayerId: IdSchema }).strict();
export type Wp14aConvoyRaidRequest = z.infer<typeof Wp14aConvoyRaidRequestSchema>;

export const Wp14aConvoyEmptyRequestSchema = z.object({}).strict();
export type Wp14aConvoyEmptyRequest = z.infer<typeof Wp14aConvoyEmptyRequestSchema>;

export const Wp14aConvoyNpcViewSchema = z.object({
  quality: z.number().int().min(1).max(6),
  tierName: z.string().min(1),
  npcId: PositiveInt.nullable(),
  npcLevel: NonNegativeInt,
  name: z.string().min(1),
  nameCode: NumericId,
  modelName: z.string().min(1),
  idArmy: PositiveInt,
  runeAwardNum: PositiveInt,
  levelMin: PositiveInt,
  levelMax: PositiveInt,
  isRed: z.boolean(),
});
export type Wp14aConvoyNpcView = z.infer<typeof Wp14aConvoyNpcViewSchema>;

export const Wp14aConvoyParamsViewSchema = z.object({
  convoyTimes: PositiveInt,
  robTimes: PositiveInt,
  npcBuyGold: PositiveInt,
  topNpcBuyGold: PositiveInt,
  cargoMin: PositiveInt,
  attackCdSec: PositiveInt,
  defenceCdRate: PositiveInt,
  buyRobCost: PositiveInt,
  refreshCdSec: PositiveInt,
  refreshAttackGold: PositiveInt,
  autoCost: PositiveInt,
  autoCostMax: PositiveInt,
  startProtectSec: PositiveInt,
  autoVip: PositiveInt,
  segmentDurationMs: PositiveInt,
  totalDurationMs: PositiveInt,
});
export type Wp14aConvoyParamsView = z.infer<typeof Wp14aConvoyParamsViewSchema>;

export const Wp14aConvoyStateViewSchema = z.object({
  date: z.string().min(1),
  status: z.enum(['IDLE', 'ESCORTING', 'ARRIVED']),
  runId: IdSchema.nullable(),
  quality: z.number().int().min(1).max(6),
  npc: Wp14aConvoyNpcViewSchema,
  totalSegments: PositiveInt,
  routeSegment: NonNegativeInt,
  auto: z.boolean(),
  guarded: z.boolean(),
  startedAt: NonNegativeInt.nullable(),
  endsAt: NonNegativeInt.nullable(),
  cargoCopper: NonNegativeInt,
  baseReward: NonNegativeInt,
  dailyStarts: NonNegativeInt,
  dailyStartsLimit: PositiveInt,
  dailyRaidsDone: NonNegativeInt,
  dailyRaidsLimit: PositiveInt,
  dailyRaidsReceived: NonNegativeInt,
  dailyRaidsReceivedLimit: PositiveInt,
  lastRefreshAt: NonNegativeInt.nullable(),
  refreshCdUntil: NonNegativeInt.nullable(),
  protectUntil: NonNegativeInt.nullable(),
  attackCdUntil: NonNegativeInt.nullable(),
  defenseCdUntil: NonNegativeInt.nullable(),
  clearCdCostGold: PositiveInt,
});
export type Wp14aConvoyStateView = z.infer<typeof Wp14aConvoyStateViewSchema>;

export const Wp14aConvoyQueueEntrySchema = z.object({
  playerId: IdSchema,
  name: z.string().min(1),
  level: PositiveInt,
  combatPower: NonNegativeInt,
  quality: z.number().int().min(1).max(6),
  qualityName: z.string().min(1),
  cargoCopper: NonNegativeInt,
  routeSegment: NonNegativeInt,
  endsAt: NonNegativeInt,
  protected: z.boolean(),
});
export type Wp14aConvoyQueueEntry = z.infer<typeof Wp14aConvoyQueueEntrySchema>;

export const Wp14aConvoyViewResponseSchema = z.object({
  date: z.string().min(1),
  state: Wp14aConvoyStateViewSchema,
  params: Wp14aConvoyParamsViewSchema,
  npcBracket: z.array(Wp14aConvoyNpcViewSchema).length(6),
  queue: z.array(Wp14aConvoyQueueEntrySchema),
  recentReports: z.array(Wp14aBattleReportSummarySchema),
  playerState: PlayerStateResponseSchema,
  autoClaimed: z.boolean(),
  autoClaimRewards: RewardListSchema,
});
export type Wp14aConvoyViewResponse = z.infer<typeof Wp14aConvoyViewResponseSchema>;

export const Wp14aConvoyStartResponseSchema = z.object({
  state: Wp14aConvoyStateViewSchema,
  costGold: NonNegativeInt,
  playerState: PlayerStateResponseSchema,
});
export type Wp14aConvoyStartResponse = z.infer<typeof Wp14aConvoyStartResponseSchema>;

export const Wp14aConvoyRefreshNpcResponseSchema = z.object({
  state: Wp14aConvoyStateViewSchema,
  previousQuality: z.number().int().min(1).max(6),
  costGold: NonNegativeInt,
  playerState: PlayerStateResponseSchema,
});
export type Wp14aConvoyRefreshNpcResponse = z.infer<typeof Wp14aConvoyRefreshNpcResponseSchema>;

export const Wp14aConvoyEscortResponseSchema = z.object({
  state: Wp14aConvoyStateViewSchema,
  costGold: NonNegativeInt,
  playerState: PlayerStateResponseSchema,
});
export type Wp14aConvoyEscortResponse = z.infer<typeof Wp14aConvoyEscortResponseSchema>;

export const Wp14aConvoyRaidResponseSchema = z.object({
  won: z.boolean(),
  battleReport: BattleReportSchema,
  rewards: RewardListSchema,
  lootCopper: NonNegativeInt,
  burnedCopper: NonNegativeInt,
  targetPlayerId: IdSchema,
  reportId: IdSchema,
  state: Wp14aConvoyStateViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp14aConvoyRaidResponse = z.infer<typeof Wp14aConvoyRaidResponseSchema>;

export const Wp14aConvoyClaimResponseSchema = z.object({
  rewards: RewardListSchema,
  state: Wp14aConvoyStateViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp14aConvoyClaimResponse = z.infer<typeof Wp14aConvoyClaimResponseSchema>;

export const Wp14aConvoyClearCdResponseSchema = z.object({
  state: Wp14aConvoyStateViewSchema,
  costGold: NonNegativeInt,
  playerState: PlayerStateResponseSchema,
});
export type Wp14aConvoyClearCdResponse = z.infer<typeof Wp14aConvoyClearCdResponseSchema>;

export const Wp14aConvoyRankEntrySchema = z.object({
  rank: PositiveInt,
  playerId: IdSchema,
  name: z.string().min(1),
  level: PositiveInt,
  combatPower: NonNegativeInt,
  totalRuns: NonNegativeInt,
  totalCargoEarned: NonNegativeInt,
  score: NonNegativeInt,
  rewards: RewardListSchema,
});
export type Wp14aConvoyRankEntry = z.infer<typeof Wp14aConvoyRankEntrySchema>;

export const Wp14aConvoyRankResponseSchema = z.object({
  date: z.string().min(1),
  myRank: PositiveInt,
  entries: z.array(Wp14aConvoyRankEntrySchema),
  claimedToday: z.boolean(),
  canClaim: z.boolean(),
});
export type Wp14aConvoyRankResponse = z.infer<typeof Wp14aConvoyRankResponseSchema>;

export const Wp14aConvoyRankClaimResponseSchema = z.object({
  date: z.string().min(1),
  rank: PositiveInt,
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp14aConvoyRankClaimResponse = z.infer<typeof Wp14aConvoyRankClaimResponseSchema>;
