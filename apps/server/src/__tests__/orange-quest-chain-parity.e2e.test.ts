/**
 * Q-01 / Q-02 / Q-03 橙将神将任务链验收（服务端 E2E）。
 *
 * 真源：
 * - js-origin 解码配置：data/tables/seed/wp9-hero-systems.json（general_quests 15 行 / general_quest_conditions /
 *   general_quest_rewards）与 data/tables/seed/orange-fairy.json（campaign_type=13 九部战役、链顺序）。
 * - 原版 C# 语义：GeneralQuestUI.cs:221-238（check_camp：全部节点 star_level & 2 才可领）、:255-275（type1 缴纳）、
 *   :277-289（type2 拥有武将模板 ID）。
 * - docs/REMAINING-PARITY-AND-BACKLOG-v2.md Q-01（单一任务模型 + 15 行）、Q-02（challenge 下线、幻境真实挑战推进）、
 *   Q-03（默认开放关圣链、终步解锁下一链、管理员/玩家不可绕过链锁）。
 *
 * 断言期望值全部取自上述权威表/文档，不从服务端响应反推：
 * - 任务 1..15 归属 3 条链（212 关圣帝君 → 247 二郎真君 → 1220 斗姆元君），每链 5 步。
 * - 任务 2/3/4 条件 param0 = 258/259/260（战役 ID），节点数 6/6/5；任务 5 条件 type1 param0=40 param1=3000。
 * - 任务 6 条件 type2 param0=15；奖励表：1→treasure 18 x1000，2→treasure 18 x2000；5→param0=212（解锁神将）。
 */
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  OrangeFairyNodeChallengeResponseSchema,
  OrangeFairyStateResponseSchema,
  Wp9GeneralQuestActionResponseSchema,
  Wp9GeneralQuestsResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const TEST_SECRET = 'orange-quest-chain-e2e-secret-0123456789abcdef';
const BASE_NOW = Date.UTC(2026, 11, 30, 3, 0, 0);

const apps = new Set<FastifyInstance>();

interface TestHarness {
  app: FastifyInstance;
  playerId: string;
  headers: Record<string, string>;
}

async function openHarness(): Promise<TestHarness> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => BASE_NOW,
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
  };
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

async function execSql(
  app: FastifyInstance,
  sqlText: string,
  args: Array<string | number | null> = [],
): Promise<void> {
  await app.context.db.client.execute({ sql: sqlText, args });
}

/** 与 orange-fairy.e2e.test.ts 一致：对齐原版幻境敌军 Lv.68，抬高体力和武将等级用于真实战斗验证。 */
async function bumpBattleReady(app: FastifyInstance, playerId: string): Promise<void> {
  await execSql(app, 'UPDATE players SET stamina = ?, max_stamina = ?, gold = ? WHERE id = ?', [
    500,
    500,
    0,
    playerId,
  ]);
  await execSql(app, 'UPDATE player_heroes SET level = ?, star = ? WHERE player_id = ?', [
    200,
    5,
    playerId,
  ]);
}

async function getQuestState(h: TestHarness) {
  const res = await h.app.inject({
    method: 'GET',
    url: '/api/v1/general-quests',
    headers: h.headers,
  });
  expect(res.statusCode, res.body).toBe(200);
  return Wp9GeneralQuestsResponseSchema.parse(res.json());
}

function claimRaw(h: TestHarness, questId: number, action: 'claim' | 'challenge' = 'claim') {
  return h.app.inject({
    method: 'POST',
    url: '/api/v1/general-quests',
    headers: h.headers,
    payload: { questId, action },
  });
}

async function claimOk(h: TestHarness, questId: number) {
  const res = await claimRaw(h, questId);
  expect(res.statusCode, res.body).toBe(200);
  return Wp9GeneralQuestActionResponseSchema.parse(res.json());
}

function errorCode(res: { statusCode: number; body: string }): string {
  expect(res.statusCode).toBeGreaterThanOrEqual(400);
  return (JSON.parse(res.body) as { code: string }).code;
}

async function getFairyState(h: TestHarness) {
  const res = await h.app.inject({
    method: 'GET',
    url: '/api/v1/orange-fairy/state',
    headers: h.headers,
  });
  expect(res.statusCode, res.body).toBe(200);
  return OrangeFairyStateResponseSchema.parse(res.json());
}

/** 直接写 orange_fairy_progress（测试夹具：模拟玩家已完成某战役全部节点的指定星位）。 */
async function setAllNodesStar(
  h: TestHarness,
  campaignId: number,
  starLevel: number,
): Promise<number> {
  const state = await getFairyState(h);
  const campaign = state.campaigns.find((c) => c.id === campaignId);
  expect(campaign).toBeDefined();
  for (const node of campaign!.nodes) {
    await execSql(
      h.app,
      `INSERT INTO orange_fairy_progress (id, player_id, campaign_id, troop_id, star_level, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (player_id, campaign_id, troop_id)
       DO UPDATE SET star_level = excluded.star_level, updated_at = excluded.updated_at`,
      [`t-${campaignId}-${node.troopId}`, h.playerId, campaignId, node.troopId, starLevel, BASE_NOW],
    );
  }
  return campaign!.nodes.length;
}

