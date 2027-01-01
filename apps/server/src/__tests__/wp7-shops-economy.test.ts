import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ActivityResponseSchema,
  AuthResponseSchema,
  Wp7BuyResponseSchema,
  Wp7BuybackListResponseSchema,
  Wp7BuybackResponseSchema,
  Wp7DepotExpandResponseSchema,
  Wp7DepotStateResponseSchema,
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
      // ref: js-origin/extracted/tables/device/simple_shop_items.json id=1 param1=200000/cost_param1=100；
      //      审计报告 audit/bugs/2026-12-30-special-feat-backlog-v2-parity-closure-independent-audit.md P1-2
      expect(offer1.rewards).toEqual([{ kind: 'COPPER', key: 'copper', label: '铜钱', amount: 200000 }]);
      expect(offer1.costOptions[0]).toEqual([
        { kind: 'CURRENCY', key: 'ladder_gift', label: '神赐', amount: 100 },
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

      // ref: simple_shop_items id=1 cost_param1=100 → 首次 100 + 批量 2×100 = 300，余额归零后批量 3 必须被拒
      await addCurrency(app, playerId, 'ladder_gift', 300);
      const before = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: h });
      expect(before.statusCode, before.body).toBe(200);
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
      expect(bought.rewards[0]).toMatchObject({ kind: 'COPPER', amount: 200000 });
      expect(bought.wallet.copper).toBe(copperBefore + 200000);
      expect(bought.wallet.currencies.ladder_gift).toBe(200);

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
      expect(replay.wallet.currencies.ladder_gift).toBe(200);
      expect(replay.wallet.copper).toBe(copperBefore + 200000);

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
      expect(batch.cost[0]).toMatchObject({ key: 'ladder_gift', amount: 200 });
      expect(batch.rewards[0]).toMatchObject({ amount: 400000 });
      expect(batch.wallet.currencies.ladder_gift).toBe(0);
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
      // ref: js-origin/extracted/tables/device/shops.json id=2 param1=1/cost=1000（审计报告 P1-2）
      expect(marketResult.rewards).toEqual([
        { kind: 'CURRENCY', key: 'instance:equipment', label: '装备', amount: 1 },
      ]);
      expect(marketResult.wallet.currencies.equipment).toBeUndefined();
      const grantedEquipment = await app.context.db.withTransaction(async (tx) =>
        createRepositories(tx).wp10.equipment.listByPlayer(playerId),
      );
      expect(grantedEquipment).toHaveLength(1);
      expect(grantedEquipment.every((row) => row.templateId.length > 0)).toBe(true);
      expect(marketResult.wallet.copper).toBe(walletBeforeFail.copper - 1000);

      // 7) diamond：34 档中 16 档当前可购；其余 18 档已映射但受解码后 Lv.40 门槛约束
      // ref: shops.json category>=100 共 34 行，其中 18 行 unlock_level=40（ZigZag 解码值），16 行无门槛
      await addCurrency(app, playerId, 'diamond', 100);
      const diamondLocked = Wp7ShopCatalogResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/shop/diamond', headers: h })).json(),
      );
      expect(diamondLocked.offers).toHaveLength(34);
      expect(diamondLocked.offers.filter((offer) => offer.available)).toHaveLength(16);
      expect(diamondLocked.offers.filter((offer) => !offer.available)).toHaveLength(18);
      // ref: shops.json id=73（旧偏移 id=146 的 ZigZag 解码行）treasure_type=4 param1=100000 cost=30 diamond
      const copperOffer = diamondLocked.offers.find((offer) => offer.offerId === 'shop:73')!;
      expect(copperOffer.available).toBe(true);
      expect(copperOffer.costOptions[0]).toEqual([
        { kind: 'CURRENCY', key: 'diamond', label: '金钻', amount: 30 },
      ]);
      // ref: shops.json id=55（旧偏移 id=110 的 ZigZag 解码行）category=101 unlock_level=40
      const runeOffer = diamondLocked.offers.find((offer) => offer.offerId === 'shop:55')!;
      expect(runeOffer.available).toBe(false);
      expect(runeOffer.requiredLevel).toBe(40);
      expect(runeOffer.unavailableReason).toContain('Lv.40');
      const diamondBuy = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/diamond/buy',
        headers: h,
        payload: { offerId: 'shop:73', requestId: 'wp7-diamond-req-0001' },
      });
      expect(diamondBuy.statusCode).toBe(200);
      const diamondResult = Wp7BuyResponseSchema.parse(diamondBuy.json());
      expect(diamondResult.wallet.currencies.diamond).toBe(70);
      expect(diamondResult.rewards[0]).toMatchObject({ kind: 'COPPER', amount: 100000 });
    } finally {
      await app.close();
    }
  });

  it('神秘商店特殊日：历史解码前翻倍 templateId 的当日库存自动归一化并保留货架', async () => {
    // ref: 审计 P1-2 存量兼容 — 旧 seed mystery_shop_special_item_templates id 为解码后 2 倍；
    // 新 seed 共 168 行 id=1..168（见 data/tables/seed/wp7-shops-economy.json），旧库存 templateId 为 2/4/…/336。
    const currentNow = Date.UTC(2026, 0, 1, 8, 0, 0);
    let seedCounter = 5000;
    const app = await createTestApp({
      now: () => currentNow,
      seedGenerator: () => {
        seedCounter += 11;
        return seedCounter;
      },
    });
    try {
      const auth = await register(app, 'wp7_mystery_legacy_stock');
      const h = headers(auth.token);
      await setPlayer(app, auth.playerId, { copper: 50_000_000, gold: 5_000_000 });
      await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers: h });
      const specialRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/mystery/special-day',
        headers: h,
        payload: { requestId: 'wp7-legacy-special-0001', dayOffset: 15 },
      });
      expect(specialRes.statusCode).toBe(200);
      const before = Wp7ShopActionResponseSchema.parse(specialRes.json());
      expect(before.catalog.specialOffers).toHaveLength(3);
      const beforeOfferIds = before.catalog.specialOffers.map((offer) => offer.offerId);

      // 读出现有当日 special_stock_json，把 templateId 改成旧解码前的 2 倍再写回，模拟升级当天已有的旧缓存
      const rowRes = await app.context.db.client.execute({
        sql: 'SELECT special_stock_json FROM wp7_mystery_shop_state WHERE player_id = ?',
        args: [auth.playerId],
      });
      const stock = JSON.parse(String(rowRes.rows[0]!.special_stock_json)) as Array<{
        stockId: string;
        templateId: number;
        purchased: boolean;
      }>;
      const originalIds = stock.map((entry) => entry.templateId).sort((a, b) => a - b);
      expect(stock.every((entry) => entry.stockId.startsWith('ms2-'))).toBe(true);
      // 旧版（解码前）库存：stockId 前缀 ms- 且 templateId 为解码后 2 倍（旧 seed id 2/4/…）。
      const legacy = stock.map((entry) => ({
        ...entry,
        stockId: entry.stockId.replace(/^ms2-/, 'ms-'),
        templateId: entry.templateId * 2,
      }));
      await app.context.db.client.execute({
        sql: 'UPDATE wp7_mystery_shop_state SET special_stock_json = ? WHERE player_id = ?',
        args: [JSON.stringify(legacy), auth.playerId],
      });

      const afterRes = await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers: h });
      expect(afterRes.statusCode).toBe(200);
      const after = Wp7ShopCatalogResponseSchema.parse(afterRes.json());
      // 归一化后原 3 个特殊商品货架完整保留（旧实现会因 templateId 命中失败丢空）
      expect(after.specialOffers.map((offer) => offer.offerId)).toEqual(beforeOfferIds);
      expect(after.specialOffers.every((offer) => offer.available)).toBe(true);
      const normalizedRow = await app.context.db.client.execute({
        sql: 'SELECT special_stock_json FROM wp7_mystery_shop_state WHERE player_id = ?',
        args: [auth.playerId],
      });
      const normalizedStock = JSON.parse(String(normalizedRow.rows[0]!.special_stock_json)) as Array<{
        stockId: string;
        templateId: number;
      }>;
      expect(normalizedStock.map((entry) => entry.templateId).sort((a, b) => a - b)).toEqual(originalIds);
      expect(normalizedStock.every((entry) => entry.stockId.startsWith('ms2-'))).toBe(true);
      // 第二次 GET 走 ms2- 前缀分支不应再改变任何值（幂等）
      const thirdRes = await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers: h });
      expect(thirdRes.statusCode).toBe(200);
      const third = Wp7ShopCatalogResponseSchema.parse(thirdRes.json());
      expect(third.specialOffers.map((offer) => offer.offerId)).toEqual(beforeOfferIds);

      // ref: C-P1-4 发版窗口兼容：前端仍持旧 offerId `mystery:ms-...` 直接买单应兼容命中迁移后的 `ms2-...`
      await setPlayer(app, auth.playerId, { copper: 100_000_000, gold: 100_000 });
      await app.context.db.client.execute({
        sql: 'UPDATE wp7_mystery_shop_state SET special_stock_json = ? WHERE player_id = ?',
        args: [JSON.stringify(legacy), auth.playerId],
      });
      const legacyOfferId = `mystery:${legacy[0]!.stockId}`;
      const buyLegacyRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/mystery/buy',
        headers: h,
        payload: { offerId: legacyOfferId, quantity: 1, requestId: 'wp7-legacy-ms-buy-1' },
      });
      expect(buyLegacyRes.statusCode, buyLegacyRes.body).toBe(200);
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
      // ref: js-origin/extracted/tables/device/mystery_shop_special_days.json day_offset=15 → type=1（审计报告 P1-2）
      expect(special.catalog.mystery?.specialDay).toMatchObject({ dayOffset: 15, type: 1 });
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
      // ref: js-origin/extracted/tables/device/exchange_shops.json 仅 id=1/2/3 为 Lv.80；
      //      exchange_shop_item_rights id=56/57 缺少 idtreasure_type → 不可映射；其余 51 档可用（审计报告 P1-2）
      expect(catalog.offers.filter((offer) => offer.available)).toHaveLength(51);
      expect(
        catalog.offers
          .filter((offer) => !offer.available)
          .map((offer) => offer.offerId)
          .sort(),
      ).toEqual(['exchange:1', 'exchange:2', 'exchange:3', 'exchange:56', 'exchange:57']);
      // ref: exchange_shop_item_lefts id=31 treasure_type=6(param1=1000)；rights id=19 treasure_type=39(param1=250)
      const ex19 = catalog.offers.find((offer) => offer.offerId === 'exchange:19')!;
      expect(ex19.available).toBe(true);
      expect(ex19.costOptions[0]).toEqual([{ kind: 'PRACTICE', key: 'practice', label: '战魂', amount: 1000 }]);
      expect(ex19.rewards).toEqual([{ kind: 'CURRENCY', key: 'soul_purple', label: '紫魂', amount: 250 }]);
      const ex1 = catalog.offers.find((offer) => offer.offerId === 'exchange:1')!;
      expect(ex1.available).toBe(false);
      expect(ex1.unavailableReason).toContain('Lv.80');

      // 批量：exchange:21 消耗铜钱 200000 → 宝石精华 500
      // ref: exchange_shop_item_lefts id=33 treasure_type=4(param1=200000)；rights id=21 treasure_type=46(param1=500)
      await setPlayer(app, playerId, { copper: 500_000 });
      const batchRes = await app.inject({
        method: 'POST',
        url: '/api/v1/shop/exchange/buy',
        headers: h,
        payload: { offerId: 'exchange:21', quantity: 2, requestId: 'wp7-exchange-req-0001' },
      });
      expect(batchRes.statusCode).toBe(200);
      const batch = Wp7BuyResponseSchema.parse(batchRes.json());
      expect(batch.quantity).toBe(2);
      expect(batch.cost[0]).toMatchObject({ kind: 'COPPER', key: 'copper', amount: 400000 });
      expect(batch.rewards[0]).toMatchObject({ kind: 'CURRENCY', key: 'gem_essence', amount: 1000 });
      expect(batch.wallet.copper).toBe(100000);
      expect(batch.wallet.currencies.gem_essence).toBe(1000);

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
      expect(afterPoor.wallet.copper).toBe(100000);
      expect(afterPoor.wallet.currencies.gem_essence).toBe(1000);

      // VIP6 自动兑换门槛
      // 战魂（treasure_type 6）走主角货币表，不是 wp7_player_currencies；ref: 审计报告 P1-2
      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).mainHero.upsertCurrencies(
          playerId,
          30000,
          0,
          Date.UTC(2026, 0, 1, 8, 0, 0),
        );
      });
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
      expect(autoRes.statusCode, autoRes.body).toBe(200);
      const auto = Wp7BuyResponseSchema.parse(autoRes.json());
      // ref: exchange:19 decoded cost practice=1000 / reward soul_purple=250 → floor(30000/1000)=30 份
      expect(auto.quantity).toBe(30);
      expect(auto.cost[0]).toMatchObject({ kind: 'PRACTICE', key: 'practice', amount: 30000 });
      expect(auto.rewards[0]).toMatchObject({ kind: 'CURRENCY', key: 'soul_purple', amount: 7500 });
      expect(auto.wallet.practice).toBe(0);
      expect(auto.wallet.currencies.soul_purple).toBe(7500);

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
      expect(autoReplay.wallet.practice).toBe(0);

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
      // ref: js-origin/extracted/tables/device/vip_templates.json level=0 changegold_times=1（审计报告 P1-2）
      expect(state.dailyLimit).toBe(1);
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

      // 第 2 次超过 VIP0 每日 1 次上限（原旧翻倍值为 2）
      const secondRes = await app.inject({
        method: 'POST',
        url: '/api/v1/exchange/wealth',
        headers: h,
        payload: { requestId: 'wp7-wealth-req-0002' },
      });
      expect(secondRes.statusCode).toBe(409);
      expect(secondRes.json().code).toBe('SHOP_LIMIT_REACHED');
      const afterLimit = Wp7WealthExchangeStateSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/exchange/wealth', headers: h })).json(),
      );
      expect(afterLimit.used).toBe(1);
      expect(afterLimit.wallet.gold).toBe(9950);
      expect(afterLimit.wallet.copper).toBe(first.copperGained);

      // 幂等重放第一次请求：同 seed 同暴击结果（可复现），不重复扣费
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
      expect(replay.copperGained).toBe(first.copperGained);
      expect(replay.crit).toBe(first.crit);
      expect(replay.wallet.gold).toBe(9950);

      // 提升仙缘等级（VIP10 阈值 5500）→ 招财次数扩容
      await setPlayer(app, playerId, { vipGrowth: 5500 });
      const vipState = Wp7WealthExchangeStateSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/exchange/wealth', headers: h })).json(),
      );
      // ref: vip_templates.json level=10 changegold_times=200（审计报告 P1-2）
      expect(vipState.dailyLimit).toBe(200);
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

  it('招财进宝接入每日活跃度 id=4：成功 +1 分，幂等重放与金币不足不重复计分', async () => {
    let fixedSeed = 42;
    const app = await createTestApp({ seedGenerator: () => fixedSeed });
    try {
      const auth = await register(app, 'wp7_wealth_activity');
      const h = headers(auth.token);
      await setPlayer(app, auth.playerId, { gold: 10_000, copper: 0, vipGrowth: 0 });
      const readActivity = async () =>
        ActivityResponseSchema.parse(
          (await app.inject({ method: 'GET', url: '/api/v1/activity', headers: h })).json(),
        );
      const before = await readActivity();
      const firstRes = await app.inject({
        method: 'POST',
        url: '/api/v1/exchange/wealth',
        headers: h,
        payload: { requestId: 'wp7-wealth-act-0001' },
      });
      expect(firstRes.statusCode).toBe(200);
      expect(Wp7WealthExchangeResponseSchema.parse(firstRes.json()).idempotentReplay).toBe(false);
      const after = await readActivity();
      // ref: js-origin/extracted/tables/device/activitys.json id=4 招财进宝 idreward=1 cond_param=1 active=true note='消耗金币获得钱币'
      const task4Before = before.tasks.find((task) => task.id === '4')!;
      const task4After = after.tasks.find((task) => task.id === '4')!;
      expect(task4After.dailyCount - task4Before.dailyCount).toBe(1);
      expect(after.score - before.score).toBe(1);
      // 幂等重放（同 requestId）不重复计活跃度
      const replayRes = await app.inject({
        method: 'POST',
        url: '/api/v1/exchange/wealth',
        headers: h,
        payload: { requestId: 'wp7-wealth-act-0001' },
      });
      expect(replayRes.statusCode).toBe(200);
      expect(Wp7WealthExchangeResponseSchema.parse(replayRes.json()).idempotentReplay).toBe(true);
      const afterReplay = await readActivity();
      expect(afterReplay.tasks.find((task) => task.id === '4')!.dailyCount).toBe(task4After.dailyCount);
      expect(afterReplay.score).toBe(after.score);
      // 金币不足拒绝，不产生活跃度
      const poorAuth = await register(app, 'wp7_wealth_activity_poor');
      const poorH = headers(poorAuth.token);
      await setPlayer(app, poorAuth.playerId, { gold: 10, copper: 0, vipGrowth: 0 });
      const poorBefore = ActivityResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/activity', headers: poorH })).json(),
      );
      const poorRes = await app.inject({
        method: 'POST',
        url: '/api/v1/exchange/wealth',
        headers: poorH,
        payload: { requestId: 'wp7-wealth-act-0002' },
      });
      expect(poorRes.statusCode).toBe(400);
      expect(poorRes.json().code).toBe('INSUFFICIENT_RESOURCES');
      const afterPoor = ActivityResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/activity', headers: poorH })).json(),
      );
      expect(afterPoor.tasks.find((task) => task.id === '4')!.dailyCount).toBe(
        poorBefore.tasks.find((task) => task.id === '4')!.dailyCount,
      );
      expect(afterPoor.score).toBe(poorBefore.score);
      fixedSeed += 1;
    } finally {
      await app.close();
    }
  });

  it('旧版战魂兑换与天神赐宝路由已下线（统一由 Wave 6A 权威接口承载，防双刷）', async () => {
    const app = await createTestApp();
    try {
      const auth = await register(app, 'wp7_legacy_routes_removed');
      const h = headers(auth.token);

      for (const req of [
        { method: 'GET' as const, url: '/api/v1/exchange/practice' },
        { method: 'POST' as const, url: '/api/v1/exchange/practice', payload: { mode: 'money', requestId: 'wp7-removed-0001' } },
        { method: 'GET' as const, url: '/api/v1/god-collect' },
        { method: 'POST' as const, url: '/api/v1/god-collect', payload: { requestId: 'wp7-removed-0002' } },
      ]) {
        const res = await app.inject({
          method: req.method,
          url: req.url,
          headers: h,
          ...(req.payload ? { payload: req.payload } : {}),
        });
        expect(res.statusCode).toBe(404);
      }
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
      // ref: js-origin/extracted/tables/device/depot_slots.json slot=1 gold=1（审计报告 P1-2）
      expect(initial.tiers[0]).toMatchObject({ tier: 1, goldCost: 1, slotsGained: 5, purchased: false });

      await setPlayer(app, playerId, { gold: 1000 });
      const firstRes = await app.inject({
        method: 'POST',
        url: '/api/v1/depot/expand',
        headers: h,
        payload: { requestId: 'wp7-depot-req-0001' },
      });
      expect(firstRes.statusCode).toBe(200);
      const first = Wp7DepotExpandResponseSchema.parse(firstRes.json());
      expect(first).toMatchObject({ tier: 1, goldCost: 1, slotsGained: 5, purchasedTiers: 1, currentSlots: 25 });
      expect(first.wallet.gold).toBe(999);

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
      expect(replay.wallet.gold).toBe(999);

      // 继续扩到满档（解码后 10 档金币 1+2+3+5+7+10+20+30+40+50=168）
      // ref: depot_slots.json gold 列（审计报告 P1-2）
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
      expect(fullState.wallet.gold).toBe(1000 - 168);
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
      expect(sellRes.statusCode, sellRes.body).toBe(200);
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
      // ref: js-origin/extracted/tables/device/vip_daily_shops.json id=1 treasure_type=4 copper param1=30000（审计报告 P1-2）
      expect(vipBought.rewards[0]).toMatchObject({ kind: 'COPPER', key: 'copper', amount: 30000 });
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
    // day 20385 % 210 = 15 → 命中 special_day.day_offset=15（解码真值 type=1，审计报告 P1-2）
    const specialDate = Date.UTC(2025, 9, 24, 8, 0, 0);
    const app = await createTestApp({ now: () => specialDate });
    try {
      const auth = await register(app, 'wp7_special_day_auto');
      const h = headers(auth.token);
      const catalog = Wp7ShopCatalogResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers: h })).json(),
      );
      // ref: js-origin/extracted/tables/device/mystery_shop_special_days.json day_offset=15 → type=1
      expect(catalog.mystery?.specialDay).toMatchObject({ dayOffset: 15, type: 1 });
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
