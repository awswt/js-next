/**
 * Wave 6B · T6B-7 大富翁试炼迷宫 / 限时试炼迷宫领域服务（服务端权威）。
 *
 * - 配置：`data/tables/seed/trial-maze.json`（scripts/extract/build-trial-maze.py 从原版 maze_* 表导出）。
 * - 持久化：`player_maze_stamina`（全局迷宫体力）与 `player_maze_runs`（每玩家每迷宫一局，幂等建表）。
 * - 所有体力扣减、元宝扣费、资源兑换、发奖与战斗模拟全部在同一数据库事务内完成。
 * - 棋盘生成与所有随机事件均来自持久化种子 + 局内回合的确定性 PRNG，同种子可 100% 复现。
 * - 数值公式（param1_min_expr / max_expr）通过 @js/shared 白名单递归下降求值器计算，禁止动态执行字符串。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql, type SQL } from 'drizzle-orm';
import {
  TRIAL_MAZE_ACTION,
  TRIAL_MAZE_BLOCK_LABELS,
  TRIAL_MAZE_DIRECTIONS,
  TRIAL_MAZE_FILES,
  TRIAL_MAZE_RESULT,
  TrialMazeBoardSchema,
  TrialMazePendingEventSchema,
  TrialMazeTableFileSchema,
  createSeededRng,
  evaluateMazeExpressionInt,
  simulateBattle,
  type BattleReport,
  type PlayerStateResponse,
  type Reward,
  type SeededRng,
  type StageEnemy,
  type TrialMazeActionRequest,
  type TrialMazeActionResponse,
  type TrialMazeBoard,
  type TrialMazeBoardCell,
  type TrialMazeEnterResponse,
  type TrialMazeExchangeOffer,
  type TrialMazeInfo,
  type TrialMazeLayoutCell,
  type TrialMazeListResponse,
  type TrialMazeObjectSetting,
  type TrialMazePendingEvent,
  type TrialMazeResourceItem,
  type TrialMazeRunStatus,
  type TrialMazeRunView,
  type TrialMazeSchedule,
  type TrialMazeStaminaView,
  type TrialMazeTableFile,
} from '@js/shared';
import { SERVER_ROOT, type LoadedTables } from '../config/table-loader.js';
import type { DatabaseHandle, DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { settlePlayerState, utcDateString } from './player-state.js';
import { applyRewards, mergeRewards } from './rewards.js';

/* -------------------------------------------------------------------------- */
/* 常量                                                                        */
/* -------------------------------------------------------------------------- */

export const TRIAL_MAZE_REMOTE_DICE_GOLD = 30;
const TRIAL_MAZE_TYPE_LABELS: Readonly<Record<number, string>> = {
  2: '寻游迷宫',
  4: '隐藏迷宫',
  6: '限时活动',
  8: '资源迷宫',
};
const DEFAULT_BLOCK_SETTINGS: readonly { assetType: number; weight: number; resourceId: number | null }[] = [
  { assetType: 3, weight: 15, resourceId: null },
  { assetType: 4, weight: 10, resourceId: null },
  { assetType: 5, weight: 15, resourceId: null },
  { assetType: 6, weight: 15, resourceId: null },
  { assetType: 7, weight: 10, resourceId: null },
  { assetType: 8, weight: 10, resourceId: 101 },
  { assetType: 9, weight: 30, resourceId: 1001 },
];
const WALLET_CURRENCY_LABELS: Readonly<Record<string, string>> = {
  maze_silver_pick: '银镐',
  maze_black_iron: '玄铁',
  maze_soul_orange: '橙魂',
  maze_soul_red: '红魂',
  maze_soul_blue: '蓝魂',
  maze_soul_purple: '紫魂',
};

export interface TrialMazeServiceDeps {
  db: DatabaseHandle;
  tables: LoadedTables;
}

/* -------------------------------------------------------------------------- */
/* SQL 兼容辅助（镜像 campaign-auto：libsql `all/run` 与 pg `execute`）        */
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
/* 配置表加载与索引                                                            */
/* -------------------------------------------------------------------------- */

const trialMazeTableCache = new Map<string, Promise<TrialMazeTableFile>>();

