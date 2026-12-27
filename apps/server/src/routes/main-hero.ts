/**
 * Phase 9 WP7 (P0 + P1-b): /api/v1/main-hero/* 路由（形态切换 + 四形态独立天赋升星）。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  MainHeroSwitchRequestSchema,
  MainHeroTalentUpgradeRequestSchema,
  type MainHeroProgressionOverview,
  type MainHeroFormsResponse,
  type MainHeroStarTechUpgradeResponse,
  type MainHeroSwitchResponse,
  type MainHeroTalentUpgradeResponse,
  type MainHeroTalentsResponse,
} from '@js/shared';
import { getAuth, requireAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import {
  getMainHeroFormsState,
  getMainHeroProgressionOverview,
  switchMainHero,
  upgradeMainHeroStarTech,
} from '../services/main-hero.js';
import { getMainHeroTalentsState, upgradeMainHeroTalent } from '../services/main-hero-talents.js';

export const mainHeroRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;

  app.get('/main-hero/forms', { preHandler: requireAuth(ctx) }, async (request): Promise<MainHeroFormsResponse> => {
    const auth = getAuth(request);
    return getMainHeroFormsState(ctx.db, auth.playerId, ctx.now(), ctx.tables.dir);
  });

  app.get(
    '/main-hero/progression',
    { preHandler: requireAuth(ctx) },
    async (request): Promise<MainHeroProgressionOverview> => {
      const auth = getAuth(request);
      return getMainHeroProgressionOverview(ctx.db, auth.playerId, ctx.now(), ctx.tables.dir);
    },
  );

  app.post('/main-hero/switch', { preHandler: requireAuth(ctx) }, async (request): Promise<MainHeroSwitchResponse> => {
    const auth = getAuth(request);
    if (app.wsHub?.isPlayerInPvpBattle(auth.playerId)) {
      throw appError('CONFLICT', '当前正处于实时对决中，请先结束战斗后再切换形态或战技');
    }
    const body = parseInput(MainHeroSwitchRequestSchema, request.body);
    const now = ctx.now();
    return switchMainHero(ctx.db, auth.playerId, body, now, ctx.tables);
  });

  app.get('/main-hero/talents', { preHandler: requireAuth(ctx) }, async (request): Promise<MainHeroTalentsResponse> => {
    const auth = getAuth(request);
    return getMainHeroTalentsState(ctx.db, auth.playerId, ctx.now(), ctx.tables.dir);
  });

  app.post(
    '/main-hero/talents/upgrade',
    { preHandler: requireAuth(ctx) },
    async (request): Promise<MainHeroTalentUpgradeResponse> => {
      const auth = getAuth(request);
      if (app.wsHub?.isPlayerInPvpBattle(auth.playerId)) {
        throw appError('CONFLICT', '当前正处于实时对决中，请先结束战斗后再进行天赋升星');
      }
      const body = parseInput(MainHeroTalentUpgradeRequestSchema, request.body);
      return upgradeMainHeroTalent(ctx.db, auth.playerId, body.formId, ctx.now(), ctx.tables.dir);
    },
  );

  app.post(
    '/main-hero/star-tech/upgrade',
    { preHandler: requireAuth(ctx) },
    async (request): Promise<MainHeroStarTechUpgradeResponse> => {
      const auth = getAuth(request);
      if (app.wsHub?.isPlayerInPvpBattle(auth.playerId)) {
        throw appError('CONFLICT', '当前正处于实时对决中，请先结束战斗后再参悟星灵科技');
      }
      return upgradeMainHeroStarTech(ctx.db, auth.playerId, ctx.now(), ctx.tables.dir);
    },
  );
};
