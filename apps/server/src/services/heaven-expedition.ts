/**
 * Wave 6B · T6B-8 天界征战 / 无限幻境（Ch.39）服务端权威实现。
 *
 * 数据源：`data/tables/seed/heaven-campaigns.json`（由 `scripts/extract/build-heaven-campaigns.py`
 * 从原版 `heavens` / `heaven_campaigns` / `heaven_drops` / `campaign_troops` 派生）。
 * 进度表：`player_heaven_progress`（PK player_id + heaven_id），由 `ensureWave6bPveSchema` 建表。
 *
 * 规则：
 * - 天界 1「无限幻境」Lv.20 解锁 10 层；天界 2「无限幻境·试炼」Lv.1 解锁 3 层。
 * - `/start` 开启当日征战（幂等）；`/battle` 仅可挑战当前层，胜利后逐层推进并发该层掉落（真实战斗引擎）。
 * - 每日 UTC 00:00 自动重置（懒结算，任何读写入口都先校正）；`/reset` 支持 `daily`（到点免费）
 *   与 `gold`（消耗元宝立即重置）。所有写入都在调用方事务内完成。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import {
  HEAVEN_DAILY_RESET_HOUR_UTC,
  HeavenCampaignsFileSchema,
  simulateBattle,
  type BattleReport,
  type HeavenCampaignsFile,
  type HeavenDefinition,
  type HeavenLayerConfig,
  type HeavenLayerView,
  type HeavenView,
  type PlayerStateResponse,
  type Reward,
  type Wave6bHeavenBattleRequest,
  type Wave6bHeavenBattleResponse,
  type Wave6bHeavenResetRequest,
  type Wave6bHeavenResetResponse,
  type Wave6bHeavenStartResponse,
  type Wave6bHeavenStateResponse,
} from '@js/shared';
import { DEFAULT_TABLES_DIR, SERVER_ROOT, TableLoadError, type LoadedTables } from '../config/table-loader.js';
import type { DatabaseHandle, DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { settlePlayerState, utcDateString } from './player-state.js';
import { applyRewards } from './rewards.js';
import { recordQuestEvent } from './quests.js';

export const HEAVEN_BATTLE_STAMINA_COST = 5;
export const HEAVEN_GOLD_RESET_DAILY_LIMIT = 3;

const HEAVEN_TABLE_FILE = 'heaven-campaigns.json';
const HEAVEN_MAX_ROUNDS = 30;
const seedCache = new Map<string, Promise<HeavenCampaignsFile>>();

export interface HeavenServiceDeps {
  db: DatabaseHandle;
  tables: LoadedTables;
}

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

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function validateSeedRefs(seed: HeavenCampaignsFile, tables: LoadedTables): void {
  for (const heaven of seed.heavens) {
    for (const layer of heaven.layers) {
      for (const enemy of layer.enemies) {
        if (!tables.heroesById.has(enemy.heroId)) {
          throw new TableLoadError(`天界配置 ${HEAVEN_TABLE_FILE} 引用了不存在的武将: ${enemy.heroId}`);
        }
      }
      for (const reward of layer.rewards) {
        if (reward.type === 'ITEM' && (!reward.itemId || !tables.itemsById.has(reward.itemId))) {
          throw new TableLoadError(`天界配置 ${HEAVEN_TABLE_FILE} 引用了不存在的道具: ${reward.itemId ?? '<empty>'}`);
        }
      }
    }
  }
}

async function readAndParseSeed(tables: LoadedTables): Promise<HeavenCampaignsFile> {
  const primaryPath = path.join(tables.dir, HEAVEN_TABLE_FILE);
  const fallbackPath = path.resolve(SERVER_ROOT, DEFAULT_TABLES_DIR, HEAVEN_TABLE_FILE);
  let raw: string;
  try {
    raw = await readFile(primaryPath, 'utf8');
  } catch {
    try {
      raw = await readFile(fallbackPath, 'utf8');
    } catch (error) {
      throw new TableLoadError(`无法读取配置表 ${HEAVEN_TABLE_FILE}`, { cause: error });
    }
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new TableLoadError(`配置表 ${HEAVEN_TABLE_FILE} JSON 解析失败`, { cause: error });
  }
  const parsed = HeavenCampaignsFileSchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new TableLoadError(`配置表 ${HEAVEN_TABLE_FILE} 校验失败: ${issues}`);
  }
  validateSeedRefs(parsed.data, tables);
  return deepFreeze(parsed.data);
}

/** 加载并缓存天界配置（随 LoadedTables.dir 隔离缓存）。 */
export async function loadHeavenSeed(tables: LoadedTables): Promise<HeavenCampaignsFile> {
  const cacheKey = tables.dir;
  let pending = seedCache.get(cacheKey);
  if (!pending) {
    pending = readAndParseSeed(tables).catch((error) => {
      seedCache.delete(cacheKey);
      throw error;
    });
    seedCache.set(cacheKey, pending);
  }
  return pending;
}

