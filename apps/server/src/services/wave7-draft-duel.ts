/**
 * 62 校场夺帅（公平 Draft PvP）权威服务。
 * ref: PHASE-7-TASK-LIST.md §六 T7-D1 §7（行 6034-6082）
 * 所有写入在单一事务内完成 CAS 版本推进；超时托管在当前请求内惰性推进状态机。
 */
import { and, desc, eq, or } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  applyFormationToBattleUnit,
  autoPickPoolId,
  computeHeroStats,
  defaultDraftPlacement,
  draftTurnSide,
  isDraftTerminal,
  resolveFirstSide,
  simulateBattle,
  validateDraftPlacement,
  type DraftInviteResponse,
  type DraftInviteResult,
  type DraftSide,
  type DraftSessionResponse,
  type DraftSessionView,
  type DraftPoolItemView,
  type DraftPlacementItem,
  type PresetGeneralView,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { getWave7DraftDuelTables, ensureWave7DraftDuelSchema, type Wave7DraftSessionRow } from '../db/wave7-draft-duel.schema.js';
import { players } from '../db/schema.js';
import { createBattleUnitSnapshot } from '../domain/battle-units.js';
import type { LoadedTables } from '../config/table-loader.js';
import { appError } from '../lib/errors.js';
import { loadWave7Seed } from './wave7-seeds.js';
import { loadWp15SocialSeed, buildPresetPool } from './wp15-social.js';
import type { DbExecutor } from '../db/client.js';

const DraftSeedSchema = z.object({
  version: z.literal(1),
  sourceNote: z.string(),
  pickCountPerPlayer: z.number().int().min(1).max(8),
  minPlayerLevel: z.number().int().min(1),
  rewardCopper: z.number().int().nonnegative(),
  rejectOfflineInvite: z.boolean(),
  timeouts: z.object({
    inviteWaitSec: z.number().int().min(1),
    selectOrderSec: z.number().int().min(1),
    pickHeroTurnSec: z.number().int().min(1),
    pickFormationSec: z.number().int().min(1),
    setFormationSec: z.number().int().min(1),
  }),
  texts: z.object({
    busy: z.string(),
    canceled: z.string(),
    cannotStart: z.string(),
    underLevelSelf: z.string(),
    underLevelOther: z.string(),
    offline: z.string(),
    winBanner: z.string(),
  }),
});
export type DraftSeed = z.infer<typeof DraftSeedSchema>;

export function loadDraftSeed(tablesDir: string): Promise<DraftSeed> {
  return loadWave7Seed(tablesDir, 'wave7-draft-duel.json', DraftSeedSchema);
}

interface DraftState {
  id: string;
  requestId: string;
  hostId: string;
  guestId: string;
  hostName: string;
  guestName: string;
  hostLevel: number;
  guestLevel: number;
  minLvl: number;
  status: string;
  version: number;
  pickStep: number;
  firstSide: string;
  hostOrderWish: number;
  guestOrderWish: number;
  diceHost: number;
  diceGuest: number;
  hostPicks: number[];
  guestPicks: number[];
  hostFormationId: string;
  guestFormationId: string;
  hostPlace: DraftPlacementItem[];
  guestPlace: DraftPlacementItem[];
  stageDeadlineMs: number;
  seed: number;
  winnerSide: string;
  hostReplayId: string;
  guestReplayId: string;
  cancelReason: string;
  reportJson: string;
  createdAt: number;
  updatedAt: number;
  finishedAt: number;
}

function parseJsonArray<T>(raw: string, fallback: T[]): T[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? (v as T[]) : fallback;
  } catch {
    return fallback;
  }
}

function parseState(row: Wave7DraftSessionRow): DraftState {
  return {
    id: row.id,
    requestId: row.requestId,
    hostId: row.hostId,
    guestId: row.guestId,
    hostName: row.hostName,
    guestName: row.guestName,
    hostLevel: row.hostLevel,
    guestLevel: row.guestLevel,
    minLvl: row.minLvl,
    status: row.status,
    version: row.version,
    pickStep: row.pickStep,
    firstSide: row.firstSide,
    hostOrderWish: row.hostOrderWish,
    guestOrderWish: row.guestOrderWish,
    diceHost: row.diceHost,
    diceGuest: row.diceGuest,
    hostPicks: parseJsonArray<number>(row.hostPicksJson, []),
    guestPicks: parseJsonArray<number>(row.guestPicksJson, []),
    hostFormationId: row.hostFormationId,
    guestFormationId: row.guestFormationId,
    hostPlace: parseJsonArray<DraftPlacementItem>(row.hostPlaceJson, []),
    guestPlace: parseJsonArray<DraftPlacementItem>(row.guestPlaceJson, []),
    stageDeadlineMs: row.stageDeadlineMs,
    seed: row.seed,
    winnerSide: row.winnerSide,
    hostReplayId: row.hostReplayId,
    guestReplayId: row.guestReplayId,
    cancelReason: row.cancelReason,
    reportJson: row.reportJson,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    finishedAt: row.finishedAt,
  };
}

