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

/** 行类型与 SQLite 版完全一致（对外契约不变）。 */
export type * from './schema.sqlite.js';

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