export async function loadTrialMazeTable(tablesDir: string): Promise<TrialMazeTableFile> {
  const cached = trialMazeTableCache.get(tablesDir);
  if (cached) return cached;
  const load = (async (): Promise<TrialMazeTableFile> => {
    const candidates = [
      path.resolve(tablesDir, TRIAL_MAZE_FILES),
      path.resolve(SERVER_ROOT, '../../data/tables/seed', TRIAL_MAZE_FILES),
    ];
    let lastError: unknown = null;
    for (const candidate of candidates) {
      try {
        const raw = await readFile(candidate, 'utf8');
        const parsed: unknown = JSON.parse(raw);
        return TrialMazeTableFileSchema.parse(parsed);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('trial-maze.json 加载失败');
  })();
  trialMazeTableCache.set(tablesDir, load);
  load.catch(() => trialMazeTableCache.delete(tablesDir));
  return load;
}

interface FileIndexes {
  mazeByTrial: Map<number, TrialMazeInfo>;
  resourcesById: Map<number, { id: number; name: string; type: number }>;
  itemsByResource: Map<number, TrialMazeResourceItem[]>;
  blockSettingsBySetting: Map<number, TrialMazeTableFile['blockSettings'][string]>;
  objectSettingsBySetting: Map<number, TrialMazeObjectSetting[]>;
  templateById: Map<number, TrialMazeLayoutCell[]>;
}

const fileIndexCache = new WeakMap<TrialMazeTableFile, FileIndexes>();

function indexesFor(file: TrialMazeTableFile): FileIndexes {
  const cached = fileIndexCache.get(file);
  if (cached) return cached;
  const mazeByTrial = new Map<number, TrialMazeInfo>();
  for (const maze of file.mazes) mazeByTrial.set(maze.trialId, maze);
  const resourcesById = new Map<number, { id: number; name: string; type: number }>();
  for (const res of file.resources) resourcesById.set(res.id, res);
  const itemsByResource = new Map<number, TrialMazeResourceItem[]>();
  for (const item of file.resourceItems) {
    const list = itemsByResource.get(item.resourceId);
    if (list) list.push(item);
    else itemsByResource.set(item.resourceId, [item]);
  }
  const blockSettingsBySetting = new Map<number, TrialMazeTableFile['blockSettings'][string]>();
  for (const [key, value] of Object.entries(file.blockSettings)) blockSettingsBySetting.set(Number(key), value);
  const objectSettingsBySetting = new Map<number, TrialMazeObjectSetting[]>();
  for (const [key, value] of Object.entries(file.objectSettings)) objectSettingsBySetting.set(Number(key), value);
  const templateById = new Map<number, TrialMazeLayoutCell[]>();
  for (const [key, value] of Object.entries(file.templates)) templateById.set(Number(key), value);
  const indexes: FileIndexes = {
    mazeByTrial,
    resourcesById,
    itemsByResource,
    blockSettingsBySetting,
    objectSettingsBySetting,
    templateById,
  };
  fileIndexCache.set(file, indexes);
  return indexes;
}

function itemsForResource(indexes: FileIndexes, resourceId: number): TrialMazeResourceItem[] {
  return indexes.itemsByResource.get(resourceId) ?? [];
}

/* -------------------------------------------------------------------------- */
/* 确定性随机辅助                                                              */
/* -------------------------------------------------------------------------- */

function mixSeed(...parts: number[]): number {
  let hash = 0x811c9dc5;
  for (const part of parts) {
    hash ^= part >>> 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
    hash ^= hash >>> 13;
  }
  return hash >>> 0;
}

function rngInt(rng: SeededRng, min: number, max: number): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  if (hi <= lo) return lo;
  return Math.min(hi, Math.max(lo, Math.floor(rng.range(lo, hi + 1))));
}

function weightedPick<T>(rng: SeededRng, items: readonly T[], weightOf: (item: T) => number): T | null {
  if (items.length === 0) return null;
  let total = 0;
  for (const item of items) total += Math.max(0, weightOf(item));
  if (total <= 0) return items[Math.floor(rng.next() * items.length)] ?? items[0] ?? null;
  let roll = rng.next() * total;
  for (const item of items) {
    const weight = Math.max(0, weightOf(item));
    if (weight <= 0) continue;
    if (roll < weight) return item;
    roll -= weight;
  }
  return items[items.length - 1] ?? null;
}

/* -------------------------------------------------------------------------- */
/* 棋盘生成（同种子 100% 确定）                                                 */
/* -------------------------------------------------------------------------- */

export interface GeneratedTrialMazeBoard {
  board: TrialMazeBoard;
  entranceCellId: number;
  exitCellId: number;
}

export function generateTrialMazeBoard(
  maze: TrialMazeInfo,
  file: TrialMazeTableFile,
  seed: number,
): GeneratedTrialMazeBoard {
  const indexes = indexesFor(file);
  const layout = indexes.templateById.get(maze.templateId);
  if (!layout || layout.length === 0) {
    throw appError('INTERNAL_ERROR', `迷宫模板 ${maze.templateId} 不存在`);
  }
  const sorted = [...layout].sort((a, b) => a.y - b.y || a.x - b.x);
  const entranceRaw = sorted.find((cell) => cell.type === 2) ?? sorted[0]!;
  const exitRaw = sorted.find((cell) => cell.type === 4 && cell !== entranceRaw) ?? null;
  const entranceId = sorted.indexOf(entranceRaw) + 1;
  const rawById = new Map<number, TrialMazeLayoutCell>();
  sorted.forEach((cell, index) => rawById.set(index + 1, cell));
  const rawByPos = new Map<string, number>();
  sorted.forEach((cell, index) => rawByPos.set(`${cell.x},${cell.y}`, index + 1));

  let exitId: number;
  if (exitRaw) {
    exitId = sorted.indexOf(exitRaw) + 1;
  } else {
    // 模板缺失出口标记时：取距入口 BFS 最远的格子作为出口。
    const distances = new Map<number, number>([[entranceId, 0]]);
    const queue: number[] = [entranceId];
    while (queue.length > 0) {
      const currentId = queue.shift()!;
      const current = rawById.get(currentId)!;
      for (const dir of TRIAL_MAZE_DIRECTIONS) {
        const nextId = rawByPos.get(`${current.x + dir.dx},${current.y + dir.dy}`);
        if (nextId === undefined || distances.has(nextId)) continue;
        distances.set(nextId, (distances.get(currentId) ?? 0) + 1);
        queue.push(nextId);
      }
    }
    let bestId = entranceId;
    let bestDistance = -1;
    for (const [cellId, distance] of distances) {
      if (distance > bestDistance || (distance === bestDistance && cellId > bestId)) {
        bestId = cellId;
        bestDistance = distance;
      }
    }
    exitId = bestId === entranceId ? sorted.length : bestId;
  }

  const rng = createSeededRng(mixSeed(seed >>> 0, maze.trialId, maze.templateId, maze.settingId));
  const rawSettings = indexes.blockSettingsBySetting.get(maze.settingId) ?? [];
  let pool = rawSettings.filter(
    (setting) =>
      setting.weight > 0 &&
      setting.assetType >= 3 &&
      setting.assetType <= 11 &&
      (setting.assetType !== 9 || setting.resourceId !== null),
  );
  if (pool.length === 0) pool = DEFAULT_BLOCK_SETTINGS.map((s) => ({ ...s }));

  const cells: TrialMazeBoardCell[] = sorted.map((raw, index) => {
    const id = index + 1;
    if (id === entranceId) {
      return { id, x: raw.x, y: raw.y, connect: raw.connect, type: 1, resourceId: null, param0: null };
    }
    if (id === exitId) {
      return { id, x: raw.x, y: raw.y, connect: raw.connect, type: 2, resourceId: null, param0: null };
    }
    const picked = weightedPick(rng, pool, (setting) => setting.weight) ?? pool[0]!;
    const assetType = picked.assetType;
    const resourceId =
      assetType === 3 || assetType === 4 || assetType === 10 ? null : (picked.resourceId ?? null);
    return { id, x: raw.x, y: raw.y, connect: raw.connect, type: assetType, resourceId, param0: null };
  });
  const width = Math.max(...cells.map((cell) => cell.x)) + 1;
  const height = Math.max(...cells.map((cell) => cell.y)) + 1;
  return { board: { width, height, cells }, entranceCellId: entranceId, exitCellId: exitId };
}

/* -------------------------------------------------------------------------- */
/* 运行时数据结构                                                              */
/* -------------------------------------------------------------------------- */

interface RunState {
  playerId: string;
  trialId: number;
  seed: number;
  board: TrialMazeBoard;
  posX: number;
  posY: number;
  dir: number;
  hp: number;
  maxHp: number;
  turn: number;
  godId: number;
  godTurns: number;
  remoteDice: number;
  pending: TrialMazePendingEvent | null;
  status: TrialMazeRunStatus;
  startedAt: number;
  finishedAt: number;
  updatedAt: number;
}

interface StaminaRow {
  playerId: string;
  stamina: number;
  staminaAt: number;
  buyTimes: number;
  buyDateKey: string;
  updatedAt: number;
}

interface BoardIndex {
  byId: Map<number, TrialMazeBoardCell>;
  byPos: Map<string, TrialMazeBoardCell>;
}

function indexBoard(board: TrialMazeBoard): BoardIndex {
  const byId = new Map<number, TrialMazeBoardCell>();
  const byPos = new Map<string, TrialMazeBoardCell>();
  for (const cell of board.cells) {
    byId.set(cell.id, cell);
    byPos.set(`${cell.x},${cell.y}`, cell);
  }
  return { byId, byPos };
}

interface NeighborMove {
  dir: number;
  cell: TrialMazeBoardCell;
}

function neighborMoves(cell: TrialMazeBoardCell, index: BoardIndex): NeighborMove[] {
  const raw: NeighborMove[] = [];
  for (let dir = 0; dir < TRIAL_MAZE_DIRECTIONS.length; dir += 1) {
    const delta = TRIAL_MAZE_DIRECTIONS[dir]!;
    const target = index.byPos.get(`${cell.x + delta.dx},${cell.y + delta.dy}`);
    if (target) raw.push({ dir, cell: target });
  }
  const allowedByMask = raw.filter((move) => (cell.connect & (1 << move.dir)) !== 0);
  return allowedByMask.length > 0 ? allowedByMask : raw;
}

/* -------------------------------------------------------------------------- */
/* 数据库行映射                                                                */
/* -------------------------------------------------------------------------- */

interface RawStaminaRow {
  player_id: string;
  stamina: number | string;
  stamina_at: number | string;
  buy_times: number | string;
  buy_date_key: string;
  updated_at: number | string;
}

interface RawRunRow {
  player_id: string;
  trial_id: number | string;
  seed: number | string;
  board_json: string;
  pos_x: number | string;
  pos_y: number | string;
  dir: number | string;
  hp: number | string;
  max_hp: number | string;
  turn: number | string;
  god_id: number | string;
  god_turns: number | string;
  remote_dice: number | string;
  pending_event_json: string;
  status: string;
  started_at: number | string;
  finished_at: number | string;
  updated_at: number | string;
}

async function selectStaminaRow(tx: DbExecutor, playerId: string): Promise<StaminaRow | null> {
  const rows = await selectRows<RawStaminaRow>(
    tx,
    sql`SELECT player_id, stamina, stamina_at, buy_times, buy_date_key, updated_at FROM player_maze_stamina WHERE player_id = ${playerId} LIMIT 1`,
  );
  const raw = rows[0];
  if (!raw) return null;
  return {
    playerId: String(raw.player_id),
    stamina: Number(raw.stamina),
    staminaAt: Number(raw.stamina_at),
    buyTimes: Number(raw.buy_times),
    buyDateKey: String(raw.buy_date_key ?? ''),
    updatedAt: Number(raw.updated_at),
  };
}

async function persistStaminaRow(tx: DbExecutor, row: StaminaRow, now: number): Promise<void> {
  row.updatedAt = now;
  await executeStatement(
    tx,
    sql`UPDATE player_maze_stamina SET stamina = ${row.stamina}, stamina_at = ${row.staminaAt}, buy_times = ${row.buyTimes}, buy_date_key = ${row.buyDateKey}, updated_at = ${row.updatedAt} WHERE player_id = ${row.playerId}`,
  );
}

function buildStaminaView(row: StaminaRow, file: TrialMazeTableFile, nowSec: number): TrialMazeStaminaView {
  const cfg = file.stamina;
  const nextRefreshAt = row.stamina >= cfg.limit ? nowSec + cfg.refreshSec : row.staminaAt + cfg.refreshSec;
  return {
    stamina: row.stamina,
    limit: cfg.limit,
    nextRefreshAt,
    refreshSec: cfg.refreshSec,
    buyTimes: row.buyTimes,
    buyLimit: cfg.buyLimit,
    buyGold: cfg.buyGold,
  };
}

/** 读取（必要时初始化/自然恢复/跨日重置）迷宫体力；变化立即落库。 */
async function loadStamina(
  tx: DbExecutor,
  playerId: string,
  now: number,
  file: TrialMazeTableFile,
): Promise<StaminaRow> {
  const cfg = file.stamina;
  const nowSec = Math.floor(now / 1000);
  const todayKey = utcDateString(now);
  let row = await selectStaminaRow(tx, playerId);
  if (!row) {
    const created: StaminaRow = {
      playerId,
      stamina: cfg.limit,
      staminaAt: nowSec,
      buyTimes: 0,
      buyDateKey: todayKey,
      updatedAt: now,
    };
    await executeStatement(
      tx,
      sql`INSERT INTO player_maze_stamina (player_id, stamina, stamina_at, buy_times, buy_date_key, updated_at) VALUES (${playerId}, ${created.stamina}, ${created.staminaAt}, ${created.buyTimes}, ${created.buyDateKey}, ${now})`,
    );
    return created;
  }
  let dirty = false;
  if (row.buyDateKey !== todayKey) {
    row.buyDateKey = todayKey;
    row.buyTimes = 0;
    dirty = true;
  }
  if (row.stamina > cfg.limit) {
    row.stamina = cfg.limit;
    dirty = true;
  }
  if (row.stamina < cfg.limit && nowSec > row.staminaAt) {
    const gained = Math.floor((nowSec - row.staminaAt) / cfg.refreshSec);
    if (gained > 0) {
      const next = Math.min(cfg.limit, row.stamina + gained);
      if (next >= cfg.limit) {
        row.stamina = cfg.limit;
        row.staminaAt = nowSec;
      } else {
        row.stamina = next;
        row.staminaAt += gained * cfg.refreshSec;
      }
      dirty = true;
    }
  }
  if (row.stamina >= cfg.limit && row.staminaAt > nowSec) {
    row.staminaAt = nowSec;
    dirty = true;
  }
  if (dirty) await persistStaminaRow(tx, row, now);
  return row;
}

async function loadRunRow(tx: DbExecutor, playerId: string, trialId: number): Promise<RawRunRow | null> {
  const rows = await selectRows<RawRunRow>(
    tx,
    sql`SELECT * FROM player_maze_runs WHERE player_id = ${playerId} AND trial_id = ${trialId} LIMIT 1`,
  );
  return rows[0] ?? null;
}

function parsePending(raw: string): TrialMazePendingEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || !('kind' in parsed)) return null;
  const result = TrialMazePendingEventSchema.safeParse(parsed);
  return result.success ? result.data : null;
}

