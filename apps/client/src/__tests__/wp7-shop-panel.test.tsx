import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeRequestId } from '../net/wp7-shop-api';
import { useUiStore } from '../stores/ui-store';
import { ResourceInfoPopover } from '../ui/hud/ResourceInfoPopover';
import { WanbaoMallPanel } from '../ui/panels/mall-v2/WanbaoMallPanel';

const PANEL_DIR = path.resolve(__dirname, '../ui/panels');

describe('万宝天阁（新商店面板）与工坊入口接线', () => {
  beforeEach(() => {
    useUiStore.setState({
      modalStack: [],
      gameplayMenuOpen: false,
      resourcePopover: null,
      toasts: [],
    });
  });

  it('WanbaoMallPanel 渲染 6 个主导航页签、回购与关闭键，且已下线旧 ShopPanel', () => {
    expect(fs.existsSync(path.join(PANEL_DIR, 'ShopPanel.tsx'))).toBe(false);
    const html = renderToStaticMarkup(
      createElement(WanbaoMallPanel, {
        initialTab: 'exchange',
        initialExchangeSubTab: 'workshop',
      }),
    );
    expect(html).toContain('data-testid="wanbao-mall-panel"');
    for (const tab of ['featured', 'privilege', 'limited', 'market', 'vault', 'exchange']) {
      expect(html).toContain(`data-testid="wanbao-mall-nav-${tab}"`);
    }
    expect(html).toContain('data-testid="wanbao-mall-buyback-btn"');
    expect(html).toContain('data-testid="wanbao-mall-close-btn"');
    expect(html).toContain('data-testid="mall-workshop-panel"');
    expect(html).toContain('data-testid="mall-cdk-redeem-form"');
    expect(html).toContain('data-testid="mall-wealth-btn"');
    expect(html).toContain('data-testid="mall-divinity-entry-btn"');
    expect(html).toContain('data-testid="mall-practice-exchange-section"');
    expect(html).toContain('data-testid="practice-exchange-panel"');
    expect(html).not.toContain('mall-god-collect-btn');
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

  it('资源说明弹层提供前往万宝天阁快捷入口', () => {
    const html = renderToStaticMarkup(
      createElement(ResourceInfoPopover, {
        resourceKey: 'gold',
        value: 1234,
        syncing: false,
        onClose: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="resource-shop-shortcut"');
    expect(html).toContain('前往万宝天阁');
  });

  it('makeRequestId 生成 ≥8 位、带前缀且不重复的幂等键', () => {
    const ids = new Set(Array.from({ length: 40 }, () => makeRequestId('shop')));
    expect(ids.size).toBe(40);
    for (const id of ids) {
      expect(id.startsWith('shop-')).toBe(true);
      expect(id.length).toBeGreaterThanOrEqual(8);
    }
  });

  it('WanbaoMallPanel 源码不使用 Chrome 111+ CSS 特性且不引用旧 god-collect / exchange/practice', () => {
    const source = fs.readFileSync(path.join(PANEL_DIR, 'mall-v2/WanbaoMallPanel.tsx'), 'utf8');
    expect(source).not.toContain('color-mix(');
    expect(source).not.toContain(':has(');
    expect(source).not.toMatch(/\b(100dvh|100dvw|svh|lvh)\b/);
    expect(source).not.toContain('godCollect');
    expect(source).not.toContain('godState');
    expect(source).not.toContain('practiceCatalog');
    expect(source).toContain("openModal({ type: 'god-list', initialTab: 'divinity' })");
    expect(source).toContain('<PracticeExchangeSection tone="scroll" />');
    expect(source).not.toContain('bg-[#141c2c]');
  });

  it('openModal({ type: "god-list", initialTab: "divinity" }) 支持直达神格采矿页签', () => {
    useUiStore.getState().openModal({ type: 'god-list', initialTab: 'divinity' });
    expect(useUiStore.getState().modalStack[0]).toMatchObject({
      type: 'god-list',
      initialTab: 'divinity',
    });
    useUiStore.getState().closeModal();
  });
});
