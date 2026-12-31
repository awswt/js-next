/**
 * Drizzle ORM 数据库 Schema（12 张核心表，Phase 2 权威持久化模型）。
 *
 * 约定：
 * - 时间戳统一为 Unix 毫秒整数；布尔值使用 integer(mode:'boolean')。
 * - 所有玩家附属表以 playerId 归属，并带联合索引/唯一约束避免脏数据。
 * - 九宫格阵位只使用 slot 0..8（slot = rank * 3 + lane，列名为 slot0..slot8）。
 */
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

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
    isBanned: integer('is_banned', { mode: 'boolean' }).notNull().default(false),
    bannedUntil: integer('banned_until'),
    banReason: text('ban_reason'),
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
  formationTemplateId: text('formation_template_id').notNull().default('1'),
  luoshuLevel: integer('luoshu_level').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

/* -------------------------------------------------------------------------- */
/* 5.1 formation_sets / formation_set_heroes（Phase 9.5 WP4 多套阵容）           */
/* -------------------------------------------------------------------------- */
export const formationSets = sqliteTable(
  'formation_sets',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    /** 原版 _character_formation_set.idset（每玩家从 1 递增） */
    idset: integer('idset').notNull(),
    name: text('name').notNull(),
    formationTemplateId: text('formation_template_id').notNull().default('1'),
    maincharArmyId: text('mainchar_army_id'),
    maincharSkillId: text('mainchar_skill_id'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_formation_sets_player_idset').on(t.playerId, t.idset),
    index('idx_formation_sets_player_active').on(t.playerId, t.isActive),
  ],
);

export const formationSetHeroes = sqliteTable(
  'formation_set_heroes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    setId: text('set_id')
      .notNull()
      .references(() => formationSets.id, { onDelete: 'cascade' }),
    heroId: text('hero_id')
      .notNull()
      .references(() => playerHeroes.id, { onDelete: 'cascade' }),
    /** 九宫格阵位 0..8（原版 _character_formation_set_general_location） */
    slot: integer('slot').notNull(),
    weaponEquipmentId: text('weapon_equipment_id'),
    armorEquipmentId: text('armor_equipment_id'),
    amuletInstanceId: text('amulet_instance_id'),
    artifactId: text('artifact_id'),
    godListSlotId: text('god_list_slot_id'),
    wp10EquipmentIdsJson: text('wp10_equipment_ids_json'),
    wp10AmuletId: text('wp10_amulet_id'),
    wp10ArtifactId: text('wp10_artifact_id'),
    wp10RuneIdsJson: text('wp10_rune_ids_json'),
    createdAt: integer('created_at').notNull(),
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
    firstClearRewardedAt: integer('first_clear_rewarded_at'),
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
export type FormationSetRow = typeof formationSets.$inferSelect;
export type NewFormationSetRow = typeof formationSets.$inferInsert;
export type FormationSetHeroRow = typeof formationSetHeroes.$inferSelect;
export type NewFormationSetHeroRow = typeof formationSetHeroes.$inferInsert;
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
  /** Wave R5：已点亮的最高星灵节点 id（0 未点亮；节点 id = 原版 star_techs 行 id 70/84/98…）。 */
  starTechLevel: integer('star_tech_level').notNull().default(0),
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
/* Phase 9.5 WP1/WP2: campaign parity claims & condition tracking             */
/* -------------------------------------------------------------------------- */
export const playerCampaignStarClaims = sqliteTable(
  'player_campaign_star_claims',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    awardId: text('award_id').notNull(),
    claimedAt: integer('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_campaign_star_claims_player_award').on(t.playerId, t.awardId),
    index('idx_campaign_star_claims_player_claimed').on(t.playerId, t.claimedAt),
  ],
);

export const playerCampaignChestClaims = sqliteTable(
  'player_campaign_chest_claims',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    chestId: text('chest_id').notNull(),
    claimedAt: integer('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_campaign_chest_claims_player_chest').on(t.playerId, t.chestId),
    index('idx_campaign_chest_claims_player_claimed').on(t.playerId, t.claimedAt),
  ],
);

export const playerCampaignBountyClaims = sqliteTable(
  'player_campaign_bounty_claims',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    bountyId: text('bounty_id').notNull(),
    claimedAt: integer('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_campaign_bounty_claims_player_bounty').on(t.playerId, t.bountyId),
    index('idx_campaign_bounty_claims_player_claimed').on(t.playerId, t.claimedAt),
  ],
);

export const playerCampaignConditionResults = sqliteTable(
  'player_campaign_condition_results',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    stageId: text('stage_id').notNull(),
    conditionId: text('condition_id').notNull(),
    met: integer('met', { mode: 'boolean' }).notNull().default(false),
    attempts: integer('attempts').notNull().default(0),
    firstMetAt: integer('first_met_at'),
    lastEvaluatedAt: integer('last_evaluated_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_campaign_condition_results_unique').on(t.playerId, t.stageId, t.conditionId),
    index('idx_campaign_condition_results_player_stage').on(t.playerId, t.stageId),
  ],
);
/* Phase 9.5 WP3: 原版灵兽系统（5 槽灵格 / 技能装配 / 龙珠特技 / 飞升）          */
/* -------------------------------------------------------------------------- */
export const playerSpiritState = sqliteTable('player_spirit_state', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  /** 当前出战灵兽形态（1..10，对应 spirit_beasts.id） */
  beastId: integer('beast_id').notNull().default(1),
  /** 已解锁的最高灵兽阶（1..10） */
  tier: integer('tier').notNull().default(1),
  level: integer('level').notNull().default(1),
  exp: integer('exp').notNull().default(0),
  /** 5 个技能槽各自的灵格等级（对应 _character_spirit.energy_level1..5） */
  energyLevelsJson: text('energy_levels_json').notNull().default('[1,1,1,1,1]'),
  /** 5 个技能槽装配的 spirit_skills.id（null 表示空槽） */
  equippedSkillsJson: text('equipped_skills_json').notNull().default('[2,3,null,null,null]'),
  /** 已拥有 / 已领悟的 spirit_skills.id 列表 */
  ownedSkillsJson: text('owned_skills_json').notNull().default('[1,2,3]'),
  /** 8 大灵兽特技进度：{ "1": { "exp": number, "level": number }, ... } */
  specsJson: text('specs_json').notNull().default('{}'),
  fruitTrainingCount: integer('fruit_training_count').notNull().default(0),
  goldTrainingCount: integer('gold_training_count').notNull().default(0),
  /** 龙仙界飞升副本已通关层数（0..25） */
  ascendStage: integer('ascend_stage').notNull().default(0),
  /** 仙果（普通培养消耗） */
  spiritFruit: integer('spirit_fruit').notNull().default(30),
  /** 金果（金币上供 / 高阶培养） */
  goldFruit: integer('gold_fruit').notNull().default(0),
  /** 龙灵（升级 5 槽灵格上限） */
  dragonSoul: integer('dragon_soul').notNull().default(2000),
  /** 5 色龙珠库存，index 0..4 对应 spirit_fruit_types 1..5 */
  fruitInventoryJson: text('fruit_inventory_json').notNull().default('[5,3,2,1,1]'),
  /** 蓝/紫/橙精魄库存：{ "75": count, "76": count, "77": count } */
  treasuresJson: text('treasures_json').notNull().default('{"75":5,"76":2,"77":1}'),
  /** 技能升级等级：{ "<spirit_skills.id>": 0..3 } */
  skillUpgradesJson: text('skill_upgrades_json').notNull().default('{}'),
  /** 龙仙界俸禄最近领取日（YYYY-MM-DD） */
  ascendSalaryDate: text('ascend_salary_date'),
  updatedAt: integer('updated_at').notNull(),
});
/* Phase 9.5 WP5/WP6: quests, activity, titles, mail and reward ledger        */
/* -------------------------------------------------------------------------- */