/** 向玩家武将累加橙魂（type1 缴纳条件用）；魂行为惰性创建，不存在时按服务端同构默认值插入。 */
async function addOrangeSouls(h: TestHarness, amount: number): Promise<void> {
  await h.app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const rows = await repos.wp9.souls.listByPlayer(h.playerId);
    if (rows.length > 0) {
      const target = rows[0]!;
      await repos.wp9.souls.update(h.playerId, target.heroId, {
        orange: target.orange + amount,
        updatedAt: BASE_NOW,
      });
      return;
    }
    const heroes = await repos.heroes.listByPlayer(h.playerId);
    expect(heroes.length).toBeGreaterThan(0);
    await repos.wp9.souls.insert({
      id: randomUUID(),
      playerId: h.playerId,
      heroId: heroes[0]!.id,
      blue: 0,
      purple: 0,
      orange: amount,
      red: 0,
      soulLevel: 1,
      soulExp: 0,
      skillPoints: 0,
      gatherLevel: 1,
      gatherUsedToday: 0,
      gatherDate: new Date(BASE_NOW).toISOString().slice(0, 10),
      updatedAt: BASE_NOW,
    });
  });
}

/** 给玩家发放一个武将模板（拥有条件用）。 */
async function grantHero(h: TestHarness, templateId: string): Promise<string> {
  const heroId = randomUUID();
  await h.app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.heroes.createMany([
      {
        id: heroId,
        playerId: h.playerId,
        templateId,
        level: 1,
        star: 1,
        exp: 0,
        isMainHero: false,
        equipmentJson: '{}',
        amuletId: null,
        createdAt: BASE_NOW,
        updatedAt: BASE_NOW,
      },
    ]);
  });
  return heroId;
}

/** 通过真实 PUT /api/v1/formation 把一个已拥有武将替换上阵（保留主角与其余阵位）。 */
async function deployHero(h: TestHarness, heroRowId: string): Promise<void> {
  const repos = createRepositories(h.app.context.db.db);
  const [row, heroRows] = await Promise.all([
    repos.formations.findByPlayerId(h.playerId),
    repos.heroes.listByPlayer(h.playerId),
  ]);
  expect(row).toBeTruthy();
  const mainHero = heroRows.find((hero) => hero.isMainHero);
  expect(mainHero).toBeTruthy();
  const slots = [row!.slot0, row!.slot1, row!.slot2, row!.slot3, row!.slot4, row!.slot5, row!.slot6, row!.slot7, row!.slot8]
    .map((value, slot) => ({ slot, heroId: value ?? '' }))
    .filter((entry) => entry.heroId !== '')
    .map((entry) => ({ slot: entry.slot, heroId: entry.heroId }));
  if (!slots.some((entry) => entry.heroId === mainHero!.id)) {
    slots.unshift({ slot: 0, heroId: mainHero!.id });
  }
  let replaceIndex = -1;
  for (let index = slots.length - 1; index >= 0; index -= 1) {
    if (slots[index]!.heroId !== mainHero!.id) {
      replaceIndex = index;
      break;
    }
  }
  const next = slots.map((entry) => ({ ...entry }));
  if (replaceIndex >= 0) next[replaceIndex]!.heroId = heroRowId;
  else next.push({ slot: next.length, heroId: heroRowId });
  const res = await h.app.inject({
    method: 'PUT',
    url: '/api/v1/formation',
    headers: h.headers,
    payload: { formation: next },
  });
  expect(res.statusCode, res.body).toBe(200);
}

