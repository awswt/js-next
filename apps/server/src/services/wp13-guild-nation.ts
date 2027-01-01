/**
 * Phase 9.5 WP13 权威服务：同盟、国战 47 城、天梯、乱斗、要塞、驰援、积分赛、
 * 团战/争霸赛状态与神将榜投影。
 *
 * 约定：
 * - 所有写操作运行在调用方/本文件开启的数据库事务内；
 * - 奖励统一经 applyRewards 发放，并通过 p9_wp13_claim_ledger 唯一约束防重领；
 * - 所有随机结算使用 ctx.nextSeed()，时间使用 ctx.now()；
 * - SQL 占位符统一 `?`，由 Drizzle sql 模板按方言参数化。
 */
import { randomUUID } from 'node:crypto';
import { recordActivityQuestEvent, recordQuestEvent } from './quests.js';
import { loadCraftBetSeed } from './wave7-craft-bet.js';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  BattleReportSchema,
  GuildTasksFileSchema,
  WP13_ASSAULT_DAILY_BATTLES,
  WP13_ASSAULT_DOUBLE_GOLD_COST,
  WP13_ASSAULT_MAX_LEVEL,
  WP13_ASSAULT_REFRESH_INTERVAL_MS,
  WP13_ASSAULT_REVIVE_GOLD_COST,
  WP13_ASSAULT_STAMINA_GOLD_COST,
  WP13_ASSAULT_STAMINA_MAX,
  WP13_ASSAULT_STAMINA_PACK,
  WP13_ASSAULT_STAMINA_START,
  WP13_ASSAULT_STRONGHOLDS_PER_LAYER,
  WP13_BRAWL_ROUNDS,
  WP13_CRAFT_SIGN_MIN_LEVEL,
  WP13_CRAFT_SUPPORT_MATCH_TYPES,
  WP13_GUILD_DONATION_DAILY_LIMIT,
  WP13_POINTRACE_DAILY_FIGHTS,
  WP13_POINTRACE_MAX_LEVEL,
  WP13_TEAMFIGHT_BLUE_SIDE,
  WP13_TEAMFIGHT_CITY_TYPE,
  WP13_TEAMFIGHT_COMMAND_ATTACK,
  WP13_TEAMFIGHT_COMMAND_MINE,
  WP13_TEAMFIGHT_COMMAND_MOVE,
  WP13_TEAMFIGHT_COMMAND_OCCUPY,
  WP13_TEAMFIGHT_COMMAND_SMITH,
  WP13_TEAMFIGHT_NEUTRAL_SIDE,
  WP13_TEAMFIGHT_OCCUPY_SECONDS,
  WP13_TEAMFIGHT_RED_SIDE,
  WP13_TEAMFIGHT_SIGN_MIN_LEVEL,
  Wp13CatalogSchema,
  arenaChestRewards,
  arenaChestTierForRank,
  arenaChallengeCooldownCost,
  arenaSeasonKey,
  assaultBattleCost,
  assaultDailyRewards,
  assaultHeroBattleCost,
  assaultLevelRewards,
  assaultMonsterScore,
  assaultMonsterTypeForBattle,
  assaultMonsterWave,
  assaultScoreTarget,
  assaultStaminaRegen,
  assaultStaminaCost,
  brawlRankForScore,
  brawlRankRewards,
  brawlRoundScore,
  brawlStreakRewards,
  brawlWinRewards,
  buildNationAdjacency,
  canonicalizeHeroGid,
  craftSupportCraftType,
  isCraftSupportMatchType,
  guildCanManageMember,
  guildContributionForDonation,
  guildExpForDonation,
  guildLevelForExp,
  guildMemberCan,
  guildMemberCapacity,
  guildTechUpgradeQuote,
  ladderAllTiers,
  ladderDailyRewards,
  ladderScoreDelta,
  ladderScoreTier,
  ladderSeasonRewards,
  nationBattleContribution,
  nationBattleRewards,
  NATION_RESOURCE_CAP,
  isNationBattleCard,
  isNationEventOpen,
  nationCardBattleModifiers,
  nationCardSetIds,
  nationResourceIncome,
  nationEffectiveDefense,
  nationMarchTime,
  pointRaceLevelForPoints,
  pointRacePointsDelta,
  pointRaceRewardsForLevel,
  projectGodListSlots,
  RESCUE_DEFAULT_SHOP_ID,
  RESCUE_MAX_BONUS_LEVEL,
  RESCUE_NORMAL_QUEST_COUNT,
  RescueRuleError,
  nextRescueBonusLevel,
  parseRescueResourceRows,
  parseRescueSettings,
  pickRescueBonus,
  rescueBonusRange,
  rescueBonusTierForLevel,
  rescueNormalClearedCount,
  rescueStarsForBonusLevel,
  rescueTokenKeyForBonusLevel,
  rescueTokenKeyForTreasureType,
  rescueTokenReward,
  resolveRescueDailyBonus,
  resolveRescueOneClick,
  resolveRescueRefresh,
  resolveRescueRefight,
  resolveRescueResourceExchange,
  resolveRescueShopBuy,
  resolveRescueShopItems,
  type RescueTokenKey,
  resolveCraftSchedule,
  resolveNationBattle,
  resolveReachedNationEventBonuses,
  resolveOriginalTreasureReward,
  selectCraftSupportBonus,
  simulateBattle,
  teamfightBasecampCityId,
  teamfightCityGarrison,
  teamfightMineGatherSeconds,
  teamfightMinedResource,
  teamfightNormalizeEnum,
  teamfightSeasonKey,
  type BattleReport,
  type Reward,
  type Wp13ArenaChest,
  type Wp13ArenaChestClaimResponse,
  type Wp13ArenaEntry,
  type Wp13ArenaStateResponse,
  type Wp13AssaultBattleRequest,
  type Wp13AssaultBattleResponse,
  type Wp13AssaultBuyDoubleResponse,
  type Wp13AssaultBuyStaminaResponse,
  type Wp13AssaultClaimResponse,
  type Wp13AssaultFinishResponse,
  type Wp13AssaultPurchaseRequest,
  type Wp13AssaultRefreshResponse,
  type Wp13AssaultReviveRequest,
  canSaveCraftLegion,
  isCraftSignOpen,
  type Wp13AssaultReviveResponse,
  type Wp13AssaultStateResponse,
  type Wp13BrawlClaimResponse,
  type Wp13BrawlFightResponse,
  type Wp13BrawlHeartenResponse,
  type Wp13BrawlStateResponse,
  type Wp13Catalog,
  type Wp13ClaimRewardResponse,
  type Wp13CreateGuildRequest,
  type Wp13CraftLegionSaveRequest,
  type Wp13CraftLegionSaveResponse,
  type Wp13CraftSignupRecord,
  type Wp13CraftSignupRequest,
  type Wp13CraftSignupResponse,
  type Wp13CraftSupportMatchType,
  type Wp13CraftSupportRecord,
  type Wp13CraftSupportRequest,
  type Wp13CraftSupportResponse,
  type Wp13CraftStateResponse,
  type Wp13DonateGuildRequest,
  type Wp13DonateGuildResponse,
  type Wp13GuildApplication,
  type Wp13GuildListResponse,
  type Wp13GuildMember,
  type Wp13GuildRankingResponse,
  type Wp13GuildRole,
  type Wp13GuildStateResponse,
  type Wp13GuildSummary,
  type Wp13GuildTask,
  type Wp13GuildTaskClaimResponse,
  type Wp13GuildTech,
  type Wp13JoinGuildResponse,
  type Wp13LadderClaimResponse,
  type Wp13LadderMatchResponse,
  type Wp13LadderProfile,
  type Wp13LadderStateResponse,
  type Wp13LadderTier,
  type Wp13ModeSummaryResponse,
  type Wp13NationBattleResponse,
  type Wp13NationCardCraftResponse,
  type Wp13NationCardUseResponse,
  type Wp13NationCity,
  type Wp13NationGarrisonResponse,
  type Wp13NationMarchResponse,
  type Wp13NationStateResponse,
  type Wp13PointRaceChallengeResponse,
  type Wp13PointRaceClaimResponse,
  type Wp13PointRaceRefreshResponse,
  type Wp13PointRaceStateResponse,
  type Wp13RescueChallengeResponse,
  type Wp13RescueDailyBonusResponse,
  type Wp13RescueOneClickResponse,
  type Wp13RescueQuestBuyRequest,
  type Wp13RescueQuestBuyResponse,
  type Wp13RescueRefreshRequest,
  type Wp13RescueRefreshResponse,
  type Wp13RescueResourceExchangeRequest,
  type Wp13RescueResourceExchangeResponse,
  type Wp13RescueShopBuyRequest,
  type Wp13RescueShopBuyResponse,
  type Wp13RescueStateResponse,
  type Wp13TableRow,
  type Wp13TeamfightCommandRequest,
  type Wp13TeamfightCommandResponse,
  type Wp13TeamfightShopBuyRequest,
  type Wp13TeamfightShopBuyResponse,
  type Wp13TeamfightSignResponse,
  type Wp13TeamfightStateResponse,
  type Wp13UpgradeTechResponse,
  type Wp13GodListSummaryResponse,
  type GuildTaskDef,
  type GuildTaskMetric,
  type GuildTaskResetPeriod,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { DatabaseHandle, DbExecutor } from '../db/client.js';
import type { PlayerFormationRow } from '../db/schema.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError, parseStoredJson } from '../lib/errors.js';
import { buildConfiguredEnemyUnits, ensurePlayerEntry, loadOpponentUnits } from './arena.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { ensureWave7CooldownSchema } from '../db/wave7-cooldown.schema.js';
import {
  assertWave7CooldownReady,
  loadWave7CooldownConfig,
  recordWave7CooldownOutcome,
} from './wave7-cooldowns.js';
import { chargeRewards, settle, utcDay } from './phase5.js';
import { ensureAssaultRuntimeSchema } from '../db/wp13-assault-runtime.schema.js';
import { ensureNationRuntimeSchema } from '../db/wp13-nation-runtime.schema.js';
import { ensureTeamfightRuntimeSchema } from '../db/wp13-teamfight-runtime.schema.js';
import { ensureCraftRuntimeSchema } from '../db/wp13-craft-runtime.schema.js';
import { ensureWave7CompetePointsShopSchema } from '../db/wave7-compete-points-shop.schema.js';
import { ensureWave7ModuleSchema } from '../db/wave7-ddl.js';
import {
  awardTeamfightAttackPointsTx,
  awardTeamfightMineCompleteTx,
  awardTeamfightOccupyCompleteTx,
} from './wave7-teamfight-points.js';
import { loadSimpleShopSeed } from './wave7-simple-shop.js';
import {
  addPlayerReputationInTransaction,
  ensurePlayerReputationInTransaction,
} from './player-reputation.js';
import { grantPremiumGeneralAward } from './hero-systems.js';
import { applyRewards } from './rewards.js';

type Row = Wp13TableRow;

interface RawResultLike {
  rows: Record<string, unknown>[];
  rowsAffected?: number;
  rowCount?: number;
}

interface RawExecutor {
  execute?(query: SQL): Promise<RawResultLike>;
  run?(query: SQL): Promise<RawResultLike>;
  all?(query: SQL): Promise<Array<Record<string, unknown>>>;
}

type PlayerState = Awaited<ReturnType<typeof settle>>;

const CATALOG_FILENAME = 'wp13-guild-nation.json';
const catalogCache = new Map<string, Promise<Wp13Catalog>>();

/* -------------------------------------------------------------------------- */
/* T6C-4 同盟任务表驱动                                                         */
/* -------------------------------------------------------------------------- */

const GUILD_TASKS_FILENAME = 'guild-tasks.json';
const guildTasksCache = new Map<string, Promise<GuildTaskDef[]>>();

/** 内置兜底：与改造前 buildGuildTasks 硬编码 4 条任务逐字段一致。 */
const BUILTIN_GUILD_TASKS: readonly GuildTaskDef[] = GuildTasksFileSchema.parse([
  {
    id: 'donate_1',
    title: '同盟捐献 I',
    description: '今日向同盟捐献 1 次资源。',
    metric: 'donations_today',
    target: 1,
    resetPeriod: 'DAILY',
    rewards: [
      { type: 'COPPER', amount: 500 },
      { type: 'SPIRIT', amount: 5 },
    ],
  },
  {
    id: 'donate_3',
    title: '同盟捐献 III',
    description: '今日完成 3 次同盟捐献。',
    metric: 'donations_today',
    target: 3,
    resetPeriod: 'DAILY',
    rewards: [
      { type: 'COPPER', amount: 1200 },
      { type: 'SPIRIT', amount: 12 },
    ],
  },
  {
    id: 'tech_1',
    title: '共研同盟科技',
    description: '同盟任意科技达到 1 级。',
    metric: 'max_tech_level',
    target: 1,
    resetPeriod: 'DAILY',
    rewards: [
      { type: 'COPPER', amount: 800 },
      { type: 'SPIRIT', amount: 10 },
    ],
  },
  {
    id: 'nation_win_1',
    title: '国战首胜',
    description: '本赛季在国战中取得 1 场胜利。',
    metric: 'nation_wins',
    target: 1,
    resetPeriod: 'DAILY',
    rewards: [
      { type: 'COPPER', amount: 2000 },
      { type: 'SPIRIT', amount: 20 },
    ],
  },
]);

export interface LoadGuildTaskDefsOptions {
  /** 表缺失/损坏时的告警回调，缺省为 console.warn */
  warn?: (message: string) => void;
}

/**
 * 读取 <tablesDir>/guild-tasks.json。缺失、JSON 损坏或 schema 非法时回退内置 4 条并告警。
 * 同一 tablesDir 结果缓存（含失败回退结果）。
 */
export async function loadGuildTaskDefs(
  tablesDir: string,
  options: LoadGuildTaskDefsOptions = {},
): Promise<GuildTaskDef[]> {
  const cacheKey = path.resolve(tablesDir);
  let cached = guildTasksCache.get(cacheKey);
  if (!cached) {
    cached = loadGuildTaskDefsUncached(cacheKey, options.warn);
    guildTasksCache.set(cacheKey, cached);
  }
  const defs = await cached;
  return defs.map((def) => ({ ...def, rewards: def.rewards.map((reward) => ({ ...reward })) }));
}

async function loadGuildTaskDefsUncached(
  tablesDir: string,
  warn?: (message: string) => void,
): Promise<GuildTaskDef[]> {
  try {
    const raw = await readFile(path.join(tablesDir, GUILD_TASKS_FILENAME), 'utf8');
    const parsed = GuildTasksFileSchema.parse(JSON.parse(raw) as unknown);
    return parsed;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const emit = warn ?? ((message: string) => console.warn(message));
    emit(`[guild-tasks] 读取 ${GUILD_TASKS_FILENAME} 失败，回退内置同盟任务: ${reason}`);
    return BUILTIN_GUILD_TASKS.map((def) => ({ ...def, rewards: def.rewards.map((reward) => ({ ...reward })) }));
  }
}

/** 仅供测试：清空任务表缓存。 */
export function resetGuildTaskCatalogCacheForTests(): void {
  guildTasksCache.clear();
}

function buildParameterizedSql(text: string, params: readonly unknown[]): SQL {
  const chunks = text.split('?');
  let query: SQL = sql.raw(chunks[0] ?? '');
  for (let index = 0; index < params.length; index += 1) {
    const value = params[index] === undefined ? null : params[index];
    query = sql`${query}${value}${sql.raw(chunks[index + 1] ?? '')}`;
  }
  return query;
}

export async function dbQuery<T extends Record<string, unknown> = Record<string, unknown>>(
  exec: DbExecutor,
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const rawExec = exec as unknown as RawExecutor;
  const query = buildParameterizedSql(text, params);
  if (typeof rawExec.execute === 'function') {
    const result = await rawExec.execute(query);
    return result.rows as T[];
  }
  if (typeof rawExec.all === 'function') {
    const rows = await rawExec.all(query);
    return (Array.isArray(rows) ? rows : []) as T[];
  }
  const result = await rawExec.run!(query);
  return result.rows as T[];
}

const WP13_REQUEST_SCHEMA_MODULE = 'wp13-write-requests';

/**
 * F-05 驰援 / F-06 国战写接口请求级幂等表（TD-SRV-052）。
 * 主键 (player_id, request_id)：同一玩家同一 requestId 只落一次响应快照，弱网重放直接回放首次响应。
 */
export function ensureWp13RequestSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, WP13_REQUEST_SCHEMA_MODULE, ({ big }) => [
    `CREATE TABLE IF NOT EXISTS p9_wp13_write_requests (
      player_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at ${big} NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, request_id)
    )`,
  ]);
}

/** 读取请求级幂等缓存：命中返回首次响应快照，未命中返回 null。 */
export async function readWp13Request<T>(
  tx: DbExecutor,
  playerId: string,
  scope: string,
  requestId: string | undefined,
): Promise<T | null> {
  if (!requestId) return null;
  const rows = await dbQuery(
    tx,
    'SELECT response_json FROM p9_wp13_write_requests WHERE player_id = ? AND request_id = ?',
    [playerId, `${scope}:${requestId}`],
  );
  const raw = rows[0]?.response_json;
  if (typeof raw !== 'string' || raw.length === 0) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** 写入请求级幂等缓存：主键冲突时忽略（并发同 requestId 以首个提交者为准）。 */
export async function saveWp13Request(
  tx: DbExecutor,
  playerId: string,
  scope: string,
  requestId: string | undefined,
  response: unknown,
  now: number,
): Promise<void> {
  if (!requestId) return;
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_write_requests (player_id, request_id, response_json, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (player_id, request_id) DO NOTHING`,
    [playerId, `${scope}:${requestId}`, JSON.stringify(response), now],
  );
}

export function num(row: Row | null | undefined, key: string, fallback = 0): number {
  const value = row?.[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function str(row: Row | null | undefined, key: string, fallback = ''): string {
  const value = row?.[key];
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : fallback;
}

function boolValue(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 't' || value === 'true';
}

function boolParam(ctx: AppContext, value: boolean): boolean | number {
  return ctx.db.dialect === 'postgres' ? value : value ? 1 : 0;
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current !== null && typeof current === 'object'; depth += 1) {
    const record = current as { code?: unknown; message?: unknown; cause?: unknown };
    const code = typeof record.code === 'string' ? record.code : '';
    const message = typeof record.message === 'string' ? record.message.toLowerCase() : '';
    if (
      code === '23505' ||
      code.startsWith('SQLITE_CONSTRAINT') ||
      message.includes('unique constraint') ||
      message.includes('duplicate key')
    ) {
      return true;
    }
    current = record.cause;
  }
  return false;
}

function jsonRewards(rewards: readonly Reward[]): string {
  return JSON.stringify(rewards);
}

function parseRewards(raw: unknown): Reward[] {
  try {
    const parsed = JSON.parse(typeof raw === 'string' ? raw : '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is Reward =>
        entry !== null &&
        typeof entry === 'object' &&
        typeof (entry as Reward).type === 'string' &&
        typeof (entry as Reward).amount === 'number',
    );
  } catch {
    return [];
  }
}

function safeText(value: string, label: string, max = 160): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length > max) throw appError('VALIDATION_ERROR', `${label}长度不得超过 ${max}`);
  return trimmed;
}

/* ------------------------------ 配置加载 --------------------------------- */

async function resolveSeedPath(tablesDir: string, filename: string): Promise<string> {
  const candidates = [
    path.join(tablesDir, filename),
    path.resolve(SERVER_ROOT, '../../data/tables/seed', filename),
  ];
  for (const candidate of candidates) {
    try {
      await readFile(candidate, 'utf8');
      return candidate;
    } catch {
      // try next
    }
  }
  throw appError('INTERNAL_ERROR', `未找到 WP13 配置表 ${filename}`);
}

export async function loadWp13Catalog(ctx: { tables: { dir: string } }): Promise<Wp13Catalog> {
  const cacheKey = `${ctx.tables.dir}::${CATALOG_FILENAME}`;
  let cached = catalogCache.get(cacheKey);
  if (!cached) {
    cached = (async () => {
      const file = await resolveSeedPath(ctx.tables.dir, CATALOG_FILENAME);
      const raw = JSON.parse(await readFile(file, 'utf8')) as unknown;
      return Wp13CatalogSchema.parse(raw);
    })();
    cached.catch(() => catalogCache.delete(cacheKey));
    catalogCache.set(cacheKey, cached);
  }
  return cached;
}

export function rowsOf(catalog: Wp13Catalog, table: string): Row[] {
  return catalog.tables[table] ?? [];
}

function buildWp13GuardUnits(
  tables: AppContext['tables'],
  options: {
    prefix: string;
    level: number;
    star: number;
    count: number;
    rotation?: number;
  },
): ReturnType<typeof buildConfiguredEnemyUnits> {
  const pool = tables.gameConfig.maze.guardPool;
  if (pool.length === 0) throw appError('INTERNAL_ERROR', '战斗配置缺少守卫池');
  const count = Math.max(1, Math.min(8, Math.floor(options.count)));
  const rotation = Math.max(0, Math.floor(options.rotation ?? 0));
  const entries = Array.from({ length: count }, (_, index) => {
    const source = pool[(index + rotation) % pool.length]!;
    return {
      templateId: source.templateId,
      level: Math.max(source.level, Math.max(1, Math.floor(options.level))),
      star: Math.max(source.star, Math.max(1, Math.min(5, Math.floor(options.star)))),
      slot: index,
    };
  });
  return buildConfiguredEnemyUnits(tables, entries, options.prefix);
}

async function loadWp13PlayerContext(
  repos: Repositories,
  tables: AppContext['tables'],
  playerId: string,
  damageBonus = 0,
) {
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const battleContext = await loadPlayerBattleContext(repos, tables, playerId, techSpirit);
  if (battleContext.units.length === 0) {
    throw appError('FORMATION_INVALID', '请先布阵再参与战斗');
  }
  if (damageBonus <= 0) return battleContext;
  return {
    ...battleContext,
    units: battleContext.units.map((unit) => ({
      ...unit,
      dmgBonus: Math.min(10, (unit.dmgBonus ?? 0) + damageBonus),
    })),
  };
}

function brawlHeartenDamageBonus(catalog: Wp13Catalog, level: number): number {
  return rowsOf(catalog, 'brawl_heartenings')
    .filter((row) => {
      const id = Math.floor(num(row, 'id'));
      return id > 0 && id <= level;
    })
    .reduce((sum, row) => sum + Math.max(0, num(row, 'effect')) / 100, 0);
}

async function findWp13ReplayByStageId(
  tx: DbExecutor,
  playerId: string,
  stageId: string,
): Promise<{ id: string; report: BattleReport } | null> {
  const rows = await dbQuery(
    tx,
    `SELECT id, report_json FROM battle_replays
     WHERE player_id = ? AND stage_id = ?
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    [playerId, stageId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: str(row, 'id'),
    report: parseStoredJson(
      BattleReportSchema,
      str(row, 'report_json'),
      'battle_replays.report_json',
    ),
  };
}

async function saveWp13Replay(
  repos: Repositories,
  input: {
    playerId: string;
    opponentId: string;
    mode: 'PVE' | 'PVP';
    stageId: string;
    seed: number;
    won: boolean;
    report: BattleReport;
    rewards: readonly Reward[];
    now: number;
  },
): Promise<string> {
  const replayId = randomUUID();
  await repos.replays.create({
    id: replayId,
    playerId: input.playerId,
    opponentId: input.opponentId,
    mode: input.mode,
    stageId: input.stageId,
    seed: input.seed,
    won: input.won,
    reportJson: JSON.stringify(input.report),
    rewardsJson: JSON.stringify(input.rewards),
    createdAt: input.now,
  });
  return replayId;
}

export async function getWp13Catalog(ctx: Pick<AppContext, 'tables'>): Promise<Wp13Catalog> {
  return loadWp13Catalog(ctx);
}

export async function getWp13Summary(
  ctx: Pick<AppContext, 'tables'>,
): Promise<Wp13ModeSummaryResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const tables = catalog.tables;
  const countRows = (name: string) => tables[name]?.length ?? 0;
  return {
    catalog: {
      schemaVersion: 1,
      tableCount: Object.keys(tables).length,
      rowCount: Object.values(tables).reduce((sum, rows) => sum + rows.length, 0),
      missing: Array.isArray(catalog.meta.missing)
        ? catalog.meta.missing.filter((item): item is string => typeof item === 'string')
        : [],
      presetDuelGenerals: countRows('preset_duel_generals'),
    },
    overview: {
      guildTables: Object.keys(tables).filter((name) => name.startsWith('guild_')).length,
      nationCities: countRows('nation_city_templates'),
      ladderTiers: countRows('ladder_bonusrank_templates'),
      brawlRounds: WP13_BRAWL_ROUNDS,
      teamfightCities: countRows('teamfight_city_templates'),
      assaultLevels: countRows('assault_stronghold_levels'),
      rescueQuests: countRows('rescue_quest_templates'),
      craftBets: countRows('craftworld_bets'),
      pointRaceBonuses: countRows('pointrace_bonuss'),
      arenaTiers: rowsOf(catalog, 'arena_bonuss').filter((row) => num(row, 'id') > 0).length,
      godListSlots: countRows('god_list_slot_templates'),
    },
  };
}

/* ------------------------------ 通用落库 --------------------------------- */

async function insertClaimLedger(
  tx: DbExecutor,
  playerId: string,
  claimType: string,
  claimKey: string,
  rewards: readonly Reward[],
  now: number,
): Promise<void> {
  try {
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_claim_ledger (player_id, claim_type, claim_key, rewards_json, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [playerId, claimType, claimKey, jsonRewards(rewards), now],
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw appError('CONFLICT', '该奖励已领取', { claimType, claimKey });
    }
    throw error;
  }
}

async function grantClaim(
  tx: DbExecutor,
  ctx: AppContext,
  playerId: string,
  claimType: string,
  claimKey: string,
  rewards: readonly Reward[],
  now: number,
): Promise<{ rewards: Reward[]; playerState: PlayerState }> {
  const repos = createRepositories(tx);
  const clean = rewards.filter((entry) => entry.amount > 0).map((entry) => ({ ...entry }));
  await insertClaimLedger(tx, playerId, claimType, claimKey, clean, now);
  const applied = await applyRewards(repos, ctx.tables, playerId, clean, now);
  const playerState = await settle(repos, ctx.tables, playerId, now);
  return { rewards: applied, playerState };
}

async function claimedKeys(
  tx: DbExecutor,
  playerId: string,
  claimType: string,
): Promise<Set<string>> {
  const rows = await dbQuery(
    tx,
    'SELECT claim_key FROM p9_wp13_claim_ledger WHERE player_id = ? AND claim_type = ?',
    [playerId, claimType],
  );
  return new Set(rows.map((row) => str(row, 'claim_key')));
}

async function debit(
  tx: DbExecutor,
  playerId: string,
  cost: Reward[],
  now: number,
): Promise<void> {
  const repos = createRepositories(tx);
  if (cost.length > 0) await chargeRewards(repos, playerId, cost, now);
}

function roleRank(role: Wp13GuildRole): number {
  return role === 'LEADER' ? 4 : role === 'OFFICER' ? 3 : role === 'ELITE' ? 2 : 1;
}

function parseRole(value: unknown): Wp13GuildRole {
  return value === 'LEADER' || value === 'OFFICER' || value === 'ELITE' ? value : 'MEMBER';
}

function parseJoinPolicy(value: unknown): 'OPEN' | 'APPROVAL' {
  return value === 'APPROVAL' ? 'APPROVAL' : 'OPEN';
}

/* ------------------------------ 同盟 ------------------------------------- */

async function loadGuildSummary(
  tx: DbExecutor,
  catalog: Wp13Catalog,
  guildId: string,
): Promise<Wp13GuildSummary | null> {
  const rows = await dbQuery(
    tx,
    `SELECT g.*, p.name AS leader_name,
            (SELECT COUNT(*) FROM p9_wp13_guild_members m WHERE m.guild_id = g.id) AS member_count
     FROM p9_wp13_guilds g
     JOIN players p ON p.id = g.leader_player_id
     WHERE g.id = ?`,
    [guildId],
  );
  const row = rows[0];
  if (!row) return null;
  const levelState = guildLevelForExp(num(row, 'exp'), rowsOf(catalog, 'guild_exps'));
  return {
    id: str(row, 'id'),
    name: str(row, 'name'),
    tag: str(row, 'tag'),
    description: str(row, 'description'),
    leaderPlayerId: str(row, 'leader_player_id'),
    leaderName: str(row, 'leader_name', '盟主'),
    joinPolicy: parseJoinPolicy(row.join_policy),
    level: Math.max(levelState.level, num(row, 'level', 1)),
    exp: num(row, 'exp'),
    expToNext: Math.max(1, levelState.expToNext),
    contribution: num(row, 'contribution'),
    reputation: num(row, 'reputation'),
    memberCount: num(row, 'member_count'),
    capacity: guildMemberCapacity(levelState.level),
    createdAt: num(row, 'created_at'),
    updatedAt: num(row, 'updated_at'),
  };
}

/**
 * 任务领取周期键：DAILY→UTC 日（YYYY-MM-DD），WEEKLY→ISO 周（YYYY-Www），NONE→终身固定键 ALL。
 * ref: 任务单 T6C-4 第 1 条 resetPeriod 字段（WAVE-6C-TASK-LIST.md）；契约 date_key=UTC YYYY-MM-DD
 */
export function guildTaskPeriodKey(resetPeriod: GuildTaskResetPeriod, now: number): string {
  if (resetPeriod === 'NONE') return 'ALL';
  if (resetPeriod === 'WEEKLY') return isoWeekKey(now);
  return utcDay(now);
}

function isoWeekKey(now: number): string {
  const date = new Date(now);
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = day.getUTCDay() || 7; // 周一=1 ... 周日=7
  day.setUTCDate(day.getUTCDate() + 4 - weekday); // 当周周四决定 ISO 周年
  const isoYear = day.getUTCFullYear();
  const yearStart = Date.UTC(isoYear, 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${isoYear}-W${String(week).padStart(2, '0')}`;
}

/** now 所在 UTC 周的周一与当日 YYYY-MM-DD（用于 WEEKLY 周期按 date_key 区间过滤）。 */
function isoWeekRange(now: number): { start: string; end: string } {
  const date = new Date(now);
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = day.getUTCDay() || 7;
  day.setUTCDate(day.getUTCDate() - (weekday - 1));
  return { start: utcDay(day.getTime()), end: utcDay(now) };
}

interface GuildTaskMetricRequest {
  metric: GuildTaskMetric;
  resetPeriod: GuildTaskResetPeriod;
}

/**
 * 按 (metric, resetPeriod) 组合计算任务进度：
 * - guild_lottery_draws / guild_tree_water 保持当日过滤（date_key = UTC 今日）
 * - guild_boss_hits 按 resetPeriod 统计 guild_boss_records.created_at（每次命中一行，UTC 毫秒）：
 *   DAILY=当日命中次数，WEEKLY=本周一 00:00 起 7 日内命中次数，NONE=该玩家全部命中次数
 *   （与 wave6c-guild-boss.ts 的 countTodayHits 同源，不再依赖 guild_boss_damage.hits 的累计展示字段，
 *    避免跨日后 date_key 为最近命中日的累计行被误当作当日次数）
 * - 其余指标（donations_today / max_tech_level / nation_wins）与 resetPeriod 无关，按当前值填给所有请求周期
 */
async function loadGuildTaskProgress(
  tx: DbExecutor,
  playerId: string,
  guildId: string,
  member: Row | null,
  now: number,
  requests: readonly GuildTaskMetricRequest[],
): Promise<Map<string, number>> {
  const dateKey = utcDay(now);
  const progress = new Map<string, number>();
  const metrics = new Set(requests.map((request) => request.metric));
  const periodsOf = (metric: GuildTaskMetric): Set<GuildTaskResetPeriod> =>
    new Set(
      requests.filter((request) => request.metric === metric).map((request) => request.resetPeriod),
    );
  const setAllPeriods = (metric: GuildTaskMetric, value: number): void => {
    for (const period of periodsOf(metric)) progress.set(`${metric}:${period}`, value);
  };

  if (metrics.has('donations_today')) {
    setAllPeriods(
      'donations_today',
      str(member, 'last_donate_date') === dateKey ? num(member, 'donations_today') : 0,
    );
  }
  if (metrics.has('max_tech_level')) {
    const techRows = await dbQuery(
      tx,
      'SELECT COALESCE(MAX(level), 0) AS max_level FROM p9_wp13_guild_techs WHERE guild_id = ?',
      [guildId],
    );
    setAllPeriods('max_tech_level', num(techRows[0], 'max_level'));
  }
  if (metrics.has('nation_wins')) {
    const seasonKey = arenaSeasonKey(now);
    const nationRows = await dbQuery(
      tx,
      'SELECT wins FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?',
      [playerId, seasonKey],
    );
    setAllPeriods('nation_wins', num(nationRows[0], 'wins'));
  }
  if (metrics.has('guild_lottery_draws')) {
    // ref: 任务单 T6C-4 第 3 条 guild_lottery_draws；表列 guild_lottery_draws(guild_id, player_id, date_key, draws)
    const lotteryRows = await dbQuery(
      tx,
      'SELECT COALESCE(SUM(draws), 0) AS total FROM guild_lottery_draws WHERE guild_id = ? AND player_id = ? AND date_key = ?',
      [guildId, playerId, dateKey],
    );
    setAllPeriods('guild_lottery_draws', num(lotteryRows[0], 'total'));
  }
  if (metrics.has('guild_tree_water')) {
    // ref: 任务单 T6C-4 第 3 条 guild_tree_water；表列 guild_tree_participants(guild_id, player_id, date_key, water_times)
    const treeRows = await dbQuery(
      tx,
      'SELECT COALESCE(SUM(water_times), 0) AS total FROM guild_tree_participants WHERE guild_id = ? AND player_id = ? AND date_key = ?',
      [guildId, playerId, dateKey],
    );
    setAllPeriods('guild_tree_water', num(treeRows[0], 'total'));
  }
  if (metrics.has('guild_boss_hits')) {
    // ref: 任务单 T6C-4 第 3 条 guild_boss_hits（当日命中次数）+ wave6c-guild-boss.ts countTodayHits（guild_boss_records 按 created_at 统计）
    const dayStart = Math.floor(now / 86_400_000) * 86_400_000;
    const dayEnd = dayStart + 86_400_000;
    for (const period of periodsOf('guild_boss_hits')) {
      let total = 0;
      if (period === 'DAILY') {
        const rows = await dbQuery(
          tx,
          'SELECT COUNT(*) AS total FROM guild_boss_records WHERE guild_id = ? AND player_id = ? AND created_at >= ? AND created_at < ?',
          [guildId, playerId, dayStart, dayEnd],
        );
        total = num(rows[0], 'total');
      } else if (period === 'WEEKLY') {
        const range = isoWeekRange(now);
        const weekStart = Date.parse(`${range.start}T00:00:00.000Z`);
        const weekEnd = weekStart + 7 * 86_400_000;
        const rows = await dbQuery(
          tx,
          'SELECT COUNT(*) AS total FROM guild_boss_records WHERE guild_id = ? AND player_id = ? AND created_at >= ? AND created_at < ?',
          [guildId, playerId, weekStart, weekEnd],
        );
        total = num(rows[0], 'total');
      } else {
        const rows = await dbQuery(
          tx,
          'SELECT COUNT(*) AS total FROM guild_boss_records WHERE guild_id = ? AND player_id = ?',
          [guildId, playerId],
        );
        total = num(rows[0], 'total');
      }
      progress.set(`guild_boss_hits:${period}`, total);
    }
  }
  return progress;
}

/** 导出供测试：按给定任务定义（缺省内置 4 条）计算任务进度与可领取状态。 */
export async function buildGuildTasks(
  tx: DbExecutor,
  playerId: string,
  guildId: string,
  guild: Wp13GuildSummary,
  member: Row | null,
  now: number,
  taskDefs: readonly GuildTaskDef[] = BUILTIN_GUILD_TASKS,
): Promise<Wp13GuildTask[]> {
  const claimed = await claimedKeys(tx, playerId, 'guild_task');
  const progressByKey = await loadGuildTaskProgress(
    tx,
    playerId,
    guildId,
    member,
    now,
    taskDefs.map((def) => ({ metric: def.metric, resetPeriod: def.resetPeriod })),
  );
  // 任务定义中 guild 仅用于保持既有调用签名兼容；进度按 (metric, resetPeriod) 解析。
  void guild;
  return taskDefs.map((def) => {
    // ref: 任务单 T6C-4 第 1 条字段 resetPeriod；DAILY 用 utcDay(now)、NONE 用固定键 ALL
    const claimKey = `${guildTaskPeriodKey(def.resetPeriod, now)}:${def.id}`;
    const isClaimed = claimed.has(claimKey);
    const rawProgress = progressByKey.get(`${def.metric}:${def.resetPeriod}`) ?? 0;
    const progress = Math.max(0, Math.min(def.target, Math.floor(rawProgress)));
    return {
      id: def.id,
      title: def.title,
      description: def.description,
      progress,
      target: def.target,
      claimed: isClaimed,
      claimable: !isClaimed && progress >= def.target,
      rewards: def.rewards.map((reward) => ({ ...reward })),
    };
  });
}

async function getGuildStateTx(
  tx: DbExecutor,
  ctx: AppContext,
  playerId: string,
  now: number,
  catalog: Wp13Catalog,
): Promise<Wp13GuildStateResponse> {
  const memberRows = await dbQuery(
    tx,
    'SELECT guild_id, role, contribution, donations_today, last_donate_date, joined_at FROM p9_wp13_guild_members WHERE player_id = ?',
    [playerId],
  );
  const member = memberRows[0] ?? null;
  if (!member) {
    const pending = await dbQuery(
      tx,
      `SELECT guild_id FROM p9_wp13_guild_applications
       WHERE player_id = ? AND status = 'PENDING' ORDER BY created_at DESC LIMIT 1`,
      [playerId],
    );
    return {
      guild: null,
      membership: null,
      members: [],
      techs: [],
      tasks: [],
      applications: [],
      pendingApplicationGuildId: pending[0] ? str(pending[0], 'guild_id') : null,
    };
  }
  const guildId = str(member, 'guild_id');
  const guild = await loadGuildSummary(tx, catalog, guildId);
  if (!guild) throw appError('INTERNAL_ERROR', '同盟成员引用了不存在的同盟');
  const role = parseRole(member.role);

  const memberList = await dbQuery(
    tx,
    `SELECT m.player_id, m.role, m.contribution, m.joined_at, p.name, p.level
     FROM p9_wp13_guild_members m
     JOIN players p ON p.id = m.player_id
     WHERE m.guild_id = ?
     ORDER BY CASE m.role WHEN 'LEADER' THEN 0 WHEN 'OFFICER' THEN 1 WHEN 'ELITE' THEN 2 ELSE 3 END,
              m.contribution DESC, m.player_id ASC`,
    [guildId],
  );
  const members: Wp13GuildMember[] = memberList.map((row) => ({
    playerId: str(row, 'player_id'),
    name: str(row, 'name'),
    level: Math.max(1, Math.floor(num(row, 'level', 1))),
    role: parseRole(row.role),
    contribution: Math.max(0, Math.floor(num(row, 'contribution'))),
    joinedAt: Math.max(0, Math.floor(num(row, 'joined_at'))),
  }));

  const techTemplates = [...rowsOf(catalog, 'guild_tech_templates')].sort(
    (a, b) => num(a, 'id') - num(b, 'id'),
  );
  const techLevelRows = await dbQuery(
    tx,
    'SELECT tech_id, level FROM p9_wp13_guild_techs WHERE guild_id = ?',
    [guildId],
  );
  const techLevels = new Map(techLevelRows.map((row) => [num(row, 'tech_id'), num(row, 'level')]));
  const requirements = rowsOf(catalog, 'guild_tech_upgrade_requirements');
  const techs: Wp13GuildTech[] = techTemplates.map((template) => {
    const techId = Math.max(1, Math.floor(num(template, 'id')));
    const currentLevel = techLevels.get(techId) ?? 0;
    const quote = guildTechUpgradeQuote(currentLevel, guild.contribution, requirements);
    return {
      id: techId,
      name: str(template, 'name', `同盟科技${techId}`),
      description: str(template, 'desc'),
      level: currentLevel,
      nextLevel: quote.nextLevel,
      nextRequirement: quote.requirement,
      maxLevel: Math.max(1, quote.maxLevel),
    };
  });

  let applications: Wp13GuildApplication[] = [];
  if (role === 'LEADER' || role === 'OFFICER') {
    const appRows = await dbQuery(
      tx,
      `SELECT a.id, a.guild_id, a.player_id, a.status, a.created_at, p.name AS player_name
       FROM p9_wp13_guild_applications a
       JOIN players p ON p.id = a.player_id
       WHERE a.guild_id = ? AND a.status = 'PENDING'
       ORDER BY a.created_at ASC`,
      [guildId],
    );
    applications = appRows.map((row) => ({
      id: str(row, 'id'),
      guildId: str(row, 'guild_id'),
      playerId: str(row, 'player_id'),
      playerName: str(row, 'player_name', '申请人'),
      status: 'PENDING',
      createdAt: num(row, 'created_at'),
    }));
  }

  const dateKey = utcDay(now);
  const donationsToday =
    str(member, 'last_donate_date') === dateKey ? num(member, 'donations_today') : 0;
  const taskDefs = await loadGuildTaskDefs(ctx.tables.dir);
  const tasks = await buildGuildTasks(tx, playerId, guildId, guild, member, now, taskDefs);
  return {
    guild,
    membership: {
      role,
      contribution: Math.max(0, Math.floor(num(member, 'contribution'))),
      donationsToday,
      donationsLimit: WP13_GUILD_DONATION_DAILY_LIMIT,
      canManage: role === 'LEADER' || role === 'OFFICER',
    },
    members,
    techs,
    tasks,
    applications,
    pendingApplicationGuildId: null,
  };
}

export async function getGuildState(ctx: AppContext, playerId: string): Promise<Wp13GuildStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction((tx) => getGuildStateTx(tx, ctx, playerId, now, catalog));
}

export async function listGuilds(
  ctx: AppContext,
  query: string,
): Promise<Wp13GuildListResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const q = query.trim().slice(0, 24);
  const now = ctx.now();
  void now;
  return ctx.db.withTransaction(async (tx) => {
    const like = `%${q}%`;
    const rows = await dbQuery(
      tx,
      `SELECT g.id FROM p9_wp13_guilds g
       WHERE g.name LIKE ? OR g.tag LIKE ?
       ORDER BY g.level DESC, g.exp DESC, g.reputation DESC, g.contribution DESC, g.id ASC
       LIMIT 50`,
      [like, like],
    );
    const guilds: Wp13GuildSummary[] = [];
    for (const row of rows) {
      const summary = await loadGuildSummary(tx, catalog, str(row, 'id'));
      if (summary) guilds.push(summary);
    }
    return { guilds };
  });
}

export async function createGuild(
  ctx: AppContext,
  playerId: string,
  body: Wp13CreateGuildRequest,
): Promise<Wp13GuildStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const name = safeText(body.name, '同盟名称', 24);
  if (name.length < 2) throw appError('VALIDATION_ERROR', '同盟名称至少需要 2 个字符');
  const tag = body.tag ? safeText(body.tag, '同盟标签', 8) : '';
  const description = body.description ? safeText(body.description, '同盟公告', 160) : '';
  return ctx.db.withTransaction(async (tx) => {
    const current = await dbQuery(
      tx,
      'SELECT guild_id FROM p9_wp13_guild_members WHERE player_id = ?',
      [playerId],
    );
    if (current.length > 0) throw appError('CONFLICT', '已加入同盟，无法重复创建');
    const nameRows = await dbQuery(
      tx,
      'SELECT id FROM p9_wp13_guilds WHERE name_key = ?',
      [name.toLowerCase()],
    );
    if (nameRows.length > 0) throw appError('CONFLICT', '同名同盟已存在');
    const guildId = randomUUID();
    try {
      await dbQuery(
        tx,
        `INSERT INTO p9_wp13_guilds
          (id, name, name_key, tag, description, leader_player_id, join_policy, level, exp, contribution, reputation, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)`,
        [
          guildId,
          name,
          name.toLowerCase(),
          tag,
          description,
          playerId,
          body.joinPolicy ?? 'OPEN',
          now,
          now,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw appError('CONFLICT', '同名同盟已存在');
      throw error;
    }
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_guild_members
        (guild_id, player_id, role, contribution, donations_today, last_donate_date, joined_at, updated_at)
       VALUES (?, ?, 'LEADER', 0, 0, NULL, ?, ?)`,
      [guildId, playerId, now, now],
    );
    for (const template of rowsOf(catalog, 'guild_tech_templates')) {
      await dbQuery(
        tx,
        `INSERT INTO p9_wp13_guild_techs (guild_id, tech_id, level, updated_at)
         VALUES (?, ?, 0, ?) ON CONFLICT (guild_id, tech_id) DO NOTHING`,
        [guildId, Math.max(1, Math.floor(num(template, 'id'))), now],
      );
    }
    await dbQuery(
      tx,
      `UPDATE p9_wp13_guild_applications SET status = 'REJECTED', resolved_at = ?
       WHERE player_id = ? AND status = 'PENDING'`,
      [now, playerId],
    );
    await recordQuestEvent(createRepositories(tx), ctx.tables, playerId, { conditionTypes: [29, 31], now });
    return getGuildStateTx(tx, ctx, playerId, now, catalog);
  });
}

