import { z } from 'zod';
const numericText = z.union([z.string(), z.number()]);

export const Wp8BonusViewSchema = z.object({
  stat: z.string().min(1),
  value: z.number(),
  unit: z.enum(['flat', 'pct']),
});
export type Wp8BonusView = z.infer<typeof Wp8BonusViewSchema>;

export const Wp8GeneralBookTemplateRowSchema = z
  .object({
    id: z.number().int(),
    param_type1: z.number().int(),
    param1: z.number(),
    enemyid: z.number().int(),
    level: z.number().int(),
    gennum: z.number().int(),
  })
  .passthrough();

export const Wp8GeneralBookUserArmyRowSchema = z
  .object({
    id: z.number().int(),
    idgen: z.number().int(),
    idarmy: z.number().int(),
  })
  .passthrough();

export const Wp8GeneralStarParamsRowSchema = z
  .object({
    id: z.number().int(),
    challenge_free_times: z.number().int(),
    challenge_times: z.number().int(),
    max_round: z.number().int(),
    class_count: z.number().int(),
    revive_free_times: z.number().int(),
    revive_gold_cost: z.number().int(),
  })
  .passthrough();

export const Wp8GeneralStarCategoryRowSchema = z
  .object({
    id_category_level: z.number().int(),
    category: z.string(),
  })
  .passthrough();

export const Wp8GeneralStarCategoryNameRowSchema = z
  .object({
    idcategory: z.number().int(),
    name: z.string(),
  })
  .passthrough();

export const Wp8GeneralStarClassRowSchema = z
  .object({
    id: z.number().int(),
    idclass: z.number().int(),
    idgeneral_template: z.number().int(),
  })
  .passthrough();

export const Wp8GeneralStarEnemyNumberRowSchema = z
  .object({
    idround: z.number().int(),
    number: z.number().int(),
  })
  .passthrough();

export const Wp8GeneralStarExpRatioRowSchema = z
  .object({
    idgen_num: z.number().int(),
    ratio: z.number(),
  })
  .passthrough();

export const Wp8GeneralStarLevelChanceRowSchema = z
  .object({
    idcategory_level: z.number().int().optional(),
    chance: z.number(),
  })
  .passthrough();

export const Wp8GeneralStarChallengeCostRowSchema = z
  .object({
    idchallenge_time: z.number().int(),
    treasure_type: z.number().int(),
    param1: z.number(),
  })
  .passthrough();

export const Wp8GeneralStarRefreshCostRowSchema = z
  .object({
    idgeneral_count: z.number().int(),
    treasure_type: z.number().int(),
    param1: z.number(),
  })
  .passthrough();

export const Wp8GeneralStarUserArmyRowSchema = z
  .object({
    idarmy: z.number().int(),
    idgenernal_template: z.number().int().optional(),
  })
  .passthrough();

export const Wp8GeneralShengjieTemplateRowSchema = z
  .object({
    origin_id: z.number().int().optional(),
    upgrade_start_id: z.number().int(),
    upgrade_max_id: z.number().int(),
    card_rank: z.number().int(),
    card_name: numericText,
    card_icon: numericText,
    color_id: z.number().int(),
    desc: numericText.optional(),
  })
  .passthrough();

export const Wp8GeneralShengjieAllRowSchema = z
  .object({
    id: z.number().int(),
    shengjie_level: z.number().int(),
    neednum: z.number().int(),
    type: z.string(),
    param: z.number(),
  })
  .passthrough();

export const Wp8GeneralShengjieRowSchema = z
  .object({
    upgrade_id: z.number().int(),
    type: z.string(),
    param: z.number(),
    treasure_type: z.number().int(),
    param0: z.number().optional(),
    param1: z.number(),
  })
  .passthrough();

export const Wp8GeneralShengjieBagRowSchema = z
  .object({
    id: z.number().int(),
    bag_id: z.number().int(),
    origin_id: z.number().int(),
    card_rank: z.number().int(),
    chance: z.number(),
    desc: numericText,
    spec_desc: numericText,
  })
  .passthrough();

