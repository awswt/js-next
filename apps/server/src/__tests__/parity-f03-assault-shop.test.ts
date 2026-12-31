import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { AuthResponseSchema, Wp13AssaultShopStateResponseSchema, Wp13AssaultShopBuyResponseSchema } from '@js/shared';
import { buildApp } from '../app.js';
import { buyAssaultShopItem, getAssaultShopState } from '../services/wp13-assault-shop.js';

const TEST_SECRET = 'parity-f03-assault-shop-test-secret-0123456789';
const NOW = Date.UTC(2026, 11, 28, 12, 0, 0);
const SEASON_KEY = '2026-12';
const apps: FastifyInstance[] = [];

async function createApp(nowRef: { value: number }): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => nowRef.value,
    seedGenerator: () => 12345,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
}

async function exec(app: FastifyInstance, sqlText: string, args: Array<string | number | null> = []) {
  await app.context.db.client.execute({ sql: sqlText, args });
}

async function rows(app: FastifyInstance, sqlText: string, args: Array<string | number | null> = []) {
  const res = await app.context.db.client.execute({ sql: sqlText, args });
  return res.rows as Array<Record<string, unknown>>;
}

async function guest(app: FastifyInstance): Promise<{ token: string; playerId: string; headers: Record<string, string> }> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return { token: auth.token, playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function setLevel(app: FastifyInstance, playerId: string, level: number) {
  await exec(app, 'UPDATE players SET level = ? WHERE id = ?', [level, playerId]);
}

async function seedProfile(app: FastifyInstance, playerId: string, score: number, seasonKey = SEASON_KEY) {
  await exec(app,
    'INSERT INTO p9_wp13_assault_profiles (player_id, season_key, max_level, score, stamina, double_remaining, battles_today, last_reset_date, claimed_daily_date, updated_at) VALUES (?, ?, 3, ?, 10, 0, 0, ?, NULL, ?) ON CONFLICT (player_id, season_key) DO UPDATE SET score = excluded.score, max_level = 3',
    [playerId, seasonKey, score, '2026-12-28', NOW],
  );
}

async function buy(app: FastifyInstance, headers: Record<string, string>, body: Record<string, unknown>) {
  return app.inject({ method: 'POST', url: '/api/v1/wp13/assault/shop/buy', headers, payload: body });
}

afterEach(async () => {
  for (const app of apps) await app.close();
  apps.length = 0;
});

describe('PARITY F-03 强袭商店', () => {
  it('GET 只返回当期 idassault_shop=1 组，字面值对齐 device 表，id=0 保留复合键', async () => {
    const app = await createApp({ value: NOW }); apps.push(app);
    const g = await guest(app);
    await setLevel(app, g.playerId, 10);
    await seedProfile(app, g.playerId, 200000);
    const res = await app.inject({ method: 'GET', url: '/api/v1/wp13/assault/shop', headers: g.headers });
    expect(res.statusCode).toBe(200);
    const body = Wp13AssaultShopStateResponseSchema.parse(res.json());
    // ref: js-origin device/assault_shop_items.json idassault_shop=1 共 15 行（非全表 4653）
    const items = body.groups.flatMap((gr) => gr.items);
    expect(items.length).toBe(15);
    // ref: js-origin device/assault_shop_items.json id=1
    const item1 = items.find((it) => it.id === 1)!;
    expect(item1.treasureType).toBe(36);
    expect(item1.param0).toBe(36);
    expect(item1.param1).toBe(1);
    expect(item1.costAssaultScore).toBe(150000);
    expect(item1.reqLevel).toBe(10);
    expect(item1.purchaseLimit).toBe(1);
    // ref: js-origin device/assault_shop_items.json id=3
    const item3 = items.find((it) => it.id === 3)!;
    expect(item3.costAssaultScore).toBe(50000);
    expect(item3.purchaseLimit).toBe(1);
    expect(body.groups.find((gr) => gr.quality === 4)?.items.some((it) => it.id === 3)).toBe(true);
    expect(body.assaultScore).toBe(200000);
    // ref: 任务单 §二 2.3 group 27 缺 id 行 = id 0，须保留不丢弃
    const ctx = app.context;
    const state27 = await getAssaultShopState(ctx, g.playerId, NOW, { assaultShopId: 27 });
    const items27 = state27.groups.flatMap((gr) => gr.items);
    expect(items27.length).toBe(55);
    expect(items27.some((it) => it.id === 0)).toBe(true);
    expect(items27.find((it) => it.id === 0)).toMatchObject({ treasureType: 60, param0: 81, param1: 1, costAssaultScore: 2000, purchaseLimit: 0 });
  });

  it('购买 id=1 扣可消费积分不扣累计 score，限购后拒绝，等级不足拒绝', async () => {
    const app = await createApp({ value: NOW }); apps.push(app);
    const g = await guest(app);
    await setLevel(app, g.playerId, 10);
    await seedProfile(app, g.playerId, 200000);
    const ok = await buy(app, g.headers, { itemId: 1, count: 1, requestId: 'req-1' });
    expect(ok.statusCode).toBe(200);
    const parsed = Wp13AssaultShopBuyResponseSchema.parse(ok.json());
    expect(parsed.operate).toBe('OK');
    expect(parsed.itemId).toBe(1);
    expect(parsed.cost).toBe(150000);
    expect(parsed.assaultScore).toBe(50000);
    expect(parsed.remaining).toBe(0);
    const prof = await rows(app, 'SELECT score, max_level FROM p9_wp13_assault_profiles WHERE player_id = ? AND season_key = ?', [g.playerId, SEASON_KEY]);
    expect(Number(prof[0]?.score)).toBe(200000);
    expect(Number(prof[0]?.max_level)).toBe(3);
    const again = await buy(app, g.headers, { itemId: 1, count: 1, requestId: 'req-2' });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('SHOP_LIMIT_REACHED');
    const ten = await buy(app, g.headers, { itemId: 1, count: 10, requestId: 'req-3' });
    expect(ten.statusCode).toBe(400);
    expect(ten.json().code).toBe('SHOP_LIMIT_REACHED');
    const low = await guest(app);
    await setLevel(app, low.playerId, 9);
    await seedProfile(app, low.playerId, 200000);
    const locked = await buy(app, low.headers, { itemId: 1, count: 1, requestId: 'req-low' });
    expect(locked.statusCode).toBe(403);
    expect(locked.json().code).toBe('PREREQUISITE_NOT_MET');
  });

  it('积分不足拒绝且不扣分；非法 count=2 返回 VALIDATION_ERROR', async () => {
    const app = await createApp({ value: NOW }); apps.push(app);
    const g = await guest(app);
    await setLevel(app, g.playerId, 10);
    await seedProfile(app, g.playerId, 1000);
    const poor = await buy(app, g.headers, { itemId: 1, count: 1, requestId: 'poor-1' });
    expect(poor.statusCode).toBe(400);
    expect(poor.json().code).toBe('INSUFFICIENT_RESOURCES');
    const state = await app.inject({ method: 'GET', url: '/api/v1/wp13/assault/shop', headers: g.headers });
    expect(state.json().assaultScore).toBe(1000);
    const bad = await buy(app, g.headers, { itemId: 1, count: 2, requestId: 'bad-1' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe('VALIDATION_ERROR');
  });

  it('id=0 复合键商品 count=10 不限购成功扣 10 倍（group27 第 1 行）', async () => {
    const app = await createApp({ value: NOW }); apps.push(app);
    const g = await guest(app);
    await setLevel(app, g.playerId, 10);
    await seedProfile(app, g.playerId, 50000);
    // ref: js-origin device/assault_shop_items.json idassault_shop=27 首行 id 缺省=0，cost=2000，purchase_limit 缺省=0 不限购
    const res = await buyAssaultShopItem(app.context, g.playerId, { itemId: 0, count: 10, requestId: 'zero-1' }, NOW, { assaultShopId: 27 });
    expect(res.operate).toBe('OK');
    expect(res.cost).toBe(20000);
    expect(res.assaultScore).toBe(30000);
    expect(res.remaining).toBeNull();
    const prof = await rows(app, 'SELECT score FROM p9_wp13_assault_profiles WHERE player_id = ? AND season_key = ?', [g.playerId, SEASON_KEY]);
    expect(Number(prof[0]?.score)).toBe(50000);
  });

  it('窗口切换（次月赛季）后限购重置并可再次购买', async () => {
    const nowRef = { value: NOW };
    const app = await createApp(nowRef); apps.push(app);
    const g = await guest(app);
    await setLevel(app, g.playerId, 10);
    await seedProfile(app, g.playerId, 200000);
    const first = await buy(app, g.headers, { itemId: 1, count: 1, requestId: 'win-1' });
    expect(first.statusCode).toBe(200);
    // ref: 任务单 §二 AssaultShopUI.cs:236-243 限购按 assault_setting 时间窗（强袭赛季）重置
    nowRef.value = Date.UTC(2027, 0, 5, 12, 0, 0);
    await seedProfile(app, g.playerId, 200000, '2027-01');
    const state = await getAssaultShopState(app.context, g.playerId, nowRef.value);
    const item1 = state.groups.flatMap((gr) => gr.items).find((x) => x.id === 1)!;
    expect(item1.bought).toBe(0);
    const second = await buyAssaultShopItem(app.context, g.playerId, { itemId: 1, count: 1, requestId: 'win-2' }, nowRef.value);
    expect(second.cost).toBe(150000);
  });

  it('requestId 幂等重放不双扣；并发两笔只成功一笔', async () => {
    const app = await createApp({ value: NOW }); apps.push(app);
    const g = await guest(app);
    await setLevel(app, g.playerId, 10);
    await seedProfile(app, g.playerId, 400000);
    const r1 = await buy(app, g.headers, { itemId: 1, count: 1, requestId: 'idem-1' });
    expect(r1.statusCode).toBe(200);
    const replay = await buy(app, g.headers, { itemId: 1, count: 1, requestId: 'idem-1' });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().assaultScore).toBe(250000);
    const state1 = await app.inject({ method: 'GET', url: '/api/v1/wp13/assault/shop', headers: g.headers });
    expect(state1.json().assaultScore).toBe(250000);
    const g2 = await guest(app);
    await setLevel(app, g2.playerId, 10);
    await seedProfile(app, g2.playerId, 200000);
    const [a, b] = await Promise.all([
      buy(app, g2.headers, { itemId: 1, count: 1, requestId: 'conc-a' }),
      buy(app, g2.headers, { itemId: 1, count: 1, requestId: 'conc-b' }),
    ]);
    const codes = [a.statusCode, b.statusCode].sort();
    expect(codes[0]).toBe(200);
    expect([409, 400]).toContain(codes[1]);
    const st2 = await app.inject({ method: 'GET', url: '/api/v1/wp13/assault/shop', headers: g2.headers });
    expect(st2.json().assaultScore).toBe(50000);
  });

  it('GET 商店为无锁只读投影：不开启写事务、不落库档案/商店状态，返回积分 0 默认态', async () => {
    const app = await createApp({ value: NOW }); apps.push(app);
    const g = await guest(app);
    await setLevel(app, g.playerId, 10);
    const txSpy = vi.spyOn(app.context.db, 'withTransaction');
    const body = Wp13AssaultShopStateResponseSchema.parse(await getAssaultShopState(app.context, g.playerId, NOW));
    expect(body.assaultScore).toBe(0);
    expect(body.score).toBe(0);
    expect(txSpy).not.toHaveBeenCalled();
    txSpy.mockRestore();
    const res = await app.inject({ method: 'GET', url: '/api/v1/wp13/assault/shop', headers: g.headers });
    expect(res.statusCode).toBe(200);
    Wp13AssaultShopStateResponseSchema.parse(res.json());
    const prof = await rows(app, 'SELECT COUNT(*) AS c FROM p9_wp13_assault_profiles WHERE player_id = ?', [g.playerId]);
    expect(Number(prof[0]?.c)).toBe(0);
    const shopState = await rows(app, 'SELECT COUNT(*) AS c FROM p9_wp13_assault_shop_state WHERE player_id = ?', [g.playerId]);
    expect(Number(shopState[0]?.c)).toBe(0);
  });

  it('购买武将卡商品 id=2（treasure_type=0 param0=3003）按 heroesById 解析真实名称「孙尚香」', async () => {
    const app = await createApp({ value: NOW }); apps.push(app);
    const g = await guest(app);
    await setLevel(app, g.playerId, 10);
    await seedProfile(app, g.playerId, 200000);
    const res = await buy(app, g.headers, { itemId: 2, count: 1, requestId: 'hero-1' });
    expect(res.statusCode).toBe(200);
    const parsed = Wp13AssaultShopBuyResponseSchema.parse(res.json());
    expect(parsed.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'hero:hero_gen_3003', currencyLabel: '孙尚香', amount: 1 },
    ]);
    // GET 奖励预览同步使用真实武将名
    const state = Wp13AssaultShopStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/wp13/assault/shop', headers: g.headers })).json(),
    );
    const item2 = state.groups.flatMap((gr) => gr.items).find((it) => it.id === 2);
    expect(item2?.rewardPreview).toMatchObject({ currencyLabel: '孙尚香' });
  });
});