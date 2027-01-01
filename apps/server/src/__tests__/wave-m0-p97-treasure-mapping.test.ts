import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  ORIGINAL_TREASURE_REWARD_SPECS,
  P97LimitedShopBuyResponseSchema,
  P97LimitedShopCatalogResponseSchema,
  applyPlayerExpGain,
  resolveTreasureReward,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { createWp7Repositories } from '../db/wp7-repositories.js';
import { loadP97LimitedShopSeed } from '../services/p97-limited-shops.js';
import { upsertEventWindowOverride } from '../services/p97-payment-channels.js';

const TEST_JWT_SECRET = 'wave-m0-p97-treasure-mapping-test-secret-0123456789';
const WAVE_NOW = Date.UTC(2016, 8, 2, 20, 0, 0);

const apps: FastifyInstance[] = [];
afterEach(async () => {
  while (apps.length > 0) await apps.pop()?.close();
});

async function createTestApp(): Promise<FastifyInstance> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 86_400,
    now: () => WAVE_NOW,
    authRateLimit: false,
    gmAccount: false,
    gmEnabled: false,
    redisUrl: null,
  });
  apps.push(app);
  return app;
}

async function register(app: FastifyInstance, username: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'limited-shop-password' },
  });
  expect(response.statusCode).toBe(201);
  return AuthResponseSchema.parse(response.json());
}

function authHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

// 全表唯一 treasure_type 枚举；ref: origin_query.py table shop_limit_items（15,096 行统计）
const EXPECTED_TYPES = [4, 8, 10, 40, 45, 54, 55, 60, 92] as const;

// 原版 treasure_types 语义 → 统一发奖映射（ref: origin_query.py table treasure_types --id N）
const EXPECTED_SPECS: Record<number, { kind: string; key: string; label: string }> = {
  // ref: treasure_types#4 money 钱币 → 铜钱
  4: { kind: 'COPPER', key: 'copper', label: '铜钱' },
  // ref: treasure_types#8 experience 经验值 → 主角经验
  8: { kind: 'PLAYER_EXP', key: 'exp', label: '经验值' },
  // ref: treasure_types#10 enchant_stone 强化石 → 道具 item_mat_enhance_stone
  10: { kind: 'ITEM', key: 'item_mat_enhance_stone', label: '强化石' },
  // ref: treasure_types#40 generalsoul_orange 橙魂 → soul_orange 钱包
  40: { kind: 'CURRENCY', key: 'soul_orange', label: '橙魂' },
  // ref: treasure_types#45 gem_shard 宝石碎片 → gem_shard 钱包
  45: { kind: 'CURRENCY', key: 'gem_shard', label: '宝石碎片' },
  // ref: treasure_types#54 special_gem 特殊宝石 → wp10 宝石实例
  54: { kind: 'CURRENCY', key: 'instance:gem', label: '特殊宝石' },
  // ref: treasure_types#55 spirit_skill_money 灵兽技能碎片 → spirit_skill_money 钱包
  55: { kind: 'CURRENCY', key: 'spirit_skill_money', label: '灵兽技能碎片' },
  // ref: treasure_types#60 rune 符石 → wp10 符石实例
  60: { kind: 'CURRENCY', key: 'instance:rune', label: '符石' },
  // ref: treasure_types#92 general_public_exp 将星录经验 → general_public_exp 钱包
  92: { kind: 'CURRENCY', key: 'general_public_exp', label: '将星录经验' },
};

interface BuyCase {
  waveId: number;
  itemId: number;
  treasureType: number;
  param0: number | null;
  param1: number;
  price: number;
  expectedReward: Record<string, unknown>;
}

// 每个 treasure_type 选一件真实波次商品（ref: data/tables/seed/p97-limited-shops.json shop_limit_items）
const BUY_CASES: BuyCase[] = [
  // wave 623
  { waveId: 623, itemId: 2489, treasureType: 60, param0: 23, param1: 2, price: 258,
    // ref: treasure_types#60 rune param0=符石类型 param1=数量
    expectedReward: { type: 'CURRENCY', currencyId: 'instance:rune', amount: 2 } },
  { waveId: 623, itemId: 2490, treasureType: 55, param0: null, param1: 100, price: 488,
    // ref: treasure_types#55 spirit_skill_money param1=数量
    expectedReward: { type: 'CURRENCY', currencyId: 'spirit_skill_money', amount: 100 } },
  { waveId: 623, itemId: 2491, treasureType: 40, param0: null, param1: 10000, price: 2888,
    // ref: treasure_types#40 generalsoul_orange param1=数量
    expectedReward: { type: 'CURRENCY', currencyId: 'soul_orange', amount: 10000 } },
  { waveId: 623, itemId: 2492, treasureType: 54, param0: 4, param1: 34, price: 400,
    // ref: treasure_types#54 special_gem → wp10 宝石实例（数量按 param1）
    expectedReward: { type: 'CURRENCY', currencyId: 'instance:gem', amount: 34 } },
  // wave 624
  { waveId: 624, itemId: 2493, treasureType: 8, param0: null, param1: 5_000_000, price: 888,
    // ref: treasure_types#8 experience param1=数量
    expectedReward: { type: 'PLAYER_EXP', amount: 5_000_000 } },
  { waveId: 624, itemId: 2494, treasureType: 45, param0: null, param1: 5000, price: 488,
    // ref: treasure_types#45 gem_shard param1=数量
    expectedReward: { type: 'CURRENCY', currencyId: 'gem_shard', amount: 5000 } },
  { waveId: 624, itemId: 2496, treasureType: 4, param0: null, param1: 2_000_000, price: 300,
    // ref: treasure_types#4 money param1=数量
    expectedReward: { type: 'COPPER', amount: 2_000_000 } },
  // wave 625
  { waveId: 625, itemId: 2497, treasureType: 92, param0: null, param1: 100_000, price: 800,
    // ref: treasure_types#92 general_public_exp param1=数量
    expectedReward: { type: 'CURRENCY', currencyId: 'general_public_exp', amount: 100_000 } },
  { waveId: 625, itemId: 2498, treasureType: 10, param0: null, param1: 5000, price: 800,
    // ref: treasure_types#10 enchant_stone param1=数量 → item_mat_enhance_stone
    expectedReward: { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 5000 } },
];

