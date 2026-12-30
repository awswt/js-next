/**
 * Wave 6B · T6B-7 大富翁试炼迷宫 / 限时试炼迷宫领域服务（服务端权威）。
 *
 * - 配置：`data/tables/seed/trial-maze.json`（scripts/extract/build-trial-maze.py 从原版 maze_* 表导出）。
 * - 持久化：`player_maze_stamina`（全局迷宫体力）与 `player_maze_runs`（每玩家每迷宫一局，幂等建表）。
 * - 所有体力扣减、元宝扣费、资源兑换、发奖与战斗模拟全部在同一数据库事务内完成。
 * - 棋盘生成与所有随机事件均来自持久化种子 + 局内回合的确定性 PRNG，同种子可 100% 复现。
 * - 数值公式（param1_min_expr / max_expr）通过 @js/shared 白名单递归下降求值器计算，禁止动态执行字符串。
 */
import { randomUUID } from 'node:crypto';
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
  resolveTreasureCost,
  resolveTreasureReward,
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
  type TrialMazeChanceResult,
  type TrialMazeEnterResponse,
  type TrialMazeExchangeOffer,
  type TrialMazeInfo,
  type TrialMazeLayoutCell,
  type TrialMazeListResponse,
  type TrialMazeMoneyGodBonus,
  type TrialMazeObjectSetting,
  type TrialMazePendingEvent,
  type TrialMazePrices,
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
import { recordActivityQuestEvent } from './quests.js';

/* -------------------------------------------------------------------------- */
/* 常量                                                                        */
/* -------------------------------------------------------------------------- */

const TRIAL_MAZE_BUY_TEMPLATE_IDS = {
  staminaTiers: [52, 53, 54, 55],
  remoteDice: 56,
  summonGod: 57,
  banishGod: 58,
} as const;
const TRIAL_MAZE_GOD_MONEY = 2;
const TRIAL_MAZE_GOD_LUCKY = 3;
const TRIAL_MAZE_GOD_BATTLE = 4;
const TRIAL_MAZE_GOD_POOR = 5;
const TRIAL_MAZE_GOD_UNLUCKY = 6;
const TRIAL_MAZE_GOD_NAMES: Readonly<Record<number, string>> = {
  2: '财神',
  3: '福神',
  4: '战神',
  5: '穷神',
  6: '衰神',
};
const TRIAL_MAZE_TYPE_LABELS: Readonly<Record<number, string>> = {
  1: '寻游迷宫',
  2: '隐藏迷宫',
  3: '限时活动',
  4: '资源迷宫',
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
  // 原版布局坐标经过 protobuf ZigZag 解码后是有符号整数，导出保留原值；落库棋盘统一平移到从 (0,0) 开始。
  const minX = Math.min(...sorted.map((cell) => cell.x));
  const minY = Math.min(...sorted.map((cell) => cell.y));
  const maxX = Math.max(...sorted.map((cell) => cell.x));
  const maxY = Math.max(...sorted.map((cell) => cell.y));
  // 解码后的布局 type：1=入口，2=出口，3=普通格（原版 _maze_layout_template.TYPE）。
  const entranceRaw = sorted.find((cell) => cell.type === 1) ?? sorted[0]!;
  const exitRaw = sorted.find((cell) => cell.type === 2 && cell !== entranceRaw) ?? null;
  const entranceId = sorted.indexOf(entranceRaw) + 1;
  const rawById = new Map<number, TrialMazeLayoutCell>();
  sorted.forEach((cell, index) => rawById.set(index + 1, cell));
  const rawByPos = new Map<string, number>();
  sorted.forEach((cell, index) => rawByPos.set(`${cell.x},${cell.y}`, index + 1));

  // 严格只沿 connect 位图（bit0 左 / bit1 右 / bit2 上 / bit3 下）遍历；与 runtime neighborMoves 完全一致。
  const distances = new Map<number, number>([[entranceId, 0]]);
  const queue: number[] = [entranceId];
  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const current = rawById.get(currentId)!;
    for (let dir = 0; dir < TRIAL_MAZE_DIRECTIONS.length; dir += 1) {
      if ((current.connect & (1 << dir)) === 0) continue;
      const delta = TRIAL_MAZE_DIRECTIONS[dir]!;
      const nextId = rawByPos.get(`${current.x + delta.dx},${current.y + delta.dy}`);
      if (nextId === undefined || distances.has(nextId)) continue;
      distances.set(nextId, (distances.get(currentId) ?? 0) + 1);
      queue.push(nextId);
    }
  }

  let exitId: number;
  const markedExitId = exitRaw ? sorted.indexOf(exitRaw) + 1 : null;
  if (markedExitId !== null && markedExitId !== entranceId && distances.has(markedExitId)) {
    exitId = markedExitId;
  } else {
    // 模板缺失出口标记（模板 16 / 66）或出口不可达时：取沿 connect 距入口 BFS 最远的可达格，绝不选入口。
    let bestId = -1;
    let bestDistance = -1;
    for (const [cellId, distance] of distances) {
      if (cellId === entranceId) continue;
      if (distance > bestDistance || (distance === bestDistance && cellId > bestId)) {
        bestId = cellId;
        bestDistance = distance;
      }
    }
    if (bestId === -1) {
      const fallback = sorted.findIndex((_, index) => index + 1 !== entranceId);
      bestId = fallback >= 0 ? fallback + 1 : entranceId;
    }
    exitId = bestId;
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
    const x = raw.x - minX;
    const y = raw.y - minY;
    if (id === entranceId) {
      return { id, x, y, connect: raw.connect, type: 1, resourceId: null, param0: null };
    }
    if (id === exitId) {
      return { id, x, y, connect: raw.connect, type: 2, resourceId: null, param0: null };
    }
    const picked = weightedPick(rng, pool, (setting) => setting.weight) ?? pool[0]!;
    const assetType = picked.assetType;
    // ref: blockSettings assetType=3 引用小怪战斗收益池（如 monster_res），不是 object pool。
    const resourceId =
      assetType === 4 || assetType === 10 ? null : (picked.resourceId ?? null);
    return { id, x, y, connect: raw.connect, type: assetType, resourceId, param0: null };
  });
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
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
  const moves: NeighborMove[] = [];
  for (let dir = 0; dir < TRIAL_MAZE_DIRECTIONS.length; dir += 1) {
    if ((cell.connect & (1 << dir)) === 0) continue;
    const delta = TRIAL_MAZE_DIRECTIONS[dir]!;
    const target = index.byPos.get(`${cell.x + delta.dx},${cell.y + delta.dy}`);
    if (target) moves.push({ dir, cell: target });
  }
  return moves;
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
    nextBuyGold: staminaGoldForNextBuy(row.buyTimes + 1, file),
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
  const status =
    raw.status === 'FINISHED' ||
    raw.status === 'ABANDONED' ||
    raw.status === 'HP_0' ||
    raw.status === 'TURN_0'
      ? raw.status
      : 'ACTIVE';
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

interface RunStatusInfo {
  status: string;
  clearedEver: boolean;
}

