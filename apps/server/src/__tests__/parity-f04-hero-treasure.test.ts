import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { getCraftState } from '../services/wp13-guild-nation.js';
import { getHeroTreasureState, buyHeroTreasure } from '../services/hero-treasure.js';

const TEST_SECRET = 'parity-f04-hero-treasure-secret-0123456789abcdef';
// 开服时间：2013-05-01 00:00:00 UTC（Getdays=6月30天+7月31天=61天）
const SERVER_OPEN_SEC = 1367366400;
const DAY_MS = 86_400_000;

const apps: FastifyInstance[] = [];

afterEach(async () => {
  while (apps.length > 0) {
    const app = apps.pop();
    if (app) await app.close();
  }
});

async function makeApp(options?: { nowMs?: number; serverOpenTimeSec?: number | null }) {
  let nowMs = options?.nowMs ?? SERVER_OPEN_SEC * 1000 + 100 * DAY_MS;
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => nowMs,
    serverOpenTime: options?.serverOpenTimeSec == null ? SERVER_OPEN_SEC : options.serverOpenTimeSec,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.push(app);
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = res.json() as { playerId: string; token: string };
  const headers = { authorization: `Bearer ${auth.token}` };
  return {
    app,
    playerId: auth.playerId,
    headers,
    setNow(next: number) { nowMs = next; },
  };
}

async function setHeroToken(app: FastifyInstance, playerId: string, amount: number, nowMs: number) {
  await app.context.db.client.execute({
    sql: 'INSERT INTO wp7_player_currencies (player_id, currency, amount, updated_at) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT (player_id, currency) DO UPDATE SET amount = excluded.amount, updated_at = excluded.updated_at',
    args: [playerId, 'hero_token', amount, nowMs],
  });
}

async function getHeroToken(app: FastifyInstance, playerId: string): Promise<number> {
  const res = await app.context.db.client.execute({
    sql: 'SELECT amount FROM wp7_player_currencies WHERE player_id = ? AND currency = ?',
    args: [playerId, 'hero_token'],
  });
  const rows = res.rows as Array<Record<string, unknown>>;
  return rows[0] ? Number(rows[0].amount) : 0;
}

async function setCraftMatch(app: FastifyInstance, craftMatch: number, nowMs: number) {
  await app.context.db.client.execute({
    sql: 'INSERT INTO p9_wp13_craft_contexts (season_key, match_type, status, turn, round, idcraft, updated_at) ' +
      'VALUES (?, 1, 6, 0, 0, ?, ?) ON CONFLICT (season_key, match_type) DO UPDATE SET idcraft = excluded.idcraft',
    args: ['2026-12', craftMatch, nowMs],
  });
}

async function listGems(app: FastifyInstance, playerId: string) {
  const res = await app.context.db.client.execute({
    sql: 'SELECT id, template_id, quality, name, equipped_amulet_id FROM p9_wp10_player_gems WHERE player_id = ? ORDER BY created_at, id',
    args: [playerId],
  });
  return res.rows as Array<Record<string, unknown>>;
}