export const playerQuests = sqliteTable(
  'player_quests',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    questId: text('quest_id').notNull(),
    periodKey: text('period_key').notNull(),
    progress: integer('progress').notNull().default(0),
    claimedAt: integer('claimed_at'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_player_quests_unique').on(t.playerId, t.questId, t.periodKey),
    index('idx_player_quests_player_period').on(t.playerId, t.periodKey),
  ],
);

export const playerNewbieQuests = sqliteTable(
  'player_newbie_quests',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    questId: text('quest_id').notNull(),
    progress: integer('progress').notNull().default(0),
    claimedAt: integer('claimed_at'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_player_newbie_quests_unique').on(t.playerId, t.questId),
    index('idx_player_newbie_quests_player').on(t.playerId, t.updatedAt),
  ],
);

export const playerActivityEvents = sqliteTable(
  'player_activity_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    activityId: integer('activity_id').notNull(),
    periodKind: text('period_kind').notNull(),
    periodKey: text('period_key').notNull(),
    count: integer('count').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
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

export const playerActivityClaims = sqliteTable(
  'player_activity_claims',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    claimType: text('claim_type').notNull(),
    targetId: integer('target_id').notNull(),
    periodKey: text('period_key').notNull(),
    scoreSnapshot: integer('score_snapshot').notNull().default(0),
    rewardsJson: text('rewards_json').notNull(),
    claimedAt: integer('claimed_at').notNull(),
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

export const playerTitles = sqliteTable(
  'player_titles',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    titleId: integer('title_id').notNull(),
    claimedAt: integer('claimed_at').notNull(),
    equippedAt: integer('equipped_at'),
    isEquipped: integer('is_equipped', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    uniqueIndex('idx_player_titles_unique').on(t.playerId, t.titleId),
    index('idx_player_titles_equipped').on(t.playerId, t.isEquipped),
  ],
);

/* -------------------------------------------------------------------------- */
/* Phase 9.5 WP7: 多商店 / 兑换 / 天神赐宝 / 回购 / 仓库扩容 / VIP 权益         */
/* -------------------------------------------------------------------------- */

export const wp7PlayerCurrencies = sqliteTable(
  'wp7_player_currencies',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    currency: text('currency').notNull(),
    amount: integer('amount').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.currency] })],
);

export const wp7ShopPurchases = sqliteTable(
  'wp7_shop_purchases',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    requestId: text('request_id').notNull(),
    shopType: text('shop_type').notNull(),
    offerId: text('offer_id').notNull(),
    quantity: integer('quantity').notNull().default(1),
    costJson: text('cost_json').notNull().default('[]'),
    rewardsJson: text('rewards_json').notNull().default('[]'),
    resultJson: text('result_json').notNull().default('{}'),
    dateKey: text('date_key').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_wp7_purchases_player_request').on(t.playerId, t.requestId),
    index('idx_wp7_purchases_player_offer').on(t.playerId, t.shopType, t.offerId, t.dateKey),
  ],
);

export const wp7DailyCounters = sqliteTable(
  'wp7_daily_counters',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    counterKey: text('counter_key').notNull(),
    used: integer('used').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.dateKey, t.counterKey] })],
);

export const wp7MysteryShopState = sqliteTable('wp7_mystery_shop_state', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  dateKey: text('date_key').notNull(),
  refreshCount: integer('refresh_count').notNull().default(0),
  rollSeed: integer('roll_seed').notNull().default(0),
  specialDayOffset: integer('special_day_offset'),
  stockJson: text('stock_json').notNull().default('[]'),
  specialStockJson: text('special_stock_json').notNull().default('[]'),
  specialRollSeed: integer('special_roll_seed'),
  updatedAt: integer('updated_at').notNull(),
});

export const wp7Buyback = sqliteTable(
  'wp7_buyback',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    quantity: integer('quantity').notNull().default(1),
    paidCopper: integer('paid_copper').notNull().default(0),
    backPrice: integer('back_price').notNull().default(0),
    soldAt: integer('sold_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    boughtBackAt: integer('bought_back_at'),
  },
  (t) => [index('idx_wp7_buyback_player').on(t.playerId, t.boughtBackAt, t.expiresAt)],
);

export const rewardLedger = sqliteTable(
  'reward_ledger',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    sourceType: text('source_type').notNull(),
    sourceId: text('source_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_reward_ledger_idempotency').on(t.playerId, t.idempotencyKey),
    index('idx_reward_ledger_player_created').on(t.playerId, t.createdAt),
  ],
);

export const playerMails = sqliteTable(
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
    isRead: integer('is_read', { mode: 'boolean' }).notNull().default(false),
    isClaimed: integer('is_claimed', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at'),
    claimedAt: integer('claimed_at'),
    idempotencyKey: text('idempotency_key'),
  },
  (t) => [
    uniqueIndex('idx_player_mails_idempotency').on(t.playerId, t.idempotencyKey),
    index('idx_player_mails_player_created').on(t.playerId, t.createdAt),
    index('idx_player_mails_player_unread').on(t.playerId, t.isRead),
    index('idx_player_mails_expires').on(t.expiresAt),
  ],
);

export const wp7GodCollects = sqliteTable(
  'wp7_god_collects',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    requestId: text('request_id').notNull(),
    dateKey: text('date_key').notNull(),
    level: integer('level').notNull(),
    stone: integer('stone').notNull().default(0),
    bonusStone: integer('bonus_stone').notNull().default(0),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_wp7_god_collects_request').on(t.playerId, t.requestId),
    index('idx_wp7_god_collects_player_date').on(t.playerId, t.dateKey),
  ],
);