export async function joinGuild(
  ctx: AppContext,
  playerId: string,
  guildId: string,
): Promise<Wp13JoinGuildResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const lock = ctx.db.dialect === 'postgres' ? ' FOR UPDATE' : '';
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const existing = await dbQuery(
      tx,
      'SELECT guild_id FROM p9_wp13_guild_members WHERE player_id = ?',
      [playerId],
    );
    if (existing.length > 0) throw appError('CONFLICT', '已加入其他同盟');
    const lockedGuild = await dbQuery(
      tx,
      `SELECT id FROM p9_wp13_guilds WHERE id = ?${lock}`,
      [guildId],
    );
    if (lockedGuild.length === 0) throw appError('NOT_FOUND', '同盟不存在');
    const guild = await loadGuildSummary(tx, catalog, guildId);
    if (!guild) throw appError('NOT_FOUND', '同盟不存在');
    if (guild.memberCount >= guild.capacity) throw appError('CONFLICT', '同盟成员已满');
    if (guild.joinPolicy === 'APPROVAL') {
      await dbQuery(
        tx,
        `INSERT INTO p9_wp13_guild_applications (id, guild_id, player_id, status, created_at, resolved_at)
         VALUES (?, ?, ?, 'PENDING', ?, NULL)
         ON CONFLICT (guild_id, player_id) DO UPDATE SET
           status = 'PENDING', created_at = excluded.created_at, resolved_at = NULL`,
        [randomUUID(), guildId, playerId, now],
      );
      const state = await getGuildStateTx(tx, ctx, playerId, now, catalog);
      return { status: 'PENDING' as const, guild, state };
    }
    try {
      await dbQuery(
        tx,
        `INSERT INTO p9_wp13_guild_members
          (guild_id, player_id, role, contribution, donations_today, last_donate_date, joined_at, updated_at)
         VALUES (?, ?, 'MEMBER', 0, 0, NULL, ?, ?)`,
        [guildId, playerId, now, now],
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw appError('CONFLICT', '已加入同盟');
      throw error;
    }
    await dbQuery(
      tx,
      `UPDATE p9_wp13_guild_applications SET status = 'REJECTED', resolved_at = ?
       WHERE player_id = ? AND status = 'PENDING'`,
      [now, playerId],
    );
    await recordQuestEvent(createRepositories(tx), ctx.tables, playerId, {
      conditionTypes: [29, 31],
      now,
    });
    const state = await getGuildStateTx(tx, ctx, playerId, now, catalog);
    return { status: 'JOINED' as const, guild: state.guild ?? guild, state };
  });
}

async function requireMembership(
  tx: DbExecutor,
  playerId: string,
): Promise<{ guildId: string; role: Wp13GuildRole; row: Row }> {
  const rows = await dbQuery(
    tx,
    'SELECT guild_id, player_id, role, contribution, donations_today, last_donate_date FROM p9_wp13_guild_members WHERE player_id = ?',
    [playerId],
  );
  const row = rows[0];
  if (!row) throw appError('PREREQUISITE_NOT_MET', '尚未加入同盟');
  return { guildId: str(row, 'guild_id'), role: parseRole(row.role), row };
}

export async function resolveGuildApplication(
  ctx: AppContext,
  playerId: string,
  applicationId: string,
  approve: boolean,
): Promise<Wp13GuildStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const lock = ctx.db.dialect === 'postgres' ? ' FOR UPDATE' : '';
  return ctx.db.withTransaction(async (tx) => {
    const actor = await requireMembership(tx, playerId);
    if (!guildMemberCan(actor.role, 'APPROVE')) {
      throw appError('FORBIDDEN', '仅盟主或官员可审批申请');
    }
    await dbQuery(
      tx,
      `SELECT id FROM p9_wp13_guilds WHERE id = ?${lock}`,
      [actor.guildId],
    );
    const apps = await dbQuery(
      tx,
      `SELECT * FROM p9_wp13_guild_applications
       WHERE id = ? AND guild_id = ? AND status = 'PENDING'${lock}`,
      [applicationId, actor.guildId],
    );
    const app = apps[0];
    if (!app) throw appError('NOT_FOUND', '入盟申请不存在或已处理');
    if (!approve) {
      await dbQuery(
        tx,
        `UPDATE p9_wp13_guild_applications SET status = 'REJECTED', resolved_at = ? WHERE id = ?`,
        [now, applicationId],
      );
      return getGuildStateTx(tx, ctx, playerId, now, catalog);
    }
    const guild = await loadGuildSummary(tx, catalog, actor.guildId);
    if (!guild) throw appError('NOT_FOUND', '同盟不存在');
    if (guild.memberCount >= guild.capacity) throw appError('CONFLICT', '同盟成员已满');
    const applicantId = str(app, 'player_id');
    const repos = createRepositories(tx);
    await repos.players.findByIdForUpdate(applicantId);
    const hasGuild = await dbQuery(
      tx,
      'SELECT guild_id FROM p9_wp13_guild_members WHERE player_id = ?',
      [applicantId],
    );
    if (hasGuild.length > 0) throw appError('CONFLICT', '申请人已加入其他同盟');
    await dbQuery(
      tx,
      `UPDATE p9_wp13_guild_applications SET status = 'APPROVED', resolved_at = ? WHERE id = ?`,
      [now, applicationId],
    );
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_guild_members
        (guild_id, player_id, role, contribution, donations_today, last_donate_date, joined_at, updated_at)
       VALUES (?, ?, 'MEMBER', 0, 0, NULL, ?, ?)`,
      [actor.guildId, applicantId, now, now],
    );
    return getGuildStateTx(tx, ctx, playerId, now, catalog);
  });
}

export async function updateGuildMemberRole(
  ctx: AppContext,
  playerId: string,
  targetPlayerId: string,
  role: 'OFFICER' | 'ELITE' | 'MEMBER',
): Promise<Wp13GuildStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const actor = await requireMembership(tx, playerId);
    if (actor.role !== 'LEADER' && actor.role !== 'OFFICER') {
      throw appError('FORBIDDEN', '没有调整职位的权限');
    }
    if (playerId === targetPlayerId) throw appError('CONFLICT', '不能调整自己的职位');
    const targetRows = await dbQuery(
      tx,
      'SELECT role FROM p9_wp13_guild_members WHERE guild_id = ? AND player_id = ?',
      [actor.guildId, targetPlayerId],
    );
    const targetRow = targetRows[0];
    if (!targetRow) throw appError('NOT_FOUND', '目标成员不存在');
    const targetRole = parseRole(targetRow.role);
    if (targetRole === 'LEADER') throw appError('FORBIDDEN', '不能调整盟主职位');
    if (actor.role === 'OFFICER' && (role === 'OFFICER' || targetRole !== 'MEMBER')) {
      throw appError('FORBIDDEN', '官员只能管理普通成员');
    }
    await dbQuery(
      tx,
      'UPDATE p9_wp13_guild_members SET role = ?, updated_at = ? WHERE guild_id = ? AND player_id = ?',
      [role, now, actor.guildId, targetPlayerId],
    );
    return getGuildStateTx(tx, ctx, playerId, now, catalog);
  });
}

export async function transferGuildLeader(
  ctx: AppContext,
  playerId: string,
  targetPlayerId: string,
): Promise<Wp13GuildStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const actor = await requireMembership(tx, playerId);
    if (actor.role !== 'LEADER') throw appError('FORBIDDEN', '仅盟主可禅让');
    if (targetPlayerId === playerId) throw appError('CONFLICT', '不能禅让给自己');
    const targets = await dbQuery(
      tx,
      'SELECT role FROM p9_wp13_guild_members WHERE guild_id = ? AND player_id = ?',
      [actor.guildId, targetPlayerId],
    );
    if (!targets[0]) throw appError('NOT_FOUND', '目标成员不存在');
    await dbQuery(
      tx,
      'UPDATE p9_wp13_guild_members SET role = ?, updated_at = ? WHERE guild_id = ? AND player_id = ?',
      ['OFFICER', now, actor.guildId, playerId],
    );
    await dbQuery(
      tx,
      'UPDATE p9_wp13_guild_members SET role = ?, updated_at = ? WHERE guild_id = ? AND player_id = ?',
      ['LEADER', now, actor.guildId, targetPlayerId],
    );
    await dbQuery(
      tx,
      'UPDATE p9_wp13_guilds SET leader_player_id = ?, updated_at = ? WHERE id = ?',
      [targetPlayerId, now, actor.guildId],
    );
    return getGuildStateTx(tx, ctx, playerId, now, catalog);
  });
}

export async function kickGuildMember(
  ctx: AppContext,
  playerId: string,
  targetPlayerId: string,
): Promise<Wp13GuildStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const actor = await requireMembership(tx, playerId);
    if (!guildMemberCan(actor.role, 'KICK') || actor.role === 'ELITE') {
      throw appError('FORBIDDEN', '没有踢出成员的权限');
    }
    if (targetPlayerId === playerId) throw appError('CONFLICT', '不能踢出自己');
    const targets = await dbQuery(
      tx,
      'SELECT role FROM p9_wp13_guild_members WHERE guild_id = ? AND player_id = ?',
      [actor.guildId, targetPlayerId],
    );
    const targetRow = targets[0];
    if (!targetRow) throw appError('NOT_FOUND', '目标成员不存在');
    const targetRole = parseRole(targetRow.role);
    if (!guildCanManageMember(actor.role, targetRole)) {
      throw appError('FORBIDDEN', '无权管理该职位成员');
    }
    await dbQuery(
      tx,
      'DELETE FROM p9_wp13_guild_members WHERE guild_id = ? AND player_id = ?',
      [actor.guildId, targetPlayerId],
    );
    return getGuildStateTx(tx, ctx, playerId, now, catalog);
  });
}

export async function leaveGuild(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13GuildStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const member = await requireMembership(tx, playerId);
    if (member.role === 'LEADER') {
      const countRows = await dbQuery(
        tx,
        'SELECT COUNT(*) AS c FROM p9_wp13_guild_members WHERE guild_id = ?',
        [member.guildId],
      );
      if (num(countRows[0], 'c') > 1) {
        throw appError('CONFLICT', '盟主退出前请先禅让给其他成员');
      }
      await dbQuery(tx, 'DELETE FROM p9_wp13_guilds WHERE id = ?', [member.guildId]);
    } else {
      await dbQuery(
        tx,
        'DELETE FROM p9_wp13_guild_members WHERE guild_id = ? AND player_id = ?',
        [member.guildId, playerId],
      );
    }
    return getGuildStateTx(tx, ctx, playerId, now, catalog);
  });
}

export async function donateGuild(
  ctx: AppContext,
  playerId: string,
  body: Wp13DonateGuildRequest,
): Promise<Wp13DonateGuildResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const lock = ctx.db.dialect === 'postgres' ? ' FOR UPDATE' : '';
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const member = await requireMembership(tx, playerId);
    const dateKey = utcDay(now);
    const used = str(member.row, 'last_donate_date') === dateKey ? num(member.row, 'donations_today') : 0;
    if (used >= WP13_GUILD_DONATION_DAILY_LIMIT) {
      throw appError('CONFLICT', `今日同盟捐献已达 ${WP13_GUILD_DONATION_DAILY_LIMIT} 次上限`);
    }
    const cost: Reward[] = [{ type: body.resource, amount: body.amount }];
    await debit(tx, playerId, cost, now);
    const contribution = guildContributionForDonation(body.resource, body.amount);
    const guildExp = guildExpForDonation(body.resource, body.amount);
    const guildRows = await dbQuery(tx, `SELECT * FROM p9_wp13_guilds WHERE id = ?${lock}`, [
      member.guildId,
    ]);
    const guildRow = guildRows[0];
    if (!guildRow) throw appError('NOT_FOUND', '同盟不存在');
    const nextExp = num(guildRow, 'exp') + guildExp;
    const nextLevel = guildLevelForExp(nextExp, rowsOf(catalog, 'guild_exps')).level;
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_guild_donations
        (guild_id, player_id, resource, amount, contribution, guild_exp, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [member.guildId, playerId, body.resource, body.amount, contribution, guildExp, now],
    );
    await dbQuery(
      tx,
      `UPDATE p9_wp13_guild_members
       SET contribution = contribution + ?, donations_today = ?, last_donate_date = ?, updated_at = ?
       WHERE guild_id = ? AND player_id = ?`,
      [contribution, used + 1, dateKey, now, member.guildId, playerId],
    );
    await dbQuery(
      tx,
      `UPDATE p9_wp13_guilds
       SET exp = ?, level = ?, contribution = contribution + ?, updated_at = ?
       WHERE id = ?`,
      [nextExp, nextLevel, contribution, now, member.guildId],
    );
    // 活跃行为「同盟捐献」按次计（delta 固定 1，活动积分 = 次数 × cond_param）。
    await recordQuestEvent(repos, ctx.tables, playerId, { activityId: 20, now });
    if (body.resource === 'GOLD') {
      // ref: 原版 GuildUI_3.cs 高级捐献为金钻档；activity_quest_templates id4/8/14 tips='同盟高级捐献'
      await recordActivityQuestEvent(repos, ctx.tables, playerId, { specialEvent: 'guild_high_donate', now });
    }
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const guild = await loadGuildSummary(tx, catalog, member.guildId);
    if (!guild) throw appError('INTERNAL_ERROR', '同盟状态刷新失败');
    return {
      guild,
      contributionGained: contribution,
      guildExpGained: guildExp,
      donationsToday: used + 1,
      donationsLimit: WP13_GUILD_DONATION_DAILY_LIMIT,
      resource: body.resource,
      amount: body.amount,
      playerState,
    };
  });
}

export async function upgradeGuildTech(
  ctx: AppContext,
  playerId: string,
  techId: number,
): Promise<Wp13UpgradeTechResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const lock = ctx.db.dialect === 'postgres' ? ' FOR UPDATE' : '';
  return ctx.db.withTransaction(async (tx) => {
    const member = await requireMembership(tx, playerId);
    if (!guildMemberCan(member.role, 'TECH_UPGRADE')) {
      throw appError('FORBIDDEN', '当前职位无权研究同盟科技');
    }
    const template = rowsOf(catalog, 'guild_tech_templates').find(
      (row) => Math.floor(num(row, 'id')) === techId,
    );
    if (!template) throw appError('NOT_FOUND', '同盟科技不存在');
    const lockedGuild = await dbQuery(
      tx,
      `SELECT id FROM p9_wp13_guilds WHERE id = ?${lock}`,
      [member.guildId],
    );
    if (lockedGuild.length === 0) throw appError('NOT_FOUND', '同盟不存在');
    const guildBefore = await loadGuildSummary(tx, catalog, member.guildId);
    if (!guildBefore) throw appError('NOT_FOUND', '同盟不存在');
    const techRows = await dbQuery(
      tx,
      'SELECT level FROM p9_wp13_guild_techs WHERE guild_id = ? AND tech_id = ?',
      [member.guildId, techId],
    );
    const currentLevel = num(techRows[0], 'level');
    const quote = guildTechUpgradeQuote(
      currentLevel,
      guildBefore.contribution,
      rowsOf(catalog, 'guild_tech_upgrade_requirements'),
    );
    if (quote.requirement === null) throw appError('CONFLICT', '同盟科技已满级');
    if (!quote.affordable) {
      throw appError('CONFLICT', '同盟贡献不足', {
        required: quote.requirement,
        available: guildBefore.contribution,
      });
    }
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_guild_techs (guild_id, tech_id, level, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (guild_id, tech_id) DO UPDATE SET level = excluded.level, updated_at = excluded.updated_at`,
      [member.guildId, techId, quote.nextLevel, now],
    );
    await dbQuery(
      tx,
      'UPDATE p9_wp13_guilds SET contribution = contribution - ?, updated_at = ? WHERE id = ?',
      [quote.requirement, now, member.guildId],
    );
    const guild = await loadGuildSummary(tx, catalog, member.guildId);
    if (!guild) throw appError('INTERNAL_ERROR', '同盟状态刷新失败');
    return {
      guild,
      tech: {
        id: techId,
        name: str(template, 'name', `同盟科技${techId}`),
        description: str(template, 'desc'),
        level: quote.nextLevel,
        nextLevel: quote.nextLevel + 1,
        nextRequirement: guildTechUpgradeQuote(
          quote.nextLevel,
          guild.contribution,
          rowsOf(catalog, 'guild_tech_upgrade_requirements'),
        ).requirement,
        maxLevel: Math.max(1, quote.maxLevel),
      },
      contributionSpent: quote.requirement,
      previousLevel: currentLevel,
    };
  });
}

export async function claimGuildTask(
  ctx: AppContext,
  playerId: string,
  taskId: string,
): Promise<Wp13GuildTaskClaimResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const taskDefs = await loadGuildTaskDefs(ctx.tables.dir);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const stateBefore = await getGuildStateTx(tx, ctx, playerId, now, catalog);
    const task = stateBefore.tasks.find((item) => item.id === taskId);
    if (!task) throw appError('NOT_FOUND', '同盟任务不存在');
    if (task.claimed) throw appError('CONFLICT', '该同盟任务奖励已领取');
    if (!task.claimable) {
      throw appError('PREREQUISITE_NOT_MET', '同盟任务尚未完成', {
        progress: task.progress,
        target: task.target,
      });
    }
    const member = await requireMembership(tx, playerId);
    // ref: 任务单 T6C-4 第 1 条 resetPeriod —— 领取幂等键按周期切换（DAILY=utcDay / WEEKLY=ISO 周 / NONE=ALL）
    const taskDef = taskDefs.find((def) => def.id === taskId);
    if (!taskDef) throw appError('NOT_FOUND', '同盟任务定义不存在');
    const claimKey = `${guildTaskPeriodKey(taskDef.resetPeriod, now)}:${taskId}`;
    const granted = await grantClaim(
      tx,
      ctx,
      playerId,
      'guild_task',
      claimKey,
      task.rewards,
      now,
    );
    await dbQuery(
      tx,
      'UPDATE p9_wp13_guilds SET exp = exp + 100, updated_at = ? WHERE id = ?',
      [now, member.guildId],
    );
    await dbQuery(
      tx,
      'UPDATE p9_wp13_guild_members SET contribution = contribution + 20, updated_at = ? WHERE guild_id = ? AND player_id = ?',
      [now, member.guildId, playerId],
    );
    const state = await getGuildStateTx(tx, ctx, playerId, now, catalog);
    const updatedTask = state.tasks.find((item) => item.id === taskId) ?? { ...task, claimed: true, claimable: false };
    if (!state.guild) throw appError('INTERNAL_ERROR', '同盟状态缺失');
    return {
      claimType: 'guild_task',
      claimKey,
      rewards: granted.rewards,
      playerState: granted.playerState,
      task: updatedTask,
      guild: state.guild,
    };
  });
}

export async function getGuildRanking(ctx: AppContext): Promise<Wp13GuildRankingResponse> {
  const catalog = await loadWp13Catalog(ctx);
  return ctx.db.withTransaction(async (tx) => {
    const rows = await dbQuery(
      tx,
      `SELECT id FROM p9_wp13_guilds
       ORDER BY level DESC, exp DESC, reputation DESC, contribution DESC, id ASC LIMIT 100`,
    );
    const entries: Wp13GuildRankingResponse['entries'] = [];
    for (let index = 0; index < rows.length; index += 1) {
      const summary = await loadGuildSummary(tx, catalog, str(rows[index]!, 'id'));
      if (!summary) continue;
      entries.push({
        rank: entries.length + 1,
        guildId: summary.id,
        name: summary.name,
        tag: summary.tag,
        level: summary.level,
        exp: summary.exp,
        contribution: summary.contribution,
        reputation: summary.reputation,
        memberCount: summary.memberCount,
      });
    }
    return { entries };
  });
}

/* ------------------------------ 国战 ------------------------------------- */

function nationTemplateMap(catalog: Wp13Catalog): Map<number, Row> {
  return new Map(
    rowsOf(catalog, 'nation_city_templates').map((row) => [Math.floor(num(row, 'id')), row]),
  );
}

async function ensureNationCities(
  tx: DbExecutor,
  catalog: Wp13Catalog,
  now: number,
): Promise<void> {
  const existingRows = await dbQuery(tx, 'SELECT city_id FROM p9_wp13_nation_cities');
  const existing = new Set(existingRows.map((row) => Math.floor(num(row, 'city_id'))));
  for (const template of rowsOf(catalog, 'nation_city_templates')) {
    const cityId = Math.floor(num(template, 'id'));
    if (cityId <= 0 || existing.has(cityId)) continue;
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_nation_cities
        (city_id, map_id, owner_guild_id, owner_player_id, defense_current, garrison, capture_count, captured_at, updated_at)
       VALUES (?, ?, NULL, NULL, ?, 0, 0, NULL, ?)
       ON CONFLICT (city_id) DO NOTHING`,
      [cityId, Math.max(1, Math.floor(num(template, 'idmap', 1))), Math.floor(num(template, 'defence')), now],
    );
  }
}

export async function ensureNationParticipant(
  tx: DbExecutor,
  playerId: string,
  seasonKey: string,
  now: number,
): Promise<Row> {
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_nation_participants
      (player_id, season_key, contribution, reputation, wins, losses, updated_at)
     VALUES (?, ?, 0, 0, 0, 0, ?)
     ON CONFLICT (player_id, season_key) DO NOTHING`,
    [playerId, seasonKey, now],
  );
  const rows = await dbQuery(
    tx,
    'SELECT * FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?',
    [playerId, seasonKey],
  );
  if (!rows[0]) throw appError('INTERNAL_ERROR', '国战参与者状态创建失败');
  return rows[0];
}

type NationProfileView = NonNullable<Wp13NationStateResponse['profile']>;

function nationCardsById(catalog: Wp13Catalog): Map<number, Row> {
  return new Map(
    rowsOf(catalog, 'nation_card_templates')
      .filter((row) => num(row, 'id') > 0 && num(row, 'id') < 1000)
      .map((row) => [Math.floor(num(row, 'id')), row]),
  );
}

