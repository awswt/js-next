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

  it('八卦塔保留购买次数入口且不再渲染旧开宝箱旁路按钮', () => {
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
    expect(html).not.toContain('data-testid="wp11-chest-bagua_3"');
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

  it('镇妖塔展示体力条、补充体力按钮与已通关层重置入口，体力为 0 时禁用挑战', () => {
    const ztMode = modeState('zhenyaota', {
      totalStages: 200,
      maxCleared: 1,
      nextIndex: 2,
      nextStageId: 'zhenyaota_2',
      zhenyaota: {
        tili: 0,
        tiliMax: 10,
        tiliBoughtToday: 1,
        tiliBuyLimit: 5,
        tiliBuyPrice: 20,
        refreshesToday: 1,
        refreshLimit: 3,
      },
    });
    const detail: Wp11ModeDetailResponse = {
      date: '2026-12-22',
      mode: ztMode,
      stages: [
        stageView('zhenyaota_1', 1, { cleared: true, clears: 1, firstClearClaimed: true }),
        stageView('zhenyaota_2', 2, { cleared: false }),
      ],
      milestones: [],
    };
    const html = renderToStaticMarkup(
      <Wp11PveBoard
        state={{ ...baseState, modes: baseState.modes.map((m) => (m.mode === 'zhenyaota' ? ztMode : m)) }}
        activeMode="zhenyaota"
        detail={detail}
        busyKey={null}
        onSelectMode={noop}
        onChallenge={noop}
        onSweep={noop}
        onClaim={noop}
        onAction={noop}
      />,
    );
    expect(html).toContain('data-testid="wp11-zhenyaota-panel"');
    expect(html).toContain('data-testid="wp11-action-add_tili"');
    expect(html).toContain('data-testid="wp11-action-add_tili_item"');
    expect(html).toContain('道具补充（军粮丸×1）');
    expect(html).toContain('0/10');
    expect(html).toContain('补充体力（20 元宝）');
    expect(html).toContain('已重置 1/3 层');
    // 已通关的 1 层可重置，未通关的 2 层重置按钮禁用
    const clearedRefresh = html.slice(html.indexOf('data-testid="wp11-refresh_floor-zhenyaota_1"'));
    expect(clearedRefresh.slice(0, 300)).not.toContain('disabled=""');
    const unclearedRefresh = html.slice(html.indexOf('data-testid="wp11-refresh_floor-zhenyaota_2"'));
    expect(unclearedRefresh.slice(0, 300)).toContain('disabled');
    // 体力为 0 时挑战按钮禁用
    const challenge = html.slice(html.indexOf('data-testid="wp11-challenge-zhenyaota_1"'));
    expect(challenge.slice(0, 300)).toContain('disabled');
  });

  it('八卦塔展示武将生命、丹药使用、奖池移除/抽取与一击必杀入口', () => {
    const baguaMode = modeState('bagua', {
      totalStages: 50,
      maxCleared: 3,
      nextIndex: 4,
      nextStageId: 'bagua_4',
      dailyLimit: 6,
      bagua: {
        heroes: [
          { heroId: 'hero_1', name: '关羽', hp: 50, maxHp: 100, dead: false },
          { heroId: 'hero_2', name: '张飞', hp: 0, maxHp: 100, dead: true },
        ],
        hpRecoverNum: 1,
        reviveNum: 1,
        oneKillGold: 50,
        lottery: null,
      },
    });
    const chestPool = Array.from({ length: 6 }, (_, idx) => ({
      id: `bagua_chest_1_3_${idx + 1}`,
      reward: { type: 'COPPER' as const, amount: 100 * (idx + 1) },
      weight: 8,
      quality: 'PURPLE' as const,
      isSpecial: false,
    }));
    const detail: Wp11ModeDetailResponse = {
      date: '2026-12-22',
      mode: baguaMode,
      stages: [
        stageView('bagua_1', 1),
        stageView('bagua_2', 2),
        stageView('bagua_3', 3, { cleared: true, clears: 1, chestPool }),
        stageView('bagua_4', 4),
        stageView('bagua_5', 5),
      ],
      milestones: [],
    };
    const html = renderToStaticMarkup(
      <Wp11PveBoard
        state={{ ...baseState, modes: baseState.modes.map((m) => (m.mode === 'bagua' ? baguaMode : m)) }}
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
    expect(html).toContain('data-testid="wp11-bagua-panel"');
    expect(html).toContain('单体恢复药');
    expect(html).toContain('全体恢复药');
    expect(html).toContain('data-testid="wp11-bagua-hero-hero_1"');
    expect(html).toContain('50/100');
    expect(html).toContain('data-testid="wp11-bagua-recover-hero_1"');
    expect(html).toContain('data-testid="wp11-bagua-recover-hero_2"');
    expect(html).toContain('data-testid="wp11-bagua-revive-all"');
    expect(html).toContain('阵亡');
    // 已通关未开箱的 3 层展示前 5 个候选与抽取按钮（第 6 件不在奖池内）
    expect(html).toContain('data-testid="wp11-lottery-bagua_3"');
    expect(html).toContain('data-testid="wp11-lottery-item-bagua_chest_1_3_5"');
    expect(html).not.toContain('data-testid="wp11-lottery-item-bagua_chest_1_3_6"');
    expect(html).toContain('data-testid="wp11-lottery-remove-bagua_chest_1_3_1"');
    expect(html).toContain('data-testid="wp11-lottery-draw-bagua_3"');
    expect(html).toContain('剩余 5 件');
    // 一击必杀：已解锁的 4 层可点，未解锁的 5 层禁用
    expect(html).toContain('data-testid="wp11-one_kill-bagua_4"');
    const unlockedKill = html.slice(html.indexOf('data-testid="wp11-one_kill-bagua_4"'));
    expect(unlockedKill.slice(0, 300)).not.toContain('disabled=""');
    const lockedKill = html.slice(html.indexOf('data-testid="wp11-one_kill-bagua_5"'));
    expect(lockedKill.slice(0, 300)).toContain('disabled=""');
  });

  it('八卦塔全灭时禁用普通挑战与一击必杀', () => {
    const baguaMode = modeState('bagua', {
      totalStages: 50,
      maxCleared: 3,
      nextIndex: 4,
      nextStageId: 'bagua_4',
      dailyLimit: 6,
      bagua: {
        heroes: [
          { heroId: 'hero_1', name: '关羽', hp: 0, maxHp: 100, dead: true },
          { heroId: 'hero_2', name: '张飞', hp: 0, maxHp: 100, dead: true },
        ],
        hpRecoverNum: 1,
        reviveNum: 1,
        oneKillGold: 50,
        lottery: null,
      },
    });
    const detail: Wp11ModeDetailResponse = {
      date: '2026-12-22',
      mode: baguaMode,
      stages: [
        stageView('bagua_1', 1, { cleared: true }),
        stageView('bagua_2', 2, { cleared: true }),
        stageView('bagua_3', 3, { cleared: true }),
        stageView('bagua_4', 4),
      ],
      milestones: [],
    };
    const html = renderToStaticMarkup(
      <Wp11PveBoard
        state={{ ...baseState, modes: baseState.modes.map((m) => (m.mode === 'bagua' ? baguaMode : m)) }}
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
    const challenge = html.slice(html.indexOf('data-testid="wp11-challenge-bagua_4"'));
    expect(challenge.slice(0, 300)).toContain('disabled=""');
    const oneKill = html.slice(html.indexOf('data-testid="wp11-one_kill-bagua_4"'));
    expect(oneKill.slice(0, 300)).toContain('disabled=""');
  });

  it('地阁展示登阶进度与战败挂起操作，兑泽寺展示阶位/加成与降阶/放弃/刷新入口', () => {
    const earthMode = modeState('earthPavilion', {
      totalStages: 63,
      maxCleared: 2,
      nextIndex: 3,
      nextStageId: 'earth_3',
      earthPavilion: {
        isDead: true,
        step: 2,
        stepMax: 5,
        retryTime: 1_700_000_000_000,
        pendingStageId: 'earth_2',
        reviveGold: 20,
        oneKillGold: 30,
      },
    });
    const earthDetail: Wp11ModeDetailResponse = {
      date: '2026-12-22',
      mode: earthMode,
      stages: [stageView('earth_1', 1, { cleared: true }), stageView('earth_2', 2, { cleared: true }), stageView('earth_3', 3)],
      milestones: [],
    };
    const earthHtml = renderToStaticMarkup(
      <Wp11PveBoard
        state={{ ...baseState, modes: baseState.modes.map((m) => (m.mode === 'earthPavilion' ? earthMode : m)) }}
        activeMode="earthPavilion"
        detail={earthDetail}
        busyKey={null}
        onSelectMode={noop}
        onChallenge={noop}
        onSweep={noop}
        onClaim={noop}
        onAction={noop}
      />,
    );
    expect(earthHtml).toContain('data-testid="wp11-earth-panel"');
    expect(earthHtml).toContain('2/5');
    expect(earthHtml).toContain('data-testid="wp11-earth-dead"');
    expect(earthHtml).toContain('data-testid="wp11-earth-revive"');
    expect(earthHtml).toContain('data-testid="wp11-earth-giveup"');
    expect(earthHtml).toContain('复活（20 元宝）');
    const deadChallenge = earthHtml.slice(earthHtml.indexOf('data-testid="wp11-challenge-earth_3"'));
    expect(deadChallenge.slice(0, 300)).toContain('disabled');
    expect(earthHtml).toContain('data-testid="wp11-one_kill-earth_3"');

    const lakeMode = modeState('lakeTemple', {
      totalStages: 78,
      maxCleared: 2,
      nextIndex: 3,
      nextStageId: 'lakedungeon_3',
      lakeTemple: {
        tier: 3,
        conditionType: 4,
        conditionParam: 7,
        maxConditionLevel: 999,
        bonusRank: 3,
        bonusMult: 1.4,
        isLevelup: true,
        refreshedCount: 2,
        refreshGold: 30,
        refreshMax: 4,
        oneKillGold: 50,
      },
    });
    const lakeDetail: Wp11ModeDetailResponse = {
      date: '2026-12-22',
      mode: lakeMode,
      stages: [stageView('lakedungeon_1', 1, { cleared: true }), stageView('lakedungeon_3', 3)],
      milestones: [],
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
    expect(lakeHtml).toContain('data-testid="wp11-lake-panel"');
    expect(lakeHtml).toContain('3/78');
    expect(lakeHtml).toContain('阵亡上限(7)');
    expect(lakeHtml).toContain('×1.40');
    expect(lakeHtml).toContain('上次达成升阶');
    expect(lakeHtml).toContain('data-testid="wp11-lake-bonus_refresh"');
    expect(lakeHtml).toContain('data-testid="wp11-lake-degrade"');
    expect(lakeHtml).toContain('data-testid="wp11-lake-giveup"');
    expect(lakeHtml).toContain('data-testid="wp11-one_kill-lakedungeon_3"');

    const lakeMaxed = modeState('lakeTemple', {
      totalStages: 78,
      lakeTemple: {
        tier: 1,
        conditionType: 4,
        conditionParam: 7,
        maxConditionLevel: 999,
        bonusRank: 5,
        bonusMult: 1.8,
        isLevelup: false,
        refreshedCount: 4,
        refreshGold: 30,
        refreshMax: 4,
        oneKillGold: 50,
      },
    });
    const maxedHtml = renderToStaticMarkup(
      <Wp11PveBoard
        state={{ ...baseState, modes: baseState.modes.map((m) => (m.mode === 'lakeTemple' ? lakeMaxed : m)) }}
        activeMode="lakeTemple"
        detail={{ ...lakeDetail, mode: lakeMaxed }}
        busyKey={null}
        onSelectMode={noop}
        onChallenge={noop}
        onSweep={noop}
        onClaim={noop}
        onAction={noop}
      />,
    );
    const refreshBtn = maxedHtml.slice(maxedHtml.indexOf('data-testid="wp11-lake-bonus_refresh"'));
    expect(refreshBtn.slice(0, 400)).toContain('disabled');
    const degradeBtn = maxedHtml.slice(maxedHtml.indexOf('data-testid="wp11-lake-degrade"'));
    expect(degradeBtn.slice(0, 400)).toContain('disabled');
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