export const wp7Depot = sqliteTable('wp7_depot', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  purchasedTiers: integer('purchased_tiers').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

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
export type PlayerCampaignStarClaimRow = typeof playerCampaignStarClaims.$inferSelect;
export type NewPlayerCampaignStarClaimRow = typeof playerCampaignStarClaims.$inferInsert;
export type PlayerCampaignChestClaimRow = typeof playerCampaignChestClaims.$inferSelect;
export type NewPlayerCampaignChestClaimRow = typeof playerCampaignChestClaims.$inferInsert;
export type PlayerCampaignBountyClaimRow = typeof playerCampaignBountyClaims.$inferSelect;
export type NewPlayerCampaignBountyClaimRow = typeof playerCampaignBountyClaims.$inferInsert;
export type PlayerCampaignConditionResultRow = typeof playerCampaignConditionResults.$inferSelect;
export type NewPlayerCampaignConditionResultRow = typeof playerCampaignConditionResults.$inferInsert;
export type PlayerSpiritStateRow = typeof playerSpiritState.$inferSelect;
export type PlayerQuestRow = typeof playerQuests.$inferSelect;
export type NewPlayerQuestRow = typeof playerQuests.$inferInsert;
export type PlayerNewbieQuestRow = typeof playerNewbieQuests.$inferSelect;
export type NewPlayerNewbieQuestRow = typeof playerNewbieQuests.$inferInsert;
export type PlayerActivityEventRow = typeof playerActivityEvents.$inferSelect;
export type PlayerActivityClaimRow = typeof playerActivityClaims.$inferSelect;
export type PlayerTitleRow = typeof playerTitles.$inferSelect;
export type PlayerMailRow = typeof playerMails.$inferSelect;
export type NewPlayerMailRow = typeof playerMails.$inferInsert;
export type RewardLedgerRow = typeof rewardLedger.$inferSelect;
export type Wp7PlayerCurrencyRow = typeof wp7PlayerCurrencies.$inferSelect;
export type Wp7ShopPurchaseRow = typeof wp7ShopPurchases.$inferSelect;
export type NewWp7ShopPurchaseRow = typeof wp7ShopPurchases.$inferInsert;
export type Wp7DailyCounterRow = typeof wp7DailyCounters.$inferSelect;
export type Wp7MysteryShopStateRow = typeof wp7MysteryShopState.$inferSelect;
export type Wp7BuybackRow = typeof wp7Buyback.$inferSelect;
export type Wp7GodCollectRow = typeof wp7GodCollects.$inferSelect;
export type Wp7DepotRow = typeof wp7Depot.$inferSelect;

/* -------------------------------------------------------------------------- */
/* Phase 9 WP8: 将星录 / 神将录 / 名将升阶 / 神将星图 / 残卷抄录             */
/* -------------------------------------------------------------------------- */
export const playerGeneralBook = sqliteTable(
  'player_general_book',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    bookId: text('book_id').notNull(),
    deployedSlot: integer('deployed_slot'),
    acquiredAt: integer('acquired_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_general_book_player_book').on(t.playerId, t.bookId),
    index('idx_general_book_player_slot').on(t.playerId, t.deployedSlot),
  ],
);

export const playerGeneralStar = sqliteTable('player_general_star', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  starLevel: integer('star_level').notNull().default(0),
  starExp: integer('star_exp').notNull().default(0),
  dailyDateKey: text('daily_date_key').notNull().default(''),
  dailyUsed: integer('daily_used').notNull().default(0),
  refreshUsed: integer('refresh_used').notNull().default(0),
  poolJson: text('pool_json').notNull().default('[]'),
  selectedPoolId: text('selected_pool_id'),
  activeChallengeJson: text('active_challenge_json').notNull().default('null'),
  updatedAt: integer('updated_at').notNull(),
});

export const playerShengjieCards = sqliteTable(
  'player_shengjie_cards',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    templateId: text('template_id').notNull(),
    upgradeId: integer('upgrade_id').notNull(),
    source: text('source').notNull().default('free'),
    acquiredDateKey: text('acquired_date_key').notNull().default(''),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_shengjie_cards_player_instance').on(t.playerId, t.id),
    index('idx_shengjie_cards_player_template').on(t.playerId, t.templateId),
    index('idx_shengjie_cards_player_date').on(t.playerId, t.acquiredDateKey),
  ],
);

export const playerDivineGeneral = sqliteTable('player_divine_general', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  level: integer('level').notNull().default(1),
  exp: integer('exp').notNull().default(0),
  skillPoints: integer('skill_points').notNull().default(0),
  soul: integer('soul').notNull().default(0),
  ownedNodesJson: text('owned_nodes_json').notNull().default('[]'),
  completedQuestsJson: text('completed_quests_json').notNull().default('{}'),
  lastResetDate: text('last_reset_date').notNull().default(''),
  updatedAt: integer('updated_at').notNull(),
});

export const playerGeneralUpgrades = sqliteTable(
  'player_general_upgrades',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    generalId: text('general_id').notNull(),
    level: integer('level').notNull().default(1),
    exp: integer('exp').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [uniqueIndex('idx_general_upgrades_player_general').on(t.playerId, t.generalId)],
);

export const playerBookCopy = sqliteTable('player_book_copy', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  dateKey: text('date_key').notNull().default(''),
  freeUsed: integer('free_used').notNull().default(0),
  lastFreeAt: integer('last_free_at'),
  queueJson: text('queue_json').notNull().default('[]'),
  scrolls: integer('scrolls').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

export type PlayerGeneralBookRow = typeof playerGeneralBook.$inferSelect;
export type PlayerGeneralStarRow = typeof playerGeneralStar.$inferSelect;
export type PlayerShengjieCardRow = typeof playerShengjieCards.$inferSelect;
export type PlayerDivineGeneralRow = typeof playerDivineGeneral.$inferSelect;
export type PlayerGeneralUpgradeRow = typeof playerGeneralUpgrades.$inferSelect;
export type PlayerBookCopyRow = typeof playerBookCopy.$inferSelect;

/* -------------------------------------------------------------------------- */
/* Phase 9.5 WP11: 高阶 PVE 副本群状态（p9_wp11_*）                             */
/* -------------------------------------------------------------------------- */
export const p9Wp11Daily = sqliteTable(
  'p9_wp11_daily',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    dateKey: text('date_key').notNull(),
    attemptsUsed: integer('attempts_used').notNull().default(0),
    sweepUsed: integer('sweep_used').notNull().default(0),
    extraJson: text('extra_json').notNull().default('{}'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.mode, t.dateKey] }),
    index('idx_p9_wp11_daily_player').on(t.playerId, t.mode),
  ],
);

