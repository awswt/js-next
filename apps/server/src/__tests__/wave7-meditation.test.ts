/**
 * 阶段 7 · T7-A3 42 打坐冥想（主城挂机经验气泡）服务端验收。
 * 证据：
 * // ref: docs/plans/PHASE-7-TASK-LIST.md T7-A3 §8 后端 1~10
 * // ref: data/tables/seed/wave7-meditation.json meditationExps / rules
 * // ref: js-origin/source/Assembly-CSharp/MeditationUI.cs:58-126（perMin、整分钟收益、addExp(exp, bGeneral:true)）
 * // ref: js-origin/source/Assembly-CSharp/RootUI.cs:736-750（med_countdown=120s 无操作自动开始）
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  MeditationClaimResponseSchema,
  MeditationStateResponseSchema,
  applyPlayerExpGain,
  computeMeditationExp,
  getEffectiveMeditationSeconds,
  type MeditationClaimResponse,
} from '@js/shared';
import { buildApp } from '../app.js';

const TEST_SECRET = 'wave7-meditation-secret-0123456789abcdef';
const BASE_NOW = Date.UTC(2026, 11, 29, 0, 0, 0);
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

async function getState(h: Harness) {
  const res = await h.app.inject({ method: 'GET', url: '/api/v1/idle-meditation/state', headers: h.headers });
  expect(res.statusCode).toBe(200);
  return MeditationStateResponseSchema.parse(res.json());
}

async function postStart(h: Harness) {
  const res = await h.app.inject({ method: 'POST', url: '/api/v1/idle-meditation/start', headers: h.headers, payload: {} });
  expect(res.statusCode).toBe(200);
  return MeditationStateResponseSchema.parse(res.json());
}

async function postClaim(h: Harness): Promise<MeditationClaimResponse> {
  const res = await h.app.inject({ method: 'POST', url: '/api/v1/idle-meditation/claim', headers: h.headers, payload: {} });
  expect(res.statusCode).toBe(200);
  return MeditationClaimResponseSchema.parse(res.json());
}

async function readPlayer(h: Harness): Promise<{ level: number; exp: number }> {
  const rs = await h.app.context.db.client.execute({
    sql: 'SELECT level, exp FROM players WHERE id = ?',
    args: [h.playerId],
  });
  const row = rs.rows[0] as Record<string, unknown>;
  return { level: Number(row.level), exp: Number(row.exp) };
}

async function sql(h: Harness, text: string, args: unknown[] = []): Promise<void> {
  await h.app.context.db.client.execute({ sql: text, args: args as Array<string | number | null> });
}

/** 插入两个上阵武将并挂到阵容 slot1/slot2（ref: rewards.ts:187-199 按 player_formations 上阵英雄发 HERO_EXP）。 */
async function deployTwoHeroes(h: Harness): Promise<Array<{ id: string; exp: number }>> {
  const now = h.clock.now;
  const ids = ['hero-med-a', 'hero-med-b'];
  for (const [i, id] of ids.entries()) {
    await sql(
      h,
      'INSERT INTO player_heroes (id, player_id, template_id, level, star, exp, is_main_hero, equipment_json, amulet_id, created_at, updated_at) VALUES (?, ?, ?, 1, 1, ?, 0, ?, NULL, ?, ?)',
      [id, h.playerId, `90${i + 1}`, 100 + i * 50, '{}', now, now],
    );
  }
  const frs = await h.app.context.db.client.execute({
    sql: 'SELECT player_id FROM player_formations WHERE player_id = ?',
    args: [h.playerId],
  });
  if (frs.rows.length === 0) {
    await sql(
      h,
      'INSERT INTO player_formations (player_id, slot1, slot2, updated_at) VALUES (?, ?, ?, ?)',
      [h.playerId, ids[0], ids[1], now],
    );
  } else {
    await sql(h, 'UPDATE player_formations SET slot1 = ?, slot2 = ?, updated_at = ? WHERE player_id = ?', [
      ids[0],
      ids[1],
      now,
      h.playerId,
    ]);
  }
  const hrs = await h.app.context.db.client.execute({
    sql: 'SELECT id, exp FROM player_heroes WHERE player_id = ? ORDER BY id',
    args: [h.playerId],
  });
  return hrs.rows.map((r) => {
    const row = r as Record<string, unknown>;
    return { id: String(row.id), exp: Number(row.exp) };
  });
}

