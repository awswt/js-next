import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type {
  AnecdoteAutoActionResponse,
  AnecdoteAutoTask,
  AnecdoteMode,
  AnecdoteRecordsResponse,
  AnecdoteStageView,
  AnecdoteStateResponse,
} from '@js/shared';
import {
  AnecdoteAutoActionResponseSchema,
  AnecdoteChallengeResponseSchema,
  AnecdoteHeroBuyResponseSchema,
  AnecdoteRecordsResponseSchema,
  AnecdoteRewardClaimResponseSchema,
  AnecdoteStateResponseSchema,
} from '@js/shared';
import { apiRequest } from '../net/http';
import { anecdoteApi } from '../net/anecdote-api';
import {
  ANECDOTE_AUTO_POLL_MS,
  AnecdoteBoard,
  createAnecdoteAutoPoller,
  hasDueRunningAnecdoteAuto,
  mergeAnecdoteAutoResponse,
  type AnecdoteBoardProps,
} from '../ui/panels/p7/AnecdotePanel';

vi.mock('../net/http', () => ({ apiRequest: vi.fn(async () => ({})) }));

const BASE_NOW = Date.UTC(2026, 11, 28, 8, 0, 0);

const PLAYER_STATE = {} as AnecdoteStateResponse['playerState'];

function makeStage(
  id: number,
  mode: AnecdoteMode,
  name: string,
  overrides: Partial<AnecdoteStageView> = {},
): AnecdoteStageView {
  return {
    id,
    typeId: mode === 'elite' ? 2 : 4,
    mode,
    name,
    desc: '',
    level: 30,
    staminaCost: 1,
    bossTroopId: 3,
    enemies: [
      { heroId: 'hero_gen_75', level: 30, slot: 4, star: 2 },
      { heroId: 'hero_gen_66', level: 30, slot: 0, star: 1 },
    ],
    clearRewards: [{ type: 'COPPER', amount: 40000 }],
    progress: {
      campaignId: id,
      mode,
      cleared: false,
      bestRounds: null,
      bestClearMs: null,
      rewardClaimed: false,
      clearedAt: null,
    },
    auto: null,
    rewardId: null,
    rewardDays: null,
    rewardRewards: [],
    rewardClaimed: false,
    rewardClaimable: false,
    consumesHeroTry: mode === 'anecdote' && !(overrides.progress?.cleared ?? false),
    ...overrides,
  };
}

function makeTask(stage: AnecdoteStageView, overrides: Partial<AnecdoteAutoTask> = {}): AnecdoteAutoTask {
  return {
    campaignId: stage.id,
    campaignName: stage.name,
    mode: stage.mode,
    targetCount: 5,
    completedCount: 2,
    remainingCount: 3,
    startedAt: BASE_NOW - 60_000,
    intervalSec: 30,
    status: 'RUNNING',
    nextTickAt: BASE_NOW + 30_000,
    pendingRewards: [{ type: 'COPPER', amount: 80000 }],
    ...overrides,
  };
}

function makeState(
  overrides: Omit<Partial<AnecdoteStateResponse>, 'hero'> & {
    hero?: Partial<AnecdoteStateResponse['hero']>;
  } = {},
): AnecdoteStateResponse {
  const { hero, ...rest } = overrides;
  return {
    serverTime: rest.serverTime ?? BASE_NOW,
    playerState: rest.playerState ?? PLAYER_STATE,
    hero: {
      tries: 10,
      boughtToday: 0,
      dailyFreeTries: 10,
      dailyLimit: 100,
      costGold: 10,
      dayKey: Math.floor(BASE_NOW / 86_400_000),
      ...hero,
    },
    campaigns: rest.campaigns ?? defaultStages(),
    auto: rest.auto ?? [],
  };
}