export const p9Wp11Progress = sqliteTable(
  'p9_wp11_progress',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    targetKey: text('target_key').notNull(),
    cleared: integer('cleared').notNull().default(0),
    clears: integer('clears').notNull().default(0),
    bestScore: integer('best_score').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp11_progress_unique').on(t.playerId, t.mode, t.targetKey),
    index('idx_p9_wp11_progress_player').on(t.playerId, t.mode),
  ],
);

export const p9Wp11Claims = sqliteTable(
  'p9_wp11_claims',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    claimKey: text('claim_key').notNull(),
    claimedAt: integer('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp11_claims_unique').on(t.playerId, t.mode, t.claimKey),
    index('idx_p9_wp11_claims_player').on(t.playerId, t.mode),
  ],
);

export const p9Wp11ModeState = sqliteTable(
  'p9_wp11_mode_state',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    stateJson: text('state_json').notNull().default('{}'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.mode] })],
);

export type P9Wp11DailyRow = typeof p9Wp11Daily.$inferSelect;
export type P9Wp11ProgressRow = typeof p9Wp11Progress.$inferSelect;
export type P9Wp11ClaimRow = typeof p9Wp11Claims.$inferSelect;
export type P9Wp11ModeStateRow = typeof p9Wp11ModeState.$inferSelect;

/* -------------------------------------------------------------------------- */
/* Phase 9.5 WP12: p9_wp12_* 内容与主城经营（11 张表）                          */
/* -------------------------------------------------------------------------- */
export const p9Wp12CodexPieces = sqliteTable(
  'p9_wp12_codex_pieces',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    templateId: integer('template_id').notNull(),
    pieces: integer('pieces').notNull().default(0),
    unlocked: integer('unlocked', { mode: 'boolean' }).notNull().default(false),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.templateId] })],
);

export const p9Wp12CodexClaims = sqliteTable(
  'p9_wp12_codex_claims',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    rewardId: integer('reward_id').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    claimedAt: integer('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp12_codex_claims_unique').on(t.playerId, t.rewardId),
    index('idx_p9_wp12_codex_claims_player').on(t.playerId, t.claimedAt),
  ],
);

export const p9Wp12TipSeen = sqliteTable(
  'p9_wp12_tip_seen',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    tipId: integer('tip_id').notNull(),
    seenAt: integer('seen_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.tipId] })],
);

export const p9Wp12StoryProgress = sqliteTable(
  'p9_wp12_story_progress',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    triggerType: text('trigger_type').notNull(),
    triggerKey: text('trigger_key').notNull(),
    count: integer('count').notNull().default(0),
    lastTriggeredAt: integer('last_triggered_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp12_story_progress_unique').on(t.playerId, t.triggerType, t.triggerKey),
    index('idx_p9_wp12_story_progress_player').on(t.playerId, t.lastTriggeredAt),
  ],
);

export const p9Wp12StoryUnlocks = sqliteTable(
  'p9_wp12_story_unlocks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    scenarioId: integer('scenario_id').notNull(),
    sectionId: integer('section_id').notNull().default(0),
    triggerType: text('trigger_type').notNull(),
    triggerKey: text('trigger_key').notNull(),
    unlockedAt: integer('unlocked_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp12_story_unlocks_unique').on(t.playerId, t.scenarioId, t.sectionId),
    index('idx_p9_wp12_story_unlocks_player').on(t.playerId, t.unlockedAt),
  ],
);

export const p9Wp12CityAreas = sqliteTable(
  'p9_wp12_city_areas',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    areaId: integer('area_id').notNull(),
    unlockedAt: integer('unlocked_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.areaId] })],
);

export const p9Wp12CityBuildings = sqliteTable(
  'p9_wp12_city_buildings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    buildingId: integer('building_id').notNull(),
    areaId: integer('area_id').notNull(),
    level: integer('level').notNull().default(1),
    lastProducedAt: integer('last_produced_at').notNull().default(0),
    lastHarvestAt: integer('last_harvest_at').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp12_city_buildings_unique').on(t.playerId, t.buildingId, t.areaId),
    index('idx_p9_wp12_city_buildings_player').on(t.playerId, t.updatedAt),
  ],
);

export const p9Wp12CityEvents = sqliteTable(
  'p9_wp12_city_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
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
    startedAt: integer('started_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    completedAt: integer('completed_at'),
  },
  (t) => [
    index('idx_p9_wp12_city_events_player_status').on(t.playerId, t.status),
    index('idx_p9_wp12_city_events_player_started').on(t.playerId, t.startedAt),
  ],
);

export const p9Wp12PatrolSessions = sqliteTable(
  'p9_wp12_patrol_sessions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    eventId: integer('event_id').notNull(),
    status: text('status').notNull().default('ACTIVE'),
    choice: integer('choice'),
    rewardKind: text('reward_kind'),
    rewardAmount: integer('reward_amount'),
    startedAt: integer('started_at').notNull(),
    resolvedAt: integer('resolved_at'),
  },
  (t) => [
    index('idx_p9_wp12_patrol_player_status').on(t.playerId, t.status),
    index('idx_p9_wp12_patrol_player_started').on(t.playerId, t.startedAt),
  ],
);

export const p9Wp12FlipState = sqliteTable(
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
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.dateKey] })],
);

export const p9Wp12FriendInteractions = sqliteTable(
  'p9_wp12_friend_interactions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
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
    createdAt: integer('created_at').notNull(),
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

export type P9Wp12CodexPieceRow = typeof p9Wp12CodexPieces.$inferSelect;
export type P9Wp12CodexClaimRow = typeof p9Wp12CodexClaims.$inferSelect;
export type P9Wp12TipSeenRow = typeof p9Wp12TipSeen.$inferSelect;
export type P9Wp12StoryProgressRow = typeof p9Wp12StoryProgress.$inferSelect;
export type P9Wp12StoryUnlockRow = typeof p9Wp12StoryUnlocks.$inferSelect;
export type P9Wp12CityAreaRow = typeof p9Wp12CityAreas.$inferSelect;
export type P9Wp12CityBuildingRow = typeof p9Wp12CityBuildings.$inferSelect;
export type P9Wp12CityEventRow = typeof p9Wp12CityEvents.$inferSelect;
export type P9Wp12PatrolSessionRow = typeof p9Wp12PatrolSessions.$inferSelect;
export type P9Wp12FlipStateRow = typeof p9Wp12FlipState.$inferSelect;
export type P9Wp12FriendInteractionRow = typeof p9Wp12FriendInteractions.$inferSelect;

/* -------------------------------------------------------------------------- */
/* Phase 9.5 WP15: protocol-only social / duels / statues / report sharing    */
/* -------------------------------------------------------------------------- */
export const p9Wp15Profiles = sqliteTable('p9_wp15_profiles', {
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
  updatedAt: integer('updated_at').notNull(),
});

export const p9Wp15Duels = sqliteTable(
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
    seed: integer('seed'),
    winnerSide: text('winner_side'),
    reportJson: text('report_json'),
    challengerReplayId: text('challenger_replay_id'),
    targetReplayId: text('target_replay_id'),
    rewardsJson: text('rewards_json').notNull().default('[]'),
    requestId: text('request_id'),
    statusReason: text('status_reason'),
    repostCount: integer('repost_count').notNull().default(0),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    acceptedAt: integer('accepted_at'),
    finishedAt: integer('finished_at'),
  },
  (t) => [
    uniqueIndex('idx_wp15_duels_challenger_request').on(t.challengerId, t.requestId),
    index('idx_wp15_duels_challenger_created').on(t.challengerId, t.createdAt),
    index('idx_wp15_duels_target_created').on(t.targetId, t.createdAt),
    index('idx_wp15_duels_status_expires').on(t.status, t.expiresAt),
  ],
);

