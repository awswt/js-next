import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type {
  DivinityBattleResponse,
  DivinityGuard,
  DivinityHarvestResponse,
  DivinityStateResponse,
} from '@js/shared';
import { DivinityMineView } from '../ui/panels/wp14a/DivinityMineView';
import type { DivinityMineViewProps } from '../ui/panels/wp14a/DivinityMineView';

const GUARD_NAMES = ['巡游天兵', '巡游天神', '镇殿天将', '护法神将', '秘境首领'] as const;
const LEVEL_DOWNS = [16, 12, 8, 4, 0] as const;
const REWARDS = [50, 50, 50, 50, 150] as const;

function makeGuards(defeatedMask: number, cooldownRemainingMs = 0): DivinityGuard[] {
  return GUARD_NAMES.map((name, slotIndex) => ({
    slotIndex,
    idtroop: slotIndex * 2,
    level: Math.max(1, 20 - (LEVEL_DOWNS[slotIndex] ?? 0)),
    levelDown: LEVEL_DOWNS[slotIndex] ?? 0,
    name,
    heroIds: ['hero-1', 'hero-2', 'hero-3'],
    defeated: (defeatedMask & (1 << slotIndex)) !== 0,
    rewardStone: REWARDS[slotIndex] ?? 0,
    cooldownRemainingMs,
    position: { x: 10 + slotIndex * 4, y: 0, z: -5 + slotIndex * 3 },
  }));
}

function makeState(overrides: Partial<DivinityStateResponse> = {}): DivinityStateResponse {
  const defeatedMask = overrides.defeatedMask ?? 0;
  const cooldownRemainingMs = overrides.cooldownRemainingMs ?? 0;
  return {
    mineLevel: 20,
    baseStonePerHarvest: 30,
    dailyHarvestLimit: 2,
    harvestTimesUsed: 0,
    harvestRemaining: 2,
    defeatedMask,
    killall: false,
    cooldownUntil: 0,
    cooldownMs: 60000,
    cooldownRemainingMs,
    stoneBalance: 420,
    dateKey: '2026-12-28',
    guards: makeGuards(defeatedMask, cooldownRemainingMs),
    ...overrides,
  };
}

function makeBattleReport(roundsPlayed: number, won: boolean) {
  return {
    engineVersion: '1.0.0' as const,
    mode: 'PVE' as const,
    seed: 12345,
    firstMover: 'PLAYER' as const,
    maxRounds: 20,
    maxRage: 100,
    setupEvents: [],
    rounds: [],
    finalUnits: [],
    summary: {
      winnerSide: (won ? 'PLAYER' : 'ENEMY') as 'PLAYER' | 'ENEMY',
      loserSide: (won ? 'ENEMY' : 'PLAYER') as 'PLAYER' | 'ENEMY',
      outcomeReason: 'ANNIHILATION' as const,
      roundsPlayed,
      stars: won ? 3 : 0,
      firstMover: 'PLAYER' as const,
      playerSurvivors: won ? 4 : 0,
      enemySurvivors: won ? 0 : 4,
      playerHpPct: won ? 78 : 0,
      enemyHpPct: won ? 0 : 61,
      playerTotalDamage: 4800,
      enemyTotalDamage: 1600,
    },
  };
}

function makeBattleResponse(overrides: Partial<DivinityBattleResponse> = {}): DivinityBattleResponse {
  return {
    won: true,
    iswin: 1,
    idtroop: 8,
    slotIndex: 4,
    stoneGained: 150,
    killall: false,
    cooldownUntil: 0,
    cooldownMs: 60000,
    cooldownRemainingMs: 0,
    battleReport: makeBattleReport(8, true),
    replayId: 'replay-divinity-1',
    rewards: [],
    state: makeState(),
    ...overrides,
  };
}

