/**
 * Wave 7E-1 · T7-E73 73 小秘书（三行横向翻页功能聚合面板）客户端单测。
 *
 * 约束：
 * - 本仓客户端测试环境无 jsdom / testing-library，交互层通过可导出的纯函数与
 *   react-dom/server 静态渲染断言；事件编排走 runSecretaryEntry 纯函数。
 * - 期望值来自原版 SecretaryUI.cs 行号与任务单冻结契约，见每条 // ref:。
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlayerStore } from '../stores/player-store';
import { useUiStore } from '../stores/ui-store';
import { makePlayerState } from '../stories/fixtures/player';
import {
  SECRETARY_CATEGORY_TITLES,
  SECRETARY_ENTRIES,
  SECRETARY_LAYOUT,
  canStepSecretaryPage,
  filterSecretaryEntriesByLevel,
  runSecretaryEntry,
  secretaryTrackOffsetPx,
  stepSecretaryPage,
} from '../ui/wave7/secretary-entries';
import { SecretaryModal, SecretaryPanel, SecretaryRow } from '../ui/wave7/SecretaryModal';
import { Wave7HubDockButtons } from '../ui/wave7/Wave7HubDockButtons';
import { useWave7HubModalStore } from '../ui/wave7/wave7-hub-modal-store';

const originalOpenModal = useUiStore.getState().openModal;

function visibleText(html: string): string {
  return html.replace(/<[^>]+>/g, '');
}

function tagOf(html: string, testId: string): string {
  const match = html.match(new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`));
  return match?.[0] ?? '';
}

function hasDisabledAttr(tag: string): boolean {
  return /\sdisabled=""/.test(tag);
}

function setPlayerLevel(level: number): void {
  usePlayerStore.setState({ snapshot: makePlayerState({ level }), status: 'ready', error: null });
}

describe('T7-E73 小秘书纯逻辑', () => {
  beforeEach(() => {
    useWave7HubModalStore.getState().close();
    useUiStore.setState({ openModal: originalOpenModal });
  });

  afterEach(() => {
    useWave7HubModalStore.getState().close();
    useUiStore.setState({ openModal: originalOpenModal });
  });

  // ref: SecretaryUI.cs L131-160 getBtnCount() 先按 item.checker 过滤未解锁项，再按 RESOURCE/PLAY/ELSE 三类分行
  it('Lv.1 只保留 Lv.1 已解锁条目，过滤全部高等级玩法', () => {
    const rows = filterSecretaryEntriesByLevel(1);
    // ref: gameplay-unlocks.ts: mail/shop/campaign minLevel=1（player_mall 走 shop 同键）；dianjiangtai 自定义 minLevel=1
    expect(rows[1].map((e) => e.key)).toEqual(['mail', 'shop', 'shop_limited', 'player_mall']);
    expect(rows[2].map((e) => e.key)).toEqual(['campaign']);
    expect(rows[3].map((e) => e.key)).toEqual(['dianjiangtai']);
    // 反向：高等级玩法绝不能出现（跨服争霸 Lv.30、封神榜 Lv.55、俱乐部福利会 Lv.20）
    const keys = [...rows[1], ...rows[2], ...rows[3]].map((e) => e.key);
    expect(keys).not.toContain('cross_craft');
    expect(keys).not.toContain('god_list');
    expect(keys).not.toContain('club_welfare');
  });

  // ref: 任务单 T7-E73 §3 条目清单：第 1 行 9 项、第 2 行 9 项、第 3 行 7 项，共 25 项
  it('Lv.100 三行条目数分别为 9 / 9 / 7，共 25 项', () => {
    const rows = filterSecretaryEntriesByLevel(100);
    expect(rows[1].length).toBe(9);
    expect(rows[2].length).toBe(9);
    expect(rows[3].length).toBe(7);
    expect(rows[1].length + rows[2].length + rows[3].length).toBe(25);
    expect(rows[1].some((e) => e.key === 'mail')).toBe(true);
    expect(rows[3].some((e) => e.key === 'god_list')).toBe(true);
    expect(SECRETARY_ENTRIES.length).toBe(25);
  });

  // ref: 任务单 T7-E73 §3：俱乐部福利会 Lv.20 解锁（与 T7-E71 minPlayerLevel 一致）
  it('Lv.19 不显示俱乐部福利会，Lv.20 显示', () => {
    const before = filterSecretaryEntriesByLevel(19);
    const after = filterSecretaryEntriesByLevel(20);
    expect([...before[1], ...before[2], ...before[3]].some((e) => e.key === 'club_welfare')).toBe(false);
    expect(after[1].some((e) => e.key === 'club_welfare')).toBe(true);
  });

  // ref: SecretaryUI.cs L6 btnstep=79、L105-117 BeginGroup 视口 630 宽每槽 79px 共 8 个可视槽
  it('原版布局常量与步距', () => {
    expect(SECRETARY_LAYOUT).toEqual({
      btnStepPx: 79,
      pagingTimeSec: 0.3,
      viewportWidthPx: 630,
      iconSizePx: 59,
      visibleSlots: 8,
      rowGapPx: 123,
    });
    expect(SECRETARY_CATEGORY_TITLES).toEqual({ 1: '资源福利', 2: '竞技玩法', 3: '其他功能' });
  });

  // ref: SecretaryUI.cs L162-176 drawPageTurning：步长严格 1 槽，右翻条件 btnIdx < count - 8
  it('翻页步长为 1 槽，且 count<=8 时右翻禁用', () => {
    expect(stepSecretaryPage(0, 7, 1)).toBe(0);
    expect(canStepSecretaryPage(0, 7, 1)).toBe(false);
    expect(stepSecretaryPage(0, 8, 1)).toBe(0);
    expect(canStepSecretaryPage(0, 8, 1)).toBe(false);
    expect(stepSecretaryPage(0, 9, 1)).toBe(1);
    expect(canStepSecretaryPage(0, 9, 1)).toBe(true);
    expect(stepSecretaryPage(1, 9, 1)).toBe(1);
    expect(canStepSecretaryPage(1, 9, 1)).toBe(false);
    expect(stepSecretaryPage(0, 9, -1)).toBe(0);
    expect(stepSecretaryPage(1, 9, -1)).toBe(0);
    // 反向：多于 9 项时继续逐槽右移，到 count-8 边界停止
    expect(stepSecretaryPage(1, 16, 1)).toBe(2);
    expect(stepSecretaryPage(8, 16, 1)).toBe(8);
  });

  // ref: SecretaryUI.cs L31-47 posX = btnIdx * -79
  it('轨道位移公式 -btnIdx * 79', () => {
    expect(secretaryTrackOffsetPx(0)).toBe(0);
    expect(secretaryTrackOffsetPx(3)).toBe(-237);
    expect(secretaryTrackOffsetPx(-2)).toBe(0);
  });

  // ref: SecretaryUI.cs L74-79 Show() 每次打开重置三行 btnIdx=0；任务单 T7-E73 §6 先 onClose 再 action
  it('条目点击先关闭小秘书再执行跳转（ui-store modal 与自有浮层两类）', () => {
    const openModal = vi.fn(() => 'modal');
    const onClose = vi.fn();
    const rows = filterSecretaryEntriesByLevel(100);
    const all = [...rows[1], ...rows[2], ...rows[3]];

    const mail = all.find((e) => e.key === 'mail');
    expect(mail).toBeDefined();
    runSecretaryEntry(mail!, onClose, openModal);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(openModal).toHaveBeenCalledWith({ type: 'mail' });
    expect(onClose.mock.invocationCallOrder[0]).toBeLessThan(openModal.mock.invocationCallOrder[0]!);

    const cross = all.find((e) => e.key === 'cross_craft');
    expect(cross?.highlight).toBe('craft');
    runSecretaryEntry(cross!, onClose, openModal);
    expect(openModal).toHaveBeenLastCalledWith({ type: 'wp13', initialTab: 'cross' });

    const pointrace = all.find((e) => e.key === 'pointrace');
    expect(pointrace?.highlight).toBe('daily_ranking');
    runSecretaryEntry(pointrace!, onClose, openModal);
    expect(openModal).toHaveBeenLastCalledWith({ type: 'wp13', initialTab: 'pointrace' });

    // 自有浮层：先 onClose（清空）后 action（openModalKind('club')），最终 kind 必须为 'club'
    const club = all.find((e) => e.key === 'club_welfare');
    const clubOnClose = vi.fn(() => useWave7HubModalStore.getState().close());
    runSecretaryEntry(club!, clubOnClose, openModal);
    expect(useWave7HubModalStore.getState().kind).toBe('club');

    const djt = all.find((e) => e.key === 'dianjiangtai');
    const djtOnClose = vi.fn(() => useWave7HubModalStore.getState().close());
    runSecretaryEntry(djt!, djtOnClose, openModal);
    expect(useWave7HubModalStore.getState().kind).toBe('dianjiangtai');
  });
});

describe('T7-E73 小秘书组件渲染', () => {
  beforeEach(() => {
    setPlayerLevel(100);
  });

  // ref: SecretaryUI.cs L96-105 三行 784x500；L162-176 翻页按钮态；任务单 §6 标题与三行分类
  it('Lv.100 渲染标题与三行分类，第 1 行可右翻、第 3 行 7 项不可右翻', () => {
    const html = renderToStaticMarkup(
      createElement(SecretaryModal, { open: true, onClose: () => undefined }),
    );
    expect(html).toContain('小秘书');
    expect(html).toContain('资源福利');
    expect(html).toContain('竞技玩法');
    expect(html).toContain('其他功能');
    expect(html).toContain('data-testid="secretary-modal"');
    // 纯展示层按 Lv.100 渲染三行：9 / 9 / 7 共 25 项
    const html100 = renderToStaticMarkup(createElement(SecretaryPanel, { playerLevel: 100 }));
    // 三行分类标题分别为 9 / 9 / 7 项
    expect(html100.match(/data-testid="secretary-entry-/g)?.length).toBe(25);
    // 初始 btnIdx=0：左翻恒禁用；第 1/2 行 9 项可右翻；第 3 行 7 项右翻禁用
    expect(hasDisabledAttr(tagOf(html100, 'secretary-prev-1'))).toBe(true);
    expect(hasDisabledAttr(tagOf(html100, 'secretary-prev-2'))).toBe(true);
    expect(hasDisabledAttr(tagOf(html100, 'secretary-prev-3'))).toBe(true);
    expect(hasDisabledAttr(tagOf(html100, 'secretary-next-1'))).toBe(false);
    expect(hasDisabledAttr(tagOf(html100, 'secretary-next-2'))).toBe(false);
    expect(hasDisabledAttr(tagOf(html100, 'secretary-next-3'))).toBe(true);
    // 可视文本不泄露内部英文键名
    const text = visibleText(html100);
    expect(text).not.toContain('wp10-equipment-tech');
    expect(text).not.toContain('pointrace');
    expect(text).not.toContain('bonusRate');
    expect(text).not.toContain('featureKey');
  });

  // ref: SecretaryUI.cs L33-52 translateX(-btnIdx*79px) 与 0.3s linear；任务单 §8 点击 next 后停 -79px
  it('第 1 行翻到 btnIdx=1 时轨道 translateX(-79px) 且右翻变禁用，0.3s linear 过渡', () => {
    const rows = filterSecretaryEntriesByLevel(100);
    const htmlAt1 = renderToStaticMarkup(
      createElement(SecretaryRow, {
        category: 1,
        items: rows[1],
        btnIdx: 1,
        onStep: () => undefined,
        onSelect: () => undefined,
      }),
    );
    expect(htmlAt1).toContain('translateX(-79px)');
    expect(htmlAt1).toContain('transition:transform 0.3s linear');
    expect(hasDisabledAttr(tagOf(htmlAt1, 'secretary-next-1'))).toBe(true);
    expect(hasDisabledAttr(tagOf(htmlAt1, 'secretary-prev-1'))).toBe(false);

    const htmlAt0 = renderToStaticMarkup(
      createElement(SecretaryRow, {
        category: 1,
        items: rows[1],
        btnIdx: 0,
        onStep: () => undefined,
        onSelect: () => undefined,
      }),
    );
    expect(htmlAt0).toContain('translateX(0px)');
    expect(htmlAt0).toContain('width:630px');
    expect(htmlAt0).toContain('width:59px;height:59px');
  });

  // ref: SecretaryUI.cs L178-198 drawButtonLight 三处高亮；任务单 §3 cross_craft=craft、pointrace=daily_ranking
  it('跨服争霸与分组积分赛带金色呼吸高亮骨架，其余项不带', () => {
    const rows = filterSecretaryEntriesByLevel(100);
    const html = renderToStaticMarkup(
      createElement(SecretaryRow, {
        category: 2,
        items: rows[2],
        btnIdx: 0,
        onStep: () => undefined,
        onSelect: () => undefined,
      }),
    );
    const crossMatch = html.match(/data-testid="secretary-entry-cross_craft"[\s\S]*?<\/button>/);
    const pointMatch = html.match(/data-testid="secretary-entry-pointrace"[\s\S]*?<\/button>/);
    const ladderMatch = html.match(/data-testid="secretary-entry-ladder"[\s\S]*?<\/button>/);
    expect(crossMatch?.[0]).toContain('animate-pulse');
    expect(crossMatch?.[0]).toContain('ring-gold-300');
    expect(pointMatch?.[0]).toContain('animate-pulse');
    expect(ladderMatch?.[0]).not.toContain('animate-pulse');
  });

  // ref: SecretaryUI.cs L131-160 只收录已解锁项；任务单 §8 低等级账号不显示未解锁功能
  it('Lv.10 只渲染已解锁条目（无跨服争霸/护符/福利会）', () => {
    const html = renderToStaticMarkup(createElement(SecretaryPanel, { playerLevel: 10 }));
    expect(html).toContain('data-testid="secretary-entry-mail"');
    expect(html).not.toContain('data-testid="secretary-entry-cross_craft"');
    expect(html).not.toContain('data-testid="secretary-entry-wp10_equipment"');
    expect(html).not.toContain('data-testid="secretary-entry-club_welfare"');
    expect(hasDisabledAttr(tagOf(html, 'secretary-next-1'))).toBe(true);
    expect(hasDisabledAttr(tagOf(html, 'secretary-next-2'))).toBe(true);
  });

  // ref: 任务单 §7 抽屉兜底入口 min-h-[44px] 与 data-testid；P0 红线不能只有场景入口
  it('玩法抽屉兜底按钮组包含小秘书入口且触控高度 ≥44px', () => {
    const html = renderToStaticMarkup(createElement(Wave7HubDockButtons));
    expect(html).toContain('data-testid="wave7-hub-dock-buttons"');
    const btn = html.match(/<button[^>]*data-testid="dock-btn-secretary"[^>]*>/);
    expect(btn?.[0]).toBeDefined();
    expect(btn?.[0]).toContain('min-h-[44px]');
    expect(html).toContain('小秘书');
  });
});