export const p9Wp15PresetMatches = sqliteTable(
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
    hostDice: integer('host_dice'),
    guestDice: integer('guest_dice'),
    firstMover: text('first_mover'),
    seed: integer('seed'),
    winnerSide: text('winner_side'),
    reportJson: text('report_json'),
    hostReplayId: text('host_replay_id'),
    guestReplayId: text('guest_replay_id'),
    hostRewardsJson: text('host_rewards_json').notNull().default('[]'),
    guestRewardsJson: text('guest_rewards_json').notNull().default('[]'),
    hostRequestId: text('host_request_id'),
    guestRequestId: text('guest_request_id'),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    finishedAt: integer('finished_at'),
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

export const p9Wp15StatueWorship = sqliteTable(
  'p9_wp15_statue_worship',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    cycleKey: text('cycle_key').notNull(),
    statueId: text('statue_id').notNull(),
    buildingId: integer('building_id').notNull(),
    mode: text('mode').notNull(),
    rewardJson: text('reward_json').notNull(),
    playerDaySeq: integer('player_day_seq').notNull(),
    statueCycleSeq: integer('statue_cycle_seq').notNull(),
    requestId: text('request_id').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_wp15_worship_player_request').on(t.playerId, t.requestId),
    uniqueIndex('idx_wp15_worship_player_cycle_seq').on(t.playerId, t.cycleKey, t.playerDaySeq),
    uniqueIndex('idx_wp15_worship_statue_cycle_seq').on(t.cycleKey, t.statueId, t.statueCycleSeq),
    index('idx_wp15_worship_player_cycle').on(t.playerId, t.cycleKey),
    index('idx_wp15_worship_statue_cycle').on(t.cycleKey, t.statueId),
  ],
);

export const p9Wp15ReportLinks = sqliteTable(
  'p9_wp15_report_links',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    reportId: text('report_id')
      .notNull()
      .references(() => battleReplays.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    favorite: integer('favorite', { mode: 'boolean' }).notNull().default(false),
    visibility: text('visibility').notNull().default('PRIVATE'),
    shareToken: text('share_token'),
    shareExpiresAt: integer('share_expires_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_wp15_report_links_report_player').on(t.reportId, t.playerId),
    uniqueIndex('idx_wp15_report_links_share_token').on(t.shareToken),
    index('idx_wp15_report_links_player_favorite').on(t.playerId, t.favorite),
    index('idx_wp15_report_links_visibility_expires').on(t.visibility, t.shareExpiresAt),
  ],
);

export type P9Wp15ProfileRow = typeof p9Wp15Profiles.$inferSelect;
export type P9Wp15DuelRow = typeof p9Wp15Duels.$inferSelect;
export type P9Wp15PresetMatchRow = typeof p9Wp15PresetMatches.$inferSelect;
export type P9Wp15StatueWorshipRow = typeof p9Wp15StatueWorship.$inferSelect;
export type P9Wp15ReportLinkRow = typeof p9Wp15ReportLinks.$inferSelect;

/* -------------------------------------------------------------------------- */
/* Phase 9.5 WP13: 同盟 / 国战 / 天梯 / 多人跨服（统一 p9_wp13_ 前缀）          */
/* -------------------------------------------------------------------------- */

export const p9Wp13Guilds = sqliteTable(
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
    level: integer('level').notNull().default(1),
    exp: integer('exp').notNull().default(0),
    contribution: integer('contribution').notNull().default(0),
    reputation: integer('reputation').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp13_guilds_name_key').on(t.nameKey),
    index('idx_p9_wp13_guilds_ranking').on(t.level, t.exp, t.reputation),
  ],
);

export const p9Wp13GuildMembers = sqliteTable(
  'p9_wp13_guild_members',
  {
    guildId: text('guild_id')
      .notNull()
      .references(() => p9Wp13Guilds.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('MEMBER'),
    contribution: integer('contribution').notNull().default(0),
    donationsToday: integer('donations_today').notNull().default(0),
    lastDonateDate: text('last_donate_date'),
    joinedAt: integer('joined_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.playerId] }),
    uniqueIndex('idx_p9_wp13_guild_members_player').on(t.playerId),
    index('idx_p9_wp13_guild_members_guild').on(t.guildId, t.role),
  ],
);

export const p9Wp13GuildApplications = sqliteTable(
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
    createdAt: integer('created_at').notNull(),
    resolvedAt: integer('resolved_at'),
  },
  (t) => [
    uniqueIndex('idx_p9_wp13_guild_apps_guild_player').on(t.guildId, t.playerId),
    index('idx_p9_wp13_guild_apps_status').on(t.guildId, t.status),
  ],
);

export const p9Wp13GuildTechs = sqliteTable(
  'p9_wp13_guild_techs',
  {
    guildId: text('guild_id')
      .notNull()
      .references(() => p9Wp13Guilds.id, { onDelete: 'cascade' }),
    techId: integer('tech_id').notNull(),
    level: integer('level').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.techId] })],
);

export const p9Wp13GuildDonations = sqliteTable(
  'p9_wp13_guild_donations',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    guildId: text('guild_id')
      .notNull()
      .references(() => p9Wp13Guilds.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    resource: text('resource').notNull(),
    amount: integer('amount').notNull(),
    contribution: integer('contribution').notNull(),
    guildExp: integer('guild_exp').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('idx_p9_wp13_guild_donations_player').on(t.playerId, t.createdAt),
    index('idx_p9_wp13_guild_donations_guild').on(t.guildId, t.createdAt),
  ],
);

export const p9Wp13ClaimLedger = sqliteTable(
  'p9_wp13_claim_ledger',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    claimType: text('claim_type').notNull(),
    claimKey: text('claim_key').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp13_claims_unique').on(t.playerId, t.claimType, t.claimKey),
    index('idx_p9_wp13_claims_player').on(t.playerId, t.createdAt),
  ],
);

