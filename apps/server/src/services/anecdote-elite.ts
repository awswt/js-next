/**
 * Wave 6B · T6B-6 外传与精英战役领域服务（服务端权威）。
 *
 * - 配置来自 `data/tables/seed/anecdote-elite.json`（原版 campaign type 2=精英外传 / 4=英雄外传）。
 * - 进度写入 `player_anecdote_progress`，托管写入 `player_anecdote_auto`，全服首通榜写入 `anecdote_server_records`。
 * - 英雄外传每日挑战次数复用 `player_anecdote_progress` 的哨兵行
 *   `(campaign_id = 0, mode = 'hero_daily')`：`best_rounds` 存剩余次数，`best_clear_ms` 存今日已购次数，
 *   `cleared_at` 存 UTC 日序号（floor(now / 86400000)）。进度列表查询永远过滤 `campaign_id > 0`。
 * - 战斗复用 @js/shared 确定性九宫格引擎 `simulateBattle`（种子由路由 `ctx.nextSeed()` 注入）。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import {
  ANECDOTE_AUTO_FINISH_GOLD_PER_ROUND,
  ANECDOTE_AUTO_INTERVAL_SEC,
  AnecdoteAutoStatusSchema,
  AnecdoteEliteSeedSchema,
  RewardListSchema,
  simulateBattle,
  type AnecdoteAutoActionResponse,
  type AnecdoteAutoStatus,
  type AnecdoteAutoTask,
  type AnecdoteChallengeResponse,
  type AnecdoteEliteSeed,
  type AnecdoteHeroBuyResponse,
  type AnecdoteHeroView,
  type AnecdoteMode,
  type AnecdoteProgressView,
  type AnecdoteRecord,
  type AnecdoteRecordsResponse,
  type AnecdoteRewardClaimResponse,
  type AnecdoteStageConfig,
  type AnecdoteStageView,
  type AnecdoteStateResponse,
  type Reward,
} from '@js/shared';
import { DEFAULT_TABLES_DIR, SERVER_ROOT, TableLoadError, type LoadedTables } from '../config/table-loader.js';
import type { DatabaseHandle, DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError, parseStoredJson } from '../lib/errors.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { settlePlayerState } from './player-state.js';
import { applyRewards, mergeRewards, multiplyRewards } from './rewards.js';
import { recordActivityQuestEvent } from './quests.js';

export const ANECDOTE_TABLE_FILE = 'anecdote-elite.json';
const DAY_MS = 86_400_000;
const HERO_DAILY_CAMPAIGN_ID = 0;
const HERO_DAILY_MODE = 'hero_daily';

async function resolveServerOpenTime(db: DatabaseHandle, configured?: number | null): Promise<number> {
  if (configured != null && Number.isFinite(configured) && configured > 0) return configured;
  const result = await db.client.execute({
    sql: 'SELECT MIN(created_at) AS server_open_at FROM users',
    args: [],
  });
  const value = Number((result.rows[0] as { server_open_at?: unknown } | undefined)?.server_open_at ?? 0);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function serverOpenDays(serverOpenTime: number, now: number): number {
  if (serverOpenTime <= 0) return 1;
  return Math.max(1, Math.floor(now / DAY_MS) - Math.floor(serverOpenTime / DAY_MS) + 1);
}

export const ANECDOTE_AUTO_STATUS_IDLE = 'IDLE' as const satisfies AnecdoteAutoStatus;
export const ANECDOTE_AUTO_STATUS_RUNNING = 'RUNNING' as const satisfies AnecdoteAutoStatus;
export const ANECDOTE_AUTO_STATUS_FINISHED = 'FINISHED' as const satisfies AnecdoteAutoStatus;

export interface AnecdoteServiceDeps {
  db: DatabaseHandle;
  tables: LoadedTables;
}

/* -------------------------------------------------------------------------- */
/* Seed loading                                                                */
/* -------------------------------------------------------------------------- */

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function validateSeedRefs(seed: AnecdoteEliteSeed, tables: LoadedTables): void {
  const checkRewards = (rewards: readonly Reward[], label: string) => {
    for (const reward of rewards) {
      if (reward.type === 'ITEM' && (!reward.itemId || !tables.itemsById.has(reward.itemId))) {
        throw new TableLoadError(`${ANECDOTE_TABLE_FILE}: ${label} 引用了不存在的道具 ${reward.itemId ?? '<missing>'}`);
      }
      if (reward.type === 'CURRENCY' && !reward.currencyId) {
        throw new TableLoadError(`${ANECDOTE_TABLE_FILE}: ${label} 缺少 currencyId`);
      }
    }
  };
  for (const stage of seed.campaigns) {
    for (const enemy of stage.enemies) {
      if (!tables.heroesById.has(enemy.heroId)) {
        throw new TableLoadError(`${ANECDOTE_TABLE_FILE}: ${stage.id} 引用了不存在的武将 ${enemy.heroId}`);
      }
    }
    checkRewards(stage.clearRewards, `${stage.id} 通关奖励`);
  }
  for (const reward of seed.anecdoteRewards) {
    checkRewards(reward.rewards, `外传奖励 ${reward.id}`);
  }
}

async function readAndParseSeed(tables: LoadedTables): Promise<AnecdoteEliteSeed> {
  const primaryPath = path.join(tables.dir, ANECDOTE_TABLE_FILE);
  const fallbackPath = path.resolve(SERVER_ROOT, DEFAULT_TABLES_DIR, ANECDOTE_TABLE_FILE);
  let raw: string;
  try {
    raw = await readFile(primaryPath, 'utf8');
  } catch {
    try {
      raw = await readFile(fallbackPath, 'utf8');
    } catch (error) {
      throw new TableLoadError(`无法读取配置表 ${ANECDOTE_TABLE_FILE}`, { cause: error });
    }
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new TableLoadError(`配置表 ${ANECDOTE_TABLE_FILE} JSON 解析失败`, { cause: error });
  }
  const parsed = AnecdoteEliteSeedSchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new TableLoadError(`配置表 ${ANECDOTE_TABLE_FILE} 校验失败: ${issues}`);
  }
  validateSeedRefs(parsed.data, tables);
  return deepFreeze(parsed.data);
}

const seedCache = new WeakMap<LoadedTables, Promise<AnecdoteEliteSeed>>();

/** 读取并缓存外传/精英战役配置（按 LoadedTables 实例缓存）。 */
export function loadAnecdoteSeed(tables: LoadedTables): Promise<AnecdoteEliteSeed> {
  let pending = seedCache.get(tables);
  if (!pending) {
    pending = readAndParseSeed(tables).catch((error) => {
      seedCache.delete(tables);
      throw error;
    });
    seedCache.set(tables, pending);
  }
  return pending;
}

