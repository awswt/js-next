/**
 * 阶段 7 · T7-A2 41 木人机关（无限连斩爬层）服务端验收。
 * 证据：
 * // ref: docs/plans/PHASE-7-TASK-LIST.md T7-A2 §4 公式 / §7 服务 / §9 后端测试 #1~#12
 * // ref: data/tables/seed/wave7-wood-war.json settings / rules / templates / kindModifiers
 * // ref: js-origin/source/Assembly-CSharp/WoodWarUI.cs:613-638（calcChallengeUILevel）
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  WoodWarChallengeResponseSchema,
  WoodWarClaimResponseSchema,
  WoodWarFastCompleteResponseSchema,
  WoodWarInfoResponseSchema,
  WoodWarLastReplayResponseSchema,
  WoodWarRankingResponseSchema,
  applyPlayerExpGain,
  calcWoodWarUiLevel,
  compareWoodWarRank,
  getWoodWarDayKey,
  getWoodWarNextRefreshMs,
  woodWarEnemyStar,
} from '@js/shared';
import { buildApp } from '../app.js';
import { exportPlayerBackup } from '../services/backup.js';
import { buildConfiguredEnemyUnits } from '../services/arena.js';
import { loadWoodWarCfg } from '../services/wood-war.js';
import { simulateWoodWarRun } from '../services/wood-war-battle.js';

const TEST_SECRET = 'wave7-wood-war-secret-0123456789abcdef';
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

async function sql(h: Harness, text: string, args: unknown[] = []): Promise<void> {
  await h.app.context.db.client.execute({ sql: text, args: args as Array<string | number | null> });
}

async function queryRows<T = Record<string, unknown>>(h: Harness, text: string, args: unknown[] = []): Promise<T[]> {
  const rs = await h.app.context.db.client.execute({ sql: text, args: args as Array<string | number | null> });
  return rs.rows as T[];
}

async function setPlayerLevel(h: Harness, level: number): Promise<void> {
  await sql(h, 'UPDATE players SET level = ? WHERE id = ?', [level, h.playerId]);
}

async function setVip(h: Harness, vipLevel: number): Promise<void> {
  await sql(h, 'UPDATE players SET vip_level = ? WHERE id = ?', [vipLevel, h.playerId]);
}

/** 上阵 9 名高等级武将（真实模板关羽/张飞/赵云等），用于稳定击破多波木人。 */
async function deployHeroes(h: Harness, level: number, star: number): Promise<void> {
  const now = h.clock.now;
  const templates = [
    'hero_gen_67',
    'hero_gen_68',
    'hero_gen_69',
    'hero_gen_101',
    'hero_gen_96',
    'hero_gen_102',
    'hero_gen_95',
    'hero_gen_76',
    'hero_gen_77',
  ];
  // 新号自带初始武将；先清理再写入受控测试阵容。
  await sql(h, 'DELETE FROM player_heroes WHERE player_id = ?', [h.playerId]);
  await sql(h, 'DELETE FROM player_formations WHERE player_id = ?', [h.playerId]);
  for (const [i, templateId] of templates.entries()) {
    const id = `hero-ww-${h.playerId}-${templateId}`;
    await sql(
      h,
      'INSERT INTO player_heroes (id, player_id, template_id, level, star, exp, is_main_hero, equipment_json, amulet_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, 0, ?, NULL, ?, ?)',
      [id, h.playerId, templateId, level, star, '{}', now, now],
    );
  }
  await sql(
    h,
    'INSERT INTO player_formations (player_id, slot0, slot1, slot2, slot3, slot4, slot5, slot6, slot7, slot8, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [h.playerId, ...templates.map((t) => `hero-ww-${h.playerId}-${t}`), now],
  );
}

async function getInfo(h: Harness) {
  const res = await h.app.inject({ method: 'GET', url: '/api/v1/wood-war/info', headers: h.headers });
  expect(res.statusCode).toBe(200);
  return WoodWarInfoResponseSchema.parse(res.json());
}

async function postChallenge(h: Harness) {
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/v1/wood-war/challenge',
    headers: h.headers,
    payload: { requestId: `req-${h.playerId}-${h.clock.now}` },
  });
  return { res, body: res.statusCode === 200 ? WoodWarChallengeResponseSchema.parse(res.json()) : null };
}

async function postClaim(h: Harness) {
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/v1/wood-war/claim',
    headers: h.headers,
    payload: { requestId: `claim-${h.playerId}-${h.clock.now}` },
  });
  expect(res.statusCode).toBe(200);
  return WoodWarClaimResponseSchema.parse(res.json());
}

async function postFast(h: Harness) {
  return h.app.inject({
    method: 'POST',
    url: '/api/v1/wood-war/fast-complete',
    headers: h.headers,
    payload: { requestId: `fast-${h.playerId}-${h.clock.now}` },
  });
}

async function playerExp(h: Harness): Promise<number> {
  const rows = await queryRows<{ exp: number }>(h, 'SELECT exp FROM players WHERE id = ?', [h.playerId]);
  return Number(rows[0]!.exp);
}

async function playerLevel(h: Harness): Promise<number> {
  const rows = await queryRows<{ level: number }>(h, 'SELECT level FROM players WHERE id = ?', [h.playerId]);
  return Number(rows[0]!.level);
}

