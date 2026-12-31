// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Wp13AssaultShopStateResponse } from '@js/shared';

const { assaultShopStateMock, assaultShopBuyMock } = vi.hoisted(() => ({
  assaultShopStateMock: vi.fn(),
  assaultShopBuyMock: vi.fn(),
}));

vi.mock('../net/wp13-api', () => ({
  wp13Api: { assaultShopState: assaultShopStateMock, assaultShopBuy: assaultShopBuyMock },
}));
vi.mock('../ui/panels/wp15/Wp15Shared', () => ({
  openReportReplay: vi.fn(),
  makeRequestId: () => 'req-test-1',
}));

import { Wp13AssaultShopPanel } from '../ui/panels/wp13/Wp13AssaultShopPanel';
import { usePlayerStore } from '../stores/player-store';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const initial: Wp13AssaultShopStateResponse = {
  windowKey: '2026-12:g1',
  windowEndsAt: null,
  assaultScore: 200000,
  score: 250000,
  groups: [
    {
      quality: 4,
      items: [{
        id: 2, treasureType: 0, param0: 3003, param1: 1, costAssaultScore: 90000,
        reqLevel: 10, quality: 4, purchaseLimit: 1, bought: 0, remaining: 1,
        affordable: true, levelLocked: false, soldOut: false,
        rewardPreview: { type: 'CURRENCY', currencyId: 'hero:hero_gen_3003', amount: 1, currencyLabel: '武将3003' },
      }],
    },
    {
      quality: 5,
      items: [{
        id: 1, treasureType: 36, param0: 36, param1: 1, costAssaultScore: 150000,
        reqLevel: 10, quality: 5, purchaseLimit: 1, bought: 0, remaining: 1,
        affordable: true, levelLocked: false, soldOut: false,
        rewardPreview: { type: 'CURRENCY', currencyId: 'instance:equipment', amount: 1, currencyLabel: '装备' },
      }],
    },
  ],
};

describe('Wp13AssaultShopPanel', () => {
  const roots: Root[] = [];
  const containers: HTMLDivElement[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) act(() => root.unmount());
    for (const container of containers.splice(0)) container.remove();
    vi.restoreAllMocks();
    assaultShopStateMock.mockReset();
    assaultShopBuyMock.mockReset();
  });

  it('展示可消费积分与累计积分，默认最高品质 tab，展示购买×1/×10切换', () => {
    const html = renderToStaticMarkup(<Wp13AssaultShopPanel initialData={initial} />);
    expect(html).toContain('data-testid="assault-shop-score"');
    expect(html).toContain('200,000');
    expect(html).toContain('250,000');
    expect(html).toContain('data-testid="assault-shop-item-1"');
    expect(html).not.toContain('data-testid="assault-shop-item-2"');
    expect(html).toContain('购买×10');
  });
  it('已售罄商品显示已售罄且禁用兑换按钮', () => {
    const next: Wp13AssaultShopStateResponse = {
      ...initial,
      assaultScore: 1000,
      groups: [{ quality: 5, items: [{ ...initial.groups[1]!.items[0]!, affordable: false, remaining: 0, soldOut: true }] }],
    };
    const html = renderToStaticMarkup(<Wp13AssaultShopPanel initialData={next} />);
    expect(html).toContain('已售罄');
    expect(html).toContain('disabled');
  });

  it('购买×10 超过限购余量时禁用并展示总价', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    containers.push(container);
    const root = createRoot(container);
    roots.push(root);
    await act(async () => {
      root.render(<Wp13AssaultShopPanel initialData={initial} />);
    });
    const count10 = container.querySelector('[data-testid="assault-shop-count-10"]') as HTMLButtonElement;
    await act(async () => {
      count10.click();
    });
    const buy = container.querySelector('[data-testid="assault-shop-buy-1"]') as HTMLButtonElement;
    expect(buy.disabled).toBe(true);
    expect(container.textContent).toContain('限购不足');
    expect(container.textContent).toContain('总价 1,500,000');
  });

  it('购买成功后重拉商店并刷新玩家快照，避免新武将/货币残留旧值', async () => {
    const fetchSpy = vi.spyOn(usePlayerStore.getState(), 'fetchState').mockResolvedValue(true);
    assaultShopStateMock.mockResolvedValue(initial);
    assaultShopBuyMock.mockResolvedValue({
      operate: 'OK',
      itemId: 1,
      count: 1,
      cost: 150000,
      rewards: [],
      assaultScore: 50000,
      remaining: 0,
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    containers.push(container);
    const root = createRoot(container);
    roots.push(root);
    await act(async () => {
      root.render(<Wp13AssaultShopPanel initialData={initial} />);
    });
    const buy = container.querySelector('[data-testid="assault-shop-buy-1"]') as HTMLButtonElement;
    await act(async () => {
      buy.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(assaultShopBuyMock).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledWith({ silent: true }));
  });
});