async function ensureNationProfile(
  tx: DbExecutor,
  catalog: Wp13Catalog,
  playerId: string,
  seasonKey: string,
  now: number,
): Promise<Row> {
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_nation_profiles
      (player_id, season_key, resource, resource_at, station_city_id, moving_to_city_id,
       move_from_city_id, move_arrive_at, awaiting_revive, updated_at)
     VALUES (?, ?, 0, ?, 1, NULL, NULL, NULL, 0, ?)
     ON CONFLICT (player_id, season_key) DO NOTHING`,
    [playerId, seasonKey, now, now],
  );
  const rows = await dbQuery(
    tx,
    'SELECT * FROM p9_wp13_nation_profiles WHERE player_id = ? AND season_key = ?',
    [playerId, seasonKey],
  );
  if (!rows[0]) throw appError('INTERNAL_ERROR', '国战个人状态创建失败');
  return rows[0];
}

function nationGuardSpec(template: Row): { level: number; star: number; count: number } {
  const defence = Math.max(0, Math.floor(num(template, 'defence')));
  return {
    level: Math.max(1, Math.min(60, 3 + Math.floor(defence / 12000))),
    star: Math.max(1, Math.min(5, Math.ceil(defence / 50000))),
    count: Math.max(1, Math.min(3, Math.ceil(defence / 100000))),
  };
}

export async function settleNationProfile(
  tx: DbExecutor,
  catalog: Wp13Catalog,
  playerId: string,
  seasonKey: string,
  membership: { guildId: string; role: Wp13GuildRole } | null,
  now: number,
): Promise<Row> {
  let row = await ensureNationProfile(tx, catalog, playerId, seasonKey, now);
  const movingTo = row.moving_to_city_id === null ? null : Math.floor(num(row, 'moving_to_city_id'));
  const arriveAt =
    row.move_arrive_at === null ? null : Math.floor(num(row, 'move_arrive_at'));
  if (movingTo !== null && arriveAt !== null && now >= arriveAt) {
    await dbQuery(
      tx,
      `UPDATE p9_wp13_nation_profiles
       SET station_city_id = ?, moving_to_city_id = NULL, move_from_city_id = NULL,
           move_arrive_at = NULL, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [movingTo, now, playerId, seasonKey],
    );
    row = {
      ...row,
      station_city_id: movingTo,
      moving_to_city_id: null,
      move_from_city_id: null,
      move_arrive_at: null,
    };
  }
  const ownedRows = await dbQuery(
    tx,
    `SELECT c.city_id, c.owner_player_id, c.owner_guild_id
     FROM p9_wp13_nation_cities c`,
  );
  const templates = nationTemplateMap(catalog);
  let perMinute = 0;
  for (const owned of ownedRows) {
    const mine =
      str(owned, 'owner_player_id') === playerId ||
      (membership !== null && str(owned, 'owner_guild_id') === membership.guildId);
    if (!mine) continue;
    const template = templates.get(Math.floor(num(owned, 'city_id')));
    if (template) perMinute += Math.max(0, Math.floor(num(template, 'resource')));
  }
  const resourceAt = Math.max(0, Math.floor(num(row, 'resource_at', now)));
  const elapsed = Math.max(0, now - resourceAt);
  const wholeMinutes = Math.floor(elapsed / 60_000);
  const income = nationResourceIncome(num(row, 'resource'), perMinute, elapsed);
  if (wholeMinutes > 0 || income.gained > 0 || resourceAt === 0) {
    const nextResourceAt =
      resourceAt === 0
        ? now
        : wholeMinutes > 0
          ? resourceAt + wholeMinutes * 60_000
          : resourceAt;
    await dbQuery(
      tx,
      `UPDATE p9_wp13_nation_profiles
       SET resource = ?, resource_at = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [
        Math.min(NATION_RESOURCE_CAP, income.resource),
        nextResourceAt,
        now,
        playerId,
        seasonKey,
      ],
    );
    row = {
      ...row,
      resource: Math.min(NATION_RESOURCE_CAP, income.resource),
      resource_at: nextResourceAt,
    };
  }
  return row;
}

async function loadNationOwnedCards(
  tx: DbExecutor,
  playerId: string,
  seasonKey: string,
): Promise<Array<{ cardId: number; count: number }>> {
  const rows = await dbQuery(
    tx,
    `SELECT card_id, COUNT(*) AS count
     FROM p9_wp13_nation_cards
     WHERE player_id = ? AND season_key = ?
     GROUP BY card_id
     ORDER BY card_id`,
    [playerId, seasonKey],
  );
  return rows.map((row) => ({
    cardId: Math.floor(num(row, 'card_id')),
    count: Math.max(0, Math.floor(num(row, 'count'))),
  }));
}

function nationProfileView(
  row: Row,
  ownedCards: Array<{ cardId: number; count: number }>,
): NationProfileView {
  return {
    resource: Math.max(0, Math.min(NATION_RESOURCE_CAP, Math.floor(num(row, 'resource')))),
    stationCityId:
      row.station_city_id === null || row.station_city_id === undefined
        ? null
        : Math.floor(num(row, 'station_city_id')),
    movingToCityId:
      row.moving_to_city_id === null || row.moving_to_city_id === undefined
        ? null
        : Math.floor(num(row, 'moving_to_city_id')),
    moveFromCityId:
      row.move_from_city_id === null || row.move_from_city_id === undefined
        ? null
        : Math.floor(num(row, 'move_from_city_id')),
    moveArriveAt:
      row.move_arrive_at === null || row.move_arrive_at === undefined
        ? null
        : Math.floor(num(row, 'move_arrive_at')),
    awaitingRevive: boolValue(row.awaiting_revive),
    ownedCards,
  };
}

async function loadNationProfileView(
  tx: DbExecutor,
  playerId: string,
  seasonKey: string,
  row: Row,
): Promise<NationProfileView> {
  return nationProfileView(row, await loadNationOwnedCards(tx, playerId, seasonKey));
}

async function consumeNationCardInTx(
  tx: DbExecutor,
  playerId: string,
  seasonKey: string,
  cardId: number,
  action: string,
  cityId: number | null,
  detail: Record<string, unknown>,
  now: number,
): Promise<{ remaining: number; rowId: string }> {
  const rows = await dbQuery(
    tx,
    `SELECT id FROM p9_wp13_nation_cards
     WHERE player_id = ? AND season_key = ? AND card_id = ?
     ORDER BY created_at, id LIMIT 1`,
    [playerId, seasonKey, cardId],
  );
  const cardRow = rows[0];
  if (!cardRow) throw appError('INSUFFICIENT_RESOURCES', `计略卡 ${cardId} 数量不足`);
  const rowId = str(cardRow, 'id');
  await dbQuery(tx, 'DELETE FROM p9_wp13_nation_cards WHERE id = ?', [rowId]);
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_nation_card_actions
      (id, player_id, season_key, card_id, action, city_id, detail_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [randomUUID(), playerId, seasonKey, cardId, action, cityId, JSON.stringify(detail), now],
  );
  const countRows = await dbQuery(
    tx,
    `SELECT COUNT(*) AS count FROM p9_wp13_nation_cards
     WHERE player_id = ? AND season_key = ? AND card_id = ?`,
    [playerId, seasonKey, cardId],
  );
  return { remaining: Math.max(0, Math.floor(num(countRows[0], 'count'))), rowId };
}

export async function loadUnifiedNationReputation(
  tx: DbExecutor,
  playerId: string,
  now: number,
): Promise<number> {
  let canonical = await ensurePlayerReputationInTransaction(tx, playerId, now);
  const rows = await dbQuery(
    tx,
    `SELECT COALESCE(SUM(reputation), 0) AS total
     FROM p9_wp13_nation_participants
     WHERE player_id = ?`,
    [playerId],
  );
  const legacySeasonTotal = Math.max(0, Math.floor(num(rows[0], 'total')));
  if (legacySeasonTotal > canonical.reputation) {
    canonical = {
      ...canonical,
      reputation: await addPlayerReputationInTransaction(
        tx,
        playerId,
        legacySeasonTotal - canonical.reputation,
        now,
      ),
    };
  }
  return canonical.reputation;
}

/**
 * 国家军衔只读投影（GET 路径专用）：不建行、不迁移旧 p9_wp14b_social_profiles、不写 player_reputation。
 * 口径与 loadUnifiedNationReputation 保持一致：canonical + 待迁移的旧社交军衔，与历届 participant 累计值取较大者。
 */
export async function loadUnifiedNationReputationReadOnly(exec: DbExecutor, playerId: string): Promise<number> {
  const repos = createRepositories(exec);
  const canonicalRow = await repos.wp9.reputation.findByPlayer(playerId);
  let canonical = Math.max(0, Math.floor(canonicalRow?.reputation ?? 0));
  try {
    const legacyRows = await dbQuery(
      exec,
      'SELECT reputation FROM p9_wp14b_social_profiles WHERE player_id = ? LIMIT 1',
      [playerId],
    );
    canonical += Math.max(0, Math.floor(num(legacyRows[0], 'reputation')));
  } catch {
    // 旧社交表在部分迁移/灰度库可能尚未创建：按无旧军衔处理。
  }
  const rows = await dbQuery(
    exec,
    `SELECT COALESCE(SUM(reputation), 0) AS total
     FROM p9_wp13_nation_participants
     WHERE player_id = ?`,
    [playerId],
  );
  const legacySeasonTotal = Math.max(0, Math.floor(num(rows[0], 'total')));
  return Math.max(canonical, legacySeasonTotal);
}

async function getMembershipOptional(
  tx: DbExecutor,
  playerId: string,
): Promise<{ guildId: string; role: Wp13GuildRole } | null> {
  const rows = await dbQuery(
    tx,
    'SELECT guild_id, role FROM p9_wp13_guild_members WHERE player_id = ?',
    [playerId],
  );
  const row = rows[0];
  if (!row) return null;
  return { guildId: str(row, 'guild_id'), role: parseRole(row.role) };
}

async function loadNationCityViews(
  tx: DbExecutor,
  catalog: Wp13Catalog,
  playerId: string,
  now: number,
): Promise<Wp13NationCity[]> {
  const dateKey = utcDay(now);
  const templates = nationTemplateMap(catalog);
  const adjacency = buildNationAdjacency(rowsOf(catalog, 'nation_city_neighbors'));
  const rows = await dbQuery(
    tx,
    `SELECT c.city_id, c.map_id, c.owner_guild_id, c.owner_player_id, c.defense_current,
            c.garrison, c.capture_count, c.captured_at, c.updated_at,
            g.name AS owner_guild_name, p.name AS owner_player_name
     FROM p9_wp13_nation_cities c
     LEFT JOIN p9_wp13_guilds g ON g.id = c.owner_guild_id
     LEFT JOIN players p ON p.id = c.owner_player_id
     ORDER BY c.city_id ASC`,
  );
  const settleRows = await dbQuery(
    tx,
    `SELECT claim_key FROM p9_wp13_claim_ledger
     WHERE player_id = ? AND claim_type = 'nation_settle' AND claim_key LIKE ?`,
    [playerId, `${dateKey}:%`],
  );
  const settled = new Set(settleRows.map((row) => str(row, 'claim_key')));
  return rows.map((row) => {
    const cityId = Math.floor(num(row, 'city_id'));
    const template = templates.get(cityId);
    const baseDefence = Math.max(0, Math.floor(num(template, 'defence')));
    const garrison = Math.max(0, Math.floor(num(row, 'garrison')));
    return {
      id: cityId,
      mapId: Math.max(1, Math.floor(num(row, 'map_id', 1))),
      type: Math.floor(num(template, 'type')),
      side: Math.floor(num(template, 'side')),
      name: str(template, 'name', `城池${cityId}`),
      icon: str(template, 'icon', 'basecamp'),
      baseDefence,
      effectiveDefence: nationEffectiveDefense(baseDefence, garrison),
      adjacentCityIds: adjacency.get(cityId) ?? [],
      ownerGuildId: str(row, 'owner_guild_id') || null,
      ownerGuildName: str(row, 'owner_guild_name') || null,
      ownerPlayerId: str(row, 'owner_player_id') || null,
      ownerPlayerName: str(row, 'owner_player_name') || null,
      garrison,
      captureCount: Math.max(0, Math.floor(num(row, 'capture_count'))),
      capturedAt: row.captured_at === null || row.captured_at === undefined ? null : num(row, 'captured_at'),
      settledToday: settled.has(`${dateKey}:${cityId}`),
    };
  });
}

export async function getNationState(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13NationStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  await ensureNationRuntimeSchema(ctx.db);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    await ensureNationCities(tx, catalog, now);
    await ensureNationParticipant(tx, playerId, seasonKey, now);
    const membership = await getMembershipOptional(tx, playerId);
    const profileRow = await settleNationProfile(
      tx,
      catalog,
      playerId,
      seasonKey,
      membership,
      now,
    );
    const profile = await loadNationProfileView(tx, playerId, seasonKey, profileRow);
    const participantRows = await dbQuery(
      tx,
      'SELECT * FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?',
      [playerId, seasonKey],
    );
    const participant = participantRows[0] ?? {};
    const cities = await loadNationCityViews(tx, catalog, playerId, now);
    const ownedCards = new Map(profile.ownedCards.map((item) => [item.cardId, item.count]));
    const mapRow = rowsOf(catalog, 'nation_maps')[0] ?? {};
    const cards = rowsOf(catalog, 'nation_card_templates')
      .filter((row) => num(row, 'id') > 0 && num(row, 'id') < 1000)
      .map((row) => ({
        id: Math.floor(num(row, 'id')),
        name: str(row, 'name', `计略${num(row, 'id')}`),
        type: Math.floor(num(row, 'type')),
        desc: str(row, 'desc'),
        resource: Math.max(0, Math.floor(num(row, 'resource'))),
        time: Math.max(0, Math.floor(num(row, 'time'))),
        ...(num(row, 'idskill') > 0 ? { idSkill: Math.floor(num(row, 'idskill')) } : {}),
        owned: ownedCards.get(Math.floor(num(row, 'id'))) ?? 0,
      }));
    const eventTemplates = new Map(
      rowsOf(catalog, 'nation_event_templates').map((row) => [num(row, 'id'), str(row, 'name')]),
    );
    const dateKey = utcDay(now);
    const dayOfWeekRaw = new Date(now).getUTCDay();
    const dayOfWeek = dayOfWeekRaw === 0 ? 7 : dayOfWeekRaw;
    const secondsOfDay = Math.floor((now % 86_400_000) / 1000);
    const scoreRows = await dbQuery(
      tx,
      `SELECT event_id, contribution, kills FROM p9_wp13_nation_event_scores
       WHERE player_id = ? AND season_key = ? AND date_key = ?`,
      [playerId, seasonKey, dateKey],
    );
    const scoresByEvent = new Map(
      scoreRows.map((row) => [Math.floor(num(row, 'event_id')), row]),
    );
    const events = rowsOf(catalog, 'nation_events').map((row) => ({
      id: Math.max(1, Math.floor(num(row, 'id'))),
      day: Math.max(1, Math.floor(num(row, 'day'))),
      eventId: Math.max(1, Math.floor(num(row, 'idevent'))),
      name: eventTemplates.get(num(row, 'idevent')) ?? '',
      openNow: isNationEventOpen(num(row, 'day'), dayOfWeek, secondsOfDay),
      personalContribution: Math.max(
        0,
        Math.floor(num(scoresByEvent.get(Math.floor(num(row, 'idevent'))), 'contribution')),
      ),
      personalKills: Math.max(
        0,
        Math.floor(num(scoresByEvent.get(Math.floor(num(row, 'idevent'))), 'kills')),
      ),
    }));
    const ownedCityCount = cities.filter(
      (city) =>
        city.ownerPlayerId === playerId ||
        (membership !== null && city.ownerGuildId === membership.guildId),
    ).length;
    return {
      seasonKey,
      dateKey,
      map: {
        id: Math.max(1, Math.floor(num(mapRow, 'id', 1))),
        name: str(mapRow, 'name', '官渡之战'),
        desc: str(mapRow, 'desc'),
      },
      cities,
      cards,
      events,
      profile,
      myGuildId: membership?.guildId ?? null,
      myContribution: Math.max(0, Math.floor(num(participant, 'contribution'))),
      myReputation: await loadUnifiedNationReputation(tx, playerId, now),
      myWins: Math.max(0, Math.floor(num(participant, 'wins'))),
      myLosses: Math.max(0, Math.floor(num(participant, 'losses'))),
      ownedCityCount,
      cardSets: (() => {
        const setIds = [
          ...new Set(
            rowsOf(catalog, 'nation_card_sets')
              .map((row) => Math.floor(num(row, 'idset')))
              .filter((setId) => setId > 0),
          ),
        ].sort((a, b) => a - b);
        return setIds.map((setId) => ({
          setId,
          cardIds: nationCardSetIds(rowsOf(catalog, 'nation_card_sets'), setId),
        }));
      })(),
    };
  });
}

export async function attackNationCity(
  ctx: AppContext,
  playerId: string,
  cityId: number,
  fromCityId: number | null | undefined,
  requestId: string | undefined,
  cardIds: number[] | undefined = undefined,
): Promise<Wp13NationBattleResponse> {
  const catalog = await loadWp13Catalog(ctx);
  await ensureNationRuntimeSchema(ctx.db);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    await ensureNationCities(tx, catalog, now);
    await ensureNationParticipant(tx, playerId, seasonKey, now);
    const membership = await getMembershipOptional(tx, playerId);
    const profileRow = await settleNationProfile(
      tx,
      catalog,
      playerId,
      seasonKey,
      membership,
      now,
    );
    if (requestId) {
      const priorRows = await dbQuery(
        tx,
        'SELECT * FROM p9_wp13_nation_marches WHERE player_id = ? AND request_id = ?',
        [playerId, requestId],
      );
      const prior = priorRows[0];
      if (prior) {
        const priorCityId = Math.floor(num(prior, 'city_id'));
        if (priorCityId !== cityId) {
          throw appError('CONFLICT', '该请求编号已用于进攻其他城池');
        }
        const replay = await findWp13ReplayByStageId(
          tx,
          playerId,
          `wp13_nation:${str(prior, 'id')}`,
        );
        const views = await loadNationCityViews(tx, catalog, playerId, now);
        const city = views.find((item) => item.id === priorCityId);
        if (!city) throw appError('INTERNAL_ERROR', '重放国战城池缺失');
        const playerState = await settle(repos, ctx.tables, playerId, now);
        const priorWon = boolValue(prior.won);
        return {
          city,
          won: priorWon,
          seed: Math.max(0, Math.floor(num(prior, 'seed'))),
          attackPower: Math.max(1, Math.floor(num(prior, 'attack_power', 1))),
          defensePower: Math.max(1, Math.floor(num(prior, 'defense_power', 1))),
          contributionGained: Math.max(0, Math.floor(num(prior, 'contribution'))),
          reputationGained: priorWon ? 20 + player.level * 2 : 5,
          rewards: parseRewards(prior.rewards_json),
          ...(replay
            ? { battleReport: replay.report, replayId: replay.id }
            : {}),
          playerState,
        };
      }
    }
    const lockSuffix = ctx.db.dialect === 'postgres' ? ' FOR UPDATE' : '';
    const cityIdsToLock = [
      ...new Set(
        fromCityId !== null && fromCityId !== undefined ? [fromCityId, cityId] : [cityId],
      ),
    ].sort((a, b) => a - b);
    const lockedCities = new Map<number, Row>();
    for (const lockCityId of cityIdsToLock) {
      const rows = await dbQuery(
        tx,
        `SELECT * FROM p9_wp13_nation_cities WHERE city_id = ?${lockSuffix}`,
        [lockCityId],
      );
      if (rows[0]) lockedCities.set(lockCityId, rows[0]);
    }
    const cityRow = lockedCities.get(cityId);
    if (!cityRow) throw appError('NOT_FOUND', '国战城池不存在');
    const template = nationTemplateMap(catalog).get(cityId);
    if (!template) throw appError('NOT_FOUND', '国战城池模板不存在');
    const sameOwner =
      str(cityRow, 'owner_player_id') === playerId ||
      (membership !== null && str(cityRow, 'owner_guild_id') === membership.guildId);
    if (sameOwner) throw appError('CONFLICT', '不能进攻己方已占领的城池');
    if (boolValue(profileRow.awaiting_revive)) {
      throw appError('PREREQUISITE_NOT_MET', '部队战败待复苏，请先使用复苏计略卡');
    }
    const stationCityId =
      profileRow.station_city_id === null ? null : Math.floor(num(profileRow, 'station_city_id'));
    const movingToCityId =
      profileRow.moving_to_city_id === null
        ? null
        : Math.floor(num(profileRow, 'moving_to_city_id'));
    if (movingToCityId !== null && movingToCityId !== cityId) {
      throw appError('PREREQUISITE_NOT_MET', '部队行军中，无法进攻其他城池');
    }
    if (fromCityId !== null && fromCityId !== undefined) {
      const fromCity = lockedCities.get(fromCityId);
      if (!fromCity) throw appError('NOT_FOUND', '出发城池不存在');
      const fromMine =
        str(fromCity, 'owner_player_id') === playerId ||
        (membership !== null && str(fromCity, 'owner_guild_id') === membership.guildId);
      if (!fromMine) throw appError('PREREQUISITE_NOT_MET', '只能从己方城池出征');
      const moveTime = nationMarchTime(fromCityId, cityId, rowsOf(catalog, 'nation_city_neighbors'));
      if (moveTime === null) throw appError('PREREQUISITE_NOT_MET', '目标城池与出发城池不相邻');
      if (stationCityId !== fromCityId) {
        throw appError('PREREQUISITE_NOT_MET', '部队尚未抵达出发城池');
      }
    } else if (stationCityId !== null && stationCityId !== cityId) {
      const moveTime = nationMarchTime(
        stationCityId,
        cityId,
        rowsOf(catalog, 'nation_city_neighbors'),
      );
      if (moveTime === null) {
        throw appError('PREREQUISITE_NOT_MET', '目标城池不在当前驻地及相邻范围内，请先行军');
      }
    }
    const requestedCards = cardIds ?? [];
    if (requestedCards.length > 5) throw appError('VALIDATION_ERROR', '单次最多使用 5 张计略卡');
    if (new Set(requestedCards).size !== requestedCards.length) {
      throw appError('VALIDATION_ERROR', '计略卡不能重复选择');
    }
    if (requestedCards.some((cardIdValue) => !isNationBattleCard(cardIdValue))) {
      throw appError('VALIDATION_ERROR', '该计略卡不能用于攻城战斗');
    }
    if (requestedCards.length > 0) {
      const ownedCardRows = await loadNationOwnedCards(tx, playerId, seasonKey);
      const ownedCounts = new Map(ownedCardRows.map((item) => [item.cardId, item.count]));
      for (const cardIdValue of requestedCards) {
        if ((ownedCounts.get(cardIdValue) ?? 0) < 1) {
          throw appError('INSUFFICIENT_RESOURCES', `计略卡 ${cardIdValue} 数量不足`);
        }
      }
    }
    const modifiers = nationCardBattleModifiers(requestedCards);
    const seed = ctx.nextSeed() >>> 0;
    const baseGuard = nationGuardSpec(template);
    const playerContext = await loadWp13PlayerContext(
      repos,
      ctx.tables,
      playerId,
      modifiers.damageBonus,
    );
    const guardUnits = buildWp13GuardUnits(ctx.tables, {
      prefix: `wp13_nation_${seed}_${cityId}`,
      level: Math.max(1, baseGuard.level + modifiers.guardLevelDelta),
      star: Math.max(1, baseGuard.star + modifiers.guardStarDelta),
      count: Math.max(1, baseGuard.count + modifiers.guardCountDelta),
      rotation: seed,
    });
    const battleReport = simulateBattle({
      mode: 'PVE',
      seed,
      units: [...playerContext.units, ...guardUnits],
      ...(playerContext.spiritBeast ? { spiritBeasts: { PLAYER: playerContext.spiritBeast } } : {}),
    });
    const won = battleReport.summary.winnerSide === 'PLAYER';
    const contribution = nationBattleContribution(won, player.level);
    const reputation = won ? 20 + player.level * 2 : 5;
    const rewards = nationBattleRewards(won, player.level);
    const attackPower = Math.max(1, Math.floor(player.combatPower));
    const defensePower = nationEffectiveDefense(
      Math.floor(num(template, 'defence')),
      Math.max(0, Math.floor(num(cityRow, 'garrison'))),
    );
    for (const cardIdValue of requestedCards) {
      await consumeNationCardInTx(tx, playerId, seasonKey, cardIdValue, 'battle', cityId, {}, now);
    }
    const appliedRewards = await applyRewards(repos, ctx.tables, playerId, rewards, now);
    if (won) {
      await dbQuery(
        tx,
        `UPDATE p9_wp13_nation_cities
         SET owner_guild_id = ?, owner_player_id = ?, capture_count = capture_count + 1,
             captured_at = ?, garrison = 0, defense_current = ?, updated_at = ?
         WHERE city_id = ?`,
        [
          membership?.guildId ?? null,
          playerId,
          now,
          Math.floor(num(template, 'defence')),
          now,
          cityId,
        ],
      );
    } else {
      await dbQuery(
        tx,
        'UPDATE p9_wp13_nation_cities SET updated_at = ? WHERE city_id = ?',
        [now, cityId],
      );
    }
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_nation_participants
        (player_id, season_key, contribution, reputation, wins, losses, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (player_id, season_key) DO UPDATE SET
         contribution = p9_wp13_nation_participants.contribution + excluded.contribution,
         reputation = p9_wp13_nation_participants.reputation + excluded.reputation,
         wins = p9_wp13_nation_participants.wins + excluded.wins,
         losses = p9_wp13_nation_participants.losses + excluded.losses,
         updated_at = excluded.updated_at`,
      [
        playerId,
        seasonKey,
        contribution,
        reputation,
        won ? 1 : 0,
        won ? 0 : 1,
        now,
      ],
    );
    await addPlayerReputationInTransaction(tx, playerId, reputation, now);
    const marchId = randomUUID();
    const stageId = `wp13_nation:${marchId}`;
    const nextStation = won
      ? cityId
      : stationCityId ?? (fromCityId ?? 1);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_nation_profiles
       SET station_city_id = ?, moving_to_city_id = NULL, move_from_city_id = NULL,
           move_arrive_at = NULL, awaiting_revive = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [nextStation, !won ? 1 : 0, now, playerId, seasonKey],
    );
    const dayOfWeekRaw = new Date(now).getUTCDay();
    const dayOfWeek = dayOfWeekRaw === 0 ? 7 : dayOfWeekRaw;
    const secondsOfDay = Math.floor((now % 86_400_000) / 1000);
    const todayEvent = rowsOf(catalog, 'nation_events').find(
      (row) =>
        Math.floor(num(row, 'day')) === dayOfWeek &&
        isNationEventOpen(num(row, 'day'), dayOfWeek, secondsOfDay),
    );
    let eventBonusContribution = 0;
    let eventBonusReputation = 0;
    if (todayEvent) {
      const eventId = Math.floor(num(todayEvent, 'idevent'));
      const kills = Math.max(0, guardUnits.length - battleReport.summary.enemySurvivors);
      await dbQuery(
        tx,
        `INSERT INTO p9_wp13_nation_event_scores
          (player_id, season_key, date_key, event_id, contribution, kills, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (player_id, season_key, date_key, event_id) DO UPDATE SET
           contribution = p9_wp13_nation_event_scores.contribution + excluded.contribution,
           kills = p9_wp13_nation_event_scores.kills + excluded.kills,
           updated_at = excluded.updated_at`,
        [playerId, seasonKey, utcDay(now), eventId, contribution, kills, now],
      );
      // 个人击杀里程碑（nation_event_bonuss type2）：按当日累计击杀逐档补发已达成且未领取的档位。
      // 单次攻城可能一次越过多个阈值，必须逐档发放（每档只发一次），不能只命中最高档。
      // ref: NationEventUI.cs:153-169,440-451（id7..14 type2 个人击杀里程碑）；nation_event_bonuss 20 行。
      const scoreRows = await dbQuery(
        tx,
        `SELECT kills FROM p9_wp13_nation_event_scores
         WHERE player_id = ? AND season_key = ? AND date_key = ? AND event_id = ?`,
        [playerId, seasonKey, utcDay(now), eventId],
      );
      const totalKills = Math.max(0, Math.floor(num(scoreRows[0], 'kills')));
      const reachedBonuses = resolveReachedNationEventBonuses(
        rowsOf(catalog, 'nation_event_bonuss'),
        { type: 2, value: totalKills },
      );
      for (const bonus of reachedBonuses) {
        const claimRows = await dbQuery(
          tx,
          `SELECT bonus_id FROM p9_wp13_nation_event_bonus_claims
           WHERE player_id = ? AND season_key = ? AND date_key = ? AND event_id = ? AND bonus_id = ?`,
          [playerId, seasonKey, utcDay(now), eventId, bonus.bonusId],
        );
        if (claimRows.length > 0) continue;
        await dbQuery(
          tx,
          `INSERT INTO p9_wp13_nation_event_bonus_claims
            (player_id, season_key, date_key, event_id, bonus_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (player_id, season_key, date_key, event_id, bonus_id) DO NOTHING`,
          [playerId, seasonKey, utcDay(now), eventId, bonus.bonusId, now],
        );
        eventBonusContribution += bonus.contribution;
        eventBonusReputation += bonus.reputation;
        if (bonus.contribution > 0) {
          await dbQuery(
            tx,
            `UPDATE p9_wp13_nation_participants
             SET contribution = contribution + ?, updated_at = ?
             WHERE player_id = ? AND season_key = ?`,
            [bonus.contribution, now, playerId, seasonKey],
          );
          await dbQuery(
            tx,
            `UPDATE p9_wp13_nation_event_scores
             SET contribution = contribution + ?, updated_at = ?
             WHERE player_id = ? AND season_key = ? AND date_key = ? AND event_id = ?`,
            [bonus.contribution, now, playerId, seasonKey, utcDay(now), eventId],
          );
        }
        if (bonus.reputation > 0) {
          await dbQuery(
            tx,
            `UPDATE p9_wp13_nation_participants
             SET reputation = reputation + ?, updated_at = ?
             WHERE player_id = ? AND season_key = ?`,
            [bonus.reputation, now, playerId, seasonKey],
          );
          await addPlayerReputationInTransaction(tx, playerId, bonus.reputation, now);
        }
      }
    }
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_nation_marches
        (id, player_id, guild_id, city_id, from_city_id, seed, won, attack_power, defense_power,
         contribution, rewards_json, request_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        marchId,
        playerId,
        membership?.guildId ?? null,
        cityId,
        fromCityId ?? null,
        seed,
        boolParam(ctx, won),
        attackPower,
        defensePower,
        contribution,
        jsonRewards(appliedRewards),
        requestId ?? null,
        now,
      ],
    );
    const replayId = await saveWp13Replay(repos, {
      playerId,
      opponentId: `nation_city_${cityId}`,
      mode: 'PVE',
      stageId,
      seed,
      won,
      report: battleReport,
      rewards: appliedRewards,
      now,
    });
    await recordQuestEvent(repos, ctx.tables, playerId, {
      conditionTypes: [30, 34, 60],
      now,
    });
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const views = await loadNationCityViews(tx, catalog, playerId, now);
    const city = views.find((item) => item.id === cityId);
    if (!city) throw appError('INTERNAL_ERROR', '国战城池刷新失败');
    return {
      city,
      won,
      seed,
      attackPower,
      defensePower,
      contributionGained: contribution,
      reputationGained: reputation,
      rewards: appliedRewards,
      ...(requestedCards.length > 0 ? { usedCards: requestedCards } : {}),
      ...(eventBonusContribution > 0
        ? { eventBonusContribution, eventBonusReputation }
        : {}),
      battleReport,
      replayId,
      playerState,
    };
  });
}

export async function marchNationCity(
  ctx: AppContext,
  playerId: string,
  cityId: number,
): Promise<Wp13NationMarchResponse> {
  const catalog = await loadWp13Catalog(ctx);
  await ensureNationRuntimeSchema(ctx.db);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    await ensureNationCities(tx, catalog, now);
    const membership = await getMembershipOptional(tx, playerId);
    const profileRow = await settleNationProfile(
      tx,
      catalog,
      playerId,
      seasonKey,
      membership,
      now,
    );
    const target = rowsOf(catalog, 'nation_city_templates').find(
      (row) => Math.floor(num(row, 'id')) === cityId,
    );
    if (!target) throw appError('NOT_FOUND', '国战城池不存在');
    if (profileRow.moving_to_city_id !== null) {
      throw appError('PREREQUISITE_NOT_MET', '部队正在行军中');
    }
    const fromCityId = Math.floor(num(profileRow, 'station_city_id', 1));
    if (fromCityId === cityId) {
      throw appError('VALIDATION_ERROR', '部队已驻扎在目标城池');
    }
    const moveSeconds = nationMarchTime(
      fromCityId,
      cityId,
      rowsOf(catalog, 'nation_city_neighbors'),
    );
    if (moveSeconds === null) throw appError('PREREQUISITE_NOT_MET', '目标城池与出发城池不相邻');
    const arriveAt = now + Math.max(0, Math.floor(moveSeconds)) * 1000;
    await dbQuery(
      tx,
      `UPDATE p9_wp13_nation_profiles
       SET moving_to_city_id = ?, move_from_city_id = ?, move_arrive_at = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [cityId, fromCityId, arriveAt, now, playerId, seasonKey],
    );
    const updatedRow = {
      ...profileRow,
      moving_to_city_id: cityId,
      move_from_city_id: fromCityId,
      move_arrive_at: arriveAt,
    };
    return {
      fromCityId,
      toCityId: cityId,
      moveSeconds: Math.max(0, Math.floor(moveSeconds)),
      arriveAt,
      profile: await loadNationProfileView(tx, playerId, seasonKey, updatedRow),
    };
  });
}

export async function craftNationCard(
  ctx: AppContext,
  playerId: string,
  cardId: number,
  count: number,
): Promise<Wp13NationCardCraftResponse> {
  const catalog = await loadWp13Catalog(ctx);
  await ensureNationRuntimeSchema(ctx.db);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    await ensureNationCities(tx, catalog, now);
    const template = nationCardsById(catalog).get(cardId);
    if (!template) throw appError('NOT_FOUND', '计略卡不存在');
    if (count < 1 || count > 5) throw appError('VALIDATION_ERROR', '单次只能打造 1 至 5 张计略卡');
    const unitCost = Math.max(0, Math.floor(num(template, 'resource')));
    if (unitCost <= 0) throw appError('VALIDATION_ERROR', '该计略卡不可打造');
    const resourceCost = unitCost * count;
    const membership = await getMembershipOptional(tx, playerId);
    const profileRow = await settleNationProfile(
      tx,
      catalog,
      playerId,
      seasonKey,
      membership,
      now,
    );
    const cardRows = await dbQuery(
      tx,
      'SELECT COUNT(*) AS count FROM p9_wp13_nation_cards WHERE player_id = ? AND season_key = ?',
      [playerId, seasonKey],
    );
    const bag = Math.max(0, Math.floor(num(cardRows[0], 'count')));
    if (bag + count > 60) throw appError('PREREQUISITE_NOT_MET', '计略卡背包已满（上限 60 张）');
    const resource = Math.max(0, Math.floor(num(profileRow, 'resource')));
    if (resource < resourceCost) {
      throw appError('INSUFFICIENT_RESOURCES', `国战军资不足（需要 ${resourceCost}，当前 ${resource}）`);
    }
    for (let index = 0; index < count; index += 1) {
      await dbQuery(
        tx,
        `INSERT INTO p9_wp13_nation_cards
          (id, player_id, season_key, card_id, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [randomUUID(), playerId, seasonKey, cardId, now],
      );
    }
    const nextResource = resource - resourceCost;
    await dbQuery(
      tx,
      `UPDATE p9_wp13_nation_profiles
       SET resource = ?, updated_at = ? WHERE player_id = ? AND season_key = ?`,
      [nextResource, now, playerId, seasonKey],
    );
    const ownedRows = await loadNationOwnedCards(tx, playerId, seasonKey);
    const playerState = await settle(repos, ctx.tables, playerId, now);
    return {
      cardId,
      count,
      resourceCost,
      resource: nextResource,
      owned: ownedRows.find((item) => item.cardId === cardId)?.count ?? 0,
      playerState,
    };
  });
}

export async function useNationCard(
  ctx: AppContext,
  playerId: string,
  cardId: number,
  cityId: number | null | undefined,
): Promise<Wp13NationCardUseResponse> {
  const catalog = await loadWp13Catalog(ctx);
  await ensureNationRuntimeSchema(ctx.db);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    await ensureNationCities(tx, catalog, now);
    const template = nationCardsById(catalog).get(cardId);
    if (!template) throw appError('NOT_FOUND', '计略卡不存在');
    if (cardId >= 1 && cardId <= 5) {
      throw appError('VALIDATION_ERROR', '强攻、舍身、援兵、破城、斩将卡需在攻城战斗时携带使用');
    }
    const membership = await getMembershipOptional(tx, playerId);
    const profileRow = await settleNationProfile(
      tx,
      catalog,
      playerId,
      seasonKey,
      membership,
      now,
    );
    const cardName = str(template, 'name', `计略${cardId}`);
    let message = '';
    if (cardId === 6) {
      const movingTo = profileRow.moving_to_city_id;
      if (movingTo === null || movingTo === undefined) {
        throw appError('PREREQUISITE_NOT_MET', '部队当前未在行军');
      }
      const destination = Math.floor(Number(movingTo));
      if (cityId !== null && cityId !== undefined && cityId !== destination) {
        throw appError('VALIDATION_ERROR', '神行卡目标与行军目的地不一致');
      }
      await dbQuery(
        tx,
        `UPDATE p9_wp13_nation_profiles
         SET station_city_id = ?, moving_to_city_id = NULL, move_from_city_id = NULL,
             move_arrive_at = NULL, updated_at = ?
         WHERE player_id = ? AND season_key = ?`,
        [destination, now, playerId, seasonKey],
      );
      message = `使用${cardName}，部队已抵达城池 ${destination}`;
    } else if (cardId === 7) {
      await dbQuery(
        tx,
        `UPDATE p9_wp13_nation_profiles
         SET awaiting_revive = 0, updated_at = ? WHERE player_id = ? AND season_key = ?`,
        [now, playerId, seasonKey],
      );
      message = `使用${cardName}，部队已全体复苏`;
    } else if (cardId === 8) {
      if (cityId === null || cityId === undefined) {
        throw appError('VALIDATION_ERROR', '天眼卡需要指定侦察城池');
      }
      const cityRow = (
        await dbQuery(tx, 'SELECT * FROM p9_wp13_nation_cities WHERE city_id = ?', [cityId])
      )[0];
      const cityTemplate = nationTemplateMap(catalog).get(cityId);
      if (!cityRow || !cityTemplate) throw appError('NOT_FOUND', '侦察城池不存在');
      const guard = nationGuardSpec(cityTemplate);
      message = `使用${cardName}，探明城池 ${cityId} 守军：${guard.count} 队 · 等级 ${guard.level} · ${guard.star} 星 · 驻防 ${Math.floor(num(cityRow, 'garrison'))}`;
    } else {
      throw appError('VALIDATION_ERROR', '该计略卡暂无主动使用效果');
    }
    const consumed = await consumeNationCardInTx(
      tx,
      playerId,
      seasonKey,
      cardId,
      'use',
      cityId ?? null,
      { message },
      now,
    );
    const refreshed = (
      await dbQuery(
        tx,
        'SELECT * FROM p9_wp13_nation_profiles WHERE player_id = ? AND season_key = ?',
        [playerId, seasonKey],
      )
    )[0];
    const profile = await loadNationProfileView(tx, playerId, seasonKey, refreshed ?? profileRow);
    const playerState = await settle(repos, ctx.tables, playerId, now);
    return {
      cardId,
      owned: consumed.remaining,
      message,
      profile,
      playerState,
    };
  });
}

