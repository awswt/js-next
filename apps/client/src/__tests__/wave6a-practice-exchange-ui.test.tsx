import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type PracticeExchangeActionResponse,
  type PracticeExchangeStateResponse,
} from '@js/shared';
import { practiceExchangeApi } from '../net/practice-exchange-api';
import { useUiStore } from '../stores/ui-store';
import { GrowthPanel } from '../ui/panels/GrowthPanel';
import {
  PracticeExchangeView,
  formatExchangeResultTitle,
  resolveDisabledReason,
} from '../ui/panels/practice/PracticeExchangeSection';

const STATE: PracticeExchangeStateResponse = {
  practice: 1200,
  experience: 8000,
  level: 90,
  expTimes: 2,
  goldTimes: 1,
  moneyTimes: 3,
  expGoldLimit: 10,
  moneyLimit: 20,
  expRemaining: 7,
  goldRemaining: 7,
  copperRemaining: 17,
  nextExpCost: 300,
  nextGoldCost: 40,
  nextMoneyCost: 600,
  basePractice: 500,
  basePracticeGold: 650,
  moneyPractice: 120,
  ratePct: 110,
};

const RESULT_EXP: PracticeExchangeActionResponse = {
  kind: 'exp',
  expCost: 300,
  goldCost: 0,
  moneyCost: 0,
  cri: 2,
  basePractice: 500,
  practiceGained: 1000,
  expTimes: 3,
  goldTimes: 1,
  moneyTimes: 3,
  expLimit: 10,
  moneyLimit: 20,
  practice: 2200,
};

const RESULT_GOLD: PracticeExchangeActionResponse = {
  kind: 'gold',
  expCost: 300,
  goldCost: 40,
  moneyCost: 0,
  cri: 1,
  basePractice: 650,
  practiceGained: 975,
  expTimes: 2,
  goldTimes: 2,
  moneyTimes: 3,
  expLimit: 10,
  moneyLimit: 20,
  practice: 2175,
};

const RESULT_COPPER: PracticeExchangeActionResponse = {
  kind: 'copper',
  expCost: 0,
  goldCost: 0,
  moneyCost: 600,
  cri: 0,
  basePractice: 120,
  practiceGained: 120,
  expTimes: 2,
  goldTimes: 1,
  moneyTimes: 4,
  expLimit: 10,
  moneyLimit: 20,
  practice: 1320,
};

function renderView(
  state: PracticeExchangeStateResponse | null,
  overrides: {
    lastResult?: PracticeExchangeActionResponse | null;
    goldBalance?: number;
    copperBalance?: number;
    busyKind?: 'exp' | 'gold' | 'copper' | null;
    loading?: boolean;
    error?: string | null;
  } = {},
): string {
  return renderToStaticMarkup(
    <PracticeExchangeView
      state={state}
      lastResult={overrides.lastResult ?? null}
      goldBalance={overrides.goldBalance ?? 200}
      copperBalance={overrides.copperBalance ?? 50_000}
      busyKind={overrides.busyKind ?? null}
      loading={overrides.loading ?? false}
      error={overrides.error ?? null}
    />,
  );
}