function formatOriginalText(tpl: string, ...args: Array<string | number>): string {
  return tpl.replace(/\{(\d+)\}/g, (_m, idx: string) => String(args[Number(idx)] ?? ''));
}

function rowToPatch(s: DraftState): Record<string, unknown> {
  return {
    status: s.status,
    pickStep: s.pickStep,
    firstSide: s.firstSide,
    hostOrderWish: s.hostOrderWish,
    guestOrderWish: s.guestOrderWish,
    diceHost: s.diceHost,
    diceGuest: s.diceGuest,
    hostPicksJson: JSON.stringify(s.hostPicks),
    guestPicksJson: JSON.stringify(s.guestPicks),
    hostFormationId: s.hostFormationId,
    guestFormationId: s.guestFormationId,
    hostPlaceJson: JSON.stringify(s.hostPlace),
    guestPlaceJson: JSON.stringify(s.guestPlace),
    stageDeadlineMs: s.stageDeadlineMs,
    winnerSide: s.winnerSide,
    hostReplayId: s.hostReplayId,
    guestReplayId: s.guestReplayId,
    cancelReason: s.cancelReason,
    reportJson: s.reportJson,
    updatedAt: s.updatedAt,
    finishedAt: s.finishedAt,
  };
}

async function saveDraftStateCas(tx: DbExecutor, s: DraftState, expectedVersion: number): Promise<void> {
  const t = getWave7DraftDuelTables().wave7DraftSessions;
  const updated = await tx
    .update(t)
    .set({ ...rowToPatch(s), version: expectedVersion + 1 })
    .where(and(eq(t.id, s.id), eq(t.version, expectedVersion)))
    .returning({ id: t.id });
  if (updated.length === 0) {
    throw appError('CONFLICT', '对局状态已变化，请刷新后重试', { reason: 'VERSION_CONFLICT' });
  }
  s.version = expectedVersion + 1;
}

function isBlockedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /no such table|does not exist|relation .* does not exist/i.test(msg);
}

async function isDraftBlocked(repos: Repositories, a: string, b: string): Promise<boolean> {
  try {
    const links = await repos.wp15.friendLinks.listBetween(a, b);
    if (
      links.some(
        (link) =>
          link.kind === 'BLOCK' &&
          ((link.playerId === a && link.targetId === b) || (link.playerId === b && link.targetId === a)),
      )
    ) {
      return true;
    }
  } catch (err) {
    if (!isBlockedError(err)) throw err;
  }
  const parseIds = (raw: string | null | undefined): Set<string> => {
    if (!raw) return new Set();
    try {
      const v = JSON.parse(raw) as unknown;
      return new Set(Array.isArray(v) ? v.map((x) => String(x)) : []);
    } catch {
      return new Set();
    }
  };
  const [pa, pb] = await Promise.all([
    repos.wp15.profiles.findByPlayerId(a),
    repos.wp15.profiles.findByPlayerId(b),
  ]);
  const aBlocked = parseIds(pa?.blockedIdsJson ?? null);
  const bBlocked = parseIds(pb?.blockedIdsJson ?? null);
  return aBlocked.has(b) || bBlocked.has(a);
}

function buildPoolViews(
  presetPool: readonly PresetGeneralView[],
  hostPicks: readonly number[],
  guestPicks: readonly number[],
): DraftPoolItemView[] {
  const hostSet = new Set(hostPicks);
  const guestSet = new Set(guestPicks);
  return presetPool.map((g) => ({
    id: g.id,
    name: g.name,
    role: g.role,
    level: g.level,
    star: g.star,
    power: g.power,
    heroTemplateId: g.heroTemplateId,
    pickedBy: hostSet.has(g.id) ? 'HOST' : guestSet.has(g.id) ? 'GUEST' : 'NONE',
  }));
}