function requireStage(seed: AnecdoteEliteSeed, campaignId: number): AnecdoteStageConfig {
  const stage = seed.campaigns.find((item) => item.id === campaignId);
  if (!stage) throw appError('NOT_FOUND', '外传战役不存在', { campaignId });
  return stage;
}

/* -------------------------------------------------------------------------- */
/* Raw SQL helpers                                                             */
/* -------------------------------------------------------------------------- */

interface SqlRunner {
  all?: (query: SQL) => unknown;
  run?: (query: SQL) => unknown;
  execute?: (query: SQL) => unknown;
}

async function selectRows<T>(tx: DbExecutor, query: SQL): Promise<T[]> {
  const runner = tx as unknown as SqlRunner;
  if (typeof runner.all === 'function') {
    const rows = await runner.all(query);
    return Array.isArray(rows) ? (rows as T[]) : [];
  }
  if (typeof runner.execute === 'function') {
    const result = (await runner.execute(query)) as { rows?: T[] } | T[] | undefined;
    if (Array.isArray(result)) return result;
    return Array.isArray(result?.rows) ? result.rows : [];
  }
  throw new Error('Database executor does not support raw SELECT');
}

async function executeStatement(tx: DbExecutor, query: SQL): Promise<void> {
  const runner = tx as unknown as SqlRunner;
  if (typeof runner.run === 'function') {
    await runner.run(query);
    return;
  }
  if (typeof runner.execute === 'function') {
    await runner.execute(query);
    return;
  }
  throw new Error('Database executor does not support raw write');
}

/* -------------------------------------------------------------------------- */
/* Progress / hero daily rows                                                  */
/* -------------------------------------------------------------------------- */

interface RawProgressRow {
  player_id: string;
  campaign_id: number | string;
  mode: string;
  cleared: number | string;
  best_rounds: number | string;
  best_clear_ms: number | string;
  reward_claimed: number | string;
  cleared_at: number | string;
  updated_at: number | string;
}

interface ProgressRow {
  playerId: string;
  campaignId: number;
  mode: AnecdoteMode;
  cleared: boolean;
  bestRounds: number;
  bestClearMs: number;
  rewardClaimed: boolean;
  clearedAt: number;
  updatedAt: number;
}

function mapProgressRow(raw: RawProgressRow): ProgressRow {
  return {
    playerId: String(raw.player_id),
    campaignId: Number(raw.campaign_id),
    mode: raw.mode === 'elite' ? 'elite' : 'anecdote',
    cleared: Number(raw.cleared) !== 0,
    bestRounds: Number(raw.best_rounds),
    bestClearMs: Number(raw.best_clear_ms),
    rewardClaimed: Number(raw.reward_claimed) !== 0,
    clearedAt: Number(raw.cleared_at),
    updatedAt: Number(raw.updated_at),
  };
}

async function selectProgressRow(
  tx: DbExecutor,
  playerId: string,
  campaignId: number,
  mode: AnecdoteMode,
): Promise<ProgressRow | undefined> {
  const rows = await selectRows<RawProgressRow>(
    tx,
    sql`SELECT player_id, campaign_id, mode, cleared, best_rounds, best_clear_ms, reward_claimed, cleared_at, updated_at
        FROM player_anecdote_progress
        WHERE player_id = ${playerId} AND campaign_id = ${campaignId} AND mode = ${mode}
        LIMIT 1`,
  );
  return rows[0] ? mapProgressRow(rows[0]) : undefined;
}

async function selectProgressRows(tx: DbExecutor, playerId: string): Promise<ProgressRow[]> {
  const rows = await selectRows<RawProgressRow>(
    tx,
    sql`SELECT player_id, campaign_id, mode, cleared, best_rounds, best_clear_ms, reward_claimed, cleared_at, updated_at
        FROM player_anecdote_progress
        WHERE player_id = ${playerId} AND campaign_id > 0
        ORDER BY campaign_id ASC, mode ASC`,
  );
  return rows.map(mapProgressRow);
}

async function writeProgressRow(tx: DbExecutor, existing: ProgressRow | undefined, row: ProgressRow, now: number): Promise<void> {
  if (existing) {
    await executeStatement(
      tx,
      sql`UPDATE player_anecdote_progress
          SET cleared = ${row.cleared ? 1 : 0},
              best_rounds = ${row.bestRounds},
              best_clear_ms = ${row.bestClearMs},
              reward_claimed = ${row.rewardClaimed ? 1 : 0},
              cleared_at = ${row.clearedAt},
              updated_at = ${now}
          WHERE player_id = ${row.playerId} AND campaign_id = ${row.campaignId} AND mode = ${row.mode}`,
    );
    return;
  }
  await executeStatement(
    tx,
    sql`INSERT INTO player_anecdote_progress
        (player_id, campaign_id, mode, cleared, best_rounds, best_clear_ms, reward_claimed, cleared_at, updated_at)
        VALUES (${row.playerId}, ${row.campaignId}, ${row.mode}, ${row.cleared ? 1 : 0}, ${row.bestRounds}, ${row.bestClearMs}, ${row.rewardClaimed ? 1 : 0}, ${row.clearedAt}, ${now})`,
  );
}

interface HeroDailyRow {
  tries: number;
  boughtToday: number;
  dayKey: number;
  updatedAt: number;
}

function mapHeroDailyRow(raw: RawProgressRow): HeroDailyRow {
  return {
    tries: Number(raw.best_rounds),
    boughtToday: Number(raw.best_clear_ms),
    dayKey: Number(raw.cleared_at),
    updatedAt: Number(raw.updated_at),
  };
}

async function selectHeroDailyRow(tx: DbExecutor, playerId: string): Promise<HeroDailyRow | undefined> {
  const rows = await selectRows<RawProgressRow>(
    tx,
    sql`SELECT player_id, campaign_id, mode, cleared, best_rounds, best_clear_ms, reward_claimed, cleared_at, updated_at
        FROM player_anecdote_progress
        WHERE player_id = ${playerId} AND campaign_id = ${HERO_DAILY_CAMPAIGN_ID} AND mode = ${HERO_DAILY_MODE}
        LIMIT 1`,
  );
  return rows[0] ? mapHeroDailyRow(rows[0]) : undefined;
}