function defaultStages(): AnecdoteStageView[] {
  return [
    makeStage(450, 'anecdote', '英雄·卧龙初试1重', { level: 30 }),
    makeStage(441, 'anecdote', '英雄·张角1星', {
      level: 36,
      progress: {
        campaignId: 441,
        mode: 'anecdote',
        cleared: true,
        bestRounds: 6,
        bestClearMs: 6000,
        rewardClaimed: false,
        clearedAt: BASE_NOW - 3600_000,
      },
      rewardId: 441,
      rewardDays: 4,
      rewardRewards: [
        { type: 'COPPER', amount: 100000 },
        { type: 'ITEM', itemId: 'item_consumable_spirit_food', amount: 120 },
      ],
      rewardClaimed: false,
      rewardClaimable: true,
    }),
    makeStage(135, 'elite', '精英·卧龙试炼', { level: 30 }),
    makeStage(62, 'elite', '精英·许褚', { level: 44 }),
  ];
}

function renderBoard(overrides: Partial<AnecdoteBoardProps> & { state: AnecdoteStateResponse }) {
  const props: AnecdoteBoardProps = {
    activeMode: 'anecdote',
    selectedId: null,
    records: null,
    autoCount: 3,
    busyKey: null,
    onAutoCountChange: () => {},
    onSelectMode: () => {},
    onSelectStage: () => {},
    onChallenge: () => {},
    onClaimReward: () => {},
    onBuyHeroTry: () => {},
    onAutoStart: () => {},
    onAutoStop: () => {},
    onAutoFinish: () => {},
    onAutoRefresh: () => {},
    ...overrides,
  };
  return renderToStaticMarkup(createElement(AnecdoteBoard, props));
}

function buttonTag(html: string, testId: string): string {
  return html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';
}

function isDisabled(html: string, testId: string): boolean {
  const tag = buttonTag(html, testId);
  expect(tag, `未找到按钮 ${testId}`).not.toBe('');
  return /\sdisabled=""/.test(tag);
}

