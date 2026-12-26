/**
 * Phase 7.5：原版「科举答题」（500 题库）与「洞天福地（14 境）/ 皇陵探宝（23 冢）」权威服务端路由。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { DatabaseHandle } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import { settlePlayerState, utcDateString } from '../services/player-state.js';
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

const DAILY_QUIZ_LIMIT = 20;

const QuizQuestionsQuerySchema = z.object({
  count: z.coerce.number().int().min(1).max(20).optional().default(5),
});

const QuizAnswerBodySchema = z.object({
  questionId: z.string().min(1).max(64),
  aid: z.number().int().min(1).max(8),
});

const quizCache = new Map<string, Promise<{ all: QuizQuestion[]; byId: Map<string, QuizQuestion> }>>();
const dgCache = new Map<string, Promise<DongtianGraveCatalog>>();
const quizTableInitialized = new WeakSet<DatabaseHandle>();

async function ensureQuizDailyTable(db: DatabaseHandle): Promise<void> {
  if (quizTableInitialized.has(db)) return;
  const intType = db.dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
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
  quizTableInitialized.add(db);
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

  app.get('/p7/quiz/questions', { preHandler: adventureAuth }, async (request) => {
    const query = parseInput(QuizQuestionsQuerySchema, request.query ?? {});
    const bank = await getQuizBank(ctx.tables.dir);
    const pool = [...bank.all];
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i]!;
      pool[i] = pool[j]!;
      pool[j] = tmp;
    }
    const picked = pool.slice(0, query.count).map((q) => ({
      id: q.id,
      difficulty: q.difficulty,
      question: q.question,
      options: q.options,
      rewardCopper: q.rewardCopper,
      rewardSpirit: q.rewardSpirit,
    }));
    return { totalBank: bank.all.length, questions: picked };
  });

  app.post('/p7/quiz/answer', { preHandler: adventureAuth }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(QuizAnswerBodySchema, request.body ?? {});
    const bank = await getQuizBank(ctx.tables.dir);
    const q = bank.byId.get(body.questionId);
    if (!q) {
      throw appError('NOT_FOUND', `题目不存在：${body.questionId}`);
    }

    const now = ctx.now();
    const dateKey = utcDateString(now);
    await ensureQuizDailyTable(ctx.db);

    const countRes = await ctx.db.client.execute({
      sql: 'SELECT COUNT(*) AS cnt FROM p7_quiz_daily_answers WHERE player_id = ? AND date_key = ?',
      args: [auth.playerId, dateKey],
    });
    const answeredToday = Number(countRes.rows[0]?.cnt ?? 0);
    if (answeredToday >= DAILY_QUIZ_LIMIT) {
      throw appError('CONFLICT', `今日科举答题次数已达上限（每日限 ${DAILY_QUIZ_LIMIT} 题）`);
    }

    // 主键 (player_id, date_key, question_id) 原子防重放：同一日同一题不可重复作答领奖
    const insertRes = await ctx.db.client.execute({
      sql: `
        INSERT INTO p7_quiz_daily_answers (player_id, date_key, question_id, answered_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT (player_id, date_key, question_id) DO NOTHING
      `,
      args: [auth.playerId, dateKey, q.id, now],
    });
    if ((insertRes.rowsAffected ?? 0) === 0) {
      throw appError('CONFLICT', '今日已作答过该题，不可重复领奖');
    }

    const correct = body.aid === q.correctAid;
    const rewardCopper = correct ? q.rewardCopper : 0;
    const rewardSpirit = correct ? q.rewardSpirit : 0;

    const playerState = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      if (correct) {
          const row = await repos.players.findByIdForUpdate(auth.playerId);
          if (!row) throw appError('NOT_FOUND', '玩家不存在');
          await repos.players.update(auth.playerId, {
            copper: row.copper + rewardCopper,
            spirit: row.spirit + rewardSpirit,
            updatedAt: now,
          });
      }
      await recordQuestEvent(repos, ctx.tables, auth.playerId, {
        activityId: 12,
        uiButtonId: 40,
        now,
      });
      return settlePlayerState(repos, ctx.tables, auth.playerId, now);
    });

    return {
      questionId: q.id,
      correct,
      correctAid: q.correctAid,
      rewardCopper,
      rewardSpirit,
      dailyAnswered: answeredToday + 1,
      dailyLimit: DAILY_QUIZ_LIMIT,
      playerState,
    };
  });

  app.get('/p7/dongtian-grave', { preHandler: adventureAuth }, async () => {
    return getDongtianGrave(ctx.tables.dir);
  });
};
