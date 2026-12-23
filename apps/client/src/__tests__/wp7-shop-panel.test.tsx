import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Wp7ShopOfferView } from '@js/shared';
import { makeRequestId } from '../net/wp7-shop-api';
import { useUiStore } from '../stores/ui-store';
import { ResourceInfoPopover } from '../ui/hud/ResourceInfoPopover';
import { OfferCard, ShopPanel } from '../ui/panels/ShopPanel';

const PANEL_DIR = path.resolve(__dirname, '../ui/panels');

const baseOffer: Wp7ShopOfferView = {
  offerId: 'simple:1',
  shopType: 'simple',
  name: '铜钱 ×400000',
  description: '原版简易商店 #2 · 支付：神赐 ×200',
  rewards: [{ kind: 'COPPER', key: 'copper', label: '铜钱', amount: 400000 }],
  costOptions: [[{ kind: 'CURRENCY', key: 'ladder_gift', label: '神赐', amount: 200 }]],
  available: true,
  dailyLimit: null,
  purchasedToday: 0,
  remainingToday: null,
};

describe('Phase 9.5 WP7 坊市面板与入口接线', () => {
  beforeEach(() => {
    useUiStore.setState({
      modalStack: [],
      gameplayMenuOpen: false,
      resourcePopover: null,
      toasts: [],
    });
  });

  it('ShopPanel 渲染坊市 8 个页签与关闭键', () => {
    const html = renderToStaticMarkup(createElement(ShopPanel, { initialTab: 'workshop' }));
    expect(html).toContain('data-testid="shop-panel"');
    expect(html).toContain('坊市 · 资源工坊');
    for (const tab of ['limited', 'market', 'mystery', 'exchange', 'diamond', 'vip', 'workshop', 'back']) {
      expect(html).toContain(`data-testid="shop-tab-${tab}"`);
    }
    expect(html).toContain('data-testid="shop-close-btn"');
    expect(html).toContain('神秘商店');
    expect(html).toContain('资源工坊');
    expect(html).toContain('回购');
    expect(html).toContain('限时特惠');
  });

  it('OfferCard 展示奖励/支付/限购，未映射商品禁用并显示原因', () => {
    const availableHtml = renderToStaticMarkup(
      createElement(OfferCard, { offer: baseOffer, busy: false, onBuy: () => undefined }),
    );
    expect(availableHtml).toContain('data-testid="shop-offer-simple:1"');
    expect(availableHtml).toContain('得 铜钱 ×400,000');
    expect(availableHtml).toContain('付 神赐 ×200');
    expect(availableHtml).toContain('data-testid="shop-buy-simple:1"');
    expect(availableHtml).not.toContain('disabled=""');

    const unavailable: Wp7ShopOfferView = {
      ...baseOffer,
      offerId: 'shop:6',
      shopType: 'market',
      name: '2孔紫品护符',
      available: false,
      unavailableReason: '原版护符模板与重制版护符实例尚未对齐',
      dailyLimit: 2,
      purchasedToday: 1,
      remainingToday: 1,
    };
    const unavailableHtml = renderToStaticMarkup(
      createElement(OfferCard, { offer: unavailable, busy: false, onBuy: () => undefined }),
    );
    expect(unavailableHtml).toContain('原版护符模板与重制版护符实例尚未对齐');
    expect(unavailableHtml).toContain('今日 1/2');
    expect(unavailableHtml).toContain('暂不可购');
    expect(unavailableHtml).toContain('disabled=""');
  });

  it('openModal({ type: "shop" }) 入栈并支持 initialTab，不触发等级拒绝', () => {
    useUiStore.getState().openModal({ type: 'shop', initialTab: 'workshop' });
    const stack = useUiStore.getState().modalStack;
    expect(stack).toHaveLength(1);
    expect(stack[0]).toMatchObject({ type: 'shop', initialTab: 'workshop' });
    useUiStore.getState().closeModal();
    expect(useUiStore.getState().modalStack).toHaveLength(0);
  });

  it('openModal({ type: "shop", initialTab: "limited" }) 支持直达限时特惠', () => {
    useUiStore.getState().openModal({ type: 'shop', initialTab: 'limited' });
    expect(useUiStore.getState().modalStack[0]).toMatchObject({
      type: 'shop',
      initialTab: 'limited',
    });
    useUiStore.getState().closeModal();
  });

  it('资源说明弹层提供前往坊市快捷入口（金币/铜钱跳转招财工坊）', () => {
    const html = renderToStaticMarkup(
      createElement(ResourceInfoPopover, {
        resourceKey: 'gold',
        value: 1234,
        syncing: false,
        onClose: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="resource-shop-shortcut"');
    expect(html).toContain('前往坊市 · 招财 / 兑换');
  });

  it('makeRequestId 生成 ≥8 位、带前缀且不重复的幂等键', () => {
    const ids = new Set(Array.from({ length: 40 }, () => makeRequestId('shop')));
    expect(ids.size).toBe(40);
    for (const id of ids) {
      expect(id.startsWith('shop-')).toBe(true);
      expect(id.length).toBeGreaterThanOrEqual(8);
    }
  });

  it('ShopPanel 源码不使用 Chrome 111+ 的 CSS 特性（WebView 110 红线）', () => {
    const source = fs.readFileSync(path.join(PANEL_DIR, 'ShopPanel.tsx'), 'utf8');
    expect(source).not.toContain('color-mix(');
    expect(source).not.toContain(':has(');
    expect(source).not.toMatch(/\b(100dvh|100dvw|svh|lvh)\b/);
  });
});