export async function garrisonNationCity(
  ctx: AppContext,
  playerId: string,
  cityId: number,
  troops: number,
): Promise<Wp13NationGarrisonResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  const lock = ctx.db.dialect === 'postgres' ? ' FOR UPDATE' : '';
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    await ensureNationCities(tx, catalog, now);
    const cityRows = await dbQuery(tx, `SELECT * FROM p9_wp13_nation_cities WHERE city_id = ?${lock}`, [
      cityId,
    ]);
    const cityRow = cityRows[0];
    if (!cityRow) throw appError('NOT_FOUND', '国战城池不存在');
    const membership = await getMembershipOptional(tx, playerId);
    const mine =
      str(cityRow, 'owner_player_id') === playerId ||
      (membership !== null && str(cityRow, 'owner_guild_id') === membership.guildId);
    if (!mine) throw appError('PREREQUISITE_NOT_MET', '只能为已方城池驻防');
    const copperCost = Math.max(100, Math.ceil(troops / 10));
    await debit(tx, playerId, [{ type: 'COPPER', amount: copperCost }], now);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_nation_cities
       SET garrison = garrison + ?, defense_current = defense_current + ?, updated_at = ?
       WHERE city_id = ?`,
      [troops, troops, now, cityId],
    );
    await ensureNationParticipant(tx, playerId, seasonKey, now);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_nation_participants
       SET contribution = contribution + ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [Math.max(1, Math.floor(troops / 100)), now, playerId, seasonKey],
    );
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const views = await loadNationCityViews(tx, catalog, playerId, now);
    const city = views.find((item) => item.id === cityId);
    if (!city) throw appError('INTERNAL_ERROR', '国战城池刷新失败');
    return { city, troopsAdded: troops, copperCost, playerState };
  });
}

export async function settleNationCity(
  ctx: AppContext,
  playerId: string,
  cityId: number,
  requestId?: string,
): Promise<Wp13ClaimRewardResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  await ensureWp13RequestSchema(ctx.db);
  return ctx.db.withTransaction(async (tx) => {
    // 先锁玩家行：PG 并发结算同一 requestId 时第二个事务在此等待，随后命中幂等缓存而不是撞 claim 防重返回 409。
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    await ensureNationCities(tx, catalog, now);
    const cached = await readWp13Request<Wp13ClaimRewardResponse>(
      tx,
      playerId,
      'nation:settle',
      requestId,
    );
    if (cached) return cached;
    const cityRows = await dbQuery(tx, 'SELECT * FROM p9_wp13_nation_cities WHERE city_id = ?', [
      cityId,
    ]);
    const cityRow = cityRows[0];
    if (!cityRow) throw appError('NOT_FOUND', '国战城池不存在');
    const template = nationTemplateMap(catalog).get(cityId);
    const membership = await getMembershipOptional(tx, playerId);
    const mine =
      str(cityRow, 'owner_player_id') === playerId ||
      (membership !== null && str(cityRow, 'owner_guild_id') === membership.guildId);
    if (!mine) throw appError('PREREQUISITE_NOT_MET', '尚未占领该城池');
    const claimKey = `${utcDay(now)}:${cityId}`;
    const rewards: Reward[] = [
      {
        type: 'COPPER',
        amount:
          800 +
          Math.floor(num(cityRow, 'capture_count')) * 150 +
          Math.min(3000, Math.floor(num(template, 'defence') / 100)),
      },
      { type: 'SPIRIT', amount: 8 + Math.floor(num(cityRow, 'capture_count')) * 2 },
    ];
    const granted = await grantClaim(
      tx,
      ctx,
      playerId,
      'nation_settle',
      claimKey,
      rewards,
      now,
    );
    await ensureNationParticipant(tx, playerId, seasonKey, now);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_nation_participants
       SET reputation = reputation + 10, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [now, playerId, seasonKey],
    );
    await addPlayerReputationInTransaction(tx, playerId, 10, now);
    const response: Wp13ClaimRewardResponse = {
      claimType: 'nation_settle',
      claimKey,
      rewards: granted.rewards,
      playerState: granted.playerState,
    };
    await saveWp13Request(tx, playerId, 'nation:settle', requestId, response, now);
    return response;
  });
}

/* ------------------------------ 天梯 ------------------------------------- */

async function ensureLadderProfile(
  tx: DbExecutor,
  playerId: string,
  seasonKey: string,
  now: number,
): Promise<Row> {
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_ladder_profiles
      (player_id, season_key, score, wins, losses, streak, best_streak, matches_today, last_match_date, created_at, updated_at)
     VALUES (?, ?, 1000, 0, 0, 0, 0, 0, NULL, ?, ?)
     ON CONFLICT (player_id, season_key) DO NOTHING`,
    [playerId, seasonKey, now, now],
  );
  const dateKey = utcDay(now);
  await dbQuery(
    tx,
    `UPDATE p9_wp13_ladder_profiles SET matches_today = 0, updated_at = ?
     WHERE player_id = ? AND season_key = ?
       AND matches_today > 0 AND COALESCE(last_match_date, '') <> ?`,
    [now, playerId, seasonKey, dateKey],
  );
  const rows = await dbQuery(
    tx,
    'SELECT * FROM p9_wp13_ladder_profiles WHERE player_id = ? AND season_key = ?',
    [playerId, seasonKey],
  );
  if (!rows[0]) throw appError('INTERNAL_ERROR', '天梯档案初始化失败');
  return rows[0];
}

async function ladderRankOf(
  tx: DbExecutor,
  playerId: string,
  seasonKey: string,
  score: number,
): Promise<number> {
  const rows = await dbQuery(
    tx,
    `SELECT COUNT(*) AS c FROM p9_wp13_ladder_profiles
     WHERE season_key = ? AND (score > ? OR (score = ? AND player_id < ?))`,
    [seasonKey, score, score, playerId],
  );
  return Math.max(1, Math.floor(num(rows[0], 'c')) + 1);
}

async function ladderProfileView(
  tx: DbExecutor,
  catalog: Wp13Catalog,
  playerId: string,
  seasonKey: string,
  now: number,
): Promise<Wp13LadderProfile> {
  const row = await ensureLadderProfile(tx, playerId, seasonKey, now);
  const score = Math.max(0, Math.floor(num(row, 'score', 1000)));
  const rank = await ladderRankOf(tx, playerId, seasonKey, score);
  const tier = ladderScoreTier(score, rowsOf(catalog, 'pvp_colors'));
  const dateKey = utcDay(now);
  const claims = await dbQuery(
    tx,
    `SELECT claim_type, claim_key FROM p9_wp13_claim_ledger
     WHERE player_id = ? AND claim_type IN ('ladder_daily', 'ladder_season')
       AND claim_key IN (?, ?)`,
    [playerId, dateKey, seasonKey],
  );
  const dailyClaimed = claims.some(
    (claim) => str(claim, 'claim_type') === 'ladder_daily' && str(claim, 'claim_key') === dateKey,
  );
  const seasonClaimed = claims.some(
    (claim) => str(claim, 'claim_type') === 'ladder_season' && str(claim, 'claim_key') === seasonKey,
  );
  return {
    playerId,
    seasonKey,
    score,
    wins: Math.max(0, Math.floor(num(row, 'wins'))),
    losses: Math.max(0, Math.floor(num(row, 'losses'))),
    streak: Math.max(0, Math.floor(num(row, 'streak'))),
    bestStreak: Math.max(0, Math.floor(num(row, 'best_streak'))),
    matchesToday: Math.max(0, Math.floor(num(row, 'matches_today'))),
    lastMatchDate: str(row, 'last_match_date') || null,
    rank,
    tier: {
      id: tier.id,
      name: tier.name,
      color: tier.color,
      minScore: tier.minScore,
      maxScore: tier.maxScore,
    },
    dailyClaimed,
    seasonClaimed,
  };
}

async function buildLadderStateTx(
  tx: DbExecutor,
  catalog: Wp13Catalog,
  playerId: string,
  now: number,
  seasonKey: string,
): Promise<Wp13LadderStateResponse> {
  const profile = await ladderProfileView(tx, catalog, playerId, seasonKey, now);
  const rankingRows = await dbQuery(
    tx,
    `SELECT lp.player_id, lp.score, p.name, p.level
     FROM p9_wp13_ladder_profiles lp
     JOIN players p ON p.id = lp.player_id
     WHERE lp.season_key = ?
     ORDER BY lp.score DESC, lp.player_id ASC
     LIMIT 20`,
    [seasonKey],
  );
  const ranking = rankingRows.map((row, index) => {
    const score = Math.max(0, Math.floor(num(row, 'score')));
    return {
      rank: index + 1,
      playerId: str(row, 'player_id'),
      name: str(row, 'name', '无名'),
      level: Math.max(1, Math.floor(num(row, 'level', 1))),
      score,
      tierName: ladderScoreTier(score, rowsOf(catalog, 'pvp_colors')).name,
    };
  });
  const recentRows = await dbQuery(
    tx,
    `SELECT * FROM p9_wp13_ladder_matches
     WHERE player_id = ? AND season_key = ?
     ORDER BY created_at DESC, id DESC LIMIT 10`,
    [playerId, seasonKey],
  );
  const dailyRewards = ladderDailyRewards(rowsOf(catalog, 'ladder_daily_challenge_bounss'));
  return {
    seasonKey,
    profile,
    tiers: ladderAllTiers(rowsOf(catalog, 'pvp_colors')).map((tier) => ({
      id: tier.id,
      name: tier.name,
      color: tier.color,
      minScore: tier.minScore,
      maxScore: tier.maxScore,
    })),
    ranking,
    recentMatches: recentRows.map((row) => ({
      id: str(row, 'id'),
      opponentName: str(row, 'opponent_name', '对手'),
      opponentKind: str(row, 'opponent_kind') === 'PLAYER' ? 'PLAYER' : 'BOT',
      won: boolValue(row.won),
      scoreDelta: Math.floor(num(row, 'score_delta')),
      createdAt: Math.max(0, Math.floor(num(row, 'created_at'))),
    })),
    dailyChallengeReward: dailyRewards,
    dailyClaimed: profile.dailyClaimed,
    seasonClaimed: profile.seasonClaimed,
  };
}

export async function getLadderState(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13LadderStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction((tx) =>
    buildLadderStateTx(tx, catalog, playerId, now, seasonKey),
  );
}

const LADDER_BOT_NAMES = ['演武傀儡·青龙', '演武傀儡·白虎', '演武傀儡·朱雀', '演武傀儡·玄武', '演武傀儡·麒麟'];

export async function playLadderMatch(
  ctx: AppContext,
  playerId: string,
  opponentId: string | null | undefined,
  requestId: string | undefined,
): Promise<Wp13LadderMatchResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const dateKey = utcDay(now);
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    if (requestId) {
      const priorRows = await dbQuery(
        tx,
        'SELECT * FROM p9_wp13_ladder_matches WHERE player_id = ? AND request_id = ?',
        [playerId, requestId],
      );
      const prior = priorRows[0];
      if (prior) {
        const matchId = str(prior, 'id');
        const storedReplay = await findWp13ReplayByStageId(
          tx,
          playerId,
          `wp13_ladder:${matchId}`,
        );
        if (!storedReplay) {
          throw appError('INTERNAL_ERROR', '天梯历史战报缺少回放记录', { matchId });
        }
        const profile = await ladderProfileView(tx, catalog, playerId, seasonKey, now);
        const repos = createRepositories(tx);
        const playerState = await settle(repos, ctx.tables, playerId, now);
        return {
          matchId,
          won: boolValue(prior.won),
          seed: Math.max(0, Math.floor(num(prior, 'seed'))),
          opponent: {
            id: str(prior, 'opponent_id'),
            name: str(prior, 'opponent_name'),
            kind: str(prior, 'opponent_kind') === 'PLAYER' ? 'PLAYER' : 'BOT',
            score: Math.max(0, Math.floor(num(prior, 'score_before'))),
            power: 1,
          },
          scoreBefore: Math.max(0, Math.floor(num(prior, 'score_before'))),
          scoreAfter: Math.max(0, Math.floor(num(prior, 'score_after'))),
          scoreDelta: Math.floor(num(prior, 'score_delta')),
          rewards: parseRewards(prior.rewards_json),
          playerState,
          profile,
          battleReport: storedReplay.report,
          replayId: storedReplay.id,
        };
      }
    }
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const profileRow = await ensureLadderProfile(tx, playerId, seasonKey, now);
    const scoreBefore = Math.max(0, Math.floor(num(profileRow, 'score', 1000)));
    const seed = ctx.nextSeed() >>> 0;
    let opponent = {
      id: `bot_${(seed % 5) + 1}`,
      name: LADDER_BOT_NAMES[seed % LADDER_BOT_NAMES.length] ?? '演武傀儡',
      kind: 'BOT' as 'PLAYER' | 'BOT',
      score: Math.max(800, Math.min(3000, scoreBefore + (seed % 121) - 60)),
      power: Math.max(100, Math.floor(player.combatPower * (0.8 + ((seed >>> 5) % 31) / 100))),
    };
    if (opponentId) {
      if (opponentId === playerId) throw appError('CONFLICT', '不能挑战自己');
      const rows = await dbQuery(
        tx,
        'SELECT id, name, combat_power FROM players WHERE id = ?',
        [opponentId],
      );
      const row = rows[0];
      if (!row) throw appError('NOT_FOUND', '天梯对手不存在');
      const opponentProfile = await ensureLadderProfile(tx, opponentId, seasonKey, now);
      opponent = {
        id: str(row, 'id'),
        name: str(row, 'name', '对手'),
        kind: 'PLAYER',
        score: Math.max(0, Math.floor(num(opponentProfile, 'score', 1000))),
        power: Math.max(1, Math.floor(num(row, 'combat_power', 1))),
      };
    }
    const attackerTier = ladderScoreTier(scoreBefore, rowsOf(catalog, 'pvp_colors'));
    const defenderTier = ladderScoreTier(opponent.score, rowsOf(catalog, 'pvp_colors'));
    const playerContext = await loadWp13PlayerContext(repos, ctx.tables, playerId);
    let opponentUnits: ReturnType<typeof buildConfiguredEnemyUnits>;
    let opponentSpiritBeast: Awaited<ReturnType<typeof loadOpponentUnits>>['spiritBeast'];
    let battleMode: 'PVE' | 'PVP' = 'PVE';
    if (opponent.kind === 'PLAYER') {
      const loaded = await loadOpponentUnits(repos, ctx.tables, opponent.id);
      if (loaded.units.length === 0) {
        throw appError('PREREQUISITE_NOT_MET', '天梯对手尚未布置阵容');
      }
      opponentUnits = loaded.units;
      opponentSpiritBeast = loaded.spiritBeast;
      battleMode = 'PVP';
    } else {
      opponentUnits = buildWp13GuardUnits(ctx.tables, {
        prefix: `wp13_ladder_${seed}_${opponent.id}`,
        level: player.level + Math.min(20, Math.floor(scoreBefore / 500)),
        star: 1 + Math.floor(scoreBefore / 800),
        count: 2,
        rotation: seed,
      });
    }
    const battleReport = simulateBattle({
      mode: battleMode,
      seed,
      units: [...playerContext.units, ...opponentUnits],
      ...(playerContext.spiritBeast || opponentSpiritBeast
        ? {
            spiritBeasts: {
              ...(playerContext.spiritBeast ? { PLAYER: playerContext.spiritBeast } : {}),
              ...(opponentSpiritBeast ? { ENEMY: opponentSpiritBeast } : {}),
            },
          }
        : {}),
    });
    const won = battleReport.summary.winnerSide === 'PLAYER';
    const wins = Math.max(0, Math.floor(num(profileRow, 'wins')));
    const losses = Math.max(0, Math.floor(num(profileRow, 'losses')));
    const currentStreak = Math.max(0, Math.floor(num(profileRow, 'streak')));
    const streakAfter = won ? currentStreak + 1 : 0;
    const bestStreak = Math.max(
      Math.max(0, Math.floor(num(profileRow, 'best_streak'))),
      streakAfter,
    );
    const scoreDelta = ladderScoreDelta({
      attackerTierId: attackerTier.id,
      defenderTierId: defenderTier.id,
      won,
      streak: streakAfter,
      pvpPoints: rowsOf(catalog, 'pvp_points'),
      streakRows: rowsOf(catalog, 'ladder_consecutive_win_bonuss'),
    });
    const scoreAfter = Math.max(0, scoreBefore + scoreDelta);
    const matchRewards: Reward[] = won
      ? [
          { type: 'COPPER', amount: 500 + Math.max(0, scoreDelta) * 10 },
          { type: 'SPIRIT', amount: 5 + Math.min(10, streakAfter) },
        ]
      : [
          { type: 'COPPER', amount: 120 },
          { type: 'SPIRIT', amount: 2 },
        ];
    // ref: PHASE-7-TASK-LIST.md T7-D2 §8 CC-05 天梯对战产出神赐（行 3602-3607）
    {
      const simpleShopCfg = await loadSimpleShopSeed(ctx.tables.dir);
      if (simpleShopCfg.ladderGiftIncome.enabled) {
        const giftAmount = won
          ? simpleShopCfg.ladderGiftIncome.winAmount
          : simpleShopCfg.ladderGiftIncome.loseAmount;
        if (giftAmount > 0) {
          matchRewards.push({
            type: 'CURRENCY',
            currencyId: 'ladder_gift',
            currencyLabel: '神赐',
            amount: giftAmount,
          });
        }
      }
    }
    const appliedRewards = await applyRewards(repos, ctx.tables, playerId, matchRewards, now);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_ladder_profiles
       SET score = ?, wins = ?, losses = ?, streak = ?, best_streak = ?, matches_today = ?,
           last_match_date = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [
        scoreAfter,
        wins + (won ? 1 : 0),
        losses + (won ? 0 : 1),
        streakAfter,
        bestStreak,
        Math.max(0, Math.floor(num(profileRow, 'matches_today'))) + 1,
        dateKey,
        now,
        playerId,
        seasonKey,
      ],
    );
    const matchId = randomUUID();
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_ladder_matches
        (id, player_id, season_key, opponent_id, opponent_name, opponent_kind, seed, won,
         score_before, score_after, score_delta, rewards_json, request_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        matchId,
        playerId,
        seasonKey,
        opponent.id,
        opponent.name,
        opponent.kind,
        seed,
        boolParam(ctx, won),
        scoreBefore,
        scoreAfter,
        scoreDelta,
        jsonRewards(appliedRewards),
        requestId ?? null,
        now,
      ],
    );
    const replayId = await saveWp13Replay(repos, {
      playerId,
      opponentId: opponent.id,
      mode: battleMode,
      stageId: `wp13_ladder:${matchId}`,
      seed,
      won,
      report: battleReport,
      rewards: appliedRewards,
      now,
    });
    await recordQuestEvent(repos, ctx.tables, playerId, { conditionType: 38, now });
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const profile = await ladderProfileView(tx, catalog, playerId, seasonKey, now);
    return {
      matchId,
      won,
      seed,
      opponent,
      scoreBefore,
      scoreAfter,
      scoreDelta,
      rewards: appliedRewards,
      playerState,
      profile,
      battleReport,
      replayId,
    };
  });
}

export async function claimLadderReward(
  ctx: AppContext,
  playerId: string,
  kind: 'DAILY' | 'SEASON',
): Promise<Wp13LadderClaimResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const profileBefore = await ladderProfileView(tx, catalog, playerId, seasonKey, now);
    const claimKey = kind === 'DAILY' ? utcDay(now) : seasonKey;
    const rewards =
      kind === 'DAILY'
        ? ladderDailyRewards(rowsOf(catalog, 'ladder_daily_challenge_bounss'))
        : ladderSeasonRewards(profileBefore.rank, rowsOf(catalog, 'ladder_ranking_bonuss'));
    const granted = await grantClaim(
      tx,
      ctx,
      playerId,
      kind === 'DAILY' ? 'ladder_daily' : 'ladder_season',
      claimKey,
      rewards.length > 0
        ? rewards
        : [
            { type: 'COPPER', amount: 600 },
            { type: 'SPIRIT', amount: 15 },
          ],
      now,
    );
    const profile = await ladderProfileView(tx, catalog, playerId, seasonKey, now);
    return {
      kind,
      claimKey,
      rewards: granted.rewards,
      playerState: granted.playerState,
      profile,
    };
  });
}

/* ------------------------------ 乱斗 ------------------------------------- */

async function ensureBrawlProfile(
  tx: DbExecutor,
  ctx: AppContext,
  playerId: string,
  dateKey: string,
  now: number,
): Promise<Row> {
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_brawl_profiles
      (player_id, date_key, round_no, wins, streak, best_streak, score, hearten_level,
       active, win_claimed, streak_claimed, rank_claimed, last_round_at, updated_at)
     VALUES (?, ?, 0, 0, 0, 0, 0, 0, ?, ?, ?, ?, NULL, ?)
     ON CONFLICT (player_id, date_key) DO NOTHING`,
    [
      playerId,
      dateKey,
      boolParam(ctx, false),
      boolParam(ctx, false),
      boolParam(ctx, false),
      boolParam(ctx, false),
      now,
    ],
  );
  const rows = await dbQuery(
    tx,
    'SELECT * FROM p9_wp13_brawl_profiles WHERE player_id = ? AND date_key = ?',
    [playerId, dateKey],
  );
  if (!rows[0]) throw appError('INTERNAL_ERROR', '乱斗档案初始化失败');
  return rows[0];
}

async function buildBrawlStateTx(
  tx: DbExecutor,
  ctx: AppContext,
  catalog: Wp13Catalog,
  playerId: string,
  now: number,
): Promise<Wp13BrawlStateResponse> {
  const dateKey = utcDay(now);
  const row = await ensureBrawlProfile(tx, ctx, playerId, dateKey, now);
  const roundNo = Math.max(0, Math.floor(num(row, 'round_no')));
  const wins = Math.max(0, Math.floor(num(row, 'wins')));
  const bestStreak = Math.max(0, Math.floor(num(row, 'best_streak')));
  const score = Math.max(0, Math.floor(num(row, 'score')));
  const rankPreview = brawlRankForScore(score);
  const heartenRows = rowsOf(catalog, 'brawl_heartenings').filter((item) => num(item, 'id') > 0);
  return {
    profile: {
      dateKey,
      roundNo,
      roundTotal: WP13_BRAWL_ROUNDS,
      wins,
      streak: Math.max(0, Math.floor(num(row, 'streak'))),
      bestStreak,
      score,
      heartenLevel: Math.max(0, Math.floor(num(row, 'hearten_level'))),
      active: boolValue(row.active),
      finished: roundNo >= WP13_BRAWL_ROUNDS,
      rankPreview,
      winClaimed: boolValue(row.win_claimed),
      streakClaimed: boolValue(row.streak_claimed),
      rankClaimed: boolValue(row.rank_claimed),
    },
    heartenMaxLevel: Math.max(1, heartenRows.length),
    heartenCost: 20 + (Math.max(0, Math.floor(num(row, 'hearten_level'))) + 1) * 10,
    rewards: {
      win: brawlWinRewards(Math.max(1, wins), rowsOf(catalog, 'brawl_win_bonuss')),
      streak: brawlStreakRewards(Math.max(2, bestStreak), rowsOf(catalog, 'brawl_streak_bonuss')),
      rank: brawlRankRewards(rankPreview, rowsOf(catalog, 'brawl_rank_bonuss')),
    },
  };
}

export async function getBrawlState(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13BrawlStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction((tx) => buildBrawlStateTx(tx, ctx, catalog, playerId, now));
}

export async function joinBrawl(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13BrawlStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const row = await ensureBrawlProfile(tx, ctx, playerId, utcDay(now), now);
    if (Math.floor(num(row, 'round_no')) >= WP13_BRAWL_ROUNDS) {
      throw appError('CONFLICT', '今日乱斗 25 场已全部完成');
    }
    await dbQuery(
      tx,
      `UPDATE p9_wp13_brawl_profiles SET active = ?, updated_at = ?
       WHERE player_id = ? AND date_key = ?`,
      [boolParam(ctx, true), now, playerId, utcDay(now)],
    );
    return buildBrawlStateTx(tx, ctx, catalog, playerId, now);
  });
}

export async function fightBrawlRound(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13BrawlFightResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const dateKey = utcDay(now);
    const row = await ensureBrawlProfile(tx, ctx, playerId, dateKey, now);
    const currentRound = Math.floor(num(row, 'round_no'));
    if (currentRound >= WP13_BRAWL_ROUNDS) {
      throw appError('CONFLICT', '今日乱斗 25 场已全部完成');
    }
    const heartenLevel = Math.max(0, Math.floor(num(row, 'hearten_level')));
    const seed = ctx.nextSeed() >>> 0;
    const roundNo = currentRound + 1;
    const playerContext = await loadWp13PlayerContext(
      repos,
      ctx.tables,
      playerId,
      brawlHeartenDamageBonus(catalog, heartenLevel),
    );
    const enemyUnits = buildWp13GuardUnits(ctx.tables, {
      prefix: `wp13_brawl_${dateKey}_${roundNo}`,
      level: player.level + Math.min(20, Math.floor(roundNo / 3)),
      star: 1 + Math.floor((roundNo - 1) / 8),
      count: 2,
      rotation: roundNo + seed,
    });
    const battleReport = simulateBattle({
      mode: 'PVP',
      seed,
      units: [...playerContext.units, ...enemyUnits],
      ...(playerContext.spiritBeast
        ? { spiritBeasts: { PLAYER: playerContext.spiritBeast } }
        : {}),
    });
    const won = battleReport.summary.winnerSide === 'PLAYER';
    const wins = Math.max(0, Math.floor(num(row, 'wins'))) + (won ? 1 : 0);
    const streak = won ? Math.max(0, Math.floor(num(row, 'streak'))) + 1 : 0;
    const bestStreak = Math.max(Math.max(0, Math.floor(num(row, 'best_streak'))), streak);
    const scoreGained = brawlRoundScore({
      won,
      streak,
      heartenLevel,
      roundNo,
      seed,
    });
    const score = Math.max(0, Math.floor(num(row, 'score'))) + scoreGained;
    const rewards: Reward[] = won
      ? brawlWinRewards(Math.min(WP13_BRAWL_ROUNDS, wins), rowsOf(catalog, 'brawl_win_bonuss'))
      : [
          { type: 'COPPER', amount: 100 + roundNo * 5 },
          { type: 'SPIRIT', amount: 1 },
        ];
    const applied = await applyRewards(repos, ctx.tables, playerId, rewards, now);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_brawl_profiles
       SET round_no = ?, wins = ?, streak = ?, best_streak = ?, score = ?,
           active = ?, last_round_at = ?, updated_at = ?
       WHERE player_id = ? AND date_key = ?`,
      [
        roundNo,
        wins,
        streak,
        bestStreak,
        score,
        boolParam(ctx, true),
        now,
        now,
        playerId,
        dateKey,
      ],
    );
    const replayId = await saveWp13Replay(repos, {
      playerId,
      opponentId: `wp13_brawl_round_${roundNo}`,
      mode: 'PVP',
      stageId: `wp13_brawl:${dateKey}:${roundNo}`,
      seed,
      won,
      report: battleReport,
      rewards: applied,
      now,
    });
    await recordQuestEvent(repos, ctx.tables, playerId, {
      activityId: 13,
      conditionType: 37,
      now,
    });
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const state = await buildBrawlStateTx(tx, ctx, catalog, playerId, now);
    return {
      roundNo,
      won,
      seed,
      scoreGained,
      rewards: applied,
      playerState,
      state,
      battleReport,
      replayId,
    };
  });
}

export async function heartenBrawl(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13BrawlHeartenResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const dateKey = utcDay(now);
    const row = await ensureBrawlProfile(tx, ctx, playerId, dateKey, now);
    const level = Math.max(0, Math.floor(num(row, 'hearten_level')));
    const maxLevel = Math.max(
      1,
      rowsOf(catalog, 'brawl_heartenings').filter((item) => num(item, 'id') > 0).length,
    );
    if (level >= maxLevel) throw appError('CONFLICT', '乱斗鼓舞已满级');
    const nextLevel = level + 1;
    const goldCost = 20 + nextLevel * 10;
    await debit(tx, playerId, [{ type: 'GOLD', amount: goldCost }], now);
    const configRow = rowsOf(catalog, 'brawl_heartenings').find(
      (item) => Math.floor(num(item, 'id')) === nextLevel,
    );
    await dbQuery(
      tx,
      `UPDATE p9_wp13_brawl_profiles SET hearten_level = ?, updated_at = ?
       WHERE player_id = ? AND date_key = ?`,
      [nextLevel, now, playerId, dateKey],
    );
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const state = await buildBrawlStateTx(tx, ctx, catalog, playerId, now);
    return {
      level: nextLevel,
      goldCost,
      effect: `本场乱斗积分加成 +${Math.max(0, Math.floor(num(configRow, 'effect')))}%`,
      playerState,
      state,
    };
  });
}

export async function claimBrawlReward(
  ctx: AppContext,
  playerId: string,
  kind: 'WIN' | 'STREAK' | 'RANK',
): Promise<Wp13BrawlClaimResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const dateKey = utcDay(now);
    const row = await ensureBrawlProfile(tx, ctx, playerId, dateKey, now);
    const wins = Math.max(0, Math.floor(num(row, 'wins')));
    const bestStreak = Math.max(0, Math.floor(num(row, 'best_streak')));
    const roundNo = Math.max(0, Math.floor(num(row, 'round_no')));
    const score = Math.max(0, Math.floor(num(row, 'score')));
    const rank = brawlRankForScore(score);
    const flagColumn =
      kind === 'WIN' ? 'win_claimed' : kind === 'STREAK' ? 'streak_claimed' : 'rank_claimed';
    if (boolValue(row[flagColumn])) throw appError('CONFLICT', '该乱斗奖励已领取');
    if (kind === 'WIN' && wins < 1) throw appError('PREREQUISITE_NOT_MET', '尚未取得乱斗胜利');
    if (kind === 'STREAK' && bestStreak < 2) {
      throw appError('PREREQUISITE_NOT_MET', '需要至少 2 连胜才能领取连胜奖励');
    }
    if (kind === 'RANK' && roundNo < WP13_BRAWL_ROUNDS) {
      throw appError('PREREQUISITE_NOT_MET', '完成 25 场乱斗后才能领取排名奖励');
    }
    const rewards =
      kind === 'WIN'
        ? brawlWinRewards(wins, rowsOf(catalog, 'brawl_win_bonuss'))
        : kind === 'STREAK'
          ? brawlStreakRewards(bestStreak, rowsOf(catalog, 'brawl_streak_bonuss'))
          : brawlRankRewards(rank, rowsOf(catalog, 'brawl_rank_bonuss'));
    const claimKey = `${dateKey}:${kind}`;
    const granted = await grantClaim(
      tx,
      ctx,
      playerId,
      kind === 'WIN' ? 'brawl_win' : kind === 'STREAK' ? 'brawl_streak' : 'brawl_rank',
      claimKey,
      rewards,
      now,
    );
    await dbQuery(
      tx,
      `UPDATE p9_wp13_brawl_profiles SET ${flagColumn} = ?, updated_at = ?
       WHERE player_id = ? AND date_key = ?`,
      [boolParam(ctx, true), now, playerId, dateKey],
    );
    const state = await buildBrawlStateTx(tx, ctx, catalog, playerId, now);
    return {
      kind,
      claimKey,
      rewards: granted.rewards,
      playerState: granted.playerState,
      state,
    };
  });
}

/* ------------------------------ 要塞 ------------------------------------- */

interface AssaultContext {
  row: Row;
  runtime: Row;
  deadHeroIds: string[];
}

function readAssaultDeadHeroes(raw: unknown): string[] {
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? [
          ...new Set(
            parsed.filter(
              (item): item is string => typeof item === 'string' && item.length > 0,
            ),
          ),
        ]
      : [];
  } catch {
    return [];
  }
}

async function ensureAssaultProfile(
  tx: DbExecutor,
  ctx: AppContext,
  playerId: string,
  seasonKey: string,
  now: number,
): Promise<Row> {
  const dateKey = utcDay(now);
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_assault_profiles
      (player_id, season_key, max_level, score, stamina, double_remaining, battles_today,
       last_reset_date, claimed_daily_date, updated_at)
     VALUES (?, ?, 1, 0, ?, 0, 0, ?, NULL, ?)
     ON CONFLICT (player_id, season_key) DO NOTHING`,
    [playerId, seasonKey, WP13_ASSAULT_STAMINA_START, dateKey, now],
  );
  await dbQuery(
    tx,
    `UPDATE p9_wp13_assault_profiles
     SET battles_today = 0, last_reset_date = ?, updated_at = ?
     WHERE player_id = ? AND season_key = ? AND COALESCE(last_reset_date, '') <> ?`,
    [dateKey, now, playerId, seasonKey, dateKey],
  );
  const rows = await dbQuery(
    tx,
    'SELECT * FROM p9_wp13_assault_profiles WHERE player_id = ? AND season_key = ?',
    [playerId, seasonKey],
  );
  if (!rows[0]) throw appError('INTERNAL_ERROR', '要塞档案初始化失败');
  return rows[0];
}

async function loadAssaultContext(
  tx: DbExecutor,
  ctx: AppContext,
  playerId: string,
  seasonKey: string,
  now: number,
): Promise<AssaultContext> {
  const row = await ensureAssaultProfile(tx, ctx, playerId, seasonKey, now);
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_assault_runtime
      (player_id, season_key, stamina_at, layer, strongholds_cleared, dead_heroes_json,
       refresh_at, updated_at)
     VALUES (?, ?, ?, 1, 0, '[]', ?, ?)
     ON CONFLICT (player_id, season_key) DO NOTHING`,
    [playerId, seasonKey, now, now + WP13_ASSAULT_REFRESH_INTERVAL_MS, now],
  );
  const runtimeRows = await dbQuery(
    tx,
    'SELECT * FROM p9_wp13_assault_runtime WHERE player_id = ? AND season_key = ?',
    [playerId, seasonKey],
  );
  const runtime = runtimeRows[0];
  if (!runtime) throw appError('INTERNAL_ERROR', '要塞战局初始化失败');
  const staminaAt = Math.max(0, Math.floor(num(runtime, 'stamina_at', now)));
  const currentStamina = Math.max(0, Math.floor(num(row, 'stamina')));
  const regen = assaultStaminaRegen(currentStamina, staminaAt, now);
  if (regen.stamina !== currentStamina || regen.anchorMs !== staminaAt) {
    await dbQuery(
      tx,
      `UPDATE p9_wp13_assault_profiles SET stamina = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [regen.stamina, now, playerId, seasonKey],
    );
    await dbQuery(
      tx,
      `UPDATE p9_wp13_assault_runtime SET stamina_at = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [regen.anchorMs, now, playerId, seasonKey],
    );
  }
  return {
    row: { ...row, stamina: regen.stamina },
    runtime: { ...runtime, stamina_at: regen.anchorMs },
    deadHeroIds: readAssaultDeadHeroes(runtime.dead_heroes_json),
  };
}

async function buildAssaultStateTx(
  tx: DbExecutor,
  ctx: AppContext,
  catalog: Wp13Catalog,
  playerId: string,
  now: number,
): Promise<Wp13AssaultStateResponse> {
  const seasonKey = arenaSeasonKey(now);
  const { row, runtime, deadHeroIds } = await loadAssaultContext(
    tx,
    ctx,
    playerId,
    seasonKey,
    now,
  );
  const maxLevel = Math.max(1, Math.min(WP13_ASSAULT_MAX_LEVEL, Math.floor(num(row, 'max_level', 1))));
  const score = Math.max(0, Math.floor(num(row, 'score')));
  const dateKey = utcDay(now);
  const levelRows = rowsOf(catalog, 'assault_stronghold_levels')
    .filter((item) => num(item, 'idlevel') > 0)
    .sort((a, b) => num(a, 'idlevel') - num(b, 'idlevel'));
  const monsterRates = rowsOf(catalog, 'assault_stronghold_monster_rates');
  const levels = levelRows.map((levelRow) => {
    const level = Math.max(1, Math.floor(num(levelRow, 'idlevel')));
    const target = assaultScoreTarget(level);
    const monsterCount = monsterRates.filter(
      (rateRow) => Math.floor(num(rateRow, 'idlevel')) === level,
    ).length;
    return {
      level,
      unlocked: level <= maxLevel,
      cleared: level < maxLevel || score >= target,
      bossChance: Math.max(0, Math.floor(num(levelRow, 'boss_chance'))),
      staminaCost: Math.max(1, Math.floor(num(levelRow, 'stamina_cost', 200))),
      scoreTarget: target,
      monsterCount,
      rewardPreview: assaultLevelRewards(level),
    };
  });
  const dailyClaimed = str(row, 'claimed_daily_date') === dateKey;
  const battlesToday = Math.max(0, Math.floor(num(row, 'battles_today')));
  const layer = Math.max(
    1,
    Math.min(maxLevel, Math.floor(num(runtime, 'layer', 1))),
  );
  const strongholdsCleared = Math.max(
    0,
    Math.min(
      WP13_ASSAULT_STRONGHOLDS_PER_LAYER,
      Math.floor(num(runtime, 'strongholds_cleared')),
    ),
  );
  return {
    seasonKey,
    profile: {
      maxLevel,
      score,
      stamina: Math.max(0, Math.floor(num(row, 'stamina'))),
      doubleRemaining: Math.max(0, Math.floor(num(row, 'double_remaining'))),
      battlesToday,
    },
    levels,
    dailyClaim: {
      claimable: battlesToday > 0 && !dailyClaimed,
      claimed: dailyClaimed,
      rewards: assaultDailyRewards(score),
    },
    war: {
      layer,
      strongholdsCleared,
      strongholdTotal: WP13_ASSAULT_STRONGHOLDS_PER_LAYER,
      deadHeroIds,
      refreshAt: Math.max(now, Math.floor(num(runtime, 'refresh_at', now))),
      finishReady: strongholdsCleared >= WP13_ASSAULT_STRONGHOLDS_PER_LAYER,
    },
  };
}