export const Wp8GeneralShengjieSetRowSchema = z
  .object({
    rank: z.number().int(),
    disassemble_num: z.number().int(),
    buy_num: z.number().int(),
    chances: z.number(),
  })
  .passthrough();

export const Wp8GeneralShengjieLotteryRowSchema = z
  .object({
    id: z.number().int(),
    free_times: z.number().int(),
    money_times: z.number().int(),
    gold_times: z.number().int(),
  })
  .passthrough();

export const Wp8GeneralShengjieLotteryCostRowSchema = z
  .object({
    times: z.number().int(),
    money_cost: z.number(),
    gold_cost: z.number(),
  })
  .passthrough();

export const Wp8DivineStarStartRowSchema = z
  .object({
    id: z.number().int(),
    origin: z.number().int(),
    treeid: z.number().int(),
    start_id: z.number().int(),
    max_id: z.number().int(),
    icon: z.string(),
    zi: z.string(),
    desc: numericText,
    name: numericText,
  })
  .passthrough();

export const Wp8DivineStarRowSchema = z
  .object({
    id: z.number().int(),
    spec: z.string(),
    param: z.number().optional(),
    skill_point: z.number().int(),
    desc: numericText,
    value: z.number(),
  })
  .passthrough();

export const Wp8TechBookCopySettingsRowSchema = z
  .object({
    id: z.number().int(),
    free_copy_times: z.number().int(),
    free_copy_time: z.number().int(),
    free_copy_number: z.number().int(),
    free_copy_crit_chance: z.number(),
    free_copy_crit_ratio: z.number(),
    gold_copy_cost: z.number(),
    gold_copy_number: z.number().int(),
    gold_copy_crit_chance: z.number(),
    gold_copy_crit_ratio: z.number(),
  })
  .passthrough();

export const Wp8GeneralUpgradeRowSchema = z
  .object({
    id: z.number().int(),
    gen_id: z.number().int(),
    gen_lv: z.number().int(),
    exp: z.number().int(),
    single_type: z.number().int(),
    single_param: z.number(),
    total_type: z.number().int(),
    total_param: z.number(),
    treasure_type: z.number().int(),
    param1: z.number(),
  })
  .passthrough();

export const Wp8GeneralUpgradeExpConsumeRowSchema = z
  .object({
    id: z.number().int(),
    exp: z.number().int(),
    treasure_type: z.number().int(),
    param1: z.number(),
  })
  .passthrough();

/**
 * Ch.20 神将录守卫：收录图鉴前必须打赢的配置化守卫战。
 * enemy_template_ids 必须全部命中武将表；book_id 对应 general_book_templates.id。
 */
export const Wp8GeneralBookGuardRowSchema = z
  .object({
    id: z.number().int(),
    book_id: z.number().int(),
    enemy_template_ids: z.array(z.string().min(1)).min(1),
    enemy_level: z.number().int().min(1),
    enemy_star: z.number().int().min(1),
    max_rounds: z.number().int().min(1),
  })
  .strict();
export type Wp8GeneralBookGuardRow = z.infer<typeof Wp8GeneralBookGuardRowSchema>;

/**
 * Ch.21 神将试炼：每个神将星树（divine_general_star_starts.id）的每日试炼关卡配置。
 */
export const Wp8DivineTrialStageRowSchema = z
  .object({
    id: z.number().int(),
    tree_id: z.number().int(),
    min_player_level: z.number().int().min(1),
    enemy_template_ids: z.array(z.string().min(1)).min(1),
    enemy_level: z.number().int().min(1),
    enemy_star: z.number().int().min(1),
    max_rounds: z.number().int().min(1),
    daily_limit: z.number().int().min(1),
    soul_reward: z.number().int().min(0),
    skill_point_reward: z.number().int().min(0),
  })
  .strict();
export type Wp8DivineTrialStageRow = z.infer<typeof Wp8DivineTrialStageRowSchema>;

/**
 * Ch.22 将星培养/兑换参数：去硬编码 77 号将升级表与铜钱兑换常量。
 */