function mapRunRow(raw: RawRunRow, fallbackSeed = 1): RunState {
  let board: TrialMazeBoard;
  try {
    board = TrialMazeBoardSchema.parse(JSON.parse(raw.board_json));
  } catch {
    board = { width: 1, height: 1, cells: [] };
  }
  const status = raw.status === 'FINISHED' || raw.status === 'HP_0' ? raw.status : 'ACTIVE';
  return {
    playerId: String(raw.player_id),
    trialId: Number(raw.trial_id),
    seed: Number(raw.seed) || fallbackSeed,
    board,
    posX: Number(raw.pos_x),
    posY: Number(raw.pos_y),
    dir: Number(raw.dir),
    hp: Number(raw.hp),
    maxHp: Number(raw.max_hp),
    turn: Number(raw.turn),
    godId: Number(raw.god_id),
    godTurns: Number(raw.god_turns),
    remoteDice: Number(raw.remote_dice),
    pending: parsePending(String(raw.pending_event_json ?? '{}')),
    status,
    startedAt: Number(raw.started_at),
    finishedAt: Number(raw.finished_at),
    updatedAt: Number(raw.updated_at),
  };
}

async function saveRun(tx: DbExecutor, run: RunState, now: number): Promise<void> {
  run.updatedAt = now;
  const boardJson = JSON.stringify(run.board);
  const pendingJson = run.pending ? JSON.stringify(run.pending) : '{}';
  const finishedAt = run.finishedAt > 0 ? run.finishedAt : 0;
  await executeStatement(
    tx,
    sql`INSERT INTO player_maze_runs (player_id, trial_id, seed, board_json, pos_x, pos_y, dir, hp, max_hp, turn, god_id, god_turns, remote_dice, pending_event_json, status, started_at, finished_at, updated_at)
        VALUES (${run.playerId}, ${run.trialId}, ${run.seed}, ${boardJson}, ${run.posX}, ${run.posY}, ${run.dir}, ${run.hp}, ${run.maxHp}, ${run.turn}, ${run.godId}, ${run.godTurns}, ${run.remoteDice}, ${pendingJson}, ${run.status}, ${run.startedAt}, ${finishedAt}, ${now})
        ON CONFLICT (player_id, trial_id) DO UPDATE SET
          seed = ${run.seed}, board_json = ${boardJson}, pos_x = ${run.posX}, pos_y = ${run.posY}, dir = ${run.dir},
          hp = ${run.hp}, max_hp = ${run.maxHp}, turn = ${run.turn}, god_id = ${run.godId}, god_turns = ${run.godTurns},
          remote_dice = ${run.remoteDice}, pending_event_json = ${pendingJson}, status = ${run.status},
          started_at = ${run.startedAt}, finished_at = ${finishedAt}, updated_at = ${now}`,
  );
}

/* -------------------------------------------------------------------------- */
/* 解锁 / 限时窗口                                                             */
/* -------------------------------------------------------------------------- */

interface UnlockEvaluation {
  unlocked: boolean;
  unlockHint: string;
  windowOpen: boolean;
  schedule: TrialMazeSchedule | null;
}

function evaluateUnlock(
  indexes: FileIndexes,
  maze: TrialMazeInfo,
  playerLevel: number,
  runStatuses: ReadonlyMap<number, string>,
  nowSec: number,
): UnlockEvaluation {
  const now = nowSec;
  const windowOpen = !maze.schedule || (now >= maze.schedule.start && now <= maze.schedule.end);
  let unlocked: boolean;
  let unlockHint = '';
  if (maze.type === 2 && maze.trialId > 1) {
    const prev = indexes.mazeByTrial.get(maze.trialId - 1);
    const prevFinished = prev !== undefined && prev.type === 2 && runStatuses.get(prev.trialId) === 'FINISHED';
    const levelEnough = playerLevel >= maze.enterLevel;
    if (levelEnough && (prevFinished || playerLevel >= maze.level + 5)) {
      unlocked = true;
    } else if (!levelEnough) {
      unlocked = false;
      unlockHint = `需主公达到 Lv.${maze.enterLevel}`;
    } else {
      unlocked = false;
      unlockHint = prev ? `需先通关「${prev.name}」或主公达到 Lv.${maze.level + 5}` : `需主公达到 Lv.${maze.level + 5}`;
    }
  } else {
    unlocked = playerLevel >= maze.enterLevel;
    if (!unlocked) unlockHint = `需主公达到 Lv.${maze.enterLevel}`;
  }
  if (unlocked && maze.type === 6 && !windowOpen) {
    unlockHint = '限时迷宫不在开放时间内';
  }
  return { unlocked, unlockHint, windowOpen, schedule: maze.schedule };
}

function assertCanEnter(
  indexes: FileIndexes,
  maze: TrialMazeInfo,
  playerLevel: number,
  runStatuses: ReadonlyMap<number, string>,
  now: number,
): void {
  const evaluation = evaluateUnlock(indexes, maze, playerLevel, runStatuses, Math.floor(now / 1000));
  if (!evaluation.unlocked) {
    throw appError('PREREQUISITE_NOT_MET', evaluation.unlockHint || '迷宫尚未解锁', {
      trialId: maze.trialId,
      requiredLevel: maze.enterLevel,
      currentLevel: playerLevel,
    });
  }
  if (maze.schedule && !evaluation.windowOpen) {
    throw appError('PREREQUISITE_NOT_MET', '限时迷宫不在开放时间内', {
      trialId: maze.trialId,
      reason: 'WINDOW_CLOSED',
      start: maze.schedule.start,
      end: maze.schedule.end,
    });
  }
}

async function loadRunStatuses(tx: DbExecutor, playerId: string): Promise<Map<number, string>> {
  const rows = await selectRows<{ trial_id: number | string; status: string }>(
    tx,
    sql`SELECT trial_id, status FROM player_maze_runs WHERE player_id = ${playerId}`,
  );
  const map = new Map<number, string>();
  for (const row of rows) map.set(Number(row.trial_id), String(row.status));
  return map;
}

/* -------------------------------------------------------------------------- */
/* 视图构建                                                                    */
/* -------------------------------------------------------------------------- */

function phaseFromPending(pending: TrialMazePendingEvent | null): TrialMazeRunView['phase'] {
  if (!pending) return 'IDLE';
  switch (pending.kind) {
    case 'dir':
      return 'DIRECTION';
    case 'battle':
      return 'BATTLE';
    case 'chance':
      return 'CHANCE';
    case 'exchange':
      return 'EXCHANGE';
    default:
      return 'IDLE';
  }
}

