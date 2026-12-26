/**
 * 社交与日常权威服务：福利成就、世界聊天持久化、秘宝迷宫、押镖/劫镖。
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
  type YabiaoClaimResponse,
  type YabiaoQueueEntry,
  type YabiaoRaidResponse,
  type YabiaoStartResponse,
  type YabiaoState,
  type YabiaoViewResponse,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import type { PlayerMazeRow, PlayerRow, PlayerYabiaoRow } from '../db/schema.js';
import { buildConfiguredEnemyUnits, loadOpponentUnits } from './arena.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { getTechLevel, parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { applyRewards } from './rewards.js';
import { settle, utcDay } from './phase5.js';
import { lockPlayersInOrder } from './player-locks.js';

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

export async function getChatHistory(repos: Repositories, tables: LoadedTables): Promise<ChatHistoryResponse> {
  const rows = await repos.p5.chat.listRecentAsc('world', tables.gameConfig.chat.historyLimit);
  return {
    messages: rows.map((row) => ({
      id: row.id,
      channel: 'world' as const,
      senderPlayerId: row.senderId,
      senderName: row.senderName,
      content: row.content,
      createdAt: row.createdAt,
    })),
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

/* ------------------------------ 押镖 / 劫镖 ------------------------------- */

function defaultYabiaoRow(playerId: string, now: number): PlayerYabiaoRow {
  return {
    playerId,
    status: 'IDLE',
    qualityId: null,
    startedAt: null,
    endsAt: null,
    rewardCopper: 0,
    lastResetDate: utcDay(now),
    escortsStartedToday: 0,
    raidsDoneToday: 0,
    raidsReceivedToday: 0,
    updatedAt: now,
  };
}

async function normalizeYabiaoRow(repos: Repositories, playerId: string, now: number): Promise<PlayerYabiaoRow> {
  const date = utcDay(now);
  const row = await repos.p5.yabiao.findByPlayerId(playerId);
  if (!row) {
    const fresh = defaultYabiaoRow(playerId, now);
    await repos.p5.yabiao.upsert(fresh);
    return fresh;
  }
  if (row.lastResetDate !== date) {
    const reset: PlayerYabiaoRow = { ...row, lastResetDate: date, escortsStartedToday: 0, raidsDoneToday: 0, raidsReceivedToday: 0, updatedAt: now };
    await repos.p5.yabiao.upsert(reset);
    return reset;
  }
  return row;
}

export function toYabiaoState(row: PlayerYabiaoRow): YabiaoState {
  const escorting = row.status === 'ESCORTING';
  return {
    status: escorting ? 'ESCORTING' : 'IDLE',
    qualityId: escorting ? row.qualityId : null,
    startedAt: escorting ? row.startedAt : null,
    endsAt: escorting ? row.endsAt : null,
    rewardCopper: escorting ? row.rewardCopper : 0,
    escortsStartedToday: row.escortsStartedToday,
    raidsDoneToday: row.raidsDoneToday,
    raidsReceivedToday: row.raidsReceivedToday,
    lastResetDate: row.lastResetDate,
  };
}

export async function getYabiaoView(repos: Repositories, tables: LoadedTables, playerId: string, now: number): Promise<YabiaoViewResponse> {
  await settle(repos, tables, playerId, now);
  const row = await normalizeYabiaoRow(repos, playerId, now);
  const cfg = tables.gameConfig.yabiao;
  const escortRows = await repos.p5.yabiao.listEscorting();
  const queue: YabiaoQueueEntry[] = [];
  for (const entry of escortRows) {
    const quality = cfg.qualities.find((q) => q.id === entry.qualityId);
    if (!quality || entry.startedAt === null || entry.endsAt === null) continue;
    queue.push({
      playerId: entry.playerId,
      name: entry.name,
      level: entry.level,
      qualityId: quality.id,
      qualityName: quality.name,
      rewardCopper: entry.rewardCopper,
      startedAt: entry.startedAt,
      endsAt: entry.endsAt,
      raidsReceivedToday: entry.raidsReceivedToday,
      protected: entry.raidsReceivedToday >= cfg.dailyRaidsReceivedLimit,
      combatPower: entry.combatPower,
    });
  }
  return {
    date: utcDay(now),
    state: toYabiaoState(row),
    queue,
    dailyStartLimit: cfg.dailyStartLimit,
    dailyRaidLimit: cfg.dailyRaidLimit,
    dailyRaidsReceivedLimit: cfg.dailyRaidsReceivedLimit,
  };
}

