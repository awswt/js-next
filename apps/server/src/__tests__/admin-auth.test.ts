import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { resetAdminAuthRateLimitsForTests } from '../lib/admin-auth.js';

const ADMIN_KEY = 'wp24-test-admin-key-secret';

describe('WP24 unified admin-auth guard', () => {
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
      jwtSecret: 'wp24-jwt-secret-key-for-testing',
      now: () => clock,
      gmEnabled: true,
      gmAllowedUsernames: ['gm_tester'],
    });
  });

  afterEach(async () => {
    await app.close();
    if (savedAdminKey === undefined) delete process.env.ADMIN_CONSOLE_KEY;
    else process.env.ADMIN_CONSOLE_KEY = savedAdminKey;
    resetAdminAuthRateLimitsForTests();
  });

  it('fails closed with 403 when ADMIN_CONSOLE_KEY is missing', async () => {
    delete process.env.ADMIN_CONSOLE_KEY;
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/bootstrap',
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('FORBIDDEN');
  });

  it('rejects wrong admin key with 401 and rate-limits after 10 failures across admin routes', async () => {
    for (let i = 0; i < 10; i += 1) {
      const url = i % 2 === 0 ? '/api/v1/admin/bootstrap' : '/api/v1/admin/events/windows';
      const res = await app.inject({
        method: 'GET',
        url,
        headers: { 'x-admin-key': 'wrong-key' },
      });
      expect(res.statusCode).toBe(401);
    }
    const blocked = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/bootstrap',
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().code).toBe('RATE_LIMITED');
  });

  it('clears failure bucket after a valid key before hitting limit', async () => {
    for (let i = 0; i < 5; i += 1) {
      const bad = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/bootstrap',
        headers: { 'x-admin-key': 'wrong-key' },
      });
      expect(bad.statusCode).toBe(401);
    }
    const ok = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/bootstrap',
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    expect(ok.statusCode).toBe(200);

    for (let i = 0; i < 5; i += 1) {
      const bad = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/bootstrap',
        headers: { 'x-admin-key': 'wrong-key' },
      });
      expect(bad.statusCode).toBe(401);
    }
  });

  it('rejects ordinary player Bearer token on both endpoints and allows GM Bearer only on event admin', async () => {
    const playerReg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'normal_p1', password: 'password123', name: '普通玩家' },
    });
    expect(playerReg.statusCode).toBe(201);
    const playerToken = playerReg.json().token as string;

    const gmReg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'gm_tester', password: 'password123', name: 'GM测试' },
    });
    expect(gmReg.statusCode).toBe(201);
    const gmToken = gmReg.json().token as string;

    const playerOnEvent = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/events/windows',
      headers: { authorization: `Bearer ${playerToken}` },
    });
    expect(playerOnEvent.statusCode).toBe(403);

    const gmOnEvent = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/events/windows',
      headers: { authorization: `Bearer ${gmToken}` },
    });
    expect(gmOnEvent.statusCode).toBe(200);

    // /admin/bootstrap 默认仅认 X-Admin-Key，不接受 GM Bearer
    const gmOnBootstrap = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/bootstrap',
      headers: { authorization: `Bearer ${gmToken}` },
    });
    expect(gmOnBootstrap.statusCode).toBe(401);

    // P1-4 回归：被封禁的 GM 账号即使持有未过期 JWT 也不得再通过 allowGmBearer 访问后台
    const gmPlayerId = gmReg.json().playerId as string;
    const banGm = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/players/${gmPlayerId}/ban`,
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: { reason: 'GM 离职停权', durationMs: null },
    });
    expect(banGm.statusCode).toBe(200);

    const bannedGmOnEvent = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/events/windows',
      headers: { authorization: `Bearer ${gmToken}` },
    });
    expect(bannedGmOnEvent.statusCode).toBe(403);
    expect(bannedGmOnEvent.json().code).toBe('ACCOUNT_BANNED');
  });
});
