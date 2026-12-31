/**
 * PostgreSQL 方言的 Drizzle Schema 镜像（与 schema.sqlite.ts 的 20 张表逐列对齐）。
 *
 * 类型映射约定（保证与 SQLite 的 64 位整数 / 浮点 / 布尔语义一致）：
 * - SQLite `integer` 时间戳、计数器、种子：映射为 `bigint(mode:'number')`（Unix 毫秒超过 int4 上限，seed 为 uint32）。
 * - SQLite 自增主键 `integer primary key autoincrement`：映射为 `serial`（int4，由数据库生成）。
 * - SQLite `integer(mode:'boolean')`：映射为原生 `boolean`。
 * - SQLite `real`：映射为 `double precision`。
 * - 所有表名、列名、索引名、唯一约束名、外键级联策略与 SQLite 版保持一致（便于错误映射与迁移对照）。
 *
 * 运行期由 `schema.ts`（活动方言 facade）按 DB_DIALECT 切换到本文件导出的 pgTable 对象。
 */
import { bigint, boolean, doublePrecision, index, integer, pgTable, primaryKey, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';

/** 64 位整数列（drizzle 以 number 读写，超过 2^53 会丢精度；本项目的毫秒时间戳/资源数均远低于该上限）。 */
const int64 = (name: string) => bigint(name, { mode: 'number' });

/* -------------------------------------------------------------------------- */
/* 1. users                                                                     */
/* -------------------------------------------------------------------------- */
export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull(),
    passwordHash: text('password_hash'),
    isGuest: boolean('is_guest').notNull().default(true),
    isBanned: boolean('is_banned').notNull().default(false),
    bannedUntil: int64('banned_until'),
    banReason: text('ban_reason'),
    createdAt: int64('created_at').notNull(),
    lastLoginAt: int64('last_login_at').notNull(),
  },
  (t) => [uniqueIndex('idx_users_username').on(t.username)],
);

/* -------------------------------------------------------------------------- */
/* 2. players                                                                   */
/* -------------------------------------------------------------------------- */
export const players = pgTable(
  'players',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    level: int64('level').notNull().default(1),
    exp: int64('exp').notNull().default(0),
    vipLevel: int64('vip_level').notNull().default(0),
    vipGrowth: int64('vip_growth').notNull().default(0),
    mainHeroFormId: text('main_hero_form_id').notNull().default('1001'),
    mainHeroActiveSkillId: text('main_hero_active_skill_id').notNull().default('2189'),
    copper: int64('copper').notNull().default(0),
    gold: int64('gold').notNull().default(0),
    spirit: int64('spirit').notNull().default(0),
    stamina: int64('stamina').notNull().default(0),
    maxStamina: int64('max_stamina').notNull().default(120),
    friendship: int64('friendship').notNull().default(0),
    combatPower: int64('combat_power').notNull().default(0),
    lastStaminaAt: int64('last_stamina_at').notNull(),
    checkinStreak: int64('checkin_streak').notNull().default(0),
    lastCheckinDate: text('last_checkin_date'),
    mainStageId: text('main_stage_id'),
    /** Phase 5：已契约出战的灵兽 ID（null 表示未出战） */
    fairyId: text('fairy_id'),
    /** Phase 5：聚贤馆各卡池保底状态 JSON（poolId -> { pulls, pity }） */
    recruitStateJson: text('recruit_state_json').notNull().default('{}'),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [index('idx_players_user').on(t.userId)],
);

/* -------------------------------------------------------------------------- */
/* 3. player_buildings                                                          */
/* -------------------------------------------------------------------------- */
export const playerBuildings = pgTable(
  'player_buildings',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    buildingType: text('building_type').notNull(),
    level: int64('level').notNull().default(1),
    lastCollectedAt: int64('last_collected_at').notNull(),
    upgradeFinishAt: int64('upgrade_finish_at'),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_buildings_player_type').on(t.playerId, t.buildingType),
    index('idx_buildings_player_upgrade').on(t.playerId, t.upgradeFinishAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* 4. player_heroes                                                             */
/* -------------------------------------------------------------------------- */
export const playerHeroes = pgTable(
  'player_heroes',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    templateId: text('template_id').notNull(),
    level: int64('level').notNull().default(1),
    star: int64('star').notNull().default(1),
    exp: int64('exp').notNull().default(0),
    isMainHero: boolean('is_main_hero').notNull().default(false),
    equipmentJson: text('equipment_json').notNull().default('{}'),
    amuletId: text('amulet_id'),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_heroes_player_template').on(t.playerId, t.templateId),
    index('idx_heroes_player_main').on(t.playerId, t.isMainHero),
  ],
);

/* -------------------------------------------------------------------------- */
/* 5. player_formations                                                         */
/* -------------------------------------------------------------------------- */
export const playerFormations = pgTable('player_formations', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  slot0: text('slot0').references(() => playerHeroes.id, { onDelete: 'set null' }),
  slot1: text('slot1').references(() => playerHeroes.id, { onDelete: 'set null' }),
  slot2: text('slot2').references(() => playerHeroes.id, { onDelete: 'set null' }),
  slot3: text('slot3').references(() => playerHeroes.id, { onDelete: 'set null' }),
  slot4: text('slot4').references(() => playerHeroes.id, { onDelete: 'set null' }),
  slot5: text('slot5').references(() => playerHeroes.id, { onDelete: 'set null' }),
  slot6: text('slot6').references(() => playerHeroes.id, { onDelete: 'set null' }),
  slot7: text('slot7').references(() => playerHeroes.id, { onDelete: 'set null' }),
  slot8: text('slot8').references(() => playerHeroes.id, { onDelete: 'set null' }),
  formationTemplateId: text('formation_template_id').notNull().default('1'),
  luoshuLevel: int64('luoshu_level').notNull().default(0),
  updatedAt: int64('updated_at').notNull(),
});

/* -------------------------------------------------------------------------- */
/* 5.1 formation_sets / formation_set_heroes（Phase 9.5 WP4 多套阵容）           */
/* -------------------------------------------------------------------------- */
export const formationSets = pgTable(
  'formation_sets',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    idset: int64('idset').notNull(),
    name: text('name').notNull(),
    formationTemplateId: text('formation_template_id').notNull().default('1'),
    maincharArmyId: text('mainchar_army_id'),
    maincharSkillId: text('mainchar_skill_id'),
    isActive: boolean('is_active').notNull().default(false),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_formation_sets_player_idset').on(t.playerId, t.idset),
    index('idx_formation_sets_player_active').on(t.playerId, t.isActive),
  ],
);

export const formationSetHeroes = pgTable(
  'formation_set_heroes',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    setId: text('set_id')
      .notNull()
      .references(() => formationSets.id, { onDelete: 'cascade' }),
    heroId: text('hero_id')
      .notNull()
      .references(() => playerHeroes.id, { onDelete: 'cascade' }),
    slot: int64('slot').notNull(),
    weaponEquipmentId: text('weapon_equipment_id'),
    armorEquipmentId: text('armor_equipment_id'),
    amuletInstanceId: text('amulet_instance_id'),
    artifactId: text('artifact_id'),
    godListSlotId: text('god_list_slot_id'),
    wp10EquipmentIdsJson: text('wp10_equipment_ids_json'),
    wp10AmuletId: text('wp10_amulet_id'),
    wp10ArtifactId: text('wp10_artifact_id'),
    wp10RuneIdsJson: text('wp10_rune_ids_json'),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_formation_set_heroes_set_slot').on(t.setId, t.slot),
    uniqueIndex('idx_formation_set_heroes_set_hero').on(t.setId, t.heroId),
    index('idx_formation_set_heroes_player').on(t.playerId),
  ],
);

/* -------------------------------------------------------------------------- */
/* 6. player_inventory                                                          */
/* -------------------------------------------------------------------------- */
export const playerInventory = pgTable(
  'player_inventory',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    quantity: int64('quantity').notNull().default(0),
    enhanceLevel: int64('enhance_level').notNull().default(0),
    extraStatsJson: text('extra_stats_json').notNull().default('{}'),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_inventory_player_item').on(t.playerId, t.itemId, t.enhanceLevel),
    index('idx_inventory_player').on(t.playerId),
  ],
);

