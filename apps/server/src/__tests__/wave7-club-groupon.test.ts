/**
 * Wave 7E-1 · T7-E71 俱乐部团购福利会服务端验收测试。
 * 期望值来源：
 * - 任务单 T7-E71 §4/§5（门槛 Lv.20、40 档 new 真值、双门槛、旁观共享、并发防重）；
 * - data/tables/seed/wave7-club-groupon.json（档位/奖励数量真源）；
 * - packages/shared/src/formulas/wp12-content.ts ORIGINAL_TREASURE_REWARD_SPECS（treasure → 资产映射）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SERVER_ROOT } from '../config/table-loader.js';
import {
  AuthResponseSchema,
  ClubGrouponClaimResponseSchema,
  ClubGrouponStateResponseSchema,
  getUtc8BusinessDayKey,
  resolveGrouponWindow,
  type ClubGrouponItemView,
  type ClubGrouponStateResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { ensureWave7ClubGrouponSchema } from '../db/wave7-club-groupon.schema.js';
import { ensureWp10Schema } from '../db/wp10-equipment-tech.schema.js';
import { resolveGrouponScheduleText } from '../services/wave7-club-groupon.js';
import { grantClubAward } from '../services/wave7-rewards.js';

const TEST_SECRET = 'wave7-club-groupon-test-secret-0123456789';
const BASE_NOW = Date.UTC(2026, 11, 29, 10, 0, 0);

const apps = new Set<FastifyInstance>();

interface Harness {
  app: FastifyInstance;
  playerId: string;
  headers: Record<string, string>;
}

async function openApp(): Promise<FastifyInstance> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => BASE_NOW,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  await ensureWave7ClubGrouponSchema(app.context.db);
  await ensureWp10Schema(app.context.db);
  return app;
}

async function guest(app: FastifyInstance): Promise<Harness> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode, res.body).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return { app, playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function openHarness(level = 20): Promise<Harness> {
  const app = await openApp();
  const h = await guest(app);
  if (level !== 1) await exec(h, 'UPDATE players SET level = ? WHERE id = ?', [level, h.playerId]);
  return h;
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

async function exec(
  h: Harness,
  sqlText: string,
  args: Array<string | number | null> = [],
): Promise<void> {
  await h.app.context.db.client.execute({ sql: sqlText, args });
}

async function scalar(
  h: Harness,
  sqlText: string,
  args: Array<string | number | null> = [],
): Promise<number> {
  const res = await h.app.context.db.client.execute({ sql: sqlText, args });
  return Number(Object.values((res.rows[0] ?? {}) as Record<string, unknown>)[0] ?? 0);
}

function errorCode(res: { body: string }): string {
  return (JSON.parse(res.body) as { code?: string }).code ?? '';
}

async function setVip(h: Harness, vipLevel: number): Promise<void> {
  await exec(h, 'UPDATE players SET vip_level = ? WHERE id = ?', [vipLevel, h.playerId]);
}

async function setSpiritTier(h: Harness, tier: number): Promise<void> {
  await exec(
    h,
    'INSERT INTO player_spirit_state (player_id, tier, updated_at) VALUES (?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET tier = excluded.tier, updated_at = excluded.updated_at',
    [h.playerId, tier, BASE_NOW],
  );
}

async function addMingyueHero(h: Harness, tag: string): Promise<void> {
  // ref: seed rules.mingyueHeroTemplateId = 'hero_gen_211'
  await exec(
    h,
    'INSERT INTO player_heroes (id, player_id, template_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    [`hero-${tag}`, h.playerId, 'hero_gen_211', BASE_NOW, BASE_NOW],
  );
}

async function addBuilding(
  h: Harness,
  buildingType: 'SPIRIT_SPRING' | 'BANK',
  level: number,
  playerId: string = h.playerId,
): Promise<void> {
  await exec(
    h,
    `INSERT INTO player_buildings (player_id, building_type, level, last_collected_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(player_id, building_type) DO UPDATE SET level = excluded.level`,
    [playerId, buildingType, level, BASE_NOW, BASE_NOW, BASE_NOW],
  );
}

async function addAmulets(h: Harness, count: number, prefix: string): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await exec(
      h,
      `INSERT INTO p9_wp10_player_amulets
       (id, player_id, template_id, name, quality, rank, socket_opens, forge_count, equipped_hero_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`${prefix}-${i}`, h.playerId, 1, `紫护符${i}`, 4, 1, 1, 0, `hero-eq-${i}`, BASE_NOW, BASE_NOW],
    );
  }
}

async function addGems(h: Harness, count: number, prefix: string): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await exec(
      h,
      `INSERT INTO p9_wp10_player_gems
       (id, player_id, template_id, name, quality, level, exp, equipped_amulet_id, socket_index, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`${prefix}-${i}`, h.playerId, 1, `紫宝石${i}`, 4, 1, 0, `${prefix}-amulet`, i, BASE_NOW, BASE_NOW],
    );
  }
}

async function fetchState(h: Harness): Promise<{ res: { statusCode: number; body: string }; body: ClubGrouponStateResponse | null }> {
  const res = await h.app.inject({ method: 'GET', url: '/api/v1/club-groupon/state', headers: h.headers });
  if (res.statusCode !== 200) return { res, body: null };
  return { res, body: ClubGrouponStateResponseSchema.parse(res.json()) };
}

async function claim(h: Harness, templateId: number, requestId: string) {
  return h.app.inject({
    method: 'POST',
    url: '/api/v1/club-groupon/claim',
    headers: h.headers,
    payload: { templateId, requestId },
  });
}

function findItem(state: ClubGrouponStateResponse, templateId: number): ClubGrouponItemView {
  for (const tab of state.tabs) {
    const found = tab.items.find((item) => item.templateId === templateId);
    if (found) return found;
  }
  throw new Error(`template ${templateId} 不在 state 中`);
}

async function readWallet(h: Harness, column: 'copper' | 'spirit' | 'gold'): Promise<number> {
  return scalar(h, `SELECT ${column} FROM players WHERE id = ?`, [h.playerId]);
}

async function readCurrency(h: Harness, currency: string): Promise<number> {
  return scalar(
    h,
    'SELECT COALESCE(SUM(amount),0) AS a FROM wp7_player_currencies WHERE player_id = ? AND currency = ?',
    [h.playerId, currency],
  );
}

// ref: apps/server/src/services/rewards.ts:150/214-221 —— CURRENCY('practice') 落 player_main_hero_currencies.practice
// ref: packages/shared INITIAL_MAIN_HERO_PRACTICE = 200（无行时首次发放以 200 为基数）
async function readPractice(h: Harness): Promise<number> {
  return scalar(
    h,
    'SELECT COALESCE((SELECT practice FROM player_main_hero_currencies WHERE player_id = ?), 200) AS a',
    [h.playerId],
  );
}

async function readItem(h: Harness, itemId: string): Promise<number> {
  return scalar(
    h,
    'SELECT COALESCE(SUM(quantity),0) AS q FROM player_inventory WHERE player_id = ? AND item_id = ?',
    [h.playerId, itemId],
  );
}

describe('T7-E71 俱乐部团购福利会服务端', () => {
  // ref: 任务单 T7-E71 §4A：10 种 award_type 全通（seed 出现 4,5,6,9,10,30,50,51,52,65）
  // ref: packages/shared/src/formulas/wp12-content.ts:103-168 ORIGINAL_TREASURE_REWARD_SPECS
  it('10 种 award_type 经 grantClubAward 真实入账且无一抛错', async () => {
    const h = await openHarness();
    const ctx = h.app.context;
    const before = {
      copper: await readWallet(h, 'copper'),
      spirit: await readWallet(h, 'spirit'),
      practice: await readPractice(h),
      stone: await readCurrency(h, 'stone'),
      fruit3: await readCurrency(h, 'fruit3'),
      fruit4: await readCurrency(h, 'fruit4'),
      fruit5: await readCurrency(h, 'fruit5'),
      material: await readCurrency(h, 'building_material'),
      food: await readItem(h, 'item_consumable_spirit_food'),
      enhance: await readItem(h, 'item_mat_enhance_stone'),
    };
    const param = 100;
    await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await grantClubAward(repos, ctx.tables, h.playerId, 4, param, BASE_NOW);
      await grantClubAward(repos, ctx.tables, h.playerId, 5, param, BASE_NOW);
      await grantClubAward(repos, ctx.tables, h.playerId, 6, param, BASE_NOW);
      await grantClubAward(repos, ctx.tables, h.playerId, 9, param, BASE_NOW);
      await grantClubAward(repos, ctx.tables, h.playerId, 10, param, BASE_NOW);
      await grantClubAward(repos, ctx.tables, h.playerId, 30, param, BASE_NOW);
      await grantClubAward(repos, ctx.tables, h.playerId, 50, param, BASE_NOW);
      await grantClubAward(repos, ctx.tables, h.playerId, 51, param, BASE_NOW);
      await grantClubAward(repos, ctx.tables, h.playerId, 52, param, BASE_NOW);
      await grantClubAward(repos, ctx.tables, h.playerId, 65, param, BASE_NOW);
    });
    expect(await readWallet(h, 'copper')).toBe(before.copper + param);
    expect(await readWallet(h, 'spirit')).toBe(before.spirit + param);
    expect(await readPractice(h)).toBe(before.practice + param);
    expect(await readCurrency(h, 'stone')).toBe(before.stone + param);
    expect(await readCurrency(h, 'fruit3')).toBe(before.fruit3 + param);
    expect(await readCurrency(h, 'fruit4')).toBe(before.fruit4 + param);
    expect(await readCurrency(h, 'fruit5')).toBe(before.fruit5 + param);
    expect(await readCurrency(h, 'building_material')).toBe(before.material + param);
    expect(await readItem(h, 'item_consumable_spirit_food')).toBe(before.food + param);
    expect(await readItem(h, 'item_mat_enhance_stone')).toBe(before.enhance + param);
  });

  // ref: 任务单 T7-E71 §4B-1/§4C-1：Lv.19 拒绝 403 PREREQUISITE_NOT_MET；Lv.20 返回 7 页签 40 档（seed 真值）
  it('Lv.19 门槛拒绝；Lv.20 返回 7 类页签 40 档且不含内部字段名', async () => {
    const app = await openApp();
    const low = await guest(app);
    await exec(low, 'UPDATE players SET level = 19 WHERE id = ?', [low.playerId]);
    const rejected = await low.app.inject({
      method: 'GET',
      url: '/api/v1/club-groupon/state',
      headers: low.headers,
    });
    expect(rejected.statusCode, rejected.body).toBe(403);
    expect(errorCode(rejected)).toBe('PREREQUISITE_NOT_MET');
    // 未登录 401
    const anon = await low.app.inject({ method: 'GET', url: '/api/v1/club-groupon/state' });
    expect(anon.statusCode).toBe(401);

    const h = await openHarness(20);
    const { res, body } = await fetchState(h);
    expect(res.statusCode, res.body).toBe(200);
    const state = body!;
    expect(state.unlocked).toBe(true);
    expect(state.requiredLevel).toBe(20);
    expect(state.currentLevel).toBe(20);
    expect(state.edition).toBe('new');
    expect(state.tabs).toHaveLength(7);
    expect(state.tabs.map((t) => t.grouponType)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const total = state.tabs.reduce((n, t) => n + t.items.length, 0);
    expect(total).toBe(40);
    for (const tab of state.tabs) {
      expect(tab.title).not.toContain('grouponType');
      for (const item of tab.items) {
        expect(item.rewardLabel).not.toContain('award_type');
        expect(item.rewardLabel).not.toContain('#c=');
      }
    }
    // ref: seed id=12 award 4/20000 全服共享
    const item12 = findItem(state, 12);
    expect(item12).toMatchObject({
      templateId: 12,
      awardType: 4,
      awardParam: 20000,
      needNum: 10,
      spectator: true,
      serverCurrent: 0,
      serverDone: false,
      selfDone: true,
      claimed: false,
      canClaim: false,
    });
    expect(item12.rewardLabel).toBe('铜钱 ×20,000');
    // 全服进度未达成时领取 → 409 CONFLICT
    const blocked = await claim(h, 12, 'req-server-not-met');
    expect(blocked.statusCode, blocked.body).toBe(409);
    expect(errorCode(blocked)).toBe('CONFLICT');
    // 全服未达成时不得发放任何铜钱（初值以玩家建档值为基线，ref: guest 建档 copper=1500）
    expect(await readWallet(h, 'copper')).toBe(1500);
    // 非法请求体 → VALIDATION_ERROR
    const bad = await h.app.inject({
      method: 'POST',
      url: '/api/v1/club-groupon/claim',
      headers: h.headers,
      payload: { templateId: 0, requestId: 'short' },
    });
    expect(errorCode(bad)).toBe('VALIDATION_ERROR');
  });

  // ref: 任务单 T7-E71 §4B-3：VIP 个人档需个人 VIP；共享档人人可领；终身一次；gold（元宝）不因福利发放变化
  it('VIP 双门槛：全服 10 名 VIP 后非 VIP 领个人档被拒、共享档到账 20,000 铜钱且重复领取不双发', async () => {
    const app = await openApp();
    const n = await guest(app);
    await exec(n, 'UPDATE players SET level = 20 WHERE id = ?', [n.playerId]);

    // 先造 9 个全服 VIP（非本人），加上本人 VIP = 10 → 但此时 N 非 VIP 仅 9
    for (let i = 0; i < 9; i += 1) {
      const other = await guest(app);
      await setVip(other, 1);
    }
    // 9 名 VIP < 10：N 领共享档应报全服未达成
    const notYet = await claim(n, 12, 'req-vip-not-yet');
    expect(notYet.statusCode, notYet.body).toBe(409);
    expect(errorCode(notYet)).toBe('CONFLICT');

    // 补足第 10 名 VIP（另一人，N 仍非 VIP）
    const tenth = await guest(app);
    await setVip(tenth, 1);

    const stateBefore = (await fetchState(n)).body!;
    expect(findItem(stateBefore, 12).serverDone).toBe(true);
    expect(findItem(stateBefore, 12).canClaim).toBe(true);
    // id=1：award 10 强化石×100，needNum 10，selfNeedNum 0 普通档
    expect(findItem(stateBefore, 1)).toMatchObject({
      serverDone: true,
      selfDone: false,
      canClaim: false,
      buttonLabel: '个人未达成',
    });
    expect(findItem(stateBefore, 1).rewardLabel).toBe('强化石 ×100');

    const denied = await claim(n, 1, 'req-vip-personal-denied');
    expect(denied.statusCode, denied.body).not.toBe(200);
    expect(errorCode(denied)).toBe('PREREQUISITE_NOT_MET');
    expect(JSON.parse(denied.body).message).toContain('VIP');
    expect(await readItem(n, 'item_mat_enhance_stone')).toBe(0);

    const goldBefore = await readWallet(n, 'gold');
    const copperBefore = await readWallet(n, 'copper');
    const ok = await claim(n, 12, 'req-vip-share-first');
    expect(ok.statusCode, ok.body).toBe(200);
    const parsed = ClubGrouponClaimResponseSchema.parse(ok.json());
    expect(parsed).toMatchObject({
      ok: true,
      templateId: 12,
      claimed: true,
      alreadyClaimed: false,
    });
    expect(parsed.rewardLabels).toEqual(['铜钱 ×20,000']);
    expect(parsed.message).toContain('铜钱 ×20,000');
    expect(await readWallet(n, 'copper')).toBe(copperBefore + 20000);
    expect(await readWallet(n, 'gold')).toBe(goldBefore);

    const again = await claim(n, 12, 'req-vip-share-again');
    expect(again.statusCode, again.body).toBe(200);
    const againParsed = ClubGrouponClaimResponseSchema.parse(again.json());
    expect(againParsed.alreadyClaimed).toBe(true);
    expect(await readWallet(n, 'copper')).toBe(copperBefore + 20000);
    expect(await readWallet(n, 'gold')).toBe(goldBefore);

    // 成为 VIP 后领个人档 id=1 → 强化石 +100；再次领取不双发
    const v = await guest(app);
    await exec(v, 'UPDATE players SET level = 20, vip_level = 1 WHERE id = ?', [v.playerId]);
    const personal = await claim(v, 1, 'req-vip-personal-ok');
    expect(personal.statusCode, personal.body).toBe(200);
    expect(ClubGrouponClaimResponseSchema.parse(personal.json())).toMatchObject({
      templateId: 1,
      alreadyClaimed: false,
      rewardLabels: ['强化石 ×100'],
    });
    expect(await readItem(v, 'item_mat_enhance_stone')).toBe(100);
    const personalAgain = await claim(v, 1, 'req-vip-personal-ok-2');
    expect(ClubGrouponClaimResponseSchema.parse(personalAgain.json()).alreadyClaimed).toBe(true);
    expect(await readItem(v, 'item_mat_enhance_stone')).toBe(100);
  });

  // ref: 任务单 T7-E71 §4B-4/§5：灵兽类（id=23 award 50/30 need20 selfNeed3；id=26 spectator 铜钱×20,000）
  // ref: seed spiritBeastNames "3"→"角龙"
  it('灵兽福利：个人 tier 未达标拒绝个人档，旁观共享档可领；文案显示角龙', async () => {
    const app = await openApp();
    const weak = await guest(app);
    await exec(weak, 'UPDATE players SET level = 20 WHERE id = ?', [weak.playerId]);
    await setSpiritTier(weak, 2);
    // 另造 20 名 tier>=3 玩家（不含 weak）
    for (let i = 0; i < 20; i += 1) {
      const other = await guest(app);
      await setSpiritTier(other, 3);
    }

    const state = (await fetchState(weak)).body!;
    const weakCopperBefore = await readWallet(weak, 'copper');
    const weakFruitBefore = await readCurrency(weak, 'fruit3');
    const item23 = findItem(state, 23);
    expect(item23).toMatchObject({
      templateId: 23,
      awardType: 50,
      awardParam: 30,
      needNum: 20,
      selfNeedNum: 3,
      spectator: false,
      serverCurrent: 20,
      serverDone: true,
      selfDone: false,
      selfLabel: '灵兽：角龙',
      selfCurrentText: '未拥有',
      canClaim: false,
      buttonLabel: '个人未达成',
    });
    expect(item23.rewardLabel).toBe('青龙珠 ×30');
    expect(item23.selfLabel).toContain('角龙');
    expect(item23.selfLabel).not.toContain('3只');

    const denied = await claim(weak, 23, 'req-beast-personal');
    expect(denied.statusCode, denied.body).not.toBe(200);
    expect(errorCode(denied)).toBe('PREREQUISITE_NOT_MET');
    expect(await readCurrency(weak, 'fruit3')).toBe(weakFruitBefore);

    // 共享档 id=26：spectator need20 → 铜钱 ×20,000
    const shareState = findItem(state, 26);
    expect(shareState).toMatchObject({ spectator: true, serverDone: true, selfDone: true, canClaim: true });
    expect(shareState.rewardLabel).toBe('铜钱 ×20,000');
    const shareOk = await claim(weak, 26, 'req-beast-share');
    expect(shareOk.statusCode, shareOk.body).toBe(200);
    expect(ClubGrouponClaimResponseSchema.parse(shareOk.json()).alreadyClaimed).toBe(false);
    expect(await readWallet(weak, 'copper')).toBe(weakCopperBefore + 20000);

    // tier=3 的玩家可领个人档 id=23：青龙珠 +30
    const strong = await guest(app);
    await exec(strong, 'UPDATE players SET level = 20 WHERE id = ?', [strong.playerId]);
    await setSpiritTier(strong, 3);
    const ok = await claim(strong, 23, 'req-beast-personal-ok');
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ClubGrouponClaimResponseSchema.parse(ok.json()).rewardLabels).toEqual(['青龙珠 ×30']);
    expect(await readCurrency(strong, 'fruit3')).toBe(30);
  });

  // ref: 任务单 T7-E71 §4B-5/§5：护符 id=8（战魂×400 need30 self2）、宝石 id=10（战魂×500 need45 self3）、
  //     灵泉 id=29（建材×500 need5 self1）、钱庄 id=35（建材×500 need5 self1）
  it('护符/宝石/灵泉/钱庄真实表统计：达标可领，全服不足时拒绝', async () => {
    const app = await openApp();
    const h = await guest(app);
    await exec(h, 'UPDATE players SET level = 20 WHERE id = ?', [h.playerId]);

    // —— 护符：先 29 件（<30）拒绝；补足 30 件后 id=8 可领 ——
    await addAmulets(h, 29, 'am-a');
    let state = (await fetchState(h)).body!;
    expect(findItem(state, 8)).toMatchObject({
      serverCurrent: 29,
      serverDone: false,
      selfDone: true,
      canClaim: false,
    });
    const amuletBlocked = await claim(h, 8, 'req-amulet-not-met');
    expect(amuletBlocked.statusCode, amuletBlocked.body).toBe(409);
    expect(errorCode(amuletBlocked)).toBe('CONFLICT');
    await addAmulets(h, 1, 'am-b');
    state = (await fetchState(h)).body!;
    expect(findItem(state, 8)).toMatchObject({
      serverCurrent: 30,
      serverDone: true,
      selfDone: true,
      canClaim: true,
      buttonLabel: '领取奖励',
    });
    const amuletOk = await claim(h, 8, 'req-amulet-ok');
    expect(amuletOk.statusCode, amuletOk.body).toBe(200);
    expect(ClubGrouponClaimResponseSchema.parse(amuletOk.json()).rewardLabels).toEqual(['战魂 ×400']);
    expect(await readPractice(h)).toBe(600);
    // id=9 需 45 件，当前 30 件 → 全服未达成
    expect(findItem(state, 9)).toMatchObject({ serverCurrent: 30, serverDone: false, canClaim: false });

    // —— 宝石：45 件（id=10 战魂×500） ——
    await addGems(h, 45, 'gem-a');
    state = (await fetchState(h)).body!;
    expect(findItem(state, 10)).toMatchObject({
      serverCurrent: 45,
      serverDone: true,
      selfDone: true,
      canClaim: true,
    });
    const gemOk = await claim(h, 10, 'req-gem-ok');
    expect(gemOk.statusCode, gemOk.body).toBe(200);
    expect(ClubGrouponClaimResponseSchema.parse(gemOk.json()).rewardLabels).toEqual(['战魂 ×500']);
    expect(await readPractice(h)).toBe(1100);

    // —— 灵泉：4 座不足，补第 5 座后 id=29 可领建材×500 ——
    await addBuilding(h, 'SPIRIT_SPRING', 1, h.playerId);
    state = (await fetchState(h)).body!;
    expect(findItem(state, 29)).toMatchObject({ serverCurrent: 1, serverDone: false, canClaim: false });
    for (let i = 0; i < 4; i += 1) {
      const other = await guest(app);
      await addBuilding(h, 'SPIRIT_SPRING', 1, other.playerId);
    }
    state = (await fetchState(h)).body!;
    expect(findItem(state, 29)).toMatchObject({
      serverCurrent: 5,
      serverDone: true,
      selfDone: true,
      canClaim: true,
    });
    const treeOk = await claim(h, 29, 'req-tree-ok');
    expect(treeOk.statusCode, treeOk.body).toBe(200);
    expect(ClubGrouponClaimResponseSchema.parse(treeOk.json()).rewardLabels).toEqual(['建材 ×500']);
    expect(await readCurrency(h, 'building_material')).toBe(500);

    // —— 钱庄：5 座后 id=35 可领建材×500（累计 1000） ——
    // 新建角色自带初始建筑（含 BANK Lv.1）；先把既有玩家钱庄归零，使全服计数只反映本次 5 座
    await exec(h, "UPDATE player_buildings SET level = 0 WHERE building_type = 'BANK'");
    await addBuilding(h, 'BANK', 1, h.playerId);
    for (let i = 0; i < 4; i += 1) {
      const other = await guest(app);
      await addBuilding(h, 'BANK', 1, other.playerId);
    }
    state = (await fetchState(h)).body!;
    expect(findItem(state, 35)).toMatchObject({
      serverCurrent: 5,
      serverDone: true,
      selfDone: true,
      canClaim: true,
    });
    const bankOk = await claim(h, 35, 'req-bank-ok');
    expect(bankOk.statusCode, bankOk.body).toBe(200);
    expect(await readCurrency(h, 'building_material')).toBe(1000);
  });

  // ref: 任务单 T7-E71 §4C-6：并发 10 次同玩家同档仅 1 次真实发放，其余 alreadyClaimed；凭证不入备份且不触碰 P97
  it('并发 10 次同档领取仅发放 1 份；P97 订单/元宝流水零变化', async () => {
    const app = await openApp();
    const h = await guest(app);
    await exec(h, 'UPDATE players SET level = 20 WHERE id = ?', [h.playerId]);
    for (let i = 0; i < 10; i += 1) {
      const other = await guest(app);
      await setVip(other, 1);
    }
    const orderCountBefore = await scalar(h, 'SELECT COUNT(*) AS c FROM payment_order_intents');
    const ledgerCountBefore = await scalar(h, 'SELECT COUNT(*) AS c FROM player_consume_ledger');
    const goldBefore = await readWallet(h, 'gold');
    const copperBefore = await readWallet(h, 'copper');

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        claim(h, 12, `req-concurrent-share-${i}`),
      ),
    );
    const parsed = results.map((res) => {
      expect(res.statusCode, res.body).toBe(200);
      return ClubGrouponClaimResponseSchema.parse(res.json());
    });
    expect(parsed.filter((r) => r.alreadyClaimed === false)).toHaveLength(1);
    expect(parsed.filter((r) => r.alreadyClaimed === true)).toHaveLength(9);
    expect(parsed.filter((r) => r.templateId === 12)).toHaveLength(10);
    expect(await readWallet(h, 'copper')).toBe(copperBefore + 20000);
    const claimRows = await scalar(
      h,
      'SELECT COUNT(*) AS c FROM wave7_club_groupon_claims WHERE player_id = ? AND template_id = 12',
      [h.playerId],
    );
    expect(claimRows).toBe(1);

    expect(await scalar(h, 'SELECT COUNT(*) AS c FROM payment_order_intents')).toBe(orderCountBefore);
    expect(await scalar(h, 'SELECT COUNT(*) AS c FROM player_consume_ledger')).toBe(ledgerCountBefore);
    expect(await readWallet(h, 'gold')).toBe(goldBefore);
  });

  // ref: 任务单 T7-E71 §4C-6：领奖凭证表排除在备份导出之外（backup-repository.ts:116）
  it('已领取凭证不会进入玩家备份导出（防回档重复领奖）', async () => {
    const h = await openHarness(20);
    for (let i = 0; i < 10; i += 1) {
      const other = await guest(h.app);
      await setVip(other, 1);
    }
    const ok = await claim(h, 12, 'req-backup-claim');
    expect(ok.statusCode, ok.body).toBe(200);
    // ref: apps/server/src/db/backup-repository.ts:116 —— 领奖凭证按表名进入排除清单，真实导出表集合不含该表
    const { exportPlayerBackup } = await import('../services/backup.js');
    const backup = await exportPlayerBackup(h.app.context.db, h.playerId, BASE_NOW);
    const keys = Object.keys(backup.tables);
    expect(keys).not.toContain('wave7_club_groupon_claims');
    expect(keys).toContain('players');
    expect(keys).not.toContain('payment_order_intents');
    // 正向对照：确实有领取凭证落库，证明排除而非未领到
    expect(
      await scalar(h, 'SELECT COUNT(*) AS c FROM wave7_club_groupon_claims WHERE player_id = ?', [h.playerId]),
    ).toBe(1);
  });

  // ref: 任务单 T7-E71 §4B-3 窗口规则 + L7211（origin 模式 texts 21437「{0}月{1}日5点——{2}月{3}日5点」）
  it('TZ=UTC 下活动时间文案日期取 UTC+8 分量，与 UTC+8 业务日键一致', () => {
    const prevTz = process.env.TZ;
    process.env.TZ = 'UTC';
    try {
      // UTC+8 2027-01-01 05:00（UTC 2026-12-31 21:00）：本地 UTC 日期为 12-31，UTC+8 业务日为 2027-01-01
      const openServerTimeMs = Date.UTC(2026, 11, 31, 21, 0, 0);
      expect(new Date(openServerTimeMs).getTimezoneOffset()).toBe(0);
      expect(getUtc8BusinessDayKey(openServerTimeMs)).toBe('2027-01-01');
      const window = resolveGrouponWindow(openServerTimeMs + 1000, openServerTimeMs, 1, 'origin');
      expect(window.open).toBe(true);
      expect(window.windowEndMs).not.toBeNull();
      expect(getUtc8BusinessDayKey(window.windowEndMs!)).toBe('2027-01-04');
      expect(resolveGrouponScheduleText(openServerTimeMs + 1000, openServerTimeMs, 'origin')).toBe(
        '本期活动时间：1月1日5点——1月4日5点',
      );
      // all_open 文案不变
      expect(resolveGrouponScheduleText(openServerTimeMs + 1000, openServerTimeMs, 'all_open')).toBe(
        '福利活动长期开放中（每档奖励每位主公限领一次）',
      );
    } finally {
      if (prevTz === undefined) delete process.env.TZ;
      else process.env.TZ = prevTz;
    }
  });

  it('legacy 种子（activeEdition=legacy）仅输出有档位的 1~4 类页签，空页签不触发 items min(1) 校验失败', async () => {
    // ref: data/tables/seed/wave7-club-groupon.json legacyTemplates 仅 grouponType 1×4 + 2×3 + 3×2 + 4×2 = 11 档（无 5/6/7 类）
    // ref: packages/shared ClubGrouponTabSchema.items min(1)；PHASE-7-TASK-LIST T7-E71 响应 Schema
    const root = await mkdtemp(path.join(tmpdir(), 'wave7-club-legacy-'));
    const tablesDir = path.join(root, 'seed');
    try {
      await cp(path.resolve(SERVER_ROOT, '../../data/tables/seed'), tablesDir, { recursive: true });
      const seedPath = path.join(tablesDir, 'wave7-club-groupon.json');
      const seed = JSON.parse(await readFile(seedPath, 'utf-8')) as { activeEdition: string; legacyTemplates: unknown[] };
      seed.activeEdition = 'legacy';
      await writeFile(seedPath, JSON.stringify(seed, null, 2), 'utf-8');
      const app = await buildApp({
        logger: false,
        databaseUrl: ':memory:',
        tablesDir,
        jwtSecret: TEST_SECRET,
        now: () => BASE_NOW,
        authRateLimit: false,
        gmEnabled: false,
        gmAccount: false,
        redisUrl: null,
      });
      apps.add(app);
      await ensureWave7ClubGrouponSchema(app.context.db);
      await ensureWp10Schema(app.context.db);
      const h = await guest(app);
      await exec(h, 'UPDATE players SET level = ? WHERE id = ?', [20, h.playerId]);
      const res = await app.inject({ method: 'GET', url: '/api/v1/club-groupon/state', headers: h.headers });
      expect(res.statusCode, res.body).toBe(200);
      const state = ClubGrouponStateResponseSchema.parse(res.json());
      expect(state.edition).toBe('legacy');
      expect(state.tabs.map((tab) => tab.grouponType)).toEqual([1, 2, 3, 4]);
      expect(state.tabs.map((tab) => tab.items.length)).toEqual([4, 3, 2, 2]);
      expect(seed.legacyTemplates.length).toBe(11);
      for (const tab of state.tabs) expect(tab.items.length).toBeGreaterThan(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