export async function getAssaultState(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13AssaultStateResponse> {
  await ensureAssaultRuntimeSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction((tx) =>
    buildAssaultStateTx(tx, ctx, catalog, playerId, now),
  );
}

export async function battleAssault(
  ctx: AppContext,
  playerId: string,
  body: Wp13AssaultBattleRequest,
): Promise<Wp13AssaultBattleResponse> {
  await ensureAssaultRuntimeSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  const dateKey = utcDay(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const levelRows = rowsOf(catalog, 'assault_stronghold_levels');
    const rateRows = rowsOf(catalog, 'assault_stronghold_monster_rates');
    if (body.requestId) {
      const priorRows = await dbQuery(
        tx,
        'SELECT * FROM p9_wp13_assault_battles WHERE player_id = ? AND request_id = ?',
        [playerId, body.requestId],
      );
      const prior = priorRows[0];
      if (prior) {
        const level = Math.max(1, Math.floor(num(prior, 'level', 1)));
        const seed = Math.max(0, Math.floor(num(prior, 'seed')));
        const levelRow = levelRows.find((item) => Math.floor(num(item, 'idlevel')) === level);
        const boss = boolValue(prior.boss);
        const monsterType = assaultMonsterTypeForBattle(
          level,
          Math.max(0, Math.floor(num(levelRow, 'boss_chance', 30))),
          seed,
          rateRows,
        );
        const replay = await findWp13ReplayByStageId(
          tx,
          playerId,
          `wp13_assault:${str(prior, 'id')}`,
        );
        const state = await buildAssaultStateTx(tx, ctx, catalog, playerId, now);
        const playerState = await settle(repos, ctx.tables, playerId, now);
        return {
          battleId: str(prior, 'id'),
          level,
          boss,
          won: replay
            ? replay.report.summary.winnerSide === 'PLAYER'
            : Math.max(0, Math.floor(num(prior, 'score_gained'))) > 0,
          monsterType,
          seed,
          scoreGained: Math.max(0, Math.floor(num(prior, 'score_gained'))),
          doubled: boolValue(prior.doubled),
          unlockedLevel: state.profile.maxLevel,
          cleared: state.levels[state.profile.maxLevel - 1]?.cleared ?? false,
          rewards: parseRewards(prior.rewards_json),
          playerState,
          state,
          ...(replay ? { battleReport: replay.report, replayId: replay.id } : {}),
        };
      }
    }
    const { row, runtime, deadHeroIds } = await loadAssaultContext(
      tx,
      ctx,
      playerId,
      seasonKey,
      now,
    );
    const maxLevel = Math.max(1, Math.floor(num(row, 'max_level', 1)));
    if (body.level > maxLevel) {
      throw appError('PREREQUISITE_NOT_MET', '该要塞层数尚未解锁', {
        level: body.level,
        maxLevel,
      });
    }
    const battlesToday = Math.max(0, Math.floor(num(row, 'battles_today')));
    if (battlesToday >= WP13_ASSAULT_DAILY_BATTLES) {
      throw appError('CONFLICT', `今日要塞战斗已达 ${WP13_ASSAULT_DAILY_BATTLES} 次上限`);
    }
    const levelRow = levelRows.find((item) => Math.floor(num(item, 'idlevel')) === body.level);
    const staminaCost = assaultStaminaCost(body.level, levelRows);
    const stamina = Math.max(0, Math.floor(num(row, 'stamina')));
    if (stamina < staminaCost) {
      throw appError('STAMINA_INSUFFICIENT', '要塞体力不足', {
        required: staminaCost,
        available: stamina,
      });
    }
    const seed = ctx.nextSeed() >>> 0;
    const monsterType = assaultMonsterTypeForBattle(
      body.level,
      Math.max(0, Math.floor(num(levelRow, 'boss_chance', 30))),
      seed,
      rateRows,
    );
    const boss = monsterType === 5;
    const battleCost = assaultBattleCost(body.level, boss, levelRows);
    const heroRows = await repos.heroes.listByPlayer(playerId);
    const ownedById = new Map(heroRows.map((hero) => [hero.id, hero]));
    const deadSet = new Set(deadHeroIds);
    const storedFormation = await repos.formations.findByPlayerId(playerId);
    const storedSlots = storedFormation
      ? [
          storedFormation.slot0 ? { slot: 0, heroId: storedFormation.slot0 } : null,
          storedFormation.slot1 ? { slot: 1, heroId: storedFormation.slot1 } : null,
          storedFormation.slot2 ? { slot: 2, heroId: storedFormation.slot2 } : null,
          storedFormation.slot3 ? { slot: 3, heroId: storedFormation.slot3 } : null,
          storedFormation.slot4 ? { slot: 4, heroId: storedFormation.slot4 } : null,
          storedFormation.slot5 ? { slot: 5, heroId: storedFormation.slot5 } : null,
          storedFormation.slot6 ? { slot: 6, heroId: storedFormation.slot6 } : null,
          storedFormation.slot7 ? { slot: 7, heroId: storedFormation.slot7 } : null,
        ].filter((entry): entry is { slot: number; heroId: string } => entry !== null)
      : [];
    const requestedFormation =
      body.formation ??
      storedSlots;
    if (requestedFormation.length === 0) {
      throw appError('FORMATION_INVALID', '请先选择要塞上阵武将');
    }
    if (requestedFormation.length > 8) {
      throw appError('FORMATION_INVALID', '要塞最多上阵 8 名武将');
    }
    const usedSlots = new Set<number>();
    const usedHeroes = new Set<string>();
    let formationCost = 0;
    for (const entry of requestedFormation) {
      if (
        !Number.isInteger(entry.slot) ||
        entry.slot < 0 ||
        entry.slot > 7 ||
        usedSlots.has(entry.slot) ||
        usedHeroes.has(entry.heroId) ||
        !ownedById.has(entry.heroId)
      ) {
        throw appError('FORMATION_INVALID', '要塞阵型包含无效槽位、重复或未拥有的武将');
      }
      if (deadSet.has(entry.heroId)) {
        throw appError('FORMATION_INVALID', '阵亡武将需先复活才能上阵');
      }
      usedSlots.add(entry.slot);
      usedHeroes.add(entry.heroId);
      const template = ctx.tables.heroesById.get(ownedById.get(entry.heroId)!.templateId);
      if (!template) throw appError('FORMATION_INVALID', '上阵武将配置不存在');
      formationCost += assaultHeroBattleCost(template.quality);
    }
    if (formationCost > battleCost) {
      throw appError(
        'FORMATION_INVALID',
        `上阵武将费用 ${formationCost} 超过本层上限 ${battleCost}`,
        { formationCost, battleCost },
      );
    }
    const formationSlots = requestedFormation;
    const formationValues = new Array<string | null>(8).fill(null);
    for (const entry of formationSlots) formationValues[entry.slot] = entry.heroId;
    const formationRow: PlayerFormationRow = {
      playerId,
      slot0: formationValues[0] ?? null,
      slot1: formationValues[1] ?? null,
      slot2: formationValues[2] ?? null,
      slot3: formationValues[3] ?? null,
      slot4: formationValues[4] ?? null,
      slot5: formationValues[5] ?? null,
      slot6: formationValues[6] ?? null,
      slot7: formationValues[7] ?? null,
      slot8: null,
      formationTemplateId: storedFormation?.formationTemplateId ?? '1',
      luoshuLevel: storedFormation?.luoshuLevel ?? 0,
      updatedAt: now,
    };
    const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
    const playerContext = await loadPlayerBattleContext(
      repos,
      ctx.tables,
      playerId,
      techSpirit,
      { formationRowOverride: formationRow },
    );
    const wave = assaultMonsterWave(monsterType, rowsOf(catalog, 'assault_stronghold_monsters'));
    const enemyLevel =
      Math.max(1, player.level) + Math.max(1, body.level - 1) + (boss ? 5 : 0);
    const star = Math.max(
      1,
      Math.min(5, 1 + Math.floor((body.level - 1) / 3) + (boss ? 1 : 0)),
    );
    const count = boss
      ? Math.max(2, Math.min(5, 2 + Math.ceil(body.level / 2)))
      : Math.max(2, Math.min(5, wave + 1));
    const enemyUnits = buildWp13GuardUnits(ctx.tables, {
      prefix: `wp13_assault_${seasonKey}_${body.level}_${monsterType}`,
      level: enemyLevel,
      star,
      count,
      rotation: seed + body.level,
    });
    const battleReport = simulateBattle({
      mode: 'PVE',
      seed,
      units: [
        ...playerContext.units.map((unit) => ({ ...unit, side: 'PLAYER' as const })),
        ...enemyUnits,
      ],
      ...(playerContext.spiritBeast
        ? { spiritBeasts: { PLAYER: playerContext.spiritBeast } }
        : {}),
    });
    const won = battleReport.summary.winnerSide === 'PLAYER';
    const doubled = Math.max(0, Math.floor(num(row, 'double_remaining'))) > 0;
    const baseScore = assaultMonsterScore(body.level, monsterType, rateRows);
    const scoreGained = won ? baseScore * wave * (doubled ? 2 : 1) : 0;
    const scoreBefore = Math.max(0, Math.floor(num(row, 'score')));
    const newScore = scoreBefore + scoreGained;
    let unlockedLevel = maxLevel;
    if (won) {
      while (
        unlockedLevel < WP13_ASSAULT_MAX_LEVEL &&
        newScore >= assaultScoreTarget(unlockedLevel)
      ) {
        unlockedLevel += 1;
      }
    }
    const mult = (boss ? 2 : 1) * (doubled ? 2 : 1);
    const battleRewards: Reward[] = won
      ? [
          { type: 'COPPER', amount: (250 * body.level + 150) * mult },
          { type: 'SPIRIT', amount: 3 * body.level * mult },
        ]
      : [];
    const applied = await applyRewards(repos, ctx.tables, playerId, battleRewards, now);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_assault_profiles
       SET max_level = ?, score = ?, stamina = ?, double_remaining = ?, battles_today = ?,
           last_reset_date = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [
        unlockedLevel,
        newScore,
        stamina - staminaCost,
        Math.max(0, Math.floor(num(row, 'double_remaining')) - (doubled ? 1 : 0)),
        battlesToday + 1,
        dateKey,
        now,
        playerId,
        seasonKey,
      ],
    );
    const battleId = randomUUID();
    const fallen = new Set(deadHeroIds);
    for (const unit of battleReport.finalUnits) {
      if (unit.side === 'PLAYER' && !unit.alive) fallen.add(unit.id);
    }
    const activeLayer = Math.max(1, Math.floor(num(runtime, 'layer', 1)));
    const previousStrongholds = Math.max(
      0,
      Math.min(
        WP13_ASSAULT_STRONGHOLDS_PER_LAYER,
        Math.floor(num(runtime, 'strongholds_cleared')),
      ),
    );
    const strongholdsCleared =
      won && body.level === activeLayer
        ? Math.min(WP13_ASSAULT_STRONGHOLDS_PER_LAYER, previousStrongholds + 1)
        : previousStrongholds;
    await dbQuery(
      tx,
      `UPDATE p9_wp13_assault_runtime
       SET strongholds_cleared = ?, dead_heroes_json = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [strongholdsCleared, JSON.stringify([...fallen]), now, playerId, seasonKey],
    );
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_assault_battles
        (id, player_id, season_key, level, boss, seed, score_gained, doubled, rewards_json, request_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        battleId,
        playerId,
        seasonKey,
        body.level,
        boolParam(ctx, boss),
        seed,
        scoreGained,
        boolParam(ctx, doubled),
        jsonRewards(applied),
        body.requestId ?? null,
        now,
      ],
    );
    const replayId = await saveWp13Replay(repos, {
      playerId,
      opponentId: `wp13_assault_${body.level}_${monsterType}`,
      mode: 'PVE',
      stageId: `wp13_assault:${battleId}`,
      seed,
      won,
      report: battleReport,
      rewards: applied,
      now,
    });
    await recordQuestEvent(repos, ctx.tables, playerId, { conditionType: 61, now });
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const state = await buildAssaultStateTx(tx, ctx, catalog, playerId, now);
    return {
      battleId,
      level: body.level,
      boss,
      won,
      monsterType,
      seed,
      scoreGained,
      doubled,
      unlockedLevel,
      cleared: state.levels[body.level - 1]?.cleared ?? false,
      rewards: applied,
      playerState,
      state,
      battleReport,
      replayId,
    };
  });
}

async function assaultPurchaseDone(
  tx: DbExecutor,
  playerId: string,
  claimKey: string,
): Promise<unknown | null> {
  const rows = await dbQuery(
    tx,
    `SELECT rewards_json FROM p9_wp13_claim_ledger
     WHERE player_id = ? AND claim_type = 'assault_purchase' AND claim_key = ? LIMIT 1`,
    [playerId, claimKey],
  );
  if (rows.length === 0) return null;
  try {
    return JSON.parse(str(rows[0], 'rewards_json', 'null')) as unknown;
  } catch {
    return null;
  }
}

async function markAssaultPurchase(
  tx: DbExecutor,
  playerId: string,
  claimKey: string,
  now: number,
  detail: unknown = [],
): Promise<void> {
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_claim_ledger (player_id, claim_type, claim_key, rewards_json, created_at)
     VALUES (?, 'assault_purchase', ?, ?, ?)
     ON CONFLICT (player_id, claim_type, claim_key) DO NOTHING`,
    [playerId, claimKey, JSON.stringify(detail), now],
  );
}

export async function buyAssaultStamina(
  ctx: AppContext,
  playerId: string,
  body: Wp13AssaultPurchaseRequest = {},
): Promise<Wp13AssaultBuyStaminaResponse> {
  await ensureAssaultRuntimeSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const claimKey = `stamina:${body.requestId ?? randomUUID()}`;
    const prior = body.requestId ? await assaultPurchaseDone(tx, playerId, claimKey) : null;
    if (prior !== null) {
      const added = Number(
        (prior as { staminaAdded?: unknown }).staminaAdded ?? WP13_ASSAULT_STAMINA_PACK,
      );
      return {
        staminaAdded: Number.isFinite(added) ? added : WP13_ASSAULT_STAMINA_PACK,
        goldCost: WP13_ASSAULT_STAMINA_GOLD_COST,
        playerState: await settle(repos, ctx.tables, playerId, now),
        state: await buildAssaultStateTx(tx, ctx, catalog, playerId, now),
      };
    }
    const { row } = await loadAssaultContext(tx, ctx, playerId, seasonKey, now);
    const currentStamina = Math.max(0, Math.floor(num(row, 'stamina')));
    if (currentStamina >= WP13_ASSAULT_STAMINA_MAX) {
      throw appError('CONFLICT', `要塞体力已达上限 ${WP13_ASSAULT_STAMINA_MAX}`);
    }
    const goldCost = WP13_ASSAULT_STAMINA_GOLD_COST;
    await chargeRewards(repos, playerId, [{ type: 'GOLD', amount: goldCost }], now, {
      productKind: 'assault_stamina',
      productRefId: 'assault-stamina',
      idempotencyKey: `assault-stamina:${playerId}:${body.requestId ?? randomUUID()}`,
    });
    const nextStamina = Math.min(
      WP13_ASSAULT_STAMINA_MAX,
      currentStamina + WP13_ASSAULT_STAMINA_PACK,
    );
    await dbQuery(
      tx,
      `UPDATE p9_wp13_assault_profiles SET stamina = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [nextStamina, now, playerId, seasonKey],
    );
    await markAssaultPurchase(tx, playerId, claimKey, now, {
      staminaAdded: nextStamina - currentStamina,
    });
    const playerState = await settle(repos, ctx.tables, playerId, now);
    return {
      staminaAdded: nextStamina - currentStamina,
      goldCost,
      playerState,
      state: await buildAssaultStateTx(tx, ctx, catalog, playerId, now),
    };
  });
}

export async function buyAssaultDouble(
  ctx: AppContext,
  playerId: string,
  body: Wp13AssaultPurchaseRequest = {},
): Promise<Wp13AssaultBuyDoubleResponse> {
  await ensureAssaultRuntimeSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const claimKey = `double:${body.requestId ?? randomUUID()}`;
    const prior = body.requestId ? await assaultPurchaseDone(tx, playerId, claimKey) : null;
    if (prior !== null) {
      const currentState = await buildAssaultStateTx(tx, ctx, catalog, playerId, now);
      const remaining = Number(
        (prior as { doubleRemaining?: unknown }).doubleRemaining ??
          currentState.profile.doubleRemaining,
      );
      return {
        doubleRemaining: Number.isFinite(remaining)
          ? remaining
          : currentState.profile.doubleRemaining,
        goldCost: WP13_ASSAULT_DOUBLE_GOLD_COST,
        playerState: await settle(repos, ctx.tables, playerId, now),
        state: currentState,
      };
    }
    const { row } = await loadAssaultContext(tx, ctx, playerId, seasonKey, now);
    const current = Math.max(0, Math.floor(num(row, 'double_remaining')));
    if (current >= 3) throw appError('CONFLICT', '双倍次数已达上限 3 次');
    const goldCost = WP13_ASSAULT_DOUBLE_GOLD_COST;
    await chargeRewards(repos, playerId, [{ type: 'GOLD', amount: goldCost }], now, {
      productKind: 'assault_double',
      productRefId: 'assault-double',
      idempotencyKey: `assault-double:${playerId}:${body.requestId ?? randomUUID()}`,
    });
    await dbQuery(
      tx,
      `UPDATE p9_wp13_assault_profiles SET double_remaining = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [current + 1, now, playerId, seasonKey],
    );
    await markAssaultPurchase(tx, playerId, claimKey, now, {
      doubleRemaining: current + 1,
    });
    const playerState = await settle(repos, ctx.tables, playerId, now);
    return {
      doubleRemaining: current + 1,
      goldCost,
      playerState,
      state: await buildAssaultStateTx(tx, ctx, catalog, playerId, now),
    };
  });
}

export async function reviveAssaultHero(
  ctx: AppContext,
  playerId: string,
  body: Wp13AssaultReviveRequest,
): Promise<Wp13AssaultReviveResponse> {
  await ensureAssaultRuntimeSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const claimKey = `revive:${body.heroId}:${body.requestId ?? randomUUID()}`;
    const prior = body.requestId ? await assaultPurchaseDone(tx, playerId, claimKey) : null;
    if (prior !== null) {
      return {
        heroId: body.heroId,
        goldCost: WP13_ASSAULT_REVIVE_GOLD_COST,
        playerState: await settle(repos, ctx.tables, playerId, now),
        state: await buildAssaultStateTx(tx, ctx, catalog, playerId, now),
      };
    }
    const { deadHeroIds } = await loadAssaultContext(tx, ctx, playerId, seasonKey, now);
    if (!deadHeroIds.includes(body.heroId)) {
      throw appError('PREREQUISITE_NOT_MET', '该武将当前未阵亡，无需复活');
    }
    const heroes = await repos.heroes.listByPlayer(playerId);
    if (!heroes.some((hero) => hero.id === body.heroId)) {
      throw appError('NOT_FOUND', '武将不存在');
    }
    const goldCost = WP13_ASSAULT_REVIVE_GOLD_COST;
    await chargeRewards(repos, playerId, [{ type: 'GOLD', amount: goldCost }], now, {
      productKind: 'assault_revive',
      productRefId: body.heroId,
      idempotencyKey: `assault-revive:${playerId}:${body.requestId ?? randomUUID()}`,
    });
    const nextDead = deadHeroIds.filter((heroId) => heroId !== body.heroId);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_assault_runtime SET dead_heroes_json = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [JSON.stringify(nextDead), now, playerId, seasonKey],
    );
    await markAssaultPurchase(tx, playerId, claimKey, now, { heroId: body.heroId });
    return {
      heroId: body.heroId,
      goldCost,
      playerState: await settle(repos, ctx.tables, playerId, now),
      state: await buildAssaultStateTx(tx, ctx, catalog, playerId, now),
    };
  });
}

export async function refreshAssault(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13AssaultRefreshResponse> {
  await ensureAssaultRuntimeSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const { runtime } = await loadAssaultContext(tx, ctx, playerId, seasonKey, now);
    const refreshAt = Math.max(now, Math.floor(num(runtime, 'refresh_at', now)));
    if (now < refreshAt) {
      throw appError('CONFLICT', '要塞据点尚未到刷新时间', {
        refreshAt,
        remainingMs: refreshAt - now,
      });
    }
    await dbQuery(
      tx,
      `UPDATE p9_wp13_assault_runtime
       SET strongholds_cleared = 0, refresh_at = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [now + WP13_ASSAULT_REFRESH_INTERVAL_MS, now, playerId, seasonKey],
    );
    return {
      refreshed: true,
      state: await buildAssaultStateTx(tx, ctx, catalog, playerId, now),
    };
  });
}

export async function finishAssault(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13AssaultFinishResponse> {
  await ensureAssaultRuntimeSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const { row, runtime } = await loadAssaultContext(tx, ctx, playerId, seasonKey, now);
    const layer = Math.max(1, Math.floor(num(runtime, 'layer', 1)));
    const strongholdsCleared = Math.max(
      0,
      Math.floor(num(runtime, 'strongholds_cleared')),
    );
    if (strongholdsCleared < WP13_ASSAULT_STRONGHOLDS_PER_LAYER) {
      throw appError('PREREQUISITE_NOT_MET', '本层据点尚未全部清除', {
        strongholdsCleared,
        strongholdTotal: WP13_ASSAULT_STRONGHOLDS_PER_LAYER,
      });
    }
    const nextLayer = layer < WP13_ASSAULT_MAX_LEVEL ? layer + 1 : layer;
    const maxLevel = Math.max(Math.floor(num(row, 'max_level', 1)), nextLayer);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_assault_profiles SET max_level = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [maxLevel, now, playerId, seasonKey],
    );
    await dbQuery(
      tx,
      `UPDATE p9_wp13_assault_runtime
       SET layer = ?, strongholds_cleared = 0, refresh_at = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [nextLayer, now + WP13_ASSAULT_REFRESH_INTERVAL_MS, now, playerId, seasonKey],
    );
    return {
      finished: true,
      layer,
      nextLayer,
      playerState: await settle(repos, ctx.tables, playerId, now),
      state: await buildAssaultStateTx(tx, ctx, catalog, playerId, now),
    };
  });
}

export async function claimAssaultReward(
  ctx: AppContext,
  playerId: string,
  level: number | undefined,
): Promise<Wp13AssaultClaimResponse> {
  await ensureAssaultRuntimeSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  const dateKey = utcDay(now);
  return ctx.db.withTransaction(async (tx) => {
    const { row } = await loadAssaultContext(tx, ctx, playerId, seasonKey, now);
    const score = Math.max(0, Math.floor(num(row, 'score')));
    const maxLevel = Math.max(1, Math.floor(num(row, 'max_level', 1)));
    if (level !== undefined) {
      if (level > WP13_ASSAULT_MAX_LEVEL) throw appError('VALIDATION_ERROR', '要塞层数无效');
      const cleared = level < maxLevel || score >= assaultScoreTarget(level);
      if (!cleared) {
        throw appError('PREREQUISITE_NOT_MET', '该要塞层数尚未通关', {
          level,
          score,
          target: assaultScoreTarget(level),
        });
      }
      const claimKey = `level:${level}`;
      const granted = await grantClaim(
        tx,
        ctx,
        playerId,
        'assault_level',
        claimKey,
        assaultLevelRewards(level),
        now,
      );
      return {
        claimType: 'assault_level',
        claimKey,
        rewards: granted.rewards,
        playerState: granted.playerState,
        state: await buildAssaultStateTx(tx, ctx, catalog, playerId, now),
      };
    }
    if (Math.max(0, Math.floor(num(row, 'battles_today'))) <= 0) {
      throw appError('PREREQUISITE_NOT_MET', '今日尚未挑战要塞');
    }
    if (str(row, 'claimed_daily_date') === dateKey) {
      throw appError('CONFLICT', '今日要塞积分奖励已领取');
    }
    const claimKey = dateKey;
    const granted = await grantClaim(
      tx,
      ctx,
      playerId,
      'assault_daily',
      claimKey,
      assaultDailyRewards(score),
      now,
    );
    await dbQuery(
      tx,
      `UPDATE p9_wp13_assault_profiles SET claimed_daily_date = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [dateKey, now, playerId, seasonKey],
    );
    return {
      claimType: 'assault_daily',
      claimKey,
      rewards: granted.rewards,
      playerState: granted.playerState,
      state: await buildAssaultStateTx(tx, ctx, catalog, playerId, now),
    };
  });
}

/* ------------------------------ 积分赛 ----------------------------------- */

async function ensurePointRaceProfile(
  tx: DbExecutor,
  playerId: string,
  seasonKey: string,
  now: number,
): Promise<Row> {
  const dateKey = utcDay(now);
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_pointrace_profiles
      (player_id, season_key, points, wins, losses, fights_today, refresh_used,
       claimed_level, last_fight_date, updated_at)
     VALUES (?, ?, 0, 0, 0, 0, 0, 0, ?, ?)
     ON CONFLICT (player_id, season_key) DO NOTHING`,
    [playerId, seasonKey, dateKey, now],
  );
  await dbQuery(
    tx,
    `UPDATE p9_wp13_pointrace_profiles
     SET fights_today = 0, refresh_used = 0, last_fight_date = ?, updated_at = ?
     WHERE player_id = ? AND season_key = ? AND COALESCE(last_fight_date, '') <> ?`,
    [dateKey, now, playerId, seasonKey, dateKey],
  );
  const rows = await dbQuery(
    tx,
    'SELECT * FROM p9_wp13_pointrace_profiles WHERE player_id = ? AND season_key = ?',
    [playerId, seasonKey],
  );
  if (!rows[0]) throw appError('INTERNAL_ERROR', '积分赛档案初始化失败');
  return rows[0];
}

async function buildPointRaceOpponents(
  tx: DbExecutor,
  playerId: string,
  playerPower: number,
  playerLevel: number,
  offset: number,
): Promise<Wp13PointRaceStateResponse['opponents']> {
  const rows = await dbQuery(
    tx,
    `SELECT id, name, level, combat_power FROM players
     WHERE id <> ? ORDER BY updated_at DESC, id ASC LIMIT 3`,
    [playerId],
  );
  const opponents: Wp13PointRaceStateResponse['opponents'] = rows.map((row) => ({
    id: str(row, 'id'),
    name: str(row, 'name', '对手'),
    level: Math.max(1, Math.floor(num(row, 'level', 1))),
    power: Math.max(1, Math.floor(num(row, 'combat_power', 1))),
  }));
  let botIndex = 0;
  while (opponents.length < 3) {
    const ordinal = ((offset + botIndex) % 6) + 1;
    opponents.push({
      id: `p9_pointrace_bot_${ordinal}`,
      name: `积分守将·${ordinal}`,
      level: Math.max(1, playerLevel + (ordinal % 3) - 1),
      power: Math.max(100, Math.floor(playerPower * (0.82 + (ordinal % 5) * 0.09))),
    });
    botIndex += 1;
  }
  return opponents.slice(0, 3);
}

async function buildPointRaceStateTx(
  tx: DbExecutor,
  catalog: Wp13Catalog,
  playerId: string,
  now: number,
): Promise<Wp13PointRaceStateResponse> {
  const seasonKey = arenaSeasonKey(now);
  const row = await ensurePointRaceProfile(tx, playerId, seasonKey, now);
  const points = Math.max(0, Math.floor(num(row, 'points')));
  const level = pointRaceLevelForPoints(points);
  const rankRows = await dbQuery(
    tx,
    `SELECT COUNT(*) AS c FROM p9_wp13_pointrace_profiles
     WHERE season_key = ? AND (points > ? OR (points = ? AND player_id < ?))`,
    [seasonKey, points, points, playerId],
  );
  const playerRows = await dbQuery(
    tx,
    'SELECT combat_power, level FROM players WHERE id = ?',
    [playerId],
  );
  const player = playerRows[0] ?? {};
  const opponents = await buildPointRaceOpponents(
    tx,
    playerId,
    Math.max(1, Math.floor(num(player, 'combat_power', 100))),
    Math.max(1, Math.floor(num(player, 'level', 1))),
    Math.max(0, Math.floor(num(row, 'refresh_used'))),
  );
  return {
    seasonKey,
    profile: {
      points,
      wins: Math.max(0, Math.floor(num(row, 'wins'))),
      losses: Math.max(0, Math.floor(num(row, 'losses'))),
      fightsToday: Math.max(0, Math.floor(num(row, 'fights_today'))),
      refreshUsed: Math.max(0, Math.floor(num(row, 'refresh_used'))),
      level,
      rank: Math.max(1, Math.floor(num(rankRows[0], 'c')) + 1),
      tierReward: pointRaceRewardsForLevel(level, rowsOf(catalog, 'pointrace_bonuss')),
      claimableLevel: level,
      claimedLevel: Math.max(0, Math.floor(num(row, 'claimed_level'))),
    },
    opponents,
  };
}

export async function getPointRaceState(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13PointRaceStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction((tx) => buildPointRaceStateTx(tx, catalog, playerId, now));
}

export async function challengePointRace(
  ctx: AppContext,
  playerId: string,
  opponentId: string | null | undefined,
  requestId: string | undefined,
): Promise<Wp13PointRaceChallengeResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  const dateKey = utcDay(now);
  await ensureWave7CooldownSchema(ctx.db);
  const cdCfg = await loadWave7CooldownConfig(ctx.tables.dir);
  return ctx.db.withTransaction(async (tx) => {
    if (requestId) {
      const priorRows = await dbQuery(
        tx,
        'SELECT * FROM p9_wp13_pointrace_matches WHERE player_id = ? AND request_id = ?',
        [playerId, requestId],
      );
      const prior = priorRows[0];
      if (prior) {
        const matchId = str(prior, 'id');
        const storedReplay = await findWp13ReplayByStageId(
          tx,
          playerId,
          `wp13_pointrace:${matchId}`,
        );
        if (!storedReplay) {
          throw appError('INTERNAL_ERROR', '积分赛历史战报缺少回放记录', { matchId });
        }
        const repos = createRepositories(tx);
        const playerState = await settle(repos, ctx.tables, playerId, now);
        return {
          matchId,
          won: boolValue(prior.won),
          seed: Math.max(0, Math.floor(num(prior, 'seed'))),
          opponentName: str(prior, 'opponent_name'),
          pointsDelta: Math.floor(num(prior, 'points_delta')),
          rewards: parseRewards(prior.rewards_json),
          playerState,
          state: await buildPointRaceStateTx(tx, catalog, playerId, now),
          battleReport: storedReplay.report,
          replayId: storedReplay.id,
        };
      }
    }
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    await assertWave7CooldownReady(tx, playerId, 6, cdCfg, now);
    const row = await ensurePointRaceProfile(tx, playerId, seasonKey, now);
    const fightsToday = Math.max(0, Math.floor(num(row, 'fights_today')));
    if (fightsToday >= WP13_POINTRACE_DAILY_FIGHTS) {
      throw appError('CONFLICT', `今日积分赛挑战已达 ${WP13_POINTRACE_DAILY_FIGHTS} 次上限`);
    }
    const opponents = await buildPointRaceOpponents(
      tx,
      playerId,
      Math.max(1, Math.floor(player.combatPower)),
      player.level,
      Math.max(0, Math.floor(num(row, 'refresh_used'))),
    );
    const opponent = opponentId
      ? opponents.find((item) => item.id === opponentId)
      : opponents[0];
    if (!opponent) throw appError('NOT_FOUND', '积分赛对手不存在或已刷新');
    const seed = ctx.nextSeed() >>> 0;
    const playerContext = await loadWp13PlayerContext(repos, ctx.tables, playerId);
    const isBot = opponent.id.startsWith('p9_pointrace_bot_');
    let opponentUnits: ReturnType<typeof buildConfiguredEnemyUnits>;
    let opponentSpiritBeast: Awaited<ReturnType<typeof loadOpponentUnits>>['spiritBeast'];
    let battleMode: 'PVE' | 'PVP' = 'PVE';
    if (isBot) {
      opponentUnits = buildWp13GuardUnits(ctx.tables, {
        prefix: `wp13_pointrace_${seed}_${opponent.id}`,
        level: opponent.level,
        star: 1 + Math.floor(player.level / 20),
        count: 2,
        rotation: seed,
      });
    } else {
      const loaded = await loadOpponentUnits(repos, ctx.tables, opponent.id);
      if (loaded.units.length === 0) {
        throw appError('PREREQUISITE_NOT_MET', '积分赛对手尚未布置阵容');
      }
      opponentUnits = loaded.units;
      opponentSpiritBeast = loaded.spiritBeast;
      battleMode = 'PVP';
    }
    const battleReport = simulateBattle({
      mode: battleMode,
      seed,
      units: [...playerContext.units, ...opponentUnits],
      ...(playerContext.spiritBeast || opponentSpiritBeast
        ? {
            spiritBeasts: {
              ...(playerContext.spiritBeast ? { PLAYER: playerContext.spiritBeast } : {}),
              ...(opponentSpiritBeast ? { ENEMY: opponentSpiritBeast } : {}),
            },
          }
        : {}),
    });
    const won = battleReport.summary.winnerSide === 'PLAYER';
    await recordWave7CooldownOutcome(tx, playerId, 6, { kind: won ? 'WIN' : 'FAIL' }, cdCfg, now);
    const pointsDelta = pointRacePointsDelta({
      won,
      playerLevel: player.level,
      opponentLevel: opponent.level,
      seed,
    });
    const pointsBefore = Math.max(0, Math.floor(num(row, 'points')));
    const pointsAfter = Math.max(0, pointsBefore + pointsDelta);
    const level = pointRaceLevelForPoints(pointsAfter);
    const rewards: Reward[] = won
      ? [
          { type: 'COPPER', amount: 400 + level * 80 },
          { type: 'SPIRIT', amount: 4 + Math.floor(level / 3) },
        ]
      : [{ type: 'COPPER', amount: 80 }];
    const applied = await applyRewards(repos, ctx.tables, playerId, rewards, now);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_pointrace_profiles
       SET points = ?, wins = ?, losses = ?, fights_today = ?, last_fight_date = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [
        pointsAfter,
        Math.max(0, Math.floor(num(row, 'wins'))) + (won ? 1 : 0),
        Math.max(0, Math.floor(num(row, 'losses'))) + (won ? 0 : 1),
        fightsToday + 1,
        dateKey,
        now,
        playerId,
        seasonKey,
      ],
    );
    const matchId = randomUUID();
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_pointrace_matches
        (id, player_id, season_key, opponent_id, opponent_name, seed, won, points_delta,
         rewards_json, request_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        matchId,
        playerId,
        seasonKey,
        opponent.id,
        opponent.name,
        seed,
        boolParam(ctx, won),
        pointsDelta,
        jsonRewards(applied),
        requestId ?? null,
        now,
      ],
    );
    const replayId = await saveWp13Replay(repos, {
      playerId,
      opponentId: opponent.id,
      mode: battleMode,
      stageId: `wp13_pointrace:${matchId}`,
      seed,
      won,
      report: battleReport,
      rewards: applied,
      now,
    });
    await recordQuestEvent(repos, ctx.tables, playerId, { conditionType: 38, now });
    const playerState = await settle(repos, ctx.tables, playerId, now);
    return {
      matchId,
      won,
      seed,
      opponentName: opponent.name,
      pointsDelta,
      rewards: applied,
      playerState,
      state: await buildPointRaceStateTx(tx, catalog, playerId, now),
      battleReport,
      replayId,
    };
  });
}

