import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  Wp7BuyResponseSchema,
  Wp7BuybackListResponseSchema,
  Wp7BuybackResponseSchema,
  Wp7DepotExpandResponseSchema,
  Wp7DepotStateResponseSchema,
  Wp7GodCollectResponseSchema,
  Wp7GodCollectStateResponseSchema,
  Wp7PracticeExchangeCatalogResponseSchema,
  Wp7PracticeExchangeResponseSchema,
  Wp7ShopActionResponseSchema,
  Wp7ShopCatalogResponseSchema,
  Wp7TablesDataSchema,
  Wp7VipPrivilegesResponseSchema,
  Wp7WealthExchangeResponseSchema,
  Wp7WealthExchangeStateSchema,
  type Wp7TablesData,
} from '@js/shared';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp, type BuildAppOptions } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { createWp7Repositories } from '../db/wp7-repositories.js';

const TEST_JWT_SECRET = 'p9-5-wp7-shops-economy-test-secret-012345';
const HERE = path.dirname(fileURLToPath(import.meta.url));

function loadSeed(): Wp7TablesData {
  const raw: unknown = JSON.parse(
    readFileSync(path.resolve(HERE, '../../../../data/tables/seed/wp7-shops-economy.json'), 'utf8'),
  );
  return Wp7TablesDataSchema.parse(raw);
}
const SEED = loadSeed();

async function createTestApp(options: Partial<BuildAppOptions> & { now?: () => number } = {}): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: options.now ?? (() => Date.UTC(2026, 0, 1, 8, 0, 0)),
    authRateLimit: false,
    gmAccount: false,
    gmEnabled: false,
    redisUrl: null,
    ...(options.seedGenerator ? { seedGenerator: options.seedGenerator } : {}),
  });
}

async function register(app: FastifyInstance, username: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'wp7-password' },
  });
  expect(res.statusCode).toBe(201);
  return AuthResponseSchema.parse(res.json());
}

async function setPlayer(
  app: FastifyInstance,
  playerId: string,
  patch: Partial<{
    level: number;
    exp: number;
    copper: number;
    gold: number;
    spirit: number;
    stamina: number;
    friendship: number;
    vipGrowth: number;
  }>,
  now = Date.UTC(2026, 0, 1, 8, 0, 0),
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).players.update(playerId, { ...patch, updatedAt: now });
  });
}

async function addCurrency(app: FastifyInstance, playerId: string, currency: string, amount: number): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    await createWp7Repositories(tx).currencies.add(playerId, currency, amount, Date.UTC(2026, 0, 1, 8, 0, 0));
  });
}

