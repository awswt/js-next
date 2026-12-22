/**
 * Drizzle ORM 数据库 Schema（12 张核心表，Phase 2 权威持久化模型）。
 *
 * 约定：
 * - 时间戳统一为 Unix 毫秒整数；布尔值使用 integer(mode:'boolean')。
 * - 所有玩家附属表以 playerId 归属，并带联合索引/唯一约束避免脏数据。
 * - 九宫格阵位只使用 slot 0..8（slot = rank * 3 + lane，列名为 slot0..slot8）。
 */
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/* -------------------------------------------------------------------------- */
/* 1. users                                                                     */
/* -------------------------------------------------------------------------- */
export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull(),
    passwordHash: text('password_hash'),
    isGuest: integer('is_guest', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at').notNull(),
    lastLoginAt: integer('last_login_at').notNull(),
  },
  (t) => [uniqueIndex('idx_users_username').on(t.username)],
);

/* -------------------------------------------------------------------------- */
/* 2. players                                                                   */
/* -------------------------------------------------------------------------- */
export const players = sqliteTable(
  'players',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    level: integer('level').notNull().default(1),
    exp: integer('exp').notNull().default(0),
    vipLevel: integer('vip_level').notNull().default(0),
    vipGrowth: integer('vip_growth').notNull().default(0),
    mainHeroFormId: text('main_hero_form_id').notNull().default('1001'),
    mainHeroActiveSkillId: text('main_hero_active_skill_id').notNull().default('2189'),
    copper: integer('copper').notNull().default(0),
    gold: integer('gold').notNull().default(0),
    spirit: integer('spirit').notNull().default(0),
    stamina: integer('stamina').notNull().default(0),
    maxStamina: integer('max_stamina').notNull().default(120),
    friendship: integer('friendship').notNull().default(0),
    combatPower: integer('combat_power').notNull().default(0),
    lastStaminaAt: integer('last_stamina_at').notNull(),
    checkinStreak: integer('checkin_streak').notNull().default(0),
    lastCheckinDate: text('last_checkin_date'),
    mainStageId: text('main_stage_id'),
    /** Phase 5：已契约出战的灵兽 ID（null 表示未出战） */
    fairyId: text('fairy_id'),
    /** Phase 5：聚贤馆各卡池保底状态 JSON（poolId -> { pulls, pity }） */
    recruitStateJson: text('recruit_state_json').notNull().default('{}'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('idx_players_user').on(t.userId)],
);

