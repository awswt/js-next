/**
 * 活动方言 Schema facade（所有业务代码与测试的统一 import 入口 `./schema.js`）。
 *
 * 背景：项目默认方言是 SQLite（libsql），repositories / phase5-repos / backup-repository 均按
 * SQLite 表类型静态编译。为了让 `DB_DIALECT=postgres` 在不复制整套仓库层的前提下真正可运行：
 * - SQLite 定义保留在 `schema.sqlite.ts`（原 `schema.ts` 原样迁出）；
 * - PostgreSQL 定义是对齐的 `schema.pg.ts`（pgTable 镜像）；
 * - 本文件导出的 `users`、`players` … 是 ESM `let` 实时绑定：同一符号在静态类型上仍是
 *   SQLite 表（零改动仓库层类型），运行时则按“活动方言”指向真实的 sqliteTable 或 pgTable 对象。
 *   Drizzle 的查询构建器在调用时读取传入表对象的方言元数据（entityKind / 列构造器），
 *   因此 `exec.select().from(players)` 在两种方言下都会生成对应方言的 SQL。
 *
 * 约束（重要）：
 * - 一个进程只运行一种方言。活动方言在模块首次求值或 `createDatabase()` 时确定，
 *   由环境变量 `DB_DIALECT`（入口 readServerEnv 同源）或 createDatabase 的 dialect 决定；
 * - 需要在模块加载时就捕获表对象的代码（如 backup-repository 的 BACKUP_TABLES）依赖进程启动时的
 *   `DB_DIALECT` 环境变量，故 Postgres 部署必须通过 `DB_DIALECT=postgres` 启动（入口已遵守）；
 * - 不要在业务代码里 `as` 或持久化这些表对象引用。
 */
import * as pgSchema from './schema.pg.js';
import * as sqliteSchema from './schema.sqlite.js';
import {
  wp9PgTables,
  wp9SqliteTables,
  type Wp9ClaimRow,
  type Wp9FactionRow,
  type Wp9GeneralQuestRow,
  type Wp9HeroTalentRow,
  type Wp9MeditationRow,
  type Wp9ReputationClaimRow,
  type Wp9ReputationRow,
  type Wp9SoulRow,
  type Wp9SoulTransformRow,
  type Wp9TrainingRow,
} from './wp9-hero-systems.schema.js';

/** 行类型与 SQLite 版完全一致（对外契约不变）。 */
export type * from './schema.sqlite.js';
export type {
  Wp9ClaimRow,
  Wp9FactionRow,
  Wp9GeneralQuestRow,
  Wp9HeroTalentRow,
  Wp9MeditationRow,
  Wp9ReputationClaimRow,
  Wp9ReputationRow,
  Wp9SoulRow,
  Wp9SoulTransformRow,
  Wp9TrainingRow,
};

export type SchemaDialect = 'sqlite' | 'postgres';

/** 进程启动时按环境变量选择初始方言；未设置或非 'postgres' 时默认 sqlite（保持既有默认路径）。 */
let activeDialect: SchemaDialect = process.env.DB_DIALECT === 'postgres' ? 'postgres' : 'sqlite';

export function getActiveSchemaDialect(): SchemaDialect {
  return activeDialect;
}

/**
 * 切换活动方言并重新绑定所有导出的表对象。
 * 仅由 `createDatabase()` 调用；同一进程不支持混跑两种方言（已创建的 PgDatabase/LibSQLDatabase
 * 各自只认自己方言的表对象）。
 */