export const Wp8DivineGeneralSettingsRowSchema = z
  .object({
    id: z.number().int(),
    train_max_level: z.number().int().min(1),
    train_exp_per_item: z.number().int().min(1),
    train_copper_cost: z.number().int().min(0),
    soul_copper_cost: z.number().int().min(0),
    soul_daily_limit: z.number().int().min(0),
    skill_points_per_soul: z.number().int().min(1),
  })
  .strict();
export type Wp8DivineGeneralSettingsRow = z.infer<typeof Wp8DivineGeneralSettingsRowSchema>;

/**
 * Ch.22 神将培养等级经验表（level 为该级所需经验；从 level 1 起逐级判定）。
 */
export const Wp8DivineGeneralTrainingRowSchema = z
  .object({
    id: z.number().int(),
    level: z.number().int().min(2),
    exp: z.number().int().min(0),
  })
  .strict();
export type Wp8DivineGeneralTrainingRow = z.infer<typeof Wp8DivineGeneralTrainingRowSchema>;

export const Wp8OrangeSoulExchangeRowSchema = z
  .object({
    id: z.number().int(),
    orange_cost: z.number().int().min(0),
    skill_point: z.number().int().min(0),
    chance: z.number().min(0).max(100),
  })
  .passthrough();
export type Wp8OrangeSoulExchangeRow = z.infer<typeof Wp8OrangeSoulExchangeRowSchema>;

const Wp8UnknownTableSchema = z.array(z.record(z.string(), z.unknown())).optional();

export const Wp8ProgressionTablesSchema = z
  .object({
    general_book_templates: z.array(Wp8GeneralBookTemplateRowSchema),
    general_book_user_armys: z.array(Wp8GeneralBookUserArmyRowSchema),
    general_star_params: z.array(Wp8GeneralStarParamsRowSchema).min(1),
    general_star_categorys: z.array(Wp8GeneralStarCategoryRowSchema),
    general_star_category_names: z.array(Wp8GeneralStarCategoryNameRowSchema),
    general_star_classs: z.array(Wp8GeneralStarClassRowSchema),
    general_star_enemy_numbers: z.array(Wp8GeneralStarEnemyNumberRowSchema),
    general_star_exp_ratios: z.array(Wp8GeneralStarExpRatioRowSchema),
    general_star_level_chances: z.array(Wp8GeneralStarLevelChanceRowSchema),
    general_star_challenge_costs: z.array(Wp8GeneralStarChallengeCostRowSchema),
    general_star_refresh_costs: z.array(Wp8GeneralStarRefreshCostRowSchema),
    general_star_user_armys: z.array(Wp8GeneralStarUserArmyRowSchema),
    general_shengjie_templates: z.array(Wp8GeneralShengjieTemplateRowSchema),
    general_shengjie_alls: z.array(Wp8GeneralShengjieAllRowSchema),
    general_shengjies: z.array(Wp8GeneralShengjieRowSchema),
    general_shengjie_bags: z.array(Wp8GeneralShengjieBagRowSchema),
    general_shengjie_sets: z.array(Wp8GeneralShengjieSetRowSchema),
    general_shengjie_lotterys: z.array(Wp8GeneralShengjieLotteryRowSchema),
    general_shengjie_lottery_costs: z.array(Wp8GeneralShengjieLotteryCostRowSchema),
    divine_general_star_starts: z.array(Wp8DivineStarStartRowSchema),
    divine_general_stars: z.array(Wp8DivineStarRowSchema),
    tech_book_copy_settings: z.array(Wp8TechBookCopySettingsRowSchema).min(1),
    general_upgrades: z.array(Wp8GeneralUpgradeRowSchema),
    general_upgrade_exp_consumes: z.array(Wp8GeneralUpgradeExpConsumeRowSchema),
    general_shengjie_skill: Wp8UnknownTableSchema,
    card_rank_up: Wp8UnknownTableSchema,
    general_recruit: Wp8UnknownTableSchema,
    general_book_guards: z.array(Wp8GeneralBookGuardRowSchema).optional(),
    divine_trial_stages: z.array(Wp8DivineTrialStageRowSchema).optional(),
    divine_general_settings: z.array(Wp8DivineGeneralSettingsRowSchema).optional(),
    divine_general_training: z.array(Wp8DivineGeneralTrainingRowSchema).optional(),
    orange_soul_exchanges: z.array(Wp8OrangeSoulExchangeRowSchema).optional(),
  })
  .passthrough();

