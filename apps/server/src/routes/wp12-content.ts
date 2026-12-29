/**
 * Phase 9.5 WP12：内容与主城经营路由（挂载于 /api/v1）。
 *
 * - 只读：GET /wp12/content、/wp12/codex、/wp12/guides、/wp12/story、/wp12/city、/wp12/patrol、
 *   /wp12/friends/:playerId/capital
 * - 写入（全部事务 + 防重 + applyRewards）：
 *   POST /wp12/codex/draw | /wp12/codex/claim
 *   POST /wp12/guides/tips/seen
 *   POST /wp12/story/advance
 *   POST /wp12/city/areas/:areaId/unlock | /wp12/city/build
 *   POST /wp12/city/buildings/:instanceId/upgrade | produce | harvest
 *   POST /wp12/city/events/start | choose
 *   POST /wp12/patrol/start | choose
 *   POST /wp12/flip/draw | buy | refresh
 *   POST /wp12/friends/:playerId/interact
 *   Wave 6C：POST /wp12/patrol/slots/buy | GET /wp12/training/state | POST /wp12/training | POST /wp12/training/talisman/exchange
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  Wp12CityBuildRequestSchema,
  Wp12CityEventChooseRequestSchema,
  Wp12CityEventStartRequestSchema,
  Wp12CityProduceRequestSchema,
  Wp12CodexClaimRequestSchema,
  Wp12CodexDrawRequestSchema,
  Wp12FlipDrawRequestSchema,
  Wp12FriendInteractRequestSchema,
  Wp12PatrolChooseRequestSchema,
  Wp12StoryAdvanceRequestSchema,
  Wp12TipSeenRequestSchema,
  Wave6cPatrolSlotBuyRequestSchema,
  Wave6cTalismanExchangeRequestSchema,
} from '@js/shared';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  advanceWp12StoryTrigger,
  buildWp12CityBuilding,
  buyWp12FlipSlot,
  buyWp12PatrolSlot,
  chooseWp12CityEvent,
  chooseWp12Patrol,
  claimWp12CodexReward,
  drawWp12Codex,
  drawWp12Flip,
  exchangeWp12TrainingTalisman,
  getWp12CityState,
  getWp12CodexState,
  getWp12FriendCapital,
  getWp12Guides,
  getWp12Overview,
  getWp12PatrolState,
  getWp12StoryState,
  getWp12TrainingState,
  harvestWp12CityBuilding,
  interactWithWp12FriendBuilding,
  markWp12TipSeen,
  produceWp12CityBuilding,
  refreshWp12FlipState,
  startWp12CityEvent,
  startWp12Patrol,
  unlockWp12CityArea,
  upgradeWp12CityBuilding,
} from '../services/wp12-content.js';

const AreaParamsSchema = z.object({ areaId: z.coerce.number().int().positive() });
const InstanceParamsSchema = z.object({ instanceId: z.coerce.number().int().positive() });
const PlayerParamsSchema = z.object({ playerId: z.string().min(1).max(128) });

export const wp12ContentRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;

  /* ---------------------------- 只读目录/状态 ---------------------------- */
  app.get('/wp12/content', async () => getWp12Overview(ctx));

  app.get('/wp12/codex', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    return getWp12CodexState(ctx, auth.playerId);
  });

  app.post(
    '/wp12/codex/draw',
    { preHandler: requireAuthAndUnlock(ctx, 'puzzle') },
    async (request) => {
      const auth = getAuth(request);
      const body = parseInput(Wp12CodexDrawRequestSchema, request.body ?? {});
      return drawWp12Codex(ctx, auth.playerId, body);
    },
  );

  app.post(
    '/wp12/codex/claim',
    { preHandler: requireAuthAndUnlock(ctx, 'puzzle') },
    async (request) => {
      const auth = getAuth(request);
      const body = parseInput(Wp12CodexClaimRequestSchema, request.body ?? {});
      return claimWp12CodexReward(ctx, auth.playerId, body);
    },
  );

  app.get('/wp12/guides', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    return getWp12Guides(ctx, auth.playerId);
  });

  app.post('/wp12/guides/tips/seen', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp12TipSeenRequestSchema, request.body ?? {});
    return markWp12TipSeen(ctx, auth.playerId, body);
  });

  app.get('/wp12/story', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    return getWp12StoryState(ctx, auth.playerId);
  });

  app.post('/wp12/story/advance', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp12StoryAdvanceRequestSchema, request.body ?? {});
    return advanceWp12StoryTrigger(ctx, auth.playerId, body);
  });

  app.get('/wp12/city', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    return getWp12CityState(ctx, auth.playerId);
  });

  app.post(
    '/wp12/city/areas/:areaId/unlock',
    { preHandler: requireAuth(ctx) },
    async (request) => {
      const auth = getAuth(request);
      const params = parseInput(AreaParamsSchema, request.params);
      return unlockWp12CityArea(ctx, auth.playerId, params.areaId);
    },
  );

  app.post('/wp12/city/build', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp12CityBuildRequestSchema, request.body ?? {});
    return buildWp12CityBuilding(ctx, auth.playerId, body);
  });

  app.post(
    '/wp12/city/buildings/:instanceId/upgrade',
    { preHandler: requireAuth(ctx) },
    async (request) => {
      const auth = getAuth(request);
      const params = parseInput(InstanceParamsSchema, request.params);
      return upgradeWp12CityBuilding(ctx, auth.playerId, params.instanceId);
    },
  );

  app.post(
    '/wp12/city/buildings/:instanceId/produce',
    { preHandler: requireAuth(ctx) },
    async (request) => {
      const auth = getAuth(request);
      const params = parseInput(InstanceParamsSchema, request.params);
      const body = parseInput(Wp12CityProduceRequestSchema, request.body ?? {});
      return produceWp12CityBuilding(ctx, auth.playerId, params.instanceId, body);
    },
  );

  app.post(
    '/wp12/city/buildings/:instanceId/harvest',
    { preHandler: requireAuth(ctx) },
    async (request) => {
      const auth = getAuth(request);
      const params = parseInput(InstanceParamsSchema, request.params);
      return harvestWp12CityBuilding(ctx, auth.playerId, params.instanceId);
    },
  );

  app.post(
    '/wp12/city/events/start',
    { preHandler: requireAuthAndUnlock(ctx, 'city-events') },
    async (request) => {
      const auth = getAuth(request);
      const body = parseInput(Wp12CityEventStartRequestSchema, request.body ?? {});
      return startWp12CityEvent(ctx, auth.playerId, body);
    },
  );

  app.post(
    '/wp12/city/events/choose',
    { preHandler: requireAuthAndUnlock(ctx, 'city-events') },
    async (request) => {
      const auth = getAuth(request);
      const body = parseInput(Wp12CityEventChooseRequestSchema, request.body ?? {});
      return chooseWp12CityEvent(ctx, auth.playerId, body);
    },
  );

  app.get(
    '/wp12/patrol',
    { preHandler: requireAuthAndUnlock(ctx, 'city-patrol') },
    async (request) => {
      const auth = getAuth(request);
      return getWp12PatrolState(ctx, auth.playerId);
    },
  );

  app.post(
    '/wp12/patrol/start',
    { preHandler: requireAuthAndUnlock(ctx, 'city-patrol') },
    async (request) => {
      const auth = getAuth(request);
      return startWp12Patrol(ctx, auth.playerId);
    },
  );

  app.post(
    '/wp12/patrol/choose',
    { preHandler: requireAuthAndUnlock(ctx, 'city-patrol') },
    async (request) => {
      const auth = getAuth(request);
      const body = parseInput(Wp12PatrolChooseRequestSchema, request.body ?? {});
      return chooseWp12Patrol(ctx, auth.playerId, body);
    },
  );

  // Wave 6C T6C-1：按档位递增购买巡查槽位（服务端权威校验 + 事务扣费；非元宝资源不写消费返利账本）
  app.post(
    '/wp12/patrol/slots/buy',
    { preHandler: requireAuthAndUnlock(ctx, 'city-patrol') },
    async (request) => {
      const auth = getAuth(request);
      const body = parseInput(Wave6cPatrolSlotBuyRequestSchema, request.body ?? {});
      return buyWp12PatrolSlot(ctx, auth.playerId, body);
    },
  );

  app.get(
    '/wp12/training/state',
    // ref: audit P2-7 — 状态查询与练功房训练路由一致，仅要求登录鉴权，不挂城市巡逻 Lv5 解锁门禁。
    // ref: 练功房训练路由 routes/heroes-growth.ts POST /heroes/:id/training 仅 preHandler: auth。
    { preHandler: requireAuth(ctx) },
    async (request) => {
      const auth = getAuth(request);
      return getWp12TrainingState(ctx, auth.playerId);
    },
  );

  // Wave 6C T6C-1：特训符兑换（战魂 → 特训符，兑换比进配置表）
  // ref: 与 GET /wp12/training/state 及 POST /heroes/:id/training 保持一致，仅要求登录鉴权，不挂 Lv5 巡查门禁。
  app.post(
    '/wp12/training/talisman/exchange',
    { preHandler: requireAuth(ctx) },
    async (request) => {
      const auth = getAuth(request);
      const body = parseInput(Wave6cTalismanExchangeRequestSchema, request.body ?? {});
      return exchangeWp12TrainingTalisman(ctx, auth.playerId, body);
    },
  );

  app.post(
    '/wp12/flip/draw',
    { preHandler: requireAuthAndUnlock(ctx, 'city-patrol') },
    async (request) => {
      const auth = getAuth(request);
      const body = parseInput(Wp12FlipDrawRequestSchema, request.body ?? {});
      return drawWp12Flip(ctx, auth.playerId, body);
    },
  );

  app.post(
    '/wp12/flip/buy',
    { preHandler: requireAuthAndUnlock(ctx, 'city-patrol') },
    async (request) => {
      const auth = getAuth(request);
      return buyWp12FlipSlot(ctx, auth.playerId);
    },
  );

  app.post(
    '/wp12/flip/refresh',
    { preHandler: requireAuthAndUnlock(ctx, 'city-patrol') },
    async (request) => {
      const auth = getAuth(request);
      return refreshWp12FlipState(ctx, auth.playerId);
    },
  );

  app.get('/wp12/friends/:playerId/capital', { preHandler: requireAuth(ctx) }, async (request) => {
    const params = parseInput(PlayerParamsSchema, request.params);
    return getWp12FriendCapital(ctx, params.playerId);
  });

  app.post(
    '/wp12/friends/:playerId/interact',
    { preHandler: requireAuth(ctx) },
    async (request) => {
      const auth = getAuth(request);
      const params = parseInput(PlayerParamsSchema, request.params);
      const body = parseInput(Wp12FriendInteractRequestSchema, request.body ?? {});
      return interactWithWp12FriendBuilding(ctx, auth.playerId, params.playerId, body.buildingId);
    },
  );
};