function toSessionView(
  s: DraftState,
  viewerPlayerId: string,
  presetPool: readonly PresetGeneralView[],
  now: number,
): DraftSessionView {
  const isHost = s.hostId === viewerPlayerId;
  const isGuest = s.guestId === viewerPlayerId;
  if (!isHost && !isGuest) {
    throw appError('FORBIDDEN', '你不是本场校场夺帅的参与者');
  }
  const mySide: DraftSide = isHost ? 'HOST' : 'GUEST';
  const myPicks = isHost ? s.hostPicks : s.guestPicks;
  const oppPicks = isHost ? s.guestPicks : s.hostPicks;
  const turnSide = s.status === 'PICK_HERO' && s.firstSide ? draftTurnSide(s.pickStep, s.firstSide as DraftSide) : '';
  const bannerRaw = (() => {
    try {
      const obj = JSON.parse(s.reportJson) as { banner?: unknown };
      return typeof obj?.banner === 'string' ? obj.banner : '';
    } catch {
      return '';
    }
  })();
  return {
    id: s.id,
    status: s.status as DraftSessionView['status'],
    version: s.version,
    now,
    stageDeadlineMs: s.stageDeadlineMs,
    remainingSec: s.stageDeadlineMs > now ? Math.ceil((s.stageDeadlineMs - now) / 1000) : 0,
    mySide,
    opponentName: isHost ? s.guestName : s.hostName,
    myName: isHost ? s.hostName : s.guestName,
    hostName: s.hostName,
    guestName: s.guestName,
    minLvl: s.minLvl,
    isMyTurn: s.status === 'PICK_HERO' && turnSide === mySide,
    turnSide: (turnSide || '') as DraftSessionView['turnSide'],
    pickStep: s.pickStep,
    pickingNum: s.pickStep,
    firstSide: (s.firstSide || '') as DraftSessionView['firstSide'],
    myOrderWish: isHost ? s.hostOrderWish : s.guestOrderWish,
    opponentOrderWishSubmitted: (isHost ? s.guestOrderWish : s.hostOrderWish) !== 0,
    diceHost: s.diceHost,
    diceGuest: s.diceGuest,
    myPicks: [...myPicks],
    opponentPicks: [...oppPicks],
    myFormationId: isHost ? s.hostFormationId : s.guestFormationId,
    opponentFormationId: isHost ? s.guestFormationId : s.hostFormationId,
    opponentFormationSubmitted: (isHost ? s.guestFormationId : s.hostFormationId) !== '',
    myPlacement: isHost ? [...s.hostPlace] : [...s.guestPlace],
    opponentPlacementSubmitted: ((isHost ? s.guestPlace : s.hostPlace) ?? []).length === 3,
    winnerSide: s.winnerSide,
    iWon: s.winnerSide !== '' && s.winnerSide === mySide,
    myReplayId: isHost ? s.hostReplayId : s.guestReplayId,
    resultBanner: bannerRaw,
    cancelReason: s.cancelReason,
    pool: buildPoolViews(presetPool, s.hostPicks, s.guestPicks),
  };
}

function buildUnitSnapshots(
  tables: LoadedTables,
  poolById: Map<number, PresetGeneralView>,
  picks: readonly number[],
  placement: readonly DraftPlacementItem[],
  formationId: string,
  side: 'PLAYER' | 'ENEMY',
  idPrefix: string,
) {
  const effective: readonly DraftPlacementItem[] =
    placement.length === 3 ? placement : defaultDraftPlacement(picks);
  const units = effective.map((p) => {
    const entry = poolById.get(p.presetGeneralId);
    if (!entry) throw appError('INTERNAL_ERROR', `预设池缺少武将 ${p.presetGeneralId}`);
    const hero = tables.heroesById.get(entry.heroTemplateId);
    if (!hero) throw appError('INTERNAL_ERROR', `配置表缺少武将模板 ${entry.heroTemplateId}`);
    const stats = computeHeroStats({ hero, level: entry.level, star: entry.star });
    const base = createBattleUnitSnapshot({
      id: `${idPrefix}_${side === 'PLAYER' ? 'host' : 'guest'}_${p.slot}_${entry.id}`,
      side,
      slot: p.slot,
      hero,
      stats,
      tables,
      name: entry.name,
    });
    return applyFormationToBattleUnit(base, formationId || '1');
  });
  return units;
}

async function settleDraftBattleTx(
  tx: DbExecutor,
  tables: LoadedTables,
  seed: DraftSeed,
  presetPool: readonly PresetGeneralView[],
  s: DraftState,
  now: number,
): Promise<void> {
  if (s.hostReplayId && s.guestReplayId && s.status === 'FIGHT') return;
  const poolById = new Map<number, PresetGeneralView>(presetPool.map((p) => [p.id, p]));
  const hostUnits = buildUnitSnapshots(tables, poolById, s.hostPicks, s.hostPlace, s.hostFormationId, 'PLAYER', `draft_${s.id}`);
  const guestUnits = buildUnitSnapshots(tables, poolById, s.guestPicks, s.guestPlace, s.guestFormationId, 'ENEMY', `draft_${s.id}`);
  const report = simulateBattle({
    mode: 'PVP',
    seed: s.seed >>> 0,
    firstMover: (s.seed >>> 0) % 2 === 0 ? 'PLAYER' : 'ENEMY',
    maxRounds: 30,
    units: [...hostUnits, ...guestUnits],
  });
  const hostWon = report.summary.winnerSide === 'PLAYER';
  s.winnerSide = hostWon ? 'HOST' : 'GUEST';
  const winnerName = hostWon ? s.hostName : s.guestName;
  const loserName = hostWon ? s.guestName : s.hostName;
  const banner = seed.texts.winBanner.split('%s');
  const resultBanner = `${banner[0] ?? ''}${winnerName}${banner[1] ?? ''}${loserName}${banner.slice(2).join('')}`;
  s.reportJson = JSON.stringify({ banner: resultBanner });
  s.status = 'FIGHT';
  s.finishedAt = now;
  s.stageDeadlineMs = 0;

  const repos = createRepositories(tx);
  const hostReplayId = `dd_${s.id}_host`;
  const guestReplayId = `dd_${s.id}_guest`;
  const stageId = `draft_duel_${s.id}`;
  await repos.replays.create({
    id: hostReplayId,
    playerId: s.hostId,
    opponentId: s.guestId,
    mode: 'PVP',
    stageId,
    seed: s.seed >>> 0,
    won: hostWon,
    reportJson: JSON.stringify(report),
    rewardsJson: '[]',
    createdAt: now,
  });
  await repos.replays.create({
    id: guestReplayId,
    playerId: s.guestId,
    opponentId: s.hostId,
    mode: 'PVP',
    stageId,
    seed: s.seed >>> 0,
    won: !hostWon,
    reportJson: JSON.stringify(report),
    rewardsJson: '[]',
    createdAt: now,
  });
  s.hostReplayId = hostReplayId;
  s.guestReplayId = guestReplayId;
}