async function writeHeroDailyRow(tx: DbExecutor, playerId: string, row: HeroDailyRow, now: number): Promise<void> {
  const existing = await selectHeroDailyRow(tx, playerId);
  if (existing) {
    await executeStatement(
      tx,
      sql`UPDATE player_anecdote_progress
          SET best_rounds = ${row.tries},
              best_clear_ms = ${row.boughtToday},
              cleared_at = ${row.dayKey},
              cleared = 1,
              updated_at = ${now}
          WHERE player_id = ${playerId} AND campaign_id = ${HERO_DAILY_CAMPAIGN_ID} AND mode = ${HERO_DAILY_MODE}`,
    );
    return;
  }
  await executeStatement(
    tx,
    sql`INSERT INTO player_anecdote_progress
        (player_id, campaign_id, mode, cleared, best_rounds, best_clear_ms, reward_claimed, cleared_at, updated_at)
        VALUES (${playerId}, ${HERO_DAILY_CAMPAIGN_ID}, ${HERO_DAILY_MODE}, 1, ${row.tries}, ${row.boughtToday}, 0, ${row.dayKey}, ${now})`,
  );
}

/** 跨 UTC 自然日重置英雄挑战次数（保留超出基础的剩余次数）。 */
async function ensureHeroDaily(
  tx: DbExecutor,
  playerId: string,
  now: number,
  config: { dailyFreeTries: number },
): Promise<HeroDailyRow> {
  const dayKey = Math.floor(now / DAY_MS);
  const existing = await selectHeroDailyRow(tx, playerId);
  if (existing && existing.dayKey === dayKey) return existing;
  const row: HeroDailyRow = {
    tries: existing ? Math.max(config.dailyFreeTries, existing.tries) : config.dailyFreeTries,
    boughtToday: 0,
    dayKey,
    updatedAt: now,
  };
  await writeHeroDailyRow(tx, playerId, row, now);
  return row;
}

function toHeroView(row: HeroDailyRow, config: { dailyFreeTries: number; dailyLimit: number; costGold: number }): AnecdoteHeroView {
  return {
    tries: Math.max(0, row.tries),
    boughtToday: Math.max(0, row.boughtToday),
    dailyFreeTries: config.dailyFreeTries,
    dailyLimit: config.dailyLimit,
    costGold: config.costGold,
    dayKey: row.dayKey,
  };
}

/* -------------------------------------------------------------------------- */
/* Auto rows                                                                   */
/* -------------------------------------------------------------------------- */

interface RawAutoRow {
  player_id: string;
  campaign_id: number | string;
  target_count: number | string;
  completed_count: number | string;
  started_at: number | string;
  interval_sec: number | string;
  status: string;
  pending_rewards_json: string;
  updated_at: number | string;
}

interface AutoRow {
  playerId: string;
  campaignId: number;
  targetCount: number;
  completedCount: number;
  startedAt: number;
  intervalSec: number;
  status: AnecdoteAutoStatus;
  pendingRewardsJson: string;
  updatedAt: number;
}

function mapAutoRow(raw: RawAutoRow): AutoRow {
  return {
    playerId: String(raw.player_id),
    campaignId: Number(raw.campaign_id),
    targetCount: Number(raw.target_count),
    completedCount: Number(raw.completed_count),
    startedAt: Number(raw.started_at),
    intervalSec: Number(raw.interval_sec),
    status: AnecdoteAutoStatusSchema.parse(raw.status),
    pendingRewardsJson: String(raw.pending_rewards_json ?? '[]'),
    updatedAt: Number(raw.updated_at),
  };
}

async function selectAutoRows(tx: DbExecutor, playerId: string): Promise<AutoRow[]> {
  const rows = await selectRows<RawAutoRow>(
    tx,
    sql`SELECT player_id, campaign_id, target_count, completed_count, started_at, interval_sec, status, pending_rewards_json, updated_at
        FROM player_anecdote_auto
        WHERE player_id = ${playerId}
        ORDER BY campaign_id ASC`,
  );
  return rows.map(mapAutoRow);
}

async function selectAutoRow(tx: DbExecutor, playerId: string, campaignId: number): Promise<AutoRow | undefined> {
  const rows = await selectRows<RawAutoRow>(
    tx,
    sql`SELECT player_id, campaign_id, target_count, completed_count, started_at, interval_sec, status, pending_rewards_json, updated_at
        FROM player_anecdote_auto
        WHERE player_id = ${playerId} AND campaign_id = ${campaignId}
        LIMIT 1`,
  );
  return rows[0] ? mapAutoRow(rows[0]) : undefined;
}

async function upsertAutoRow(tx: DbExecutor, existing: AutoRow | undefined, row: AutoRow, now: number): Promise<void> {
  if (existing) {
    await executeStatement(
      tx,
      sql`UPDATE player_anecdote_auto
          SET target_count = ${row.targetCount},
              completed_count = ${row.completedCount},
              started_at = ${row.startedAt},
              interval_sec = ${row.intervalSec},
              status = ${row.status},
              pending_rewards_json = ${row.pendingRewardsJson},
              updated_at = ${now}
          WHERE player_id = ${row.playerId} AND campaign_id = ${row.campaignId}`,
    );
    return;
  }
  await executeStatement(
    tx,
    sql`INSERT INTO player_anecdote_auto
        (player_id, campaign_id, target_count, completed_count, started_at, interval_sec, status, pending_rewards_json, updated_at)
        VALUES (${row.playerId}, ${row.campaignId}, ${row.targetCount}, ${row.completedCount}, ${row.startedAt}, ${row.intervalSec}, ${row.status}, ${row.pendingRewardsJson}, ${now})`,
  );
}

function effectiveIntervalSec(row: Pick<AutoRow, 'intervalSec'>): number {
  return row.intervalSec > 0 ? row.intervalSec : ANECDOTE_AUTO_INTERVAL_SEC;
}

function toTaskView(seed: AnecdoteEliteSeed, row: AutoRow): AnecdoteAutoTask | null {
  const stage = seed.campaigns.find((item) => item.id === row.campaignId);
  if (!stage) return null;
  const remainingCount = Math.max(0, row.targetCount - row.completedCount);
  const intervalSec = effectiveIntervalSec(row);
  return {
    campaignId: row.campaignId,
    campaignName: stage.name,
    mode: stage.mode,
    targetCount: row.targetCount,
    completedCount: row.completedCount,
    remainingCount,
    startedAt: row.startedAt,
    intervalSec,
    status: row.status,
    nextTickAt: row.status === ANECDOTE_AUTO_STATUS_RUNNING ? row.startedAt + intervalSec * 1000 : null,
    pendingRewards: parseStoredJson(RewardListSchema, row.pendingRewardsJson, 'player_anecdote_auto.pending_rewards_json'),
  };
}

/* -------------------------------------------------------------------------- */
/* Server records                                                              */
/* -------------------------------------------------------------------------- */

interface RawRecordRow {
  campaign_id: number | string;
  mode: string;
  player_id: string;
  player_name: string;
  best_rounds: number | string;
  best_clear_ms: number | string;
  first_clear_at: number | string;
  updated_at: number | string;
}

interface ServerRecordRow {
  campaignId: number;
  mode: AnecdoteMode;
  playerId: string;
  playerName: string;
  bestRounds: number;
  bestClearMs: number;
  firstClearAt: number;
  updatedAt: number;
}

