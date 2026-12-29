/**
 * Wave 6C · T6C-3 主城清剿怪物 — 客户端展示、交互禁用态与网络契约单测。
 *
 * 约束：
 * - 不引入 jsdom / testing-library；用 react-dom/server 静态渲染与流式渲染断言首屏各状态
 *   （loading / error / ready / empty / 好友协助 / 次数上限）与按钮启用禁用，并对渲染出的真实
 *   onClick prop / ui-store / ModalHost 流出链路做行为断言；
 * - 3D 战报回放复用既有观战管线（mock `openReportReplay`），不启动 Three.js；
 * - `apiRequest` 用 mock 捕获路径 / 方法 / 请求体 / Zod Schema 身份；
 * - 每条业务断言均带 `// ref:` 权威出处（任务单 / 共享 Schema 契约 / 原版表与反编译 C# / 审计缺陷项）。
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ReactElement } from 'react';
import { renderToReadableStream, renderToStaticMarkup } from 'react-dom/server';
import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CapitalFriendMonsterAssistResponseSchema,
  CapitalFriendMonstersResponseSchema,
  CapitalMonsterBattleResponseSchema,
  CapitalMonsterClearResponseSchema,
  CapitalMonsterRefreshResponseSchema,
  CapitalMonstersResponseSchema,
  type CapitalFriendMonstersResponse,
  type CapitalMonster,
  type CapitalMonstersResponse,
} from '@js/shared';
import type { Wp14bFriendCard } from '@js/shared';

const { apiRequestMock, openReportReplayMock } = vi.hoisted(() => ({
  apiRequestMock: vi.fn(),
  openReportReplayMock: vi.fn(),
}));

vi.mock('../net/http', () => ({
  apiRequest: apiRequestMock,
  // ModalHost → AuthModal → auth-store 模块加载期会注册 token/401 钩子；单测不触网，仅需占位
  setAuthTokenProvider: () => undefined,
  setUnauthorizedHandler: () => undefined,
  ApiClientError: class ApiClientError extends Error {
    status = 0;
    code = 'UNKNOWN';
  },
}));
vi.mock('../ui/panels/wp15/Wp15Shared', () => ({ openReportReplay: openReportReplayMock }));
vi.mock('../scenes/capital/CameraRig', () => ({ isDragGestureActive: () => false }));

import { capitalMonstersApi } from '../net/capital-monsters-api';
import { CapitalMonsterBubbles } from '../scenes/capital/CapitalMonsterBubbles';
import {
  BUILDING_LAYOUT,
  BUILDING_ORDER,
  CAMERA_FAR,
  CAMERA_FOV,
  CAMERA_LOOK_Y,
  CAMERA_NEAR,
  GROUND_Y,
  ISLAND_RADIUS,
} from '../scenes/capital/layout';
import { useUiStore } from '../stores/ui-store';
import { ModalHost } from '../ui/overlays/ModalHost';
import { CapitalMonsterEntryButton } from '../ui/panels/capital/CapitalMonsterEntryButton';
import { openCapitalFriendAssistModal } from '../ui/panels/capital/capital-monsters-bus';
import { FriendCardView } from '../ui/panels/wp14b/FriendCardView';
import {
  CapitalMonstersPanel,
  canAssistMonster,
  canBattleMonster,
  canClearMonster,
  defaultMonsterReplay,
  formatMonsterCoords,
  monsterErrorText,
  monsterStatusLabel,
  type CapitalMonsterReplayPayload,
} from '../ui/panels/capital/CapitalMonstersPanel';

const CLIENT_SRC = path.resolve(__dirname, '..');
const FIXED_NOW = 1_718_600_000_000;
const DATE_KEY = '2026-06-18';

/* ------------------------------- 测试夹具 ------------------------------- */

function makeMonster(overrides: Partial<CapitalMonster> = {}): CapitalMonster {
  return {
    id: '1',
    spawnId: 1,
    areaId: 1,
    typeId: 0,
    typeName: '小妖',
    modelName: 'battle/beast02',
    bonusRatio: 100,
    position: { x: -6.1234, y: 0, z: 7.9876 },
    rotation: { x: 0, y: 135, z: 0 },
    status: 'active',
    hp: 100,
    maxHp: 100,
    spawnedAt: FIXED_NOW,
    dateKey: DATE_KEY,
    clearedAt: null,
    rewards: [{ type: 'SPIRIT', amount: 1200 }],
    ...overrides,
  };
}

function makeState(
  monsters: CapitalMonster[],
  overrides: Partial<CapitalMonstersResponse> = {},
): CapitalMonstersResponse {
  return {
    dateKey: DATE_KEY,
    cycleStart: FIXED_NOW - 3_600_000,
    // 相对当前时间给足 2 小时，静态渲染倒计时文案恒为「距下次刷新：01:59:xx / 02:00:00」
    nextRefreshAt: Date.now() + 7_200_000,
    cycleMs: 86_400_000,
    monsters,
    ...overrides,
  };
}

const ACTIVE_MONSTER = makeMonster({ id: '1', spawnId: 1, status: 'active', hp: 100, maxHp: 100 });
const DEFEATED_MONSTER = makeMonster({
  id: '2',
  spawnId: 2,
  typeName: '老妖',
  modelName: 'battle/birdman01',
  status: 'defeated',
  hp: 0,
  maxHp: 100,
  rewards: [{ type: 'ITEM', itemId: '1001', amount: 3 }],
});
const CLEARED_MONSTER = makeMonster({
  id: '3',
  spawnId: 3,
  typeName: '魔王',
  modelName: 'battle/fire01',
  status: 'cleared',
  hp: 0,
  maxHp: 300,
  clearedAt: FIXED_NOW + 60_000,
  rewards: [],
});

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

