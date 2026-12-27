import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { MallGoodView, MallOverviewResponse } from '@js/shared';
import { MallGoodsTab } from '../ui/panels/mall/MallGoodsTab';
import { formatMallPrice as formatLegacyMallPrice } from '../ui/panels/mall/mall-shared';
import { MallFeaturedView } from '../ui/panels/mall-v2/MallFeaturedView';
import { formatMallPrice } from '../ui/panels/mall-v2/mall-v2-shared';

const PAYMENT_DISABLED_REASON = '付费通道暂未开放，当前仅支持活动预览与免费/元宝/CDK 参与';

function rmbGood(overrides: Partial<MallGoodView> = {}): MallGoodView {
  return {
    id: 'rmb_growth_pack',
    name: '人民币成长礼包',
    description: '直购',
    category: 'limited',
    priceCurrency: 'rmb',
    price: 600,
    rewards: [{ type: 'GOLD', amount: 120 }],
    limitCycle: 'lifetime',
    limitCount: 1,
    minLevel: 1,
    sortOrder: 10,
    enabled: true,
    purchasedCount: 0,
    remainingCount: 1,
    canBuy: true,
    unavailableReason: null,
    ...overrides,
  };
}

function overview(good: MallGoodView, paymentChannelsEnabled: boolean): MallOverviewResponse {
  return {
    serverNow: 1_800_000_000_000,
    paymentChannelsEnabled,
    paymentDisabledReason: PAYMENT_DISABLED_REASON,
    isProduction: false,
    flags: {
      playerMallEnabled: true,
      eggEventEnabled: true,
      fissionPromoEnabled: false,
      crownApplyEnabled: true,
      maintenanceNotice: '',
      maintenanceWindowHint: '23:55–00:10',
    },
    wallet: {
      level: 10,
      vipLevel: 2,
      vipGrowth: 150,
      nextVipGrowth: 300,
      copper: 12000,
      gold: 0,
      spirit: 0,
      friendship: 0,
    },
    goods: [good],
    rechargeTiers: [],
    privilegeCards: [],
    eggSummary: {
      singleCostGold: 50,
      tenCostGold: 450,
      pityLimit: 20,
      pityCounter: 0,
      totalDraws: 0,
      enabled: true,
    },
    activitySummary: { totalRechargeFen: 0, totalGoldSpent: 0 },
  };
}

describe('Wave R5 RMB 直购礼包 UI', () => {
  it('formatMallPrice 以分展示人民币直购价，其余货币保持原格式', () => {
    expect(formatMallPrice('rmb', 600)).toBe('¥6.00');
    expect(formatMallPrice('gold', 100)).toBe('100 元宝');
    expect(formatLegacyMallPrice('rmb', 600)).toBe('¥6.00');
    expect(formatLegacyMallPrice('gold', 100)).toBe('100 金币');
  });

  it('MallFeaturedView 将 rmb 礼包展示为人民币直购，不要求钱包余额充足', () => {
    const html = renderToStaticMarkup(
      createElement(MallFeaturedView, {
        overview: overview(rmbGood(), true),
        busyKey: null,
        onBuy: () => undefined,
        onJumpTab: () => undefined,
      }),
    );
    expect(html).toContain('人民币成长礼包');
    expect(html).toContain('¥6.00 直购');
    expect(html).not.toContain('元宝不足');
  });

  it('支付关闭时 MallFeaturedView 展示冻结原因并禁用直购按钮', () => {
    const html = renderToStaticMarkup(
      createElement(MallFeaturedView, {
        overview: overview(
          rmbGood({ canBuy: false, unavailableReason: PAYMENT_DISABLED_REASON }),
          false,
        ),
        busyKey: null,
        onBuy: () => undefined,
        onJumpTab: () => undefined,
      }),
    );
    expect(html).toContain(PAYMENT_DISABLED_REASON);
    expect(html).toContain('disabled=""');
  });

  it('旧版 MallGoodsTab 同样支持 rmb 礼包展示', () => {
    const html = renderToStaticMarkup(
      createElement(MallGoodsTab, {
        overview: overview(rmbGood(), true),
        busyKey: null,
        onBuy: () => undefined,
      }),
    );
    expect(html).toContain('¥6.00');
    expect(html).toContain('人民币直购');
  });
});
