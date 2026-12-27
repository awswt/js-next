import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Wp10ComputedBonusSummary, Wp10EquipmentSetsResponse, Wp10TechBranchNode } from '@js/shared';
import { useUiStore } from '../stores/ui-store';
import { apiRequest } from '../net/http';
import { wp10EquipmentApi } from '../net/wp10-equipment-api';
import {
  Wp10EquipmentPanel,
  Wp10SetCard,
  Wp10TechNodeCard,
  formatWp10Percent,
  summarizeWp10Bonuses,
} from '../ui/panels/p7/Wp10EquipmentPanel';

vi.mock('../net/http', () => ({
  apiRequest: vi.fn(async (path: string, options: unknown) => ({ path, options })),
}));

const SET_FIXTURE: Wp10EquipmentSetsResponse['sets'][number] = {
  setId: 4,
  specialityId: 6004,
  name: '英雄意志',
  description: '受致命伤害保留1兵不倒',
  requiredPieces: 4,
  flatBonuses: [],
  percentageBonuses: {
    hpPct: 0,
    atkPct: 0,
    defPct: 0,
    speedPct: 0,
    critRateBonus: 0,
    critDamageBonus: 0,
    blockRateBonus: 0,
    dodgeRateBonus: 0,
    dmgBonus: 0,
    dmgReduction: 0,
    initRage: 0,
  },
  heroicWill: true,
};

const NODE_FIXTURE: Wp10TechBranchNode = {
  id: 2,
  uiId: 4,
  branch: 2,
  maxLevel: 3,
  reqLevel: 200,
  icon: 8,
  treeIds: [2],
  prerequisiteIds: [1],
  childIds: [3],
  primaryType: 'spec_attack',
  primaryParam: 4,
  cdTimeSec: 600,
  currentLevel: 1,
};

beforeEach(() => {
  useUiStore.setState({ modalStack: [], toasts: [] });
});

