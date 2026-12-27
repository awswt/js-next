import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { apiRequest } from '../net/http';
import { DongtianGraveBoard } from '../ui/panels/AdventurePanel';
import type { P7DongtianGraveState } from '../net/p7-grave-api';
import { p7GraveApi } from '../net/p7-grave-api';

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
