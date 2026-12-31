// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HeroTreasureState } from '@js/shared';
import { HeroTreasurePanel } from '../ui/panels/wp13/HeroTreasurePanel';
import { usePlayerStore } from '../stores/player-store';

const mocks = vi.hoisted(() => ({
  state: vi.fn(),
  buy: vi.fn(),
}));

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../net/hero-treasure-api', () => ({
  heroTreasureApi: { state: mocks.state, buy: mocks.buy },
}));
vi.mock('../ui/panels/wp15/Wp15Shared', () => ({
  makeRequestId: (prefix = 'wp7') => `${prefix}-test`,
}));

function makeState(overrides: Partial<HeroTreasureState> = {}): HeroTreasureState {
  return {
    heroToken: 2,
    gemSlot: { used: 1, max: 16 },
    craftMatch: 3,
    serverOpenDays: 70,
    items: [
      {
        id: 1, quality: 5, gemType: 7, gemTemplate: 43, cost: 1, openTime: 3,
        param0: 7, param1: 43, treasureType: 54, unlocked: true, purchased: false,
        affordable: true, slotAvailable: true, rewardLabel: '五行归元宝石', state: 'BUYABLE',
      },
      {
        id: 2, quality: 5, gemType: 263, gemTemplate: 43, cost: 1, openTime: 4,
        param0: 263, param1: 43, treasureType: 54, unlocked: false, purchased: false,
        affordable: true, slotAvailable: true, rewardLabel: '两仪玄石', state: 'LOCKED_CRAFT',
      },
      {
        id: 3, quality: 5, gemType: 519, gemTemplate: 43, cost: 1, openTime: 5,
        param0: 519, param1: 43, treasureType: 54, unlocked: false, purchased: true,
        affordable: false, slotAvailable: true, rewardLabel: '八荒星陨石', state: 'PURCHASED',
      },
    ],
    ...overrides,
  };
}

describe('HeroTreasurePanel 真实渲染交互', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mocks.state.mockReset();
    mocks.buy.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('渲染英雄帖、槽位与商品状态；未解锁与已兑换不可点，可兑换可点', async () => {
    mocks.state.mockResolvedValueOnce(makeState());
    await act(async () => {
      root.render(<HeroTreasurePanel open onClose={() => {}} />);
    });
    expect(container.querySelector('[data-testid="hero-treasure-token-count"]')?.textContent).toBe('2'); // ref: mock heroToken=2
    expect(container.querySelector('[data-testid="hero-treasure-slot-count"]')?.textContent).toBe('1 / 16'); // ref: mock gemSlot 1/16
    const btn1 = container.querySelector('[data-testid="hero-treasure-item-1"] button') as HTMLButtonElement;
    const btn2 = container.querySelector('[data-testid="hero-treasure-item-2"] button') as HTMLButtonElement;
    const btn3 = container.querySelector('[data-testid="hero-treasure-item-3"] button') as HTMLButtonElement;
    expect(btn1.disabled).toBe(false);
    expect(btn2.disabled).toBe(true);
    expect(btn3.disabled).toBe(true);
    expect(container.querySelector('[data-testid="hero-treasure-item-2"]')?.getAttribute('data-state')).toBe('LOCKED_CRAFT');
  });

  it('点击兑换调用 buy(1, requestId) 并刷新为已购、扣减英雄帖与全局玩家快照；失败展示服务端文案', async () => {
    mocks.state.mockResolvedValueOnce(makeState());
    const fetchSpy = vi.spyOn(usePlayerStore.getState(), 'fetchState').mockResolvedValue(true);
    const afterBuy = makeState({
      heroToken: 1,
      items: [
        { ...makeState().items[0]!, purchased: true, unlocked: false, state: 'PURCHASED' },
        makeState().items[1]!,
        makeState().items[2]!,
      ],
    });
    mocks.buy.mockResolvedValueOnce({ operate: 'OK', id: 1, cost: 1, rewards: [{ type: 'CURRENCY', currencyLabel: '五行归元宝石', amount: 1 }], state: afterBuy });
    await act(async () => {
      root.render(<HeroTreasurePanel open onClose={() => {}} />);
    });
    const btn1 = container.querySelector('[data-testid="hero-treasure-item-1"] button') as HTMLButtonElement;
    await act(async () => {
      btn1.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mocks.buy).toHaveBeenCalledWith(1, 'hero_treasure_buy-test');
    expect(mocks.buy).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledWith({ silent: true }));
    fetchSpy.mockRestore();
    expect(container.querySelector('[data-testid="hero-treasure-token-count"]')?.textContent).toBe('1'); // ref: 购买后 2-1=1
    expect((container.querySelector('[data-testid="hero-treasure-item-1"] button') as HTMLButtonElement).disabled).toBe(true);
    expect(container.querySelector('[data-testid="hero-treasure-notice"]')?.textContent).toContain('五行归元宝石'); // ref: rewards.currencyLabel

    // 重新拉取一份 NO_TOKEN 商品点击，触发服务端 21067 文案
    mocks.state.mockResolvedValueOnce(makeState({
      heroToken: 0,
      items: [{ ...makeState().items[0]!, affordable: false, state: 'NO_TOKEN' }],
    }));
    const reloadBtn = container.querySelector('button[aria-label="关闭珍宝阁"]');
    expect(reloadBtn).not.toBeNull();
    await act(async () => {
      root.render(<HeroTreasurePanel open={false} onClose={() => {}} />);
    });
    await act(async () => {
      root.render(<HeroTreasurePanel open onClose={() => {}} />);
    });
    mocks.buy.mockRejectedValueOnce(new Error('所需英雄帖不足，是否前往获取')); // ref: texts#21067
    const noTokenBtn = container.querySelector('[data-testid="hero-treasure-item-1"] button') as HTMLButtonElement;
    await act(async () => {
      noTokenBtn.click();
    });
    expect(container.textContent).toContain('所需英雄帖不足，是否前往获取');
  });

  it('关闭按钮触发 onClose，open=false 不渲染弹窗', async () => {
    mocks.state.mockResolvedValue(makeState());
    const onClose = vi.fn();
    await act(async () => {
      root.render(<HeroTreasurePanel open onClose={onClose} />);
    });
    (container.querySelector('button[aria-label="关闭珍宝阁"]') as HTMLButtonElement).click();
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => {
      root.render(<HeroTreasurePanel open={false} onClose={onClose} />);
    });
    expect(container.querySelector('[data-testid="hero-treasure-modal"]')).toBeNull();
  });
});