describe('PARITY-F04 珍宝阁 / 英雄帖商店契约', () => {
  it('未登录拒绝访问 state 与 buy', async () => {
    const { app } = await makeApp();
    const r1 = await app.inject({ method: 'GET', url: '/api/v1/wp13/hero-treasure/state' });
    const r2 = await app.inject({ method: 'GET', url: '/api/v1/wp13/hero-treasure' });
    const r3 = await app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', payload: { id: 1 } });
    expect(r1.statusCode).toBe(401);
    expect(r2.statusCode).toBe(401);
    expect(r3.statusCode).toBe(401);
  });

  it('GET state 返回 100 件商品与英雄帖/槽位/届数/开服天数摘要', async () => {
    const { app, headers, playerId } = await makeApp();
    // 2 颗未镶嵌宝石 + 1 颗已镶嵌宝石
    await app.context.db.client.execute({
      sql: 'INSERT INTO p9_wp10_player_gems (id, player_id, template_id, name, quality, level, exp, equipped_amulet_id, socket_index, created_at, updated_at) VALUES ' +
        "('g1', ?, 1, '测试宝石', 3, 1, 0, NULL, NULL, 1, 1), ('g2', ?, 2, '测试宝石2', 3, 1, 0, NULL, NULL, 2, 2), ('g3', ?, 3, '已镶嵌', 3, 1, 0, 'amulet-1', 0, 3, 3)",
      args: [playerId, playerId, playerId],
    });
    const res = await app.inject({ method: 'GET', url: '/api/v1/wp13/hero-treasure/state', headers });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.items).toHaveLength(100); // ref: js-origin device/hero_shops.json 共 100 行
    // ref: hero_shops id=1..3（js-origin device/hero_shops.json 原始行）
    expect(body.items[0]).toMatchObject({
      id: 1, quality: 5, cost: 1, openTime: 3, gemType: 7, gemTemplate: 43,
      treasureType: 54, param0: 7, param1: 43, rewardLabel: '煌彩太一宝石', // ref: Gem.cs:26 gem_type#7 煌彩 + gem_socket#0 太一 + 宝石
      // ref: ChestRoomUI.cs:175 craft_match(开服 100 天 = floor(100/7)=14 届) >= open_time(3) → 解锁；
      // 玩家 heroToken=0 < cost=1 → 投影状态 NO_TOKEN（M0-06 解锁与余额分离）
      purchased: false, unlocked: true, state: 'NO_TOKEN',
    });
    expect(body.items[1]).toMatchObject({ id: 2, param0: 263, param1: 43, openTime: 4, twomonthTime: 1371225600, cost: 1, quality: 5, rewardLabel: '煌彩两仪宝石' });
    expect(body.items[2]).toMatchObject({ id: 3, param0: 519, param1: 43, openTime: 5, twomonthTime: 1373817600, cost: 1, quality: 5 });
    expect(body.items[99]).toMatchObject({ id: 100, openTime: 102, cost: 1, treasureType: 54, quality: 5 });
    expect(body.heroToken).toBe(0);
    // ref: Character.gem_slot_max() = 16 + gem_slot*4，默认扩容 0 → 16；gem_slot_count 仅算未镶嵌宝石 → 2
    expect(body.gemSlot).toEqual({ used: 2, max: 16 });
    // ref: M0-06 craft_match 随开服周数推进：floor(100 天 / 7)=14 届（wp13 每赛季 7 天，teamfightSeasonKey 按 ISO 周）
    expect(body.craftMatch).toBe(14);
    expect(body.serverOpenDays).toBe(100);
    // lead 契约别名路径 GET /wp13/hero-treasure 同样可用
    const alias = await app.inject({ method: 'GET', url: '/api/v1/wp13/hero-treasure', headers });
    expect(alias.statusCode).toBe(200);
    expect(alias.json().items).toHaveLength(100);
  });

  it('GET state 为无锁只读投影：服务层不开写事务、不写购买/请求/宝石表；不存在玩家返回 NOT_FOUND', async () => {
    const { app, headers, playerId } = await makeApp();
    const txSpy = vi.spyOn(app.context.db, 'withTransaction');
    const state = await getHeroTreasureState(app.context, playerId);
    expect(state.items).toHaveLength(100);
    expect(txSpy).not.toHaveBeenCalled();
    txSpy.mockRestore();
    const res = await app.inject({ method: 'GET', url: '/api/v1/wp13/hero-treasure/state', headers });
    expect(res.statusCode).toBe(200);
    const countOf = async (table: string) => {
      const out = await app.context.db.client.execute({
        sql: `SELECT COUNT(*) AS c FROM ${table} WHERE player_id = ?`,
        args: [playerId],
      });
      return Number((out.rows[0] as Record<string, unknown> | undefined)?.c);
    };
    expect(await countOf('p9_wp13_hero_treasure_purchases')).toBe(0);
    expect(await countOf('p9_wp13_hero_treasure_requests')).toBe(0);
    expect(await countOf('p9_wp10_player_gems')).toBe(0);
    await expect(getHeroTreasureState(app.context, 'ghost-player')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('craft_match 未达 open_time 拒绝（PREREQUISITE_NOT_MET）且不扣英雄帖', async () => {
    const nowMs = SERVER_OPEN_SEC * 1000 + 100 * DAY_MS;
    const { app, headers, playerId } = await makeApp({ nowMs });
    await setHeroToken(app, playerId, 5, nowMs);
    // ref: hero_shops id=20 open_time=22；开服 100 天届次=14 < 22
    await setCraftMatch(app, 14, nowMs);
    const res = await app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', headers, payload: { id: 20 } });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(await getHeroToken(app, playerId)).toBe(5);
    expect(await listGems(app, playerId)).toHaveLength(0);
  });

  it('真实跨服赛季入口累计三届后按开服周数解锁最低门槛商品（craftMatch 不再永久为 1）', async () => {
    const { app, playerId: seedPlayerId, setNow } = await makeApp({ nowMs: Date.UTC(2013, 5, 15, 12, 0, 0) });
    for (const month of [5, 6, 7]) {
      const now = Date.UTC(2013, month, 15, 12, 0, 0);
      setNow(now);
      await getCraftState(app.context, seedPlayerId);
    }
    const authRes = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(authRes.statusCode).toBe(201);
    const auth = authRes.json() as { playerId: string; token: string };
    const headers = { authorization: `Bearer ${auth.token}` };
    await setHeroToken(app, auth.playerId, 5, Date.UTC(2013, 7, 15, 12, 0, 0));
    // ref: hero_shops id=1 open_time=3（js-origin device/hero_shops.json）
    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/wp13/hero-treasure/state', headers });
    expect(stateRes.statusCode).toBe(200);
    // ref: M0-06 2013-05-01 开服至 2013-08-15 12:00 共 106.5 天 → floor(106.5/7)=15 届 >= open_time(3)
    expect(stateRes.json().craftMatch).toBe(15);
    expect(stateRes.json().items[0]).toMatchObject({ id: 1, openTime: 3, unlocked: true, state: 'BUYABLE' });
    const bought = await app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', headers, payload: { id: 1 } });
    expect(bought.statusCode).toBe(200);
    expect(await getHeroToken(app, auth.playerId)).toBe(4);
    expect(await listGems(app, auth.playerId)).toHaveLength(1);
  });

  it('开服天数未达 Getdays 窗口拒绝（PREREQUISITE_NOT_MET）且不扣英雄帖', async () => {
    // 开服仅过 30 天：Getdays(2013-05-01)=6月30天+7月31天=61 天，30 < 61
    const nowMs = SERVER_OPEN_SEC * 1000 + 30 * DAY_MS;
    const { app, headers, playerId } = await makeApp({ nowMs });
    await setHeroToken(app, playerId, 5, nowMs);
    await setCraftMatch(app, 10, nowMs);
    const res = await app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', headers, payload: { id: 1 } });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(await getHeroToken(app, playerId)).toBe(5);
  });

  it('英雄帖不足（hero_token=0 < cost=1）拒绝 INSUFFICIENT_RESOURCES 且文案对齐 texts#21067', async () => {
    const nowMs = SERVER_OPEN_SEC * 1000 + 100 * DAY_MS;
    const { app, headers, playerId } = await makeApp({ nowMs });
    await setCraftMatch(app, 10, nowMs);
    await setHeroToken(app, playerId, 0, nowMs);
    const res = await app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', headers, payload: { id: 1 } });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('INSUFFICIENT_RESOURCES');
    // ref: texts#21067（ChestRoomUI.cs:305）
    expect(res.json().message).toContain('所需英雄帖不足');
  });

  it('宝石背包已满（gem_slot_count >= gem_slot_max=16）拒绝 CONFLICT 且文案对齐 texts#21068', async () => {
    const nowMs = SERVER_OPEN_SEC * 1000 + 100 * DAY_MS;
    const { app, headers, playerId } = await makeApp({ nowMs });
    await setCraftMatch(app, 10, nowMs);
    await setHeroToken(app, playerId, 5, nowMs);
    const values: string[] = [];
    const args: (string | number)[] = [];
    for (let i = 0; i < 16; i += 1) {
      values.push('(?, ?, 43, ?, 5, 1, 0, NULL, NULL, ?, ?)');
      args.push(`full-gem-${i}`, playerId, '煌彩宝石', i, i);
    }
    await app.context.db.client.execute({
      sql: 'INSERT INTO p9_wp10_player_gems (id, player_id, template_id, name, quality, level, exp, equipped_amulet_id, socket_index, created_at, updated_at) VALUES ' + values.join(','),
      args,
    });
    const res = await app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', headers, payload: { id: 1 } });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('CONFLICT');
    // ref: texts#21068（ChestRoomUI.cs:311）
    expect(res.json().message).toContain('宝石背包已满');
    expect(await getHeroToken(app, playerId)).toBe(5);
  });

  it('成功购买扣 1 英雄帖、写购买记录、发放 template=param1(43) 品质 5 宝石，重复购买 CONFLICT 不双扣双发且重进保留', async () => {
    const nowMs = SERVER_OPEN_SEC * 1000 + 100 * DAY_MS;
    const { app, headers, playerId } = await makeApp({ nowMs });
    await setCraftMatch(app, 10, nowMs);
    await setHeroToken(app, playerId, 3, nowMs);

    const ok = await app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', headers, payload: { id: 1 } });
    expect(ok.statusCode).toBe(200);
    const body = ok.json();
    expect(body.operate).toBe('OK'); // ref: SCHeroTokenBuy_0x37C operate OK（ChestRoomUI.cs:355）
    expect(body.id).toBe(1);
    expect(body.cost).toBe(1); // ref: hero_shops.cost=1
    expect(body.state.heroToken).toBe(2);
    expect(body.state.items[0]).toMatchObject({ id: 1, purchased: true, state: 'PURCHASED' });
    expect(await getHeroToken(app, playerId)).toBe(2);

    const gems = await listGems(app, playerId);
    expect(gems).toHaveLength(1);
    // ref: hero_shops#1 param1=43, quality=5（Gem.cs:108-130 模板品质）
    expect(Number(gems[0]!.template_id)).toBe(43);
    expect(gems[0]!.name).toBe('煌彩太一宝石'); // ref: Gem.cs:26 param0=7 低字节7=煌彩、高字节0=太一
    expect(body.rewards[0]).toMatchObject({ type: 'CURRENCY', currencyLabel: '煌彩太一宝石', amount: 1 });
    expect(Number(gems[0]!.quality)).toBe(5);
    expect(gems[0]!.equipped_amulet_id).toBeNull();

    const again = await app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', headers, payload: { id: 1 } });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('CONFLICT');
    expect(await getHeroToken(app, playerId)).toBe(2);
    expect(await listGems(app, playerId)).toHaveLength(1);

    // 重进（重新 GET state）保留已购状态
    const reget = await app.inject({ method: 'GET', url: '/api/v1/wp13/hero-treasure/state', headers });
    expect(reget.json().items[0]).toMatchObject({ id: 1, purchased: true, state: 'PURCHASED' });
    expect(reget.json().heroToken).toBe(2);
  });

  it('并发两次购买同一 id 仅一次成功（不双扣、不双发）', async () => {
    const nowMs = SERVER_OPEN_SEC * 1000 + 100 * DAY_MS;
    const { app, headers, playerId } = await makeApp({ nowMs });
    await setCraftMatch(app, 10, nowMs);
    await setHeroToken(app, playerId, 5, nowMs);
    const [a, b] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', headers, payload: { id: 1 } }),
      app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', headers, payload: { id: 1 } }),
    ]);
    const codes = [a.statusCode, b.statusCode].sort();
    expect(codes).toEqual([200, 409]);
    expect(await getHeroToken(app, playerId)).toBe(4);
    expect(await listGems(app, playerId)).toHaveLength(1);
  });

  it('requestId 幂等重放返回同一响应且不重复扣英雄帖/发宝石；非法 playerId 显式 NOT_FOUND', async () => {
    const nowMs = SERVER_OPEN_SEC * 1000 + 100 * DAY_MS;
    const { app, headers, playerId } = await makeApp({ nowMs });
    await setCraftMatch(app, 10, nowMs);
    await setHeroToken(app, playerId, 3, nowMs);
    const payload = { id: 1, requestId: 'ht-req-1' };
    const first = await app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', headers, payload });
    expect(first.statusCode).toBe(200);
    const replay = await app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', headers, payload });
    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toEqual(first.json());
    expect(await getHeroToken(app, playerId)).toBe(2);
    expect(await listGems(app, playerId)).toHaveLength(1);
    const reqRows = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS c FROM p9_wp13_hero_treasure_requests WHERE player_id = ? AND request_id = ?',
      args: [playerId, 'ht-req-1'],
    });
    expect(Number((reqRows.rows[0] as Record<string, unknown> | undefined)?.c)).toBe(1);
    // 不同 requestId 重复购买同一商品仍按已购拒绝
    const other = await app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', headers, payload: { id: 1, requestId: 'ht-req-2' } });
    expect(other.statusCode).toBe(409);
    await expect(buyHeroTreasure(app.context, 'ghost-player', { id: 1, requestId: 'ht-ghost' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('id 越界（0 / 101）返回参数校验错误', async () => {
    const { app, headers } = await makeApp();
    for (const id of [0, 101]) {
      const res = await app.inject({ method: 'POST', url: '/api/v1/wp13/hero-treasure/buy', headers, payload: { id } });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('VALIDATION_ERROR');
    }
  });
});