/* -------------------------------------------------------------------------- */
/* 7. player_campaign                                                           */
/* -------------------------------------------------------------------------- */
export const playerCampaign = pgTable(
  'player_campaign',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    stageId: text('stage_id').notNull(),
    stars: int64('stars').notNull().default(0),
    clearedAt: int64('cleared_at'),
    firstClearRewardedAt: int64('first_clear_rewarded_at'),
    dailyAttempts: int64('daily_attempts').notNull().default(0),
    clears: int64('clears').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_campaign_player_stage').on(t.playerId, t.stageId),
    index('idx_campaign_player_cleared').on(t.playerId, t.clearedAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* 8. player_city_events                                                        */
/* -------------------------------------------------------------------------- */
export const playerCityEvents = pgTable(
  'player_city_events',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    templateId: text('template_id').notNull(),
    eventType: text('event_type').notNull(),
    posX: doublePrecision('pos_x').notNull(),
    posZ: doublePrecision('pos_z').notNull(),
    status: text('status').notNull().default('ACTIVE'),
    rewardsJson: text('rewards_json').notNull(),
    payloadJson: text('payload_json').notNull(),
    createdAt: int64('created_at').notNull(),
    expiresAt: int64('expires_at').notNull(),
    finishedAt: int64('finished_at'),
  },
  (t) => [
    index('idx_city_events_player_status').on(t.playerId, t.status),
    index('idx_city_events_player_expires').on(t.playerId, t.expiresAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* 9. player_tech_spirit                                                        */
/* -------------------------------------------------------------------------- */
export const playerTechSpirit = pgTable('player_tech_spirit', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  techLevelsJson: text('tech_levels_json').notNull().default('{}'),
  starSpiritNodesJson: text('star_spirit_nodes_json').notNull().default('{}'),
  updatedAt: int64('updated_at').notNull(),
});

/* -------------------------------------------------------------------------- */
/* 10. battle_replays                                                           */
/* -------------------------------------------------------------------------- */
export const battleReplays = pgTable(
  'battle_replays',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    opponentId: text('opponent_id'),
    mode: text('mode').notNull(),
    stageId: text('stage_id'),
    seed: int64('seed').notNull(),
    won: boolean('won').notNull(),
    reportJson: text('report_json').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    index('idx_replays_player_created').on(t.playerId, t.createdAt),
    index('idx_replays_player_stage').on(t.playerId, t.stageId),
  ],
);

/* -------------------------------------------------------------------------- */
/* 11. arena_rankings                                                           */
/* -------------------------------------------------------------------------- */
export const arenaRankings = pgTable(
  'arena_rankings',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .unique()
      .references(() => players.id, { onDelete: 'cascade' }),
    rank: int64('rank').notNull(),
    defenseFormationJson: text('defense_formation_json').notNull().default('[]'),
    combatPower: int64('combat_power').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_arena_rank').on(t.rank),
    index('idx_arena_power').on(t.combatPower),
  ],
);

/* -------------------------------------------------------------------------- */
/* 12. chat_messages                                                            */
/* -------------------------------------------------------------------------- */
export const chatMessages = pgTable(
  'chat_messages',
  {
    id: serial('id').primaryKey(),
    channel: text('channel').notNull(),
    // 聊天发送者即玩家：Phase 5 起 sender_id 存 playerId，外键指向 players.id
    senderId: text('sender_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    senderName: text('sender_name').notNull(),
    content: text('content').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [index('idx_chat_channel_created').on(t.channel, t.createdAt)],
);

/* -------------------------------------------------------------------------- */
/* Phase 5：养成 / 竞技 / 社交日常                                              */
/* -------------------------------------------------------------------------- */

export const playerFragments = pgTable(
  'player_fragments',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id').notNull().references(() => players.id, { onDelete: 'cascade' }),
    templateId: text('template_id').notNull(),
    quantity: int64('quantity').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [uniqueIndex('idx_fragments_player_template').on(t.playerId, t.templateId)],
);

export const playerEquipment = pgTable(
  'player_equipment',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id').notNull().references(() => players.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    enhanceLevel: int64('enhance_level').notNull().default(0),
    extraStatsJson: text('extra_stats_json').notNull().default('[]'),
    equippedHeroId: text('equipped_hero_id'),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    index('idx_equipment_player').on(t.playerId),
    index('idx_equipment_hero').on(t.playerId, t.equippedHeroId),
  ],
);

export const playerAmulets = pgTable(
  'player_amulets',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id').notNull().references(() => players.id, { onDelete: 'cascade' }),
    amuletId: text('amulet_id').notNull(),
    equippedHeroId: text('equipped_hero_id'),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [index('idx_amulets_player').on(t.playerId)],
);

export const playerWelfare = pgTable('player_welfare', {
  playerId: text('player_id').primaryKey().references(() => players.id, { onDelete: 'cascade' }),
  claimedAchievementIdsJson: text('claimed_achievement_ids_json').notNull().default('[]'),
  updatedAt: int64('updated_at').notNull(),
});

export const playerMaze = pgTable('player_maze', {
  playerId: text('player_id').primaryKey().references(() => players.id, { onDelete: 'cascade' }),
  dateKey: text('date_key').notNull(),
  seed: int64('seed').notNull(),
  stateJson: text('state_json').notNull(),
  updatedAt: int64('updated_at').notNull(),
});

export const playerYabiao = pgTable('player_yabiao', {
  playerId: text('player_id').primaryKey().references(() => players.id, { onDelete: 'cascade' }),
  status: text('status').notNull().default('IDLE'),
  qualityId: text('quality_id'),
  startedAt: int64('started_at'),
  endsAt: int64('ends_at'),
  rewardCopper: int64('reward_copper').notNull().default(0),
  lastResetDate: text('last_reset_date'),
  escortsStartedToday: int64('escorts_started_today').notNull().default(0),
  raidsDoneToday: int64('raids_done_today').notNull().default(0),
  raidsReceivedToday: int64('raids_received_today').notNull().default(0),
  updatedAt: int64('updated_at').notNull(),
});

export const arenaNpcRanks = pgTable('arena_npc_ranks', {
  npcId: text('npc_id').primaryKey(),
  rank: int64('rank').notNull().unique(),
  updatedAt: int64('updated_at').notNull(),
});

export const arenaClaims = pgTable(
  'arena_claims',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id').notNull().references(() => players.id, { onDelete: 'cascade' }),
    claimDate: text('claim_date').notNull(),
    rank: int64('rank').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [uniqueIndex('idx_arena_claims_player_date').on(t.playerId, t.claimDate)],
);

export const cdkCodes = pgTable(
  'cdk_codes',
  {
    id: text('id').primaryKey(),
    codeHash: text('code_hash').notNull(),
    codeMasked: text('code_masked').notNull(),
    batchId: text('batch_id').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    startsAt: int64('starts_at'),
    expiresAt: int64('expires_at'),
    maxRedemptions: int64('max_redemptions').notNull().default(1),
    redeemedCount: int64('redeemed_count').notNull().default(0),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_cdk_codes_hash').on(t.codeHash),
    index('idx_cdk_codes_batch').on(t.batchId),
  ],
);

export const cdkRedemptions = pgTable(
  'cdk_redemptions',
  {
    id: text('id').primaryKey(),
    codeId: text('code_id')
      .notNull()
      .references(() => cdkCodes.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    redeemedAt: int64('redeemed_at').notNull(),
    rewardSnapshotJson: text('reward_snapshot_json').notNull(),
    requestId: text('request_id'),
  },
  (t) => [
    uniqueIndex('idx_cdk_redemptions_code_player').on(t.codeId, t.playerId),
    index('idx_cdk_redemptions_player_redeemed').on(t.playerId, t.redeemedAt),
  ],
);

export const playerMainHeroForms = pgTable(
  'player_main_hero_forms',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    formId: text('form_id').notNull(),
    source: text('source').notNull().default('initial'),
    unlockedAt: int64('unlocked_at').notNull(),
  },
  (t) => [uniqueIndex('idx_player_main_hero_forms_unique').on(t.playerId, t.formId)],
);

export const playerMainHeroSkills = pgTable(
  'player_main_hero_skills',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    skillId: text('skill_id').notNull(),
    source: text('source').notNull().default('initial'),
    unlockedAt: int64('unlocked_at').notNull(),
  },
  (t) => [uniqueIndex('idx_player_main_hero_skills_unique').on(t.playerId, t.skillId)],
);

export const playerMainHeroTalents = pgTable(
  'player_main_hero_talents',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    formId: text('form_id').notNull(),
    stars: int64('stars').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [uniqueIndex('idx_player_main_hero_talents_unique').on(t.playerId, t.formId)],
);

export const playerMainHeroCurrencies = pgTable('player_main_hero_currencies', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  practice: int64('practice').notNull().default(200),
  divineSoul: int64('divine_soul').notNull().default(50),
  /** Wave R5：已点亮的最高星灵节点 id（0 未点亮；节点 id = 原版 star_techs 行 id 70/84/98…）。 */
  starTechLevel: integer('star_tech_level').notNull().default(0),
  updatedAt: int64('updated_at').notNull(),
});

export const vipClaims = pgTable(
  'vip_claims',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    level: int64('level').notNull(),
    kind: text('kind').notNull(),
    claimDateKey: text('claim_date_key').notNull(),
    claimedAt: int64('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_vip_claims_unique').on(t.playerId, t.kind, t.claimDateKey),
    index('idx_vip_claims_player').on(t.playerId, t.claimedAt),
  ],
);

export const playerCampaignStarClaims = pgTable(
  'player_campaign_star_claims',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    awardId: text('award_id').notNull(),
    claimedAt: int64('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_campaign_star_claims_player_award').on(t.playerId, t.awardId),
    index('idx_campaign_star_claims_player_claimed').on(t.playerId, t.claimedAt),
  ],
);

export const playerCampaignChestClaims = pgTable(
  'player_campaign_chest_claims',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    chestId: text('chest_id').notNull(),
    claimedAt: int64('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_campaign_chest_claims_player_chest').on(t.playerId, t.chestId),
    index('idx_campaign_chest_claims_player_claimed').on(t.playerId, t.claimedAt),
  ],
);

export const playerCampaignBountyClaims = pgTable(
  'player_campaign_bounty_claims',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    bountyId: text('bounty_id').notNull(),
    claimedAt: int64('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_campaign_bounty_claims_player_bounty').on(t.playerId, t.bountyId),
    index('idx_campaign_bounty_claims_player_claimed').on(t.playerId, t.claimedAt),
  ],
);

