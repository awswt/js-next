import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { PlayerStateResponse } from '@js/shared';
import { apiRequest } from '../net/http';
import { DongtianGraveBoard } from '../ui/panels/AdventurePanel';
import type { P7DongtianGraveState, P7GraveStatus } from '../net/p7-grave-api';
import { p7GraveApi } from '../net/p7-grave-api';
import { useBattleStore } from '../stores/battle-store';
import { useCampaignStore } from '../stores/campaign-store';
import { useUiStore } from '../stores/ui-store';
import { victoryReport } from '../stories/fixtures/battle';

vi.mock('../net/http', () => ({ apiRequest: vi.fn(async () => ({})) }));

const panelPath = path.resolve(__dirname, '../ui/panels/AdventurePanel.tsx');
const apiPath = path.resolve(__dirname, '../net/p7-grave-api.ts');

function hero(id: string, name: string, level: number) {
  return {
    id,
    templateId: id,
    name,
    title: '测试',
    quality: 'SSR',
    faction: 'SHU',
    heroClass: 'TANK',
    level,
    star: 5,
    exp: 0,
    isMainHero: false,
    equipment: {},
    amuletId: null,
    skillIds: [],
    stats: {},
  };
}

function buildState(): P7DongtianGraveState {
  const now = Date.now();
  const ongoing = {
    id: 6,
    dongtianId: 'dongtian_1',
    dongtianName: '幻境天门·初',
    heroIds: ['hero_1'],
    startedAt: now - 100000,
    finishAt: now + 500000,
    status: 'ACTIVE' as const,
    claimable: false,
    rewardsPreview: [{ type: 'COPPER' as const, amount: 5000 }],
  };
  const claimable = {
    id: 7,
    dongtianId: 'dongtian_2',
    dongtianName: '幻境天门·贰',
    heroIds: ['hero_2'],
    startedAt: now - 900000,
    finishAt: now - 1000,
    status: 'ACTIVE' as const,
    claimable: true,
    rewardsPreview: [{ type: 'SPIRIT' as const, amount: 20 }],
  };
  const baseDongtian = {
    origId: 1,
    difficulty: '简单',
    visibleLevel: 1,
    dimension: 4,
    dispatchDurationSec: 600,
    effectiveDurationSec: 600,
    dispatchRewards: [
      { type: 'COPPER' as const, amount: 5000 },
      { type: 'ITEM' as const, itemId: 'item_mat_xuantie', amount: 3 },
    ],
    activeDispatch: null,
  };
  return {
    date: '2026-12-26',
    playerLevel: 85,
    dispatchMaxHeroes: 3,
    dongtianDaily: { used: 1, limit: 10 },
    graveDaily: { used: 2, limit: 10 },
    dongtians: [
      {
        ...baseDongtian,
        id: 'dongtian_1',
        name: '幻境天门·初',
        unlockLevel: 10,
        unlocked: true,
        activeDispatch: ongoing,
      },
      {
        ...baseDongtian,
        id: 'dongtian_2',
        origId: 2,
        name: '幻境天门·贰',
        unlockLevel: 20,
        unlocked: true,
        activeDispatch: claimable,
      },
      {
        ...baseDongtian,
        id: 'dongtian_3',
        origId: 3,
        name: '幻境天门·叁',
        unlockLevel: 30,
        unlocked: true,
        activeDispatch: null,
      },
      {
        ...baseDongtian,
        id: 'dongtian_4',
        origId: 4,
        name: '幻境天门·肆',
        unlockLevel: 99,
        unlocked: false,
        activeDispatch: null,
      },
    ],
    graves: [
      {
        id: 'grave_1',
        origId: 1,
        name: '梁孝王冢',
        icon: 'icon_digong0_1',
        minLevel: 80,
        maxLevel: 100,
        recommendedPower: 160000,
        unlocked: true,
        cleared: true,
        clears: 3,
        firstClearedAt: 1,
        pendingChests: 1,
        chestsClaimed: 0,
        canChallenge: true,
        dailyLimit: 10,
        enemyCount: 3,
      },
      {
        id: 'grave_2',
        origId: 2,
        name: '芒砀山冢',
        icon: 'icon_digong0_2',
        minLevel: 80,
        maxLevel: 100,
        recommendedPower: 200000,
        unlocked: false,
        cleared: false,
        clears: 0,
        firstClearedAt: null,
        pendingChests: 0,
        chestsClaimed: 0,
        canChallenge: false,
        dailyLimit: 10,
        enemyCount: 3,
      },
    ],
    dispatches: [ongoing, claimable],
    research: {
      schools: [
        {
          id: 'harvest',
          name: '丰饶之道',
          description: '提升派遣资源产出',
          maxLevel: 5,
          level: 1,
          bonusPerLevelPct: 20,
          currentBonusPct: 20,
          nextCost: { copper: 5000, spirit: 40 },
          canResearch: true,
        },
        {
          id: 'swift',
          name: '疾行之术',
          description: '缩短派遣时长',
          maxLevel: 5,
          level: 5,
          bonusPerLevelPct: 2,
          currentBonusPct: 10,
          nextCost: null,
          canResearch: false,
        },
      ],
    },
    playerState: {
      heroes: [hero('hero_1', '云策', 85), hero('hero_2', '诸葛亮', 80), hero('hero_3', '刘备', 70)],
    },
  } as unknown as P7DongtianGraveState;
}

