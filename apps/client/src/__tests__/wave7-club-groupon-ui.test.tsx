/**
 * Wave 7E-1 · T7-E71 俱乐部团购福利会客户端单测。
 * 无 jsdom：展示走 react-dom/server 静态渲染，交互编排走导出的纯函数 runClubClaim。
 * ref: 任务单 T7-E71 §3/§12；packages/shared/src/formulas/wave7-club-groupon.ts
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ClubGrouponItemView,
  ClubGrouponStateResponse,
  ClubGrouponTabView,
} from '@js/shared';
import { usePlayerStore } from '../stores/player-store';
import {
  CLUB_PERSONAL_GROUP_TITLE,
  CLUB_SHARE_GROUP_TITLE,
  ClubWelfareContent,
  ClubWelfareLocked,
  ClubWelfareModal,
  evaluateClubClaim,
  runClubClaim,
  shouldLoadClubState,
} from '../ui/wave7/ClubWelfareModal';

function visibleText(html: string): string {
  return html.replace(/<[^>]+>/g, '');
}

function innerTextOf(html: string, testId: string): string {
  const match = html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>([^<]*)</button>`));
  return match?.[1] ?? '';
}

function makeItem(overrides: Partial<ClubGrouponItemView> & { templateId: number }): ClubGrouponItemView {
  return {
    rank: 1,
    awardType: 4,
    awardParam: 1000,
    rewardLabel: '铜钱 ×1,000',
    needNum: 10,
    selfNeedNum: 1,
    spectator: false,
    serverCurrent: 10,
    serverDone: true,
    selfLabel: '个人身份：VIP',
    selfCurrentText: '未成为VIP',
    selfDone: false,
    claimed: false,
    canClaim: false,
    buttonLabel: '个人未达成',
    windowOpen: true,
    ...overrides,
  };
}

function makeTab(
  grouponType: number,
  title: string,
  items: readonly ClubGrouponItemView[],
): ClubGrouponTabView {
  return {
    grouponType,
    title,
    description: `${title} 说明`,
    serverValue: 12,
    items: items.length > 0 ? [...items] : [makeItem({ templateId: 100 + grouponType })],
  };
}

/** ref: 任务单 T7-E71 §3：7 个页签，VIP 福利 tab1 同时含个人档(1)与全服共享档(12)。 */
function makeState(): ClubGrouponStateResponse {
  return {
    unlocked: true,
    requiredLevel: 20,
    currentLevel: 20,
    edition: 'new',
    scheduleMode: 'all_open',
    scheduleBannerText: '福利活动长期开放中（每档奖励每位主公限领一次）',
    rulesText: '规则：全服达标且个人条件达成可领，共享档无需个人门槛。',
    tabs: [
      makeTab(1, 'VIP福利', [
        makeItem({
          templateId: 1,
          awardParam: 100,
          rewardLabel: '强化石 ×100',
          needNum: 10,
          selfNeedNum: 1,
          selfDone: false,
          canClaim: false,
          buttonLabel: '个人未达成',
        }),
        makeItem({
          templateId: 12,
          awardParam: 20000,
          rewardLabel: '铜钱 ×20,000',
          needNum: 10,
          selfNeedNum: 0,
          spectator: true,
          selfLabel: '全服共享福利',
          selfCurrentText: '无个人门槛',
          selfDone: true,
          canClaim: true,
          buttonLabel: '领取奖励',
        }),
      ]),
      makeTab(2, '明月仙子', []),
      makeTab(3, '紫护符福利', []),
      makeTab(4, '紫宝石福利', []),
      makeTab(5, '灵兽福利', []),
      makeTab(6, '灵气树福利', []),
      makeTab(7, '商铺福利', []),
    ],
    serverTimeMs: 1_800_000_000_000,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('T7-E71 俱乐部福利会客户端', () => {
  // ref: 任务单 T7-E71 §3/§12：Lv.15 显示锁定态含 Lv.20 文案且不发起 state 请求
  it('Lv.15 锁定态文案与请求门禁', () => {
    const onClose = vi.fn();
    const html = renderToStaticMarkup(
      createElement(ClubWelfareLocked, { playerLevel: 15, onClose }),
    );
    expect(html).toContain('data-testid="club-welfare-locked"');
    expect(visibleText(html)).toContain('主公达到 Lv.20 解锁俱乐部福利会（当前 Lv.15）');
    expect(shouldLoadClubState(true, 15)).toBe(false);
    expect(shouldLoadClubState(false, 15)).toBe(false);
    expect(shouldLoadClubState(true, 20)).toBe(true);
    // open=false 时弹窗不渲染任何内容
    expect(renderToStaticMarkup(createElement(ClubWelfareModal, { open: false, onClose }))).toBe('');
  });

  // ref: 任务单 T7-E71 §3/§12：7 页签 + 分组标题「全服共享福利」；可领共享档领取成功展示横幅并刷新 state
  it('七页签/分组标题渲染与共享档领取成功横幅+刷新', async () => {
    const state = makeState();
    const html = renderToStaticMarkup(
      createElement(ClubWelfareContent, {
        state,
        activeType: 1,
        rulesOpen: false,
        tipText: '',
        bannerText: '',
        busyTemplateId: null,
        onSelectTab: () => undefined,
        onToggleRules: () => undefined,
        onClaim: () => undefined,
      }),
    );
    expect((html.match(/data-testid="club-tab-\d"/g) ?? []).length).toBe(7);
    expect(visibleText(html)).toContain(CLUB_PERSONAL_GROUP_TITLE);
    expect(visibleText(html)).toContain(CLUB_SHARE_GROUP_TITLE);
    expect(innerTextOf(html, 'club-claim-btn-1')).toBe('个人未达成');
    expect(innerTextOf(html, 'club-claim-btn-12')).toBe('领取奖励');

    // 共享档可领：POST /club-groupon/claim → 展示服务端 message → 刷新 state
    const request = vi.fn(async () => ({
      ok: true as const,
      templateId: 12,
      claimed: true,
      alreadyClaimed: false,
      rewardLabels: ['铜钱 ×20,000'],
      message: '领取成功：铜钱 ×20,000',
    }));
    const originalFetchState = usePlayerStore.getState().fetchState;
    usePlayerStore.setState({ fetchState: vi.fn(async () => true) });
    const onTip = vi.fn();
    const onBanner = vi.fn();
    const onBusy = vi.fn();
    const onRefresh = vi.fn(async () => undefined);
    const tab = state.tabs[0]!;
    const shareItem = tab.items.find((item) => item.templateId === 12)!;
    try {
      const verdict = await runClubClaim(tab, shareItem, null, {
        onTip,
        onBanner,
        onBusy,
        onRefresh,
        request: request as unknown as typeof import('../net/http').apiRequest,
      });
      expect(verdict.ok).toBe(true);
      expect(request).toHaveBeenCalledTimes(1);
      const [url, options] = request.mock.calls[0] as unknown as [
        string,
        { method: string; body: { templateId: number; requestId: string } },
      ];
      expect(url).toBe('/club-groupon/claim');
      expect(options.method).toBe('POST');
      expect(options.body.templateId).toBe(12);
      expect(options.body.requestId.length).toBeGreaterThanOrEqual(8);
      expect(options.body.requestId.length).toBeLessThanOrEqual(64);
      expect(onBanner).toHaveBeenCalledWith('领取成功：铜钱 ×20,000');
      expect(onRefresh).toHaveBeenCalledTimes(1);
      expect(onBusy.mock.calls.map((c) => c[0])).toEqual([12, null]);
      expect(onTip).not.toHaveBeenCalledWith(expect.stringContaining('失败'));
    } finally {
      usePlayerStore.setState({ fetchState: originalFetchState });
    }

    const afterHtml = renderToStaticMarkup(
      createElement(ClubWelfareContent, {
        state,
        activeType: 1,
        rulesOpen: false,
        tipText: '',
        bannerText: '领取成功：铜钱 ×20,000',
        busyTemplateId: null,
        onSelectTab: () => undefined,
        onToggleRules: () => undefined,
        onClaim: () => undefined,
      }),
    );
    expect(afterHtml).toContain('data-testid="club-banner"');
    expect(visibleText(afterHtml)).toContain('领取成功：铜钱 ×20,000');
  });

  // ref: 任务单 T7-E71 §3/§12：未满足条件按钮仍可点并给中文提示（非静默）；文案不泄露内部字段名
  it('未满足条件给出中文提示且不泄露内部字段名', () => {
    const state = makeState();
    const tab = state.tabs[0]!;
    const personal = tab.items.find((item) => item.templateId === 1)!;
    const verdict = evaluateClubClaim(personal, 1, false);
    expect(verdict.ok).toBe(false);
    // ref: shared formulas clubSelfFailMessage(1)
    expect(verdict.ok ? '' : verdict.tip).toBe(
      '此奖励需成为VIP方可领取（需满足全服进度且个人已成为VIP）。',
    );
    const serverUnmet = makeItem({
      templateId: 99,
      serverCurrent: 3,
      needNum: 10,
      serverDone: false,
      canClaim: false,
      buttonLabel: '全服未达成',
    });
    const serverVerdict = evaluateClubClaim(serverUnmet, 1, false);
    expect(serverVerdict.ok).toBe(false);
    expect(serverVerdict.ok ? '' : serverVerdict.tip).toContain('全服进度尚未达成（当前 3/10）');

    const html = renderToStaticMarkup(
      createElement(ClubWelfareContent, {
        state,
        activeType: 1,
        rulesOpen: true,
        tipText: '此奖励需成为VIP方可领取（需满足全服进度且个人已成为VIP）。',
        bannerText: '',
        busyTemplateId: null,
        onSelectTab: () => undefined,
        onToggleRules: () => undefined,
        onClaim: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="club-tip"');
    const text = visibleText(html);
    expect(text).toContain('此奖励需成为VIP方可领取');
    expect(text).not.toContain('spectator');
    expect(text).not.toContain('needNum');
    expect(text).not.toContain('grouponType');
  });
});
