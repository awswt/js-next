/** Phase 9.7 WP18 commercial live-ops REST routes. */
import type { FastifyPluginAsync } from 'fastify';
import {
  P97CostTimesClaimRequestSchema,
  P97ConsumeLotteryDrawRequestSchema,
  P97FirstRechargeClaimRequestSchema,
  P97FundClaimRequestSchema,
  P97FundIdParamsSchema,
  P97GiftBagIdParamsSchema,
  P97GrouponClaimRequestSchema,
  P97GrouponJoinRequestSchema,
  P97IdempotentActionRequestSchema,
  P97LotteryDrawRequestSchema,
  P97RechargeChestClaimRequestSchema,
  P97SpGeneralDrawRequestSchema,
  P97TierClaimRequestSchema,
  type P97ActionResponse,
  type P97LiveOpsStateResponse,
} from '@js/shared';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  activateFund,
  claimConsumeRank,
  claimCostTimes,
  claimFirstOrderBonus,
  claimFirstRecharge,
  claimFundDay,
  claimGroupon,
  claimRechargeChest,
  drawLotteryEvent,
  drawConsumeLottery,
  drawSpGeneral,
  getLiveOpsState,
  joinGroupon,
  purchaseGiftBag,
  purchasePackGeneral,
} from '../services/p97-monetization-events.js';

export const p97MonetizationEventsRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authGuard = requireAuth(ctx);

  app.get(
    '/events/liveops/state',
    { preHandler: authGuard },
    async (request): Promise<P97LiveOpsStateResponse> => {
      const auth = getAuth(request);
      return getLiveOpsState(ctx, auth.playerId);
    },
  );

  app.post(
    '/events/liveops/first-recharge/claim',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      const body = parseInput(P97FirstRechargeClaimRequestSchema, request.body ?? {});
      return claimFirstRecharge(ctx, auth.playerId, body);
    },
  );

  app.post(
    '/events/liveops/first-order/claim',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      return claimFirstOrderBonus(ctx, auth.playerId);
    },
  );

  app.post<{ Params: { fundId: string } }>(
    '/events/liveops/funds/:fundId/activate',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      const params = parseInput(P97FundIdParamsSchema, request.params);
      const body = parseInput(P97IdempotentActionRequestSchema, request.body ?? {});
      return activateFund(ctx, auth.playerId, params.fundId, body.requestId);
    },
  );

  app.post<{ Params: { fundId: string } }>(
    '/events/liveops/funds/:fundId/claim',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      const params = parseInput(P97FundIdParamsSchema, request.params);
      const body = parseInput(P97FundClaimRequestSchema, request.body ?? {});
      return claimFundDay(ctx, auth.playerId, params.fundId, body.day);
    },
  );

  app.post<{ Params: { bagId: string } }>(
    '/events/liveops/gift-bags/:bagId/purchase',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      const params = parseInput(P97GiftBagIdParamsSchema, request.params);
      const body = parseInput(P97IdempotentActionRequestSchema, request.body ?? {});
      return purchaseGiftBag(ctx, auth.playerId, params.bagId, body.requestId);
    },
  );

  app.post(
    '/events/liveops/recharge-activity/claim',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      const body = parseInput(P97RechargeChestClaimRequestSchema, request.body ?? {});
      return claimRechargeChest(ctx, auth.playerId, body);
    },
  );

  app.post(
    '/events/liveops/consume-activity/claim',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      const body = parseInput(P97TierClaimRequestSchema, request.body ?? {});
      return claimConsumeRank(ctx, auth.playerId, body.tierId);
    },
  );

  app.post(
    '/events/liveops/consume-lottery/draw',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      parseInput(P97ConsumeLotteryDrawRequestSchema, request.body ?? {});
      return drawConsumeLottery(ctx, auth.playerId);
    },
  );

  app.post(
    '/events/liveops/cost-times/claim',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      const body = parseInput(P97CostTimesClaimRequestSchema, request.body ?? {});
      return claimCostTimes(ctx, auth.playerId, body);
    },
  );

  app.post(
    '/events/liveops/groupon/join',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      const body = parseInput(P97GrouponJoinRequestSchema, request.body ?? {});
      return joinGroupon(ctx, auth.playerId, body);
    },
  );

  app.post(
    '/events/liveops/groupon/claim',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      const body = parseInput(P97GrouponClaimRequestSchema, request.body ?? {});
      return claimGroupon(ctx, auth.playerId, body);
    },
  );

  app.post(
    '/events/liveops/sp-general/draw',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      const body = parseInput(P97SpGeneralDrawRequestSchema, request.body ?? {});
      return drawSpGeneral(ctx, auth.playerId, body);
    },
  );

  app.post(
    '/events/liveops/lottery/draw',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      const body = parseInput(P97LotteryDrawRequestSchema, request.body ?? {});
      return drawLotteryEvent(ctx, auth.playerId, body);
    },
  );

  app.post(
    '/events/liveops/packgeneral/buy',
    { preHandler: authGuard },
    async (request): Promise<P97ActionResponse> => {
      const auth = getAuth(request);
      const body = parseInput(P97IdempotentActionRequestSchema, request.body ?? {});
      return purchasePackGeneral(ctx, auth.playerId, body.requestId);
    },
  );
};
