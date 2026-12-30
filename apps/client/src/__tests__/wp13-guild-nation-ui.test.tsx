import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type {
  PlayerStateResponse,
  Wp13AssaultStateResponse,
  Wp13BrawlStateResponse,
  Wp13GuildStateResponse,
  Wp13NationFameStateResponse,
  Wp13NationPhantomStateResponse,
  Wp13NationStateResponse,
  Wp13RescueStateResponse,
} from '@js/shared';
import { usePlayerStore } from '../stores/player-store';
import { useUiStore } from '../stores/ui-store';
import {
  buildAssaultFormationSlots,
  buildInitialAssaultFormationDraft,
  toggleAssaultFormationHero,
  Wp13AssaultSection,
  type AssaultFormationDraft,
} from '../ui/panels/wp13/Wp13AssaultSection';
import { Wp13BrawlSection } from '../ui/panels/wp13/Wp13BrawlSection';
import { Wp13GuildNationPanel } from '../ui/panels/wp13/Wp13GuildNationPanel';
import { Wp13GuildSection } from '../ui/panels/wp13/Wp13GuildSection';
import { Wp13NationSection } from '../ui/panels/wp13/Wp13NationSection';
import {
  Wp13NationFamePanel,
  Wp13NationPhantomPanel,
} from '../ui/panels/wp13/Wp13NationSubsystems';
import { Wp13RescueSection } from '../ui/panels/wp13/Wp13RescueSection';

const here = path.dirname(fileURLToPath(import.meta.url));
const wp13Dir = path.resolve(here, '../ui/panels/wp13');

const guildState: Wp13GuildStateResponse = {
  guild: {
    id: 'guild-1',
    name: '西岐同盟',
    tag: 'XQ',
    description: '同心伐纣',
    leaderPlayerId: 'player-1',
    leaderName: '姜子牙',
    joinPolicy: 'OPEN',
    level: 2,
    exp: 840,
    expToNext: 1680,
    contribution: 1000,
    reputation: 100,
    memberCount: 1,
    capacity: 24,
    createdAt: 1,
    updatedAt: 2,
  },
  membership: {
    role: 'LEADER',
    contribution: 800,
    donationsToday: 1,
    donationsLimit: 3,
    canManage: true,
  },
  members: [
    {
      playerId: 'player-1',
      name: '姜子牙',
      level: 30,
      role: 'LEADER',
      contribution: 800,
      joinedAt: 1,
    },
  ],
  techs: [
    {
      id: 1,
      name: '同盟等级',
      description: '提高成员上限',
      level: 0,
      nextLevel: 1,
      nextRequirement: 100,
      maxLevel: 100,
    },
  ],
  tasks: [
    {
      id: 'donate_1',
      title: '同盟捐献 I',
      description: '今日捐献 1 次',
      progress: 1,
      target: 1,
      claimable: true,
      claimed: false,
      rewards: [{ type: 'COPPER', amount: 500 }],
    },
  ],
  applications: [],
  pendingApplicationGuildId: null,
};

const nationState: Wp13NationStateResponse = {
  seasonKey: '2026-12',
  dateKey: '2026-12-22',
  map: { id: 1, name: '官渡之战', desc: '1v1 地图' },
  cities: [
    {
      id: 1,
      mapId: 1,
      type: 2,
      side: 4,
      name: '官渡',
      icon: 'basecamp',
      baseDefence: 50000,
      effectiveDefence: 500,
      adjacentCityIds: [22],
      ownerGuildId: null,
      ownerGuildName: null,
      ownerPlayerId: null,
      ownerPlayerName: null,
      garrison: 0,
      captureCount: 0,
      capturedAt: null,
      settledToday: false,
    },
    {
      id: 22,
      mapId: 1,
      type: 2,
      side: 6,
      name: '乌巢',
      icon: 'basecamp',
      baseDefence: 60000,
      effectiveDefence: 600,
      adjacentCityIds: [1],
      ownerGuildId: null,
      ownerGuildName: null,
      ownerPlayerId: null,
      ownerPlayerName: null,
      garrison: 0,
      captureCount: 0,
      capturedAt: null,
      settledToday: false,
    },
  ],
  cards: [{ id: 1, name: '强攻令', type: 2, desc: '增援攻击', resource: 2000, time: 30 }],
  events: [{ id: 1, day: 2, eventId: 2, name: '杀敌斩将' }],
  myGuildId: null,
  myContribution: 0,
  myReputation: 0,
  myWins: 0,
  myLosses: 0,
  ownedCityCount: 0,
};