/** 超时托管推进：每个阶段按「上一截止时间 + 下一阶段时长」串联，使一次请求可跨越多个超时阶段。 */
async function advanceDraftSessionTx(
  tx: DbExecutor,
  tables: LoadedTables,
  seed: DraftSeed,
  presetPool: readonly PresetGeneralView[],
  s: DraftState,
  now: number,
): Promise<void> {
  let guard = 0;
  while (!isDraftTerminal(s.status) && s.stageDeadlineMs > 0 && now >= s.stageDeadlineMs && guard < 40) {
    guard += 1;
    const baseDeadline = s.stageDeadlineMs;
    if (s.status === 'INVITED') {
      s.status = 'CANCELED';
      s.cancelReason = seed.texts.canceled;
      s.stageDeadlineMs = 0;
      s.updatedAt = now;
      return;
    }
    if (s.status === 'SELECT_ORDER') {
      if (s.hostOrderWish === 0) s.hostOrderWish = 1;
      if (s.guestOrderWish === 0) s.guestOrderWish = 1;
      const resolved = resolveFirstSide({ hostWish: s.hostOrderWish, guestWish: s.guestOrderWish, seed: s.seed >>> 0 });
      s.firstSide = resolved.firstSide;
      s.diceHost = resolved.diceHost;
      s.diceGuest = resolved.diceGuest;
      s.status = 'PICK_HERO';
      s.pickStep = 0;
      s.stageDeadlineMs = baseDeadline + seed.timeouts.pickHeroTurnSec * 1000;
      continue;
    }
    if (s.status === 'PICK_HERO') {
      const used = new Set<number>([...s.hostPicks, ...s.guestPicks]);
      const available = presetPool.map((p) => p.id).filter((id) => !used.has(id)).sort((a, b) => a - b);
      const side = draftTurnSide(s.pickStep, s.firstSide as DraftSide);
      const own = side === 'HOST' ? s.hostPicks : s.guestPicks;
      const target = own.length < seed.pickCountPerPlayer ? autoPickPoolId(available, s.seed >>> 0, s.pickStep) : null;
      if (target !== null) {
        own.push(target);
      }
      s.pickStep += 1;
      if (s.pickStep >= 6) {
        s.status = 'PICK_FORMATION';
        s.stageDeadlineMs = baseDeadline + seed.timeouts.pickFormationSec * 1000;
      } else {
        s.stageDeadlineMs = baseDeadline + seed.timeouts.pickHeroTurnSec * 1000;
      }
      continue;
    }
    if (s.status === 'PICK_FORMATION') {
      if (!s.hostFormationId) s.hostFormationId = '1';
      if (!s.guestFormationId) s.guestFormationId = '1';
      s.status = 'SET_FORMATION';
      s.stageDeadlineMs = baseDeadline + seed.timeouts.setFormationSec * 1000;
      continue;
    }
    if (s.status === 'SET_FORMATION') {
      if (s.hostPlace.length !== 3) s.hostPlace = defaultDraftPlacement(s.hostPicks);
      if (s.guestPlace.length !== 3) s.guestPlace = defaultDraftPlacement(s.guestPicks);
      await settleDraftBattleTx(tx, tables, seed, presetPool, s, Math.min(now, baseDeadline));
      s.updatedAt = now;
      return;
    }
  }
  // 保底：若状态里存在非法残留，直接终结避免死循环
  if (!isDraftTerminal(s.status) && s.stageDeadlineMs === 0) {
    s.status = 'CANCELED';
    s.cancelReason = seed.texts.canceled;
  }
}

async function loadSessionRow(tx: DbExecutor, id: string): Promise<DraftState | null> {
  const t = getWave7DraftDuelTables().wave7DraftSessions;
  const rows = await tx.select().from(t).where(eq(t.id, id)).limit(1);
  return rows[0] ? parseState(rows[0]) : null;
}

function assertParticipant(s: DraftState, playerId: string): { isHost: boolean; side: DraftSide } {
  if (s.hostId === playerId) return { isHost: true, side: 'HOST' };
  if (s.guestId === playerId) return { isHost: false, side: 'GUEST' };
  throw appError('FORBIDDEN', '你不是本场校场夺帅的参与者');
}

function assertExpectedVersion(s: DraftState, expectedVersion?: number): void {
  if (expectedVersion !== undefined && expectedVersion !== s.version) {
    throw appError('CONFLICT', '对局状态已变化，请刷新后重试', { reason: 'VERSION_CONFLICT' });
  }
}