/* -------------------------------------------------------------------------- */
/* 时间与行映射                                                                */
/* -------------------------------------------------------------------------- */

/** `now` 之后的下一个每日重置时间（UTC 00:00，Unix 毫秒）。 */
export function nextHeavenRefreshAt(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, HEAVEN_DAILY_RESET_HOUR_UTC, 0, 0, 0);
}

interface RawHeavenProgressRow {
  heaven_id: number | string;
  started: number | string;
  finished: number | string;
  current_layer: number | string;
  cleared_layers_json: string;
  progress_json: string;
  next_refresh_at: number | string;
  updated_at: number | string;
}

interface HeavenProgressRow {
  heavenId: number;
  started: boolean;
  finished: boolean;
  currentLayer: number;
  clearedLayers: number[];
  progressJson: string;
  nextRefreshAt: number;
  updatedAt: number;
}

function parseClearedLayers(raw: string): number[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const layers = parsed
      .map((item) => Number(item))
      .filter((item) => Number.isInteger(item) && item >= 1);
    return [...new Set(layers)].sort((a, b) => a - b);
  } catch {
    return [];
  }
}

function mapRow(row: RawHeavenProgressRow): HeavenProgressRow {
  return {
    heavenId: Number(row.heaven_id),
    started: Number(row.started) !== 0,
    finished: Number(row.finished) !== 0,
    currentLayer: Math.max(0, Number(row.current_layer) || 0),
    clearedLayers: parseClearedLayers(row.cleared_layers_json),
    progressJson: row.progress_json || '{}',
    nextRefreshAt: Number(row.next_refresh_at) || 0,
    updatedAt: Number(row.updated_at) || 0,
  };
}

async function findProgressRow(tx: DbExecutor, playerId: string, heavenId: number): Promise<HeavenProgressRow | undefined> {
  const rows = await selectRows<RawHeavenProgressRow>(
    tx,
    sql`SELECT heaven_id, started, finished, current_layer, cleared_layers_json, progress_json, next_refresh_at, updated_at
        FROM player_heaven_progress
        WHERE player_id = ${playerId} AND heaven_id = ${heavenId}
        LIMIT 1`,
  );
  return rows[0] ? mapRow(rows[0]) : undefined;
}

async function saveProgressRow(
  tx: DbExecutor,
  playerId: string,
  row: {
    heavenId: number;
    started: boolean;
    finished: boolean;
    currentLayer: number;
    clearedLayers: number[];
    progressJson: string;
    nextRefreshAt: number;
  },
  existing: HeavenProgressRow | undefined,
  now: number,
): Promise<void> {
  const clearedJson = JSON.stringify(row.clearedLayers);
  if (existing) {
    await executeStatement(
      tx,
      sql`UPDATE player_heaven_progress
          SET started = ${row.started ? 1 : 0},
              finished = ${row.finished ? 1 : 0},
              current_layer = ${row.currentLayer},
              cleared_layers_json = ${clearedJson},
              progress_json = ${row.progressJson},
              next_refresh_at = ${row.nextRefreshAt},
              updated_at = ${now}
          WHERE player_id = ${playerId} AND heaven_id = ${row.heavenId}`,
    );
    return;
  }
  await executeStatement(
    tx,
    sql`INSERT INTO player_heaven_progress
        (player_id, heaven_id, started, finished, current_layer, cleared_layers_json, progress_json, next_refresh_at, updated_at)
        VALUES (${playerId}, ${row.heavenId}, ${row.started ? 1 : 0}, ${row.finished ? 1 : 0}, ${row.currentLayer}, ${clearedJson}, ${row.progressJson}, ${row.nextRefreshAt}, ${now})`,
  );
}

function parseTotalClears(progressJson: string): number {
  try {
    const parsed = JSON.parse(progressJson) as { totalClears?: unknown };
    const value = Number(parsed.totalClears);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  } catch {
    return 0;
  }
}