export function setActiveSchemaDialect(dialect: SchemaDialect): void {
  if (dialect === activeDialect) return;
  activeDialect = dialect;

  users = bind(sqliteSchema.users, pgSchema.users);
  players = bind(sqliteSchema.players, pgSchema.players);
  playerBuildings = bind(sqliteSchema.playerBuildings, pgSchema.playerBuildings);
  playerHeroes = bind(sqliteSchema.playerHeroes, pgSchema.playerHeroes);
  playerFormations = bind(sqliteSchema.playerFormations, pgSchema.playerFormations);
  formationSets = bind(sqliteSchema.formationSets, pgSchema.formationSets);
  formationSetHeroes = bind(sqliteSchema.formationSetHeroes, pgSchema.formationSetHeroes);
  playerInventory = bind(sqliteSchema.playerInventory, pgSchema.playerInventory);
  playerCampaign = bind(sqliteSchema.playerCampaign, pgSchema.playerCampaign);
  playerCityEvents = bind(sqliteSchema.playerCityEvents, pgSchema.playerCityEvents);
  playerTechSpirit = bind(sqliteSchema.playerTechSpirit, pgSchema.playerTechSpirit);
  battleReplays = bind(sqliteSchema.battleReplays, pgSchema.battleReplays);
  arenaRankings = bind(sqliteSchema.arenaRankings, pgSchema.arenaRankings);
  chatMessages = bind(sqliteSchema.chatMessages, pgSchema.chatMessages);
  playerFragments = bind(sqliteSchema.playerFragments, pgSchema.playerFragments);
  playerEquipment = bind(sqliteSchema.playerEquipment, pgSchema.playerEquipment);
  playerAmulets = bind(sqliteSchema.playerAmulets, pgSchema.playerAmulets);
  playerWelfare = bind(sqliteSchema.playerWelfare, pgSchema.playerWelfare);
  playerMaze = bind(sqliteSchema.playerMaze, pgSchema.playerMaze);
  playerYabiao = bind(sqliteSchema.playerYabiao, pgSchema.playerYabiao);
  arenaNpcRanks = bind(sqliteSchema.arenaNpcRanks, pgSchema.arenaNpcRanks);
  arenaClaims = bind(sqliteSchema.arenaClaims, pgSchema.arenaClaims);
  cdkCodes = bind(sqliteSchema.cdkCodes, pgSchema.cdkCodes);
  cdkRedemptions = bind(sqliteSchema.cdkRedemptions, pgSchema.cdkRedemptions);
  playerMainHeroForms = bind(sqliteSchema.playerMainHeroForms, pgSchema.playerMainHeroForms);
  playerMainHeroSkills = bind(sqliteSchema.playerMainHeroSkills, pgSchema.playerMainHeroSkills);
  playerMainHeroTalents = bind(sqliteSchema.playerMainHeroTalents, pgSchema.playerMainHeroTalents);
  playerMainHeroCurrencies = bind(sqliteSchema.playerMainHeroCurrencies, pgSchema.playerMainHeroCurrencies);
  vipClaims = bind(sqliteSchema.vipClaims, pgSchema.vipClaims);
  playerCampaignStarClaims = bind(sqliteSchema.playerCampaignStarClaims, pgSchema.playerCampaignStarClaims);
  playerCampaignChestClaims = bind(sqliteSchema.playerCampaignChestClaims, pgSchema.playerCampaignChestClaims);
  playerCampaignBountyClaims = bind(sqliteSchema.playerCampaignBountyClaims, pgSchema.playerCampaignBountyClaims);
  playerCampaignConditionResults = bind(
    sqliteSchema.playerCampaignConditionResults,
    pgSchema.playerCampaignConditionResults,
  );
  playerSpiritState = bind(sqliteSchema.playerSpiritState, pgSchema.playerSpiritState);
  playerQuests = bind(sqliteSchema.playerQuests, pgSchema.playerQuests);
  playerNewbieQuests = bind(sqliteSchema.playerNewbieQuests, pgSchema.playerNewbieQuests);
  playerActivityEvents = bind(sqliteSchema.playerActivityEvents, pgSchema.playerActivityEvents);
  playerActivityClaims = bind(sqliteSchema.playerActivityClaims, pgSchema.playerActivityClaims);
  playerTitles = bind(sqliteSchema.playerTitles, pgSchema.playerTitles);
  playerMails = bind(sqliteSchema.playerMails, pgSchema.playerMails);
  rewardLedger = bind(sqliteSchema.rewardLedger, pgSchema.rewardLedger);
  wp7PlayerCurrencies = bind(sqliteSchema.wp7PlayerCurrencies, pgSchema.wp7PlayerCurrencies);
  wp7ShopPurchases = bind(sqliteSchema.wp7ShopPurchases, pgSchema.wp7ShopPurchases);
  wp7DailyCounters = bind(sqliteSchema.wp7DailyCounters, pgSchema.wp7DailyCounters);
  wp7MysteryShopState = bind(sqliteSchema.wp7MysteryShopState, pgSchema.wp7MysteryShopState);
  wp7Buyback = bind(sqliteSchema.wp7Buyback, pgSchema.wp7Buyback);
  wp7GodCollects = bind(sqliteSchema.wp7GodCollects, pgSchema.wp7GodCollects);
  wp7Depot = bind(sqliteSchema.wp7Depot, pgSchema.wp7Depot);
  playerGeneralBook = bind(sqliteSchema.playerGeneralBook, pgSchema.playerGeneralBook);
  playerGeneralStar = bind(sqliteSchema.playerGeneralStar, pgSchema.playerGeneralStar);
  playerShengjieCards = bind(sqliteSchema.playerShengjieCards, pgSchema.playerShengjieCards);
  playerDivineGeneral = bind(sqliteSchema.playerDivineGeneral, pgSchema.playerDivineGeneral);
  playerGeneralUpgrades = bind(sqliteSchema.playerGeneralUpgrades, pgSchema.playerGeneralUpgrades);
  playerBookCopy = bind(sqliteSchema.playerBookCopy, pgSchema.playerBookCopy);
  wp9Souls = bind(wp9SqliteTables.playerSouls, wp9PgTables.playerSouls);
  wp9SoulTransforms = bind(wp9SqliteTables.playerSoulTransforms, wp9PgTables.playerSoulTransforms);
  wp9HeroTalents = bind(wp9SqliteTables.playerHeroTalents, wp9PgTables.playerHeroTalents);
  wp9Training = bind(wp9SqliteTables.playerTraining, wp9PgTables.playerTraining);
  wp9Meditation = bind(wp9SqliteTables.playerMeditation, wp9PgTables.playerMeditation);
  wp9Reputation = bind(wp9SqliteTables.playerReputation, wp9PgTables.playerReputation);
  wp9ReputationClaims = bind(wp9SqliteTables.playerReputationClaims, wp9PgTables.playerReputationClaims);
  wp9Faction = bind(wp9SqliteTables.playerFaction, wp9PgTables.playerFaction);
  wp9GeneralQuests = bind(wp9SqliteTables.playerGeneralQuests, wp9PgTables.playerGeneralQuests);
  wp9Claims = bind(wp9SqliteTables.wp9Claims, wp9PgTables.wp9Claims);
  p9Wp11Daily = bind(sqliteSchema.p9Wp11Daily, pgSchema.p9Wp11Daily);
  p9Wp11Progress = bind(sqliteSchema.p9Wp11Progress, pgSchema.p9Wp11Progress);
  p9Wp11Claims = bind(sqliteSchema.p9Wp11Claims, pgSchema.p9Wp11Claims);
  p9Wp11ModeState = bind(sqliteSchema.p9Wp11ModeState, pgSchema.p9Wp11ModeState);
  p9Wp12CodexPieces = bind(sqliteSchema.p9Wp12CodexPieces, pgSchema.p9Wp12CodexPieces);
  p9Wp12CodexClaims = bind(sqliteSchema.p9Wp12CodexClaims, pgSchema.p9Wp12CodexClaims);
  p9Wp12TipSeen = bind(sqliteSchema.p9Wp12TipSeen, pgSchema.p9Wp12TipSeen);
  p9Wp12StoryProgress = bind(sqliteSchema.p9Wp12StoryProgress, pgSchema.p9Wp12StoryProgress);
  p9Wp12StoryUnlocks = bind(sqliteSchema.p9Wp12StoryUnlocks, pgSchema.p9Wp12StoryUnlocks);
  p9Wp12CityAreas = bind(sqliteSchema.p9Wp12CityAreas, pgSchema.p9Wp12CityAreas);
  p9Wp12CityBuildings = bind(sqliteSchema.p9Wp12CityBuildings, pgSchema.p9Wp12CityBuildings);
  p9Wp12CityEvents = bind(sqliteSchema.p9Wp12CityEvents, pgSchema.p9Wp12CityEvents);
  p9Wp12PatrolSessions = bind(sqliteSchema.p9Wp12PatrolSessions, pgSchema.p9Wp12PatrolSessions);
  p9Wp12FlipState = bind(sqliteSchema.p9Wp12FlipState, pgSchema.p9Wp12FlipState);
  p9Wp12FriendInteractions = bind(sqliteSchema.p9Wp12FriendInteractions, pgSchema.p9Wp12FriendInteractions);
  p9Wp15Profiles = bind(sqliteSchema.p9Wp15Profiles, pgSchema.p9Wp15Profiles);
  p9Wp15Duels = bind(sqliteSchema.p9Wp15Duels, pgSchema.p9Wp15Duels);
  p9Wp15PresetMatches = bind(sqliteSchema.p9Wp15PresetMatches, pgSchema.p9Wp15PresetMatches);
  p9Wp15StatueWorship = bind(sqliteSchema.p9Wp15StatueWorship, pgSchema.p9Wp15StatueWorship);
  p9Wp15ReportLinks = bind(sqliteSchema.p9Wp15ReportLinks, pgSchema.p9Wp15ReportLinks);
  p9Wp13Guilds = bind(sqliteSchema.p9Wp13Guilds, pgSchema.p9Wp13Guilds);
  p9Wp13GuildMembers = bind(sqliteSchema.p9Wp13GuildMembers, pgSchema.p9Wp13GuildMembers);
  p9Wp13GuildApplications = bind(sqliteSchema.p9Wp13GuildApplications, pgSchema.p9Wp13GuildApplications);
  p9Wp13GuildTechs = bind(sqliteSchema.p9Wp13GuildTechs, pgSchema.p9Wp13GuildTechs);
  p9Wp13GuildDonations = bind(sqliteSchema.p9Wp13GuildDonations, pgSchema.p9Wp13GuildDonations);
  p9Wp13ClaimLedger = bind(sqliteSchema.p9Wp13ClaimLedger, pgSchema.p9Wp13ClaimLedger);
  p9Wp13NationCities = bind(sqliteSchema.p9Wp13NationCities, pgSchema.p9Wp13NationCities);
  p9Wp13NationParticipants = bind(sqliteSchema.p9Wp13NationParticipants, pgSchema.p9Wp13NationParticipants);
  p9Wp13NationMarches = bind(sqliteSchema.p9Wp13NationMarches, pgSchema.p9Wp13NationMarches);
  p9Wp13LadderProfiles = bind(sqliteSchema.p9Wp13LadderProfiles, pgSchema.p9Wp13LadderProfiles);
  p9Wp13LadderMatches = bind(sqliteSchema.p9Wp13LadderMatches, pgSchema.p9Wp13LadderMatches);
  p9Wp13BrawlProfiles = bind(sqliteSchema.p9Wp13BrawlProfiles, pgSchema.p9Wp13BrawlProfiles);
  p9Wp13AssaultProfiles = bind(sqliteSchema.p9Wp13AssaultProfiles, pgSchema.p9Wp13AssaultProfiles);
  p9Wp13AssaultBattles = bind(sqliteSchema.p9Wp13AssaultBattles, pgSchema.p9Wp13AssaultBattles);
  p9Wp13PointRaceProfiles = bind(sqliteSchema.p9Wp13PointRaceProfiles, pgSchema.p9Wp13PointRaceProfiles);
  p9Wp13PointRaceMatches = bind(sqliteSchema.p9Wp13PointRaceMatches, pgSchema.p9Wp13PointRaceMatches);
  p9Wp13RescueProfiles = bind(sqliteSchema.p9Wp13RescueProfiles, pgSchema.p9Wp13RescueProfiles);
  wp14aGodListState = bind(sqliteSchema.wp14aGodListState, pgSchema.wp14aGodListState);
  wp14aGodAchievementClaims = bind(
    sqliteSchema.wp14aGodAchievementClaims,
    pgSchema.wp14aGodAchievementClaims,
  );
  wp14aWorldCityState = bind(sqliteSchema.wp14aWorldCityState, pgSchema.wp14aWorldCityState);
  wp14aWorldResourceState = bind(sqliteSchema.wp14aWorldResourceState, pgSchema.wp14aWorldResourceState);
  wp14aWorldDaily = bind(sqliteSchema.wp14aWorldDaily, pgSchema.wp14aWorldDaily);
  wp14aConvoyState = bind(sqliteSchema.wp14aConvoyState, pgSchema.wp14aConvoyState);
  wp14aConvoyClaims = bind(sqliteSchema.wp14aConvoyClaims, pgSchema.wp14aConvoyClaims);
  wp14aConvoyRankClaims = bind(sqliteSchema.wp14aConvoyRankClaims, pgSchema.wp14aConvoyRankClaims);
  wp14aBattleReports = bind(sqliteSchema.wp14aBattleReports, pgSchema.wp14aBattleReports);
  p9Wp14bSocialProfiles = bind(sqliteSchema.p9Wp14bSocialProfiles, pgSchema.p9Wp14bSocialProfiles);
  p9Wp14bFriendLinks = bind(sqliteSchema.p9Wp14bFriendLinks, pgSchema.p9Wp14bFriendLinks);
  p9Wp14bFriendDailyActions = bind(sqliteSchema.p9Wp14bFriendDailyActions, pgSchema.p9Wp14bFriendDailyActions);
  p9Wp14bFlowerGifts = bind(sqliteSchema.p9Wp14bFlowerGifts, pgSchema.p9Wp14bFlowerGifts);
  p9Wp14bChatMessages = bind(sqliteSchema.p9Wp14bChatMessages, pgSchema.p9Wp14bChatMessages);
  p9Wp14bChatReports = bind(sqliteSchema.p9Wp14bChatReports, pgSchema.p9Wp14bChatReports);
  p9Wp14bEventClaims = bind(sqliteSchema.p9Wp14bEventClaims, pgSchema.p9Wp14bEventClaims);
  p9Wp14bRewardLedger = bind(sqliteSchema.p9Wp14bRewardLedger, pgSchema.p9Wp14bRewardLedger);
  p9Wp14bRankMails = bind(sqliteSchema.p9Wp14bRankMails, pgSchema.p9Wp14bRankMails);
  p97PaymentOrderIntents = bind(sqliteSchema.p97PaymentOrderIntents, pgSchema.p97PaymentOrderIntents);
  p97EventWindowOverrides = bind(sqliteSchema.p97EventWindowOverrides, pgSchema.p97EventWindowOverrides);
  p97PlayerRechargeLedger = bind(sqliteSchema.p97PlayerRechargeLedger, pgSchema.p97PlayerRechargeLedger);
  p97PlayerLimitedShopPurchases = bind(
    sqliteSchema.p97PlayerLimitedShopPurchases,
    pgSchema.p97PlayerLimitedShopPurchases,
  );
  p97PlayerConsumeLedger = bind(sqliteSchema.p97PlayerConsumeLedger, pgSchema.p97PlayerConsumeLedger);
  p97PlayerFundState = bind(sqliteSchema.p97PlayerFundState, pgSchema.p97PlayerFundState);
  p97PlayerEventTierClaims = bind(
    sqliteSchema.p97PlayerEventTierClaims,
    pgSchema.p97PlayerEventTierClaims,
  );
  p97GrouponPools = bind(sqliteSchema.p97GrouponPools, pgSchema.p97GrouponPools);
  adminAuditLogs = bind(sqliteSchema.adminAuditLogs, pgSchema.adminAuditLogs);
  systemAnnouncements = bind(sqliteSchema.systemAnnouncements, pgSchema.systemAnnouncements);
  opsRuntimeConfigs = bind(sqliteSchema.opsRuntimeConfigs, pgSchema.opsRuntimeConfigs);
  playerMallPurchases = bind(sqliteSchema.playerMallPurchases, pgSchema.playerMallPurchases);
  playerPrivilegeCards = bind(sqliteSchema.playerPrivilegeCards, pgSchema.playerPrivilegeCards);
  playerEggState = bind(sqliteSchema.playerEggState, pgSchema.playerEggState);
  playerEggLogs = bind(sqliteSchema.playerEggLogs, pgSchema.playerEggLogs);
  playerCrownApplications = bind(sqliteSchema.playerCrownApplications, pgSchema.playerCrownApplications);
  p9QuizSession = bind(sqliteSchema.p9QuizSession, pgSchema.p9QuizSession);
}