export const playerCampaignConditionResults = pgTable(
  'player_campaign_condition_results',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    stageId: text('stage_id').notNull(),
    conditionId: text('condition_id').notNull(),
    met: boolean('met').notNull().default(false),
    attempts: int64('attempts').notNull().default(0),
    firstMetAt: int64('first_met_at'),
    lastEvaluatedAt: int64('last_evaluated_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_campaign_condition_results_unique').on(t.playerId, t.stageId, t.conditionId),
    index('idx_campaign_condition_results_player_stage').on(t.playerId, t.stageId),
  ],
);
/* -------------------------------------------------------------------------- */
/* Phase 9.5 WP3: 原版灵兽系统（与 SQLite 版逐列对齐）                            */
/* -------------------------------------------------------------------------- */
export const playerSpiritState = pgTable('player_spirit_state', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  beastId: int64('beast_id').notNull().default(1),
  tier: int64('tier').notNull().default(1),
  level: int64('level').notNull().default(1),
  exp: int64('exp').notNull().default(0),
  energyLevelsJson: text('energy_levels_json').notNull().default('[1,1,1,1,1]'),
  equippedSkillsJson: text('equipped_skills_json').notNull().default('[2,3,null,null,null]'),
  ownedSkillsJson: text('owned_skills_json').notNull().default('[1,2,3]'),
  specsJson: text('specs_json').notNull().default('{}'),
  fruitTrainingCount: int64('fruit_training_count').notNull().default(0),
  goldTrainingCount: int64('gold_training_count').notNull().default(0),
  ascendStage: int64('ascend_stage').notNull().default(0),
  spiritFruit: int64('spirit_fruit').notNull().default(30),
  goldFruit: int64('gold_fruit').notNull().default(0),
  dragonSoul: int64('dragon_soul').notNull().default(2000),
  fruitInventoryJson: text('fruit_inventory_json').notNull().default('[5,3,2,1,1]'),
  treasuresJson: text('treasures_json').notNull().default('{"75":5,"76":2,"77":1}'),
  skillUpgradesJson: text('skill_upgrades_json').notNull().default('{}'),
  ascendSalaryDate: text('ascend_salary_date'),
  updatedAt: int64('updated_at').notNull(),
});
/* -------------------------------------------------------------------------- */
/* Phase 9.5 WP5/WP6: quests, activity, titles, mail and reward ledger        */
/* -------------------------------------------------------------------------- */

export const playerQuests = pgTable(
  'player_quests',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    questId: text('quest_id').notNull(),
    periodKey: text('period_key').notNull(),
    progress: int64('progress').notNull().default(0),
    claimedAt: int64('claimed_at'),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_player_quests_unique').on(t.playerId, t.questId, t.periodKey),
    index('idx_player_quests_player_period').on(t.playerId, t.periodKey),
  ],
);

export const playerNewbieQuests = pgTable(
  'player_newbie_quests',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    questId: text('quest_id').notNull(),
    progress: int64('progress').notNull().default(0),
    claimedAt: int64('claimed_at'),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_player_newbie_quests_unique').on(t.playerId, t.questId),
    index('idx_player_newbie_quests_player').on(t.playerId, t.updatedAt),
  ],
);

export const playerActivityEvents = pgTable(
  'player_activity_events',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    activityId: int64('activity_id').notNull(),
    periodKind: text('period_kind').notNull(),
    periodKey: text('period_key').notNull(),
    count: int64('count').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_player_activity_events_unique').on(
      t.playerId,
      t.activityId,
      t.periodKind,
      t.periodKey,
    ),
    index('idx_player_activity_events_player_period').on(t.playerId, t.periodKind, t.periodKey),
  ],
);

export const playerActivityClaims = pgTable(
  'player_activity_claims',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    claimType: text('claim_type').notNull(),
    targetId: int64('target_id').notNull(),
    periodKey: text('period_key').notNull(),
    scoreSnapshot: int64('score_snapshot').notNull().default(0),
    rewardsJson: text('rewards_json').notNull(),
    claimedAt: int64('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_player_activity_claims_unique').on(
      t.playerId,
      t.claimType,
      t.targetId,
      t.periodKey,
    ),
    index('idx_player_activity_claims_player_period').on(t.playerId, t.periodKey),
  ],
);

export const playerTitles = pgTable(
  'player_titles',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    titleId: int64('title_id').notNull(),
    claimedAt: int64('claimed_at').notNull(),
    equippedAt: int64('equipped_at'),
    isEquipped: boolean('is_equipped').notNull().default(false),
  },
  (t) => [
    uniqueIndex('idx_player_titles_unique').on(t.playerId, t.titleId),
    index('idx_player_titles_equipped').on(t.playerId, t.isEquipped),
  ],
);

export const playerMails = pgTable(
  'player_mails',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    senderType: text('sender_type').notNull().default('SYSTEM'),
    senderId: text('sender_id'),
    senderName: text('sender_name').notNull(),
    category: text('category').notNull().default('SYSTEM'),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    attachmentsJson: text('attachments_json').notNull().default('[]'),
    isRead: boolean('is_read').notNull().default(false),
    isClaimed: boolean('is_claimed').notNull().default(false),
    createdAt: int64('created_at').notNull(),
    expiresAt: int64('expires_at'),
    claimedAt: int64('claimed_at'),
    idempotencyKey: text('idempotency_key'),
  },
  (t) => [
    uniqueIndex('idx_player_mails_idempotency').on(t.playerId, t.idempotencyKey),
    index('idx_player_mails_player_created').on(t.playerId, t.createdAt),
    index('idx_player_mails_player_unread').on(t.playerId, t.isRead),
    index('idx_player_mails_expires').on(t.expiresAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* Phase 9.5 WP7: 多商店 / 兑换 / 天神赐宝 / 回购 / 仓库扩容 / VIP 权益         */
/* -------------------------------------------------------------------------- */

export const wp7PlayerCurrencies = pgTable(
  'wp7_player_currencies',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    currency: text('currency').notNull(),
    amount: int64('amount').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.currency] })],
);

export const wp7ShopPurchases = pgTable(
  'wp7_shop_purchases',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    requestId: text('request_id').notNull(),
    shopType: text('shop_type').notNull(),
    offerId: text('offer_id').notNull(),
    quantity: int64('quantity').notNull().default(1),
    costJson: text('cost_json').notNull().default('[]'),
    rewardsJson: text('rewards_json').notNull().default('[]'),
    resultJson: text('result_json').notNull().default('{}'),
    dateKey: text('date_key').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_wp7_purchases_player_request').on(t.playerId, t.requestId),
    index('idx_wp7_purchases_player_offer').on(t.playerId, t.shopType, t.offerId, t.dateKey),
  ],
);

export const wp7DailyCounters = pgTable(
  'wp7_daily_counters',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    counterKey: text('counter_key').notNull(),
    used: int64('used').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.dateKey, t.counterKey] })],
);

export const wp7MysteryShopState = pgTable('wp7_mystery_shop_state', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  dateKey: text('date_key').notNull(),
  refreshCount: int64('refresh_count').notNull().default(0),
  rollSeed: int64('roll_seed').notNull().default(0),
  specialDayOffset: int64('special_day_offset'),
  stockJson: text('stock_json').notNull().default('[]'),
  specialStockJson: text('special_stock_json').notNull().default('[]'),
  specialRollSeed: int64('special_roll_seed'),
  updatedAt: int64('updated_at').notNull(),
});

export const wp7Buyback = pgTable(
  'wp7_buyback',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    quantity: int64('quantity').notNull().default(1),
    paidCopper: int64('paid_copper').notNull().default(0),
    backPrice: int64('back_price').notNull().default(0),
    soldAt: int64('sold_at').notNull(),
    expiresAt: int64('expires_at').notNull(),
    boughtBackAt: int64('bought_back_at'),
  },
  (t) => [index('idx_wp7_buyback_player').on(t.playerId, t.boughtBackAt, t.expiresAt)],
);

export const rewardLedger = pgTable(
  'reward_ledger',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    sourceType: text('source_type').notNull(),
    sourceId: text('source_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_reward_ledger_idempotency').on(t.playerId, t.idempotencyKey),
    index('idx_reward_ledger_player_created').on(t.playerId, t.createdAt),
  ],
);
export const wp7GodCollects = pgTable(
  'wp7_god_collects',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    requestId: text('request_id').notNull(),
    dateKey: text('date_key').notNull(),
    level: int64('level').notNull(),
    stone: int64('stone').notNull().default(0),
    bonusStone: int64('bonus_stone').notNull().default(0),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_wp7_god_collects_request').on(t.playerId, t.requestId),
    index('idx_wp7_god_collects_player_date').on(t.playerId, t.dateKey),
  ],
);

export const wp7Depot = pgTable('wp7_depot', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  purchasedTiers: int64('purchased_tiers').notNull().default(0),
  updatedAt: int64('updated_at').notNull(),
});

/* -------------------------------------------------------------------------- */
/* Phase 9 WP8: 将星录 / 神将录 / 名将升阶 / 神将星图 / 残卷抄录             */
/* -------------------------------------------------------------------------- */
export const playerGeneralBook = pgTable(
  'player_general_book',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id').notNull().references(() => players.id, { onDelete: 'cascade' }),
    bookId: text('book_id').notNull(),
    deployedSlot: int64('deployed_slot'),
    acquiredAt: int64('acquired_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_general_book_player_book').on(t.playerId, t.bookId),
    index('idx_general_book_player_slot').on(t.playerId, t.deployedSlot),
  ],
);

