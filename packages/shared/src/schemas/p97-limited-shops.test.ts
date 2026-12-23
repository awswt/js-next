import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  P97LimitedShopBuyRequestSchema,
  P97LimitedShopBuyResponseSchema,
  P97LimitedShopCatalogResponseSchema,
  P97LimitedShopSeedSchema,
} from './p97-limited-shops.schema.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const seedPath = path.resolve(
  HERE,
  '../../../../data/tables/seed/p97-limited-shops.json',
);

describe('P9.7 WP16 限时商店共享契约', () => {
  it('seed 全量保留 3774 场与 15096 件，每场 4 件且引用完整', () => {
    const raw: unknown = JSON.parse(readFileSync(seedPath, 'utf8'));
    const seed = P97LimitedShopSeedSchema.parse(raw);
    expect(seed.tables.shop_limits).toHaveLength(3774);
    expect(seed.tables.shop_limit_items).toHaveLength(15096);
    expect(seed.meta.rowTotal).toBe(18870);
    expect(seed.meta.waveDurationSeconds).toBe(86400);
    expect(seed.meta.itemsPerWave).toBe(4);
    const waveIds = new Set(seed.tables.shop_limits.map((row) => row.id));
    expect(seed.tables.shop_limit_items.every((row) => waveIds.has(row.idshop_limit))).toBe(true);
  });

  it('购买请求与响应只接受严格字段和正整数商品 ID', () => {
    expect(
      P97LimitedShopBuyRequestSchema.parse({
        itemId: 2493,
        requestId: 'limited-shop-request-01',
      }),
    ).toEqual({ itemId: 2493, requestId: 'limited-shop-request-01' });
    expect(() =>
      P97LimitedShopBuyRequestSchema.parse({
        itemId: 0,
        requestId: 'limited-shop-request-01',
      }),
    ).toThrow();
    expect(() =>
      P97LimitedShopBuyRequestSchema.parse({
        itemId: 2493,
        requestId: 'short',
        extra: true,
      }),
    ).toThrow();
  });

  it('目录与购买响应拒绝负余额或空奖励', () => {
    expect(() =>
      P97LimitedShopCatalogResponseSchema.parse({
        eventKey: 'shop_limit',
        active: false,
        serverNow: 1,
        window: null,
        waveId: null,
        wallet: { gold: -1, copper: 0 },
        items: [],
      }),
    ).toThrow();
    expect(() =>
      P97LimitedShopBuyResponseSchema.parse({
        purchaseId: 'lsp_1',
        requestId: 'limited-shop-request-01',
        shopLimitId: 624,
        itemId: 2493,
        pricePaid: 888,
        cost: { kind: 'GOLD', key: 'gold', label: '金币', amount: 888 },
        rewards: [],
        wallet: { gold: 1000, copper: 0 },
        purchased: true,
        idempotentReplay: false,
      }),
    ).toThrow();
  });
});
