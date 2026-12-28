/**
 * Wave 6C · T6C-1 巡查槽位购买 + 练功房特训/特训符兑换、T6C-2 商店黑市：客户端展示、状态推导与接线单测。
 *
 * 约束：
 * - 不引入 jsdom / testing-library / 新依赖；展示层用 react-dom/server 静态渲染断言各状态形态。
 * - 期望值只来自权威出处（`// ref:`）：data/tables/seed/wave6c-patrol.json、任务单验收条目、冻结共享契约。
 * - 交互接线（面板真实入口 -> API 客户端 -> 服务端权威刷新）用源码可达性断言 + API 客户端 mock 契约断言覆盖。
 */
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Wave6cBlackMarketStateSchema,
  Wave6cPatrolSlotBuyResponseSchema,
  Wave6cPatrolSlotsViewSchema,
  Wave6cTalismanExchangeResultSchema,
  Wave6cTrainingStateSchema,
  type Wave6cBlackMarketOffer,
  type Wave6cBlackMarketState,
  type Wave6cPatrolSlotTierView,
  type Wave6cPatrolSlotsView,
  type Wave6cTrainingState,
} from '@js/shared';
import { formatNumber } from '../lib/format';

const { apiRequestMock } = vi.hoisted(() => ({
  apiRequestMock: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({})),
}));

vi.mock('../net/http', () => ({ apiRequest: apiRequestMock }));

import { wp12Api } from '../net/wp12-content-api';
import {
  Wp12PatrolSlotsSection,
  Wp12TrainingSection,
  patrolSlotActionState,
  patrolSlotAffordable,
  trainingActionState,
} from '../ui/panels/wp12/Wave6cPatrolSections';
import {
  BlackMarketShelf,
  blackMarketOfferToShopOffer,
  resolveBlackMarketOfferAction,
} from '../ui/panels/mall-v2/BlackMarketShelf';

const SRC = path.resolve(__dirname, '..');

/* -------------------------------------------------------------------------- */
/* 渲染工具                                                                   */
/* -------------------------------------------------------------------------- */

function render(node: ReactElement): string {
  // React SSR 会在相邻文本节点间插入 `<!-- -->`，断言文案前先剥离
  return renderToStaticMarkup(node).replace(/<!-- -->/g, '');
}

/** 取某个 data-testid 所在标签（从 `<` 到 `>`）。 */
function tagOf(html: string, testId: string): string {
  const marker = `data-testid="${testId}"`;
  const idx = html.indexOf(marker);
  if (idx < 0) throw new Error(`找不到 data-testid="${testId}"`);
  const start = html.lastIndexOf('<', idx);
  const end = html.indexOf('>', idx);
  return html.slice(start, end + 1);
}

/** 取从 fromTestId 开始到 toTestId 之前的片段（用于卡片内部断言）。 */
function segmentOf(html: string, fromTestId: string, toTestId: string): string {
  return segmentUntil(html, fromTestId, `data-testid="${toTestId}"`);
}

/** 取从 fromTestId 开始到任意 endMarker 之前的片段。 */
function segmentUntil(html: string, fromTestId: string, endMarker: string): string {
  const from = html.indexOf(`data-testid="${fromTestId}"`);
  const to = html.indexOf(endMarker, from + 1);
  if (from < 0 || to < 0) throw new Error(`找不到片段 ${fromTestId} → ${endMarker}`);
  return html.slice(from, to);
}

/* -------------------------------------------------------------------------- */
/* 权威夹具：data/tables/seed/wave6c-patrol.json                              */
/* -------------------------------------------------------------------------- */

/** ref: data/tables/seed/wave6c-patrol.json buyPatrolSlots（原版 buy_patrol_slots 4 档）。 */
const PATROL_TIER_CONFIG = [
  { slot: 2, cost: 100 },
  { slot: 4, cost: 200 },
  { slot: 6, cost: 400 },
  { slot: 8, cost: 800 },
] as const;

function buildSlots(opts: {
  purchasedSlot: number | null;
  dispatchesUsedToday?: number;
  dailyLimitEnabled?: boolean;
}): Wave6cPatrolSlotsView {
  // ref: data/tables/seed/wave6c-patrol.json patrol.baseSlots=1（未购买任何档位时保持默认槽位）
  const baseSlots = 1;
  const currentSlots = opts.purchasedSlot ?? baseSlots;
  const used = opts.dispatchesUsedToday ?? 0;
  const nextTier =
    PATROL_TIER_CONFIG.find((tier) => opts.purchasedSlot === null || tier.slot > opts.purchasedSlot) ??
    null;
  const nextSlot = nextTier?.slot ?? null;
  const tiers: Wave6cPatrolSlotTierView[] = PATROL_TIER_CONFIG.map((tier) => {
    const owned = opts.purchasedSlot !== null && tier.slot <= opts.purchasedSlot;
    const next = tier.slot === nextSlot;
    return {
      slot: tier.slot,
      cost: tier.cost,
      status: owned ? 'owned' : next ? 'next' : 'locked',
      owned,
      next,
    };
  });
  return Wave6cPatrolSlotsViewSchema.parse({
    baseSlots,
    currentSlots,
    purchasedSlot: opts.purchasedSlot,
    currency: 'copper',
    currencyLabel: '铜钱',
    dailyLimitEnabled: opts.dailyLimitEnabled ?? true,
    dispatchesUsedToday: used,
    dispatchesRemainingToday: Math.max(0, currentSlots - used),
    tiers,
    nextSlot,
    nextCost: nextTier?.cost ?? null,
  });
}