function isDisabled(html: string, testId: string): boolean {
  return /\sdisabled(=|\s|>)/.test(tagOf(html, testId));
}

/** React 元素树里按 data-testid 找到真实渲染出的元素（用于调用其 onClick prop，SSR 无 DOM 派发） */
function findElementByTestId(
  node: unknown,
  testId: string,
): ReactElement<{ onClick?: () => void }> | null {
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
  if (el.props && el.props['data-testid'] === testId) {
    return el as unknown as ReactElement<{ onClick?: () => void }>;
  }
  const children = el.props?.['children'];
  return children === undefined ? null : findElementByTestId(children, testId);
}

/** 服务端流式渲染 ModalHost（等待 lazy 面板解析完成），返回最终 HTML */
async function renderHost(): Promise<string> {
  const stream = await renderToReadableStream(<ModalHost />);
  await stream.allReady;
  return new Response(stream).text();
}

/**
 * zustand v4 的 SSR 快照取 api.getState 之外的 getInitialState() 对象引用；
 * 测试里把当前 ui-store 状态同步进该初始状态对象，ModalHost 才会按当前 modalStack 渲染。
 */
function syncUiSnapshotForSsr(): void {
  Object.assign(useUiStore.getInitialState(), useUiStore.getState());
}

/** 从按钮 class 中解析 Tailwind 最小高度（min-h-11=44px、min-h-[52px]=52px），校验触控基线 ≥44px */
function minHeightPxOf(tag: string): number {
  const match = tag.match(/min-h-(?:\[(\d+)px\]|(\d+))/);
  if (!match) return 0;
  if (match[1]) return Number(match[1]);
  return Number(match[2]) * 4; // Tailwind 间距刻度 1 = 0.25rem = 4px
}

/* ------------------------------- 测试用例 ------------------------------- */

beforeEach(() => {
  apiRequestMock.mockReset();
  openReportReplayMock.mockReset();
});

