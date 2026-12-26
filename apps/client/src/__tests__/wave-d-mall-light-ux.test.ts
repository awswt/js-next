import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GuestAuthRequestSchema, type MallOverviewResponse } from '@js/shared';
import { formatMonthDayTime, formatTimeOfDay } from '../lib/format';
import { MallFeaturedView } from '../ui/panels/mall-v2/MallFeaturedView';

const CLIENT_SRC = path.resolve(__dirname, '..');

function makeOverview(): MallOverviewResponse {
  return {
    serverTime: Date.now(),
    paymentChannelsEnabled: false,
    paymentDisabledReason: '付费通道暂未开放',
    wallet: {
      gold: 500,
      copper: 10000,
      spirit: 2000,
      friendship: 300,
      vipLevel: 2,
      vipGrowth: 150,
      nextVipGrowth: 300,
    },
    goods: [],
    rechargeTiers: [],
    privilegeCards: [],
  } as unknown as MallOverviewResponse;
}

describe('轨道 4（Wave D）：新商城补齐与外围体验统一', () => {
  it('formatTimeOfDay 与 formatMonthDayTime 统一采用本地时区且无异常输入崩溃', () => {
    const sample = new Date(2026, 11, 26, 9, 5, 0).getTime();
    expect(formatTimeOfDay(sample)).toBe('09:05');
    expect(formatMonthDayTime(sample)).toBe('12-26 09:05');
    expect(formatTimeOfDay(0)).toBe('—');
    expect(formatMonthDayTime(Number.NaN)).toBe('—');
  });

  it('MailModal、ChatDrawer、WelfarePanel、LiveOpsEventsPanel 均已消除 UTC 硬编码', () => {
    const targets = [
      'ui/panels/MailModal.tsx',
      'ui/panels/ChatDrawer.tsx',
      'ui/panels/WelfarePanel.tsx',
      'ui/panels/p97/LiveOpsEventsPanel.tsx',
      'ui/panels/wp14b/SocialEventsPanel.tsx',
    ];
    for (const rel of targets) {
      const content = fs.readFileSync(path.join(CLIENT_SRC, rel), 'utf8');
      expect(content, `${rel} 不应再调用 getUTC*`).not.toMatch(/getUTC(Month|Date|Hours|Minutes|FullYear)/);
      expect(content, `${rel} 不应再使用 toISOString().slice`).not.toContain('.toISOString().slice');
      expect(content, `${rel} 不应保留硬编码 UTC 后缀`).not.toContain(' UTC');
    }
  });

  it('SoonModal 已从 ModalHost 与 ui-store 中彻底下线', () => {
    const modalHost = fs.readFileSync(path.join(CLIENT_SRC, 'ui/overlays/ModalHost.tsx'), 'utf8');
    const uiStore = fs.readFileSync(path.join(CLIENT_SRC, 'stores/ui-store.ts'), 'utf8');
    expect(modalHost).not.toContain('SoonModal');
    expect(modalHost).not.toContain("case 'soon'");
    expect(uiStore).not.toContain("type: 'soon'");
  });

  it('MallFeaturedView 提供盛典 7 入口与礼令/招财直达按钮', () => {
    const html = renderToStaticMarkup(
      createElement(MallFeaturedView, {
        overview: makeOverview(),
        busyKey: null,
        onBuy: () => undefined,
        onJumpTab: () => undefined,
        onOpenFestivalTab: () => undefined,
      }),
    );
    for (const key of ['first-recharge', 'funds', 'groupon', 'consume', 'sp-general', 'lottery', 'festival', 'cdk']) {
      expect(html).toContain(`data-testid="mall-shortcut-${key}"`);
    }
  });

  it('GuestAuthRequestSchema 兼容空对象与可选自定义开局道号', () => {
    expect(GuestAuthRequestSchema.safeParse({}).success).toBe(true);
    expect(GuestAuthRequestSchema.safeParse({ name: '云城少侠' }).success).toBe(true);
    expect(GuestAuthRequestSchema.safeParse({ name: '' }).success).toBe(false);
    expect(GuestAuthRequestSchema.safeParse({ extraField: 1 }).success).toBe(false);
  });

  it('WanbaoMallPanel 使用横屏手游比例框、紧凑侧栏并严格互斥渲染行商/招财礼令/兑换', () => {
    const src = fs.readFileSync(path.join(CLIENT_SRC, 'ui/panels/mall-v2/WanbaoMallPanel.tsx'), 'utf8');
    expect(src).toContain('max-h-[min(720px,100%,56.25vw)]');
    expect(src).toContain('max-w-[1280px]');
    expect(src).toMatch(/exchangeSubTab === 'mystery'\s*\?\s*'神秘行商'\s*:\s*exchangeSubTab === 'workshop'/);
    expect(src).toContain(") : exchangeSubTab === 'workshop' ? (");
    expect(src).not.toContain('flex min-h-0 flex-1 flex-col justify-between gap-0.5');
  });
});
