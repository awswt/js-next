import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Wave6cGuildLotteryDrawResponse,
  Wave6cGuildLotteryStateResponse,
  Wave6cGuildTreeStateResponse,
} from '@js/shared';
import { wave6cGuildApi } from '../net/wave6c-guild-api';
import { wave6cGuildBossApi } from '../net/wave6c-guild-boss-api';
import { usePlayerStore } from '../stores/player-store';
import { useUiStore } from '../stores/ui-store';
import { Wp13GuildNationPanel } from '../ui/panels/wp13/Wp13GuildNationPanel';
import { Wp13LotterySection } from '../ui/panels/wp13/Wp13LotterySection';
import { Wp13TreeSection } from '../ui/panels/wp13/Wp13TreeSection';

/* 夹具数值全部来自 seed 表（data/tables/seed/wave6c-guild-tree.json / wave6c-guild-lottery.json） */

const TREE_STATE: Wave6cGuildTreeStateResponse = {
  guildId: 'guild-1',
  guildName: '测试同盟',
  dateKey: '2026-12-29',
  level: 2,
  maxLevel: 10,
  growth: 50,
  growthToNext: 100,
  participantLimit: 8,
  participants: [
    { playerId: 'p1', playerName: '姜子牙', waterTimes: 1, summonTimes: 0, updatedAt: 1000 },
    { playerId: 'p2', playerName: '哪吒', waterTimes: 0, summonTimes: 0, updatedAt: 2000 },
  ],
  hasJoined: true,
  myInvitePending: false,
  water: {
    dailyLimitPerPlayer: 1,
    cost: [{ type: 'COPPER', amount: 1000 }],
    growth: 50,
    reward: [{ type: 'SPIRIT', amount: 10 }],
    wateredToday: false,
  },
  inviteReward: [{ type: 'COPPER', amount: 200 }],
  joinReward: [{ type: 'SPIRIT', amount: 5 }],
  summon: {
    cost: [{ type: 'GOLD', amount: 10 }],
    cooldownMs: 21_600_000,
    minLevel: 2,
    minParticipants: 2,
    cooldownRemainingMs: 0,
    blockedReason: null,
    canSummon: true,
  },
  boss: null,
};

const TREE_STATE_BLOCKED: Wave6cGuildTreeStateResponse = {
  ...TREE_STATE,
  level: 1,
  growth: 0,
  growthToNext: 50,
  hasJoined: false,
  myInvitePending: true,
  participants: [
    { playerId: 'p1', playerName: '姜子牙', waterTimes: 1, summonTimes: 0, updatedAt: 1000 },
  ],
  water: { ...TREE_STATE.water, wateredToday: true },
  summon: {
    ...TREE_STATE.summon,
    minLevel: 2,
    cooldownRemainingMs: 3_600_000,
    blockedReason: 'LEVEL_TOO_LOW',
    canSummon: false,
  },
  boss: {
    campaignId: 1,
    bossId: 91001,
    hp: 400_000,
    maxHp: 500_000,
    validUntil: 1_766_998_400_000,
    active: true,
    rewards: [
      { type: 'COPPER', amount: 100_000 },
      { type: 'SPIRIT', amount: 500 },
    ],
  },
};

const LOTTERY_STATE: Wave6cGuildLotteryStateResponse = {
  guildId: 'guild-1',
  guildName: '测试同盟',
  guildLevel: 2,
  pool: [
    {
      rowId: 9,
      level: 2,
      treasureType: 4,
      param1: 48_000,
      quality: 3,
      message: true,
      ratio: 100,
      reward: { type: 'COPPER', amount: 48_000 },
    },
    {
      rowId: 11,
      level: 2,
      treasureType: 7,
      param1: 24,
      quality: 4,
      message: true,
      ratio: 20,
      reward: { type: 'GOLD', amount: 24 },
    },
  ],
  costPerDraw: 400,
  dailyLimit: 5,
  dailyUsed: 2,
  dailyRemaining: 3,
  singleDrawCount: 1,
  multiDrawCount: 5,
  singleCost: 400,
  multiCost: 2000,
  contribution: 3000,
  weekKey: '2026-W53',
  weekDraws: 2,
  recent: [
    {
      id: 'n1',
      playerId: 'p1',
      playerName: '姜子牙',
      createdAt: 1_766_966_400_000,
      results: [
        {
          rowId: 11,
          level: 2,
          treasureType: 7,
          param1: 24,
          quality: 4,
          message: true,
          reward: { type: 'GOLD', amount: 24 },
        },
      ],
    },
  ],
};