interface HeavenResetState {
  totalClears: number;
  goldResetDay: string;
  goldResetCount: number;
}

function parseResetState(progressJson: string): HeavenResetState {
  try {
    const parsed = JSON.parse(progressJson) as Record<string, unknown>;
    const count = Number(parsed.goldResetCount);
    return {
      totalClears: parseTotalClears(progressJson),
      goldResetDay: typeof parsed.goldResetDay === 'string' ? parsed.goldResetDay : '',
      goldResetCount: Number.isFinite(count) && count > 0 ? Math.floor(count) : 0,
    };
  } catch {
    return { totalClears: 0, goldResetDay: '', goldResetCount: 0 };
  }
}

function resetStateForDay(progressJson: string, now: number): HeavenResetState {
  const state = parseResetState(progressJson);
  const today = utcDateString(now);
  return state.goldResetDay === today ? state : { ...state, goldResetDay: today, goldResetCount: 0 };
}

function heavenGoldResetCost(heaven: HeavenDefinition, progressJson: string, now: number): number {
  const state = resetStateForDay(progressJson, now);
  return heaven.goldResetCost * (state.goldResetCount + 1);
}

/** 每日到点后把当日进度回卷到第 1 层（保留 `started=1`，玩家可直接续战）。返回 `true` 表示本次发生了到点重置。 */
async function refreshIfDue(
  tx: DbExecutor,
  playerId: string,
  row: HeavenProgressRow | undefined,
  now: number,
): Promise<{ row: HeavenProgressRow | undefined; refreshed: boolean }> {
  if (!row || !row.started) return { row, refreshed: false };
  if (row.nextRefreshAt <= 0 || now < row.nextRefreshAt) return { row, refreshed: false };
  const next = {
    heavenId: row.heavenId,
    started: true,
    finished: false,
    currentLayer: 1,
    clearedLayers: [] as number[],
    progressJson: '{}',
    nextRefreshAt: nextHeavenRefreshAt(now),
  };
  await saveProgressRow(tx, playerId, next, row, now);
  return { row: { ...next, updatedAt: now }, refreshed: true };
}

/* -------------------------------------------------------------------------- */
/* 视图构建                                                                    */
/* -------------------------------------------------------------------------- */

function isResettable(row: HeavenProgressRow | undefined): boolean {
  if (!row || !row.started) return false;
  return row.finished || row.currentLayer > 1 || row.clearedLayers.length > 0;
}

function buildLayerViews(heaven: HeavenDefinition, row: HeavenProgressRow | undefined, unlocked: boolean): HeavenLayerView[] {
  const started = Boolean(row?.started);
  const finished = Boolean(row?.finished);
  const currentLayer = row?.currentLayer ?? 0;
  const cleared = new Set(row?.clearedLayers ?? []);
  return heaven.layers.map((layer): HeavenLayerView => {
    const layerCleared = cleared.has(layer.level);
    const layerUnlocked = started && (layer.level <= currentLayer || layerCleared);
    const canChallenge = unlocked && started && !finished && layer.level === currentLayer && !layerCleared;
    return {
      level: layer.level,
      campaignId: layer.campaignId,
      name: layer.name,
      recommendedLevel: layer.recommendedLevel,
      enemies: layer.enemies.map((enemy) => ({ ...enemy })),
      rewards: layer.rewards.map((reward) => ({ ...reward })),
      cleared: layerCleared,
      unlocked: layerUnlocked,
      canChallenge,
    };
  });
}

function buildHeavenView(
  heaven: HeavenDefinition,
  row: HeavenProgressRow | undefined,
  playerLevel: number,
  now: number,
): HeavenView {
  const unlocked = playerLevel >= heaven.unlockLevel;
  const started = Boolean(row?.started);
  const finished = Boolean(row?.finished);
  return {
    id: heaven.id,
    name: heaven.name,
    unlockLevel: heaven.unlockLevel,
    campaignCount: heaven.campaignCount,
    goldResetCost: heavenGoldResetCost(heaven, row?.progressJson ?? '{}', now),
    unlocked,
    started,
    finished,
    currentLayer: row?.currentLayer ?? 0,
    clearedLayers: [...(row?.clearedLayers ?? [])],
    layerCount: heaven.layers.length,
    nextRefreshAt: row?.nextRefreshAt ?? 0,
    resettable: isResettable(row),
    layers: buildLayerViews(heaven, row, unlocked),
  };
}