function buildRunView(
  run: RunState,
  file: TrialMazeTableFile,
  maze: TrialMazeInfo,
  stamina: TrialMazeStaminaView,
): TrialMazeRunView {
  const currentCell = run.board.cells.find((cell) => cell.x === run.posX && cell.y === run.posY);
  return {
    trialId: run.trialId,
    seed: run.seed,
    status: run.status,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt > 0 ? run.finishedAt : null,
    templateId: maze.templateId,
    background: file.backgrounds[String(maze.templateId)] ?? '',
    board: run.board,
    player: {
      x: run.posX,
      y: run.posY,
      cellId: currentCell?.id ?? 1,
      dir: run.dir,
      hp: run.hp,
      maxHp: run.maxHp,
      turn: run.turn,
      godId: run.godId,
      godTurns: run.godTurns,
      remoteDice: run.remoteDice,
    },
    phase: phaseFromPending(run.pending),
    pending: run.pending,
    selectDirMask: run.pending?.kind === 'dir' ? run.pending.selectDirs : 0,
    stamina,
  };
}

/* -------------------------------------------------------------------------- */
/* 奖励、表达式与兑换辅助                                                       */
/* -------------------------------------------------------------------------- */

function rewardLabel(reward: Reward): string {
  switch (reward.type) {
    case 'COPPER':
      return '铜钱';
    case 'GOLD':
      return '元宝';
    case 'SPIRIT':
      return '灵玉';
    case 'PLAYER_EXP':
      return '主公经验';
    case 'HERO_EXP':
      return '武将经验';
    case 'CURRENCY': {
      const id = reward.currencyId ?? '';
      return reward.currencyLabel ?? WALLET_CURRENCY_LABELS[id] ?? id ?? '货币';
    }
    case 'ITEM':
      return `道具(${reward.itemId ?? ''})`;
    default:
      return reward.type;
  }
}

function describeRewardList(rewards: readonly Reward[]): string {
  const merged = mergeRewards(rewards);
  if (merged.length === 0) return '';
  return merged.map((reward) => `${rewardLabel(reward)}×${reward.amount}`).join('、');
}

function addReward(rewards: Reward[], reward: Reward | null, godActive: boolean): void {
  if (!reward || reward.amount <= 0) return;
  if (godActive && (reward.type === 'COPPER' || reward.type === 'GOLD')) {
    rewards.push({ ...reward, amount: reward.amount * 2 });
    return;
  }
  rewards.push(reward);
}

function rollItemAmount(rng: SeededRng, item: TrialMazeResourceItem, level: number): number {
  try {
    let lo = evaluateMazeExpressionInt(item.minExpr, level);
    let hi = evaluateMazeExpressionInt(item.maxExpr, level);
    if (lo > hi) [lo, hi] = [hi, lo];
    if (hi <= 0) return 0;
    if (lo === hi) return lo;
    return rngInt(rng, lo, hi);
  } catch {
    return 0;
  }
}

function templateToReward(idtemplate: number | null, amount: number): Reward | null {
  if (idtemplate === null || amount <= 0) return null;
  switch (idtemplate) {
    case 8:
      return { type: 'COPPER', amount };
    case 14:
      return { type: 'GOLD', amount };
    case 16:
      return { type: 'PLAYER_EXP', amount };
    case 74:
      return { type: 'CURRENCY', currencyId: 'maze_silver_pick', currencyLabel: '银镐', amount };
    case 114:
      return { type: 'CURRENCY', currencyId: 'maze_black_iron', currencyLabel: '玄铁', amount };
    default:
      return null;
  }
}

function treasureLabel(treasure: number): string {
  switch (treasure) {
    case 8:
      return '铜钱';
    case 60:
      return '元宝';
    case 4:
      return '灵玉';
    case 3:
      return '主公经验';
    case 1:
      return '武将经验';
    case 18:
      return '橙魂';
    case 20:
      return '红魂';
    case 10:
      return '蓝魂';
    case 9:
      return '紫魂';
    default:
      return `珍宝#${treasure}`;
  }
}

function treasureToReward(treasure: number, amount: number): Reward | null {
  if (amount <= 0) return null;
  switch (treasure) {
    case 8:
      return { type: 'COPPER', amount };
    case 60:
      return { type: 'GOLD', amount };
    case 4:
      return { type: 'SPIRIT', amount };
    case 3:
      return { type: 'PLAYER_EXP', amount };
    case 1:
      return { type: 'HERO_EXP', amount };
    case 18:
      return { type: 'CURRENCY', currencyId: 'maze_soul_orange', currencyLabel: '橙魂', amount };
    case 20:
      return { type: 'CURRENCY', currencyId: 'maze_soul_red', currencyLabel: '红魂', amount };
    case 10:
      return { type: 'CURRENCY', currencyId: 'maze_soul_blue', currencyLabel: '蓝魂', amount };
    case 9:
      return { type: 'CURRENCY', currencyId: 'maze_soul_purple', currencyLabel: '紫魂', amount };
    default:
      return { type: 'CURRENCY', currencyId: `maze_treasure_${treasure}`, currencyLabel: treasureLabel(treasure), amount };
  }
}

function treasureWalletCurrency(treasure: number): string {
  switch (treasure) {
    case 18:
      return 'maze_soul_orange';
    case 20:
      return 'maze_soul_red';
    case 10:
      return 'maze_soul_blue';
    case 9:
      return 'maze_soul_purple';
    default:
      return `maze_treasure_${treasure}`;
  }
}

/* -------------------------------------------------------------------------- */
/* 事件解析（走格 / 战斗 / 机会 / 兑换）                                        */
/* -------------------------------------------------------------------------- */

interface WalkContext {
  file: TrialMazeTableFile;
  indexes: FileIndexes;
  maze: TrialMazeInfo;
  boardIndex: BoardIndex;
  rng: SeededRng;
  rewards: Reward[];
  now: number;
  message: string;
}

function boardResourceType(indexes: FileIndexes, resourceId: number): number {
  return indexes.resourcesById.get(resourceId)?.type ?? 0;
}

function pickObjectPool(
  indexes: FileIndexes,
  settingId: number,
  wantType: number,
  rng: SeededRng,
  fallback: number,
): number {
  const settings = indexes.objectSettingsBySetting.get(settingId) ?? [];
  const candidates = settings.filter((setting) => boardResourceType(indexes, setting.resourceId) === wantType);
  const picked = weightedPick(rng, candidates, (setting) => setting.w1 + setting.w2 + setting.w3);
  return picked?.resourceId ?? fallback;
}

function monsterLevelForPool(indexes: FileIndexes, poolId: number, mazeLevel: number): number {
  const metaItem = itemsForResource(indexes, poolId).find((item) => item.type === 6);
  const base = metaItem?.param0 && metaItem.param0 > 0 ? metaItem.param0 : 6;
  return Math.max(1, Math.min(120, base + Math.max(0, mazeLevel - 25)));
}

function grantBlockReward(run: RunState, cell: TrialMazeBoardCell, ctx: WalkContext): void {
  const level = ctx.maze.level;
  const godActive = run.godId > 0;
  const wantedByType: Record<number, number> = { 5: 8, 6: 74, 7: 14, 11: 114 };
  const wanted = wantedByType[cell.type] ?? 0;
  let granted = false;
  if (cell.resourceId !== null) {
    const items = itemsForResource(ctx.indexes, cell.resourceId).filter(
      (item) => item.type === 4 && item.idtemplate === wanted,
    );
    for (const item of items) {
      const amount = rollItemAmount(ctx.rng, item, level);
      const reward = templateToReward(item.idtemplate, amount);
      if (reward) {
        addReward(ctx.rewards, reward, godActive);
        granted = true;
      }
    }
  }
  if (!granted) {
    switch (cell.type) {
      case 5:
        addReward(ctx.rewards, { type: 'COPPER', amount: rngInt(ctx.rng, 50 * level + 900, 100 * level + 1800) }, godActive);
        break;
      case 6:
        addReward(ctx.rewards, { type: 'CURRENCY', currencyId: 'maze_silver_pick', currencyLabel: '银镐', amount: rngInt(ctx.rng, 1, 5) }, false);
        break;
      case 7:
        addReward(ctx.rewards, { type: 'GOLD', amount: rngInt(ctx.rng, 1, 5) }, godActive);
        break;
      case 11:
        addReward(ctx.rewards, { type: 'CURRENCY', currencyId: 'maze_black_iron', currencyLabel: '玄铁', amount: rngInt(ctx.rng, 50 * level, 100 * level) }, false);
        break;
      default:
        break;
    }
  }
}

