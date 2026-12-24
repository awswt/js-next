import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { resetAdminAuthRateLimitsForTests } from '../lib/admin-auth.js';

const ADMIN_KEY = 'wp25-ops-admin-secret-key';

describe('WP25 ops admin APIs, ban enforcement, mail broadcast, announcements & audit logs', () => {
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
      jwtSecret: 'wp25-jwt-secret-for-testing-only',
      now: () => clock,
      gmEnabled: true,
    });
  });

  afterEach(async () => {
    await app.close();
    if (savedAdminKey === undefined) delete process.env.ADMIN_CONSOLE_KEY;
    else process.env.ADMIN_CONSOLE_KEY = savedAdminKey;
    resetAdminAuthRateLimitsForTests();
  });

  async function registerPlayer(username: string, name: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username, password: 'password123', name },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { token: string; playerId: string; user: { id: string } };
  }

  it('bans/unbans player, blocks login and existing JWT with 403 ACCOUNT_BANNED, and writes sanitized audit logs', async () => {
    const p1 = await registerPlayer('ban_target', '封禁测试号');

    const banRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/players/${p1.playerId}/ban`,
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: { reason: '测试违规', durationMs: 60_000 },
    });
    expect(banRes.statusCode).toBe(200);
    expect(banRes.json().permanent).toBe(false);

    // 存量 JWT 访问受保护接口 -> 403 ACCOUNT_BANNED
    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/mall/overview',
      headers: { authorization: `Bearer ${p1.token}` },
    });
    expect(meRes.statusCode).toBe(403);
    expect(meRes.json().code).toBe('ACCOUNT_BANNED');

    // 重新登录 -> 403 ACCOUNT_BANNED
    const loginBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'ban_target', password: 'password123' },
    });
    expect(loginBlocked.statusCode).toBe(403);
    expect(loginBlocked.json().code).toBe('ACCOUNT_BANNED');

    // 时长过期后自动恢复
    clock += 61_000;
    const meAfterExpiry = await app.inject({
      method: 'GET',
      url: '/api/v1/mall/overview',
      headers: { authorization: `Bearer ${p1.token}` },
    });
    expect(meAfterExpiry.statusCode).toBe(200);

    // 永久封禁 + 解封
    const permBan = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/players/${p1.playerId}/ban`,
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: { reason: '永久封禁测试', durationMs: null },
    });
    expect(permBan.statusCode).toBe(200);
    expect(permBan.json().permanent).toBe(true);

    const unban = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/players/${p1.playerId}/unban`,
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    expect(unban.statusCode).toBe(200);

    const meAfterUnban = await app.inject({
      method: 'GET',
      url: '/api/v1/mall/overview',
      headers: { authorization: `Bearer ${p1.token}` },
    });
    expect(meAfterUnban.statusCode).toBe(200);

    // 审计日志检查（不含密钥明文）
    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/v1/admin/audit-logs?targetId=${p1.playerId}`,
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    expect(auditRes.statusCode).toBe(200);
    const bodyText = auditRes.body;
    expect(bodyText).not.toContain(ADMIN_KEY);
    expect(auditRes.json().items.length).toBeGreaterThanOrEqual(3);

    // CSV 导出检查
    const csvRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/audit-logs?format=csv',
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.body).toContain('player.ban');
  });

  it('broadcasts mail idempotently and filters active announcements by time window', async () => {
    const p1 = await registerPlayer('bc_user1', '群发一号');
    const p2 = await registerPlayer('bc_user2', '群发二号');

    const payload = {
      title: '维护补偿',
      body: '感谢主公支持',
      attachments: [{ type: 'GOLD', amount: 100 }],
      idempotencyKey: 'bc-idem-wp25-001',
    };
    const r1 = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/mail/broadcast',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload,
    });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().deliveredCount).toBe(2);

    // 同一 idempotencyKey 重放不会重复投递
    const r2 = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/mail/broadcast',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload,
    });
    expect(r2.statusCode).toBe(200);

    const m1 = await app.inject({
      method: 'GET',
      url: '/api/v1/mails',
      headers: { authorization: `Bearer ${p1.token}` },
    });
    expect(m1.statusCode).toBe(200);
    expect(m1.json().mails.filter((m: { title: string }) => m.title === '维护补偿').length).toBe(1);

    // 公告时间窗过滤
    const annCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/announcements',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        title: '限时维护通知',
        content: '23:55-00:10 结算维护',
        severity: 'maintenance',
        enabled: true,
        startsAt: clock - 1000,
        expiresAt: clock + 5000,
      },
    });
    expect(annCreate.statusCode).toBe(201);
    const annId = annCreate.json().announcement.id as string;

    const activeNow = await app.inject({ method: 'GET', url: '/api/v1/announcements/active' });
    expect(activeNow.statusCode).toBe(200);
    expect(activeNow.json().announcements.some((a: { id: string }) => a.id === annId)).toBe(true);

    clock += 10_000;
    const activeExpired = await app.inject({ method: 'GET', url: '/api/v1/announcements/active' });
    expect(activeExpired.json().announcements.some((a: { id: string }) => a.id === annId)).toBe(false);

    // 运营概览与 ops-config 乐观锁
    const overview = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/overview',
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().totalPlayers).toBeGreaterThanOrEqual(2);

    const flagsRead = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ops-config/ops_feature_flags',
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    expect(flagsRead.statusCode).toBe(200);
    expect(flagsRead.json().version).toBe(0);

    const flagsPut1 = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/ops-config/ops_feature_flags',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        expectedVersion: 0,
        config: {
          playerMallEnabled: true,
          eggEventEnabled: true,
          fissionPromoEnabled: false,
          crownApplyEnabled: true,
          maintenanceNotice: '测试公告',
          maintenanceWindowHint: '23:55–00:10',
        },
      },
    });
    expect(flagsPut1.statusCode).toBe(200);
    expect(flagsPut1.json().version).toBe(1);

    const flagsConflict = await app.inject({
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
          maintenanceNotice: '',
          maintenanceWindowHint: '23:55–00:10',
        },
      },
    });
    expect(flagsConflict.statusCode).toBe(409);

    // P0-2 回归：浏览器控制台传入 onlineOnly=false&bannedOnly=false 时不得误判为 true
    const browserQuery = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/players?q=&onlineOnly=false&bannedOnly=false&limit=50',
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    expect(browserQuery.statusCode).toBe(200);
    expect(browserQuery.json().total).toBeGreaterThanOrEqual(2);
    expect(browserQuery.json().items.length).toBeGreaterThanOrEqual(2);

    // P1-5 回归：ops-config 写入不存在的 ITEM 奖励 itemId 必须返回 400
    const badItemRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/ops-config/mall_goods',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        expectedVersion: 0,
        config: {
          goods: [
            {
              id: 'bad_item_pack',
              name: '无效道具礼包',
              description: '测试校验',
              category: 'daily_boost',
              priceCurrency: 'gold',
              price: 10,
              rewards: [{ type: 'ITEM', itemId: 'nonexistent_item_999999', amount: 1 }],
              limitCycle: 'daily',
              limitCount: 1,
              minLevel: 1,
              sortOrder: 10,
              enabled: true,
            },
          ],
        },
      },
    });
    expect(badItemRes.statusCode).toBe(400);
    expect(badItemRes.json().code).toBe('VALIDATION_ERROR');

    // P0-1 回归：privilege_cards 不得配置同币种全额立返（防止 0 成本无限刷 VIP）
    const zeroCostCardRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/ops-config/privilege_cards',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        expectedVersion: 0,
        config: {
          cards: [
            {
              cardType: 'weekly',
              name: '零成本刷分周卡',
              description: '应被校验拒绝',
              durationDays: 7,
              priceCurrency: 'gold',
              price: 180,
              instantRewards: [
                { type: 'GOLD', amount: 180 },
                { type: 'VIP_GROWTH', amount: 100 },
              ],
              dailyRewards: [{ type: 'STAMINA', amount: 40 }],
              enabled: true,
            },
          ],
        },
      },
    });
    expect(zeroCostCardRes.statusCode).toBe(400);
    expect(zeroCostCardRes.json().code).toBe('VALIDATION_ERROR');

    // P2-4 回归：SQL 侧分页与过滤准确返回 total
    const pagedPlayers = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/players?q=&onlineOnly=false&bannedOnly=false&page=1&limit=1',
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    expect(pagedPlayers.statusCode).toBe(200);
    expect(pagedPlayers.json().total).toBeGreaterThanOrEqual(2);
    expect(pagedPlayers.json().items.length).toBe(1);

    void p2;
  });
});
