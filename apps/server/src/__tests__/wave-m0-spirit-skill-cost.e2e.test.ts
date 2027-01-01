/**
 * Wave M0-02：灵兽技能购买价格统一（TD-SRV-055）。
 * 原版真源：js-origin SpiritBuySkillUI.cs:233-241 / 292-307 / 424-444 — 价格即 spirit_skill.price 原价，
 * 扣减 spirit.skill_money；spirit_exchange.price=30 仅用于 SpiritExchangeUI 龙珠兑换，与技能购买无关。
 * js-next 暂未建模 spirit.skill_money 钱包，按 1:1 原价以铜钱收取（见 TECHNICAL-DEBT TD-SRV-055）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  PlayerStateResponseSchema,
  SpiritMutationResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const JWT_SECRET = 'wave-m0-spirit-skill-cost-secret-0123456789';
const NOW = Date.UTC(2027, 0, 1, 8, 0, 0);
const apps: FastifyInstance[] = [];

afterEach(async () => {
  while (apps.length > 0) {
    await apps.pop()?.close();
  }
});

async function setup(username: string) {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: JWT_SECRET,
    now: () => NOW,
    authRateLimit: false,
    gmAccount: false,
    gmEnabled: false,
    redisUrl: null,
  });
  apps.push(app);
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'wave-m0-spirit-pass' },
  });
  expect(response.statusCode, response.body).toBe(201);
  const auth = AuthResponseSchema.parse(response.json());
  await setPlayer(app, auth.playerId, { level: 10, copper: 1500 });
  return { app, auth, headers: { authorization: `Bearer ${auth.token}` } };
}

async function setPlayer(
  app: FastifyInstance,
  playerId: string,
  patch: { level?: number; copper?: number; gold?: number },
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).players.update(playerId, { ...patch, updatedAt: NOW });
  });
}

async function readState(app: FastifyInstance, headers: Record<string, string>) {
  const response = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers });
  expect(response.statusCode, response.body).toBe(200);
  return PlayerStateResponseSchema.parse(response.json());
}

async function buySkill(app: FastifyInstance, headers: Record<string, string>, skillId: number) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/spirits/skills/buy',
    headers,
    payload: { skillId },
  });
}

describe('M0-02 灵兽技能购买：服务端按原版原价扣费且前后端同源', () => {
  it('正向：购买原版 skillId=4（price=20）精确扣 20 铜钱并写入已拥有技能', async () => {
    const { app, auth, headers } = await setup('m0_spirit_buy_ok');
    // ref: js-origin extracted/tables/device/spirit_skills.json id=4 price=20 buyable=true comprehend_level=1
    const response = await buySkill(app, headers, 4);
    expect(response.statusCode, response.body).toBe(200);
    const parsed = SpiritMutationResponseSchema.parse(response.json());
    expect(parsed.state.ownedSkillIds).toContain(4);
    const state = await readState(app, headers);
    // ref: SpiritBuySkillUI.cs:238/292-307/442 价格即 spirit_skill.price=20（不乘 spirit_exchange.price=30，也不乘前端旧硬编码 60）
    expect(state.player.copper).toBe(1480);
    expect(parsed.message).toContain('20');
  });

  it('负向：铜钱 19 不足支付 20 时拒绝，余额与技能均不变；补足后可买，重复购买幂等拒绝', async () => {
    const { app, auth, headers } = await setup('m0_spirit_buy_broke');
    await setPlayer(app, auth.playerId, { copper: 19 });
    const rejected = await buySkill(app, headers, 4);
    expect(rejected.statusCode, rejected.body).toBe(400);
    // ref: SpiritBuySkillUI.cs:238 余额不足不可购买；required = spirit_skills.id=4 price=20
    expect(rejected.json()).toMatchObject({
      code: 'INSUFFICIENT_RESOURCES',
      details: { resource: 'copper', required: 20, available: 19 },
    });
    const afterReject = await readState(app, headers);
    expect(afterReject.player.copper).toBe(19);
    const spiritAfterReject = await app.inject({ method: 'GET', url: '/api/v1/spirits/state', headers });
    expect(spiritAfterReject.statusCode, spiritAfterReject.body).toBe(200);
    expect(spiritAfterReject.json().ownedSkillIds).not.toContain(4);

    await setPlayer(app, auth.playerId, { copper: 20 });
    const ok = await buySkill(app, headers, 4);
    expect(ok.statusCode, ok.body).toBe(200);
    const afterOk = await readState(app, headers);
    expect(afterOk.player.copper).toBe(0);

    const duplicate = await buySkill(app, headers, 4);
    expect(duplicate.statusCode, duplicate.body).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: 'CONFLICT' });
    const afterDuplicate = await readState(app, headers);
    expect(afterDuplicate.player.copper).toBe(0);
    const spiritAfterDuplicate = await app.inject({ method: 'GET', url: '/api/v1/spirits/state', headers });
    const owned = spiritAfterDuplicate.json().ownedSkillIds as number[];
    expect(owned.filter((id) => id === 4)).toHaveLength(1);
  });
});