function buildExchangeOffers(file: TrialMazeTableFile, rng: SeededRng): TrialMazeExchangeOffer[] {
  const deals: { weight: number; cost: { treasure: number; amount: number }; gain: { treasure: number; amount: number; param0: number | null } }[] = [];
  for (const row of file.worshipExchanges) {
    if (row.cost1.amount > 0 && row.gain1.amount > 0) {
      deals.push({ weight: row.weight, cost: row.cost1, gain: row.gain1 });
    }
    if (row.cost2.amount > 0 && row.gain2.amount > 0) {
      deals.push({ weight: row.weight, cost: row.cost2, gain: row.gain2 });
    }
  }
  const remaining = [...deals];
  const picked: typeof deals = [];
  while (picked.length < 3 && remaining.length > 0) {
    const choice = weightedPick(rng, remaining, (deal) => deal.weight);
    if (!choice) break;
    picked.push(choice);
    remaining.splice(remaining.indexOf(choice), 1);
  }
  return picked.map((deal, index) => ({
    offerId: index + 1,
    cost: { treasure: deal.cost.treasure, amount: deal.cost.amount, label: treasureLabel(deal.cost.treasure) },
    gain: {
      treasure: deal.gain.treasure,
      amount: deal.gain.amount,
      param0: deal.gain.param0 ?? null,
      label: treasureLabel(deal.gain.treasure),
    },
  }));
}

/** 走格落到目标格：处理事件；返回 true 表示本次移动应当停止。 */
function resolveLanding(run: RunState, cell: TrialMazeBoardCell, ctx: WalkContext): boolean {
  switch (cell.type) {
    case 1:
      return false;
    case 2: {
      const godActive = run.godId > 0;
      const bonus = ctx.maze.level * 1000;
      addReward(ctx.rewards, { type: 'COPPER', amount: bonus }, godActive);
      run.status = 'FINISHED';
      run.finishedAt = ctx.now;
      run.pending = null;
      ctx.message = `到达终点，迷宫通关！获得${describeRewardList([{ type: 'COPPER', amount: godActive ? bonus * 2 : bonus }])}`;
      return true;
    }
    case 3: {
      const poolId = pickObjectPool(ctx.indexes, ctx.maze.settingId, 6, ctx.rng, 701);
      const monsterLevel = monsterLevelForPool(ctx.indexes, poolId, ctx.maze.level);
      const monsterName = ctx.indexes.resourcesById.get(poolId)?.name ?? '迷宫守卫';
      run.pending = { kind: 'battle', cellId: cell.id, poolId, monsterLevel, monsterName };
      ctx.message = `遭遇怪物「${monsterName}」(Lv.${monsterLevel})，请迎战`;
      return true;
    }
    case 4: {
      if (run.hp < run.maxHp) {
        run.hp = Math.min(run.maxHp, run.hp + 1);
        ctx.message = '踩到生命格，生命 +1';
      } else {
        ctx.message = '生命已满，生命格未产生效果';
      }
      return false;
    }
    case 5:
    case 6:
    case 7:
    case 11: {
      const before = ctx.rewards.length;
      grantBlockReward(run, cell, ctx);
      const gained = describeRewardList(ctx.rewards.slice(before));
      const label = TRIAL_MAZE_BLOCK_LABELS[cell.type] ?? '资源格';
      cell.type = 1;
      cell.resourceId = null;
      ctx.message = gained ? `${label}：获得${gained}` : `${label}：空手而归`;
      return false;
    }
    case 8: {
      const poolId = cell.resourceId ?? 101;
      const diceItem = itemsForResource(ctx.indexes, poolId).find((item) => item.type === 12);
      const gain = diceItem?.idtemplate === 6 ? 3 : diceItem?.idtemplate === 4 ? 2 : 1;
      run.remoteDice += gain;
      cell.type = 1;
      cell.resourceId = null;
      ctx.message = `骰子格：获得遥控骰子×${gain}`;
      return false;
    }
    case 9: {
      if (cell.resourceId === null) {
        cell.type = 1;
        return false;
      }
      run.pending = { kind: 'chance', cellId: cell.id, poolId: cell.resourceId };
      ctx.message = '机会格：请抽取你的奇遇奖励';
      return true;
    }
    case 10: {
      const offers = buildExchangeOffers(ctx.file, ctx.rng);
      if (offers.length === 0) {
        cell.type = 1;
        return false;
      }
      run.pending = { kind: 'exchange', cellId: cell.id, offers };
      ctx.message = '遇到财神兑换，请选择一项交换';
      return true;
    }
    default:
      return false;
  }
}

/** 沿棋盘前进 steps 步；遇岔路暂停并写入 pending(dir)，遇事件触发对应待决状态。 */
function walkFrom(
  run: RunState,
  steps: number,
  cameFromCellId: number | null,
  ctx: WalkContext,
): void {
  const startCell = ctx.boardIndex.byPos.get(`${run.posX},${run.posY}`);
  if (!startCell) return;
  let cell = startCell;
  let remaining = steps;
  let cameFrom = cameFromCellId;
  while (remaining > 0 && run.status === 'ACTIVE') {
    let moves = neighborMoves(cell, ctx.boardIndex);
    if (cameFrom !== null && moves.length > 1) {
      const forward = moves.filter((move) => move.cell.id !== cameFrom);
      if (forward.length > 0) moves = forward;
    }
    if (moves.length === 0) return;
    if (moves.length > 1) {
      const selectDirs = moves.reduce((mask, move) => mask | (1 << move.dir), 0);
      run.pending = { kind: 'dir', fromCellId: cell.id, stepsLeft: remaining, selectDirs };
      ctx.message = '到达岔路口，请选择前进方向';
      return;
    }
    const move = moves[0]!;
    run.posX = move.cell.x;
    run.posY = move.cell.y;
    run.dir = move.dir;
    cameFrom = cell.id;
    cell = move.cell;
    remaining -= 1;
    const stop = resolveLanding(run, cell, ctx);
    if (stop) return;
  }
}

async function createRun(
  tx: DbExecutor,
  playerId: string,
  maze: TrialMazeInfo,
  file: TrialMazeTableFile,
  now: number,
  nextSeed: () => number,
): Promise<RunState> {
  const rawSeed = nextSeed();
  const seed = (Number.isFinite(rawSeed) ? Math.floor(rawSeed) : 1) >>> 0 || 1;
  const generated = generateTrialMazeBoard(maze, file, seed);
  const start = generated.board.cells.find((cell) => cell.id === generated.entranceCellId) ?? generated.board.cells[0]!;
  const run: RunState = {
    playerId,
    trialId: maze.trialId,
    seed,
    board: generated.board,
    posX: start.x,
    posY: start.y,
    dir: 0,
    hp: maze.startHp,
    maxHp: maze.startHp,
    turn: 0,
    godId: 0,
    godTurns: 0,
    remoteDice: 0,
    pending: null,
    status: 'ACTIVE',
    startedAt: now,
    finishedAt: 0,
    updatedAt: now,
  };
  await saveRun(tx, run, now);
  return run;
}

/* -------------------------------------------------------------------------- */
/* 对外接口：列表                                                               */
/* -------------------------------------------------------------------------- */

function buildListItems(
  file: TrialMazeTableFile,
  indexes: FileIndexes,
  playerLevel: number,
  runStatuses: ReadonlyMap<number, string>,
  nowSec: number,
): TrialMazeListResponse['mazes'] {
  return file.mazes.map((maze) => {
    const evaluation = evaluateUnlock(indexes, maze, playerLevel, runStatuses, nowSec);
    const runStatus = runStatuses.get(maze.trialId);
    let status: TrialMazeListResponse['mazes'][number]['status'];
    if (!evaluation.unlocked) status = 'LOCKED';
    else if (maze.schedule && !evaluation.windowOpen) status = 'WINDOW_CLOSED';
    else if (runStatus === 'ACTIVE') status = 'IN_PROGRESS';
    else if (runStatus === 'FINISHED') status = 'FINISHED';
    else status = 'AVAILABLE';
    return {
      trialId: maze.trialId,
      name: maze.name,
      type: maze.type,
      typeLabel: TRIAL_MAZE_TYPE_LABELS[maze.type] ?? '试炼迷宫',
      level: maze.level,
      enterLevel: maze.enterLevel,
      templateId: maze.templateId,
      unlocked: evaluation.unlocked,
      unlockHint: evaluation.unlockHint,
      windowOpen: evaluation.windowOpen,
      schedule: evaluation.schedule,
      status,
    };
  });
}

export async function getTrialMazeList(
  deps: TrialMazeServiceDeps,
  playerId: string,
  now: number,
): Promise<TrialMazeListResponse> {
  const file = await loadTrialMazeTable(deps.tables.dir);
  const indexes = indexesFor(file);
  const nowSec = Math.floor(now / 1000);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const staminaRow = await loadStamina(tx, playerId, now, file);
    const runStatuses = await loadRunStatuses(tx, playerId);
    return {
      stamina: buildStaminaView(staminaRow, file, nowSec),
      mazes: buildListItems(file, indexes, player.level, runStatuses, nowSec),
    };
  });
}

