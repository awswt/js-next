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
import { bigint, boolean, doublePrecision, index, pgTable, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';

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
  updatedAt: int64('updated_at').notNull(),
});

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
