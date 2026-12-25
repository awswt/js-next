import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { MallEggStateResponse, MallLedgerResponse, MallOverviewResponse } from '@js/shared';
import { MallGoodsTab } from '../ui/panels/mall/MallGoodsTab';
import { MallRechargeTab } from '../ui/panels/mall/MallRechargeTab';
import { MallPrivilegeTab } from '../ui/panels/mall/MallPrivilegeTab';
import { MallVipLedgerTab } from '../ui/panels/mall/MallVipLedgerTab';
import { MallActivityCrownTab } from '../ui/panels/mall/MallActivityCrownTab';
import { MallEggTab } from '../ui/panels/mall/MallEggTab';

const mockOverview: MallOverviewResponse = {
  serverNow: 1_800_000_000_000,
  paymentChannelsEnabled: false,
  paymentDisabledReason: '支付通道维护关闭',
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
    gold: 500,
    spirit: 800,
    friendship: 200,
  },
  goods: [
    {
      id: 'daily_stamina_pack',
      name: '每日行军补给',
      description: '补充体力与铜钱',
      category: 'daily_boost',
      priceCurrency: 'gold',
      price: 30,
      originalPrice: 60,
      rewards: [{ type: 'STAMINA', amount: 60 }],
      limitCycle: 'daily',
      limitCount: 2,
      minLevel: 1,
      sortOrder: 10,
      badge: '每日推荐',
      enabled: true,
      purchasedCount: 0,
      remainingCount: 2,
      canBuy: true,
      unavailableReason: null,
    },
    {
      id: 'sold_out_pack',
      name: '已售罄礼包',
      description: '测试限购态',
      category: 'limited',
      priceCurrency: 'gold',
      price: 999,
      rewards: [{ type: 'COPPER', amount: 1000 }],
      limitCycle: 'daily',
      limitCount: 1,
      minLevel: 1,
      sortOrder: 20,
      enabled: true,
      purchasedCount: 1,
      remainingCount: 0,
      canBuy: false,
      unavailableReason: '已达本周期限购上限',
    },
  ],
  rechargeTiers: [
    {
      id: 'tier_6',
      label: '小试锋芒',
      rmbYuan: 6,
      baseGold: 60,
      bonusGold: 0,
      vipGrowth: 60,
      firstDoubleEnabled: true,
      isFirstEligible: true,
      sortOrder: 10,
      enabled: true,
    },
  ],
  privilegeCards: [
    {
      cardType: 'weekly',
      name: '金麟周卡',
      description: '连续 7 日每日领奖',
      durationDays: 7,
      priceCurrency: 'gold',
      price: 180,
      instantRewards: [{ type: 'GOLD', amount: 180 }],
      dailyRewards: [{ type: 'STAMINA', amount: 40 }],
      enabled: true,
      active: true,
      expiresAt: 1_800_500_000_000,
      remainingDays: 6,
      canClaimToday: true,
      lastClaimDate: null,
    },
  ],
  eggSummary: {
    singleCostGold: 50,
    tenCostGold: 450,
    pityLimit: 20,
    pityCounter: 5,
    totalDraws: 5,
    enabled: true,
  },
  activitySummary: {
    totalRechargeFen: 600,
    totalGoldSpent: 1200,
  },
};

describe('WP30 player mall horizontal UI components & hygiene checks', () => {
  it('renders goods tab with available and sold-out states', () => {
    const html = renderToStaticMarkup(
      createElement(MallGoodsTab, {
        overview: mockOverview,
        busyKey: null,
        onBuy: () => undefined,
      }),
    );
    expect(html).toContain('每日行军补给');
    expect(html).toContain('已售罄');
    expect(html).toContain('特权专属');
    expect(html).toContain('disabled=""');
  });

  it('renders recharge tab with fail-closed disabled state when paymentChannelsEnabled=false and active order button when enabled', () => {
    const html = renderToStaticMarkup(
      createElement(MallRechargeTab, {
        overview: mockOverview,
        busyKey: null,
      }),
    );
    expect(html).toContain('data-testid="mall-payment-disabled-banner"');
    expect(html).toContain('通道未开');
    expect(html).toContain('首充双倍');

    const enabledHtml = renderToStaticMarkup(
      createElement(MallRechargeTab, {
        overview: { ...mockOverview, paymentChannelsEnabled: true },
        busyKey: null,
        onRecharge: () => undefined,
      }),
    );
    expect(enabledHtml).not.toContain('data-testid="mall-payment-disabled-banner"');
    expect(enabledHtml).toContain('¥6 充值');
    expect(enabledHtml).not.toContain('disabled=""');
  });

  it('renders privilege, vip ledger, activity crown, and golden egg tabs cleanly', () => {
    const privHtml = renderToStaticMarkup(
      createElement(MallPrivilegeTab, {
        overview: mockOverview,
        busyKey: null,
        onActivate: () => undefined,
        onClaim: () => undefined,
      }),
    );
    expect(privHtml).toContain('金麟周卡');
    expect(privHtml).toContain('领取今日奖励');

    const ledger: MallLedgerResponse = {
      vipLevel: 2,
      vipGrowth: 150,
      nextVipGrowth: 300,
      consumeEntries: [
        { id: 'c1', amount: 80, currency: 'gold', productKind: 'player_mall', productRefId: 'daily_spirit_pack', createdAt: 1_800_000_000_000 },
      ],
      rechargeEntries: [],
    };
    const vipHtml = renderToStaticMarkup(
      createElement(MallVipLedgerTab, { ledger, loading: false }),
    );
    expect(vipHtml).toContain('万宝天阁礼包');

    const actHtml = renderToStaticMarkup(
      createElement(MallActivityCrownTab, {
        overview: mockOverview,
        applications: [],
        busyKey: null,
        onApplyCrown: async () => true,
      }),
    );
    expect(actHtml).toContain('荣耀题名申请');
    expect(actHtml).toContain('累计消耗元宝');

    const eggState: MallEggStateResponse = {
      enabled: true,
      singleCostGold: 50,
      tenCostGold: 450,
      pityLimit: 20,
      pityCounter: 5,
      totalDraws: 5,
      pool: [
        { id: 'e1', label: '天降金玺大奖', weight: 4, isGrandPrize: true, rarity: 'legend', rewards: [{ type: 'GOLD', amount: 600 }] },
      ],
      recentLogs: [],
      globalGrandLogs: [],
    };
    const eggHtml = renderToStaticMarkup(
      createElement(MallEggTab, {
        state: eggState,
        gold: 500,
        busyKey: null,
        onDraw: async () => null,
      }),
    );
    expect(eggHtml).toContain('保底 5/20');
    expect(eggHtml).toContain('天降金玺大奖');
  });

  it('contains zero prototype branding remnants, iframes, external upload paths, or Chrome 111+ CSS', () => {
    const mallDir = path.resolve(__dirname, '../ui/panels/mall');
    const files = fs.readdirSync(mallDir).filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'));
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const file of files) {
      const src = fs.readFileSync(path.join(mallDir, file), 'utf8');
      expect(src).not.toContain('跃动小子');
      expect(src).not.toContain('<iframe');
      expect(src).not.toContain('/uploads/');
      expect(src).not.toContain('oklch(');
      expect(src).not.toContain('oklab(');
      expect(src).not.toContain('color-mix(');
    }
  });
});
