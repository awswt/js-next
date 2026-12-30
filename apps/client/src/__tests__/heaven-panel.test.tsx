import { createElement } from 'react';
import { renderToReadableStream, renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { HeavenLayerView, HeavenView, Wave6bHeavenStateResponse } from '@js/shared';
import { apiRequest } from '../net/http';
import { heavenApi } from '../net/heaven-api';
import { HeavenExpeditionBoard, type HeavenExpeditionBoardProps } from '../ui/panels/p7/HeavenExpeditionPanel';
import { ModalHost } from '../ui/overlays/ModalHost';
import { useUiStore } from '../stores/ui-store';

vi.mock('../net/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../net/http')>();
  return {
    ...actual,
    apiRequest: vi.fn(async () => ({})),
  };
});

const BASE_NOW = Date.UTC(2026, 11, 28, 8, 0, 0);
const NEXT_MIDNIGHT = Date.UTC(2026, 11, 29, 0, 0, 0);
const H1_CAMPAIGNS = [25, 26, 31, 32, 33, 34, 35, 36, 37, 38];
const H2_CAMPAIGNS = [39, 40, 41];

type LayerState = 'cleared' | 'current' | 'locked' | 'open';

function makeLayer(heavenId: number, level: number, campaignId: number, state: LayerState): HeavenLayerView {
  return {
    level,
    campaignId,
    name: `${heavenId === 1 ? '无限幻境' : '无限幻境·试炼'}·第${level}层`,
    recommendedLevel: heavenId === 1 ? 22 + (level - 1) * 3 : 10 + (level - 1) * 3,
    enemies: [
      { heroId: 'hero_gen_76', level: 22, slot: 4, star: 2 },
      { heroId: 'hero_gen_66', level: 22, slot: 0, star: 1 },
      { heroId: 'hero_gen_67', level: 22, slot: 1, star: 1 },
    ],
    rewards: [
      { type: 'COPPER', amount: 4000 + 2000 * level },
      { type: 'SPIRIT', amount: 60 + 20 * level },
      { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 1 + (level % 3) },
    ],
    cleared: state === 'cleared',
    unlocked: state !== 'locked',
    canChallenge: state === 'current' || state === 'open',
  };
}

interface HeavenFixture {
  unlocked: boolean;
  started: boolean;
  finished?: boolean;
  cleared?: number[];
  nextRefreshAt?: number;
  resettable?: boolean;
}

function makeHeaven(heavenId: number, fixture: HeavenFixture): HeavenView {
  const layerCount = heavenId === 1 ? 10 : 3;
  const campaigns = heavenId === 1 ? H1_CAMPAIGNS : H2_CAMPAIGNS;
  const cleared = fixture.cleared ?? [];
  const layers = Array.from({ length: layerCount }, (_, index) => {
    const level = index + 1;
    let state: LayerState = 'locked';
    if (fixture.finished) {
      state = 'cleared';
    } else if (cleared.includes(level)) {
      state = 'cleared';
    } else if (fixture.unlocked && fixture.started && level === cleared.length + 1) {
      state = 'current';
    }
    return makeLayer(heavenId, level, campaigns[index] ?? 25, state);
  });
  return {
    id: heavenId,
    name: heavenId === 1 ? '无限幻境' : '无限幻境·试炼',
    unlockLevel: heavenId === 1 ? 20 : 1,
    campaignCount: layerCount,
    goldResetCost: heavenId === 1 ? 50 : 20,
    unlocked: fixture.unlocked,
    started: fixture.started,
    finished: fixture.finished ?? false,
    currentLayer: fixture.finished ? layerCount : fixture.started ? cleared.length + 1 : 0,
    clearedLayers: cleared,
    layerCount,
    nextRefreshAt: fixture.started ? (fixture.nextRefreshAt ?? NEXT_MIDNIGHT) : 0,
    resettable: fixture.resettable ?? false,
    layers,
  };
}

function renderBoard(overrides: Partial<HeavenExpeditionBoardProps> & { state: Wave6bHeavenStateResponse }) {
  const props: HeavenExpeditionBoardProps = {
    activeHeavenId: 1,
    busyKey: null,
    onSelectHeaven: () => {},
    onStart: () => {},
    onBattle: () => {},
    onReset: () => {},
    ...overrides,
  };
  return renderToStaticMarkup(createElement(HeavenExpeditionBoard, props));
}

function buttonTag(html: string, testId: string): string {
  return html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';
}

function isDisabled(html: string, testId: string): boolean {
  const tag = buttonTag(html, testId);
  expect(tag, `未找到按钮 ${testId}`).not.toBe('');
  return /\sdisabled=""/.test(tag);
}

