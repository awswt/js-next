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
import { bigint, boolean, doublePrecision, index, pgTable, primaryKey, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';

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
    updatedAt: int64('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.dateKey] })],
);

export type P9Wp13GuildRow = typeof p9Wp13Guilds.$inferSelect;
export type P9Wp13GuildMemberRow = typeof p9Wp13GuildMembers.$inferSelect;
export type P9Wp13ClaimLedgerRow = typeof p9Wp13ClaimLedger.$inferSelect;
export type P9Wp13NationCityRow = typeof p9Wp13NationCities.$inferSelect;
export type P9Wp13LadderProfileRow = typeof p9Wp13LadderProfiles.$inferSelect;
export type P9Wp13BrawlProfileRow = typeof p9Wp13BrawlProfiles.$inferSelect;
export type P9Wp13AssaultProfileRow = typeof p9Wp13AssaultProfiles.$inferSelect;
export type P9Wp13PointRaceProfileRow = typeof p9Wp13PointRaceProfiles.$inferSelect;
export type P9Wp13RescueProfileRow = typeof p9Wp13RescueProfiles.$inferSelect;
