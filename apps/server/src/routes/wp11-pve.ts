/**
 * Phase 9.5 WP11 REST 路由：高阶 PVE 副本群统一接口。
 *
 * GET  /api/v1/wp11/state
 * GET  /api/v1/wp11/modes/:mode
 * GET  /api/v1/wp11/dummy/leaderboard
 * POST /api/v1/wp11/modes/:mode/challenge   { targetId? | targetIndex? }
 * POST /api/v1/wp11/modes/:mode/sweep       { toIndex? }
 * POST /api/v1/wp11/modes/:mode/claim       { claimKey }
 * POST /api/v1/wp11/modes/:mode/action      { action: 'inspire'|'buy_attempts'|'refresh' }
 *
 * 写操作全部在事务内执行；战斗种子由 ctx.nextSeed() 注入。
 */
import type { FastifyPluginAsync } from 'fastify';
import { recordQuestEvent } from '../services/quests.js';
import {
  Wp11ActionRequestSchema,
  Wp11ChallengeRequestSchema,
  Wp11ClaimRequestSchema,
  Wp11PveModeParamSchema,
  Wp11SweepRequestSchema,
  WP11_MODE_LABELS,
  type Wp11PveMode,
} from '@js/shared';
import { ensureP9Wp11PveTables } from '../db/p9-wp11-pve.schema.js';
import { createRepositories } from '../db/repositories.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { requireAuthAndResolvedMinLevel } from '../lib/gameplay-unlock.js';
import {
  applyWp11ModeAction,
  challengeWp11Stage,
  claimWp11Reward,
  getWp11DummyLeaderboard,
  getWp11ModeDetail,
  getWp11ModeOpenLevel,
  getWp11PveState,
  sweepWp11Stages,
} from '../services/wp11-pve.js';

async function resolveModeRequirement(tables: Parameters<typeof getWp11ModeOpenLevel>[0], mode: Wp11PveMode) {
  return {
    minLevel: await getWp11ModeOpenLevel(tables, mode),
    label: WP11_MODE_LABELS[mode],
    feature: 'wp11-pve-dungeons' as const,
  };
}

function wp11QuestEventForMode(mode: Wp11PveMode, won: boolean, now: number) {
  switch (mode) {
    case 'dummy':
      return { activityId: 22, now };
    case 'trials':
      // 名将试炼 activityId 14 改由 /trial/battle 记录（ui_buttons#44）；试炼塔仅保留 conditionType 63 进度
      return { conditionType: 63, now };
    case 'sealMonster':
      return won ? { activityId: 23, now } : null;
    case 'lakeTemple':
      // ref: 原版 activitys.json id=8 击败天神 note='击败巡游天神' 属神格采矿 divinityBattle；兑泽寺不触发 id=8
      return null;
    default:
      return { conditionType: 63, now };
  }
}

export const wp11PveRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const auth = requireAuth(ctx);
  // Ch.75：按 `:mode` 在原版 wp11-pve.json 的 `openLevel` 做路由级硬锁（木人巷 30 / 试炼塔 25 / 八卦塔 60 / 地阁 80 / 斩妖训练 27 / 镜湖神庙 30 / 镇妖塔 1）。
  const modeAuth = requireAuthAndResolvedMinLevel(ctx, async (request) => {
    const { mode } = parseInput(Wp11PveModeParamSchema, request.params ?? {});
    return resolveModeRequirement(ctx.tables, mode);
  });
  const dummyAuth = requireAuthAndResolvedMinLevel(ctx, async () =>
    resolveModeRequirement(ctx.tables, 'dummy'),
  );

  await ensureP9Wp11PveTables(ctx.db);

  app.get('/wp11/state', { preHandler: auth }, async (request) => {
    await ensureP9Wp11PveTables(ctx.db);
    const session = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return getWp11PveState(ctx.db.db, repos, ctx.tables, session.playerId, ctx.now());
  });

  app.get('/wp11/modes/:mode', { preHandler: modeAuth }, async (request) => {
    await ensureP9Wp11PveTables(ctx.db);
    const session = getAuth(request);
    const { mode } = parseInput(Wp11PveModeParamSchema, request.params ?? {});
    const repos = createRepositories(ctx.db.db);
    return getWp11ModeDetail(ctx.db.db, repos, ctx.tables, session.playerId, mode, ctx.now());
  });

  app.get('/wp11/dummy/leaderboard', { preHandler: dummyAuth }, async () => {
    await ensureP9Wp11PveTables(ctx.db);
    const repos = createRepositories(ctx.db.db);
    return getWp11DummyLeaderboard(ctx.db.db, repos, 10);
  });

  app.post('/wp11/modes/:mode/challenge', { preHandler: modeAuth }, async (request) => {
    await ensureP9Wp11PveTables(ctx.db);
    const session = getAuth(request);
    const { mode } = parseInput(Wp11PveModeParamSchema, request.params ?? {});
    const body = parseInput(Wp11ChallengeRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const outcome = await challengeWp11Stage(tx, repos, ctx.tables, session.playerId, mode, body, now, seed);
      const questEvent = wp11QuestEventForMode(mode, outcome.won, now);
      if (questEvent) {
        await recordQuestEvent(repos, ctx.tables, session.playerId, questEvent);
      }
      return outcome;
    });
  });

  app.post('/wp11/modes/:mode/sweep', { preHandler: modeAuth }, async (request) => {
    await ensureP9Wp11PveTables(ctx.db);
    const session = getAuth(request);
    const { mode } = parseInput(Wp11PveModeParamSchema, request.params ?? {});
    const body = parseInput(Wp11SweepRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const outcome = await sweepWp11Stages(tx, repos, ctx.tables, session.playerId, mode, body.toIndex, now);
      const questEvent = wp11QuestEventForMode(mode, true, now);
      if (questEvent) {
        await recordQuestEvent(repos, ctx.tables, session.playerId, questEvent);
      }
      return outcome;
    });
  });

  app.post('/wp11/modes/:mode/claim', { preHandler: modeAuth }, async (request) => {
    await ensureP9Wp11PveTables(ctx.db);
    const session = getAuth(request);
    const { mode } = parseInput(Wp11PveModeParamSchema, request.params ?? {});
    const body = parseInput(Wp11ClaimRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimWp11Reward(tx, repos, ctx.tables, session.playerId, mode, body.claimKey, now, seed);
    });
  });

  app.post('/wp11/modes/:mode/action', { preHandler: modeAuth }, async (request) => {
    await ensureP9Wp11PveTables(ctx.db);
    const session = getAuth(request);
    const { mode } = parseInput(Wp11PveModeParamSchema, request.params ?? {});
    const body = parseInput(Wp11ActionRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return applyWp11ModeAction(tx, repos, ctx.tables, session.playerId, mode, body, now, seed);
    });
  });
};
