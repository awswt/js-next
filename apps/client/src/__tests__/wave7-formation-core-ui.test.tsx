/**
 * Wave 7B · T7-B1 洛书·阵核拼图 — 客户端面板 / 控制器 / 入口契约单测。
 *
 * 约束：
 * - 不引入 jsdom / testing-library：用 react-dom/server 静态渲染 + React 元素树回调真实按钮 onClick，
 *   驱动 createFormationCoreController → mock API，再重渲染断言 UI 变化；
 * - 断言全部来自任务卡 T7-B1 / 种子表 wave7-formation-core.json / 共享 Schema 契约，带 `// ref:`；
 * - 正反成双：成功路径 + 拒绝/冲突/锁定路径均覆盖。
 */
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FormationCoreStateResponseSchema,
  type FormationCorePieceView,
  type FormationCoreStateResponse,
} from '@js/shared';
import {
  FormationCorePanelView,
  createFormationCoreController,
  type FormationCoreToastInput,
} from '../ui/wave7/FormationCorePanel';
import {
  FormationCoreDockButton,
  FormationCoreModalHost,
  handleFormationCoreDockClick,
  useFormationCoreModalStore,
} from '../ui/wave7/FormationCoreModalHost';
import type { Wave7FormationCoreApi } from '../net/wave7-formation-core-api';
import { useUiStore } from '../stores/ui-store';

/* ------------------------------- 测试夹具 ------------------------------- */

const ZERO_EFFECTS = {
  dmgBonus: 0,
  dmgReduction: 0,
  hitRate: 0,
  critRate: 0,
  blockRate: 0,
  dodgeRate: 0,
  critResist: 0,
  initiative: 0,
  counterRate: 0,
};

// ref: data/tables/seed/wave7-formation-core.json upgrades（铜钱 4 / 灵气 5）与 decomposeRule(baseByRank 20 + perLevelExtra 5)
const UPGRADE_COSTS_LV1 = [
  { needTreasure: 4, label: '铜钱', amount: 1200 },
  { needTreasure: 5, label: '灵气', amount: 60 },
];

function makeBagPiece(overrides: Partial<FormationCorePieceView> = {}): FormationCorePieceView {
  return {
    pieceUid: 'p1',
    pieceId: 1,
    pieceType: 1,
    name: '破军',
    rank: 1,
    attribute: 'dmgBonus',
    attributeLabel: '伤害加成',
    baseValue: 0.015,
    currentValue: 0.015,
    shape: [
      [0, 0],
      [1, 0],
    ],
    level: 1,
    nodeX: 0,
    nodeY: 0,
    rotated: 0,
    placed: 0,
    occupiedCells: [
      [0, 0],
      [1, 0],
    ],
    nextLevelValue: 0.0195,
    upgradeCosts: UPGRADE_COSTS_LV1,
    canUpgrade: true,
    upgradeBlockReason: null,
    decomposeRefund: 25,
    ...overrides,
  };
}

function makeState(
  pieces: FormationCorePieceView[],
  overrides: Partial<FormationCoreStateResponse> = {},
): FormationCoreStateResponse {
  return FormationCoreStateResponseSchema.parse({
    now: 1_718_600_000_000,
    board: { width: 4, height: 4, maxBagSize: 60, mainNodeMultiplier: 1.25 },
    forgeCost: { copper: 30000, spirit: 300 },
    level: 0,
    activeLimitBreak: 0,
    maxLimitBreak: 5,
    formationSetCurrency: 0,
    copper: 50000,
    spirit: 1000,
    pieces,
    effects: ZERO_EFFECTS,
    limitBreakNext: { targetStage: 1, costs: [], canBreak: true, blockReason: null },
    ...overrides,
  });
}

