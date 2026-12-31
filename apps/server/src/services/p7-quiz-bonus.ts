/**
 * F-12 科举答题结算奖励权威服务端逻辑。
 *
 * 严格遵循 D-F12 第二轮拍板：
 * - 分数映射名次（100% -> 1，70%..99% -> 4，其余 -> 11），不做排行榜；
 * - 单次领取 rate=0：三箱同奖（1×），pick（0/1/2）仅审计记录；
 * - VIP≥3 全领 rate=1：先校验 VIP 与元宝余额，原子置 claimed，再复用
 *   chargeGoldIdempotent（写 player_consume_ledger）扣 50 元宝，
 *   并复用 applyRewardsWithLedger（写 reward_ledger + addPlayerReputation）发 3× 档位奖；
 * - 同一轮重复调用与并发双发均严格幂等，最多扣费一次、发奖一次。
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import {
  QUIZ_ROUND_SIZE,
  QUIZ_TAKE_ALL_COST,
  QUIZ_TAKE_ALL_MIN_VIP,
  QUIZ_TAKE_ALL_TIP,
  QuizBonusRowSchema,
  computeQuizBonusPayout,
  resolveQuizScoreRank,
  type QuizBonusLifecycle,
  type QuizBonusRequest,
  type QuizBonusResponse,
  type QuizBonusRow,
  type QuizStateResponse,
  type Reward,
} from '@js/shared';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import { p9QuizSession, players, type P9QuizSessionRow } from '../db/schema.js';
import { appError } from '../lib/errors.js';
import { settlePlayerState, utcDateString } from './player-state.js';
import { applyRewardsWithLedger } from './rewards.js';
import { chargeGoldIdempotent } from './wave7-rewards.js';

const QuizBonusFileSchema = z.array(QuizBonusRowSchema).min(1);
const quizBonusCache = new Map<string, Promise<QuizBonusRow[]>>();

async function resolveBonusSeedPath(tablesDir: string): Promise<string> {
  const candidates = [
    path.join(tablesDir, 'quiz-bonus.json'),
    path.resolve(SERVER_ROOT, '../../data/tables/seed/quiz-bonus.json'),
  ];
  for (const candidate of candidates) {
    try {
      await readFile(candidate, 'utf8');
      return candidate;
    } catch {
      // 继续尝试下一个候选路径
    }
  }
  throw appError('INTERNAL_ERROR', '未找到配置表 quiz-bonus.json');
}

export async function loadQuizBonusRows(tablesDir: string): Promise<QuizBonusRow[]> {
  let pending = quizBonusCache.get(tablesDir);
  if (!pending) {
    pending = (async () => {
      const filePath = await resolveBonusSeedPath(tablesDir);
      const raw = JSON.parse(await readFile(filePath, 'utf8')) as unknown;
      return QuizBonusFileSchema.parse(raw);
    })().catch((err: unknown) => {
      quizBonusCache.delete(tablesDir);
      throw err;
    });
    quizBonusCache.set(tablesDir, pending);
  }
  return pending;
}

function normalizeLifecycle(raw: string): QuizBonusLifecycle {
  if (raw === 'in_progress' || raw === 'pending' || raw === 'claimed') return raw;
  return 'idle';
}

function normalizePick(raw: number | null): 0 | 1 | 2 | null {
  if (raw === 0 || raw === 1 || raw === 2) return raw;
  return null;
}

function normalizeRate(raw: number | null): 0 | 1 | null {
  if (raw === 0 || raw === 1) return raw;
  return null;
}

function payoutToRewards(
  rows: readonly QuizBonusRow[],
  scoreRank: number,
  rate: 0 | 1,
): { payout: ReturnType<typeof computeQuizBonusPayout>; rewards: Reward[] } {
  const payout = computeQuizBonusPayout(rows, scoreRank, rate);
  const rewards: Reward[] = payout.map((item) =>
    item.type === 'COPPER'
      ? { type: 'COPPER', amount: item.param1 }
      : { type: 'CURRENCY', currencyId: 'reputation', amount: item.param1 },
  );
  return { payout, rewards };
}

/** 在事务内创建新一轮科举正式结算会话（调用方须已锁玩家行串行化）。 */
export async function createQuizSessionRoundInTx(
  tx: DbExecutor,
  playerId: string,
  dateKey: string,
  totalQuestions: number,
  now: number,
): Promise<P9QuizSessionRow> {
  const roundId = `qround_${randomUUID()}`;
  const row: P9QuizSessionRow = {
    id: `qses_${randomUUID()}`,
    playerId,
    dateKey,
    roundId,
    totalQuestions,
    answeredCount: 0,
    correctCount: 0,
    scoreRank: null,
    bonusState: 'in_progress',
    bonusPick: null,
    bonusRate: null,
    claimedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await tx.insert(p9QuizSession).values(row);
  return row;
}

/**
 * 在事务内查询开局时需优先复用的会话（调用方须已锁玩家行）：
 * - pending（不限 dateKey，防止跨 UTC 零点后跳过待领宝箱）
 * - 当日 in_progress（换题复用原轮次，严禁重置进度洗分）
 * - 当日 claimed（每日最多 1 轮正式结算，不可再开第二轮领奖）
 */
export async function findQuizRoundStateInTx(
  tx: DbExecutor,
  playerId: string,
  dateKey: string,
): Promise<{
  pending: P9QuizSessionRow | null;
  inProgress: P9QuizSessionRow | null;
  claimedToday: P9QuizSessionRow | null;
}> {
  const pendingRows = await tx
    .select()
    .from(p9QuizSession)
    .where(and(eq(p9QuizSession.playerId, playerId), eq(p9QuizSession.bonusState, 'pending')))
    .orderBy(desc(p9QuizSession.updatedAt))
    .limit(1);
  const inProgressRows = await tx
    .select()
    .from(p9QuizSession)
    .where(
      and(
        eq(p9QuizSession.playerId, playerId),
        eq(p9QuizSession.dateKey, dateKey),
        eq(p9QuizSession.bonusState, 'in_progress'),
      ),
    )
    .orderBy(desc(p9QuizSession.updatedAt))
    .limit(1);
  const claimedRows = await tx
    .select()
    .from(p9QuizSession)
    .where(
      and(
        eq(p9QuizSession.playerId, playerId),
        eq(p9QuizSession.dateKey, dateKey),
        eq(p9QuizSession.bonusState, 'claimed'),
      ),
    )
    .orderBy(desc(p9QuizSession.updatedAt))
    .limit(1);
  return {
    pending: pendingRows[0] ?? null,
    inProgress: inProgressRows[0] ?? null,
    claimedToday: claimedRows[0] ?? null,
  };
}

/** 在答题事务内校验显式传入的 roundId 是否存在且处于可作答态（调用方须已锁玩家行）。 */
export async function assertQuizRoundAnswerableInTx(
  tx: DbExecutor,
  playerId: string,
  roundId: string,
): Promise<void> {
  const rows = await tx
    .select({
      roundId: p9QuizSession.roundId,
      bonusState: p9QuizSession.bonusState,
      answeredCount: p9QuizSession.answeredCount,
      totalQuestions: p9QuizSession.totalQuestions,
    })
    .from(p9QuizSession)
    .where(and(eq(p9QuizSession.playerId, playerId), eq(p9QuizSession.roundId, roundId)))
    .limit(1);
  const session = rows[0];
  if (!session) {
    throw appError('NOT_FOUND', `科举轮次不存在：${roundId}`);
  }
  if (session.bonusState !== 'in_progress' || session.answeredCount >= session.totalQuestions) {
    throw appError('CONFLICT', '本轮答题已结束，请先领取结算宝箱或开启练习');
  }
}

export interface QuizSessionAdvanceResult {
  roundId: string | null;
  totalQuestions: number | undefined;
  answeredCount: number | undefined;
  correctCount: number | undefined;
  scoreRank: number | null | undefined;
  bonusState: QuizBonusLifecycle | undefined;
  bonusPending: boolean | undefined;
  tierBonus: ReturnType<typeof computeQuizBonusPayout> | undefined;
}

/** 在答题写事务内推进对应轮次进度；答满本轮时同步计算名次并置 pending。 */
export async function advanceQuizSessionInTx(
  tx: DbExecutor,
  playerId: string,
  dateKey: string,
  explicitRoundId: string | undefined,
  correct: boolean,
  now: number,
  bonusRows: readonly QuizBonusRow[],
): Promise<QuizSessionAdvanceResult> {
  let session: P9QuizSessionRow | undefined;
  if (explicitRoundId) {
    const found = await tx
      .select()
      .from(p9QuizSession)
      .where(and(eq(p9QuizSession.playerId, playerId), eq(p9QuizSession.roundId, explicitRoundId)))
      .limit(1);
    session = found[0];
    if (!session) {
      throw appError('NOT_FOUND', `科举轮次不存在：${explicitRoundId}`);
    }
    if (session.bonusState !== 'in_progress' || session.answeredCount >= session.totalQuestions) {
      throw appError('CONFLICT', '本轮答题已结束，请先领取结算宝箱或重新抽题');
    }
  } else {
    // 兼容未传 roundId 的旧调用：挂载到当日最新进行中会话，无活跃会话时不影响单题发奖
    const found = await tx
      .select()
      .from(p9QuizSession)
      .where(
        and(
          eq(p9QuizSession.playerId, playerId),
          eq(p9QuizSession.dateKey, dateKey),
          eq(p9QuizSession.bonusState, 'in_progress'),
        ),
      )
      .orderBy(desc(p9QuizSession.updatedAt))
      .limit(1);
    session = found[0];
    if (!session) {
      return {
        roundId: null,
        totalQuestions: undefined,
        answeredCount: undefined,
        correctCount: undefined,
        scoreRank: undefined,
        bonusState: undefined,
        bonusPending: undefined,
        tierBonus: undefined,
      };
    }
  }

  const nextAnswered = session.answeredCount + 1;
  const nextCorrect = session.correctCount + (correct ? 1 : 0);
  const finished = nextAnswered >= session.totalQuestions;
  const scoreRank = finished ? resolveQuizScoreRank(nextCorrect, session.totalQuestions) : null;
  const bonusState: QuizBonusLifecycle = finished ? 'pending' : 'in_progress';

  const updated = await tx
    .update(p9QuizSession)
    .set({
      answeredCount: nextAnswered,
      correctCount: nextCorrect,
      scoreRank,
      bonusState,
      updatedAt: now,
    })
    .where(
      and(
        eq(p9QuizSession.id, session.id),
        eq(p9QuizSession.bonusState, 'in_progress'),
        eq(p9QuizSession.answeredCount, session.answeredCount),
      ),
    )
    .returning({ id: p9QuizSession.id });
  if (updated.length === 0) {
    throw appError('CONFLICT', '本轮答题状态已变更，请重试');
  }

  return {
    roundId: session.roundId,
    totalQuestions: session.totalQuestions,
    answeredCount: nextAnswered,
    correctCount: nextCorrect,
    scoreRank,
    bonusState,
    bonusPending: finished,
    tierBonus: scoreRank !== null ? computeQuizBonusPayout(bonusRows, scoreRank, 0) : [],
  };
}

/**
 * 只读投影：返回当前/最近科举结算轮次状态。
 * 严禁开写事务、严禁锁行、严禁隐式建行。
 */
export async function getQuizStateReadOnly(
  ctx: AppContext,
  playerId: string,
  explicitRoundId?: string,
): Promise<QuizStateResponse> {
  const now = ctx.now();
  const dateKey = utcDateString(now);
  const [bonusRows, playerRows] = await Promise.all([
    loadQuizBonusRows(ctx.tables.dir),
    ctx.db.db
      .select({ vipLevel: players.vipLevel })
      .from(players)
      .where(eq(players.id, playerId))
      .limit(1),
  ]);
  const vipLevel = Number(playerRows[0]?.vipLevel ?? 0);
  const canTakeAll = vipLevel >= QUIZ_TAKE_ALL_MIN_VIP;

  const claimedTodayRows = await ctx.db.db
    .select({ id: p9QuizSession.id })
    .from(p9QuizSession)
    .where(
      and(
        eq(p9QuizSession.playerId, playerId),
        eq(p9QuizSession.dateKey, dateKey),
        eq(p9QuizSession.bonusState, 'claimed'),
      ),
    )
    .limit(1);
  const dailyBonusClaimed = claimedTodayRows.length > 0;

  let session: P9QuizSessionRow | undefined;
  if (explicitRoundId) {
    const found = await ctx.db.db
      .select()
      .from(p9QuizSession)
      .where(and(eq(p9QuizSession.playerId, playerId), eq(p9QuizSession.roundId, explicitRoundId)))
      .limit(1);
    session = found[0];
  } else {
    // 优先级：任意日期的待领结算宝箱（防止跨 UTC 零点被隐藏） > 当日进行中 > 当日最近已领
    const pendingFound = await ctx.db.db
      .select()
      .from(p9QuizSession)
      .where(and(eq(p9QuizSession.playerId, playerId), eq(p9QuizSession.bonusState, 'pending')))
      .orderBy(desc(p9QuizSession.updatedAt))
      .limit(1);
    session = pendingFound[0];

    if (!session) {
      for (const targetState of ['in_progress', 'claimed'] as const) {
        const found = await ctx.db.db
          .select()
          .from(p9QuizSession)
          .where(
            and(
              eq(p9QuizSession.playerId, playerId),
              eq(p9QuizSession.dateKey, dateKey),
              eq(p9QuizSession.bonusState, targetState),
            ),
          )
          .orderBy(desc(p9QuizSession.updatedAt))
          .limit(1);
        if (found[0]) {
          session = found[0];
          break;
        }
      }
    }
  }

  if (!session) {
    return {
      roundId: null,
      totalQuestions: 0,
      answeredCount: 0,
      correctCount: 0,
      scoreRank: null,
      bonusState: 'idle',
      tierBonus: [],
      bonusPending: false,
      bonusClaimed: false,
      bonusPick: null,
      bonusRate: null,
      vipLevel,
      canTakeAll,
      takeAllCost: QUIZ_TAKE_ALL_COST,
      takeAllMinVip: QUIZ_TAKE_ALL_MIN_VIP,
      takeAllTip: QUIZ_TAKE_ALL_TIP,
      dailyBonusClaimed,
      roundSize: QUIZ_ROUND_SIZE,
    };
  }

  const lifecycle = normalizeLifecycle(session.bonusState);
  const scoreRank = session.scoreRank !== null ? Number(session.scoreRank) : null;
  const tierBonus =
    scoreRank !== null ? computeQuizBonusPayout(bonusRows, scoreRank, 0) : [];

  return {
    roundId: session.roundId,
    totalQuestions: Number(session.totalQuestions),
    answeredCount: Number(session.answeredCount),
    correctCount: Number(session.correctCount),
    scoreRank,
    bonusState: lifecycle,
    tierBonus,
    bonusPending: lifecycle === 'pending',
    bonusClaimed: lifecycle === 'claimed',
    bonusPick: normalizePick(session.bonusPick),
    bonusRate: normalizeRate(session.bonusRate),
    vipLevel,
    canTakeAll,
    takeAllCost: QUIZ_TAKE_ALL_COST,
    takeAllMinVip: QUIZ_TAKE_ALL_MIN_VIP,
    takeAllTip: QUIZ_TAKE_ALL_TIP,
    dailyBonusClaimed,
    roundSize: QUIZ_ROUND_SIZE,
  };
}

/**
 * 领取科举结算宝箱（支持 rate=0 单领与 rate=1 VIP3 全领）。
 * 并发与重复调用均严格幂等：不会重复扣元宝，也不会重复发铜钱或声望。
 */
export async function claimQuizBonus(
  ctx: AppContext,
  playerId: string,
  input: QuizBonusRequest,
): Promise<QuizBonusResponse> {
  const now = ctx.now();
  const bonusRows = await loadQuizBonusRows(ctx.tables.dir);

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    // 先锁玩家行，保证同一玩家并发请求在 SQLite 与 PG 下严格串行
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const found = await tx
      .select()
      .from(p9QuizSession)
      .where(and(eq(p9QuizSession.playerId, playerId), eq(p9QuizSession.roundId, input.roundId)))
      .limit(1);
    const session = found[0];
    if (!session) {
      throw appError('QUIZ_BONUS_NOT_PENDING', '未找到可领取的科举结算轮次');
    }

    const buildClaimedResponse = async (row: P9QuizSessionRow): Promise<QuizBonusResponse> => {
      const savedRate = normalizeRate(row.bonusRate) ?? 0;
      const savedRank = Number(row.scoreRank ?? 11);
      const savedPayout = computeQuizBonusPayout(bonusRows, savedRank, savedRate);
      const playerState = await settlePlayerState(repos, ctx.tables, playerId, now);
      return {
        roundId: row.roundId,
        rate: savedRate,
        pick: normalizePick(row.bonusPick),
        cost: savedRate === 1 ? QUIZ_TAKE_ALL_COST : 0,
        scoreRank: savedRank,
        bonus: savedPayout,
        alreadyClaimed: true,
        playerState,
      };
    };

    if (session.bonusState === 'claimed') {
      return buildClaimedResponse(session);
    }
    if (session.bonusState !== 'pending' || session.scoreRank === null) {
      throw appError('QUIZ_BONUS_NOT_PENDING', '本轮答题尚未完成，暂不可领取宝箱');
    }

    const cost = input.rate === 1 ? QUIZ_TAKE_ALL_COST : 0;
    if (input.rate === 1) {
      if (player.vipLevel < QUIZ_TAKE_ALL_MIN_VIP) {
        throw appError(
          'QUIZ_BONUS_VIP_REQUIRED',
          `VIP${QUIZ_TAKE_ALL_MIN_VIP} 及以上才可领取全部宝箱`,
          { requiredVip: QUIZ_TAKE_ALL_MIN_VIP, currentVip: player.vipLevel },
        );
      }
      if (player.gold < QUIZ_TAKE_ALL_COST) {
        throw appError(
          'QUIZ_BONUS_COST_NOT_ENOUGH',
          `元宝不足，需要 ${QUIZ_TAKE_ALL_COST} 元宝（当前 ${player.gold}）`,
          { required: QUIZ_TAKE_ALL_COST, current: player.gold },
        );
      }
    }

    const pickValue: 0 | 1 | 2 = input.pick ?? 0;
    // 原子条件更新 pending -> claimed，双保险防止并发双领
    const updated = await tx
      .update(p9QuizSession)
      .set({
        bonusState: 'claimed',
        bonusPick: pickValue,
        bonusRate: input.rate,
        claimedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(p9QuizSession.playerId, playerId),
          eq(p9QuizSession.roundId, input.roundId),
          eq(p9QuizSession.bonusState, 'pending'),
        ),
      )
      .returning({ id: p9QuizSession.id });

    if (updated.length === 0) {
      const reloaded = await tx
        .select()
        .from(p9QuizSession)
        .where(and(eq(p9QuizSession.playerId, playerId), eq(p9QuizSession.roundId, input.roundId)))
        .limit(1);
      if (reloaded[0]?.bonusState === 'claimed') {
        return buildClaimedResponse(reloaded[0]);
      }
      throw appError('QUIZ_BONUS_NOT_PENDING', '本轮答题尚未完成，暂不可领取宝箱');
    }

    if (cost > 0) {
      const chargeStatus = await chargeGoldIdempotent(
        repos,
        playerId,
        cost,
        'quiz_bonus_all',
        input.roundId,
        `quiz_bonus_all:${input.roundId}`,
        now,
      );
      if (chargeStatus === 'duplicate') {
        // 正常重复领奖已在前序分支走幂等 HTTP 200 alreadyClaimed=true；
        // 此处仅在极端账本键冲突时抛 409 触发整事务回滚，严禁吞掉异常误发奖。
        throw appError('QUIZ_BONUS_ALREADY_CLAIMED', '本轮宝箱奖励已领取，请勿重复操作');
      }
    }

    const scoreRank = Number(session.scoreRank);
    const { payout, rewards } = payoutToRewards(bonusRows, scoreRank, input.rate);
    if (rewards.length > 0) {
      await applyRewardsWithLedger(repos, ctx.tables, playerId, rewards, now, {
        sourceType: 'quiz_bonus',
        sourceId: input.roundId,
        idempotencyKey: `quiz_bonus:${input.roundId}`,
      });
    }

    const playerState = await settlePlayerState(repos, ctx.tables, playerId, now);
    return {
      roundId: input.roundId,
      rate: input.rate,
      pick: pickValue,
      cost,
      scoreRank,
      bonus: payout,
      alreadyClaimed: false,
      playerState,
    };
  });
}