async function readHeroes(h: Harness): Promise<Array<{ id: string; exp: number }>> {
  const hrs = await h.app.context.db.client.execute({
    sql: 'SELECT id, exp FROM player_heroes WHERE player_id = ? ORDER BY id',
    args: [h.playerId],
  });
  return hrs.rows.map((r) => {
    const row = r as Record<string, unknown>;
    return { id: String(row.id), exp: Number(row.exp) };
  });
}

describe('T7-A3 42 打坐冥想 · 服务端', () => {
  it('#1 种子真值：meditationExps 共 110 行，id 1..110 连续且 exp === 150 + id', () => {
    // ref: data/tables/seed/wave7-meditation.json meditationExps（任务卡 §8 后端 #1）
    const seed = JSON.parse(
      readFileSync(resolve(process.cwd(), '../../data/tables/seed/wave7-meditation.json'), 'utf8'),
    ) as { meditationExps: Array<{ id: number; exp: number }> };
    expect(seed.meditationExps).toHaveLength(110);
    seed.meditationExps.forEach((row, idx) => {
      expect(row.id).toBe(idx + 1);
      expect(row.exp).toBe(150 + row.id);
    });
    expect(seed.meditationExps[0]!.exp).toBe(151);
    expect(seed.meditationExps[29]!.exp).toBe(180);
    expect(seed.meditationExps[109]!.exp).toBe(260);
  });

  it('#2 VIP 封顶、整分钟截断与 8 小时经验纯函数边界', () => {
    // ref: wave7-meditation.json rules vipThreshold=2 / vipBelowCapSec=28800 / vipAtOrAboveCapSec=86400
    // ref: js-origin/source/Assembly-CSharp/MeditationUI.cs 整分钟 exp = expPerMin * (int)(time / 60)
    const rules = { userOpenLevel: 1, vipThreshold: 2, vipBelowCapSec: 28800, vipAtOrAboveCapSec: 86400, bubbleShowAfterSec: 60, tickIntervalSec: 1 };
    expect(getEffectiveMeditationSeconds(BASE_NOW, BASE_NOW + 30000 * 1000, 0, rules)).toBe(28800);
    expect(getEffectiveMeditationSeconds(BASE_NOW, BASE_NOW + 30000 * 1000, 1, rules)).toBe(28800);
    expect(getEffectiveMeditationSeconds(BASE_NOW, BASE_NOW + 80000 * 1000, 2, rules)).toBe(80000);
    expect(getEffectiveMeditationSeconds(BASE_NOW, BASE_NOW + 86400 * 1000, 3, rules)).toBe(86400);
    expect(getEffectiveMeditationSeconds(BASE_NOW, BASE_NOW + 90000 * 1000, 2, rules)).toBe(86400);
    expect(computeMeditationExp(59, 180)).toBe(0);
    expect(computeMeditationExp(60, 180)).toBe(180);
    expect(computeMeditationExp(119, 180)).toBe(180);
    expect(computeMeditationExp(120, 180)).toBe(360);
    // 8 小时满 180/分 = 28800/60*180 = 86400
    expect(computeMeditationExp(28800, 180)).toBe(86400);
  });

  it('#3 Lv.1 新号立即可用：GET /state 返回 200 且 perMinuteExp=151', async () => {
    // ref: 任务卡 §8 后端 #3；meditationExps id=1 exp=151
    const h = await openHarness();
    const state = await getState(h);
    expect(state.active).toBe(false);
    expect(state.claimableExp).toBe(0);
    expect(state.perMinuteExp).toBe(151);
    expect(state.idleAutoStartSec).toBe(120);
  });

  it('#4 Start 幂等：30 秒后再次 start 不重置 meditationStartMs', async () => {
    // ref: 任务卡 §8 后端 #4；MeditationUI.cs Start 已开始不重计
    const h = await openHarness();
    const first = await postStart(h);
    expect(first.meditationStartMs).toBe(BASE_NOW);
    h.clock.now = BASE_NOW + 30_000;
    const second = await postStart(h);
    expect(second.meditationStartMs).toBe(BASE_NOW);
    expect(second.effectiveSec).toBe(30);
    expect(second.active).toBe(true);
  });

  it('#5 60 秒气泡阈值：59s bubbleReady=false，60s bubbleReady=true/minutesCompleted=1/claimableExp=151', async () => {
    // ref: wave7-meditation.json rules.bubbleShowAfterSec=60
    const h = await openHarness();
    await postStart(h);
    h.clock.now = BASE_NOW + 59_000;
    const at59 = await getState(h);
    expect(at59.bubbleReady).toBe(false);
    expect(at59.minutesCompleted).toBe(0);
    expect(at59.claimableExp).toBe(0);
    h.clock.now = BASE_NOW + 60_000;
    const at60 = await getState(h);
    expect(at60.bubbleReady).toBe(true);
    expect(at60.minutesCompleted).toBe(1);
    expect(at60.claimableExp).toBe(151);
  });

  it('#6 领取 3 分 20 秒（453 经验）：主公与上阵武将各 +453，计时行清零', async () => {
    // ref: 任务卡 §8 后端 #6；MeditationUI.cs:117 addExp(exp, bGeneral:true)
    const h = await openHarness();
    await sql(h, 'UPDATE players SET level = 1, exp = 0 WHERE id = ?', [h.playerId]);
    const heroBefore = await deployTwoHeroes(h);
    expect(heroBefore.length).toBeGreaterThanOrEqual(2);
    const before = await readPlayer(h);
    expect(before).toEqual({ level: 1, exp: 0 });
    await postStart(h);
    h.clock.now = BASE_NOW + (3 * 60 + 20) * 1000;
    const claim = await postClaim(h);
    expect(claim.exp).toBe(3 * 151);
    expect(claim.meditationStartMs).toBe(0);
    const expected = applyPlayerExpGain(before.level, before.exp, 453);
    const after = await readPlayer(h);
    expect(after).toEqual({ level: expected.level, exp: expected.exp });
    const heroAfter = await readHeroes(h);
    const frs = await h.app.context.db.client.execute({
      sql: 'SELECT slot0, slot1, slot2, slot3, slot4, slot5, slot6, slot7, slot8 FROM player_formations WHERE player_id = ?',
      args: [h.playerId],
    });
    const frow = frs.rows[0] as Record<string, unknown>;
    const deployedIds = new Set(['slot0','slot1','slot2','slot3','slot4','slot5','slot6','slot7','slot8']
      .map((k) => frow[k])
      .filter((v): v is string => typeof v === 'string' && v.length > 0));
    expect(deployedIds.has('hero-med-a')).toBe(true);
    expect(deployedIds.has('hero-med-b')).toBe(true);
    for (const b of heroBefore) {
      const a = heroAfter.find((x) => x.id === b.id);
      expect(a, `hero ${b.id} 应存在`).toBeDefined();
      expect(a!.exp - b.exp, `hero ${b.id} 上阵状态差值`).toBe(deployedIds.has(b.id) ? 453 : 0);
    }
    const rows = await h.app.context.db.client.execute({
      sql: 'SELECT meditation_start_ms FROM wave7_idle_meditation WHERE player_id = ?',
      args: [h.playerId],
    });
    expect(Number((rows.rows[0] as Record<string, unknown>).meditation_start_ms)).toBe(0);
  });

  it('#7 领取后清零：再次 start 开启新轮次，未过 1 分钟立即 claim 返回 0 且不改主公经验', async () => {
    // ref: 任务卡 §8 后端 #7
    const h = await openHarness();
    await sql(h, 'UPDATE players SET level = 1, exp = 0 WHERE id = ?', [h.playerId]);
    await postStart(h);
    h.clock.now = BASE_NOW + 200_000;
    const firstClaim = await postClaim(h);
    expect(firstClaim.exp).toBe(453);
    const before = await readPlayer(h);
    const restarted = await postStart(h);
    expect(restarted.meditationStartMs).toBe(BASE_NOW + 200_000);
    expect(restarted.meditationStartMs).toBeGreaterThan(BASE_NOW);
    expect(restarted.effectiveSec).toBe(0);
    const zero = await postClaim(h);
    expect(zero.exp).toBe(0);
    expect(zero.meditationStartMs).toBe(0);
    expect(await readPlayer(h)).toEqual(before);
  });

  it('#8 并发领取防重：5 个并发 claim 仅一次 exp>0，总增幅恰为 1510', async () => {
    // ref: 任务卡 §8 后端 #8；事务内 players.findByIdForUpdate 原子行锁
    const h = await openHarness();
    await sql(h, 'UPDATE players SET level = 1, exp = 0 WHERE id = ?', [h.playerId]);
    const before = await readPlayer(h);
    await postStart(h);
    h.clock.now = BASE_NOW + 600_000; // 10 分钟
    const results = await Promise.all(Array.from({ length: 5 }, () => postClaim(h)));
    const positives = results.filter((r) => r.exp > 0);
    expect(positives).toHaveLength(1);
    expect(positives[0]!.exp).toBe(10 * 151);
    expect(results.filter((r) => r.exp === 0)).toHaveLength(4);
    const expected = applyPlayerExpGain(before.level, before.exp, 10 * 151);
    expect(await readPlayer(h)).toEqual({ level: expected.level, exp: expected.exp });
  });

  it('#9 VIP0 跨 12 小时：按 8 小时上限 480 分钟发 480*151 经验', async () => {
    // ref: wave7-meditation.json vipBelowCapSec=28800；任务卡 §8 后端 #9
    const h = await openHarness();
    await sql(h, 'UPDATE players SET level = 1, exp = 0, vip_level = 0 WHERE id = ?', [h.playerId]);
    const before = await readPlayer(h);
    await postStart(h);
    h.clock.now = BASE_NOW + 12 * 3600 * 1000;
    const claim = await postClaim(h);
    expect(claim.exp).toBe(480 * 151);
    const expected = applyPlayerExpGain(before.level, before.exp, 480 * 151);
    expect(await readPlayer(h)).toEqual({ level: expected.level, exp: expected.exp });
  });

  it('#10 与 WP9 府邸冥想 player_meditation 数据完全隔离', async () => {
    // ref: 任务卡 §8 后端 #10；本卡只写独立表 wave7_idle_meditation
    const h = await openHarness();
    const existsRs = await h.app.context.db.client.execute({
      sql: "SELECT name FROM sqlite_master WHERE type='table' AND name='player_meditation'",
      args: [],
    });
    const hasWp9 = existsRs.rows.length > 0;
    const readWp9 = async () => {
      if (!hasWp9) return { count: 0, snapshot: '[]' };
      const rs = await h.app.context.db.client.execute({
        sql: 'SELECT * FROM player_meditation ORDER BY player_id',
        args: [],
      });
      return { count: rs.rows.length, snapshot: JSON.stringify(rs.rows) };
    };
    const before = await readWp9();
    await postStart(h);
    h.clock.now = BASE_NOW + 60_000;
    const claim = await postClaim(h);
    expect(claim.exp).toBe(151);
    const after = await readWp9();
    expect(after).toEqual(before);
  });

  it('审查修复：start 重开新一轮不清零累计 total_claimed_exp（upsert 仅更新计时列）', async () => {
    // ref: 任务卡 T7-A3 §4 状态列 total_claimed_exp 只由 claim 累加；§5.7 重进/重开不丢既得权益
    const h = await openHarness();
    await sql(h, 'UPDATE players SET level = 1, exp = 0 WHERE id = ?', [h.playerId]);
    await postStart(h);
    h.clock.now = BASE_NOW + 120_000; // 2 分钟
    const first = await postClaim(h);
    expect(first.exp).toBe(2 * 151);
    const t2 = h.clock.now;
    const restarted = await postStart(h);
    expect(restarted.meditationStartMs).toBe(t2);
    // 首轮领取后主公升级，每分钟经验随等级变化（seed meditationExps），用服务端当前级值断言
    const stateAtT2 = await getState(h);
    h.clock.now = t2 + 60_000; // 再 1 分钟
    const second = await postClaim(h);
    expect(second.exp).toBe(stateAtT2.perMinuteExp);
    expect(second.exp).not.toBe(0);
    const rs = await h.app.context.db.client.execute({
      sql: 'SELECT total_claimed_exp, last_claim_at_ms FROM wave7_idle_meditation WHERE player_id = ?',
      args: [h.playerId],
    });
    const row = rs.rows[0] as Record<string, unknown>;
    expect(Number(row.total_claimed_exp)).toBe(first.exp + second.exp);
    expect(Number(row.last_claim_at_ms)).toBe(h.clock.now);
  });
});