/* -------------------------------------------------------------------------- */
/* 3. player_buildings                                                          */
/* -------------------------------------------------------------------------- */
export const playerBuildings = sqliteTable(
  'player_buildings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    buildingType: text('building_type').notNull(),
    level: integer('level').notNull().default(1),
    lastCollectedAt: integer('last_collected_at').notNull(),
    upgradeFinishAt: integer('upgrade_finish_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_buildings_player_type').on(t.playerId, t.buildingType),
    index('idx_buildings_player_upgrade').on(t.playerId, t.upgradeFinishAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* 4. player_heroes                                                             */
/* -------------------------------------------------------------------------- */
export const playerHeroes = sqliteTable(
  'player_heroes',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    templateId: text('template_id').notNull(),
    level: integer('level').notNull().default(1),
    star: integer('star').notNull().default(1),
    exp: integer('exp').notNull().default(0),
    isMainHero: integer('is_main_hero', { mode: 'boolean' }).notNull().default(false),
    equipmentJson: text('equipment_json').notNull().default('{}'),
    amuletId: text('amulet_id'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_heroes_player_template').on(t.playerId, t.templateId),
    index('idx_heroes_player_main').on(t.playerId, t.isMainHero),
  ],
);

/* -------------------------------------------------------------------------- */
/* 5. player_formations                                                         */
/* -------------------------------------------------------------------------- */
export const playerFormations = sqliteTable('player_formations', {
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
  updatedAt: integer('updated_at').notNull(),
});

/* -------------------------------------------------------------------------- */
/* 6. player_inventory                                                          */
/* -------------------------------------------------------------------------- */
export const playerInventory = sqliteTable(
  'player_inventory',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    quantity: integer('quantity').notNull().default(0),
    enhanceLevel: integer('enhance_level').notNull().default(0),
    extraStatsJson: text('extra_stats_json').notNull().default('{}'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_inventory_player_item').on(t.playerId, t.itemId, t.enhanceLevel),
    index('idx_inventory_player').on(t.playerId),
  ],
);

/* -------------------------------------------------------------------------- */
/* 7. player_campaign                                                           */
/* -------------------------------------------------------------------------- */
export const playerCampaign = sqliteTable(
  'player_campaign',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    stageId: text('stage_id').notNull(),
    stars: integer('stars').notNull().default(0),
    clearedAt: integer('cleared_at'),
    dailyAttempts: integer('daily_attempts').notNull().default(0),
    clears: integer('clears').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_campaign_player_stage').on(t.playerId, t.stageId),
    index('idx_campaign_player_cleared').on(t.playerId, t.clearedAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* 8. player_city_events                                                        */
/* -------------------------------------------------------------------------- */
export const playerCityEvents = sqliteTable(
  'player_city_events',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    templateId: text('template_id').notNull(),
    eventType: text('event_type').notNull(),
    posX: real('pos_x').notNull(),
    posZ: real('pos_z').notNull(),
    status: text('status').notNull().default('ACTIVE'),
    rewardsJson: text('rewards_json').notNull(),
    payloadJson: text('payload_json').notNull(),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    finishedAt: integer('finished_at'),
  },
  (t) => [
    index('idx_city_events_player_status').on(t.playerId, t.status),
    index('idx_city_events_player_expires').on(t.playerId, t.expiresAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* 9. player_tech_spirit                                                        */
/* -------------------------------------------------------------------------- */
export const playerTechSpirit = sqliteTable('player_tech_spirit', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  techLevelsJson: text('tech_levels_json').notNull().default('{}'),
  starSpiritNodesJson: text('star_spirit_nodes_json').notNull().default('{}'),
  updatedAt: integer('updated_at').notNull(),
});

/* -------------------------------------------------------------------------- */
/* 10. battle_replays                                                           */
/* -------------------------------------------------------------------------- */
export const battleReplays = sqliteTable(
  'battle_replays',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    opponentId: text('opponent_id'),
    mode: text('mode').notNull(),
    stageId: text('stage_id'),
    seed: integer('seed').notNull(),
    won: integer('won', { mode: 'boolean' }).notNull(),
    reportJson: text('report_json').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('idx_replays_player_created').on(t.playerId, t.createdAt),
    index('idx_replays_player_stage').on(t.playerId, t.stageId),
  ],
);

/* -------------------------------------------------------------------------- */
/* 11. arena_rankings（Phase 3+ 竞技场预留；结构先落库）                         */
/* -------------------------------------------------------------------------- */
export const arenaRankings = sqliteTable(
  'arena_rankings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .unique()
      .references(() => players.id, { onDelete: 'cascade' }),
    rank: integer('rank').notNull(),
    defenseFormationJson: text('defense_formation_json').notNull().default('[]'),
    combatPower: integer('combat_power').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_arena_rank').on(t.rank),
    index('idx_arena_power').on(t.combatPower),
  ],
);

/* -------------------------------------------------------------------------- */
/* 12. chat_messages（世界/系统聊天预留；结构先落库）                            */
/* -------------------------------------------------------------------------- */
export const chatMessages = sqliteTable(
  'chat_messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    channel: text('channel').notNull(),
    // 聊天发送者即玩家：Phase 5 起 sender_id 存 playerId，外键指向 players.id
    senderId: text('sender_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    senderName: text('sender_name').notNull(),
    content: text('content').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_chat_channel_created').on(t.channel, t.createdAt)],
);

/* -------------------------------------------------------------------------- */
/* 行类型导出                                                                   */
/* -------------------------------------------------------------------------- */
export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type PlayerRow = typeof players.$inferSelect;
export type NewPlayerRow = typeof players.$inferInsert;
export type PlayerBuildingRow = typeof playerBuildings.$inferSelect;
export type NewPlayerBuildingRow = typeof playerBuildings.$inferInsert;
export type PlayerHeroRow = typeof playerHeroes.$inferSelect;
export type NewPlayerHeroRow = typeof playerHeroes.$inferInsert;
export type PlayerFormationRow = typeof playerFormations.$inferSelect;
export type PlayerInventoryRow = typeof playerInventory.$inferSelect;
export type PlayerCampaignRow = typeof playerCampaign.$inferSelect;
export type PlayerCityEventRow = typeof playerCityEvents.$inferSelect;
export type NewPlayerCityEventRow = typeof playerCityEvents.$inferInsert;
export type PlayerTechSpiritRow = typeof playerTechSpirit.$inferSelect;
export type BattleReplayRow = typeof battleReplays.$inferSelect;
export type ArenaRankingRow = typeof arenaRankings.$inferSelect;
export type ChatMessageRow = typeof chatMessages.$inferSelect;

/* -------------------------------------------------------------------------- */
/* Phase 5：养成 / 竞技 / 社交日常                                             */
/* -------------------------------------------------------------------------- */

export const playerFragments = sqliteTable(
  'player_fragments',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id').notNull().references(() => players.id, { onDelete: 'cascade' }),
    templateId: text('template_id').notNull(),
    quantity: integer('quantity').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [uniqueIndex('idx_fragments_player_template').on(t.playerId, t.templateId)],
);

export const playerEquipment = sqliteTable(
  'player_equipment',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id').notNull().references(() => players.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    enhanceLevel: integer('enhance_level').notNull().default(0),
    extraStatsJson: text('extra_stats_json').notNull().default('[]'),
    equippedHeroId: text('equipped_hero_id'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('idx_equipment_player').on(t.playerId),
    index('idx_equipment_hero').on(t.playerId, t.equippedHeroId),
  ],
);

export const playerAmulets = sqliteTable(
  'player_amulets',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id').notNull().references(() => players.id, { onDelete: 'cascade' }),
    amuletId: text('amulet_id').notNull(),
    equippedHeroId: text('equipped_hero_id'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_amulets_player').on(t.playerId)],
);

export const playerWelfare = sqliteTable('player_welfare', {
  playerId: text('player_id').primaryKey().references(() => players.id, { onDelete: 'cascade' }),
  claimedAchievementIdsJson: text('claimed_achievement_ids_json').notNull().default('[]'),
  updatedAt: integer('updated_at').notNull(),
});

export const playerMaze = sqliteTable('player_maze', {
  playerId: text('player_id').primaryKey().references(() => players.id, { onDelete: 'cascade' }),
  dateKey: text('date_key').notNull(),
  seed: integer('seed').notNull(),
  stateJson: text('state_json').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const playerYabiao = sqliteTable('player_yabiao', {
  playerId: text('player_id').primaryKey().references(() => players.id, { onDelete: 'cascade' }),
  status: text('status').notNull().default('IDLE'),
  qualityId: text('quality_id'),
  startedAt: integer('started_at'),
  endsAt: integer('ends_at'),
  rewardCopper: integer('reward_copper').notNull().default(0),
  lastResetDate: text('last_reset_date'),
  escortsStartedToday: integer('escorts_started_today').notNull().default(0),
  raidsDoneToday: integer('raids_done_today').notNull().default(0),
  raidsReceivedToday: integer('raids_received_today').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

export const arenaNpcRanks = sqliteTable('arena_npc_ranks', {
  npcId: text('npc_id').primaryKey(),
  rank: integer('rank').notNull().unique(),
  updatedAt: integer('updated_at').notNull(),
});

export const arenaClaims = sqliteTable(
  'arena_claims',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id').notNull().references(() => players.id, { onDelete: 'cascade' }),
    claimDate: text('claim_date').notNull(),
    rank: integer('rank').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [uniqueIndex('idx_arena_claims_player_date').on(t.playerId, t.claimDate)],
);

/* -------------------------------------------------------------------------- */
/* Phase 9 WP6: cdk_codes & cdk_redemptions                                    */
/* -------------------------------------------------------------------------- */
export const cdkCodes = sqliteTable(
  'cdk_codes',
  {
    id: text('id').primaryKey(),
    codeHash: text('code_hash').notNull(),
    codeMasked: text('code_masked').notNull(),
    batchId: text('batch_id').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    startsAt: integer('starts_at'),
    expiresAt: integer('expires_at'),
    maxRedemptions: integer('max_redemptions').notNull().default(1),
    redeemedCount: integer('redeemed_count').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_cdk_codes_hash').on(t.codeHash),
    index('idx_cdk_codes_batch').on(t.batchId),
  ],
);

export const cdkRedemptions = sqliteTable(
  'cdk_redemptions',
  {
    id: text('id').primaryKey(),
    codeId: text('code_id')
      .notNull()
      .references(() => cdkCodes.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    redeemedAt: integer('redeemed_at').notNull(),
    rewardSnapshotJson: text('reward_snapshot_json').notNull(),
    requestId: text('request_id'),
  },
  (t) => [
    uniqueIndex('idx_cdk_redemptions_code_player').on(t.codeId, t.playerId),
    index('idx_cdk_redemptions_player_redeemed').on(t.playerId, t.redeemedAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* Phase 9 WP7: player_main_hero_forms & player_main_hero_skills              */
/* -------------------------------------------------------------------------- */
export const playerMainHeroForms = sqliteTable(
  'player_main_hero_forms',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    formId: text('form_id').notNull(),
    source: text('source').notNull().default('initial'),
    unlockedAt: integer('unlocked_at').notNull(),
  },
  (t) => [uniqueIndex('idx_player_main_hero_forms_unique').on(t.playerId, t.formId)],
);

export const playerMainHeroSkills = sqliteTable(
  'player_main_hero_skills',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    skillId: text('skill_id').notNull(),
    source: text('source').notNull().default('initial'),
    unlockedAt: integer('unlocked_at').notNull(),
  },
  (t) => [uniqueIndex('idx_player_main_hero_skills_unique').on(t.playerId, t.skillId)],
);

/* -------------------------------------------------------------------------- */
/* Phase 9 Sprint 5: player_main_hero_talents / currencies & vip_claims       */
/* -------------------------------------------------------------------------- */
export const playerMainHeroTalents = sqliteTable(
  'player_main_hero_talents',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    formId: text('form_id').notNull(),
    stars: integer('stars').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [uniqueIndex('idx_player_main_hero_talents_unique').on(t.playerId, t.formId)],
);

export const playerMainHeroCurrencies = sqliteTable('player_main_hero_currencies', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  practice: integer('practice').notNull().default(200),
  divineSoul: integer('divine_soul').notNull().default(50),
  updatedAt: integer('updated_at').notNull(),
});

export const vipClaims = sqliteTable(
  'vip_claims',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    level: integer('level').notNull(),
    kind: text('kind').notNull(),
    claimDateKey: text('claim_date_key').notNull(),
    claimedAt: integer('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_vip_claims_unique').on(t.playerId, t.kind, t.claimDateKey),
    index('idx_vip_claims_player').on(t.playerId, t.claimedAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* Phase 9 WP14B: social, chat, event ledger and settlement                    */
/* -------------------------------------------------------------------------- */

export const p9Wp14bSocialProfiles = sqliteTable('p9_wp14b_social_profiles', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  reputation: integer('reputation').notNull().default(0),
  friendExp: integer('friend_exp').notNull().default(0),
  friendLotteryLevel: integer('friend_lottery_level').notNull().default(1),
  friendChestLevel: integer('friend_chest_level').notNull().default(1),
  totalCheckins: integer('total_checkins').notNull().default(0),
  onlineSecondsToday: integer('online_seconds_today').notNull().default(0),
  onlineDateKey: text('online_date_key').notNull().default(''),
  lastOnlineAt: integer('last_online_at').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const p9Wp14bFriendLinks = sqliteTable(
  'p9_wp14b_friend_links',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    targetId: text('target_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp14b_friend_links_unique').on(t.playerId, t.targetId, t.kind),
    index('idx_p9_wp14b_friend_links_target').on(t.targetId, t.kind),
  ],
);

export const p9Wp14bFriendDailyActions = sqliteTable(
  'p9_wp14b_friend_daily_actions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    targetId: text('target_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    periodKey: text('period_key').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp14b_friend_daily_unique').on(t.playerId, t.targetId, t.kind, t.periodKey),
    index('idx_p9_wp14b_friend_daily_player').on(t.playerId, t.periodKey),
  ],
);

export const p9Wp14bFlowerGifts = sqliteTable(
  'p9_wp14b_flower_gifts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    senderId: text('sender_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    targetId: text('target_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    count: integer('count').notNull(),
    reputation: integer('reputation').notNull(),
    friendship: integer('friendship').notNull(),
    periodKey: text('period_key').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('idx_p9_wp14b_flower_sender').on(t.senderId, t.createdAt),
    index('idx_p9_wp14b_flower_target').on(t.targetId, t.createdAt),
    index('idx_p9_wp14b_flower_period').on(t.senderId, t.periodKey),
  ],
);

export const p9Wp14bChatMessages = sqliteTable(
  'p9_wp14b_chat_messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    channel: text('channel').notNull(),
    senderId: text('sender_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    senderName: text('sender_name').notNull(),
    targetId: text('target_id').references(() => players.id, { onDelete: 'cascade' }),
    content: text('content').notNull(),
    emoteIdsJson: text('emote_ids_json').notNull().default('[]'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('idx_p9_wp14b_chat_channel_created').on(t.channel, t.createdAt),
    index('idx_p9_wp14b_chat_sender_created').on(t.senderId, t.createdAt),
    index('idx_p9_wp14b_chat_target_created').on(t.targetId, t.createdAt),
  ],
);

export const p9Wp14bChatReports = sqliteTable(
  'p9_wp14b_chat_reports',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    reporterId: text('reporter_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    targetId: text('target_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    messageId: integer('message_id'),
    reason: text('reason').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_p9_wp14b_chat_reports_target').on(t.targetId, t.createdAt)],
);

export const p9Wp14bEventClaims = sqliteTable(
  'p9_wp14b_event_claims',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    eventKey: text('event_key').notNull(),
    periodKey: text('period_key').notNull(),
    slotKey: text('slot_key').notNull(),
    sourceTable: text('source_table').notNull(),
    rawRewardsJson: text('raw_rewards_json').notNull(),
    appliedRewardsJson: text('applied_rewards_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp14b_event_claims_unique').on(t.playerId, t.eventKey, t.periodKey, t.slotKey),
    index('idx_p9_wp14b_event_claims_player').on(t.playerId, t.eventKey),
  ],
);

export const p9Wp14bRewardLedger = sqliteTable(
  'p9_wp14b_reward_ledger',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    claimKey: text('claim_key').notNull(),
    sourceKey: text('source_key').notNull(),
    rawRewardsJson: text('raw_rewards_json').notNull(),
    appliedRewardsJson: text('applied_rewards_json').notNull(),
    reputationDelta: integer('reputation_delta').notNull().default(0),
    friendExpDelta: integer('friend_exp_delta').notNull().default(0),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp14b_reward_ledger_unique').on(t.playerId, t.claimKey),
    index('idx_p9_wp14b_reward_ledger_source').on(t.playerId, t.sourceKey),
  ],
);

export const p9Wp14bRankMails = sqliteTable(
  'p9_wp14b_rank_mails',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    rankingType: integer('ranking_type').notNull(),
    rank: integer('rank').notNull(),
    award: integer('award').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    isRead: integer('is_read', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp14b_rank_mails_unique').on(t.playerId, t.dateKey, t.rankingType),
    index('idx_p9_wp14b_rank_mails_player').on(t.playerId, t.createdAt),
  ],
);

export type PlayerFragmentRow = typeof playerFragments.$inferSelect;
export type PlayerEquipmentRow = typeof playerEquipment.$inferSelect;
export type PlayerAmuletRow = typeof playerAmulets.$inferSelect;
export type PlayerWelfareRow = typeof playerWelfare.$inferSelect;
export type PlayerMazeRow = typeof playerMaze.$inferSelect;
export type PlayerYabiaoRow = typeof playerYabiao.$inferSelect;
export type ArenaNpcRankRow = typeof arenaNpcRanks.$inferSelect;
export type ArenaClaimRow = typeof arenaClaims.$inferSelect;
export type CdkCodeRow = typeof cdkCodes.$inferSelect;
export type NewCdkCodeRow = typeof cdkCodes.$inferInsert;
export type CdkRedemptionRow = typeof cdkRedemptions.$inferSelect;
export type NewCdkRedemptionRow = typeof cdkRedemptions.$inferInsert;
export type PlayerMainHeroFormRow = typeof playerMainHeroForms.$inferSelect;
export type PlayerMainHeroSkillRow = typeof playerMainHeroSkills.$inferSelect;
export type PlayerMainHeroTalentRow = typeof playerMainHeroTalents.$inferSelect;
export type PlayerMainHeroCurrencyRow = typeof playerMainHeroCurrencies.$inferSelect;
export type VipClaimRow = typeof vipClaims.$inferSelect;
export type P9Wp14bSocialProfileRow = typeof p9Wp14bSocialProfiles.$inferSelect;
export type P9Wp14bFriendLinkRow = typeof p9Wp14bFriendLinks.$inferSelect;
export type P9Wp14bChatMessageRow = typeof p9Wp14bChatMessages.$inferSelect;
export type P9Wp14bEventClaimRow = typeof p9Wp14bEventClaims.$inferSelect;
export type P9Wp14bRankMailRow = typeof p9Wp14bRankMails.$inferSelect;