export async function startYabiao(repos: Repositories, tables: LoadedTables, playerId: string, qualityId: string, now: number): Promise<YabiaoStartResponse> {
  await settle(repos, tables, playerId, now);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const cfg = tables.gameConfig.yabiao;
  const quality = cfg.qualities.find((q) => q.id === qualityId);
  if (!quality) throw appError('NOT_FOUND', `未找到镖车品质: ${qualityId}`, { qualityId });
  const row = await normalizeYabiaoRow(repos, playerId, now);
  if (row.status === 'ESCORTING') throw appError('CONFLICT', '当前已有镖车在押运中', { endsAt: row.endsAt });
  if (player.level < quality.requiredPlayerLevel) {
    throw appError('PREREQUISITE_NOT_MET', `主公等级达到 ${quality.requiredPlayerLevel} 级方可押运${quality.name}`, { requiredLevel: quality.requiredPlayerLevel, level: player.level });
  }
  if (row.escortsStartedToday >= cfg.dailyStartLimit) throw appError('PREREQUISITE_NOT_MET', `今日押镖次数已用完（${cfg.dailyStartLimit} 次）`, { limit: cfg.dailyStartLimit });
  const next: PlayerYabiaoRow = {
    ...row,
    status: 'ESCORTING',
    qualityId: quality.id,
    startedAt: now,
    endsAt: now + quality.durationSec * 1000,
    rewardCopper: quality.rewardCopper,
    escortsStartedToday: row.escortsStartedToday + 1,
    raidsReceivedToday: row.raidsReceivedToday,
    updatedAt: now,
  };
  await repos.p5.yabiao.upsert(next);
  const playerState = await settle(repos, tables, playerId, now);
  return { state: toYabiaoState(next), playerState };
}

export async function claimYabiao(repos: Repositories, tables: LoadedTables, playerId: string, now: number): Promise<YabiaoClaimResponse> {
  await settle(repos, tables, playerId, now);
  const row = await normalizeYabiaoRow(repos, playerId, now);
  if (row.status !== 'ESCORTING') throw appError('PREREQUISITE_NOT_MET', '当前没有正在押运的镖车');
  if (row.endsAt === null || now < row.endsAt) {
    throw appError('PREREQUISITE_NOT_MET', '镖车尚未抵达终点', { endsAt: row.endsAt, remainingMs: row.endsAt ? row.endsAt - now : 0 });
  }
  const rewards: Reward[] = row.rewardCopper > 0 ? [{ type: 'COPPER', amount: row.rewardCopper }] : [];
  if (rewards.length > 0) await applyRewards(repos, tables, playerId, rewards, now);
  const next: PlayerYabiaoRow = { ...row, status: 'IDLE', qualityId: null, startedAt: null, endsAt: null, rewardCopper: 0, updatedAt: now };
  await repos.p5.yabiao.upsert(next);
  const playerState = await settle(repos, tables, playerId, now);
  return { rewards, state: toYabiaoState(next), playerState };
}

