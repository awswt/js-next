import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { P97LimitedShopItemView } from '@js/shared';
import { PaymentGateNotice } from '../ui/components/PaymentGateNotice';
import {
  LimitedShopCard,
  startLimitedShopCountdown,
} from '../ui/panels/ShopPanel';

const item: P97LimitedShopItemView = {
  itemId: 2493,
  shopLimitId: 624,
  treasureType: 16,
  param0: null,
  param1: 10_000_000,
  price: 888,
  originalPrice: 1000,
  discountPct: 11,
  quality: 5,
  name: '限时特惠 · 铁',
  description: '铁 ×10,000,000，原价 1000，限时 888 金币',
  reward: { kind: 'CURRENCY', key: 'iron', label: '铁', amount: 10_000_000 },
  available: true,
  purchased: false,
  canAfford: true,
  unavailableReason: null,
};

describe('P9.7 WP16 限时商店与支付门控 UI', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('限时商品卡展示折扣、原价、现价、品质与限购状态', () => {
    const html = renderToStaticMarkup(
      createElement(LimitedShopCard, {
        item,
        busy: false,
        onBuy: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="shop-limited-item-2493"');
    expect(html).toContain('品质 5');
    expect(html).toContain('8.9折');
    expect(html).toContain('原价 1,000');
    expect(html).toContain('888 金币');
    expect(html).toContain('限购 1 次');
    expect(html).not.toContain('disabled=""');
  });

  it('已购买、未开放或金币不足时按钮禁用并给出明确原因', () => {
    const purchased = renderToStaticMarkup(
      createElement(LimitedShopCard, {
        item: {
          ...item,
          available: false,
          purchased: true,
          unavailableReason: '本期该商品已购买',
        },
        busy: false,
        onBuy: () => undefined,
      }),
    );
    expect(purchased).toContain('本期已购买');
    expect(purchased).toContain('本期该商品已购买');
    expect(purchased).toContain('disabled=""');

    const poor = renderToStaticMarkup(
      createElement(LimitedShopCard, {
        item: { ...item, canAfford: false },
        busy: false,
        onBuy: () => undefined,
      }),
    );
    expect(poor).toContain('金币不足');
    expect(poor).toContain('disabled=""');
  });

  it('PaymentGateNotice 在关闭时展示统一说明，开启时完全隐藏', () => {
    const disabled = renderToStaticMarkup(
      createElement(PaymentGateNotice, { paymentChannelsEnabled: false }),
    );
    expect(disabled).toContain('data-testid="payment-gate-notice"');
    expect(disabled).toContain('付费通道暂未开放，当前仅支持活动预览与免费/元宝/CDK 参与');
    expect(
      renderToStaticMarkup(
        createElement(PaymentGateNotice, { paymentChannelsEnabled: true }),
      ),
    ).toBe('');
    expect(
      renderToStaticMarkup(
        createElement(PaymentGateNotice, {
          paymentChannelsEnabled: false,
          variant: 'badge',
        }),
      ),
    ).toContain('data-variant="badge"');
  });

  it('新增限时商店 UI 不使用 Chrome 111+ CSS 特性', () => {
    const root = path.resolve(__dirname, '../..');
    for (const file of [
      'src/ui/components/PaymentGateNotice.tsx',
      'src/ui/panels/ShopPanel.tsx',
    ]) {
      const source = fs.readFileSync(path.join(root, file), 'utf8');
      expect(source).not.toContain('color-mix(');
      expect(source).not.toContain(':has(');
      expect(source).not.toMatch(/\b(100dvh|100dvw|svh|lvh)\b/);
    }
  });

  it('品质与折扣徽章字号不低于 11px', () => {
    const root = path.resolve(__dirname, '../..');
    const source = fs.readFileSync(
      path.join(root, 'src/ui/panels/ShopPanel.tsx'),
      'utf8',
    );
    for (const marker of ['品质 {item.quality}', '{discountText}']) {
      const markerIndex = source.indexOf(marker);
      expect(markerIndex).toBeGreaterThan(-1);
      const tagStart = source.lastIndexOf('<span', markerIndex);
      const tagEnd = source.indexOf('>', markerIndex);
      const className = source.slice(tagStart, tagEnd).match(/className="([^"]+)"/)?.[1] ?? '';
      const fontSize = className.match(/text-\[(\d+(?:\.\d+)?)px\]/)?.[1];
      expect(Number(fontSize)).toBeGreaterThanOrEqual(11);
    }
  });

  it('倒计时归零自动刷新一次并释放定时器，失败后不会每秒重复请求', () => {
    vi.useFakeTimers();
    const ticks: number[] = [];
    const onExpire = vi.fn();
    const stop = startLimitedShopCountdown({
      serverNow: 1000,
      endsAt: 3000,
      onTick: (clock) => ticks.push(clock),
      onExpire,
    });

    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(999);
    expect(ticks).toEqual([]);
    expect(onExpire).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(ticks).toEqual([2000]);
    expect(onExpire).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(ticks).toEqual([2000, 3000]);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(5000);
    expect(ticks).toEqual([2000, 3000]);
    expect(onExpire).toHaveBeenCalledTimes(1);
    stop();
  });

  it('切换页签或卸载时可取消倒计时，零剩余窗口立即刷新且不泄漏定时器', () => {
    vi.useFakeTimers();
    const ticks: number[] = [];
    const canceledExpire = vi.fn();
    const stop = startLimitedShopCountdown({
      serverNow: 1000,
      endsAt: 5000,
      onTick: (clock) => ticks.push(clock),
      onExpire: canceledExpire,
    });
    stop();
    stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10_000);
    expect(ticks).toEqual([]);
    expect(canceledExpire).not.toHaveBeenCalled();

    const expired = vi.fn();
    const stopExpired = startLimitedShopCountdown({
      serverNow: 5000,
      endsAt: 5000,
      onTick: (clock) => ticks.push(clock),
      onExpire: expired,
    });
    expect(expired).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    stopExpired();
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('ShopPanel 在倒计时到期时重载限时页，并提供显式刷新按钮', () => {
    const root = path.resolve(__dirname, '../..');
    const source = fs.readFileSync(
      path.join(root, 'src/ui/panels/ShopPanel.tsx'),
      'utf8',
    );
    expect(source).toMatch(
      /onExpire:\s*\(\)\s*=>\s*\{\s*void loadTab\('limited'\);\s*\}/,
    );
    expect(source).toContain('data-testid="limited-shop-refresh"');
    expect(source).toContain('刷新本期');
    expect(source).toContain('configApi.runtime()');
    const httpSource = fs.readFileSync(path.join(root, 'src/net/http.ts'), 'utf8');
    expect(httpSource).toContain("'/config/runtime'");
  });
});