async function reputation(h: Harness): Promise<number> {
  const rows = await queryRows<{ reputation: number }>(
    h,
    'SELECT reputation FROM player_reputation WHERE player_id = ?',
    [h.playerId],
  );
  return rows.length > 0 ? Number(rows[0]!.reputation) : 0;
}

// ref: data/tables/seed/wave7-wood-war.json rules.waveMilestones（waves → exp）
const WAVE_MILESTONE_EXP: ReadonlyArray<readonly [number, number]> = [
  [1, 10000],
  [2, 20000],
  [3, 40000],
  [5, 80000],
  [8, 120000],
  [10, 150000],
  [15, 180000],
  [20, 200000],
];
// ref: data/tables/seed/wave7-wood-war.json rules.tierExpBase=8000（第 1 层 = 8000）
const TIER1_EXP = 8000;

function expectedClaimExp(reachedLayer: number, waveCount: number): number {
  let total = TIER1_EXP * reachedLayer;
  for (const [waves, exp] of WAVE_MILESTONE_EXP) {
    if (waveCount >= waves) total += exp;
  }
  return total;
}

describe('T7-A2 §4 木人机关共享纯函数', () => {
  it('#1 业务日键与下次刷新：UTC+8 20:00 切日（19:59:59→20:00:00 跨日，次日 20:00 刷新）', () => {
    // ref: T7-A2 §4.1 平铺 tick 15min 后 haveMinute<75.999 时 day=30-hour=20，即 20:00 日切
    const before = Date.UTC(2026, 11, 29, 11, 59, 59); // UTC+8 2026-12-29 19:59:59
    const after = Date.UTC(2026, 11, 29, 12, 0, 0); // UTC+8 2026-12-29 20:00:00
    expect(getWoodWarDayKey(before)).toBe('2026-12-28');
    expect(getWoodWarDayKey(after)).toBe('2026-12-29');
    // ref: settings.refresh_time=72000（20 时）
    expect(getWoodWarNextRefreshMs(before, 72000)).toBe(Date.UTC(2026, 11, 29, 12, 0, 0));
    expect(getWoodWarNextRefreshMs(Date.UTC(2026, 11, 29, 13, 0, 0), 72000)).toBe(
      Date.UTC(2026, 11, 30, 12, 0, 0),
    );
    // ref: WoodWarUI.cs:613-638 calcChallengeUILevel（30→1，34→1，35→2，185→32）
    expect(calcWoodWarUiLevel(0)).toBe(0);
    expect(calcWoodWarUiLevel(29)).toBe(0);
    expect(calcWoodWarUiLevel(30)).toBe(1);
    expect(calcWoodWarUiLevel(34)).toBe(1);
    expect(calcWoodWarUiLevel(35)).toBe(2);
    expect(calcWoodWarUiLevel(185)).toBe(32);
    expect(calcWoodWarUiLevel(999)).toBe(32);
    // ref: T7-A2 §4 排名比较器：波数降序优先
    const a = { waveCount: 10, challengeLevel: 30, totalDamage: 900, enemyCount: 30, achievedAt: 100, playerId: 'a' };
    const b = { waveCount: 9, challengeLevel: 35, totalDamage: 9999, enemyCount: 99, achievedAt: 1, playerId: 'b' };
    expect(compareWoodWarRank(a, b)).toBeLessThan(0);
    expect(compareWoodWarRank(b, a)).toBeGreaterThan(0);
  });

  it('#2 种子表完整：32 模板（idcampaign 201..）、8 波里程碑、7 排名档、6 kindModifiers', async () => {
    // ref: data/tables/seed/wave7-wood-war.json
    const h = await openHarness();
    const { readFile } = await import('node:fs/promises');
    const { resolve } = await import('node:path');
    const seedPath = resolve(h.app.context.tables.dir, 'wave7-wood-war.json');
    const seed = JSON.parse(await readFile(seedPath, 'utf8')) as {
      settings: { user_open_level: number; start_level: number; refresh_time: number; fast_challenge_vip: number; fast_challenge_times: number; max_turn: number; level_increase: number };
      rules: { maxTurn: number; passWavesRequired: number; tierExpBase: number; maxRankRewarded: number; waveMilestones: Array<{ waves: number; exp: number }>; rankRewardTiers: Array<{ from: number; to: number; exp: number; reputation: number }> };
      templates: Array<{ id: number; challenge_level: number; idcampaign: number }>;
    };
    expect(seed.settings).toMatchObject({
      user_open_level: 30,
      start_level: 30,
      refresh_time: 72000,
      fast_challenge_vip: 3,
      fast_challenge_times: 1,
      max_turn: 10,
      level_increase: 5,
    });
    expect(seed.templates).toHaveLength(32);
    expect(seed.templates[0]).toMatchObject({ id: 1, challenge_level: 30 });
    expect(seed.templates[31]).toMatchObject({ id: 32, challenge_level: 185 });
    // ref: 种子 templates：id 1..32 连续、challenge_level 30 起每档 +5，idcampaign 指向已存在的战役编队
    expect(seed.templates.every((t, i) => t.id === i + 1 && t.challenge_level === 30 + i * 5)).toBe(true);
    expect(seed.templates.every((t) => typeof t.idcampaign === 'number' && t.idcampaign > 0)).toBe(true);
    expect(seed.rules.waveMilestones.map((m) => [m.waves, m.exp])).toEqual([
      [1, 10000],
      [2, 20000],
      [3, 40000],
      [5, 80000],
      [8, 120000],
      [10, 150000],
      [15, 180000],
      [20, 200000],
    ]);
    expect(seed.rules.rankRewardTiers.map((t) => [t.from, t.to, t.exp, t.reputation])).toEqual([
      [1, 1, 300000, 1000],
      [2, 2, 240000, 800],
      [3, 3, 180000, 600],
      [4, 5, 120000, 450],
      [6, 10, 80000, 300],
      [11, 20, 50000, 200],
      [21, 50, 30000, 100],
    ]);
    expect(seed.rules).toMatchObject({ maxTurn: 10, passWavesRequired: 5, tierExpBase: 8000, maxRankRewarded: 50 });
    const raw = JSON.parse(await readFile(seedPath, 'utf8')) as { kindModifiers?: Record<string, unknown> };
    expect(Object.keys(raw.kindModifiers ?? {})).toEqual(
      expect.arrayContaining(['NORMAL_A', 'NORMAL_B', 'NORMAL_C', 'NORMAL_D', 'BOSS_COPPER', 'BOSS_FIRE']),
    );
  });
});