/**
 * 运行时按活动方言选取真实表对象；静态类型维持 SQLite 表签名以兼容既有仓库层。
 * 这是方言边界处唯一必要的类型桥接（`unknown` 中转，不使用 `any`）。
 */
function bind<T>(sqliteTable: T, pgTable: unknown): T {
  return (activeDialect === 'postgres' ? pgTable : sqliteTable) as T;
}

export let users: typeof sqliteSchema.users = bind(sqliteSchema.users, pgSchema.users);
export let players: typeof sqliteSchema.players = bind(sqliteSchema.players, pgSchema.players);
export let playerBuildings: typeof sqliteSchema.playerBuildings = bind(sqliteSchema.playerBuildings, pgSchema.playerBuildings);
export let playerHeroes: typeof sqliteSchema.playerHeroes = bind(sqliteSchema.playerHeroes, pgSchema.playerHeroes);
export let playerFormations: typeof sqliteSchema.playerFormations = bind(sqliteSchema.playerFormations, pgSchema.playerFormations);
export let formationSets: typeof sqliteSchema.formationSets = bind(sqliteSchema.formationSets, pgSchema.formationSets);
export let formationSetHeroes: typeof sqliteSchema.formationSetHeroes = bind(sqliteSchema.formationSetHeroes, pgSchema.formationSetHeroes);
export let playerInventory: typeof sqliteSchema.playerInventory = bind(sqliteSchema.playerInventory, pgSchema.playerInventory);
export let playerCampaign: typeof sqliteSchema.playerCampaign = bind(sqliteSchema.playerCampaign, pgSchema.playerCampaign);
export let playerCityEvents: typeof sqliteSchema.playerCityEvents = bind(sqliteSchema.playerCityEvents, pgSchema.playerCityEvents);
export let playerTechSpirit: typeof sqliteSchema.playerTechSpirit = bind(sqliteSchema.playerTechSpirit, pgSchema.playerTechSpirit);
export let battleReplays: typeof sqliteSchema.battleReplays = bind(sqliteSchema.battleReplays, pgSchema.battleReplays);
export let arenaRankings: typeof sqliteSchema.arenaRankings = bind(sqliteSchema.arenaRankings, pgSchema.arenaRankings);
export let chatMessages: typeof sqliteSchema.chatMessages = bind(sqliteSchema.chatMessages, pgSchema.chatMessages);
export let playerFragments: typeof sqliteSchema.playerFragments = bind(sqliteSchema.playerFragments, pgSchema.playerFragments);
export let playerEquipment: typeof sqliteSchema.playerEquipment = bind(sqliteSchema.playerEquipment, pgSchema.playerEquipment);
export let playerAmulets: typeof sqliteSchema.playerAmulets = bind(sqliteSchema.playerAmulets, pgSchema.playerAmulets);
export let playerWelfare: typeof sqliteSchema.playerWelfare = bind(sqliteSchema.playerWelfare, pgSchema.playerWelfare);
export let playerMaze: typeof sqliteSchema.playerMaze = bind(sqliteSchema.playerMaze, pgSchema.playerMaze);
export let playerYabiao: typeof sqliteSchema.playerYabiao = bind(sqliteSchema.playerYabiao, pgSchema.playerYabiao);
export let arenaNpcRanks: typeof sqliteSchema.arenaNpcRanks = bind(sqliteSchema.arenaNpcRanks, pgSchema.arenaNpcRanks);
export let arenaClaims: typeof sqliteSchema.arenaClaims = bind(sqliteSchema.arenaClaims, pgSchema.arenaClaims);
export let cdkCodes: typeof sqliteSchema.cdkCodes = bind(sqliteSchema.cdkCodes, pgSchema.cdkCodes);
export let cdkRedemptions: typeof sqliteSchema.cdkRedemptions = bind(sqliteSchema.cdkRedemptions, pgSchema.cdkRedemptions);
export let playerMainHeroForms: typeof sqliteSchema.playerMainHeroForms = bind(sqliteSchema.playerMainHeroForms, pgSchema.playerMainHeroForms);
export let playerMainHeroSkills: typeof sqliteSchema.playerMainHeroSkills = bind(sqliteSchema.playerMainHeroSkills, pgSchema.playerMainHeroSkills);
export let playerMainHeroTalents: typeof sqliteSchema.playerMainHeroTalents = bind(sqliteSchema.playerMainHeroTalents, pgSchema.playerMainHeroTalents);
export let playerMainHeroCurrencies: typeof sqliteSchema.playerMainHeroCurrencies = bind(sqliteSchema.playerMainHeroCurrencies, pgSchema.playerMainHeroCurrencies);
export let vipClaims: typeof sqliteSchema.vipClaims = bind(sqliteSchema.vipClaims, pgSchema.vipClaims);
export let playerCampaignStarClaims: typeof sqliteSchema.playerCampaignStarClaims = bind(
  sqliteSchema.playerCampaignStarClaims,
  pgSchema.playerCampaignStarClaims,
);
export let playerCampaignChestClaims: typeof sqliteSchema.playerCampaignChestClaims = bind(
  sqliteSchema.playerCampaignChestClaims,
  pgSchema.playerCampaignChestClaims,
);
export let playerCampaignBountyClaims: typeof sqliteSchema.playerCampaignBountyClaims = bind(
  sqliteSchema.playerCampaignBountyClaims,
  pgSchema.playerCampaignBountyClaims,
);
export let playerCampaignConditionResults: typeof sqliteSchema.playerCampaignConditionResults = bind(
  sqliteSchema.playerCampaignConditionResults,
  pgSchema.playerCampaignConditionResults,
);
export let playerSpiritState: typeof sqliteSchema.playerSpiritState = bind(
  sqliteSchema.playerSpiritState,
  pgSchema.playerSpiritState,
);
export let playerQuests: typeof sqliteSchema.playerQuests = bind(sqliteSchema.playerQuests, pgSchema.playerQuests);
export let playerNewbieQuests: typeof sqliteSchema.playerNewbieQuests = bind(sqliteSchema.playerNewbieQuests, pgSchema.playerNewbieQuests);
export let playerActivityEvents: typeof sqliteSchema.playerActivityEvents = bind(sqliteSchema.playerActivityEvents, pgSchema.playerActivityEvents);
export let playerActivityClaims: typeof sqliteSchema.playerActivityClaims = bind(sqliteSchema.playerActivityClaims, pgSchema.playerActivityClaims);
export let playerTitles: typeof sqliteSchema.playerTitles = bind(sqliteSchema.playerTitles, pgSchema.playerTitles);
export let playerMails: typeof sqliteSchema.playerMails = bind(sqliteSchema.playerMails, pgSchema.playerMails);
export let rewardLedger: typeof sqliteSchema.rewardLedger = bind(sqliteSchema.rewardLedger, pgSchema.rewardLedger);
export let wp7PlayerCurrencies: typeof sqliteSchema.wp7PlayerCurrencies = bind(sqliteSchema.wp7PlayerCurrencies, pgSchema.wp7PlayerCurrencies);
export let wp7ShopPurchases: typeof sqliteSchema.wp7ShopPurchases = bind(sqliteSchema.wp7ShopPurchases, pgSchema.wp7ShopPurchases);
export let wp7DailyCounters: typeof sqliteSchema.wp7DailyCounters = bind(sqliteSchema.wp7DailyCounters, pgSchema.wp7DailyCounters);
export let wp7MysteryShopState: typeof sqliteSchema.wp7MysteryShopState = bind(sqliteSchema.wp7MysteryShopState, pgSchema.wp7MysteryShopState);
export let wp7Buyback: typeof sqliteSchema.wp7Buyback = bind(sqliteSchema.wp7Buyback, pgSchema.wp7Buyback);
export let wp7GodCollects: typeof sqliteSchema.wp7GodCollects = bind(sqliteSchema.wp7GodCollects, pgSchema.wp7GodCollects);
export let wp7Depot: typeof sqliteSchema.wp7Depot = bind(sqliteSchema.wp7Depot, pgSchema.wp7Depot);
export let playerGeneralBook: typeof sqliteSchema.playerGeneralBook = bind(sqliteSchema.playerGeneralBook, pgSchema.playerGeneralBook);
export let playerGeneralStar: typeof sqliteSchema.playerGeneralStar = bind(sqliteSchema.playerGeneralStar, pgSchema.playerGeneralStar);
export let playerShengjieCards: typeof sqliteSchema.playerShengjieCards = bind(sqliteSchema.playerShengjieCards, pgSchema.playerShengjieCards);
export let playerDivineGeneral: typeof sqliteSchema.playerDivineGeneral = bind(sqliteSchema.playerDivineGeneral, pgSchema.playerDivineGeneral);
export let playerGeneralUpgrades: typeof sqliteSchema.playerGeneralUpgrades = bind(sqliteSchema.playerGeneralUpgrades, pgSchema.playerGeneralUpgrades);
export let playerBookCopy: typeof sqliteSchema.playerBookCopy = bind(sqliteSchema.playerBookCopy, pgSchema.playerBookCopy);
export let wp9Souls: typeof wp9SqliteTables.playerSouls = bind(wp9SqliteTables.playerSouls, wp9PgTables.playerSouls);
export let wp9SoulTransforms: typeof wp9SqliteTables.playerSoulTransforms = bind(wp9SqliteTables.playerSoulTransforms, wp9PgTables.playerSoulTransforms);
export let wp9HeroTalents: typeof wp9SqliteTables.playerHeroTalents = bind(wp9SqliteTables.playerHeroTalents, wp9PgTables.playerHeroTalents);
export let wp9Training: typeof wp9SqliteTables.playerTraining = bind(wp9SqliteTables.playerTraining, wp9PgTables.playerTraining);
export let wp9Meditation: typeof wp9SqliteTables.playerMeditation = bind(wp9SqliteTables.playerMeditation, wp9PgTables.playerMeditation);
export let wp9Reputation: typeof wp9SqliteTables.playerReputation = bind(wp9SqliteTables.playerReputation, wp9PgTables.playerReputation);
export let wp9ReputationClaims: typeof wp9SqliteTables.playerReputationClaims = bind(wp9SqliteTables.playerReputationClaims, wp9PgTables.playerReputationClaims);
export let wp9Faction: typeof wp9SqliteTables.playerFaction = bind(wp9SqliteTables.playerFaction, wp9PgTables.playerFaction);
export let wp9GeneralQuests: typeof wp9SqliteTables.playerGeneralQuests = bind(wp9SqliteTables.playerGeneralQuests, wp9PgTables.playerGeneralQuests);
export let wp9Claims: typeof wp9SqliteTables.wp9Claims = bind(wp9SqliteTables.wp9Claims, wp9PgTables.wp9Claims);

