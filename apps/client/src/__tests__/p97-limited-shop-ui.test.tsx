import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaymentGateNotice } from '../ui/components/PaymentGateNotice';
import { TreasureCard } from '../ui/kit';
import {
  WanbaoMallPanel,
  startLimitedShopCountdown,
} from '../ui/panels/mall-v2/WanbaoMallPanel';
import { wp7QualityToItemQuality } from '../ui/panels/mall-v2/mall-v2-shared';

describe('P9.7 WP16 限时商店与支付门控 UI（已迁入万宝天阁）', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('限时商品卡（TreasureCard）展示折扣、原价、现价与限购状态', () => {
    const html = renderToStaticMarkup(
      createElement(TreasureCard, {
        testId: 'shop-limited-item-2493',
        name: '限时特惠 · 铁',
        subtitle: '铁 ×10,000,000',
        quality: wp7QualityToItemQuality(5),
        sealText: '8.9折',
        quotaLabel: '限购 1 次',
        priceLabel: '888 元宝',
        originalPriceLabel: '1,000 元宝',
        actionLabel: '888 元宝',
        disabled: false,
        onAction: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="shop-limited-item-2493"');
    expect(html).toContain('8.9折');
    expect(html).toContain('1,000 元宝');
    expect(html).toContain('888 元宝');
    expect(html).toContain('限购 1 次');
    expect(html).not.toContain('disabled=""');
  });

  it('已购买或元宝不足时按钮禁用并给出明确文案', () => {
    const purchased = renderToStaticMarkup(
      createElement(TreasureCard, {
        testId: 'shop-limited-item-2493',
        name: '限时特惠 · 铁',
        quality: wp7QualityToItemQuality(5),
        quotaLabel: '已购 1/1',
        priceLabel: '888 元宝',
        actionLabel: '本期已购',
        disabled: true,
        onAction: () => undefined,
      }),
    );
    expect(purchased).toContain('本期已购');
    expect(purchased).toContain('disabled=""');

    const poor = renderToStaticMarkup(
      createElement(TreasureCard, {
        testId: 'shop-limited-item-2493',
        name: '限时特惠 · 铁',
        quality: wp7QualityToItemQuality(5),
        quotaLabel: '限购 1 次',
        priceLabel: '888 元宝',
        actionLabel: '元宝不足',
        disabled: true,
        onAction: () => undefined,
      }),
    );
    expect(poor).toContain('元宝不足');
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

  it('限时商店 UI 不使用 Chrome 111+ CSS 特性', () => {
    const root = path.resolve(__dirname, '../..');
    for (const file of [
      'src/ui/components/PaymentGateNotice.tsx',
      'src/ui/panels/mall-v2/WanbaoMallPanel.tsx',
    ]) {
      const source = fs.readFileSync(path.join(root, file), 'utf8');
      expect(source).not.toContain('color-mix(');
      expect(source).not.toContain(':has(');
      expect(source).not.toMatch(/\b(100dvh|100dvw|svh|lvh)\b/);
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

  it('WanbaoMallPanel 限时页在倒计时到期时重载，并提供显式刷新按钮', () => {
    const html = renderToStaticMarkup(createElement(WanbaoMallPanel, { initialTab: 'limited' }));
    expect(html).toContain('data-testid="shop-tab-content-limited"');
    expect(html).toContain('data-testid="limited-shop-refresh"');
    const root = path.resolve(__dirname, '../..');
    const source = fs.readFileSync(
      path.join(root, 'src/ui/panels/mall-v2/WanbaoMallPanel.tsx'),
      'utf8',
    );
    expect(source).toMatch(
      /onExpire:\s*\(\)\s*=>\s*\{\s*void loadTabData\('limited'\);\s*\}/,
    );
    expect(source).toContain('configApi.runtime()');
    const httpSource = fs.readFileSync(path.join(root, 'src/net/http.ts'), 'utf8');
    expect(httpSource).toContain("'/config/runtime'");
  });
});
