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
  });
});
