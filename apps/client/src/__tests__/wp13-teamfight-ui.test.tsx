import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Wp13CraftStateResponse, Wp13TeamfightStateResponse } from '@js/shared';

const { openReportReplayMock } = vi.hoisted(() => ({
  openReportReplayMock: vi.fn(),
}));

vi.mock('../ui/panels/wp15/Wp15Shared', () => ({
  openReportReplay: openReportReplayMock,
  makeRequestId: (prefix: string) => `${prefix}_test`,
}));

import {
  Wp13CrossServerSection,
  openTeamfightReplay,
  teamfightCityActions,
} from '../ui/panels/wp13/Wp13CrossServerSection';

const craft: Wp13CraftStateResponse = {
  times: [],
  bets: [],
  supportBonuses: [],
  shopItemCount: 9,
  craftGeneralCount: 3,
};

function teamfightState(
  overrides: Partial<Wp13TeamfightStateResponse> = {},
): Wp13TeamfightStateResponse {
  return {
    map: { id: 1, name: '团战战场', desc: '47 城争霸战场' },
    cities: [
      {
        id: 1,
        name: '蓝方大本营',
        type: 1,
        side: 3,
        icon: '',
        adjacentCityIds: [2, 3, 4],
        ownerPlayerId: null,
        garrison: 3,
      },
      {
        id: 2,
        name: '蓝方矿场',
        type: 4,
        side: 3,
        icon: '',
        adjacentCityIds: [1],
        ownerPlayerId: null,
        garrison: 1,
      },
      {
        id: 3,
        name: '蓝方铁匠铺',
        type: 5,
        side: 3,
        icon: '',
        adjacentCityIds: [1],
        ownerPlayerId: null,
        garrison: 1,
      },
      {
        id: 4,
        name: '中央据点',
        type: 8,
        side: 1,
        icon: '',
        adjacentCityIds: [1, 5],
        ownerPlayerId: null,
        garrison: 2,
      },
      {
        id: 5,
        name: '红方据点',
        type: 8,
        side: 2,
        icon: '',
        adjacentCityIds: [4],
        ownerPlayerId: 'player-red',
        garrison: 1,
      },
    ],
    buffers: [
      { id: 1, type: 1, desc: '全军攻击提升', resource: 100, rankAttack: 5, rankDefence: 0 },
    ],
    mines: [{ id: 1, gatherTime: 10 }],
    turrets: [{ id: 1, turretCount: 2, lifeDrain: 5 }],
    buffCount: 12,
    shopCount: 5,
    season: { key: '2026-W52', signOpen: true, minLevel: 25, occupySeconds: 30 },
    signed: false,
    profile: null,
    shops: [
      { id: 2, costHonorPoint: 50, itemTreasureType: 138, itemParam1: 1 },
      { id: 4, costHonorPoint: 100, itemTreasureType: 138, itemParam1: 2 },
    ],
    sideStats: { redResource: 20, blueResource: 10 },
    ...overrides,
  };
}

const signedProfile: NonNullable<Wp13TeamfightStateResponse['profile']> = {
  side: 3,
  withGuild: false,
  guildId: null,
  stationCityId: 1,
  movingToCityId: null,
  moveArriveAt: null,
  status: 0,
  statusUntil: null,
  minedCount: 0,
  signedAt: 1_796_000_000_000,
};