export const Wp8MissingTableSchema = z
  .object({
    table: z.string().min(1),
    reason: z.string().min(1),
  })
  .strict();

export const Wp8ProgressionPackSchema = z
  .object({
    schemaVersion: z.literal(1),
    meta: z
      .object({
        source: z.string().min(1),
        tableCount: z.number().int().nonnegative(),
        totalRows: z.number().int().nonnegative(),
        tableCounts: z.record(z.string(), z.number().int().nonnegative()),
        missing: z.array(Wp8MissingTableSchema),
        missingFields: z.record(z.string(), z.array(z.string())),
        // 旧 seed 沿用的 4 张 device 缺失表（真源待确认）
        // ref: audit/bugs/2026-12-30-special-feat-backlog-v2-parity-closure-independent-audit.md P2-20
        carried_from_previous_seed: z.array(z.string().min(1)),
      })
      .strict(),
    tables: Wp8ProgressionTablesSchema,
  })
  .strict();
export type Wp8ProgressionPack = z.infer<typeof Wp8ProgressionPackSchema>;
export type Wp8ProgressionTables = z.infer<typeof Wp8ProgressionTablesSchema>;
export type Wp8GeneralBookTemplateRow = z.infer<typeof Wp8GeneralBookTemplateRowSchema>;
export type Wp8GeneralStarParamsRow = z.infer<typeof Wp8GeneralStarParamsRowSchema>;
export type Wp8GeneralShengjieTemplateRow = z.infer<typeof Wp8GeneralShengjieTemplateRowSchema>;
export type Wp8GeneralShengjieRow = z.infer<typeof Wp8GeneralShengjieRowSchema>;
export type Wp8GeneralShengjieBagRow = z.infer<typeof Wp8GeneralShengjieBagRowSchema>;
export type Wp8GeneralUpgradeRow = z.infer<typeof Wp8GeneralUpgradeRowSchema>;
export type Wp8DivineStarStartRow = z.infer<typeof Wp8DivineStarStartRowSchema>;
export type Wp8DivineStarRow = z.infer<typeof Wp8DivineStarRowSchema>;
export type Wp8TechBookCopySettingsRow = z.infer<typeof Wp8TechBookCopySettingsRowSchema>;

const trimmedId = z.string().trim().min(1).max(80);
const idOrNumber = z.union([trimmedId, z.number().int()]).transform((value) => String(value));
const emptyBody = z.object({}).strict();

export const Wp8EmptyRequestSchema = emptyBody;
export const Wp8ShengjieDrawRequestSchema = z
  .object({
    mode: z.enum(['free', 'money', 'gold']).optional(),
    bagId: z.number().int().positive().optional(),
  })
  .strict();
export const Wp8ShengjieUpgradeRequestSchema = z
  .object({
    cardId: trimmedId.optional(),
    templateId: trimmedId.optional(),
  })
  .strict()
  .refine((value) => value.cardId !== undefined || value.templateId !== undefined, {
    message: '请指定卡牌实例 cardId 或模板 templateId',
  });
export const Wp8ShengjieResolveRequestSchema = z
  .object({
    cardId: trimmedId,
    steps: z.number().int().min(1).max(50).optional(),
  })
  .strict();
export const Wp8ShengjieExchangeRequestSchema = z.object({ cardId: trimmedId }).strict();
export const Wp8ShengjieDisassembleRequestSchema = z
  .object({
    cardId: trimmedId.optional(),
    templateId: trimmedId.optional(),
    originId: z.number().int().positive().optional(),
    count: z.number().int().min(1).max(999).optional(),
  })
  .strict()
  .refine(
    (value) => value.cardId !== undefined || value.templateId !== undefined || value.originId !== undefined,
    { message: '请指定 cardId、templateId 或 originId' },
  );