export const playerGeneralStar = pgTable('player_general_star', {
  playerId: text('player_id').primaryKey().references(() => players.id, { onDelete: 'cascade' }),
  starLevel: int64('star_level').notNull().default(0),
  starExp: int64('star_exp').notNull().default(0),
  dailyDateKey: text('daily_date_key').notNull().default(''),
  dailyUsed: int64('daily_used').notNull().default(0),
  refreshUsed: int64('refresh_used').notNull().default(0),
  poolJson: text('pool_json').notNull().default('[]'),
  selectedPoolId: text('selected_pool_id'),
  activeChallengeJson: text('active_challenge_json').notNull().default('null'),
  updatedAt: int64('updated_at').notNull(),
});

export const playerShengjieCards = pgTable(
  'player_shengjie_cards',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id').notNull().references(() => players.id, { onDelete: 'cascade' }),
    templateId: text('template_id').notNull(),
    upgradeId: int64('upgrade_id').notNull(),
    source: text('source').notNull().default('free'),
    acquiredDateKey: text('acquired_date_key').notNull().default(''),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_shengjie_cards_player_instance').on(t.playerId, t.id),
    index('idx_shengjie_cards_player_template').on(t.playerId, t.templateId),
    index('idx_shengjie_cards_player_date').on(t.playerId, t.acquiredDateKey),
  ],
);

export const playerDivineGeneral = pgTable('player_divine_general', {
  playerId: text('player_id').primaryKey().references(() => players.id, { onDelete: 'cascade' }),
  level: int64('level').notNull().default(1),
  exp: int64('exp').notNull().default(0),
  skillPoints: int64('skill_points').notNull().default(0),
  soul: int64('soul').notNull().default(0),
  ownedNodesJson: text('owned_nodes_json').notNull().default('[]'),
  completedQuestsJson: text('completed_quests_json').notNull().default('{}'),
  lastResetDate: text('last_reset_date').notNull().default(''),
  updatedAt: int64('updated_at').notNull(),
});

export const playerGeneralUpgrades = pgTable(
  'player_general_upgrades',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id').notNull().references(() => players.id, { onDelete: 'cascade' }),
    generalId: text('general_id').notNull(),
    level: int64('level').notNull().default(1),
    exp: int64('exp').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [uniqueIndex('idx_general_upgrades_player_general').on(t.playerId, t.generalId)],
);

export const playerBookCopy = pgTable('player_book_copy', {
  playerId: text('player_id').primaryKey().references(() => players.id, { onDelete: 'cascade' }),
  dateKey: text('date_key').notNull().default(''),
  freeUsed: int64('free_used').notNull().default(0),
  lastFreeAt: int64('last_free_at'),
  queueJson: text('queue_json').notNull().default('[]'),
  scrolls: int64('scrolls').notNull().default(0),
  updatedAt: int64('updated_at').notNull(),
});

/* -------------------------------------------------------------------------- */
/* Phase 9.5 WP11: 高阶 PVE 副本群状态（p9_wp11_*）                             */
/* -------------------------------------------------------------------------- */
export const p9Wp11Daily = pgTable(
  'p9_wp11_daily',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    dateKey: text('date_key').notNull(),
    attemptsUsed: int64('attempts_used').notNull().default(0),
    sweepUsed: int64('sweep_used').notNull().default(0),
    extraJson: text('extra_json').notNull().default('{}'),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.mode, t.dateKey] }),
    index('idx_p9_wp11_daily_player').on(t.playerId, t.mode),
  ],
);

export const p9Wp11Progress = pgTable(
  'p9_wp11_progress',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    targetKey: text('target_key').notNull(),
    cleared: int64('cleared').notNull().default(0),
    clears: int64('clears').notNull().default(0),
    bestScore: int64('best_score').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp11_progress_unique').on(t.playerId, t.mode, t.targetKey),
    index('idx_p9_wp11_progress_player').on(t.playerId, t.mode),
  ],
);

export const p9Wp11Claims = pgTable(
  'p9_wp11_claims',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    claimKey: text('claim_key').notNull(),
    claimedAt: int64('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp11_claims_unique').on(t.playerId, t.mode, t.claimKey),
    index('idx_p9_wp11_claims_player').on(t.playerId, t.mode),
  ],
);

export const p9Wp11ModeState = pgTable(
  'p9_wp11_mode_state',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    stateJson: text('state_json').notNull().default('{}'),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.mode] })],
);

/* -------------------------------------------------------------------------- */


/* -------------------------------------------------------------------------- */
/* Phase 9.5 WP12: p9_wp12_* 内容与主城经营（11 张表，与 SQLite 逐列对齐）      */
/* -------------------------------------------------------------------------- */
export const p9Wp12CodexPieces = pgTable(
  'p9_wp12_codex_pieces',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    templateId: integer('template_id').notNull(),
    pieces: integer('pieces').notNull().default(0),
    unlocked: boolean('unlocked').notNull().default(false),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.templateId] })],
);

export const p9Wp12CodexClaims = pgTable(
  'p9_wp12_codex_claims',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    rewardId: integer('reward_id').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    claimedAt: int64('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp12_codex_claims_unique').on(t.playerId, t.rewardId),
    index('idx_p9_wp12_codex_claims_player').on(t.playerId, t.claimedAt),
  ],
);

export const p9Wp12TipSeen = pgTable(
  'p9_wp12_tip_seen',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    tipId: integer('tip_id').notNull(),
    seenAt: int64('seen_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.tipId] })],
);

export const p9Wp12StoryProgress = pgTable(
  'p9_wp12_story_progress',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    triggerType: text('trigger_type').notNull(),
    triggerKey: text('trigger_key').notNull(),
    count: integer('count').notNull().default(0),
    lastTriggeredAt: int64('last_triggered_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp12_story_progress_unique').on(t.playerId, t.triggerType, t.triggerKey),
    index('idx_p9_wp12_story_progress_player').on(t.playerId, t.lastTriggeredAt),
  ],
);

export const p9Wp12StoryUnlocks = pgTable(
  'p9_wp12_story_unlocks',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    scenarioId: integer('scenario_id').notNull(),
    sectionId: integer('section_id').notNull().default(0),
    triggerType: text('trigger_type').notNull(),
    triggerKey: text('trigger_key').notNull(),
    unlockedAt: int64('unlocked_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp12_story_unlocks_unique').on(t.playerId, t.scenarioId, t.sectionId),
    index('idx_p9_wp12_story_unlocks_player').on(t.playerId, t.unlockedAt),
  ],
);

export const p9Wp12CityAreas = pgTable(
  'p9_wp12_city_areas',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    areaId: integer('area_id').notNull(),
    unlockedAt: int64('unlocked_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.areaId] })],
);

export const p9Wp12CityBuildings = pgTable(
  'p9_wp12_city_buildings',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    buildingId: integer('building_id').notNull(),
    areaId: integer('area_id').notNull(),
    level: integer('level').notNull().default(1),
    lastProducedAt: int64('last_produced_at').notNull().default(0),
    lastHarvestAt: int64('last_harvest_at').notNull().default(0),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp12_city_buildings_unique').on(t.playerId, t.buildingId, t.areaId),
    index('idx_p9_wp12_city_buildings_player').on(t.playerId, t.updatedAt),
  ],
);

export const p9Wp12CityEvents = pgTable(
  'p9_wp12_city_events',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    eventId: integer('event_id').notNull(),
    stageIndex: integer('stage_index').notNull().default(0),
    score: integer('score').notNull().default(0),
    choicesJson: text('choices_json').notNull().default('[]'),
    status: text('status').notNull().default('ACTIVE'),
    resultId: integer('result_id'),
    rewardsJson: text('rewards_json'),
    startedAt: int64('started_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
    completedAt: int64('completed_at'),
  },
  (t) => [
    index('idx_p9_wp12_city_events_player_status').on(t.playerId, t.status),
    index('idx_p9_wp12_city_events_player_started').on(t.playerId, t.startedAt),
  ],
);

export const p9Wp12PatrolSessions = pgTable(
  'p9_wp12_patrol_sessions',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    eventId: integer('event_id').notNull(),
    status: text('status').notNull().default('ACTIVE'),
    choice: integer('choice'),
    rewardKind: text('reward_kind'),
    rewardAmount: integer('reward_amount'),
    startedAt: int64('started_at').notNull(),
    resolvedAt: int64('resolved_at'),
  },
  (t) => [
    index('idx_p9_wp12_patrol_player_status').on(t.playerId, t.status),
    index('idx_p9_wp12_patrol_player_started').on(t.playerId, t.startedAt),
  ],
);

export const p9Wp12FlipState = pgTable(
  'p9_wp12_flip_state',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    freeSlots: integer('free_slots').notNull().default(3),
    boughtSlots: integer('bought_slots').notNull().default(0),
    usedSlots: integer('used_slots').notNull().default(0),
    refreshes: integer('refreshes').notNull().default(0),
    drawsMana: integer('draws_mana').notNull().default(0),
    drawsMoney: integer('draws_money').notNull().default(0),
    drawsEnchant: integer('draws_enchant').notNull().default(0),
    sinceMana: integer('since_mana').notNull().default(0),
    sinceMoney: integer('since_money').notNull().default(0),
    sinceEnchant: integer('since_enchant').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.dateKey] })],
);