function makeHarvestResponse(overrides: Partial<DivinityHarvestResponse> = {}): DivinityHarvestResponse {
  return {
    goldConsume: 0,
    stoneOutput: 30,
    harvestTimes: 1,
    harvestTimesUsed: 1,
    dailyHarvestLimit: 2,
    stoneBalance: 450,
    state: makeState({ harvestTimesUsed: 1, harvestRemaining: 1, stoneBalance: 450 }),
    ...overrides,
  };
}

function renderView(overrides: Partial<DivinityMineViewProps> = {}): string {
  const props: DivinityMineViewProps = {
    state: makeState(),
    onHarvest: () => {},
    onBattle: () => {},
    lastBattle: null,
    lastHarvest: null,
    busyKey: null,
    cooldownRemainingMs: 0,
    gold: 100,
    error: null,
    ...overrides,
  };
  return renderToStaticMarkup(createElement(DivinityMineView, props));
}

describe('Wave 6A · T6A-4 神格采矿面板与 API', () => {
  it('① 初始逐级开放第 1 名守军可挑战、三档收获按钮与闭环/日切/VIP 文案正确', () => {
    const html = renderView();
    for (let i = 1; i <= 5; i += 1) {
      expect(html).toContain(`data-testid="divinity-guard-${i}"`);
    }
    expect((html.match(/挑战守军/g) ?? []).length).toBe(1);
    expect((html.match(/前置未击败/g) ?? []).length).toBe(4);
    expect(html).toContain('可挑战');
    expect(html).toContain('击败全部5名守军可享矿脉等级+5');
    expect(html).toContain('铭石可用于神格槽升级材料不足时一键补足');
    expect(html).toContain('提升 VIP 等级可增加每日收获次数');
    expect(html).toContain('UTC 00:00');
    expect(html).toContain('1x 免费收获');
    expect(html).toContain('0 元宝 · 预计得 30 铭石');
    expect(html).toContain('2x 元宝收获');
    expect(html).toContain('10 元宝 · 预计得 60 铭石');
    expect(html).toContain('3x 元宝收获');
    expect(html).toContain('20 元宝 · 预计得 90 铭石');
    expect((html.match(/disabled=""/g) ?? []).length).toBe(4);
  });

  it('② 已击败第 1 名守军后第 2 名开放，其余前置未击败禁用', () => {
    const html = renderView({
      state: makeState({ defeatedMask: 0b00001, harvestTimesUsed: 0 }),
    });
    expect(html).toContain('已击败 ✓');
    expect((html.match(/disabled=""/g) ?? []).length).toBe(4);
    expect((html.match(/挑战守军/g) ?? []).length).toBe(1);
    expect((html.match(/前置未击败/g) ?? []).length).toBe(3);
    expect(html).toContain('守军进度');
    expect(html).toContain('1/5 名已击败');
  });

  it('③ 冷却中全部挑战按钮禁用并显示倒计时秒数', () => {
    const html = renderView({
      state: makeState({ cooldownUntil: Date.now() + 60000, cooldownRemainingMs: 60000 }),
      cooldownRemainingMs: 60000,
    });
    expect(html).toContain('挑战冷却中 60 s');
    expect((html.match(/disabled=""/g) ?? []).length).toBe(5);
    expect(html).not.toContain('挑战守军');
  });

  it('④ 全清后展示全清加成 +5 已生效与提升后的矿脉等级', () => {
    const html = renderView({
      state: makeState({
        mineLevel: 25,
        baseStonePerHarvest: 42,
        defeatedMask: 0b11111,
        killall: true,
      }),
      cooldownRemainingMs: 0,
    });
    expect(html).toContain('全清加成 +5 已生效');
    expect(html).toContain('Lv.25');
    expect(html).toContain('5/5 名已击败');
    expect((html.match(/disabled=""/g) ?? []).length).toBe(5);
  });

  it('⑤ 今日收获次数用完时三档收获全部禁用并提示', () => {
    const html = renderView({
      state: makeState({
        dailyHarvestLimit: 1,
        harvestTimesUsed: 1,
        harvestRemaining: 0,
      }),
    });
    expect(html).toContain('今日收获次数已用完');
    expect((html.match(/disabled=""/g) ?? []).length).toBe(7);
    expect((html.match(/挑战守军/g) ?? []).length).toBe(1);
  });

  it('⑥ 失败结果展示 60 秒冷却提示，胜利结果展示铭石获得与全清横幅', () => {
    const lostHtml = renderView({
      lastBattle: makeBattleResponse({
        won: false,
        iswin: 0,
        stoneGained: 0,
        cooldownUntil: Date.now() + 60000,
        cooldownRemainingMs: 60000,
        battleReport: makeBattleReport(6, false),
        state: makeState({ cooldownRemainingMs: 60000 }),
      }),
      cooldownRemainingMs: 60000,
    });
    expect(lostHtml).toContain('挑战失利 · 休整 60 秒后可再次挑战');
    expect(lostHtml).toContain('共 6 回合');
    expect(lostHtml).toContain('我方失利');

    const wonHtml = renderView({
      lastBattle: makeBattleResponse({
        won: true,
        stoneGained: 150,
        killall: true,
        state: makeState({ killall: true, defeatedMask: 0b11111, mineLevel: 25 }),
      }),
      lastHarvest: makeHarvestResponse({ goldConsume: 10, stoneOutput: 60, harvestTimes: 2 }),
      onReplay: () => {},
    });
    expect(wonHtml).toContain('挑战胜利 · 获得铭石 +150');
    expect(wonHtml).toContain('已全清守军！矿脉等级 +5，收获产量大幅提升');
    expect(wonHtml).toContain('共 8 回合');
    expect(wonHtml).toContain('我方胜出');
    expect(wonHtml).toContain('divinity-battle-3d-replay');
    expect(wonHtml).toContain('观看 3D 战报回放');
    expect(wonHtml).toContain('收获成功 · 获得铭石 +60');
    expect(wonHtml).toContain('消耗元宝 10');
  });

  it('⑦ WebView 110 红线、零内部字段黑话与 API 契约检查', () => {
    const root = path.resolve(__dirname, '../..');
    const files = [
      path.join(root, 'src/net/divinity-api.ts'),
      path.join(root, 'src/ui/panels/wp14a/DivinityMineView.tsx'),
      path.join(root, 'src/ui/panels/wp14a/DivinityMinePanel.tsx'),
    ];
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source).not.toContain('color-mix(');
      expect(source).not.toContain(':has(');
      expect(source).not.toContain('transition-all');
      expect(source).not.toMatch(/text-\[(9|10)px\]/);
      expect(source).not.toMatch(/[dsv]vh/);
      expect(source).not.toMatch(/P5Card|P5Shell/);
      expect(source).not.toMatch(new RegExp('<' + 'table', 'i'));
    }
    const apiSource = fs.readFileSync(files[0]!, 'utf8');
    expect(apiSource).toContain("'/divinity/state'");
    expect(apiSource).toContain("'/divinity/battle'");
    expect(apiSource).toContain("'/divinity/harvest'");
    expect(apiSource).toContain('DivinityStateResponseSchema');
    expect(apiSource).toContain('DivinityBattleResponseSchema');
    expect(apiSource).toContain('DivinityHarvestResponseSchema');
    const panelSource = fs.readFileSync(files[2]!, 'utf8');
    expect(panelSource).toContain('openReportReplay');

    const html = [
      renderView(),
      renderView({ state: makeState({ killall: true, defeatedMask: 0b11111 }) }),
      renderView({ lastBattle: makeBattleResponse() }),
    ].join('\n');
    expect(html).not.toContain('idtroop');
    expect(html).not.toContain('defeatedMask');
    expect(html).not.toContain('slotIndex');
    expect(html).not.toMatch(new RegExp('<' + 'table', 'i'));
  });
});