export type Wp8ShengjieDisassembleRequest = z.infer<typeof Wp8ShengjieDisassembleRequestSchema>;
export const Wp8ShengjieBuyRequestSchema = z
  .object({
    templateId: trimmedId.optional(),
    originId: z.number().int().positive().optional(),
  })
  .strict()
  .refine((value) => value.templateId !== undefined || value.originId !== undefined, {
    message: '请指定 templateId 或 originId',
  });
export type Wp8ShengjieBuyRequest = z.infer<typeof Wp8ShengjieBuyRequestSchema>;
export const Wp8GeneralStarSelectRequestSchema = z
  .object({
    poolId: trimmedId.optional(),
    poolIds: z.array(trimmedId).min(1).max(5).optional(),
  })
  .strict()
  .refine((value) => value.poolId !== undefined || (value.poolIds !== undefined && value.poolIds.length > 0), {
    message: '请指定 poolId 或 poolIds',
  });
export type Wp8GeneralStarSelectRequest = z.infer<typeof Wp8GeneralStarSelectRequestSchema>;
export const Wp8GeneralStarChallengeRequestSchema = z
  .object({ poolId: trimmedId.optional() })
  .strict();
export const Wp8GeneralStarReviveRequestSchema = z
  .object({
    challengeId: trimmedId.optional(),
    heroId: trimmedId.optional(),
    poolId: trimmedId.optional(),
  })
  .strict();
export type Wp8GeneralStarReviveRequest = z.infer<typeof Wp8GeneralStarReviveRequestSchema>;
export const Wp8DivineTrainRequestSchema = z
  .object({ count: z.number().int().min(1).max(10).optional() })
  .strict();
export const Wp8DivineStarRequestSchema = z.object({ nodeId: idOrNumber }).strict();
export const Wp8DivineExchangeRequestSchema = z
  .object({
    kind: z.enum(['soul', 'skill']),
    amount: z.number().int().min(1).max(100).optional(),
    tierId: z.number().int().positive().optional(),
  })
  .strict()
  .refine((value) => value.kind === 'skill' || value.tierId === undefined, {
    message: '仅 kind=skill 时支持指定 tierId 橙魂档位',
    path: ['tierId'],
  });
export type Wp8DivineExchangeRequest = z.infer<typeof Wp8DivineExchangeRequestSchema>;
export const Wp8DivineFinishQuestRequestSchema = z.object({ questId: trimmedId }).strict();
export const Wp8BookCopyClaimRequestSchema = z.object({ jobId: trimmedId.optional() }).strict();
export const Wp8GeneralUpgradeRequestSchema = z.object({ generalId: idOrNumber }).strict();
export const Wp8GeneralInjectRequestSchema = z
  .object({
    generalId: idOrNumber,
    exp: z.number().int().min(1).max(100_000).optional(),
  })
  .strict();
export const Wp8GeneralBookDeployRequestSchema = z
  .object({
    bookId: idOrNumber,
    slot: z.number().int().min(0).max(8).nullable(),
  })
  .strict();
export const Wp8GeneralBookAcquireRequestSchema = z.object({ bookId: idOrNumber }).strict();

export const Wp8BookCopyJobSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['free', 'gold']),
  createdAt: z.number().int(),
  readyAt: z.number().int(),
  quantity: z.number().int().positive(),
  critChance: z.number(),
  critRatio: z.number(),
});
export type Wp8BookCopyJob = z.infer<typeof Wp8BookCopyJobSchema>;

export const Wp8ShengjieCardViewSchema = z.object({
  id: z.string(),
  templateId: z.string(),
  originId: z.number().int().nullable(),
  cardRank: z.number().int(),
  upgradeId: z.number().int(),
  maxUpgradeId: z.number().int(),
  source: z.enum(['free', 'money', 'gold', 'seed', 'buy']),
  acquiredDateKey: z.string(),
  bonuses: z.array(Wp8BonusViewSchema),
});
export type Wp8ShengjieCardView = z.infer<typeof Wp8ShengjieCardViewSchema>;

export const Wp8GeneralStarPoolEntrySchema = z.object({
  id: z.string(),
  classId: z.number().int(),
  sourceTemplateId: z.number().int(),
  templateId: z.string(),
  name: z.string(),
  heroClass: z.string(),
});
export type Wp8GeneralStarPoolEntry = z.infer<typeof Wp8GeneralStarPoolEntrySchema>;

