/**
 * 阶段 7 · T7-A1 01 战斗冷却客户端展示与接线测试。
 * 仓库无 jsdom/testing-library（既有约束不引入新依赖），交互接线通过真实导出的
 * performCooldownClear / 纯展示组件 SSR + mock API 契约覆盖。
 * ref: data/tables/seed/wave7-cooldowns.json；任务书 T7-A1 测试 #13~#15
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Wave7CooldownItem, Wave7CooldownListResponse } from '@js/shared';

const { listMock, clearMock, pushToastMock, fetchStateMock } = vi.hoisted(() => ({
  listMock: vi.fn(async (): Promise<Wave7CooldownListResponse> => ({ now: 1000, items: [] })),
  clearMock: vi.fn(),
  pushToastMock: vi.fn(),
  fetchStateMock: vi.fn(async () => true),
}));

vi.mock('../net/wave7-cooldowns-api', () => ({
  wave7CooldownsApi: { list: listMock, clear: clearMock },
}));
vi.mock('../stores/ui-store', () => ({
  useUiStore: {
    getState: () => ({ pushToast: pushToastMock }),
  },
}));
vi.mock('../stores/player-store', () => ({
  usePlayerStore: {
    getState: () => ({ fetchState: fetchStateMock }),
  },
}));

import {
  CooldownPanelContent,
  CooldownStatusPillView,
  formatCooldownClock,
  performCooldownClear,
} from '../ui/wave7/CooldownStatusWidget';

function render(node: React.ReactElement): string {
  return renderToStaticMarkup(node).replace(/<!-- -->/g, '');
}

function item(over: Partial<Wave7CooldownItem>): Wave7CooldownItem {
  // ref: wave7-cooldowns.json cooldowns 1/2/4/5 行
  return {
    cooldownId: 1,
    name: 'battle',
    desc: '战斗',
    goldConsume: 3,
    clearable: true,
    inCd: false,
    remainingSec: 0,
    untilMs: 0,
    failCount: 0,
    clearGoldCost: 0,
    failThreshold: 3,
    ...over,
  };
}

describe('T7-A1 战斗冷却 UI', () => {
  it('13 无冷却时不渲染冷却胶囊', () => {
    // ref: 任务书 T7-A1 测试 13
    const items = [item({ cooldownId: 1, inCd: false }), item({ cooldownId: 3, inCd: false })];
    const html = render(<CooldownStatusPillView items={items} elapsedMs={0} onOpen={() => undefined} />);
    expect(html).toBe('');
  });

  it('14 有冷却时胶囊显示中文与倒计时；面板点击清除调用接口、toast 并刷新', async () => {
    // ref: 任务书 T7-A1 测试 14；formatCooldownClock 125s -> 02:05
    const items = [
      item({ cooldownId: 1, inCd: true, remainingSec: 125, untilMs: 1000 + 125_000, clearGoldCost: 9 }),
      item({ cooldownId: 3, desc: '竞技', inCd: true, remainingSec: 30, untilMs: 1000 + 30_000, clearGoldCost: 3 }),
    ];
    const pillHtml = render(
      <CooldownStatusPillView items={items} elapsedMs={0} onOpen={() => undefined} />,
    );
    expect(pillHtml).toContain('data-testid="cooldown-status-pill"');
    expect(pillHtml).toContain('冷却 2 项');
    // 胶囊显示最近到期项倒计时（30s => 00:30）；详情面板逐项显示 125s => 02:05
    expect(pillHtml).toContain('00:30');
    expect(formatCooldownClock(125)).toBe('02:05');

    const panelHtml = render(
      <CooldownPanelContent list={{ now: 1000, items }} elapsedMs={0} onClear={() => undefined} />,
    );
    expect(panelHtml).toContain('战斗');
    expect(panelHtml).toContain('冷却中 剩余 02:05');
    expect(panelHtml).toContain('累计计数 0');
    expect(panelHtml).toContain('连续失败达 3 次将触发冷却，每日 5:00 重置累计次数');
    expect(panelHtml).toContain('data-testid="cooldown-clear-btn-1"');
    expect(panelHtml).toContain('花 9 元宝立即清除');
    expect(panelHtml).toContain('min-h-[44px]');

    clearMock.mockResolvedValueOnce({
      cleared: true,
      cooldownId: 1,
      goldConsume: 9,
      inCd: false,
      remainingSec: 0,
      idempotent: false,
    });
    const resp = await performCooldownClear(1, {
      clear: clearMock as never,
      requestId: 'ui-clear-req-0001',
      pushToast: pushToastMock,
      refreshPlayer: fetchStateMock,
    });
    expect(clearMock).toHaveBeenCalledWith({ cooldownId: 1, requestId: 'ui-clear-req-0001' });
    expect(resp.cleared).toBe(true);
    expect(resp.goldConsume).toBe(9);
    expect(pushToastMock).toHaveBeenCalledWith({
      tone: 'success',
      title: '冷却已清除',
      message: '消耗 9 元宝',
    });
    expect(fetchStateMock).toHaveBeenCalled();

    // 清除后刷新列表：对应项 inCd=false 显示可正常挑战
    const refreshed = render(
      <CooldownPanelContent
        list={{ now: 1000, items: [item({ cooldownId: 1, inCd: false })] }}
        elapsedMs={0}
        onClear={() => undefined}
      />,
    );
    expect(refreshed).toContain('状态正常');
    expect(refreshed).toContain('可正常挑战');
  });

  it('15 不可清除项显示不可元宝清除提示且不出现清除按钮', () => {
    // ref: wave7-cooldowns.json cooldown 4/5 gold_consume=null clearable=false
    const items = [
      item({ cooldownId: 4, name: 'monster_help', desc: '协助降妖', goldConsume: 0, clearable: false, inCd: true, remainingSec: 120 }),
      item({ cooldownId: 5, name: 'demon', desc: '魔王的逆袭', goldConsume: 0, clearable: false, inCd: true, remainingSec: 60 }),
    ];
    const html = render(
      <CooldownPanelContent list={{ now: 1000, items }} elapsedMs={0} onClear={() => undefined} />,
    );
    expect(html).toContain('该冷却不可元宝清除，请稍候自然恢复');
    expect(html).not.toContain('cooldown-clear-btn-4');
    expect(html).not.toContain('cooldown-clear-btn-5');
    expect(html).not.toContain('立即清除');
  });
});