async function buildState(
  tx: DbExecutor,
  seed: HeavenCampaignsFile,
  playerId: string,
  playerLevel: number,
  now: number,
): Promise<Wave6bHeavenStateResponse> {
  const heavens: HeavenView[] = [];
  for (const heaven of seed.heavens) {
    const existing = await findProgressRow(tx, playerId, heaven.id);
    const { row } = await refreshIfDue(tx, playerId, existing, now);
    heavens.push(buildHeavenView(heaven, row, playerLevel, now));
  }
  return { heavens, serverTime: now, resetHourUtc: HEAVEN_DAILY_RESET_HOUR_UTC };
}

function requireHeaven(seed: HeavenCampaignsFile, heavenId: number): HeavenDefinition {
  const heaven = seed.heavens.find((item) => item.id === heavenId);
  if (!heaven) {
    throw appError('NOT_FOUND', `未找到天界征战 ${heavenId}`, { heavenId });
  }
  return heaven;
}

function requirePlayerRow(player: { level: number } | undefined, heaven: HeavenDefinition): void {
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.level < heaven.unlockLevel) {
    throw appError('PREREQUISITE_NOT_MET', `${heaven.name}需要主公达到 Lv.${heaven.unlockLevel} 开启`, {
      openLevel: heaven.unlockLevel,
      playerLevel: player.level,
      heavenId: heaven.id,
    });
  }
}

function layerConfig(heaven: HeavenDefinition, layer: number): HeavenLayerConfig {
  const found = heaven.layers.find((item) => item.level === layer) ?? heaven.layers[layer - 1];
  if (!found) {
    throw appError('CONFLICT', `${heaven.name}不存在第 ${layer} 层`, { heavenId: heaven.id, layer });
  }
  return found;
}

/* -------------------------------------------------------------------------- */
/* 1. 状态总览                                                                 */
/* -------------------------------------------------------------------------- */

export async function getHeavenState(
  deps: HeavenServiceDeps,
  playerId: string,
  now: number,
): Promise<Wave6bHeavenStateResponse> {
  const seed = await loadHeavenSeed(deps.tables);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    // 懒结算会写回进度（每日到点回卷），必须先锁玩家行，与战斗/开启/重置的事务加锁顺序一致，
    // 避免 READ COMMITTED 下用旧快照覆盖并发战斗刚写入的进度。
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const heavens: HeavenView[] = [];
    for (const heaven of seed.heavens) {
      const existing = await findProgressRow(tx, playerId, heaven.id);
      const { row } = await refreshIfDue(tx, playerId, existing, now);
      heavens.push(buildHeavenView(heaven, row, player.level, now));
    }
    return { heavens, serverTime: now, resetHourUtc: HEAVEN_DAILY_RESET_HOUR_UTC };
  });
}

/* -------------------------------------------------------------------------- */
/* 2. 开启征战                                                                 */
/* -------------------------------------------------------------------------- */

export async function startHeavenExpedition(
  deps: HeavenServiceDeps,
  playerId: string,
  heavenId: number,
  now: number,
): Promise<Wave6bHeavenStartResponse> {
  const seed = await loadHeavenSeed(deps.tables);
  const heaven = requireHeaven(seed, heavenId);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const playerState = await settlePlayerState(repos, deps.tables, playerId, now);
    requirePlayerRow(playerState.player, heaven);
    const existing = await findProgressRow(tx, playerId, heavenId);
    const { row } = await refreshIfDue(tx, playerId, existing, now);
    if (row?.started) {
      const state = await buildState(tx, seed, playerId, playerState.player.level, now);
      return { heavenId, started: false, state, playerState };
    }
    const next = {
      heavenId,
      started: true,
      finished: false,
      currentLayer: 1,
      clearedLayers: [] as number[],
      progressJson: '{}',
      nextRefreshAt: nextHeavenRefreshAt(now),
    };
    await saveProgressRow(tx, playerId, next, existing, now);
    const state = await buildState(tx, seed, playerId, playerState.player.level, now);
    return { heavenId, started: true, state, playerState };
  });
}

/* -------------------------------------------------------------------------- */
/* 3. 逐层挑战（真实确定性战斗 + 掉落）                                         */
/* -------------------------------------------------------------------------- */

