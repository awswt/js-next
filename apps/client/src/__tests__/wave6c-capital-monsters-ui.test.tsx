/**
 * Wave 6C · T6C-3 主城清剿怪物 — 客户端展示、交互禁用态与网络契约单测。
 *
 * 约束：
 * - 不引入 jsdom / testing-library；用 react-dom/server 静态渲染断言首屏各状态
 *   （loading / error / ready / empty / 好友协助 / 次数上限）与按钮启用禁用；
 * - 3D 战报回放复用既有观战管线（mock `openReportReplay`），不启动 Three.js；
 * - `apiRequest` 用 mock 捕获路径 / 方法 / 请求体 / Zod Schema 身份；
 * - 每条业务断言均带 `// ref:` 权威出处（任务单 / 共享 Schema / 服务端实现 / 原版表）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

const { apiRequestMock, openReportReplayMock } = vi.hoisted(() => ({
  apiRequestMock: vi.fn(),
  openReportReplayMock: vi.fn(),
}));

vi.mock('../net/http', () => ({ apiRequest: apiRequestMock }));
vi.mock('../ui/panels/wp15/Wp15Shared', () => ({ openReportReplay: openReportReplayMock }));
vi.mock('../scenes/capital/CameraRig', () => ({ isDragGestureActive: () => false }));

import { capitalMonstersApi } from '../net/capital-monsters-api';
import { CapitalMonsterBubbles } from '../scenes/capital/CapitalMonsterBubbles';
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

    // ref: apps/client/src/ui/panels/capital/CapitalMonstersPanel.tsx:81-85 MONSTER_STATUS_LABEL
    expect(textOf(html, 'monster-status-1')).toBe('存活');
    expect(textOf(html, 'monster-status-2')).toBe('已击败 · 待清剿');
    expect(textOf(html, 'monster-status-3')).toBe('已清剿');
    // ref: packages/shared/src/schemas/wave6c-capital-monsters.schema.ts:7 status 流转语义
    expect(textOf(html, 'monster-hp-1')).toContain('气血 100 / 100');
    expect(textOf(html, 'monster-hp-2')).toContain('气血 0 / 100');
    // ref: apps/client/src/lib/format.ts formatRewards（SPIRIT→'灵气 +金额'，ITEM→'物品 ×数量'）
    expect(textOf(html, 'monster-rewards-1')).toBe('清剿奖励：灵气 +1,200');
    expect(textOf(html, 'monster-rewards-2')).toBe('清剿奖励：道具 ×3');
    expect(textOf(html, 'monster-rewards-3')).toBe('清剿奖励：无额外奖励');
    // ref: apps/client/src/ui/panels/capital/CapitalMonstersPanel.tsx:117-121 formatMonsterCoords 两位小数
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

    // ref: apps/client/src/ui/panels/capital/CapitalMonstersPanel.tsx:108-110 canAssistMonster
    expect(isDisabled(html, 'monster-assist-5')).toBe(false);
    expect(textOf(html, 'monster-assist-5')).toBe('协助讨伐');
    expect(isDisabled(html, 'monster-assist-6')).toBe(true);
    expect(textOf(html, 'monster-assist-6')).toBe('已击败');
    expect(textOf(html, 'friend-monster-status-6')).toBe('已击败 · 待清剿');
  });

  // ref: apps/server/src/services/wave6c-capital-monsters.ts ASSIST_DAILY_LIMIT（超限拒绝，前端置灰并提示）
  it('协助次数用尽时显示上限提示并禁用全部协助按钮', () => {
    const html = renderToStaticMarkup(
      <CapitalMonstersPanel
        initialState={makeState([ACTIVE_MONSTER])}
        friends={FRIENDS}
        initialFriendView={makeFriendView({ assistsToday: 5, remainingAssists: 0 })}
      />,
    );

    expect(html).toContain('data-testid="capital-friend-limit-reached"');
    expect(textOf(html, 'capital-friend-limit-reached')).toContain('今日协助次数已用完');
    expect(isDisabled(html, 'monster-assist-5')).toBe(true);
    expect(textOf(html, 'monster-assist-5')).toBe('次数已用完');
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
    // ref: apps/client/src/ui/panels/capital/CapitalMonstersPanel.tsx:495-501 未手选时默认选中首位好友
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
  // ref: apps/client/src/ui/panels/capital/CapitalMonstersPanel.tsx:96-110 状态门禁（正反成双）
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

  it('canAssistMonster 需同时满足 active 与剩余次数 > 0', () => {
    expect(canAssistMonster(ACTIVE_MONSTER, 1)).toBe(true);
    expect(canAssistMonster(ACTIVE_MONSTER, 0)).toBe(false);
    expect(canAssistMonster(DEFEATED_MONSTER, 3)).toBe(false);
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

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3「优先复用既有回放组件」——走 Wp15Shared.openReportReplay(source='city')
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
    // ref: apps/client/src/scenes/capital/CapitalMonsterBubbles.tsx 气泡锚点 id 与 3D 层一致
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

  // ref: docs/AGENTS.md §3 运行与兼容审计「WebView 110 CSS 兼容与零表格/零黑话门禁」
  it('面板/气泡/3D 标记/主城场景源码零 <table>、零 oklch(，触控目标 ≥44px', () => {
    const files = [
      'ui/panels/capital/CapitalMonstersPanel.tsx',
      'scenes/capital/CapitalMonsterBubbles.tsx',
      'scenes/capital/CapitalMonstersLayer.tsx',
      'scenes/capital/CapitalScene.tsx',
    ];
    for (const rel of files) {
      const source = fs.readFileSync(path.join(CLIENT_SRC, rel), 'utf8');
      // 注释里允许写「禁止 <table>」说明文字，只检查真实代码
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(code, `${rel} 不得使用 table 布局`).not.toMatch(/<table\b/i);
      expect(code, `${rel} 不得使用 oklch 颜色`).not.toMatch(/oklch\(/i);
    }
    const panelSource = fs.readFileSync(
      path.join(CLIENT_SRC, 'ui/panels/capital/CapitalMonstersPanel.tsx'),
      'utf8',
    );
    const bubblesSource = fs.readFileSync(
      path.join(CLIENT_SRC, 'scenes/capital/CapitalMonsterBubbles.tsx'),
      'utf8',
    );
    // ref: apps/client/src/ui/panels/capital/CapitalMonsterBubbles.tsx 按钮 min-h-[44px]（触控基线）
    expect(panelSource).toContain('min-h-[44px]');
    expect(bubblesSource).toContain('min-h-[44px]');
    // 帧循环零 setState：3D 层 useFrame 内不得出现 setLoadedBeast / setState
    const layerSource = fs.readFileSync(
      path.join(CLIENT_SRC, 'scenes/capital/CapitalMonstersLayer.tsx'),
      'utf8',
    );
    const frameMatch = layerSource.match(/useFrame\(\(state, delta\) => \{([\s\S]*?)\n  \}\);/);
    expect(frameMatch).not.toBeNull();
    const frameBody = frameMatch?.[1] ?? '';
    expect(frameBody).not.toMatch(/set[A-Z]\w*\(/);
  });

  // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-3「优先复用既有回放组件，不要新造重渲染器」
  it('主城场景已挂载怪物 3D 层与气泡层，并复用既有 openReportReplay 管线（不新建回放渲染器）', () => {
    const sceneSource = fs.readFileSync(
      path.join(CLIENT_SRC, 'scenes/capital/CapitalScene.tsx'),
      'utf8',
    );
    expect(sceneSource).toContain("import { CapitalMonstersLayer } from './CapitalMonstersLayer'");
    expect(sceneSource).toContain("import { CapitalMonsterBubbles } from './CapitalMonsterBubbles'");
    expect(sceneSource).toContain('<CapitalMonstersLayer monsters={monsters} onSelect={openMonsterPanel} />');
    expect(sceneSource).toContain('<CapitalMonsterBubbles monsters={monsters} onSelect={openMonsterPanel} />');
    expect(sceneSource).toContain('capitalMonstersApi');
    expect(sceneSource).toContain('CapitalMonstersPanel');
  });
});