const LOTTERY_RESULT: Wave6cGuildLotteryDrawResponse = {
  results: [
    {
      rowId: 11,
      level: 2,
      treasureType: 7,
      param1: 24,
      quality: 4,
      message: true,
      reward: { type: 'GOLD', amount: 24 },
    },
  ],
  rewards: [{ type: 'GOLD', amount: 24 }],
  contributionSpent: 400,
  contributionAfter: 2600,
  dailyUsed: 3,
  dailyLimit: 5,
  dailyRemaining: 2,
  weekKey: '2026-W53',
  weekDraws: 3,
  noticesWritten: 1,
  playerState: null,
};

describe('Wave 6C 同盟许愿树与帮派抽奖 UI', () => {
  beforeEach(() => {
    usePlayerStore.setState({ snapshot: null });
    useUiStore.setState({ modalStack: [] });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('许愿树面板展示等级进度、浇水果实、邀请加入、召唤与公告入口', () => {
    // ref: data/tables/seed/wave6c-guild-tree.json（growth=50、growthToNext=100 → 进度 33%）
    //      任务单 T6C-6「显示浇水果实/等级进度/邀请/召唤」
    const html = renderToStaticMarkup(<Wp13TreeSection initialState={TREE_STATE} />);
    expect(html).toContain('data-testid="wp13-tree-section"');
    expect(html).toContain('测试同盟 · 许愿树');
    expect(html).toContain('Lv.2');
    // 成长 50，距下一级 100 → 进度 = 50 / (50 + 100) = 33%
    expect(html).toContain('aria-valuenow="33"');
    // 浇水消耗铜钱 1000 → 灵气 +10
    expect(html).toContain('铜钱 +1,000');
    expect(html).toContain('灵气 +10');
    // 邀请奖励铜钱 200 / 加入奖励灵气 5
    expect(html).toContain('铜钱 +200');
    expect(html).toContain('灵气 +5');
    // 召唤消耗元宝 10、无需冷却且满足门槛 → 可召唤
    expect(html).toContain('元宝 +10');
    expect(html).toContain('data-testid="wp13-tree-summon"');
    expect(html).toContain('召唤树灵');
    expect(html).not.toContain('data-testid="wp13-tree-summon-blocked"');
    // 未浇水 → 浇水按钮可用
    expect(html).toContain('data-testid="wp13-tree-water"');
    // 参与者列表两人
    expect(html).toContain('姜子牙');
    expect(html).toContain('哪吒');
    expect(html).toContain('2/8');
    // 加入已生效 → 不显示加入按钮
    expect(html).not.toContain('data-testid="wp13-tree-join"');
    // 公告输入与发布入口
    expect(html).toContain('data-testid="wp13-tree-notice"');
    expect(html).toContain('帮派公告');
  });

  it('许愿树面板：今日已浇水禁用浇水、待处理邀请提示、召唤受阻原因与激活 Boss 展示', () => {
    // ref: 任务单 T6C-6「重复只提示不发奖」+ 配置 summon.minLevel=2 / boss 配置（hp 500000）
    const html = renderToStaticMarkup(<Wp13TreeSection initialState={TREE_STATE_BLOCKED} />);
    // 未加入 + 有待处理邀请 → 显示加入按钮与邀请提示
    expect(html).toContain('data-testid="wp13-tree-join"');
    expect(html).toContain('你有一条待处理的许愿树邀请');
    // 今日已浇水 → 浇水按钮文案切换为已完成态
    expect(html).toContain('今日已浇水');
    // 1 级 < minLevel 2 → 召唤受阻且展示原因
    expect(html).toContain('data-testid="wp13-tree-summon-blocked"');
    expect(html).toContain('许愿树等级不足（需 Lv.2）');
    expect(html).toContain('冷却中 3600s');
    // 激活 Boss：生命 400000 / 500000，击破奖励展示
    expect(html).toContain('data-testid="wp13-tree-boss"');
    expect(html).toContain('树灵 Boss #91001');
    expect(html).toContain('讨伐中');
    expect(html).toContain('铜钱 +100,000');
    expect(html).toContain('灵气 +500');
    // 1 级成长 0 / 50 → 进度 0%
    expect(html).toContain('aria-valuenow="0"');
    // 激活树灵 Boss 渲染挑战与领奖入口（未击破时领奖禁用）
    expect(html).toContain('data-testid="wp13-tree-boss-challenge"');
    expect(html).toContain('data-testid="wp13-tree-boss-claim"');
  });

  it('许愿树满级禁用浇水按钮；树灵 Boss 击破后展示已击破并开放领奖入口', () => {
    const maxAndKilledState: Wave6cGuildTreeStateResponse = {
      ...TREE_STATE,
      level: 10,
      maxLevel: 10,
      growth: 5000,
      growthToNext: null,
      water: { ...TREE_STATE.water, wateredToday: false },
      boss: {
        campaignId: 9001,
        bossId: 91001,
        hp: 0,
        maxHp: 500_000,
        validUntil: 1_766_998_400_000,
        active: false,
        rewards: [
          { type: 'COPPER', amount: 100_000 },
          { type: 'SPIRIT', amount: 500 },
        ],
      },
    };
    const html = renderToStaticMarkup(<Wp13TreeSection initialState={maxAndKilledState} />);
    const tagOf = (markup: string, testId: string): string => {
      const marker = `data-testid="${testId}"`;
      const idx = markup.indexOf(marker);
      if (idx < 0) return '';
      return markup.slice(markup.lastIndexOf('<', idx), markup.indexOf('>', idx) + 1);
    };
    const isDisabled = (markup: string, testId: string): boolean =>
      /\sdisabled(=|\s|>)/.test(tagOf(markup, testId));

    // 满级时浇水按钮文案切换为「已满级」且禁用
    expect(html).toContain('已满级');
    expect(isDisabled(html, 'wp13-tree-water')).toBe(true);
    // 树灵 Boss 生命归零 → 显示「已击破」，挑战禁用，领奖可用
    expect(html).toContain('已击破');
    expect(isDisabled(html, 'wp13-tree-boss-challenge')).toBe(true);
    expect(html).toContain('data-testid="wp13-tree-boss-claim"');
    expect(isDisabled(html, 'wp13-tree-boss-claim')).toBe(false);
  });

  it('树灵 Boss（campaignId=9001）挑战与领奖 API 按 /api/v1/guild/boss/* 契约透传 campaignId', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/v1/guild/boss/challenge' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            campaignId: 9001,
            bossRowId: 91001,
            bossName: '神树守卫',
            damage: 500_000,
            hpBefore: 500_000,
            hpAfter: 0,
            maxHp: 500_000,
            killed: true,
            remainingChallenges: 2,
            rewards: [],
            recordId: 'tree-boss-rec-1',
            report: {
              engineVersion: '1.0.0',
              mode: 'PVE',
              seed: 1,
              firstMover: 'PLAYER',
              maxRounds: 20,
              maxRage: 100,
              setupEvents: [],
              rounds: [],
              finalUnits: [],
              summary: {
                winnerSide: 'PLAYER',
                loserSide: 'ENEMY',
                outcomeReason: 'ANNIHILATION',
                roundsPlayed: 1,
                stars: 3,
                firstMover: 'PLAYER',
                playerSurvivors: 1,
                enemySurvivors: 0,
                playerHpPct: 100,
                enemyHpPct: 0,
                playerTotalDamage: 500_000,
                enemyTotalDamage: 0,
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url === '/api/v1/guild/boss/claim' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            campaignId: 9001,
            rewards: [
              { type: 'COPPER', amount: 100_000 },
              { type: 'SPIRIT', amount: 500 },
            ],
            claimedAt: 1_766_998_400_000,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: '未知路由' }), {
        status: 404,
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(wave6cGuildBossApi.challenge({ campaignId: 9001 })).resolves.toMatchObject({
      campaignId: 9001,
      killed: true,
    });
    await expect(wave6cGuildBossApi.claim(9001)).resolves.toMatchObject({
      campaignId: 9001,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ campaignId: 9001 }));
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({ campaignId: 9001 }));
  });

  it('抽奖面板展示今日次数、消耗、奖池权重、本次结果与最近记录', () => {
    // ref: data/tables/seed/wave6c-guild-lottery.json（单抽 400、每日 5 次、连抽 5 次；L2 奖池 8 项）
    const html = renderToStaticMarkup(
      <Wp13LotterySection initialState={LOTTERY_STATE} initialResult={LOTTERY_RESULT} />,
    );
    expect(html).toContain('data-testid="wp13-lottery-section"');
    expect(html).toContain('测试同盟 · 帮派抽奖');
    expect(html).toContain('Lv.2 对应奖池');
    // 次数 2/5 剩余 3；贡献 3000
    expect(html).toContain('2/5');
    expect(html).toContain('剩余 3 次');
    expect(html).toContain('3,000');
    // 消耗文案
    expect(html).toContain('单抽 · 消耗 400 贡献');
    expect(html).toContain('5 连抽 · 消耗 2,000 贡献');
    // 奖池两项：铜钱 +48000（weight 100 → 100/120 = 83.3%）、元宝 +24（weight 20 → 16.7%）
    expect(html).toContain('铜钱 +48,000');
    expect(html).toContain('元宝 +24');
    expect(html).toContain('83.3%');
    expect(html).toContain('16.7%');
    // 本次结果：rowId 11 元宝 +24、消耗 400、剩余贡献 2,600、公告 1 条
    expect(html).toContain('data-testid="wp13-lottery-result"');
    expect(html).toContain('消耗贡献 400');
    expect(html).toContain('剩余贡献 2,600');
    expect(html).toContain('帮派公告 1 条');
    // 历史记录（公告）含玩家名与结果
    expect(html).toContain('data-testid="wp13-lottery-history"');
    expect(html).toContain('姜子牙');
    // 按钮均可用（次数剩余 3 ≥ 1，但连抽需 5 次 → 连抽禁用）
    expect(html).toContain('data-testid="wp13-lottery-draw-single"');
    expect(html).toContain('data-testid="wp13-lottery-draw-multi"');
    expect(html).toContain('data-testid="wp13-lottery-times-exhausted"');
    expect(html).toContain('今日剩余次数不足（剩余 3 次，连抽需 5 次）');
  });

  it('抽奖面板：无结果时展示空态，次数与贡献不足时给出拒绝原因', () => {
    // ref: 任务单 T6C-7「次数/货币不足拒绝」（前端禁用态与提示）
    const emptyHtml = renderToStaticMarkup(<Wp13LotterySection initialState={LOTTERY_STATE} />);
    expect(emptyHtml).toContain('data-testid="wp13-lottery-result-empty"');
    expect(emptyHtml).toContain('还没有本次抽奖结果');

    const noTimesHtml = renderToStaticMarkup(
      <Wp13LotterySection
        initialState={{
          ...LOTTERY_STATE,
          dailyUsed: 5,
          dailyRemaining: 0,
          contribution: 3000,
        }}
      />,
    );
    expect(noTimesHtml).toContain('data-testid="wp13-lottery-times-exhausted"');
    expect(noTimesHtml).not.toContain('data-testid="wp13-lottery-contribution-low"');

    const lowContributionHtml = renderToStaticMarkup(
      <Wp13LotterySection
        initialState={{
          ...LOTTERY_STATE,
          dailyUsed: 0,
          dailyRemaining: 5,
          contribution: 399,
        }}
      />,
    );
    expect(lowContributionHtml).toContain('data-testid="wp13-lottery-contribution-low"');
    expect(lowContributionHtml).toContain('同盟贡献不足（当前 399，单抽需 400）');
  });

  it('WP13 面板新增许愿树与帮派抽奖页签，默认页签仍为国战大厅九州沙盘', () => {
    // ref: 任务单 T6C-6/T6C-7 前端要求「在 wp13 帮派面板加许愿树、帮派抽奖页签」
    const defaultHtml = renderToStaticMarkup(<Wp13GuildNationPanel />);
    // 默认 initialTab = 'nation'
    expect(defaultHtml).toContain('data-testid="wp13-panel-nation"');
    expect(defaultHtml).toContain('许愿树');
    expect(defaultHtml).toContain('帮派抽奖');

    const treeHtml = renderToStaticMarkup(<Wp13GuildNationPanel initialTab="tree" />);
    expect(treeHtml).toContain('data-testid="wp13-panel-tree"');
    expect(treeHtml).toContain('正在读取许愿树…');

    const lotteryHtml = renderToStaticMarkup(<Wp13GuildNationPanel initialTab="lottery" />);
    expect(lotteryHtml).toContain('data-testid="wp13-panel-lottery"');
    expect(lotteryHtml).toContain('正在读取帮派抽奖…');
  });

  it('API 客户端按 /api/v1 契约调用许愿树与帮派抽奖全部端点', async () => {
    // ref: apps/server/src/routes/wave6c-guild-tree.ts / wave6c-guild-lottery.ts 端点契约
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (url === '/api/v1/guild/tree/state' && method === 'GET') {
        return new Response(JSON.stringify(TREE_STATE), { status: 200 });
      }
      if (url === '/api/v1/guild/tree/water' && method === 'POST') {
        return new Response(
          JSON.stringify({
            state: TREE_STATE,
            rewarded: true,
            duplicate: false,
            growthGained: 50,
            levelUp: false,
            rewards: [{ type: 'SPIRIT', amount: 10 }],
            message: '浇水成功',
            playerState: null,
          }),
          { status: 200 },
        );
      }
      if (url === '/api/v1/guild/tree/invite' && method === 'POST') {
        return new Response(
          JSON.stringify({ state: TREE_STATE, inviteeId: 'p3', rewards: [], playerState: null }),
          { status: 200 },
        );
      }
      if (url === '/api/v1/guild/tree/join' && method === 'POST') {
        return new Response(
          JSON.stringify({ state: TREE_STATE, rewards: [], playerState: null }),
          { status: 200 },
        );
      }
      if (url === '/api/v1/guild/tree/summon' && method === 'POST') {
        return new Response(
          JSON.stringify({
            state: TREE_STATE,
            rewards: [],
            boss: TREE_STATE_BLOCKED.boss,
            playerState: null,
          }),
          { status: 200 },
        );
      }
      if (url === '/api/v1/guild/tree/notice' && method === 'POST') {
        return new Response(JSON.stringify({ state: TREE_STATE, noticeId: 'n-9' }), {
          status: 200,
        });
      }
      if (url === '/api/v1/guild/lottery/state' && method === 'GET') {
        return new Response(JSON.stringify(LOTTERY_STATE), { status: 200 });
      }
      if (url === '/api/v1/guild/lottery/draw' && method === 'POST') {
        return new Response(JSON.stringify(LOTTERY_RESULT), { status: 200 });
      }
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: '未知路由' }), {
        status: 404,
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(wave6cGuildApi.getTreeState()).resolves.toEqual(TREE_STATE);
    await expect(wave6cGuildApi.waterTree()).resolves.toMatchObject({
      rewarded: true,
      growthGained: 50,
    });
    await expect(wave6cGuildApi.inviteTreeMember('p3')).resolves.toMatchObject({
      inviteeId: 'p3',
    });
    await expect(wave6cGuildApi.joinTree()).resolves.toBeDefined();
    await expect(wave6cGuildApi.summonTree()).resolves.toMatchObject({
      boss: { bossId: 91001 },
    });
    await expect(wave6cGuildApi.postTreeNotice('今晚八点集合')).resolves.toMatchObject({
      noticeId: 'n-9',
    });
    await expect(wave6cGuildApi.getLotteryState()).resolves.toEqual(LOTTERY_STATE);
    await expect(wave6cGuildApi.drawLottery(5)).resolves.toEqual(LOTTERY_RESULT);

    expect(fetchMock).toHaveBeenCalledTimes(8);
    const calls = fetchMock.mock.calls.map(([url, init]) => ({
      url,
      method: init?.method ?? 'GET',
      body: init?.body,
    }));
    expect(calls).toEqual([
      { url: '/api/v1/guild/tree/state', method: 'GET', body: undefined },
      { url: '/api/v1/guild/tree/water', method: 'POST', body: '{}' },
      { url: '/api/v1/guild/tree/invite', method: 'POST', body: JSON.stringify({ playerId: 'p3' }) },
      { url: '/api/v1/guild/tree/join', method: 'POST', body: '{}' },
      { url: '/api/v1/guild/tree/summon', method: 'POST', body: '{}' },
      {
        url: '/api/v1/guild/tree/notice',
        method: 'POST',
        body: JSON.stringify({ message: '今晚八点集合' }),
      },
      { url: '/api/v1/guild/lottery/state', method: 'GET', body: undefined },
      { url: '/api/v1/guild/lottery/draw', method: 'POST', body: JSON.stringify({ times: 5 }) },
    ]);
  });

  it('API 客户端拒绝不合规的响应体（Schema 校验失败不回传脏数据）', async () => {
    // ref: AGENTS.md §3「无新增未校验 any 或绕过 Zod 的接口」——反向探针
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ code: 'BROKEN', message: '缺字段' }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(wave6cGuildApi.getTreeState()).rejects.toThrow();
    await expect(wave6cGuildApi.drawLottery()).rejects.toThrow();
  });
});