describe('capital-monsters-api 网络契约', () => {
  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 REST 列表（GET /capital/monsters）
  it('list 请求 GET /capital/monsters 并附带 CapitalMonstersResponseSchema', async () => {
    const fixture = makeState([ACTIVE_MONSTER]);
    apiRequestMock.mockResolvedValue(fixture);

    const result = await capitalMonstersApi.list();

    expect(apiRequestMock).toHaveBeenCalledTimes(1);
    expect(apiRequestMock).toHaveBeenCalledWith('/capital/monsters', {
      schema: CapitalMonstersResponseSchema,
    });
    expect(result).toBe(fixture);
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 REST 列表（POST /capital/monsters/refresh）
  it('refresh 请求 POST /capital/monsters/refresh 并附带 CapitalMonsterRefreshResponseSchema', async () => {
    const fixture = { refreshed: true, spawned: 5, dateKey: DATE_KEY, nextRefreshAt: 0, monsters: [] };
    apiRequestMock.mockResolvedValue(fixture);

    const result = await capitalMonstersApi.refresh();

    expect(apiRequestMock).toHaveBeenCalledWith('/capital/monsters/refresh', {
      method: 'POST',
      body: {},
      schema: CapitalMonsterRefreshResponseSchema,
    });
    expect(result).toBe(fixture);
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 REST 列表（POST /capital/monsters/:id/battle）
  it('battle 请求 POST /capital/monsters/:id/battle 并附带 CapitalMonsterBattleResponseSchema', async () => {
    const fixture = { monster: DEFEATED_MONSTER, won: true, battleReport: {}, replayId: 'r1', nextRefreshAt: 0 };
    apiRequestMock.mockResolvedValue(fixture);

    const result = await capitalMonstersApi.battle('2');

    expect(apiRequestMock).toHaveBeenCalledWith('/capital/monsters/2/battle', {
      method: 'POST',
      body: {},
      schema: CapitalMonsterBattleResponseSchema,
    });
    expect(result).toBe(fixture);
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 REST 列表（POST /capital/monsters/:id/clear）
  it('clear 请求 POST /capital/monsters/:id/clear 并附带 CapitalMonsterClearResponseSchema', async () => {
    const fixture = { monster: CLEARED_MONSTER, alreadyCleared: false, rewards: [], nextRefreshAt: 0 };
    apiRequestMock.mockResolvedValue(fixture);

    const result = await capitalMonstersApi.clear('3');

    expect(apiRequestMock).toHaveBeenCalledWith('/capital/monsters/3/clear', {
      method: 'POST',
      body: {},
      schema: CapitalMonsterClearResponseSchema,
    });
    expect(result).toBe(fixture);
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 REST 列表（GET /capital/friends/:friendId/monsters）
  it('friendMonsters 请求 GET /capital/friends/:friendId/monsters 并附带 CapitalFriendMonstersResponseSchema', async () => {
    const fixture = {
      friendId: 'f1',
      friendName: '青云道友',
      dateKey: DATE_KEY,
      nextRefreshAt: 0,
      monsters: [],
      assistsToday: 0,
      dailyLimit: 5,
      remainingAssists: 5,
    };
    apiRequestMock.mockResolvedValue(fixture);

    const result = await capitalMonstersApi.friendMonsters('f1');

    expect(apiRequestMock).toHaveBeenCalledWith('/capital/friends/f1/monsters', {
      schema: CapitalFriendMonstersResponseSchema,
    });
    expect(result).toBe(fixture);
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 REST 列表（POST /capital/friends/:friendId/monsters/:id/assist）
  it('assist 请求 POST /capital/friends/:friendId/monsters/:id/assist 并对路径参数做 URI 编码', async () => {
    const fixture = {
      friendId: 'f1',
      friendName: '青云道友',
      monster: DEFEATED_MONSTER,
      won: true,
      battleReport: {},
      replayId: 'r2',
      rewards: [],
      assistsToday: 1,
      dailyLimit: 5,
      remainingAssists: 4,
    };
    apiRequestMock.mockResolvedValue(fixture);

    const result = await capitalMonstersApi.assist('f/1', '2');

    expect(apiRequestMock).toHaveBeenCalledWith('/capital/friends/f%2F1/monsters/2/assist', {
      method: 'POST',
      body: {},
      schema: CapitalFriendMonsterAssistResponseSchema,
    });
    expect(result).toBe(fixture);
  });
});

describe('CapitalMonstersPanel 首屏三态', () => {
  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 前端「空/加载/错误/禁用态齐全」
  it('未注入 initialState 时渲染加载态（aria-busy + 加载文案）', () => {
    const html = renderToStaticMarkup(<CapitalMonstersPanel />);

    expect(html).toContain('data-testid="capital-monsters-panel"');
    expect(html).toContain('data-state="loading"');
    expect(tagOf(html, 'capital-monsters-panel')).toContain('aria-busy="true"');
    expect(html).toContain('正在打探主城怪物动向…');
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 前端「错误态」
  it('注入 initialError 且无名单时渲染错误态 + 可用的重新加载按钮', () => {
    const html = renderToStaticMarkup(
      <CapitalMonstersPanel initialState={null} initialError="网络开小差" />,
    );

    expect(html).toContain('data-state="error"');
    expect(textOf(html, 'capital-monsters-error')).toContain('加载主城怪物失败：网络开小差');
    expect(html).toContain('data-testid="capital-monsters-retry"');
    expect(isDisabled(html, 'capital-monsters-retry')).toBe(false);
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 前端「面板列出怪物、位置、状态、刷新/战斗/驱怪按钮」
  it('就绪态渲染名单：存活/已击败/已清剿三态徽标、坐标、奖励、倒计时与汇总计数', () => {
    const html = renderToStaticMarkup(
      <CapitalMonstersPanel initialState={makeState([ACTIVE_MONSTER, DEFEATED_MONSTER, CLEARED_MONSTER])} />,
    );

    expect(html).toContain('data-state="ready"');
    // ref: packages/shared/src/schemas/wave6c-capital-monsters.schema.ts:18 CapitalMonsterStatusSchema
    expect(textOf(html, 'capital-monsters-count-active')).toBe('1 只');
    expect(textOf(html, 'capital-monsters-count-defeated')).toBe('1 只');
    expect(textOf(html, 'capital-monsters-count-cleared')).toBe('1 只');
    expect(textOf(html, 'capital-monsters-date')).toBe(DATE_KEY);
    expect(html).toContain('距下次刷新：');

    // ref: docs/plans/WAVE-6C-TASK-LIST.md:63 面板列出怪物状态；packages/shared/src/schemas/wave6c-capital-monsters.schema.ts:7 status 流转语义
    expect(textOf(html, 'monster-status-1')).toBe('存活');
    expect(textOf(html, 'monster-status-2')).toBe('已击败 · 待清剿');
    expect(textOf(html, 'monster-status-3')).toBe('已清剿');
    // ref: packages/shared/src/schemas/wave6c-capital-monsters.schema.ts:7 status 流转语义
    expect(textOf(html, 'monster-hp-1')).toContain('气血 100 / 100');
    expect(textOf(html, 'monster-hp-2')).toContain('气血 0 / 100');
    // ref: docs/plans/WAVE-6C-TASK-LIST.md:63 面板列出清剿奖励；packages/shared/src/schemas/wave6c-capital-monsters.schema.ts RewardGrantSchema（SPIRIT/ITEM）
    expect(textOf(html, 'monster-rewards-1')).toBe('清剿奖励：灵气 +1,200');
    expect(textOf(html, 'monster-rewards-2')).toBe('清剿奖励：道具 ×3');
    expect(textOf(html, 'monster-rewards-3')).toBe('清剿奖励：无额外奖励');
    // ref: docs/plans/WAVE-6C-TASK-LIST.md:63 面板列出怪物与位置；js-origin/extracted/tables/device/building_monsters.json position 三段坐标
    expect(html).toContain('区域 1 · 坐标 (-6.12, 7.99)');
    expect(html).toContain('模型 battle/beast02');

    // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 按钮与状态门禁（存活可挑战、已击败可清剿、已清剿全禁）
    expect(isDisabled(html, 'monster-battle-1')).toBe(false);
    expect(textOf(html, 'monster-battle-1')).toBe('挑战');
    expect(isDisabled(html, 'monster-clear-1')).toBe(true);
    expect(textOf(html, 'monster-clear-1')).toBe('清剿（需先击败）');

    expect(isDisabled(html, 'monster-battle-2')).toBe(true);
    expect(textOf(html, 'monster-battle-2')).toBe('已击败');
    expect(isDisabled(html, 'monster-clear-2')).toBe(false);
    expect(textOf(html, 'monster-clear-2')).toBe('清剿领奖');

    expect(isDisabled(html, 'monster-battle-3')).toBe(true);
    expect(textOf(html, 'monster-battle-3')).toBe('已清剿');
    expect(isDisabled(html, 'monster-clear-3')).toBe(true);
    expect(textOf(html, 'monster-clear-3')).toBe('已清剿');

    // 无战报时「回放最近战报」禁用；刷新按钮可用
    expect(isDisabled(html, 'capital-monsters-replay-last')).toBe(true);
    expect(isDisabled(html, 'capital-monsters-refresh')).toBe(false);
    // 未传 onClose 不渲染关闭按钮
    expect(html).not.toContain('data-testid="capital-monsters-close"');
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 前端「空态齐全」
  it('空名单渲染空态提示，且不渲染列表', () => {
    const html = renderToStaticMarkup(<CapitalMonstersPanel initialState={makeState([])} />);

    expect(html).toContain('data-state="ready"');
    expect(html).toContain('data-testid="capital-monsters-empty"');
    expect(html).toContain('主城暂未发现怪物盘踞');
    expect(html).not.toContain('data-testid="capital-monsters-list"');
    expect(html).not.toContain('data-testid="monster-card-');
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 前端「关闭入口由外部注入」
  it('传入 onClose 时渲染可点击的关闭按钮（aria-label 可达）', () => {
    const html = renderToStaticMarkup(
      <CapitalMonstersPanel initialState={makeState([])} onClose={() => undefined} />,
    );

    expect(html).toContain('data-testid="capital-monsters-close"');
    expect(tagOf(html, 'capital-monsters-close')).toContain('aria-label="关闭主城怪物面板"');
    expect(isDisabled(html, 'capital-monsters-close')).toBe(false);
  });
});

describe('CapitalMonstersPanel 好友协助入口', () => {
  const FRIENDS = [{ id: 'f1', name: '青云道友', level: 42 }];

  function makeFriendView(
    overrides: Partial<CapitalFriendMonstersResponse> = {},
  ): CapitalFriendMonstersResponse {
    return {
      friendId: 'f1',
      friendName: '青云道友',
      dateKey: DATE_KEY,
      nextRefreshAt: Date.now() + 7_200_000,
      monsters: [
        makeMonster({ id: '5', spawnId: 5, typeName: '小妖', status: 'active', hp: 100, maxHp: 100 }),
        makeMonster({ id: '6', spawnId: 6, typeName: '变异魔王', status: 'defeated', hp: 0, maxHp: 100 }),
      ],
      assistsToday: 2,
      dailyLimit: 5,
      remainingAssists: 3,
      ...overrides,
    };
  }

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 好友协助入口（次数、奖励归协助者、上限）
  it('有好友且有视图时渲染好友按钮（aria-pressed）、协助次数与可协助/不可协助怪物', () => {
    const html = renderToStaticMarkup(
      <CapitalMonstersPanel
        initialState={makeState([ACTIVE_MONSTER])}
        friends={FRIENDS}
        initialFriendView={makeFriendView()}
      />,
    );

    expect(html).toContain('data-testid="capital-friends-section"');
    expect(tagOf(html, 'capital-friend-f1')).toContain('aria-pressed="true"');
    expect(textOf(html, 'capital-friend-f1')).toBe('青云道友');
    expect(html).toContain('data-testid="capital-friend-view"');
    expect(textOf(html, 'capital-friend-assists').replace(/\s+/g, ' ').trim()).toBe(
      '今日协助 2/5 次 · 剩余 3 次',
    );
    expect(html).not.toContain('data-testid="capital-friend-limit-reached"');

  // ref: js-origin/source/Assembly-CSharp/BuildingMonsterScript.cs:433-468 协助胜利一律可击杀（超 5 次仅不发奖，文案 20186）
    expect(isDisabled(html, 'monster-assist-5')).toBe(false);
    expect(textOf(html, 'monster-assist-5')).toBe('协助讨伐');
    expect(isDisabled(html, 'monster-assist-6')).toBe(true);
    expect(textOf(html, 'monster-assist-6')).toBe('已击败');
    expect(textOf(html, 'friend-monster-status-6')).toBe('已击败 · 待清剿');
  });

  // ref: 原版 texts.json 20186「协助击杀已达5次，不再获得奖励」+ BuildingMonsterScript.cs 0x4C1 BattleEnd（超限仍可战斗击杀，仅 bonuses=null）
  it('协助奖励次数用尽时显示提示，但仍允许对存活怪物发起协助（不再发奖）', () => {
    const html = renderToStaticMarkup(
      <CapitalMonstersPanel
        initialState={makeState([ACTIVE_MONSTER])}
        friends={FRIENDS}
        initialFriendView={makeFriendView({ assistsToday: 5, remainingAssists: 0 })}
      />,
    );

    expect(html).toContain('data-testid="capital-friend-limit-reached"');
    expect(textOf(html, 'capital-friend-limit-reached')).toContain('不再获得奖励');
    expect(isDisabled(html, 'monster-assist-5')).toBe(false);
    expect(textOf(html, 'monster-assist-5')).toBe('协助击杀（无奖励）');
    // 已击败的怪物仍不可再次协助（由服务端 MONSTER_ALREADY_DEFEATED 保障）
    expect(isDisabled(html, 'monster-assist-6')).toBe(true);
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 前端「空态齐全（无好友 / 好友无怪物）」
  it('无好友渲染空态；有好友但未选时提示点击好友名', () => {
    const noFriends = renderToStaticMarkup(
      <CapitalMonstersPanel initialState={makeState([ACTIVE_MONSTER])} friends={[]} />,
    );
    expect(noFriends).toContain('data-testid="capital-friends-empty"');
    expect(noFriends).toContain('暂无好友');
    expect(noFriends).not.toContain('data-testid="capital-friends-list"');

    const hint = renderToStaticMarkup(
      <CapitalMonstersPanel
        initialState={makeState([])}
        friends={[...FRIENDS, { id: 'f2', name: '道友乙', level: 30 }]}
        initialFriendView={null}
      />,
    );
    expect(hint).toContain('data-testid="capital-friends-list"');
    expect(hint).toContain('data-testid="capital-friend-view-hint"');
    // ref: docs/plans/WAVE-6C-TASK-LIST.md:63 好友界面助战入口：进入好友主城怪物/协助视图
    expect(tagOf(hint, 'capital-friend-f1')).toContain('aria-pressed="true"');
    expect(tagOf(hint, 'capital-friend-f2')).toContain('aria-pressed="false"');
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 好友主城无怪物时的空态
  it('好友主城怪物为空时渲染好友空态，不渲染协助列表', () => {
    const html = renderToStaticMarkup(
      <CapitalMonstersPanel
        initialState={makeState([])}
        friends={FRIENDS}
        initialFriendView={makeFriendView({ monsters: [], assistsToday: 0, remainingAssists: 5 })}
      />,
    );

    expect(html).toContain('data-testid="capital-friend-monsters-empty"');
    expect(html).not.toContain('data-testid="capital-friend-monsters-list"');
    expect(html).not.toContain('data-testid="monster-assist-');
  });
});

describe('纯函数门禁与 3D 战报回放接入', () => {
  // ref: docs/plans/WAVE-6C-TASK-LIST.md:64 验收标准（状态门禁正反成双）
  it('canBattleMonster 仅对 active 为真，defeated/cleared 为假', () => {
    expect(canBattleMonster(ACTIVE_MONSTER)).toBe(true);
    expect(canBattleMonster(DEFEATED_MONSTER)).toBe(false);
    expect(canBattleMonster(CLEARED_MONSTER)).toBe(false);
  });

  it('canClearMonster 仅对 defeated 为真，active/cleared 为假', () => {
    expect(canClearMonster(DEFEATED_MONSTER)).toBe(true);
    expect(canClearMonster(ACTIVE_MONSTER)).toBe(false);
    expect(canClearMonster(CLEARED_MONSTER)).toBe(false);
  });

  // ref: js-origin/source/Assembly-CSharp/BuildingMonsterScript.cs:433-468 协助胜利一律结算击杀（超 5 次仅不发奖、文案 20186），
  //      因此入口只受「怪物仍存活」约束，剩余奖励次数为 0 也允许发起无奖励协助；已击败/已清剿不可协助
  it('canAssistMonster 仅要求怪物 active：剩余次数为 0 仍可协助（无奖励），defeated/cleared 拒绝', () => {
    expect(canAssistMonster(ACTIVE_MONSTER, 1)).toBe(true);
    expect(canAssistMonster(ACTIVE_MONSTER, 0)).toBe(true);
    expect(canAssistMonster(DEFEATED_MONSTER, 3)).toBe(false);
    expect(canAssistMonster(CLEARED_MONSTER, 3)).toBe(false);
  });

  it('monsterStatusLabel / formatMonsterCoords / monsterErrorText 文案符合预期', () => {
    expect(monsterStatusLabel('active')).toBe('存活');
    expect(monsterStatusLabel('defeated')).toBe('已击败 · 待清剿');
    expect(monsterStatusLabel('cleared')).toBe('已清剿');
    expect(formatMonsterCoords({ position: { x: -6.1234, y: 0, z: 7.9876 } })).toBe('(-6.12, 7.99)');
    expect(formatMonsterCoords({ position: { x: 0, y: 0, z: 0 } })).toBe('(0, 0)');
    expect(monsterErrorText(new Error('已达协助上限'))).toBe('已达协助上限');
    expect(monsterErrorText('  ')).toBe('请求失败，请稍后重试');
    expect(monsterErrorText(null)).toBe('请求失败，请稍后重试');
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md:63 T6C-3「优先复用既有回放组件」
  it('defaultMonsterReplay 以 source=city 复用既有观战回放，并透传胜负/标题/对手/奖励', () => {
    const payload: CapitalMonsterReplayPayload = {
      report: { winner: 'attacker', turns: [] } as never,
      won: true,
      title: '主城清剿 · 小妖',
      opponentName: '小妖',
      rewards: [{ type: 'SPIRIT', amount: 1200 }],
    };

    defaultMonsterReplay(payload);

    expect(openReportReplayMock).toHaveBeenCalledTimes(1);
    expect(openReportReplayMock).toHaveBeenCalledWith(payload.report, {
      won: true,
      title: '主城清剿 · 小妖',
      opponentName: '小妖',
      source: 'city',
      chapterName: '主城清剿',
      rewards: [{ type: 'SPIRIT', amount: 1200 }],
    });
  });

  it('回放管线抛出异常时不阻断面板（defaultMonsterReplay 吞掉并安全返回）', () => {
    openReportReplayMock.mockImplementation(() => {
      throw new Error('spectate unavailable');
    });

    expect(() =>
      defaultMonsterReplay({
        report: {} as never,
        won: false,
        title: 't',
        opponentName: '小妖',
        rewards: [],
      }),
    ).not.toThrow();
  });
});

describe('CapitalMonsterBubbles 气泡层与 WebView110 兼容门禁', () => {
  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3 前端「接入 3D：主城场景显示怪物模型/位置」
  it('气泡层仅渲染未清剿怪物：存活与已击败可见，已清剿隐藏', () => {
    const html = renderToStaticMarkup(
      <CapitalMonsterBubbles
        monsters={[ACTIVE_MONSTER, DEFEATED_MONSTER, CLEARED_MONSTER]}
        onSelect={() => undefined}
      />,
    );

    expect(html).toContain('data-testid="capital-monster-bubbles"');
    expect(html).toContain('data-testid="capital-monster-bubble-1"');
    expect(html).toContain('data-testid="capital-monster-bubble-2"');
    expect(html).not.toContain('data-testid="capital-monster-bubble-3"');
    // ref: docs/plans/WAVE-6C-TASK-LIST.md:63 前端「接入 3D：主城场景显示怪物模型/位置」
    expect(html).toContain('data-bubble-id="monster:1"');
    expect(html).toContain('data-bubble-id="monster:2"');
    expect(html).not.toContain('data-bubble-id="monster:3"');
    expect(html).toContain('存活 · 点击挑战');
    expect(html).toContain('已击败 · 点击清剿');
  });

  it('全部怪物已清剿时气泡层返回空（不占位）', () => {
    const html = renderToStaticMarkup(
      <CapitalMonsterBubbles monsters={[CLEARED_MONSTER]} onSelect={() => undefined} />,
    );
    expect(html).toBe('');
  });

  // ref: docs/AGENTS.md §3 运行与兼容审计「WebView 110 CSS 兼容与零表格/零黑话门禁」——对真实渲染输出断言
  it('面板/气泡渲染输出零 <table>、零 oklch(，所有怪物操作按钮 ≥44px 触控高度', () => {
    const panelHtml = renderToStaticMarkup(
      <CapitalMonstersPanel
        initialState={makeState([ACTIVE_MONSTER, DEFEATED_MONSTER, CLEARED_MONSTER])}
        friends={[]}
        initialFriendView={{
          friendId: 'f1',
          friendName: '青云道友',
          dateKey: DATE_KEY,
          nextRefreshAt: Date.now() + 7_200_000,
          monsters: [ACTIVE_MONSTER],
          assistsToday: 0,
          dailyLimit: 5,
          remainingAssists: 5,
        }}
      />,
    );
    const bubbleHtml = renderToStaticMarkup(
      <CapitalMonsterBubbles monsters={[ACTIVE_MONSTER, DEFEATED_MONSTER]} onSelect={() => undefined} />,
    );
    for (const [label, html] of [
      ['panel', panelHtml],
      ['bubbles', bubbleHtml],
    ] as const) {
      expect(html, `${label} 不得使用 <table> 布局`).not.toMatch(/<table\b/i);
      expect(html, `${label} 不得使用 oklch 颜色`).not.toMatch(/oklch\(/i);
    }
    // 触控基线：面板内每个按钮类名都带 44px 最小高度（min-h-[44px] 或 min-h-11 = 2.75rem）
    const buttons = panelHtml.match(/<button\b[^>]*>/g) ?? [];
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(minHeightPxOf(button), button).toBeGreaterThanOrEqual(44);
    }
    const bubbleButtons = bubbleHtml.match(/<button\b[^>]*>/g) ?? [];
    expect(bubbleButtons.length).toBe(2);
    for (const button of bubbleButtons) {
      expect(minHeightPxOf(button), button).toBeGreaterThanOrEqual(44);
    }
    // ref: docs/plans/WAVE-6C-TASK-LIST.md:64 验收标准（状态门禁）：存活→可挑战/不可清剿；已击败→挑战禁用/清剿可点；已清剿→两者禁用
    expect(isDisabled(panelHtml, 'monster-battle-1')).toBe(false);
    expect(isDisabled(panelHtml, 'monster-clear-1')).toBe(true);
    expect(textOf(panelHtml, 'monster-battle-2')).toBe('已击败');
    expect(isDisabled(panelHtml, 'monster-battle-2')).toBe(true);
    expect(textOf(panelHtml, 'monster-clear-2')).toBe('清剿领奖');
    expect(isDisabled(panelHtml, 'monster-clear-2')).toBe(false);
    expect(isDisabled(panelHtml, 'monster-battle-3')).toBe(true);
    expect(isDisabled(panelHtml, 'monster-clear-3')).toBe(true);
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md:63「粒子与飘字走对象池 / 3D 帧循环 useFrame 只通过 ref 驱动，严禁每帧 setState」
  it('3D 层帧循环零 setState：useFrame 回调体内不调用任何 React setState', () => {
    const layerSource = fs.readFileSync(
      path.join(CLIENT_SRC, 'scenes/capital/CapitalMonstersLayer.tsx'),
      'utf8',
    );
    const frameBlocks = [...layerSource.matchAll(/useFrame\(\([^)]*\) => \{([\s\S]*?)\n  \}\);/g)];
    expect(frameBlocks.length).toBeGreaterThan(0);
    for (const block of frameBlocks) {
      expect(block[1] ?? '').not.toMatch(/\bset[A-Z]\w*\(/);
    }
  });
});

describe('T6C-3 主城怪物浮岛坐标映射（P0-1）与初始相机可见性', () => {
  interface SeedMonsterRow {
    id: number;
    idarea: number;
    position: string;
    rotation: string;
    island_position: string;
    island_rotation: string;
  }
  const seedPath = path.resolve(CLIENT_SRC, '..', '..', '..', 'data', 'tables', 'seed', 'wave6c-capital-monsters.json');
  const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8')) as { building_monsters: SeedMonsterRow[] };
  const parseVec = (s: string): { x: number; y: number; z: number } => {
    const [x = Number.NaN, y = Number.NaN, z = Number.NaN] = s.split(',').map(Number);
    return { x, y, z };
  };

  // ref: js-origin/extracted/tables/device/building_monsters.json 5 行（id 1/2/3/5/6）；apps/client/src/scenes/capital/layout.ts:7 ISLAND_RADIUS=11.5；apps/client/src/scenes/capital/layout.ts:245-254 建筑/席位占地半径
  it('5 个浮岛锚点均在 ISLAND_RADIUS 内、不压建筑/席位占地、高度为地面 0、旋转按角度保留', () => {
    expect(seed.building_monsters.map((m) => m.id)).toEqual([1, 2, 3, 5, 6]);
    for (const row of seed.building_monsters) {
      const anchor = parseVec(row.island_position);
      expect(Number.isFinite(anchor.x) && Number.isFinite(anchor.z), `monster ${row.id}`).toBe(true);
      expect(Math.hypot(anchor.x, anchor.z), `monster ${row.id} 超出浮岛半径`).toBeLessThan(ISLAND_RADIUS);
      // 运行时锚点高度 = GROUND_Y + anchor.y（layout.ts:4 GROUND_Y=0.5），锚点贴地即 y=0
      expect(anchor.y, `monster ${row.id} 高度`).toBe(0);
      for (const type of BUILDING_ORDER) {
        const [bx, bz] = BUILDING_LAYOUT[type];
        const buildingRadius = type === 'MAIN_HALL' ? 3.1 : 2.55;
        const gap = Math.hypot(anchor.x - bx, anchor.z - bz) - buildingRadius;
        expect(gap, `monster ${row.id} 与建筑 ${type} 间距`).toBeGreaterThan(0.3);
      }
      const degY = parseVec(row.island_rotation).y;
      expect(degY, `monster ${row.id} island_rotation 应保留原表 rotation 角度`).toBe(parseVec(row.rotation).y);
      // 服务端按 角度 × π / 180 转弧度下发（原表 rotation 为度）
      const radY = (degY * Math.PI) / 180;
      expect(radY).toBeGreaterThanOrEqual(0);
      expect(radY).toBeLessThan(Math.PI * 2);
    }
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md:63-64 主城 3D 显示怪物并支持 3D 战报回放（初始视角可见性）；
  //      相机合同来自 apps/client/src/scenes/capital/layout.ts:13-16（fov/near/far/lookY）与主城初始机位
  it('5 个锚点在 16:9 与 4:3 初始相机参数下全部投影在视锥内', () => {
    for (const aspect of [16 / 9, 4 / 3]) {
      const camera = new PerspectiveCamera(CAMERA_FOV, aspect, CAMERA_NEAR, CAMERA_FAR);
      camera.position.set(0, 7.55, 22.2);
      camera.lookAt(0, CAMERA_LOOK_Y, 0);
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      for (const row of seed.building_monsters) {
        const anchor = parseVec(row.island_position);
        const world = new Vector3(anchor.x, GROUND_Y + anchor.y + 1.2, anchor.z).project(camera);
        expect(Math.abs(world.x), `monster ${row.id} ndc.x @${aspect.toFixed(2)}`).toBeLessThan(1);
        expect(Math.abs(world.y), `monster ${row.id} ndc.y @${aspect.toFixed(2)}`).toBeLessThan(1);
        expect(world.z).toBeGreaterThan(-1);
        expect(world.z).toBeLessThan(1);
      }
    }
  });
});

describe('主城驱怪 HUD 入口 → ui-store → ModalHost 真实链路（P0-1）', () => {
  beforeEach(() => {
    useUiStore.setState({ modalStack: [] });
    syncUiSnapshotForSsr();
  });
  afterEach(() => {
    useUiStore.setState({ modalStack: [] });
    syncUiSnapshotForSsr();
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md:63 主城显示怪物的驱怪按钮与好友界面助战入口；ModalHost 注册 capital-monsters
  it('HUD 主城驱怪按钮为可见可点的 ≥44px 按钮，点击打开 ModalHost 的 capital-monsters overlay 与面板', async () => {
    const before = await renderHost();
    expect(before).not.toContain('data-testid="capital-monsters-overlay"');

    const tree = CapitalMonsterEntryButton({ activeCount: 2 });
    const html = renderToStaticMarkup(tree);
    const buttonTag = tagOf(html, 'capital-monsters-entry');
    expect(html).toContain('主城驱怪');
    expect(html).toContain('可挑战 2');
    expect(minHeightPxOf(buttonTag)).toBeGreaterThanOrEqual(44);
    expect(isDisabled(html, 'capital-monsters-entry')).toBe(false);
    const button = tree as ReactElement<{ onClick?: () => void }>;
    expect(typeof button.props.onClick).toBe('function');
    button.props.onClick?.();

    const stack = useUiStore.getState().modalStack;
    expect(stack).toHaveLength(1);
    expect(stack[0]?.type).toBe('capital-monsters');

    syncUiSnapshotForSsr();
    const opened = await renderHost();
    expect(opened).toContain('data-testid="capital-monsters-overlay"');
    expect(opened).toContain('data-testid="capital-monsters-panel"');
    expect(opened).toContain('主城驱怪');
  });

  it('主城场景模块导出同一 HUD 入口组件（CapitalScene 复用，不另造入口）', async () => {
    // 动态 import 整条 CapitalScene 依赖链在本机满载时约 5.3–5.6s，显式放宽超时避免误红。
    const sceneModule = await import('../scenes/capital/CapitalScene');
    expect(sceneModule.CapitalMonsterEntryButton).toBe(CapitalMonsterEntryButton);
    expect(typeof sceneModule.CapitalScene).toBe('function');
  }, 20_000);
});

describe('好友面板「助战」入口（P0-1）', () => {
  const friendCard: Wp14bFriendCard = {
    playerId: 'f1',
    name: '青云道友',
    level: 42,
    combatPower: 8800,
    online: true,
    reputation: 10,
    following: true,
    follower: true,
    friend: true,
    blocked: false,
    blockedBy: false,
  };
  const strangerCard: Wp14bFriendCard = {
    ...friendCard,
    playerId: 's1',
    name: '路人甲',
    friend: false,
    following: false,
    follower: false,
  };

  beforeEach(() => {
    useUiStore.setState({ modalStack: [] });
    syncUiSnapshotForSsr();
  });
  afterEach(() => {
    useUiStore.setState({ modalStack: [] });
    syncUiSnapshotForSsr();
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md:63 好友界面「助战」入口；26 键好友卡 Wp14bFriendCardSchema
  it('好友卡片渲染可点的「助战主城」入口（≥44px），非好友卡片不渲染该入口', () => {
    const tree = FriendCardView({ card: friendCard, busyKey: null, onAction: () => undefined });
    const html = renderToStaticMarkup(tree);
    const tag = tagOf(html, 'wp14b-friend-capital-assist-f1');
    expect(minHeightPxOf(tag)).toBeGreaterThanOrEqual(44);
    expect(isDisabled(html, 'wp14b-friend-capital-assist-f1')).toBe(false);
    expect(textOf(html, 'wp14b-friend-capital-assist-f1')).toBe('助战主城');

    const strangerHtml = renderToStaticMarkup(
      FriendCardView({ card: strangerCard, busyKey: null, onAction: () => undefined }),
    );
    expect(strangerHtml).not.toContain('wp14b-friend-capital-assist-');
    expect(strangerHtml).not.toContain('助战主城');
  });

  it('点击好友卡片「助战主城」写入 capital-monsters 模态并携带该好友预选，ModalHost 打开对应 overlay', async () => {
    const tree = FriendCardView({ card: friendCard, busyKey: null, onAction: () => undefined });
    const button = findElementByTestId(tree, 'wp14b-friend-capital-assist-f1');
    expect(button).not.toBeNull();
    expect(typeof button?.props.onClick).toBe('function');
    button?.props.onClick?.();

    const stack = useUiStore.getState().modalStack;
    expect(stack).toHaveLength(1);
    const entry = stack[0] as unknown as
      | { type: string; initialFriendId?: string; initialFriendName?: string }
      | undefined;
    expect(entry?.type).toBe('capital-monsters');
    expect(entry?.initialFriendId).toBe('f1');
    expect(entry?.initialFriendName).toBe('青云道友');

    syncUiSnapshotForSsr();
    const html = await renderHost();
    expect(html).toContain('data-testid="capital-monsters-overlay"');
    expect(html).toContain('data-testid="capital-monsters-panel"');
    expect(html).toContain('aria-label="主城驱怪"');
  });

  it('面板接收 initialFriendId + friends 时直接选中该好友并渲染其协助视图（ModalHost 入参契约）', () => {
    const html = renderToStaticMarkup(
      <CapitalMonstersPanel
        initialState={makeState([])}
        friends={[{ id: 'f1', name: '青云道友' }, { id: 'f2', name: '道友乙' }]}
        initialFriendId="f1"
      />,
    );
    expect(html).toContain('data-testid="capital-friends-list"');
    expect(tagOf(html, 'capital-friend-f1')).toContain('aria-pressed="true"');
    expect(tagOf(html, 'capital-friend-f2')).toContain('aria-pressed="false"');
    expect(html).toContain('data-testid="capital-friend-view-hint"');
  });

  it('bus 直接打开好友助战视图（无好友预选列表时仍以 initialFriendId 进入该好友视图）', () => {
    openCapitalFriendAssistModal('f9', '道友丙');
    const entry = useUiStore.getState().modalStack[0] as
      | { type: string; initialFriendId?: string; initialFriendName?: string }
      | undefined;
    expect(entry?.type).toBe('capital-monsters');
    expect(entry?.initialFriendId).toBe('f9');
    expect(entry?.initialFriendName).toBe('道友丙');
  });
});