describe('T7-A2 §7/§9 木人机关服务端', () => {
  it('#3 等级门槛：Lv.29 拒绝挑战与信息（403 且提示需 30 级）；Lv.30 放行', async () => {
    // ref: settings.user_open_level=30
    const h = await openHarness();
    await setPlayerLevel(h, 29);
    for (const [method, url] of [
      ['GET', '/api/v1/wood-war/info'],
      ['POST', '/api/v1/wood-war/challenge'],
      ['POST', '/api/v1/wood-war/claim'],
      ['POST', '/api/v1/wood-war/fast-complete'],
      ['GET', '/api/v1/wood-war/ranking'],
      ['GET', '/api/v1/wood-war/last-replay'],
    ] as const) {
      const res = await h.app.inject({
        method,
        url,
        headers: h.headers,
        ...(method === 'POST' ? { payload: { requestId: 'req-lv29-test' } } : {}),
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().message).toContain('30');
    }
    await setPlayerLevel(h, 30);
    const info = await getInfo(h);
    expect(info.maxLayer).toBe(32);
    expect(info.status.player.challengeLevel).toBe(30);
    expect(info.status.player.nextChallengeLevel).toBe(30);
  });

  it('#5 首次挑战：高星阵容成功击破 ≥5 波升层（30→35），返回可播 report 与 next 层', async () => {
    // ref: T7-A2 §7 challenge 战斗 10 回合；§9 #5 升层逻辑
    const h = await openHarness();
    await setPlayerLevel(h, 30);
    await deployHeroes(h, 300, 6);
    const actBefore = await h.app.inject({ method: 'GET', url: '/api/v1/activity', headers: h.headers });
    expect(actBefore.statusCode).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=16 tips='木人等级突破第二层' need_clear_times=1
    expect(actBefore.json().activityQuests.items.find((i: { id: number }) => i.id === 16).progress).toBe(0);
    const { res, body } = await postChallenge(h);
    expect(res.statusCode).toBe(200);
    const out = body!;
    expect(out.waveCount).toBeGreaterThanOrEqual(5);
    expect(out.levelFinished).toBe(true);
    expect(out.nextChallengeLevel).toBe(35);
    expect(out.reportCount).toBeGreaterThanOrEqual(out.waveCount);
    expect(out.reportCount).toBe(out.replayPayload.reports.length);
    expect(out.replayPayload.startTurnIndices[0]).toBe(0);
    for (let i = 1; i < out.replayPayload.startTurnIndices.length; i += 1) {
      expect(out.replayPayload.startTurnIndices[i]!).toBeGreaterThan(out.replayPayload.startTurnIndices[i - 1]!);
    }
    // 每段报告的敌方单位都是木人（armyCatalog 木人* 命名）
    for (const report of out.replayPayload.reports as Array<{
      finalUnits: Array<{ side: string; name: string }>;
    }>) {
      const enemies = report.finalUnits.filter((u) => u.side === 'ENEMY');
      expect(enemies.length).toBeGreaterThan(0);
      expect(enemies.every((u) => u.name.startsWith('木人'))).toBe(true);
    }
    expect(out.enemyCount).toBeGreaterThan(0);
    expect(out.totalDamage).toBeGreaterThan(0);
    expect(out.roundsUsed).toBe(10);
    expect(out.noticeText).toContain('35');
    expect(out.rewardStatus.player.rank).toBe(1);
    expect(out.rewardStatus.player.canTake).toBe(true);
    expect(out.rewardStatus.player.nextChallengeLevel).toBe(35);
    // 正向：30→35 即进入第 2 层，活动任务 id16 进度 +1 可领
    const actAfter = await h.app.inject({ method: 'GET', url: '/api/v1/activity', headers: h.headers });
    expect(actAfter.statusCode).toBe(200);
    const item16 = actAfter.json().activityQuests.items.find((i: { id: number }) => i.id === 16);
    expect(item16.progress).toBe(1);
    expect(item16.claimable).toBe(true);
    const claimRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/activity/quest-templates/16/claim',
      headers: h.headers,
      payload: {},
    });
    expect(claimRes.statusCode).toBe(200);
    const dupClaim = await h.app.inject({
      method: 'POST',
      url: '/api/v1/activity/quest-templates/16/claim',
      headers: h.headers,
      payload: {},
    });
    expect(dupClaim.statusCode).toBe(409);
    // 再次挑战从 35 级（第 2 层）开始
    const second = await postChallenge(h);
    expect(second.res.statusCode).toBe(200);
    // 已达标后再次突破不重复累计（目标 1 封顶）
    const actSecond = await h.app.inject({ method: 'GET', url: '/api/v1/activity', headers: h.headers });
    expect(actSecond.json().activityQuests.items.find((i: { id: number }) => i.id === 16).progress).toBe(1);
    const infoAfter = await getInfo(h);
    expect(infoAfter.status.player.nextChallengeLevel).toBe(40);
    expect(infoAfter.lastReplaySummary?.hasReplay).toBe(true);
    expect(infoAfter.lastReplaySummary?.waveCount).toBe(second.body!.waveCount);
  });

  it('#4 连斩模拟器确定性：同 seed 同输入两次结果完全一致、≤10 回合、startTurnIndices 递增', async () => {
    // ref: T7-A2 §6 simulateWoodWarRun 确定性；§9 #4
    const h = await openHarness();
    const tables = h.app.context.tables;
    const cfg = await loadWoodWarCfg(tables.dir);
    const templates = [
      'hero_gen_67',
      'hero_gen_68',
      'hero_gen_69',
      'hero_gen_101',
      'hero_gen_96',
      'hero_gen_102',
      'hero_gen_95',
      'hero_gen_76',
      'hero_gen_77',
    ];
    const playerUnits = buildConfiguredEnemyUnits(
      tables,
      templates.map((templateId, slot) => ({ templateId, level: 300, star: 6, slot })),
      'ww-sim',
    ).map((unit) => ({ ...unit, side: 'PLAYER' as const }));
    const run = () =>
      simulateWoodWarRun({
        tables,
        seed: 12345,
        maxTurn: cfg.rules.maxTurn,
        challengeLevel: 30,
        idcampaign: 201,
        playerUnits,
        cfg,
        starForLevel: woodWarEnemyStar,
      });
    const first = run();
    const second = run();
    expect(second).toEqual(first);
    expect(first.waveCount).toBeGreaterThanOrEqual(5);
    expect(first.roundsUsed).toBeLessThanOrEqual(10);
    expect(first.startTurnIndices[0]).toBe(0);
    expect(first.startTurnIndices).toHaveLength(first.reports.length);
    for (let i = 1; i < first.startTurnIndices.length; i += 1) {
      expect(first.startTurnIndices[i]!).toBeGreaterThan(first.startTurnIndices[i - 1]!);
    }
    expect(first.usedAllTurns).toBe(true);
  });

  it('#7 每日不限次普通挑战：连续 5 次 /challenge 全部 200（与 WP11 次数隔离）', async () => {
    // ref: T7-A2 §9 #7
    const h = await openHarness();
    await setPlayerLevel(h, 30);
    await deployHeroes(h, 300, 6);
    for (let i = 0; i < 5; i += 1) {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/v1/wood-war/challenge',
        headers: h.headers,
        payload: { requestId: `daily-free-challenge-${i}` },
      });
      expect(res.statusCode).toBe(200);
    }
  });

  it('#6 领取里程碑：首次领取 = 8000（首层）+ 已达成波次档位之和，发真实 PLAYER_EXP；重复领取 0', async () => {
    // ref: T7-A2 §9 #6 首层 8000 + 已达成波次档位之和，重复领取 0 且已领记录持久化
    const h = await openHarness();
    await setPlayerLevel(h, 30);
    await deployHeroes(h, 300, 6);
    const { body } = await postChallenge(h);
    const waveCount = body!.waveCount;
    const expBefore = await playerExp(h);
    const levelBefore = await playerLevel(h);
    const first = await postClaim(h);
    const expected = expectedClaimExp(1, waveCount);
    expect(first.claimed).toBe(true);
    expect(first.expGranted).toBe(expected);
    expect(first.bonuses.length).toBeGreaterThanOrEqual(2);
    expect(first.bonuses.some((b) => b.type === 'TIER' && b.label.includes('第1层'))).toBe(true);
    expect(first.bonuses.some((b) => b.type === 'WAVE' && b.label.includes('1波敌人'))).toBe(true);
    // 主公经验走原版 Character.addExp 同构的升级结算（applyPlayerExpGain）
    const expectedGain = applyPlayerExpGain(levelBefore, expBefore, expected);
    expect(await playerLevel(h)).toBe(expectedGain.level);
    expect(await playerExp(h)).toBe(expectedGain.exp);
    expect(first.rewardStatus.player.canTake).toBe(false);
    expect(first.rewardStatus.player.bonuses).toEqual([]);
    const second = await postClaim(h);
    expect(second.claimed).toBe(false);
    expect(second.expGranted).toBe(0);
    expect(second.bonuses).toEqual([]);
    expect(await playerLevel(h)).toBe(expectedGain.level);
    expect(await playerExp(h)).toBe(expectedGain.exp);
    const profileRows = await queryRows<{ claimed_tier_keys_json: string; claimed_wave_keys_json: string }>(
      h,
      'SELECT claimed_tier_keys_json, claimed_wave_keys_json FROM wave7_wood_war_profiles WHERE player_id = ?',
      [h.playerId],
    );
    expect(JSON.parse(profileRows[0]!.claimed_tier_keys_json) as string[]).toContain('L1');
    expect(JSON.parse(profileRows[0]!.claimed_wave_keys_json) as string[]).toContain('W1');
  });

  it('#7 尚未挑战时领取返回 claimed=false/expGranted=0，不发经验', async () => {
    // ref: T7-A2 §7 claim 无奖励分支；§9 #7
    const h = await openHarness();
    await setPlayerLevel(h, 30);
    const expBefore = await playerExp(h);
    const claim = await postClaim(h);
    expect(claim.claimed).toBe(false);
    expect(claim.expGranted).toBe(0);
    expect(claim.bonuses).toEqual([]);
    expect(await playerExp(h)).toBe(expBefore);
  });

  it('#8 快速挑战：VIP<3 拒（403）；VIP3 一次性成功并写 lastBattle；同一业务日再次拒；次日刷新恢复次数且保留层进度', async () => {
    // ref: settings.fast_challenge_vip=3 / fast_challenge_times=1；§9 #8
    const h = await openHarness();
    await setPlayerLevel(h, 30);
    await deployHeroes(h, 300, 6);
    const denied = await postFast(h);
    expect(denied.statusCode).toBe(403);
    expect(denied.json().message).toContain('VIP3');
    expect(denied.json().details?.reason).toBe('VIP_REQUIRED');
    await setVip(h, 3);
    const ok = await postFast(h);
    expect(ok.statusCode).toBe(200);
    const fast = WoodWarFastCompleteResponseSchema.parse(ok.json());
    // ref: PHASE-7-TASK-LIST T6 #4 L1796-1797：首战刷新出可领里程碑（首层+波次档位）→ REWARD；与 levelFinished 无关
    expect(fast.state).toBe('REWARD');
    expect(fast.status.player.canTake).toBe(true);
    expect(fast.waveCount).toBeGreaterThanOrEqual(5);
    expect(fast.levelFinished).toBe(true);
    expect(fast.status.player.fastChallengeLeftTimes).toBe(0);
    expect(fast.status.player.nextChallengeLevel).toBe(35);
    const info = await getInfo(h);
    expect(info.lastReplaySummary?.hasReplay).toBe(true);
    const replayRes = await h.app.inject({ method: 'GET', url: '/api/v1/wood-war/last-replay', headers: h.headers });
    expect(replayRes.statusCode).toBe(200);
    const replay = WoodWarLastReplayResponseSchema.parse(replayRes.json());
    expect(replay.hasReplay).toBe(true);
    expect(replay.reports.length).toBeGreaterThan(0);
    expect(replay.waveCount).toBe(fast.waveCount);
    expect(replay.challengeLevel).toBe(30);
    const again = await postFast(h);
    expect(again.statusCode).toBe(403);
    expect(again.json().message).toContain('今日已用完快速挑战');
    expect(again.json().details?.reason).toBe('FAST_CHALLENGE_EXHAUSTED');
    // 次日 UTC+8 20:00 后（+24h）业务日切换
    h.clock.now += 86_400_000;
    const nextInfo = await getInfo(h);
    expect(nextInfo.status.player.fastChallengeLeftTimes).toBe(1);
    expect(nextInfo.status.player.nextChallengeLevel).toBe(35);
  });

  it('#8b 快速挑战：同日先快速再领奖（canTake 变 false）后重置次数重打同层 → state=FINISH（levelFinished 不决定 state）', async () => {
    // ref: PHASE-7-TASK-LIST T6 #4 L1796-1797（can_take 是否存在新可领里程碑决定 REWARD/FINISH）；L2058（FORM/Failed 只走组阵异常，不产出 FAILED）
    const h = await openHarness();
    await setPlayerLevel(h, 30);
    await deployHeroes(h, 300, 6);
    await setVip(h, 3);
    const first = await postFast(h);
    expect(first.statusCode).toBe(200);
    const fast1 = WoodWarFastCompleteResponseSchema.parse(first.json());
    expect(fast1.state).toBe('REWARD');
    expect(fast1.status.player.canTake).toBe(true);
    const claim = await postClaim(h);
    expect(claim.claimed).toBe(true);
    expect(claim.expGranted).toBeGreaterThan(0);
    expect(claim.bonuses.length).toBeGreaterThan(0);
    const infoAfterClaim = await getInfo(h);
    expect(infoAfterClaim.status.player.canTake).toBe(false);
    // 重置快速次数并把挑战层拨回 30，同一测试种子 42 重打同一层：里程碑已领完 → 无新可领 → FINISH
    await sql(h, 'UPDATE wave7_wood_war_profiles SET fast_used = 0 WHERE player_id = ?', [h.playerId]);
    await sql(h, 'UPDATE wave7_wood_war_profiles SET next_challenge_level = 30 WHERE player_id = ?', [h.playerId]);
    h.clock.now += 1000;
    const second = await postFast(h);
    expect(second.statusCode).toBe(200);
    const fast2 = WoodWarFastCompleteResponseSchema.parse(second.json());
    expect(fast2.state).toBe('FINISH');
    expect(fast2.waveCount).toBe(fast1.waveCount);
    expect(fast2.status.player.canTake).toBe(false);
  });

  it('#9 日结惰性结算：跨业务日触发一次排名奖励（300000exp+1000声望 / 240000exp+800声望），重复 GET 不双发', async () => {
    // ref: rules.rankRewardTiers 第1档 & 第2档；resolveOriginalTreasureReward(18, reputation)
    const t1 = Date.UTC(2026, 11, 29, 11, 30, 0); // UTC+8 2026-12-29 19:30 → 业务日 key 2026-12-28
    expect(getWoodWarDayKey(t1)).toBe('2026-12-28');
    const a = await openHarness(t1);
    await setPlayerLevel(a, 30);
    await deployHeroes(a, 300, 6);
    const aChallenge = await postChallenge(a);
    expect(aChallenge.res.statusCode).toBe(200);
    expect(aChallenge.body!.waveCount).toBeGreaterThanOrEqual(5);
    // 两个 harness 使用独立内存库，但需共享日结表 —— 因此此处改为在 a 的库内追加第二个玩家：
    // 直接用同一 app 注册 guest，确保排行榜与日结在同一数据库。
    const resB = await a.app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(resB.statusCode).toBe(201);
    const authB = AuthResponseSchema.parse(resB.json());
    const bH: Harness = { app: a.app, playerId: authB.playerId, headers: { authorization: `Bearer ${authB.token}` }, clock: a.clock };
    await setPlayerLevel(bH, 30);
    await deployHeroes(bH, 1, 1);
    const bChallenge = await postChallenge(bH);
    expect(bChallenge.res.statusCode).toBe(200);
    expect(bChallenge.body!.waveCount).toBeLessThan(aChallenge.body!.waveCount);
    const aExpBefore = await playerExp(a);
    const aLevelBefore = await playerLevel(a);
    const aRepBefore = await reputation(a);
    const bExpBefore = await playerExp(bH);
    const bLevelBefore = await playerLevel(bH);
    const bRepBefore = await reputation(bH);
    // 进入下一业务日 2026-12-29 20:30（CST）
    a.clock.now = Date.UTC(2026, 11, 30, 12, 30, 0) - 24 * 3_600_000; // = 2026-12-29T12:30Z = CST 20:30
    expect(getWoodWarDayKey(a.clock.now)).toBe('2026-12-29');
    const infoA = await getInfo(a);
    expect(infoA.lastSettledRankReward).toEqual({ dayKey: '2026-12-28', rank: 1, exp: 300000, reputation: 1000 });
    expect(infoA.status.player.nextChallengeLevel).toBe(35);
    const aExpectedGain = applyPlayerExpGain(aLevelBefore, aExpBefore, 300000);
    expect(await playerLevel(a)).toBe(aExpectedGain.level);
    expect(await playerExp(a)).toBe(aExpectedGain.exp);
    expect((await reputation(a)) - aRepBefore).toBe(1000);
    // 日结为全服惰性结算：A 的首次访问同事务内也结算了第 2 名 B
    const bExpectedGain = applyPlayerExpGain(bLevelBefore, bExpBefore, 240000);
    expect(await playerLevel(bH)).toBe(bExpectedGain.level);
    expect(await playerExp(bH)).toBe(bExpectedGain.exp);
    expect((await reputation(bH)) - bRepBefore).toBe(800);
    // 重复访问不再发奖
    await getInfo(a);
    expect(await playerLevel(a)).toBe(aExpectedGain.level);
    expect(await playerExp(a)).toBe(aExpectedGain.exp);
    expect((await reputation(a)) - aRepBefore).toBe(1000);
    expect(await playerLevel(bH)).toBe(bExpectedGain.level);
    expect(await playerExp(bH)).toBe(bExpectedGain.exp);
    expect((await reputation(bH)) - bRepBefore).toBe(800);
    // B 读取信息看到自己第 2 名结算记录，且不再重复发奖
    const bInfo = await getInfo(bH);
    expect(bInfo.lastSettledRankReward).toEqual({ dayKey: '2026-12-28', rank: 2, exp: 240000, reputation: 800 });
    expect(await playerLevel(bH)).toBe(bExpectedGain.level);
    expect(await playerExp(bH)).toBe(bExpectedGain.exp);
    expect((await reputation(bH)) - bRepBefore).toBe(800);
    void bRepBefore;
    const settlements = await queryRows<{ player_id: string; rank: number; exp: number; reputation: number }>(
      a,
      'SELECT player_id, rank, exp, reputation FROM wave7_wood_war_settlements WHERE day_key = ? ORDER BY rank',
      ['2026-12-28'],
    );
    expect(settlements).toHaveLength(2);
    expect(settlements[0]).toMatchObject({ player_id: a.playerId, rank: 1, exp: 300000, reputation: 1000 });
    expect(settlements[1]).toMatchObject({ player_id: bH.playerId, rank: 2, exp: 240000, reputation: 800 });
  });

  it('#10 requestId 校验与排名/回放查询：缺 requestId 400；ranking 返回自己名次；无回放 hasReplay=false', async () => {
    // ref: WoodWarRequestSchema requestId 8..64；§9 #10
    const h = await openHarness();
    await setPlayerLevel(h, 30);
    const bad = await h.app.inject({
      method: 'POST',
      url: '/api/v1/wood-war/challenge',
      headers: h.headers,
      payload: { requestId: 'short' },
    });
    expect(bad.statusCode).toBe(400);
    const rankRes = await h.app.inject({ method: 'GET', url: '/api/v1/wood-war/ranking?limit=5', headers: h.headers });
    expect(rankRes.statusCode).toBe(200);
    const ranking = WoodWarRankingResponseSchema.parse(rankRes.json());
    expect(ranking.myRank).toBe(0);
    expect(ranking.myEntry).toBeNull();
    expect(ranking.list).toEqual([]);
    const replayRes = await h.app.inject({ method: 'GET', url: '/api/v1/wood-war/last-replay', headers: h.headers });
    expect(replayRes.statusCode).toBe(200);
    const replay = WoodWarLastReplayResponseSchema.parse(replayRes.json());
    expect(replay.hasReplay).toBe(false);
    // 挑战一次后 ranking 包含自己
    await deployHeroes(h, 300, 6);
    await postChallenge(h);
    const rankRes2 = await h.app.inject({ method: 'GET', url: '/api/v1/wood-war/ranking?limit=5', headers: h.headers });
    const ranking2 = WoodWarRankingResponseSchema.parse(rankRes2.json());
    expect(ranking2.myRank).toBe(1);
    expect(ranking2.myEntry?.playerId).toBe(h.playerId);
    expect(ranking2.list[0]?.rank).toBe(1);
  });

  it('#11 WP11 木人巷隔离与备份排除：#11 不改 WP11 每日记录；#12 木人机关三表不入玩家备份', async () => {
    // ref: §9 #11/#12；backup-repository.ts 排除表常量
    const h = await openHarness();
    await setPlayerLevel(h, 30);
    const tableExists = await queryRows<{ name: string }>(
      h,
      "SELECT name FROM sqlite_master WHERE type='table' AND name='player_dungeon_daily'",
    );
    const beforeRows = tableExists.length
      ? await queryRows<{ n: number }>(h, 'SELECT COUNT(*) AS n FROM player_dungeon_daily')
      : [];
    const beforeCount = beforeRows.length ? Number(beforeRows[0]!.n) : 0;
    await deployHeroes(h, 300, 6);
    const ch = await postChallenge(h);
    expect(ch.res.statusCode).toBe(200);
    if (tableExists.length) {
      const afterRows = await queryRows<{ n: number }>(h, 'SELECT COUNT(*) AS n FROM player_dungeon_daily');
      expect(Number(afterRows[0]!.n)).toBe(beforeCount);
    }
    const backup = await exportPlayerBackup(h.app.context.db, h.playerId, h.clock.now);
    const keys = Object.keys(backup.tables);
    expect(keys).not.toContain('wave7_wood_war_profiles');
    expect(keys).not.toContain('wave7_wood_war_daily_best');
    expect(keys).not.toContain('wave7_wood_war_settlements');
  });

  it('审查修复：info 下发 startLevel/levelIncrease，排名层号按模板数量上限 32 计算（不硬编码）', async () => {
    // ref: data/tables/seed/wave7-wood-war.json settings.start_level=30 / level_increase=5 / templates.length=32
    // ref: WoodWarUI.cs:613-638 calcChallengeUILevel
    const h = await openHarness();
    await setPlayerLevel(h, 30);
    const info = await getInfo(h);
    expect(info.startLevel).toBe(30);
    expect(info.levelIncrease).toBe(5);
    expect(info.maxLayer).toBe(32);
    await sql(
      h,
      'INSERT INTO wave7_wood_war_daily_best (day_key, player_id, player_name, wave_count, challenge_level, enemy_count, total_damage, achieved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [getWoodWarDayKey(BASE_NOW), h.playerId, '测试主公', 10, 185, 30, 9999, BASE_NOW],
    );
    const rankRes = await h.app.inject({ method: 'GET', url: '/api/v1/wood-war/ranking?limit=5', headers: h.headers });
    expect(rankRes.statusCode).toBe(200);
    const ranking = WoodWarRankingResponseSchema.parse(rankRes.json());
    expect(ranking.myEntry?.challengeLevel).toBe(185);
    expect(ranking.myEntry?.layer).toBe(32);
  });

  it('审查修复：并发两次领取里程碑仅一次成功发经验（行锁内读改写+已领键）', async () => {
    // ref: PHASE-7-TASK-LIST.md:2030 写路径先锁玩家行；§5.7 幂等不双发
    const h = await openHarness();
    await setPlayerLevel(h, 30);
    await deployHeroes(h, 300, 6);
    const { res, body } = await postChallenge(h);
    expect(res.statusCode).toBe(200);
    const waveCount = body!.waveCount;
    const expBefore = await playerExp(h);
    const levelBefore = await playerLevel(h);
    const expected = expectedClaimExp(1, waveCount);
    const [r1, r2] = await Promise.all([
      h.app.inject({
        method: 'POST',
        url: '/api/v1/wood-war/claim',
        headers: h.headers,
        payload: { requestId: 'claim-concurrent-a' },
      }),
      h.app.inject({
        method: 'POST',
        url: '/api/v1/wood-war/claim',
        headers: h.headers,
        payload: { requestId: 'claim-concurrent-b' },
      }),
    ]);
    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    const c1 = WoodWarClaimResponseSchema.parse(r1.json());
    const c2 = WoodWarClaimResponseSchema.parse(r2.json());
    const granted = [c1, c2].filter((c) => c.claimed);
    expect(granted).toHaveLength(1);
    expect(granted[0]!.expGranted).toBe(expected);
    const rejected = [c1, c2].find((c) => !c.claimed)!;
    expect(rejected.expGranted).toBe(0);
    const expectedGain = applyPlayerExpGain(levelBefore, expBefore, expected);
    expect(await playerLevel(h)).toBe(expectedGain.level);
    expect(await playerExp(h)).toBe(expectedGain.exp);
    const profileRows = await queryRows<{ claimed_tier_keys_json: string }>(
      h,
      'SELECT claimed_tier_keys_json FROM wave7_wood_war_profiles WHERE player_id = ?',
      [h.playerId],
    );
    const tierKeys = JSON.parse(profileRows[0]!.claimed_tier_keys_json) as string[];
    expect(tierKeys.filter((k) => k === 'L1')).toHaveLength(1);
  });

  it('审查修复：并发两次快速挑战仅一次成功，fastUsed 仅 +1 且层数只推进一次', async () => {
    // ref: settings.fast_challenge_vip=3 / fast_challenge_times=1 / level_increase=5
    const h = await openHarness();
    await setPlayerLevel(h, 30);
    await setVip(h, 3);
    await deployHeroes(h, 300, 6);
    const [a, b] = await Promise.all([
      h.app.inject({
        method: 'POST',
        url: '/api/v1/wood-war/fast-complete',
        headers: h.headers,
        payload: { requestId: 'fast-concurrent-a' },
      }),
      h.app.inject({
        method: 'POST',
        url: '/api/v1/wood-war/fast-complete',
        headers: h.headers,
        payload: { requestId: 'fast-concurrent-b' },
      }),
    ]);
    const codes = [a.statusCode, b.statusCode].sort((x, y) => x - y);
    expect(codes).toEqual([200, 403]);
    const denied = a.statusCode === 403 ? a : b;
    expect(denied.json().details?.reason).toBe('FAST_CHALLENGE_EXHAUSTED');
    const info = await getInfo(h);
    expect(info.status.player.fastChallengeLeftTimes).toBe(0);
    expect(info.status.player.nextChallengeLevel).toBe(35);
    const rows = await queryRows<{ fast_used: number }>(
      h,
      'SELECT fast_used FROM wave7_wood_war_profiles WHERE player_id = ?',
      [h.playerId],
    );
    expect(Number(rows[0]!.fast_used)).toBe(1);
  });

  it('审查修复：跨日并发触发日结只发一次排名奖励与一条结算记录', async () => {
    // ref: rules.rankRewardTiers 第 1 档 exp=300000 / reputation=1000；settlement 主键 day_key+player_id
    const t1 = Date.UTC(2026, 11, 29, 11, 30, 0); // UTC+8 2026-12-29 19:30 → 业务日 2026-12-28
    expect(getWoodWarDayKey(t1)).toBe('2026-12-28');
    const h = await openHarness(t1);
    await setPlayerLevel(h, 30);
    await deployHeroes(h, 300, 6);
    const { res } = await postChallenge(h);
    expect(res.statusCode).toBe(200);
    const expBefore = await playerExp(h);
    const levelBefore = await playerLevel(h);
    const repBefore = await reputation(h);
    h.clock.now = Date.UTC(2026, 11, 29, 12, 30, 0); // UTC+8 2026-12-29 20:30 → 业务日 2026-12-29
    expect(getWoodWarDayKey(h.clock.now)).toBe('2026-12-29');
    const [raw1, raw2] = await Promise.all([
      h.app.inject({ method: 'GET', url: '/api/v1/wood-war/info', headers: h.headers }),
      h.app.inject({ method: 'GET', url: '/api/v1/wood-war/info', headers: h.headers }),
    ]);
    if (raw1.statusCode !== 200 || raw2.statusCode !== 200) {
      throw new Error(`concurrent info failed: ${raw1.statusCode} ${raw1.body} | ${raw2.statusCode} ${raw2.body}`);
    }
    const i1 = WoodWarInfoResponseSchema.parse(raw1.json());
    const i2 = WoodWarInfoResponseSchema.parse(raw2.json());
    expect(i1.lastSettledRankReward).toEqual({ dayKey: '2026-12-28', rank: 1, exp: 300000, reputation: 1000 });
    expect(i2.lastSettledRankReward).toEqual({ dayKey: '2026-12-28', rank: 1, exp: 300000, reputation: 1000 });
    const expectedGain = applyPlayerExpGain(levelBefore, expBefore, 300000);
    expect(await playerLevel(h)).toBe(expectedGain.level);
    expect(await playerExp(h)).toBe(expectedGain.exp);
    expect((await reputation(h)) - repBefore).toBe(1000);
    const rows = await queryRows<{ n: number }>(
      h,
      'SELECT COUNT(*) AS n FROM wave7_wood_war_settlements WHERE day_key = ? AND player_id = ?',
      ['2026-12-28', h.playerId],
    );
    expect(Number(rows[0]!.n)).toBe(1);
  });
});
