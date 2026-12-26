/**
 * 实时在线 PK 房间管理（由 WebSocket Hub 驱动）。
 *
 * 流程：随机匹配 / 好友房 → 双方 30s 盲选调阵（互相不可见对方阵容）→ 双方提交或倒计时结束自动补齐 →
 * 服务端在同一事务内完成两场视角一致的权威战斗结算、奖励发放与战报落库 → 向双方推送 pvp:match:result。
 * 所有客户端消息都只是「意图」，阵容归属、倒计时与战斗演算完全由服务端裁决。
 */
import { randomBytes } from 'node:crypto';
import {
  PVP_DRAFT_SECONDS,
  normalizeFormationTemplateId,
  simulateBattle,
  type PvpDraft,
  type PvpMatchResult,
  type PvpMode,
  type PvpPhase,
  type PvpRoomView,
  type Reward,
  type WsServerMessage,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { createRepositories } from '../db/repositories.js';
import { syntheticFormationRow } from '../db/phase5-repos.js';
import { parseTechSpiritRow, summarizeBuildingEffects } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { assertGameplayUnlocked } from '../lib/gameplay-unlock.js';
import { settle } from '../services/phase5.js';
import { applyRewards } from '../services/rewards.js';
import { loadPlayerBattleContext } from '../services/battle-context.js';
import { formationDeployCap } from '../services/formations.js';
import { toEnemySide } from '../services/arena.js';
import { lockPlayersInOrder } from '../services/player-locks.js';

type Deliver = (playerId: string, message: WsServerMessage) => void;

interface QueueEntry {
  playerId: string;
  joinedAt: number;
}

interface RoomPlayer {
  playerId: string;
  name: string;
  level: number;
  combatPower: number;
  draft: PvpDraft | null;
  submitted: boolean;
}

interface Room {
  id: string;
  code: string;
  mode: PvpMode;
  phase: PvpPhase;
  hostId: string;
  createdAt: number;
  deadlineAt: number | null;
  players: RoomPlayer[];
  timer: NodeJS.Timeout | null;
}

export interface PvpManager {
  /** 处理某玩家的一条客户端 PvP 消息（内部已做异常捕获与串行化）。 */
  handle(playerId: string, message: WsServerMessage | Record<string, unknown>): Promise<void>;
  /** 玩家断线/关闭时清理其队列与房间占用。 */
  leaveAll(playerId: string): void;
  /** 关闭全部房间与定时器（应用关闭时调用）。 */
  close(): void;
  /** 当前房间数（观测/测试用）。 */
  roomCount(): number;
  /** 当前排队人数（观测/测试用）。 */
  queueSize(): number;
  /** 判断指定玩家当前是否处于实时 PvP 房间/对局中。 */
  isPlayerInBattle(playerId: string): boolean;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  const bytes = randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return code;
}

export function createPvpManager(ctx: AppContext, deliver: Deliver): PvpManager {
  const queue: QueueEntry[] = [];
  const rooms = new Map<string, Room>();
  const playerRoom = new Map<string, string>();
  let roomSeq = 0;
  let chain: Promise<void> = Promise.resolve();

  const now = (): number => ctx.now();

  const clearTimer = (room: Room): void => {
    if (room.timer) {
      clearTimeout(room.timer);
      room.timer = null;
    }
  };

  const toView = (room: Room): PvpRoomView => ({
    roomId: room.id,
    code: room.code,
    mode: room.mode,
    phase: room.phase,
    hostId: room.hostId,
    deadlineAt: room.deadlineAt,
    serverTime: now(),
    players: room.players.map((p) => ({
      playerId: p.playerId,
      name: p.name,
      level: p.level,
      combatPower: p.combatPower,
      submitted: p.submitted,
    })),
  });

  const pushRoomUpdate = (room: Room): void => {
    const view = toView(room);
    for (const p of room.players) deliver(p.playerId, { type: 'pvp:room:update', room: view });
  };

  const removeFromQueue = (playerId: string): boolean => {
    const index = queue.findIndex((entry) => entry.playerId === playerId);
    if (index < 0) return false;
    queue.splice(index, 1);
    return true;
  };

  const notifyQueueCounts = (): void => {
    for (const entry of [...queue]) {
      deliver(entry.playerId, { type: 'pvp:queue:status', status: 'QUEUED', searchingCount: queue.length });
    }
  };

  const destroyRoom = (room: Room): void => {
    clearTimer(room);
    room.phase = 'CLOSED';
    for (const p of room.players) {
      if (playerRoom.get(p.playerId) === room.id) playerRoom.delete(p.playerId);
    }
    rooms.delete(room.id);
  };

  const loadPlayerSummary = async (playerId: string): Promise<RoomPlayer> => {
    const repos = createRepositories(ctx.db.db);
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    return {
      playerId,
      name: player.name,
      level: Math.max(1, player.level),
      combatPower: Math.max(0, player.combatPower),
      draft: null,
      submitted: false,
    };
  };

  /** 自动补齐阵容：取玩家战力最高的至多 3 名已拥有武将（倒计时结束时仍未提交时使用）。 */
  const autoDraft = async (playerId: string): Promise<PvpDraft> => {
    const repos = createRepositories(ctx.db.db);
    const heroRows = await repos.heroes.listByPlayer(playerId);
    if (heroRows.length === 0) throw appError('CONFLICT', '没有可出战的武将');
    const sorted = [...heroRows].sort((a, b) => b.star - a.star || b.level - a.level || a.id.localeCompare(b.id)).slice(0, 3);
    return sorted.map((row, index) => ({ slot: index, heroId: row.id }));
  };

  const validateDraft = async (playerId: string, formation: PvpDraft): Promise<PvpDraft> => {
    if (formation.length === 0) throw appError('VALIDATION_ERROR', '出战阵容不能为空');
    const slots = new Set<number>();
    const heroIds = new Set<string>();
    for (const item of formation) {
      if (!Number.isInteger(item.slot) || item.slot < 0 || item.slot > 7) {
        throw appError('VALIDATION_ERROR', '实时 PvP 阵位须为 4×4 阵型有效站位索引 0..7');
      }
      if (slots.has(item.slot)) throw appError('VALIDATION_ERROR', '阵容站位不能重复');
      if (heroIds.has(item.heroId)) throw appError('VALIDATION_ERROR', '同一武将不能重复上阵');
      slots.add(item.slot);
      heroIds.add(item.heroId);
    }
    const repos = createRepositories(ctx.db.db);
    const [buildings, ownedRows, techRow, formationRow] = await Promise.all([
      repos.buildings.listByPlayer(playerId),
      repos.heroes.listByPlayer(playerId),
      repos.techSpirit.findByPlayerId(playerId),
      repos.formations.findByPlayerId(playerId),
    ]);
    const techLevels = parseTechSpiritRow(techRow).techLevels;
    const templateId = normalizeFormationTemplateId(formationRow?.formationTemplateId);
    const deployCap = formationDeployCap(ctx.tables, buildings, templateId, techLevels);
    if (formation.length > deployCap) {
      throw appError('FORMATION_INVALID', `上阵人数超过当前上限 ${deployCap}`, {
        deploySlots: deployCap,
        count: formation.length,
      });
    }
    const owned = new Set(ownedRows.map((row) => row.id));
    for (const item of formation) {
      if (!owned.has(item.heroId)) throw appError('FORBIDDEN', '阵容中包含未拥有的武将');
    }
    return formation.map((item) => ({ slot: item.slot, heroId: item.heroId }));
  };

  const scheduleDeadline = (room: Room): void => {
    clearTimer(room);
    if (room.deadlineAt === null) return;
    const delay = Math.max(0, room.deadlineAt - now());
    room.timer = setTimeout(() => {
      chain = chain.then(async () => {
        if (rooms.get(room.id) !== room || room.phase === 'SETTLED' || room.phase === 'CLOSED') return;
        try {
          await settleRoom(room);
        } catch (error: unknown) {
          const text = error instanceof Error && error.message ? error.message : '实时对战结算失败';
          const first = room.players[0];
          if (first) deliver(first.playerId, { type: 'pvp:error', code: 'INTERNAL_ERROR', message: text });
          destroyRoom(room);
        }
      });
    }, delay);
    room.timer.unref?.();
  };

  const makeRoom = (mode: PvpMode, host: RoomPlayer): Room => {
    roomSeq += 1;
    let code = generateRoomCode();
    while ([...rooms.values()].some((r) => r.code === code)) code = generateRoomCode();
    return {
      id: `pvp_${Date.now().toString(36)}_${roomSeq}`,
      code,
      mode,
      phase: 'DRAFT',
      hostId: host.playerId,
      createdAt: now(),
      deadlineAt: null,
      players: [host],
      timer: null,
    };
  };

  const settleRoom = async (room: Room): Promise<void> => {
    if (room.phase === 'CLOSED' || room.phase === 'SETTLED') return;
    if (room.players.length !== 2) throw appError('CONFLICT', '房间人数不足，无法结算');
    clearTimer(room);
    const [a, b] = room.players as [RoomPlayer, RoomPlayer];

    // 1) 倒计时结束仍未提交的一方自动补齐默认阵容
    if (!a.submitted || !a.draft) {
      a.draft = await autoDraft(a.playerId);
      a.submitted = true;
    }
    if (!b.submitted || !b.draft) {
      b.draft = await autoDraft(b.playerId);
      b.submitted = true;
    }
    const draftA: PvpDraft = a.draft.map((item) => ({ ...item }));
    const draftB: PvpDraft = b.draft.map((item) => ({ ...item }));
    const seed = ctx.nextSeed() >>> 0;
    const timestamp = now();

    const repos = createRepositories(ctx.db.db);
    const [playerA, playerB, techRowA, techRowB, currentFormationA, currentFormationB] = await Promise.all([
      repos.players.findById(a.playerId),
      repos.players.findById(b.playerId),
      repos.techSpirit.findByPlayerId(a.playerId),
      repos.techSpirit.findByPlayerId(b.playerId),
      repos.formations.findByPlayerId(a.playerId),
      repos.formations.findByPlayerId(b.playerId),
    ]);
    const techA = parseTechSpiritRow(techRowA);
    const techB = parseTechSpiritRow(techRowB);
    const formationRowA = {
      ...syntheticFormationRow(a.playerId, slotsOf(draftA), timestamp, {
        formationTemplateId: normalizeFormationTemplateId(currentFormationA?.formationTemplateId),
        luoshuLevel: currentFormationA?.luoshuLevel ?? 0,
      }),
      updatedAt: timestamp,
    };
    const formationRowB = {
      ...syntheticFormationRow(b.playerId, slotsOf(draftB), timestamp, {
        formationTemplateId: normalizeFormationTemplateId(currentFormationB?.formationTemplateId),
        luoshuLevel: currentFormationB?.luoshuLevel ?? 0,
      }),
      updatedAt: timestamp,
    };
    const ctxA = await loadPlayerBattleContext(repos, ctx.tables, a.playerId, techA, {
      formationRowOverride: formationRowA,
      fairyId: playerA?.fairyId ?? null,
    });
    const ctxB = await loadPlayerBattleContext(repos, ctx.tables, b.playerId, techB, {
      formationRowOverride: formationRowB,
      fairyId: playerB?.fairyId ?? null,
    });
    if (ctxA.units.length === 0 || ctxB.units.length === 0) throw appError('FORMATION_INVALID', '阵容无效，无法开战');
    const unitsA = ctxA.units;
    const unitsB = toEnemySide(ctxB.units);
    const battleReport = simulateBattle({
      mode: 'PVP',
      seed,
      units: [...unitsA, ...unitsB],
      ...(ctxA.spiritBeast || ctxB.spiritBeast
        ? {
            spiritBeasts: {
              ...(ctxA.spiritBeast ? { PLAYER: ctxA.spiritBeast } : {}),
              ...(ctxB.spiritBeast ? { ENEMY: ctxB.spiritBeast } : {}),
            },
          }
        : {}),
    });
    const aWon = battleReport.summary.winnerSide === 'PLAYER';

    const rewardsA: Reward[] = (aWon ? ctx.tables.gameConfig.arena.winRewards : ctx.tables.gameConfig.arena.lossRewards).map((r) => ({ ...r }));
    const rewardsB: Reward[] = (aWon ? ctx.tables.gameConfig.arena.lossRewards : ctx.tables.gameConfig.arena.winRewards).map((r) => ({ ...r }));

    // 2) 同一事务内结算双方奖励与战报落库，保证「双方看到同一份结果」
    await ctx.db.withTransaction(async (tx) => {
      const txRepos = createRepositories(tx);
      // 统一先锁双方玩家，严禁按房间内先后顺序分别加锁造成 AB/BA 死锁。
      await lockPlayersInOrder(txRepos, [a.playerId, b.playerId]);
      await applyRewards(txRepos, ctx.tables, a.playerId, rewardsA, timestamp);
      await applyRewards(txRepos, ctx.tables, b.playerId, rewardsB, timestamp);
      await txRepos.p5.replay.insert({
        id: `pvp_a_${room.id}`,
        playerId: a.playerId,
        opponentId: b.playerId,
        mode: 'PVP',
        stageId: 'pvp_online',
        seed,
        won: aWon,
        reportJson: JSON.stringify(battleReport),
        rewardsJson: JSON.stringify(rewardsA),
        createdAt: timestamp,
      });
      await txRepos.p5.replay.insert({
        id: `pvp_b_${room.id}`,
        playerId: b.playerId,
        opponentId: a.playerId,
        mode: 'PVP',
        stageId: 'pvp_online',
        seed,
        won: !aWon,
        reportJson: JSON.stringify(battleReport),
        rewardsJson: JSON.stringify(rewardsB),
        createdAt: timestamp,
      });
      await settle(txRepos, ctx.tables, a.playerId, timestamp);
      await settle(txRepos, ctx.tables, b.playerId, timestamp);
    });

    room.phase = 'SETTLED';
    const resultForA: PvpMatchResult = {
      roomId: room.id,
      seed,
      won: aWon,
      battleReport,
      rewards: rewardsA,
      myFormation: draftA,
      opponent: { playerId: b.playerId, name: b.name, level: b.level, combatPower: b.combatPower, formation: draftB },
    };
    const resultForB: PvpMatchResult = {
      roomId: room.id,
      seed,
      won: !aWon,
      battleReport,
      rewards: rewardsB,
      myFormation: draftB,
      opponent: { playerId: a.playerId, name: a.name, level: a.level, combatPower: a.combatPower, formation: draftA },
    };
    deliver(a.playerId, { type: 'pvp:match:result', result: resultForA });
    deliver(b.playerId, { type: 'pvp:match:result', result: resultForB });
    // 结算后房间保留短暂可读视图，随后关闭释放玩家占用
    destroyRoom(room);
  };

  const startDraftTimer = (room: Room): void => {
    room.phase = 'DRAFT';
    room.deadlineAt = now() + PVP_DRAFT_SECONDS * 1000;
    for (const p of room.players) {
      p.draft = null;
      p.submitted = false;
    }
    scheduleDeadline(room);
  };

  const handleInner = async (playerId: string, raw: Record<string, unknown>): Promise<void> => {
    const type = typeof raw.type === 'string' ? raw.type : '';
    switch (type) {
      case 'pvp:queue:join': {
        await assertGameplayUnlocked(ctx, playerId, 'pvp');
        if (playerRoom.has(playerId)) {
          const room = rooms.get(playerRoom.get(playerId)!);
          if (room) pushRoomUpdate(room);
          return;
        }
        if (queue.some((entry) => entry.playerId === playerId)) {
          deliver(playerId, { type: 'pvp:queue:status', status: 'QUEUED', searchingCount: queue.length });
          return;
        }
        const me = await loadPlayerSummary(playerId);
        queue.push({ playerId, joinedAt: now() });
        // 找到另一位排队者立即开房
        const opponentIndex = queue.findIndex((entry) => entry.playerId !== playerId);
        if (opponentIndex >= 0) {
          const opponentEntry = queue[opponentIndex]!;
          removeFromQueue(playerId);
          removeFromQueue(opponentEntry.playerId);
          const first = await loadPlayerSummary(opponentEntry.playerId);
          // 先入队者作为房主，后入队的 me 作为客方
          const room = makeRoom('RANDOM', first);
          room.players.push(me);
          rooms.set(room.id, room);
          playerRoom.set(first.playerId, room.id);
          playerRoom.set(playerId, room.id);
          startDraftTimer(room);
          deliver(first.playerId, { type: 'pvp:queue:status', status: 'MATCHED', searchingCount: queue.length });
          deliver(playerId, { type: 'pvp:queue:status', status: 'MATCHED', searchingCount: queue.length });
          pushRoomUpdate(room);
          notifyQueueCounts();
          return;
        }
        deliver(playerId, { type: 'pvp:queue:status', status: 'QUEUED', searchingCount: queue.length });
        notifyQueueCounts();
        return;
      }
      case 'pvp:queue:leave': {
        removeFromQueue(playerId);
        deliver(playerId, { type: 'pvp:queue:status', status: 'IDLE', searchingCount: queue.length });
        notifyQueueCounts();
        return;
      }
      case 'pvp:room:create': {
        await assertGameplayUnlocked(ctx, playerId, 'pvp');
        if (playerRoom.has(playerId)) throw appError('CONFLICT', '你已在一个房间中，请先离开当前房间');
        if (removeFromQueue(playerId)) {
          deliver(playerId, { type: 'pvp:queue:status', status: 'IDLE', searchingCount: queue.length });
          notifyQueueCounts();
        }
        const host = await loadPlayerSummary(playerId);
        const room = makeRoom('FRIEND', host);
        rooms.set(room.id, room);
        playerRoom.set(playerId, room.id);
        pushRoomUpdate(room);
        return;
      }
      case 'pvp:room:join': {
        await assertGameplayUnlocked(ctx, playerId, 'pvp');
        const code = typeof raw.roomCode === 'string' ? raw.roomCode.trim().toUpperCase() : '';
        if (!code) throw appError('VALIDATION_ERROR', '请输入房间号');
        const room = [...rooms.values()].find((r) => r.code === code);
        if (!room || room.phase === 'CLOSED') throw appError('NOT_FOUND', '房间不存在或已关闭');
        if (room.players.some((p) => p.playerId === playerId)) {
          pushRoomUpdate(room);
          return;
        }
        if (playerRoom.has(playerId)) throw appError('CONFLICT', '你已在一个房间中，请先离开当前房间');
        if (room.players.length >= 2) throw appError('CONFLICT', '房间已满');
        if (room.mode !== 'FRIEND') throw appError('FORBIDDEN', '随机匹配房间不可通过房间号加入');
        if (removeFromQueue(playerId)) notifyQueueCounts();
        const guest = await loadPlayerSummary(playerId);
        room.players.push(guest);
        playerRoom.set(playerId, room.id);
        startDraftTimer(room);
        pushRoomUpdate(room);
        return;
      }
      case 'pvp:room:leave': {
        const roomId = playerRoom.get(playerId);
        if (!roomId) {
          deliver(playerId, { type: 'pvp:room:closed', reason: '你当前不在房间中' });
          return;
        }
        const room = rooms.get(roomId);
        if (room) {
          const other = room.players.find((p) => p.playerId !== playerId);
          destroyRoom(room);
          if (other) deliver(other.playerId, { type: 'pvp:room:closed', reason: '对手已离开房间' });
        } else {
          playerRoom.delete(playerId);
        }
        deliver(playerId, { type: 'pvp:room:closed', reason: '已离开房间' });
        return;
      }
      case 'pvp:formation:set': {
        const roomId = playerRoom.get(playerId);
        const room = roomId ? rooms.get(roomId) : undefined;
        if (!room) throw appError('NOT_FOUND', '你当前不在任何房间中');
        if (room.phase !== 'DRAFT' && room.phase !== 'READY') throw appError('CONFLICT', '当前不在调阵阶段');
        if (room.players.length !== 2) throw appError('CONFLICT', '等待对手加入后才能提交阵容');
        if (room.deadlineAt !== null && now() > room.deadlineAt + 1500) throw appError('CONFLICT', '调阵倒计时已结束');
        const me = room.players.find((p) => p.playerId === playerId);
        if (!me) throw appError('FORBIDDEN', '你不在该房间中');
        if (me.submitted) throw appError('CONFLICT', '你已提交阵容，不可重复提交');
        const formation = await validateDraft(playerId, raw.formation as PvpDraft);
        me.draft = formation;
        me.submitted = true;
        if (room.players.every((p) => p.submitted)) {
          await settleRoom(room);
          return;
        }
        room.phase = 'READY';
        // 仅同步「已提交」状态，绝不泄露双方具体阵容（盲选）
        pushRoomUpdate(room);
        return;
      }
      default: {
        throw appError('VALIDATION_ERROR', '不支持的 PvP 消息类型');
      }
    }
  };

  return {
    handle(playerId: string, message: WsServerMessage | Record<string, unknown>): Promise<void> {
      // 每条消息独立排队；错误直接回传给发送者
      const run = async (): Promise<void> => {
        try {
          await handleInner(playerId, message as Record<string, unknown>);
        } catch (error: unknown) {
          const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : 'INTERNAL_ERROR';
          const text = error instanceof Error && error.message ? error.message : 'PvP 操作失败';
          deliver(playerId, { type: 'pvp:error', code, message: text });
        }
      };
      chain = chain.then(run);
      return chain;
    },
    leaveAll(playerId: string): void {
      const removed = removeFromQueue(playerId);
      const roomId = playerRoom.get(playerId);
      const room = roomId ? rooms.get(roomId) : undefined;
      if (room) {
        const other = room.players.find((p) => p.playerId !== playerId);
        destroyRoom(room);
        if (other) {
          chain = chain.then(() => {
            deliver(other.playerId, { type: 'pvp:room:closed', reason: '对手已离线' });
          });
        }
      }
      if (removed) {
        chain = chain.then(() => notifyQueueCounts());
      }
    },
    close(): void {
      for (const room of [...rooms.values()]) clearTimer(room);
      rooms.clear();
      playerRoom.clear();
      queue.length = 0;
    },
    roomCount(): number {
      return rooms.size;
    },
    queueSize(): number {
      return queue.length;
    },
    isPlayerInBattle(playerId: string): boolean {
      return playerRoom.has(playerId);
    },
  };
}

function slotsOf(draft: PvpDraft): (string | null)[] {
  const slots: (string | null)[] = Array.from({ length: 8 }, () => null);
  for (const item of draft) {
    if (item.slot >= 0 && item.slot <= 7) slots[item.slot] = item.heroId;
  }
  return slots;
}