export const p9Wp12FriendInteractions = pgTable(
  'p9_wp12_friend_interactions',
  {
    id: serial('id').primaryKey(),
    visitorId: text('visitor_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    hostId: text('host_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    buildingId: integer('building_id').notNull(),
    dateKey: text('date_key').notNull(),
    dropId: integer('drop_id').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp12_friend_interactions_unique').on(
      t.visitorId,
      t.hostId,
      t.buildingId,
      t.dateKey,
    ),
    index('idx_p9_wp12_friend_interactions_host').on(t.hostId, t.createdAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* Phase 9.5 WP15: protocol-only social / duels / statues / report sharing    */
/* -------------------------------------------------------------------------- */
export const p9Wp15Profiles = pgTable('p9_wp15_profiles', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  duelPermission: text('duel_permission').notNull().default('EVERYONE'),
  // ref: device/icon_templates.json icon=1000/1001（默认拥有两枚头像；旧值 2000/2002 为 *2 残留）
  iconId: text('icon_id').notNull().default('1001'),
  ownedIconIdsJson: text('owned_icon_ids_json').notNull().default('["1000","1001"]'),
  friendIdsJson: text('friend_ids_json').notNull().default('[]'),
  guildIdsJson: text('guild_ids_json').notNull().default('[]'),
  blockedIdsJson: text('blocked_ids_json').notNull().default('[]'),
  updatedAt: int64('updated_at').notNull(),
});

export const p9Wp15Duels = pgTable(
  'p9_wp15_duels',
  {
    id: text('id').primaryKey(),
    challengerId: text('challenger_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    targetId: text('target_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('PENDING'),
    challengerFormationJson: text('challenger_formation_json').notNull(),
    targetFormationJson: text('target_formation_json'),
    firstMoverPreference: text('first_mover_preference').notNull().default('RANDOM'),
    resolvedFirstMover: text('resolved_first_mover'),
    seed: int64('seed'),
    winnerSide: text('winner_side'),
    reportJson: text('report_json'),
    challengerReplayId: text('challenger_replay_id'),
    targetReplayId: text('target_replay_id'),
    rewardsJson: text('rewards_json').notNull().default('[]'),
    requestId: text('request_id'),
    statusReason: text('status_reason'),
    repostCount: int64('repost_count').notNull().default(0),
    expiresAt: int64('expires_at').notNull(),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
    acceptedAt: int64('accepted_at'),
    finishedAt: int64('finished_at'),
  },
  (t) => [
    uniqueIndex('idx_wp15_duels_challenger_request').on(t.challengerId, t.requestId),
    index('idx_wp15_duels_challenger_created').on(t.challengerId, t.createdAt),
    index('idx_wp15_duels_target_created').on(t.targetId, t.createdAt),
    index('idx_wp15_duels_status_expires').on(t.status, t.expiresAt),
  ],
);

export const p9Wp15PresetMatches = pgTable(
  'p9_wp15_preset_matches',
  {
    id: text('id').primaryKey(),
    inviteCode: text('invite_code').notNull(),
    hostId: text('host_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    guestId: text('guest_id').references(() => players.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('OPEN'),
    hostPresetIdsJson: text('host_preset_ids_json').notNull().default('[]'),
    guestPresetIdsJson: text('guest_preset_ids_json').notNull().default('[]'),
    hostFormationJson: text('host_formation_json').notNull().default('[]'),
    guestFormationJson: text('guest_formation_json').notNull().default('[]'),
    hostDice: int64('host_dice'),
    guestDice: int64('guest_dice'),
    firstMover: text('first_mover'),
    seed: int64('seed'),
    winnerSide: text('winner_side'),
    reportJson: text('report_json'),
    hostReplayId: text('host_replay_id'),
    guestReplayId: text('guest_replay_id'),
    hostRewardsJson: text('host_rewards_json').notNull().default('[]'),
    guestRewardsJson: text('guest_rewards_json').notNull().default('[]'),
    hostRequestId: text('host_request_id'),
    guestRequestId: text('guest_request_id'),
    expiresAt: int64('expires_at').notNull(),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
    finishedAt: int64('finished_at'),
  },
  (t) => [
    uniqueIndex('idx_wp15_preset_matches_invite_code').on(t.inviteCode),
    uniqueIndex('idx_wp15_preset_matches_host_request').on(t.hostId, t.hostRequestId),
    uniqueIndex('idx_wp15_preset_matches_guest_request').on(t.guestId, t.guestRequestId),
    index('idx_wp15_preset_matches_host_created').on(t.hostId, t.createdAt),
    index('idx_wp15_preset_matches_guest_created').on(t.guestId, t.createdAt),
    index('idx_wp15_preset_matches_status_expires').on(t.status, t.expiresAt),
  ],
);

export const p9Wp15StatueWorship = pgTable(
  'p9_wp15_statue_worship',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    cycleKey: text('cycle_key').notNull(),
    statueId: text('statue_id').notNull(),
    buildingId: int64('building_id').notNull(),
    mode: text('mode').notNull(),
    rewardJson: text('reward_json').notNull(),
    playerDaySeq: int64('player_day_seq').notNull(),
    statueCycleSeq: int64('statue_cycle_seq').notNull(),
    requestId: text('request_id').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_wp15_worship_player_request').on(t.playerId, t.requestId),
    uniqueIndex('idx_wp15_worship_player_cycle_seq').on(t.playerId, t.cycleKey, t.playerDaySeq),
    uniqueIndex('idx_wp15_worship_statue_cycle_seq').on(t.cycleKey, t.statueId, t.statueCycleSeq),
    index('idx_wp15_worship_player_cycle').on(t.playerId, t.cycleKey),
    index('idx_wp15_worship_statue_cycle').on(t.cycleKey, t.statueId),
  ],
);

export const p9Wp15ReportLinks = pgTable(
  'p9_wp15_report_links',
  {
    id: serial('id').primaryKey(),
    reportId: text('report_id')
      .notNull()
      .references(() => battleReplays.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    favorite: boolean('favorite').notNull().default(false),
    visibility: text('visibility').notNull().default('PRIVATE'),
    shareToken: text('share_token'),
    shareExpiresAt: int64('share_expires_at'),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_wp15_report_links_report_player').on(t.reportId, t.playerId),
    uniqueIndex('idx_wp15_report_links_share_token').on(t.shareToken),
    index('idx_wp15_report_links_player_favorite').on(t.playerId, t.favorite),
    index('idx_wp15_report_links_visibility_expires').on(t.visibility, t.shareExpiresAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* Phase 9.5 WP13: 同盟 / 国战 / 天梯 / 多人跨服（统一 p9_wp13_ 前缀）          */
/* -------------------------------------------------------------------------- */

export const p9Wp13Guilds = pgTable(
  'p9_wp13_guilds',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    tag: text('tag').notNull().default(''),
    description: text('description').notNull().default(''),
    leaderPlayerId: text('leader_player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    joinPolicy: text('join_policy').notNull().default('OPEN'),
    level: int64('level').notNull().default(1),
    exp: int64('exp').notNull().default(0),
    contribution: int64('contribution').notNull().default(0),
    reputation: int64('reputation').notNull().default(0),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp13_guilds_name_key').on(t.nameKey),
    index('idx_p9_wp13_guilds_ranking').on(t.level, t.exp, t.reputation),
  ],
);

export const p9Wp13GuildMembers = pgTable(
  'p9_wp13_guild_members',
  {
    guildId: text('guild_id')
      .notNull()
      .references(() => p9Wp13Guilds.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('MEMBER'),
    contribution: int64('contribution').notNull().default(0),
    donationsToday: int64('donations_today').notNull().default(0),
    lastDonateDate: text('last_donate_date'),
    joinedAt: int64('joined_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.playerId] }),
    uniqueIndex('idx_p9_wp13_guild_members_player').on(t.playerId),
    index('idx_p9_wp13_guild_members_guild').on(t.guildId, t.role),
  ],
);

export const p9Wp13GuildApplications = pgTable(
  'p9_wp13_guild_applications',
  {
    id: text('id').primaryKey(),
    guildId: text('guild_id')
      .notNull()
      .references(() => p9Wp13Guilds.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('PENDING'),
    createdAt: int64('created_at').notNull(),
    resolvedAt: int64('resolved_at'),
  },
  (t) => [
    uniqueIndex('idx_p9_wp13_guild_apps_guild_player').on(t.guildId, t.playerId),
    index('idx_p9_wp13_guild_apps_status').on(t.guildId, t.status),
  ],
);

export const p9Wp13GuildTechs = pgTable(
  'p9_wp13_guild_techs',
  {
    guildId: text('guild_id')
      .notNull()
      .references(() => p9Wp13Guilds.id, { onDelete: 'cascade' }),
    techId: int64('tech_id').notNull(),
    level: int64('level').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.techId] })],
);

export const p9Wp13GuildDonations = pgTable(
  'p9_wp13_guild_donations',
  {
    id: serial('id').primaryKey(),
    guildId: text('guild_id')
      .notNull()
      .references(() => p9Wp13Guilds.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    resource: text('resource').notNull(),
    amount: int64('amount').notNull(),
    contribution: int64('contribution').notNull(),
    guildExp: int64('guild_exp').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    index('idx_p9_wp13_guild_donations_player').on(t.playerId, t.createdAt),
    index('idx_p9_wp13_guild_donations_guild').on(t.guildId, t.createdAt),
  ],
);

export const p9Wp13ClaimLedger = pgTable(
  'p9_wp13_claim_ledger',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    claimType: text('claim_type').notNull(),
    claimKey: text('claim_key').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp13_claims_unique').on(t.playerId, t.claimType, t.claimKey),
    index('idx_p9_wp13_claims_player').on(t.playerId, t.createdAt),
  ],
);

export const p9Wp13NationCities = pgTable('p9_wp13_nation_cities', {
  cityId: int64('city_id').primaryKey(),
  mapId: int64('map_id').notNull(),
  ownerGuildId: text('owner_guild_id'),
  ownerPlayerId: text('owner_player_id'),
  defenseCurrent: int64('defense_current').notNull().default(0),
  garrison: int64('garrison').notNull().default(0),
  captureCount: int64('capture_count').notNull().default(0),
  capturedAt: int64('captured_at'),
  updatedAt: int64('updated_at').notNull(),
});

export const p9Wp13NationParticipants = pgTable(
  'p9_wp13_nation_participants',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seasonKey: text('season_key').notNull(),
    contribution: int64('contribution').notNull().default(0),
    reputation: int64('reputation').notNull().default(0),
    wins: int64('wins').notNull().default(0),
    losses: int64('losses').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.seasonKey] }),
    index('idx_p9_wp13_nation_participants_season').on(t.seasonKey, t.contribution),
  ],
);

export const p9Wp13NationMarches = pgTable(
  'p9_wp13_nation_marches',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    guildId: text('guild_id'),
    cityId: int64('city_id').notNull(),
    fromCityId: int64('from_city_id'),
    seed: int64('seed').notNull(),
    won: boolean('won').notNull(),
    attackPower: int64('attack_power').notNull(),
    defensePower: int64('defense_power').notNull(),
    contribution: int64('contribution').notNull().default(0),
    rewardsJson: text('rewards_json').notNull(),
    requestId: text('request_id'),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp13_marches_player_request').on(t.playerId, t.requestId),
    index('idx_p9_wp13_marches_city').on(t.cityId, t.createdAt),
  ],
);

export const p9Wp13LadderProfiles = pgTable(
  'p9_wp13_ladder_profiles',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seasonKey: text('season_key').notNull(),
    score: int64('score').notNull().default(1000),
    wins: int64('wins').notNull().default(0),
    losses: int64('losses').notNull().default(0),
    streak: int64('streak').notNull().default(0),
    bestStreak: int64('best_streak').notNull().default(0),
    matchesToday: int64('matches_today').notNull().default(0),
    lastMatchDate: text('last_match_date'),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.seasonKey] }),
    index('idx_p9_wp13_ladder_score').on(t.seasonKey, t.score),
  ],
);