describe('WP10 装备/护符/法宝/科技树面板', () => {
  it('面板静态壳渲染全部页签并遵守 Android WebView 110 CSS 红线', () => {
    const html = renderToStaticMarkup(createElement(Wp10EquipmentPanel));
    expect(html).toContain('data-testid="wp10-equipment-panel"');
    for (const label of ['玄铁炼化', '套装特技', '护符神铸', '法宝', '宝石', '符石', '科技树']) {
      expect(html, label).toContain(label);
    }
    expect(html).toContain('神兵 · 护符 · 法宝 · 科技树');
    expect(html).toContain('aria-label="WP10 玩法页签"');
    expect(html).not.toContain('color-mix(');
    expect(html).not.toContain(':has(');
    expect(html).not.toMatch(/\d(dvh|svh)/);
  });

  it('英雄意志套装卡展示保底说明与穿戴进度', () => {
    const inactive = renderToStaticMarkup(
      createElement(Wp10SetCard, { set: SET_FIXTURE, equippedCount: 3, activeHeroIds: [] }),
    );
    expect(inactive).toContain('英雄意志');
    expect(inactive).toContain('已穿戴 3/4');
    expect(inactive).toContain('致命伤害保底 1 兵力（每场一次）');
    expect(inactive).not.toContain('生效武将');

    const withPct = renderToStaticMarkup(
      createElement(Wp10SetCard, {
        set: { ...SET_FIXTURE, percentageBonuses: { ...SET_FIXTURE.percentageBonuses, atkPct: 0.08 } },
        equippedCount: 4,
        activeHeroIds: ['hero_main'],
      }),
    );
    expect(withPct).toContain('攻击 +8.0%');
    expect(withPct).not.toContain('atkPct');

    const active = renderToStaticMarkup(
      createElement(Wp10SetCard, { set: SET_FIXTURE, equippedCount: 4, activeHeroIds: ['hero_main'] }),
    );
    expect(active).toContain('已穿戴 4/4');
    expect(active).toContain('生效武将：hero_main');
  });

  it('科技节点卡展示层级/前置/门槛，满级时禁用按钮', () => {
    const html = renderToStaticMarkup(
      createElement(Wp10TechNodeCard, {
        node: NODE_FIXTURE,
        busy: false,
        locked: false,
        onUp: () => undefined,
      }),
    );
    expect(html).toContain('星脉 2');
    expect(html).toContain('Lv.1/3');
    expect(html).toContain('前置：1');
    expect(html).toContain('需主公 Lv.200');
    expect(html).toContain('攻击 +4');
    expect(html).not.toContain('spec_attack');
    expect(html).toContain('研究 +1');
    expect(html).toContain('排队研究');
    expect(html).not.toContain('disabled=""');

    const maxed = renderToStaticMarkup(
      createElement(Wp10TechNodeCard, {
        node: { ...NODE_FIXTURE, currentLevel: 3 },
        busy: false,
        locked: false,
        onUp: () => undefined,
      }),
    );
    expect(maxed).toContain('已满级');
    expect(maxed).toContain('disabled=""');
  });

  it('加成摘要与百分比格式化', () => {
    expect(formatWp10Percent(0.08)).toBe('8.0%');
    const bonus: Wp10ComputedBonusSummary = {
      flatBonuses: [{ stat: 'ATK', value: 300 }],
      percentageBonuses: {
        hpPct: 0,
        atkPct: 0.08,
        defPct: 0,
        speedPct: 0,
        critRateBonus: 0.1,
        critDamageBonus: 0,
        blockRateBonus: 0,
        dodgeRateBonus: 0,
        dmgBonus: 0.02,
        dmgReduction: 0,
        initRage: 0,
      },
      activeSetIds: [4],
      specialityIds: [5001],
      heroicWill: true,
    };
    const lines = summarizeWp10Bonuses(bonus);
    expect(lines).toContain('攻击 +8.0%');
    expect(lines).toContain('暴击 +10.0%');
    expect(lines).toContain('攻击 +300');
    expect(lines).toContain('英雄意志 · 致命保底1兵');
    expect(summarizeWp10Bonuses(undefined)).toEqual([]);
  });

  it('ui-store 支持打开 wp10-equipment 模态并关闭', () => {
    const id = useUiStore.getState().openModal({ type: 'wp10-equipment' });
    expect(useUiStore.getState().modalStack.map((entry) => entry.type)).toEqual(['wp10-equipment']);
    useUiStore.getState().closeModal(id);
    expect(useUiStore.getState().modalStack).toEqual([]);

    // 去重：重复打开同一 modal 类型只保留一个
    useUiStore.getState().openModal({ type: 'wp10-equipment' });
    useUiStore.getState().openModal({ type: 'wp10-equipment' });
    expect(useUiStore.getState().modalStack.filter((entry) => entry.type === 'wp10-equipment')).toHaveLength(1);
    useUiStore.getState().closeAllModals();
  });

  it('R3-B 新端点客户端封装：路径/方法/请求体与统一 mutation 校验', async () => {
    const mock = vi.mocked(apiRequest);
    mock.mockClear();
    const calls: Array<[string, { body?: unknown; method?: string; schema?: unknown }]> = [];
    const record = async (
      run: () => Promise<unknown>,
    ): Promise<[string, { body?: unknown; method?: string; schema?: unknown }]> => {
      await run();
      const call = mock.mock.calls.at(-1);
      if (!call) throw new Error('apiRequest 未被调用');
      const entry: [string, { body?: unknown; method?: string; schema?: unknown }] = [
        call[0],
        call[1] as { body?: unknown; method?: string; schema?: unknown },
      ];
      calls.push(entry);
      return entry;
    };

    const expectCall = (entry: [string, { body?: unknown; method?: string; schema?: unknown }], path: string, body?: unknown) => {
      expect(entry[0]).toBe(path);
      expect(entry[1].method).toBe('POST');
      if (body === undefined) expect(entry[1].body).toBeUndefined();
      else expect(entry[1].body).toEqual(body);
    };

    expectCall(await record(() => wp10EquipmentApi.enchantEquipment('eq/1')), '/equipment/eq%2F1/enchant', {});
    expectCall(await record(() => wp10EquipmentApi.enchantDig('sliver')), '/enchant/dig-sliver', {});
    expectCall(await record(() => wp10EquipmentApi.enchantDig('gold')), '/enchant/dig-gold', {});
    expectCall(await record(() => wp10EquipmentApi.enchantDigGoldMany(10)), '/enchant/dig-gold-many', { times: 10 });
    expectCall(await record(() => wp10EquipmentApi.enchantDragonProtect(true)), '/enchant/dragon-protect', { protect: true });
    expectCall(await record(() => wp10EquipmentApi.enchantBuySilverPick()), '/enchant/buy-silver-pick', {});
    expectCall(await record(() => wp10EquipmentApi.amuletSwap('am 1', 'hero-1')), '/amulets/am%201/swap', { heroId: 'hero-1' });
    expectCall(await record(() => wp10EquipmentApi.artifactMaterialExchange(3)), '/artifacts/material/exchange', {
      count: 3,
    });
    expectCall(await record(() => wp10EquipmentApi.artifactMaterialExchange()), '/artifacts/material/exchange', {
      count: 1,
    });
    expectCall(await record(() => wp10EquipmentApi.artifactForge('art1')), '/artifacts/art1/forge', {});
    expectCall(await record(() => wp10EquipmentApi.synthesizeGem(4)), '/gems/synthesize', { quality: 4 });
    expectCall(await record(() => wp10EquipmentApi.exchangeRune(3)), '/runes/exchange', { runeType: 3, count: 1 });
    expectCall(await record(() => wp10EquipmentApi.exchangeRune(3, 2)), '/runes/exchange', { runeType: 3, count: 2 });
    expectCall(await record(() => wp10EquipmentApi.openRuneSlot(6)), '/runes/slots/open', { slotIndex: 6 });

    expect(calls).toHaveLength(14);
    for (const call of calls) expect(call[1].schema).toBeDefined();
  });
});