async function prepareContext(ctx: AppContext): Promise<{
  tables: LoadedTables;
  presetPool: PresetGeneralView[];
  seed: DraftSeed;
}> {
  await ensureWave7DraftDuelSchema(ctx.db);
  const tables: LoadedTables = ctx.tables;
  const seed = await loadDraftSeed(tables.dir);
  const socialSeed = await loadWp15SocialSeed(tables.dir);
  const presetPool = buildPresetPool(tables, socialSeed);
  return { tables, presetPool, seed };
}

/* -------------------- 查询 -------------------- */

export async function getDraftSession(
  ctx: AppContext,
  playerId: string,
  id: string,
  nowOverride?: number,
): Promise<DraftSessionResponse> {
  const { tables, presetPool, seed } = await prepareContext(ctx);
  const now = nowOverride ?? ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const s = await loadSessionRow(tx, id);
    if (!s) throw appError('NOT_FOUND', '对局不存在');
    assertParticipant(s, playerId);
    const beforeVersion = s.version;
    await advanceDraftSessionTx(tx, tables, seed, presetPool, s, now);
    if (s.version === beforeVersion && s.updatedAt !== now) {
      // 推进后写回（即使无推进也不改版本）
    }
    if (JSON.stringify(s) !== JSON.stringify(await loadSessionRow(tx, id))) {
      const prev = beforeVersion;
      const updated = await tx
        .update(getWave7DraftDuelTables().wave7DraftSessions)
        .set({ ...rowToPatch(s), updatedAt: now, version: prev + 1 })
        .where(and(eq(getWave7DraftDuelTables().wave7DraftSessions.id, s.id), eq(getWave7DraftDuelTables().wave7DraftSessions.version, prev)))
        .returning({ id: getWave7DraftDuelTables().wave7DraftSessions.id });
      if (updated.length === 0) throw appError('CONFLICT', '对局状态已变化，请刷新后重试', { reason: 'VERSION_CONFLICT' });
      s.version = prev + 1;
    }
    return { session: toSessionView(s, playerId, presetPool, now) };
  });
}

export async function getCurrentDraft(
  ctx: AppContext,
  playerId: string,
  nowOverride?: number,
): Promise<{ active: DraftSessionView | null; lastFinished: DraftSessionView | null }> {
  const { tables, presetPool, seed } = await prepareContext(ctx);
  const now = nowOverride ?? ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const t = getWave7DraftDuelTables().wave7DraftSessions;
    const involved = or(eq(t.hostId, playerId), eq(t.guestId, playerId));
    const activeRows = await tx
      .select()
      .from(t)
      .where(and(involved, eq(t.status, 'INVITED')))
      .orderBy(desc(t.updatedAt))
      .limit(5);
    // 查询全部非终态会话并推进（数量有限：每玩家同时最多一个活跃；历史已完成不受影响）
    const openRows = await tx
      .select()
      .from(t)
      .where(and(involved, or(eq(t.status, 'INVITED'), eq(t.status, 'SELECT_ORDER'), eq(t.status, 'PICK_HERO'), eq(t.status, 'PICK_FORMATION'), eq(t.status, 'SET_FORMATION'))))
      .orderBy(desc(t.updatedAt))
      .limit(5);
    void activeRows;
    let active: DraftState | null = null;
    for (const row of openRows) {
      const s = parseState(row);
      const prevVersion = s.version;
      await advanceDraftSessionTx(tx, tables, seed, presetPool, s, now);
      const changed =
        s.status !== row.status ||
        s.pickStep !== row.pickStep ||
        JSON.stringify(s.hostPicks) !== row.hostPicksJson ||
        JSON.stringify(s.guestPicks) !== row.guestPicksJson ||
        s.firstSide !== row.firstSide ||
        s.hostFormationId !== row.hostFormationId ||
        s.guestFormationId !== row.guestFormationId ||
        JSON.stringify(s.hostPlace) !== row.hostPlaceJson ||
        JSON.stringify(s.guestPlace) !== row.guestPlaceJson ||
        s.stageDeadlineMs !== row.stageDeadlineMs ||
        s.hostReplayId !== row.hostReplayId ||
        s.cancelReason !== row.cancelReason ||
        s.winnerSide !== row.winnerSide;
      if (changed) {
        await saveDraftStateCas(tx, s, prevVersion);
        s.updatedAt = now;
      }
      if (!isDraftTerminal(s.status) && !active) active = s;
    }
    const finishedRows = await tx
      .select()
      .from(t)
      .where(and(eq(t.status, 'FIGHT'), involved))
      .orderBy(desc(t.finishedAt), desc(t.updatedAt))
      .limit(1);
    const lastFinished = finishedRows[0] ? toSessionView(parseState(finishedRows[0]), playerId, presetPool, now) : null;
    return { active: active ? toSessionView(active, playerId, presetPool, now) : null, lastFinished };
  });
}

/* -------------------- 邀请 -------------------- */