// ref: data/tables/seed/wp13-guild-nation.json nation_rank_chests（id1 cost1000 require_rank 0；id2 cost1500 require_rank 50000；id3 cost2000 require_rank 120000）
// ref: nation_rank_chest_items chest1 可见池 id 1（碎片 235 fragment1 max10 quality4 weight10）、id 2（碎片 109）、id 4（整卡 type19 param1=1000）、id 5（整卡 type51 param1=2）
// ref: nation_fame_remove_costs id1..9 = 5/15/30/60/100/150/200/250/300
const fameState: Wp13NationFameStateResponse = {
  seasonKey: '2026-12',
  dateKey: '2026-12-22',
  reputation: 60000,
  contribution: 5000,
  gold: 30000,
  chests: [
    {
      id: 1, cost: 1000, requireRank: 0, desc: 20914, isOpen: true, unlocked: true,
      items: [
        { id: 1, idChest: 1, param0: 235, param1: 1, treasureType: 0, fragment: 1, fragmentMax: 10, isWhole: false, isSpecial: true, isReserve: false, isVisible: true, weight: 10, quality: 4 },
        { id: 2, idChest: 1, param0: 109, param1: 1, treasureType: 0, fragment: 1, fragmentMax: 10, isWhole: false, isSpecial: true, isReserve: false, isVisible: true, weight: 10, quality: 4 },
        { id: 4, idChest: 1, param0: 0, param1: 1000, treasureType: 19, fragment: 0, fragmentMax: 0, isWhole: true, isSpecial: false, isReserve: false, isVisible: true, weight: 10, quality: 4 },
        { id: 5, idChest: 1, param0: 0, param1: 2, treasureType: 51, fragment: 0, fragmentMax: 0, isWhole: true, isSpecial: false, isReserve: false, isVisible: true, weight: 2, quality: 4 },
      ],
    },
    { id: 2, cost: 1500, requireRank: 50000, desc: 20914, isOpen: true, unlocked: true, items: [] },
    { id: 3, cost: 2000, requireRank: 120000, desc: 20914, isOpen: true, unlocked: false, items: [] },
  ],
  removeCosts: [
    { count: 1, cost: 5 }, { count: 2, cost: 15 }, { count: 3, cost: 30 }, { count: 4, cost: 60 },
    { count: 5, cost: 100 }, { count: 6, cost: 150 }, { count: 7, cost: 200 }, { count: 8, cost: 250 },
    { count: 9, cost: 300 },
  ],
  fragments: [{ itemId: 235, fragmentNum: 3, fragmentMax: 10, finished: false }],
  session: {
    chestId: 1,
    cards: [
      { slot: 1, itemId: 235, quality: 4, isWhole: false, param0: 235, param1: 1, treasureType: 0, fragment: 1, fragmentMax: 10 },
      { slot: 2, itemId: 109, quality: 4, isWhole: false, param0: 109, param1: 1, treasureType: 0, fragment: 1, fragmentMax: 10 },
      { slot: 3, itemId: 4, quality: 4, isWhole: true, param0: 0, param1: 1000, treasureType: 19, fragment: 0, fragmentMax: 0 },
      { slot: 4, itemId: 5, quality: 4, isWhole: true, param0: 0, param1: 2, treasureType: 51, fragment: 0, fragmentMax: 0 },
    ],
  },
};

const playerStateStub = { player: { id: 'player-1', gold: 50000 } } as unknown as PlayerStateResponse;

