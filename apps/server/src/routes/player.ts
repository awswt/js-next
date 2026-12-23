/**
 * /api/v1/player/* — 玩家全量快照（惰性结算）与七日签到。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  OnboardingAckRequestSchema,
  PlayerCheckinRequestSchema,
  calcCheckinRewards,
  type OnboardingAckResponse,
  type PlayerCheckinResponse,
} from '@js/shared';
import { ensureOnboardingSchema } from '../db/p96-onboarding.schema.js';
import { createRepositories } from '../db/repositories.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import { acknowledgeOnboarding } from '../services/onboarding.js';
import {
  getPlayerState,
  isYesterday,
  settlePlayerState,
  utcDateString,
} from '../services/player-state.js';
import { applyRewards } from '../services/rewards.js';

export const playerRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  await ensureOnboardingSchema(ctx.db);

  app.get('/player/state', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    return getPlayerState(ctx.db, ctx.tables, auth.playerId, ctx.now());
  });

  app.post('/onboarding/ack', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(OnboardingAckRequestSchema, request.body ?? {});
    const onboarding = await acknowledgeOnboarding(ctx.db, auth.playerId, body, ctx.now());
    const response: OnboardingAckResponse = { onboarding };
    return response;
  });

  app.post('/player/checkin', { preHandler: requireAuthAndUnlock(ctx, 'social') }, async (request) => {
    const auth = getAuth(request);
    parseInput(PlayerCheckinRequestSchema, request.body ?? {});
    const now = ctx.now();
    const today = utcDateString(now);

    const response: PlayerCheckinResponse = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const settled = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      if (settled.player.checkedInToday) {
        throw appError('CONFLICT', '今日已签到，请明天再来');
      }
      const player = await repos.players.findByIdForUpdate(auth.playerId);
      if (!player) throw appError('NOT_FOUND', '玩家不存在');

      const streak = isYesterday(player.lastCheckinDate, now) ? player.checkinStreak + 1 : 1;
      const nextCheckinDay = ((streak - 1) % 7) + 1;
      const rewards = calcCheckinRewards(streak);
      await repos.players.update(auth.playerId, {
        checkinStreak: streak,
        lastCheckinDate: today,
        updatedAt: now,
      });
      await applyRewards(repos, ctx.tables, auth.playerId, rewards, now, ctx.vipConfig);
      const playerState = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return {
        day: nextCheckinDay,
        streak,
        effectiveStreak: streak,
        nextCheckinDay,
        rewards,
        playerState,
      };
    });
    return response;
  });
};