describe('WP13 团战 UI', () => {
  it('未报名时展示个人与同盟报名入口', () => {
    const html = renderToStaticMarkup(
      <Wp13CrossServerSection initialTeamfight={teamfightState()} initialCraft={craft} />,
    );
    expect(html).toContain('尚未报名');
    expect(html).toContain('个人报名');
    expect(html).toContain('同盟报名（需已加入同盟）');
    expect(html).toContain('赛季 2026-W52');
  });

  it('争霸赛展示权威赛程状态、助威入口与加成榜单', () => {
    const html = renderToStaticMarkup(
      <Wp13CrossServerSection
        initialTeamfight={teamfightState()}
        initialCraft={{
          ...craft,
          seasonKey: '2026-W52',
          contexts: [
            {
              matchType: 1,
              status: 6,
              turn: 0,
              round: 0,
              craftType: 1,
              bonusId: 1,
              bonus: 20000,
              diamondBonus: 10,
              bonusRate: 2,
              canSupport: true,
            },
          ],
          mySupports: [
            {
              id: 'support:a:req',
              targetPlayerId: 'b',
              targetName: '对手乙',
              matchType: 1,
              craftType: 1,
              turn: 0,
              battleStatus: 6,
              moneyBonus: 20000,
              diamondBonus: 10,
              bonusRate: 2,
              supportedAt: 1_796_000_000_000,
            },
          ],
          supportRank: [
            {
              matchType: 1,
              rank: 1,
              playerId: 'b',
              name: '对手乙',
              totalBonus: 40000,
              bonusRate: 4,
              supportCount: 2,
            },
          ],
        }}
      />,
    );
    expect(html).toContain('跨服争霸赛 &amp; 助威');
    expect(html).toContain('赛季 2026-W52');
    // ref: 契约变更 CC-03 / 原版 texts 20738/20740：bonusRate 为热度/预览获胜奖励（万钱币），非百分比加成
    expect(html).toContain('预览获胜奖励约 2万钱币');
    expect(html).toContain('被助威玩家ID');
    expect(html).toContain('助威');
    expect(html).toContain('对手乙');
    // ref: 契约变更 CC-03：助威榜单展示支持热度与助威次数，不再渲染虚假百分比加成
    expect(html).toContain('支持热度 4 · 2 次助威');
  });

  it('争霸赛展示报名阶段、战力快照与保存阵容入口', () => {
    const html = renderToStaticMarkup(
      <Wp13CrossServerSection
        initialTeamfight={teamfightState()}
        initialCraft={{
          ...craft,
          seasonKey: '2026-W52',
          contexts: [
            {
              matchType: 1,
              status: 3,
              turn: 0,
              round: 0,
              craftType: null,
              bonusId: null,
              bonus: 0,
              diamondBonus: 0,
              bonusRate: 0,
              canSupport: false,
            },
          ],
          signups: [
            {
              matchType: 1,
              battleScore: 123456,
              battleInitiative: 320,
              generalCount: 1,
              signedAt: 1_796_000_000_000,
              legionAt: 1_796_000_100_000,
              formation: [{ slot: 0, heroId: 'hero-1' }],
            },
          ],
        }}
      />,
    );
    expect(html).toContain('争霸赛报名与阵容（40 级开放报名）');
    expect(html).toContain('跨服争霸');
    expect(html).toContain('已报名');
    expect(html).toContain('战力');
    expect(html).toContain('先手');
    expect(html).toContain('1 将');
    expect(html).toContain('保存阵容');
    expect(html).toContain('世界争霸 · 未报名 · 当前未开放报名');
  });

  it('已报名时按驻地与邻接展示行军、攻城入口和荣誉商店', () => {
    const html = renderToStaticMarkup(
      <Wp13CrossServerSection
        initialTeamfight={teamfightState({ signed: true, profile: signedProfile })}
        initialCraft={craft}
      />,
    );
    expect(html).toContain('蓝方 · 待命');
    expect(html).toContain('驻地 蓝方大本营');
    expect(html).toContain('行军');
    expect(html).toContain('攻城');
    expect(html).toContain('团战荣誉商店');
    expect(html).toContain('50 荣誉点');
    expect(html).toContain('兑换');
    expect(html).not.toContain('个人报名');
  });

  it('当前驻地可执行采矿、锻造与占领，非邻接城不可行军', () => {
    const base = teamfightState({ signed: true, profile: signedProfile });
    const station = base.cities.find((city) => city.id === 1);
    const mine = base.cities.find((city) => city.id === 2);
    const smith = base.cities.find((city) => city.id === 3);
    const adjacent = base.cities.find((city) => city.id === 4);
    const distant = base.cities.find((city) => city.id === 5);
    if (!station || !mine || !smith || !adjacent || !distant) {
      throw new Error('fixture cities missing');
    }

    expect(teamfightCityActions(base, station)).toEqual([]);
    expect(teamfightCityActions(base, adjacent).map((action) => action.command)).toEqual([1, 2]);
    expect(teamfightCityActions(base, distant)).toEqual([]);

    const atMine = teamfightState({
      signed: true,
      profile: { ...signedProfile, stationCityId: 2 },
    });
    expect(teamfightCityActions(atMine, mine).map((action) => action.command)).toEqual([7]);

    const atSmith = teamfightState({
      signed: true,
      profile: { ...signedProfile, stationCityId: 3, minedCount: 2 },
    });
    expect(teamfightCityActions(atSmith, smith)).toEqual([
      { command: 8, label: '锻造', disabled: false },
    ]);
  });

  it('战报入口将真实战斗报告交由公共回放弹层', () => {
    const report = {
      summary: { winnerSide: 'PLAYER' },
    } as unknown as NonNullable<
      NonNullable<Parameters<typeof openTeamfightReplay>[0]>['battleReport']
    >;
    openTeamfightReplay(
      {
        cityId: 4,
        opponentPlayerId: 'player-red',
        won: true,
        seed: 101,
        battleReport: report,
        replayId: 'replay-1',
        garrisonRemaining: 0,
        pointGained: 0,
      },
      '中央据点',
    );
    expect(openReportReplayMock).toHaveBeenCalledWith(
      report,
      expect.objectContaining({
        won: true,
        title: '团战 · 中央据点',
        opponentName: '敌方玩家',
        source: 'wp13',
      }),
    );
  });
});
