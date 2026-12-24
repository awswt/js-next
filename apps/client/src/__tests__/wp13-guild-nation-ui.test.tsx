import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type {
  Wp13AssaultStateResponse,
  Wp13BrawlStateResponse,
  Wp13GuildStateResponse,
  Wp13NationStateResponse,
} from '@js/shared';
import { useUiStore } from '../stores/ui-store';
import { Wp13AssaultSection } from '../ui/panels/wp13/Wp13AssaultSection';
import { Wp13BrawlSection } from '../ui/panels/wp13/Wp13BrawlSection';
import { Wp13GuildNationPanel } from '../ui/panels/wp13/Wp13GuildNationPanel';
import { Wp13GuildSection } from '../ui/panels/wp13/Wp13GuildSection';
import { Wp13NationSection } from '../ui/panels/wp13/Wp13NationSection';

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
    stamina: 400,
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
};

describe('WP13 前端面板与入口', () => {
  beforeEach(() => {
    useUiStore.setState({ modalStack: [] });
  });

  it('双大厅分别承载九州国战沙盘与演武争锋大厅，覆盖全部 9 个玩法', () => {
    const nationHtml = renderToStaticMarkup(createElement(Wp13GuildNationPanel, { initialTab: 'guild' }));
    expect(nationHtml).toContain('九州国战沙盘');
    expect(nationHtml).toContain('演武争锋大厅');
    expect(nationHtml).toContain('data-testid="wp13-hall-nation"');
    expect(nationHtml).toContain('data-testid="wp13-hall-arena"');
    for (const label of ['同盟', '国战 47 城', '团战争霸']) {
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
    expect(assaultHtml).toContain('2026-12');
  });

  it('ui-store 可打开 wp13 模态并按入口指定初始页签', () => {
    const id = useUiStore.getState().openModal({ type: 'wp13', initialTab: 'arena' });
    expect(id).not.toBe('');
    const active = useUiStore.getState().modalStack.at(-1);
    expect(active).toMatchObject({ type: 'wp13', initialTab: 'arena' });
    useUiStore.getState().closeModal();
    expect(useUiStore.getState().modalStack).toHaveLength(0);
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
  });
});