export async function refreshPointRace(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13PointRaceRefreshResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const row = await ensurePointRaceProfile(tx, playerId, seasonKey, now);
    const refreshUsed = Math.max(0, Math.floor(num(row, 'refresh_used')));
    if (refreshUsed >= 3) throw appError('CONFLICT', '今日积分赛刷新已达 3 次上限');
    const copperCost = 200;
    await debit(tx, playerId, [{ type: 'COPPER', amount: copperCost }], now);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_pointrace_profiles SET refresh_used = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [refreshUsed + 1, now, playerId, seasonKey],
    );
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const state = await buildPointRaceStateTx(tx, catalog, playerId, now);
    return {
      refreshUsed: refreshUsed + 1,
      copperCost,
      opponents: state.opponents,
      playerState,
      state,
    };
  });
}

export async function claimPointRace(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13PointRaceClaimResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const row = await ensurePointRaceProfile(tx, playerId, seasonKey, now);
    const points = Math.max(0, Math.floor(num(row, 'points')));
    const level = pointRaceLevelForPoints(points);
    const claimedLevel = Math.max(0, Math.floor(num(row, 'claimed_level')));
    if (claimedLevel >= level) {
      throw appError('CONFLICT', '当前积分赛段位奖励已领取', { level, claimedLevel });
    }
    const claimKey = `${seasonKey}:level:${level}`;
    const granted = await grantClaim(
      tx,
      ctx,
      playerId,
      'pointrace_claim',
      claimKey,
      pointRaceRewardsForLevel(level, rowsOf(catalog, 'pointrace_bonuss')),
      now,
    );
    await dbQuery(
      tx,
      `UPDATE p9_wp13_pointrace_profiles SET claimed_level = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [level, now, playerId, seasonKey],
    );
    return {
      claimType: 'pointrace_claim',
      claimKey,
      level,
      rewards: granted.rewards,
      playerState: granted.playerState,
      state: await buildPointRaceStateTx(tx, catalog, playerId, now),
    };
  });
}

/* ------------------------------ 驰援 ------------------------------------- */

interface RescueTokens {
  green: number;
  blue: number;
  purple: number;
  orange: number;
}

function parseRescueTokens(raw: string): RescueTokens {
  try {
    const parsed = JSON.parse(raw) as Partial<RescueTokens>;
    return {
      green: Math.max(0, Math.floor(Number(parsed.green ?? 0))),
      blue: Math.max(0, Math.floor(Number(parsed.blue ?? 0))),
      purple: Math.max(0, Math.floor(Number(parsed.purple ?? 0))),
      orange: Math.max(0, Math.floor(Number(parsed.orange ?? 0))),
    };
  } catch {
    return { green: 0, blue: 0, purple: 0, orange: 0 };
  }
}

function parseClearedQuestIds(raw: unknown): number[] {
  try {
    const parsed = JSON.parse(typeof raw === 'string' ? raw : '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map((item) => Math.floor(Number(item))).filter((id) => id > 0))];
  } catch {
    return [];
  }
}

function parseRescueNumberMap(raw: unknown): Record<string, number> {
  try {
    const parsed = JSON.parse(typeof raw === 'string' ? raw : '{}') as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const level = Math.floor(Number(value));
      if (Number.isFinite(level) && level >= 0) out[key] = level;
    }
    return out;
  } catch {
    return {};
  }
}

function parseRescueBonusLevels(raw: string): Record<string, number> {
  const parsed = parseRescueNumberMap(raw);
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (value >= 1) out[key] = Math.min(RESCUE_MAX_BONUS_LEVEL, value);
  }
  return out;
}

/** 原版 RescueRuleError.code 映射到统一 API 错误码（NOT_FOUND/VALIDATION_ERROR/CONFLICT/INSUFFICIENT_RESOURCES/SHOP_LIMIT_REACHED/PREREQUISITE_NOT_MET/INTERNAL_ERROR）。 */
function rescueError(error: unknown): never {
  if (error instanceof RescueRuleError) {
    throw appError(error.code as Parameters<typeof appError>[0], error.message);
  }
  throw error;
}

/** 确定性 PRNG（mulberry32），种子来自 ctx.nextSeed()，用于升星增量与奖励数量抽取。 */
function createRescueRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function ensureRescueProfile(
  tx: DbExecutor,
  ctx: AppContext,
  playerId: string,
  dateKey: string,
  now: number,
): Promise<Row> {
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_rescue_profiles
      (player_id, date_key, tokens_json, cleared_json, claimed_daily, updated_at)
     VALUES (?, ?, '{"green":0,"blue":0,"purple":0,"orange":0}', '[]', ?, ?)
     ON CONFLICT (player_id, date_key) DO NOTHING`,
    [playerId, dateKey, boolParam(ctx, false), now],
  );
  const rows = await dbQuery(
    tx,
    'SELECT * FROM p9_wp13_rescue_profiles WHERE player_id = ? AND date_key = ?',
    [playerId, dateKey],
  );
  if (!rows[0]) throw appError('INTERNAL_ERROR', '驰援档案初始化失败');
  return rows[0];
}

/** 活动天数推进（原版服务端不可见，inferred：按日推进并钳制在 1..9，驱动 rescue_daily_bonuss 档位）。 */
async function ensureRescueProgress(
  tx: DbExecutor,
  playerId: string,
  dateKey: string,
  now: number,
): Promise<number> {
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_rescue_progress (player_id, event_day, last_date_key, updated_at)
     VALUES (?, 1, ?, ?)
     ON CONFLICT (player_id) DO NOTHING`,
    [playerId, dateKey, now],
  );
  const rows = await dbQuery(
    tx,
    'SELECT * FROM p9_wp13_rescue_progress WHERE player_id = ?',
    [playerId],
  );
  const row = rows[0];
  if (!row) throw appError('INTERNAL_ERROR', '驰援进度初始化失败');
  const lastDateKey = str(row, 'last_date_key');
  const currentDay = Math.max(1, Math.floor(num(row, 'event_day', 1)));
  if (lastDateKey === dateKey) return currentDay;
  const nextDay = lastDateKey === '' ? 1 : Math.min(9, currentDay + 1);
  await dbQuery(
    tx,
    'UPDATE p9_wp13_rescue_progress SET event_day = ?, last_date_key = ?, updated_at = ? WHERE player_id = ?',
    [nextDay, dateKey, now, playerId],
  );
  return nextDay;
}

async function loadRescuePurchases(
  tx: DbExecutor,
  playerId: string,
  periodKey: string,
): Promise<Map<number, number>> {
  const rows = await dbQuery(
    tx,
    'SELECT item_id, count FROM p9_wp13_rescue_purchases WHERE player_id = ? AND period_key = ?',
    [playerId, periodKey],
  );
  const map = new Map<number, number>();
  for (const row of rows) {
    map.set(Math.floor(num(row, 'item_id')), Math.max(0, Math.floor(num(row, 'count'))));
  }
  return map;
}

function resolveRescueShopBuyOrThrow(
  rows: readonly Row[],
  itemId: number,
  input: { shopId: number; tokens: RescueTokens; bought: number },
): ReturnType<typeof resolveRescueShopBuy> {
  try {
    return resolveRescueShopBuy(rows, itemId, input);
  } catch (error) {
    return rescueError(error);
  }
}

function resolveRescueExchangeOrThrow(
  rows: readonly Row[],
  qualityId: number,
  times: number,
): ReturnType<typeof resolveRescueResourceExchange> {
  try {
    return resolveRescueResourceExchange(rows, qualityId, times);
  } catch (error) {
    return rescueError(error);
  }
}

function rescueTokenKeyOrThrow(treasureType: number): RescueTokenKey {
  const key = rescueTokenKeyForTreasureType(treasureType);
  if (!key) throw appError('INTERNAL_ERROR', `驰援信物映射缺失：treasure_type=${treasureType}`);
  return key;
}

async function buildRescueStateTx(
  tx: DbExecutor,
  ctx: AppContext,
  catalog: Wp13Catalog,
  playerId: string,
  now: number,
): Promise<Wp13RescueStateResponse> {
  const repos = createRepositories(tx);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const dateKey = utcDay(now);
  const row = await ensureRescueProfile(tx, ctx, playerId, dateKey, now);
  const dailyDay = await ensureRescueProgress(tx, playerId, dateKey, now);
  const clearedList = parseClearedQuestIds(row.cleared_json);
  const cleared = new Set(clearedList);
  const tokens = parseRescueTokens(str(row, 'tokens_json', '{}'));
  const settings = parseRescueSettings(rowsOf(catalog, 'rescue_settingss'));
  const resourceRows = rowsOf(catalog, 'rescue_resource_templates');
  const bonusTemplateRows = rowsOf(catalog, 'rescue_bonus_templates');
  const bonusLevels = parseRescueBonusLevels(str(row, 'bonus_json', '{}'));
  const periodKey = String(RESCUE_DEFAULT_SHOP_ID);
  const purchased = await loadRescuePurchases(tx, playerId, periodKey);
  const npcRows = rowsOf(catalog, 'rescue_quest_npcs');
  const quests = rowsOf(catalog, 'rescue_quest_templates')
    .filter((item) => num(item, 'id') > 0)
    .sort((a, b) => num(a, 'id') - num(b, 'id'))
    .map((quest) => {
      const id = Math.floor(num(quest, 'id'));
      const npc = npcRows.find((item) => Math.floor(num(item, 'questid')) === id);
      const npcId = Math.floor(num(npc, 'genrealid'));
      const bonusLevel = Math.max(
        1,
        Math.min(RESCUE_MAX_BONUS_LEVEL, bonusLevels[String(id)] ?? 1),
      );
      const tier = rescueBonusTierForLevel(bonusLevel);
      const tokenKey = rescueTokenKeyForBonusLevel(bonusLevel, resourceRows);
      const range = rescueBonusRange(bonusTemplateRows, bonusLevel);
      return {
        id,
        name: `营救第 ${id} 关${npcId > 0 ? ` · 武将${npcId}` : ''}`,
        troopId: Math.max(0, Math.floor(num(quest, 'troopid'))),
        battleField: Math.max(1, Math.floor(num(quest, 'battle_field', 1))),
        cleared: cleared.has(id),
        bonusLevel,
        stars: rescueStarsForBonusLevel(bonusLevel),
        tier,
        bonusMin: range.min,
        bonusMax: range.max,
        rewardPreview: [rescueTokenReward(tokenKey, Math.max(1, range.max))],
      };
    });
  const shop = resolveRescueShopItems(rowsOf(catalog, 'rescue_shop_items'), RESCUE_DEFAULT_SHOP_ID).map(
    (item) => {
      const bought = purchased.get(item.id) ?? 0;
      return {
        id: item.id,
        shopid: item.shopid,
        quality: item.quality,
        cost_treasure_type: item.costTreasureType,
        cost: item.cost,
        treasure_type: item.treasureType,
        param0: item.param0,
        param1: item.param1,
        purchase_limit: item.purchaseLimit,
        advertisement: item.advertisement,
        bought,
        soldOut: item.purchaseLimit > 0 && bought >= item.purchaseLimit,
      };
    },
  );
  const resourceExchange = parseRescueResourceRows(resourceRows).map((entry) => ({
    id_quality: entry.quality,
    treasure_type: entry.treasureType,
    vaule: entry.value,
    quest_cost: entry.questCost,
  }));
  const dailyBonusResolved = resolveRescueDailyBonus(
    rowsOf(catalog, 'rescue_daily_bonuss'),
    dailyDay,
  );
  const dailyBonus = dailyBonusResolved
    ? {
        day: dailyBonusResolved.day,
        treasure_type: dailyBonusResolved.treasureType,
        param1: dailyBonusResolved.amount,
      }
    : null;
  const refreshUsed = Math.max(0, Math.floor(num(row, 'refresh_free_used')));
  const refightUsed = Math.max(0, Math.floor(num(row, 'refight_free_used')));
  const oneClick = resolveRescueOneClick(settings, player.vipLevel);
  return {
    dateKey,
    shopId: RESCUE_DEFAULT_SHOP_ID,
    quests,
    tokens,
    dailyClaimable:
      rescueNormalClearedCount(clearedList) >= RESCUE_NORMAL_QUEST_COUNT &&
      !boolValue(row.claimed_daily),
    dailyClaimed: boolValue(row.claimed_daily),
    settings,
    shop,
    resourceExchange,
    dailyBonus,
    dailyDay,
    refreshFreeRemaining: Math.max(0, settings.refreshFreeTimes - refreshUsed),
    refightFreeRemaining: Math.max(0, settings.refightFreeTimes - refightUsed),
    oneClick: {
      vipRequired: settings.oneClickVipRequire,
      vipLevel: player.vipLevel,
      allowed: oneClick.allowed,
      // ref: rescue_settingss.gold_one_click=2000：状态始终展示配置价格，供前端提示所需金币
      goldCost: settings.goldOneClick,
    },
  };
}

async function simulateRescueBattle(
  ctx: AppContext,
  catalog: Wp13Catalog,
  repos: Repositories,
  playerId: string,
  playerLevel: number,
  questId: number,
  dateKey: string,
  seed: number,
): Promise<{ battleReport: BattleReport; won: boolean }> {
  const npcRows = rowsOf(catalog, 'rescue_quest_npcs').filter(
    (item) => Math.floor(num(item, 'questid')) === questId,
  );
  const playerContext = await loadWp13PlayerContext(repos, ctx.tables, playerId);
  const enemyUnits = buildWp13GuardUnits(ctx.tables, {
    prefix: `wp13_rescue_${dateKey}_${questId}`,
    level: playerLevel + Math.floor(questId / 3),
    star: 1 + Math.floor((questId - 1) / 4),
    count: Math.max(1, npcRows.length),
    rotation: Math.floor(num(npcRows[0], 'genrealid', questId)),
  });
  const battleReport = simulateBattle({
    mode: 'PVE',
    seed,
    units: [...playerContext.units, ...enemyUnits],
    ...(playerContext.spiritBeast
      ? { spiritBeasts: { PLAYER: playerContext.spiritBeast } }
      : {}),
  });
  return { battleReport, won: battleReport.summary.winnerSide === 'PLAYER' };
}

/** 抽取本次通关/再战获得的信物（rescue_bonus_templates：按 bonus_level 的 number×chance 权重）。 */
function rollRescueTokenGain(
  catalog: Wp13Catalog,
  bonusLevel: number,
  seed: number,
): { tokenKey: RescueTokenKey; amount: number } {
  const tokenKey = rescueTokenKeyForBonusLevel(
    bonusLevel,
    rowsOf(catalog, 'rescue_resource_templates'),
  );
  const amount = pickRescueBonus(
    rowsOf(catalog, 'rescue_bonus_templates'),
    bonusLevel,
    createRescueRng(seed),
  );
  return { tokenKey, amount };
}

export async function getRescueState(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13RescueStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction((tx) =>
    buildRescueStateTx(tx, ctx, catalog, playerId, now),
  );
}

export async function challengeRescueQuest(
  ctx: AppContext,
  playerId: string,
  questId: number,
  requestId?: string,
): Promise<Wp13RescueChallengeResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const dateKey = utcDay(now);
  await ensureWp13RequestSchema(ctx.db);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readWp13Request<Wp13RescueChallengeResponse>(
      tx,
      playerId,
      'rescue:challenge',
      requestId,
    );
    if (cached) return cached;
    const quest = rowsOf(catalog, 'rescue_quest_templates').find(
      (item) => Math.floor(num(item, 'id')) === questId,
    );
    if (!quest) throw appError('NOT_FOUND', '驰援关卡不存在');
    const row = await ensureRescueProfile(tx, ctx, playerId, dateKey, now);
    const cleared = parseClearedQuestIds(row.cleared_json);
    if (cleared.includes(questId)) {
      throw appError('CONFLICT', '该驰援关卡今日已通关');
    }
    const seed = ctx.nextSeed() >>> 0;
    const { battleReport, won } = await simulateRescueBattle(
      ctx,
      catalog,
      repos,
      playerId,
      player.level,
      questId,
      dateKey,
      seed,
    );
    const bonusLevels = parseRescueBonusLevels(str(row, 'bonus_json', '{}'));
    const bonusLevel = Math.max(
      1,
      Math.min(RESCUE_MAX_BONUS_LEVEL, bonusLevels[String(questId)] ?? 1),
    );
    let tokenKey: RescueTokenKey;
    let tokenGained = 0;
    if (won) {
      const rolled = rollRescueTokenGain(catalog, bonusLevel, ctx.nextSeed() >>> 0);
      tokenKey = rolled.tokenKey;
      tokenGained = rolled.amount;
    } else {
      tokenKey = rescueTokenKeyForBonusLevel(
        bonusLevel,
        rowsOf(catalog, 'rescue_resource_templates'),
      );
    }
    const tokens = parseRescueTokens(str(row, 'tokens_json', '{}'));
    if (tokenGained > 0) tokens[tokenKey] += tokenGained;
    const nextCleared = won ? [...cleared, questId] : cleared;
    const rewards: Reward[] = tokenGained > 0 ? [rescueTokenReward(tokenKey, tokenGained)] : [];
    await dbQuery(
      tx,
      `UPDATE p9_wp13_rescue_profiles
       SET tokens_json = ?, cleared_json = ?, updated_at = ?
       WHERE player_id = ? AND date_key = ?`,
      [JSON.stringify(tokens), JSON.stringify(nextCleared), now, playerId, dateKey],
    );
    const replayId = await saveWp13Replay(repos, {
      playerId,
      opponentId: `wp13_rescue_quest_${questId}`,
      mode: 'PVE',
      stageId: `wp13_rescue:${dateKey}:${questId}`,
      seed,
      won,
      report: battleReport,
      rewards,
      now,
    });
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const response: Wp13RescueChallengeResponse = {
      questId,
      won,
      seed,
      tokenType: tokenKey,
      tokenGained,
      rewards,
      playerState,
      state: await buildRescueStateTx(tx, ctx, catalog, playerId, now),
      battleReport,
      replayId,
    };
    await saveWp13Request(tx, playerId, 'rescue:challenge', requestId, response, now);
    return response;
  });
}

/** 再战：仅已通关关卡可再战；每日 2 次免费（refight_free_times），用完后每次扣 gold_refight=10 金币。 */
export async function refightRescueQuest(
  ctx: AppContext,
  playerId: string,
  questId: number,
  requestId?: string,
): Promise<Wp13RescueChallengeResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const dateKey = utcDay(now);
  await ensureWp13RequestSchema(ctx.db);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readWp13Request<Wp13RescueChallengeResponse>(
      tx,
      playerId,
      'rescue:refight',
      requestId,
    );
    if (cached) return cached;
    const quest = rowsOf(catalog, 'rescue_quest_templates').find(
      (item) => Math.floor(num(item, 'id')) === questId,
    );
    if (!quest) throw appError('NOT_FOUND', '驰援关卡不存在');
    const row = await ensureRescueProfile(tx, ctx, playerId, dateKey, now);
    const cleared = parseClearedQuestIds(row.cleared_json);
    if (!cleared.includes(questId)) {
      throw appError('PREREQUISITE_NOT_MET', '仅已通关的驰援关卡可再战');
    }
    const settings = parseRescueSettings(rowsOf(catalog, 'rescue_settingss'));
    const usedFree = Math.max(0, Math.floor(num(row, 'refight_free_used')));
    const quote = resolveRescueRefight(settings, usedFree);
    if (quote.free) {
      await dbQuery(
        tx,
        `UPDATE p9_wp13_rescue_profiles SET refight_free_used = ?, updated_at = ?
         WHERE player_id = ? AND date_key = ?`,
        [usedFree + 1, now, playerId, dateKey],
      );
    } else {
      await chargeRewards(repos, playerId, [{ type: 'GOLD', amount: quote.goldCost }], now, {
        productKind: 'wp13_rescue_refight',
        productRefId: `${dateKey}:${questId}`,
      });
    }
    const seed = ctx.nextSeed() >>> 0;
    const { battleReport, won } = await simulateRescueBattle(
      ctx,
      catalog,
      repos,
      playerId,
      player.level,
      questId,
      dateKey,
      seed,
    );
    const bonusLevels = parseRescueBonusLevels(str(row, 'bonus_json', '{}'));
    const bonusLevel = Math.max(
      1,
      Math.min(RESCUE_MAX_BONUS_LEVEL, bonusLevels[String(questId)] ?? 1),
    );
    let tokenKey: RescueTokenKey;
    let tokenGained = 0;
    if (won) {
      const rolled = rollRescueTokenGain(catalog, bonusLevel, ctx.nextSeed() >>> 0);
      tokenKey = rolled.tokenKey;
      tokenGained = rolled.amount;
    } else {
      tokenKey = rescueTokenKeyForBonusLevel(
        bonusLevel,
        rowsOf(catalog, 'rescue_resource_templates'),
      );
    }
    const tokens = parseRescueTokens(str(row, 'tokens_json', '{}'));
    if (tokenGained > 0) tokens[tokenKey] += tokenGained;
    const rewards: Reward[] = tokenGained > 0 ? [rescueTokenReward(tokenKey, tokenGained)] : [];
    await dbQuery(
      tx,
      `UPDATE p9_wp13_rescue_profiles SET tokens_json = ?, updated_at = ?
       WHERE player_id = ? AND date_key = ?`,
      [JSON.stringify(tokens), now, playerId, dateKey],
    );
    const replayId = await saveWp13Replay(repos, {
      playerId,
      opponentId: `wp13_rescue_quest_${questId}`,
      mode: 'PVE',
      stageId: `wp13_rescue_refight:${dateKey}:${questId}`,
      seed,
      won,
      report: battleReport,
      rewards,
      now,
    });
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const response: Wp13RescueChallengeResponse = {
      questId,
      won,
      seed,
      tokenType: tokenKey,
      tokenGained,
      rewards,
      playerState,
      state: await buildRescueStateTx(tx, ctx, catalog, playerId, now),
      battleReport,
      replayId,
    };
    await saveWp13Request(tx, playerId, 'rescue:refight', requestId, response, now);
    return response;
  });
}

/**
 * 升星刷新：每日 3 次免费（refresh_free_times），用完后每次扣 gold_refresh=60 金币。
 * 仅未通关关卡参与升星（RescueUI.cs:505-527 / 1266-1311）。
 */
export async function refreshRescueQuests(
  ctx: AppContext,
  playerId: string,
  body: Wp13RescueRefreshRequest,
): Promise<Wp13RescueRefreshResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const dateKey = utcDay(now);
  await ensureWp13RequestSchema(ctx.db);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readWp13Request<Wp13RescueRefreshResponse>(
      tx,
      playerId,
      'rescue:refresh',
      body.requestId,
    );
    if (cached) return cached;
    const row = await ensureRescueProfile(tx, ctx, playerId, dateKey, now);
    const settings = parseRescueSettings(rowsOf(catalog, 'rescue_settingss'));
    const cleared = new Set(parseClearedQuestIds(row.cleared_json));
    const bonusLevels = parseRescueBonusLevels(str(row, 'bonus_json', '{}'));
    const templates = rowsOf(catalog, 'rescue_quest_templates')
      .filter((item) => num(item, 'id') > 0)
      .sort((a, b) => num(a, 'id') - num(b, 'id'));
    const levelOf = (id: number): number =>
      Math.max(1, Math.min(RESCUE_MAX_BONUS_LEVEL, bonusLevels[String(id)] ?? 1));
    // ref: RescueUI.cs:516,1004-1017,1042-1056 IsFullStar() 时刷新按钮禁用：已通关或满星关卡不参与升星，
    // 无任何可升星关卡时禁止刷新，避免空扣免费次数或 60 金币。
    const upgradable = templates.filter((template) => {
      const id = Math.floor(num(template, 'id'));
      return !cleared.has(id) && levelOf(id) < RESCUE_MAX_BONUS_LEVEL;
    });
    if (upgradable.length === 0) {
      throw appError('PREREQUISITE_NOT_MET', '当前没有可升星的驰援关卡');
    }
    const usedFree = Math.max(0, Math.floor(num(row, 'refresh_free_used')));
    const wantGold = body.isGold === true;
    const quote = wantGold
      ? { free: false, goldCost: settings.goldRefresh }
      : resolveRescueRefresh(settings, usedFree);
    let nextUsedFree = usedFree;
    if (quote.free) {
      nextUsedFree = usedFree + 1;
    } else {
      await chargeRewards(repos, playerId, [{ type: 'GOLD', amount: quote.goldCost }], now, {
        productKind: 'wp13_rescue_refresh',
        productRefId: dateKey,
      });
    }
    const levelupRows = rowsOf(catalog, 'rescue_refresh_levelup_chances');
    const rng = createRescueRng(ctx.nextSeed() >>> 0);
    const leveledUpQuestIds: number[] = [];
    for (const template of upgradable) {
      const id = Math.floor(num(template, 'id'));
      const before = levelOf(id);
      const after = nextRescueBonusLevel(before, levelupRows, rng);
      bonusLevels[String(id)] = after;
      if (after !== before) leveledUpQuestIds.push(id);
    }
    await dbQuery(
      tx,
      `UPDATE p9_wp13_rescue_profiles
       SET bonus_json = ?, refresh_free_used = ?, updated_at = ?
       WHERE player_id = ? AND date_key = ?`,
      [JSON.stringify(bonusLevels), nextUsedFree, now, playerId, dateKey],
    );
    const response: Wp13RescueRefreshResponse = {
      state: await buildRescueStateTx(tx, ctx, catalog, playerId, now),
      goldCost: quote.free ? 0 : quote.goldCost,
      freeUsed: nextUsedFree,
      leveledUpQuestIds,
    };
    await saveWp13Request(tx, playerId, 'rescue:refresh', body.requestId, response, now);
    return response;
  });
}

/**
 * 购买任务：原版仅在全部普通关（1..10）通关后开放（RescueUI.cs:641-644 / 680-691 / 724-757）；
 * 按 rescue_resource_template[quality].quest_cost 扣金币，把该品质一个已通关关卡重置为未通关以再次挑战。
 * inferred：原版服务端选关策略不可见，这里取同品质已通关关卡中 id 最小者。
 */
export async function buyRescueQuest(
  ctx: AppContext,
  playerId: string,
  body: Wp13RescueQuestBuyRequest,
): Promise<Wp13RescueQuestBuyResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const dateKey = utcDay(now);
  await ensureWp13RequestSchema(ctx.db);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readWp13Request<Wp13RescueQuestBuyResponse>(
      tx,
      playerId,
      'rescue:quests-buy',
      body.requestId,
    );
    if (cached) return cached;
    const row = await ensureRescueProfile(tx, ctx, playerId, dateKey, now);
    const cleared = parseClearedQuestIds(row.cleared_json);
    if (rescueNormalClearedCount(cleared) < RESCUE_NORMAL_QUEST_COUNT) {
      throw appError('PREREQUISITE_NOT_MET', '需通关全部 10 个普通驰援关卡后才可购买任务');
    }
    const resource = parseRescueResourceRows(rowsOf(catalog, 'rescue_resource_templates')).find(
      (entry) => entry.quality === body.qualityId,
    );
    if (!resource) throw appError('VALIDATION_ERROR', '驰援任务品质不存在');
    const bonusLevels = parseRescueBonusLevels(str(row, 'bonus_json', '{}'));
    const templates = rowsOf(catalog, 'rescue_quest_templates')
      .filter((item) => num(item, 'id') > 0)
      .sort((a, b) => num(a, 'id') - num(b, 'id'));
    const target = templates.find((template) => {
      const id = Math.floor(num(template, 'id'));
      if (!cleared.includes(id)) return false;
      const level = Math.max(
        1,
        Math.min(RESCUE_MAX_BONUS_LEVEL, bonusLevels[String(id)] ?? 1),
      );
      return rescueBonusTierForLevel(level) === body.qualityId;
    });
    if (!target) throw appError('PREREQUISITE_NOT_MET', '没有该品质的已通关任务可购买');
    const questId = Math.floor(num(target, 'id'));
    const goldCost = resource.questCost;
    await chargeRewards(repos, playerId, [{ type: 'GOLD', amount: goldCost }], now, {
      productKind: 'wp13_rescue_quest_buy',
      productRefId: `${dateKey}:${questId}`,
    });
    const nextCleared = cleared.filter((id) => id !== questId);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_rescue_profiles SET cleared_json = ?, updated_at = ?
       WHERE player_id = ? AND date_key = ?`,
      [JSON.stringify(nextCleared), now, playerId, dateKey],
    );
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const response: Wp13RescueQuestBuyResponse = {
      state: await buildRescueStateTx(tx, ctx, catalog, playerId, now),
      questId,
      qualityId: body.qualityId,
      goldCost,
      playerState,
    };
    await saveWp13Request(tx, playerId, 'rescue:quests-buy', body.requestId, response, now);
    return response;
  });
}

/**
 * 一键完成：VIP >= one_click_vip_require(6) 才可用，每次扣 gold_one_click=2000 金币（RescueUI.cs:528-541）；
 * 全部关卡均已通关时不扣费幂等返回（SCRescueOneClick 回包无奖励字段 → 仅标记通关，不另发信物）。
 */
export async function oneClickRescue(
  ctx: AppContext,
  playerId: string,
  requestId?: string,
): Promise<Wp13RescueOneClickResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const dateKey = utcDay(now);
  await ensureWp13RequestSchema(ctx.db);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readWp13Request<Wp13RescueOneClickResponse>(
      tx,
      playerId,
      'rescue:one-click',
      requestId,
    );
    if (cached) return cached;
    const row = await ensureRescueProfile(tx, ctx, playerId, dateKey, now);
    const settings = parseRescueSettings(rowsOf(catalog, 'rescue_settingss'));
    const quote = resolveRescueOneClick(settings, player.vipLevel);
    if (!quote.allowed) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `VIP 达到 ${settings.oneClickVipRequire} 级才可使用一键完成`,
      );
    }
    const cleared = parseClearedQuestIds(row.cleared_json);
    const templates = rowsOf(catalog, 'rescue_quest_templates')
      .filter((item) => num(item, 'id') > 0)
      .sort((a, b) => num(a, 'id') - num(b, 'id'));
    const remaining = templates
      .map((template) => Math.floor(num(template, 'id')))
      .filter((id) => !cleared.includes(id));
    if (remaining.length === 0) {
      const response: Wp13RescueOneClickResponse = {
        state: await buildRescueStateTx(tx, ctx, catalog, playerId, now),
        goldCost: 0,
        clearedQuestIds: [],
        playerState: await settle(repos, ctx.tables, playerId, now),
      };
      await saveWp13Request(tx, playerId, 'rescue:one-click', requestId, response, now);
      return response;
    }
    await chargeRewards(repos, playerId, [{ type: 'GOLD', amount: quote.goldCost }], now, {
      productKind: 'wp13_rescue_one_click',
      productRefId: dateKey,
    });
    const nextCleared = [...cleared, ...remaining].sort((a, b) => a - b);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_rescue_profiles SET cleared_json = ?, updated_at = ?
       WHERE player_id = ? AND date_key = ?`,
      [JSON.stringify(nextCleared), now, playerId, dateKey],
    );
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const response: Wp13RescueOneClickResponse = {
      state: await buildRescueStateTx(tx, ctx, catalog, playerId, now),
      goldCost: quote.goldCost,
      clearedQuestIds: remaining,
      playerState,
    };
    await saveWp13Request(tx, playerId, 'rescue:one-click', requestId, response, now);
    return response;
  });
}

/** 每日嘉奖：普通关 1..10 全部通关后按活动天（rescue_daily_bonuss.day）发放信物，每日一次。 */
export async function claimRescueDaily(
  ctx: AppContext,
  playerId: string,
  requestId?: string,
): Promise<Wp13RescueDailyBonusResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const dateKey = utcDay(now);
  await ensureWp13RequestSchema(ctx.db);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readWp13Request<Wp13RescueDailyBonusResponse>(
      tx,
      playerId,
      'rescue:claim-daily',
      requestId,
    );
    if (cached) return cached;
    const row = await ensureRescueProfile(tx, ctx, playerId, dateKey, now);
    if (boolValue(row.claimed_daily)) throw appError('CONFLICT', '今日驰援奖励已领取');
    const cleared = parseClearedQuestIds(row.cleared_json);
    if (rescueNormalClearedCount(cleared) < RESCUE_NORMAL_QUEST_COUNT) {
      throw appError('PREREQUISITE_NOT_MET', '需通关全部 10 个普通驰援关卡');
    }
    const dailyDay = await ensureRescueProgress(tx, playerId, dateKey, now);
    const bonus = resolveRescueDailyBonus(rowsOf(catalog, 'rescue_daily_bonuss'), dailyDay);
    if (!bonus) throw appError('INTERNAL_ERROR', '驰援每日嘉奖表缺少当日档位');
    const rewards: Reward[] = [rescueTokenReward(bonus.tokenType, bonus.amount)];
    await insertClaimLedger(tx, playerId, 'rescue_daily', dateKey, rewards, now);
    const tokens = parseRescueTokens(str(row, 'tokens_json', '{}'));
    tokens[bonus.tokenType] += bonus.amount;
    await dbQuery(
      tx,
      `UPDATE p9_wp13_rescue_profiles SET tokens_json = ?, claimed_daily = ?, updated_at = ?
       WHERE player_id = ? AND date_key = ?`,
      [JSON.stringify(tokens), boolParam(ctx, true), now, playerId, dateKey],
    );
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const response: Wp13RescueDailyBonusResponse = {
      claimType: 'rescue_daily',
      claimKey: dateKey,
      rewards,
      playerState,
      state: await buildRescueStateTx(tx, ctx, catalog, playerId, now),
    };
    await saveWp13Request(tx, playerId, 'rescue:claim-daily', requestId, response, now);
    return response;
  });
}

/** 驰援商店购买：按当期 shopid 限购 + 扣信物 + 经 applyRewards 发放 treasure_type 对应奖励。 */
export async function buyRescueShopItem(
  ctx: AppContext,
  playerId: string,
  body: Wp13RescueShopBuyRequest,
): Promise<Wp13RescueShopBuyResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const dateKey = utcDay(now);
  await ensureWp13RequestSchema(ctx.db);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readWp13Request<Wp13RescueShopBuyResponse>(
      tx,
      playerId,
      'rescue:shop-buy',
      body.requestId,
    );
    if (cached) return cached;
    const row = await ensureRescueProfile(tx, ctx, playerId, dateKey, now);
    const periodKey = String(RESCUE_DEFAULT_SHOP_ID);
    const tokens = parseRescueTokens(str(row, 'tokens_json', '{}'));
    const purchased = await loadRescuePurchases(tx, playerId, periodKey);
    const boughtBefore = purchased.get(body.itemId) ?? 0;
    const resolved = resolveRescueShopBuyOrThrow(
      rowsOf(catalog, 'rescue_shop_items'),
      body.itemId,
      { shopId: RESCUE_DEFAULT_SHOP_ID, tokens, bought: boughtBefore },
    );
    const item = resolved.item;
    let applied: Reward[];
    if (item.treasureType === 0 && item.param0 > 0) {
      // ref: RescueShopItemTemplate.cs:39 `_Treasure.make(treasure_type,param0,param1)`；
      // RescueUI.cs:1366-1371 + :1281 展示将领：treasure_type=0 为武将卡，param0=general_template id、param1=份数
      // （device rescue_shop_items id=84 → param0=1205, param1=1）。
      const gid = canonicalizeHeroGid(item.param0);
      const heroName = ctx.tables.heroesById.get(`hero_gen_${gid}`)?.name ?? `武将${item.param0}`;
      const granted = await grantPremiumGeneralAward(
        repos,
        ctx.tables,
        playerId,
        { templateId: item.param0, label: heroName, amount: Math.max(1, item.param1) },
        now,
      );
      applied = [granted.reward];
    } else {
      const reward = resolveOriginalTreasureReward(item.treasureType, item.param1);
      if (!reward) {
        throw appError(
          'VALIDATION_ERROR',
          `驰援商品 ${item.id} 的奖励类型 ${item.treasureType} 暂未接入入账映射`,
        );
      }
      applied = await applyRewards(repos, ctx.tables, playerId, [reward], now);
    }
    tokens[resolved.tokenKey] -= resolved.cost;
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_rescue_purchases (player_id, period_key, item_id, count, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (player_id, period_key, item_id)
       DO UPDATE SET count = excluded.count, updated_at = excluded.updated_at`,
      [playerId, periodKey, item.id, resolved.boughtAfter, now],
    );
    await dbQuery(
      tx,
      `UPDATE p9_wp13_rescue_profiles SET tokens_json = ?, updated_at = ?
       WHERE player_id = ? AND date_key = ?`,
      [JSON.stringify(tokens), now, playerId, dateKey],
    );
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const response: Wp13RescueShopBuyResponse = {
      state: await buildRescueStateTx(tx, ctx, catalog, playerId, now),
      itemId: item.id,
      cost: { treasure_type: item.costTreasureType, amount: resolved.cost },
      rewards: applied,
      bought: resolved.boughtAfter,
      playerState,
    };
    await saveWp13Request(tx, playerId, 'rescue:shop-buy', body.requestId, response, now);
    return response;
  });
}