export async function raidYabiao(repos: Repositories, tables: LoadedTables, playerId: string, targetPlayerId: string, now: number, seed: number): Promise<YabiaoRaidResponse> {
  if (targetPlayerId === playerId) throw appError('CONFLICT', '不能劫自己的镖车');
  // 先按固定顺序锁住双方玩家，再读取镖车并战斗结算；目标领奖、其他玩家劫同一镖车均被串行化。
  const lockedPlayers = await lockPlayersInOrder(repos, [playerId, targetPlayerId]);
  const attacker = lockedPlayers.get(playerId);
  if (!attacker) throw appError('NOT_FOUND', '玩家不存在');
  const target = lockedPlayers.get(targetPlayerId);
  if (!target) throw appError('NOT_FOUND', '目标玩家不存在', { targetPlayerId });
  await settle(repos, tables, playerId, now);
  const cfg = tables.gameConfig.yabiao;
  const attackerRow = await normalizeYabiaoRow(repos, playerId, now);
  if (attackerRow.raidsDoneToday >= cfg.dailyRaidLimit) {
    throw appError('PREREQUISITE_NOT_MET', `今日劫镖次数已用完（${cfg.dailyRaidLimit} 次）`, { limit: cfg.dailyRaidLimit });
  }
  const targetRow = await normalizeYabiaoRow(repos, targetPlayerId, now);
  if (targetRow.status !== 'ESCORTING' || targetRow.endsAt === null || now >= targetRow.endsAt) {
    throw appError('PREREQUISITE_NOT_MET', '目标镖车已抵达终点或不在押运中', { targetPlayerId });
  }
  if (targetRow.raidsReceivedToday >= cfg.dailyRaidsReceivedLimit) {
    throw appError('PREREQUISITE_NOT_MET', '目标镖车今日受劫次数已达上限，处于保护状态', { dailyRaidsReceivedLimit: cfg.dailyRaidsReceivedLimit });
  }
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const attackerCtx = await loadPlayerBattleContext(repos, tables, playerId, techSpirit, { fairyId: attacker.fairyId ?? null });
  if (attackerCtx.units.length === 0) throw appError('FORMATION_INVALID', '请先布阵再劫镖');
  const targetCtx = await loadOpponentUnits(repos, tables, targetPlayerId, {});
  if (targetCtx.units.length === 0) throw appError('PREREQUISITE_NOT_MET', '目标玩家没有可出战的防守阵容');
  const battleReport = simulateBattle({
    mode: 'PVP',
    seed: seed >>> 0,
    units: [...attackerCtx.units, ...targetCtx.units],
    ...(attackerCtx.spiritBeast || targetCtx.spiritBeast
      ? {
          spiritBeasts: {
            ...(attackerCtx.spiritBeast ? { PLAYER: attackerCtx.spiritBeast } : {}),
            ...(targetCtx.spiritBeast ? { ENEMY: targetCtx.spiritBeast } : {}),
          },
        }
      : {}),
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';
  let lootCopper = 0;
  let targetLossCopper = 0;
  const rewards: Reward[] = [];
  if (won) {
    const base = Math.max(0, targetRow.rewardCopper);
    lootCopper = Math.min(base, Math.floor((base * cfg.raidLootPct) / 100));
    targetLossCopper = Math.min(base - lootCopper, Math.floor((base * cfg.defenderLossPct) / 100));
    if (lootCopper > 0) {
      rewards.push({ type: 'COPPER', amount: lootCopper });
      await applyRewards(repos, tables, playerId, rewards, now);
    }
    const nextTarget: PlayerYabiaoRow = {
      ...targetRow,
      rewardCopper: base - lootCopper - targetLossCopper,
      raidsReceivedToday: targetRow.raidsReceivedToday + 1,
      updatedAt: now,
    };
    await repos.p5.yabiao.upsert(nextTarget);
  }
  const nextAttacker: PlayerYabiaoRow = { ...attackerRow, raidsDoneToday: attackerRow.raidsDoneToday + 1, updatedAt: now };
  await repos.p5.yabiao.upsert(nextAttacker);
  const playerState = await settle(repos, tables, playerId, now);
  return {
    won,
    battleReport,
    rewards,
    lootCopper,
    targetLossCopper,
    targetPlayerId,
    state: toYabiaoState(nextAttacker),
    playerState,
  };
}