describe('天界征战 / 无限幻境面板（T6B-8）', () => {
  it('Lv.1 游客视角：无限幻境锁定并提示 Lv.20 解锁，10 层节点全部锁定且无开战入口', () => {
    const state: Wave6bHeavenStateResponse = {
      serverTime: BASE_NOW,
      resetHourUtc: 0,
      heavens: [
        makeHeaven(1, { unlocked: false, started: false }),
        makeHeaven(2, { unlocked: true, started: false }),
      ],
    };
    const html = renderBoard({ state, activeHeavenId: 1 });
    expect(html).toContain('data-testid="heaven-expedition-panel"');
    expect(html).toContain('data-testid="heaven-tab-1"');
    expect(html).toContain('data-testid="heaven-tab-2"');
    expect(html).toContain('需要主公 Lv.20 解锁');
    expect(html).toContain('data-testid="heaven-locked-1"');
    expect(html).toContain('无限幻境 需要主公达到 Lv.20 解锁（共 10 层）');
    for (let level = 1; level <= 10; level += 1) {
      expect(html).toContain(`data-testid="heaven-layer-1-${level}" data-state="locked"`);
    }
    expect(html).toContain('data-testid="heaven-layer-1-10"');
    expect(html).not.toContain('data-testid="heaven-start-1"');
    expect(html).not.toContain('data-testid="heaven-battle-1"');
    expect(html).not.toContain('data-testid="heaven-current-1"');
    expect(html).toContain('每日 <span class="tabular text-[#5ec4b6]">00:00 UTC</span> 重置');
  });

  it('Lv.1 游客视角：试炼已解锁未开启 → 展示 3 层节点与「开启天界征战」按钮，无开战按钮', () => {
    const state: Wave6bHeavenStateResponse = {
      serverTime: BASE_NOW,
      resetHourUtc: 0,
      heavens: [
        makeHeaven(1, { unlocked: false, started: false }),
        makeHeaven(2, { unlocked: true, started: false }),
      ],
    };
    const html = renderBoard({ state, activeHeavenId: 2 });
    expect(html).toContain('无限幻境·试炼');
    expect(html).toContain('data-testid="heaven-start-2"');
    expect(html).toContain('开启天界征战');
    expect(html).toContain('data-testid="heaven-layer-2-1" data-state="locked"');
    expect(html).toContain('data-testid="heaven-layer-2-3" data-state="locked"');
    expect(html).not.toContain('data-testid="heaven-layer-2-4"');
    expect(html).not.toContain('data-testid="heaven-battle-2"');
    expect(html).not.toContain('data-testid="heaven-current-2"');
    expect(html).not.toContain('data-testid="heaven-reset-gold-2"');
    expect(isDisabled(html, 'heaven-start-2')).toBe(false);
  });

  it('试炼进行中：已清层 cleared / 当前层 current / 后续层 locked，展示守军与首通掉落，一键开战可用', () => {
    const state: Wave6bHeavenStateResponse = {
      serverTime: BASE_NOW,
      resetHourUtc: 0,
      heavens: [
        makeHeaven(1, { unlocked: false, started: false }),
        makeHeaven(2, { unlocked: true, started: true, cleared: [1], resettable: true }),
      ],
    };
    const html = renderBoard({ state, activeHeavenId: 2 });
    expect(html).toContain('进度');
    expect(html).toContain('>1/3<');
    expect(html).toContain('下次 00:00 UTC');
    expect(html).toContain('data-testid="heaven-layer-2-1" data-state="cleared"');
    expect(html).toContain('data-testid="heaven-layer-2-2" data-state="current"');
    expect(html).toContain('data-testid="heaven-layer-2-3" data-state="locked"');
    expect(html).toContain('aria-current="step"');
    expect(html).toContain('data-testid="heaven-current-2"');
    expect(html).toContain('当前挑战 · 第 2 层');
    expect(html).toContain('无限幻境·试炼·第2层');
    expect(html).toContain('守军 3 位');
    expect(html).toContain('队长');
    expect(html).toContain('首通掉落');
    expect(html).toMatch(/首通掉落[\s\S]{0,400}铜钱/);
    expect(isDisabled(html, 'heaven-battle-2')).toBe(false);
    expect(isDisabled(html, 'heaven-layer-2-2')).toBe(false);
    expect(html).toContain('data-testid="heaven-layer-2-1"');
    expect(html).toContain('data-testid="heaven-reset-daily-2"');
    expect(isDisabled(html, 'heaven-reset-gold-2')).toBe(false);
    expect(html).toContain('元宝重置 · 20 元宝');
    expect(html).not.toContain('data-testid="heaven-start-2"');
    // 已清层与后续锁定层节点不可点击
    expect(isDisabled(html, 'heaven-layer-2-1')).toBe(true);
    expect(isDisabled(html, 'heaven-layer-2-3')).toBe(true);
  });

  it('通关态：结算提示 + 无当前挑战卡片；无进度时元宝重置禁用，有进度可重置时启用', () => {
    const finishedUnresettable: Wave6bHeavenStateResponse = {
      serverTime: BASE_NOW,
      resetHourUtc: 0,
      heavens: [
        makeHeaven(1, { unlocked: false, started: false }),
        makeHeaven(2, { unlocked: true, started: true, finished: true, cleared: [1, 2, 3], resettable: false }),
      ],
    };
    const html = renderBoard({ state: finishedUnresettable, activeHeavenId: 2 });
    expect(html).toContain('data-testid="heaven-finished-2"');
    expect(html).toContain('已通关全部');
    expect(html).not.toContain('data-testid="heaven-current-2"');
    expect(html).not.toContain('data-testid="heaven-battle-2"');
    expect(isDisabled(html, 'heaven-reset-gold-2')).toBe(true);

    const finishedResettable: Wave6bHeavenStateResponse = {
      ...finishedUnresettable,
      heavens: [
        finishedUnresettable.heavens[0] as HeavenView,
        makeHeaven(2, { unlocked: true, started: true, finished: true, cleared: [1, 2, 3], resettable: true }),
      ],
    };
    const html2 = renderBoard({ state: finishedResettable, activeHeavenId: 2 });
    expect(isDisabled(html2, 'heaven-reset-gold-2')).toBe(false);
  });

  it('无限幻境 10 层节点图（Lv.20 解锁后）与 busy 状态：按钮禁用并显示战斗中', () => {
    const state: Wave6bHeavenStateResponse = {
      serverTime: BASE_NOW,
      resetHourUtc: 0,
      heavens: [
        makeHeaven(1, { unlocked: true, started: true, cleared: [], resettable: false }),
        makeHeaven(2, { unlocked: true, started: false }),
      ],
    };
    const html = renderBoard({ state, activeHeavenId: 1, busyKey: 'battle:1:1' });
    expect(html).toContain('data-testid="heaven-layer-1-10" data-state="locked"');
    expect(html).toContain('data-testid="heaven-layer-1-1" data-state="current"');
    expect(html).toMatch(/关卡 #<span class="tabular">25<\/span>/);
    expect(html).toContain('战斗中…');
    expect(isDisabled(html, 'heaven-battle-1')).toBe(true);
    expect(isDisabled(html, 'heaven-layer-1-1')).toBe(true);
    expect(isDisabled(html, 'heaven-reset-gold-1')).toBe(true);
    expect(buttonTag(html, 'heaven-tab-2')).not.toBe('');
    // 元宝重置按钮标题字段存在（未开启任何进度时不可点击）
    expect(html).toContain('data-testid="heaven-reset-gold-1"');
  });
});

describe('heaven-api 客户端（T6B-8）', () => {
  it('按 /heaven/* 路由与 POST 方法调用 apiRequest，并透传对应 Schema', async () => {
    const mocked = vi.mocked(apiRequest);
    mocked.mockClear();
    await heavenApi.getState();
    await heavenApi.start(2);
    await heavenApi.battle(1, { layer: 3 });
    await heavenApi.reset(2, 'gold');

    expect(mocked).toHaveBeenCalledTimes(4);
    const calls = mocked.mock.calls;
    expect(calls[0]?.[0]).toBe('/heaven/state');
    expect(calls[0]?.[1]).toMatchObject({ silentError: true });

    expect(calls[1]?.[0]).toBe('/heaven/2/start');
    expect(calls[1]?.[1]).toMatchObject({ method: 'POST', body: {}, silentError: true });

    expect(calls[2]?.[0]).toBe('/heaven/1/battle');
    expect(calls[2]?.[1]).toMatchObject({ method: 'POST', body: { layer: 3 }, silentError: true });

    expect(calls[3]?.[0]).toBe('/heaven/2/reset');
    expect(calls[3]?.[1]).toMatchObject({ method: 'POST', body: { mode: 'gold' }, silentError: true });
  });
});

describe('ModalHost 独立全屏弹窗外壳回归（天界征战 / 试炼迷宫 / 外传战役）', () => {
  async function renderHost(): Promise<string> {
    Object.assign(useUiStore.getInitialState(), useUiStore.getState());
    const stream = await renderToReadableStream(<ModalHost />);
    await stream.allReady;
    return new Response(stream).text();
  }

  it.each([
    { type: 'heaven-expedition' as const, title: '天界征战 · 无限幻境', panelTestId: 'heaven-expedition-panel' },
    { type: 'trial-maze' as const, title: '试炼迷宫', panelTestId: 'trial-maze-panel' },
    { type: 'anecdote' as const, title: '外传战役', panelTestId: 'anecdote-panel' },
  ])('打开 $type 时包裹不透明 StageShell 底壳、提供关闭按钮并渲染面板内容', async ({ type, title, panelTestId }) => {
    const ui = useUiStore.getState();
    ui.closeAllModals();
    ui.openModal({ type });
    try {
      const html = await renderHost();
      expect(html).toContain(`aria-label="${title}"`);
      expect(html).toContain(`aria-label="关闭${title}"`);
      expect(html).toContain('rgba(10,16,28,0.95)');
      expect(html).toContain(`data-testid="${panelTestId}"`);
    } finally {
      ui.closeAllModals();
      Object.assign(useUiStore.getInitialState(), useUiStore.getState());
    }
  });
});
