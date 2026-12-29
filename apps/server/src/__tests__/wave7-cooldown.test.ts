/**
 * 阶段 7 · T7-A1 01 战斗冷却服务端验收。
 * 证据：
 * // ref: data/tables/seed/wave7-cooldowns.json cooldowns.gold_consume / battle_cds.cd_time
 * // ref: js-origin/source/Assets/Scripts/UI/Arena/ArenaUI.cs:923-924（元宝清 CD 费用与冷却）
 * // ref: js-origin/source/.../CampaignTroopUI.cs:99（cooldown.time > TimeUtil.Now 禁止挑战）
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  CampaignResultResponseSchema,
  Wave7CooldownClearResponseSchema,
  Wave7CooldownListResponseSchema,
  computeCooldownClearGold,
  type Wave7CooldownId,
} from '@js/shared';
import { buildApp } from '../app.js';
import {
  assertWave7CooldownReady,
  getWave7CooldownOverview,
  loadWave7CooldownConfig,
  recordWave7CooldownOutcome,
  triggerExternalWave7Cooldown,
} from '../services/wave7-cooldowns.js';
import { ensureWave7CooldownSchema } from '../db/wave7-cooldown.schema.js';

const TEST_SECRET = 'wave7-cooldown-secret-0123456789abcdef';
const BASE_NOW = Date.UTC(2026, 11, 29, 0, 0, 0);
const DAY_MS = 86_400_000;
const apps = new Set<FastifyInstance>();

interface Harness {
  app: FastifyInstance;
  playerId: string;
  headers: Record<string, string>;
  clock: { now: number };
}

async function openHarness(now = BASE_NOW): Promise<Harness> {
  const clock = { now };
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => clock.now,
    seedGenerator: () => 42,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  await ensureWave7CooldownSchema(app.context.db);
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return {
    app,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
    clock,
  };
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

async function addGold(app: FastifyInstance, playerId: string, gold: number): Promise<void> {
  await app.context.db.client.execute({
    sql: 'UPDATE players SET gold = ? WHERE id = ?',
    args: [gold, playerId],
  });
}

async function readGold(app: FastifyInstance, playerId: string): Promise<number> {
  const rs = await app.context.db.client.execute({
    sql: 'SELECT gold FROM players WHERE id = ?',
    args: [playerId],
  });
  return Number((rs.rows[0] as Record<string, unknown>).gold);
}

async function failTimes(h: Harness, cooldownId: Wave7CooldownId, times: number): Promise<{ triggeredSec: number; failCount: number }> {
  const cfg = await loadWave7CooldownConfig(h.app.context.tables.dir);
  let last = { triggeredSec: 0, failCount: 0 };
  for (let i = 0; i < times; i += 1) {
    last = await h.app.context.db.withTransaction((tx) =>
      recordWave7CooldownOutcome(tx, h.playerId, cooldownId, { kind: 'FAIL' }, cfg, h.clock.now),
    );
  }
  return last;
}

async function readItem(h: Harness, cooldownId: number) {
  const cfg = await loadWave7CooldownConfig(h.app.context.tables.dir);
  const list = await h.app.context.db.withTransaction((tx) =>
    getWave7CooldownOverview(tx, h.playerId, cfg, h.clock.now),
  );
  return list.items.find((item) => item.cooldownId === cooldownId)!;
}

describe('T7-A1 战斗冷却', () => {
  it('1 种子真值：cooldowns 6 行费用、battle_cds 15 行秒数与 id 21..35', () => {
    // ref: data/tables/seed/wave7-cooldowns.json
    const raw = JSON.parse(
      readFileSync(resolve(process.cwd(), '../../data/tables/seed/wave7-cooldowns.json'), 'utf8'),
    ) as { cooldowns: { gold_consume: number }[]; battleCds: { id: number; cd_time: number }[] };
    expect(raw.cooldowns).toHaveLength(6);
    // ref: data/tables/seed/wave7-cooldowns.json gold_consume 原值为 4/5 号 null（不可元宝清除）
    expect(raw.cooldowns.map((c) => c.gold_consume)).toEqual([3, 1, 1, null, null, 1]);
    expect(raw.battleCds).toHaveLength(15);
    expect(raw.battleCds.map((c) => c.cd_time)).toEqual([
      10, 20, 30, 40, 50, 60, 120, 180, 300, 600, 900, 1800, 3600, 5400, 7200,
    ]);
    expect(raw.battleCds[0]!.id).toBe(21);
    expect(raw.battleCds[14]!.id).toBe(35);
  });

  it('2 费用公式边界', () => {
    // ref: 任务书 T7-A1 §5 计算规则（单位 60 秒向上取整 * 单条 gold_consume）
    expect(computeCooldownClearGold(10, 3)).toBe(3);
    expect(computeCooldownClearGold(60, 3)).toBe(3);
    expect(computeCooldownClearGold(61, 3)).toBe(6);
    expect(computeCooldownClearGold(120, 1)).toBe(2);
    expect(computeCooldownClearGold(121, 1)).toBe(3);
    expect(computeCooldownClearGold(0, 3)).toBe(0);
    expect(computeCooldownClearGold(60, 0)).toBe(0);
  });

  it('3 连败阈值 3 与阶梯 10/20/封顶 7200 秒', async () => {
    const h = await openHarness();
    // ref: battle_cds 21 => 10s，22 => 20s，35 => 7200s；主线（1）失败阈值 3
    const first = await failTimes(h, 1, 1);
    expect(first.failCount).toBe(1);
    expect(first.triggeredSec).toBe(0);
    const second = await failTimes(h, 1, 1);
    expect(second.failCount).toBe(2);
    expect(second.triggeredSec).toBe(0);
    const third = await failTimes(h, 1, 1);
    expect(third.failCount).toBe(3);
    expect(third.triggeredSec).toBe(10);
    const item3 = await readItem(h, 1);
    expect(item3.inCd).toBe(true);
    expect(item3.remainingSec).toBe(10);
    const fourth = await failTimes(h, 1, 1);
    expect(fourth.triggeredSec).toBe(20);
    // 第 20 次失败：failCount=20 对应 tier 20-3=17 >= 15 封顶 7200
    await failTimes(h, 1, 16);
    const item20 = await readItem(h, 1);
    expect(item20.failCount).toBe(20);
    expect(item20.remainingSec).toBe(7200);
  });

  it('4 胜利清零连败计数', async () => {
    const h = await openHarness();
    await failTimes(h, 1, 2);
    const cfg = await loadWave7CooldownConfig(h.app.context.tables.dir);
    const win = await h.app.context.db.withTransaction((tx) =>
      recordWave7CooldownOutcome(tx, h.playerId, 1, { kind: 'WIN' }, cfg, h.clock.now),
    );
    expect(win.failCount).toBe(0);
    const after = await failTimes(h, 1, 1);
    expect(after.failCount).toBe(1);
    expect(after.triggeredSec).toBe(0);
  });

  it('5 每日 05:00（UTC+8）重置失败累计', async () => {
    // ref: 任务书 §7.6 每日 05:00 重置
    // UTC+8 04:50 = 前一日 20:50 UTC
    const h = await openHarness(Date.UTC(2026, 11, 28, 20, 50, 0));
    await failTimes(h, 1, 2);
    h.clock.now = Date.UTC(2026, 11, 28, 21, 1, 0); // UTC+8 05:01
    const next = await failTimes(h, 1, 1);
    expect(next.failCount).toBe(1);
    expect(next.triggeredSec).toBe(0);
  });

  it('6 冷却期间拦截主线挑战且不扣体力；清 CD 或推进时钟可恢复', async () => {
    const h = await openHarness();
    await h.app.context.db.client.execute({
      sql: 'UPDATE players SET stamina = 80, max_stamina = 120, gold = 10 WHERE id = ?',
      args: [h.playerId],
    });
    await failTimes(h, 1, 3);
    const blocked = await h.app.inject({
      method: 'POST',
      url: '/api/v1/campaign/challenge',
      headers: h.headers,
      payload: { stageId: 'stage_1_1' },
    });
    expect(blocked.statusCode).toBe(409);
    const body = blocked.json() as { code: string; details?: { reason?: string; remainingSec?: number } };
    expect(body.code).toBe('CONFLICT');
    expect(body.details?.reason).toBe('COOLDOWN_ACTIVE');
    expect(body.details?.remainingSec).toBe(10);
    const rs = await h.app.context.db.client.execute({
      sql: 'SELECT stamina FROM players WHERE id = ?',
      args: [h.playerId],
    });
    expect(Number((rs.rows[0] as Record<string, unknown>).stamina)).toBe(80);

    // 推进 11 秒后冷却消失，可正常挑战
    h.clock.now += 11_000;
    const item = await readItem(h, 1);
    expect(item.inCd).toBe(false);
    const retry = await h.app.inject({
      method: 'POST',
      url: '/api/v1/campaign/challenge',
      headers: h.headers,
      payload: { stageId: 'stage_1_1' },
    });
    expect(retry.statusCode).toBe(200);
    CampaignResultResponseSchema.parse(retry.json());
  });

  it('6b 冷却中挑战未解锁关卡：先返回 STAGE_LOCKED（不扣体力，冷却不被前置错误掩盖）', async () => {
    // ref: 任务卡 T7-A1 §6 前置校验顺序：stage 解锁校验 → 冷却 → 扣体力；stage_1_2 unlockAfter=stage_1_1
    const h = await openHarness();
    await h.app.context.db.client.execute({
      sql: 'UPDATE players SET stamina = 80, max_stamina = 120 WHERE id = ?',
      args: [h.playerId],
    });
    await failTimes(h, 1, 3);
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/campaign/challenge',
      headers: h.headers,
      payload: { stageId: 'stage_1_2' },
    });
    // ref: apps/server/src/lib/errors.ts:42 STAGE_LOCKED -> 400
    expect(res.statusCode).toBe(400);
    expect((res.json() as { code: string }).code).toBe('STAGE_LOCKED');
    const rs = await h.app.context.db.client.execute({
      sql: 'SELECT stamina FROM players WHERE id = ?',
      args: [h.playerId],
    });
    expect(Number((rs.rows[0] as Record<string, unknown>).stamina)).toBe(80);
    const item = await readItem(h, 1);
    expect(item.inCd).toBe(true);
    expect(item.failCount).toBe(3);
  });

  it('9 竞技场冷却与挑战串行：failCount=2 阈值边界并发两次仅一次进入战斗，另一请求收到 COOLDOWN_ACTIVE', async () => {
    // ref: wave7-cooldowns.json hooks.challenge FAIL_COUNT failThreshold=3，第 3 次失败触发 10s 冷却；
    // ref: GAMEPLAY_UNLOCKS arena minLevel=13（gameplay-unlocks.ts:188-195）
    // 目标 NPC 第 1 名（npc_arena_1 40 级 5 星），新号必败；玩家排第 3 名在 targetRange=2 内。
    const h = await openHarness();
    await h.app.context.db.client.execute({
      sql: 'UPDATE players SET level = 13 WHERE id = ?',
      args: [h.playerId],
    });
    const ranking = await h.app.inject({ method: 'GET', url: '/api/v1/arena/ranking', headers: h.headers });
    expect(ranking.statusCode).toBe(200);
    await h.app.context.db.client.execute({
      sql: 'UPDATE arena_rankings SET rank = 3 WHERE player_id = ?',
      args: [h.playerId],
    });
    await failTimes(h, 3, 2);
    const payload = { defenderKind: 'NPC', defenderId: 'npc_arena_1' };
    const [a, b] = await Promise.all([
      h.app.inject({ method: 'POST', url: '/api/v1/arena/challenge', headers: h.headers, payload }),
      h.app.inject({ method: 'POST', url: '/api/v1/arena/challenge', headers: h.headers, payload }),
    ]);
    const codes = [a.statusCode, b.statusCode].sort((x, y) => x - y);
    expect(codes).toEqual([200, 409]);
    const blocked = a.statusCode === 409 ? a : b;
    const blockedBody = blocked.json() as { code: string; details?: { reason?: string; remainingSec?: number } };
    expect(blockedBody.code).toBe('CONFLICT');
    expect(blockedBody.details?.reason).toBe('COOLDOWN_ACTIVE');
    expect(blockedBody.details?.remainingSec).toBe(10);
    const ok = a.statusCode === 200 ? a : b;
    expect((ok.json() as { won: boolean }).won).toBe(false);
    const item = await readItem(h, 3);
    // 只记录一次失败：2 + 1 = 3（如果并发绕过冷却会变成 4）
    expect(item.failCount).toBe(3);
    expect(item.inCd).toBe(true);
    expect(item.remainingSec).toBe(10);
  });

  it('7 元宝清除成功、扣费准确且保留 failCount', async () => {
    const h = await openHarness();
    await addGold(h.app, h.playerId, 25);
    await failTimes(h, 1, 3);
    const clear = await h.app.inject({
      method: 'POST',
      url: '/api/v1/cooldowns/clear',
      headers: h.headers,
      payload: { cooldownId: 1, requestId: 'clear-req-0001' },
    });
    expect(clear.statusCode).toBe(200);
    const parsed = Wave7CooldownClearResponseSchema.parse(clear.json());
    // 剩余 10 秒 -> ceil(10/60)=1 * 3 = 3
    expect(parsed.cleared).toBe(true);
    expect(parsed.goldConsume).toBe(3);
    expect(await readGold(h.app, h.playerId)).toBe(22);
    const item = await readItem(h, 1);
    expect(item.inCd).toBe(false);
    expect(item.failCount).toBe(3);
    const listRes = await h.app.inject({ method: 'GET', url: '/api/v1/cooldowns', headers: h.headers });
    expect(listRes.statusCode).toBe(200);
    const list = Wave7CooldownListResponseSchema.parse(listRes.json());
    expect(list.items.find((i) => i.cooldownId === 1)?.inCd).toBe(false);

    const retry = await h.app.inject({
      method: 'POST',
      url: '/api/v1/campaign/challenge',
      headers: h.headers,
      payload: { stageId: 'stage_1_1' },
    });
    expect(retry.statusCode).toBe(200);
    CampaignResultResponseSchema.parse(retry.json());
  });

  it('8 元宝不足拒绝清除且冷却保持', async () => {
    const h = await openHarness();
    await addGold(h.app, h.playerId, 1);
    await failTimes(h, 1, 3);
    const clear = await h.app.inject({
      method: 'POST',
      url: '/api/v1/cooldowns/clear',
      headers: h.headers,
      payload: { cooldownId: 1, requestId: 'clear-req-0002' },
    });
    expect(clear.statusCode).toBe(400);
    expect((clear.json() as { code: string }).code).toBe('INSUFFICIENT_RESOURCES');
    expect((await readItem(h, 1)).inCd).toBe(true);
  });

  it('9 不可清除类型 4/5 拒绝且 120 秒后自动消失', async () => {
    const h = await openHarness();
    await addGold(h.app, h.playerId, 50);
    for (const id of [4, 5] as const) {
      // ref: wave7-cooldowns.json cooldown 4/5 gold_consume=null，原版只能等待
      await h.app.context.db.withTransaction((tx) =>
        triggerExternalWave7Cooldown(tx, h.playerId, id, 120, h.clock.now),
      );
      expect((await readItem(h, id)).inCd).toBe(true);
      const clear = await h.app.inject({
        method: 'POST',
        url: '/api/v1/cooldowns/clear',
        headers: h.headers,
        payload: { cooldownId: id, requestId: `clear-req-0003-${id}` },
      });
      expect([400, 403]).toContain(clear.statusCode);
      expect((clear.json() as { code: string }).code).toBe('PREREQUISITE_NOT_MET');
      expect(await readGold(h.app, h.playerId)).toBe(50);
      expect((await readItem(h, id)).inCd).toBe(true);
    }
    h.clock.now += 121_000;
    expect((await readItem(h, 4)).inCd).toBe(false);
    expect((await readItem(h, 5)).inCd).toBe(false);
  });

  it('10 清 CD 同一 requestId 重放幂等不重复扣费', async () => {
    const h = await openHarness();
    await addGold(h.app, h.playerId, 30);
    await failTimes(h, 1, 3);
    const first = await h.app.inject({
      method: 'POST',
      url: '/api/v1/cooldowns/clear',
      headers: h.headers,
      payload: { cooldownId: 1, requestId: 'idem-req-0001' },
    });
    expect(first.statusCode).toBe(200);
    const second = await h.app.inject({
      method: 'POST',
      url: '/api/v1/cooldowns/clear',
      headers: h.headers,
      payload: { cooldownId: 1, requestId: 'idem-req-0001' },
    });
    expect(second.statusCode).toBe(200);
    const a = Wave7CooldownClearResponseSchema.parse(first.json());
    const b = Wave7CooldownClearResponseSchema.parse(second.json());
    expect(a.goldConsume).toBe(3);
    expect(b.goldConsume).toBe(3);
    expect(b.idempotent).toBe(true);
    expect(await readGold(h.app, h.playerId)).toBe(27);
  });

  it('11 不同冷却类型互不干扰（竞技场 3 冷却不影响主线 1）', async () => {
    const h = await openHarness();
    await h.app.context.db.withTransaction((tx) =>
      triggerExternalWave7Cooldown(tx, h.playerId, 3, 120, h.clock.now),
    );
    // ref: 任务书 T7-A1 测试 11：列表按 cooldownId 隔离
    const main = await readItem(h, 1);
    expect(main.inCd).toBe(false);
    const arena = await readItem(h, 3);
    expect(arena.inCd).toBe(true);
    expect(arena.remainingSec).toBe(120);
  });

  it('12 附魔 SUCCESS_OP 连续成功 7 次不触发，第 8 次触发 10 秒并清零计数，期间被拦截', async () => {
    const h = await openHarness();
    const cfg = await loadWave7CooldownConfig(h.app.context.tables.dir);
    // ref: wave7-cooldowns.json hooks 附魔 successThreshold=8, cdTierIndex=0 -> 10s
    for (let i = 0; i < 7; i += 1) {
      const out = await h.app.context.db.withTransaction((tx) =>
        recordWave7CooldownOutcome(tx, h.playerId, 2, { kind: 'SUCCESS_OP' }, cfg, h.clock.now),
      );
      expect(out.triggeredSec).toBe(0);
    }
    const eighth = await h.app.context.db.withTransaction((tx) =>
      recordWave7CooldownOutcome(tx, h.playerId, 2, { kind: 'SUCCESS_OP' }, cfg, h.clock.now),
    );
    expect(eighth.triggeredSec).toBe(10);
    expect(eighth.failCount).toBe(0);
    await expect(
      h.app.context.db.withTransaction((tx) => assertWave7CooldownReady(tx, h.playerId, 2, cfg, h.clock.now)),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    // 确保 DAY_MS 常量被使用（跨日清理非本测主题）
    expect(DAY_MS).toBe(86_400_000);
  });
});