function headers(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

describe('Phase 9.5 WP7 多商店 / 兑换 / 天神赐宝 / 回购 / 仓库 / VIP 权益', () => {
  it('常规商店目录：simple 全可购、market 全映射可购、diamond 资源档按等级开放 + 幂等购买', async () => {
    const app = await createTestApp();
    try {
      const auth = await register(app, 'wp7_shop_buyer');
      const h = headers(auth.token);
      const playerId = auth.playerId;

      // 1) simple：6 档全部映射成功
      const simpleRes = await app.inject({ method: 'GET', url: '/api/v1/shop/simple', headers: h });
      expect(simpleRes.statusCode).toBe(200);
      const simple = Wp7ShopCatalogResponseSchema.parse(simpleRes.json());
      expect(simple.offers).toHaveLength(6);
      expect(simple.offers.every((offer) => offer.available)).toBe(true);
      const offer1 = simple.offers.find((offer) => offer.offerId === 'simple:1')!;
      expect(offer1.rewards).toEqual([{ kind: 'COPPER', key: 'copper', label: '铜钱', amount: 400000 }]);
      expect(offer1.costOptions[0]).toEqual([
        { kind: 'CURRENCY', key: 'ladder_gift', label: '神赐', amount: 200 },
      ]);

      // 2) 余额不足：拒绝且不落库
      const poorRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/simple/buy',
        headers: h,
        payload: { offerId: 'simple:1', requestId: 'wp7-simple-req-0001' },
      });
      expect(poorRes.statusCode).toBe(400);
      expect(poorRes.json().code).toBe('INSUFFICIENT_RESOURCES');

      await addCurrency(app, playerId, 'ladder_gift', 1000);
      const before = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: h });
      const copperBefore = (before.json() as { player: { copper: number } }).player.copper;

      // 3) 首次购买成功
      const buyRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/simple/buy',
        headers: h,
        payload: { offerId: 'simple:1', requestId: 'wp7-simple-req-0001' },
      });
      expect(buyRes.statusCode).toBe(200);
      const bought = Wp7BuyResponseSchema.parse(buyRes.json());
      expect(bought.idempotentReplay).toBe(false);
      expect(bought.rewards[0]).toMatchObject({ kind: 'COPPER', amount: 400000 });
      expect(bought.wallet.copper).toBe(copperBefore + 400000);
      expect(bought.wallet.currencies.ladder_gift).toBe(800);

      // 4) 相同 requestId 幂等重放：不重复扣费/发奖
      const replayRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/simple/buy',
        headers: h,
        payload: { offerId: 'simple:1', requestId: 'wp7-simple-req-0001' },
      });
      expect(replayRes.statusCode).toBe(200);
      const replay = Wp7BuyResponseSchema.parse(replayRes.json());
      expect(replay.idempotentReplay).toBe(true);
      expect(replay.purchaseId).toBe(bought.purchaseId);
      expect(replay.wallet.currencies.ladder_gift).toBe(800);
      expect(replay.wallet.copper).toBe(copperBefore + 400000);

      // 5) 批量 quantity=2；余额不足时整单回滚（钱包不变）
      const batchRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/simple/buy',
        headers: h,
        payload: { offerId: 'simple:1', quantity: 2, requestId: 'wp7-simple-req-0002' },
      });
      expect(batchRes.statusCode).toBe(200);
      const batch = Wp7BuyResponseSchema.parse(batchRes.json());
      expect(batch.quantity).toBe(2);
      expect(batch.cost[0]).toMatchObject({ key: 'ladder_gift', amount: 400 });
      expect(batch.rewards[0]).toMatchObject({ amount: 800000 });
      expect(batch.wallet.currencies.ladder_gift).toBe(400);
      const walletBeforeFail = batch.wallet;
      const failRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/simple/buy',
        headers: h,
        payload: { offerId: 'simple:1', quantity: 3, requestId: 'wp7-simple-req-0003' },
      });
      expect(failRes.statusCode).toBe(400);
      expect(failRes.json().code).toBe('INSUFFICIENT_RESOURCES');
      const afterFail = Wp7ShopCatalogResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/shop/simple', headers: h })).json(),
      );
      expect(afterFail.wallet.currencies.ladder_gift).toBe(walletBeforeFail.currencies.ladder_gift);
      expect(afterFail.wallet.copper).toBe(walletBeforeFail.copper);

      // 6) market：71 档原版宝石/护符/封神位全部映射至原版钱包，可真实购买
      const marketRes = await app.inject({ method: 'GET', url: '/api/v1/shop/market', headers: h });
      const market = Wp7ShopCatalogResponseSchema.parse(marketRes.json());
      expect(market.offers).toHaveLength(71);
      // 无等级门槛的档位全部可购；其余仅因原版 unlock 等级未达而禁用，不再有映射失败
      expect(market.offers.some((offer) => offer.available)).toBe(true);
      expect(
        market.offers.every(
          (offer) => offer.available || (offer.unavailableReason?.includes('Lv.') ?? false),
        ),
      ).toBe(true);
      const marketBuy = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/market/buy',
        headers: h,
        payload: { offerId: 'shop:2', requestId: 'wp7-market-req-0001' },
      });
      expect(marketBuy.statusCode, marketBuy.body).toBe(200);
      const marketResult = Wp7BuyResponseSchema.parse(marketBuy.json());
      // Ch.03：装备类奖励（原版 treasure_type 3）不再并入钱包货币，而是落为 wp10 实例装备。
      expect(marketResult.rewards).toEqual([
        { kind: 'CURRENCY', key: 'instance:equipment', label: '装备', amount: 2 },
      ]);
      expect(marketResult.wallet.currencies.equipment).toBeUndefined();
      const grantedEquipment = await app.context.db.withTransaction(async (tx) =>
        createRepositories(tx).wp10.equipment.listByPlayer(playerId),
      );
      expect(grantedEquipment).toHaveLength(2);
      expect(grantedEquipment.every((row) => row.templateId.length > 0)).toBe(true);
      expect(marketResult.wallet.copper).toBe(walletBeforeFail.copper - 2000);

      // 7) diamond：34 档中 16 档当前可购；其余 18 档已映射但受 Lv.80 门槛约束
      await addCurrency(app, playerId, 'diamond', 100);
      const diamondLocked = Wp7ShopCatalogResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/shop/diamond', headers: h })).json(),
      );
      expect(diamondLocked.offers).toHaveLength(34);
      expect(diamondLocked.offers.filter((offer) => offer.available)).toHaveLength(16);
      expect(diamondLocked.offers.filter((offer) => !offer.available)).toHaveLength(18);
      const copperOffer = diamondLocked.offers.find((offer) => offer.offerId === 'shop:146')!;
      expect(copperOffer.available).toBe(true);
      expect(copperOffer.costOptions[0]).toEqual([
        { kind: 'CURRENCY', key: 'diamond', label: '金钻', amount: 60 },
      ]);
      const runeOffer = diamondLocked.offers.find((offer) => offer.offerId === 'shop:110')!;
      expect(runeOffer.available).toBe(false);
      expect(runeOffer.requiredLevel).toBe(80);
      expect(runeOffer.unavailableReason).toContain('Lv.80');
      const diamondBuy = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/diamond/buy',
        headers: h,
        payload: { offerId: 'shop:146', requestId: 'wp7-diamond-req-0001' },
      });
      expect(diamondBuy.statusCode).toBe(200);
      const diamondResult = Wp7BuyResponseSchema.parse(diamondBuy.json());
      expect(diamondResult.wallet.currencies.diamond).toBe(40);
      expect(diamondResult.rewards[0]).toMatchObject({ kind: 'COPPER', amount: 200000 });
    } finally {
      await app.close();
    }
  });

  it('神秘商店：每日货架按 seed 生成、刷新上限、幂等重放、特殊日与限购 1 次', async () => {
    let currentNow = Date.UTC(2026, 0, 1, 8, 0, 0); // day offset 84 → 非特殊日
    let seedCounter = 1000;
    const app = await createTestApp({
      now: () => currentNow,
      seedGenerator: () => {
        seedCounter += 7;
        return seedCounter;
      },
    });
    try {
      const auth = await register(app, 'wp7_mystery_buyer');
      const h = headers(auth.token);
      const playerId = auth.playerId;
      await setPlayer(app, playerId, { copper: 50_000_000, gold: 5_000_000 });

      const firstRes = await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers: h });
      expect(firstRes.statusCode).toBe(200);
      const first = Wp7ShopCatalogResponseSchema.parse(firstRes.json());
      expect(first.offers).toHaveLength(6);
      expect(first.mystery?.refreshCount).toBe(0);
      expect(first.mystery?.maxRefreshes).toBe(5);
      expect(first.mystery?.specialDay).toBeNull();
      expect(first.specialOffers).toHaveLength(0);
      expect(first.offers.every((offer) => offer.available)).toBe(true);
      expect(new Set(first.offers.map((offer) => offer.templateId)).size).toBe(6);
      const initialSeed = first.mystery!.rollSeed;

      // 刷新一次：rollSeed 变化；同一 requestId 重放不重复刷新
      const refreshRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/mystery/refresh',
        headers: h,
        payload: { requestId: 'wp7-mystery-refresh-0001' },
      });
      expect(refreshRes.statusCode).toBe(200);
      const refreshed = Wp7ShopActionResponseSchema.parse(refreshRes.json());
      expect(refreshed.catalog.mystery?.refreshCount).toBe(1);
      expect(refreshed.catalog.mystery?.rollSeed).not.toBe(initialSeed);
      expect(refreshed.catalog.offers).toHaveLength(6);
      const refreshReplay = Wp7ShopActionResponseSchema.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/shop/mystery/refresh',
            headers: h,
            payload: { requestId: 'wp7-mystery-refresh-0001' },
          })
        ).json(),
      );
      expect(refreshReplay.idempotentReplay).toBe(true);
      expect(refreshReplay.catalog.mystery?.refreshCount).toBe(1);
      expect(refreshReplay.catalog.mystery?.rollSeed).toBe(refreshed.catalog.mystery?.rollSeed);

      // 再刷新 4 次达到上限 5
      for (let i = 2; i <= 5; i += 1) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/shop/mystery/refresh',
          headers: h,
          payload: { requestId: `wp7-mystery-refresh-000${i}` },
        });
        expect(res.statusCode).toBe(200);
      }
      const limitRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/mystery/refresh',
        headers: h,
        payload: { requestId: 'wp7-mystery-refresh-0006' },
      });
      expect(limitRes.statusCode).toBe(409);
      expect(limitRes.json().code).toBe('SHOP_REFRESH_LIMIT_REACHED');

      // 购买第一件：成功；再次购买同一 stock 拒绝
      const catalogRes = await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers: h });
      const catalog = Wp7ShopCatalogResponseSchema.parse(catalogRes.json());
      const target = catalog.offers[0]!;
      const buyRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/mystery/buy',
        headers: h,
        payload: { offerId: target.offerId, requestId: 'wp7-mystery-buy-0001' },
      });
      expect(buyRes.statusCode).toBe(200);
      const bought = Wp7BuyResponseSchema.parse(buyRes.json());
      expect(bought.purchasedToday).toBe(1);
      expect(bought.remainingToday).toBe(0);
      expect(bought.rewards).toEqual(target.rewards);
      const buyReplay = Wp7BuyResponseSchema.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/shop/mystery/buy',
            headers: h,
            payload: { offerId: target.offerId, requestId: 'wp7-mystery-buy-0001' },
          })
        ).json(),
      );
      expect(buyReplay.idempotentReplay).toBe(true);
      expect(buyReplay.purchaseId).toBe(bought.purchaseId);
      const againRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/mystery/buy',
        headers: h,
        payload: { offerId: target.offerId, requestId: 'wp7-mystery-buy-0002' },
      });
      expect(againRes.statusCode).toBe(409);
      expect(againRes.json().code).toBe('SHOP_LIMIT_REACHED');

      // 特殊日：dayOffset 15 → 3 件特殊商品；重复开启同一天不重掷
      const specialRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/mystery/special-day',
        headers: h,
        payload: { requestId: 'wp7-mystery-special-0001', dayOffset: 15 },
      });
      expect(specialRes.statusCode).toBe(200);
      const special = Wp7ShopActionResponseSchema.parse(specialRes.json());
      expect(special.catalog.mystery?.specialDay).toMatchObject({ dayOffset: 15, type: 2 });
      expect(special.catalog.specialOffers).toHaveLength(3);
      expect(special.catalog.specialOffers.every((offer) => offer.specialDayOffset === 15)).toBe(true);
      expect(special.catalog.specialOffers.every((offer) => offer.available)).toBe(true);
      const specialIds = special.catalog.specialOffers.map((offer) => offer.offerId);
      const specialAgain = Wp7ShopActionResponseSchema.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/shop/mystery/special-day',
            headers: h,
            payload: { requestId: 'wp7-mystery-special-0002', dayOffset: 15 },
          })
        ).json(),
      );
      expect(specialAgain.catalog.specialOffers.map((offer) => offer.offerId)).toEqual(specialIds);

      // 购买特殊日商品
      const specialOffer = special.catalog.specialOffers[0]!;
      const specialBuy = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/mystery/buy',
        headers: h,
        payload: { offerId: specialOffer.offerId, requestId: 'wp7-mystery-buy-0003' },
      });
      expect(specialBuy.statusCode).toBe(200);
      const specialBought = Wp7BuyResponseSchema.parse(specialBuy.json());
      expect(specialBought.rewards).toEqual(specialOffer.rewards);

      // 非法 dayOffset
      const badDay = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/mystery/special-day',
        headers: h,
        payload: { requestId: 'wp7-mystery-special-0003', dayOffset: 999 },
      });
      expect(badDay.statusCode).toBe(400);
      expect(badDay.json().code).toBe('VALIDATION_ERROR');

      // 跨日：货架与刷新次数重置
      currentNow += 86_400_000;
      const nextDay = Wp7ShopCatalogResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers: h })).json(),
      );
      expect(nextDay.mystery?.refreshCount).toBe(0);
      expect(nextDay.mystery?.dateKey).toBe('2026-01-02');
      expect(nextDay.offers.every((offer) => offer.purchasedToday === 0)).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('兑换商店：单次 / 批量数量 / VIP6 自动兑换 / 支付不足回滚 / 等级门槛不可用', async () => {
    const app = await createTestApp();
    try {
      const auth = await register(app, 'wp7_exchange_buyer');
      const h = headers(auth.token);
      const playerId = auth.playerId;

      const catalogRes = await app.inject({ method: 'GET', url: '/api/v1/shop/exchange', headers: h });
      expect(catalogRes.statusCode).toBe(200);
      const catalog = Wp7ShopCatalogResponseSchema.parse(catalogRes.json());
      expect(catalog.offers).toHaveLength(56);
      // Ch.03：13 档以「符石」(treasure_type 60) 计价的兑换不再可用——符石已是实例奖励，
      // 不能当钱包货币扣减；可用档位由 51 降为 38（exchange:2 原本就受 Lv.80 门槛限制）。
      expect(catalog.offers.filter((offer) => offer.available)).toHaveLength(38);
      const runePriced = catalog.offers.filter((offer) =>
        offer.costOptions.flat().some((option) => option.key === 'legacy_60'),
      );
      expect(runePriced).toHaveLength(14);
      expect(runePriced.every((offer) => offer.available === false)).toBe(true);
      const ex19 = catalog.offers.find((offer) => offer.offerId === 'exchange:19')!;
      expect(ex19.available).toBe(true);
      expect(ex19.costOptions[0]).toEqual([{ kind: 'CURRENCY', key: 'energy', label: '活力', amount: 2000 }]);
      expect(ex19.rewards).toEqual([{ kind: 'CURRENCY', key: 'craft_point', label: '争霸积分', amount: 500 }]);
      const ex1 = catalog.offers.find((offer) => offer.offerId === 'exchange:1')!;
      expect(ex1.available).toBe(false);
      expect(ex1.unavailableReason).toContain('Lv.80');

      // 批量：exchange:21 消耗经验 400000 → 将星录经验 1000
      await setPlayer(app, playerId, { exp: 1_000_000 });
      const batchRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/exchange/buy',
        headers: h,
        payload: { offerId: 'exchange:21', quantity: 2, requestId: 'wp7-exchange-req-0001' },
      });
      expect(batchRes.statusCode).toBe(200);
      const batch = Wp7BuyResponseSchema.parse(batchRes.json());
      expect(batch.quantity).toBe(2);
      expect(batch.cost[0]).toMatchObject({ kind: 'PLAYER_EXP', amount: 800000 });
      expect(batch.rewards[0]).toMatchObject({ kind: 'CURRENCY', key: 'general_public_exp', amount: 2000 });
      expect(batch.wallet.exp).toBe(200000);
      expect(batch.wallet.currencies.general_public_exp).toBe(2000);

      // 支付不足整单回滚
      const poorRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/exchange/buy',
        headers: h,
        payload: { offerId: 'exchange:21', quantity: 1, requestId: 'wp7-exchange-req-0002' },
      });
      expect(poorRes.statusCode).toBe(400);
      expect(poorRes.json().code).toBe('INSUFFICIENT_RESOURCES');
      const afterPoor = Wp7ShopCatalogResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/shop/exchange', headers: h })).json(),
      );
      expect(afterPoor.wallet.exp).toBe(200000);
      expect(afterPoor.wallet.currencies.general_public_exp).toBe(2000);

      // VIP6 自动兑换门槛
      await addCurrency(app, playerId, 'energy', 30000);
      const autoLocked = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/exchange/buy',
        headers: h,
        payload: { offerId: 'exchange:19', auto: true, requestId: 'wp7-exchange-req-0003' },
      });
      expect(autoLocked.statusCode).toBe(400);
      expect(autoLocked.json().code).toBe('PREREQUISITE_NOT_MET');

      // 达到 VIP6（仙缘成长值阈值 2100）后可自动按最大可负担数量兑换
      await setPlayer(app, playerId, { vipGrowth: 2100 });
      const autoRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/exchange/buy',
        headers: h,
        payload: { offerId: 'exchange:19', auto: true, requestId: 'wp7-exchange-req-0004' },
      });
      expect(autoRes.statusCode).toBe(200);
      const auto = Wp7BuyResponseSchema.parse(autoRes.json());
      expect(auto.quantity).toBe(15); // floor(30000 / 2000) = 15
      expect(auto.cost[0]).toMatchObject({ key: 'energy', amount: 30000 });
      expect(auto.rewards[0]).toMatchObject({ key: 'craft_point', amount: 7500 });
      expect(auto.wallet.currencies.energy).toBe(0);
      expect(auto.wallet.currencies.craft_point).toBe(7500);

      // 幂等重放
      const autoReplay = Wp7BuyResponseSchema.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/shop/exchange/buy',
            headers: h,
            payload: { offerId: 'exchange:19', auto: true, requestId: 'wp7-exchange-req-0004' },
          })
        ).json(),
      );
      expect(autoReplay.idempotentReplay).toBe(true);
      expect(autoReplay.purchaseId).toBe(auto.purchaseId);
      expect(autoReplay.wallet.currencies.energy).toBe(0);

      // 指定 quantity 超出可负担数量 → 拒绝
      const overRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/exchange/buy',
        headers: h,
        payload: { offerId: 'exchange:19', auto: true, quantity: 4, requestId: 'wp7-exchange-req-0005' },
      });
      expect(overRes.statusCode).toBe(400);
      expect(overRes.json().code).toBe('INSUFFICIENT_RESOURCES');
    } finally {
      await app.close();
    }
  });

  it('招财：VIP 每日次数、确定性暴击 seed、幂等重放与次数上限', async () => {
    let fixedSeed = 42;
    const app = await createTestApp({ seedGenerator: () => fixedSeed });
    try {
      const auth = await register(app, 'wp7_wealth_buyer');
      const h = headers(auth.token);
      const playerId = auth.playerId;
      await setPlayer(app, playerId, { gold: 10_000, copper: 0, vipGrowth: 0 });

      const stateRes = await app.inject({ method: 'GET', url: '/api/v1/exchange/wealth', headers: h });
      expect(stateRes.statusCode).toBe(200);
      const state = Wp7WealthExchangeStateSchema.parse(stateRes.json());
      expect(state.dailyLimit).toBe(SEED.vipTemplates[0]!.changeGoldTimes);
      expect(state.goldCost).toBe(50);
      expect(state.used).toBe(0);

      const firstRes = await app.inject({
        method: 'POST',
        url: '/api/v1/exchange/wealth',
        headers: h,
        payload: { requestId: 'wp7-wealth-req-0001' },
      });
      expect(firstRes.statusCode).toBe(200);
      const first = Wp7WealthExchangeResponseSchema.parse(firstRes.json());
      const expectedOutcome = [100_000, 200_000];
      expect(expectedOutcome).toContain(first.copperGained);
      expect(first.attempt).toBe(1);
      expect(first.wallet.gold).toBe(9950);
      expect(first.wallet.copper).toBe(first.copperGained);

      // 同 seed 再次招财 → 同暴击结果（可复现）
      const secondRes = await app.inject({
        method: 'POST',
        url: '/api/v1/exchange/wealth',
        headers: h,
        payload: { requestId: 'wp7-wealth-req-0002' },
      });
      expect(secondRes.statusCode).toBe(200);
      const second = Wp7WealthExchangeResponseSchema.parse(secondRes.json());
      expect(second.copperGained).toBe(first.copperGained);
      expect(second.crit).toBe(first.crit);
      expect(second.wallet.gold).toBe(9900);

      // 第 3 次超过 VIP0 每日 2 次
      const limitRes = await app.inject({
        method: 'POST',
        url: '/api/v1/exchange/wealth',
        headers: h,
        payload: { requestId: 'wp7-wealth-req-0003' },
      });
      expect(limitRes.statusCode).toBe(409);
      expect(limitRes.json().code).toBe('SHOP_LIMIT_REACHED');

      // 幂等重放第一次请求
      const replay = Wp7WealthExchangeResponseSchema.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/exchange/wealth',
            headers: h,
            payload: { requestId: 'wp7-wealth-req-0001' },
          })
        ).json(),
      );
      expect(replay.idempotentReplay).toBe(true);
      expect(replay.attempt).toBe(1);
      expect(replay.goldCost).toBe(50);

      // 提升仙缘等级（VIP10 阈值 5500）→ 招财次数扩容
      await setPlayer(app, playerId, { vipGrowth: 5500 });
      const vipState = Wp7WealthExchangeStateSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/exchange/wealth', headers: h })).json(),
      );
      expect(vipState.dailyLimit).toBe(SEED.vipTemplates[10]!.changeGoldTimes);
      expect(vipState.critChancePct).toBeGreaterThanOrEqual(20);

      // 金币不足
      await setPlayer(app, playerId, { gold: 10 });
      const poorRes = await app.inject({
        method: 'POST',
        url: '/api/v1/exchange/wealth',
        headers: h,
        payload: { requestId: 'wp7-wealth-req-0004' },
      });
      expect(poorRes.statusCode).toBe(400);
      expect(poorRes.json().code).toBe('INSUFFICIENT_RESOURCES');
      fixedSeed += 1;
    } finally {
      await app.close();
    }
  });

  it('战魂兑换：铜钱/经验/金币三模式、等级门槛、每日次数与幂等', async () => {
    const app = await createTestApp();
    try {
      const auth = await register(app, 'wp7_practice_buyer');
      const h = headers(auth.token);
      const playerId = auth.playerId;

      // 新号 Lv.1 未达门槛
      const lowCatalog = Wp7PracticeExchangeCatalogResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/exchange/practice', headers: h })).json(),
      );
      expect(lowCatalog.modes.every((mode) => !mode.available)).toBe(true);
      const lowRes = await app.inject({
        method: 'POST',
        url: '/api/v1/exchange/practice',
        headers: h,
        payload: { mode: 'money', requestId: 'wp7-practice-req-0000' },
      });
      expect(lowRes.statusCode).toBe(400);
      expect(lowRes.json().code).toBe('PREREQUISITE_NOT_MET');

      await setPlayer(app, playerId, {
        level: 90,
        copper: 5_000_000,
        gold: 50_000,
        exp: 5_000_000,
      });
      const catalog = Wp7PracticeExchangeCatalogResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/exchange/practice', headers: h })).json(),
      );
      expect(catalog.modes.map((mode) => mode.mode)).toEqual(['money', 'exp', 'gold']);
      const moneyMode = catalog.modes.find((mode) => mode.mode === 'money')!;
      expect(moneyMode.available).toBe(true);
      expect(moneyMode.reward).toMatchObject({ kind: 'PRACTICE', key: 'practice' });
      expect(catalog.goldSchedule).toHaveLength(10);
      const startPractice = catalog.wallet.practice;

      // 铜钱换战魂
      const moneyRes = await app.inject({
        method: 'POST',
        url: '/api/v1/exchange/practice',
        headers: h,
        payload: { mode: 'money', requestId: 'wp7-practice-req-0001' },
      });
      expect(moneyRes.statusCode).toBe(200);
      const money = Wp7PracticeExchangeResponseSchema.parse(moneyRes.json());
      expect(money.used).toBe(1);
      expect(money.cost).toMatchObject({ kind: 'COPPER' });
      expect(money.reward).toMatchObject({ kind: 'PRACTICE' });
      expect(money.wallet.practice).toBe(
        startPractice + (money.reward as { amount: number }).amount,
      );

      // 经验换战魂（每日 1 次，第 2 次拒绝）
      const expRes = await app.inject({
        method: 'POST',
        url: '/api/v1/exchange/practice',
        headers: h,
        payload: { mode: 'exp', requestId: 'wp7-practice-req-0002' },
      });
      expect(expRes.statusCode).toBe(200);
      const expResult = Wp7PracticeExchangeResponseSchema.parse(expRes.json());
      expect(expResult.cost).toMatchObject({ kind: 'PLAYER_EXP' });
      expect(expResult.used).toBe(1);
      expect(expResult.remaining).toBe(0);
      const expAgain = await app.inject({
        method: 'POST',
        url: '/api/v1/exchange/practice',
        headers: h,
        payload: { mode: 'exp', requestId: 'wp7-practice-req-0003' },
      });
      expect(expAgain.statusCode).toBe(409);
      expect(expAgain.json().code).toBe('SHOP_LIMIT_REACHED');

      // 金币换战魂
      const goldRes = await app.inject({
        method: 'POST',
        url: '/api/v1/exchange/practice',
        headers: h,
        payload: { mode: 'gold', requestId: 'wp7-practice-req-0004' },
      });
      expect(goldRes.statusCode).toBe(200);
      const goldResult = Wp7PracticeExchangeResponseSchema.parse(goldRes.json());
      expect(goldResult.cost).toMatchObject({ kind: 'GOLD' });
      expect(goldResult.used).toBe(1);

      // 幂等重放
      const replay = Wp7PracticeExchangeResponseSchema.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/exchange/practice',
            headers: h,
            payload: { mode: 'money', requestId: 'wp7-practice-req-0001' },
          })
        ).json(),
      );
      expect(replay.idempotentReplay).toBe(true);
      expect(replay.used).toBe(1);
    } finally {
      await app.close();
    }
  });

  it('天神赐宝：26 级开放、按等级档位产铭石、每日 VIP 次数、幂等与落库', async () => {
    const app = await createTestApp();
    try {
      const auth = await register(app, 'wp7_god_collector');
      const h = headers(auth.token);
      const playerId = auth.playerId;

      const lockedState = Wp7GodCollectStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/god-collect', headers: h })).json(),
      );
      expect(lockedState.unlocked).toBe(false);
      const lockedRes = await app.inject({
        method: 'POST',
        url: '/api/v1/god-collect',
        headers: h,
        payload: { requestId: 'wp7-god-req-0000' },
      });
      expect(lockedRes.statusCode).toBe(400);
      expect(lockedRes.json().code).toBe('PREREQUISITE_NOT_MET');

      await setPlayer(app, playerId, { level: 30, vipGrowth: 0 });
      const state = Wp7GodCollectStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/god-collect', headers: h })).json(),
      );
      expect(state.unlocked).toBe(true);
      expect(state.baseStone).toBe(1200);
      expect(state.dailyLimit).toBeGreaterThanOrEqual(1);
      expect(state.bonusTiers).toHaveLength(5);

      const collectRes = await app.inject({
        method: 'POST',
        url: '/api/v1/god-collect',
        headers: h,
        payload: { requestId: 'wp7-god-req-0001' },
      });
      expect(collectRes.statusCode).toBe(200);
      const collected = collectRes.json() as { stone: number; wallet: { currencies: Record<string, number> } };
      expect(collected.stone).toBe(1200);
      expect(collected.wallet.currencies.stone ?? 0).toBeGreaterThanOrEqual(1200);

      const replay = Wp7GodCollectResponseSchema.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/god-collect',
            headers: h,
            payload: { requestId: 'wp7-god-req-0001' },
          })
        ).json(),
      );
      expect(replay.idempotentReplay).toBe(true);
      expect(replay.stone).toBe(1200);

      // 用尽当日次数
      for (let i = 2; i <= state.dailyLimit; i += 1) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/god-collect',
          headers: h,
          payload: { requestId: `wp7-god-req-000${i}` },
        });
        expect(res.statusCode).toBe(200);
      }
      const overRes = await app.inject({
        method: 'POST',
        url: '/api/v1/god-collect',
        headers: h,
        payload: { requestId: 'wp7-god-req-0099' },
      });
      expect(overRes.statusCode).toBe(409);
      expect(overRes.json().code).toBe('SHOP_LIMIT_REACHED');

      // 提升 VIP 后次数上限提升
      await setPlayer(app, playerId, { vipGrowth: 2100 });
      const vipState = Wp7GodCollectStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/god-collect', headers: h })).json(),
      );
      expect(vipState.dailyLimit).toBeGreaterThan(state.dailyLimit);
      const rows = await app.context.db.withTransaction(async (tx) => {
        return createWp7Repositories(tx).godCollects.listByPlayer(playerId);
      });
      expect(rows.length).toBe(state.dailyLimit);
    } finally {
      await app.close();
    }
  });

  it('仓库扩容：10 档金币扩位、幂等、满档与金币不足拒绝', async () => {
    const app = await createTestApp();
    try {
      const auth = await register(app, 'wp7_depot_buyer');
      const h = headers(auth.token);
      const playerId = auth.playerId;

      const initial = Wp7DepotStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/depot', headers: h })).json(),
      );
      expect(initial.baseSlots).toBe(20);
      expect(initial.currentSlots).toBe(20);
      expect(initial.maxSlots).toBe(70);
      expect(initial.tiers).toHaveLength(10);
      expect(initial.tiers[0]).toMatchObject({ tier: 1, goldCost: 2, slotsGained: 5, purchased: false });

      await setPlayer(app, playerId, { gold: 1000 });
      const firstRes = await app.inject({
        method: 'POST',
        url: '/api/v1/depot/expand',
        headers: h,
        payload: { requestId: 'wp7-depot-req-0001' },
      });
      expect(firstRes.statusCode).toBe(200);
      const first = Wp7DepotExpandResponseSchema.parse(firstRes.json());
      expect(first).toMatchObject({ tier: 1, goldCost: 2, slotsGained: 5, purchasedTiers: 1, currentSlots: 25 });
      expect(first.wallet.gold).toBe(998);

      const replay = Wp7DepotExpandResponseSchema.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/depot/expand',
            headers: h,
            payload: { requestId: 'wp7-depot-req-0001' },
          })
        ).json(),
      );
      expect(replay.idempotentReplay).toBe(true);
      expect(replay.wallet.gold).toBe(998);

      // 继续扩到满档（剩余 9 档金币合计 2+4+6+10+14+20+40+60+80+100=336）
      for (let i = 2; i <= 10; i += 1) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/depot/expand',
          headers: h,
          payload: { requestId: `wp7-depot-req-000${i}` },
        });
        expect(res.statusCode).toBe(200);
      }
      const fullState = Wp7DepotStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/depot', headers: h })).json(),
      );
      expect(fullState.purchasedTiers).toBe(10);
      expect(fullState.currentSlots).toBe(70);
      expect(fullState.wallet.gold).toBe(1000 - 336);
      const maxRes = await app.inject({
        method: 'POST',
        url: '/api/v1/depot/expand',
        headers: h,
        payload: { requestId: 'wp7-depot-req-0011' },
      });
      expect(maxRes.statusCode).toBe(409);
      expect(maxRes.json().code).toBe('SHOP_LIMIT_REACHED');

      // 新号金币不足
      const poorAuth = await register(app, 'wp7_depot_poor');
      await setPlayer(app, poorAuth.playerId, { gold: 0 });
      const poorRes = await app.inject({
        method: 'POST',
        url: '/api/v1/depot/expand',
        headers: headers(poorAuth.token),
        payload: { requestId: 'wp7-depot-req-9001' },
      });
      expect(poorRes.statusCode).toBe(400);
      expect(poorRes.json().code).toBe('INSUFFICIENT_RESOURCES');
    } finally {
      await app.close();
    }
  });

  it('回购：出售背包道具自动登记折价回购窗口 → 回购恢复道具 → 重复/过期拒绝', async () => {
    let currentNow = Date.UTC(2026, 0, 1, 8, 0, 0);
    const app = await createTestApp({ now: () => currentNow });
    try {
      const auth = await register(app, 'wp7_buyback_buyer');
      const h = headers(auth.token);
      const playerId = auth.playerId;
      const item = app.context.tables.itemsById.get('item_mat_xuantie')!;
      expect(item).toBeTruthy();

      await setPlayer(app, playerId, { level: 10, copper: 1000 });
      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).inventory.add(playerId, 'item_mat_xuantie', 3, currentNow, 0);
      });

      // 走既有背包出售接口（WP7 已挂接回购登记）
      const sellRes = await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/sell',
        headers: h,
        payload: { kind: 'ITEM', targetId: 'item_mat_xuantie', quantity: 2 },
      });
      expect(sellRes.statusCode).toBe(200);
      const sellBody = sellRes.json() as { copperGained: number };
      expect(sellBody.copperGained).toBeGreaterThan(0);

      const listRes = await app.inject({ method: 'GET', url: '/api/v1/shop/back', headers: h });
      expect(listRes.statusCode).toBe(200);
      const list = Wp7BuybackListResponseSchema.parse(listRes.json());
      expect(list.entries).toHaveLength(1);
      const entry = list.entries[0]!;
      expect(entry).toMatchObject({ itemId: 'item_mat_xuantie', quantity: 2, active: true, paidCopper: sellBody.copperGained });
      expect(entry.backPrice).toBe(Math.ceil((item.basePrice * 2 * 60) / 100));

      const buyRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/back',
        headers: h,
        payload: { buybackId: entry.id, requestId: 'wp7-buyback-req-0001' },
      });
      expect(buyRes.statusCode).toBe(200);
      const bought = Wp7BuybackResponseSchema.parse(buyRes.json());
      expect(bought.itemId).toBe('item_mat_xuantie');
      expect(bought.quantity).toBe(2);
      expect(bought.backPrice).toBe(entry.backPrice);
      expect(bought.wallet.copper).toBe(1000 + sellBody.copperGained - entry.backPrice);
      const invAfter = await app.context.db.withTransaction(async (tx) => {
        return createRepositories(tx).inventory.findByPlayerItem(playerId, 'item_mat_xuantie', 0);
      });
      expect(invAfter?.quantity).toBe(3);

      // 幂等重放
      const replay = Wp7BuybackResponseSchema.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/shop/back',
            headers: h,
            payload: { buybackId: entry.id, requestId: 'wp7-buyback-req-0001' },
          })
        ).json(),
      );
      expect(replay.idempotentReplay).toBe(true);
      const invReplay = await app.context.db.withTransaction(async (tx) => {
        return createRepositories(tx).inventory.findByPlayerItem(playerId, 'item_mat_xuantie', 0);
      });
      expect(invReplay?.quantity).toBe(3);

      // 新 requestId 再次回购同一条目 → 已回购
      const againRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/back',
        headers: h,
        payload: { buybackId: entry.id, requestId: 'wp7-buyback-req-0002' },
      });
      expect(againRes.statusCode).toBe(409);
      expect(againRes.json().code).toBe('BUYBACK_ALREADY_PURCHASED');

      // 过期窗口
      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/sell',
        headers: h,
        payload: { kind: 'ITEM', targetId: 'item_mat_xuantie', quantity: 1 },
      });
      const freshList = Wp7BuybackListResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/shop/back', headers: h })).json(),
      );
      const second = freshList.entries.find((row) => row.active && row.id !== entry.id)!;
      currentNow += 25 * 60 * 60 * 1000;
      const expiredList = Wp7BuybackListResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/shop/back', headers: h })).json(),
      );
      expect(expiredList.entries.find((row) => row.id === second.id)?.active).toBe(false);
      const expiredRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/back',
        headers: h,
        payload: { buybackId: second.id, requestId: 'wp7-buyback-req-0003' },
      });
      expect(expiredRes.statusCode).toBe(409);
      expect(expiredRes.json().code).toBe('BUYBACK_EXPIRED');
    } finally {
      await app.close();
    }
  });

  it('VIP 权益投影：11 档特权来自 vip_templates，仙缘仅免费来源（无充值字段）', async () => {
    const app = await createTestApp();
    try {
      const auth = await register(app, 'wp7_vip_viewer');
      const h = headers(auth.token);
      await setPlayer(app, auth.playerId, { vipGrowth: 300, gold: 1000 });
      const res = await app.inject({ method: 'GET', url: '/api/v1/vip/privileges', headers: h });
      expect(res.statusCode).toBe(200);
      const body = Wp7VipPrivilegesResponseSchema.parse(res.json());
      expect(body.level).toBe(2);
      expect(body.levels).toHaveLength(11);
      expect(body.current.vipLevel).toBe(2);
      expect(body.current.changeGoldTimes).toBe(SEED.vipTemplates[2]!.changeGoldTimes);
      expect(body.current.godHarvestTimes).toBe(SEED.vipTemplates[2]!.godHarvestTimes);
      expect(body.levels.map((row) => row.vipLevel)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(body.rewardsNews.length).toBeGreaterThan(0);
      expect(body.levelRewards.length).toBeGreaterThan(0);
      expect(body.dailyGifts.length).toBeGreaterThan(0);
      expect(body.levelPatchs).toHaveLength(10);
      // 提取到的 VIP 礼包均为已映射奖励（无 legacy_ 回退）
      const allGiftRewards = [
        ...body.rewardsNews.flatMap((group) => group.rewards),
        ...body.levelRewards.flatMap((group) => group.rewards),
        ...body.dailyGifts.flatMap((group) => group.rewards),
      ];
      expect(allGiftRewards.length).toBeGreaterThan(60);
      expect(allGiftRewards.every((reward) => !reward.key.startsWith('legacy_'))).toBe(true);
      expect(body.nonPaymentSourceOnly).toBe(true);
      // 契约中不存在充值/支付相关字段
      const raw = JSON.stringify(res.json());
      expect(raw).not.toMatch(/"(recharge|payment|payUrl|paymentUrl|orderId)"/i);

      // VIP 每日商店：按仙缘等级解锁，每日限购 1 次
      const vipShop = Wp7ShopCatalogResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/shop/vip_daily', headers: h })).json(),
      );
      expect(vipShop.offers).toHaveLength(38);
      const availableVip = vipShop.offers.filter((offer) => offer.available);
      // VIP2 可购：id 1..6；其中 20/138 为本次补齐的扩展资源钱包
      expect(availableVip.map((offer) => offer.offerId).sort()).toEqual([
        'vip_daily:1',
        'vip_daily:2',
        'vip_daily:3',
        'vip_daily:4',
        'vip_daily:5',
        'vip_daily:6',
      ]);
      const lockedVip = vipShop.offers.find((offer) => offer.offerId === 'vip_daily:7')!;
      expect(lockedVip.available).toBe(false);
      expect(lockedVip.requiredVipLevel).toBe(3);
      const vipBuy = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/vip_daily/buy',
        headers: h,
        payload: { offerId: 'vip_daily:1', requestId: 'wp7-vip-shop-req-0001' },
      });
      expect(vipBuy.statusCode).toBe(200);
      const vipBought = Wp7BuyResponseSchema.parse(vipBuy.json());
      expect(vipBought.rewards[0]).toMatchObject({ kind: 'PLAYER_EXP', key: 'exp', amount: 60000 });
      expect(vipBought.wallet.gold).toBe(997);
      expect(vipBought.remainingToday).toBe(0);
      const vipAgain = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/vip_daily/buy',
        headers: h,
        payload: { offerId: 'vip_daily:1', requestId: 'wp7-vip-shop-req-0002' },
      });
      expect(vipAgain.statusCode).toBe(400);
      expect(vipAgain.json().code).toBe('SHOP_ITEM_UNAVAILABLE');
    } finally {
      await app.close();
    }
  });

  it('神秘商店特殊日：UTC 日期命中 day_offset 时自动开启特殊货架', async () => {
    // day 20385 % 210 = 15 → 命中 special_day.day_offset=15（type=2）
    const specialDate = Date.UTC(2025, 9, 24, 8, 0, 0);
    const app = await createTestApp({ now: () => specialDate });
    try {
      const auth = await register(app, 'wp7_special_day_auto');
      const h = headers(auth.token);
      const catalog = Wp7ShopCatalogResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers: h })).json(),
      );
      expect(catalog.mystery?.specialDay).toMatchObject({ dayOffset: 15, type: 2 });
      expect(catalog.specialOffers).toHaveLength(3);
      expect(catalog.specialOffers.every((offer) => offer.specialDayOffset === 15 && offer.available)).toBe(true);
      // 普通货架仍是 6 件
      expect(catalog.offers).toHaveLength(6);
      // 非法商店类型
      const badType = await app.inject({ method: 'GET', url: '/api/v1/shop/nope', headers: h });
      expect(badType.statusCode).toBe(400);
      expect(badType.json().code).toBe('VALIDATION_ERROR');
    } finally {
      await app.close();
    }
  });
});