export async function battleHeavenLayer(
  deps: HeavenServiceDeps,
  playerId: string,
  heavenId: number,
  input: Wave6bHeavenBattleRequest,
  battleSeed: number,
  now: number,
): Promise<Wave6bHeavenBattleResponse> {
  const seed = await loadHeavenSeed(deps.tables);
  const heaven = requireHeaven(seed, heavenId);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const playerStateBefore = await settlePlayerState(repos, deps.tables, playerId, now);
    requirePlayerRow(playerStateBefore.player, heaven);
    const existing = await findProgressRow(tx, playerId, heavenId);
    const { row } = await refreshIfDue(tx, playerId, existing, now);
    if (!row?.started) {
      throw appError('PREREQUISITE_NOT_MET', `请先开启${heaven.name}征战`, { heavenId });
    }
    if (row.finished) {
      throw appError('CONFLICT', `${heaven.name}今日已全部通关，请重置后再战`, { heavenId, layerCount: heaven.layers.length });
    }
    const currentLayer = row.currentLayer >= 1 && row.currentLayer <= heaven.layers.length ? row.currentLayer : 1;
    if (input.layer !== undefined && input.layer !== currentLayer) {
      throw appError('CONFLICT', `只能挑战当前层（第 ${currentLayer} 层）`, {
        heavenId,
        currentLayer,
        requestedLayer: input.layer,
      });
    }
    const layer = layerConfig(heaven, currentLayer);

    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (player.stamina < HEAVEN_BATTLE_STAMINA_COST) {
      throw appError('STAMINA_INSUFFICIENT', '粮草不足，无法挑战天界守军', {
        required: HEAVEN_BATTLE_STAMINA_COST,
        current: player.stamina,
      });
    }
    await repos.players.update(playerId, {
      stamina: player.stamina - HEAVEN_BATTLE_STAMINA_COST,
      ...(player.stamina >= player.maxStamina ? { lastStaminaAt: now } : {}),
      updatedAt: now,
    });
    const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
    const ctx = await loadPlayerBattleContext(repos, deps.tables, playerId, techSpirit, {
      fairyId: player.fairyId ?? null,
    });
    if (ctx.units.length === 0) throw appError('FORMATION_INVALID', '请先布阵再发起挑战');
    const enemyUnits = buildEnemyUnits(layer.enemies, deps.tables);
    const battleReport: BattleReport = simulateBattle({
      mode: 'PVE',
      seed: battleSeed,
      maxRounds: HEAVEN_MAX_ROUNDS,
      units: [...ctx.units, ...enemyUnits],
      ...(ctx.spiritBeast ? { spiritBeasts: { PLAYER: ctx.spiritBeast } } : {}),
    });
    const won = battleReport.summary.winnerSide === 'PLAYER';

    const baseRow = row ?? {
      heavenId,
      started: true,
      finished: false,
      currentLayer: 1,
      clearedLayers: [] as number[],
      progressJson: '{}',
      nextRefreshAt: nextHeavenRefreshAt(now),
      updatedAt: now,
    };
    let rewards: Reward[] = [];
    let firstClear = false;
    if (won) {
      firstClear = !baseRow.clearedLayers.includes(currentLayer);
      const clearedLayers = firstClear ? [...baseRow.clearedLayers, currentLayer].sort((a, b) => a - b) : baseRow.clearedLayers;
      const nextLayer = currentLayer + 1;
      const finished = clearedLayers.length >= heaven.layers.length || nextLayer > heaven.layers.length;
      const nextRow: HeavenProgressRow = {
        ...baseRow,
        finished,
        currentLayer: finished ? heaven.layers.length : nextLayer,
        clearedLayers,
        progressJson: JSON.stringify({
          ...parseResetState(baseRow.progressJson),
          totalClears: parseTotalClears(baseRow.progressJson) + (firstClear ? 1 : 0),
        }),
        nextRefreshAt: baseRow.nextRefreshAt > 0 ? baseRow.nextRefreshAt : nextHeavenRefreshAt(now),
        updatedAt: now,
      };
      await saveProgressRow(tx, playerId, nextRow, existing, now);
      // ref: quests.id=5008 condition_type=66 condition_param0=1 desc_detail=挑战1次无限洞天；原版 heavens.id=1 无限幻境
      await recordQuestEvent(repos, deps.tables, playerId, {
        conditionType: 66,
        questIds: [5008],
        now,
      });
      if (firstClear) {
        rewards = layer.rewards.map((reward) => ({ ...reward }));
        await applyRewards(repos, deps.tables, playerId, rewards, now);
      }
    }
    const playerState: PlayerStateResponse = await settlePlayerState(repos, deps.tables, playerId, now);
    // 其余天界同样需要经过每日到点校正，复用 buildState 顺序刷新全部天界后返回。
    const state = await buildState(tx, seed, playerId, playerState.player.level, now);
    return {
      heavenId,
      layer: currentLayer,
      won,
      firstClear,
      rewards,
      battleReport,
      state,
      playerState,
    };
  });
}

