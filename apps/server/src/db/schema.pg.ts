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
/* Phase 9.5 WP15: protocol-only social / duels / statues / report sharing    */
/* -------------------------------------------------------------------------- */
export const p9Wp15Profiles = pgTable('p9_wp15_profiles', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  duelPermission: text('duel_permission').notNull().default('EVERYONE'),
  iconId: text('icon_id').notNull().default('2002'),
  ownedIconIdsJson: text('owned_icon_ids_json').notNull().default('["2000","2002"]'),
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
