import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { resetAdminAuthRateLimitsForTests } from '../lib/admin-auth.js';

const ADMIN_KEY = 'wp30-mall-test-admin-key';

describe('WP30 embedded player mall server flows', () => {
  let app: FastifyInstance;
  let clock = 1_800_000_000_000;
  let savedAdminKey: string | undefined;

  beforeEach(async () => {
    savedAdminKey = process.env.ADMIN_CONSOLE_KEY;
    process.env.ADMIN_CONSOLE_KEY = ADMIN_KEY;
    resetAdminAuthRateLimitsForTests();
    clock = 1_800_000_000_000;
    app = await buildApp({
      databaseUrl: ':memory:',
      jwtSecret: 'wp30-jwt-secret-for-testing-only',
      now: () => clock,
      paymentChannelsEnabled: false,
    });
  });

  afterEach(async () => {
    await app.close();
    if (savedAdminKey === undefined) delete process.env.ADMIN_CONSOLE_KEY;
    else process.env.ADMIN_CONSOLE_KEY = savedAdminKey;
    resetAdminAuthRateLimitsForTests();
  });

  async function setupRichPlayer() {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'mall_hero', password: 'password123', name: '商城主公' },
    });
    expect(reg.statusCode).toBe(201);
    const { token, playerId } = reg.json() as { token: string; playerId: string };

    const grant = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/grant',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        playerId,
        rewards: [
          { type: 'GOLD', amount: 5000 },
          { type: 'COPPER', amount: 50000 },
        ],
      },
    });
    expect(grant.statusCode).toBe(200);
    return { token, playerId };
  }

  it('enforces idempotency and daily purchase limits on mall goods', async () => {
    const { token } = await setupRichPlayer();

    const overview = await app.inject({
      method: 'GET',
      url: '/api/v1/mall/overview',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().paymentChannelsEnabled).toBe(false);

    // 购买限购 1 次的 daily_spirit_pack（幂等重放）
    const buy1 = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/buy',
      headers: { authorization: `Bearer ${token}` },
      payload: { goodId: 'daily_spirit_pack', quantity: 1, requestId: 'mall-idem-001' },
    });
    expect(buy1.statusCode).toBe(200);
    expect(buy1.json().idempotentReplay).toBe(false);

    const buyReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/buy',
      headers: { authorization: `Bearer ${token}` },
      payload: { goodId: 'daily_spirit_pack', quantity: 1, requestId: 'mall-idem-001' },
    });
    expect(buyReplay.statusCode).toBe(200);
    expect(buyReplay.json().idempotentReplay).toBe(true);

    // 同日新请求超限购 -> 409 SHOP_LIMIT_REACHED
    const buyOver = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/buy',
      headers: { authorization: `Bearer ${token}` },
      payload: { goodId: 'daily_spirit_pack', quantity: 1, requestId: 'mall-idem-002' },
    });
    expect(buyOver.statusCode).toBe(409);
    expect(buyOver.json().code).toBe('SHOP_LIMIT_REACHED');
  });

  it('supports privilege card activation, same-day dedup, and next-day claim', async () => {
    const { token } = await setupRichPlayer();

    const act = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/privilege/activate',
      headers: { authorization: `Bearer ${token}` },
      payload: { cardType: 'weekly', requestId: 'pcard-act-001' },
    });
    expect(act.statusCode).toBe(200);
    expect(act.json().active).toBe(true);

    const claim1 = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/privilege/claim',
      headers: { authorization: `Bearer ${token}` },
      payload: { cardType: 'weekly' },
    });
    expect(claim1.statusCode).toBe(200);
    expect(claim1.json().canClaimToday).toBe(false);

    const claimDup = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/privilege/claim',
      headers: { authorization: `Bearer ${token}` },
      payload: { cardType: 'weekly' },
    });
    expect(claimDup.statusCode).toBe(409);

    // 跨日后可再次领取
    clock += 86_400_000;
    const claimNextDay = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/privilege/claim',
      headers: { authorization: `Bearer ${token}` },
      payload: { cardType: 'weekly' },
    });
    expect(claimNextDay.statusCode).toBe(200);
  });

  it('runs golden egg single/ten draws with pity guarantee, idempotency, and crown review flow', async () => {
    const { token, playerId } = await setupRichPlayer();

    // 连续抽 2 次十连（默认保底 20），必中至少一次大奖
    const draw1 = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/egg/draw',
      headers: { authorization: `Bearer ${token}` },
      payload: { count: 10, requestId: 'egg-draw-001' },
    });
    expect(draw1.statusCode).toBe(200);
    expect(draw1.json().results.length).toBe(10);

    const drawReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/egg/draw',
      headers: { authorization: `Bearer ${token}` },
      payload: { count: 10, requestId: 'egg-draw-001' },
    });
    expect(drawReplay.statusCode).toBe(200);
    expect(drawReplay.json().idempotentReplay).toBe(true);

    const draw2 = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/egg/draw',
      headers: { authorization: `Bearer ${token}` },
      payload: { count: 10, requestId: 'egg-draw-002' },
    });
    expect(draw2.statusCode).toBe(200);
    const allResults = [...draw1.json().results, ...draw2.json().results];
    expect(allResults.some((r: { isGrandPrize: boolean }) => r.isGrandPrize)).toBe(true);

    // 冠名申请 -> 后台审核通过 -> 自动发系统邮件
    const applyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/crown/apply',
      headers: { authorization: `Bearer ${token}` },
      payload: { requestedTitle: '天下第一服', note: '纪念冠名' },
    });
    expect(applyRes.statusCode).toBe(201);
    const appId = applyRes.json().application.id as string;

    const reviewRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/crown-applications/${appId}/review`,
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: { decision: 'approved', reviewNote: '审核通过' },
    });
    expect(reviewRes.statusCode).toBe(200);
    expect(reviewRes.json().application.status).toBe('approved');

    const mailRes = await app.inject({
      method: 'GET',
      url: '/api/v1/mails',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(mailRes.statusCode).toBe(200);
    expect(mailRes.json().mails.some((m: { title: string }) => m.title.includes('冠名审核通过'))).toBe(true);

    // 消费流水可见
    const ledger = await app.inject({
      method: 'GET',
      url: '/api/v1/mall/ledger',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(ledger.statusCode).toBe(200);
    expect(ledger.json().consumeEntries.length).toBeGreaterThanOrEqual(2);

    // 充值法币下单在 PAYMENT_CHANNELS_ENABLED=false 时仍返回 403
    const payOrder = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/orders',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        productKind: 'direct_recharge',
        productRefId: 'tier_6',
        amountCents: 600,
        idempotencyKey: 'pay-disabled-001',
      },
    });
    expect(payOrder.statusCode).toBe(403);
    void playerId;
  });

  it('enforces P0/P1/P2 mall safety invariants: privilege net cost, idempotency, stack cap, replay under disabled mall, egg replay conflict, and pending crown cap', async () => {
    const { token } = await setupRichPlayer();

    const beforeOverview = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/mall/overview',
        headers: { authorization: `Bearer ${token}` },
      })
    ).json();
    const startGold = beforeOverview.wallet.gold as number;

    // P0-1 & P1-1: 激活周卡净扣 180 金币（不返还同额金币），同 requestId 幂等重放不重复扣费/续期
    const act1 = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/privilege/activate',
      headers: { authorization: `Bearer ${token}` },
      payload: { cardType: 'weekly', requestId: 'pcard-idem-0001' },
    });
    expect(act1.statusCode).toBe(200);
    expect(act1.json().wallet.gold).toBe(startGold - 180);
    const firstExpiresAt = act1.json().expiresAt as number;

    const act1Replay = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/privilege/activate',
      headers: { authorization: `Bearer ${token}` },
      payload: { cardType: 'weekly', requestId: 'pcard-idem-0001' },
    });
    expect(act1Replay.statusCode).toBe(200);
    expect(act1Replay.json().idempotentReplay).toBe(true);
    expect(act1Replay.json().expiresAt).toBe(firstExpiresAt);
    expect(act1Replay.json().wallet.gold).toBe(startGold - 180);

    // 复用同一 requestId 激活不同卡种必须返回 409
    const act1Conflict = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/privilege/activate',
      headers: { authorization: `Bearer ${token}` },
      payload: { cardType: 'monthly', requestId: 'pcard-idem-0001' },
    });
    expect(act1Conflict.statusCode).toBe(409);

    // P0-1: 周卡最多累计 21 天（3 次），第 4 次续费必须被 409 拒绝
    const act2 = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/privilege/activate',
      headers: { authorization: `Bearer ${token}` },
      payload: { cardType: 'weekly', requestId: 'pcard-idem-0002' },
    });
    expect(act2.statusCode).toBe(200);
    const act3 = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/privilege/activate',
      headers: { authorization: `Bearer ${token}` },
      payload: { cardType: 'weekly', requestId: 'pcard-idem-0003' },
    });
    expect(act3.statusCode).toBe(200);
    const act4Cap = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/privilege/activate',
      headers: { authorization: `Bearer ${token}` },
      payload: { cardType: 'weekly', requestId: 'pcard-idem-0004' },
    });
    expect(act4Cap.statusCode).toBe(409);

    // 先完成一次礼包购买与一次砸蛋单抽，验证后续边界
    const buyOk = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/buy',
      headers: { authorization: `Bearer ${token}` },
      payload: { goodId: 'daily_stamina_pack', quantity: 1, requestId: 'buy-replay-check-01' },
    });
    expect(buyOk.statusCode).toBe(200);

    const eggSingle = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/egg/draw',
      headers: { authorization: `Bearer ${token}` },
      payload: { count: 1, requestId: 'egg-mismatch-check-01' },
    });
    expect(eggSingle.statusCode).toBe(200);

    // P1-5: 砸蛋同 requestId 不同 count 返回 409
    const eggMismatch = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/egg/draw',
      headers: { authorization: `Bearer ${token}` },
      payload: { count: 10, requestId: 'egg-mismatch-check-01' },
    });
    expect(eggMismatch.statusCode).toBe(409);

    // P2-3: 自助冠名待审核上限 3 条，第 4 条返回 409
    for (let i = 1; i <= 3; i += 1) {
      const c = await app.inject({
        method: 'POST',
        url: '/api/v1/mall/crown/apply',
        headers: { authorization: `Bearer ${token}` },
        payload: { requestedTitle: `冠名区${i}`, note: '测试' },
      });
      expect(c.statusCode).toBe(201);
    }
    const crown4 = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/crown/apply',
      headers: { authorization: `Bearer ${token}` },
      payload: { requestedTitle: '冠名区4', note: '应超限' },
    });
    expect(crown4.statusCode).toBe(409);

    // 关闭 playerMallEnabled 开关
    const disableMall = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/ops-config/ops_feature_flags',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        expectedVersion: 0,
        config: {
          playerMallEnabled: false,
          eggEventEnabled: true,
          fissionPromoEnabled: false,
          crownApplyEnabled: true,
          maintenanceNotice: '维护中',
          maintenanceWindowHint: '23:55–00:10',
        },
      },
    });
    expect(disableMall.statusCode).toBe(200);

    // P1-1: playerMallEnabled=false 时拒绝特权卡新购与每日领奖
    const blockedActivate = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/privilege/activate',
      headers: { authorization: `Bearer ${token}` },
      payload: { cardType: 'monthly', requestId: 'pcard-blocked-0001' },
    });
    expect(blockedActivate.statusCode).toBe(403);

    const blockedClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/privilege/claim',
      headers: { authorization: `Bearer ${token}` },
      payload: { cardType: 'weekly' },
    });
    expect(blockedClaim.statusCode).toBe(403);

    // P1-5: 已完成的购买在商城关闭后用同一 requestId 重试仍返回幂等成功结果
    const buyReplayAfterDisable = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/buy',
      headers: { authorization: `Bearer ${token}` },
      payload: { goodId: 'daily_stamina_pack', quantity: 1, requestId: 'buy-replay-check-01' },
    });
    expect(buyReplayAfterDisable.statusCode).toBe(200);
    expect(buyReplayAfterDisable.json().idempotentReplay).toBe(true);
  });
});