export const p9Wp13NationCities = sqliteTable('p9_wp13_nation_cities', {
  cityId: integer('city_id').primaryKey(),
  mapId: integer('map_id').notNull(),
  ownerGuildId: text('owner_guild_id'),
  ownerPlayerId: text('owner_player_id'),
  defenseCurrent: integer('defense_current').notNull().default(0),
  garrison: integer('garrison').notNull().default(0),
  captureCount: integer('capture_count').notNull().default(0),
  capturedAt: integer('captured_at'),
  updatedAt: integer('updated_at').notNull(),
});

export const p9Wp13NationParticipants = sqliteTable(
  'p9_wp13_nation_participants',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seasonKey: text('season_key').notNull(),
    contribution: integer('contribution').notNull().default(0),
    reputation: integer('reputation').notNull().default(0),
    wins: integer('wins').notNull().default(0),
    losses: integer('losses').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.seasonKey] }),
    index('idx_p9_wp13_nation_participants_season').on(t.seasonKey, t.contribution),
  ],
);

export const p9Wp13NationMarches = sqliteTable(
  'p9_wp13_nation_marches',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    guildId: text('guild_id'),
    cityId: integer('city_id').notNull(),
    fromCityId: integer('from_city_id'),
    seed: integer('seed').notNull(),
    won: integer('won', { mode: 'boolean' }).notNull(),
    attackPower: integer('attack_power').notNull(),
    defensePower: integer('defense_power').notNull(),
    contribution: integer('contribution').notNull().default(0),
    rewardsJson: text('rewards_json').notNull(),
    requestId: text('request_id'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp13_marches_player_request').on(t.playerId, t.requestId),
    index('idx_p9_wp13_marches_city').on(t.cityId, t.createdAt),
  ],
);

export const p9Wp13LadderProfiles = sqliteTable(
  'p9_wp13_ladder_profiles',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seasonKey: text('season_key').notNull(),
    score: integer('score').notNull().default(1000),
    wins: integer('wins').notNull().default(0),
    losses: integer('losses').notNull().default(0),
    streak: integer('streak').notNull().default(0),
    bestStreak: integer('best_streak').notNull().default(0),
    matchesToday: integer('matches_today').notNull().default(0),
    lastMatchDate: text('last_match_date'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.seasonKey] }),
    index('idx_p9_wp13_ladder_score').on(t.seasonKey, t.score),
  ],
);

export const p9Wp13LadderMatches = sqliteTable(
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
    seed: integer('seed').notNull(),
    won: integer('won', { mode: 'boolean' }).notNull(),
    scoreBefore: integer('score_before').notNull(),
    scoreAfter: integer('score_after').notNull(),
    scoreDelta: integer('score_delta').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    requestId: text('request_id'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p9_wp13_ladder_matches_request').on(t.playerId, t.requestId)],
);

export const p9Wp13BrawlProfiles = sqliteTable(
  'p9_wp13_brawl_profiles',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    roundNo: integer('round_no').notNull().default(0),
    wins: integer('wins').notNull().default(0),
    streak: integer('streak').notNull().default(0),
    bestStreak: integer('best_streak').notNull().default(0),
    score: integer('score').notNull().default(0),
    heartenLevel: integer('hearten_level').notNull().default(0),
    active: integer('active', { mode: 'boolean' }).notNull().default(false),
    winClaimed: integer('win_claimed', { mode: 'boolean' }).notNull().default(false),
    streakClaimed: integer('streak_claimed', { mode: 'boolean' }).notNull().default(false),
    rankClaimed: integer('rank_claimed', { mode: 'boolean' }).notNull().default(false),
    lastRoundAt: integer('last_round_at'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.dateKey] })],
);

export const p9Wp13AssaultProfiles = sqliteTable(
  'p9_wp13_assault_profiles',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seasonKey: text('season_key').notNull(),
    maxLevel: integer('max_level').notNull().default(1),
    score: integer('score').notNull().default(0),
    stamina: integer('stamina').notNull().default(200),
    doubleRemaining: integer('double_remaining').notNull().default(0),
    battlesToday: integer('battles_today').notNull().default(0),
    lastResetDate: text('last_reset_date'),
    claimedDailyDate: text('claimed_daily_date'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.seasonKey] })],
);

export const p9Wp13AssaultBattles = sqliteTable(
  'p9_wp13_assault_battles',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seasonKey: text('season_key').notNull(),
    level: integer('level').notNull(),
    boss: integer('boss', { mode: 'boolean' }).notNull().default(false),
    seed: integer('seed').notNull(),
    scoreGained: integer('score_gained').notNull(),
    doubled: integer('doubled', { mode: 'boolean' }).notNull().default(false),
    rewardsJson: text('rewards_json').notNull(),
    requestId: text('request_id'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p9_wp13_assault_battles_request').on(t.playerId, t.requestId)],
);

export const p9Wp13PointRaceProfiles = sqliteTable(
  'p9_wp13_pointrace_profiles',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seasonKey: text('season_key').notNull(),
    points: integer('points').notNull().default(0),
    wins: integer('wins').notNull().default(0),
    losses: integer('losses').notNull().default(0),
    fightsToday: integer('fights_today').notNull().default(0),
    refreshUsed: integer('refresh_used').notNull().default(0),
    claimedLevel: integer('claimed_level').notNull().default(0),
    lastFightDate: text('last_fight_date'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.seasonKey] })],
);

export const p9Wp13PointRaceMatches = sqliteTable(
  'p9_wp13_pointrace_matches',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seasonKey: text('season_key').notNull(),
    opponentId: text('opponent_id').notNull(),
    opponentName: text('opponent_name').notNull(),
    seed: integer('seed').notNull(),
    won: integer('won', { mode: 'boolean' }).notNull(),
    pointsDelta: integer('points_delta').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    requestId: text('request_id'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p9_wp13_pointrace_matches_request').on(t.playerId, t.requestId)],
);

export const p9Wp13RescueProfiles = sqliteTable(
  'p9_wp13_rescue_profiles',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    tokensJson: text('tokens_json').notNull().default('{"green":0,"blue":0,"purple":0,"orange":0}'),
    clearedJson: text('cleared_json').notNull().default('[]'),
    claimedDaily: integer('claimed_daily', { mode: 'boolean' }).notNull().default(false),
    refreshFreeUsed: integer('refresh_free_used').notNull().default(0),
    refightFreeUsed: integer('refight_free_used').notNull().default(0),
    bonusJson: text('bonus_json').notNull().default('{}'),
    exchangeCountsJson: text('exchange_counts_json').notNull().default('{}'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.dateKey] })],
);

export const p9Wp13RescuePurchases = sqliteTable(
  'p9_wp13_rescue_purchases',
  {
    playerId: text('player_id').notNull(),
    periodKey: text('period_key').notNull(),
    itemId: integer('item_id').notNull(),
    count: integer('count').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.periodKey, t.itemId] })],
);

