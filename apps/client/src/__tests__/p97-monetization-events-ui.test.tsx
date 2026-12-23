import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  P97LiveOpsStateResponseSchema,
  type P97LiveOpsStateResponse,
} from '@js/shared';
import { LiveOpsEventsPanel } from '../ui/panels/p97/LiveOpsEventsPanel';
import { WelfarePanel } from '../ui/panels/WelfarePanel';
import { useUiStore } from '../stores/ui-store';

function fixtureState(): P97LiveOpsStateResponse {
  return P97LiveOpsStateResponseSchema.parse({
    serverTime: 1766476800000,
    paymentChannelsEnabled: false,
    paymentDisabledReason:
      '付费通道暂未开放，当前仅支持活动预览与免费/元宝/CDK 参与',
    windows: [],
    wallet: {
      gold: 100,
      copper: 200,
      spirit: 300,
      level: 10,
      vipLevel: 3,
      rechargeCents: 200,
      rechargeCount: 1,
      consumeUnits: 0,
      periodRechargeCents: 200,
      periodRechargeCount: 1,
      periodConsumeUnits: 0,
      periodConsumeCount: 0,
      dayConsumeUnits: 0,
      dayConsumeCount: 0,
    },
    offers: [],
    funds: [
      {
        id: 1,
        cost: 2000,
        returnDay: 7,
        purchased: false,
        purchasedAt: null,
        activationAvailable: true,
        activationReason: '已检测到匹配的 GM 测试额度，可免支付激活',
        paymentPending: false,
        pendingOrderId: null,
        days: [],
      },
      {
        id: 2,
        cost: 10000,
        returnDay: 15,
        purchased: false,
        purchasedAt: null,
        activationAvailable: false,
        activationReason: '付费通道暂未开放，且未检测到匹配的 GM 测试额度',
        paymentPending: false,
        pendingOrderId: null,
        days: [],
      },
    ],
    giftBags: [],
    rechargeChests: [
      {
        chestId: 2,
        requirement: 200,
        rawRewards: [{ treasureType: 8, amount: 10000, label: '经验值' }],
        rewards: [{ type: 'PLAYER_EXP', amount: 10000 }],
        claimable: true,
        claimed: false,
      },
    ],
    consumeRanks: [],
    consumeLottery: { chances: [], drawnToday: false, claimable: false },
    costTimes: [],
    groupon: [],
    spGeneral: {
      settings: [],
      chances: [
        {
          id: 1,
          desc: '免费领取',
          eventType: 1,
          chance: 5,
          claimed: true,
          claimable: false,
        },
      ],
    },
    lottery: {
      settings: [],
      chances: [
        {
          id: 2,
          desc: 'free',
          eventType: 1,
          chance: 5,
          claimed: true,
          claimable: false,
        },
      ],
    },
    packgeneral: {
      shop: { id: 1, price: 20000, param0: 2568, param1: 2, iconid: 2568 },
      time: { id: 2, starttime: 3590416800, endtime: 3591626400 },
      paymentRequired: false,
      purchased: false,
      purchaseAvailable: false,
      generalTemplateId: 'hero_gen_1284',
      generalName: '刑天',
      unavailableReason:
        '元宝不足（需要 20000，当前 100）',
    },
  });
}

function buttonTag(html: string, testId: string): string {
  return html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';
}

function isDisabledTag(tag: string): boolean {
  return /\sdisabled(?:=|\s|>)/.test(tag);
}