/* -------------------------------------------------------------------------- */
/* 对外接口：进入迷宫                                                           */
/* -------------------------------------------------------------------------- */

export async function enterTrialMaze(
  deps: TrialMazeServiceDeps,
  playerId: string,
  trialId: number,
  now: number,
  nextSeed: () => number,
): Promise<TrialMazeEnterResponse> {
  const file = await loadTrialMazeTable(deps.tables.dir);
  const indexes = indexesFor(file);
  const maze = indexes.mazeByTrial.get(trialId);
  if (!maze) throw appError('NOT_FOUND', `迷宫 ${trialId} 不存在`);
  const nowSec = Math.floor(now / 1000);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const staminaRow = await loadStamina(tx, playerId, now, file);
    const existingRaw = await loadRunRow(tx, playerId, trialId);
    let run: RunState;
    if (existingRaw) {
      const existing = mapRunRow(existingRaw);
      if (existing.status === 'ACTIVE' && existing.board.cells.length > 0) {
        run = existing;
      } else {
        const runStatuses = await loadRunStatuses(tx, playerId);
        assertCanEnter(indexes, maze, player.level, runStatuses, now);
        run = await createRun(tx, playerId, maze, file, now, nextSeed);
      }
    } else {
      const runStatuses = await loadRunStatuses(tx, playerId);
      assertCanEnter(indexes, maze, player.level, runStatuses, now);
      run = await createRun(tx, playerId, maze, file, now, nextSeed);
    }
    const playerState = await settlePlayerState(repos, deps.tables, playerId, now);
    return {
      run: buildRunView(run, file, maze, buildStaminaView(staminaRow, file, nowSec)),
      playerState,
    };
  });
}

/* -------------------------------------------------------------------------- */
/* 对外接口：统一动作分发                                                       */
/* -------------------------------------------------------------------------- */

interface ActionOutcome {
  result: number;
  message: string;
  rewards: Reward[];
  goldConsumed: number;
  dice: { value: number } | null;
  battleReport: BattleReport | null;
}

function fail(outcome: ActionOutcome, result: number, message: string): void {
  outcome.result = result;
  outcome.message = message;
  outcome.rewards = [];
  outcome.goldConsumed = 0;
  outcome.dice = null;
  outcome.battleReport = null;
}

async function chargeGold(
  repos: Repositories,
  playerId: string,
  amount: number,
  productKind: string,
  productRefId: string,
  idempotencyKey: string,
  now: number,
): Promise<boolean> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.gold < amount) return false;
  await repos.players.update(playerId, { gold: player.gold - amount, updatedAt: now });
  await repos.p97Consume.recordGold(playerId, {
    amount,
    productKind,
    productRefId,
    idempotencyKey,
    now,
  });
  return true;
}

async function buyMazeStamina(
  tx: DbExecutor,
  repos: Repositories,
  playerId: string,
  file: TrialMazeTableFile,
  staminaRow: StaminaRow,
  now: number,
  productKind: string,
  productRefId: string,
  extraGold: number,
): Promise<{ ok: true; goldConsumed: number } | { ok: false; result: number; message: string }> {
  const cfg = file.stamina;
  if (staminaRow.buyTimes >= cfg.buyLimit) {
    return { ok: false, result: TRIAL_MAZE_RESULT.CANNOT_BUY_STAMINA, message: '今日迷宫体力购买次数已用尽' };
  }
  if (staminaRow.stamina >= cfg.limit) {
    return { ok: false, result: TRIAL_MAZE_RESULT.CANNOT_BUY_STAMINA, message: '迷宫体力已满，无需购买' };
  }
  const cost = cfg.buyGold + extraGold;
  const charged = await chargeGold(
    repos,
    playerId,
    cost,
    productKind,
    productRefId,
    `maze:${productKind}:${playerId}:${now}:${staminaRow.buyTimes}`,
    now,
  );
  if (!charged) {
    return { ok: false, result: TRIAL_MAZE_RESULT.NO_GOLD, message: `元宝不足，购买需要 ${cost} 元宝` };
  }
  const wasFull = staminaRow.stamina >= cfg.limit;
  staminaRow.stamina = Math.min(cfg.limit, staminaRow.stamina + cfg.buyAmount);
  if (wasFull || staminaRow.stamina >= cfg.limit) staminaRow.staminaAt = Math.floor(now / 1000);
  staminaRow.buyTimes += 1;
  await persistStaminaRow(tx, staminaRow, now);
  return { ok: true, goldConsumed: cost };
}

async function deductTreasure(
  repos: Repositories,
  playerId: string,
  treasure: number,
  amount: number,
  now: number,
): Promise<'ok' | 'insufficient' | 'unsupported'> {
  if (treasure === 8 || treasure === 60 || treasure === 4) {
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (treasure === 8) {
      if (player.copper < amount) return 'insufficient';
      await repos.players.update(playerId, { copper: player.copper - amount, updatedAt: now });
      return 'ok';
    }
    if (treasure === 60) {
      if (player.gold < amount) return 'insufficient';
      await repos.players.update(playerId, { gold: player.gold - amount, updatedAt: now });
      return 'ok';
    }
    if (player.spirit < amount) return 'insufficient';
    await repos.players.update(playerId, { spirit: player.spirit - amount, updatedAt: now });
    return 'ok';
  }
  if (treasure === 3 || treasure === 1) return 'unsupported';
  const currencyId = treasureWalletCurrency(treasure);
  const spent = await repos.wp7.currencies.trySpend(playerId, currencyId, amount, now);
  return spent ? 'ok' : 'insufficient';
}

function lotteryItemRewards(
  item: TrialMazeResourceItem,
  level: number,
  rng: SeededRng,
  rewards: Reward[],
  godActive: boolean,
): number {
  // 原版抽奖道具模板归一化映射：骰子类 → 遥控骰子；其余按模板前缀映射到现有钱包/货币，避免产生无法消费的孤立道具。
  const code = item.idtemplate ?? 0;
  if (item.type === 4) {
    const amount = rollItemAmount(rng, item, level);
    addReward(rewards, templateToReward(item.idtemplate, amount), godActive);
    return 0;
  }
  if (code === 2) return 1;
  if (code === 4) return 2;
  if (code === 6) return 3;
  const prefix = Math.floor(code / 100);
  const step = Math.max(1, Math.round((code % 100) / 2));
  if (prefix === 16) {
    addReward(rewards, { type: 'GOLD', amount: Math.max(1, Math.ceil(step / 3)) }, godActive);
  } else if (prefix === 14) {
    addReward(rewards, { type: 'CURRENCY', currencyId: 'maze_silver_pick', currencyLabel: '银镐', amount: step }, false);
  } else if (prefix === 12) {
    addReward(rewards, { type: 'COPPER', amount: step * (50 * level + 900) }, godActive);
  } else if (prefix === 8) {
    addReward(rewards, { type: 'PLAYER_EXP', amount: step * level * level }, false);
  } else if (code === 202) {
    addReward(rewards, { type: 'CURRENCY', currencyId: 'maze_silver_pick', currencyLabel: '银镐', amount: step }, false);
  } else {
    addReward(rewards, { type: 'COPPER', amount: step * (50 * level + 900) }, godActive);
  }
  return 0;
}

function buildEnemyLineup(
  tables: LoadedTables,
  run: RunState,
  pending: Extract<TrialMazePendingEvent, { kind: 'battle' }>,
): StageEnemy[] {
  const pool = tables.heroes.filter((hero) => !hero.isMainHero);
  const candidates = pool.length >= 3 ? pool : tables.heroes;
  if (candidates.length === 0) throw appError('INTERNAL_ERROR', '武将配置表为空，无法生成迷宫怪物');
  const seen = new Set<string>();
  const ordered = [...candidates].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const start = mixSeed(run.seed, run.turn, pending.cellId, pending.poolId) % ordered.length;
  const level = Math.max(1, Math.min(120, pending.monsterLevel));
  const enemyCount = Math.min(3, ordered.length);
  const enemies: StageEnemy[] = [];
  for (let offset = 0; offset < ordered.length && enemies.length < enemyCount; offset += 1) {
    const hero = ordered[(start + offset) % ordered.length]!;
    if (seen.has(hero.id)) continue;
    seen.add(hero.id);
    enemies.push({ heroId: hero.id, level, slot: enemies.length, star: 1 });
  }
  return enemies;
}