function mapRecordRow(raw: RawRecordRow): ServerRecordRow {
  return {
    campaignId: Number(raw.campaign_id),
    mode: raw.mode === 'elite' ? 'elite' : 'anecdote',
    playerId: String(raw.player_id),
    playerName: String(raw.player_name ?? ''),
    bestRounds: Number(raw.best_rounds),
    bestClearMs: Number(raw.best_clear_ms),
    firstClearAt: Number(raw.first_clear_at),
    updatedAt: Number(raw.updated_at),
  };
}

async function selectSelfRecordRow(
  tx: DbExecutor,
  campaignId: number,
  mode: AnecdoteMode,
  playerId: string,
): Promise<ServerRecordRow | undefined> {
  const rows = await selectRows<RawRecordRow>(
    tx,
    sql`SELECT campaign_id, mode, player_id, player_name, best_rounds, best_clear_ms, first_clear_at, updated_at
        FROM anecdote_server_records
        WHERE campaign_id = ${campaignId} AND mode = ${mode} AND player_id = ${playerId}
        LIMIT 1`,
  );
  return rows[0] ? mapRecordRow(rows[0]) : undefined;
}

async function countBetterRecords(tx: DbExecutor, row: ServerRecordRow): Promise<number> {
  const rows = await selectRows<{ cnt: number | string }>(
    tx,
    sql`SELECT COUNT(*) AS cnt
        FROM anecdote_server_records
        WHERE campaign_id = ${row.campaignId}
          AND mode = ${row.mode}
          AND (
            best_rounds < ${row.bestRounds}
            OR (best_rounds = ${row.bestRounds} AND best_clear_ms < ${row.bestClearMs})
            OR (best_rounds = ${row.bestRounds} AND best_clear_ms = ${row.bestClearMs}
                AND (first_clear_at < ${row.firstClearAt}
                     OR (first_clear_at = ${row.firstClearAt} AND player_id < ${row.playerId})))
          )`,
  );
  return Number(rows[0]?.cnt ?? 0);
}

function toRecordView(row: ServerRecordRow, rank: number, selfPlayerId: string): AnecdoteRecord {
  return {
    rank,
    campaignId: row.campaignId,
    mode: row.mode,
    playerId: row.playerId,
    playerName: row.playerName,
    bestRounds: row.bestRounds,
    bestClearMs: row.bestClearMs,
    firstClearAt: row.firstClearAt,
    isSelf: row.playerId === selfPlayerId,
  };
}

async function upsertServerRecord(
  tx: DbExecutor,
  repos: Repositories,
  stage: AnecdoteStageConfig,
  playerId: string,
  rounds: number,
  clearMs: number,
  now: number,
): Promise<ServerRecordRow> {
  const existing = await selectSelfRecordRow(tx, stage.id, stage.mode, playerId);
  if (existing) {
    const next: ServerRecordRow = {
      ...existing,
      bestRounds: Math.min(existing.bestRounds, rounds),
      bestClearMs: Math.min(existing.bestClearMs, clearMs),
      updatedAt: now,
    };
    await executeStatement(
      tx,
      sql`UPDATE anecdote_server_records
          SET best_rounds = ${next.bestRounds}, best_clear_ms = ${next.bestClearMs}, updated_at = ${now}
          WHERE campaign_id = ${stage.id} AND mode = ${stage.mode} AND player_id = ${playerId}`,
    );
    return next;
  }
  const player = await repos.players.findById(playerId);
  const playerName = player?.name ?? '';
  await executeStatement(
    tx,
    sql`INSERT INTO anecdote_server_records
        (campaign_id, mode, player_id, player_name, best_rounds, best_clear_ms, first_clear_at, updated_at)
        VALUES (${stage.id}, ${stage.mode}, ${playerId}, ${playerName}, ${rounds}, ${clearMs}, ${now}, ${now})`,
  );
  return {
    campaignId: stage.id,
    mode: stage.mode,
    playerId,
    playerName,
    bestRounds: rounds,
    bestClearMs: clearMs,
    firstClearAt: now,
    updatedAt: now,
  };
}

/* -------------------------------------------------------------------------- */
/* State projection                                                            */
/* -------------------------------------------------------------------------- */

function toProgressView(stage: Pick<AnecdoteStageConfig, 'id' | 'mode'>, row: ProgressRow | undefined): AnecdoteProgressView {
  if (!row) {
    return {
      campaignId: stage.id,
      mode: stage.mode,
      cleared: false,
      bestRounds: null,
      bestClearMs: null,
      rewardClaimed: false,
      clearedAt: null,
    };
  }
  return {
    campaignId: stage.id,
    mode: stage.mode,
    cleared: row.cleared,
    bestRounds: row.cleared ? row.bestRounds : null,
    bestClearMs: row.cleared ? row.bestClearMs : null,
    rewardClaimed: row.rewardClaimed,
    clearedAt: row.cleared ? row.clearedAt : null,
  };
}

function toStageView(
  seed: AnecdoteEliteSeed,
  stage: AnecdoteStageConfig,
  progressRow: ProgressRow | undefined,
  autoRow: AutoRow | undefined,
  serverOpenTime: number,
  now: number,
): AnecdoteStageView {
  const reward = seed.anecdoteRewards.find((item) => item.id === stage.id);
  const progress = toProgressView(stage, progressRow);
  const rewardClaimed = progressRow?.rewardClaimed ?? false;
  const rewardClaimable =
    stage.mode === 'anecdote' &&
    Boolean(reward) &&
    progress.cleared &&
    !rewardClaimed &&
    serverOpenDays(serverOpenTime, now) >= (reward?.days ?? 0);
  return {
    ...stage,
    progress,
    auto: autoRow ? toTaskView(seed, autoRow) : null,
    rewardId: reward?.id ?? null,
    rewardDays: reward?.days ?? null,
    rewardRewards: reward?.rewards ?? [],
    rewardClaimed,
    rewardClaimable,
    consumesHeroTry: stage.mode === 'anecdote',
  };
}