export async function inviteDraftDuel(
  ctx: AppContext,
  inviterId: string,
  input: { requestId: string; name?: string; targetPlayerId?: string },
  options?: { isOnline?: (playerId: string) => boolean; isInPvpBattle?: (playerId: string) => boolean },
  nowOverride?: number,
): Promise<DraftInviteResponse> {
  const { tables, presetPool, seed } = await prepareContext(ctx);
  const now = nowOverride ?? ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const t = getWave7DraftDuelTables().wave7DraftSessions;
    // 先只读解析目标，再按 id 升序同时锁定邀请者与目标玩家行（固定顺序防死锁）
    let target: { id: string; name: string; level: number } | null = null;
    if (input.targetPlayerId) {
      const row = await repos.players.findById(input.targetPlayerId);
      if (row) target = { id: row.id, name: row.name, level: row.level };
    } else {
      const rows = await tx
        .select()
        .from(players)
        .where(eq(players.name, String(input.name ?? '').trim()))
        .limit(1);
      const row = rows[0];
      if (row) target = { id: row.id, name: row.name, level: row.level };
    }
    const lockIds = [...new Set([inviterId, ...(target && target.id !== inviterId ? [target.id] : [])])].sort();
    let inviter: Awaited<ReturnType<typeof repos.players.findByIdForUpdate>> = null;
    for (const pid of lockIds) {
      const row = await repos.players.findByIdForUpdate(pid);
      if (pid === inviterId) inviter = row;
      else target = row ? { id: row.id, name: row.name, level: row.level } : null;
    }
    if (!inviter) throw appError('NOT_FOUND', '玩家不存在');
    const existing = await tx
      .select()
      .from(t)
      .where(and(eq(t.hostId, inviterId), eq(t.requestId, input.requestId)))
      .limit(1);
    if (existing[0]) {
      const s = parseState(existing[0]);
      return {
        result: 1 as DraftInviteResult,
        minLvl: s.minLvl,
        duelId: s.id,
        message: '已发出邀请',
        session: toSessionView(s, inviterId, presetPool, now),
      };
    }

    // 推进邀请者与目标玩家的过期会话，避免过期邀请永久占位 BUSY
    const staleRows = await tx
      .select()
      .from(t)
      .where(or(eq(t.hostId, inviterId), eq(t.guestId, inviterId)))
      .orderBy(desc(t.updatedAt))
      .limit(10);
    for (const row of staleRows) {
      if (isDraftTerminal(row.status)) continue;
      const s = parseState(row);
      const prev = s.version;
      await advanceDraftSessionTx(tx, tables, seed, presetPool, s, now);
      if (s.status !== row.status || s.stageDeadlineMs !== row.stageDeadlineMs) {
        await saveDraftStateCas(tx, s, prev);
      }
    }

    const minLvl = seed.minPlayerLevel;
    if (inviter.level < minLvl) {
      return {
        result: 7 as DraftInviteResult,
        minLvl,
        duelId: null,
        message: formatOriginalText(seed.texts.underLevelSelf, minLvl),
        session: null,
      };
    }

    // target 已在加锁阶段解析并锁定
    if (!target) {
      return { result: 4 as DraftInviteResult, minLvl, duelId: null, message: '未找到该玩家，请确认昵称是否正确', session: null };
    }
    if (target.id === inviterId) {
      return { result: 4 as DraftInviteResult, minLvl, duelId: null, message: '不能邀请自己参与切磋', session: null };
    }
    if (target.level < minLvl) {
      return {
        result: 8 as DraftInviteResult,
        minLvl,
        duelId: null,
        message: formatOriginalText(seed.texts.underLevelOther, minLvl),
        session: null,
      };
    }
    if (await isDraftBlocked(repos, inviterId, target.id)) {
      return { result: 3 as DraftInviteResult, minLvl, duelId: null, message: '无法邀请该玩家（存在屏蔽或黑名单关系）', session: null };
    }
    const targetOpen = await tx
      .select()
      .from(t)
      .where(
        and(
          or(eq(t.hostId, target.id), eq(t.guestId, target.id)),
          or(eq(t.status, 'INVITED'), eq(t.status, 'SELECT_ORDER'), eq(t.status, 'PICK_HERO'), eq(t.status, 'PICK_FORMATION'), eq(t.status, 'SET_FORMATION')),
        ),
      )
      .limit(1);
    const inPvp = Boolean(options?.isInPvpBattle?.(target.id));
    if (targetOpen.length > 0 || inPvp) {
      return { result: 2 as DraftInviteResult, minLvl, duelId: null, message: seed.texts.busy, session: null };
    }
    const ownOpen = await tx
      .select()
      .from(t)
      .where(
        and(
          or(eq(t.hostId, inviterId), eq(t.guestId, inviterId)),
          or(eq(t.status, 'INVITED'), eq(t.status, 'SELECT_ORDER'), eq(t.status, 'PICK_HERO'), eq(t.status, 'PICK_FORMATION'), eq(t.status, 'SET_FORMATION')),
        ),
      )
      .limit(1);
    if (ownOpen.length > 0) {
      return { result: 2 as DraftInviteResult, minLvl, duelId: null, message: seed.texts.cannotStart, session: null };
    }
    if (seed.rejectOfflineInvite && options?.isOnline && !options.isOnline(target.id)) {
      return { result: 6 as DraftInviteResult, minLvl, duelId: null, message: seed.texts.offline, session: null };
    }

    const id = randomUUID();
    const row: Wave7DraftSessionRow = {
      id,
      requestId: input.requestId,
      hostId: inviterId,
      guestId: target.id,
      hostName: inviter.name,
      guestName: target.name,
      hostLevel: inviter.level,
      guestLevel: target.level,
      minLvl,
      status: 'INVITED',
      version: 1,
      pickStep: 0,
      firstSide: '',
      hostOrderWish: 0,
      guestOrderWish: 0,
      diceHost: 0,
      diceGuest: 0,
      hostPicksJson: '[]',
      guestPicksJson: '[]',
      hostFormationId: '',
      guestFormationId: '',
      hostPlaceJson: '[]',
      guestPlaceJson: '[]',
      stageDeadlineMs: now + seed.timeouts.inviteWaitSec * 1000,
      seed: (ctx.nextSeed() >>> 0) || 1,
      winnerSide: '',
      hostReplayId: '',
      guestReplayId: '',
      cancelReason: '',
      reportJson: '{}',
      createdAt: now,
      updatedAt: now,
      finishedAt: 0,
    };
    await tx.insert(t).values(row).onConflictDoNothing({ target: [t.hostId, t.requestId] });
    const afterRows = await tx
      .select()
      .from(t)
      .where(and(eq(t.hostId, inviterId), eq(t.requestId, input.requestId)))
      .limit(1);
    const stored = afterRows[0] ?? row;
    const s = parseState(stored);
    const created = stored.id === id;
    return {
      result: 1 as DraftInviteResult,
      minLvl: s.minLvl,
      duelId: s.id,
      message: created ? '邀请已发出，等待对方接受' : '已发出邀请',
      session: toSessionView(s, inviterId, presetPool, now),
    };
  });
}

