/**
 * Phase 7.5：原版「科举答题」（500 题库）与「洞天福地（14 境）/ 皇陵探宝（23 冢）」权威服务端路由。
 * F-12 增量与 2026-12-31 独立审计修复：
 * - GET /p7/quiz/questions：100% 纯只读（绝不建轮次、绝不写库），排除当日已作答题目；
 * - POST /p7/quiz/round：显式开局/续局，服务端权威锁定每轮 10 题且每日最多 1 轮正式结算，
 *   待领宝箱（含跨 UTC 零点）禁止跳过，进行中换题复用同一 roundId 且不重置进度，
 *   当日已领满或剩余题额不足 10 题时降级为练习抽题（roundId = null）；
 * - POST /p7/quiz/answer：单事务先锁玩家行（无论对错），原子校验轮次/日上限/排重并推进会话，
 *   任意校验失败整笔事务回滚，杜绝吞题额、TOCTOU 越界与并发丢更新。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  QUIZ_DAILY_LIMIT,
  QUIZ_ROUND_SIZE,
  QuizAnswerRequestSchema,
  QuizBonusRequestSchema,
  type QuizRoundResponse,
} from '@js/shared';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { DatabaseHandle, DbExecutor } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import { getAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import { settlePlayerState, utcDateString } from '../services/player-state.js';
import {
  advanceQuizSessionInTx,
  assertQuizRoundAnswerableInTx,
  claimQuizBonus,
  createQuizSessionRoundInTx,
  findQuizRoundStateInTx,
  getQuizStateReadOnly,
  loadQuizBonusRows,
} from '../services/p7-quiz-bonus.js';
import { recordQuestEvent } from '../services/quests.js';

interface QuizOption {
  aid: number;
  text: string;
}

interface QuizQuestion {
  id: string;
  origId: number;
  difficulty: number;
  question: string;
  options: QuizOption[];
  correctAid: number;
  rewardCopper: number;
  rewardSpirit: number;
}

interface DongtianGraveCatalog {
  dongtians: unknown[];
  graves: unknown[];
}

interface RawTxExecutor {
  execute?: (query: SQL) => Promise<{
    rows: Record<string, unknown>[];
    rowCount?: number | null;
    rowsAffected?: number;
  }>;
  all?: (query: SQL) => Promise<Record<string, unknown>[]>;
  run?: (query: SQL) => Promise<{ rows?: Record<string, unknown>[]; rowsAffected?: number }>;
}

const QuizQuestionsQuerySchema = z.object({
  count: z.coerce.number().int().min(1).max(20).optional().default(5),
});

const QuizStateQuerySchema = z.object({
  roundId: z.string().min(1).max(96).optional(),
});

const quizCache = new Map<string, Promise<{ all: QuizQuestion[]; byId: Map<string, QuizQuestion> }>>();
const dgCache = new Map<string, Promise<DongtianGraveCatalog>>();
const quizTableEnsurePromises = new WeakMap<DatabaseHandle, Promise<void>>();
const MISSING_TABLE_SQL_STATES = new Set(['42P01']);
const DDL_RACE_SQL_STATES = new Set(['23505', '42P07']);

function hasSqlState(err: unknown, codes: ReadonlySet<string>): boolean {
  const visited = new Set<unknown>();
  let current: unknown = err;
  while (current && !visited.has(current)) {
    visited.add(current);
    const e = current as { code?: unknown; cause?: unknown };
    if (typeof e.code === 'string' && codes.has(e.code)) return true;
    current = e.cause;
  }
  return false;
}

async function ensureQuizDailyTable(db: DatabaseHandle): Promise<void> {
  const existing = quizTableEnsurePromises.get(db);
  if (existing) return existing;

  const intType = db.dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  const promise = db
    .serializeWrite(async () => {
      try {
        await db.client.execute({
          sql: `
            CREATE TABLE IF NOT EXISTS p7_quiz_daily_answers (
              player_id TEXT NOT NULL,
              date_key TEXT NOT NULL,
              question_id TEXT NOT NULL,
              answered_at ${intType} NOT NULL,
              PRIMARY KEY (player_id, date_key, question_id)
            )
          `,
          args: [],
        });
      } catch (err) {
        if (!hasSqlState(err, DDL_RACE_SQL_STATES)) throw err;
        // PG 多连接/多实例并发冷建表可能抛出 pg_type 23505/42P07，确认表已就绪即可放行
        await db.client.execute({
          sql: 'SELECT 1 FROM p7_quiz_daily_answers LIMIT 0',
          args: [],
        });
      }
    })
    .catch((err: unknown) => {
      quizTableEnsurePromises.delete(db);
      throw err;
    });

  quizTableEnsurePromises.set(db, promise);
  return promise;
}

function isMissingDailyTableError(err: unknown): boolean {
  if (hasSqlState(err, MISSING_TABLE_SQL_STATES)) return true;
  const visited = new Set<unknown>();
  let current: unknown = err;
  while (current && !visited.has(current)) {
    visited.add(current);
    const e = current as { message?: unknown; cause?: unknown };
    const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
    if (msg.includes('no such table') && msg.includes('p7_quiz_daily_answers')) return true;
    if (msg.includes('does not exist') && msg.includes('p7_quiz_daily_answers')) return true;
    current = e.cause;
  }
  return false;
}

async function readDailyAnsweredIdsReadOnly(
  db: DatabaseHandle,
  playerId: string,
  dateKey: string,
): Promise<Set<string>> {
  try {
    const res = await db.client.execute({
      sql: 'SELECT question_id FROM p7_quiz_daily_answers WHERE player_id = ? AND date_key = ?',
      args: [playerId, dateKey],
    });
    const ids = new Set<string>();
    for (const row of res.rows) {
      const id = row?.question_id;
      if (typeof id === 'string' && id.length > 0) ids.add(id);
    }
    return ids;
  } catch (err) {
    if (isMissingDailyTableError(err)) return new Set();
    throw err;
  }
}

async function readDailyAnsweredIdsInTx(
  tx: DbExecutor,
  playerId: string,
  dateKey: string,
): Promise<Set<string>> {
  const rawExec = tx as unknown as RawTxExecutor;
  const query = sql`SELECT question_id FROM p7_quiz_daily_answers WHERE player_id = ${playerId} AND date_key = ${dateKey}`;
  const rows =
    typeof rawExec.execute === 'function'
      ? (await rawExec.execute(query)).rows
      : typeof rawExec.all === 'function'
        ? await rawExec.all(query)
        : (await rawExec.run!(query)).rows ?? [];
  const ids = new Set<string>();
  for (const row of rows) {
    const id = row?.question_id;
    if (typeof id === 'string' && id.length > 0) ids.add(id);
  }
  return ids;
}

async function insertDailyAnswerInTx(
  tx: DbExecutor,
  playerId: string,
  dateKey: string,
  questionId: string,
  answeredAt: number,
): Promise<number> {
  const rawExec = tx as unknown as RawTxExecutor;
  const query = sql`
    INSERT INTO p7_quiz_daily_answers (player_id, date_key, question_id, answered_at)
    VALUES (${playerId}, ${dateKey}, ${questionId}, ${answeredAt})
    ON CONFLICT (player_id, date_key, question_id) DO NOTHING
  `;
  if (typeof rawExec.execute === 'function') {
    const res = await rawExec.execute(query);
    return Number(res.rowCount ?? res.rowsAffected ?? 0);
  }
  const res = await rawExec.run!(query);
  return Number(res.rowsAffected ?? 0);
}

function pickUnansweredQuestions(
  all: readonly QuizQuestion[],
  excludedIds: ReadonlySet<string>,
  count: number,
) {
  if (count <= 0) return [];
  const pool = all.filter((q) => !excludedIds.has(q.id));
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
  }
  return pool.slice(0, count).map((q) => ({
    id: q.id,
    difficulty: q.difficulty,
    question: q.question,
    options: q.options,
    rewardCopper: q.rewardCopper,
    rewardSpirit: q.rewardSpirit,
  }));
}

async function resolveSeedPath(tablesDir: string, filename: string): Promise<string> {
  const candidates = [
    path.join(tablesDir, filename),
    path.resolve(SERVER_ROOT, '../../data/tables/seed', filename),
  ];
  for (const p of candidates) {
    try {
      await readFile(p, 'utf8');
      return p;
    } catch {
      // try next
    }
  }
  throw appError('INTERNAL_ERROR', `未找到配置表 ${filename}`);
}

async function getQuizBank(tablesDir: string) {
  let promise = quizCache.get(tablesDir);
  if (!promise) {
    promise = (async () => {
      const p = await resolveSeedPath(tablesDir, 'p7-quiz.json');
      const all = JSON.parse(await readFile(p, 'utf8')) as QuizQuestion[];
      const byId = new Map<string, QuizQuestion>();
      for (const q of all) byId.set(q.id, q);
      return { all, byId };
    })().catch((err: unknown) => {
      quizCache.delete(tablesDir);
      throw err;
    });
    quizCache.set(tablesDir, promise);
  }
  return promise;
}

async function getDongtianGrave(tablesDir: string) {
  let promise = dgCache.get(tablesDir);
  if (!promise) {
    promise = (async () => {
      const p = await resolveSeedPath(tablesDir, 'p7-dongtian-grave.json');
      return JSON.parse(await readFile(p, 'utf8')) as DongtianGraveCatalog;
    })().catch((err: unknown) => {
      dgCache.delete(tablesDir);
      throw err;
    });
    dgCache.set(tablesDir, promise);
  }
  return promise;
}

export const p7QuizRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const adventureAuth = requireAuthAndUnlock(ctx, 'adventure');

  /** 纯只读抽题接口：不建轮次、不写库，并排除当日已作答题目。 */
  app.get('/p7/quiz/questions', { preHandler: adventureAuth }, async (request) => {
    const auth = getAuth(request);
    const query = parseInput(QuizQuestionsQuerySchema, request.query ?? {});
    const dateKey = utcDateString(ctx.now());
    const [bank, answeredIds] = await Promise.all([
      getQuizBank(ctx.tables.dir),
      readDailyAnsweredIdsReadOnly(ctx.db, auth.playerId, dateKey),
    ]);
    const picked = pickUnansweredQuestions(bank.all, answeredIds, query.count);
    return { totalBank: bank.all.length, questions: picked };
  });

  /** 显式开启/续接正式 10 题科举结算轮次（每日最多 1 轮正式结算，忽略客户端任意题量参数）。 */
  app.post('/p7/quiz/round', { preHandler: adventureAuth }, async (request): Promise<QuizRoundResponse> => {
    const auth = getAuth(request);
    const now = ctx.now();
    const dateKey = utcDateString(now);
    await ensureQuizDailyTable(ctx.db);
    const bank = await getQuizBank(ctx.tables.dir);

    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const player = await repos.players.findByIdForUpdate(auth.playerId);
      if (!player) throw appError('NOT_FOUND', '玩家不存在');

      const answeredIds = await readDailyAnsweredIdsInTx(tx, auth.playerId, dateKey);
      const dailyAnswered = answeredIds.size;
      const remainingDaily = Math.max(0, QUIZ_DAILY_LIMIT - dailyAnswered);
      const { pending, inProgress, claimedToday } = await findQuizRoundStateInTx(
        tx,
        auth.playerId,
        dateKey,
      );

      // 待领宝箱（含跨 UTC 零点）优先级最高：严禁跳过旧宝箱新开轮次
      if (pending) {
        return {
          totalBank: bank.all.length,
          roundId: pending.roundId,
          roundStatus: 'pending',
          roundSize: QUIZ_ROUND_SIZE,
          totalQuestions: Number(pending.totalQuestions),
          answeredCount: Number(pending.answeredCount),
          correctCount: Number(pending.correctCount),
          dailyAnswered,
          dailyLimit: QUIZ_DAILY_LIMIT,
          dailyBonusClaimed: Boolean(claimedToday),
          insufficientForRound: false,
          reusedRound: true,
          questions: [],
        };
      }

      // 当日已有进行中轮次：复用同一 roundId 抽取剩余未答题，严禁重置进度洗分
      if (inProgress) {
        const totalQuestions = Number(inProgress.totalQuestions);
        const answeredCount = Number(inProgress.answeredCount);
        const needed = Math.max(0, totalQuestions - answeredCount);
        const drawCount = Math.min(needed, remainingDaily);
        return {
          totalBank: bank.all.length,
          roundId: inProgress.roundId,
          roundStatus: 'in_progress',
          roundSize: QUIZ_ROUND_SIZE,
          totalQuestions,
          answeredCount,
          correctCount: Number(inProgress.correctCount),
          dailyAnswered,
          dailyLimit: QUIZ_DAILY_LIMIT,
          dailyBonusClaimed: false,
          insufficientForRound: false,
          reusedRound: true,
          questions: pickUnansweredQuestions(bank.all, answeredIds, drawCount),
        };
      }

      // 每日最多 1 轮正式结算：已领满后仅提供练习题（roundId = null，仅发单题基础奖励）
      if (claimedToday) {
        const drawCount = Math.min(QUIZ_ROUND_SIZE, remainingDaily);
        return {
          totalBank: bank.all.length,
          roundId: null,
          roundStatus: 'daily_bonus_claimed',
          roundSize: QUIZ_ROUND_SIZE,
          totalQuestions: 0,
          answeredCount: 0,
          correctCount: 0,
          dailyAnswered,
          dailyLimit: QUIZ_DAILY_LIMIT,
          dailyBonusClaimed: true,
          insufficientForRound: false,
          reusedRound: false,
          questions: pickUnansweredQuestions(bank.all, answeredIds, drawCount),
        };
      }

      // 剩余题额不足以答满正式 10 题轮次：拒绝创建永不结算的死局轮次，降级为练习抽题
      if (remainingDaily < QUIZ_ROUND_SIZE) {
        return {
          totalBank: bank.all.length,
          roundId: null,
          roundStatus: 'insufficient_daily_quota',
          roundSize: QUIZ_ROUND_SIZE,
          totalQuestions: 0,
          answeredCount: 0,
          correctCount: 0,
          dailyAnswered,
          dailyLimit: QUIZ_DAILY_LIMIT,
          dailyBonusClaimed: false,
          insufficientForRound: true,
          reusedRound: false,
          questions: pickUnansweredQuestions(bank.all, answeredIds, remainingDaily),
        };
      }

      const created = await createQuizSessionRoundInTx(
        tx,
        auth.playerId,
        dateKey,
        QUIZ_ROUND_SIZE,
        now,
      );
      return {
        totalBank: bank.all.length,
        roundId: created.roundId,
        roundStatus: 'in_progress',
        roundSize: QUIZ_ROUND_SIZE,
        totalQuestions: Number(created.totalQuestions),
        answeredCount: 0,
        correctCount: 0,
        dailyAnswered,
        dailyLimit: QUIZ_DAILY_LIMIT,
        dailyBonusClaimed: false,
        insufficientForRound: false,
        reusedRound: false,
        questions: pickUnansweredQuestions(bank.all, answeredIds, QUIZ_ROUND_SIZE),
      };
    });
  });

  app.get('/p7/quiz/state', { preHandler: adventureAuth }, async (request) => {
    const auth = getAuth(request);
    const query = parseInput(QuizStateQuerySchema, request.query ?? {});
    return getQuizStateReadOnly(ctx, auth.playerId, query.roundId);
  });

  app.post('/p7/quiz/answer', { preHandler: adventureAuth }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(QuizAnswerRequestSchema, request.body ?? {});
    const [bank, bonusRows] = await Promise.all([
      getQuizBank(ctx.tables.dir),
      loadQuizBonusRows(ctx.tables.dir),
    ]);
    const q = bank.byId.get(body.questionId);
    if (!q) {
      throw appError('NOT_FOUND', `题目不存在：${body.questionId}`);
    }

    const now = ctx.now();
    const dateKey = utcDateString(now);
    await ensureQuizDailyTable(ctx.db);

    const correct = body.aid === q.correctAid;
    const rewardCopper = correct ? q.rewardCopper : 0;
    const rewardSpirit = correct ? q.rewardSpirit : 0;

    const { playerState, sessionProgress, dailyAnswered } = await ctx.db.withTransaction(
      async (tx) => {
        const repos = createRepositories(tx);
        // 无论答对或答错，均先锁玩家行串行化，杜绝日上限 TOCTOU、吞题额与并发丢更新
        const playerRow = await repos.players.findByIdForUpdate(auth.playerId);
        if (!playerRow) throw appError('NOT_FOUND', '玩家不存在');

        if (body.roundId) {
          await assertQuizRoundAnswerableInTx(tx, auth.playerId, body.roundId);
        }

        const answeredIds = await readDailyAnsweredIdsInTx(tx, auth.playerId, dateKey);
        const answeredToday = answeredIds.size;
        if (answeredIds.has(q.id)) {
          throw appError('CONFLICT', '今日已作答过该题，不可重复领奖');
        }
        if (answeredToday >= QUIZ_DAILY_LIMIT) {
          throw appError('CONFLICT', `今日科举答题次数已达上限（每日限 ${QUIZ_DAILY_LIMIT} 题）`);
        }

        // 主键 (player_id, date_key, question_id) 原子防重放，且随当前事务一同提交/回滚
        const inserted = await insertDailyAnswerInTx(tx, auth.playerId, dateKey, q.id, now);
        if (inserted === 0) {
          throw appError('CONFLICT', '今日已作答过该题，不可重复领奖');
        }

        if (correct) {
          await repos.players.update(auth.playerId, {
            copper: playerRow.copper + rewardCopper,
            spirit: playerRow.spirit + rewardSpirit,
            updatedAt: now,
          });
        }

        const progress = await advanceQuizSessionInTx(
          tx,
          auth.playerId,
          dateKey,
          body.roundId,
          correct,
          now,
          bonusRows,
        );
        await recordQuestEvent(repos, ctx.tables, auth.playerId, {
          activityId: 12,
          uiButtonId: 40,
          now,
        });
        const settled = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        return {
          playerState: settled,
          sessionProgress: progress,
          dailyAnswered: answeredToday + 1,
        };
      },
    );

    return {
      questionId: q.id,
      correct,
      correctAid: q.correctAid,
      rewardCopper,
      rewardSpirit,
      dailyAnswered,
      dailyLimit: QUIZ_DAILY_LIMIT,
      roundId: sessionProgress.roundId,
      ...(sessionProgress.totalQuestions !== undefined
        ? { totalQuestions: sessionProgress.totalQuestions }
        : {}),
      ...(sessionProgress.answeredCount !== undefined
        ? { answeredCount: sessionProgress.answeredCount }
        : {}),
      ...(sessionProgress.correctCount !== undefined
        ? { correctCount: sessionProgress.correctCount }
        : {}),
      ...(sessionProgress.scoreRank !== undefined
        ? { scoreRank: sessionProgress.scoreRank }
        : {}),
      ...(sessionProgress.bonusState !== undefined
        ? { bonusState: sessionProgress.bonusState }
        : {}),
      ...(sessionProgress.bonusPending !== undefined
        ? { bonusPending: sessionProgress.bonusPending }
        : {}),
      ...(sessionProgress.tierBonus !== undefined
        ? { tierBonus: sessionProgress.tierBonus }
        : {}),
      playerState,
    };
  });

  app.post('/p7/quiz/bonus', { preHandler: adventureAuth }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(QuizBonusRequestSchema, request.body ?? {});
    return claimQuizBonus(ctx, auth.playerId, body);
  });

  app.get('/p7/dongtian-grave', { preHandler: adventureAuth }, async () => {
    return getDongtianGrave(ctx.tables.dir);
  });
};