export const Wp8ActiveChallengeSchema = z.object({
  id: z.string(),
  enemyTemplateIds: z.array(z.string()),
  seed: z.number().int(),
  round: z.number().int(),
  usedRevives: z.number().int(),
  won: z.boolean(),
  rounds: z.number().int(),
  createdAt: z.number().int(),
  deadPoolIds: z.array(z.string()).optional(),
  lineupPoolIds: z.array(z.string()).optional(),
});
export type Wp8ActiveChallenge = z.infer<typeof Wp8ActiveChallengeSchema>;

export const Wp8StatusBonusSchema = z.object({
  stat: z.string(),
  value: z.number(),
  scope: z.enum(['single', 'total']),
});
export type Wp8StatusBonus = z.infer<typeof Wp8StatusBonusSchema>;

export const Wp8GeneralUpgradeRecordSchema = z.object({
  generalId: z.string(),
  level: z.number().int(),
  exp: z.number().int(),
  maxLevel: z.number().int(),
  nextLevel: z.number().int().nullable(),
  nextExp: z.number().int().nullable(),
  nextCost: z.number().int().nullable(),
  bonuses: z.array(Wp8StatusBonusSchema),
});
export type Wp8GeneralUpgradeRecord = z.infer<typeof Wp8GeneralUpgradeRecordSchema>;

export const Wp8ProgressionStateSchema = z.object({
  schemaVersion: z.literal(1),
  dateKey: z.string(),
  player: z.object({
    level: z.number().int(),
    copper: z.number(),
    gold: z.number(),
    spirit: z.number(),
    stamina: z.number(),
    combatPower: z.number(),
  }),
  generalBook: z.object({
    ownedCount: z.number().int(),
    deployedCount: z.number().int(),
    deployedSlots: z.array(
      z.object({
        slot: z.number().int(),
        bookId: z.string(),
        origId: z.number().int(),
      }),
    ),
  }),
  generalStar: z.object({
    level: z.number().int(),
    exp: z.number().int(),
    dailyUsed: z.number().int(),
    dailyLimit: z.number().int(),
    freeChallengeLimit: z.number().int(),
    maxRound: z.number().int(),
    selectedPoolId: z.string().nullable(),
    pool: z.array(Wp8GeneralStarPoolEntrySchema),
    activeChallenge: Wp8ActiveChallengeSchema.nullable(),
    reviveFreeUsed: z.number().int(),
    reviveFreeLimit: z.number().int(),
    reviveGoldCost: z.number().int(),
    breakthroughChancePct: z.number(),
    lineupPoolIds: z.array(z.string()).optional(),
    deadPoolIds: z.array(z.string()).optional(),
    currentRound: z.number().int().optional(),
  }),
  shengjie: z.object({
    cards: z.array(Wp8ShengjieCardViewSchema),
    totalCards: z.number().int(),
    freeDrawsRemaining: z.number().int(),
    moneyDrawsRemaining: z.number().int(),
    goldDrawsRemaining: z.number().int(),
    moneyCost: z.number(),
    goldCost: z.number(),
    resonances: z.array(
      z.object({
        id: z.string(),
        shengjieLevel: z.number().int(),
        needCount: z.number().int(),
        statType: z.string(),
        bonusValue: z.number(),
        active: z.boolean(),
      }),
    ),
    bagId: z.number().int().optional(),
    bags: z.array(z.number().int()).optional(),
    baodiTimes: z.number().int().optional(),
    baodiThreshold: z.number().int().optional(),
    generalSeal: z.number().int().optional(),
  }),
  divineGeneral: z.object({
    level: z.number().int(),
    exp: z.number().int(),
    skillPoints: z.number().int(),
    soul: z.number().int(),
    ownedNodeIds: z.array(z.string()),
    completedQuestIds: z.array(z.string()),
    trees: z.array(
      z.object({
        id: z.string(),
        origin: z.number().int(),
        treeId: z.number().int(),
        startId: z.number().int(),
        maxId: z.number().int(),
        name: z.string(),
      }),
    ),
    nodes: z.array(
      z.object({
        id: z.string(),
        spec: z.string(),
        param: z.number(),
        skillPointCost: z.number().int(),
        powerValue: z.number(),
      }),
    ),
    exchangeRate: z.object({
      soulCost: z.number().int(),
      skillPointsPerSoul: z.number().int(),
      copperCostPerSoul: z.number().int().optional(),
      dailySoulLimit: z.number().int().optional(),
      soulBoughtToday: z.number().int().optional(),
    }),
    trainCost: z.object({
      expPerTrain: z.number().int(),
      copperCost: z.number().int(),
      maxLevel: z.number().int().optional(),
    }),
    trials: z
      .array(
        z.object({
          questId: z.string(),
          treeId: z.number().int(),
          name: z.string(),
          minPlayerLevel: z.number().int(),
          enemyTemplateIds: z.array(z.string()),
          enemyLevel: z.number().int(),
          enemyStar: z.number().int(),
          maxRounds: z.number().int(),
          dailyLimit: z.number().int(),
          attemptsUsed: z.number().int(),
          completed: z.boolean(),
          soulReward: z.number().int(),
          skillPointReward: z.number().int(),
        }),
      )
      .optional(),
    orangeSoulTiers: z
      .array(
        z.object({
          tierId: z.number().int(),
          orangeCost: z.number().int(),
          skillPoint: z.number().int(),
          chance: z.number(),
        }),
      )
      .optional(),
  }),
  generalUpgrades: z.object({
    records: z.array(Wp8GeneralUpgradeRecordSchema),
    configRows: z.number().int(),
    expConsume: z.object({
      expPerItem: z.number().int(),
      copperCost: z.number().int(),
    }),
  }),
  bookCopy: z.object({
    scrolls: z.number().int(),
    freeUsed: z.number().int(),
    freeLimit: z.number().int(),
    freeCooldownMs: z.number().int(),
    nextFreeAt: z.number().int().nullable(),
    goldCost: z.number().int(),
    queue: z.array(Wp8BookCopyJobSchema),
  }),
});
export type Wp8ProgressionState = z.infer<typeof Wp8ProgressionStateSchema>;