describe('M0-08 限时限购 treasure_type 全量入账（TD-SRV-060）', () => {
  it('shop_limit_items 全表 15,096 行唯一 treasure_type 全部命中统一发奖映射', async () => {
    const seed = await loadP97LimitedShopSeed();
    const rows = seed.tables.shop_limit_items;
    // ref: data/tables/seed/p97-limited-shops.json shop_limit_items 15,096 行（原版 shop_limit_items 全表）
    expect(rows).toHaveLength(15096);
    const types = [...new Set(rows.map((row) => row.treasure_type))].sort((a, b) => a - b);
    expect(types).toEqual([...EXPECTED_TYPES]);

    const unmapped: number[] = [];
    for (const type of types) {
      // ref: ORIGINAL_TREASURE_REWARD_SPECS 统一映射表（原版 treasure_types）
      expect(ORIGINAL_TREASURE_REWARD_SPECS[type], `treasure_type ${type}`).toBeDefined();
      const spec = EXPECTED_SPECS[type]!;
      const resolved = resolveTreasureReward(type, 1, 0);
      expect(resolved.ok, `treasure_type ${type}`).toBe(true);
      if (resolved.ok) {
        expect({ kind: resolved.grant.kind, key: resolved.grant.key, label: resolved.grant.label }).toEqual(spec);
      } else {
        unmapped.push(type);
      }
    }
    // ref: M0-08 全表 9 种枚举均应可解析，未命中清单为空
    expect(unmapped).toEqual([]);

    const unresolvedRows = rows.filter((row) => !resolveTreasureReward(row.treasure_type, row.param1, row.param0).ok);
    // ref: M0-08 15,096 行逐行解析均成功
    expect(unresolvedRows).toEqual([]);
  });

  it('9 种枚举逐类真实购买：精确扣金币、已购防重入、对应资源准确入账，余额不足拒绝', async () => {
    const app = await createTestApp();
    const auth = await register(app, 'm0_p97_mapping_buyer');
    const headers = authHeaders(auth.token);
    await app.context.db.withTransaction(async (tx) => {
      await createRepositories(tx).players.update(auth.playerId, { gold: 10_000, updatedAt: WAVE_NOW });
    });
    const beforePlayer = await app.context.db.withTransaction(async (tx) =>
      createRepositories(tx).players.findById(auth.playerId),
    );
    expect(beforePlayer).not.toBeNull();

    let expectedGold = 10_000;
    let expectedExpResult = applyPlayerExpGain(beforePlayer!.level, beforePlayer!.exp, 0);
    for (const testCase of BUY_CASES) {
      await upsertEventWindowOverride(
        app.context,
        {
          eventKey: 'shop_limit',
          enabled: true,
          startsAt: WAVE_NOW - 1000,
          endsAt: WAVE_NOW + 86_400_000,
          waveId: String(testCase.waveId),
        },
        WAVE_NOW,
      );
      const catalogRes = await app.inject({ method: 'GET', url: '/api/v1/events/limited-shop', headers });
      expect(catalogRes.statusCode).toBe(200);
      const catalog = P97LimitedShopCatalogResponseSchema.parse(catalogRes.json());
      expect(catalog.waveId).toBe(testCase.waveId);
      const view = catalog.items.find((item) => item.itemId === testCase.itemId)!;
      // ref: M0-08 当前有效商品 100% 可解析入账且可购买
      expect(view, `item ${testCase.itemId}`).toMatchObject({
        available: true,
        purchased: false,
        treasureType: testCase.treasureType,
        param0: testCase.param0,
        param1: testCase.param1,
        price: testCase.price,
      });
      expect(view.reward).not.toBeNull();
      expect(view.unavailableReason).toBeNull();

      const requestId = `m0-p97-buy-${testCase.itemId}`;
      const buyRes = await app.inject({
        method: 'POST',
        url: '/api/v1/events/limited-shop/buy',
        headers,
        payload: { itemId: testCase.itemId, requestId },
      });
      expect(buyRes.statusCode, buyRes.body).toBe(200);
      const bought = P97LimitedShopBuyResponseSchema.parse(buyRes.json());
      expectedGold -= testCase.price;
      // ref: M0-08 购买精确扣 item.price 金币并发对应资源
      expect(bought).toMatchObject({
        itemId: testCase.itemId,
        shopLimitId: testCase.waveId,
        pricePaid: testCase.price,
        idempotentReplay: false,
        wallet: { gold: expectedGold },
        rewards: [testCase.expectedReward],
      });
      if (testCase.treasureType === 8) {
        expectedExpResult = applyPlayerExpGain(expectedExpResult.level, expectedExpResult.exp, testCase.param1);
      }

      // 同 requestId 重放：返回原结果，不重复扣款/发奖
      const replayRes = await app.inject({
        method: 'POST',
        url: '/api/v1/events/limited-shop/buy',
        headers,
        payload: { itemId: testCase.itemId, requestId },
      });
      expect(replayRes.statusCode).toBe(200);
      const replay = P97LimitedShopBuyResponseSchema.parse(replayRes.json());
      // ref: M0-08 幂等重放不二次扣金币（wallet 仍为 expectedGold）
      expect(replay.idempotentReplay).toBe(true);
      expect(replay.purchaseId).toBe(bought.purchaseId);
      expect(replay.wallet.gold).toBe(expectedGold);

      // 新 requestId 重复购买同一商品：拒绝，不扣款不发货
      const dupRes = await app.inject({
        method: 'POST',
        url: '/api/v1/events/limited-shop/buy',
        headers,
        payload: { itemId: testCase.itemId, requestId: `${requestId}-dup` },
      });
      expect(dupRes.statusCode).toBe(409);
      expect(dupRes.json().code).toBe('SHOP_LIMIT_REACHED');
    }

    const purchaseRows = await app.context.db.client.execute({
      sql: 'SELECT item_id, price_paid FROM player_limited_shop_purchases WHERE player_id = ? ORDER BY item_id',
      args: [auth.playerId],
    });
    // ref: M0-08 9 件商品各落一条已购记录，重复请求不新增
    expect(purchaseRows.rows).toHaveLength(BUY_CASES.length);

    const after = await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return {
        player: await repos.players.findById(auth.playerId),
        currencies: await createWp7Repositories(tx).currencies.listByPlayer(auth.playerId),
        inventory: await repos.inventory.listByPlayer(auth.playerId),
        gems: await repos.wp10.gems.listByPlayer(auth.playerId),
        runes: await repos.wp10.runes.listByPlayer(auth.playerId),
      };
    });
    // ref: M0-08 精确金币余额 = 10,000 - 9 件商品价格合计 7,310 = 2,690
    expect(after.player!.gold).toBe(expectedGold);
    expect(expectedGold).toBe(2690);
    // ref: treasure_types#4 money 2,000,000 → 铜钱（初始 1,500）
    expect(after.player!.copper).toBe(1500 + 2_000_000);
    // ref: treasure_types#8 experience 5,000,000 → 主角经验/等级按 applyPlayerExpGain 结算
    expect(after.player!.level).toBe(expectedExpResult.level);
    expect(after.player!.exp).toBe(expectedExpResult.exp);
    // ref: treasure_types#40/#45/#55/#92 → 对应钱包精确入账
    expect(after.currencies).toMatchObject({
      soul_orange: 10000,
      gem_shard: 5000,
      spirit_skill_money: 100,
      general_public_exp: 100000,
    });
    // ref: treasure_types#10 enchant_stone 5000 → 道具 item_mat_enhance_stone
    expect(
      after.inventory
        .filter((row) => row.itemId === 'item_mat_enhance_stone')
        .reduce((sum, row) => sum + row.quantity, 0),
    ).toBe(5000);
    // ref: treasure_types#54 special_gem → wp10 宝石实例（param1=34）
    expect(after.gems).toHaveLength(34);
    // ref: treasure_types#60 rune → wp10 符石实例（param1=2）
    expect(after.runes).toHaveLength(2);

    // 余额不足：金币清零后购买波次 625 的宝石商品 2500 必须拒绝且不落已购
    await app.context.db.withTransaction(async (tx) => {
      await createRepositories(tx).players.update(auth.playerId, { gold: 0, updatedAt: WAVE_NOW });
    });
    const poorRes = await app.inject({
      method: 'POST',
      url: '/api/v1/events/limited-shop/buy',
      headers,
      payload: { itemId: 2500, requestId: 'm0-p97-poor-2500' },
    });
    expect(poorRes.statusCode).toBe(400);
    expect(poorRes.json().code).toBe('INSUFFICIENT_RESOURCES');
    const afterPoor = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS c FROM player_limited_shop_purchases WHERE player_id = ? AND item_id = 2500',
      args: [auth.playerId],
    });
    expect(Number((afterPoor.rows[0] as unknown as { c: number }).c)).toBe(0);
  });
});