/** GET /anecdote/state */
export async function getAnecdoteState(
  deps: AnecdoteServiceDeps,
  playerId: string,
  now: number,
  configuredOpenTime?: number | null,
): Promise<AnecdoteStateResponse> {
  const seed = await loadAnecdoteSeed(deps.tables);
  const serverOpenTime = await resolveServerOpenTime(deps.db, configuredOpenTime);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const playerState = await settlePlayerState(repos, deps.tables, playerId, now);
    const heroRow = await ensureHeroDaily(tx, playerId, now, seed.heroBuy);
    const progressRows = await selectProgressRows(tx, playerId);
    const autoRows = await selectAutoRows(tx, playerId);
    const progressByKey = new Map(progressRows.map((row) => [`${row.campaignId}:${row.mode}`, row]));
    const autoByCampaign = new Map(autoRows.map((row) => [row.campaignId, row]));
    const campaigns = seed.campaigns.map((stage) =>
      toStageView(
        seed,
        stage,
        progressByKey.get(`${stage.id}:${stage.mode}`),
        autoByCampaign.get(stage.id),
        serverOpenTime,
        now,
      ),
    );
    const auto = autoRows
      .map((row) => toTaskView(seed, row))
      .filter((task): task is AnecdoteAutoTask => task !== null)
      .sort((a, b) => a.campaignId - b.campaignId);
    return {
      serverTime: now,
      playerState,
      hero: toHeroView(heroRow, seed.heroBuy),
      campaigns,
      auto,
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Challenge                                                                   */
/* -------------------------------------------------------------------------- */

/** POST /anecdote/challenge */
export async function challengeAnecdote(
  deps: AnecdoteServiceDeps,
  playerId: string,
  input: { campaignId: number },
  battleSeed: number,
  now: number,
): Promise<AnecdoteChallengeResponse> {
  const seed = await loadAnecdoteSeed(deps.tables);
  const stage = requireStage(seed, input.campaignId);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const heroDaily = await ensureHeroDaily(tx, playerId, now, seed.heroBuy);
    const existingProgress = await selectProgressRow(tx, playerId, stage.id, stage.mode);
    const consumesHeroTry = stage.mode === 'anecdote';
    if (consumesHeroTry && heroDaily.tries <= 0) {
      throw appError('PREREQUISITE_NOT_MET', '今日英雄挑战次数已用完，可购买次数后再挑战', { tries: 0 });
    }
    if (player.stamina < stage.staminaCost) {
      throw appError('STAMINA_INSUFFICIENT', '粮草不足，无法挑战', {
        required: stage.staminaCost,
        current: player.stamina,
      });
    }

    const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
    const battleContext = await loadPlayerBattleContext(repos, deps.tables, playerId, techSpirit, {
      fairyId: player.fairyId ?? null,
    });
    if (battleContext.units.length === 0) {
      throw appError('FORMATION_INVALID', '请先布阵再发起挑战');
    }
    const enemyUnits = buildEnemyUnits(stage.enemies, deps.tables);
    const battleReport = simulateBattle({
      mode: 'PVE',
      seed: battleSeed,
      maxRounds: 20,
      units: [...battleContext.units, ...enemyUnits],
      ...(battleContext.spiritBeast ? { spiritBeasts: { PLAYER: battleContext.spiritBeast } } : {}),
    });
    const won = battleReport.summary.winnerSide === 'PLAYER';
    const rounds = Math.max(1, Math.floor(battleReport.summary.roundsPlayed ?? 0));
    const clearMs = rounds * 1000;

    // 扣除粮草：从满体力开始消耗时把恢复锚点重置为当前时刻。
    const startedFromFullStamina = player.stamina >= player.maxStamina;
    await repos.players.update(playerId, {
      stamina: player.stamina - stage.staminaCost,
      ...(startedFromFullStamina ? { lastStaminaAt: now } : {}),
      updatedAt: now,
    });
    let heroTriesRemaining = heroDaily.tries;
    if (consumesHeroTry) {
      heroTriesRemaining = Math.max(0, heroDaily.tries - 1);
      await writeHeroDailyRow(tx, playerId, { ...heroDaily, tries: heroTriesRemaining, updatedAt: now }, now);
    }

    let rewards: Reward[] = [];
    let firstClear = false;
    let progressRow = existingProgress;
    let record: AnecdoteRecord | null = null;
    if (won) {
      firstClear = !existingProgress?.cleared;
      const nextProgress: ProgressRow = {
        playerId,
        campaignId: stage.id,
        mode: stage.mode,
        cleared: true,
        bestRounds: existingProgress?.cleared ? Math.min(existingProgress.bestRounds, rounds) : rounds,
        bestClearMs: existingProgress?.cleared ? Math.min(existingProgress.bestClearMs, clearMs) : clearMs,
        rewardClaimed: existingProgress?.rewardClaimed ?? false,
        clearedAt: existingProgress?.cleared ? existingProgress.clearedAt : now,
        updatedAt: now,
      };
      await writeProgressRow(tx, existingProgress, nextProgress, now);
      progressRow = nextProgress;
      rewards = await applyRewards(repos, deps.tables, playerId, mergeRewards(stage.clearRewards), now);
      const recordRow = await upsertServerRecord(tx, repos, stage, playerId, rounds, clearMs, now);
      record = toRecordView(recordRow, 1 + (await countBetterRecords(tx, recordRow)), playerId);
    } else {
      const recordRow = await selectSelfRecordRow(tx, stage.id, stage.mode, playerId);
      if (recordRow) {
        record = toRecordView(recordRow, 1 + (await countBetterRecords(tx, recordRow)), playerId);
      }
    }

    // ref: 原版 campaign 457「英雄明月的挑战3星」对应 activity_quest_templates id=17 tips='挑战-明月3星英雄难度通关'
    if (won && stage.id === 457) {
      await recordActivityQuestEvent(repos, deps.tables, playerId, { specialEvent: 'mingyue_3star_clear', now });
    }

    const playerState = await settlePlayerState(repos, deps.tables, playerId, now);
    return {
      campaignId: stage.id,
      mode: stage.mode,
      won,
      battleReport,
      rounds,
      clearMs,
      firstClear,
      rewards,
      staminaSpent: stage.staminaCost,
      heroTriesRemaining,
      progress: toProgressView(stage, progressRow),
      record,
      playerState,
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Reward claim                                                                */
/* -------------------------------------------------------------------------- */

/** POST /anecdote/rewards/:id/claim */
export async function claimAnecdoteReward(
  deps: AnecdoteServiceDeps,
  playerId: string,
  rewardId: number,
  now: number,
  configuredOpenTime?: number | null,
): Promise<AnecdoteRewardClaimResponse> {
  const seed = await loadAnecdoteSeed(deps.tables);
  const serverOpenTime = await resolveServerOpenTime(deps.db, configuredOpenTime);
  const reward = seed.anecdoteRewards.find((item) => item.id === rewardId);
  if (!reward) throw appError('NOT_FOUND', '外传奖励不存在', { rewardId });
  const campaignId = reward.id;
  const stage = seed.campaigns.find((item) => item.id === campaignId && item.mode === 'anecdote');
  if (!stage) throw appError('NOT_FOUND', '外传奖励对应的战役不存在', { rewardId });

  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const progress = await selectProgressRow(tx, playerId, campaignId, 'anecdote');
    if (!progress || !progress.cleared) {
      throw appError('STAGE_NOT_CLEARED', '通关该外传战役后才能领取奖励', { campaignId });
    }
    if (progress.rewardClaimed) {
      throw appError('EVENT_ALREADY_CLAIMED', '该外传奖励已领取', { rewardId });
    }
    const daysOpen = serverOpenDays(serverOpenTime, now);
    if (daysOpen < reward.days) {
      throw appError('EVENT_EXPIRED', '服务器开服天数不足，尚未开放该外传奖励', {
        rewardId,
        days: reward.days,
        daysOpen,
        daysRemaining: reward.days - daysOpen,
      });
    }

    const rewards = await applyRewards(repos, deps.tables, playerId, mergeRewards(reward.rewards), now);
    const nextProgress: ProgressRow = { ...progress, rewardClaimed: true, updatedAt: now };
    await writeProgressRow(tx, progress, nextProgress, now);
    const playerState = await settlePlayerState(repos, deps.tables, playerId, now);
    return { id: reward.id, rewards, playerState };
  });
}

/* -------------------------------------------------------------------------- */
/* Hero try purchase                                                           */
/* -------------------------------------------------------------------------- */

/** POST /anecdote/hero-buy */
export async function buyAnecdoteHeroTry(
  deps: AnecdoteServiceDeps,
  playerId: string,
  now: number,
): Promise<AnecdoteHeroBuyResponse> {
  const seed = await loadAnecdoteSeed(deps.tables);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const heroDaily = await ensureHeroDaily(tx, playerId, now, seed.heroBuy);
    if (heroDaily.boughtToday >= seed.heroBuy.dailyLimit) {
      throw appError('CONFLICT', '今日英雄挑战次数购买已达上限', {
        limit: seed.heroBuy.dailyLimit,
        boughtToday: heroDaily.boughtToday,
      });
    }
    const cost = seed.heroBuy.costGold;
    if (player.gold < cost) {
      throw appError('INSUFFICIENT_RESOURCES', '元宝不足，无法购买英雄挑战次数', {
        required: cost,
        current: player.gold,
      });
    }

    await repos.players.update(playerId, { gold: player.gold - cost, updatedAt: now });
    if (cost > 0) {
      await repos.p97Consume.recordGold(playerId, {
        amount: cost,
        productKind: 'anecdote_hero_buy',
        productRefId: 'hero_buy',
        idempotencyKey: `anecdote_hero_buy:${playerId}:${now}:${randomUUID()}`,
        now,
      });
    }
    const nextRow: HeroDailyRow = {
      ...heroDaily,
      tries: heroDaily.tries + 1,
      boughtToday: heroDaily.boughtToday + 1,
      updatedAt: now,
    };
    await writeHeroDailyRow(tx, playerId, nextRow, now);
    const playerState = await settlePlayerState(repos, deps.tables, playerId, now);
    return {
      hero: toHeroView(nextRow, seed.heroBuy),
      goldSpent: cost,
      playerState,
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Records                                                                     */
/* -------------------------------------------------------------------------- */

/** GET /anecdote/records */
export async function getAnecdoteRecords(
  deps: AnecdoteServiceDeps,
  playerId: string,
  query: { campaignId: number; limit: number },
  _now: number,
): Promise<AnecdoteRecordsResponse> {
  const seed = await loadAnecdoteSeed(deps.tables);
  const stage = requireStage(seed, query.campaignId);
  return deps.db.withTransaction(async (tx) => {
    const rows = await selectRows<RawRecordRow>(
      tx,
      sql`SELECT campaign_id, mode, player_id, player_name, best_rounds, best_clear_ms, first_clear_at, updated_at
          FROM anecdote_server_records
          WHERE campaign_id = ${stage.id} AND mode = ${stage.mode}
          ORDER BY best_rounds ASC, best_clear_ms ASC, first_clear_at ASC, player_id ASC
          LIMIT ${query.limit}`,
    );
    const records = rows.map((raw, index) => toRecordView(mapRecordRow(raw), index + 1, playerId));
    const selfRow = await selectSelfRecordRow(tx, stage.id, stage.mode, playerId);
    let self: AnecdoteRecord | null = null;
    if (selfRow) {
      const inTop = records.find((item) => item.playerId === playerId && item.isSelf);
      const rank = inTop ? inTop.rank : 1 + (await countBetterRecords(tx, selfRow));
      self = toRecordView(selfRow, rank, playerId);
    }
    return { campaignId: stage.id, mode: stage.mode, records, self };
  });
}

/* -------------------------------------------------------------------------- */
/* Auto host                                                                   */
/* -------------------------------------------------------------------------- */

async function applyAutoSweepBatch(
  repos: Repositories,
  tables: LoadedTables,
  player: NonNullable<Awaited<ReturnType<Repositories['players']['findByIdForUpdate']>>>,
  stage: AnecdoteStageConfig,
  count: number,
  now: number,
  options?: { goldSpent?: number },
): Promise<{ rewards: Reward[]; staminaSpent: number }> {
  const staminaSpent = stage.staminaCost * count;
  const goldSpent = options?.goldSpent ?? 0;
  const startedFromFullStamina = player.stamina >= player.maxStamina;
  await repos.players.update(player.id, {
    ...(goldSpent > 0 ? { gold: player.gold - goldSpent } : {}),
    stamina: player.stamina - staminaSpent,
    ...(startedFromFullStamina ? { lastStaminaAt: now } : {}),
    updatedAt: now,
  });
  if (goldSpent > 0) {
    await repos.p97Consume.recordGold(player.id, {
      amount: goldSpent,
      productKind: 'anecdote_auto_finish',
      productRefId: String(stage.id),
      idempotencyKey: `anecdote_auto_finish:${player.id}:${stage.id}:${now}:${randomUUID()}`,
      now,
    });
  }
  const rewards = await applyRewards(repos, tables, player.id, multiplyRewards(stage.clearRewards, count), now);
  return { rewards, staminaSpent };
}

interface AutoSettlementOutcome {
  row: AutoRow;
  roundsSettled: number;
  staminaSpent: number;
  rewards: Reward[];
}

async function settleAutoDueRounds(
  tx: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  seed: AnecdoteEliteSeed,
  playerId: string,
  row: AutoRow,
  now: number,
): Promise<AutoSettlementOutcome> {
  if (row.status !== ANECDOTE_AUTO_STATUS_RUNNING) {
    return { row, roundsSettled: 0, staminaSpent: 0, rewards: [] };
  }
  const stage = seed.campaigns.find((item) => item.id === row.campaignId);
  if (!stage) {
    return { row, roundsSettled: 0, staminaSpent: 0, rewards: [] };
  }

  const intervalMs = effectiveIntervalSec(row) * 1000;
  const elapsedIntervals = Math.max(0, Math.floor((now - row.startedAt) / intervalMs));
  const remaining = Math.max(0, row.targetCount - row.completedCount);
  const dueCount = Math.min(elapsedIntervals, remaining);

  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const affordableRounds =
    stage.staminaCost > 0 ? Math.max(0, Math.floor(player.stamina / stage.staminaCost)) : dueCount;
  const roundsToSettle = Math.min(dueCount, affordableRounds);
  const pausedByStamina = dueCount > roundsToSettle;

  if (roundsToSettle <= 0) {
    if (remaining === 0 && row.status === ANECDOTE_AUTO_STATUS_RUNNING) {
      await executeStatement(
        tx,
        sql`UPDATE player_anecdote_auto
            SET status = ${ANECDOTE_AUTO_STATUS_FINISHED}, updated_at = ${now}
            WHERE player_id = ${playerId} AND campaign_id = ${row.campaignId}`,
      );
      return {
        row: { ...row, status: ANECDOTE_AUTO_STATUS_FINISHED, updatedAt: now },
        roundsSettled: 0,
        staminaSpent: 0,
        rewards: [],
      };
    }
    if (pausedByStamina && row.startedAt < now) {
      await executeStatement(
        tx,
        sql`UPDATE player_anecdote_auto
            SET started_at = ${now}, updated_at = ${now}
            WHERE player_id = ${playerId} AND campaign_id = ${row.campaignId}`,
      );
      return {
        row: { ...row, startedAt: now, updatedAt: now },
        roundsSettled: 0,
        staminaSpent: 0,
        rewards: [],
      };
    }
    return { row, roundsSettled: 0, staminaSpent: 0, rewards: [] };
  }

  const progress = await selectProgressRow(tx, playerId, stage.id, stage.mode);
  if (!progress || !progress.cleared) {
    throw appError('STAGE_NOT_CLEARED', '通关该战役后才能进行托管结算', { campaignId: stage.id });
  }

  const { rewards, staminaSpent } = await applyAutoSweepBatch(repos, tables, player, stage, roundsToSettle, now);
  const nextCompleted = row.completedCount + roundsToSettle;
  const nextStatus: AnecdoteAutoStatus =
    nextCompleted >= row.targetCount ? ANECDOTE_AUTO_STATUS_FINISHED : ANECDOTE_AUTO_STATUS_RUNNING;
  const nextStartedAt =
    pausedByStamina && nextStatus === ANECDOTE_AUTO_STATUS_RUNNING
      ? now
      : row.startedAt + roundsToSettle * intervalMs;
  const mergedPending = mergeRewards([
    ...parseStoredJson(RewardListSchema, row.pendingRewardsJson, 'player_anecdote_auto.pending_rewards_json'),
    ...rewards,
  ]);
  const pendingRewardsJson = JSON.stringify(mergedPending);
  await executeStatement(
    tx,
    sql`UPDATE player_anecdote_auto
        SET completed_count = ${nextCompleted},
            started_at = ${nextStartedAt},
            status = ${nextStatus},
            pending_rewards_json = ${pendingRewardsJson},
            updated_at = ${now}
        WHERE player_id = ${playerId} AND campaign_id = ${row.campaignId}`,
  );
  return {
    row: {
      ...row,
      completedCount: nextCompleted,
      startedAt: nextStartedAt,
      status: nextStatus,
      pendingRewardsJson,
      updatedAt: now,
    },
    roundsSettled: roundsToSettle,
    staminaSpent,
    rewards,
  };
}

async function buildAutoActionResponse(
  tx: DbExecutor,
  repos: Repositories,
  deps: AnecdoteServiceDeps,
  seed: AnecdoteEliteSeed,
  playerId: string,
  now: number,
  partial: {
    task: AnecdoteAutoTask | null;
    rewards: Reward[];
    staminaSpent: number;
    goldSpent: number;
    roundsSettled: number;
    rows?: AutoRow[];
    cachedPlayerState?: Awaited<ReturnType<typeof settlePlayerState>>;
  },
): Promise<AnecdoteAutoActionResponse> {
  const rows = partial.rows ?? (await selectAutoRows(tx, playerId));
  const tasks = rows
    .map((row) => toTaskView(seed, row))
    .filter((task): task is AnecdoteAutoTask => task !== null)
    .sort((a, b) => a.campaignId - b.campaignId);
  const playerState =
    partial.cachedPlayerState ?? (await settlePlayerState(repos, deps.tables, playerId, now));
  return {
    task: partial.task,
    tasks,
    rewards: partial.rewards,
    staminaSpent: partial.staminaSpent,
    goldSpent: partial.goldSpent,
    roundsSettled: partial.roundsSettled,
    serverTime: now,
    playerState,
  };
}

/** POST /anecdote/auto/start */
export async function startAnecdoteAuto(
  deps: AnecdoteServiceDeps,
  playerId: string,
  input: { campaignId: number; count: number },
  now: number,
): Promise<AnecdoteAutoActionResponse> {
  const seed = await loadAnecdoteSeed(deps.tables);
  const stage = requireStage(seed, input.campaignId);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const progress = await selectProgressRow(tx, playerId, stage.id, stage.mode);
    if (!progress || !progress.cleared) {
      throw appError('STAGE_NOT_CLEARED', '通关该战役后才能开启托管', { campaignId: stage.id });
    }
    const existing = await selectAutoRow(tx, playerId, stage.id);
    if (existing && existing.status === ANECDOTE_AUTO_STATUS_RUNNING) {
      throw appError('CONFLICT', '该战役已有进行中的托管任务', { campaignId: stage.id });
    }
    const nextRow: AutoRow = {
      playerId,
      campaignId: stage.id,
      targetCount: input.count,
      completedCount: 0,
      startedAt: now,
      intervalSec: seed.auto.intervalSec,
      status: ANECDOTE_AUTO_STATUS_RUNNING,
      pendingRewardsJson: '[]',
      updatedAt: now,
    };
    await upsertAutoRow(tx, existing, nextRow, now);
    const task = toTaskView(seed, nextRow);
    return buildAutoActionResponse(tx, repos, deps, seed, playerId, now, {
      task,
      rewards: [],
      staminaSpent: 0,
      goldSpent: 0,
      roundsSettled: 0,
    });
  });
}

/** POST /anecdote/auto/stop */
export async function stopAnecdoteAuto(
  deps: AnecdoteServiceDeps,
  playerId: string,
  campaignId: number,
  now: number,
): Promise<AnecdoteAutoActionResponse> {
  const seed = await loadAnecdoteSeed(deps.tables);
  const stage = requireStage(seed, campaignId);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const existing = await selectAutoRow(tx, playerId, stage.id);
    if (!existing) throw appError('NOT_FOUND', '该战役没有托管任务', { campaignId: stage.id });
    if (existing.status !== ANECDOTE_AUTO_STATUS_RUNNING) {
      throw appError('CONFLICT', '托管任务不在进行中，无法停止', { campaignId: stage.id, status: existing.status });
    }
    const settled = await settleAutoDueRounds(tx, repos, deps.tables, seed, playerId, existing, now);
    let finalRow: AutoRow;
    if (settled.row.status === ANECDOTE_AUTO_STATUS_FINISHED) {
      finalRow = settled.row;
    } else {
      finalRow = {
        ...settled.row,
        targetCount: settled.row.completedCount,
        status: ANECDOTE_AUTO_STATUS_IDLE,
        updatedAt: now,
      };
      await upsertAutoRow(tx, existing, finalRow, now);
    }
    const task = toTaskView(seed, finalRow);
    return buildAutoActionResponse(tx, repos, deps, seed, playerId, now, {
      task,
      rewards: settled.rewards,
      staminaSpent: settled.staminaSpent,
      goldSpent: 0,
      roundsSettled: settled.roundsSettled,
    });
  });
}