describe('外传与精英战役面板（T6B-6）', () => {
  it('英雄外传视角：展示次数、关卡列表与奖励入口，次数耗尽时未通关关卡不可挑战', () => {
    const state = makeState({ hero: { tries: 0 } });
    const html = renderBoard({ state, activeMode: 'anecdote' });

    expect(html).toContain('data-testid="anecdote-panel"');
    expect(html).toContain('data-testid="anecdote-mode-anecdote"');
    expect(html).toContain('data-testid="anecdote-mode-elite"');
    expect(html).toContain('data-testid="anecdote-hero-summary"');
    expect(html).toContain('剩余次数');
    expect(html).toContain('data-testid="anecdote-stage-450"');
    expect(html).toContain('data-testid="anecdote-stage-441"');
    expect(html).not.toContain('data-testid="anecdote-stage-135"');
    expect(html).not.toContain('data-testid="anecdote-stage-62"');

    // 英雄外传未通关且次数耗尽 → 禁止挑战；已通关关卡不再消耗次数 → 可再次挑战。
    expect(isDisabled(html, 'anecdote-challenge-450')).toBe(true);
    expect(isDisabled(html, 'anecdote-challenge-441')).toBe(false);
    // 次数耗尽但元宝可购买时购买按钮仍可点击。
    expect(isDisabled(html, 'anecdote-hero-buy')).toBe(false);
  });

  it('已通关英雄外传关卡在 0 次数时仍可复战，不显示次数消耗；未通关关卡被禁用', () => {
    const clearedReplay = makeStage(441, 'anecdote', '英雄·张角1星', {
      level: 36,
      progress: {
        campaignId: 441,
        mode: 'anecdote',
        cleared: true,
        bestRounds: 6,
        bestClearMs: 6000,
        rewardClaimed: false,
        clearedAt: BASE_NOW - 3600_000,
      },
    });
    const uncleared = makeStage(450, 'anecdote', '英雄·卧龙初试1重', { level: 30 });
    // 契约：consumesHeroTry = mode === 'anecdote' && !progress.cleared
    expect(clearedReplay.consumesHeroTry).toBe(false);
    expect(uncleared.consumesHeroTry).toBe(true);
    const html = renderBoard({
      state: makeState({ hero: { tries: 0 }, campaigns: [clearedReplay, uncleared] }),
      activeMode: 'anecdote',
      selectedId: 441,
    });
    expect(html).toContain('再次挑战');
    expect(html).toContain('挑战（-1 次数）');
    expect(isDisabled(html, 'anecdote-challenge-441')).toBe(false);
    expect(isDisabled(html, 'anecdote-challenge-450')).toBe(true);
  });

  it('外传奖励：可领取按钮可点击，已领取显示已领取，未达成时禁用', () => {
    const claimable = renderBoard({ state: makeState(), activeMode: 'anecdote' });
    expect(claimable).toContain('data-testid="anecdote-reward-441"');
    expect(isDisabled(claimable, 'anecdote-claim-441')).toBe(false);
    expect(claimable).toContain('4 天内领取');

    const claimedStage = makeStage(427, 'anecdote', '英雄·小乔1星', {
      progress: {
        campaignId: 427,
        mode: 'anecdote',
        cleared: true,
        bestRounds: 5,
        bestClearMs: 5000,
        rewardClaimed: true,
        clearedAt: BASE_NOW - 7200_000,
      },
      rewardId: 427,
      rewardDays: 8,
      rewardRewards: [{ type: 'COPPER', amount: 200000 }],
      rewardClaimed: true,
      rewardClaimable: false,
    });
    const lockedStage = makeStage(385, 'anecdote', '英雄·于吉1星', {
      rewardId: 385,
      rewardDays: 18,
      rewardRewards: [{ type: 'COPPER', amount: 50000 }],
      rewardClaimable: false,
    });
    const html = renderBoard({
      state: makeState({ campaigns: [claimedStage, lockedStage] }),
      activeMode: 'anecdote',
    });
    expect(html).toContain('data-testid="anecdote-reward-427"');
    expect(html).not.toContain('data-testid="anecdote-claim-427"');
    expect(html).toContain('已领取');
    expect(isDisabled(html, 'anecdote-claim-385')).toBe(true);
    expect(html).toContain('未达成');
  });

  it('精英外传视角：仅显示精英关卡、不依赖英雄次数，并展示托管状态与操作', () => {
    const stages = defaultStages();
    const eliteRunning = stages[2]!;
    const eliteUncleared = stages[3]!;
    const clearedOther = makeStage(64, 'elite', '精英·铁血豪情', {
      progress: {
        campaignId: 64,
        mode: 'elite',
        cleared: true,
        bestRounds: 4,
        bestClearMs: 4000,
        rewardClaimed: false,
        clearedAt: BASE_NOW - 1000,
      },
    });
    const task = makeTask(eliteRunning);
    const state = makeState({
      hero: { tries: 0, boughtToday: 100 },
      campaigns: [{ ...eliteRunning, auto: task }, eliteUncleared, clearedOther],
      auto: [task],
    });
    const html = renderBoard({ state, activeMode: 'elite' });

    expect(html).toContain('data-testid="anecdote-stage-135"');
    expect(html).not.toContain('data-testid="anecdote-stage-450"');
    // 次数耗尽但精英关卡无需英雄次数。
    expect(isDisabled(html, 'anecdote-challenge-135')).toBe(false);
    // 当日购买达到上限 → 禁用。
    expect(isDisabled(html, 'anecdote-hero-buy')).toBe(true);

    expect(html).toContain('data-testid="anecdote-auto-status-135"');
    expect(html).toContain('托管中');
    expect(html).toContain('2/5');
    expect(isDisabled(html, 'anecdote-auto-stop-135')).toBe(false);
    expect(isDisabled(html, 'anecdote-auto-finish-135')).toBe(false);
    expect(buttonTag(html, 'anecdote-auto-start-135')).toBe('');

    // 已通关且无进行中托管 → 可开启托管；未通关 → 禁用。
    expect(isDisabled(html, 'anecdote-auto-start-64')).toBe(false);
    expect(html).toContain('data-testid="anecdote-auto-count-64"');
    expect(isDisabled(html, 'anecdote-auto-start-62')).toBe(true);

    // 存在 RUNNING 任务时显示全局刷新按钮。
    expect(isDisabled(html, 'anecdote-auto-refresh')).toBe(false);
  });

  it('首通榜：展示排名、本人高亮与榜外本人行；无记录时显示空态', () => {
    const records: AnecdoteRecordsResponse = {
      campaignId: 441,
      mode: 'anecdote',
      records: [
        {
          rank: 1,
          campaignId: 441,
          mode: 'anecdote',
          playerId: 'p-1',
          playerName: '江东周郎',
          bestRounds: 4,
          bestClearMs: 4000,
          firstClearAt: BASE_NOW - 100_000,
          isSelf: false,
        },
        {
          rank: 2,
          campaignId: 441,
          mode: 'anecdote',
          playerId: 'p-2',
          playerName: '常山子龙',
          bestRounds: 5,
          bestClearMs: 5000,
          firstClearAt: BASE_NOW - 90_000,
          isSelf: false,
        },
      ],
      self: {
        rank: 7,
        campaignId: 441,
        mode: 'anecdote',
        playerId: 'me',
        playerName: '无名主公',
        bestRounds: 9,
        bestClearMs: 9000,
        firstClearAt: BASE_NOW - 50_000,
        isSelf: true,
      },
    };
    const html = renderBoard({
      state: makeState(),
      activeMode: 'anecdote',
      selectedId: 441,
      records,
    });
    expect(html).toContain('data-testid="anecdote-records"');
    expect(html).toContain('data-testid="anecdote-record-1"');
    expect(html).toContain('data-testid="anecdote-record-2"');
    expect(html).toContain('江东周郎');
    expect(html).toContain('常山子龙');
    expect(html).toContain('4 回合');
    expect(html).toContain('4.0s');
    expect(html).toContain('data-testid="anecdote-record-self"');
    expect(html).toContain('#7');

    const emptyRecords: AnecdoteRecordsResponse = { campaignId: 441, mode: 'anecdote', records: [], self: null };
    const emptyHtml = renderBoard({
      state: makeState(),
      activeMode: 'anecdote',
      selectedId: 441,
      records: emptyRecords,
    });
    expect(emptyHtml).toContain('暂无首通记录');
    expect(emptyHtml).not.toContain('data-testid="anecdote-record-1"');
  });

  it('按 /anecdote/* 路由与约定方法调用 apiRequest，并透传对应 Schema', async () => {
    const mocked = vi.mocked(apiRequest);
    mocked.mockClear();

    await anecdoteApi.getState();
    expect(mocked).toHaveBeenNthCalledWith(1, '/anecdote/state', { schema: AnecdoteStateResponseSchema });

    await anecdoteApi.challenge(441);
    expect(mocked).toHaveBeenNthCalledWith(2, '/anecdote/challenge', {
      method: 'POST',
      body: { campaignId: 441 },
      schema: AnecdoteChallengeResponseSchema,
    });

    await anecdoteApi.claimReward(441);
    expect(mocked).toHaveBeenNthCalledWith(3, '/anecdote/rewards/441/claim', {
      method: 'POST',
      body: {},
      schema: AnecdoteRewardClaimResponseSchema,
    });

    await anecdoteApi.buyHeroTry();
    expect(mocked).toHaveBeenNthCalledWith(4, '/anecdote/hero-buy', {
      method: 'POST',
      body: {},
      schema: AnecdoteHeroBuyResponseSchema,
    });

    await anecdoteApi.getRecords(441, 10);
    expect(mocked).toHaveBeenNthCalledWith(5, '/anecdote/records?campaignId=441&limit=10', {
      schema: AnecdoteRecordsResponseSchema,
    });

    await anecdoteApi.autoStart(135, 5);
    expect(mocked).toHaveBeenNthCalledWith(6, '/anecdote/auto/start', {
      method: 'POST',
      body: { campaignId: 135, count: 5 },
      schema: AnecdoteAutoActionResponseSchema,
    });

    await anecdoteApi.autoStop(135);
    expect(mocked).toHaveBeenNthCalledWith(7, '/anecdote/auto/stop', {
      method: 'POST',
      body: { campaignId: 135 },
      schema: AnecdoteAutoActionResponseSchema,
    });

    await anecdoteApi.autoFinish(135);
    expect(mocked).toHaveBeenNthCalledWith(8, '/anecdote/auto/finish', {
      method: 'POST',
      body: { campaignId: 135 },
      schema: AnecdoteAutoActionResponseSchema,
    });

    await anecdoteApi.autoRefresh();
    expect(mocked).toHaveBeenNthCalledWith(9, '/anecdote/auto/refresh', {
      method: 'POST',
      body: {},
      schema: AnecdoteAutoActionResponseSchema,
    });

    await anecdoteApi.autoRefresh(135);
    expect(mocked).toHaveBeenNthCalledWith(10, '/anecdote/auto/refresh', {
      method: 'POST',
      body: { campaignId: 135 },
      schema: AnecdoteAutoActionResponseSchema,
    });
  });

  it('到期判定与刷新结果合并：只标记 nextTickAt 已到的 RUNNING 任务，并回写任务与关卡视图', () => {
    const running = makeTask(makeStage(135, 'elite', '精英·卧龙试炼'), { nextTickAt: BASE_NOW });
    expect(hasDueRunningAnecdoteAuto(makeState({ auto: [running] }))).toBe(true);

    const notDue = { ...running, nextTickAt: BASE_NOW + 1 };
    expect(hasDueRunningAnecdoteAuto(makeState({ auto: [notDue] }))).toBe(false);
    const noTick = { ...running, nextTickAt: null };
    expect(hasDueRunningAnecdoteAuto(makeState({ auto: [noTick] }))).toBe(false);
    const finished = { ...running, status: 'FINISHED' as const };
    expect(hasDueRunningAnecdoteAuto(makeState({ auto: [finished] }))).toBe(false);

    const stage = makeStage(135, 'elite', '精英·卧龙试炼');
    const other = makeStage(62, 'elite', '精英·许褚');
    const prev = makeState({ campaigns: [{ ...stage, auto: running }, other], auto: [running] });
    const settled: AnecdoteAutoTask = {
      ...running,
      completedCount: 3,
      remainingCount: 2,
      nextTickAt: BASE_NOW + 30_000,
    };
    const res: AnecdoteAutoActionResponse = {
      task: settled,
      tasks: [settled],
      rewards: [],
      staminaSpent: 1,
      goldSpent: 0,
      roundsSettled: 1,
      serverTime: BASE_NOW + 1000,
      playerState: PLAYER_STATE,
    };
    const merged = mergeAnecdoteAutoResponse(prev, res);
    expect(merged.serverTime).toBe(BASE_NOW + 1000);
    expect(merged.auto).toEqual([settled]);
    expect(merged.campaigns.find((c) => c.id === 135)?.auto?.completedCount).toBe(3);
    expect(merged.campaigns.find((c) => c.id === 62)?.auto).toBeNull();
  });

  it('托管轮询：每 10s 静默刷新，在途期间不重入，dispose 后停止', async () => {
    vi.useFakeTimers();
    try {
      const pending: Array<() => void> = [];
      const refresh = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            pending.push(resolve);
          }),
      );
      const poller = createAnecdoteAutoPoller(refresh);
      expect(refresh).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(ANECDOTE_AUTO_POLL_MS - 1);
      expect(refresh).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(refresh).toHaveBeenCalledTimes(1);

      // 首个请求仍在途：继续到点也不重入。
      await vi.advanceTimersByTimeAsync(ANECDOTE_AUTO_POLL_MS * 2);
      expect(refresh).toHaveBeenCalledTimes(1);

      pending.shift()?.();
      await vi.advanceTimersByTimeAsync(ANECDOTE_AUTO_POLL_MS);
      expect(refresh).toHaveBeenCalledTimes(2);
      pending.shift()?.();

      // dispose 后停止轮询。
      poller.dispose();
      await vi.advanceTimersByTimeAsync(ANECDOTE_AUTO_POLL_MS * 3);
      expect(refresh).toHaveBeenCalledTimes(2);

      // 手动操作占用期间（isBlocked）跳过本轮，解除后恢复。
      let blocked = true;
      const blockedRefresh = vi.fn(async () => {});
      const blockedPoller = createAnecdoteAutoPoller(blockedRefresh, { isBlocked: () => blocked });
      await vi.advanceTimersByTimeAsync(ANECDOTE_AUTO_POLL_MS);
      expect(blockedRefresh).not.toHaveBeenCalled();
      blocked = false;
      await vi.advanceTimersByTimeAsync(ANECDOTE_AUTO_POLL_MS);
      expect(blockedRefresh).toHaveBeenCalledTimes(1);
      blockedPoller.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