export const Wp8ActionResponseSchema = z.object({
  ok: z.literal(true),
  action: z.string().min(1),
  result: z.record(z.string(), z.unknown()),
  state: Wp8ProgressionStateSchema,
});
export type Wp8ActionResponse = z.infer<typeof Wp8ActionResponseSchema>;

export const Wp8GeneralBookItemSchema = z.object({
  id: z.string(),
  origId: z.number().int(),
  paramType: z.number().int(),
  bonusValue: z.number(),
  enemyId: z.number().int(),
  unlockLevel: z.number().int(),
  generalLimit: z.number().int(),
  bonusLabel: z.string(),
  owned: z.boolean(),
  deployedSlot: z.number().int().nullable(),
  guard: z
    .object({
      enemyTemplateIds: z.array(z.string()),
      enemyLevel: z.number().int(),
      enemyStar: z.number().int(),
      maxRounds: z.number().int(),
    })
    .optional(),
});
export type Wp8GeneralBookItem = z.infer<typeof Wp8GeneralBookItemSchema>;

export const Wp8GeneralBookResponseSchema = z.object({
  summary: z.object({
    total: z.number().int(),
    owned: z.number().int(),
    deployed: z.number().int(),
  }),
  items: z.array(Wp8GeneralBookItemSchema),
});
export type Wp8GeneralBookResponse = z.infer<typeof Wp8GeneralBookResponseSchema>;

export const Wp8GeneralUpgradePageResponseSchema = z.object({
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  generalId: z.string().nullable(),
  rows: z.array(
    z.object({
      id: z.number().int(),
      generalId: z.string(),
      level: z.number().int(),
      exp: z.number().int(),
      singleType: z.number().int(),
      singleParam: z.number(),
      totalType: z.number().int(),
      totalParam: z.number(),
      treasureType: z.number().int(),
      cost: z.number(),
    }),
  ),
});
export type Wp8GeneralUpgradePageResponse = z.infer<typeof Wp8GeneralUpgradePageResponseSchema>;