describe('Q-01/Q-02/Q-03 橙将神将任务链（统一任务模型）', () => {
  it('Q-01/Q-03：状态投影 15 条非高级招募任务、三链默认仅 guanyu 开放；旧 challenge/旧 premium 入口下线、链锁 API 拒绝', async () => {
    const h = await openHarness();

    const unauth = await h.app.inject({ method: 'GET', url: '/api/v1/general-quests' });
    expect(unauth.statusCode).toBe(401);

    const state = await getQuestState(h);
    // ref: data/tables/seed/wp9-hero-systems.json general_quests 15 行（3 链 × 5 步）
    expect(state.quests.map((q) => q.id)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
    // ref: docs/REMAINING-PARITY-AND-BACKLOG-v2.md Q-01：15 条均为普通神将链任务，不再混入高级招募（明月/赵云）
    expect(state.quests.every((q) => q.isPremium === false)).toBe(true);
    // ref: docs/REMAINING-PARITY-AND-BACKLOG-v2.md P-01/P-03/P-04：高级招募/紫将奖池已收拢至统一 /api/v1/premium-quests，不再下发 legacy 视图字段
    expect('premiumQuests' in state).toBe(false);
    expect('premiumNews' in state).toBe(false);
    expect('premiumChains' in state).toBe(false);
    expect('purpleFreeGens' in state).toBe(false);
    expect('premiumQuestProgress' in state).toBe(false);
    expect('premiumQuestPoints' in state).toBe(false);
    expect(state.quests.map((q) => q.chainKey)).toEqual([
      ...Array<string>(5).fill('guanyu'),
      ...Array<string>(5).fill('yangjian'),
      ...Array<string>(5).fill('doumuyuanjun'),
    ]);

    // ref: orange-fairy.json productChainOrder = guanyu → yangjian → doumuyuanjun，defaultOpenChainId = guanyu
    expect(state.chains.map((c) => c.key)).toEqual(['guanyu', 'yangjian', 'doumuyuanjun']);
    expect(state.chains.map((c) => c.generalTemplateId)).toEqual([212, 247, 1220]);
    expect(state.chains.map((c) => c.open)).toEqual([true, false, false]);
    expect(state.chains.map((c) => c.totalCount)).toEqual([5, 5, 5]);
    expect(state.chains.map((c) => c.claimedCount)).toEqual([0, 0, 0]);
    // ref: hero-systems.ts WP21_ORANGE_QUEST_CHAINS 三条链 source 均为 general_quests
    expect(state.chains.map((c) => c.source)).toEqual([
      'general_quests',
      'general_quests',
      'general_quests',
    ]);

    // ref: general_quest_conditions#1 = condition_type 2 param0 67（拥有武将 #67）；游客初始拥有 hero_gen_67 → 满足
    const q1 = state.quests.find((q) => q.id === 1)!;
    expect(q1.status).toBe('completed');
    expect(q1.claimed).toBe(false);
    expect(q1.conditionText).toContain('拥有武将 #67');
    expect(q1.requiresBattle).toBe(false);

    // ref: general_quest_conditions#2 = condition_type 3 param0 258（幻境《千里走单骑》）；战役 258 共 6 节点
    const q2 = state.quests.find((q) => q.id === 2)!;
    expect(q2.prereqId).toBe(1);
    expect(q2.status).toBe('locked');
    expect(q2.requiresBattle).toBe(true);
    expect(q2.progress).toBe(0);
    expect(q2.requiredProgress).toBe(6);
    expect(q2.conditionText).toContain('#258');

    // ref: general_quests#6（二郎真君链首步）链未开放 → 状态 locked
    expect(state.quests.find((q) => q.id === 6)!.status).toBe('locked');

    // 旧 challenge 假关卡分支下线：返回 409，不推进进度
    const challenge = await claimRaw(h, 1, 'challenge');
    expect(challenge.statusCode).toBe(409);
    expect(errorCode(challenge)).toBe('PREREQUISITE_NOT_MET');

    // 链锁 API 拒绝：未开放链（二郎真君）直接调 claim
    const lockedChainClaim = await claimRaw(h, 6);
    expect(lockedChainClaim.statusCode).toBe(400);
    expect(errorCode(lockedChainClaim)).toBe('PREREQUISITE_NOT_MET');
    expect(lockedChainClaim.body).toContain('尚未开放');

    // 旧 premium 入口 questId=100000+id 拒接（P-01/P-02 统一下线）
    const legacyPremium = await claimRaw(h, 100_001);
    expect(legacyPremium.statusCode).toBe(409);
    expect(errorCode(legacyPremium)).toBe('PREREQUISITE_NOT_MET');

    // 前置未完成拒绝：quest 2 前置 1 未领取
    const earlyQ2 = await claimRaw(h, 2);
    expect(errorCode(earlyQ2)).toBe('PREREQUISITE_NOT_MET');
    expect(earlyQ2.body).toContain('#1');

    // 不存在的任务
    const notFound = await claimRaw(h, 999);
    expect(notFound.statusCode).toBe(404);
    expect(errorCode(notFound)).toBe('NOT_FOUND');

    // 以上全部拒绝后无任何 claim 落账（GET 状态保持未领取）
    const after = await getQuestState(h);
    expect(after.quests.filter((q) => q.claimed)).toHaveLength(0);
  });

  it('Q-02：幻境真实挑战通关全部节点获得挑战徽章后自动满足任务条件；领取推进、幂等防双发、扣魂原子与链解锁', async () => {
    const h = await openHarness();
    await bumpBattleReady(h.app, h.playerId);

    // 任务 1：拥有武将 #67 条件，游客初始已满足
    const act1 = await claimOk(h, 1);
    expect(act1.quest.claimed).toBe(true);
    // ref: general_quest_rewards#1 → treasure_type 18 param1 1000
    expect(act1.rewards).toHaveLength(1);
    expect(act1.rewards[0]!.amount).toBe(1000);

    // 任务 2 前置已满足但仍需幻境 #258 全部节点挑战徽章（bit1）：当前 0/6，claim 应拒绝
    const beforeBattle = await getQuestState(h);
    const q2Before = beforeBattle.quests.find((q) => q.id === 2)!;
    expect(q2Before.status).toBe('available');
    expect(q2Before.progress).toBe(0);
    expect(q2Before.requiredProgress).toBe(6);
    const q2Early = await claimRaw(h, 2);
    expect(errorCode(q2Early)).toBe('PREREQUISITE_NOT_MET');
    expect(q2Early.body).toContain('258');

    // 真实战斗引擎打通战役 258 全部 6 个节点
    const fairy0 = await getFairyState(h);
    const campaign258 = fairy0.campaigns.find((c) => c.id === 258)!;
    // ref: device/campaign_troops 战役 258 节点数 6
    expect(campaign258.nodes.map((n) => n.troopId).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
    for (const node of campaign258.nodes) {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/v1/orange-fairy/node/challenge',
        headers: h.headers,
        payload: { campaignId: 258, troopId: node.troopId },
      });
      expect(res.statusCode, res.body).toBe(200);
      const body = OrangeFairyNodeChallengeResponseSchema.parse(res.json());
      expect(body.won).toBe(true);
      // ref: orange-fairy.json 战役 258 全节点 conditions = REQUIRE_HERO 67；游客初始拥有 hero_gen_67 → 获胜同时点亮 bit0 通关 + bit1 挑战徽章
      expect(body.starLevel & 1).toBe(1);
      expect(body.starLevel & 2).toBe(2);
    }

    // 任务 2 状态自动变为 completed（进度 6/6），可由 API 领取
    const ready = await getQuestState(h);
    const q2Ready = ready.quests.find((q) => q.id === 2)!;
    expect(q2Ready.status).toBe('completed');
    expect(q2Ready.progress).toBe(6);
    expect(q2Ready.requiredProgress).toBe(6);
    const act2 = await claimOk(h, 2);
    expect(act2.quest.claimed).toBe(true);
    // ref: general_quest_rewards#2 → treasure_type 18 param1 2000
    expect(act2.rewards).toHaveLength(1);
    expect(act2.rewards[0]!.amount).toBe(2000);
    expect(act2.endgen).toBe(0);

    // 重复领取幂等：409 且不双发
    const dup2 = await claimRaw(h, 2);
    expect(dup2.statusCode).toBe(409);
    expect(errorCode(dup2)).toBe('EVENT_ALREADY_CLAIMED');
    const claims = await h.app.context.db.client.execute({
      sql: `SELECT COUNT(*) AS n FROM wp9_claims
            WHERE player_id = ? AND claim_kind = 'general_quest' AND claim_key IN ('1','2')`,
      args: [h.playerId],
    });
    expect(Number((claims.rows[0] as Record<string, unknown>).n)).toBe(2);

    // 任务 3 解锁（available），任务 4 仍锁在前置 3
    const after2 = await getQuestState(h);
    expect(after2.quests.find((q) => q.id === 3)!.status).toBe('available');
    expect(after2.quests.find((q) => q.id === 4)!.status).toBe('locked');
    expect(after2.chains.find((c) => c.key === 'guanyu')!.claimedCount).toBe(2);
    expect(after2.chains.find((c) => c.key === 'guanyu')!.open).toBe(true);
    // 战役 259 尚未通关 → claim 3 拒绝（前置已满足但条件未达）
    const q3Early = await claimRaw(h, 3);
    expect(errorCode(q3Early)).toBe('PREREQUISITE_NOT_MET');

    // 战役 259 全部节点获得挑战徽章（bit0|bit1=3）→ 任务 3 可领
    expect(await setAllNodesStar(h, 259, 3)).toBe(6);
    const ready3 = await getQuestState(h);
    expect(ready3.quests.find((q) => q.id === 3)!.status).toBe('completed');
    expect(ready3.quests.find((q) => q.id === 3)!.progress).toBe(6);
    const act3 = await claimOk(h, 3);
    expect(act3.quest.claimed).toBe(true);
    expect(act3.rewards[0]!.amount).toBe(2000);

    // 战役 260 共 5 节点 → 任务 4 可领
    expect(await setAllNodesStar(h, 260, 3)).toBe(5);
    const ready4 = await getQuestState(h);
    const q4Ready = ready4.quests.find((q) => q.id === 4)!;
    expect(q4Ready.status).toBe('completed');
    expect(q4Ready.progress).toBe(5);
    expect(q4Ready.requiredProgress).toBe(5);
    const act4 = await claimOk(h, 4);
    expect(act4.quest.claimed).toBe(true);

    // 任务 5：type1 缴纳 3000 橙魂（param0=40）。当前橙魂 0 → 拒绝且不写 claim、不扣费
    const early5 = await claimRaw(h, 5);
    expect(early5.statusCode).toBe(400);
    expect(errorCode(early5)).toBe('PREREQUISITE_NOT_MET');
    expect(early5.body).toContain('3000');
    const afterEarly5 = await getQuestState(h);
    expect(afterEarly5.quests.find((q) => q.id === 5)!.claimed).toBe(false);
    expect(afterEarly5.quests.find((q) => q.id === 5)!.progress).toBe(0);
    expect(afterEarly5.orangeSoulCount).toBe(0);
    expect(afterEarly5.ownedGeneralIds).not.toContain(212);
    expect(afterEarly5.chains.map((c) => c.open)).toEqual([true, false, false]);

    // 注入 3000 橙魂 → 任务 5 completed；领取后精确扣 3000、发解锁神将 212、endgen=247（二郎真君）
    await addOrangeSouls(h, 3000);
    const pre5 = await getQuestState(h);
    const q5Ready = pre5.quests.find((q) => q.id === 5)!;
    expect(q5Ready.status).toBe('completed');
    expect(q5Ready.progress).toBe(3000);
    expect(q5Ready.requiredProgress).toBe(3000);
    expect(pre5.orangeSoulCount).toBe(3000);
    const act5 = await claimOk(h, 5);
    expect(act5.quest.claimed).toBe(true);
    // ref: general_quest_rewards#5 param0=212（解锁神将 212）；链顺序下一链 247
    expect(act5.unlockedHeroTemplateId).toBe('hero_gen_212');
    expect(act5.endgen).toBe(247);

    const post5 = await getQuestState(h);
    expect(post5.orangeSoulCount).toBe(0);
    expect(post5.ownedGeneralIds).toContain(212);
    expect(post5.chains.find((c) => c.key === 'guanyu')!.claimedCount).toBe(5);
    // ref: Q-03 领终步 5 → 二郎真君链解锁，斗姆链仍锁
    expect(post5.chains.map((c) => c.open)).toEqual([true, true, false]);
    expect(post5.chains.find((c) => c.key === 'yangjian')!.open).toBe(true);

    // 二郎真君链首步任务 6：condition_type 2 param0=15（拥有武将 #15）未满足 → claim 拒绝
    const q6Before = post5.quests.find((q) => q.id === 6)!;
    expect(q6Before.status).toBe('available');
    expect(q6Before.progress).toBe(0);
    const early6 = await claimRaw(h, 6);
    expect(early6.statusCode).toBe(400);
    expect(errorCode(early6)).toBe('PREREQUISITE_NOT_MET');
    expect(early6.body).toContain('#15');

    // 发放武将 hero_gen_15 → 任务 6 可领
    await grantHero(h, 'hero_gen_15');
    const ready6 = await getQuestState(h);
    expect(ready6.quests.find((q) => q.id === 6)!.status).toBe('completed');
    const act6 = await claimOk(h, 6);
    expect(act6.quest.claimed).toBe(true);
    // ref: general_quest_rewards#6 → treasure_type 8 param1 200000
    expect(act6.rewards).toHaveLength(1);
    expect(act6.rewards[0]!.amount).toBe(200_000);

    // 斗姆链（id 11..15）仍 locked：直接 claim 11 拒绝（链锁 API 守卫）
    const doumuLocked = await claimRaw(h, 11);
    expect(doumuLocked.statusCode).toBe(400);
    expect(errorCode(doumuLocked)).toBe('PREREQUISITE_NOT_MET');
    expect(doumuLocked.body).toContain('尚未开放');

    // 任务 7（二郎真君链第二链段前置 6 已领，但条件 campaign 343 未达成）→ 条件拒绝而非 404
    const q7Early = await claimRaw(h, 7);
    expect(errorCode(q7Early)).toBe('PREREQUISITE_NOT_MET');
    expect(q7Early.body).toContain('343');
  }, 120_000);

  it('P2-3①：仅拥有 hero_gen_134（雷铜）时任务 1 条件不满足并拒绝；拥有 hero_gen_67 后才可领取', async () => {
    const h = await openHarness();
    // 夹具：移除游客初始武将，仅发放 hero_gen_134（雷铜），验证任务 1 不按品质误判
    await execSql(h.app, 'DELETE FROM player_heroes WHERE player_id = ?', [h.playerId]);
    await grantHero(h, 'hero_gen_134');

    const before = await getQuestState(h);
    // ref: general_quest_conditions#1 = condition_type 2 param0 67（必须拥有武将 #67）
    expect(before.ownedGeneralIds).toContain(134);
    expect(before.ownedGeneralIds).not.toContain(67);
    const q1 = before.quests.find((q) => q.id === 1)!;
    expect(q1.status).not.toBe('completed');
    expect(q1.claimed).toBe(false);
    expect(q1.conditionText).toContain('拥有武将 #67');
    expect(q1.progress).toBe(0);
    expect(q1.requiredProgress).toBeGreaterThan(0);

    const rejected = await claimRaw(h, 1);
    expect(rejected.statusCode).toBe(400);
    expect(errorCode(rejected)).toBe('PREREQUISITE_NOT_MET');
    expect(rejected.body).toContain('#67');
    const afterReject = await getQuestState(h);
    expect(afterReject.quests.find((q) => q.id === 1)!.claimed).toBe(false);
    expect(afterReject.chains.find((c) => c.key === 'guanyu')!.claimedCount).toBe(0);

    // 补发 hero_gen_67 后任务 1 达成；正向真实 claim 通过
    await grantHero(h, 'hero_gen_67');
    const ready = await getQuestState(h);
    expect(ready.quests.find((q) => q.id === 1)!.status).toBe('completed');
    const ok = await claimOk(h, 1);
    expect(ok.quest.claimed).toBe(true);
    // ref: general_quest_rewards#1 → treasure_type 18 param1 1000
    expect(ok.rewards[0]!.amount).toBe(1000);
  });

  it('P2-3②③：type1 缴纳余额差 1 点拒绝且不扣费；任务 10/15 走真实 claim 端到端验证终奖 247/1220 与链解锁', async () => {
    const h = await openHarness();
    await bumpBattleReady(h.app, h.playerId);
    // 任务 6 需拥有 #15（condition#6 type2 param0=15），任务 11 需拥有 #277（condition#11 type2 param0=277）
    const hero15RowId = await grantHero(h, 'hero_gen_15');
    await deployHero(h, hero15RowId);
    const hero277RowId = await grantHero(h, 'hero_gen_277');

    const challengeCampaign = async (campaignId: number): Promise<number> => {
      const fairy = await getFairyState(h);
      const campaign = fairy.campaigns.find((c) => c.id === campaignId);
      expect(campaign, `campaign ${campaignId} 不存在`).toBeDefined();
      // ref: CampaignBaseUI.cs:1038-1052 makeTroopVisible：按 start → nextTroops 拓扑顺序推关（如战役 260 为 1→2→4→3→5）。
      const byId = new Map(campaign!.nodes.map((node) => [node.troopId, node]));
      const ordered: NonNullable<typeof campaign>['nodes'] = [];
      const visited = new Set<number>();
      const queue = campaign!.nodes.filter((node) => node.start).map((node) => node.troopId);
      while (queue.length > 0) {
        const id = queue.shift()!;
        if (visited.has(id)) continue;
        const node = byId.get(id);
        if (!node) continue;
        visited.add(id);
        ordered.push(node);
        for (const nextId of node.nextTroops) {
          if (!visited.has(nextId)) queue.push(nextId);
        }
      }
      expect(ordered.length).toBe(campaign!.nodes.length);
      for (const node of ordered) {
        const res = await h.app.inject({
          method: 'POST',
          url: '/api/v1/orange-fairy/node/challenge',
          headers: h.headers,
          payload: { campaignId, troopId: node.troopId },
        });
        expect(res.statusCode, res.body).toBe(200);
        const body = OrangeFairyNodeChallengeResponseSchema.parse(res.json());
        expect(body.won).toBe(true);
        // ref: 节点 conditions 全为 type2 且所需武将已拥有/上阵 → 胜利同时点亮 bit0 通关 + bit1 挑战徽章
        expect(body.starLevel & 1).toBe(1);
        expect(body.starLevel & 2).toBe(2);
      }
      return ordered.length;
    };

    // 任务 1：初始拥有 hero_gen_67 → 可领
    expect((await claimOk(h, 1)).rewards[0]!.amount).toBe(1000);

    // 战役 258（6 节点）→ 任务 2 可领
    expect(await challengeCampaign(258)).toBe(6);
    const act2 = await claimOk(h, 2);
    expect(act2.rewards[0]!.amount).toBe(2000);
    // 战役 259（6 节点）→ 任务 3 可领
    expect(await challengeCampaign(259)).toBe(6);
    const act3 = await claimOk(h, 3);
    expect(act3.rewards[0]!.amount).toBe(2000);
    // 战役 260（5 节点）→ 任务 4 可领
    expect(await challengeCampaign(260)).toBe(5);
    await claimOk(h, 4);

    // 任务 5：type1 缴纳 3000 橙魂（general_quest_conditions#5 param0=40 param1=3000）——余额差 1 点拒绝且不扣费
    await addOrangeSouls(h, 2999);
    const q5Short = await getQuestState(h);
    expect(q5Short.orangeSoulCount).toBe(2999);
    expect(q5Short.quests.find((q) => q.id === 5)!.status).not.toBe('completed');
    expect(q5Short.quests.find((q) => q.id === 5)!.progress).toBe(2999);
    const early5 = await claimRaw(h, 5);
    expect(early5.statusCode).toBe(400);
    expect(errorCode(early5)).toBe('PREREQUISITE_NOT_MET');
    expect(early5.body).toContain('3000');
    const afterShort5 = await getQuestState(h);
    expect(afterShort5.quests.find((q) => q.id === 5)!.claimed).toBe(false);
    expect(afterShort5.orangeSoulCount).toBe(2999);
    expect(afterShort5.ownedGeneralIds).not.toContain(212);
    const claim5Rows = await h.app.context.db.client.execute({
      sql: `SELECT COUNT(*) AS n FROM wp9_claims
            WHERE player_id = ? AND claim_kind = 'general_quest' AND claim_key = '5'`,
      args: [h.playerId],
    });
    expect(Number((claim5Rows.rows[0] as Record<string, unknown>).n)).toBe(0);

    await addOrangeSouls(h, 1);
    const act5 = await claimOk(h, 5);
    // ref: general_quest_rewards#5 param0=212（解锁神将 212）；链顺序下一链 247
    expect(act5.unlockedHeroTemplateId).toBe('hero_gen_212');
    expect(act5.endgen).toBe(247);
    const post5 = await getQuestState(h);
    // ref: general_quest_conditions#5 param1=3000：领取后精确扣 3000
    expect(post5.orangeSoulCount).toBe(0);
    expect(post5.chains.map((c) => c.open)).toEqual([true, true, false]);

    // 任务 6：type2 param0=15（已拥有）→ 可领
    const act6 = await claimOk(h, 6);
    // ref: general_quest_rewards#6 treasure_type 8 param1 200000
    expect(act6.rewards[0]!.amount).toBe(200_000);

    // 战役 343（5 节点）/344（3 节点）/345（4 节点）→ 任务 7/8/9 可领
    expect(await challengeCampaign(343)).toBe(5);
    await claimOk(h, 7);
    expect(await challengeCampaign(344)).toBe(3);
    await claimOk(h, 8);
    expect(await challengeCampaign(345)).toBe(4);
    await claimOk(h, 9);

    // 任务 10：type1 缴纳 5000 橙魂（general_quest_conditions#10 param0=40 param1=5000）——差 1 点拒绝且不扣费
    await addOrangeSouls(h, 4999);
    const q10Short = await getQuestState(h);
    expect(q10Short.orangeSoulCount).toBe(4999);
    expect(q10Short.quests.find((q) => q.id === 10)!.progress).toBe(4999);
    expect(q10Short.quests.find((q) => q.id === 10)!.status).not.toBe('completed');
    const early10 = await claimRaw(h, 10);
    expect(early10.statusCode).toBe(400);
    expect(errorCode(early10)).toBe('PREREQUISITE_NOT_MET');
    expect(early10.body).toContain('5000');
    const afterShort10 = await getQuestState(h);
    expect(afterShort10.orangeSoulCount).toBe(4999);
    expect(afterShort10.ownedGeneralIds).not.toContain(247);
    const claim10Rows = await h.app.context.db.client.execute({
      sql: `SELECT COUNT(*) AS n FROM wp9_claims
            WHERE player_id = ? AND claim_kind = 'general_quest' AND claim_key = '10'`,
      args: [h.playerId],
    });
    expect(Number((claim10Rows.rows[0] as Record<string, unknown>).n)).toBe(0);

    await addOrangeSouls(h, 1);
    const act10 = await claimOk(h, 10);
    // ref: general_quest_rewards#10 param0=247（终奖发放解锁神将 247 二郎真君）；链顺序下一链 1220
    expect(act10.unlockedHeroTemplateId).toBe('hero_gen_247');
    expect(act10.endgen).toBe(1220);
    const post10 = await getQuestState(h);
    // ref: general_quest_conditions#10 param1=5000：领取后精确扣 5000
    expect(post10.orangeSoulCount).toBe(0);
    expect(post10.ownedGeneralIds).toContain(247);
    // ref: Q-03 领终步 10 → 斗姆元君链解锁
    expect(post10.chains.map((c) => c.open)).toEqual([true, true, true]);
    expect(post10.chains.find((c) => c.key === 'doumuyuanjun')!.open).toBe(true);

    // 任务 11：type2 param0=277（已拥有）→ 可领
    await claimOk(h, 11);
    // 战役 723/725/726 节点条件 type2 param0=277 要求 277 出战 → 真实换阵上阵
    await deployHero(h, hero277RowId);

    // 战役 723（8 节点）/725（6 节点）/726（3 节点）→ 任务 12/13/14 可领
    expect(await challengeCampaign(723)).toBe(8);
    await claimOk(h, 12);
    expect(await challengeCampaign(725)).toBe(6);
    await claimOk(h, 13);
    expect(await challengeCampaign(726)).toBe(3);
    await claimOk(h, 14);

    // 任务 15：type1 缴纳 7000 橙魂（general_quest_conditions#15 param0=40 param1=7000）——差 1 点拒绝且不扣费
    await addOrangeSouls(h, 6999);
    const q15Short = await getQuestState(h);
    expect(q15Short.orangeSoulCount).toBe(6999);
    expect(q15Short.quests.find((q) => q.id === 15)!.progress).toBe(6999);
    expect(q15Short.quests.find((q) => q.id === 15)!.status).not.toBe('completed');
    const early15 = await claimRaw(h, 15);
    expect(early15.statusCode).toBe(400);
    expect(errorCode(early15)).toBe('PREREQUISITE_NOT_MET');
    expect(early15.body).toContain('7000');
    const afterShort15 = await getQuestState(h);
    expect(afterShort15.orangeSoulCount).toBe(6999);
    expect(afterShort15.ownedGeneralIds).not.toContain(1220);
    const claim15Rows = await h.app.context.db.client.execute({
      sql: `SELECT COUNT(*) AS n FROM wp9_claims
            WHERE player_id = ? AND claim_kind = 'general_quest' AND claim_key = '15'`,
      args: [h.playerId],
    });
    expect(Number((claim15Rows.rows[0] as Record<string, unknown>).n)).toBe(0);

    await addOrangeSouls(h, 1);
    const act15 = await claimOk(h, 15);
    // ref: general_quest_rewards#15 param0=1220（终奖发放解锁神将 1220 斗姆元君）；无后续链 → endgen=0
    expect(act15.unlockedHeroTemplateId).toBe('hero_gen_1220');
    expect(act15.endgen).toBe(0);
    const finalState = await getQuestState(h);
    // ref: general_quest_conditions#15 param1=7000：领取后精确扣 7000
    expect(finalState.orangeSoulCount).toBe(0);
    expect(finalState.ownedGeneralIds).toContain(1220);
    expect(finalState.chains.map((c) => c.open)).toEqual([true, true, true]);
    expect(finalState.chains.map((c) => c.claimedCount)).toEqual([5, 5, 5]);
    expect(finalState.quests.every((q) => q.claimed)).toBe(true);
    // ref: general_quest_conditions#1/#6/#11 param0=67/15/277 均已在夹具中拥有
    expect(finalState.ownedGeneralIds).toEqual(expect.arrayContaining([67, 15, 277]));
  }, 180_000);

  it('A-P0-1 幻境完美宝箱产出的 soul_orange 直接汇入神将任务橙魂余额并可用于任务 5 缴纳', async () => {
    // ref: device/campaign_drops.json campaign=258 star_level=2 -> idtreasure_type=40(橙魂) × 200
    // ref: device/general_quest_conditions.json#5 -> param0=40(橙魂) × 3000
    const h = await openHarness();
    await bumpBattleReady(h.app, h.playerId);
    // 领取任务 1，并置位 258/259/260 全节点完美（bit0|bit1|bit2=7）领取任务 2/3/4
    await claimOk(h, 1);
    for (const campaignId of [258, 259, 260] as const) {
      await setAllNodesStar(h, campaignId, 7);
    }
    await claimOk(h, 2);
    await claimOk(h, 3);
    await claimOk(h, 4);

    // 领取战役 258 完美宝箱（chestIndex=2）产出 200 橙魂（写入 wp7_player_currencies.soul_orange）
    const chestRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/chest/claim',
      headers: h.headers,
      payload: { campaignId: 258, chestIndex: 2 },
    });
    expect(chestRes.statusCode, chestRes.body).toBe(200);
    // GET /general-quests 必须立即看到这 200 橙魂
    const afterChest = await getQuestState(h);
    expect(afterChest.orangeSoulCount).toBe(200);

    // 再补 2800 聚魂橙魂，合计 3000（200 通用货币 + 2800 wp9_hero_souls）→ 可完成任务 5 且精准归零
    await addOrangeSouls(h, 2800);
    const before5 = await getQuestState(h);
    expect(before5.orangeSoulCount).toBe(3000);
    const act5 = await claimOk(h, 5);
    expect(act5.unlockedHeroTemplateId).toBe('hero_gen_212');
    const after5 = await getQuestState(h);
    expect(after5.orangeSoulCount).toBe(0);
  });
});
