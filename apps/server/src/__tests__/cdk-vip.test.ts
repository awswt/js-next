import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  CdkRedeemResponseSchema,
  PlayerCheckinResponseSchema,
  PlayerStateResponseSchema,
  VipMeResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createCdkCode, resolveCdkHmacSecret } from '../services/cdk.js';
import { reconcileVipLevels } from '../services/vip-reconcile.js';

const TEST_JWT_SECRET = 'p9-wp6-cdk-vip-test-secret-0123456789';

async function createTestApp(initialNow = Date.UTC(2026, 11, 20, 8, 0, 0)): Promise<{
  app: FastifyInstance;
  getNow: () => number;
  setNow: (ms: number) => void;
}> {
  let currentNow = initialNow;
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => currentNow,
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
  return {
    app,
    getNow: () => currentNow,
    setNow: (ms: number) => {
      currentNow = ms;
    },
  };
}

async function createGuest(app: FastifyInstance) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  return AuthResponseSchema.parse(res.json());
}

async function registerUser(app: FastifyInstance, username: string, password = 'password123') {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password },
  });
  expect(res.statusCode).toBe(201);
  return AuthResponseSchema.parse(res.json());
}

describe('Phase 9 WP6: Auth Bind, CDK Redemption & VIP v1', () => {
  it('blocks guest CDK redemption, binds guest preserving progress, and allows redemption + idempotent retry', async () => {
    const { app, getNow } = await createTestApp();
    try {
      const secret = resolveCdkHmacSecret(app.context);
      await createCdkCode(app.context.db, secret, {
        code: 'JS-PILOT-9999',
        batchId: 'batch_pilot',
        rewards: [
          { type: 'GOLD', amount: 120 },
          { type: 'COPPER', amount: 1500 },
          { type: 'VIP_GROWTH', amount: 100 },
        ],
        maxRedemptions: 5,
        now: getNow(),
      });

      // 1) Guest creates account and checks in once to establish progress (social unlocks at Lv.12)
      const guest = await createGuest(app);
      await app.context.db.client.execute({
        sql: 'UPDATE players SET level = 12 WHERE id = ?',
        args: [guest.playerId],
      });
      const checkinRes = await app.inject({
        method: 'POST',
        url: '/api/v1/player/checkin',
        headers: { authorization: `Bearer ${guest.token}` },
        payload: {},
      });
      expect(checkinRes.statusCode).toBe(200);
      const checkinBody = PlayerCheckinResponseSchema.parse(checkinRes.json());
      expect(checkinBody.rewards.some((r) => r.type === 'VIP_GROWTH' && r.amount === 10)).toBe(true);
      expect(checkinBody.playerState.player.vipGrowth).toBe(10);
      const goldBeforeBind = checkinBody.playerState.player.gold;

      // 2) Guest trying to redeem CDK gets 403 CDK_GUEST_FORBIDDEN
      const guestCdkRes = await app.inject({
        method: 'POST',
        url: '/api/v1/cdk/redeem',
        headers: { authorization: `Bearer ${guest.token}` },
        payload: { code: 'js-pilot-9999' },
      });
      expect(guestCdkRes.statusCode).toBe(403);
      expect(guestCdkRes.json().code).toBe('CDK_GUEST_FORBIDDEN');

      // 3) Guest binds formal account (keeps userId, playerId, and gold/vipGrowth progress)
      const bindRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/bind',
        headers: { authorization: `Bearer ${guest.token}` },
        payload: { username: 'bound_hero_01', password: 'secret_password_1', name: '云城正统' },
      });
      expect(bindRes.statusCode).toBe(200);
      const bound = AuthResponseSchema.parse(bindRes.json());
      expect(bound.user.id).toBe(guest.user.id);
      expect(bound.playerId).toBe(guest.playerId);
      expect(bound.user.isGuest).toBe(false);
      expect(bound.user.username).toBe('bound_hero_01');

      // Re-binding an already formal account fails with 409 CONFLICT
      const rebindRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/bind',
        headers: { authorization: `Bearer ${bound.token}` },
        payload: { username: 'bound_hero_02', password: 'secret_password_2' },
      });
      expect(rebindRes.statusCode).toBe(409);
      expect(rebindRes.json().code).toBe('CONFLICT');

      // 4) Bound account redeems CDK with lowercase + whitespace + requestId
      const reqId = 'req-idempotent-001';
      const redeemRes = await app.inject({
        method: 'POST',
        url: '/api/v1/cdk/redeem',
        headers: { authorization: `Bearer ${bound.token}` },
        payload: { code: '  js-pilot-9999  ', requestId: reqId },
      });
      expect(redeemRes.statusCode).toBe(200);
      const redeemed = CdkRedeemResponseSchema.parse(redeemRes.json());
      expect(redeemed.codeMasked).toBe('JSPI-****-9999');
      expect(redeemed.rewards).toHaveLength(3);
      // 10 (checkin) + 100 (cdk) = 110 -> VIP 1 (>= 100)
      expect(redeemed.vip.growth).toBe(110);
      expect(redeemed.vip.level).toBe(1);
      expect(redeemed.vip.nextLevelGrowth).toBe(300);

      // Verify /player/state & /vip/me consistency
      const stateRes = await app.inject({
        method: 'GET',
        url: '/api/v1/player/state',
        headers: { authorization: `Bearer ${bound.token}` },
      });
      const state = PlayerStateResponseSchema.parse(stateRes.json());
      expect(state.player.name).toBe('云城正统');
      expect(state.player.gold).toBe(goldBeforeBind + 120);
      expect(state.player.vipGrowth).toBe(110);
      expect(state.player.vipLevel).toBe(1);

      const vipRes = await app.inject({
        method: 'GET',
        url: '/api/v1/vip/me',
        headers: { authorization: `Bearer ${bound.token}` },
      });
      expect(vipRes.statusCode).toBe(200);
      const vipMe = VipMeResponseSchema.parse(vipRes.json());
      expect(vipMe.level).toBe(1);
      expect(vipMe.growth).toBe(110);
      expect(vipMe.nextLevelGrowth).toBe(300);
      expect(vipMe.progressPct).toBe(5); // (110 - 100) / (300 - 100) = 5%
      expect(vipMe.benefits.some((b) => b.requiredLevel === 1 && b.active)).toBe(true);
      expect(vipMe.benefits.some((b) => b.previewOnly)).toBe(true);

      // 5) Idempotent retry with same requestId returns 200 and does NOT double-grant
      const retryRes = await app.inject({
        method: 'POST',
        url: '/api/v1/cdk/redeem',
        headers: { authorization: `Bearer ${bound.token}` },
        payload: { code: 'JS-PILOT-9999', requestId: reqId },
      });
      expect(retryRes.statusCode).toBe(200);
      const retryBody = CdkRedeemResponseSchema.parse(retryRes.json());
      expect(retryBody.vip.growth).toBe(110);

      const stateAfterRetry = PlayerStateResponseSchema.parse(
        (
          await app.inject({
            method: 'GET',
            url: '/api/v1/player/state',
            headers: { authorization: `Bearer ${bound.token}` },
          })
        ).json(),
      );
      expect(stateAfterRetry.player.gold).toBe(goldBeforeBind + 120);

      // 6) Different requestId (or omitted) returns 409 CDK_ALREADY_REDEEMED
      const dupRes = await app.inject({
        method: 'POST',
        url: '/api/v1/cdk/redeem',
        headers: { authorization: `Bearer ${bound.token}` },
        payload: { code: 'JS-PILOT-9999' },
      });
      expect(dupRes.statusCode).toBe(409);
      expect(dupRes.json().code).toBe('CDK_ALREADY_REDEEMED');

      // 7) No v1 VIP claim endpoint exists
      const claimRes = await app.inject({
        method: 'POST',
        url: '/api/v1/vip/claim',
        headers: { authorization: `Bearer ${bound.token}` },
        payload: { level: 1 },
      });
      expect(claimRes.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('enforces atomic last-code concurrency so only 1 of 2 concurrent players succeeds', async () => {
    const { app, getNow } = await createTestApp();
    try {
      const secret = resolveCdkHmacSecret(app.context);
      await createCdkCode(app.context.db, secret, {
        code: 'JS-LAST-ONE',
        batchId: 'batch_single',
        rewards: [{ type: 'GOLD', amount: 50 }],
        maxRedemptions: 1,
        now: getNow(),
      });

      const userA = await registerUser(app, 'race_player_a');
      const userB = await registerUser(app, 'race_player_b');

      const [resA, resB] = await Promise.all([
        app.inject({
          method: 'POST',
          url: '/api/v1/cdk/redeem',
          headers: { authorization: `Bearer ${userA.token}` },
          payload: { code: 'JS-LAST-ONE' },
        }),
        app.inject({
          method: 'POST',
          url: '/api/v1/cdk/redeem',
          headers: { authorization: `Bearer ${userB.token}` },
          payload: { code: 'JS-LAST-ONE' },
        }),
      ]);

      const statuses = [resA.statusCode, resB.statusCode].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);
      const failed = resA.statusCode === 409 ? resA.json() : resB.json();
      expect(failed.code).toBe('CDK_EXHAUSTED');
    } finally {
      await app.close();
    }
  });

  it('rejects expired, disabled, not-yet-started, and rate-limits after 5 invalid attempts', async () => {
    const { app, getNow, setNow } = await createTestApp();
    try {
      const secret = resolveCdkHmacSecret(app.context);
      const now = getNow();
      await createCdkCode(app.context.db, secret, {
        code: 'JS-EXPIRED-01',
        batchId: 'batch_exp',
        rewards: [{ type: 'COPPER', amount: 100 }],
        expiresAt: now - 1000,
        now,
      });
      await createCdkCode(app.context.db, secret, {
        code: 'JS-DISABLED-01',
        batchId: 'batch_dis',
        rewards: [{ type: 'COPPER', amount: 100 }],
        enabled: false,
        now,
      });
      await createCdkCode(app.context.db, secret, {
        code: 'JS-FUTURE-01',
        batchId: 'batch_fut',
        rewards: [{ type: 'COPPER', amount: 100 }],
        startsAt: now + 60_000,
        now,
      });

      const user = await registerUser(app, 'limit_tester');
      const authHeader = { authorization: `Bearer ${user.token}` };

      const expRes = await app.inject({
        method: 'POST',
        url: '/api/v1/cdk/redeem',
        headers: authHeader,
        payload: { code: 'JS-EXPIRED-01' },
      });
      expect(expRes.statusCode).toBe(400);
      expect(expRes.json().code).toBe('CDK_EXPIRED');

      const disRes = await app.inject({
        method: 'POST',
        url: '/api/v1/cdk/redeem',
        headers: authHeader,
        payload: { code: 'JS-DISABLED-01' },
      });
      expect(disRes.statusCode).toBe(400);
      expect(disRes.json().code).toBe('CDK_DISABLED');

      const futRes = await app.inject({
        method: 'POST',
        url: '/api/v1/cdk/redeem',
        headers: authHeader,
        payload: { code: 'JS-FUTURE-01' },
      });
      expect(futRes.statusCode).toBe(400);
      expect(futRes.json().code).toBe('CDK_INVALID');

      // 2 more invalid attempts -> total 5 failures in window
      for (let i = 0; i < 2; i += 1) {
        const badRes = await app.inject({
          method: 'POST',
          url: '/api/v1/cdk/redeem',
          headers: authHeader,
          payload: { code: `UNKNOWN-CODE-${i}` },
        });
        expect(badRes.statusCode).toBe(400);
        expect(badRes.json().code).toBe('CDK_INVALID');
      }

      // 6th attempt triggers 429 RATE_LIMITED
      const limitedRes = await app.inject({
        method: 'POST',
        url: '/api/v1/cdk/redeem',
        headers: authHeader,
        payload: { code: 'UNKNOWN-CODE-99' },
      });
      expect(limitedRes.statusCode).toBe(429);
      expect(limitedRes.json().code).toBe('RATE_LIMITED');

      // After 10 minutes window expires, requests are allowed again
      setNow(now + 10 * 60 * 1000 + 1);
      const afterWindowRes = await app.inject({
        method: 'POST',
        url: '/api/v1/cdk/redeem',
        headers: authHeader,
        payload: { code: 'UNKNOWN-AFTER' },
      });
      expect(afterWindowRes.statusCode).toBe(400);
      expect(afterWindowRes.json().code).toBe('CDK_INVALID');
    } finally {
      await app.close();
    }
  });

  it('prevents duplicate same-day check-in VIP growth and levels up VIP after 10 days of check-ins', async () => {
    const startMs = Date.UTC(2026, 11, 1, 8, 0, 0);
    const { app, setNow } = await createTestApp(startMs);
    try {
      const user = await registerUser(app, 'checkin_vip_hero');
      await app.context.db.client.execute({
        sql: 'UPDATE players SET level = 12 WHERE id = ?',
        args: [user.playerId],
      });
      const headers = { authorization: `Bearer ${user.token}` };

      for (let day = 0; day < 10; day += 1) {
        setNow(startMs + day * 86_400_000);
        const res = await app.inject({ method: 'POST', url: '/api/v1/player/checkin', headers, payload: {} });
        expect(res.statusCode).toBe(200);
        if (day === 0) {
          // Same day duplicate check-in must fail without adding extra growth
          const dup = await app.inject({ method: 'POST', url: '/api/v1/player/checkin', headers, payload: {} });
          expect(dup.statusCode).toBe(409);
        }
      }

      const vipRes = await app.inject({ method: 'GET', url: '/api/v1/vip/me', headers });
      expect(vipRes.statusCode).toBe(200);
      const vip = VipMeResponseSchema.parse(vipRes.json());
      expect(vip.growth).toBe(100);
      expect(vip.level).toBe(1);
    } finally {
      await app.close();
    }
  });

  it('serves standalone /admin/vip page and supports live VIP config update, arbitrary item grant, and CDK generation', async () => {
    const previousAdminKey = process.env.ADMIN_CONSOLE_KEY;
    delete process.env.ADMIN_CONSOLE_KEY;
    const previousNodeEnv = process.env.NODE_ENV;
    const disabledApp = await createTestApp();
    try {
      // 未显式配置密钥时，即使非生产环境也不存在可猜测的默认后台口令。
      delete process.env.NODE_ENV;
      expect((await disabledApp.app.inject({ method: 'GET', url: '/admin/vip' })).statusCode).toBe(403);
      expect(
        (
          await disabledApp.app.inject({
            method: 'GET',
            url: '/api/v1/admin/bootstrap',
            headers: { 'x-admin-key': 'dev-admin-key' },
          })
        ).statusCode,
      ).toBe(403);
    } finally {
      await disabledApp.app.close();
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }

    process.env.ADMIN_CONSOLE_KEY = 'cdk-vip-test-only-admin-secret';
    const { app } = await createTestApp();
    try {
      // 1) Standalone Admin Studio SPA served at /admin (not bundled in client) and /admin/vip redirects
      const pageRes = await app.inject({ method: 'GET', url: '/admin' });
      expect(pageRes.statusCode).toBe(200);
      expect(pageRes.headers['content-type']).toContain('text/html');
      expect(pageRes.body).toContain('将神 · 运营工作台');
      expect(pageRes.headers['content-security-policy']).toContain("script-src 'self'");
      expect(pageRes.headers['content-security-policy']).not.toContain("script-src 'self' 'unsafe-inline'");

      const legacyRes = await app.inject({ method: 'GET', url: '/admin/vip' });
      expect(legacyRes.statusCode).toBe(302);
      expect(legacyRes.headers.location).toBe('/admin/');

      const traversalRes = await app.inject({ method: 'GET', url: '/admin/assets/%2e%2e/index.html' });
      expect([400, 403, 404]).toContain(traversalRes.statusCode);

      // 2) Admin API rejects missing/invalid X-Admin-Key
      const unauthRes = await app.inject({ method: 'GET', url: '/api/v1/admin/bootstrap' });
      expect(unauthRes.statusCode).toBe(401);

      const adminHeaders = { 'x-admin-key': 'cdk-vip-test-only-admin-secret' };
      const user = await registerUser(app, 'admin_target_hero');

      // 3) Bootstrap returns full item catalog + players + vipConfig
      const bootRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/bootstrap',
        headers: adminHeaders,
      });
      expect(bootRes.statusCode).toBe(200);
      const boot = bootRes.json();
      expect(boot.items.length).toBeGreaterThan(0);
      const sampleItemId = boot.items[0].id as string;

      // 4) Update VIP config live -> /api/v1/vip/me immediately reflects new thresholds & benefits
      const putVipRes = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/vip-config',
        headers: adminHeaders,
        payload: {
          thresholds: [0, 50, 150, 300],
          benefits: [
            {
              id: 'custom_b1',
              title: '后台热更权益',
              desc: '由独立后台配置并实时生效',
              requiredLevel: 1,
              previewOnly: false,
            },
          ],
        },
      });
      expect(putVipRes.statusCode).toBe(200);

      // 5) Grant arbitrary game item + 50 VIP_GROWTH to player
      const grantRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/grant',
        headers: adminHeaders,
        payload: {
          playerId: user.playerId,
          rewards: [
            { type: 'ITEM', itemId: sampleItemId, amount: 7 },
            { type: 'GOLD', amount: 333 },
            { type: 'VIP_GROWTH', amount: 50 },
          ],
        },
      });
      expect(grantRes.statusCode).toBe(200);
      expect(grantRes.json().player.vipLevel).toBe(1); // new VIP 1 threshold is 50!

      const stateAfterGrant = PlayerStateResponseSchema.parse(
        (
          await app.inject({
            method: 'GET',
            url: '/api/v1/player/state',
            headers: { authorization: `Bearer ${user.token}` },
          })
        ).json(),
      );
      expect(stateAfterGrant.inventory.some((inv) => inv.itemId === sampleItemId && inv.quantity >= 7)).toBe(true);

      const vipMe = VipMeResponseSchema.parse(
        (
          await app.inject({
            method: 'GET',
            url: '/api/v1/vip/me',
            headers: { authorization: `Bearer ${user.token}` },
          })
        ).json(),
      );
      expect(vipMe.level).toBe(1);
      expect(vipMe.nextLevelGrowth).toBe(150);
      expect(vipMe.benefits[0]?.title).toBe('后台热更权益');

      // 4b) 拒绝同时写入互相矛盾的成长值与等级，且不触碰已有进度。
      const inconsistent = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/grant',
        headers: adminHeaders,
        payload: { playerId: user.playerId, rewards: [], setVipGrowth: 60, setVipLevel: 3 },
      });
      expect(inconsistent.statusCode).toBe(400);
      expect(inconsistent.json().code).toBe('VALIDATION_ERROR');
      expect(inconsistent.json().message).toContain('VIP 等级与成长值不一致');

      // 4b-2) 只给等级也必须按成长值派生规则校验，不能写出超过当前配置上限的矛盾快照。
      const inconsistentLevelOnly = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/grant',
        headers: adminHeaders,
        payload: { playerId: user.playerId, rewards: [], setVipLevel: 15 },
      });
      expect(inconsistentLevelOnly.statusCode).toBe(400);
      expect(inconsistentLevelOnly.json().code).toBe('VALIDATION_ERROR');
      expect(inconsistentLevelOnly.json().message).toContain('VIP 等级与成长值不一致');

      // 4b-3) 阈值必须严格递增，否则“某等级的最低成长值”存在歧义。
      const duplicateThresholds = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/vip-config',
        headers: adminHeaders,
        payload: { thresholds: [0, 0, 100], benefits: [] },
      });
      expect(duplicateThresholds.statusCode).toBe(400);
      expect(duplicateThresholds.json().code).toBe('VALIDATION_ERROR');

      const unchangedAfterRejectedGrant = PlayerStateResponseSchema.parse(
        (
          await app.inject({
            method: 'GET',
            url: '/api/v1/player/state',
            headers: { authorization: `Bearer ${user.token}` },
          })
        ).json(),
      );
      expect(unchangedAfterRejectedGrant.player.vipGrowth).toBe(50);
      expect(unchangedAfterRejectedGrant.player.vipLevel).toBe(1);

      // 4c) 调高门槛后，玩家快照与 /vip/me 必须同时按新阈值降回派生等级，不能残留旧等级。
      const customBenefits = vipMe.benefits.map((b) => ({
        id: b.id,
        title: b.title,
        desc: b.desc,
        requiredLevel: b.requiredLevel,
        previewOnly: b.previewOnly,
      }));
      const raised = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/vip-config',
        headers: adminHeaders,
        payload: { thresholds: [0, 60, 160, 300], benefits: customBenefits },
      });
      expect(raised.statusCode).toBe(200);
      const afterRaiseState = PlayerStateResponseSchema.parse(
        (
          await app.inject({
            method: 'GET',
            url: '/api/v1/player/state',
            headers: { authorization: `Bearer ${user.token}` },
          })
        ).json(),
      );
      expect(afterRaiseState.player.vipLevel).toBe(0);
      const afterRaiseVip = VipMeResponseSchema.parse(
        (
          await app.inject({
            method: 'GET',
            url: '/api/v1/vip/me',
            headers: { authorization: `Bearer ${user.token}` },
          })
        ).json(),
      );
      expect(afterRaiseVip.level).toBe(0);
      expect(afterRaiseVip.growth).toBe(50);
      expect(afterRaiseVip.nextLevelGrowth).toBe(60);
      const restored = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/vip-config',
        headers: adminHeaders,
        payload: { thresholds: [0, 50, 150, 300], benefits: customBenefits },
      });
      expect(restored.statusCode).toBe(200);

      // 4d) 启动/热更新共用的归一流程会修复历史快照中的过期等级。
      await app.context.db.client.execute({
        sql: 'UPDATE players SET vip_level = 0 WHERE id = ?',
        args: [user.playerId],
      });
      await reconcileVipLevels(app.context);
      const afterReconcile = PlayerStateResponseSchema.parse(
        (
          await app.inject({
            method: 'GET',
            url: '/api/v1/player/state',
            headers: { authorization: `Bearer ${user.token}` },
          })
        ).json(),
      );
      expect(afterReconcile.player.vipGrowth).toBe(50);
      expect(afterReconcile.player.vipLevel).toBe(1);

      // 6) Generate CDK bundling arbitrary item & redeem it
      const cdkGenRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/cdk',
        headers: adminHeaders,
        payload: {
          code: 'JS-ADMIN-ITEM',
          batchId: 'ops_test',
          maxRedemptions: 5,
          rewards: [{ type: 'ITEM', itemId: sampleItemId, amount: 3 }],
        },
      });
      expect(cdkGenRes.statusCode).toBe(200);
      const genId = cdkGenRes.json().generated[0].id as string;

      // Disable CDK via PATCH -> redemption returns CDK_DISABLED
      const disableRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/cdk/${genId}`,
        headers: adminHeaders,
        payload: { enabled: false },
      });
      expect(disableRes.statusCode).toBe(200);

      const disabledRedeem = await app.inject({
        method: 'POST',
        url: '/api/v1/cdk/redeem',
        headers: { authorization: `Bearer ${user.token}` },
        payload: { code: 'JS-ADMIN-ITEM' },
      });
      expect(disabledRedeem.statusCode).toBe(400);
      expect(disabledRedeem.json().code).toBe('CDK_DISABLED');
    } finally {
      await app.close();
      if (previousAdminKey === undefined) delete process.env.ADMIN_CONSOLE_KEY;
      else process.env.ADMIN_CONSOLE_KEY = previousAdminKey;
    }
  });
});