/** 信物兑换：消耗高一档信物 × times，按 rescue_resource_template.vaule 比例兑换低一档信物（RescueUI.cs:1136-1181）。 */
export async function exchangeRescueResource(
  ctx: AppContext,
  playerId: string,
  body: Wp13RescueResourceExchangeRequest,
): Promise<Wp13RescueResourceExchangeResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const dateKey = utcDay(now);
  await ensureWp13RequestSchema(ctx.db);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readWp13Request<Wp13RescueResourceExchangeResponse>(
      tx,
      playerId,
      'rescue:exchange',
      body.requestId,
    );
    if (cached) return cached;
    const row = await ensureRescueProfile(tx, ctx, playerId, dateKey, now);
    const tokens = parseRescueTokens(str(row, 'tokens_json', '{}'));
    const quote = resolveRescueExchangeOrThrow(
      rowsOf(catalog, 'rescue_resource_templates'),
      body.qualityId,
      body.times,
    );
    const costKey = rescueTokenKeyOrThrow(quote.costTreasureType);
    const bonusKey = rescueTokenKeyOrThrow(quote.bonusTreasureType);
    if (tokens[costKey] < quote.costAmount) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `信物不足（需要 ${quote.costAmount}，当前 ${tokens[costKey]}）`,
      );
    }
    tokens[costKey] -= quote.costAmount;
    tokens[bonusKey] += quote.bonusAmount;
    const exchangeCounts = parseRescueNumberMap(str(row, 'exchange_counts_json', '{}'));
    exchangeCounts[String(quote.qualityId)] =
      (exchangeCounts[String(quote.qualityId)] ?? 0) + quote.times;
    await dbQuery(
      tx,
      `UPDATE p9_wp13_rescue_profiles
       SET tokens_json = ?, exchange_counts_json = ?, updated_at = ?
       WHERE player_id = ? AND date_key = ?`,
      [JSON.stringify(tokens), JSON.stringify(exchangeCounts), now, playerId, dateKey],
    );
    const rewards: Reward[] = [rescueTokenReward(bonusKey, quote.bonusAmount)];
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const response: Wp13RescueResourceExchangeResponse = {
      state: await buildRescueStateTx(tx, ctx, catalog, playerId, now),
      qualityId: quote.qualityId,
      times: quote.times,
      cost: { treasure_type: quote.costTreasureType, amount: quote.costAmount },
      bonus: { treasure_type: quote.bonusTreasureType, amount: quote.bonusAmount },
      rewards,
      playerState,
    };
    await saveWp13Request(tx, playerId, 'rescue:exchange', body.requestId, response, now);
    return response;
  });
}

/* ------------------------------ 团战 / 争霸赛 ----------------------------- */

interface TeamfightSeasonContext {
  seasonKey: string;
  now: number;
  catalog: Wp13Catalog;
  templates: Row[];
  adjacency: Map<number, number[]>;
  templateById: Map<number, Row>;
}

function teamfightContext(ctx: AppContext, catalog: Wp13Catalog, now: number): TeamfightSeasonContext {
  const templates = rowsOf(catalog, 'teamfight_city_templates')
    .filter((row) => num(row, 'id') > 0)
    .sort((a, b) => num(a, 'id') - num(b, 'id'));
  return {
    seasonKey: teamfightSeasonKey(now),
    now,
    catalog,
    templates,
    adjacency: buildNationAdjacency(rowsOf(catalog, 'teamfight_city_neighbors')),
    templateById: new Map(templates.map((row) => [Math.floor(num(row, 'id')), row])),
  };
}

function teamfightCityType(row: Row | undefined): number {
  return row ? teamfightNormalizeEnum(num(row, 'type', 0)) : 0;
}

function teamfightCitySide(row: Row | undefined): number {
  return row ? teamfightNormalizeEnum(num(row, 'side', 0)) : WP13_TEAMFIGHT_NEUTRAL_SIDE;
}

async function ensureTeamfightSeason(
  tx: DbExecutor,
  season: TeamfightSeasonContext,
): Promise<void> {
  const countRows = await dbQuery(
    tx,
    'SELECT COUNT(*) AS count FROM p9_wp13_teamfight_cities WHERE season_key = ?',
    [season.seasonKey],
  );
  if (num(countRows[0], 'count') < season.templates.length) {
    for (const template of season.templates) {
      const cityId = Math.floor(num(template, 'id'));
      const type = teamfightCityType(template);
      const side = teamfightCitySide(template);
      await dbQuery(
        tx,
        `INSERT INTO p9_wp13_teamfight_cities
          (season_key, city_id, owner_side, owner_player_id, garrison, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (season_key, city_id) DO NOTHING`,
        [
          season.seasonKey,
          cityId,
          side,
          null,
          side === WP13_TEAMFIGHT_NEUTRAL_SIDE ? 0 : teamfightCityGarrison(type),
          season.now,
        ],
      );
    }
  }
  for (const side of [WP13_TEAMFIGHT_RED_SIDE, WP13_TEAMFIGHT_BLUE_SIDE]) {
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_teamfight_side_stats (season_key, side, resource, updated_at)
       VALUES (?, ?, 0, ?)
       ON CONFLICT (season_key, side) DO NOTHING`,
      [season.seasonKey, side, season.now],
    );
  }
}

async function loadTeamfightCityRows(
  tx: DbExecutor,
  seasonKey: string,
): Promise<Map<number, Row>> {
  const rows = await dbQuery(
    tx,
    'SELECT * FROM p9_wp13_teamfight_cities WHERE season_key = ? ORDER BY city_id',
    [seasonKey],
  );
  return new Map(rows.map((row) => [Math.floor(num(row, 'city_id')), row]));
}

async function loadTeamfightProfile(
  tx: DbExecutor,
  playerId: string,
  seasonKey: string,
): Promise<Row | null> {
  const rows = await dbQuery(
    tx,
    'SELECT * FROM p9_wp13_teamfight_profiles WHERE player_id = ? AND season_key = ? LIMIT 1',
    [playerId, seasonKey],
  );
  return rows[0] ?? null;
}

async function settleTeamfightProfile(
  tx: DbExecutor,
  ctx: AppContext,
  season: TeamfightSeasonContext,
  playerId: string,
): Promise<Row | null> {
  const row = await loadTeamfightProfile(tx, playerId, season.seasonKey);
  if (!row) return null;
  let status = Math.floor(num(row, 'status'));
  let stationCityId = Math.floor(num(row, 'station_city_id'));
  let movingToCityId = row.moving_to_city_id === null || row.moving_to_city_id === undefined
    ? null
    : Math.floor(num(row, 'moving_to_city_id'));
  let moveArriveAt = row.move_arrive_at === null || row.move_arrive_at === undefined
    ? null
    : Math.floor(num(row, 'move_arrive_at'));
  let statusUntil = row.status_until === null || row.status_until === undefined
    ? null
    : Math.floor(num(row, 'status_until'));
  let minedCount = Math.max(0, Math.floor(num(row, 'mined_count')));
  let changed = false;

  if (status === 1 && movingToCityId !== null && moveArriveAt !== null && season.now >= moveArriveAt) {
    stationCityId = movingToCityId;
    movingToCityId = null;
    moveArriveAt = null;
    status = 0;
    statusUntil = null;
    changed = true;
  }
  if (status === 4 && statusUntil !== null && season.now >= statusUntil) {
    const completedUntilMs = statusUntil;
    minedCount += 1;
    status = 0;
    statusUntil = null;
    changed = true;
    // ref: PHASE-7-TASK-LIST.md T7-D2 §4 采集完成发积分（行 3446-3455）
    const mineCityRows = await dbQuery(
      tx,
      'SELECT owner_side FROM p9_wp13_teamfight_cities WHERE season_key = ? AND city_id = ? LIMIT 1',
      [season.seasonKey, stationCityId],
    );
    const mineOwnerSide = mineCityRows[0] ? Math.floor(num(mineCityRows[0], 'owner_side', 0)) : 0;
    const mySide = Math.floor(num(row, 'side'));
    await awardTeamfightMineCompleteTx(tx, ctx.tables.dir, {
      seasonKey: season.seasonKey,
      playerId,
      completedUntil: completedUntilMs,
      isEnemyMine: mineOwnerSide !== 0 && mineOwnerSide !== 1 && mineOwnerSide !== mySide,
      now: season.now,
    });
  }
  if (status === 5 && statusUntil !== null && season.now >= statusUntil) {
    const completedUntilMs = statusUntil;
    const template = season.templateById.get(stationCityId);
    if (template && teamfightCityType(template) !== WP13_TEAMFIGHT_CITY_TYPE.GRAVE) {
      const side = Math.floor(num(row, 'side'));
      await dbQuery(
        tx,
        `UPDATE p9_wp13_teamfight_cities
         SET owner_side = ?, owner_player_id = ?, garrison = ?, updated_at = ?
         WHERE season_key = ? AND city_id = ?`,
        [
          side,
          playerId,
          teamfightCityGarrison(teamfightCityType(template)),
          season.now,
          season.seasonKey,
          stationCityId,
        ],
      );
    }
    // ref: PHASE-7-TASK-LIST.md T7-D2 §4 占领完成发积分（行 3458-3459）
    await awardTeamfightOccupyCompleteTx(tx, ctx.tables.dir, {
      seasonKey: season.seasonKey,
      playerId,
      completedUntil: completedUntilMs,
      now: season.now,
    });
    status = 0;
    statusUntil = null;
    changed = true;
  }
  if (!changed) return row;
  await dbQuery(
    tx,
    `UPDATE p9_wp13_teamfight_profiles
     SET station_city_id = ?, moving_to_city_id = ?, move_arrive_at = ?,
         status = ?, status_until = ?, mined_count = ?, updated_at = ?
     WHERE player_id = ? AND season_key = ?`,
    [
      stationCityId,
      movingToCityId,
      moveArriveAt,
      status,
      statusUntil,
      minedCount,
      season.now,
      playerId,
      season.seasonKey,
    ],
  );
  return (await loadTeamfightProfile(tx, playerId, season.seasonKey)) ?? row;
}

function teamfightProfileView(row: Row): NonNullable<Wp13TeamfightStateResponse['profile']> {
  const status = Math.floor(num(row, 'status'));
  return {
    side: Math.floor(num(row, 'side')) === WP13_TEAMFIGHT_RED_SIDE
      ? WP13_TEAMFIGHT_RED_SIDE
      : WP13_TEAMFIGHT_BLUE_SIDE,
    withGuild: boolValue(row.with_guild),
    guildId: row.guild_id === null || row.guild_id === undefined ? null : str(row, 'guild_id'),
    stationCityId: Math.max(1, Math.floor(num(row, 'station_city_id', 1))),
    movingToCityId:
      row.moving_to_city_id === null || row.moving_to_city_id === undefined
        ? null
        : Math.floor(num(row, 'moving_to_city_id')),
    moveArriveAt:
      row.move_arrive_at === null || row.move_arrive_at === undefined
        ? null
        : Math.floor(num(row, 'move_arrive_at')),
    status:
      status === 1 || status === 4 || status === 5 ? status : 0,
    statusUntil:
      row.status_until === null || row.status_until === undefined
        ? null
        : Math.floor(num(row, 'status_until')),
    minedCount: Math.max(0, Math.floor(num(row, 'mined_count'))),
    signedAt: Math.max(0, Math.floor(num(row, 'signed_at'))),
  };
}

async function buildTeamfightStateTx(
  tx: DbExecutor,
  season: TeamfightSeasonContext,
  profileRow: Row | null,
): Promise<Wp13TeamfightStateResponse> {
  const mapRow = rowsOf(season.catalog, 'teamfight_maps')[0] ?? {};
  const runtimeCities = await loadTeamfightCityRows(tx, season.seasonKey);
  const cities = season.templates.map((row) => {
    const id = Math.floor(num(row, 'id'));
    const runtime = runtimeCities.get(id);
    return {
      id,
      name: str(row, 'name', `城点${id}`),
      type: teamfightCityType(row),
      side: runtime ? Math.floor(num(runtime, 'owner_side', teamfightCitySide(row))) : teamfightCitySide(row),
      icon: str(row, 'icon'),
      adjacentCityIds: season.adjacency.get(id) ?? [],
      ownerPlayerId:
        runtime?.owner_player_id === null || runtime?.owner_player_id === undefined
          ? null
          : str(runtime, 'owner_player_id'),
      garrison: runtime ? Math.max(0, Math.floor(num(runtime, 'garrison'))) : 0,
    };
  });
  const sideRows = await dbQuery(
    tx,
    'SELECT side, resource FROM p9_wp13_teamfight_side_stats WHERE season_key = ?',
    [season.seasonKey],
  );
  const redStats = sideRows.find((row) => Math.floor(num(row, 'side')) === WP13_TEAMFIGHT_RED_SIDE);
  const blueStats = sideRows.find((row) => Math.floor(num(row, 'side')) === WP13_TEAMFIGHT_BLUE_SIDE);
  return {
    map: {
      id: Math.max(1, Math.floor(num(mapRow, 'id', 1))),
      name: str(mapRow, 'name', '跨服团战'),
      desc: str(mapRow, 'desc'),
    },
    cities,
    buffers: rowsOf(season.catalog, 'teamfight_buffers')
      .filter((row) => num(row, 'id') > 0)
      .map((row) => ({
        id: Math.floor(num(row, 'id')),
        type: Math.floor(num(row, 'type')),
        desc: str(row, 'desc'),
        resource: num(row, 'resource'),
        rankAttack: num(row, 'rank_attack'),
        rankDefence: num(row, 'rank_defence'),
      })),
    mines: rowsOf(season.catalog, 'teamfight_mines')
      .filter((row) => num(row, 'id') > 0 || row.gather_time !== undefined)
      .map((row, index) => ({
        id: Math.max(1, Math.floor(num(row, 'id', index + 1))),
        gatherTime: Math.max(0, Math.floor(num(row, 'gather_time'))),
      })),
    turrets: rowsOf(season.catalog, 'teamfight_turrets')
      .filter((row) => num(row, 'id') > 0 || row.turret_count !== undefined)
      .map((row, index) => ({
        id: Math.max(1, Math.floor(num(row, 'id', index + 1))),
        turretCount: Math.max(0, Math.floor(num(row, 'turret_count'))),
        lifeDrain: num(row, 'life_drain'),
      })),
    buffCount: rowsOf(season.catalog, 'teamfight_bonuss').length,
    shopCount: rowsOf(season.catalog, 'teamfight_shops').length,
    season: {
      key: season.seasonKey,
      signOpen: true,
      minLevel: WP13_TEAMFIGHT_SIGN_MIN_LEVEL,
      occupySeconds: WP13_TEAMFIGHT_OCCUPY_SECONDS,
    },
    signed: profileRow !== null,
    profile: profileRow ? teamfightProfileView(profileRow) : null,
    shops: rowsOf(season.catalog, 'teamfight_shops')
      .filter((row) => num(row, 'id') > 0)
      .sort((a, b) => num(a, 'id') - num(b, 'id'))
      .map((row) => ({
        id: Math.floor(num(row, 'id')),
        costHonorPoint: Math.max(0, Math.floor(num(row, 'cost_honor_point'))),
        itemTreasureType: Math.max(0, Math.floor(num(row, 'item_treasure_type'))),
        itemParam1: Math.max(0, Math.floor(num(row, 'item_param1'))),
      })),
    sideStats: {
      redResource: Math.max(0, Math.floor(num(redStats, 'resource'))),
      blueResource: Math.max(0, Math.floor(num(blueStats, 'resource'))),
    },
  };
}

async function writeTeamfightAction(
  tx: DbExecutor,
  actionId: string,
  playerId: string,
  seasonKey: string,
  command: number,
  cityId: number | null,
  detail: Record<string, unknown>,
  now: number,
): Promise<void> {
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_teamfight_actions
      (id, player_id, season_key, command, city_id, detail_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [actionId, playerId, seasonKey, command, cityId, JSON.stringify(detail), now],
  );
}

export async function getTeamfightState(
  ctx: AppContext,
  playerId?: string,
): Promise<Wp13TeamfightStateResponse> {
  await ensureTeamfightRuntimeSchema(ctx.db);
  await ensureWave7CompetePointsShopSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const season = teamfightContext(ctx, catalog, now);
  if (!playerId) {
    return ctx.db.withTransaction(async (tx) => {
      await ensureTeamfightSeason(tx, season);
      return buildTeamfightStateTx(tx, season, null);
    });
  }
  return ctx.db.withTransaction(async (tx) => {
    await ensureTeamfightSeason(tx, season);
    const profile = await settleTeamfightProfile(tx, ctx, season, playerId);
    return buildTeamfightStateTx(tx, season, profile);
  });
}

export async function signTeamfight(
  ctx: AppContext,
  playerId: string,
  withGuildRequested: boolean,
): Promise<Wp13TeamfightSignResponse> {
  await ensureTeamfightRuntimeSchema(ctx.db);
  await ensureWave7CompetePointsShopSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const season = teamfightContext(ctx, catalog, ctx.now());
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (player.level < WP13_TEAMFIGHT_SIGN_MIN_LEVEL) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `团战报名需达到 ${WP13_TEAMFIGHT_SIGN_MIN_LEVEL} 级`,
      );
    }
    await ensureTeamfightSeason(tx, season);
    if (await loadTeamfightProfile(tx, playerId, season.seasonKey)) {
      throw appError('CONFLICT', '已报名本季团战');
    }
    const membership = withGuildRequested ? await getMembershipOptional(tx, playerId) : null;
    if (withGuildRequested && !membership) {
      throw appError('PREREQUISITE_NOT_MET', '加入同盟后才可报名同盟团战');
    }
    const guildId = membership?.guildId ?? null;
    let side: number | null = null;
    if (guildId) {
      const sameGuild = await dbQuery(
        tx,
        `SELECT side FROM p9_wp13_teamfight_profiles
         WHERE season_key = ? AND guild_id = ? AND with_guild = 1
         ORDER BY signed_at LIMIT 1`,
        [season.seasonKey, guildId],
      );
      if (sameGuild[0]) side = Math.floor(num(sameGuild[0], 'side'));
    }
    if (side === null) {
      const counts = await dbQuery(
        tx,
        'SELECT side, COUNT(*) AS count FROM p9_wp13_teamfight_profiles WHERE season_key = ? GROUP BY side',
        [season.seasonKey],
      );
      const red = counts.find((row) => Math.floor(num(row, 'side')) === WP13_TEAMFIGHT_RED_SIDE);
      const blue = counts.find((row) => Math.floor(num(row, 'side')) === WP13_TEAMFIGHT_BLUE_SIDE);
      side = num(red, 'count') <= num(blue, 'count')
        ? WP13_TEAMFIGHT_RED_SIDE
        : WP13_TEAMFIGHT_BLUE_SIDE;
    }
    const basecampCityId = teamfightBasecampCityId(side, season.templates);
    if (basecampCityId === null) throw appError('INTERNAL_ERROR', '团战配置缺少阵营大本营');
    try {
      await dbQuery(
        tx,
        `INSERT INTO p9_wp13_teamfight_profiles
          (player_id, season_key, side, guild_id, with_guild, station_city_id,
           moving_to_city_id, move_arrive_at, status, status_until, mined_count,
           signed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, 0, NULL, 0, ?, ?)`,
        [
          playerId,
          season.seasonKey,
          side,
          guildId,
          guildId ? 1 : 0,
          basecampCityId,
          season.now,
          season.now,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw appError('CONFLICT', '已报名本季团战');
      throw error;
    }
    const profile = await loadTeamfightProfile(tx, playerId, season.seasonKey);
    const state = await buildTeamfightStateTx(tx, season, profile);
    return {
      signed: true,
      seasonKey: season.seasonKey,
      side: side === WP13_TEAMFIGHT_RED_SIDE
        ? WP13_TEAMFIGHT_RED_SIDE
        : WP13_TEAMFIGHT_BLUE_SIDE,
      basecampCityId,
      state,
    };
  });
}

async function teamfightEnemyUnits(
  tx: DbExecutor,
  ctx: AppContext,
  repos: Repositories,
  playerId: string,
  playerLevel: number,
  cityId: number,
  cityType: number,
  ownerPlayerId: string | null,
  seed: number,
): Promise<{
  units: ReturnType<typeof buildWp13GuardUnits>;
  spiritBeast?: Awaited<ReturnType<typeof loadWp13PlayerContext>>['spiritBeast'];
}> {
  if (ownerPlayerId && ownerPlayerId !== playerId) {
    try {
      const opponent = await loadWp13PlayerContext(repos, ctx.tables, ownerPlayerId);
      if (opponent.units.length > 0) {
        return {
          units: opponent.units.map((unit) => ({ ...unit, side: 'ENEMY' as const })),
          ...(opponent.spiritBeast ? { spiritBeast: opponent.spiritBeast } : {}),
        };
      }
    } catch {
      // 对手未布阵或数据不完整时，使用该城点的配置守卫兜底。
    }
  }
  const basecamp = cityType === WP13_TEAMFIGHT_CITY_TYPE.BASECAMP;
  const fortress = cityType === WP13_TEAMFIGHT_CITY_TYPE.FORTRESS || cityType === WP13_TEAMFIGHT_CITY_TYPE.TOWN;
  return {
    units: buildWp13GuardUnits(ctx.tables, {
      prefix: `wp13_teamfight_${cityId}_${seed}`,
      level: Math.max(1, playerLevel + (basecamp ? 4 : fortress ? 1 : -2)),
      star: basecamp ? 4 : fortress ? 3 : 2,
      count: basecamp ? 5 : fortress ? 4 : 3,
      rotation: seed + cityId,
    }),
  };
}

export async function commandTeamfight(
  ctx: AppContext,
  playerId: string,
  input: Wp13TeamfightCommandRequest,
): Promise<Wp13TeamfightCommandResponse> {
  await ensureTeamfightRuntimeSchema(ctx.db);
  await ensureWave7CompetePointsShopSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const season = teamfightContext(ctx, catalog, ctx.now());
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    await ensureTeamfightSeason(tx, season);
    const profile = await settleTeamfightProfile(tx, ctx, season, playerId);
    if (!profile) throw appError('PREREQUISITE_NOT_MET', '请先报名本季团战');
    const side = Math.floor(num(profile, 'side'));
    const stationCityId = Math.floor(num(profile, 'station_city_id'));
    const status = Math.floor(num(profile, 'status'));
    const targetCityId = input.idCity ?? stationCityId;
    const targetTemplate = season.templateById.get(targetCityId);
    if (!targetTemplate) throw appError('NOT_FOUND', '团战城池不存在');
    if (status !== 0) {
      throw appError('CONFLICT', '当前正在行军、采集或占领中，请等待行动完成');
    }
    const actionId = randomUUID();
    const message = await (async (): Promise<string> => {
      if (input.command === WP13_TEAMFIGHT_COMMAND_MOVE) {
        if (input.idCity === undefined) throw appError('VALIDATION_ERROR', '行军需要指定目标城池');
        if (targetCityId === stationCityId) throw appError('CONFLICT', '已位于目标城池');
        const moveSeconds = nationMarchTime(
          stationCityId,
          targetCityId,
          rowsOf(catalog, 'teamfight_city_neighbors'),
        );
        if (moveSeconds === null) throw appError('PREREQUISITE_NOT_MET', '目标城池不与当前驻地相邻');
        const arriveAt = season.now + moveSeconds * 1000;
        await dbQuery(
          tx,
          `UPDATE p9_wp13_teamfight_profiles
           SET status = 1, moving_to_city_id = ?, move_arrive_at = ?, status_until = NULL, updated_at = ?
           WHERE player_id = ? AND season_key = ?`,
          [targetCityId, arriveAt, season.now, playerId, season.seasonKey],
        );
        await writeTeamfightAction(
          tx,
          actionId,
          playerId,
          season.seasonKey,
          input.command,
          targetCityId,
          { fromCityId: stationCityId, moveSeconds, arriveAt },
          season.now,
        );
        return `开始向 ${str(targetTemplate, 'name', `城点${targetCityId}`)} 行军，${moveSeconds} 秒后抵达`;
      }
      if (input.command === WP13_TEAMFIGHT_COMMAND_ATTACK) {
        const adjacency = targetCityId === stationCityId
          ? 0
          : nationMarchTime(stationCityId, targetCityId, rowsOf(catalog, 'teamfight_city_neighbors'));
        if (adjacency === null) throw appError('PREREQUISITE_NOT_MET', '只能攻击驻地或相邻城池');
        const lock = ctx.db.dialect === 'postgres' ? ' FOR UPDATE' : '';
        const lockedCityRows = await dbQuery(
          tx,
          `SELECT * FROM p9_wp13_teamfight_cities WHERE season_key = ? AND city_id = ?${lock}`,
          [season.seasonKey, targetCityId],
        );
        const runtimeCity = lockedCityRows[0];
        if (!runtimeCity) throw appError('NOT_FOUND', '团战城池未初始化');
        if (Math.floor(num(runtimeCity, 'owner_side')) === side) {
          throw appError('CONFLICT', '不能攻击己方阵营城池');
        }
        const garrison = Math.max(0, Math.floor(num(runtimeCity, 'garrison')));
        const ownerPlayerId =
          runtimeCity.owner_player_id === null || runtimeCity.owner_player_id === undefined
            ? null
            : str(runtimeCity, 'owner_player_id');
        if (garrison <= 0 && !ownerPlayerId) {
          throw appError('PREREQUISITE_NOT_MET', '城内已无敌军，可直接占领');
        }
        const seed = ctx.nextSeed() >>> 0;
        const playerContext = await loadWp13PlayerContext(repos, ctx.tables, playerId);
        const enemyContext = await teamfightEnemyUnits(
          tx,
          ctx,
          repos,
          playerId,
          player.level,
          targetCityId,
          teamfightCityType(targetTemplate),
          ownerPlayerId,
          seed,
        );
        const spiritBeasts: {
          PLAYER?: NonNullable<typeof playerContext.spiritBeast>;
          ENEMY?: NonNullable<typeof enemyContext.spiritBeast>;
        } = {};
        if (playerContext.spiritBeast) spiritBeasts.PLAYER = playerContext.spiritBeast;
        if (enemyContext.spiritBeast) spiritBeasts.ENEMY = enemyContext.spiritBeast;
        const battleReport = simulateBattle({
          mode: 'PVP',
          seed,
          units: [...playerContext.units, ...enemyContext.units],
          ...(Object.keys(spiritBeasts).length > 0 ? { spiritBeasts } : {}),
        });
        const won = battleReport.summary.winnerSide === 'PLAYER';
        const garrisonRemaining = won ? Math.max(0, garrison - 1) : garrison;
        if (won) {
          const ownerSide = garrisonRemaining === 0
            ? WP13_TEAMFIGHT_NEUTRAL_SIDE
            : Math.floor(num(runtimeCity, 'owner_side'));
          const nextOwner = garrisonRemaining === 0 ? null : ownerPlayerId;
          await dbQuery(
            tx,
            `UPDATE p9_wp13_teamfight_cities
             SET owner_side = ?, owner_player_id = ?, garrison = ?, updated_at = ?
             WHERE season_key = ? AND city_id = ?`,
            [ownerSide, nextOwner, garrisonRemaining, season.now, season.seasonKey, targetCityId],
          );
          if (garrisonRemaining === 0 && ownerPlayerId && ownerPlayerId !== playerId) {
            const opponentProfile = await loadTeamfightProfile(tx, ownerPlayerId, season.seasonKey);
            if (opponentProfile) {
              const opponentSide = Math.floor(num(opponentProfile, 'side'));
              const basecamp =
                teamfightBasecampCityId(opponentSide, season.templates) ??
                Math.floor(num(opponentProfile, 'station_city_id', 1));
              await dbQuery(
                tx,
                `UPDATE p9_wp13_teamfight_profiles
                 SET station_city_id = ?, moving_to_city_id = NULL, move_arrive_at = NULL,
                     status = 0, status_until = NULL, updated_at = ?
                 WHERE player_id = ? AND season_key = ?`,
                [basecamp, season.now, ownerPlayerId, season.seasonKey],
              );
            }
          }
        }
        const replayId = await saveWp13Replay(repos, {
          playerId,
          opponentId: ownerPlayerId ?? `teamfight_city_${targetCityId}`,
          mode: 'PVP',
          stageId: `wp13_teamfight:${actionId}`,
          seed,
          won,
          report: battleReport,
          rewards: [],
          now: season.now,
        });
        await writeTeamfightAction(
          tx,
          actionId,
          playerId,
          season.seasonKey,
          input.command,
          targetCityId,
          { won, seed, garrisonRemaining, replayId, opponentPlayerId: ownerPlayerId },
          season.now,
        );
        // ref: PHASE-7-TASK-LIST.md T7-D2 §4 ATTACK 积分挂钩（行 3426-3440）
        await awardTeamfightAttackPointsTx(
          tx,
          ctx.tables.dir,
          {
            seasonKey: season.seasonKey,
            playerId,
            actionId,
            won,
            opponentPlayerId: ownerPlayerId,
            cityType: teamfightCityType(targetTemplate),
            now: season.now,
          },
          {
            basecampType: WP13_TEAMFIGHT_CITY_TYPE.BASECAMP,
            fortressType: WP13_TEAMFIGHT_CITY_TYPE.FORTRESS,
            townType: WP13_TEAMFIGHT_CITY_TYPE.TOWN,
          },
        );
        await recordQuestEvent(repos, ctx.tables, playerId, {
          conditionType: 60,
          now: season.now,
        });
        return won
          ? `攻破 ${str(targetTemplate, 'name', `城点${targetCityId}`)} 一层守军`
          : `进攻 ${str(targetTemplate, 'name', `城点${targetCityId}`)} 失败`;
      }
      if (input.command === WP13_TEAMFIGHT_COMMAND_OCCUPY) {
        if (targetCityId !== stationCityId) throw appError('PREREQUISITE_NOT_MET', '只能在当前驻地占领城池');
        if (teamfightCityType(targetTemplate) === WP13_TEAMFIGHT_CITY_TYPE.GRAVE) {
          throw appError('CONFLICT', '墓地不可占领');
        }
        const lock = ctx.db.dialect === 'postgres' ? ' FOR UPDATE' : '';
        const lockedCityRows = await dbQuery(
          tx,
          `SELECT * FROM p9_wp13_teamfight_cities WHERE season_key = ? AND city_id = ?${lock}`,
          [season.seasonKey, targetCityId],
        );
        const runtimeCity = lockedCityRows[0];
        if (!runtimeCity) throw appError('NOT_FOUND', '团战城池未初始化');
        if (Math.floor(num(runtimeCity, 'owner_side')) === side) {
          throw appError('CONFLICT', '该城池已属于己方阵营');
        }
        if (Math.floor(num(runtimeCity, 'garrison')) > 0) {
          throw appError('PREREQUISITE_NOT_MET', '城内仍有守军，请先击败守军');
        }
        const completesAt = season.now + WP13_TEAMFIGHT_OCCUPY_SECONDS * 1000;
        await dbQuery(
          tx,
          `UPDATE p9_wp13_teamfight_profiles
           SET status = 5, status_until = ?, updated_at = ?
           WHERE player_id = ? AND season_key = ?`,
          [completesAt, season.now, playerId, season.seasonKey],
        );
        await writeTeamfightAction(
          tx,
          actionId,
          playerId,
          season.seasonKey,
          input.command,
          targetCityId,
          { completesAt, seconds: WP13_TEAMFIGHT_OCCUPY_SECONDS },
          season.now,
        );
        return `开始占领 ${str(targetTemplate, 'name', `城点${targetCityId}`)}，${WP13_TEAMFIGHT_OCCUPY_SECONDS} 秒后完成`;
      }
      if (input.command === WP13_TEAMFIGHT_COMMAND_MINE) {
        if (targetCityId !== stationCityId) throw appError('PREREQUISITE_NOT_MET', '只能在当前驻地采集');
        if (teamfightCityType(targetTemplate) !== WP13_TEAMFIGHT_CITY_TYPE.MINE) {
          throw appError('PREREQUISITE_NOT_MET', '当前城池不是矿场');
        }
        const sequence = Math.max(1, Math.floor(num(profile, 'mined_count')) + 1);
        const gatherSeconds = teamfightMineGatherSeconds(
          rowsOf(catalog, 'teamfight_mines'),
          sequence,
        );
        if (gatherSeconds <= 0) throw appError('INTERNAL_ERROR', '团战矿场配置缺少采集时间');
        const completesAt = season.now + gatherSeconds * 1000;
        await dbQuery(
          tx,
          `UPDATE p9_wp13_teamfight_profiles
           SET status = 4, status_until = ?, updated_at = ?
           WHERE player_id = ? AND season_key = ?`,
          [completesAt, season.now, playerId, season.seasonKey],
        );
        await writeTeamfightAction(
          tx,
          actionId,
          playerId,
          season.seasonKey,
          input.command,
          targetCityId,
          { gatherSeconds, completesAt, sequence },
          season.now,
        );
        return `开始在矿场采集，${gatherSeconds} 秒后完成`;
      }
      if (input.command === WP13_TEAMFIGHT_COMMAND_SMITH) {
        if (targetCityId !== stationCityId) throw appError('PREREQUISITE_NOT_MET', '只能在当前驻地锻造');
        if (teamfightCityType(targetTemplate) !== WP13_TEAMFIGHT_CITY_TYPE.SMITH) {
          throw appError('PREREQUISITE_NOT_MET', '当前城池不是铁匠铺');
        }
        const minedCount = Math.max(0, Math.floor(num(profile, 'mined_count')));
        if (minedCount <= 0) throw appError('PREREQUISITE_NOT_MET', '暂无可锻造的矿材');
        const resourceGained = teamfightMinedResource(minedCount);
        await dbQuery(
          tx,
          `UPDATE p9_wp13_teamfight_side_stats
           SET resource = resource + ?, updated_at = ?
           WHERE season_key = ? AND side = ?`,
          [resourceGained, season.now, season.seasonKey, side],
        );
        await dbQuery(
          tx,
          `UPDATE p9_wp13_teamfight_profiles
           SET mined_count = 0, updated_at = ?
           WHERE player_id = ? AND season_key = ?`,
          [season.now, playerId, season.seasonKey],
        );
        await writeTeamfightAction(
          tx,
          actionId,
          playerId,
          season.seasonKey,
          input.command,
          targetCityId,
          { resourceGained, minedCount },
          season.now,
        );
        return `锻造完成，为阵营贡献 ${resourceGained} 点资源`;
      }
      throw appError('VALIDATION_ERROR', '不支持的团战指令');
    })();

    const updatedProfile = await settleTeamfightProfile(tx, ctx, season, playerId);
    const state = await buildTeamfightStateTx(tx, season, updatedProfile);
    const actionRows = await dbQuery(
      tx,
      'SELECT * FROM p9_wp13_teamfight_actions WHERE id = ? LIMIT 1',
      [actionId],
    );
    const base: Wp13TeamfightCommandResponse = {
      command: input.command,
      seasonKey: season.seasonKey,
      message,
      state,
    };
    if (input.command === WP13_TEAMFIGHT_COMMAND_MOVE) {
      return {
        ...base,
        moved: {
          fromCityId: stationCityId,
          toCityId: targetCityId,
          moveSeconds: Math.max(1, Math.ceil((num(updatedProfile, 'move_arrive_at') - season.now) / 1000)),
          arriveAt: Math.floor(num(updatedProfile, 'move_arrive_at')),
        },
      };
    }
    if (input.command === WP13_TEAMFIGHT_COMMAND_ATTACK) {
      const detail = parseStoredJson(z.record(z.string(), z.unknown()), str(actionRows[0], 'detail_json', '{}'), 'teamfight action');
      const replayMatch = await findWp13ReplayByStageId(tx, playerId, `wp13_teamfight:${actionId}`);
      if (!replayMatch) throw appError('INTERNAL_ERROR', '团战战报未落库');
      return {
        ...base,
        battle: {
          cityId: targetCityId,
          opponentPlayerId:
            detail.opponentPlayerId === null || detail.opponentPlayerId === undefined
              ? null
              : String(detail.opponentPlayerId),
          won: boolValue(detail.won),
          seed: Math.max(0, Math.floor(Number(detail.seed ?? 0))),
          battleReport: replayMatch.report,
          replayId: replayMatch.id,
          garrisonRemaining: Math.max(0, Math.floor(Number(detail.garrisonRemaining ?? 0))),
          pointGained: 0,
        },
      };
    }
    if (input.command === WP13_TEAMFIGHT_COMMAND_OCCUPY) {
      return {
        ...base,
        occupy: {
          cityId: targetCityId,
          completesAt: Math.floor(num(updatedProfile, 'status_until')),
          seconds: WP13_TEAMFIGHT_OCCUPY_SECONDS,
        },
      };
    }
    if (input.command === WP13_TEAMFIGHT_COMMAND_MINE) {
      return {
        ...base,
        mine: {
          cityId: targetCityId,
          gatherSeconds: Math.max(1, Math.ceil((num(updatedProfile, 'status_until') - season.now) / 1000)),
          completesAt: Math.floor(num(updatedProfile, 'status_until')),
          sequence: Math.max(1, Math.floor(num(profile, 'mined_count')) + 1),
        },
      };
    }
    if (input.command === WP13_TEAMFIGHT_COMMAND_SMITH) {
      const detail = parseStoredJson(z.record(z.string(), z.unknown()), str(actionRows[0], 'detail_json', '{}'), 'teamfight action');
      return {
        ...base,
        smith: {
          cityId: targetCityId,
          resourceGained: Math.max(0, Math.floor(Number(detail.resourceGained ?? 0))),
          sideResource:
            side === WP13_TEAMFIGHT_RED_SIDE
              ? state.sideStats?.redResource ?? 0
              : state.sideStats?.blueResource ?? 0,
        },
      };
    }
    return base;
  });
}

export async function buyTeamfightShopItem(
  ctx: AppContext,
  playerId: string,
  input: Wp13TeamfightShopBuyRequest,
): Promise<Wp13TeamfightShopBuyResponse> {
  await ensureTeamfightRuntimeSchema(ctx.db);
  await ensureWave7CompetePointsShopSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const season = teamfightContext(ctx, catalog, ctx.now());
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    await ensureTeamfightSeason(tx, season);
    const profile = await settleTeamfightProfile(tx, ctx, season, playerId);
    const shopRow = rowsOf(catalog, 'teamfight_shops').find(
      (row) => Math.floor(num(row, 'id')) === input.itemId,
    );
    if (!shopRow) throw appError('NOT_FOUND', '团战商店商品不存在');
    const costHonorPoint = Math.max(0, Math.floor(num(shopRow, 'cost_honor_point')));
    const expectedReward = resolveOriginalTreasureReward(
      Math.floor(num(shopRow, 'item_treasure_type')),
      Math.floor(num(shopRow, 'item_param1')),
    );
    if (!expectedReward) throw appError('INTERNAL_ERROR', '团战商店奖励类型尚未映射');
    const claimKey = input.requestId ? `teamfight-shop:${input.requestId}` : null;
    if (claimKey) {
      const existingRows = await dbQuery(
        tx,
        `SELECT rewards_json FROM p9_wp13_claim_ledger
         WHERE player_id = ? AND claim_type = ? AND claim_key = ? LIMIT 1`,
        [playerId, 'teamfight_shop', claimKey],
      );
      if (existingRows[0]) {
        const rewards = parseRewards(str(existingRows[0], 'rewards_json', '[]'));
        const sameItem =
          rewards.length === 1 &&
          rewards[0]?.type === expectedReward.type &&
          rewards[0]?.amount === expectedReward.amount &&
          rewards[0]?.itemId === expectedReward.itemId &&
          rewards[0]?.currencyId === expectedReward.currencyId;
        if (!sameItem) {
          throw appError('CONFLICT', '该请求编号已用于兑换其他商品');
        }
        const balance = await repos.wp7.currencies.get(playerId, 'honor_point');
        const playerState = await settle(repos, ctx.tables, playerId, season.now);
        const state = await buildTeamfightStateTx(tx, season, profile);
        return {
          operate: 'OK',
          itemId: input.itemId,
          costHonorPoint,
          honorPointConsumed: costHonorPoint,
          honorPointBalance: balance,
          rewards,
          playerState,
          state,
        };
      }
    }
    const spent = await repos.wp7.currencies.trySpend(playerId, 'honor_point', costHonorPoint, season.now);
    if (!spent) {
      const balance = await repos.wp7.currencies.get(playerId, 'honor_point');
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `荣誉点不足（需要 ${costHonorPoint}，当前 ${balance}）`,
      );
    }
    const rewards = await applyRewards(repos, ctx.tables, playerId, [expectedReward], season.now);
    if (claimKey) {
      await insertClaimLedger(tx, playerId, 'teamfight_shop', claimKey, rewards, season.now);
    }
    const balance = await repos.wp7.currencies.get(playerId, 'honor_point');
    const playerState = await settle(repos, ctx.tables, playerId, season.now);
    const state = await buildTeamfightStateTx(tx, season, profile);
    return {
      operate: 'OK',
      itemId: input.itemId,
      costHonorPoint,
      honorPointConsumed: costHonorPoint,
      honorPointBalance: balance,
      rewards,
      playerState,
      state,
    };
  });
}

function craftSupportBonusRows(catalog: Wp13Catalog): Array<{
  id: number;
  type: number;
  level: number;
  turn: number;
  bonus: number;
  diamond: number;
}> {
  return rowsOf(catalog, 'craft_support_bonuss')
    .filter((row) => num(row, 'id') > 0)
    .sort((a, b) => num(a, 'id') - num(b, 'id'))
    .map((row) => ({
      id: Math.floor(num(row, 'id')),
      type: Math.floor(num(row, 'type')),
      level: num(row, 'level'),
      turn: Math.max(0, Math.floor(num(row, 'turn', 0))),
      bonus: num(row, 'bonus'),
      diamond: num(row, 'diamond'),
    }));
}

function normalCraftTimeRow(catalog?: Wp13Catalog): Row | null {
  if (!catalog) return null;
  const rows = rowsOf(catalog, 'craft_times');
  return (
    rows.find((row) => Math.floor(num(row, 'id')) === 2) ??
    rows.find((row) => str(row, 'name') === 'normal') ??
    rows[0] ??
    null
  );
}

async function ensureCraftSeasonTx(
  tx: DbExecutor,
  seasonKey: string,
  now: number,
  catalog?: Wp13Catalog,
): Promise<void> {
  const timeRow = normalCraftTimeRow(catalog);
  const currentStage = resolveCraftSchedule(now, timeRow);
  for (const matchType of WP13_CRAFT_SUPPORT_MATCH_TYPES) {
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_craft_contexts
        (season_key, match_type, status, turn, round, idcraft, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT (season_key, match_type) DO NOTHING`,
      [seasonKey, matchType, currentStage.status, currentStage.turn, currentStage.round, now],
    );
    const existingRows = await dbQuery(
      tx,
      `SELECT updated_at FROM p9_wp13_craft_contexts
       WHERE season_key = ? AND match_type = ?`,
      [seasonKey, matchType],
    );
    const existing = existingRows[0];
    if (existing) {
      const updatedAt = Math.max(0, Math.floor(num(existing, 'updated_at', now)));
      if (now > updatedAt) {
        const previousStage = resolveCraftSchedule(updatedAt, timeRow);
        if (
          previousStage.status !== currentStage.status ||
          previousStage.turn !== currentStage.turn ||
          previousStage.round !== currentStage.round
        ) {
          await dbQuery(
            tx,
            `UPDATE p9_wp13_craft_contexts
             SET status = ?, turn = ?, round = ?, updated_at = ?
             WHERE season_key = ? AND match_type = ?`,
            [currentStage.status, currentStage.turn, currentStage.round, now, seasonKey, matchType],
          );
        }
      }
    }
  }
}