function makeMockApi(): {
  api: Wave7FormationCoreApi;
  getState: ReturnType<typeof vi.fn>;
  place: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  upgrade: ReturnType<typeof vi.fn>;
  limitBreak: ReturnType<typeof vi.fn>;
  decompose: ReturnType<typeof vi.fn>;
  forge: ReturnType<typeof vi.fn>;
} {
  const getState = vi.fn();
  const place = vi.fn();
  const remove = vi.fn();
  const upgrade = vi.fn();
  const limitBreak = vi.fn();
  const decompose = vi.fn();
  const forge = vi.fn();
  return {
    api: { getState, place, remove, upgrade, limitBreak, decompose, forge },
    getState,
    place,
    remove,
    upgrade,
    limitBreak,
    decompose,
    forge,
  };
}

function makeToasts(): { toasts: FormationCoreToastInput[]; pushToast: (t: FormationCoreToastInput) => string } {
  const toasts: FormationCoreToastInput[] = [];
  return {
    toasts,
    pushToast: (t) => {
      toasts.push(t);
      return 'toast-1';
    },
  };
}

function tagOf(html: string, testId: string): string {
  const marker = `data-testid="${testId}"`;
  const idx = html.indexOf(marker);
  if (idx < 0) return '';
  const start = html.lastIndexOf('<', idx);
  const end = html.indexOf('>', idx);
  return html.slice(start, end + 1);
}

function textOf(html: string, testId: string): string {
  const marker = `data-testid="${testId}"`;
  const idx = html.indexOf(marker);
  if (idx < 0) return '';
  const start = html.indexOf('>', idx) + 1;
  const end = html.indexOf('</', start);
  return html.slice(start, end).replace(/<[^>]+>/g, '');
}

function visibleTextOf(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function minHeightPxOf(tag: string): number {
  const match = tag.match(/min-h-(?:\[(\d+)px\]|(\d+))/);
  if (!match) return 0;
  if (match[1]) return Number(match[1]);
  return Number(match[2]) * 4;
}

function findElementByTestId(node: unknown, testId: string): ReactElement<Record<string, unknown>> | null {
  if (node === null || node === undefined) return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findElementByTestId(child, testId);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof node !== 'object') return null;
  const el = node as ReactElement<Record<string, unknown>>;
  if (el.props && el.props['data-testid'] === testId) return el;
  const children = el.props?.['children'];
  return children === undefined ? null : findElementByTestId(children, testId);
}

async function clickTestId(tree: unknown, testId: string): Promise<void> {
  const el = findElementByTestId(tree, testId);
  expect(el, `应存在可点击元素 data-testid=${testId}`).not.toBeNull();
  const onClick = el?.props?.['onClick'];
  expect(typeof onClick).toBe('function');
  await Promise.resolve((onClick as () => unknown)());
}

function renderView(controller: ReturnType<typeof createFormationCoreController>): string {
  return renderToStaticMarkup(
    <FormationCorePanelView ui={controller.getState()} actions={controller} />,
  );
}

/** 渲染 React 元素树中某个 data-testid 节点（含嵌套子节点）并提取可见文本 */
function elementText(tree: unknown, testId: string): string {
  const el = findElementByTestId(tree, testId);
  expect(el, `应存在元素 data-testid=${testId}`).not.toBeNull();
  return visibleTextOf(renderToStaticMarkup(el as ReactElement));
}

afterEach(() => {
  useFormationCoreModalStore.getState().setOpen(false);
  Object.assign(useFormationCoreModalStore.getInitialState(), useFormationCoreModalStore.getState());
});

/* ------------------------------- 用例 ------------------------------- */