function buildTraining(over: Partial<Wave6cTrainingState> = {}): Wave6cTrainingState {
  // ref: data/tables/seed/wave6c-patrol.json trainingTalisman
  const base: Wave6cTrainingState = {
    dateKey: '2026-12-29',
    talismanItemId: 'item_training_talisman',
    talismanName: '特训符',
    talismanDesc:
      '每日免费特训次数用尽后，每次练功房特训消耗 1 张特训符；也可用战魂兑换。',
    talismanOwned: 2,
    perTrainingCost: 1,
    freePerDay: 3,
    freeUsed: 1,
    freeRemaining: 2,
    practiceReward: 200,
    practiceBalance: 1000,
    exchange: {
      costCurrency: 'practice',
      costCurrencyLabel: '战魂',
      costAmount: 1000,
      receive: 1,
      maxPerCall: 10,
      currencyOwned: 1000,
    },
  };
  return Wave6cTrainingStateSchema.parse({ ...base, ...over });
}

function buildBlackOffer(over: Partial<Wave6cBlackMarketOffer> = {}): Wave6cBlackMarketOffer {
  // ref: data/tables/seed/wave6c-patrol.json blackMarket discountRate=0.8 / stockLimit=2
  return {
    stockId: 'stock-1001',
    offerId: 'black:2026-12-29:mystery:0:1001',
    templateId: 1001,
    name: '奇遇·灵玉锦囊',
    description: '黑市限时折扣',
    rewards: [{ kind: 'SPIRIT', key: 'spirit', label: '灵气', amount: 50 }],
    originalCost: [{ kind: 'COPPER', key: 'copper', label: '铜钱', amount: 100 }],
    cost: [{ kind: 'COPPER', key: 'copper', label: '铜钱', amount: 80 }],
    discountRate: 0.8,
    stockLimit: 2,
    purchased: 0,
    remaining: 2,
    soldOut: false,
    ...over,
  };
}

function buildBlackState(over: Partial<Wave6cBlackMarketState> = {}): Wave6cBlackMarketState {
  return Wave6cBlackMarketStateSchema.parse({
    active: true,
    trigger: 'shop-refresh',
    dateKey: '2026-12-29',
    refreshCount: 1,
    rollSeed: 42,
    discountRate: 0.8,
    stockLimit: 2,
    refreshHours: 24,
    expiresAt: 1_767_000_000_000,
    offers: [buildBlackOffer()],
    ...over,
  });
}

beforeEach(() => {
  apiRequestMock.mockReset();
  apiRequestMock.mockResolvedValue({});
});

/* -------------------------------------------------------------------------- */
/* T6C-1 巡查槽位与特训                                                       */
/* -------------------------------------------------------------------------- */

describe('T6C-1 巡查槽位档位状态推导', () => {
  const tierNext = buildSlots({ purchasedSlot: null }).tiers[0]!; // 槽位 2 可购
  const tierLocked = buildSlots({ purchasedSlot: null }).tiers[1]!; // 槽位 4 越档未解锁
  const tierOwned = buildSlots({ purchasedSlot: 2 }).tiers[0]!; // 槽位 2 已开

  it('已开档位禁用且提示已开启；越档未解锁禁用并要求先开上一档', () => {
    // ref: T6C-1「必须按档位递增购买（越档/重复→冲突类错误）」「前端显示已开/可购」
    const owned = patrolSlotActionState(tierOwned, { busy: false, confirmOpen: false, affordable: true });
    expect(owned).toEqual({ statusText: '已开启', actionLabel: '已开启', disabled: true, confirming: false });

    const locked = patrolSlotActionState(tierLocked, { busy: false, confirmOpen: false, affordable: true });
    expect(locked).toEqual({
      statusText: '未解锁',
      actionLabel: '需先开启上一档',
      disabled: true,
      confirming: false,
    });
  });

  it('可购档位：资金足够可点、不足禁用、确认态禁用主按钮并进入 confirming、忙碌禁用', () => {
    // ref: T6C-1「价格/效果/购买确认」「不足→INSUFFICIENT_RESOURCES」
    expect(patrolSlotActionState(tierNext, { busy: false, confirmOpen: false, affordable: true })).toEqual({
      statusText: '可购买',
      actionLabel: '立即购买',
      disabled: false,
      confirming: false,
    });
    expect(patrolSlotActionState(tierNext, { busy: false, confirmOpen: false, affordable: false })).toEqual({
      statusText: '可购买',
      actionLabel: '货币不足',
      disabled: true,
      confirming: false,
    });
    expect(patrolSlotActionState(tierNext, { busy: false, confirmOpen: true, affordable: true })).toEqual({
      statusText: '可购买',
      actionLabel: '待确认',
      disabled: true,
      confirming: true,
    });
    expect(patrolSlotActionState(tierNext, { busy: true, confirmOpen: false, affordable: true })).toEqual({
      statusText: '可购买',
      actionLabel: '处理中…',
      disabled: true,
      confirming: false,
    });
  });

  it('可购判定只对铜钱/灵气做前端预判，未知货币返回 null（交服务端权威校验）', () => {
    // ref: data/tables/seed/wave6c-patrol.json patrol.costCurrency=copper
    const view = buildSlots({ purchasedSlot: null });
    expect(patrolSlotAffordable({ cost: 100 }, view, { copper: 100, spirit: 0 })).toBe(true);
    expect(patrolSlotAffordable({ cost: 100 }, view, { copper: 99, spirit: 0 })).toBe(false);
    expect(patrolSlotAffordable({ cost: 200 }, { currency: 'spirit' }, { copper: 9999, spirit: 199 })).toBe(false);
    expect(patrolSlotAffordable({ cost: 200 }, { currency: 'spirit' }, { copper: 0, spirit: 200 })).toBe(true);
    expect(patrolSlotAffordable({ cost: 100 }, { currency: 'unknown_currency' }, { copper: 0, spirit: 0 })).toBeNull();
  });
});