// ref: NationPhantomCallUI.cs:53-79 首次价格 100+20*0=100、每城最多 3 个、next_phantom_time 600s 冷却
const phantomReadyState: Wp13NationPhantomStateResponse = {
  seasonKey: '2026-12',
  phantomTimes: 0,
  nextPhantomTime: 0,
  cost: 100,
  cooldownRemainingMs: 0,
  maxPerCity: 3,
  cities: [
    { cityId: 1, myCount: 0, maxCount: 3 },
    { cityId: 2, myCount: 3, maxCount: 3 },
  ],
  phantoms: [],
  gold: 50000,
  playerState: playerStateStub,
};

const phantomCoolingState: Wp13NationPhantomStateResponse = {
  ...phantomReadyState,
  phantomTimes: 2,
  cost: 140,
  cooldownRemainingMs: 600000,
  cities: [{ cityId: 1, myCount: 2, maxCount: 3 }],
  phantoms: [
    { id: 'phantom-1', cityId: 1, phantomTimesBefore: 0, createdAt: 1, expiresAt: 3600001, status: 'active' },
    { id: 'phantom-2', cityId: 1, phantomTimesBefore: 1, createdAt: 2, expiresAt: 3600002, status: 'active' },
  ],
};

const brawlState: Wp13BrawlStateResponse = {
  profile: {
    dateKey: '2026-12-22',
    roundNo: 4,
    roundTotal: 25,
    wins: 3,
    streak: 2,
    bestStreak: 2,
    score: 640,
    heartenLevel: 1,
    active: true,
    finished: false,
    rankPreview: 93,
    winClaimed: false,
    streakClaimed: false,
    rankClaimed: false,
  },
  heartenMaxLevel: 10,
  heartenCost: 40,
  rewards: {
    win: [{ type: 'COPPER', amount: 1000 }],
    streak: [{ type: 'COPPER', amount: 2000 }],
    rank: [{ type: 'COPPER', amount: 5000 }],
  },
};

const assaultState: Wp13AssaultStateResponse = {
  seasonKey: '2026-12',
  profile: {
    maxLevel: 2,
    score: 3200,
    stamina: 2400,
    doubleRemaining: 1,
    battlesToday: 2,
  },
  levels: [
    {
      level: 1,
      unlocked: true,
      cleared: true,
      bossChance: 30,
      staminaCost: 200,
      scoreTarget: 3000,
      monsterCount: 8,
      rewardPreview: [{ type: 'COPPER', amount: 2500 }],
    },
    {
      level: 2,
      unlocked: true,
      cleared: false,
      bossChance: 30,
      staminaCost: 220,
      scoreTarget: 6000,
      monsterCount: 8,
      rewardPreview: [{ type: 'COPPER', amount: 5000 }],
    },
  ],
  dailyClaim: {
    claimable: true,
    claimed: false,
    rewards: [{ type: 'COPPER', amount: 3300 }],
  },
  war: {
    layer: 1,
    strongholdsCleared: 4,
    strongholdTotal: 10,
    deadHeroIds: ['hero-2'],
    refreshAt: Date.UTC(2026, 11, 27, 1, 30),
    finishReady: false,
  },
};