describe('R3-B 31 地宫 + 32 洞天福地 客户端面板', () => {
  it('DongtianGraveBoard 展示洞天研究/派遣/领取/探索与皇陵进度/宝箱/探宝', () => {
    const noop = () => undefined;
    const html = renderToStaticMarkup(
      createElement(DongtianGraveBoard, {
        state: buildState(),
        busy: null,
        onExploreDongtian: noop,
        onChallengeGrave: noop,
        onClaimChest: noop,
        onDispatch: noop,
        onClaimDispatch: noop,
        onCancelDispatch: noop,
        onResearch: noop,
      }),
    );
    expect(html).toContain('data-testid="p7-dongtian-grave-board"');
    expect(html).toContain('洞天福地 · 4');
    expect(html).toContain('皇陵探宝 · 2');
    expect(html).toContain('今日探索 1/10');
    expect(html).toContain('今日挑战 2/10');

    // 洞天研究流派
    expect(html).toContain('洞天研究 · 流派加成');
    expect(html).toContain('丰饶之道 Lv.1/5');
    expect(html).toContain('下一级：铜钱 5,000 · 灵晶 40');
    expect(html).toContain('疾行之术 Lv.5/5');
    expect(html).toContain('已满级');
    expect(html).toContain('data-testid="p7-research-row-harvest"');

    // 驻守武将点选：仅展示未被派驻的武将，上限跟随服务端配置
    expect(html).toContain('驻守武将（点选，1-3 名）· 已选 0/3');
    expect(html).toContain('data-testid="p7-hero-pick-hero_3"');
    expect(html).toContain('刘备 Lv.70');
    expect(html).not.toContain('p7-hero-pick-hero_1');
    expect(html).not.toContain('p7-hero-pick-hero_2');

    // 派遣状态：驻守中 / 可领取 / 可派遣 / 未解锁
    expect(html).toContain('驻守中 · 剩余');
    expect(html).toContain('驻守完成，可领取');
    expect(html).toContain('data-testid="p7-dongtian-row-dongtian_3"');
    expect(html).toContain('未解锁 · 需主公等级 Lv.99');
    expect(html).toContain('探索');
    expect(html).toContain('派遣');
    expect(html).toContain('领取');
    expect(html).toContain('取消');
    expect(html).toContain('研究');
    expect(html).toContain('派遣产出');

    // 皇陵进度与宝箱
    expect(html).toContain('已通关 ×3');
    expect(html).toContain('宝箱待开启 ×1');
    expect(html).toContain('开箱');
    expect(html).toContain('未解锁 · 需主公等级 Lv.80 并通关前置陵冢');
    expect(html).toContain('data-testid="p7-grave-row-grave_1"');
    expect(html).toContain('data-testid="p7-grave-row-grave_2"');
    expect(html).toContain('探宝');
  });

  it('AdventurePanel 洞天·皇陵页签改走 p7GraveApi 全域状态与写端点，不再保留纯领奖旧调用', () => {
    const source = fs.readFileSync(panelPath, 'utf8');
    for (const token of [
      'p7GraveApi\n        .getState()',
      "p7GraveApi.explore('dongtian', id)",
      "p7GraveApi.explore('grave', id)",
      'p7GraveApi.claimChest(graveId)',
      'p7GraveApi.dispatch(dongtianId, heroIds)',
      'p7GraveApi.claimDispatch(dispatchId)',
      'p7GraveApi.cancelDispatch(dispatchId)',
      'p7GraveApi.research(schoolId)',
      '<DongtianGraveBoard',
      'DongtianGraveBoard',
      'data-testid="p7-grave-result"',
    ]) {
      const normalized = source.replace(/\r\n/g, '\n');
      expect(normalized).toContain(token);
    }
    expect(source).not.toContain("apiRequest('/p7/dongtian-grave'");
    expect(source).not.toContain("apiRequest('/p7/dongtian-grave/explore'");
    expect(source).not.toContain('DongtianGraveResponseSchema');
  });

  it('p7-grave-api 路由与契约：状态、探索、开箱、派遣、领取、取消、研究', async () => {
    const mocked = vi.mocked(apiRequest);
    mocked.mockClear();

    await p7GraveApi.getState();
    expect(mocked).toHaveBeenCalledWith(
      '/p7/dongtian-grave/state',
      expect.objectContaining({ schema: expect.anything() }),
    );

    await p7GraveApi.explore('dongtian', 'dongtian_1');
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/explore',
      expect.objectContaining({ method: 'POST', body: { kind: 'dongtian', id: 'dongtian_1' } }),
    );

    await p7GraveApi.explore('grave', 'grave_1');
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/explore',
      expect.objectContaining({ method: 'POST', body: { kind: 'grave', id: 'grave_1' } }),
    );

    await p7GraveApi.claimChest('grave_1');
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/chest/claim',
      expect.objectContaining({ method: 'POST', body: { graveId: 'grave_1' } }),
    );

    await p7GraveApi.dispatch('dongtian_1', ['hero_1', 'hero_3']);
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/dongtian/dispatch',
      expect.objectContaining({
        method: 'POST',
        body: { dongtianId: 'dongtian_1', heroIds: ['hero_1', 'hero_3'] },
      }),
    );

    await p7GraveApi.claimDispatch(6);
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/dongtian/claim',
      expect.objectContaining({ method: 'POST', body: { dispatchId: 6 } }),
    );

    await p7GraveApi.cancelDispatch(6);
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/dongtian/cancel',
      expect.objectContaining({ method: 'POST', body: { dispatchId: 6 } }),
    );

    await p7GraveApi.research('harvest');
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/dongtian/research',
      expect.objectContaining({ method: 'POST', body: { school: 'harvest' } }),
    );

    const apiSource = fs.readFileSync(apiPath, 'utf8');
    for (const endpoint of [
      '/p7/dongtian-grave/state',
      '/p7/dongtian-grave/explore',
      '/p7/dongtian-grave/chest/claim',
      '/p7/dongtian-grave/dongtian/dispatch',
      '/p7/dongtian-grave/dongtian/claim',
      '/p7/dongtian-grave/dongtian/cancel',
      '/p7/dongtian-grave/dongtian/research',
    ]) {
      expect(apiSource).toContain(endpoint);
    }
  });
});