/* -------------------------------------------------------------------------- */
/* 4. 重置（定时 / 元宝）                                                       */
/* -------------------------------------------------------------------------- */

async function chargeHeavenResetGold(
  repos: Repositories,
  playerId: string,
  heaven: HeavenDefinition,
  cost: number,
  now: number,
): Promise<number> {
  if (cost <= 0) return 0;
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.gold < cost) {
    throw appError('INSUFFICIENT_RESOURCES', `元宝不足（需要 ${cost}，当前 ${player.gold}）`, {
      resource: 'GOLD',
      required: cost,
      available: player.gold,
    });
  }
  await repos.players.update(playerId, { gold: player.gold - cost, updatedAt: now });
  await repos.p97Consume.recordGold(playerId, {
    amount: cost,
    productKind: 'heaven_reset',
    productRefId: String(heaven.id),
    idempotencyKey: `p97-consume:heaven:${playerId}:${heaven.id}:${now}:${randomUUID()}`,
    now,
  });
  return cost;
}

export async function resetHeavenExpedition(
  deps: HeavenServiceDeps,
  playerId: string,
  heavenId: number,
  input: Wave6bHeavenResetRequest,
  now: number,
): Promise<Wave6bHeavenResetResponse> {
  const seed = await loadHeavenSeed(deps.tables);
  const heaven = requireHeaven(seed, heavenId);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    // 先结算并锁住玩家行：后续的进度读取/可重置判断/元宝扣费都基于锁内最新行，
    // 防止 READ COMMITTED 下两个并发 gold 重置都读到「可重置」而重复扣费。
    await settlePlayerState(repos, deps.tables, playerId, now);
    const existing = await findProgressRow(tx, playerId, heavenId);
    const { row, refreshed } = await refreshIfDue(tx, playerId, existing, now);
    let reset = false;
    let goldSpent = 0;
    if (input.mode === 'daily') {
      if (refreshed) {
        reset = true;
      } else if (isResettable(row)) {
        throw appError('CONFLICT', `每日重置时间（UTC ${String(HEAVEN_DAILY_RESET_HOUR_UTC).padStart(2, '0')}:00）未到，可消耗 ${heaven.goldResetCost} 元宝立即重置`, {
          heavenId,
          nextRefreshAt: row?.nextRefreshAt ?? 0,
          goldResetCost: heaven.goldResetCost,
        });
      }
    } else if (row?.started && isResettable(row)) {
      const resetState = resetStateForDay(row.progressJson, now);
      if (resetState.goldResetCount >= HEAVEN_GOLD_RESET_DAILY_LIMIT) {
        throw appError('CONFLICT', `今日元宝重置次数已用尽（上限 ${HEAVEN_GOLD_RESET_DAILY_LIMIT} 次）`, {
          heavenId,
          limit: HEAVEN_GOLD_RESET_DAILY_LIMIT,
        });
      }
      const cost = heavenGoldResetCost(heaven, row.progressJson, now);
      goldSpent = await chargeHeavenResetGold(repos, playerId, heaven, cost, now);
      const next = {
        heavenId,
        started: true,
        finished: false,
        currentLayer: 1,
        clearedLayers: [] as number[],
        progressJson: JSON.stringify({
          goldResetDay: resetState.goldResetDay,
          goldResetCount: resetState.goldResetCount + 1,
        }),
        nextRefreshAt: nextHeavenRefreshAt(now),
      };
      await saveProgressRow(tx, playerId, next, existing, now);
      reset = true;
    }
    // 结算以拿到扣费后的最新余额（同一 now 下重复结算幂等）
    const playerState = await settlePlayerState(repos, deps.tables, playerId, now);
    const state: Wave6bHeavenStateResponse = await buildState(tx, seed, playerId, playerState.player.level, now);
    return { heavenId, mode: input.mode, reset, goldSpent, state, playerState };
  });
}