function evaluateUnlock(
  indexes: FileIndexes,
  maze: TrialMazeInfo,
  playerLevel: number,
  runStatuses: ReadonlyMap<number, RunStatusInfo>,
  nowSec: number,
): UnlockEvaluation {
  const now = nowSec;
  const windowOpen = !maze.schedule || (now >= maze.schedule.start && now <= maze.schedule.end);
  let unlocked: boolean;
  let unlockHint = '';
  if (maze.type === 1 && maze.trialId > 1) {
    const prev = indexes.mazeByTrial.get(maze.trialId - 1);
    const prevFinished =
      prev !== undefined &&
      prev.type === 1 &&
      (runStatuses.get(prev.trialId)?.status === 'FINISHED' || runStatuses.get(prev.trialId)?.clearedEver === true);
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
  if (unlocked && maze.type === 3 && !windowOpen) {
    unlockHint = '限时迷宫不在开放时间内';
  }
  return { unlocked, unlockHint, windowOpen, schedule: maze.schedule };
}

function assertCanEnter(
  indexes: FileIndexes,
  maze: TrialMazeInfo,
  playerLevel: number,
  runStatuses: ReadonlyMap<number, RunStatusInfo>,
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

async function loadRunStatuses(tx: DbExecutor, playerId: string): Promise<Map<number, RunStatusInfo>> {
  const rows = await selectRows<{ trial_id: number | string; status: string; board_json?: string }>(
    tx,
    sql`SELECT trial_id, status, board_json FROM player_maze_runs WHERE player_id = ${playerId}`,
  );
  const map = new Map<number, RunStatusInfo>();
  for (const row of rows) {
    let historyFinished = false;
    try {
      const board = JSON.parse(String(row.board_json ?? '{}')) as { historyFinished?: unknown };
      historyFinished = board.historyFinished === true;
    } catch {
      historyFinished = false;
    }
    const status = String(row.status);
    map.set(Number(row.trial_id), { status, clearedEver: status === 'FINISHED' || historyFinished });
  }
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
  const turnLimit = maze.turnLimit;
  const turnRemaining = turnLimit > 0 ? Math.max(0, turnLimit - run.turn) : null;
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
    turnLimit,
    turnRemaining,
    stamina,
  };
}

/* -------------------------------------------------------------------------- */
/* 奖励、表达式与兑换辅助                                                       */
/* -------------------------------------------------------------------------- */

const REWARD_ITEM_LABELS: Readonly<Record<string, string>> = {
  item_consumable_spirit_food: '灵兽仙果',
  item_mat_enhance_stone: '强化石',
  item_mat_xuantie: '玄铁',
};

function rewardLabel(reward: Reward): string {
  switch (reward.type) {
    case 'COPPER':
      return '铜钱';
    case 'GOLD':
      return '元宝';
    case 'SPIRIT':
      return '灵气';
    case 'PLAYER_EXP':
      return '经验值';
    case 'HERO_EXP':
      return '武将经验';
    case 'STAMINA':
      return '体力';
    case 'FRIENDSHIP':
      return '友情点';
    case 'CURRENCY': {
      const id = reward.currencyId ?? '';
      return reward.currencyLabel ?? id ?? '货币';
    }
    case 'ITEM':
      return REWARD_ITEM_LABELS[reward.itemId ?? ''] ?? `道具(${reward.itemId ?? ''})`;
    default:
      return reward.type;
  }
}

function describeRewardList(rewards: readonly Reward[]): string {
  const merged = mergeRewards(rewards);
  if (merged.length === 0) return '';
  return merged.map((reward) => `${rewardLabel(reward)}×${reward.amount}`).join('、');
}

function godAdjustedReward(reward: Reward | null, godId: number): Reward | null {
  if (!reward || reward.amount <= 0) return null;
  if (godId === TRIAL_MAZE_GOD_LUCKY) {
    return { ...reward, amount: Math.max(1, Math.floor((reward.amount * 120) / 100)) };
  }
  if (godId === TRIAL_MAZE_GOD_POOR) {
    return { ...reward, amount: Math.max(1, Math.floor((reward.amount * 80) / 100)) };
  }
  return reward;
}

function addReward(rewards: Reward[], reward: Reward | null, godId: number): Reward | null {
  const adjusted = godAdjustedReward(reward, godId);
  if (!adjusted) return null;
  rewards.push(adjusted);
  return adjusted;
}

function buyTemplateGold(file: TrialMazeTableFile, id: number): number {
  const template = file.buyTemplates.find((row) => row.id === id);
  if (!template) throw new Error(`trial-maze seed missing buy_templates id ${id}`);
  return template.gold;
}

function readTrialMazePrices(file: TrialMazeTableFile): TrialMazePrices {
  return {
    remoteDiceGold: buyTemplateGold(file, TRIAL_MAZE_BUY_TEMPLATE_IDS.remoteDice),
    summonGodGold: buyTemplateGold(file, TRIAL_MAZE_BUY_TEMPLATE_IDS.summonGod),
    banishGodGold: buyTemplateGold(file, TRIAL_MAZE_BUY_TEMPLATE_IDS.banishGod),
  };
}

function staminaGoldForNextBuy(nextBuyTimes: number, file: TrialMazeTableFile): number {
  const tiers = file.buyTemplates
    .filter((row) => (TRIAL_MAZE_BUY_TEMPLATE_IDS.staminaTiers as readonly number[]).includes(row.id))
    .sort((left, right) => left.countMin - right.countMin);
  if (tiers.length === 0) throw new Error('trial-maze seed missing MAZE_STAMINA buy templates');
  const tier =
    tiers.find((row) => nextBuyTimes >= row.countMin && nextBuyTimes <= row.countMax) ?? tiers[tiers.length - 1]!;
  return tier.gold;
}

function cellsWithinSteps(index: BoardIndex, startCellId: number, maxSteps: number): TrialMazeBoardCell[] {
  const start = index.byId.get(startCellId);
  if (!start) return [];
  const seen = new Set<number>([start.id]);
  const queue: Array<{ cell: TrialMazeBoardCell; distance: number }> = [{ cell: start, distance: 0 }];
  const result: TrialMazeBoardCell[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.distance > 0) result.push(current.cell);
    if (current.distance >= maxSteps) continue;
    for (const move of neighborMoves(current.cell, index)) {
      if (seen.has(move.cell.id)) continue;
      seen.add(move.cell.id);
      queue.push({ cell: move.cell, distance: current.distance + 1 });
    }
  }
  return result;
}

function placeNearbyGoodGods(board: TrialMazeBoard, entranceCellId: number): void {
  const index = indexBoard(board);
  const candidates = cellsWithinSteps(index, entranceCellId, 10).filter(
    (cell) => cell.type !== 2 && cell.param0 === null,
  );
  const rng = createSeededRng(mixSeed(board.cells.length, entranceCellId, 0x60d5));
  const available = [...candidates];
  for (const godId of [TRIAL_MAZE_GOD_MONEY, TRIAL_MAZE_GOD_LUCKY, TRIAL_MAZE_GOD_BATTLE]) {
    const picked = weightedPick(rng, available, () => 1);
    if (!picked) break;
    picked.param0 = godId;
    available.splice(available.indexOf(picked), 1);
  }
}