/** POST /anecdote/auto/finish（元宝立即完成剩余全部轮次） */
export async function finishAnecdoteAuto(
  deps: AnecdoteServiceDeps,
  playerId: string,
  campaignId: number,
  now: number,
): Promise<AnecdoteAutoActionResponse> {
  const seed = await loadAnecdoteSeed(deps.tables);
  const stage = requireStage(seed, campaignId);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const existing = await selectAutoRow(tx, playerId, stage.id);
    if (!existing) throw appError('NOT_FOUND', '该战役没有托管任务', { campaignId: stage.id });
    if (existing.status !== ANECDOTE_AUTO_STATUS_RUNNING) {
      throw appError('CONFLICT', '托管任务不在进行中，无法立即完成', {
        campaignId: stage.id,
        status: existing.status,
      });
    }
    const settled = await settleAutoDueRounds(tx, repos, deps.tables, seed, playerId, existing, now);
    const refreshedPlayer = await repos.players.findByIdForUpdate(playerId);
    if (!refreshedPlayer) throw appError('NOT_FOUND', '玩家不存在');

    const remaining = Math.max(0, settled.row.targetCount - settled.row.completedCount);
    const finishGoldPerRound = seed.auto.finishGoldPerRound;
    const goldSpent = remaining * finishGoldPerRound;
    const staminaSpent = remaining * stage.staminaCost;
    if (refreshedPlayer.gold < goldSpent) {
      throw appError('INSUFFICIENT_RESOURCES', '元宝不足，无法立即完成剩余轮次', {
        required: goldSpent,
        current: refreshedPlayer.gold,
      });
    }
    if (refreshedPlayer.stamina < staminaSpent) {
      throw appError('STAMINA_INSUFFICIENT', '粮草不足，无法立即完成剩余轮次', {
        required: staminaSpent,
        current: refreshedPlayer.stamina,
      });
    }

    let rewards: Reward[] = [];
    if (remaining > 0) {
      const progress = await selectProgressRow(tx, playerId, stage.id, stage.mode);
      if (!progress || !progress.cleared) {
        throw appError('STAGE_NOT_CLEARED', '通关该战役后才能结算托管', { campaignId: stage.id });
      }
      const batch = await applyAutoSweepBatch(repos, deps.tables, refreshedPlayer, stage, remaining, now, {
        goldSpent,
      });
      rewards = batch.rewards;
    }
    const mergedPending = mergeRewards([
      ...parseStoredJson(RewardListSchema, settled.row.pendingRewardsJson, 'player_anecdote_auto.pending_rewards_json'),
      ...rewards,
    ]);
    const pendingRewardsJson = JSON.stringify(mergedPending);
    await executeStatement(
      tx,
      sql`UPDATE player_anecdote_auto
          SET completed_count = ${settled.row.targetCount},
              status = ${ANECDOTE_AUTO_STATUS_FINISHED},
              pending_rewards_json = ${pendingRewardsJson},
              updated_at = ${now}
          WHERE player_id = ${playerId} AND campaign_id = ${stage.id}`,
    );
    const finishedRow: AutoRow = {
      ...settled.row,
      completedCount: settled.row.targetCount,
      status: ANECDOTE_AUTO_STATUS_FINISHED,
      pendingRewardsJson,
      updatedAt: now,
    };
    const task = toTaskView(seed, finishedRow);
    return buildAutoActionResponse(tx, repos, deps, seed, playerId, now, {
      task,
      rewards: mergeRewards([...settled.rewards, ...rewards]),
      staminaSpent: settled.staminaSpent + staminaSpent,
      goldSpent,
      roundsSettled: settled.roundsSettled + remaining,
    });
  });
}