export async function applyTrialMazeAction(
  deps: TrialMazeServiceDeps,
  playerId: string,
  trialId: number,
  input: TrialMazeActionRequest,
  now: number,
  nextSeed: () => number,
): Promise<TrialMazeActionResponse> {
  const file = await loadTrialMazeTable(deps.tables.dir);
  const indexes = indexesFor(file);
  const maze = indexes.mazeByTrial.get(trialId);
  if (!maze) throw appError('NOT_FOUND', `迷宫 ${trialId} 不存在`);
  const nowSec = Math.floor(now / 1000);
  const action = input.action;

  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const staminaRow = await loadStamina(tx, playerId, now, file);
    const existingRaw = await loadRunRow(tx, playerId, trialId);
    let run: RunState;
    if (existingRaw) {
      run = mapRunRow(existingRaw);
    } else {
      const runStatuses = await loadRunStatuses(tx, playerId);
      assertCanEnter(indexes, maze, player.level, runStatuses, now);
      run = await createRun(tx, playerId, maze, file, now, nextSeed);
    }

    const outcome: ActionOutcome = {
      result: TRIAL_MAZE_RESULT.OK,
      message: '',
      rewards: [],
      goldConsumed: 0,
      dice: null,
      battleReport: null,
    };
    const isBuyAction =
      action === TRIAL_MAZE_ACTION.BUY_STAMINA ||
      action === TRIAL_MAZE_ACTION.BUY_REMOTE_DICE ||
      action === TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE ||
      action === TRIAL_MAZE_ACTION.BUY_STAMINA_REMOTE_DICE;
    let runDirty = false;
    let runSaved = false;

    const saveIfNeeded = async (): Promise<void> => {
      if (runDirty && !runSaved) {
        await saveRun(tx, run, now);
        runSaved = true;
      }
    };

    if (run.status !== 'ACTIVE' && action !== TRIAL_MAZE_ACTION.SETTLE && action !== TRIAL_MAZE_ACTION.BUY_STAMINA) {
      fail(outcome, TRIAL_MAZE_RESULT.INVALID_MAZE, run.status === 'FINISHED' ? '本局迷宫已结束，请重新进入开始新的一局' : '生命已耗尽，请重新进入开始新的一局');
    } else if (run.status !== 'ACTIVE' && isBuyAction && action !== TRIAL_MAZE_ACTION.BUY_STAMINA) {
      // 非体力购买类消费动作需要局内进行中（已在上面拦截）。
    } else {
      const boardIndex = indexBoard(run.board);
      const progress: { rewards: Reward[]; message: string } = { rewards: [], message: '' };

      switch (action) {
        case TRIAL_MAZE_ACTION.DICE:
        case TRIAL_MAZE_ACTION.REMOTE_DICE: {
          if (run.pending) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '当前有待处理事件，请先完成后再掷骰');
            break;
          }
          if (!Number.isInteger(input.action)) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '非法动作');
            break;
          }
          if (staminaRow.stamina <= 0) {
            fail(outcome, TRIAL_MAZE_RESULT.NO_STAMINA, '迷宫体力不足，无法掷骰');
            break;
          }
          let diceValue: number;
          const diceRng = createSeededRng(mixSeed(run.seed, run.turn + 1, run.posX, run.posY, 0xd1ce));
          if (action === TRIAL_MAZE_ACTION.REMOTE_DICE) {
            const need = input.diceNum;
            if (need === undefined || !Number.isInteger(need) || need < 1 || need > 6) {
              fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '遥控骰子需要指定 1-6 的点数');
              break;
            }
            if (run.remoteDice <= 0) {
              fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '遥控骰子不足，无法指定点数');
              break;
            }
            diceValue = need;
            run.remoteDice -= 1;
          } else {
            diceValue = rngInt(diceRng, 1, 6);
          }
          if (staminaRow.stamina >= file.stamina.limit) staminaRow.staminaAt = nowSec;
          staminaRow.stamina -= 1;
          await persistStaminaRow(tx, staminaRow, now);
          run.turn += 1;
          run.pending = null;
          runDirty = true;
          const walkCtx: WalkContext = {
            file,
            indexes,
            maze,
            boardIndex,
            rng: createSeededRng(mixSeed(run.seed, run.turn, run.posX, run.posY, 0x57a7)),
            rewards: progress.rewards,
            now,
            message: '',
          };
          walkFrom(run, diceValue, null, walkCtx);
          if (run.godId > 0) {
            run.godTurns = Math.max(0, run.godTurns - 1);
            if (run.godTurns === 0) {
              run.godId = 0;
              walkCtx.message = `${walkCtx.message ? `${walkCtx.message}；` : ''}神仙附身效果已结束`;
            }
          }
          outcome.dice = { value: diceValue };
          outcome.message = `掷出 ${diceValue} 点${walkCtx.message ? `，${walkCtx.message}` : ''}`;
          break;
        }
        case TRIAL_MAZE_ACTION.SELECT_DIR: {
          const pending = run.pending;
          if (!pending || pending.kind !== 'dir') {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '当前没有待选择的岔路');
            break;
          }
          const dir = input.selectDir;
          if (dir === undefined || !Number.isInteger(dir) || dir < 0 || dir > 3 || (pending.selectDirs & (1 << dir)) === 0) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '该方向不可通行，请选择可用的岔路方向');
            break;
          }
          const fromCell = boardIndex.byId.get(pending.fromCellId);
          const move = fromCell
            ? neighborMoves(fromCell, boardIndex).find((item) => item.dir === dir && item.cell.id !== fromCell.id)
            : undefined;
          if (!fromCell || !move) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '该方向不可通行，请选择可用的岔路方向');
            break;
          }
          const stepsLeft = pending.stepsLeft - 1;
          run.pending = null;
          run.posX = move.cell.x;
          run.posY = move.cell.y;
          run.dir = dir;
          runDirty = true;
          const walkCtx: WalkContext = {
            file,
            indexes,
            maze,
            boardIndex,
            rng: createSeededRng(mixSeed(run.seed, run.turn, run.posX, run.posY, 0x57a7)),
            rewards: progress.rewards,
            now,
            message: '',
          };
          const stop = resolveLanding(run, move.cell, walkCtx);
          if (!stop && stepsLeft > 0) walkFrom(run, stepsLeft, fromCell.id, walkCtx);
          outcome.message = `已选择方向${walkCtx.message ? `，${walkCtx.message}` : ''}`;
          break;
        }
        case TRIAL_MAZE_ACTION.FIGHT: {
          const pending = run.pending;
          if (!pending || pending.kind !== 'battle') {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '当前没有待迎战的怪物');
            break;
          }
          const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
          const battleContext = await loadPlayerBattleContext(repos, deps.tables, playerId, techSpirit, {
            fairyId: player.fairyId ?? null,
          });
          if (battleContext.units.length === 0) {
            throw appError('FORMATION_INVALID', '请先布阵再迎战迷宫怪物');
          }
          const enemyUnits = buildEnemyUnits(buildEnemyLineup(deps.tables, run, pending), deps.tables);
          const battleSeed = mixSeed(run.seed, run.turn, pending.cellId, pending.poolId, 0xba771e);
          const battleReport = simulateBattle({
            mode: 'PVE',
            seed: battleSeed,
            maxRounds: 30,
            units: [...battleContext.units, ...enemyUnits],
            ...(battleContext.spiritBeast ? { spiritBeasts: { PLAYER: battleContext.spiritBeast } } : {}),
          });
          outcome.battleReport = battleReport;
          const cell = boardIndex.byId.get(pending.cellId);
          run.pending = null;
          runDirty = true;
          if (battleReport.summary.winnerSide === 'PLAYER') {
            const level = maze.level;
            const godActive = run.godId > 0;
            const before = progress.rewards.length;
            const rewardItems = itemsForResource(indexes, pending.poolId).filter((item) => item.type === 4);
            const fightRng = createSeededRng(mixSeed(run.seed, run.turn, pending.cellId, 0xf16b7));
            for (const item of rewardItems) {
              const amount = rollItemAmount(fightRng, item, level);
              addReward(progress.rewards, templateToReward(item.idtemplate, amount), godActive);
            }
            if (progress.rewards.length === before) {
              addReward(progress.rewards, { type: 'COPPER', amount: rngInt(fightRng, 100 * level, 200 * level) }, godActive);
            }
            if (cell) {
              cell.type = 1;
              cell.resourceId = null;
            }
            outcome.message = `战斗胜利！获得${describeRewardList(progress.rewards.slice(before)) || '奖励'}`;
          } else {
            run.hp = Math.max(0, run.hp - 1);
            if (run.hp <= 0) {
              run.status = 'HP_0';
              run.finishedAt = now;
              outcome.message = '战斗失败，生命耗尽，本局结束';
            } else {
              outcome.message = `战斗失败，生命 -1（剩余 ${run.hp}/${run.maxHp}）`;
            }
          }
          break;
        }
        case TRIAL_MAZE_ACTION.MONEY_LOTTERY:
        case TRIAL_MAZE_ACTION.CHANCE_LOTTERY: {
          const pending = run.pending;
          if (!pending || pending.kind !== 'chance') {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '当前没有可抽取的机会事件');
            break;
          }
          const candidates = itemsForResource(indexes, pending.poolId).filter(
            (item) => item.type === 16 || item.type === 4,
          );
          const chanceRng = createSeededRng(mixSeed(run.seed, run.turn, pending.cellId, pending.poolId, 0xc4aace));
          const picked = weightedPick(chanceRng, candidates, (item) => item.weight);
          if (!picked) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '机会池为空，无法抽奖');
            break;
          }
          const before = progress.rewards.length;
          const diceGain = lotteryItemRewards(picked, maze.level, chanceRng, progress.rewards, run.godId > 0);
          if (diceGain > 0) run.remoteDice += diceGain;
          const cell = boardIndex.byId.get(pending.cellId);
          if (cell) {
            cell.type = 1;
            cell.resourceId = null;
          }
          run.pending = null;
          runDirty = true;
          const gainedText =
            diceGain > 0
              ? `遥控骰子×${diceGain}`
              : describeRewardList(progress.rewards.slice(before)) || '神秘奖励';
          outcome.message = `机会抽奖：获得${gainedText}`;
          break;
        }
        case TRIAL_MAZE_ACTION.SUMMON_GOD: {
          if (run.pending) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '当前有待处理事件，请先完成');
            break;
          }
          if (run.godId !== 0) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '当前已有神仙附身');
            break;
          }
          const godRng = createSeededRng(mixSeed(run.seed, run.turn, 0x60d));
          const godId = pickObjectPool(indexes, maze.settingId, 8, godRng, 401);
          run.godId = godId;
          run.godTurns = maze.godTurnNum;
          runDirty = true;
          const godName = godId === 402 ? '隐世神仙' : '财神';
          const info = file.worshipInfos.length > 0 ? file.worshipInfos[rngInt(godRng, 0, file.worshipInfos.length - 1)] : undefined;
          outcome.message = `神仙祈福：${godName}附身，接下来 ${maze.godTurnNum} 次掷骰期间铜钱/元宝收益与终点奖励翻倍${info?.text ? `（${info.text}）` : ''}`;
          break;
        }
        case TRIAL_MAZE_ACTION.BANISH_GOD: {
          if (run.godId === 0) {
            fail(outcome, TRIAL_MAZE_RESULT.NO_GOD, '当前没有神仙附身');
            break;
          }
          run.godId = 0;
          run.godTurns = 0;
          runDirty = true;
          outcome.message = '已送走附身神仙';
          break;
        }
        case TRIAL_MAZE_ACTION.BUY_STAMINA: {
          const bought = await buyMazeStamina(tx, repos, playerId, file, staminaRow, now, 'maze_stamina', `trial:${trialId}`, 0);
          if (!bought.ok) {
            fail(outcome, bought.result, bought.message);
          } else {
            outcome.goldConsumed = bought.goldConsumed;
            outcome.message = `购买迷宫体力成功，当前体力 ${staminaRow.stamina}/${file.stamina.limit}`;
          }
          break;
        }
        case TRIAL_MAZE_ACTION.BUY_REMOTE_DICE: {
          if (run.status !== 'ACTIVE') {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_MAZE, '本局迷宫已结束，无法购买遥控骰子');
            break;
          }
          const charged = await chargeGold(
            repos,
            playerId,
            TRIAL_MAZE_REMOTE_DICE_GOLD,
            'maze_remote_dice',
            `trial:${trialId}`,
            `maze:maze_remote_dice:${playerId}:${now}:${run.turn}`,
            now,
          );
          if (!charged) {
            fail(outcome, TRIAL_MAZE_RESULT.NO_GOLD, `元宝不足，购买遥控骰子需要 ${TRIAL_MAZE_REMOTE_DICE_GOLD} 元宝`);
            break;
          }
          run.remoteDice += 1;
          runDirty = true;
          outcome.goldConsumed = TRIAL_MAZE_REMOTE_DICE_GOLD;
          outcome.message = `花费 ${TRIAL_MAZE_REMOTE_DICE_GOLD} 元宝购买遥控骰子×1`;
          break;
        }
        case TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE:
        case TRIAL_MAZE_ACTION.BUY_STAMINA_REMOTE_DICE: {
          if (run.status !== 'ACTIVE') {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_MAZE, '本局迷宫已结束，无法购买体力与遥控骰子');
            break;
          }
          const diceCount = action === TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE ? 1 : 2;
          const productKind = diceCount === 1 ? 'maze_stamina_move_pack' : 'maze_stamina_remote_pack';
          const bought = await buyMazeStamina(
            tx,
            repos,
            playerId,
            file,
            staminaRow,
            now,
            productKind,
            `trial:${trialId}`,
            TRIAL_MAZE_REMOTE_DICE_GOLD * diceCount,
          );
          if (!bought.ok) {
            fail(outcome, bought.result, bought.message);
            break;
          }
          run.remoteDice += diceCount;
          runDirty = true;
          outcome.goldConsumed = bought.goldConsumed;
          outcome.message = `购买体力×${file.stamina.buyAmount}并获赠遥控骰子×${diceCount}，当前体力 ${staminaRow.stamina}/${file.stamina.limit}`;
          break;
        }
        case TRIAL_MAZE_ACTION.SELECT_EXCHANGE: {
          const pending = run.pending;
          if (!pending || pending.kind !== 'exchange') {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '当前没有可进行的财神兑换');
            break;
          }
          const offerId = input.offerId;
          if (offerId === undefined) {
            // 不传 offerId 视为放弃本次兑换，避免资源不足时在兑换事件上死锁。
            const skippedCell = boardIndex.byId.get(pending.cellId);
            if (skippedCell) {
              skippedCell.type = 1;
              skippedCell.resourceId = null;
            }
            run.pending = null;
            runDirty = true;
            outcome.message = '已放弃本次财神兑换';
            break;
          }
          if (!Number.isInteger(offerId)) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_EXCHANGE, '请选择有效的兑换项');
            break;
          }
          const offer = pending.offers.find((item) => item.offerId === offerId);
          if (!offer) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_EXCHANGE, '兑换项不存在或已失效');
            break;
          }
          const deduction = await deductTreasure(repos, playerId, offer.cost.treasure, offer.cost.amount, now);
          if (deduction === 'unsupported') {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_EXCHANGE, '该兑换项所需资源暂不支持扣除');
            break;
          }
          if (deduction === 'insufficient') {
            fail(outcome, TRIAL_MAZE_RESULT.NO_ENOUGH_RESOURCE, `资源不足：需要 ${offer.cost.label}×${offer.cost.amount}`);
            break;
          }
          addReward(progress.rewards, treasureToReward(offer.gain.treasure, offer.gain.amount), false);
          const cell = boardIndex.byId.get(pending.cellId);
          if (cell) {
            cell.type = 1;
            cell.resourceId = null;
          }
          run.pending = null;
          runDirty = true;
          outcome.message = `财神兑换成功：消耗 ${offer.cost.label}×${offer.cost.amount}，获得 ${offer.gain.label}×${offer.gain.amount}`;
          break;
        }
        case TRIAL_MAZE_ACTION.SETTLE: {
          if (run.status === 'FINISHED') {
            outcome.message = '本局已结算';
            break;
          }
          run.status = 'FINISHED';
          run.finishedAt = now;
          run.pending = null;
          runDirty = true;
          outcome.message = '已退出迷宫并完成本局结算';
          break;
        }
        default: {
          fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '未知的迷宫动作');
          break;
        }
      }
      outcome.rewards = mergeRewards(progress.rewards);
    }

    if (outcome.result === TRIAL_MAZE_RESULT.OK && outcome.rewards.length > 0) {
      const applied = await applyRewards(repos, deps.tables, playerId, outcome.rewards, now);
      outcome.rewards = mergeRewards(applied);
    } else if (outcome.result !== TRIAL_MAZE_RESULT.OK) {
      outcome.rewards = [];
    }
    await saveIfNeeded();
    const playerState = await settlePlayerState(repos, deps.tables, playerId, now);
    return {
      action,
      result: outcome.result,
      message: outcome.message,
      run: buildRunView(run, file, maze, buildStaminaView(staminaRow, file, nowSec)),
      rewards: outcome.rewards,
      goldConsumed: outcome.goldConsumed,
      dice: outcome.dice,
      battleReport: outcome.battleReport,
      playerState,
    };
  });
}

export type { PlayerStateResponse };