describe('P9.7 WP18 限时运营活动面板', () => {
  beforeEach(() => {
    useUiStore.setState({ modalStack: [], toasts: [] });
  });

  it('默认渲染七个原版活动页签与统一支付关闭提示', () => {
    const html = renderToStaticMarkup(<LiveOpsEventsPanel />);
    expect(html).toContain('data-testid="p97-liveops-panel"');
    expect(html).toContain('限时运营活动 · 原版全量');
    for (const label of ['首充', '基金', '礼包', '团购', '消费有礼', '限时神将', '皇彩抽奖']) {
      expect(html).toContain(label);
    }
    expect(html).toContain('data-testid="payment-gate-notice"');
    expect(html).toContain('付费通道暂未开放，当前仅支持活动预览与免费/元宝/CDK 参与');
    expect(html).toContain('正在读取 29 张运营活动表');
  });

  it('API 客户端覆盖全部权威读写入口且前端不计算奖励或概率', () => {
    const root = path.resolve(__dirname, '..');
    const api = fs.readFileSync(
      path.join(root, 'net/p97-monetization-events-api.ts'),
      'utf8',
    );
    const panel = fs.readFileSync(
      path.join(root, 'ui/panels/p97/LiveOpsEventsPanel.tsx'),
      'utf8',
    );
    for (const endpoint of [
      '/events/liveops/state',
      '/events/liveops/first-recharge/claim',
      '/events/liveops/first-order/claim',
      '/events/liveops/funds/',
      '/events/liveops/gift-bags/',
      '/events/liveops/recharge-activity/claim',
      '/events/liveops/consume-activity/claim',
      '/events/liveops/consume-lottery/draw',
      '/events/liveops/cost-times/claim',
      '/events/liveops/groupon/join',
      '/events/liveops/groupon/claim',
      '/events/liveops/sp-general/draw',
      '/events/liveops/lottery/draw',
      '/events/liveops/packgeneral/buy',
    ]) {
      expect(api).toContain(endpoint);
    }
    expect(api).not.toContain('gift-templates');
    expect(panel).not.toContain('claimGiftTemplate');
    expect(panel).toContain('仅限官方 CDK');
    expect(panel).toContain('pool.canJoin');
    expect(panel).toContain('chance.unavailableReason');
    expect(panel).toContain('periodConsumeCount');
    expect(panel).toContain('paymentPending');
    expect(panel).toContain('FOCUS_RING');
    expect(panel).toContain('PaymentGateNotice');
    expect(panel).toContain('付费通道暂未开放');
    expect(panel).toContain('p97MonetizationEventsApi.state()');
    expect(panel).toContain('usePlayerStore.getState().fetchState({ silent: true })');
    expect(panel).toContain('fund.activationAvailable');
    expect(panel).toContain('state.rechargeChests');
    expect(panel).toContain('state.packgeneral');
    expect(panel).toContain('chance.claimed');
    expect(panel).not.toMatch(/Math\.random|Math\.ceil\([^)]*price/);
  });

  it('真实 state 可操作展示累充箱、GM 注入基金与限时神将礼包', () => {
    const state = fixtureState();
    const first = renderToStaticMarkup(
      <LiveOpsEventsPanel initialTab="first-recharge" initialState={state} />,
    );
    expect(first).toContain('data-testid="p97-recharge-chest-2"');
    expect(first).toContain('经验值×10000');
    expect(first).toContain('data-testid="p97-recharge-claim-2"');
    expect(isDisabledTag(buttonTag(first, 'p97-recharge-claim-2'))).toBe(false);

    const funds = renderToStaticMarkup(
      <LiveOpsEventsPanel initialTab="funds" initialState={state} />,
    );
    expect(funds).toContain('使用测试额度激活');
    expect(isDisabledTag(buttonTag(funds, 'p97-fund-activate-1'))).toBe(false);
    expect(funds).toContain('付费通道暂未开放');
    expect(isDisabledTag(buttonTag(funds, 'p97-fund-activate-2'))).toBe(true);

    const spGeneral = renderToStaticMarkup(
      <LiveOpsEventsPanel initialTab="sp-general" initialState={state} />,
    );
    expect(spGeneral).toContain('data-testid="p97-packgeneral"');
    expect(spGeneral).toContain('限时神将礼包 · 刑天');
    expect(isDisabledTag(buttonTag(spGeneral, 'p97-packgeneral-buy'))).toBe(true);
    expect(spGeneral).toContain('今日已参与');
  });

  it('限时神将与皇彩已参与档位按服务端状态禁用', () => {
    const state = fixtureState();
    const sp = renderToStaticMarkup(
      <LiveOpsEventsPanel initialTab="sp-general" initialState={state} />,
    );
    const spButtons = [...sp.matchAll(/<button[^>]*>[^<]*今日已参与[^<]*<\/button>/g)];
    expect(spButtons.length).toBeGreaterThan(0);
    expect(spButtons.every((match) => isDisabledTag(match[0]))).toBe(true);

    const lottery = renderToStaticMarkup(
      <LiveOpsEventsPanel initialTab="lottery" initialState={state} />,
    );
    const lotteryButtons = [
      ...lottery.matchAll(/<button[^>]*>[^<]*今日已参与[^<]*<\/button>/g),
    ];
    expect(lotteryButtons.length).toBeGreaterThan(0);
    expect(lotteryButtons.every((match) => isDisabledTag(match[0]))).toBe(true);
  });

  it('待支付基金、团购个人上限与元宝神将礼包严格跟随权威状态', () => {
    const state = fixtureState();
    state.funds[0] = {
      ...state.funds[0]!,
      paymentPending: true,
      pendingOrderId: 'po_pending_fund',
      activationAvailable: false,
      activationReason: '存在待支付订单，等待受信支付回调后自动激活',
    };
    state.wallet.gold = 50000;
    state.packgeneral = {
      ...state.packgeneral,
      purchaseAvailable: true,
      unavailableReason: undefined,
    };
    state.groupon = [
      {
        grouponType: 6,
        joined: true,
        selfContribution: 6,
        maxContribution: 6,
        canJoin: false,
        joinUnavailableReason: '本期个人团购助力已达上限',
        tiers: [],
      },
    ];

    const funds = renderToStaticMarkup(
      <LiveOpsEventsPanel initialTab="funds" initialState={state} />,
    );
    expect(funds).toContain('等待支付回调');
    expect(isDisabledTag(buttonTag(funds, 'p97-fund-activate-1'))).toBe(true);

    const sp = renderToStaticMarkup(
      <LiveOpsEventsPanel initialTab="sp-general" initialState={state} />,
    );
    expect(isDisabledTag(buttonTag(sp, 'p97-packgeneral-buy'))).toBe(false);
    expect(sp).toContain('购买礼包（20000 元宝）');

    const groupon = renderToStaticMarkup(
      <LiveOpsEventsPanel initialTab="groupon" initialState={state} />,
    );
    expect(groupon).toContain('个人贡献 6/6');
    expect(groupon).toContain('已达个人上限');
    expect(groupon).not.toContain('参与 +1');
  });

  it('仙缘礼册入口与 ModalHost 已接入限时运营活动面板', () => {
    const welfareHtml = renderToStaticMarkup(<WelfarePanel />);
    expect(welfareHtml).toContain('data-testid="welfare-open-p97-liveops"');
    expect(welfareHtml).toContain('运营活动');

    useUiStore.getState().openModal({
      type: 'p97-liveops',
      initialTab: 'first-recharge',
    });
    expect(useUiStore.getState().modalStack[0]).toMatchObject({
      type: 'p97-liveops',
      initialTab: 'first-recharge',
    });

    const root = path.resolve(__dirname, '..');
    const modalHost = fs.readFileSync(
      path.join(root, 'ui/overlays/ModalHost.tsx'),
      'utf8',
    );
    expect(modalHost).toContain('LiveOpsEventsPanel');
    expect(modalHost).toContain("case 'p97-liveops'");
    expect(modalHost).toContain("'p97-liveops'");
  });

  it('新增源码兼容 Android WebView Chrome 110 排版与 CSS 红线', () => {
    const root = path.resolve(__dirname, '..');
    const files = [
      path.join(root, 'ui/panels/p97/LiveOpsEventsPanel.tsx'),
      path.join(root, 'net/p97-monetization-events-api.ts'),
    ];
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source, `${file} 禁止 color-mix`).not.toContain('color-mix(');
      expect(source, `${file} 禁止 :has`).not.toContain(':has(');
      expect(source, `${file} 禁止 dvh/svh`).not.toMatch(/\d+(?:dvh|svh)/);
      expect(source, `${file} 禁止 transition-all`).not.toContain('transition-all');
      expect(source, `${file} 禁止 9/10px 字`).not.toMatch(/text-\[(?:9|10)px\]/);
      expect(source, `${file} 禁止随根字号缩放`).not.toMatch(
        /\btext-(?:xs|sm|base|lg|xl)\b/,
      );
    }
  });
});
