/**
 * Phase 9 WP6 + Sprint 5: /api/v1/cdk/redeem、/api/v1/vip/me、/api/v1/vip/claim-level、/api/v1/vip/claim-daily 路由。
 *
 * 约定：
 * - /cdk/redeem 仅允许已登录正式账号兑换，不打印明文 CDK；
 * - /vip/* 仅提供仙缘成长展示与免费等级礼包/每日福利领取，严禁任何充值或支付逻辑。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  CdkRedeemRequestSchema,
  VipClaimLevelRequestSchema,
  type CdkRedeemResponse,
  type VipClaimResponse,
  type VipMeResponse,
} from '@js/shared';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { CdkFailureLimiter, redeemCdk } from '../services/cdk.js';
import { claimVipDailyGift, claimVipLevelGift, getVipMeWithClaims } from '../services/vip-claims.js';

export const cdkVipRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const failureLimiter = new CdkFailureLimiter();

  app.post('/cdk/redeem', { preHandler: requireAuth(ctx) }, async (request): Promise<CdkRedeemResponse> => {
    const auth = getAuth(request);
    const body = parseInput(CdkRedeemRequestSchema, request.body);
    return redeemCdk(ctx, auth, body, failureLimiter);
  });

  app.get('/vip/me', { preHandler: requireAuth(ctx) }, async (request): Promise<VipMeResponse> => {
    const auth = getAuth(request);
    return getVipMeWithClaims(ctx, auth.playerId, ctx.now());
  });

  app.post('/vip/claim-level', { preHandler: requireAuth(ctx) }, async (request): Promise<VipClaimResponse> => {
    const auth = getAuth(request);
    const body = parseInput(VipClaimLevelRequestSchema, request.body);
    return claimVipLevelGift(ctx, auth.playerId, body.level, ctx.now());
  });

  app.post('/vip/claim-daily', { preHandler: requireAuth(ctx) }, async (request): Promise<VipClaimResponse> => {
    const auth = getAuth(request);
    return claimVipDailyGift(ctx, auth.playerId, ctx.now());
  });
};
