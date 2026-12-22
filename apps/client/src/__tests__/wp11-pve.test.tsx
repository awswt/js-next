import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  Wp11ModeDetailResponse,
  Wp11ModeStateView,
  Wp11PveMode,
  Wp11PveStateResponse,
  Wp11StageView,
} from '@js/shared';
import { Wp11PveBoard } from '../ui/panels/p7/Wp11PvePanel';
import { PveTowersPanel } from '../ui/panels/p7/PveTowersPanel';

function modeState(mode: Wp11PveMode, patch: Partial<Wp11ModeStateView> = {}): Wp11ModeStateView {
  return {
    mode,
    label: {
      dummy: '木人巷',
      zhenyaota: '镇妖塔',
      trials: '试炼塔',
      bagua: '八卦塔',
      earthPavilion: '地阁',
      sealMonster: '斩妖训练',
      lakeTemple: '兑泽寺',
    }[mode],
    unlocked: true,
    openLevel: 1,
    tower: true,
    totalStages: 32,
    maxCleared: 1,
    nextIndex: 2,
    nextStageId: `${mode}_2`,
    dailyUsed: 1,
    dailyLimit: 10,
    sweepUsed: 0,
    sweepLimit: 1,
    clearedCount: 1,
    claimedKeys: [],
    bestScore: 1500,
    dailyExtra: {},
    ...patch,
  };
}

function stageView(id: string, index: number, patch: Partial<Wp11StageView> = {}): Wp11StageView {
  return {
    id,
    index,
    name: `木人巷 · 第${index}关`,
    recommendedLevel: 30,
    recommendedPower: 2000,
    staminaCost: 0,
    enemies: [{ heroId: 'hero_gen_2', level: 30, slot: 4, star: 1, name: '守卫天神' }],
    firstClearRewards: [{ type: 'COPPER', amount: 1950 }],
    repeatRewards: [{ type: 'COPPER', amount: 840 }],
    cleared: false,
    clears: 0,
    bestScore: 0,
    firstClearClaimed: false,
    chestClaimed: false,
    ...patch,
  };
}

const baseState: Wp11PveStateResponse = {
  date: '2026-12-22',
  playerLevel: 80,
  modes: [
    modeState('dummy'),
    modeState('zhenyaota', { totalStages: 200, maxCleared: 3, nextIndex: 4, nextStageId: 'zhenyaota_4' }),
    modeState('trials', { totalStages: 46 }),
    modeState('bagua', { totalStages: 50, dailyLimit: 6, dailyExtra: { extraAttempts: 1 } }),
    modeState('earthPavilion', { totalStages: 63 }),
    modeState('sealMonster', { totalStages: 60, dailyExtra: { buffStacks: 2 } }),
    modeState('lakeTemple', { totalStages: 78 }),
  ],
};

const dummyDetail: Wp11ModeDetailResponse = {
  date: '2026-12-22',
  mode: modeState('dummy'),
  stages: [
    stageView('dummy_1', 1, { cleared: true, clears: 2, bestScore: 1500, firstClearClaimed: true }),
    stageView('dummy_2', 2),
    stageView('dummy_3', 3),
  ],
  milestones: [
    {
      id: 'dummy_milestone_1',
      minDamage: 1000,
      rewards: [{ type: 'COPPER', amount: 800 }],
      reached: true,
      claimed: false,
    },
    {
      id: 'dummy_milestone_3',
      minDamage: 8000,
      rewards: [{ type: 'COPPER', amount: 6000 }],
      reached: false,
      claimed: false,
    },
  ],
};

const noop = () => undefined;