describe('T6A-2 修为兑换前端：三档消耗、共享次数、禁用原因与暴击横幅', () => {
  beforeEach(() => {
    useUiStore.setState({ modalStack: [], toasts: [], gameplayMenuOpen: false, worldChatOpen: false });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('纯展示视图展示修为余额、三档消耗、费率、共享与铜钱次数及暴击概率', () => {
    const html = renderView(STATE, { goldBalance: 200, copperBalance: 50_000 });
    expect(html).toContain('data-testid="practice-exchange-panel"');
    expect(html).toContain('当前修为');
    expect(html).toContain('1,200');
    expect(html).toContain('Lv.90');
    expect(html).toContain('110%');
    expect(html).toContain('共享剩余次数');
    expect(html).toContain('7/10');
    expect(html).toContain('3/20（剩余 17）');
    expect(html).toContain('固定收益修为');
    expect(html).toContain('70% 1倍 / 20% 1.5倍 / 10% 2倍');
    expect(html).toContain('经验与元宝共享每日 10 次');
    expect(html).toContain('铜钱兑换无暴击');
    // 三档消耗：经验 300、元宝 40（与经验同扣）、铜钱 600
    expect(html).toContain('消耗经验');
    expect(html).toContain('同时消耗元宝');
    expect(html).toContain('消耗铜钱');
    expect(html).toContain('>300<');
    expect(html).toContain('>40<');
    expect(html).toContain('>600<');
    // 资源充足时三个兑换按钮均可用
    expect(html).not.toMatch(/<button[^>]*\sdisabled=""/);
  });

  it('未达 Lv.60 显示解锁预告且三档按钮均禁用；铜钱档标注 Lv.88 解锁', () => {
    const locked: PracticeExchangeStateResponse = {
      ...STATE,
      practice: 0,
      level: 50,
      expTimes: 0,
      goldTimes: 0,
      moneyTimes: 0,
      expRemaining: 10,
      goldRemaining: 10,
      copperRemaining: 20,
      nextExpCost: null,
      nextGoldCost: null,
      nextMoneyCost: null,
      basePractice: 0,
      basePracticeGold: 0,
      moneyPractice: 0,
      ratePct: null,
    };
    const html = renderView(locked, { goldBalance: 500, copperBalance: 100_000 });
    expect(html).toContain('Lv.60 开放修为兑换');
    expect(html).toContain('Lv.88 开放铜钱兑换');
    expect(html).toContain('Lv.60 解锁');
    expect(html).toContain('Lv.88 解锁');
    expect(html.match(/<button[^>]*\sdisabled=""/g)).toHaveLength(3);
    expect(resolveDisabledReason('exp', locked, 500, 100_000)).toBe('Lv.60 解锁');
    expect(resolveDisabledReason('gold', locked, 500, 100_000)).toBe('Lv.60 解锁');
    expect(resolveDisabledReason('copper', locked, 500, 100_000)).toBe('Lv.88 解锁');
  });

  it('共享 10 次耗尽时经验/元宝禁用并提示，铜钱兑换仍可用', () => {
    const exhausted: PracticeExchangeStateResponse = {
      ...STATE,
      expTimes: 7,
      goldTimes: 3,
      expRemaining: 0,
      goldRemaining: 0,
      nextExpCost: null,
      nextGoldCost: null,
      ratePct: null,
      nextMoneyCost: 600,
    };
    const html = renderView(exhausted);
    expect(html.match(/今日共享 10 次已用完/g)).toHaveLength(2);
    expect(html.match(/<button[^>]*\sdisabled=""/g)).toHaveLength(2);
    expect(resolveDisabledReason('exp', exhausted, 200, 50_000)).toBe('今日共享 10 次已用完');
    expect(resolveDisabledReason('gold', exhausted, 200, 50_000)).toBe('今日共享 10 次已用完');
    expect(resolveDisabledReason('copper', exhausted, 200, 50_000)).toBeNull();
  });

  it('经验、元宝、铜钱任一不足时显示对应禁用原因', () => {
    const poor: PracticeExchangeStateResponse = { ...STATE, experience: 100, nextMoneyCost: 600 };
    const html = renderView(poor, { goldBalance: 10, copperBalance: 50 });
    expect(html.match(/经验不足（需 300，当前 100）/g)).toHaveLength(2);
    expect(html).toContain('铜钱不足（需 600，当前 50）');
    expect(html.match(/<button[^>]*\sdisabled=""/g)).toHaveLength(3);
    const goldPoorHtml = renderView({ ...poor, experience: 8000 }, {
      goldBalance: 10,
      copperBalance: 50,
    });
    expect(goldPoorHtml).toContain('元宝不足（需 40，当前 10）');
    expect(resolveDisabledReason('exp', poor, 10, 50)).toContain('经验不足');
    expect(resolveDisabledReason('gold', poor, 10, 50)).toContain('经验不足');
    expect(resolveDisabledReason('gold', { ...poor, experience: 8000 }, 10, 50)).toContain('元宝不足');
    expect(resolveDisabledReason('copper', poor, 10, 50)).toContain('铜钱不足');
    expect(resolveDisabledReason('copper', { ...poor, copperRemaining: 0 }, 10, 50_000)).toBe(
      '今日 20 次已用完',
    );
  });

  it('结果横幅按 kind 与 cri 展示 2倍暴击 / 1.5倍暴击 / 铜钱兑换成功与扣费、次数', () => {
    expect(formatExchangeResultTitle(RESULT_EXP)).toBe('2倍暴击！');
    expect(formatExchangeResultTitle(RESULT_GOLD)).toBe('1.5倍暴击！');
    expect(formatExchangeResultTitle(RESULT_COPPER)).toBe('铜钱兑换成功');
    expect(formatExchangeResultTitle({ ...RESULT_EXP, cri: 0 })).toBe('兑换成功');

    const expHtml = renderView(STATE, { lastResult: RESULT_EXP });
    expect(expHtml).toContain('data-testid="practice-exchange-result"');
    expect(expHtml).toContain('2倍暴击！');
    expect(expHtml).toContain('本次扣费：经验 300');
    expect(expHtml).toContain('获得修为 +1,000');
    expect(expHtml).toContain('经验 3 次 · 元宝 1 次 / 共享 10 次；铜钱 3 次 / 20 次');

    const goldHtml = renderView(STATE, { lastResult: RESULT_GOLD });
    expect(goldHtml).toContain('1.5倍暴击！');
    expect(goldHtml).toContain('本次扣费：经验 300 + 元宝 40');
    expect(goldHtml).toContain('获得修为 +975');

    const copperHtml = renderView(STATE, { lastResult: RESULT_COPPER });
    expect(copperHtml).toContain('铜钱兑换成功');
    expect(copperHtml).toContain('本次扣费：铜钱 600');
    expect(copperHtml).toContain('获得修为 +120');
    expect(copperHtml).toContain('经验 2 次 · 元宝 1 次 / 共享 10 次；铜钱 4 次 / 20 次');
  });

  it('API 客户端按 /api/v1 契约读取 state 并 POST 三档兑换', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/v1/practice-exchange/state' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(STATE), { status: 200 });
      }
      if (url === '/api/v1/practice-exchange/gold' && init?.method === 'POST') {
        return new Response(JSON.stringify(RESULT_GOLD), { status: 200 });
      }
      if (url === '/api/v1/practice-exchange/copper' && init?.method === 'POST') {
        return new Response(JSON.stringify(RESULT_COPPER), { status: 200 });
      }
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: '未知路由' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(practiceExchangeApi.getState()).resolves.toEqual(STATE);
    await expect(practiceExchangeApi.exchange('gold')).resolves.toEqual(RESULT_GOLD);
    await expect(practiceExchangeApi.exchange('copper')).resolves.toEqual(RESULT_COPPER);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({ times: 1 }));
  });

  it('GrowthPanel 新增修为兑换页签但不改变默认激活 tab 与既有页签门控', () => {
    const defaultHtml = renderToStaticMarkup(<GrowthPanel playerLevel={1} />);
    expect(defaultHtml).toContain('星灵星座');
    expect(defaultHtml).toContain('修为兑换');
    expect(defaultHtml).not.toContain('兵书·升阶·星盘');
    expect(defaultHtml).not.toContain('data-testid="practice-exchange-panel"');

    const exchangeHtml = renderToStaticMarkup(
      <GrowthPanel initialTab="practice-exchange" playerLevel={90} />,
    );
    expect(exchangeHtml).toContain('data-testid="practice-exchange-panel"');
    expect(exchangeHtml).toContain('正在读取修为兑换状态…');
    expect(exchangeHtml).not.toContain('Lv.30 解锁');

    const source = fs.readFileSync(
      path.resolve(__dirname, '../ui/panels/GrowthPanel.tsx'),
      'utf8',
    );
    expect(source).toContain("{ key: 'practice-exchange', label: '修为兑换' }");
    expect(source).toContain('<PracticeExchangeSection />');
  });

  it('新增源码遵守 Android WebView Chrome 110 与 UI 红线', () => {
    const root = path.resolve(__dirname, '..');
    const files = [
      path.join(root, 'net/practice-exchange-api.ts'),
      path.join(root, 'ui/panels/practice/PracticeExchangeSection.tsx'),
    ];
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source, `${file} 禁止 color-mix()`).not.toMatch(/color-mix\s*\(/i);
      expect(source, `${file} 禁止 :has(`).not.toContain(':has(');
      expect(source, `${file} 禁止 dvh/svh`).not.toMatch(/\d+(?:dvh|svh)/);
      expect(source, `${file} 禁止 transition-all`).not.toContain('transition-all');
      expect(source, `${file} 禁止蚂蚁字`).not.toMatch(/text-\[(?:9|10)px\]/);
      expect(source, `${file} 禁止随根字号缩放`).not.toMatch(/\btext-(?:xs|sm|base|lg|xl)\b/);
      expect(source, `${file} 禁止 P5Card/P5Shell`).not.toMatch(/P5(?:Card|Shell)/);
      expect(source, `${file} 禁止 table`).not.toMatch(/<table\b/i);
    }
  });
});
