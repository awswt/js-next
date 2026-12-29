/**
 * 社交与日常权威服务：福利成就、世界聊天持久化、秘宝迷宫。
 * （原 Phase 5 押镖/劫镖已于 Wave R3 下线，统一归口 WP14A 镖局。）
 */
import {
  createSeededRng,
  simulateBattle,
  type AchievementClaimResponse,
  type AchievementState,
  type BattleReport,
  type ChatHistoryResponse,
  type MazeCellView,
  type MazeMoveResponse,
  type MazeState,
  type MazeStateResponse,
  type MazeStatus,
  type MazeTileType,
  type PlayerStateResponse,
  type Reward,
  type WelfareResponse,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import type { PlayerMazeRow, PlayerRow } from '../db/schema.js';
import type { DbExecutor } from '../db/client.js';
import { buildConfiguredEnemyUnits } from './arena.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { getTechLevel, parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { applyRewards } from './rewards.js';
import { settle, utcDay } from './phase5.js';
import { findChatReportCards } from './wave7-report-mgr.js';

const MAZE_WEIGHT_KEYS: readonly MazeTileType[] = ['EMPTY', 'TREASURE', 'BLESSING', 'GUARD'];

/* ------------------------------ 福利成就 ---------------------------------- */

function parseClaimedIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

async function computeAchievementProgress(repos: Repositories, tables: LoadedTables, playerId: string): Promise<{ player: PlayerRow; values: Record<string, number> }> {
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const [heroRows, campaignRows, techRow] = await Promise.all([
    repos.heroes.listByPlayer(playerId),
    repos.campaign.listByPlayer(playerId),
    repos.techSpirit.findByPlayerId(playerId),
  ]);
  const techSpirit = parseTechSpiritRow(techRow);
  let techTotal = 0;
  for (const tech of tables.techTree) techTotal += getTechLevel(tables, techSpirit.techLevels, tech.id);
  const totalClears = campaignRows.reduce((sum, row) => sum + Math.max(0, row.clears ?? 0), 0);
  const ownedHeroes = new Set(heroRows.map((row) => row.templateId)).size;
  return {
    player,
    values: {
      PLAYER_LEVEL: player.level,
      COMBAT_POWER: player.combatPower,
      TOTAL_STAGE_CLEARS: totalClears,
      OWNED_HEROES: ownedHeroes,
      TECH_LEVELS_TOTAL: techTotal,
    },
  };
}

function toAchievementState(tables: LoadedTables, id: string, progress: number, claimedIds: readonly string[]): AchievementState | null {
  const def = tables.gameConfig.achievements.find((row) => row.id === id);
  if (!def) return null;
  const claimed = claimedIds.includes(def.id);
  const clamped = Math.min(def.condition.target, Math.max(0, Math.floor(progress)));
  return {
    id: def.id,
    name: def.name,
    description: def.description,
    kind: def.condition.kind,
    target: def.condition.target,
    progress: clamped,
    claimable: !claimed && clamped >= def.condition.target,
    claimed,
    rewards: def.rewards.map((r) => ({ ...r })),
  };
}

export async function getWelfare(repos: Repositories, tables: LoadedTables, playerId: string, now: number): Promise<WelfareResponse> {
  await settle(repos, tables, playerId, now);
  const { values } = await computeAchievementProgress(repos, tables, playerId);
  const row = await repos.p5.welfare.findByPlayerId(playerId);
  const claimedIds = parseClaimedIds(row?.claimedAchievementIdsJson);
  const achievements: AchievementState[] = [];
  for (const def of tables.gameConfig.achievements) {
    const state = toAchievementState(tables, def.id, values[def.condition.kind] ?? 0, claimedIds);
    if (state) achievements.push(state);
  }
  return { date: utcDay(now), achievements, claimedCount: claimedIds.length };
}

export async function claimAchievement(repos: Repositories, tables: LoadedTables, playerId: string, achievementId: string, now: number): Promise<AchievementClaimResponse> {
  await settle(repos, tables, playerId, now);
  const def = tables.gameConfig.achievements.find((row) => row.id === achievementId);
  if (!def) throw appError('NOT_FOUND', `未找到成就: ${achievementId}`, { achievementId });
  const { values } = await computeAchievementProgress(repos, tables, playerId);
  const row = await repos.p5.welfare.findByPlayerId(playerId);
  const claimedIds = parseClaimedIds(row?.claimedAchievementIdsJson);
  if (claimedIds.includes(def.id)) throw appError('CONFLICT', '该成就奖励已领取', { achievementId });
  const progress = values[def.condition.kind] ?? 0;
  if (progress < def.condition.target) {
    throw appError('PREREQUISITE_NOT_MET', `成就尚未达成（${Math.floor(progress)}/${def.condition.target}）`, {
      achievementId,
      progress: Math.floor(progress),
      target: def.condition.target,
    });
  }
  const rewards: Reward[] = def.rewards.map((r) => ({ ...r }));
  await applyRewards(repos, tables, playerId, rewards, now);
  const nextClaimed = [...claimedIds, def.id];
  await repos.p5.welfare.upsert(playerId, JSON.stringify(nextClaimed), now);
  const playerState = await settle(repos, tables, playerId, now);
  const achievement = toAchievementState(tables, def.id, progress, nextClaimed);
  if (!achievement) throw appError('INTERNAL_ERROR', '成就状态计算失败');
  return { achievement, rewards, playerState };
}

/* ------------------------------ 世界聊天 ---------------------------------- */

export async function getChatHistory(repos: Repositories, tables: LoadedTables, exec?: DbExecutor): Promise<ChatHistoryResponse> {
  const rows = await repos.p5.chat.listRecentAsc('world', tables.gameConfig.chat.historyLimit);
  // ref: PHASE-7-TASK-LIST §四 T7-C1 6. 聊天历史附带查询战报卡片关联表
  const cardMap = exec ? await findChatReportCards(exec, rows.map((row) => row.id)) : new Map<number, { reportId: string; shareToken: string; title: string }>();
  return {
    messages: rows.map((row) => {
      const card = cardMap.get(row.id);
      return {
        id: row.id,
        channel: 'world' as const,
        senderPlayerId: row.senderId,
        senderName: row.senderName,
        content: row.content,
        createdAt: row.createdAt,
        battleReport: card ? { reportId: card.reportId, shareToken: card.shareToken, title: card.title } : null,
      };
    }),
  };
}

export async function appendChatMessage(repos: Repositories, tables: LoadedTables, playerId: string, rawContent: string, now: number) {
  const cfg = tables.gameConfig.chat;
  const content = rawContent.trim();
  if (content.length === 0) throw appError('VALIDATION_ERROR', '聊天内容不能为空');
  if (content.length > cfg.maxLength) throw appError('VALIDATION_ERROR', `聊天内容不能超过 ${cfg.maxLength} 个字符`);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const row = await repos.p5.chat.insertMessage({ channel: 'world', senderId: playerId, senderName: player.name, content, createdAt: now });
  return { id: row.id, channel: 'world' as const, senderPlayerId: playerId, senderName: player.name, content, createdAt: row.createdAt };
}

/* ------------------------------ 秘宝迷宫 ---------------------------------- */

interface MazePersisted {
  v: 1;
  x: number;
  y: number;
  stepsLeft: number;
  status: MazeStatus;
  tiles: MazeTileType[][];
  revealed: boolean[][];
  resolved: boolean[][];
}

function parsePersistedMaze(row: PlayerMazeRow | null, tables: LoadedTables, today: string): MazePersisted | null {
  if (!row || row.dateKey !== today) return null;
  const cfg = tables.gameConfig.maze;
  try {
    const parsed = JSON.parse(row.stateJson) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const state = parsed as Partial<MazePersisted>;
    if (state.v !== 1 || state.status !== 'ACTIVE' && state.status !== 'CLEARED' && state.status !== 'EXHAUSTED') return null;
    if (typeof state.x !== 'number' || typeof state.y !== 'number' || typeof state.stepsLeft !== 'number') return null;
    const shapeOk = (grid: unknown): grid is unknown[][] => Array.isArray(grid) && grid.length === cfg.height && grid.every((r) => Array.isArray(r) && r.length === cfg.width);
    if (!shapeOk(state.tiles) || !shapeOk(state.revealed) || !shapeOk(state.resolved)) return null;
    return state as MazePersisted;
  } catch {
    return null;
  }
}

function generateMaze(tables: LoadedTables, seed: number): MazePersisted {
  const cfg = tables.gameConfig.maze;
  const rng = createSeededRng(seed >>> 0);
  const weights = MAZE_WEIGHT_KEYS.map((key) => ({ key, weight: (cfg.weights as Record<string, number>)[key] ?? 0 }));
  const total = weights.reduce((sum, entry) => sum + entry.weight, 0);
  const tiles: MazeTileType[][] = [];
  const revealed: boolean[][] = [];
  const resolved: boolean[][] = [];
  const exitX = cfg.width - 1;
  const exitY = cfg.height - 1;
  for (let y = 0; y < cfg.height; y += 1) {
    const tileRow: MazeTileType[] = [];
    const revealedRow: boolean[] = [];
    const resolvedRow: boolean[] = [];
    for (let x = 0; x < cfg.width; x += 1) {
      let tile: MazeTileType;
      if (x === cfg.startX && y === cfg.startY) tile = 'START';
      else if (x === exitX && y === exitY) tile = 'EXIT';
      else if (total <= 0) tile = 'EMPTY';
      else {
        let roll = rng.next() * total;
        tile = 'EMPTY';
        for (const entry of weights) {
          roll -= entry.weight;
          if (roll < 0) {
            tile = entry.key;
            break;
          }
        }
      }
      tileRow.push(tile);
      revealedRow.push(tile === 'START');
      resolvedRow.push(tile === 'START');
    }
    tiles.push(tileRow);
    revealed.push(revealedRow);
    resolved.push(resolvedRow);
  }
  return { v: 1, x: cfg.startX, y: cfg.startY, stepsLeft: cfg.stepsPerDay, status: 'ACTIVE', tiles, revealed, resolved };
}

function toMazeState(tables: LoadedTables, row: PlayerMazeRow, state: MazePersisted): MazeState {
  const cfg = tables.gameConfig.maze;
  const cells: MazeCellView[] = [];
  for (let y = 0; y < cfg.height; y += 1) {
    for (let x = 0; x < cfg.width; x += 1) {
      const tile = state.tiles[y]![x]!;
      const revealed = state.revealed[y]![x] === true;
      let viewTile: MazeTileType = 'UNKNOWN';
      if (revealed) {
        const resolved = state.resolved[y]![x] === true;
        if (tile === 'START') viewTile = 'START';
        else if (tile === 'EXIT') viewTile = state.status === 'CLEARED' ? 'EXIT' : 'EXIT';
        else viewTile = resolved ? 'CLEARED' : tile;
      }
      cells.push({ x, y, revealed, tile: viewTile });
    }
  }
  return {
    date: row.dateKey,
    seed: row.seed,
    width: cfg.width,
    height: cfg.height,
    x: state.x,
    y: state.y,
    stepsLeft: state.stepsLeft,
    status: state.status,
    cells,
  };
}

async function loadOrCreateMaze(repos: Repositories, tables: LoadedTables, playerId: string, now: number, freshSeed: number): Promise<{ row: PlayerMazeRow; state: MazePersisted }> {
  const today = utcDay(now);
  const existing = await repos.p5.maze.findByPlayerId(playerId);
  const parsed = parsePersistedMaze(existing, tables, today);
  if (existing && parsed) return { row: existing, state: parsed };
  const seed = freshSeed >>> 0;
  const state = generateMaze(tables, seed);
  const row: PlayerMazeRow = { playerId, dateKey: today, seed, stateJson: JSON.stringify(state), updatedAt: now };
  await repos.p5.maze.upsert(row);
  return { row, state };
}

export async function getMazeView(repos: Repositories, tables: LoadedTables, playerId: string, now: number, freshSeed: number): Promise<MazeStateResponse> {
  await settle(repos, tables, playerId, now);
  const { row, state } = await loadOrCreateMaze(repos, tables, playerId, now, freshSeed);
  return { state: toMazeState(tables, row, state) };
}

function rewardCopies(rewards: readonly Reward[]): Reward[] {
  return rewards.map((r) => ({ ...r }));
}

export async function moveMaze(repos: Repositories, tables: LoadedTables, playerId: string, targetX: number, targetY: number, now: number, freshSeed: number): Promise<MazeMoveResponse> {
  await settle(repos, tables, playerId, now);
  const { row, state } = await loadOrCreateMaze(repos, tables, playerId, now, freshSeed);
  const cfg = tables.gameConfig.maze;
  if (state.status !== 'ACTIVE') throw appError('PREREQUISITE_NOT_MET', '今日的秘宝迷宫已结束，明日再来', { status: state.status });
  if (state.stepsLeft <= 0) throw appError('PREREQUISITE_NOT_MET', '探索步数已用尽', { stepsLeft: 0 });
  if (targetX < 0 || targetX >= cfg.width || targetY < 0 || targetY >= cfg.height) throw appError('VALIDATION_ERROR', '目标格子超出迷宫边界');
  if (Math.abs(targetX - state.x) + Math.abs(targetY - state.y) !== 1) throw appError('VALIDATION_ERROR', '每次只能向上下左右相邻格子移动一步');
  const targetTile = state.tiles[targetY]![targetX]!;
  const alreadyResolved = state.resolved[targetY]![targetX] === true;
  state.x = targetX;
  state.y = targetY;
  state.stepsLeft -= 1;
  state.revealed[targetY]![targetX] = true;
  let rewards: Reward[] = [];
  let battleWon: boolean | null = null;
  let battleReport: BattleReport | null = null;

  if (!alreadyResolved) {
    state.resolved[targetY]![targetX] = true;
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (targetTile === 'TREASURE') {
      rewards = rewardCopies(cfg.treasureRewards);
      await applyRewards(repos, tables, playerId, rewards, now);
    } else if (targetTile === 'BLESSING') {
      rewards = rewardCopies(cfg.blessingRewards);
      await applyRewards(repos, tables, playerId, rewards, now);
    } else if (targetTile === 'GUARD') {
      const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
      const myCtx = await loadPlayerBattleContext(repos, tables, playerId, techSpirit, { fairyId: player.fairyId ?? null });
      if (myCtx.units.length === 0) throw appError('FORMATION_INVALID', '请先布阵再探索秘宝迷宫');
      const guardUnits = buildConfiguredEnemyUnits(tables, cfg.guardPool, 'maze_guard');
      const seed = (row.seed + targetX * 131 + targetY * 17 + (cfg.stepsPerDay - state.stepsLeft)) >>> 0;
      battleReport = simulateBattle({
        mode: 'PVE',
        seed,
        units: [...myCtx.units, ...guardUnits],
        ...(myCtx.spiritBeast ? { spiritBeasts: { PLAYER: myCtx.spiritBeast } } : {}),
      });
      battleWon = battleReport.summary.winnerSide === 'PLAYER';
      if (battleWon) {
        rewards = rewardCopies(cfg.guardRewards);
        await applyRewards(repos, tables, playerId, rewards, now);
      }
    } else if (targetTile === 'EXIT') {
      rewards = rewardCopies(cfg.clearRewards);
      await applyRewards(repos, tables, playerId, rewards, now);
      state.status = 'CLEARED';
    }
  }
  if (targetTile === 'EXIT') state.status = 'CLEARED';
  else if (state.stepsLeft <= 0 && state.status === 'ACTIVE') state.status = 'EXHAUSTED';

  await repos.p5.maze.upsert({ playerId, dateKey: row.dateKey, seed: row.seed, stateJson: JSON.stringify(state), updatedAt: now });
  const playerState = await settle(repos, tables, playerId, now);
  return {
    state: toMazeState(tables, row, state),
    resultTile: targetTile,
    rewards,
    battleWon,
    battleReport,
    playerState,
  };
}