async function craftContextRowTx(
  tx: DbExecutor,
  seasonKey: string,
  matchType: Wp13CraftSupportMatchType,
): Promise<Row> {
  const rows = await dbQuery(
    tx,
    `SELECT status, turn, round, idcraft
     FROM p9_wp13_craft_contexts
     WHERE season_key = ? AND match_type = ?`,
    [seasonKey, matchType],
  );
  const row = rows[0];
  if (!row) throw appError('INTERNAL_ERROR', '争霸赛赛程状态未初始化');
  return row;
}

export async function signCraft(
  ctx: AppContext,
  playerId: string,
  input: Wp13CraftSignupRequest,
): Promise<Wp13CraftSignupResponse> {
  await ensureCraftRuntimeSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = teamfightSeasonKey(now);
  const matchType: Wp13CraftSupportMatchType = input.matchType;
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settle(repos, ctx.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (player.level < WP13_CRAFT_SIGN_MIN_LEVEL) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `争霸赛报名需达到 ${WP13_CRAFT_SIGN_MIN_LEVEL} 级`,
      );
    }
    await ensureCraftSeasonTx(tx, seasonKey, now, catalog);
    const context = await craftContextRowTx(tx, seasonKey, matchType);
    const status = Math.max(1, Math.floor(num(context, 'status', 6)));
    if (!isCraftSignOpen(status)) {
      throw appError('PREREQUISITE_NOT_MET', '当前争霸赛阶段暂未开放报名');
    }
    const existingRows = await dbQuery(
      tx,
      `SELECT season_key, match_type, player_id, battle_score, battle_initiative,
              general_count, formation_json, request_id, signed_at, legion_at, updated_at
       FROM p9_wp13_craft_signups
       WHERE season_key = ? AND match_type = ? AND player_id = ?`,
      [seasonKey, matchType, playerId],
    );
    const existing = existingRows[0];
    if (existing) {
      const priorRequestId = existing['request_id'];
      if (
        input.requestId &&
        typeof priorRequestId === 'string' &&
        priorRequestId === input.requestId
      ) {
        const state = await buildCraftStateTx(tx, ctx, catalog, playerId, now);
        return {
          operate: 'OK',
          signed: true,
          seasonKey,
          signup: craftSignupRecordView(existing),
          state,
        };
      }
      throw appError('CONFLICT', '本季该争霸赛已报名');
    }
    const snapshot = await craftLegionSnapshot(repos, ctx.tables, playerId);
    try {
      await dbQuery(
        tx,
        `INSERT INTO p9_wp13_craft_signups
          (season_key, match_type, player_id, battle_score, battle_initiative,
           general_count, formation_json, request_id, signed_at, legion_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          seasonKey,
          matchType,
          playerId,
          snapshot.battleScore,
          snapshot.battleInitiative,
          snapshot.generalCount,
          snapshot.formationJson,
          input.requestId ?? null,
          now,
          now,
          now,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw appError('CONFLICT', '本季该争霸赛已报名');
      throw error;
    }
    const inserted = (await craftSignupRowsTx(tx, seasonKey, playerId)).find(
      (row) => Math.floor(num(row, 'match_type')) === matchType,
    );
    if (!inserted) throw appError('INTERNAL_ERROR', '争霸赛报名记录写入失败');
    const state = await buildCraftStateTx(tx, ctx, catalog, playerId, now);
    return {
      operate: 'OK',
      signed: true,
      seasonKey,
      signup: craftSignupRecordView(inserted),
      state,
    };
  });
}

export async function saveCraftLegion(
  ctx: AppContext,
  playerId: string,
  input: Wp13CraftLegionSaveRequest,
): Promise<Wp13CraftLegionSaveResponse> {
  await ensureCraftRuntimeSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  const seasonKey = teamfightSeasonKey(now);
  const matchType: Wp13CraftSupportMatchType = input.matchType;
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settle(repos, ctx.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    await ensureCraftSeasonTx(tx, seasonKey, now, catalog);
    const context = await craftContextRowTx(tx, seasonKey, matchType);
    const status = Math.max(1, Math.floor(num(context, 'status', 6)));
    if (!canSaveCraftLegion(status)) {
      throw appError('PREREQUISITE_NOT_MET', '当前争霸赛阶段无法保存阵容');
    }
    const existingRows = await dbQuery(
      tx,
      `SELECT season_key, match_type, player_id, battle_score, battle_initiative,
              general_count, formation_json, request_id, signed_at, legion_at, updated_at
       FROM p9_wp13_craft_signups
       WHERE season_key = ? AND match_type = ? AND player_id = ?`,
      [seasonKey, matchType, playerId],
    );
    if (!existingRows[0]) {
      throw appError('PREREQUISITE_NOT_MET', '请先报名本季争霸赛');
    }
    const snapshot = await craftLegionSnapshot(repos, ctx.tables, playerId);
    await dbQuery(
      tx,
      `UPDATE p9_wp13_craft_signups
       SET battle_score = ?, battle_initiative = ?, general_count = ?,
           formation_json = ?, legion_at = ?, updated_at = ?
       WHERE season_key = ? AND match_type = ? AND player_id = ?`,
      [
        snapshot.battleScore,
        snapshot.battleInitiative,
        snapshot.generalCount,
        snapshot.formationJson,
        now,
        now,
        seasonKey,
        matchType,
        playerId,
      ],
    );
    const updated = (await craftSignupRowsTx(tx, seasonKey, playerId)).find(
      (row) => Math.floor(num(row, 'match_type')) === matchType,
    );
    if (!updated) throw appError('INTERNAL_ERROR', '争霸赛阵容保存失败');
    const state = await buildCraftStateTx(tx, ctx, catalog, playerId, now);
    return {
      operate: 'OK',
      saved: true,
      seasonKey,
      signup: craftSignupRecordView(updated),
      state,
    };
  });
}

function craftSupportRecordView(row: Row): Wp13CraftSupportRecord {
  const matchType = Math.floor(num(row, 'match_type', 1));
  if (!isCraftSupportMatchType(matchType)) {
    throw appError('INTERNAL_ERROR', '争霸赛助威记录包含未知模式');
  }
  const moneyBonus = Math.max(0, Math.floor(num(row, 'money_bonus')));
  return {
    id: str(row, 'id'),
    targetPlayerId: str(row, 'target_player_id'),
    targetName: str(row, 'target_name'),
    matchType,
    craftType: Math.max(1, Math.floor(num(row, 'craft_type', 1))),
    turn: Math.max(0, Math.floor(num(row, 'turn'))),
    battleStatus: Math.max(1, Math.floor(num(row, 'battle_status', 6))),
    moneyBonus,
    diamondBonus: Math.max(0, Math.floor(num(row, 'diamond_bonus'))),
    bonusRate: moneyBonus / 10_000,
    supportedAt: Math.max(0, Math.floor(num(row, 'created_at'))),
  };
}

function parseCraftFormation(raw: unknown): Array<{ slot: number; heroId: string }> {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return [];
      const slot = Number((entry as { slot?: unknown }).slot);
      const heroId = (entry as { heroId?: unknown }).heroId;
      if (!Number.isInteger(slot) || slot < 0 || slot > 7 || typeof heroId !== 'string' || !heroId) {
        return [];
      }
      return [{ slot, heroId }];
    })
    .sort((a, b) => a.slot - b.slot || a.heroId.localeCompare(b.heroId));
}

function craftSignupRecordView(row: Row): Wp13CraftSignupRecord {
  const matchType = Math.floor(num(row, 'match_type', 1));
  if (!isCraftSupportMatchType(matchType)) {
    throw appError('INTERNAL_ERROR', '争霸赛报名记录包含未知模式');
  }
  const legionRaw = row['legion_at'];
  return {
    matchType,
    battleScore: Math.max(0, Math.floor(num(row, 'battle_score'))),
    battleInitiative: Math.max(0, Math.floor(num(row, 'battle_initiative'))),
    generalCount: Math.max(0, Math.floor(num(row, 'general_count'))),
    signedAt: Math.max(0, Math.floor(num(row, 'signed_at'))),
    legionAt:
      legionRaw === null || legionRaw === undefined
        ? null
        : Math.max(0, Math.floor(num(row, 'legion_at'))),
    formation: parseCraftFormation(row['formation_json'] ?? []),
  };
}

async function craftSignupRowsTx(
  tx: DbExecutor,
  seasonKey: string,
  playerId?: string,
): Promise<Row[]> {
  if (playerId) {
    return dbQuery(
      tx,
      `SELECT season_key, match_type, player_id, battle_score, battle_initiative,
              general_count, formation_json, request_id, signed_at, legion_at, updated_at
       FROM p9_wp13_craft_signups
       WHERE season_key = ? AND player_id = ?
       ORDER BY match_type`,
      [seasonKey, playerId],
    );
  }
  return dbQuery(
    tx,
    `SELECT season_key, match_type, player_id, battle_score, battle_initiative,
            general_count, formation_json, request_id, signed_at, legion_at, updated_at
     FROM p9_wp13_craft_signups
     WHERE season_key = ?
     ORDER BY match_type, battle_score DESC, player_id`,
    [seasonKey],
  );
}

async function craftLegionSnapshot(
  repos: Repositories,
  tables: AppContext['tables'],
  playerId: string,
): Promise<{
  battleScore: number;
  battleInitiative: number;
  generalCount: number;
  formationJson: string;
}> {
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const battleContext = await loadPlayerBattleContext(repos, tables, playerId, techSpirit);
  const formation = battleContext.units
    .map((unit) => ({ slot: unit.slot, heroId: unit.id }))
    .sort((a, b) => a.slot - b.slot || a.heroId.localeCompare(b.heroId));
  return {
    battleScore: Math.max(0, Math.floor(battleContext.roster.combatPower)),
    battleInitiative: Math.max(
      0,
      Math.floor(battleContext.units.reduce((total, unit) => total + unit.speed, 0)),
    ),
    generalCount: formation.length,
    formationJson: JSON.stringify(formation),
  };
}

async function buildCraftStateTx(
  tx: DbExecutor,
  ctx: AppContext,
  catalog: Wp13Catalog,
  playerId: string | null,
  now: number,
): Promise<Wp13CraftStateResponse> {
  const seasonKey = teamfightSeasonKey(now);
  await ensureCraftSeasonTx(tx, seasonKey, now, catalog);
  const contextRows = await dbQuery(
    tx,
    `SELECT season_key, match_type, status, turn, round, idcraft, updated_at
     FROM p9_wp13_craft_contexts
     WHERE season_key = ?
     ORDER BY match_type`,
    [seasonKey],
  );
  const supportRows = await dbQuery(
    tx,
    `SELECT id, season_key, match_type, player_id, target_player_id, target_name,
            craft_type, turn, battle_status, money_bonus, diamond_bonus, idcraft, created_at
     FROM p9_wp13_craft_supports
     WHERE season_key = ?
     ORDER BY created_at DESC, id DESC`,
    [seasonKey],
  );
  const signupRows = await craftSignupRowsTx(tx, seasonKey, playerId ?? undefined);
  const repos = createRepositories(tx);
  const player = playerId ? await repos.players.findById(playerId) : null;
  const playerLevel = Math.max(1, player?.level ?? 1);
  const supportBonuses = craftSupportBonusRows(catalog);
  const contexts: NonNullable<Wp13CraftStateResponse['contexts']> = contextRows.flatMap((row) => {
    const matchType = Math.floor(num(row, 'match_type'));
    if (!isCraftSupportMatchType(matchType)) return [];
    const status = Math.max(1, Math.floor(num(row, 'status', 6)));
    const turn = Math.max(0, Math.floor(num(row, 'turn')));
    const round = Math.max(0, Math.floor(num(row, 'round')));
    const craftType = craftSupportCraftType(matchType, status);
    const selected =
      craftType === null
        ? null
        : selectCraftSupportBonus(supportBonuses, matchType, status, turn, playerLevel);
    return [
      {
        matchType,
        status,
        turn,
        round,
        craftType,
        bonusId: selected?.id ?? null,
        bonus: selected?.bonus ?? 0,
        diamondBonus: selected?.diamond ?? 0,
        bonusRate: (selected?.bonus ?? 0) / 10_000,
        canSupport:
          craftType !== null && round === 0 && turn <= 4 && selected !== null && player !== null,
      },
    ];
  });
  const mySupports = supportRows
    .filter((row) => playerId !== null && str(row, 'player_id') === playerId)
    .map(craftSupportRecordView);
  const rankGroups = new Map<
    string,
    { matchType: Wp13CraftSupportMatchType; playerId: string; name: string; totalBonus: number; count: number }
  >();
  for (const row of supportRows) {
    const matchType = Math.floor(num(row, 'match_type'));
    if (!isCraftSupportMatchType(matchType)) continue;
    const targetId = str(row, 'target_player_id');
    const key = `${matchType}:${targetId}`;
    const existing = rankGroups.get(key);
    const bonus = Math.max(0, Math.floor(num(row, 'money_bonus')));
    if (existing) {
      existing.totalBonus += bonus;
      existing.count += 1;
      existing.name = str(row, 'target_name', existing.name);
    } else {
      rankGroups.set(key, {
        matchType,
        playerId: targetId,
        name: str(row, 'target_name'),
        totalBonus: bonus,
        count: 1,
      });
    }
  }
  const supportRank: NonNullable<Wp13CraftStateResponse['supportRank']> = [];
  for (const matchType of WP13_CRAFT_SUPPORT_MATCH_TYPES) {
    const group = [...rankGroups.values()]
      .filter((entry) => entry.matchType === matchType)
      .sort((a, b) => b.totalBonus - a.totalBonus || a.playerId.localeCompare(b.playerId));
    group.forEach((entry, index) => {
      supportRank.push({
        matchType,
        rank: index + 1,
        playerId: entry.playerId,
        name: entry.name,
        totalBonus: entry.totalBonus,
        bonusRate: entry.totalBonus / 10_000,
        supportCount: entry.count,
      });
    });
  }
  return {
    times: rowsOf(catalog, 'craft_times')
      .filter((row) => num(row, 'id') > 0)
      .sort((a, b) => num(a, 'id') - num(b, 'id'))
      .map((row) => ({
        id: Math.floor(num(row, 'id')),
        name: str(row, 'name'),
        signTime: Math.max(0, Math.floor(num(row, 'lsign_time'))),
        signOverTime: Math.max(0, Math.floor(num(row, 'lsign_time_over'))),
        trialTime: Math.max(0, Math.floor(num(row, 'ltrial_time'))),
        knockoutTime: Math.max(0, Math.floor(num(row, 'lknockout_time'))),
      })),
    bets: rowsOf(catalog, 'craftworld_bets')
      .filter((row) => num(row, 'id') > 0)
      .sort((a, b) => num(a, 'id') - num(b, 'id'))
      .map((row) => ({
        id: Math.floor(num(row, 'id')),
        betType: Math.max(0, Math.floor(num(row, 'bet_type'))),
        choiceCount: Math.max(1, Math.floor(num(row, 'choicenum', 1))),
        openDay: Math.max(0, Math.floor(num(row, 'openday'))),
      })),
    supportBonuses,
    shopItemCount: rowsOf(catalog, 'hero_shops').length,
    craftGeneralCount: rowsOf(catalog, 'craft_generals').length,
    seasonKey,
    contexts,
    mySupports,
    supportRank,
    signups: playerId ? signupRows.map(craftSignupRecordView) : [],
  };
}

export async function getCraftState(
  ctx: AppContext,
  playerId?: string,
): Promise<Wp13CraftStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  await ensureCraftRuntimeSchema(ctx.db);
  return ctx.db.withTransaction(async (tx) =>
    buildCraftStateTx(tx, ctx, catalog, playerId ?? null, now),
  );
}

export async function supportCraftPlayer(
  ctx: AppContext,
  playerId: string,
  input: Wp13CraftSupportRequest,
): Promise<Wp13CraftSupportResponse> {
  await ensureCraftRuntimeSchema(ctx.db);
  const catalog = await loadWp13Catalog(ctx);
  // ref: PHASE-7-TASK-LIST.md L5273-5275 / L5365：不改本函数签名与返回字段，消费竞猜种子的助威门槛与阶段关闭文案
  const betSeed = await loadCraftBetSeed(ctx.tables.dir).catch(() => null);
  const now = ctx.now();
  const seasonKey = teamfightSeasonKey(now);
  const matchType: Wp13CraftSupportMatchType = input.matchType ?? 1;
  const bonusRows = craftSupportBonusRows(catalog);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const minSupportLevel = betSeed?.rules.supportMinPlayerLevel ?? 1;
    if (player.level < minSupportLevel) {
      throw appError('PREREQUISITE_NOT_MET', `需要主公达到 Lv.${minSupportLevel} 解锁争霸助威`, {
        requiredLevel: minSupportLevel,
        currentLevel: player.level,
        feature: 'craft',
      });
    }
    if (input.targetPlayerId === playerId) {
      throw appError('VALIDATION_ERROR', '不能给自己助威');
    }
    const target = await repos.players.findById(input.targetPlayerId);
    if (!target) throw appError('NOT_FOUND', '被助威玩家不存在');
    await ensureCraftSeasonTx(tx, seasonKey, now, catalog);
    const contextRows = await dbQuery(
      tx,
      `SELECT status, turn, round, idcraft
       FROM p9_wp13_craft_contexts
       WHERE season_key = ? AND match_type = ?`,
      [seasonKey, matchType],
    );
    const context = contextRows[0];
    if (!context) throw appError('INTERNAL_ERROR', '争霸赛赛程状态未初始化');
    const status = Math.max(1, Math.floor(num(context, 'status', 6)));
    const turn = Math.max(0, Math.floor(num(context, 'turn')));
    const round = Math.max(0, Math.floor(num(context, 'round')));
    const craftType = craftSupportCraftType(matchType, status);
    if (craftType === null || round !== 0 || turn < 0 || turn > 4) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        betSeed?.texts.supportClosed ?? '当前争霸赛阶段暂未开放助威',
      );
    }
    const bonus = selectCraftSupportBonus(
      bonusRows,
      matchType,
      status,
      turn,
      Math.max(1, player.level),
    );
    if (!bonus) throw appError('PREREQUISITE_NOT_MET', '当前等级没有可用的助威加成');
    const supportId = `support:${playerId}:${input.requestId ?? randomUUID()}`;
    const priorRows = await dbQuery(
      tx,
      `SELECT id, season_key, match_type, player_id, target_player_id, target_name,
              craft_type, turn, battle_status, money_bonus, diamond_bonus, idcraft, created_at
       FROM p9_wp13_craft_supports WHERE id = ?`,
      [supportId],
    );
    const prior = priorRows[0];
    if (prior) {
      if (
        str(prior, 'player_id') !== playerId ||
        str(prior, 'target_player_id') !== input.targetPlayerId ||
        Math.floor(num(prior, 'match_type')) !== matchType
      ) {
        throw appError('CONFLICT', '助威请求编号已被占用或参数不一致');
      }
      const state = await buildCraftStateTx(tx, ctx, catalog, playerId, now);
      return { operate: 'OK', support: craftSupportRecordView(prior), state };
    }
    const sameTurn = await dbQuery(
      tx,
      `SELECT id FROM p9_wp13_craft_supports
       WHERE season_key = ? AND match_type = ? AND player_id = ? AND turn = ?`,
      [seasonKey, matchType, playerId, turn],
    );
    if (sameTurn[0]) throw appError('CONFLICT', '本回合已助威，不能重复支持');
    try {
      await dbQuery(
        tx,
        `INSERT INTO p9_wp13_craft_supports
          (id, season_key, match_type, player_id, target_player_id, target_name,
           craft_type, turn, battle_status, money_bonus, diamond_bonus, idcraft, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          supportId,
          seasonKey,
          matchType,
          playerId,
          target.id,
          target.name,
          craftType,
          turn,
          status,
          bonus.bonus,
          bonus.diamond,
          Math.max(1, Math.floor(num(context, 'idcraft', 1))),
          now,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw appError('CONFLICT', '本回合已助威，不能重复支持');
      throw error;
    }
    const insertedRows = await dbQuery(
      tx,
      `SELECT id, season_key, match_type, player_id, target_player_id, target_name,
              craft_type, turn, battle_status, money_bonus, diamond_bonus, idcraft, created_at
       FROM p9_wp13_craft_supports WHERE id = ?`,
      [supportId],
    );
    const inserted = insertedRows[0];
    if (!inserted) throw appError('INTERNAL_ERROR', '争霸赛助威记录写入失败');
    const state = await buildCraftStateTx(tx, ctx, catalog, playerId, now);
    return { operate: 'OK', support: craftSupportRecordView(inserted), state };
  });
}

/* --------------------------- 神将榜 / 封神榜投影 ------------------------- */

async function buildArenaStateTx(
  tx: DbExecutor,
  ctx: AppContext,
  catalog: Wp13Catalog,
  playerId: string,
  now: number,
): Promise<Wp13ArenaStateResponse> {
  const repos = createRepositories(tx);
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const mine = await ensurePlayerEntry(repos, ctx.tables, player, now);
  const playerRows = await dbQuery(
    tx,
    `SELECT ar.player_id, ar.rank, ar.combat_power, ar.updated_at, p.name, p.level
     FROM arena_rankings ar JOIN players p ON p.id = ar.player_id
     ORDER BY ar.rank ASC LIMIT 100`,
  );
  const npcRankRows = await dbQuery(
    tx,
    'SELECT npc_id, rank, updated_at FROM arena_npc_ranks ORDER BY rank ASC',
  );
  const npcConfig = new Map(
    ctx.tables.gameConfig.arena.npcMirrors.map((npc) => [npc.id, npc]),
  );
  const entries: Wp13ArenaEntry[] = [];
  for (const row of playerRows) {
    entries.push({
      rank: Math.max(1, Math.floor(num(row, 'rank', 1))),
      kind: 'PLAYER',
      id: str(row, 'player_id'),
      name: str(row, 'name', '无名'),
      level: Math.max(1, Math.floor(num(row, 'level', 1))),
      combatPower: Math.max(0, Math.floor(num(row, 'combat_power'))),
      updatedAt: Math.max(0, Math.floor(num(row, 'updated_at'))),
    });
  }
  for (const row of npcRankRows) {
    const npc = npcConfig.get(str(row, 'npc_id'));
    if (!npc) continue;
    entries.push({
      rank: Math.max(1, Math.floor(num(row, 'rank', 1))),
      kind: 'NPC',
      id: npc.id,
      name: npc.name,
      level: npc.level,
      combatPower: 0,
      updatedAt: Math.max(0, Math.floor(num(row, 'updated_at'))),
    });
  }
  entries.sort((a, b) => a.rank - b.rank || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
  const myRank = Math.max(1, Math.floor(mine.rank));
  let myEntry = entries.find((entry) => entry.kind === 'PLAYER' && entry.id === playerId);
  if (!myEntry) {
    myEntry = {
      rank: myRank,
      kind: 'PLAYER',
      id: playerId,
      name: player.name,
      level: player.level,
      combatPower: Math.max(0, Math.floor(mine.combatPower)),
      updatedAt: Math.max(0, Math.floor(mine.updatedAt)),
    };
  }
  const limitedEntries = entries.slice(0, 100);
  if (!limitedEntries.some((entry) => entry.kind === 'PLAYER' && entry.id === playerId)) {
    limitedEntries.push(myEntry);
  }
  const seasonKey = arenaSeasonKey(now);
  const claims = await dbQuery(
    tx,
    `SELECT claim_key FROM p9_wp13_claim_ledger
     WHERE player_id = ? AND claim_type = 'arena_chest' AND claim_key LIKE ?`,
    [playerId, `${seasonKey}:%`],
  );
  const claimedSet = new Set(claims.map((row) => str(row, 'claim_key')));
  const boxRows = rowsOf(catalog, 'arena_bonuss')
    .filter((row) => num(row, 'id') > 0 && num(row, 'level_min') > 0 && num(row, 'level_max') > 0)
    .sort((a, b) => num(a, 'level_min') - num(b, 'level_min'));
  const chests: Wp13ArenaChest[] = boxRows.map((row) => {
    const tierId = Math.floor(num(row, 'id'));
    const minRank = Math.max(1, Math.floor(num(row, 'level_min')));
    const maxRank = Math.max(minRank, Math.floor(num(row, 'level_max')));
    const isCurrentTier = myRank >= minRank && myRank <= maxRank;
    const claimKey = `${seasonKey}:${tierId}`;
    const claimed = claimedSet.has(claimKey);
    return {
      tierId,
      name: str(row, 'name', `宝箱${tierId}`),
      minRank,
      maxRank,
      rewards: arenaChestRewards(row),
      isCurrentTier,
      claimable: isCurrentTier && !claimed,
      claimed,
    };
  });
  const defaultBox = rowsOf(catalog, 'arena_bonuss').find(
    (row) => num(row, 'id') <= 0 && num(row, 'money_max') > 0,
  );
  if (defaultBox) {
    const maxTierId = chests.reduce((max, chest) => Math.max(max, chest.tierId), 0);
    const maxRank = chests.reduce((max, chest) => Math.max(max, chest.maxRank), 0);
    chests.push({
      tierId: maxTierId + 1,
      name: '保底宝箱',
      minRank: maxRank + 1,
      maxRank: 999_999_999,
      rewards: arenaChestRewards(defaultBox),
      isCurrentTier: false,
      claimable: false,
      claimed: false,
    });
  }
  const currentChest = chests.find((chest) => chest.isCurrentTier) ?? null;
  const costs = rowsOf(catalog, 'buy_challenge_gold_costs')
    .filter((row) => num(row, 'times') > 0)
    .sort((a, b) => num(a, 'times') - num(b, 'times'))
    .map((row) => ({
      times: Math.max(1, Math.floor(num(row, 'times'))),
      gold: Math.max(1, Math.floor(num(row, 'gold'))),
    }));
  return {
    seasonKey,
    myRank,
    myEntry: { ...myEntry, rank: myRank },
    entries: limitedEntries,
    chests,
    currentChest,
    buyChallengeCosts: costs,
    cooldownCost: arenaChallengeCooldownCost(rowsOf(catalog, 'cooldowns')),
  };
}

export async function getArenaState(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13ArenaStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction((tx) =>
    buildArenaStateTx(tx, ctx, catalog, playerId, now),
  );
}

export async function claimArenaChest(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13ArenaChestClaimResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const before = await buildArenaStateTx(tx, ctx, catalog, playerId, now);
    const current = before.currentChest;
    if (!current) throw appError('PREREQUISITE_NOT_MET', '当前排名没有对应宝箱');
    if (current.claimed) throw appError('CONFLICT', '本月神将榜宝箱已领取');
    const tier = arenaChestTierForRank(before.myRank, rowsOf(catalog, 'arena_bonuss'));
    const claimKey = `${before.seasonKey}:${tier.tierId}`;
    const granted = await grantClaim(
      tx,
      ctx,
      playerId,
      'arena_chest',
      claimKey,
      arenaChestRewards(tier.row),
      now,
    );
    const state = await buildArenaStateTx(tx, ctx, catalog, playerId, now);
    return {
      claimKey,
      tierId: tier.tierId,
      rewards: granted.rewards,
      playerState: granted.playerState,
      state,
    };
  });
}

export async function getGodListSummary(
  ctx: AppContext,
): Promise<Wp13GodListSummaryResponse> {
  const catalog = await loadWp13Catalog(ctx);
  const slotTemplates = rowsOf(catalog, 'god_list_slot_templates');
  return {
    slotTemplateCount: slotTemplates.length,
    slotUpgradeCount: rowsOf(catalog, 'god_list_slot_upgrades').length,
    slotGeneralCount: rowsOf(catalog, 'god_list_slot_generals').length,
    elementCount: rowsOf(catalog, 'god_list_element_templates').length,
    achievementCount: rowsOf(catalog, 'god_list_chengjius').length,
    framePositionCount: rowsOf(catalog, 'god_list_frame_positions').length,
    linePositionCount: rowsOf(catalog, 'god_list_line_positions').length,
    slots: projectGodListSlots(slotTemplates),
  };
}
