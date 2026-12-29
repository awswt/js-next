/**
 * Wave 7E-1 · T7-E72 点将台客户端单测。
 * 无 jsdom：展示走 react-dom/server 静态渲染，交互走导出的纯处理函数。
 * ref: 任务单 T7-E72 §3/§5；apps/client/src/stores/wp8-view-nav-store.ts
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DianJiangTaiSummaryResponse } from '@js/shared';
import { useUiStore } from '../stores/ui-store';
import { useWp8ViewNavStore } from '../stores/wp8-view-nav-store';
import {
  DIANJIANGTAI_TIP_MINGJIANG,
  DianJiangTaiContent,
  DianJiangTaiModal,
  handleDjtCardClick,
  resolveDjtTargetView,
} from '../ui/wave7/DianJiangTaiModal';

vi.mock('../net/http', () => ({ apiRequest: vi.fn(async () => ({})) }));

function sampleSummary(overrides?: {
  readonly shenjiangluUnlocked?: boolean;
  readonly mingjiangluUnlocked?: boolean;
}): DianJiangTaiSummaryResponse {
  const shenUnlocked = overrides?.shenjiangluUnlocked ?? true;
  const mingUnlocked = overrides?.mingjiangluUnlocked ?? false;
  return {
    playerLevel: 30,
    serverTimeMs: 1_800_000_000_000,
    cards: [
      {
        key: 'shenjianglu',
        title: '神将录',
        subtitle: '神将图鉴收录与上阵位一览',
        cardIndex: 0,
        unlockLevel: 30,
        unlocked: shenUnlocked,
        playable: true,
        redCount: 0,
        redHint: '',
        statusText: shenUnlocked ? '已开启' : 'Lv.30 解锁',
        targetLabel: '前往神将录',
      },
      {
        key: 'jiangxinglu',
        title: '将星录',
        subtitle: '将星进阶培养与挑战次数提醒',
        cardIndex: 1,
        unlockLevel: 30,
        unlocked: true,
        playable: true,
        redCount: 4,
        redHint: '今日将星挑战还可进行 4 次',
        statusText: '今日还可挑战 4 次',
        targetLabel: '前往将星录',
      },
      {
        key: 'mingjianglu',
        title: '名将录',
        subtitle: '原版 Lv.80 开放的名将集录',
        cardIndex: 2,
        unlockLevel: 80,
        unlocked: mingUnlocked,
        playable: false,
        redCount: 0,
        redHint: '',
        statusText: mingUnlocked ? '敬请期待' : 'Lv.80 解锁',
        targetLabel: '敬请期待',
      },
    ],
  };
}

function visibleText(html: string): string {
  return html.replace(/<[^>]+>/g, '');
}

function tagOf(html: string, testId: string): string {
  const match = html.match(new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`));
  return match?.[0] ?? '';
}

afterEach(() => {
  useWp8ViewNavStore.getState().consumeView();
  vi.restoreAllMocks();
});

describe('T7-E72 点将台客户端', () => {
  // ref: 任务单 T7-E72 §3：三卡标题齐全；将星录 redCount>0 显示红点角标，神将录/名将录不显示
  it('三卡渲染与将星录红点角标', () => {
    const html = renderToStaticMarkup(
      createElement(DianJiangTaiContent, {
        summary: sampleSummary(),
        tipText: '',
        onCardClick: () => undefined,
      }),
    );
    const text = visibleText(html);
    expect(text).toContain('神将录');
    expect(text).toContain('将星录');
    expect(text).toContain('名将录');
    expect(text).toContain('今日将星挑战还可进行 4 次');
    expect(tagOf(html, 'djt-red-dot-jiangxinglu')).not.toBe('');
    expect(html).toMatch(/data-testid="djt-red-dot-jiangxinglu"[^>]*>4</);
    expect(tagOf(html, 'djt-red-dot-shenjianglu')).toBe('');
    expect(tagOf(html, 'djt-red-dot-mingjianglu')).toBe('');
  });

  // ref: 任务单 T7-E72 §3：神将录→general-book、将星录→general-upgrades；先 onClose 再 openModal(growth/progression)
  it('点击神将录/将星录：先关闭弹窗，再登记目标视图并打开成长面板 progression 页签', () => {
    expect(resolveDjtTargetView('shenjianglu')).toBe('general-book');
    expect(resolveDjtTargetView('jiangxinglu')).toBe('general-upgrades');
    expect(resolveDjtTargetView('mingjianglu')).toBeNull();

    for (const [key, view] of [
      ['shenjianglu', 'general-book'],
      ['jiangxinglu', 'general-upgrades'],
    ] as const) {
      const onClose = vi.fn();
      const openModal = vi.fn((_entry: Parameters<ReturnType<typeof useUiStore.getState>['openModal']>[0]) => 'modal-id');
      const card = sampleSummary().cards.find((c) => c.key === key)!;
      const outcome = handleDjtCardClick(card, onClose, openModal);
      expect(outcome).toBe('opened');
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(openModal).toHaveBeenCalledWith({ type: 'growth', initialTab: 'progression' });
      expect(onClose.mock.invocationCallOrder[0]).toBeLessThan(openModal.mock.invocationCallOrder[0]!);
      expect(useWp8ViewNavStore.getState().pendingView).toBe(view);
      useWp8ViewNavStore.getState().consumeView();
    }
  });

  // ref: 任务单 T7-E72 §3：名将录（可解锁但 playable=false）点击仅给本地提示，不关闭弹窗、不打开面板
  it('名将录可解锁但未开放：仅展示中文提示，不触发关窗与 openModal', () => {
    const onClose = vi.fn();
    const openModal = vi.fn();
    const card = sampleSummary({ mingjiangluUnlocked: true }).cards[2]!;
    const outcome = handleDjtCardClick(
      card,
      onClose,
      openModal as unknown as ReturnType<typeof useUiStore.getState>['openModal'],
    );
    expect(outcome).toBe('tip');
    expect(onClose).not.toHaveBeenCalled();
    expect(openModal).not.toHaveBeenCalled();
    expect(useWp8ViewNavStore.getState().pendingView).toBeNull();

    const html = renderToStaticMarkup(
      createElement(DianJiangTaiContent, {
        summary: sampleSummary({ mingjiangluUnlocked: true }),
        tipText: DIANJIANGTAI_TIP_MINGJIANG,
        onCardClick: () => undefined,
      }),
    );
    expect(visibleText(html)).toContain('名将录暂未开放，敬请期待');
    expect(html).toContain('data-testid="djt-tip"');
    expect(visibleText(html)).not.toContain('spectator');
  });

  // ref: 任务单 T7-E72 §3：未解锁卡片按钮 disabled；关闭状态不渲染弹窗内容
  it('未解锁卡片按钮禁用，handleDjtCardClick 返回 locked；open=false 不渲染', () => {
    const html = renderToStaticMarkup(
      createElement(DianJiangTaiContent, {
        summary: sampleSummary({ shenjiangluUnlocked: false }),
        tipText: '',
        onCardClick: () => undefined,
      }),
    );
    expect(/\sdisabled=""/.test(tagOf(html, 'djt-open-card-shenjianglu'))).toBe(true);
    expect(visibleText(html)).toContain('Lv.30 解锁');

    const onClose = vi.fn();
    const openModal = vi.fn();
    const lockedCard = sampleSummary({ shenjiangluUnlocked: false }).cards[0]!;
    const outcome = handleDjtCardClick(
      lockedCard,
      onClose,
      openModal as unknown as ReturnType<typeof useUiStore.getState>['openModal'],
    );
    expect(outcome).toBe('locked');
    expect(onClose).not.toHaveBeenCalled();
    expect(openModal).not.toHaveBeenCalled();

    const closedHtml = renderToStaticMarkup(
      createElement(DianJiangTaiModal, { open: false, onClose: () => undefined }),
    );
    expect(closedHtml).toBe('');
  });
});