function buildGraveStatus(): P7GraveStatus {
  return {
    date: '2026-12-26',
    buytimes: 1,
    vipBuyCap: 5,
    times: 12,
    dailyUsed: 2,
    dailyLimit: 11,
    chests: [1, 2, 3, 2, 1],
    chestOpen: 1,
    chestTimes: 3,
    chestSize: 5,
    nextChestCost: 20000,
    superchestTimes: 0,
    nextSuperChestCost: 50,
    eventChestTimes: 5,
    nextEventChestCost: 10,
    eventCap: 500,
    eventAvailable: true,
    eventOrigIds: [21, 22, 23],
    pocket: [
      {
        id: 1,
        label: '月光宝石',
        rewards: [{ type: 'CURRENCY', currencyId: 'instance:gem', amount: 1 }],
        disenchantable: true,
      },
    ],
    pocketMax: 10,
    nextBuytimesCost: 600,
    campaign: {
      graveId: 'grave_1',
      name: '梁孝王冢',
      finish: 1,
      soldier: 150000,
      showBoss: true,
      reseted: false,
      troopCount: 6,
      bossTroopId: 6,
    },
    playerState: {
      heroes: [hero('hero_1', '云策', 85)],
      player: { level: 85, gold: 5000, copper: 500000, spirit: 5000 },
    },
  } as unknown as P7GraveStatus;
}