/* Phase 9.5 WP10：装备/护符/法宝/宝石符石/科技树新表（p9_wp10_ 前缀） */
export * from './wp10-equipment-tech.schema.js';
export let p9Wp11Daily: typeof sqliteSchema.p9Wp11Daily = bind(sqliteSchema.p9Wp11Daily, pgSchema.p9Wp11Daily);
export let p9Wp11Progress: typeof sqliteSchema.p9Wp11Progress = bind(sqliteSchema.p9Wp11Progress, pgSchema.p9Wp11Progress);
export let p9Wp11Claims: typeof sqliteSchema.p9Wp11Claims = bind(sqliteSchema.p9Wp11Claims, pgSchema.p9Wp11Claims);
export let p9Wp11ModeState: typeof sqliteSchema.p9Wp11ModeState = bind(sqliteSchema.p9Wp11ModeState, pgSchema.p9Wp11ModeState);
export let p9Wp12CodexPieces: typeof sqliteSchema.p9Wp12CodexPieces = bind(
  sqliteSchema.p9Wp12CodexPieces,
  pgSchema.p9Wp12CodexPieces,
);
export let p9Wp12CodexClaims: typeof sqliteSchema.p9Wp12CodexClaims = bind(
  sqliteSchema.p9Wp12CodexClaims,
  pgSchema.p9Wp12CodexClaims,
);
export let p9Wp12TipSeen: typeof sqliteSchema.p9Wp12TipSeen = bind(
  sqliteSchema.p9Wp12TipSeen,
  pgSchema.p9Wp12TipSeen,
);
export let p9Wp12StoryProgress: typeof sqliteSchema.p9Wp12StoryProgress = bind(
  sqliteSchema.p9Wp12StoryProgress,
  pgSchema.p9Wp12StoryProgress,
);
export let p9Wp12StoryUnlocks: typeof sqliteSchema.p9Wp12StoryUnlocks = bind(
  sqliteSchema.p9Wp12StoryUnlocks,
  pgSchema.p9Wp12StoryUnlocks,
);
export let p9Wp12CityAreas: typeof sqliteSchema.p9Wp12CityAreas = bind(
  sqliteSchema.p9Wp12CityAreas,
  pgSchema.p9Wp12CityAreas,
);
export let p9Wp12CityBuildings: typeof sqliteSchema.p9Wp12CityBuildings = bind(
  sqliteSchema.p9Wp12CityBuildings,
  pgSchema.p9Wp12CityBuildings,
);
export let p9Wp12CityEvents: typeof sqliteSchema.p9Wp12CityEvents = bind(
  sqliteSchema.p9Wp12CityEvents,
  pgSchema.p9Wp12CityEvents,
);
export let p9Wp12PatrolSessions: typeof sqliteSchema.p9Wp12PatrolSessions = bind(
  sqliteSchema.p9Wp12PatrolSessions,
  pgSchema.p9Wp12PatrolSessions,
);
export let p9Wp12FlipState: typeof sqliteSchema.p9Wp12FlipState = bind(
  sqliteSchema.p9Wp12FlipState,
  pgSchema.p9Wp12FlipState,
);
export let p9Wp12FriendInteractions: typeof sqliteSchema.p9Wp12FriendInteractions = bind(
  sqliteSchema.p9Wp12FriendInteractions,
  pgSchema.p9Wp12FriendInteractions,
);
export let p9Wp15Profiles: typeof sqliteSchema.p9Wp15Profiles = bind(sqliteSchema.p9Wp15Profiles, pgSchema.p9Wp15Profiles);
export let p9Wp15Duels: typeof sqliteSchema.p9Wp15Duels = bind(sqliteSchema.p9Wp15Duels, pgSchema.p9Wp15Duels);
export let p9Wp15PresetMatches: typeof sqliteSchema.p9Wp15PresetMatches = bind(sqliteSchema.p9Wp15PresetMatches, pgSchema.p9Wp15PresetMatches);
export let p9Wp15StatueWorship: typeof sqliteSchema.p9Wp15StatueWorship = bind(sqliteSchema.p9Wp15StatueWorship, pgSchema.p9Wp15StatueWorship);
export let p9Wp15ReportLinks: typeof sqliteSchema.p9Wp15ReportLinks = bind(sqliteSchema.p9Wp15ReportLinks, pgSchema.p9Wp15ReportLinks);
export let p9Wp13Guilds: typeof sqliteSchema.p9Wp13Guilds = bind(sqliteSchema.p9Wp13Guilds, pgSchema.p9Wp13Guilds);
export let p9Wp13GuildMembers: typeof sqliteSchema.p9Wp13GuildMembers = bind(sqliteSchema.p9Wp13GuildMembers, pgSchema.p9Wp13GuildMembers);
export let p9Wp13GuildApplications: typeof sqliteSchema.p9Wp13GuildApplications = bind(sqliteSchema.p9Wp13GuildApplications, pgSchema.p9Wp13GuildApplications);
export let p9Wp13GuildTechs: typeof sqliteSchema.p9Wp13GuildTechs = bind(sqliteSchema.p9Wp13GuildTechs, pgSchema.p9Wp13GuildTechs);
export let p9Wp13GuildDonations: typeof sqliteSchema.p9Wp13GuildDonations = bind(sqliteSchema.p9Wp13GuildDonations, pgSchema.p9Wp13GuildDonations);
export let p9Wp13ClaimLedger: typeof sqliteSchema.p9Wp13ClaimLedger = bind(sqliteSchema.p9Wp13ClaimLedger, pgSchema.p9Wp13ClaimLedger);
export let p9Wp13NationCities: typeof sqliteSchema.p9Wp13NationCities = bind(sqliteSchema.p9Wp13NationCities, pgSchema.p9Wp13NationCities);
export let p9Wp13NationParticipants: typeof sqliteSchema.p9Wp13NationParticipants = bind(sqliteSchema.p9Wp13NationParticipants, pgSchema.p9Wp13NationParticipants);
export let p9Wp13NationMarches: typeof sqliteSchema.p9Wp13NationMarches = bind(sqliteSchema.p9Wp13NationMarches, pgSchema.p9Wp13NationMarches);
export let p9Wp13LadderProfiles: typeof sqliteSchema.p9Wp13LadderProfiles = bind(sqliteSchema.p9Wp13LadderProfiles, pgSchema.p9Wp13LadderProfiles);
export let p9Wp13LadderMatches: typeof sqliteSchema.p9Wp13LadderMatches = bind(sqliteSchema.p9Wp13LadderMatches, pgSchema.p9Wp13LadderMatches);
export let p9Wp13BrawlProfiles: typeof sqliteSchema.p9Wp13BrawlProfiles = bind(sqliteSchema.p9Wp13BrawlProfiles, pgSchema.p9Wp13BrawlProfiles);
export let p9Wp13AssaultProfiles: typeof sqliteSchema.p9Wp13AssaultProfiles = bind(sqliteSchema.p9Wp13AssaultProfiles, pgSchema.p9Wp13AssaultProfiles);
export let p9Wp13AssaultBattles: typeof sqliteSchema.p9Wp13AssaultBattles = bind(sqliteSchema.p9Wp13AssaultBattles, pgSchema.p9Wp13AssaultBattles);
export let p9Wp13PointRaceProfiles: typeof sqliteSchema.p9Wp13PointRaceProfiles = bind(sqliteSchema.p9Wp13PointRaceProfiles, pgSchema.p9Wp13PointRaceProfiles);
export let p9Wp13PointRaceMatches: typeof sqliteSchema.p9Wp13PointRaceMatches = bind(sqliteSchema.p9Wp13PointRaceMatches, pgSchema.p9Wp13PointRaceMatches);
export let p9Wp13RescueProfiles: typeof sqliteSchema.p9Wp13RescueProfiles = bind(sqliteSchema.p9Wp13RescueProfiles, pgSchema.p9Wp13RescueProfiles);
export let wp14aGodListState: typeof sqliteSchema.wp14aGodListState = bind(sqliteSchema.wp14aGodListState, pgSchema.wp14aGodListState);
export let wp14aGodAchievementClaims: typeof sqliteSchema.wp14aGodAchievementClaims = bind(sqliteSchema.wp14aGodAchievementClaims, pgSchema.wp14aGodAchievementClaims);
export let wp14aWorldCityState: typeof sqliteSchema.wp14aWorldCityState = bind(sqliteSchema.wp14aWorldCityState, pgSchema.wp14aWorldCityState);
export let wp14aWorldResourceState: typeof sqliteSchema.wp14aWorldResourceState = bind(sqliteSchema.wp14aWorldResourceState, pgSchema.wp14aWorldResourceState);
export let wp14aWorldDaily: typeof sqliteSchema.wp14aWorldDaily = bind(sqliteSchema.wp14aWorldDaily, pgSchema.wp14aWorldDaily);
export let wp14aConvoyState: typeof sqliteSchema.wp14aConvoyState = bind(sqliteSchema.wp14aConvoyState, pgSchema.wp14aConvoyState);
export let wp14aConvoyClaims: typeof sqliteSchema.wp14aConvoyClaims = bind(sqliteSchema.wp14aConvoyClaims, pgSchema.wp14aConvoyClaims);
export let wp14aConvoyRankClaims: typeof sqliteSchema.wp14aConvoyRankClaims = bind(sqliteSchema.wp14aConvoyRankClaims, pgSchema.wp14aConvoyRankClaims);
export let wp14aBattleReports: typeof sqliteSchema.wp14aBattleReports = bind(sqliteSchema.wp14aBattleReports, pgSchema.wp14aBattleReports);
export let p9Wp14bSocialProfiles: typeof sqliteSchema.p9Wp14bSocialProfiles = bind(sqliteSchema.p9Wp14bSocialProfiles, pgSchema.p9Wp14bSocialProfiles);
export let p9Wp14bFriendLinks: typeof sqliteSchema.p9Wp14bFriendLinks = bind(sqliteSchema.p9Wp14bFriendLinks, pgSchema.p9Wp14bFriendLinks);
export let p9Wp14bFriendDailyActions: typeof sqliteSchema.p9Wp14bFriendDailyActions = bind(sqliteSchema.p9Wp14bFriendDailyActions, pgSchema.p9Wp14bFriendDailyActions);
export let p9Wp14bFlowerGifts: typeof sqliteSchema.p9Wp14bFlowerGifts = bind(sqliteSchema.p9Wp14bFlowerGifts, pgSchema.p9Wp14bFlowerGifts);
export let p9Wp14bChatMessages: typeof sqliteSchema.p9Wp14bChatMessages = bind(sqliteSchema.p9Wp14bChatMessages, pgSchema.p9Wp14bChatMessages);
export let p9Wp14bChatReports: typeof sqliteSchema.p9Wp14bChatReports = bind(sqliteSchema.p9Wp14bChatReports, pgSchema.p9Wp14bChatReports);
export let p9Wp14bEventClaims: typeof sqliteSchema.p9Wp14bEventClaims = bind(sqliteSchema.p9Wp14bEventClaims, pgSchema.p9Wp14bEventClaims);
export let p9Wp14bRewardLedger: typeof sqliteSchema.p9Wp14bRewardLedger = bind(sqliteSchema.p9Wp14bRewardLedger, pgSchema.p9Wp14bRewardLedger);
export let p9Wp14bRankMails: typeof sqliteSchema.p9Wp14bRankMails = bind(sqliteSchema.p9Wp14bRankMails, pgSchema.p9Wp14bRankMails);
export let p97PaymentOrderIntents: typeof sqliteSchema.p97PaymentOrderIntents = bind(
  sqliteSchema.p97PaymentOrderIntents,
  pgSchema.p97PaymentOrderIntents,
);
export let p97EventWindowOverrides: typeof sqliteSchema.p97EventWindowOverrides = bind(
  sqliteSchema.p97EventWindowOverrides,
  pgSchema.p97EventWindowOverrides,
);
export let p97PlayerRechargeLedger: typeof sqliteSchema.p97PlayerRechargeLedger = bind(
  sqliteSchema.p97PlayerRechargeLedger,
  pgSchema.p97PlayerRechargeLedger,
);
export let p97PlayerLimitedShopPurchases: typeof sqliteSchema.p97PlayerLimitedShopPurchases = bind(
  sqliteSchema.p97PlayerLimitedShopPurchases,
  pgSchema.p97PlayerLimitedShopPurchases,
);
export let p97PlayerConsumeLedger: typeof sqliteSchema.p97PlayerConsumeLedger = bind(
  sqliteSchema.p97PlayerConsumeLedger,
  pgSchema.p97PlayerConsumeLedger,
);
export let p97PlayerFundState: typeof sqliteSchema.p97PlayerFundState = bind(
  sqliteSchema.p97PlayerFundState,
  pgSchema.p97PlayerFundState,
);
export let p97PlayerEventTierClaims: typeof sqliteSchema.p97PlayerEventTierClaims = bind(
  sqliteSchema.p97PlayerEventTierClaims,
  pgSchema.p97PlayerEventTierClaims,
);
export let p97GrouponPools: typeof sqliteSchema.p97GrouponPools = bind(
  sqliteSchema.p97GrouponPools,
  pgSchema.p97GrouponPools,
);
export let adminAuditLogs: typeof sqliteSchema.adminAuditLogs = bind(
  sqliteSchema.adminAuditLogs,
  pgSchema.adminAuditLogs,
);
export let systemAnnouncements: typeof sqliteSchema.systemAnnouncements = bind(
  sqliteSchema.systemAnnouncements,
  pgSchema.systemAnnouncements,
);
export let opsRuntimeConfigs: typeof sqliteSchema.opsRuntimeConfigs = bind(
  sqliteSchema.opsRuntimeConfigs,
  pgSchema.opsRuntimeConfigs,
);
export let playerMallPurchases: typeof sqliteSchema.playerMallPurchases = bind(
  sqliteSchema.playerMallPurchases,
  pgSchema.playerMallPurchases,
);
export let playerPrivilegeCards: typeof sqliteSchema.playerPrivilegeCards = bind(
  sqliteSchema.playerPrivilegeCards,
  pgSchema.playerPrivilegeCards,
);
export let playerEggState: typeof sqliteSchema.playerEggState = bind(
  sqliteSchema.playerEggState,
  pgSchema.playerEggState,
);
export let playerEggLogs: typeof sqliteSchema.playerEggLogs = bind(
  sqliteSchema.playerEggLogs,
  pgSchema.playerEggLogs,
);
export let playerCrownApplications: typeof sqliteSchema.playerCrownApplications = bind(
  sqliteSchema.playerCrownApplications,
  pgSchema.playerCrownApplications,
);
export let p9QuizSession: typeof sqliteSchema.p9QuizSession = bind(
  sqliteSchema.p9QuizSession,
  pgSchema.p9QuizSession,
);