export const p9Wp13LadderMatches = pgTable(
  'p9_wp13_ladder_matches',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seasonKey: text('season_key').notNull(),
    opponentId: text('opponent_id').notNull(),
    opponentName: text('opponent_name').notNull(),
    opponentKind: text('opponent_kind').notNull().default('BOT'),
    seed: int64('seed').notNull(),
    won: boolean('won').notNull(),
    scoreBefore: int64('score_before').notNull(),
    scoreAfter: int64('score_after').notNull(),
    scoreDelta: int64('score_delta').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    requestId: text('request_id'),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p9_wp13_ladder_matches_request').on(t.playerId, t.requestId)],
);

export const p9Wp13BrawlProfiles = pgTable(
  'p9_wp13_brawl_profiles',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    roundNo: int64('round_no').notNull().default(0),
    wins: int64('wins').notNull().default(0),
    streak: int64('streak').notNull().default(0),
    bestStreak: int64('best_streak').notNull().default(0),
    score: int64('score').notNull().default(0),
    heartenLevel: int64('hearten_level').notNull().default(0),
    active: boolean('active').notNull().default(false),
    winClaimed: boolean('win_claimed').notNull().default(false),
    streakClaimed: boolean('streak_claimed').notNull().default(false),
    rankClaimed: boolean('rank_claimed').notNull().default(false),
    lastRoundAt: int64('last_round_at'),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.dateKey] })],
);

export const p9Wp13AssaultProfiles = pgTable(
  'p9_wp13_assault_profiles',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seasonKey: text('season_key').notNull(),
    maxLevel: int64('max_level').notNull().default(1),
    score: int64('score').notNull().default(0),
    stamina: int64('stamina').notNull().default(200),
    doubleRemaining: int64('double_remaining').notNull().default(0),
    battlesToday: int64('battles_today').notNull().default(0),
    lastResetDate: text('last_reset_date'),
    claimedDailyDate: text('claimed_daily_date'),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.seasonKey] })],
);

export const p9Wp13AssaultBattles = pgTable(
  'p9_wp13_assault_battles',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seasonKey: text('season_key').notNull(),
    level: int64('level').notNull(),
    boss: boolean('boss').notNull().default(false),
    seed: int64('seed').notNull(),
    scoreGained: int64('score_gained').notNull(),
    doubled: boolean('doubled').notNull().default(false),
    rewardsJson: text('rewards_json').notNull(),
    requestId: text('request_id'),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p9_wp13_assault_battles_request').on(t.playerId, t.requestId)],
);

export const p9Wp13PointRaceProfiles = pgTable(
  'p9_wp13_pointrace_profiles',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seasonKey: text('season_key').notNull(),
    points: int64('points').notNull().default(0),
    wins: int64('wins').notNull().default(0),
    losses: int64('losses').notNull().default(0),
    fightsToday: int64('fights_today').notNull().default(0),
    refreshUsed: int64('refresh_used').notNull().default(0),
    claimedLevel: int64('claimed_level').notNull().default(0),
    lastFightDate: text('last_fight_date'),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.seasonKey] })],
);

export const p9Wp13PointRaceMatches = pgTable(
  'p9_wp13_pointrace_matches',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seasonKey: text('season_key').notNull(),
    opponentId: text('opponent_id').notNull(),
    opponentName: text('opponent_name').notNull(),
    seed: int64('seed').notNull(),
    won: boolean('won').notNull(),
    pointsDelta: int64('points_delta').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    requestId: text('request_id'),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p9_wp13_pointrace_matches_request').on(t.playerId, t.requestId)],
);

export const p9Wp13RescueProfiles = pgTable(
  'p9_wp13_rescue_profiles',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    tokensJson: text('tokens_json')
      .notNull()
      .default('{"green":0,"blue":0,"purple":0,"orange":0}'),
    clearedJson: text('cleared_json').notNull().default('[]'),
    claimedDaily: boolean('claimed_daily').notNull().default(false),
    refreshFreeUsed: integer('refresh_free_used').notNull().default(0),
    refightFreeUsed: integer('refight_free_used').notNull().default(0),
    bonusJson: text('bonus_json').notNull().default('{}'),
    exchangeCountsJson: text('exchange_counts_json').notNull().default('{}'),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.dateKey] })],
);

export const p9Wp13RescuePurchases = pgTable(
  'p9_wp13_rescue_purchases',
  {
    playerId: text('player_id').notNull(),
    periodKey: text('period_key').notNull(),
    itemId: integer('item_id').notNull(),
    count: integer('count').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.periodKey, t.itemId] })],
);

export const p9Wp13RescueProgress = pgTable('p9_wp13_rescue_progress', {
  playerId: text('player_id').primaryKey().notNull(),
  eventDay: integer('event_day').notNull().default(1),
  lastDateKey: text('last_date_key').notNull().default(''),
  updatedAt: int64('updated_at').notNull(),
});

export type P9Wp13GuildRow = typeof p9Wp13Guilds.$inferSelect;
export type P9Wp13GuildMemberRow = typeof p9Wp13GuildMembers.$inferSelect;
export type P9Wp13ClaimLedgerRow = typeof p9Wp13ClaimLedger.$inferSelect;
export type P9Wp13NationCityRow = typeof p9Wp13NationCities.$inferSelect;
export type P9Wp13LadderProfileRow = typeof p9Wp13LadderProfiles.$inferSelect;
export type P9Wp13BrawlProfileRow = typeof p9Wp13BrawlProfiles.$inferSelect;
export type P9Wp13AssaultProfileRow = typeof p9Wp13AssaultProfiles.$inferSelect;
export type P9Wp13PointRaceProfileRow = typeof p9Wp13PointRaceProfiles.$inferSelect;
export type P9Wp13RescueProfileRow = typeof p9Wp13RescueProfiles.$inferSelect;

/* -------------------------------------------------------------------------- */
/* Phase 9 WP14A: 封神榜神格 / 世界 16 城 / 押镖完整化（统一 p9_wp14a_ 前缀）    */
/* -------------------------------------------------------------------------- */
export const wp14aGodListState = pgTable('p9_wp14a_god_list_state', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  slotLevelsJson: text('slot_levels_json').notNull().default('{}'),
  slotEquipsJson: text('slot_equips_json').notNull().default('{}'),
  updatedAt: int64('updated_at').notNull(),
});