describe('T6B-5 地宫 12 协议 + 洞天加速客户端接线', () => {
  it('DongtianGraveBoard 渲染地宫军情/宝箱/口袋/战役/自动出征/活动宝箱与洞天加速入口', () => {
    const noop = () => undefined;
    const html = renderToStaticMarkup(
      createElement(DongtianGraveBoard, {
        state: buildState(),
        busy: null,
        onExploreDongtian: noop,
        onChallengeGrave: noop,
        onClaimChest: noop,
        onDispatch: noop,
        onClaimDispatch: noop,
        onCancelDispatch: noop,
        onResearch: noop,
        graveStatus: buildGraveStatus(),
        onLoadGraveStatus: noop,
        onEnterGrave: noop,
        onGraveBattle: noop,
        onAutoGrave: noop,
        onBuyGraveTimes: noop,
        onSurrenderGrave: noop,
        onOpenGraveChest: noop,
        onRefreshGraveChest: noop,
        onOpenGraveSuperChest: noop,
        onOpenGraveEventChest: noop,
        onDisenchantPocket: noop,
        onLootAllPocket: noop,
        onSpeedupDispatch: noop,
      }),
    );
    expect(html).toContain('data-testid="p7-grave-ops"');
    expect(html).toContain('地宫军情');
    expect(html).toContain('今日 2/11');
    expect(html).toContain('购买次数（600 元宝）');
    expect(html).toContain('本轮宝箱：');
    expect(html).toContain('青铜');
    expect(html).toContain('白银');
    expect(html).toContain('黄金');
    expect(html).toContain('（已开 1/5 · 第 4 轮）');
    expect(html).toContain('开宝箱（20000 铜钱）');
    expect(html).toContain('刷新宝箱（600 元宝）');
    expect(html).toContain('超级宝箱（50 元宝）');
    expect(html).toContain('活动宝箱 5/500');
    expect(html).toContain('活动单抽');
    expect(html).toContain('活动十连');
    expect(html).toContain('月光宝石');
    expect(html).toContain('data-testid="p7-grave-disenchant-1"');
    expect(html).toContain('一键拾取');
    expect(html).toContain('data-testid="p7-grave-campaign"');
    expect(html).toContain('挑战第 2 阵');
    expect(html).toContain('投降');
    expect(html).toContain('data-testid="p7-grave-auto-times"');
    expect(html).toContain('自动买次数');
    expect(html).toContain('进入地宫');
    expect(html).toContain('自动');
    // 洞天进行中的派遣提供元宝加速入口
    expect(html).toContain('data-testid="p7-dt-speedup-6"');
    expect(html).toContain('加速');
    // 进行中派遣的奇遇提示
    expect(html).toContain('驻守中');
  });

  it('p7GraveApi 新端点契约：12 协议 + 洞天加速', async () => {
    const mocked = vi.mocked(apiRequest);
    mocked.mockClear();

    await p7GraveApi.speedupDispatch(9);
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/dongtian/speedup',
      expect.objectContaining({ method: 'POST', body: { dispatchId: 9 } }),
    );
    await p7GraveApi.loadGrave();
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/grave/load',
      expect.objectContaining({ method: 'POST', body: {} }),
    );
    await p7GraveApi.loadCampaign('grave_1');
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/grave/load-campaign',
      expect.objectContaining({ method: 'POST', body: { graveId: 'grave_1' } }),
    );
    await p7GraveApi.graveBattle('grave_1', 2);
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/grave/battle',
      expect.objectContaining({ method: 'POST', body: { graveId: 'grave_1', idtroop: 2 } }),
    );
    await p7GraveApi.buyGraveTimes();
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/grave/buy-times',
      expect.objectContaining({ method: 'POST', body: {} }),
    );
    await p7GraveApi.autoGrave({
      graveId: 'grave_1',
      autobuy: true,
      autosell: true,
      sellblue: false,
      times: 3,
    });
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/grave/auto',
      expect.objectContaining({
        method: 'POST',
        body: { graveId: 'grave_1', autobuy: true, autosell: true, sellblue: false, times: 3 },
      }),
    );
    await p7GraveApi.surrenderGrave('grave_1');
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/grave/surrender',
      expect.objectContaining({ method: 'POST', body: { graveId: 'grave_1' } }),
    );
    await p7GraveApi.openGraveChest('grave_1');
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/grave/chest/open',
      expect.objectContaining({ method: 'POST', body: { graveId: 'grave_1' } }),
    );
    await p7GraveApi.refreshGraveChest();
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/grave/chest/refresh',
      expect.objectContaining({ method: 'POST', body: {} }),
    );
    await p7GraveApi.openGraveSuperChest('grave_1');
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/grave/chest/super',
      expect.objectContaining({ method: 'POST', body: { graveId: 'grave_1' } }),
    );
    await p7GraveApi.openGraveEventChest('grave_21', 10);
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/grave/chest/event',
      expect.objectContaining({ method: 'POST', body: { graveId: 'grave_21', draws: 10 } }),
    );
    await p7GraveApi.disenchantGravePocket(3);
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/grave/pocket/disenchant',
      expect.objectContaining({ method: 'POST', body: { pocketId: 3 } }),
    );
    await p7GraveApi.lootAllGravePocket();
    expect(mocked).toHaveBeenLastCalledWith(
      '/p7/dongtian-grave/grave/pocket/loot-all',
      expect.objectContaining({ method: 'POST', body: {} }),
    );

    const apiSource = fs.readFileSync(apiPath, 'utf8');
    for (const endpoint of [
      '/p7/dongtian-grave/dongtian/speedup',
      '/p7/dongtian-grave/grave/load',
      '/p7/dongtian-grave/grave/load-campaign',
      '/p7/dongtian-grave/grave/battle',
      '/p7/dongtian-grave/grave/buy-times',
      '/p7/dongtian-grave/grave/auto',
      '/p7/dongtian-grave/grave/surrender',
      '/p7/dongtian-grave/grave/chest/open',
      '/p7/dongtian-grave/grave/chest/refresh',
      '/p7/dongtian-grave/grave/chest/super',
      '/p7/dongtian-grave/grave/chest/event',
      '/p7/dongtian-grave/grave/pocket/disenchant',
      '/p7/dongtian-grave/grave/pocket/loot-all',
    ]) {
      expect(apiSource).toContain(endpoint);
    }
  });

  it('startGraveBattle 用权威 battleReport 拉起同一套 3D 战斗回放，并在结束时返回洞天·皇陵面板', () => {
    useUiStore.setState({ activeScene: 'capital', modalStack: [] });
    const snapshot = {
      heroes: [
        {
          id: 'p-yunce',
          templateId: 'hero_yunce',
          name: '云策',
        },
      ],
    };
    const started = useCampaignStore.getState().startGraveBattle({
      graveId: 'grave_1',
      graveName: '梁孝王冢',
      idtroop: 2,
      isBoss: false,
      battleReport: victoryReport,
      rewards: [{ type: 'COPPER', amount: 8000 }],
      won: true,
      playerState: snapshot as unknown as PlayerStateResponse,
    });
    expect(started).toBe(true);
    const session = useCampaignStore.getState().session;
    expect(session?.source).toBe('grave');
    expect(session?.stageId).toBe('grave:grave_1:2');
    expect(session?.stageName).toContain('梁孝王冢');
    expect(session?.chapterName).toBe('皇陵探宝');
    expect(session?.templateByUnitId['p-yunce']).toBe('hero_yunce');
    expect(useBattleStore.getState().report).toBe(victoryReport);
    expect(useBattleStore.getState().templateByUnitId['p-yunce']).toBe('hero_yunce');
    expect(useUiStore.getState().activeScene).toBe('battle');
    expect(useUiStore.getState().modalStack).toHaveLength(0);

    useCampaignStore.getState().endBattle(true);
    expect(useCampaignStore.getState().session).toBeNull();
    expect(useBattleStore.getState().report).toBeNull();
    expect(useUiStore.getState().activeScene).toBe('capital');
    expect(
      useUiStore
        .getState()
        .modalStack.some((entry) => entry.type === 'adventure' && entry.initialTab === 'dongtian'),
    ).toBe(true);

    // 点击「返回主城」或原生返回键（reopenCampaign=false）直接回到主城，不再强拉进历练弹窗
    useUiStore.setState({ activeScene: 'capital', modalStack: [] });
    useCampaignStore.getState().startGraveBattle({
      graveId: 'grave_1',
      graveName: '梁孝王冢',
      idtroop: 2,
      isBoss: false,
      battleReport: victoryReport,
      rewards: [{ type: 'COPPER', amount: 8000 }],
      won: true,
      playerState: snapshot as unknown as PlayerStateResponse,
    });
    useCampaignStore.getState().endBattle(false);
    expect(useUiStore.getState().activeScene).toBe('capital');
    expect(useUiStore.getState().modalStack).toHaveLength(0);
  });
});