describe('WP13 前端面板与入口', () => {
  beforeEach(() => {
    usePlayerStore.setState({ snapshot: null });
    useUiStore.setState({ modalStack: [] });
  });

  it('双大厅分别承载九州国战沙盘与演武争锋大厅，覆盖全部 9 个玩法', () => {
    const nationHtml = renderToStaticMarkup(createElement(Wp13GuildNationPanel, { initialTab: 'guild' }));
    expect(nationHtml).toContain('九州国战沙盘');
    expect(nationHtml).toContain('演武争锋大厅');
    expect(nationHtml).toContain('data-testid="wp13-hall-nation"');
    expect(nationHtml).toContain('data-testid="wp13-hall-arena"');
    for (const label of ['九州沙盘', '同盟殿堂', '团战争霸']) {
      expect(nationHtml).toContain(label);
    }
    expect(nationHtml).toContain('data-testid="wp13-panel-guild"');

    const arenaHtml = renderToStaticMarkup(createElement(Wp13GuildNationPanel, { initialTab: 'arena' }));
    for (const label of ['神将榜', '天梯', '大乱斗', '要塞', '积分赛', '驰援']) {
      expect(arenaHtml).toContain(label);
    }
    expect(arenaHtml).toContain('data-testid="wp13-panel-arena"');
  });

  it('同盟面板展示真实状态并开放捐献、科技与任务领取按钮', () => {
    const html = renderToStaticMarkup(createElement(Wp13GuildSection, { initialState: guildState }));
    expect(html).toContain('西岐同盟');
    expect(html).toContain('Lv.2');
    expect(html).toContain('data-testid="wp13-guild-donate"');
    expect(html).toContain('data-testid="wp13-guild-tech-1"');
    expect(html).toContain('data-testid="wp13-guild-task-donate_1"');
    expect(html).toContain('铜钱 1000');
    expect(html).toContain('领取');
  });

  it('国战面板渲染城池邻接行动与宣战/驻防/结算入口', () => {
    const html = renderToStaticMarkup(createElement(Wp13NationSection, { initialState: nationState }));
    expect(html).toContain('data-testid="wp13-nation-section"');
    expect(html).toContain('data-testid="wp13-nation-city-1"');
    expect(html).toContain('官渡之战');
    expect(html).toContain('宣战并结算');
    expect(html).toContain('驻防 500');
    expect(html).toContain('领取占领结算');
  });

  it('国战面板提供国家荣耀与幻影部队页签入口，默认仍渲染地图', () => {
    const html = renderToStaticMarkup(createElement(Wp13NationSection, { initialState: nationState }));
    // ref: 任务单 F-06 4.2/4.3 国战面板页签接入国家荣耀抽卡与幻影部队
    expect(html).toContain('data-testid="wp13-nation-tab-map"');
    expect(html).toContain('data-testid="wp13-nation-tab-fame"');
    expect(html).toContain('data-testid="wp13-nation-tab-phantom"');
    expect(html).toContain('国家荣耀');
    expect(html).toContain('幻影部队');
    expect(html).toContain('data-testid="wp13-nation-city-1"');
  });

  it('国家荣耀面板按原表展示宝箱解锁门槛、可见奖池、9 槽候选与弃牌费用表', () => {
    const html = renderToStaticMarkup(createElement(Wp13NationFamePanel, { initialState: fameState }));
    expect(html).toContain('data-testid="wp13-nation-fame-panel"');
    expect(html).toContain('data-testid="wp13-fame-chest-1"');
    expect(html).toContain('data-testid="wp13-fame-chest-3"');
    // ref: nation_rank_chests id2 cost1500 require_rank 50000（声望 60000 已解锁）
    expect(html).toContain('战功 1,500');
    expect(html).toContain('解锁军衔声望 50,000');
    // ref: nation_rank_chests id3 require_rank 120000（声望 60000 未解锁）
    expect(html).toContain('需要军衔声望 120,000');
    // ref: nation_rank_chest_items chest1 可见池 4 项（id 1,2,4,5）
    expect(html).toContain('可见奖励 4 项');
    expect(html).toContain('data-testid="wp13-fame-slot-1"');
    expect(html).toContain('data-testid="wp13-fame-slot-4"');
    expect(html).toContain('碎片 ×1 · 道具 #235');
    expect(html).toContain('整卡 · 道具 #4');
    // ref: nation_fame_remove_costs id1..9 = 5/15/30/60/100/150/200/250/300
    expect(html).toContain('弃牌费用表：1 张=5 / 2 张=15 / 3 张=30 / 4 张=60 / 5 张=100 / 6 张=150 / 7 张=200 / 8 张=250 / 9 张=300');
    expect(html).toContain('碎片 3/10');
    expect(html).toContain('已有进行中的抽卡');
    // 无进行中抽卡时可开启已解锁宝箱：id1 战功 1000、id2 战功 1500；id3 军衔不足禁用
    const idleHtml = renderToStaticMarkup(
      createElement(Wp13NationFamePanel, { initialState: { ...fameState, session: null } }),
    );
    expect(idleHtml).toContain('开启宝箱（战功 1,000）');
    expect(idleHtml).toContain('开启宝箱（战功 1,500）');
    expect(idleHtml).toContain('需要军衔声望 120,000');
  });

  it('幻影部队面板展示价格、每城上限、冷却禁用与已召唤列表', () => {
    const readyHtml = renderToStaticMarkup(createElement(Wp13NationPhantomPanel, { initialState: phantomReadyState }));
    expect(readyHtml).toContain('data-testid="wp13-nation-phantom-panel"');
    expect(readyHtml).toContain('data-testid="wp13-phantom-city-1"');
    expect(readyHtml).toContain('召唤幻影（金币 100）');
    expect(readyHtml).toContain('本城幻影已达上限');
    expect(readyHtml).toContain('幻影 3/3');
    expect(readyHtml).toContain('尚未召唤幻影部队');
    expect(readyHtml).toContain('可召唤');
    const coolingHtml = renderToStaticMarkup(createElement(Wp13NationPhantomPanel, { initialState: phantomCoolingState }));
    // ref: NationPhantomCallUI.cs:53-79 / texts#21029-21030 冷却 600 秒、价格 100+20*2=140
    expect(coolingHtml).toContain('冷却中 600 秒');
    expect(coolingHtml).toContain('第 1 次召唤 · active');
    expect(coolingHtml).toContain('第 2 次召唤 · active');
    expect(coolingHtml).toContain('140');
  });

  it('乱斗与要塞面板展示进度、奖励和真实操作按钮', () => {
    const brawlHtml = renderToStaticMarkup(createElement(Wp13BrawlSection, { initialState: brawlState }));
    expect(brawlHtml).toContain('4/25');
    expect(brawlHtml).toContain('进行下一场');
    expect(brawlHtml).toContain('鼓舞（40 金币）');
    expect(brawlHtml).toContain('胜场奖励');

    const assaultHtml = renderToStaticMarkup(
      createElement(Wp13AssaultSection, { initialState: assaultState }),
    );
    expect(assaultHtml).toContain('data-testid="wp13-assault-level-1"');
    expect(assaultHtml).toContain('挑战第 2 层');
    expect(assaultHtml).toContain('+200 体力');
    expect(assaultHtml).toContain('双倍次数（100 金币）');
    expect(assaultHtml).toContain('data-testid="wp13-assault-war"');
    expect(assaultHtml).toContain('2026-12');
  });

  it('要塞战况展示据点进度、阵亡名单、刷新与完成入口', () => {
    const html = renderToStaticMarkup(
      createElement(Wp13AssaultSection, { initialState: assaultState }),
    );
    expect(html).toContain('当前层：第 1 层');
    expect(html).toContain('据点进度：4/10');
    expect(html).toContain('阵亡武将：1');
    expect(html).toContain('下次刷新：');
    expect(html).toContain('复活（10 金币）');
    expect(html).toContain('data-testid="wp13-assault-refresh"');
    expect(html).toContain('data-testid="wp13-assault-finish"');
    expect(html).toContain('上限 3600');
  });

  it('要塞阵容映射玩家已拥有武将，过滤阵亡并最多选择 8 人', () => {
    const snapshot = {
      player: {
        id: 'player-1',
        name: '姜子牙',
        level: 30,
        exp: 0,
        title: '军师',
        vipLevel: 0,
        allianceId: null,
        allianceName: null,
        allianceRole: null,
      },
      heroes: [
        { id: 'hero-1', name: '哪吒', level: 30 },
        { id: 'hero-2', name: '杨戬', level: 28 },
      ],
      formation: [
        { slot: 0, heroId: 'hero-1' },
        { slot: 1, heroId: 'hero-2' },
      ],
    } as unknown as PlayerStateResponse;
    usePlayerStore.setState({ snapshot });
    try {
      const html = renderToStaticMarkup(
        createElement(Wp13AssaultSection, { initialState: assaultState }),
      );
      expect(html).toContain('出征阵容（可选）');
      expect(html).toContain('已选 1/8');
      expect(html).toContain('data-testid="wp13-assault-formation-slots"');
      expect(html).toContain('data-testid="wp13-assault-hero-hero-1"');
      expect(html).toContain('data-testid="wp13-assault-hero-hero-2"');
      expect(html).toContain('哪吒');
      expect(html).toContain('杨戬');
      expect(html).toContain('阵亡');
    } finally {
      usePlayerStore.setState({ snapshot: null });
    }

    const initial = buildInitialAssaultFormationDraft(
      {
        heroes: [{ id: 'hero-1' }, { id: 'hero-2' }, { id: 'hero-3' }],
        formation: [
          { slot: 0, heroId: 'hero-1' },
          { slot: 1, heroId: 'hero-99' },
          { slot: 2, heroId: 'hero-2' },
          { slot: 8, heroId: 'hero-3' },
          { slot: 3, heroId: 'hero-1' },
        ],
      },
      ['hero-2'],
    );
    expect(initial).toEqual({ 0: 'hero-1' });

    const ownedHeroIds = new Set(
      Array.from({ length: 9 }, (_, index) => `hero-${index + 1}`),
    );
    let draft: AssaultFormationDraft = {};
    for (const heroId of ownedHeroIds) {
      draft = toggleAssaultFormationHero(draft, heroId, ownedHeroIds, ['hero-2']);
    }
    const slots = buildAssaultFormationSlots(draft, ownedHeroIds, ['hero-2']);
    expect(slots).toHaveLength(8);
    expect(slots.map((entry) => entry.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(Object.values(draft)).not.toContain('hero-2');

    const rejectedNinth = toggleAssaultFormationHero(
      draft,
      'hero-10',
      new Set([...ownedHeroIds, 'hero-10']),
      [],
    );
    expect(rejectedNinth).toEqual(draft);
    const removed = toggleAssaultFormationHero(draft, 'hero-1', ownedHeroIds, ['hero-2']);
    expect(Object.values(removed)).not.toContain('hero-1');
    expect(
      buildAssaultFormationSlots(
        { ...draft, 8: 'hero-10' },
        new Set(['hero-1', 'hero-3']),
        ['hero-2'],
      ),
    ).toEqual([
      { slot: 0, heroId: 'hero-1' },
      { slot: 1, heroId: 'hero-3' },
    ]);
  });

  it('ui-store 可打开 wp13 模态并按入口指定初始页签', () => {
    const id = useUiStore.getState().openModal({ type: 'wp13', initialTab: 'arena' });
    expect(id).not.toBe('');
    const active = useUiStore.getState().modalStack.at(-1);
    expect(active).toMatchObject({ type: 'wp13', initialTab: 'arena' });
    useUiStore.getState().closeModal();
    expect(useUiStore.getState().modalStack).toHaveLength(0);
  });

  it('驰援面板渲染刷新、再战、一键完成、买任务、信物商店与兑换入口', () => {
    const quests = Array.from({ length: 12 }, (_, index) => {
      const id = index + 1;
      return {
        id,
        name: `第 ${id} 营`,
        troopId: id,
        battleField: 9,
        cleared: id <= 10,
        bonusLevel: 1,
        stars: 1,
        tier: 1,
        bonusMin: 200,
        bonusMax: 600,
        rewardPreview: [{ type: 'CURRENCY' as const, currencyId: 'rescue_token_green', amount: 200 }],
      };
    });
    // ref: rescue_settingss id=1 / rescue_resource_templates / rescue_shop_items id50 / rescue_daily_bonuss day1
    const rescueState: Wp13RescueStateResponse = {
      dateKey: '2026-12-22',
      shopId: 3,
      quests,
      tokens: { green: 4000, blue: 0, purple: 0, orange: 0 },
      dailyClaimable: true,
      dailyClaimed: false,
      settings: {
        refightFreeTimes: 2,
        refreshFreeTimes: 3,
        oneClickVipRequire: 6,
        goldRefight: 10,
        goldRefresh: 60,
        goldOneClick: 2000,
      },
      shop: [
        {
          id: 50,
          shopid: 3,
          quality: 0,
          cost_treasure_type: 80,
          cost: 100,
          treasure_type: 4,
          param0: 0,
          param1: 10000,
          purchase_limit: 0,
          advertisement: 0,
          bought: 0,
          soldOut: false,
        },
      ],
      resourceExchange: [
        { id_quality: 1, treasure_type: 80, vaule: 1, quest_cost: 100 },
        { id_quality: 2, treasure_type: 81, vaule: 2, quest_cost: 150 },
        { id_quality: 3, treasure_type: 82, vaule: 4, quest_cost: 250 },
        { id_quality: 4, treasure_type: 83, vaule: 20, quest_cost: 300 },
      ],
      dailyBonus: { day: 1, treasure_type: 80, param1: 4000 },
      dailyDay: 1,
      refreshFreeRemaining: 3,
      refightFreeRemaining: 2,
      oneClick: { vipRequired: 6, vipLevel: 0, allowed: false, goldCost: 2000 },
    };
    const html = renderToStaticMarkup(createElement(Wp13RescueSection, { initialState: rescueState }));
    expect(html).toContain('data-testid="wp13-rescue-section"');
    expect(html).toContain('免费刷新（剩余 3）');
    expect(html).toContain('刷新任务（60 金币）');
    expect(html).toContain('一键完成（VIP6 · 2000 金币）');
    expect(html).toContain('领取每日嘉奖');
    expect(html).toContain('data-testid="wp13-rescue-refight-1"');
    expect(html).toContain('再战（免费剩余 2）');
    expect(html).toContain('data-testid="wp13-rescue-quest-btn-11"');
    expect(html).toContain('购买品质 1（100 金币）');
    expect(html).toContain('data-testid="wp13-rescue-shop-50"');
    expect(html).toContain('消耗 100 翠色信物');
    expect(html).toContain('data-testid="wp13-rescue-exchange"');
    // ref: RescueUI.cs:528-541 VIP<6 不可用一键完成
    expect(html).toMatch(/data-testid="wp13-rescue-oneclick"[^>]*disabled=""/);
  });

  it('WP13 新组件遵守 Android WebView 110 红线且不含旧入口回退', () => {
    for (const file of readdirSync(wp13Dir)) {
      if (!file.endsWith('.tsx')) continue;
      const source = readFileSync(path.join(wp13Dir, file), 'utf8');
      expect(source, file).not.toMatch(/color-mix\(/);
      expect(source, file).not.toMatch(/:has\(/);
      expect(source, file).not.toMatch(/\d+(?:dvh|svh)/);
    }
    const apiSource = readFileSync(path.resolve(here, '../net/wp13-api.ts'), 'utf8');
    expect(apiSource).toContain('/wp13/guilds/me/donate');
    expect(apiSource).toContain('/wp13/nation/state');
    expect(apiSource).toContain('/wp13/arena/chest/claim');
    expect(apiSource).toContain('/wp13/pointrace/challenge');
    expect(apiSource).toContain('/wp13/rescue/quests/');
    expect(apiSource).toContain('/wp13/rescue/refresh');
    expect(apiSource).toContain('/wp13/rescue/one-click');
    expect(apiSource).toContain('/wp13/rescue/shop/buy');
    expect(apiSource).toContain('/wp13/rescue/exchange');
    expect(apiSource).toContain('/wp13/rescue/quests/buy');
    expect(apiSource).toContain('/wp13/assault/revive');
    expect(apiSource).toContain('/wp13/assault/refresh');
    expect(apiSource).toContain('/wp13/assault/finish');
    expect(apiSource).toContain('/wp13/nation/fame/state');
    expect(apiSource).toContain('/wp13/nation/fame/start');
    expect(apiSource).toContain('/wp13/nation/fame/draw');
    expect(apiSource).toContain('/wp13/nation/phantoms');
    expect(apiSource).toContain('/wp13/nation/phantoms/summon');
  });
});