export const wp14aGodAchievementClaims = pgTable(
  'p9_wp14a_god_achievement_claims',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    achievementId: int64('achievement_id').notNull(),
    claimedAt: int64('claimed_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p9_wp14a_god_claims_unique').on(t.playerId, t.achievementId)],
);

export const wp14aWorldCityState = pgTable(
  'p9_wp14a_world_city_state',
  {
    cityId: int64('city_id').primaryKey(),
    ownerPlayerId: text('owner_player_id').references(() => players.id, { onDelete: 'set null' }),
    ownerName: text('owner_name'),
    occupiedAt: int64('occupied_at'),
    prosperity: int64('prosperity').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [index('idx_p9_wp14a_world_city_owner').on(t.ownerPlayerId)],
);

export const wp14aWorldResourceState = pgTable(
  'p9_wp14a_world_resource_state',
  {
    resourceId: int64('resource_id').primaryKey(),
    ownerPlayerId: text('owner_player_id').references(() => players.id, { onDelete: 'set null' }),
    ownerName: text('owner_name'),
    occupiedAt: int64('occupied_at'),
    lastCollectAt: int64('last_collect_at'),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [index('idx_p9_wp14a_world_resource_owner').on(t.ownerPlayerId)],
);

export const wp14aWorldDaily = pgTable(
  'p9_wp14a_world_daily',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    patrolCount: int64('patrol_count').notNull().default(0),
    occupyCount: int64('occupy_count').notNull().default(0),
    plunderCount: int64('plunder_count').notNull().default(0),
    resourceOccupyCount: int64('resource_occupy_count').notNull().default(0),
    resourceCollectCount: int64('resource_collect_count').notNull().default(0),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p9_wp14a_world_daily_unique').on(t.playerId, t.dateKey)],
);

export const wp14aConvoyState = pgTable('p9_wp14a_convoy_state', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  lastResetDate: text('last_reset_date'),
  status: text('status').notNull().default('IDLE'),
  runId: text('run_id'),
  quality: int64('quality').notNull().default(1),
  routeSegment: int64('route_segment').notNull().default(0),
  totalSegments: int64('total_segments').notNull().default(16),
  auto: boolean('auto').notNull().default(false),
  guarded: boolean('guarded').notNull().default(false),
  startedAt: int64('started_at'),
  endsAt: int64('ends_at'),
  cargoCopper: int64('cargo_copper').notNull().default(0),
  baseReward: int64('base_reward').notNull().default(0),
  dailyStarts: int64('daily_starts').notNull().default(0),
  dailyRaidsDone: int64('daily_raids_done').notNull().default(0),
  dailyRaidsReceived: int64('daily_raids_received').notNull().default(0),
  totalRuns: int64('total_runs').notNull().default(0),
  totalCargoEarned: int64('total_cargo_earned').notNull().default(0),
  lastRefreshAt: int64('last_refresh_at'),
  protectUntil: int64('protect_until'),
  attackCdUntil: int64('attack_cd_until'),
  defenseCdUntil: int64('defense_cd_until'),
  updatedAt: int64('updated_at').notNull(),
});

export const wp14aConvoyClaims = pgTable(
  'p9_wp14a_convoy_claims',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    runId: text('run_id').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    claimedAt: int64('claimed_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p9_wp14a_convoy_claims_unique').on(t.playerId, t.runId)],
);

export const wp14aConvoyRankClaims = pgTable(
  'p9_wp14a_convoy_rank_claims',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    rank: int64('rank').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    claimedAt: int64('claimed_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p9_wp14a_convoy_rank_claims_unique').on(t.playerId, t.dateKey)],
);

export const wp14aBattleReports = pgTable(
  'p9_wp14a_battle_reports',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    attackerPlayerId: text('attacker_player_id').notNull(),
    defenderPlayerId: text('defender_player_id'),
    targetId: text('target_id').notNull(),
    attackerWon: boolean('attacker_won').notNull(),
    seed: int64('seed').notNull(),
    rewardsJson: text('rewards_json').notNull().default('[]'),
    reportJson: text('report_json').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    index('idx_p9_wp14a_reports_attacker').on(t.attackerPlayerId, t.createdAt),
    index('idx_p9_wp14a_reports_defender').on(t.defenderPlayerId, t.createdAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* Phase 9 WP14B: social, chat, event ledger and settlement                    */
/* -------------------------------------------------------------------------- */

export const p9Wp14bSocialProfiles = pgTable('p9_wp14b_social_profiles', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  reputation: int64('reputation').notNull().default(0),
  friendExp: int64('friend_exp').notNull().default(0),
  friendLotteryLevel: int64('friend_lottery_level').notNull().default(1),
  friendChestLevel: int64('friend_chest_level').notNull().default(1),
  totalCheckins: int64('total_checkins').notNull().default(0),
  onlineSecondsToday: int64('online_seconds_today').notNull().default(0),
  onlineDateKey: text('online_date_key').notNull().default(''),
  lastOnlineAt: int64('last_online_at').notNull(),
  createdAt: int64('created_at').notNull(),
  updatedAt: int64('updated_at').notNull(),
});

export const p9Wp14bFriendLinks = pgTable(
  'p9_wp14b_friend_links',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    targetId: text('target_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp14b_friend_links_unique').on(t.playerId, t.targetId, t.kind),
    index('idx_p9_wp14b_friend_links_target').on(t.targetId, t.kind),
  ],
);

export const p9Wp14bFriendDailyActions = pgTable(
  'p9_wp14b_friend_daily_actions',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    targetId: text('target_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    periodKey: text('period_key').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp14b_friend_daily_unique').on(t.playerId, t.targetId, t.kind, t.periodKey),
    index('idx_p9_wp14b_friend_daily_player').on(t.playerId, t.periodKey),
  ],
);