/* -------------------- 动作 -------------------- */

interface DraftActionBase {
  requestId: string;
  expectedVersion?: number;
}

async function runDraftAction(
  ctx: AppContext,
  playerId: string,
  id: string,
  nowOverride: number | undefined,
  mutate: (
    s: DraftState,
    ctxInfo: {
      tables: LoadedTables;
      seed: DraftSeed;
      presetPool: PresetGeneralView[];
      playerId: string;
      now: number;
      tx: DbExecutor;
    },
  ) => Promise<void> | void,
): Promise<DraftSessionResponse> {
  const { tables, presetPool, seed } = await prepareContext(ctx);
  const now = nowOverride ?? ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const row = await loadSessionRow(tx, id);
    if (!row) throw appError('NOT_FOUND', '对局不存在');
    assertParticipant(row, playerId);
    const prev = row.version;
    await advanceDraftSessionTx(tx, tables, seed, presetPool, row, now);
    const mutated = await (async () => {
      return mutate(row, { tables, seed, presetPool, playerId, now, tx });
    })();
    void mutated;
    row.updatedAt = now;
    await saveDraftStateCas(tx, row, prev);
    return { session: toSessionView(row, playerId, presetPool, now) };
  });
}

export async function acceptDraft(
  ctx: AppContext,
  playerId: string,
  id: string,
  input: DraftActionBase,
  nowOverride?: number,
): Promise<DraftSessionResponse> {
  return runDraftAction(ctx, playerId, id, nowOverride, (s, { seed, now }) => {
    if (s.guestId !== playerId) throw appError('FORBIDDEN', '只有被邀请方可以接受邀请');
    assertExpectedVersion(s, input.expectedVersion);
    if (s.status !== 'INVITED') throw appError('CONFLICT', '当前状态无法接受邀请');
    s.status = 'SELECT_ORDER';
    s.stageDeadlineMs = now + seed.timeouts.selectOrderSec * 1000;
    // 接受邀请后，接受方此前已到期的过期邀请已被推进
  });
}

export async function cancelDraft(
  ctx: AppContext,
  playerId: string,
  id: string,
  input: DraftActionBase & { now?: number },
  nowOverride?: number,
): Promise<DraftSessionResponse> {
  const now = nowOverride ?? ctx.now();
  return runDraftAction(ctx, playerId, id, now, (s, info) => {
    assertExpectedVersion(s, input.expectedVersion);
    if (s.status === 'FIGHT') return; // 终态幂等返回
    if (s.status === 'CANCELED') return;
    s.status = 'CANCELED';
    const canceller = s.hostId === playerId ? s.hostName : s.guestName;
    s.cancelReason = `${canceller}取消了本次切磋`;
    s.stageDeadlineMs = 0;
    void info;
  });
}