describe('Wave 7B · T7-B1 洛书·阵核拼图 UI', () => {
  it('13. 入口打开面板：4×4 共 16 格渲染，背包卡片显示中文属性与品阶，点击棋子给出选中提示', async () => {
    // ref: 任务卡 T7-B1 §三 前端测试 1；seed board.width=4 height=4
    const { api, getState } = makeMockApi();
    const s1 = makeState([makeBagPiece()]);
    getState.mockResolvedValue(s1);
    const { pushToast } = makeToasts();

    // 菜单兜底入口：GameplayMenuDock 内 DockButton 打开 store → HudRoot 的 Host 渲染弹窗
    // ref: 任务卡 T7-B1 §三 前端测试 2（菜单兜底入口可达）
    const dockHtml = renderToStaticMarkup(<FormationCoreDockButton playerLevel={1} />);
    const dockTag = tagOf(dockHtml, 'wave7-dock-formation-core');
    expect(dockTag).toContain('data-testid="wave7-dock-formation-core"');
    expect(minHeightPxOf(dockTag)).toBeGreaterThanOrEqual(44); // ref: WebView 110 触控目标 ≥44px
    expect(/\sdisabled/.test(dockTag)).toBe(false); // ref: formation 解锁门槛 Lv.1，playerLevel=1 应放行
    // 真实入口 onClick 复用 handleFormationCoreDockClick；解锁时返回 true 并打开浮层
    expect(handleFormationCoreDockClick(true)).toBe(true);
    expect(useFormationCoreModalStore.getState().open).toBe(true);

    // zustand v4 SSR 需同步 getInitialState 快照
    Object.assign(useFormationCoreModalStore.getInitialState(), useFormationCoreModalStore.getState());
    const hostHtml = renderToStaticMarkup(<FormationCoreModalHost />);
    expect(hostHtml).toContain('data-testid="formation-core-dialog"');
    expect(hostHtml).toContain('洛书·阵核');
    expect(hostHtml).toContain('data-testid="formation-core-panel"');

    // 面板数据加载
    const controller = createFormationCoreController({ api, pushToast, genRequestId: () => 'fc-test-1' });
    await controller.refresh();
    expect(getState).toHaveBeenCalledTimes(1);
    const tree = FormationCorePanelView({ ui: controller.getState(), actions: controller });
    const html = renderToStaticMarkup(tree);
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        // ref: seed board 4×4，共 16 个可点击棋盘格
        expect(html).toContain(`data-testid="fc-cell-${x}-${y}"`);
      }
    }
    // 主位角标：y<2 的 8 格为主位
    // ref: seed board.cells 前两行 isMain=true；board.mainNodeMultiplier=1.25
    expect(textOf(html, 'fc-cell-0-0')).toContain('主');
    expect(textOf(html, 'fc-cell-0-2')).not.toContain('主');
    expect(html).toContain('×1.25');

    // 背包卡片中文属性与品阶
    // ref: seed pieces 破军 rank=1 attribute=dmgBonus → rankLabel 一阶 / 伤害加成 +1.50%
    const bagHtml = renderToStaticMarkup(findElementByTestId(tree, 'fc-bag-piece-p1') as ReactElement);
    expect(bagHtml).toContain('破军');
    expect(bagHtml).toContain('伤害加成');
    expect(bagHtml).toContain('一阶');
    expect(bagHtml).toContain('Lv.1');
    expect(bagHtml).toContain('+1.50%');
    // 未选中前无选中操作条
    expect(findElementByTestId(tree, 'fc-selected-actions')).toBeNull();

    // 点击棋子 → 中文选中提示
    await clickTestId(tree, 'fc-bag-piece-p1');
    const st = controller.getState();
    expect(st.selectedUid).toBe('p1');
    expect(st.notice).toContain('破军');
    expect(st.notice).toContain('棋盘');
    const html2 = renderView(controller);
    expect(textOf(html2, 'fc-action-message')).toContain('破军');
    expect(findElementByTestId(FormationCorePanelView({ ui: st, actions: controller }), 'fc-selected-actions')).not.toBeNull();
  });

  it('13b. 写死校验：4×4 棋盘恰好渲染 16 个 fc-cell 按钮', async () => {
    // ref: 任务卡 T7-B1 前端测试 1「应能找到共 4×4=16 个 fc-cell-* 元素」
    const { api, getState } = makeMockApi();
    getState.mockResolvedValue(makeState([makeBagPiece()]));
    const { pushToast } = makeToasts();
    const controller = createFormationCoreController({ api, pushToast });
    await controller.refresh();
    const html = renderView(controller);
    const count = (html.match(/data-testid="fc-cell-/g) ?? []).length;
    expect(count).toBe(16);
  });

  it('14. 点击棋盘格立即调用 place（nodeX/nodeY/rotated），成功返回新快照后棋盘出现棋子与全队加成', async () => {
    // ref: 任务卡 T7-B1 §三 前端测试 3
    const { api, getState, place } = makeMockApi();
    const s1 = makeState([makeBagPiece()]);
    const placedPiece = makeBagPiece({
      placed: 1,
      nodeX: 0,
      nodeY: 0,
      rotated: 0,
      currentValue: 0.0188,
    });
    const s2 = makeState([placedPiece], {
      effects: { ...ZERO_EFFECTS, dmgBonus: 0.0188 },
      actionMessage: '已放置「破军」',
    });
    getState.mockResolvedValue(s1);
    place.mockResolvedValue(s2);
    const { toasts, pushToast } = makeToasts();
    const controller = createFormationCoreController({ api, pushToast, genRequestId: () => 'fc-test-2' });
    await controller.refresh();
    await clickTestId(FormationCorePanelView({ ui: controller.getState(), actions: controller }), 'fc-bag-piece-p1');
    // 点棋盘第 1 格 (x=0,y=0) 立即落位
    await clickTestId(FormationCorePanelView({ ui: controller.getState(), actions: controller }), 'fc-cell-0-0');
    // ref: 任务卡 T7-B1 落位请求体 { pieceUid, nodeX, nodeY, rotated }
    expect(place).toHaveBeenCalledTimes(1);
    expect(place).toHaveBeenCalledWith({ pieceUid: 'p1', nodeX: 0, nodeY: 0, rotated: 0 });
    const html = renderView(controller);
    const tree2 = FormationCorePanelView({ ui: controller.getState(), actions: controller });
    // 棋盘格出现棋子名称与等级（seed 破军 / Lv.1）
    const cellText = elementText(tree2, 'fc-cell-0-0');
    expect(cellText).toContain('破军');
    expect(cellText).toContain('Lv.1');
    // 全队总加成：0.015 * 1.25 = 0.01875 → round4 0.0188 → 1.88%
    // ref: seed board.mainNodeMultiplier=1.25；任务卡示例「伤害加成 +1.88%」
    expect(elementText(tree2, 'fc-effect-dmgBonus')).toContain('伤害加成');
    expect(elementText(tree2, 'fc-effect-dmgBonus')).toContain('+1.88%');
    // 已放置后背包区不再展示该棋子
    expect(findElementByTestId(FormationCorePanelView({ ui: controller.getState(), actions: controller }), 'fc-bag-piece-p1')).toBeNull();
    expect(toasts.some((t) => t.tone === 'error')).toBe(false);
  });

  it('14b. 对空棋盘无选中直接点击棋盘格 → 提示先选棋子且不调用 place', async () => {
    // ref: 任务卡 T7-B1 控制器「未选中时点击格子给出中文提示」
    const { api, getState, place } = makeMockApi();
    getState.mockResolvedValue(makeState([makeBagPiece()]));
    const { pushToast } = makeToasts();
    const controller = createFormationCoreController({ api, pushToast });
    await controller.refresh();
    await clickTestId(FormationCorePanelView({ ui: controller.getState(), actions: controller }), 'fc-cell-1-1');
    expect(place).not.toHaveBeenCalled();
    expect(controller.getState().notice).toContain('棋子');
  });

  it('15. 旋转预览、已上阵棋子原地旋转，place 400 重叠错误显示中文 toast 且不崩溃', async () => {
    // ref: 任务卡 T7-B1 §三 前端测试 4
    const { api, getState, place } = makeMockApi();
    getState.mockResolvedValue(makeState([makeBagPiece()]));
    const { toasts, pushToast } = makeToasts();
    const controller = createFormationCoreController({ api, pushToast });
    await controller.refresh();
    const tree0 = FormationCorePanelView({ ui: controller.getState(), actions: controller });
    await clickTestId(tree0, 'fc-bag-piece-p1');
    // 背包棋子旋转：只更新预览角度，不发请求
    await clickTestId(FormationCorePanelView({ ui: controller.getState(), actions: controller }), 'fc-btn-rotate');
    expect(controller.getState().previewRotated).toBe(1);
    expect(place).not.toHaveBeenCalled();

    // 已上阵棋子：点其所在格选中，再旋转 → 原地 place 带新 rotated=1
    const { api: api2, getState: getState2, place: place2 } = makeMockApi();
    const placedPiece = makeBagPiece({ placed: 1, nodeX: 0, nodeY: 0, rotated: 0 });
    const sPlaced = makeState([placedPiece]);
    getState2.mockResolvedValue(sPlaced);
    // ref: 任务卡「失败时 toast 使用服务端返回的中文错误信息」（如「该位置与其他阵核棋子重叠，请换一格放置」）
    place2.mockRejectedValue(new Error('该位置与其他阵核棋子重叠，请换一格放置'));
    const { toasts: toasts2, pushToast: pushToast2 } = makeToasts();
    const c2 = createFormationCoreController({ api: api2, pushToast: pushToast2 });
    await c2.refresh();
    const t1 = FormationCorePanelView({ ui: c2.getState(), actions: c2 });
    await clickTestId(t1, 'fc-cell-0-0');
    expect(c2.getState().selectedUid).toBe('p1');
    await clickTestId(FormationCorePanelView({ ui: c2.getState(), actions: c2 }), 'fc-btn-rotate');
    expect(place2).toHaveBeenCalledTimes(1);
    expect(place2).toHaveBeenCalledWith({ pieceUid: 'p1', nodeX: 0, nodeY: 0, rotated: 1 });
    const lastToast = toasts2[toasts2.length - 1];
    expect(lastToast?.tone).toBe('error');
    expect(lastToast?.message).toContain('重叠');
    expect(c2.getState().conflictReason).toContain('重叠');
    // 原数据保持不变，可继续渲染
    expect(c2.getState().data?.pieces[0]?.rotated).toBe(0);
    expect(() => renderView(c2)).not.toThrow();
    expect(toasts.length).toBeGreaterThanOrEqual(0);
  });

  it('16. 升级携带非空 requestId 并刷新等级；canUpgrade=false 时只显示 upgradeBlockReason 不调 API', async () => {
    // ref: 任务卡 T7-B1 §三 前端测试 4（升级 / 不可升级）
    const { api, getState, upgrade } = makeMockApi();
    const s1 = makeState([makeBagPiece()], { level: 0 });
    const upgradedPiece = makeBagPiece({
      level: 2,
      currentValue: 0.0195,
      nextLevelValue: null,
      upgradeCosts: [],
      canUpgrade: false,
      upgradeBlockReason: '需要突破至第 1 阶后继续升级',
      decomposeRefund: 30,
    });
    const s2 = makeState([upgradedPiece], { level: 1, actionMessage: '升级成功，阵核总等级提升至 Lv.1' });
    getState.mockResolvedValue(s1);
    upgrade.mockResolvedValue(s2);
    const { toasts, pushToast } = makeToasts();
    const controller = createFormationCoreController({ api, pushToast, genRequestId: () => 'fc-test-req-0001' });
    await controller.refresh();
    await clickTestId(FormationCorePanelView({ ui: controller.getState(), actions: controller }), 'fc-bag-piece-p1');
    await clickTestId(FormationCorePanelView({ ui: controller.getState(), actions: controller }), 'fc-btn-upgrade');
    expect(upgrade).toHaveBeenCalledTimes(1);
    expect(upgrade).toHaveBeenCalledWith({ pieceUid: 'p1', requestId: 'fc-test-req-0001' });
    const html = renderView(controller);
    const treeAfter = FormationCorePanelView({ ui: controller.getState(), actions: controller });
    // 刷新后总等级 Lv.1、棋子 Lv.2
    // ref: seed upgrades; 任务卡「刷新等级/总等级」
    expect(html).toContain('阵核等级 Lv.1');
    expect(elementText(treeAfter, 'fc-selected-actions')).toContain('Lv.2');
    // 下一次不可升级：不调 API，显示 blockReason
    await clickTestId(FormationCorePanelView({ ui: controller.getState(), actions: controller }), 'fc-btn-upgrade');
    expect(upgrade).toHaveBeenCalledTimes(1);
    const lastToast = toasts[toasts.length - 1];
    expect(lastToast?.tone).toBe('info');
    expect(lastToast?.message).toContain('需要突破至第 1 阶');
    const html2 = renderView(controller);
    expect(textOf(html2, 'fc-upgrade-block-reason')).toContain('需要突破至第 1 阶后继续升级');
  });

  it('17. 分解必须二次确认；确认后携带 requestId 调 decompose 并 toast 显示洛书精华数量；已上阵棋子无分解按钮', async () => {
    // ref: 任务卡 T7-B1 §三 前端测试 5；seed decomposeRule 20*1 + 5*1 = 25
    const { api, getState, decompose } = makeMockApi();
    const s1 = makeState([makeBagPiece()]);
    const s2 = makeState([], {
      formationSetCurrency: 25,
      actionMessage: '分解成功，获得洛书精华 ×25',
    });
    getState.mockResolvedValue(s1);
    decompose.mockResolvedValue(s2);
    const { toasts, pushToast } = makeToasts();
    const controller = createFormationCoreController({ api, pushToast, genRequestId: () => 'fc-test-decompose-1' });
    await controller.refresh();
    await clickTestId(FormationCorePanelView({ ui: controller.getState(), actions: controller }), 'fc-bag-piece-p1');
    await clickTestId(FormationCorePanelView({ ui: controller.getState(), actions: controller }), 'fc-btn-decompose');
    // 第一次点击只弹二次确认，不调用接口
    expect(decompose).not.toHaveBeenCalled();
    const confirmHtml = renderView(controller);
    expect(textOf(confirmHtml, 'fc-decompose-confirm')).toContain('25');
    expect(textOf(confirmHtml, 'fc-decompose-confirm')).toContain('确认');
    await clickTestId(FormationCorePanelView({ ui: controller.getState(), actions: controller }), 'fc-btn-decompose-confirm');
    expect(decompose).toHaveBeenCalledTimes(1);
    expect(decompose).toHaveBeenCalledWith({ pieceUid: 'p1', requestId: 'fc-test-decompose-1' });
    const lastToast = toasts[toasts.length - 1];
    expect(lastToast?.tone).toBe('success');
    expect(lastToast?.message).toContain('洛书精华');
    expect(lastToast?.message).toContain('25');
    expect(controller.getState().data?.pieces.length).toBe(0);
    expect(controller.getState().data?.formationSetCurrency).toBe(25);
    expect(renderView(controller)).toContain('洛书精华：25');

    // 已上阵棋子：不渲染分解按钮，控制器直接调用也被拒绝并给出中文提示
    const { api: api2, getState: getState2, decompose: decompose2 } = makeMockApi();
    getState2.mockResolvedValue(makeState([makeBagPiece({ placed: 1, nodeX: 0, nodeY: 0 })]));
    const { toasts: toasts2, pushToast: pushToast2 } = makeToasts();
    const c2 = createFormationCoreController({ api: api2, pushToast: pushToast2 });
    await c2.refresh();
    const t2 = FormationCorePanelView({ ui: c2.getState(), actions: c2 });
    await clickTestId(t2, 'fc-cell-0-0');
    const t2b = FormationCorePanelView({ ui: c2.getState(), actions: c2 });
    expect(findElementByTestId(t2b, 'fc-btn-decompose')).toBeNull();
    c2.decompose();
    expect(c2.getState().confirmDecomposeUid).toBeNull();
    expect(decompose2).not.toHaveBeenCalled();
    expect(toasts2[toasts2.length - 1]?.message).toContain('请先卸下');
  });

  it('18. 可见文案全中文，不出现内部英文键；凝练与突破按钮存在且触控高度 ≥44px', async () => {
    // ref: 任务卡 T7-B1 §三 前端测试 5（文案全中文无内部字段名）
    const { api, getState } = makeMockApi();
    getState.mockResolvedValue(makeState([makeBagPiece()]));
    const { pushToast } = makeToasts();
    const controller = createFormationCoreController({ api, pushToast });
    await controller.refresh();
    await clickTestId(FormationCorePanelView({ ui: controller.getState(), actions: controller }), 'fc-bag-piece-p1');
    const html = renderView(controller);
    const text = visibleTextOf(html);
    expect(/[\u4e00-\u9fff]/.test(text)).toBe(true);
    for (const forbidden of [
      'dmgBonus',
      'pieceType',
      'currentValue',
      'attributeLabel',
      'nodeX',
      'rotated',
      'placed',
      'upgradeBlockReason',
      'formationSetCurrency',
      'undefined',
      'NaN',
    ]) {
      expect(text, `可见文本不应出现内部字段 ${forbidden}`).not.toContain(forbidden);
    }
    const rootHtml = renderToStaticMarkup(FormationCorePanelView({ ui: controller.getState(), actions: controller }));
    const rootTree = FormationCorePanelView({ ui: controller.getState(), actions: controller });
    for (const id of ['fc-btn-forge', 'fc-btn-limit-break', 'fc-btn-rotate', 'fc-btn-upgrade']) {
      const tag = tagOf(rootHtml, id);
      expect(tag, `按钮 ${id} 应存在`).toContain(`data-testid="${id}"`);
      expect(minHeightPxOf(tag), `按钮 ${id} 触控高度应 ≥44px`).toBeGreaterThanOrEqual(44);
    }
    // 凝练按钮展示种子 forgeCost（铜钱 30,000 · 灵气 300），非硬编码
    expect(elementText(rootTree, 'fc-btn-forge')).toContain('30,000');
    expect(elementText(rootTree, 'fc-btn-forge')).toContain('300');
  });

  it('19. 等级不足时菜单入口禁用：playerLevel=0 禁止打开且显示解锁等级', () => {
    // ref: 任务卡 T7-B1「未解锁禁用」；GAMEPLAY_UNLOCK_RULES formation minLevel=1
    const html = renderToStaticMarkup(<FormationCoreDockButton playerLevel={0} />);
    const tag = tagOf(html, 'wave7-dock-formation-core');
    expect(/\sdisabled/.test(tag)).toBe(true);
    expect(html).toContain('主公 Lv.1 解锁');
    expect(handleFormationCoreDockClick(false)).toBe(false);
    expect(useFormationCoreModalStore.getState().open).toBe(false);
  });

  it('20. 浮层开启后必须带 pointer-events-auto 脱离 HudRoot 穿透屏蔽、联动收起玩法抽屉且关闭按钮可直接关闭', () => {
    useUiStore.getState().setGameplayMenuOpen(true);
    expect(handleFormationCoreDockClick(true)).toBe(true);
    expect(useUiStore.getState().gameplayMenuOpen).toBe(false);

    Object.assign(useFormationCoreModalStore.getInitialState(), useFormationCoreModalStore.getState());
    const hostHtml = renderToStaticMarkup(<FormationCoreModalHost />);
    const dialogTag = tagOf(hostHtml, 'formation-core-dialog');
    expect(dialogTag).toContain('pointer-events-auto');
    expect(hostHtml).toContain('data-testid="formation-core-dialog-close"');

    useFormationCoreModalStore.getState().closeModal();
    Object.assign(useFormationCoreModalStore.getInitialState(), useFormationCoreModalStore.getState());
    expect(renderToStaticMarkup(<FormationCoreModalHost />)).toBe('');
  });
});