export const p9Wp14bFlowerGifts = pgTable(
  'p9_wp14b_flower_gifts',
  {
    id: serial('id').primaryKey(),
    senderId: text('sender_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    targetId: text('target_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    count: int64('count').notNull(),
    reputation: int64('reputation').notNull(),
    friendship: int64('friendship').notNull(),
    periodKey: text('period_key').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    index('idx_p9_wp14b_flower_sender').on(t.senderId, t.createdAt),
    index('idx_p9_wp14b_flower_target').on(t.targetId, t.createdAt),
    index('idx_p9_wp14b_flower_period').on(t.senderId, t.periodKey),
  ],
);

export const p9Wp14bChatMessages = pgTable(
  'p9_wp14b_chat_messages',
  {
    id: serial('id').primaryKey(),
    channel: text('channel').notNull(),
    senderId: text('sender_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    senderName: text('sender_name').notNull(),
    targetId: text('target_id').references(() => players.id, { onDelete: 'cascade' }),
    content: text('content').notNull(),
    emoteIdsJson: text('emote_ids_json').notNull().default('[]'),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    index('idx_p9_wp14b_chat_channel_created').on(t.channel, t.createdAt),
    index('idx_p9_wp14b_chat_sender_created').on(t.senderId, t.createdAt),
    index('idx_p9_wp14b_chat_target_created').on(t.targetId, t.createdAt),
  ],
);

export const p9Wp14bChatReports = pgTable(
  'p9_wp14b_chat_reports',
  {
    id: serial('id').primaryKey(),
    reporterId: text('reporter_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    targetId: text('target_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    messageId: int64('message_id'),
    reason: text('reason').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [index('idx_p9_wp14b_chat_reports_target').on(t.targetId, t.createdAt)],
);

export const p9Wp14bEventClaims = pgTable(
  'p9_wp14b_event_claims',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    eventKey: text('event_key').notNull(),
    periodKey: text('period_key').notNull(),
    slotKey: text('slot_key').notNull(),
    sourceTable: text('source_table').notNull(),
    rawRewardsJson: text('raw_rewards_json').notNull(),
    appliedRewardsJson: text('applied_rewards_json').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp14b_event_claims_unique').on(t.playerId, t.eventKey, t.periodKey, t.slotKey),
    index('idx_p9_wp14b_event_claims_player').on(t.playerId, t.eventKey),
  ],
);

export const p9Wp14bRewardLedger = pgTable(
  'p9_wp14b_reward_ledger',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    claimKey: text('claim_key').notNull(),
    sourceKey: text('source_key').notNull(),
    rawRewardsJson: text('raw_rewards_json').notNull(),
    appliedRewardsJson: text('applied_rewards_json').notNull(),
    reputationDelta: int64('reputation_delta').notNull().default(0),
    friendExpDelta: int64('friend_exp_delta').notNull().default(0),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp14b_reward_ledger_unique').on(t.playerId, t.claimKey),
    index('idx_p9_wp14b_reward_ledger_source').on(t.playerId, t.sourceKey),
  ],
);

export const p9Wp14bRankMails = pgTable(
  'p9_wp14b_rank_mails',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    rankingType: int64('ranking_type').notNull(),
    rank: int64('rank').notNull(),
    award: int64('award').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: int64('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp14b_rank_mails_unique').on(t.playerId, t.dateKey, t.rankingType),
    index('idx_p9_wp14b_rank_mails_player').on(t.playerId, t.createdAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* Phase 9.7: limited events, payment intent, and live-ops ledgers             */
/* -------------------------------------------------------------------------- */

export const p97PaymentOrderIntents = pgTable(
  'payment_order_intents',
  {
    orderId: text('order_id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    productKind: text('product_kind').notNull(),
    productRefId: text('product_ref_id').notNull(),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull().default('CNY'),
    status: text('status').notNull().default('pending'),
    idempotencyKey: text('idempotency_key').notNull(),
    fulfilledAt: int64('fulfilled_at'),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p97_payment_orders_player_idem').on(table.playerId, table.idempotencyKey),
    index('idx_p97_payment_orders_player_created').on(table.playerId, table.createdAt),
    index('idx_p97_payment_orders_status').on(table.status),
  ],
);

export const p97EventWindowOverrides = pgTable('event_window_overrides', {
  eventKey: text('event_key').primaryKey(),
  enabled: boolean('enabled').notNull().default(true),
  startsAt: int64('starts_at'),
  endsAt: int64('ends_at'),
  waveId: text('wave_id'),
  updatedAt: int64('updated_at').notNull(),
});

export const p97PlayerRechargeLedger = pgTable(
  'player_recharge_ledger',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    orderId: text('order_id').references(() => p97PaymentOrderIntents.orderId, {
      onDelete: 'set null',
    }),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull().default('CNY'),
    source: text('source').notNull(),
    productKind: text('product_kind').notNull(),
    productRefId: text('product_ref_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p97_recharge_player_idem').on(table.playerId, table.idempotencyKey),
    index('idx_p97_recharge_player_created').on(table.playerId, table.createdAt),
    index('idx_p97_recharge_source').on(table.source),
  ],
);

export const p97PlayerLimitedShopPurchases = pgTable(
  'player_limited_shop_purchases',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    shopLimitId: int64('shop_limit_id').notNull(),
    itemId: int64('item_id').notNull(),
    requestId: text('request_id').notNull(),
    pricePaid: int64('price_paid').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    resultJson: text('result_json').notNull(),
    purchasedAt: int64('purchased_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p97_limited_shop_player_wave_item').on(
      table.playerId,
      table.shopLimitId,
      table.itemId,
    ),
    uniqueIndex('idx_p97_limited_shop_player_request').on(table.playerId, table.requestId),
    index('idx_p97_limited_shop_wave').on(table.shopLimitId, table.purchasedAt),
  ],
);

export const p97PlayerConsumeLedger = pgTable(
  'player_consume_ledger',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    amount: int64('amount').notNull(),
    spendKind: text('spend_kind').notNull(),
    productKind: text('product_kind').notNull().default('consume'),
    productRefId: text('product_ref_id').notNull().default(''),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p97_consume_ledger_player_idem').on(table.playerId, table.idempotencyKey),
    index('idx_p97_consume_ledger_player_created').on(table.playerId, table.createdAt),
  ],
);

export const p97PlayerFundState = pgTable(
  'player_fund_state',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    fundId: int64('fund_id').notNull(),
    activatedByOrderId: text('activated_by_order_id'),
    source: text('source').notNull(),
    purchasedAt: int64('purchased_at').notNull(),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p97_fund_state_player_fund').on(table.playerId, table.fundId),
    index('idx_p97_fund_state_player').on(table.playerId),
  ],
);

export const p97PlayerEventTierClaims = pgTable(
  'player_event_tier_claims',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    eventKey: text('event_key').notNull(),
    periodKey: text('period_key').notNull(),
    slotKey: text('slot_key').notNull(),
    sourceTable: text('source_table').notNull(),
    rawRewardsJson: text('raw_rewards_json').notNull(),
    appliedRewardsJson: text('applied_rewards_json').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p97_tier_claims_unique').on(
      table.playerId,
      table.eventKey,
      table.periodKey,
      table.slotKey,
    ),
    index('idx_p97_tier_claims_player_event').on(table.playerId, table.eventKey),
  ],
);

export const p97GrouponPools = pgTable(
  'groupon_pools',
  {
    id: text('id').primaryKey(),
    grouponType: int64('groupon_type').notNull(),
    periodKey: text('period_key').notNull(),
    participantCount: int64('participant_count').notNull().default(0),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p97_groupon_pool_type_period').on(table.grouponType, table.periodKey),
    index('idx_p97_groupon_pool_period').on(table.periodKey),
  ],
);

/* -------------------------------------------------------------------------- */
/* Phase 10 WP25: 运维审计日志、系统公告、通用运营热配置                         */
/* -------------------------------------------------------------------------- */
export const adminAuditLogs = pgTable(
  'admin_audit_logs',
  {
    id: text('id').primaryKey(),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id').notNull(),
    actorName: text('actor_name').notNull(),
    actorIp: text('actor_ip').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    summary: text('summary').notNull(),
    payloadJson: text('payload_json').notNull().default('{}'),
    createdAt: int64('created_at').notNull(),
  },
  (table) => [
    index('idx_admin_audit_created_at').on(table.createdAt),
    index('idx_admin_audit_action').on(table.action, table.createdAt),
    index('idx_admin_audit_target').on(table.targetType, table.targetId),
  ],
);

export const systemAnnouncements = pgTable(
  'system_announcements',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    content: text('content').notNull(),
    severity: text('severity').notNull().default('info'),
    enabled: boolean('enabled').notNull().default(true),
    startsAt: int64('starts_at'),
    expiresAt: int64('expires_at'),
    createdBy: text('created_by').notNull(),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (table) => [index('idx_announcements_active').on(table.enabled, table.startsAt, table.expiresAt)],
);

export const opsRuntimeConfigs = pgTable('ops_runtime_configs', {
  configKey: text('config_key').primaryKey(),
  configJson: text('config_json').notNull(),
  version: integer('version').notNull().default(1),
  updatedBy: text('updated_by').notNull(),
  updatedAt: int64('updated_at').notNull(),
});

/* -------------------------------------------------------------------------- */
/* Phase 10 WP30: 内置横屏玩家商城                                              */
/* -------------------------------------------------------------------------- */
export const playerMallPurchases = pgTable(
  'player_mall_purchases',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    goodId: text('good_id').notNull(),
    periodKey: text('period_key').notNull(),
    quantity: integer('quantity').notNull(),
    priceCurrency: text('price_currency').notNull(),
    totalCost: int64('total_cost').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    resultJson: text('result_json').notNull(),
    requestId: text('request_id').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_mall_purchases_player_req').on(table.playerId, table.requestId),
    index('idx_mall_purchases_player_good_period').on(table.playerId, table.goodId, table.periodKey),
  ],
);

export const playerPrivilegeCards = pgTable(
  'player_privilege_cards',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    cardType: text('card_type').notNull(),
    expiresAt: int64('expires_at').notNull(),
    lastClaimDate: text('last_claim_date'),
    source: text('source').notNull().default('purchase'),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (table) => [uniqueIndex('idx_privilege_cards_player_type').on(table.playerId, table.cardType)],
);

export const playerEggState = pgTable('player_egg_state', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  pityCounter: integer('pity_counter').notNull().default(0),
  totalDraws: int64('total_draws').notNull().default(0),
  updatedAt: int64('updated_at').notNull(),
});

export const playerEggLogs = pgTable(
  'player_egg_logs',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    requestId: text('request_id').notNull(),
    drawIndex: integer('draw_index').notNull(),
    poolItemId: text('pool_item_id').notNull(),
    label: text('label').notNull(),
    rarity: text('rarity').notNull(),
    isGrandPrize: boolean('is_grand_prize').notNull().default(false),
    pityTriggered: boolean('pity_triggered').notNull().default(false),
    rewardsJson: text('rewards_json').notNull(),
    createdAt: int64('created_at').notNull(),
  },
  (table) => [
    index('idx_egg_logs_player_created').on(table.playerId, table.createdAt),
    uniqueIndex('idx_egg_logs_player_req_idx').on(table.playerId, table.requestId, table.drawIndex),
    index('idx_egg_logs_grand_created').on(table.isGrandPrize, table.createdAt),
  ],
);

export const playerCrownApplications = pgTable(
  'player_crown_applications',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    playerName: text('player_name').notNull(),
    requestedTitle: text('requested_title').notNull(),
    note: text('note').notNull().default(''),
    status: text('status').notNull().default('pending'),
    reviewNote: text('review_note'),
    reviewedBy: text('reviewed_by'),
    reviewedAt: int64('reviewed_at'),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (table) => [
    index('idx_crown_apps_status_created').on(table.status, table.createdAt),
    index('idx_crown_apps_player').on(table.playerId, table.createdAt),
  ],
);

export const p9QuizSession = pgTable(
  'p9_quiz_session',
  {
    id: text('id').primaryKey().notNull(),
    playerId: text('player_id').notNull(),
    dateKey: text('date_key').notNull(),
    roundId: text('round_id').notNull(),
    totalQuestions: integer('total_questions').notNull(),
    answeredCount: integer('answered_count').notNull().default(0),
    correctCount: integer('correct_count').notNull().default(0),
    scoreRank: integer('score_rank'),
    bonusState: text('bonus_state').notNull().default('in_progress'),
    bonusPick: integer('bonus_pick'),
    bonusRate: integer('bonus_rate'),
    claimedAt: int64('claimed_at'),
    createdAt: int64('created_at').notNull(),
    updatedAt: int64('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p9_quiz_session_player_round').on(table.playerId, table.roundId),
    index('idx_p9_quiz_session_player_date_state').on(table.playerId, table.dateKey, table.bonusState),
  ],
);