export async function submitDraftOrder(
  ctx: AppContext,
  playerId: string,
  id: string,
  input: DraftActionBase & { order: 1 | 2 },
  nowOverride?: number,
): Promise<DraftSessionResponse> {
  const now = nowOverride ?? ctx.now();
  return runDraftAction(ctx, playerId, id, now, (s, info) => {
    assertExpectedVersion(s, input.expectedVersion);
    if (s.status !== 'SELECT_ORDER') throw appError('CONFLICT', '当前不在选择先后手阶段');
    if (s.hostId === playerId) s.hostOrderWish = input.order;
    else s.guestOrderWish = input.order;
    if (s.hostOrderWish !== 0 && s.guestOrderWish !== 0) {
      const r = resolveFirstSide({ hostWish: s.hostOrderWish, guestWish: s.guestOrderWish, seed: s.seed >>> 0 });
      s.firstSide = r.firstSide;
      s.diceHost = r.diceHost;
      s.diceGuest = r.diceGuest;
      s.status = 'PICK_HERO';
      s.pickStep = 0;
      s.stageDeadlineMs = now + info.seed.timeouts.pickHeroTurnSec * 1000;
    }
  });
}

export async function pickDraftHero(
  ctx: AppContext,
  playerId: string,
  id: string,
  input: DraftActionBase & { pickIndex: number },
  nowOverride?: number,
): Promise<DraftSessionResponse> {
  const now = nowOverride ?? ctx.now();
  return runDraftAction(ctx, playerId, id, now, (s, info) => {
    assertExpectedVersion(s, input.expectedVersion);
    if (s.status !== 'PICK_HERO') throw appError('CONFLICT', '当前不在选将阶段');
    const mySide: DraftSide = s.hostId === playerId ? 'HOST' : 'GUEST';
    const turnSide = draftTurnSide(s.pickStep, s.firstSide as DraftSide);
    if (turnSide !== mySide) throw appError('FORBIDDEN', '还没轮到您选将，请等待对方选择');
    if (!info.presetPool.some((p) => p.id === input.pickIndex)) {
      throw appError('NOT_FOUND', '所选武将不在将池中');
    }
    if (s.hostPicks.includes(input.pickIndex) || s.guestPicks.includes(input.pickIndex)) {
      throw appError('CONFLICT', '该武将已被选用，请从剩余武将中选择其他武将');
    }
    const own = mySide === 'HOST' ? s.hostPicks : s.guestPicks;
    if (own.length >= info.seed.pickCountPerPlayer) throw appError('CONFLICT', '您已选满 3 名武将');
    own.push(input.pickIndex);
    s.pickStep += 1;
    if (s.pickStep >= 6) {
      s.status = 'PICK_FORMATION';
      s.stageDeadlineMs = now + info.seed.timeouts.pickFormationSec * 1000;
    } else {
      s.stageDeadlineMs = now + info.seed.timeouts.pickHeroTurnSec * 1000;
    }
  });
}

export async function pickDraftFormation(
  ctx: AppContext,
  playerId: string,
  id: string,
  input: DraftActionBase & { formationId: string },
  nowOverride?: number,
): Promise<DraftSessionResponse> {
  const now = nowOverride ?? ctx.now();
  return runDraftAction(ctx, playerId, id, now, (s, info) => {
    assertExpectedVersion(s, input.expectedVersion);
    if (s.status !== 'PICK_FORMATION') throw appError('CONFLICT', '当前不在选择阵型阶段');
    if (s.hostId === playerId) s.hostFormationId = input.formationId;
    else s.guestFormationId = input.formationId;
    if (s.hostFormationId && s.guestFormationId) {
      s.status = 'SET_FORMATION';
      s.stageDeadlineMs = now + info.seed.timeouts.setFormationSec * 1000;
    }
  });
}

export async function placeDraftFormation(
  ctx: AppContext,
  playerId: string,
  id: string,
  input: DraftActionBase & { assignments: DraftPlacementItem[] },
  nowOverride?: number,
): Promise<DraftSessionResponse> {
  const now = nowOverride ?? ctx.now();
  return runDraftAction(ctx, playerId, id, now, async (s, info) => {
    assertExpectedVersion(s, input.expectedVersion);
    if (s.status !== 'SET_FORMATION') throw appError('CONFLICT', '当前不在布阵阶段');
    const isHost = s.hostId === playerId;
    const myPlace = isHost ? s.hostPlace : s.guestPlace;
    const oppPlace = isHost ? s.guestPlace : s.hostPlace;
    if (oppPlace.length === 3 && myPlace.length === 3) {
      throw appError('CONFLICT', '对方已完成布阵，对局即将开始');
    }
    const ownPicks = isHost ? s.hostPicks : s.guestPicks;
    const check = validateDraftPlacement(input.assignments, ownPicks);
    if (!check.ok) throw appError('VALIDATION_ERROR', check.message);
    const normalized: DraftPlacementItem[] = input.assignments.map((a) => ({
      presetGeneralId: a.presetGeneralId,
      slot: a.slot,
    }));
    if (isHost) s.hostPlace = normalized;
    else s.guestPlace = normalized;
    if (s.hostPlace.length === 3 && s.guestPlace.length === 3) {
      await settleDraftBattleTx(info.tx, info.tables, info.seed, info.presetPool, s, now);
    }
  });
}