describe('WP11 Wp11PveBoard 高阶副本看板', () => {
  it('渲染 7 大玩法分区、木人巷进度/次数/里程碑与关卡锁定态', () => {
    const html = renderToStaticMarkup(
      <Wp11PveBoard
        state={baseState}
        activeMode="dummy"
        detail={dummyDetail}
        busyKey={null}
        onSelectMode={noop}
        onChallenge={noop}
        onSweep={noop}
        onClaim={noop}
        onAction={noop}
      />,
    );
    expect(html).toContain('data-testid="wp11-pve-panel"');
    for (const label of ['木人巷', '镇妖塔', '试炼塔', '八卦塔', '地阁', '斩妖训练', '兑泽寺']) {
      expect(html).toContain(label);
    }
    expect(html).toContain('data-testid="wp11-mode-dummy"');
    expect(html).toContain('data-testid="wp11-mode-lakeTemple"');
    expect(html).toContain('进度');
    expect(html).toContain('今日挑战');
    expect(html).toContain('最高伤害');
    expect(html).toContain('1,500');
    expect(html).toContain('data-testid="wp11-milestone-dummy_milestone_1"');
    expect(html).toContain('data-testid="wp11-claim-dummy_milestone_1"');
    expect(html).toContain('data-testid="wp11-stage-dummy_1"');
    expect(html).toContain('data-testid="wp11-challenge-dummy_1"');
    // 第 2 关已解锁（maxCleared=1 → 下一层为 2），第 3 关锁定按钮 disabled
    const stage3 = html.slice(html.indexOf('data-testid="wp11-stage-dummy_3"'));
    expect(stage3).toContain('disabled');
    // 未达成的里程碑领取按钮禁用
    const unlucky = html.slice(html.indexOf('data-testid="wp11-claim-dummy_milestone_3"'));
    expect(unlucky.slice(0, 200)).toContain('disabled');
    expect(html).not.toMatch(/color-mix\(|:has\(|\bdvh\b|\bsvh\b/);
  });

  it('八卦塔已通关层显示开宝箱按钮与购买次数入口', () => {
    const baguaMode = modeState('bagua', {
      totalStages: 50,
      maxCleared: 3,
      dailyLimit: 7,
      dailyExtra: { extraAttempts: 1 },
    });
    const detail: Wp11ModeDetailResponse = {
      date: '2026-12-22',
      mode: baguaMode,
      templates: [
        { index: 1, name: '乾天塔', challengeLevel: 60, ground: 41, startFloor: 1, endFloor: 10, sourceCampaignId: 300 },
      ],
      stages: [
        stageView('bagua_1', 1, { cleared: true }),
        stageView('bagua_2', 2, { cleared: true }),
        stageView('bagua_3', 3, {
          cleared: true,
          clears: 1,
          chestPool: [
            {
              id: 'bagua_chest_1_3_1',
              reward: { type: 'ITEM', itemId: 'item_mat_xuantie', amount: 5 },
              weight: 8,
              quality: 'PURPLE',
              isSpecial: false,
            },
          ],
        }),
      ],
      milestones: [],
    };
    const state: Wp11PveStateResponse = {
      ...baseState,
      modes: baseState.modes.map((item) => (item.mode === 'bagua' ? baguaMode : item)),
    };
    const html = renderToStaticMarkup(
      <Wp11PveBoard
        state={state}
        activeMode="bagua"
        detail={detail}
        busyKey={null}
        onSelectMode={noop}
        onChallenge={noop}
        onSweep={noop}
        onClaim={noop}
        onAction={noop}
      />,
    );
    expect(html).toContain('data-testid="wp11-chest-bagua_3"');
    expect(html).toContain('data-testid="wp11-action-buy_attempts"');
    expect(html).toContain('购买挑战次数');
    expect(html).toContain('乾天塔');
    expect(html).toContain('data-testid="wp11-sweep-btn"');
  });

  it('斩妖训练显示鼓舞与刷新入口，兑泽寺展示条件判定文本', () => {
    const sealMode = modeState('sealMonster', { totalStages: 60, dailyExtra: { buffStacks: 2 } });
    const sealDetail: Wp11ModeDetailResponse = {
      date: '2026-12-22',
      mode: sealMode,
      stages: [stageView('sealmonster_1', 1, { name: '斩妖训练 · 第1关' })],
      milestones: [],
      buffs: [{ buff: 2, exp: 40 }],
      refreshGolds: [{ times: 2 }],
    };
    const sealHtml = renderToStaticMarkup(
      <Wp11PveBoard
        state={{ ...baseState, modes: baseState.modes.map((m) => (m.mode === 'sealMonster' ? sealMode : m)) }}
        activeMode="sealMonster"
        detail={sealDetail}
        busyKey={null}
        onSelectMode={noop}
        onChallenge={noop}
        onSweep={noop}
        onClaim={noop}
        onAction={noop}
      />,
    );
    expect(sealHtml).toContain('data-testid="wp11-action-inspire"');
    expect(sealHtml).toContain('data-testid="wp11-action-refresh"');
    expect(sealHtml).toContain('鼓舞 ×2');

    const lakeMode = modeState('lakeTemple', { totalStages: 78 });
    const lakeDetail: Wp11ModeDetailResponse = {
      date: '2026-12-22',
      mode: lakeMode,
      stages: [
        stageView('lakedungeon_1', 1, {
          name: '兑泽寺 · 第1关',
          condition: { type: 4, param: 7, levelupType: 1, levelupParam: 2, maxLevel: 999 },
        }),
      ],
      milestones: [],
      conditionTypes: [{ id: 4, desc: '阵亡不超过 n 将' }],
    };
    const lakeHtml = renderToStaticMarkup(
      <Wp11PveBoard
        state={{ ...baseState, modes: baseState.modes.map((m) => (m.mode === 'lakeTemple' ? lakeMode : m)) }}
        activeMode="lakeTemple"
        detail={lakeDetail}
        busyKey={null}
        onSelectMode={noop}
        onChallenge={noop}
        onSweep={noop}
        onClaim={noop}
        onAction={noop}
      />,
    );
    expect(lakeHtml).toContain('兑泽寺 · 第1关');
    expect(lakeHtml).toContain('阵亡上限(7)');
  });

  it('通天降魔入口新增「高阶副本」页签并支持 initialTab=dungeons', () => {
    const html = renderToStaticMarkup(<PveTowersPanel initialTab="dungeons" />);
    expect(html).toContain('data-testid="p7-tab-dungeons"');
    expect(html).toContain('高阶副本');
    expect(html).toContain('通天塔');
    expect(html).toContain('封魔降魔');
    expect(html).toContain('精英试炼');
  });
});