export const p9Wp13RescueProgress = sqliteTable('p9_wp13_rescue_progress', {
  playerId: text('player_id').primaryKey().notNull(),
  eventDay: integer('event_day').notNull().default(1),
  lastDateKey: text('last_date_key').notNull().default(''),
  updatedAt: integer('updated_at').notNull(),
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
export const wp14aGodListState = sqliteTable('p9_wp14a_god_list_state', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  slotLevelsJson: text('slot_levels_json').notNull().default('{}'),
  slotEquipsJson: text('slot_equips_json').notNull().default('{}'),
  updatedAt: integer('updated_at').notNull(),
});

export const wp14aGodAchievementClaims = sqliteTable(
  'p9_wp14a_god_achievement_claims',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    achievementId: integer('achievement_id').notNull(),
    claimedAt: integer('claimed_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_p9_wp14a_god_claims_unique').on(t.playerId, t.achievementId),
  ],
);

export const wp14aWorldCityState = sqliteTable(
  'p9_wp14a_world_city_state',
  {
    cityId: integer('city_id').primaryKey(),
    ownerPlayerId: text('owner_player_id').references(() => players.id, { onDelete: 'set null' }),
    ownerName: text('owner_name'),
    occupiedAt: integer('occupied_at'),
    prosperity: integer('prosperity').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('idx_p9_wp14a_world_city_owner').on(t.ownerPlayerId)],
);

export const wp14aWorldResourceState = sqliteTable(
  'p9_wp14a_world_resource_state',
  {
    resourceId: integer('resource_id').primaryKey(),
    ownerPlayerId: text('owner_player_id').references(() => players.id, { onDelete: 'set null' }),
    ownerName: text('owner_name'),
    occupiedAt: integer('occupied_at'),
    lastCollectAt: integer('last_collect_at'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('idx_p9_wp14a_world_resource_owner').on(t.ownerPlayerId)],
);

export const wp14aWorldDaily = sqliteTable(
  'p9_wp14a_world_daily',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    patrolCount: integer('patrol_count').notNull().default(0),
    occupyCount: integer('occupy_count').notNull().default(0),
    plunderCount: integer('plunder_count').notNull().default(0),
    resourceOccupyCount: integer('resource_occupy_count').notNull().default(0),
    resourceCollectCount: integer('resource_collect_count').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p9_wp14a_world_daily_unique').on(t.playerId, t.dateKey)],
);

export const wp14aConvoyState = sqliteTable('p9_wp14a_convoy_state', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  lastResetDate: text('last_reset_date'),
  status: text('status').notNull().default('IDLE'),
  runId: text('run_id'),
  quality: integer('quality').notNull().default(1),
  routeSegment: integer('route_segment').notNull().default(0),
  totalSegments: integer('total_segments').notNull().default(16),
  auto: integer('auto', { mode: 'boolean' }).notNull().default(false),
  guarded: integer('guarded', { mode: 'boolean' }).notNull().default(false),
  startedAt: integer('started_at'),
  endsAt: integer('ends_at'),
  cargoCopper: integer('cargo_copper').notNull().default(0),
  baseReward: integer('base_reward').notNull().default(0),
  dailyStarts: integer('daily_starts').notNull().default(0),
  dailyRaidsDone: integer('daily_raids_done').notNull().default(0),
  dailyRaidsReceived: integer('daily_raids_received').notNull().default(0),
  totalRuns: integer('total_runs').notNull().default(0),
  totalCargoEarned: integer('total_cargo_earned').notNull().default(0),
  lastRefreshAt: integer('last_refresh_at'),
  protectUntil: integer('protect_until'),
  attackCdUntil: integer('attack_cd_until'),
  defenseCdUntil: integer('defense_cd_until'),
  updatedAt: integer('updated_at').notNull(),
});

export const wp14aConvoyClaims = sqliteTable(
  'p9_wp14a_convoy_claims',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    runId: text('run_id').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    claimedAt: integer('claimed_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p9_wp14a_convoy_claims_unique').on(t.playerId, t.runId)],
);

export const wp14aConvoyRankClaims = sqliteTable(
  'p9_wp14a_convoy_rank_claims',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    rank: integer('rank').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    claimedAt: integer('claimed_at').notNull(),
  },
  (t) => [uniqueIndex('idx_p9_wp14a_convoy_rank_claims_unique').on(t.playerId, t.dateKey)],
);

export const wp14aBattleReports = sqliteTable(
  'p9_wp14a_battle_reports',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    attackerPlayerId: text('attacker_player_id').notNull(),
    defenderPlayerId: text('defender_player_id'),
    targetId: text('target_id').notNull(),
    attackerWon: integer('attacker_won', { mode: 'boolean' }).notNull(),
    seed: integer('seed').notNull(),
    rewardsJson: text('rewards_json').notNull().default('[]'),
    reportJson: text('report_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('idx_p9_wp14a_reports_attacker').on(t.attackerPlayerId, t.createdAt),
    index('idx_p9_wp14a_reports_defender').on(t.defenderPlayerId, t.createdAt),
  ],
);

export type Wp14aGodListStateRow = typeof wp14aGodListState.$inferSelect;
export type Wp14aGodAchievementClaimRow = typeof wp14aGodAchievementClaims.$inferSelect;
export type Wp14aWorldCityStateRow = typeof wp14aWorldCityState.$inferSelect;
export type Wp14aWorldResourceStateRow = typeof wp14aWorldResourceState.$inferSelect;
export type Wp14aWorldDailyRow = typeof wp14aWorldDaily.$inferSelect;
export type Wp14aConvoyStateRow = typeof wp14aConvoyState.$inferSelect;
export type Wp14aConvoyClaimRow = typeof wp14aConvoyClaims.$inferSelect;
export type Wp14aConvoyRankClaimRow = typeof wp14aConvoyRankClaims.$inferSelect;
export type Wp14aBattleReportRow = typeof wp14aBattleReports.$inferSelect;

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

export type P9Wp14bSocialProfileRow = typeof p9Wp14bSocialProfiles.$inferSelect;
export type P9Wp14bFriendLinkRow = typeof p9Wp14bFriendLinks.$inferSelect;
export type P9Wp14bChatMessageRow = typeof p9Wp14bChatMessages.$inferSelect;
export type P9Wp14bEventClaimRow = typeof p9Wp14bEventClaims.$inferSelect;
export type P9Wp14bRankMailRow = typeof p9Wp14bRankMails.$inferSelect;

/* -------------------------------------------------------------------------- */
/* Phase 9.7: limited events, payment intent, and live-ops ledgers             */
/* -------------------------------------------------------------------------- */