function nearbyGoodGodCells(index: BoardIndex, entranceCellId: number): TrialMazeBoardCell[] {
  return cellsWithinSteps(index, entranceCellId, 10).filter(
    (cell) =>
      cell.param0 === TRIAL_MAZE_GOD_MONEY ||
      cell.param0 === TRIAL_MAZE_GOD_LUCKY ||
      cell.param0 === TRIAL_MAZE_GOD_BATTLE,
  );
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

type ResolvedTreasureGrant = Extract<ReturnType<typeof resolveTreasureReward>, { ok: true }>['grant'];

/**
 * 原版 treasure id → 真实奖励（单一事实源：@js/shared 的 resolveTreasureReward）。
 * 未映射的类型返回 null，调用方不得私自造 `maze_treasure_*` 伪货币。
 */
function resolveGrantReward(treasure: number, amount: number, param0?: number | null): Reward | null {
  const resolved = resolveTreasureReward(treasure, amount, param0 ?? undefined);
  if (!resolved.ok) return null;
  return grantToReward(resolved.grant);
}

function grantToReward(grant: ResolvedTreasureGrant): Reward | null {
  if (grant.amount <= 0) return null;
  switch (grant.kind) {
    case 'COPPER':
      return { type: 'COPPER', amount: grant.amount };
    case 'GOLD':
      return { type: 'GOLD', amount: grant.amount };
    case 'SPIRIT':
      return { type: 'SPIRIT', amount: grant.amount };
    case 'STAMINA':
      return { type: 'STAMINA', amount: grant.amount };
    case 'FRIENDSHIP':
      return { type: 'FRIENDSHIP', amount: grant.amount };
    case 'PLAYER_EXP':
      return { type: 'PLAYER_EXP', amount: grant.amount };
    case 'PRACTICE':
      return { type: 'CURRENCY', currencyId: 'practice', currencyLabel: grant.label, amount: grant.amount };
    case 'DIVINE_SOUL':
      return { type: 'CURRENCY', currencyId: 'divine_soul', currencyLabel: grant.label, amount: grant.amount };
    case 'CURRENCY':
      return {
        type: 'CURRENCY',
        currencyId: grant.key,
        currencyLabel: grant.label,
        amount: grant.amount,
      };
    case 'ITEM':
      return { type: 'ITEM', itemId: grant.key, amount: grant.amount };
    default:
      return null;
  }
}

function isPayableGrant(grant: ResolvedTreasureGrant): boolean {
  if (grant.amount <= 0) return false;
  return (
    grant.kind === 'COPPER' ||
    grant.kind === 'GOLD' ||
    grant.kind === 'SPIRIT' ||
    grant.kind === 'CURRENCY' ||
    grant.kind === 'ITEM'
  );
}

function isSupportedExchangeDeal(
  cost: { treasure: number; amount: number },
  gain: { treasure: number; amount: number; param0?: number | null },
): boolean {
  const costResolved = resolveTreasureCost(cost.treasure, cost.amount);
  if (!costResolved.ok || !isPayableGrant(costResolved.grant)) return false;
  const gainResolved = resolveTreasureReward(gain.treasure, gain.amount, gain.param0 ?? undefined);
  if (!gainResolved.ok) return false;
  return grantToReward(gainResolved.grant) !== null;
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
  path: number[];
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
  // 原版资源道具 TYPE：2=TREASURE, 3=TROOP, 4=GOD, 5=KEY, 6=DICE, 7=HP, 8=RES, 9=TELEPORT。
  const metaItem = itemsForResource(indexes, poolId).find((item) => item.type === 3);
  // ref: type=3 条目的 param0 是 1..10 难度档位，不是绝对等级；按迷宫等级缩放。
  const difficulty = metaItem?.param0 && metaItem.param0 > 0 ? metaItem.param0 : 1;
  return Math.max(1, Math.min(120, mazeLevel + difficulty - 1));
}

function grantBlockReward(run: RunState, cell: TrialMazeBoardCell, ctx: WalkContext): void {
  const level = ctx.maze.level;
  const godId = run.godId;
  // 解码后的原版 treasure id：4=铜钱, 7=金币, 37=银采石镐, 57=玄铁。
  const wantedByType: Record<number, number> = { 5: 4, 6: 37, 7: 7, 11: 57 };
  const wanted = wantedByType[cell.type] ?? 0;
  let granted = false;
  if (cell.resourceId !== null) {
    const items = itemsForResource(ctx.indexes, cell.resourceId).filter(
      (item) => item.type === 2 && item.idtemplate === wanted,
    );
    for (const item of items) {
      const amount = rollItemAmount(ctx.rng, item, level);
      const reward = resolveGrantReward(wanted, amount, item.param0);
      if (reward) {
        addReward(ctx.rewards, reward, godId);
        granted = true;
      }
    }
  }
  if (!granted) {
    switch (cell.type) {
      case 5:
        addReward(ctx.rewards, { type: 'COPPER', amount: rngInt(ctx.rng, 50 * level + 900, 100 * level + 1800) }, godId);
        break;
      case 6:
        addReward(ctx.rewards, resolveGrantReward(37, rngInt(ctx.rng, 1, 5)), godId);
        break;
      case 7:
        addReward(ctx.rewards, { type: 'GOLD', amount: rngInt(ctx.rng, 1, 5) }, godId);
        break;
      case 11:
        addReward(ctx.rewards, resolveGrantReward(57, rngInt(ctx.rng, 50 * level, 100 * level)), godId);
        break;
      default:
        break;
    }
  }
}

export function buildExchangeOffers(file: TrialMazeTableFile, rng: SeededRng): TrialMazeExchangeOffer[] {
  const deals: { weight: number; cost: { treasure: number; amount: number }; gain: { treasure: number; amount: number; param0: number | null } }[] = [];
  for (const row of file.worshipExchanges) {
    if (isSupportedExchangeDeal(row.cost1, row.gain1)) {
      deals.push({ weight: row.weight, cost: row.cost1, gain: row.gain1 });
    }
    if (isSupportedExchangeDeal(row.cost2, row.gain2)) {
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
  return picked.map((deal, index) => {
    const costResolved = resolveTreasureCost(deal.cost.treasure, deal.cost.amount);
    const gainResolved = resolveTreasureReward(deal.gain.treasure, deal.gain.amount, deal.gain.param0 ?? undefined);
    const costLabel = costResolved.ok ? costResolved.grant.label : `资源#${deal.cost.treasure}`;
    const gainLabel = gainResolved.ok ? gainResolved.grant.label : `奖励#${deal.gain.treasure}`;
    return {
      offerId: index + 1,
      cost: { treasure: deal.cost.treasure, amount: deal.cost.amount, label: costLabel },
      gain: {
        treasure: deal.gain.treasure,
        amount: deal.gain.amount,
        param0: deal.gain.param0 ?? null,
        label: gainLabel,
      },
    };
  });
}

/** 走格落到目标格：处理事件；返回 true 表示本次移动应当停止。 */
function resolveLanding(run: RunState, cell: TrialMazeBoardCell, ctx: WalkContext): boolean {
  switch (cell.type) {
    case 1:
      return false;
    case 2: {
      const bonus = ctx.maze.level * 1000;
      const granted = addReward(ctx.rewards, { type: 'COPPER', amount: bonus }, run.godId);
      run.status = 'FINISHED';
      run.finishedAt = ctx.now;
      run.pending = null;
      ctx.message = `到达终点，迷宫通关！获得${describeRewardList(granted ? [granted] : [])}`;
      return true;
    }
    case 3: {
      const poolId = pickObjectPool(ctx.indexes, ctx.maze.settingId, 3, ctx.rng, 701);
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
      const diceItem = itemsForResource(ctx.indexes, poolId).find((item) => item.type === 6);
      const rawGain = diceItem?.idtemplate ?? 1;
      const gain = Math.max(1, Math.min(3, rawGain));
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
    ctx.path.push(cell.id);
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
  historyFinished = false,
): Promise<RunState> {
  const rawSeed = nextSeed();
  const seed = (Number.isFinite(rawSeed) ? Math.floor(rawSeed) : 1) >>> 0 || 1;
  const generated = generateTrialMazeBoard(maze, file, seed);
  if (historyFinished) generated.board.historyFinished = true;
  placeNearbyGoodGods(generated.board, generated.entranceCellId);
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
  runStatuses: ReadonlyMap<number, RunStatusInfo>,
  nowSec: number,
): TrialMazeListResponse['mazes'] {
  return file.mazes.map((maze) => {
    const evaluation = evaluateUnlock(indexes, maze, playerLevel, runStatuses, nowSec);
    const runStatus = runStatuses.get(maze.trialId)?.status;
    let status: TrialMazeListResponse['mazes'][number]['status'];
    if (!evaluation.unlocked) status = 'LOCKED';
    else if (maze.schedule && !evaluation.windowOpen) status = 'WINDOW_CLOSED';
    else if (runStatus === 'ACTIVE') status = 'IN_PROGRESS';
    else if (runStatus === 'FINISHED') status = 'FINISHED';
    else if (runStatus === 'ABANDONED') status = 'ABANDONED';
    else if (runStatus === 'HP_0') status = 'HP_0';
    else if (runStatus === 'TURN_0') status = 'TURN_0';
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
    // 与 applyTrialMazeAction 保持同一加锁顺序：先锁玩家行，再读/写体力与迷宫局，避免 PG 并发死锁。
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const staminaRow = await loadStamina(tx, playerId, now, file);
    const runStatuses = await loadRunStatuses(tx, playerId);
    return {
      stamina: buildStaminaView(staminaRow, file, nowSec),
      prices: readTrialMazePrices(file),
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
    // 与 applyTrialMazeAction 保持同一加锁顺序：先锁玩家行，再读/写体力与迷宫局，避免 PG 并发死锁。
    const player = await repos.players.findByIdForUpdate(playerId);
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
        run = await createRun(
          tx,
          playerId,
          maze,
          file,
          now,
          nextSeed,
          existing.status === 'FINISHED' || existing.board.historyFinished === true,
        );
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
  activeGod: number;
  godFinish: boolean;
  moneyGodBonus: TrialMazeMoneyGodBonus | null;
  chanceResult: TrialMazeChanceResult | null;
  path: number[];
}

function fail(outcome: ActionOutcome, result: number, message: string): void {
  outcome.result = result;
  outcome.message = message;
  outcome.rewards = [];
  outcome.goldConsumed = 0;
  outcome.dice = null;
  outcome.battleReport = null;
  outcome.activeGod = 0;
  outcome.godFinish = false;
  outcome.moneyGodBonus = null;
  outcome.chanceResult = null;
  outcome.path = [];
}

type MazePurchaseKind =
  | 'maze_stamina'
  | 'maze_remote_dice'
  | 'maze_stamina_move_pack'
  | 'maze_stamina_remote_pack'
  | 'maze_summon_god'
  | 'maze_banish_god'
  | 'maze_exchange';

function purchaseKindForAction(action: number): MazePurchaseKind | null {
  switch (action) {
    case TRIAL_MAZE_ACTION.BUY_STAMINA:
      return 'maze_stamina';
    case TRIAL_MAZE_ACTION.BUY_REMOTE_DICE:
      return 'maze_remote_dice';
    case TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE:
      return 'maze_stamina_move_pack';
    case TRIAL_MAZE_ACTION.BUY_STAMINA_REMOTE_DICE:
      return 'maze_stamina_remote_pack';
    case TRIAL_MAZE_ACTION.SELECT_EXCHANGE:
      return 'maze_exchange';
    case TRIAL_MAZE_ACTION.SUMMON_GOD:
      return 'maze_summon_god';
    case TRIAL_MAZE_ACTION.BANISH_GOD:
      return 'maze_banish_god';
    default:
      return null;
  }
}

interface PurchaseLedgerEntry {
  productKind: string;
  productRefId: string;
  amount: number;
}

/**
 * 按（玩家, 幂等键）查询已成功入账的元宝购买流水。
 * 必须在事务内、且在本玩家行锁（findByIdForUpdate）之后调用，保证 PG 并发下同玩家请求串行。
 */
async function findPurchaseLedger(
  tx: DbExecutor,
  playerId: string,
  idempotencyKey: string,
): Promise<PurchaseLedgerEntry | null> {
  const rows = await selectRows<{ product_kind?: string; product_ref_id?: string; amount?: number | string }>(
    tx,
    sql`SELECT product_kind, product_ref_id, amount FROM player_consume_ledger WHERE player_id = ${playerId} AND idempotency_key = ${idempotencyKey} LIMIT 1`,
  );
  const row = rows[0];
  if (!row) return null;
  return {
    productKind: String(row.product_kind ?? ''),
    productRefId: String(row.product_ref_id ?? ''),
    amount: Number(row.amount ?? 0),
  };
}

function terminalRunMessage(status: TrialMazeRunStatus): string {
  switch (status) {
    case 'FINISHED':
      return '本局迷宫已通关并结算，请重新进入开始新的一局';
    case 'ABANDONED':
      return '本局已退出并放弃，请重新进入开始新的一局';
    case 'HP_0':
      return '生命已耗尽，请重新进入开始新的一局';
    case 'TURN_0':
      return '回合已用尽，请重新进入开始新的一局';
    default:
      return '本局迷宫已结束，请重新进入开始新的一局';
  }
}

async function chargeGold(
  repos: Repositories,
  playerId: string,
  amount: number,
  productKind: string,
  productRefId: string,
  idempotencyKey: string,
  now: number,
): Promise<'ok' | 'insufficient' | 'duplicate'> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.gold < amount) return 'insufficient';
  // 先写入幂等流水：唯一键冲突（重复请求）时不扣元宝、不发奖，避免“只记一条流水却发多次奖励”。
  const ledger = await repos.p97Consume.recordGold(playerId, {
    amount,
    productKind,
    productRefId,
    idempotencyKey,
    now,
  });
  if (ledger.idempotent) return 'duplicate';
  await repos.players.update(playerId, { gold: player.gold - amount, updatedAt: now });
  return 'ok';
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
  idempotencyKey: string,
): Promise<
  { ok: true; goldConsumed: number; duplicate?: boolean } | { ok: false; result: number; message: string }
> {
  const cfg = file.stamina;
  if (staminaRow.buyTimes >= cfg.buyLimit) {
    return { ok: false, result: TRIAL_MAZE_RESULT.CANNOT_BUY_STAMINA, message: '今日迷宫体力购买次数已用尽' };
  }
  if (staminaRow.stamina >= cfg.limit) {
    return { ok: false, result: TRIAL_MAZE_RESULT.CANNOT_BUY_STAMINA, message: '迷宫体力已满，无需购买' };
  }
  const cost = staminaGoldForNextBuy(staminaRow.buyTimes + 1, file) + extraGold;
  const charged = await chargeGold(
    repos,
    playerId,
    cost,
    productKind,
    productRefId,
    idempotencyKey,
    now,
  );
  if (charged === 'insufficient') {
    return { ok: false, result: TRIAL_MAZE_RESULT.NO_GOLD, message: `元宝不足，购买需要 ${cost} 元宝` };
  }
  if (charged === 'duplicate') {
    return { ok: true, goldConsumed: 0, duplicate: true };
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
  idempotency?: { key: string; productRefId: string },
): Promise<'ok' | 'duplicate' | 'insufficient' | 'unsupported'> {
  const resolved = resolveTreasureCost(treasure, amount);
  if (!resolved.ok || !isPayableGrant(resolved.grant)) return 'unsupported';
  const grant = resolved.grant;
  switch (grant.kind) {
    case 'COPPER':
    case 'GOLD':
    case 'SPIRIT': {
      const player = await repos.players.findByIdForUpdate(playerId);
      if (!player) throw appError('NOT_FOUND', '玩家不存在');
      if (grant.kind === 'COPPER') {
        if (player.copper < amount) return 'insufficient';
        await repos.players.update(playerId, { copper: player.copper - amount, updatedAt: now });
      } else if (grant.kind === 'GOLD') {
        if (player.gold < amount) return 'insufficient';
        if (idempotency) {
          const ledger = await repos.p97Consume.recordGold(playerId, {
            amount,
            productKind: 'maze_exchange',
            productRefId: idempotency.productRefId,
            idempotencyKey: idempotency.key,
            now,
          });
          if (ledger.idempotent) return 'duplicate';
        }
        await repos.players.update(playerId, { gold: player.gold - amount, updatedAt: now });
      } else {
        if (player.spirit < amount) return 'insufficient';
        await repos.players.update(playerId, { spirit: player.spirit - amount, updatedAt: now });
      }
      return 'ok';
    }
    case 'CURRENCY': {
      if (grant.key === 'tech_book') {
        const spent = await repos.wp8.bookCopy.trySpendScrolls(playerId, amount, now);
        return spent ? 'ok' : 'insufficient';
      }
      const spent = await repos.wp7.currencies.trySpend(playerId, grant.key, amount, now);
      return spent ? 'ok' : 'insufficient';
    }
    case 'ITEM': {
      const row = await repos.inventory.findByPlayerItem(playerId, grant.key);
      if (!row || row.quantity < amount) return 'insufficient';
      await repos.p5.growth.updateInventoryQuantity(playerId, row.id, row.quantity - amount, now);
      return 'ok';
    }
    default:
      return 'unsupported';
  }
}

const CHANCE_TARGET_TYPE_BY_RESOURCE_TYPE: Readonly<Record<number, number>> = {
  2: 1, // 宝物
  9: 2, // 传送
  7: 3, // 生命
  3: 4, // 怪物
  5: 5, // 钥匙/隐藏迷宫
  6: 6, // 骰子
  4: 7, // 神仙
  8: 8, // 宝箱
};

const CHANCE_LABELS: Readonly<Record<number, string>> = {
  1: '宝物',
  2: '传送',
  3: '生命',
  4: '怪物',
  5: '隐藏迷宫钥匙',
  6: '骰子',
  7: '神仙',
  8: '宝箱',
  9: '精英',
};

function chanceItemViable(indexes: FileIndexes, item: TrialMazeResourceItem): boolean {
  if (item.type === 2) return resolveTreasureReward(item.idtemplate ?? 0, 1, item.param0 ?? undefined).ok;
  if (item.type === 3 || item.type === 4 || item.type === 7 || item.type === 9) return true;
  if (item.type === 5) return item.idtemplate !== null;
  if (item.type === 6) return true;
  if (item.type === 8 && item.idtemplate !== null) {
    const allowed = new Set([2, 3, 4, 5, 6, 7, 9]);
    return itemsForResource(indexes, item.idtemplate).some(
      (sub) =>
        allowed.has(sub.type) &&
        (sub.type !== 2 || resolveTreasureReward(sub.idtemplate ?? 0, 1, sub.param0 ?? undefined).ok),
    );
  }
  return false;
}

function emptyChanceResult(): TrialMazeChanceResult {
  return {
    targetType: 1,
    label: '',
    detail: '',
    teleportCellId: null,
    hiddenTrialId: null,
    godId: null,
    diceCount: null,
  };
}

function setChanceTarget(result: TrialMazeChanceResult, targetType: number): void {
  result.targetType = targetType;
  result.label = CHANCE_LABELS[targetType] ?? '机会奖励';
}

function chanceBranchTargetType(
  indexes: FileIndexes,
  wrapper: TrialMazeResourceItem,
  picked: TrialMazeResourceItem,
): number {
  if (wrapper.param0 === 3) return 4;
  if (wrapper.param0 === 4) return 3;
  if (wrapper.param0 === 8) return 6;
  const subPool = indexes.resourcesById.get(wrapper.idtemplate ?? 0);
  if (subPool?.type === 2) return 8;
  if (subPool?.type === 3) return 9;
  if (subPool?.type === 4) return 7;
  return CHANCE_TARGET_TYPE_BY_RESOURCE_TYPE[picked.type] ?? 9;
}

interface ChanceApplication {
  gained: string[];
  battlePoolId: number | null;
}

function applyChanceItem(
  run: RunState,
  item: TrialMazeResourceItem,
  indexes: FileIndexes,
  boardIndex: BoardIndex,
  level: number,
  rng: SeededRng,
  rewards: Reward[],
  godId: number,
  result: TrialMazeChanceResult,
  owningPoolId: number,
  godTurnNum: number,
  forcedTarget?: number,
): ChanceApplication {
  const gained: string[] = [];
  if (forcedTarget !== undefined) {
    setChanceTarget(result, forcedTarget);
  } else if (item.type !== 8) {
    setChanceTarget(result, CHANCE_TARGET_TYPE_BY_RESOURCE_TYPE[item.type] ?? 9);
  }
  const done = (battlePoolId: number | null = null): ChanceApplication => ({ gained, battlePoolId });
  if (item.type === 2) {
    const amount = rollItemAmount(rng, item, level);
    const reward = resolveGrantReward(item.idtemplate ?? 0, amount, item.param0);
    const granted = addReward(rewards, reward, godId);
    if (granted) gained.push(`${rewardLabel(granted)}×${granted.amount}`);
    return done();
  }
  if (item.type === 6) {
    const count = Math.max(1, Math.min(3, item.idtemplate ?? 1));
    run.remoteDice += count;
    result.diceCount = count;
    gained.push(`遥控骰子×${count}`);
    return done();
  }
  if (item.type === 7) {
    if (run.hp < run.maxHp) {
      run.hp = Math.min(run.maxHp, run.hp + 1);
      gained.push('生命+1');
    } else {
      gained.push('生命已满');
    }
    return done();
  }
  if (item.type === 4) {
    const raw = item.idtemplate ?? item.param0 ?? 0;
    const goodGods = [2, 3, 4] as const;
    const selected = raw >= 2 && raw <= 6 ? raw : (goodGods[rngInt(rng, 0, 2)] ?? 3);
    run.godId = selected;
    run.godTurns = Math.max(1, godTurnNum);
    result.godId = selected;
    gained.push(`${TRIAL_MAZE_GOD_NAMES[selected] ?? '神仙'}附身`);
    return done();
  }
  if (item.type === 5) {
    result.hiddenTrialId = item.idtemplate ?? null;
    gained.push(`隐藏迷宫钥匙（迷宫 ${item.idtemplate ?? '?'}）`);
    return done();
  }
  if (item.type === 9) {
    let target: TrialMazeBoardCell | undefined =
      item.param0 !== null ? (boardIndex.byId.get(item.param0) ?? undefined) : undefined;
    if (!target) {
      const candidates = [...boardIndex.byId.values()].filter(
        (cell) => cell.type !== 2 && (cell.x !== run.posX || cell.y !== run.posY),
      );
      target = weightedPick(rng, candidates, () => 1) ?? undefined;
    }
    if (target) {
      run.posX = target.x;
      run.posY = target.y;
      result.teleportCellId = target.id;
      gained.push(`传送至格子 ${target.id}`);
    } else {
      gained.push('传送目标无效');
    }
    return done();
  }
  if (item.type === 3) {
    gained.push('遭遇精英');
    return done(owningPoolId);
  }
  if (item.type === 8 && item.idtemplate !== null) {
    const allowed = new Set([2, 3, 4, 5, 6, 7, 9]);
    const subPoolId = item.idtemplate;
    const subs = itemsForResource(indexes, item.idtemplate).filter((sub) => allowed.has(sub.type) && chanceItemViable(indexes, sub));
    const picked = weightedPick(rng, subs, (sub) => sub.weight);
    if (picked) {
      const branchTarget = chanceBranchTargetType(indexes, item, picked);
      const inner = applyChanceItem(
        run,
        picked,
        indexes,
        boardIndex,
        level,
        rng,
        rewards,
        godId,
        result,
        subPoolId,
        godTurnNum,
        branchTarget,
      );
      gained.push(...inner.gained);
      return done(inner.battlePoolId);
    } else {
      setChanceTarget(result, CHANCE_TARGET_TYPE_BY_RESOURCE_TYPE[item.type] ?? 9);
      gained.push('宝箱为空');
    }
  }
  return done();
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
  options: { idempotencyKey?: string } = {},
): Promise<TrialMazeActionResponse> {
  void nextSeed;
  const file = await loadTrialMazeTable(deps.tables.dir);
  const indexes = indexesFor(file);
  const prices = readTrialMazePrices(file);
  const maze = indexes.mazeByTrial.get(trialId);
  if (!maze) throw appError('NOT_FOUND', `迷宫 ${trialId} 不存在`);
  const nowSec = Math.floor(now / 1000);
  const action = input.action;
  // 幂等键：优先取显式传入的 options（路由透传请求体 idempotencyKey），其次请求体；缺省时每次生成唯一键。
  const providedKey = (options.idempotencyKey ?? input.idempotencyKey ?? '').trim();
  const purchaseKind = purchaseKindForAction(action);
  const idempotencyKeyFor = (kind: string): string =>
    providedKey.length > 0 ? providedKey : `maze:${kind}:${playerId}:${trialId}:${randomUUID()}`;

  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    // PG 并发：先锁玩家行（再读流水/局/体力），同一玩家的并发请求在此串行化，避免双扣或双发。
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const staminaRow = await loadStamina(tx, playerId, now, file);
    const existingRaw = await loadRunRow(tx, playerId, trialId);
    // 只有显式 GET /maze/:idtrial（enterTrialMaze）才创建新一局；动作接口不得隐式建局。
    if (!existingRaw) {
      throw appError('PREREQUISITE_NOT_MET', '尚未进入该迷宫，请先进入后再执行动作');
    }
    const run: RunState = mapRunRow(existingRaw);

    const outcome: ActionOutcome = {
      result: TRIAL_MAZE_RESULT.OK,
      message: '',
      rewards: [],
      goldConsumed: 0,
      dice: null,
      battleReport: null,
      activeGod: run.godId,
      godFinish: false,
      moneyGodBonus: null,
      chanceResult: null,
      path: [],
    };
    const boardIndex = indexBoard(run.board);
    let runDirty = false;
    let runSaved = false;

    // 幂等重放：在余额不足/体力已满/次数用尽/终态等购买前置校验之前，按（玩家, key）查已成功入账的购买流水。
    if (providedKey.length > 0) {
      const prior = await findPurchaseLedger(tx, playerId, providedKey);
      if (prior) {
        if (purchaseKind === null) {
          throw appError('CONFLICT', '该幂等键已用于迷宫购买，不能复用于其他动作');
        }
        if (prior.productKind !== purchaseKind || prior.productRefId !== `trial:${trialId}`) {
          throw appError('CONFLICT', '该幂等键已用于其他迷宫或其他购买用途，请更换 idempotencyKey');
        }
        // 该次购买此前已成功入账：直接返回重复成功响应，不扣费、不发奖、不改体力/骰子/局状态。
        const replayPlayerState = await settlePlayerState(repos, deps.tables, playerId, now);
        return {
          action,
          result: TRIAL_MAZE_RESULT.OK,
          message: '重复请求：本次购买已处理，未重复扣费',
          run: buildRunView(run, file, maze, buildStaminaView(staminaRow, file, nowSec)),
          rewards: [],
          goldConsumed: 0,
          dice: null,
          battleReport: null,
          playerState: replayPlayerState,
        };
      }
    }

    const saveIfNeeded = async (): Promise<void> => {
      if (runDirty && !runSaved) {
        await saveRun(tx, run, now);
        runSaved = true;
      }
    };

    // 全局体力购买（BUY_STAMINA）不依赖本局是否仍在进行，终态局仍允许买体力；
    // 其余动作（含遥控骰子、体力+骰子礼包等绑定本局的购买）在终态下一律拒绝。
    const allowedWhileTerminal = action === TRIAL_MAZE_ACTION.BUY_STAMINA;
    if (run.status !== 'ACTIVE' && !allowedWhileTerminal) {
      fail(outcome, TRIAL_MAZE_RESULT.INVALID_MAZE, terminalRunMessage(run.status));
    } else {
      const progress: { rewards: Reward[]; message: string } = { rewards: [], message: '' };

      const performMovement = (diceValue: number): string => {
        outcome.dice = { value: diceValue };
        outcome.path = [];
        run.turn += 1;
        run.pending = null;
        runDirty = true;
        let prefix = '';
        if (run.godId === TRIAL_MAZE_GOD_MONEY) {
          const moneyRng = createSeededRng(mixSeed(run.seed, run.turn, run.posX, run.posY, 0xc01a));
          const roll = rngInt(moneyRng, 0, 9999);
          const reward = roll > 0 ? addReward(progress.rewards, { type: 'COPPER', amount: roll }, 0) : null;
          outcome.moneyGodBonus = { roll, rewards: reward ? [reward] : [] };
          prefix = `财神钱币机 ${String(roll).padStart(4, '0')}${reward ? `，获得${rewardLabel(reward)}×${reward.amount}` : ''}`;
        }
        const walkCtx: WalkContext = {
          file,
          indexes,
          maze,
          boardIndex,
          rng: createSeededRng(mixSeed(run.seed, run.turn, run.posX, run.posY, 0x57a7)),
          rewards: progress.rewards,
          now,
          message: '',
          path: outcome.path,
        };
        walkFrom(run, diceValue, null, walkCtx);
        if (run.godId > 0) {
          run.godTurns = Math.max(0, run.godTurns - 1);
          if (run.godTurns === 0) {
            run.godId = 0;
            outcome.godFinish = true;
            walkCtx.message = `${walkCtx.message ? `${walkCtx.message}；` : ''}神仙附身效果已结束`;
          }
        }
        return `${prefix ? `${prefix}；` : ''}${walkCtx.message}`;
      };

      switch (action) {
        case TRIAL_MAZE_ACTION.DICE:
        case TRIAL_MAZE_ACTION.REMOTE_DICE: {
          if (run.pending) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '当前有待处理事件，请先完成后再掷骰');
            break;
          }
          // 回合仅由掷骰动作（普通/遥控）消耗：一次掷骰 = 1 回合；SELECT_DIR 续走与结算待处理事件不再扣回合。
          if (maze.turnLimit > 0 && run.turn >= maze.turnLimit) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '回合已用尽，请重新进入迷宫');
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
            if (run.godId === TRIAL_MAZE_GOD_UNLUCKY && need > 3) {
              fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '衰神附身期间遥控骰子只能指定 1-3 点');
              break;
            }
            if (run.remoteDice <= 0) {
              fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '遥控骰子不足，无法指定点数');
              break;
            }
            diceValue = need;
            run.remoteDice -= 1;
          } else {
            diceValue = rngInt(diceRng, 1, run.godId === TRIAL_MAZE_GOD_UNLUCKY ? 3 : 6);
          }
          outcome.activeGod = run.godId;
          if (staminaRow.stamina >= file.stamina.limit) staminaRow.staminaAt = nowSec;
          staminaRow.stamina -= 1;
          await persistStaminaRow(tx, staminaRow, now);
          const moved = performMovement(diceValue);
          outcome.message = `掷出 ${diceValue} 点${moved ? `，${moved}` : ''}`;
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
          outcome.path.push(move.cell.id);
          runDirty = true;
          outcome.activeGod = run.godId;
          const walkCtx: WalkContext = {
            file,
            indexes,
            maze,
            boardIndex,
            rng: createSeededRng(mixSeed(run.seed, run.turn, run.posX, run.posY, 0x57a7)),
            rewards: progress.rewards,
            now,
            message: '',
            path: outcome.path,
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
          const blockRewardPool = cell?.resourceId ?? null;
          run.pending = null;
          runDirty = true;
          outcome.activeGod = run.godId;
          if (battleReport.summary.winnerSide === 'PLAYER') {
            const level = maze.level;
            const before = progress.rewards.length;
            const rewardItems = itemsForResource(indexes, pending.poolId).filter((item) => item.type === 2);
            const fightRng = createSeededRng(mixSeed(run.seed, run.turn, pending.cellId, 0xf16b7));
            const rewardItem = weightedPick(fightRng, rewardItems, (item) => item.weight);
            if (rewardItem) {
              const item = rewardItem;
              const amount = rollItemAmount(fightRng, item, level);
              addReward(progress.rewards, resolveGrantReward(item.idtemplate ?? 0, amount, item.param0), run.godId);
            }
            if (blockRewardPool !== null) {
              const blockItems = itemsForResource(indexes, blockRewardPool).filter((item) => item.type === 2);
              const blockItem = weightedPick(fightRng, blockItems, (item) => item.weight);
              if (blockItem) {
                const amount = rollItemAmount(fightRng, blockItem, level);
                addReward(
                  progress.rewards,
                  resolveGrantReward(blockItem.idtemplate ?? 0, amount, blockItem.param0),
                  run.godId,
                );
              }
            }
            if (progress.rewards.length === before) {
              addReward(progress.rewards, { type: 'COPPER', amount: rngInt(fightRng, 100 * level, 200 * level) }, run.godId);
            }
            if (cell) {
              cell.type = 1;
              cell.resourceId = null;
            }
            outcome.message = `战斗胜利！获得${describeRewardList(progress.rewards.slice(before)) || '奖励'}`;
          } else {
            if (run.godId === TRIAL_MAZE_GOD_BATTLE && !pending.isBoss) {
              outcome.message = '战神护体：本次战斗不损失迷宫生命';
              break;
            }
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
        case TRIAL_MAZE_ACTION.MONEY_LOTTERY: {
          fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '财神奖励在移动前自动结算，无需单独抽奖');
          break;
        }
        case TRIAL_MAZE_ACTION.CHANCE_LOTTERY: {
          const pending = run.pending;
          if (!pending || pending.kind !== 'chance') {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '当前没有可抽取的机会事件');
            break;
          }
          const candidates = itemsForResource(indexes, pending.poolId).filter((item) =>
            chanceItemViable(indexes, item),
          );
          const chanceRng = createSeededRng(mixSeed(run.seed, run.turn, pending.cellId, pending.poolId, 0xc4aace));
          const picked = weightedPick(chanceRng, candidates, (item) => item.weight);
          if (!picked) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '机会池为空，无法抽奖');
            break;
          }
          outcome.activeGod = run.godId;
          const chanceResult = emptyChanceResult();
          const appliedChance = applyChanceItem(
            run,
            picked,
            indexes,
            boardIndex,
            maze.level,
            chanceRng,
            progress.rewards,
            run.godId,
            chanceResult,
            pending.poolId,
            maze.godTurnNum,
          );
          chanceResult.detail = appliedChance.gained.length > 0 ? appliedChance.gained.join('、') : '奖励已发放';
          runDirty = true;
          if (appliedChance.battlePoolId !== null) {
            const poolId = appliedChance.battlePoolId;
            const monsterName = indexes.resourcesById.get(poolId)?.name ?? '机会怪物';
            run.pending = {
              kind: 'battle',
              cellId: pending.cellId,
              poolId,
              monsterLevel: monsterLevelForPool(indexes, poolId, maze.level),
              monsterName,
              isBoss: /boss/i.test(monsterName),
            };
            outcome.message = `机会抽奖：${chanceResult.label}，遭遇${run.pending.monsterName}，请迎战`;
          } else {
            const cell = boardIndex.byId.get(pending.cellId);
            if (cell) {
              cell.type = 1;
              cell.resourceId = null;
            }
            run.pending = null;
            outcome.message = `机会抽奖：${chanceResult.label}，${chanceResult.detail}`;
          }
          outcome.chanceResult = chanceResult;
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
          const currentCell = boardIndex.byPos.get(`${run.posX},${run.posY}`);
          if (!currentCell) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '当前位置不在棋盘内，无法请神');
            break;
          }
          const goodCandidates = nearbyGoodGodCells(boardIndex, currentCell.id);
          if (goodCandidates.length === 0) {
            fail(outcome, TRIAL_MAZE_RESULT.NO_GOD, '附近十格内没有可请的善神');
            break;
          }
          const godRng = createSeededRng(mixSeed(run.seed, run.turn, run.posX, run.posY, 0x60d));
          const chosenCell = weightedPick(godRng, goodCandidates, () => 1)!;
          const godId = chosenCell.param0!;
          const charged = await chargeGold(
            repos,
            playerId,
            prices.summonGodGold,
            'maze_summon_god',
            `trial:${trialId}`,
            idempotencyKeyFor('maze_summon_god'),
            now,
          );
          if (charged === 'insufficient') {
            fail(
              outcome,
              TRIAL_MAZE_RESULT.NO_GOLD,
              `元宝不足，请神需要 ${prices.summonGodGold} 元宝`,
            );
            break;
          }
          if (charged === 'duplicate') {
            outcome.message = '重复请求：本次请神已处理，未重复扣费';
            break;
          }
          chosenCell.param0 = null;
          run.godId = godId;
          run.godTurns = maze.godTurnNum;
          runDirty = true;
          outcome.goldConsumed = prices.summonGodGold;
          outcome.activeGod = godId;
          const godName = TRIAL_MAZE_GOD_NAMES[godId] ?? '神仙';
          outcome.message = `花费 ${prices.summonGodGold} 元宝请神：${godName}附身，接下来 ${maze.godTurnNum} 次有效移动`;
          break;
        }
        case TRIAL_MAZE_ACTION.BANISH_GOD: {
          if (run.godId === 0) {
            fail(outcome, TRIAL_MAZE_RESULT.NO_GOD, '当前没有神仙附身');
            break;
          }
          outcome.activeGod = run.godId;
          const charged = await chargeGold(
            repos,
            playerId,
            prices.banishGodGold,
            'maze_banish_god',
            `trial:${trialId}`,
            idempotencyKeyFor('maze_banish_god'),
            now,
          );
          if (charged === 'insufficient') {
            fail(outcome, TRIAL_MAZE_RESULT.NO_GOLD, `元宝不足，送神需要 ${prices.banishGodGold} 元宝`);
            break;
          }
          if (charged === 'duplicate') {
            outcome.message = '重复请求：本次送神已处理，未重复扣费';
            break;
          }
          run.godId = 0;
          run.godTurns = 0;
          runDirty = true;
          outcome.goldConsumed = prices.banishGodGold;
          outcome.godFinish = true;
          outcome.message = `花费 ${prices.banishGodGold} 元宝送走附身神仙`;
          break;
        }
        case TRIAL_MAZE_ACTION.BUY_STAMINA: {
          const bought = await buyMazeStamina(
            tx,
            repos,
            playerId,
            file,
            staminaRow,
            now,
            'maze_stamina',
            `trial:${trialId}`,
            0,
            idempotencyKeyFor('maze_stamina'),
          );
          if (!bought.ok) {
            fail(outcome, bought.result, bought.message);
          } else if (bought.duplicate) {
            outcome.message = '重复请求：本次购买已处理，未重复扣费';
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
          if (run.pending) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '当前有待处理事件，请先完成后再使用遥控骰子');
            break;
          }
          if (maze.turnLimit > 0 && run.turn >= maze.turnLimit) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '回合已用尽，请重新进入迷宫');
            break;
          }
          if (staminaRow.stamina <= 0) {
            fail(outcome, TRIAL_MAZE_RESULT.NO_STAMINA, '迷宫体力不足，无法使用遥控骰子');
            break;
          }
          if (run.remoteDice > 0) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '当前已有遥控骰子库存，请直接使用库存');
            break;
          }
          const need = input.diceNum;
          if (need === undefined || !Number.isInteger(need) || need < 1 || need > 6) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '购买并使用遥控骰子需要指定 1-6 的点数');
            break;
          }
          if (run.godId === TRIAL_MAZE_GOD_UNLUCKY && need > 3) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '衰神附身期间遥控骰子只能指定 1-3 点');
            break;
          }
          const charged = await chargeGold(
            repos,
            playerId,
            prices.remoteDiceGold,
            'maze_remote_dice',
            `trial:${trialId}`,
            idempotencyKeyFor('maze_remote_dice'),
            now,
          );
          if (charged === 'insufficient') {
            fail(outcome, TRIAL_MAZE_RESULT.NO_GOLD, `元宝不足，购买遥控骰子需要 ${prices.remoteDiceGold} 元宝`);
            break;
          }
          if (charged === 'duplicate') {
            outcome.message = '重复请求：本次购买已处理，未重复扣费';
            break;
          }
          if (staminaRow.stamina >= file.stamina.limit) staminaRow.staminaAt = nowSec;
          staminaRow.stamina -= 1;
          await persistStaminaRow(tx, staminaRow, now);
          outcome.goldConsumed = prices.remoteDiceGold;
          outcome.activeGod = run.godId;
          const moved = performMovement(need);
          outcome.message = `花费 ${prices.remoteDiceGold} 元宝购买并立即使用 ${need} 点遥控骰子${moved ? `，${moved}` : ''}`;
          break;
        }
        case TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE:
        case TRIAL_MAZE_ACTION.BUY_STAMINA_REMOTE_DICE: {
          if (run.status !== 'ACTIVE') {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_MAZE, '本局迷宫已结束，无法购买体力与遥控骰子');
            break;
          }
          if (run.pending) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '当前有待处理事件，请先完成后再购买并移动');
            break;
          }
          if (maze.turnLimit > 0 && run.turn >= maze.turnLimit) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '回合已用尽，请重新进入迷宫');
            break;
          }
          if (staminaRow.stamina > 0) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '仅在迷宫体力为 0 时可购买体力并立即移动');
            break;
          }
          const isRemote = action === TRIAL_MAZE_ACTION.BUY_STAMINA_REMOTE_DICE;
          if (isRemote) {
            const need = input.diceNum;
            if (need === undefined || !Number.isInteger(need) || need < 1 || need > 6) {
              fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '购买体力并使用遥控骰子需要指定 1-6 的点数');
              break;
            }
            if (run.godId === TRIAL_MAZE_GOD_UNLUCKY && need > 3) {
              fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '衰神附身期间遥控骰子只能指定 1-3 点');
              break;
            }
          }
          const productKind = isRemote ? 'maze_stamina_remote_pack' : 'maze_stamina_move_pack';
          const bought = await buyMazeStamina(
            tx,
            repos,
            playerId,
            file,
            staminaRow,
            now,
            productKind,
            `trial:${trialId}`,
            0,
            idempotencyKeyFor(productKind),
          );
          if (!bought.ok) {
            fail(outcome, bought.result, bought.message);
            break;
          }
          if (bought.duplicate) {
            outcome.message = '重复请求：本次购买已处理，未重复扣费';
            break;
          }
          const diceValue = isRemote
            ? input.diceNum!
            : rngInt(
                createSeededRng(mixSeed(run.seed, run.turn + 1, run.posX, run.posY, 0xd1ce)),
                1,
                run.godId === TRIAL_MAZE_GOD_UNLUCKY ? 3 : 6,
              );
          if (staminaRow.stamina <= 0) {
            // 购买回来的体力在同一动作中立即用于本次移动，净体力仍为 0。
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '购买后的体力不足以移动');
            break;
          }
          staminaRow.stamina -= 1;
          await persistStaminaRow(tx, staminaRow, now);
          outcome.goldConsumed = bought.goldConsumed;
          outcome.activeGod = run.godId;
          const moved = performMovement(diceValue);
          outcome.message = `花费 ${bought.goldConsumed} 元宝购买 1 点体力并${isRemote ? `指定 ${diceValue} 点遥控骰子` : `掷出 ${diceValue} 点`}${moved ? `，${moved}` : ''}`;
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
          const gainReward = resolveGrantReward(offer.gain.treasure, offer.gain.amount, offer.gain.param0);
          if (!gainReward) {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_EXCHANGE, '该兑换项奖励暂不支持发放');
            break;
          }
          const deduction = await deductTreasure(
            repos,
            playerId,
            offer.cost.treasure,
            offer.cost.amount,
            now,
            providedKey ? { key: idempotencyKeyFor('maze_exchange'), productRefId: `trial:${trialId}` } : undefined,
          );
          if (deduction === 'duplicate') {
            outcome.message = '重复请求：本次财神兑换已处理，未重复扣费';
            break;
          }
          if (deduction === 'unsupported') {
            fail(outcome, TRIAL_MAZE_RESULT.INVALID_EXCHANGE, '该兑换项所需资源暂不支持扣除');
            break;
          }
          if (deduction === 'insufficient') {
            fail(outcome, TRIAL_MAZE_RESULT.NO_ENOUGH_RESOURCE, `资源不足：需要 ${offer.cost.label}×${offer.cost.amount}`);
            break;
          }
          addReward(progress.rewards, gainReward, 0);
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
          // 主动退出结算只标记为 ABANDONED（不算通关，不解锁下一迷宫）；FINISHED 仅由真实抵达出口产生。
          run.status = 'ABANDONED';
          run.finishedAt = now;
          run.pending = null;
          runDirty = true;
          outcome.message = '已退出迷宫并放弃本局，未通关不会解锁下一迷宫';
          break;
        }
        default: {
          fail(outcome, TRIAL_MAZE_RESULT.INVALID_ACTION, '未知的迷宫动作');
          break;
        }
      }
      outcome.rewards = mergeRewards(progress.rewards);
    }

    if (
      outcome.result === TRIAL_MAZE_RESULT.OK &&
      run.status === 'ACTIVE' &&
      run.pending === null &&
      maze.turnLimit > 0 &&
      run.turn >= maze.turnLimit
    ) {
      run.status = 'TURN_0';
      run.finishedAt = now;
      runDirty = true;
      outcome.message = `${outcome.message ? `${outcome.message}；` : ''}回合已用尽，本局探索结束`;
    }

    if (outcome.result === TRIAL_MAZE_RESULT.OK && outcome.rewards.length > 0) {
      const applied = await applyRewards(repos, deps.tables, playerId, outcome.rewards, now);
      outcome.rewards = mergeRewards(applied);
    } else if (outcome.result !== TRIAL_MAZE_RESULT.OK) {
      outcome.rewards = [];
    }
    await saveIfNeeded();
    // ref: 原版 activity_quest_templates id=18 tips='寻游25级通关'；type=1 为寻游关卡，level=25
    if (
      outcome.result === TRIAL_MAZE_RESULT.OK &&
      run.status === 'FINISHED' &&
      maze.type === 1 &&
      maze.level === 25
    ) {
      await recordActivityQuestEvent(repos, deps.tables, playerId, { specialEvent: 'maze_25_clear', now });
    }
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
      activeGod: run.godId,
      godFinish: outcome.godFinish,
      moneyGodBonus: outcome.moneyGodBonus,
      chanceResult: outcome.chanceResult,
      path: outcome.path,
      playerState,
    };
  });
}

export type { PlayerStateResponse };