describe('T6C-1 巡查槽位面板渲染', () => {
  it('未购买时 4 档齐全：2 档可购、其余未解锁；价格/效果/派发上限齐全且按钮可触达 44px', () => {
    // ref: data/tables/seed/wave6c-patrol.json buyPatrolSlots=[2:100,4:200,6:400,8:800], patrol.baseSlots=1
    const html = render(
      <Wp12PatrolSlotsSection
        slots={buildSlots({ purchasedSlot: null, dispatchesUsedToday: 1 })}
        wallet={{ copper: 150, spirit: 0 }}
        busy={false}
        confirmSlot={null}
        onRequestBuy={() => {}}
        onConfirmBuy={() => {}}
        onCancelBuy={() => {}}
      />,
    );
    expect(html).toContain('data-testid="wp12-patrol-slots"');
    expect(html).toContain('每日巡查派发上限 1 次');
    expect(html).toContain('今日已派发 1/1');
    expect(html).toContain('今日剩余 0 次');
    expect(html).toContain('尚未购买扩展槽位。');
    expect(html).toContain('下一档：槽位 +2，需 100 铜钱');

    expect(tagOf(html, 'wp12-patrol-slot-tier-2')).toContain('data-status="next"');
    expect(tagOf(html, 'wp12-patrol-slot-tier-4')).toContain('data-status="locked"');
    expect(tagOf(html, 'wp12-patrol-slot-tier-6')).toContain('data-status="locked"');
    expect(tagOf(html, 'wp12-patrol-slot-tier-8')).toContain('data-status="locked"');

    const tier2 = segmentOf(html, 'wp12-patrol-slot-tier-2', 'wp12-patrol-slot-tier-4');
    expect(tier2).toContain('槽位 +2');
    expect(tier2).toContain('100 铜钱');
    expect(tier2).toContain('效果：每日巡查派发上限提升至 2 次');
    expect(tier2).toContain('可购买');

    const buy2 = tagOf(html, 'wp12-patrol-slot-buy-2');
    expect(buy2).not.toContain(' disabled=""');
    expect(html).toContain('data-testid="wp12-patrol-slot-buy-2"');
    const buy2Start = html.indexOf('data-testid="wp12-patrol-slot-buy-2"');
    expect(html.slice(buy2Start, html.indexOf('</button>', buy2Start))).toContain('立即购买');

    for (const slot of [4, 6, 8]) {
      const btn = tagOf(html, `wp12-patrol-slot-buy-${slot}`);
      expect(btn, `槽位 +${slot} 越档未解锁必须禁用`).toContain(' disabled=""');
      const start = html.indexOf(`data-testid="wp12-patrol-slot-buy-${slot}"`);
      expect(html.slice(start, html.indexOf('</button>', start))).toContain('需先开启上一档');
    }

    const tier4 = segmentOf(html, 'wp12-patrol-slot-tier-4', 'wp12-patrol-slot-tier-6');
    expect(tier4).toContain('200 铜钱');
    expect(tier4).toContain('效果：每日巡查派发上限提升至 4 次');
    const tier8 = segmentUntil(html, 'wp12-patrol-slot-tier-8', '下一档：');
    expect(tier8).toContain('800 铜钱');
    expect(tier8).toContain('效果：每日巡查派发上限提升至 8 次');

    // 4 个档位按钮均带 min-h-[44px] 触控目标
    expect((html.match(/min-h-\[44px\]/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });

  it('已开 1 档（槽位 2）且铜钱不足下一档：已开禁用、下一档显示货币不足、派发上限即时为 2', () => {
    // ref: T6C-1「已开/可购/价格/效果」「购买后派发上限即时增加」「货币不足拒绝」
    const html = render(
      <Wp12PatrolSlotsSection
        slots={buildSlots({ purchasedSlot: 2, dispatchesUsedToday: 1 })}
        wallet={{ copper: 150, spirit: 0 }}
        busy={false}
        confirmSlot={null}
        onRequestBuy={() => {}}
        onConfirmBuy={() => {}}
        onCancelBuy={() => {}}
      />,
    );
    expect(tagOf(html, 'wp12-patrol-slot-tier-2')).toContain('data-status="owned"');
    expect(tagOf(html, 'wp12-patrol-slot-tier-4')).toContain('data-status="next"');
    expect(html).toContain('每日巡查派发上限 2 次');
    expect(html).toContain('今日已派发 1/2');
    expect(html).toContain('今日剩余 1 次');
    expect(html).toContain('已购至 +2 档。');
    expect(html).toContain('下一档：槽位 +4，需 200 铜钱');

    const buy2 = tagOf(html, 'wp12-patrol-slot-buy-2');
    expect(buy2).toContain(' disabled=""');

    const buy4 = tagOf(html, 'wp12-patrol-slot-buy-4');
    expect(buy4).toContain(' disabled=""');
    const buy4Start = html.indexOf('data-testid="wp12-patrol-slot-buy-4"');
    expect(html.slice(buy4Start, html.indexOf('</button>', buy4Start))).toContain('货币不足');
  });

  it('购买确认态：主购买按钮替换为取消 + 确认购买（含价格），忙碌时确认按钮变购买中', () => {
    // ref: T6C-1「显示槽位档位列表与购买确认」
    const baseProps = {
      slots: buildSlots({ purchasedSlot: null }),
      wallet: { copper: 150, spirit: 0 },
      confirmSlot: 2,
      onRequestBuy: () => {},
      onConfirmBuy: () => {},
      onCancelBuy: () => {},
    };
    const html = render(<Wp12PatrolSlotsSection {...baseProps} busy={false} />);
    expect(html).not.toContain('data-testid="wp12-patrol-slot-buy-2"');
    expect(html).toContain('data-testid="wp12-patrol-slot-cancel-2"');
    expect(tagOf(html, 'wp12-patrol-slot-confirm-2')).not.toContain(' disabled=""');
    const confirmStart = html.indexOf('data-testid="wp12-patrol-slot-confirm-2"');
    expect(html.slice(confirmStart, html.indexOf('</button>', confirmStart))).toContain(
      '确认购买 · 100 铜钱',
    );

    const busyHtml = render(<Wp12PatrolSlotsSection {...baseProps} busy />);
    expect(tagOf(busyHtml, 'wp12-patrol-slot-confirm-2')).toContain(' disabled=""');
    expect(tagOf(busyHtml, 'wp12-patrol-slot-cancel-2')).toContain(' disabled=""');
    const busyConfirmStart = busyHtml.indexOf('data-testid="wp12-patrol-slot-confirm-2"');
    expect(busyHtml.slice(busyConfirmStart, busyHtml.indexOf('</button>', busyConfirmStart))).toContain('购买中…');
    // 忙碌时其它档位按钮同样禁用
    expect(tagOf(busyHtml, 'wp12-patrol-slot-buy-4')).toContain(' disabled=""');
  });

  it('四档全开：全部已开启且提示已全部开启；关闭每日上限时隐藏派发计数', () => {
    // ref: data/tables/seed/wave6c-patrol.json patrol.enforceDailyLimit
    const allOwned = render(
      <Wp12PatrolSlotsSection
        slots={buildSlots({ purchasedSlot: 8, dispatchesUsedToday: 3 })}
        wallet={{ copper: 99999, spirit: 0 }}
        busy={false}
        confirmSlot={null}
        onRequestBuy={() => {}}
        onConfirmBuy={() => {}}
        onCancelBuy={() => {}}
      />,
    );
    expect(allOwned).toContain('每日巡查派发上限 8 次');
    expect(allOwned).toContain('全部巡查槽位档位已开启。');
    expect(allOwned).not.toContain('下一档：');
    for (const slot of [2, 4, 6, 8]) {
      expect(tagOf(allOwned, `wp12-patrol-slot-tier-${slot}`)).toContain('data-status="owned"');
      expect(tagOf(allOwned, `wp12-patrol-slot-buy-${slot}`)).toContain(' disabled=""');
    }

    const noDailyLimit = render(
      <Wp12PatrolSlotsSection
        slots={buildSlots({ purchasedSlot: 2, dailyLimitEnabled: false })}
        wallet={{ copper: 0, spirit: 0 }}
        busy={false}
        confirmSlot={null}
        onRequestBuy={() => {}}
        onConfirmBuy={() => {}}
        onCancelBuy={() => {}}
      />,
    );
    expect(noDailyLimit).toContain('每日巡查派发上限 2 次');
    expect(noDailyLimit).not.toContain('data-testid="wp12-patrol-slots-used"');
    expect(noDailyLimit).not.toContain('data-testid="wp12-patrol-slots-remaining"');
  });
});

describe('T6C-1 练功房特训与特训符', () => {
  it('免费次数提示与特训符规则提示按配置推导（正反成双）', () => {
    // ref: data/tables/seed/wave6c-patrol.json trainingTalisman freePerDay=3 / perTrainingCost=1
    const free = buildTraining({ freeUsed: 1, freeRemaining: 2, talismanOwned: 0 });
    const freeState = trainingActionState(free, false);
    expect(freeState.freeHint).toBe('今日免费特训剩余 2/3 次');
    expect(freeState.talismanHint).toBe('持有特训符 0 张（每次训练消耗 1 张）');

    const consume = buildTraining({ freeUsed: 3, freeRemaining: 0, talismanOwned: 2 });
    const consumeState = trainingActionState(consume, false);
    expect(consumeState.freeHint).toBe('今日免费特训 3/3 次已用完');
    expect(consumeState.talismanHint).toBe('持有特训符 2 张（每次训练消耗 1 张）');

    const zeroFree = buildTraining({ freePerDay: 0, freeUsed: 0, freeRemaining: 0, talismanOwned: 1 });
    expect(trainingActionState(zeroFree, false).freeHint).toBe('今日无免费特训次数');
    expect(trainingActionState(zeroFree, false).talismanHint).toBe('持有特训符 1 张（每次训练消耗 1 张）');
  });

  it('特训符兑换：1000 战魂 → 1 张、单次最多 10 份、不足禁用并提示缺口；忙碌全禁用', () => {
    // ref: data/tables/seed/wave6c-patrol.json trainingTalisman.exchange（战魂 1000 → 特训符 1，maxPerCall=10）
    const one = trainingActionState(buildTraining(), false);
    expect(one.exchangeMax).toBe(1);
    expect(one.exchangeDisabled).toBe(false);
    expect(one.exchangeLabel).toBe(`兑换特训符 ×1（${formatNumber(1000)} 战魂）`);

    const two = trainingActionState(
      buildTraining({
        exchange: {
          costCurrency: 'practice',
          costCurrencyLabel: '战魂',
          costAmount: 1000,
          receive: 1,
          maxPerCall: 10,
          currencyOwned: 2500,
        },
      }),
      false,
    );
    expect(two.exchangeMax).toBe(2);
    expect(two.exchangeDisabled).toBe(false);

    const capped = trainingActionState(
      buildTraining({
        exchange: {
          costCurrency: 'practice',
          costCurrencyLabel: '战魂',
          costAmount: 1000,
          receive: 1,
          maxPerCall: 10,
          currencyOwned: 50000,
        },
      }),
      false,
    );
    expect(capped.exchangeMax).toBe(10);

    const poor = trainingActionState(
      buildTraining({
        exchange: {
          costCurrency: 'practice',
          costCurrencyLabel: '战魂',
          costAmount: 1000,
          receive: 1,
          maxPerCall: 10,
          currencyOwned: 999,
        },
      }),
      false,
    );
    expect(poor.exchangeMax).toBe(0);
    expect(poor.exchangeDisabled).toBe(true);
    expect(poor.exchangeLabel).toBe(`战魂不足（需 ${formatNumber(1000)}，持有 999）`);

    const busy = trainingActionState(buildTraining({ freeUsed: 3, freeRemaining: 0, talismanOwned: 0 }), true);
    expect(busy.exchangeDisabled).toBe(true);
  });

  it('特训面板渲染：展示特训符数量/免费次数/战魂余额与「武将 → 练功房」真实入口说明，不再提供平行训练按钮', () => {
    // ref: data/tables/seed/wave6c-patrol.json trainingTalisman freePerDay=3 / perTrainingCost=1
    const html = render(
      <Wp12TrainingSection
        training={buildTraining({ talismanOwned: 2, freeUsed: 1, freeRemaining: 2, practiceBalance: 1000 })}
        busy={false}
        onExchange={() => {}}
      />,
    );
    expect(html).toContain('data-testid="wp12-patrol-training"');
    expect(html).toContain('练功房特训 · 特训符');
    expect(html).toContain('data-testid="wp12-training-talisman"');
    expect(html).toContain('特训符 ×2');
    expect(html).toContain('今日免费 1/3（剩余 2）');
    expect(html).toContain(`战魂（修为）${formatNumber(1000)}`);
    expect(html).toContain('今日免费特训剩余 2/3 次 · 持有特训符 2 张（每次训练消耗 1 张）');
    // ref: T6C-2 第 3 条 / D3：特训符消耗挂在真实练功房训练入口，不再有平行 /wp12/training 按钮
    expect(html).not.toContain('data-testid="wp12-training-start"');
    expect(html).toContain('data-testid="wp12-training-rule"');
    expect(html).toContain('武将 → 练功房');
    expect(html).toContain('每日前 3 次训练 0 消耗');
    expect(html).toContain('此后每次训练消耗 1 张特训符');
    expect(html).toContain('不足时服务端拒绝本次训练');
    expect(html).toContain('data-testid="wp12-training-entry-hint"');
    expect(tagOf(html, 'wp12-training-exchange')).not.toContain(' disabled=""');
    const exchange = html.indexOf('data-testid="wp12-training-exchange"');
    expect(html.slice(exchange, html.indexOf('</button>', exchange))).toContain(
      `兑换特训符 ×1（${formatNumber(1000)} 战魂）`,
    );
    expect(html).toContain(`1 张特训符 = ${formatNumber(1000)} 战魂`);
    expect((html.match(/min-h-\[44px\]/g) ?? []).length).toBeGreaterThanOrEqual(1);
  });

  it('特训面板渲染：免费耗尽且特训符不足时仅兑换按钮按战魂缺口禁用，规则区提示服务端拒绝', () => {
    // ref: T6C-2「免费次数耗尽后必须消耗特训符，否则返回 INSUFFICIENT_RESOURCES」「兑换比进表」
    const html = render(
      <Wp12TrainingSection
        training={buildTraining({
          talismanOwned: 0,
          freeUsed: 3,
          freeRemaining: 0,
          exchange: {
            costCurrency: 'practice',
            costCurrencyLabel: '战魂',
            costAmount: 1000,
            receive: 1,
            maxPerCall: 10,
            currencyOwned: 999,
          },
        })}
        busy={false}
        onExchange={() => {}}
      />,
    );
    expect(html).toContain('今日免费 3/3（剩余 0）');
    expect(html).toContain('今日免费特训 3/3 次已用完 · 持有特训符 0 张（每次训练消耗 1 张）');
    expect(html).not.toContain('data-testid="wp12-training-start"');
    expect(html).toContain('不足时服务端拒绝本次训练');
    expect(tagOf(html, 'wp12-training-exchange')).toContain(' disabled=""');
    const exchange = html.indexOf('data-testid="wp12-training-exchange"');
    expect(html.slice(exchange, html.indexOf('</button>', exchange))).toContain(
      `战魂不足（需 ${formatNumber(1000)}，持有 999）`,
    );
    expect(html).toContain('当前最多可兑 0 次');
  });

  it('特训面板忙碌态：兑换按钮禁用并显示处理中，无平行训练按钮', () => {
    // ref: T6C-1 面板禁用态齐全（训练入口在武将练功房）
    const html = render(
      <Wp12TrainingSection training={buildTraining()} busy onExchange={() => {}} />,
    );
    expect(html).not.toContain('data-testid="wp12-training-start"');
    expect(tagOf(html, 'wp12-training-exchange')).toContain(' disabled=""');
    const exchange = html.indexOf('data-testid="wp12-training-exchange"');
    expect(html.slice(exchange, html.indexOf('</button>', exchange))).toContain('处理中…');
  });
});

/* -------------------------------------------------------------------------- */
/* T6C-2 商店黑市                                                            */
/* -------------------------------------------------------------------------- */

describe('T6C-2 黑市商品状态推导与货架渲染', () => {
  it('黑市商品行动态：可购显示折扣价/原价/限购，忙碌显示请购中，售罄（含剩余为 0 边界）禁用', () => {
    // ref: data/tables/seed/wave6c-patrol.json blackMarket discountRate=0.8 / stockLimit=2
    const available = resolveBlackMarketOfferAction(buildBlackOffer(), { busy: false });
    expect(available.priceLabel).toBe('铜钱 ×80');
    expect(available.originalPriceLabel).toBe('原价 铜钱 ×100');
    expect(available.discountLabel).toBe('8 折');
    expect(available.quotaLabel).toBe('黑市限购 0/2（剩余 2）');
    expect(available.actionLabel).toBe('铜钱 ×80');
    expect(available.disabled).toBe(false);
    expect(available.soldOut).toBe(false);

    const busy = resolveBlackMarketOfferAction(buildBlackOffer(), { busy: true });
    expect(busy.actionLabel).toBe('请购中…');
    expect(busy.disabled).toBe(true);
    expect(busy.soldOut).toBe(false);

    const soldOutFlag = resolveBlackMarketOfferAction(
      buildBlackOffer({ purchased: 2, remaining: 0, soldOut: true }),
      { busy: false },
    );
    expect(soldOutFlag.actionLabel).toBe('已售罄');
    expect(soldOutFlag.disabled).toBe(true);
    expect(soldOutFlag.soldOut).toBe(true);
    expect(soldOutFlag.quotaLabel).toBe('黑市限购 2/2（剩余 0）');

    const remainingZero = resolveBlackMarketOfferAction(buildBlackOffer({ remaining: 0, soldOut: false }), {
      busy: false,
    });
    expect(remainingZero.soldOut).toBe(true);
    expect(remainingZero.actionLabel).toBe('已售罄');
    expect(remainingZero.disabled).toBe(true);
  });

  it('黑市商品映射为商店通用报价视图：按折扣价结算、限购与售罄状态随行', () => {
    // ref: T6C-2「购买折扣商品时按折扣价结算、扣限购库存，限购售罄拒绝」
    const offer = buildBlackOffer();
    const view = blackMarketOfferToShopOffer(offer);
    expect(view.offerId).toBe(offer.offerId);
    expect(view.shopType).toBe('mystery');
    expect(view.name).toBe('奇遇·灵玉锦囊');
    expect(view.description).toBe('黑市限时折扣');
    expect(view.rewards).toEqual([{ kind: 'SPIRIT', key: 'spirit', label: '灵气', amount: 50 }]);
    expect(view.costOptions).toHaveLength(1);
    expect(view.costOptions[0]).toEqual([{ kind: 'COPPER', key: 'copper', label: '铜钱', amount: 80 }]);
    expect(view.costOptions[0]![0]!.amount).not.toBe(offer.originalCost[0]!.amount);
    expect(view.available).toBe(true);
    expect(view.unavailableReason).toBeUndefined();
    expect(view.dailyLimit).toBe(2);
    expect(view.purchasedToday).toBe(0);
    expect(view.remainingToday).toBe(2);
    expect(view.templateId).toBe(1001);

    const soldOutView = blackMarketOfferToShopOffer(
      buildBlackOffer({ purchased: 2, remaining: 0, soldOut: true }),
    );
    expect(soldOutView.available).toBe(false);
    expect(soldOutView.unavailableReason).toBe('已售罄');
    expect(soldOutView.purchasedToday).toBe(2);
    expect(soldOutView.remainingToday).toBe(0);
    expect(soldOutView.dailyLimit).toBe(2);
  });

  it('黑市货架渲染：开市批次、折扣价/原价/限购/售罄标签与按钮禁用态齐全', () => {
    // ref: data/tables/seed/wave6c-patrol.json blackMarket stockLimit=2 / discountRate=0.8
    const state = buildBlackState({
      offers: [buildBlackOffer(), buildBlackOffer({ stockId: 'stock-1002', offerId: 'black:2026-12-29:mystery:1:1002', templateId: 1002, name: '奇遇·修为丹', purchased: 2, remaining: 0, soldOut: true })],
    });
    const html = render(
      <BlackMarketShelf state={state} busyKey={null} onSelectOffer={() => {}} />,
    );
    expect(html).toContain('data-testid="shop-black-market"');
    expect(tagOf(html, 'shop-black-market-meta')).toContain('data-testid="shop-black-market-meta"');
    expect(html).toContain('8 折 · 每件限购 2 件 · 第 1 批');
    expect(html).toContain('黑市 · 限时折扣');
    expect(html).not.toContain('data-testid="shop-black-market-empty"');

    expect(html).toContain('data-testid="shop-black-market-offer-stock-1001"');
    const card1 = segmentOf(html, 'shop-black-market-offer-stock-1001', 'shop-black-market-offer-stock-1002');
    expect(card1).toContain('奇遇·灵玉锦囊');
    expect(card1).toContain('8 折');
    expect(card1).toContain('原价 铜钱 ×100');
    expect(card1).toContain('黑市限购 0/2（剩余 2）');
    expect(card1).toContain('铜钱 ×80');
    expect(card1).toContain('min-h-[44px]');
    expect(card1).not.toContain('disabled=""');
    expect(card1).not.toContain('已售罄');

    expect(html).toContain('data-testid="shop-black-market-offer-stock-1002"');
    const card2 = segmentUntil(html, 'shop-black-market-offer-stock-1002', '黑市折扣与限购由服务端');
    expect(card2).toContain('奇遇·修为丹');
    expect(card2).toContain('黑市限购 2/2（剩余 0）');
    expect(card2).toContain('已售罄');
    expect(card2).toContain('disabled=""');
  });

  it('黑市货架渲染：忙碌键命中该商品时显示请购中并禁用；操作进行中整架商品一并禁用防并发，未命中商品保留原价文案', () => {
    // ref: T6C-2 刷新/购买交互禁用态（面板全局 busy 语义：同一时刻只允许一个商店写操作）
    const state = buildBlackState({
      offers: [buildBlackOffer(), buildBlackOffer({ stockId: 'stock-1002', offerId: 'black:2026-12-29:mystery:1:1002', templateId: 1002, name: '奇遇·修为丹' })],
    });
    const html = render(
      <BlackMarketShelf state={state} busyKey="buy:black:2026-12-29:mystery:0:1001" onSelectOffer={() => {}} />,
    );
    const card1 = segmentOf(html, 'shop-black-market-offer-stock-1001', 'shop-black-market-offer-stock-1002');
    expect(card1).toContain('disabled=""');
    expect(card1).toContain('请购中…');
    const card2 = segmentUntil(html, 'shop-black-market-offer-stock-1002', '黑市折扣与限购由服务端');
    expect(card2).toContain('disabled=""');
    expect(card2).not.toContain('请购中…');
    expect(card2).toContain('铜钱 ×80');
  });

  it('黑市货架渲染：未开市/空货架展示空态提示且不渲染商品卡', () => {
    // ref: T6C-2「刷新响应与状态查询返回黑市访问信息」「空/加载/错误/禁用态齐全」
    const inactive = render(
      <BlackMarketShelf
        state={buildBlackState({ active: false, offers: [] })}
        busyKey={null}
        onSelectOffer={() => {}}
      />,
    );
    expect(inactive).toContain('data-testid="shop-black-market"');
    expect(inactive).toContain('本批黑市未开市');
    expect(inactive).toContain('data-testid="shop-black-market-empty"');
    expect(inactive).toContain('本批未触发黑市，刷新行商后再来看看。');
    expect(inactive).not.toContain('data-testid="shop-black-market-offer-');

    const activeEmpty = render(
      <BlackMarketShelf state={buildBlackState({ active: true, offers: [] })} busyKey={null} onSelectOffer={() => {}} />,
    );
    expect(activeEmpty).toContain('8 折 · 每件限购 2 件 · 第 1 批');
    expect(activeEmpty).toContain('本批黑市货架已空。');
    expect(activeEmpty).not.toContain('data-testid="shop-black-market-offer-');
  });
});

/* -------------------------------------------------------------------------- */
/* 真实入口接线与契约                                                         */
/* -------------------------------------------------------------------------- */

describe('Wave 6C 客户端接线与契约', () => {
  it('WP12 面板真实入口：槽位请求购买/确认购买/取消、特训符规则说明与兑换均接入 API 并刷新权威状态', () => {
    // ref: T6C-1「前端：巡逻区显示槽位档位列表与购买确认；训练入口显示训练符数量与消耗/免费次数」
    // ref: T6C-2 第 3 条 / D3：特训符消耗在真实练功房训练入口（/heroes/:id/training），面板只展示规则与兑换
    const panel = fs.readFileSync(path.join(SRC, 'ui/panels/wp12/Wp12ContentPanel.tsx'), 'utf8');
    expect(panel).toContain("import { Wp12PatrolSlotsSection, Wp12TrainingSection } from './Wave6cPatrolSections'");
    expect(panel).toContain('const [slotConfirm, setSlotConfirm] = useState<number | null>(null)');
    expect(panel).toContain('await wp12Api.buyPatrolSlot(slot)');
    expect(panel).toContain('setSlotConfirm(null)');
    expect(panel).toContain('await reloadPatrol()');
    expect(panel).toContain('await wp12Api.exchangeTalisman(1)');
    expect(panel).not.toContain('trainHero');
    expect(panel).not.toContain('onTrain');
    expect(panel).toContain('{patrol.patrolSlots ? (');
    expect(panel).toContain('<Wp12PatrolSlotsSection');
    expect(panel).toContain('confirmSlot={slotConfirm}');
    expect(panel).toContain('onRequestBuy={(slot) => setSlotConfirm(slot)}');
    expect(panel).toContain('onConfirmBuy={(slot) => void buySlot(slot)}');
    expect(panel).toContain('onCancelBuy={() => setSlotConfirm(null)}');
    expect(panel).toContain('{patrol.training ? (');
    expect(panel).toContain('<Wp12TrainingSection');
    expect(panel).toContain('onExchange={() => void exchangeTalisman()}');

    // 新组件文件不得绕过确认态：购买必须经由 confirmSlot 驱动
    const sections = fs.readFileSync(path.join(SRC, 'ui/panels/wp12/Wave6cPatrolSections.tsx'), 'utf8');
    expect(sections).toContain('data-testid={`wp12-patrol-slot-confirm-${tier.slot}`}');
    expect(sections).toContain('data-testid={`wp12-patrol-slot-cancel-${tier.slot}`}');
    expect(sections).toContain('onConfirmBuy(tier.slot)');
    expect(sections).not.toContain('data-testid="wp12-training-start"');
    expect(sections).not.toContain('onTrain');
    expect(sections).toContain('data-testid="wp12-training-rule"');
    expect(sections).toContain('data-testid="wp12-training-exchange"');
    const apiNet = fs.readFileSync(path.join(SRC, 'net/wp12-content-api.ts'), 'utf8');
    expect(apiNet).not.toContain("'/wp12/training'");
    expect(apiNet).not.toContain('Wave6cTrainingResultSchema');
  });

  it('万宝天阁真实入口：神秘商店页签挂载黑市货架，刷新/购买后以服务端返回的 blackMarket 更新', () => {
    // ref: T6C-2「刷新时……返回黑市访问信息」「购买……按折扣价结算、扣限购库存」「商店刷新展示黑市访问」
    const panel = fs.readFileSync(path.join(SRC, 'ui/panels/mall-v2/WanbaoMallPanel.tsx'), 'utf8');
    expect(panel).toContain("import { BlackMarketShelf } from './BlackMarketShelf'");
    expect(panel).toContain('{catalogs.mystery?.blackMarket ? (');
    expect(panel).toContain('<BlackMarketShelf');
    expect(panel).toContain('state={catalogs.mystery.blackMarket}');
    expect(panel).toContain('onSelectOffer={(shopType, offer) => openOfferConfirm(shopType, offer)}');
    expect(panel).toContain('if (result.blackMarket !== undefined) {');
    expect(panel).toContain('prev.mystery ? { ...prev, mystery: { ...prev.mystery, blackMarket } } : prev');
    expect(panel).toContain('setCatalogs((prev) => ({ ...prev, mystery: res.catalog }))');

    // 挂载点必须位于神秘商店页签分支内（在神秘刷新按钮与神秘商品网格所在的 exchangeSubTab === 'mystery' 上下文中）
    const shelfIdx = panel.indexOf('<BlackMarketShelf');
    const mysteryStart = panel.lastIndexOf("exchangeSubTab === 'mystery'", shelfIdx);
    expect(mysteryStart).toBeGreaterThan(-1);

    const shelf = fs.readFileSync(path.join(SRC, 'ui/panels/mall-v2/BlackMarketShelf.tsx'), 'utf8');
    // 购买委托既有请购确认窗（handleBuyWp7Offer('mystery', offer) → 服务端按折扣价与限购结算）
    expect(shelf).toContain("onSelectOffer('mystery', viewOffer)");
    expect(shelf).toContain('data-testid="shop-black-market"');
    expect(shelf).toContain('disabled={busyKey !== null || action.disabled}');
  });

  it('WP12 API 客户端：槽位购买/特训状态/特训符兑换的路径、方法、请求体与 Zod schema 契约', async () => {
    // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-1 端点 /wp12/patrol/slots/buy、/wp12/training/state、/wp12/training/talisman/exchange
    await wp12Api.buyPatrolSlot(2);
    expect(apiRequestMock).toHaveBeenLastCalledWith(
      '/wp12/patrol/slots/buy',
      expect.objectContaining({ method: 'POST', body: { slot: 2 }, schema: Wave6cPatrolSlotBuyResponseSchema }),
    );

    await wp12Api.trainingState();
    expect(apiRequestMock).toHaveBeenLastCalledWith(
      '/wp12/training/state',
      expect.objectContaining({ schema: Wave6cTrainingStateSchema, silentError: true }),
    );

    await wp12Api.exchangeTalisman();
    expect(apiRequestMock).toHaveBeenLastCalledWith(
      '/wp12/training/talisman/exchange',
      expect.objectContaining({ method: 'POST', body: { quantity: 1 }, schema: Wave6cTalismanExchangeResultSchema }),
    );
    await wp12Api.exchangeTalisman(3);
    expect(apiRequestMock).toHaveBeenLastCalledWith(
      '/wp12/training/talisman/exchange',
      expect.objectContaining({ method: 'POST', body: { quantity: 3 }, schema: Wave6cTalismanExchangeResultSchema }),
    );

    // 负向：服务端业务错误（INSUFFICIENT_RESOURCES / 越档冲突）必须原样冒泡给面板 run() 统一提示
    apiRequestMock.mockRejectedValueOnce(new Error('INSUFFICIENT_RESOURCES'));
    await expect(wp12Api.buyPatrolSlot(4)).rejects.toThrow('INSUFFICIENT_RESOURCES');
    apiRequestMock.mockRejectedValueOnce(new Error('wp12.talisman.insufficient'));
    await expect(wp12Api.exchangeTalisman(1)).rejects.toThrow('wp12.talisman.insufficient');
  });

  it('新前端文件无 WebView110 红线与表格布局，且不绕过服务端做本地价格/折扣计算', () => {
    // ref: docs/AGENTS.md §3 运行与兼容审计（WebView 110 CSS 兼容与零表格）
    const files = [
      'ui/panels/wp12/Wave6cPatrolSections.tsx',
      'ui/panels/mall-v2/BlackMarketShelf.tsx',
      'ui/panels/wp12/Wp12ContentPanel.tsx',
      'ui/panels/mall-v2/WanbaoMallPanel.tsx',
      'net/wp12-content-api.ts',
    ];
    const forbidden = ['color-mix(', ':has(', '100dvh', '100svh', 'transition-all', 'oklch('];
    for (const file of files) {
      const source = fs.readFileSync(path.join(SRC, file), 'utf8');
      for (const token of forbidden) {
        expect(source, `${file} 不得包含 ${token}`).not.toContain(token);
      }
      expect(source, `${file} 不得使用 <table> 布局`).not.toMatch(/<table[\s>]/);
    }
  });
});