export const p97PaymentOrderIntents = sqliteTable(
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
    fulfilledAt: integer('fulfilled_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p97_payment_orders_player_idem').on(table.playerId, table.idempotencyKey),
    index('idx_p97_payment_orders_player_created').on(table.playerId, table.createdAt),
    index('idx_p97_payment_orders_status').on(table.status),
  ],
);

export const p97EventWindowOverrides = sqliteTable('event_window_overrides', {
  eventKey: text('event_key').primaryKey(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  startsAt: integer('starts_at'),
  endsAt: integer('ends_at'),
  waveId: text('wave_id'),
  updatedAt: integer('updated_at').notNull(),
});

export const p97PlayerRechargeLedger = sqliteTable(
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
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p97_recharge_player_idem').on(table.playerId, table.idempotencyKey),
    index('idx_p97_recharge_player_created').on(table.playerId, table.createdAt),
    index('idx_p97_recharge_source').on(table.source),
  ],
);

export const p97PlayerLimitedShopPurchases = sqliteTable(
  'player_limited_shop_purchases',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    shopLimitId: integer('shop_limit_id').notNull(),
    itemId: integer('item_id').notNull(),
    requestId: text('request_id').notNull(),
    pricePaid: integer('price_paid').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    resultJson: text('result_json').notNull(),
    purchasedAt: integer('purchased_at').notNull(),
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

export const p97PlayerConsumeLedger = sqliteTable(
  'player_consume_ledger',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    spendKind: text('spend_kind').notNull(),
    productKind: text('product_kind').notNull().default('consume'),
    productRefId: text('product_ref_id').notNull().default(''),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p97_consume_ledger_player_idem').on(table.playerId, table.idempotencyKey),
    index('idx_p97_consume_ledger_player_created').on(table.playerId, table.createdAt),
  ],
);

export const p97PlayerFundState = sqliteTable(
  'player_fund_state',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    fundId: integer('fund_id').notNull(),
    activatedByOrderId: text('activated_by_order_id'),
    source: text('source').notNull(),
    purchasedAt: integer('purchased_at').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p97_fund_state_player_fund').on(table.playerId, table.fundId),
    index('idx_p97_fund_state_player').on(table.playerId),
  ],
);

export const p97PlayerEventTierClaims = sqliteTable(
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
    createdAt: integer('created_at').notNull(),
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

export const p97GrouponPools = sqliteTable(
  'groupon_pools',
  {
    id: text('id').primaryKey(),
    grouponType: integer('groupon_type').notNull(),
    periodKey: text('period_key').notNull(),
    participantCount: integer('participant_count').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p97_groupon_pool_type_period').on(table.grouponType, table.periodKey),
    index('idx_p97_groupon_pool_period').on(table.periodKey),
  ],
);

/* -------------------------------------------------------------------------- */
/* Phase 10 WP25: 运维审计日志、系统公告、通用运营热配置                         */
/* -------------------------------------------------------------------------- */
export const adminAuditLogs = sqliteTable(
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
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('idx_admin_audit_created_at').on(table.createdAt),
    index('idx_admin_audit_action').on(table.action, table.createdAt),
    index('idx_admin_audit_target').on(table.targetType, table.targetId),
  ],
);

export const systemAnnouncements = sqliteTable(
  'system_announcements',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    content: text('content').notNull(),
    severity: text('severity').notNull().default('info'),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    startsAt: integer('starts_at'),
    expiresAt: integer('expires_at'),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [index('idx_announcements_active').on(table.enabled, table.startsAt, table.expiresAt)],
);

export const opsRuntimeConfigs = sqliteTable('ops_runtime_configs', {
  configKey: text('config_key').primaryKey(),
  configJson: text('config_json').notNull(),
  version: integer('version').notNull().default(1),
  updatedBy: text('updated_by').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/* -------------------------------------------------------------------------- */
/* Phase 10 WP30: 内置横屏玩家商城                                              */
/* -------------------------------------------------------------------------- */
export const playerMallPurchases = sqliteTable(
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
    totalCost: integer('total_cost').notNull(),
    rewardsJson: text('rewards_json').notNull(),
    resultJson: text('result_json').notNull(),
    requestId: text('request_id').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_mall_purchases_player_req').on(table.playerId, table.requestId),
    index('idx_mall_purchases_player_good_period').on(table.playerId, table.goodId, table.periodKey),
  ],
);

export const playerPrivilegeCards = sqliteTable(
  'player_privilege_cards',
  {
    id: text('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    cardType: text('card_type').notNull(),
    expiresAt: integer('expires_at').notNull(),
    lastClaimDate: text('last_claim_date'),
    source: text('source').notNull().default('purchase'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [uniqueIndex('idx_privilege_cards_player_type').on(table.playerId, table.cardType)],
);

export const playerEggState = sqliteTable('player_egg_state', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  pityCounter: integer('pity_counter').notNull().default(0),
  totalDraws: integer('total_draws').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

export const playerEggLogs = sqliteTable(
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
    isGrandPrize: integer('is_grand_prize', { mode: 'boolean' }).notNull().default(false),
    pityTriggered: integer('pity_triggered', { mode: 'boolean' }).notNull().default(false),
    rewardsJson: text('rewards_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('idx_egg_logs_player_created').on(table.playerId, table.createdAt),
    uniqueIndex('idx_egg_logs_player_req_idx').on(table.playerId, table.requestId, table.drawIndex),
    index('idx_egg_logs_grand_created').on(table.isGrandPrize, table.createdAt),
  ],
);

export const playerCrownApplications = sqliteTable(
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
    reviewedAt: integer('reviewed_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_crown_apps_status_created').on(table.status, table.createdAt),
    index('idx_crown_apps_player').on(table.playerId, table.createdAt),
  ],
);

export const p9QuizSession = sqliteTable(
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
    claimedAt: integer('claimed_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_p9_quiz_session_player_round').on(table.playerId, table.roundId),
    index('idx_p9_quiz_session_player_date_state').on(table.playerId, table.dateKey, table.bonusState),
  ],
);

export type AdminAuditLogRow = typeof adminAuditLogs.$inferSelect;
export type SystemAnnouncementRow = typeof systemAnnouncements.$inferSelect;
export type OpsRuntimeConfigRow = typeof opsRuntimeConfigs.$inferSelect;
export type PlayerMallPurchaseRow = typeof playerMallPurchases.$inferSelect;
export type PlayerPrivilegeCardRow = typeof playerPrivilegeCards.$inferSelect;
export type PlayerEggStateRow = typeof playerEggState.$inferSelect;
export type PlayerEggLogRow = typeof playerEggLogs.$inferSelect;
export type PlayerCrownApplicationRow = typeof playerCrownApplications.$inferSelect;
export type P9QuizSessionRow = typeof p9QuizSession.$inferSelect;