/** POST /anecdote/auto/refresh（不传 campaignId 则结算该玩家全部 RUNNING 任务） */
export async function refreshAnecdoteAuto(
  deps: AnecdoteServiceDeps,
  playerId: string,
  campaignId: number | undefined,
  now: number,
): Promise<AnecdoteAutoActionResponse> {
  const seed = await loadAnecdoteSeed(deps.tables);
  const targetStage = campaignId !== undefined ? requireStage(seed, campaignId) : undefined;
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const initialPlayerState = await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const allRowsBefore = await selectAutoRows(tx, playerId);
    const targetRows = targetStage
      ? allRowsBefore.filter((row) => row.campaignId === targetStage.id && row.status === ANECDOTE_AUTO_STATUS_RUNNING)
      : allRowsBefore.filter((row) => row.status === ANECDOTE_AUTO_STATUS_RUNNING);

    let roundsSettled = 0;
    let staminaSpent = 0;
    let totalRewards: Reward[] = [];
    const updatedByCampaign = new Map<number, AutoRow>();
    for (const candidate of targetRows) {
      const outcome = await settleAutoDueRounds(tx, repos, deps.tables, seed, playerId, candidate, now);
      updatedByCampaign.set(candidate.campaignId, outcome.row);
      roundsSettled += outcome.roundsSettled;
      staminaSpent += outcome.staminaSpent;
      totalRewards = mergeRewards([...totalRewards, ...outcome.rewards]);
    }
    const allRowsAfter = allRowsBefore.map((row) => updatedByCampaign.get(row.campaignId) ?? row);
    let task: AnecdoteAutoTask | null = null;
    if (targetStage) {
      const matched = allRowsAfter.find((row) => row.campaignId === targetStage.id);
      task = matched ? toTaskView(seed, matched) : null;
    }
    return buildAutoActionResponse(tx, repos, deps, seed, playerId, now, {
      task,
      rewards: totalRewards,
      staminaSpent,
      goldSpent: 0,
      roundsSettled,
      rows: allRowsAfter,
      ...(roundsSettled === 0 ? { cachedPlayerState: initialPlayerState } : {}),
    });
  });
}
