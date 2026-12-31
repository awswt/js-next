import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  Wp13ArenaChestClaimResponseSchema,
  Wp13ArenaStateResponseSchema,
  Wp13AssaultBattleResponseSchema,
  Wp13AssaultBuyDoubleResponseSchema,
  Wp13AssaultBuyStaminaResponseSchema,
  Wp13AssaultClaimResponseSchema,
  Wp13AssaultFinishResponseSchema,
  Wp13AssaultRefreshResponseSchema,
  Wp13AssaultReviveResponseSchema,
  Wp13AssaultStateResponseSchema,
  Wp13BrawlClaimResponseSchema,
  Wp13BrawlFightResponseSchema,
  Wp13BrawlStateResponseSchema,
  Wp13ClaimRewardResponseSchema,
  Wp13CraftLegionSaveResponseSchema,
  Wp13CraftSignupResponseSchema,
  Wp13CraftSupportResponseSchema,
  Wp13CraftStateResponseSchema,
  Wp13DonateGuildResponseSchema,
  Wp13GodListSummaryResponseSchema,
  Wp13GuildStateResponseSchema,
  Wp13GuildTaskClaimResponseSchema,
  Wp13JoinGuildResponseSchema,
  Wp13LadderClaimResponseSchema,
  Wp13LadderMatchResponseSchema,
  Wp13LadderStateResponseSchema,
  Wp13ModeSummaryResponseSchema,
  Wp13NationBattleResponseSchema,
  Wp13NationCardCraftResponseSchema,
  Wp13NationCardUseResponseSchema,
  Wp13NationGarrisonResponseSchema,
  Wp13NationMarchResponseSchema,
  Wp13NationStateResponseSchema,
  Wp13PointRaceChallengeResponseSchema,
  Wp13PointRaceClaimResponseSchema,
  Wp13PointRaceStateResponseSchema,
  Wp13RescueChallengeResponseSchema,
  Wp13RescueDailyBonusResponseSchema,
  Wp13RescueOneClickResponseSchema,
  Wp13RescueQuestBuyResponseSchema,
  Wp13RescueRefreshResponseSchema,
  Wp13RescueResourceExchangeResponseSchema,
  Wp13RescueShopBuyResponseSchema,
  Wp13RescueStateResponseSchema,
  Wp13TeamfightCommandResponseSchema,
  Wp13TeamfightShopBuyResponseSchema,
  Wp13TeamfightSignResponseSchema,
  Wp13TeamfightStateResponseSchema,
  Wp13UpgradeTechResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';

const TEST_JWT_SECRET = 'wp13-guild-nation-e2e-secret-0123456789abcdef';
let app: FastifyInstance;
let tempDir: string;
let seedCounter = 10_000;

interface Guest {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

function parse<T>(schema: { parse: (value: unknown) => T }, res: { statusCode: number; body: string }, expected = 200): T {
  if (res.statusCode !== expected) {
    throw new Error(`期望 HTTP ${expected}，实际 ${res.statusCode}: ${res.body}`);
  }
  return schema.parse(JSON.parse(res.body) as unknown);
}

async function createGuest(level = 30): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  await app.context.db.client.execute({
    sql: `UPDATE players
          SET level = ?, copper = 500000, gold = 50000, spirit = 50000, stamina = 500, max_stamina = 500
          WHERE id = ?`,
    args: [level, auth.playerId],
  });
  return {
    token: auth.token,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

async function copperOf(guest: Guest): Promise<number> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers });
  expect(res.statusCode).toBe(200);
  const body = JSON.parse(res.body) as { player: { copper: number } };
  return body.player.copper;
}

async function goldOf(guest: Guest): Promise<number> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers });
  expect(res.statusCode).toBe(200);
  const body = JSON.parse(res.body) as { player: { gold: number } };
  return body.player.gold;
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-wp13-e2e-'));
  seedCounter = 10_000;
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'wp13.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    now: () => Date.UTC(2026, 11, 22, 8, 0, 0),
    seedGenerator: () => {
      seedCounter += 7919;
      return seedCounter >>> 0;
    },
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
}, 30_000);

afterAll(async () => {
  try {
    await app.close();
  } catch {
    // ignore
  }
  await new Promise((resolve) => setTimeout(resolve, 100));
  await rm(tempDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
}, 30_000);

describe('WP13 同盟 / 国战 / 跨服 E2E', () => {
  it('配置摘要、迁移表与封神榜投影可读', async () => {
    const summaryRes = await app.inject({ method: 'GET', url: '/api/v1/wp13/summary' });
    const summary = parse(Wp13ModeSummaryResponseSchema, summaryRes);
    expect(summary.overview.nationCities).toBe(47);
    expect(summary.overview.ladderTiers).toBe(10);
    expect(summary.overview.assaultLevels).toBe(10);
    expect(summary.overview.rescueQuests).toBe(12);
    expect(summary.catalog.presetDuelGenerals).toBe(81);
    expect(summary.catalog.missing).toContain('nation_city_bonus');

    const tables = await app.context.db.client.execute({
      sql: "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'p9_wp13_%'",
    });
    expect(tables.rows.length).toBeGreaterThanOrEqual(17);

    const godRes = await app.inject({ method: 'GET', url: '/api/v1/wp13/god-list/summary' });
    const god = parse(Wp13GodListSummaryResponseSchema, godRes);
    expect(god.slotTemplateCount).toBe(116);
    expect(god.slots).toHaveLength(116);
  });

  it('同盟创建、加入、职位、捐献、科技、任务与失败回滚', async () => {
    const leader = await createGuest();
    const member = await createGuest();

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/guilds',
      headers: leader.headers,
      payload: { name: '西岐同盟', tag: 'XQ', joinPolicy: 'OPEN' },
    });
    const created = parse(Wp13GuildStateResponseSchema, createRes);
    expect(created.guild?.name).toBe('西岐同盟');
    expect(created.membership?.role).toBe('LEADER');

    const joinRes = await app.inject({
      method: 'POST',
      url: `/api/v1/wp13/guilds/${created.guild!.id}/join`,
      headers: member.headers,
      payload: {},
    });
    const joined = parse(Wp13JoinGuildResponseSchema, joinRes);
    expect(joined.status).toBe('JOINED');
    expect(joined.guild.memberCount).toBe(2);

    const promoteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/wp13/guilds/members/${member.playerId}/role`,
      headers: leader.headers,
      payload: { role: 'OFFICER' },
    });
    const promoted = parse(Wp13GuildStateResponseSchema, promoteRes);
    expect(promoted.members.find((item) => item.playerId === member.playerId)?.role).toBe('OFFICER');

    const copperBefore = await copperOf(member);
    const donateRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/guilds/me/donate',
      headers: member.headers,
      payload: { resource: 'COPPER', amount: 2000 },
    });
    const donated = parse(Wp13DonateGuildResponseSchema, donateRes);
    expect(donated.contributionGained).toBe(1000);
    expect(donated.guildExpGained).toBe(100);
    expect(donated.guild.contribution).toBe(1000);
    expect(donated.playerState.player.copper).toBe(copperBefore - 2000);

    // PARITY-F02：仅 GOLD 高级捐献累计 id4/8/14；COPPER 普通捐献不累计
    const actAfterCopper = await app.inject({ method: 'GET', url: '/api/v1/activity', headers: member.headers });
    expect(actAfterCopper.statusCode).toBe(200);
    expect(actAfterCopper.json().activityQuests.items.find((i: { id: number }) => i.id === 4).progress).toBe(0);

    const techRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/guilds/me/tech/1/upgrade',
      headers: leader.headers,
      payload: {},
    });
    const tech = parse(Wp13UpgradeTechResponseSchema, techRes);
    expect(tech.tech.level).toBe(1);
    expect(tech.contributionSpent).toBe(100);
    expect(tech.guild.contribution).toBe(900);

    // 再升到 4 级，余 240；下一次需 340，必须失败且不能扣除贡献/改写科技等级。
    for (const expectedCost of [160, 220, 280]) {
      const next = await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/guilds/me/tech/1/upgrade',
        headers: leader.headers,
        payload: {},
      });
      expect(parse(Wp13UpgradeTechResponseSchema, next).contributionSpent).toBe(expectedCost);
    }
    const failedUpgrade = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/guilds/me/tech/1/upgrade',
      headers: leader.headers,
      payload: {},
    });
    expect(failedUpgrade.statusCode).toBe(409);
    const stateAfterFailureRes = await app.inject({
      method: 'GET',
      url: '/api/v1/wp13/guilds/me',
      headers: leader.headers,
    });
    const stateAfterFailure = parse(Wp13GuildStateResponseSchema, stateAfterFailureRes);
    expect(stateAfterFailure.guild?.contribution).toBe(240);
    expect(stateAfterFailure.techs.find((item) => item.id === 1)?.level).toBe(4);

    const copperBeforeClaim = await copperOf(member);
    const claimRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/guilds/me/tasks/donate_1/claim',
      headers: member.headers,
      payload: {},
    });
    const claimed = parse(Wp13GuildTaskClaimResponseSchema, claimRes);
    expect(claimed.task.claimed).toBe(true);
    expect(claimed.playerState.player.copper).toBeGreaterThan(copperBeforeClaim);

    const duplicateClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/guilds/me/tasks/donate_1/claim',
      headers: member.headers,
      payload: {},
    });
    expect(duplicateClaim.statusCode).toBe(409);
    expect(await copperOf(member)).toBe(claimed.playerState.player.copper);

    // PARITY-F02：仅 GOLD 高级捐献累计 id4/8/14（放在贡献数值断言之后，避免 +1000 同盟贡献影响科技升级断言）
    const goldDonateRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/guilds/me/donate',
      headers: member.headers,
      payload: { resource: 'GOLD', amount: 100 },
    });
    expect(goldDonateRes.statusCode).toBe(200);
    const actAfterGold = await app.inject({ method: 'GET', url: '/api/v1/activity', headers: member.headers });
    // ref: js-origin device/activity_quest_templates.json id=4/8/14 tips='同盟高级捐献' need_clear_times=1
    for (const id of [4, 8, 14]) {
      expect(actAfterGold.json().activityQuests.items.find((i: { id: number }) => i.id === id).progress).toBe(1);
    }

    const kickRes = await app.inject({
      method: 'POST',
      url: `/api/v1/wp13/guilds/members/${member.playerId}/kick`,
      headers: leader.headers,
      payload: {},
    });
    expect(parse(Wp13GuildStateResponseSchema, kickRes).members).toHaveLength(1);

    const leaveRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/guilds/leave',
      headers: leader.headers,
      payload: {},
    });
    expect(parse(Wp13GuildStateResponseSchema, leaveRes).guild).toBeNull();
  });

  it('国战 47 城：宣战占领、驻防、结算防重与失败回滚', async () => {
    const player = await createGuest();
    const stateRes = await app.inject({
      method: 'GET',
      url: '/api/v1/wp13/nation/state',
      headers: player.headers,
    });
    const state = parse(Wp13NationStateResponseSchema, stateRes);
    expect(state.cities).toHaveLength(47);
    expect(state.cities.find((city) => city.id === 1)?.adjacentCityIds).toContain(22);

    const battleRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/nation/cities/1/battle',
      headers: player.headers,
      payload: { requestId: 'nation-attack-1' },
    });
    const battle = parse(Wp13NationBattleResponseSchema, battleRes);
    expect(battle.won).toBe(true);
    expect(battle.city.ownerPlayerId).toBe(player.playerId);
    const reputationAfterBattle = await app.context.db.client.execute({
      sql: 'SELECT reputation FROM player_reputation WHERE player_id = ?',
      args: [player.playerId],
    });
    expect(Number(reputationAfterBattle.rows[0]?.reputation)).toBe(battle.reputationGained);

    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/nation/cities/1/battle',
      headers: player.headers,
      payload: { requestId: 'nation-attack-1' },
    });
    const replay = parse(Wp13NationBattleResponseSchema, replayRes);
    expect(replay.seed).toBe(battle.seed);
    expect(replay.city.captureCount).toBe(1);
    const reputationAfterReplay = await app.context.db.client.execute({
      sql: 'SELECT reputation FROM player_reputation WHERE player_id = ?',
      args: [player.playerId],
    });
    expect(Number(reputationAfterReplay.rows[0]?.reputation)).toBe(battle.reputationGained);

    const attackOwn = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/nation/cities/1/battle',
      headers: player.headers,
      payload: {},
    });
    expect(attackOwn.statusCode).toBe(409);

    const garrisonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/nation/cities/1/garrison',
      headers: player.headers,
      payload: { troops: 500 },
    });
    const garrison = parse(Wp13NationGarrisonResponseSchema, garrisonRes);
    expect(garrison.city.garrison).toBe(500);
    expect(garrison.copperCost).toBe(100);

    const settleRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/nation/cities/1/settle',
      headers: player.headers,
      payload: {},
    });
    const settled = parse(Wp13ClaimRewardResponseSchema, settleRes);
    expect(settled.claimType).toBe('nation_settle');
    const reputationAfterSettle = await app.context.db.client.execute({
      sql: 'SELECT reputation FROM player_reputation WHERE player_id = ?',
      args: [player.playerId],
    });
    expect(Number(reputationAfterSettle.rows[0]?.reputation)).toBe(
      battle.reputationGained + 10,
    );
    const duplicateSettle = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/nation/cities/1/settle',
      headers: player.headers,
      payload: {},
    });
    expect(duplicateSettle.statusCode).toBe(409);
  });

  it('国战行军、计略卡打造与使用、真实攻城回放和城池军资产出', async () => {
    const now = Date.UTC(2026, 11, 22, 8, 0, 0);
    const player = await createGuest();
    const initial = parse(
      Wp13NationStateResponseSchema,
      await app.inject({
        method: 'GET',
        url: '/api/v1/wp13/nation/state',
        headers: player.headers,
      }),
    );
    expect(initial.profile?.stationCityId).toBe(1);
    expect(initial.profile?.resource).toBe(0);

    const farMarch = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/nation/march',
      headers: player.headers,
      payload: { cityId: 47 },
    });
    expect(farMarch.statusCode).toBe(400);

    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_nation_profiles
            SET resource = 40000, resource_at = ? WHERE player_id = ?`,
      args: [now, player.playerId],
    });
    for (const [cardId, count] of [
      [1, 5],
      [6, 1],
      [7, 1],
      [8, 1],
    ] as const) {
      const craft = parse(
        Wp13NationCardCraftResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp13/nation/cards/craft',
          headers: player.headers,
          payload: { cardId, count },
        }),
      );
      expect(craft.count).toBe(count);
    }
    const insufficientCraft = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/nation/cards/craft',
      headers: player.headers,
      payload: { cardId: 1, count: 5 },
    });
    expect(insufficientCraft.statusCode).toBe(400);

    const march = parse(
      Wp13NationMarchResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/nation/march',
        headers: player.headers,
        payload: { cityId: 22 },
      }),
    );
    expect(march.moveSeconds).toBe(120);
    expect(march.profile.movingToCityId).toBe(22);
    expect(march.arriveAt).toBe(now + 120_000);

    const dash = parse(
      Wp13NationCardUseResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/nation/cards/6/use',
        headers: player.headers,
        payload: {},
      }),
    );
    expect(dash.profile.stationCityId).toBe(22);
    expect(dash.profile.movingToCityId).toBeNull();
    expect(dash.owned).toBe(0);

    const scout = parse(
      Wp13NationCardUseResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/nation/cards/8/use',
        headers: player.headers,
        payload: { cityId: 22 },
      }),
    );
    expect(scout.message).toContain('守军');

    const battle = parse(
      Wp13NationBattleResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/nation/cities/22/battle',
        headers: player.headers,
        payload: { requestId: 'nation-cards-battle-1', cardIds: [1] },
      }),
    );
    expect(battle.won).toBe(true);
    expect(battle.usedCards).toEqual([1]);
    expect(battle.battleReport?.summary.winnerSide).toBe('PLAYER');
    expect(battle.replayId).toBeTruthy();

    const replay = parse(
      Wp13NationBattleResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/nation/cities/22/battle',
        headers: player.headers,
        payload: { requestId: 'nation-cards-battle-1' },
      }),
    );
    expect(replay.replayId).toBe(battle.replayId);
    expect(replay.battleReport?.seed).toBe(battle.seed);

    const revive = parse(
      Wp13NationCardUseResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/nation/cards/7/use',
        headers: player.headers,
        payload: {},
      }),
    );
    expect(revive.profile.awaitingRevive).toBe(false);
    expect(revive.profile.resource).toBe(9000);
    const card1Remaining = revive.profile.ownedCards.find((card) => card.cardId === 1);
    expect(card1Remaining?.count).toBe(4);

    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp13_nation_profiles SET resource_at = ? WHERE player_id = ?',
      args: [now - 60_000, player.playerId],
    });
    const afterIncome = parse(
      Wp13NationStateResponseSchema,
      await app.inject({
        method: 'GET',
        url: '/api/v1/wp13/nation/state',
        headers: player.headers,
      }),
    );
    // ref: js-origin/extracted/tables/device/nation_city_templates.json id=1 resource=60（int/Z 已解码逻辑值）
    //      原版 1 分钟产出 60；9000 + 60*2 = 9120（原断言 9240 源于旧种子 ZigZag 双编码的 120）
    expect(afterIncome.profile?.resource).toBe(9120);
  });

  it('天梯：匹配积分、请求重放幂等与日/赛季奖励防重', async () => {
    const player = await createGuest();
    const initialRes = await app.inject({
      method: 'GET',
      url: '/api/v1/wp13/ladder/state',
      headers: player.headers,
    });
    const initial = parse(Wp13LadderStateResponseSchema, initialRes);
    expect(initial.profile.score).toBe(1000);
    expect(initial.tiers).toHaveLength(7);

    const matchRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/ladder/match',
      headers: player.headers,
      payload: { requestId: 'ladder-req-1' },
    });
    const match = parse(Wp13LadderMatchResponseSchema, matchRes);
    expect(match.profile.wins + match.profile.losses).toBe(1);
    expect(match.battleReport.summary.winnerSide === 'PLAYER').toBe(match.won);
    expect(match.battleReport.seed).toBe(match.seed);

    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/ladder/match',
      headers: player.headers,
      payload: { requestId: 'ladder-req-1' },
    });
    const replay = parse(Wp13LadderMatchResponseSchema, replayRes);
    expect(replay.seed).toBe(match.seed);
    expect(replay.scoreDelta).toBe(match.scoreDelta);
    expect(replay.replayId).toBe(match.replayId);
    expect(replay.battleReport).toEqual(match.battleReport);
    const countRes = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS c FROM p9_wp13_ladder_matches WHERE player_id = ?',
      args: [player.playerId],
    });
    expect(Number((countRes.rows[0] as unknown as { c: number }).c)).toBe(1);
    const replayCountRes = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS c FROM battle_replays WHERE player_id = ? AND stage_id = ?',
      args: [player.playerId, `wp13_ladder:${match.matchId}`],
    });
    expect(Number((replayCountRes.rows[0] as unknown as { c: number }).c)).toBe(1);

    for (const kind of ['DAILY', 'SEASON'] as const) {
      const claimRes = await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/ladder/claim',
        headers: player.headers,
        payload: { kind },
      });
      parse(Wp13LadderClaimResponseSchema, claimRes);
      const again = await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/ladder/claim',
        headers: player.headers,
        payload: { kind },
      });
      expect(again.statusCode).toBe(409);
    }
  });

  it('天梯真人挑战读取对手持久化阵容并写入权威回放', async () => {
    const defender = await createGuest();
    const challenger = await createGuest();
    const match = parse(
      Wp13LadderMatchResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/ladder/match',
        headers: challenger.headers,
        payload: { opponentId: defender.playerId, requestId: 'ladder-player-req' },
      }),
    );
    expect(match.opponent).toMatchObject({
      id: defender.playerId,
      kind: 'PLAYER',
    });
    expect(match.battleReport.mode).toBe('PVP');
    expect(
      match.battleReport.finalUnits.some(
        (unit) => unit.side === 'ENEMY' && unit.id.startsWith('enemy_'),
      ),
    ).toBe(true);
    const replayRows = await app.context.db.client.execute({
      sql: 'SELECT opponent_id, mode FROM battle_replays WHERE id = ?',
      args: [match.replayId],
    });
    expect(replayRows.rows[0]).toMatchObject({
      opponent_id: defender.playerId,
      mode: 'PVP',
    });
  });

  it('乱斗 25 场完整闭环与奖励不可重复领取', async () => {
    const player = await createGuest();
    const joinRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/brawl/join',
      headers: player.headers,
      payload: {},
    });
    parse(Wp13BrawlStateResponseSchema, joinRes);

    const heartenRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/brawl/hearten',
      headers: player.headers,
      payload: {},
    });
    expect(heartenRes.statusCode).toBe(200);

    let finished = false;
    let wins = 0;
    for (let round = 0; round < 40 && !finished; round += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/brawl/fight',
        headers: player.headers,
        payload: {},
      });
      if (res.statusCode === 409) break;
      const fight = parse(Wp13BrawlFightResponseSchema, res);
      expect(fight.battleReport.summary.winnerSide === 'PLAYER').toBe(fight.won);
      expect(fight.battleReport.seed).toBe(fight.seed);
      wins = fight.state.profile.wins;
      finished = fight.state.profile.finished;
    }
    expect(finished).toBe(true);
    const replayCount = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS c FROM battle_replays WHERE player_id = ? AND stage_id LIKE ?',
      args: [player.playerId, 'wp13_brawl:%'],
    });
    expect(Number((replayCount.rows[0] as unknown as { c: number }).c)).toBe(25);

    const claimKinds = ['WIN', 'RANK'] as const;
    if (wins >= 1) {
      for (const kind of claimKinds) {
        const claimRes = await app.inject({
          method: 'POST',
          url: '/api/v1/wp13/brawl/claim',
          headers: player.headers,
          payload: { kind },
        });
        parse(Wp13BrawlClaimResponseSchema, claimRes);
        const again = await app.inject({
          method: 'POST',
          url: '/api/v1/wp13/brawl/claim',
          headers: player.headers,
          payload: { kind },
        });
        expect(again.statusCode).toBe(409);
      }
    }
  });

  it('要塞：真实战斗回放、阵型费用、购买流水、复活刷新与奖励防重', async () => {
    const player = await createGuest();
    await app.context.db.client.execute({
      sql: 'UPDATE player_heroes SET level = 80 WHERE player_id = ?',
      args: [player.playerId],
    });
    const initialRes = await app.inject({
      method: 'GET',
      url: '/api/v1/wp13/assault/state',
      headers: player.headers,
    });
    const initial = parse(Wp13AssaultStateResponseSchema, initialRes);
    expect(initial.profile.maxLevel).toBe(1);
    expect(initial.profile.stamina).toBe(2400);
    expect(initial.levels).toHaveLength(10);
    expect(initial.war).toMatchObject({
      layer: 1,
      strongholdsCleared: 0,
      strongholdTotal: 10,
      deadHeroIds: [],
    });

    const weakPlayer = await createGuest();
    const weakHeroRows = await app.context.db.client.execute({
      sql: 'SELECT id FROM player_heroes WHERE player_id = ? ORDER BY level ASC, id ASC LIMIT 1',
      args: [weakPlayer.playerId],
    });
    const weakHeroId = String(weakHeroRows.rows[0]?.id);
    const lostRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/battle',
      headers: weakPlayer.headers,
      payload: {
        level: 1,
        requestId: 'assault-loss-1',
        formation: [{ slot: 0, heroId: weakHeroId }],
      },
    });
    const lost = parse(Wp13AssaultBattleResponseSchema, lostRes);
    expect(lost.won).toBe(false);
    expect(lost.battleReport?.summary.winnerSide).not.toBe('PLAYER');
    expect(lost.replayId).toBeTruthy();
    expect(lost.scoreGained).toBe(0);
    expect(lost.rewards).toEqual([]);
    expect(lost.state.profile.score).toBe(0);
    expect(lost.state.war.strongholdsCleared).toBe(0);

    const battle1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/battle',
      headers: player.headers,
      payload: { level: 1, requestId: 'assault-req-1', boss: false },
    });
    const battle1 = parse(Wp13AssaultBattleResponseSchema, battle1Res);
    expect(battle1.won).toBe(true);
    expect(battle1.boss).toBe(battle1.monsterType === 5);
    expect(battle1.battleReport?.summary.winnerSide).toBe('PLAYER');
    expect(battle1.replayId).toBeTruthy();
    expect(battle1.scoreGained).toBeGreaterThan(0);
    expect(battle1.state.profile.stamina).toBe(2200);
    expect(battle1.state.war.strongholdsCleared).toBe(1);

    const replay1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/battle',
      headers: player.headers,
      payload: { level: 1, requestId: 'assault-req-1' },
    });
    const replay1 = parse(Wp13AssaultBattleResponseSchema, replay1Res);
    expect(replay1.scoreGained).toBe(battle1.scoreGained);
    expect(replay1.won).toBe(true);
    expect(replay1.replayId).toBe(battle1.replayId);
    expect(replay1.battleReport?.seed).toBe(battle1.seed);
    expect(replay1.state.profile.battlesToday).toBe(1);

    const badFormation = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/battle',
      headers: player.headers,
      payload: {
        level: 1,
        requestId: 'assault-bad-formation',
        formation: [{ slot: 0, heroId: 'not-owned-hero' }],
      },
    });
    expect(badFormation.statusCode).toBe(400);

    const buyStaminaRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/buy-stamina',
      headers: player.headers,
      payload: {},
    });
    const staminaPurchase = parse(Wp13AssaultBuyStaminaResponseSchema, buyStaminaRes);
    expect(staminaPurchase.staminaAdded).toBe(200);
    expect(staminaPurchase.goldCost).toBe(50);
    expect(staminaPurchase.state.profile.stamina).toBe(2400);
    const buyDoubleRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/buy-double',
      headers: player.headers,
      payload: { requestId: 'assault-double-1' },
    });
    const doublePurchase = parse(Wp13AssaultBuyDoubleResponseSchema, buyDoubleRes);
    expect(doublePurchase.goldCost).toBe(100);
    expect(doublePurchase.doubleRemaining).toBe(1);
    const retryDouble = parse(
      Wp13AssaultBuyDoubleResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/assault/buy-double',
        headers: player.headers,
        payload: { requestId: 'assault-double-1' },
      }),
    );
    expect(retryDouble.doubleRemaining).toBe(1);
    const purchases = await app.context.db.client.execute({
      sql: `SELECT amount, spend_kind, product_kind FROM player_consume_ledger
            WHERE player_id = ? ORDER BY product_kind`,
      args: [player.playerId],
    });
    expect(
      purchases.rows.map((row) => ({
        amount: Number(row.amount),
        spendKind: String(row.spend_kind),
        productKind: String(row.product_kind),
      })),
    ).toEqual([
      { amount: 100, spendKind: 'gold', productKind: 'assault_double' },
      { amount: 50, spendKind: 'gold', productKind: 'assault_stamina' },
    ]);

    const battle2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/battle',
      headers: player.headers,
      payload: { level: 1, requestId: 'assault-req-2', boss: false },
    });
    const battle2 = parse(Wp13AssaultBattleResponseSchema, battle2Res);
    expect(battle2.doubled).toBe(true);
    expect(battle2.won).toBe(true);
    expect(battle2.scoreGained).toBeGreaterThan(0);
    expect(battle2.state.profile.doubleRemaining).toBe(0);

    const heroRows = await app.context.db.client.execute({
      sql: 'SELECT id FROM player_heroes WHERE player_id = ? ORDER BY id LIMIT 1',
      args: [player.playerId],
    });
    const heroId = String(heroRows.rows[0]?.id);
    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_assault_runtime SET dead_heroes_json = ?
            WHERE player_id = ?`,
      args: [JSON.stringify([heroId]), player.playerId],
    });
    const deadFormation = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/battle',
      headers: player.headers,
      payload: {
        level: 1,
        requestId: 'assault-dead-hero',
        formation: [{ slot: 0, heroId }],
      },
    });
    expect(deadFormation.statusCode).toBe(400);
    const revive = parse(
      Wp13AssaultReviveResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/assault/revive',
        headers: player.headers,
        payload: { heroId, requestId: 'assault-revive-1' },
      }),
    );
    expect(revive.goldCost).toBe(10);
    expect(revive.state.war.deadHeroIds).not.toContain(heroId);
    const reviveAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/revive',
      headers: player.headers,
      payload: { heroId, requestId: 'assault-revive-2' },
    });
    expect(reviveAgain.statusCode).toBe(400);

    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_assault_profiles SET score = 4000
            WHERE player_id = ?`,
      args: [player.playerId],
    });
    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_assault_runtime SET refresh_at = 0
            WHERE player_id = ?`,
      args: [player.playerId],
    });
    const refreshed = parse(
      Wp13AssaultRefreshResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/assault/refresh',
        headers: player.headers,
        payload: {},
      }),
    );
    expect(refreshed.refreshed).toBe(true);
    expect(refreshed.state.war.strongholdsCleared).toBe(0);
    const refreshTooSoon = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/refresh',
      headers: player.headers,
      payload: {},
    });
    expect(refreshTooSoon.statusCode).toBe(409);
    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_assault_runtime SET strongholds_cleared = 10
            WHERE player_id = ?`,
      args: [player.playerId],
    });
    const finished = parse(
      Wp13AssaultFinishResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/assault/finish',
        headers: player.headers,
        payload: { requestId: 'assault-finish-1' },
      }),
    );
    expect(finished).toMatchObject({ finished: true, layer: 1, nextLayer: 2 });
    expect(finished.state.war).toMatchObject({ layer: 2, strongholdsCleared: 0 });
    expect(finished.state.profile.maxLevel).toBeGreaterThanOrEqual(2);

    const levelClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/claim',
      headers: player.headers,
      payload: { level: 1 },
    });
    parse(Wp13AssaultClaimResponseSchema, levelClaim);
    const levelClaimAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/claim',
      headers: player.headers,
      payload: { level: 1 },
    });
    expect(levelClaimAgain.statusCode).toBe(409);

    const dailyClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/claim',
      headers: player.headers,
      payload: {},
    });
    parse(Wp13AssaultClaimResponseSchema, dailyClaim);
    const dailyAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/claim',
      headers: player.headers,
      payload: {},
    });
    expect(dailyAgain.statusCode).toBe(409);
  });

  it('积分赛：挑战重放、刷新扣费与段位奖励防重', async () => {
    const player = await createGuest();
    const initial = parse(
      Wp13PointRaceStateResponseSchema,
      await app.inject({
        method: 'GET',
        url: '/api/v1/wp13/pointrace/state',
        headers: player.headers,
      }),
    );
    expect(initial.opponents).toHaveLength(3);

    const challengeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/pointrace/challenge',
      headers: player.headers,
      payload: { requestId: 'pointrace-req-1' },
    });
    const challenge = parse(Wp13PointRaceChallengeResponseSchema, challengeRes);
    expect(challenge.battleReport.summary.winnerSide === 'PLAYER').toBe(challenge.won);
    const replay = parse(
      Wp13PointRaceChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/pointrace/challenge',
        headers: player.headers,
        payload: { requestId: 'pointrace-req-1' },
      }),
    );
    expect(replay.seed).toBe(challenge.seed);
    expect(replay.pointsDelta).toBe(challenge.pointsDelta);
    expect(replay.replayId).toBe(challenge.replayId);
    expect(replay.battleReport).toEqual(challenge.battleReport);

    const claimRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/pointrace/claim',
      headers: player.headers,
      payload: {},
    });
    parse(Wp13PointRaceClaimResponseSchema, claimRes);
    const claimAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/pointrace/claim',
      headers: player.headers,
      payload: {},
    });
    expect(claimAgain.statusCode).toBe(409);

    const copperBefore = await copperOf(player);
    const refreshRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/pointrace/refresh',
      headers: player.headers,
      payload: {},
    });
    const refreshed = JSON.parse(refreshRes.body) as {
      refreshUsed: number;
      playerState: { player: { copper: number } };
    };
    expect(refreshRes.statusCode).toBe(200);
    expect(refreshed.refreshUsed).toBe(1);
    expect(refreshed.playerState.player.copper).toBe(copperBefore - 200);
  });

  it('营救关卡使用真实战斗并将胜负、奖励与回放保持一致', async () => {
    const player = await createGuest();
    const result = parse(
      Wp13RescueChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/rescue/quests/1/challenge',
        headers: player.headers,
        payload: {},
      }),
    );
    // ref: RescueUI.cs:1336-1372 / Database/Character.cs:3593-3621：仅胜利时按 bonus_level 发放信物
    expect(result.battleReport.summary.winnerSide === 'PLAYER').toBe(result.won);
    expect(result.battleReport.seed).toBe(result.seed);
    expect(result.state.quests.find((quest) => quest.id === 1)?.cleared).toBe(result.won);
    expect(result.tokenGained > 0).toBe(result.won);
    expect(result.rewards).toHaveLength(result.won ? 1 : 0);
    if (result.won) {
      expect(result.rewards[0]).toMatchObject({
        type: 'CURRENCY',
        currencyId: `rescue_token_${result.tokenType}`,
        amount: result.tokenGained,
      });
    }
    const replayRows = await app.context.db.client.execute({
      sql: 'SELECT stage_id, report_json FROM battle_replays WHERE id = ? AND player_id = ?',
      args: [result.replayId, player.playerId],
    });
    expect(replayRows.rows[0]).toMatchObject({
      stage_id: 'wp13_rescue:2026-12-22:1',
    });
  });

  it('驰援升星刷新、再战、一键完成与购买任务按原版扣费与门槛', async () => {
    const player = await createGuest();
    const state = parse(
      Wp13RescueStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp13/rescue/state', headers: player.headers }),
    );
    // ref: rescue_settingss id=1（refight_free_times=2, refresh_free_times=3, one_click_vip_require=6, gold_one_click=2000, gold_refresh=60, gold_refight=10）
    expect(state.quests).toHaveLength(12);
    expect(state.refreshFreeRemaining).toBe(3);
    expect(state.refightFreeRemaining).toBe(2);
    expect(state.oneClick).toEqual({ vipRequired: 6, vipLevel: 0, allowed: false, goldCost: 2000 });
    // ref: rescue_bonus_templates level1: number 200/400/600 → 区间 200..600
    expect(state.quests.find((q) => q.id === 1)).toMatchObject({
      bonusLevel: 1,
      bonusMin: 200,
      bonusMax: 600,
      stars: 1,
      tier: 1,
    });

    const goldBefore = await goldOf(player);
    const refreshed = parse(
      Wp13RescueRefreshResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/refresh', headers: player.headers, payload: {} }),
    );
    // ref: RescueUI.cs:505-527 / 1306-1309：免费刷新不扣金币且消耗 1 次免费次数
    expect(refreshed.goldCost).toBe(0);
    expect(refreshed.freeUsed).toBe(1);
    expect(refreshed.state.refreshFreeRemaining).toBe(2);
    expect(await goldOf(player)).toBe(goldBefore);

    const goldRefresh = parse(
      Wp13RescueRefreshResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/rescue/refresh',
        headers: player.headers,
        payload: { isGold: true },
      }),
    );
    // ref: rescue_settingss.gold_refresh=60 / RescueUI.cs:509,525
    expect(goldRefresh.goldCost).toBe(60);
    expect(goldRefresh.freeUsed).toBe(1);
    expect(await goldOf(player)).toBe(goldBefore - 60);

    const refightUncleared = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/rescue/quests/1/refight',
      headers: player.headers,
      payload: {},
    });
    expect(refightUncleared.statusCode).toBe(400);

    const oneClickDenied = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/rescue/one-click',
      headers: player.headers,
      payload: {},
    });
    // ref: RescueUI.cs:530-538：VIP<6 提示不可用且不扣费
    expect(oneClickDenied.statusCode).toBe(400);
    expect(await goldOf(player)).toBe(goldBefore - 60);

    await app.context.db.client.execute({
      sql: 'UPDATE players SET vip_level = 6 WHERE id = ?',
      args: [player.playerId],
    });
    const goldBeforeOneClick = await goldOf(player);
    const oneClick = parse(
      Wp13RescueOneClickResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/one-click', headers: player.headers, payload: {} }),
    );
    // ref: RescueUI.cs:528-541 / 1534-1536：VIP>=6 扣 gold_one_click=2000，标记全部关卡通关且不另发信物
    expect(oneClick.goldCost).toBe(2000);
    expect(oneClick.clearedQuestIds).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(oneClick.state.quests.every((q) => q.cleared)).toBe(true);
    expect(oneClick.state.dailyClaimable).toBe(true);
    expect(oneClick.state.tokens).toEqual({ green: 0, blue: 0, purple: 0, orange: 0 });
    expect(await goldOf(player)).toBe(goldBeforeOneClick - 2000);

    const oneClickAgain = parse(
      Wp13RescueOneClickResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/one-click', headers: player.headers, payload: {} }),
    );
    // 已全部通关：不扣费幂等返回
    expect(oneClickAgain.goldCost).toBe(0);
    expect(oneClickAgain.clearedQuestIds).toEqual([]);
    expect(await goldOf(player)).toBe(goldBeforeOneClick - 2000);

    // 已全部通关（IsFullStar）：刷新没有可升星关卡，服务端拒绝且不扣金币、不消耗免费次数
    // ref: RescueUI.cs:516,1004-1017,1044-1056 IsFullStar() 时升星按钮禁用
    const refreshAfterFull = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/rescue/refresh',
      headers: player.headers,
      payload: {},
    });
    expect(refreshAfterFull.statusCode).toBe(400);
    expect(await goldOf(player)).toBe(goldBeforeOneClick - 2000);
    const stateAfterFull = parse(
      Wp13RescueStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp13/rescue/state', headers: player.headers }),
    );
    expect(stateAfterFull.refreshFreeRemaining).toBe(2);

    // 购买任务：rescue_resource_template quality1 quest_cost=100（RescueUI.cs:680-690）
    const tier1Quest = oneClickAgain.state.quests.find((q) => q.tier === 1);
    expect(tier1Quest).toBeDefined();
    const goldBeforeBuy = await goldOf(player);
    const bought = parse(
      Wp13RescueQuestBuyResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/rescue/quests/buy',
        headers: player.headers,
        payload: { qualityId: 1 },
      }),
    );
    expect(bought.goldCost).toBe(100);
    expect(bought.qualityId).toBe(1);
    expect(bought.questId).toBe(tier1Quest?.id);
    expect(bought.state.quests.find((q) => q.id === bought.questId)?.cleared).toBe(false);
    expect(await goldOf(player)).toBe(goldBeforeBuy - 100);

    const invalidQuality = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/rescue/quests/buy',
      headers: player.headers,
      payload: { qualityId: 5 },
    });
    expect(invalidQuality.statusCode).toBe(400);
  });

  it('驰援每日嘉奖、商店购买与信物兑换按原版信物账本结算', async () => {
    const player = await createGuest();
    await app.inject({ method: 'GET', url: '/api/v1/wp13/rescue/state', headers: player.headers });
    // 预置普通关 1..10 通关（本用例聚焦每日嘉奖与商店，避开战斗随机性）
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp13_rescue_profiles SET cleared_json = ? WHERE player_id = ?',
      args: [JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), player.playerId],
    });
    const daily = parse(
      Wp13RescueDailyBonusResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/claim-daily', headers: player.headers, payload: {} }),
    );
    // ref: rescue_daily_bonuss day1 {treasure_type:80, param1:4000}
    expect(daily.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'rescue_token_green', amount: 4000 },
    ]);
    expect(daily.state.tokens.green).toBe(4000);
    expect(daily.state.dailyClaimed).toBe(true);
    const dailyAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/rescue/claim-daily',
      headers: player.headers,
      payload: {},
    });
    expect(dailyAgain.statusCode).toBe(409);

    // ref: rescue_shop_items id50 {cost:100, cost_treasure_type:80, treasure_type:4, param1:10000}
    const shopBuy = parse(
      Wp13RescueShopBuyResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/rescue/shop/buy',
        headers: player.headers,
        payload: { itemId: 50 },
      }),
    );
    expect(shopBuy.cost).toEqual({ treasure_type: 80, amount: 100 });
    expect(shopBuy.rewards).toEqual([{ type: 'COPPER', amount: 10000 }]);
    expect(shopBuy.state.tokens.green).toBe(3900);
    expect(shopBuy.bought).toBe(1);

    // ref: rescue_resource_templates quality2 vaule=2 / quality1 vaule=1 → 2 蓝换 4 绿
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp13_rescue_profiles SET tokens_json = ? WHERE player_id = ?',
      args: [JSON.stringify({ green: 3900, blue: 5, purple: 0, orange: 0 }), player.playerId],
    });
    const exchange = parse(
      Wp13RescueResourceExchangeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/rescue/exchange',
        headers: player.headers,
        payload: { qualityId: 2, times: 2 },
      }),
    );
    expect(exchange.cost).toEqual({ treasure_type: 81, amount: 2 });
    expect(exchange.bonus).toEqual({ treasure_type: 80, amount: 4 });
    expect(exchange.state.tokens).toEqual({ green: 3904, blue: 3, purple: 0, orange: 0 });
    expect(exchange.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'rescue_token_green', amount: 4 },
    ]);

    // 负向：信物不足拒绝（rescue_shop_items id50 需要 100 绿）
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp13_rescue_profiles SET tokens_json = ? WHERE player_id = ?',
      args: [JSON.stringify({ green: 50, blue: 0, purple: 0, orange: 0 }), player.playerId],
    });
    const insufficient = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/rescue/shop/buy',
      headers: player.headers,
      payload: { itemId: 50 },
    });
    expect(insufficient.statusCode).toBe(400);

    // ref: rescue_shop_items id63 {cost:10000, cost_treasure_type:80, purchase_limit:1, treasure_type:4, param1:1200000}
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp13_rescue_profiles SET tokens_json = ? WHERE player_id = ?',
      args: [JSON.stringify({ green: 20000, blue: 0, purple: 0, orange: 0 }), player.playerId],
    });
    const limitFirst = parse(
      Wp13RescueShopBuyResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/rescue/shop/buy',
        headers: player.headers,
        payload: { itemId: 63 },
      }),
    );
    expect(limitFirst.bought).toBe(1);
    expect(limitFirst.state.tokens.green).toBe(10000);
    expect(limitFirst.rewards).toEqual([{ type: 'COPPER', amount: 1200000 }]);
    const limitSecond = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/rescue/shop/buy',
      headers: player.headers,
      payload: { itemId: 63 },
    });
    expect(limitSecond.statusCode).toBe(409);

    // ref: rescue_shop_items id=84 {cost:8000, cost_treasure_type:83, param0:1205, param1:1, treasure_type 缺省=0 将领卡}
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp13_rescue_profiles SET tokens_json = ? WHERE player_id = ?',
      args: [JSON.stringify({ green: 0, blue: 0, purple: 0, orange: 9000 }), player.playerId],
    });
    const generalBuy = parse(
      Wp13RescueShopBuyResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/rescue/shop/buy',
        headers: player.headers,
        payload: { itemId: 84 },
      }),
    );
    expect(generalBuy.cost).toEqual({ treasure_type: 83, amount: 8000 });
    expect(generalBuy.state.tokens.orange).toBe(1000);
    // ref: RescueShopItemTemplate.cs:39 `_Treasure.make(0, 1205, 1)`；RescueUI.cs:1281 将领展示 → hero_gen_1205 虬首仙
    expect(generalBuy.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'hero:hero_gen_1205', currencyLabel: '虬首仙', amount: 1 },
    ]);
    const generalHero = await app.context.db.client.execute({
      sql: `SELECT template_id FROM player_heroes WHERE player_id = ? AND template_id = 'hero_gen_1205'`,
      args: [player.playerId],
    });
    expect(generalHero.rows).toHaveLength(1);

    const badItem = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/rescue/shop/buy',
      headers: player.headers,
      payload: { itemId: 99999 },
    });
    expect(badItem.statusCode).toBe(404);
  });

  it('神将榜投影与冠军宝箱领取防重', async () => {
    const player = await createGuest();
    const stateRes = await app.inject({
      method: 'GET',
      url: '/api/v1/wp13/arena/state',
      headers: player.headers,
    });
    const state = parse(Wp13ArenaStateResponseSchema, stateRes);
    expect(state.myRank).toBeGreaterThanOrEqual(1);
    expect(state.chests).toHaveLength(17);
    expect(state.buyChallengeCosts).toHaveLength(20);
    expect(state.currentChest).not.toBeNull();
    expect(state.currentChest?.claimable).toBe(true);

    const copperBefore = await copperOf(player);
    const claimRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/arena/chest/claim',
      headers: player.headers,
      payload: {},
    });
    const claimed = parse(Wp13ArenaChestClaimResponseSchema, claimRes);
    expect(claimed.state.currentChest?.claimed).toBe(true);
    expect(claimed.playerState.player.copper).toBeGreaterThan(copperBefore);

    const again = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/arena/chest/claim',
      headers: player.headers,
      payload: {},
    });
    expect(again.statusCode).toBe(409);
  });

  it('团战报名校验 25 级与同盟条件，荣誉商店按原版奖励入账并支持幂等重试', async () => {
    const lowLevel = await createGuest(24);
    const lowState = parse(
      Wp13TeamfightStateResponseSchema,
      await app.inject({
        method: 'GET',
        url: '/api/v1/wp13/teamfight/state',
        headers: lowLevel.headers,
      }),
    );
    expect(lowState.signed).toBe(false);
    expect(lowState.profile).toBeNull();
    expect(lowState.cities).toHaveLength(47);
    expect(lowState.cities[0]).toMatchObject({ id: 1, type: 1, side: 3, garrison: 3 });
    expect(lowState.cities[13]).toMatchObject({ id: 14, type: 1, side: 2, garrison: 3 });
    expect(lowState.shops).toHaveLength(5);
    const lowSign = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/teamfight/sign',
      headers: lowLevel.headers,
      payload: {},
    });
    expect(lowSign.statusCode).toBe(400);
    expect(lowSign.body).toContain('25');

    const player = await createGuest(30);
    const guildSign = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/teamfight/sign',
      headers: player.headers,
      payload: { withGuild: true },
    });
    expect(guildSign.statusCode).toBe(400);
    const signed = parse(
      Wp13TeamfightSignResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/teamfight/sign',
        headers: player.headers,
        payload: {},
      }),
    );
    expect(signed.side === 2 || signed.side === 3).toBe(true);
    expect(signed.basecampCityId).toBe(signed.side === 2 ? 14 : 1);
    expect(signed.state.profile?.stationCityId).toBe(signed.basecampCityId);
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/teamfight/sign',
      headers: player.headers,
      payload: {},
    });
    expect(duplicate.statusCode).toBe(409);

    await app.context.db.client.execute({
      sql: `INSERT INTO wp7_player_currencies (player_id, currency, amount, updated_at)
            VALUES (?, 'honor_point', 120, ?)
            ON CONFLICT (player_id, currency) DO UPDATE SET amount = excluded.amount`,
      args: [player.playerId, Date.UTC(2026, 11, 22, 8, 0, 0)],
    });
    const bought = parse(
      Wp13TeamfightShopBuyResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/teamfight/shop/buy',
        headers: player.headers,
        payload: { itemId: 2, requestId: 'teamfight-shop-1' },
      }),
    );
    expect(bought).toMatchObject({
      operate: 'OK',
      costHonorPoint: 50,
      honorPointConsumed: 50,
      honorPointBalance: 70,
    });
    expect(bought.rewards).toEqual([
      expect.objectContaining({ type: 'CURRENCY', currencyId: 'advanced_material', amount: 1 }),
    ]);
    const retried = parse(
      Wp13TeamfightShopBuyResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/teamfight/shop/buy',
        headers: player.headers,
        payload: { itemId: 2, requestId: 'teamfight-shop-1' },
      }),
    );
    expect(retried.honorPointBalance).toBe(70);
    expect(retried.rewards).toEqual(bought.rewards);
    const balances = await app.context.db.client.execute({
      sql: `SELECT currency, amount FROM wp7_player_currencies
            WHERE player_id = ? AND currency IN ('honor_point', 'advanced_material')
            ORDER BY currency`,
      args: [player.playerId],
    });
    expect(
      balances.rows.map((row) => ({ currency: String(row.currency), amount: Number(row.amount) })),
    ).toEqual([
      { currency: 'advanced_material', amount: 1 },
      { currency: 'honor_point', amount: 70 },
    ]);
    const ledger = await app.context.db.client.execute({
      sql: `SELECT COUNT(*) AS count FROM p9_wp13_claim_ledger
            WHERE player_id = ? AND claim_type = 'teamfight_shop'`,
      args: [player.playerId],
    });
    expect(Number(ledger.rows[0]?.count)).toBe(1);

    const insufficient = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/teamfight/shop/buy',
      headers: player.headers,
      payload: { itemId: 4, requestId: 'teamfight-shop-2' },
    });
    expect(insufficient.statusCode).toBe(400);
    expect(insufficient.body).toContain('荣誉点不足');
  });

  it('团战行军、真实攻城回放、占领、挖矿锻造与阵营资源完整结算', async () => {
    const now = Date.UTC(2026, 11, 22, 8, 0, 0);
    const player = await createGuest(30);
    await app.context.db.client.execute({
      sql: 'UPDATE player_heroes SET level = 80 WHERE player_id = ?',
      args: [player.playerId],
    });
    const signed = parse(
      Wp13TeamfightSignResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/teamfight/sign',
        headers: player.headers,
        payload: {},
      }),
    );
    const firstTarget = signed.state.cities.find(
      (city) => city.id !== signed.basecampCityId && city.adjacentCityIds.includes(signed.basecampCityId),
    );
    expect(firstTarget).toBeDefined();
    const moved = parse(
      Wp13TeamfightCommandResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/teamfight/command',
        headers: player.headers,
        payload: { command: 1, idCity: firstTarget!.id },
      }),
    );
    expect(moved.moved).toMatchObject({
      fromCityId: signed.basecampCityId,
      toCityId: firstTarget!.id,
      moveSeconds: 5,
      arriveAt: now + 5000,
    });
    expect(moved.state.profile?.status).toBe(1);
    const blockedWhileMoving = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/teamfight/command',
      headers: player.headers,
      payload: { command: 11, idCity: firstTarget!.id },
    });
    expect(blockedWhileMoving.statusCode).toBe(409);
    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_teamfight_profiles SET move_arrive_at = 0
            WHERE player_id = ? AND season_key = ?`,
      args: [player.playerId, signed.seasonKey],
    });
    const arrived = parse(
      Wp13TeamfightStateResponseSchema,
      await app.inject({
        method: 'GET',
        url: '/api/v1/wp13/teamfight/state',
        headers: player.headers,
      }),
    );
    expect(arrived.profile).toMatchObject({
      stationCityId: firstTarget!.id,
      status: 0,
      movingToCityId: null,
    });
    expect(arrived.profile?.moveArriveAt).toBeNull();

    const defender = await createGuest(30);
    const enemyBasecamp = signed.side === 2 ? 1 : 14;
    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_teamfight_profiles SET station_city_id = ?, status = 0
            WHERE player_id = ? AND season_key = ?`,
      args: [enemyBasecamp, player.playerId, signed.seasonKey],
    });
    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_teamfight_cities
            SET owner_side = ?, owner_player_id = ?, garrison = 1
            WHERE season_key = ? AND city_id = ?`,
      args: [
        signed.side === 2 ? 3 : 2,
        defender.playerId,
        signed.seasonKey,
        enemyBasecamp,
      ],
    });
    const attacked = parse(
      Wp13TeamfightCommandResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/teamfight/command',
        headers: player.headers,
        payload: { command: 2, idCity: enemyBasecamp },
      }),
    );
    expect(attacked.battle).toBeDefined();
    expect(attacked.battle!.battleReport.summary.winnerSide === 'PLAYER').toBe(attacked.battle!.won);
    expect(attacked.battle!.garrisonRemaining).toBe(attacked.battle!.won ? 0 : 1);
    expect(attacked.battle!.pointGained).toBe(0);
    expect(attacked.battle!.replayId).toBeTruthy();
    const replayRows = await app.context.db.client.execute({
      sql: 'SELECT report_json FROM battle_replays WHERE id = ? AND player_id = ?',
      args: [attacked.battle!.replayId, player.playerId],
    });
    expect(replayRows.rows[0]?.report_json).toBeTruthy();

    if (attacked.battle!.won) {
      const occupied = parse(
        Wp13TeamfightCommandResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp13/teamfight/command',
          headers: player.headers,
          payload: { command: 11 },
        }),
      );
      expect(occupied.occupy).toMatchObject({
        cityId: enemyBasecamp,
        seconds: 30,
        completesAt: now + 30_000,
      });
      expect(occupied.state.profile?.status).toBe(5);
      await app.context.db.client.execute({
        sql: `UPDATE p9_wp13_teamfight_profiles SET status_until = 0
              WHERE player_id = ? AND season_key = ?`,
        args: [player.playerId, signed.seasonKey],
      });
      const captured = parse(
        Wp13TeamfightStateResponseSchema,
        await app.inject({
          method: 'GET',
          url: '/api/v1/wp13/teamfight/state',
          headers: player.headers,
        }),
      );
      expect(captured.profile?.status).toBe(0);
      expect(captured.cities.find((city) => city.id === enemyBasecamp)).toMatchObject({
        side: signed.side,
        ownerPlayerId: player.playerId,
        garrison: 3,
      });
    }

    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_teamfight_profiles SET station_city_id = 3, status = 0, status_until = NULL
            WHERE player_id = ? AND season_key = ?`,
      args: [player.playerId, signed.seasonKey],
    });
    const mined = parse(
      Wp13TeamfightCommandResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/teamfight/command',
        headers: player.headers,
        payload: { command: 7 },
      }),
    );
    expect(mined.mine).toMatchObject({ cityId: 3, gatherSeconds: 10, sequence: 1 });
    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_teamfight_profiles SET status_until = 0
            WHERE player_id = ? AND season_key = ?`,
      args: [player.playerId, signed.seasonKey],
    });
    const afterMine = parse(
      Wp13TeamfightCommandResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/teamfight/command',
        headers: player.headers,
        payload: { command: 7 },
      }),
    );
    expect(afterMine.state.profile?.minedCount).toBe(1);
    expect(afterMine.mine).toMatchObject({ gatherSeconds: 20, sequence: 2 });
    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_teamfight_profiles SET status_until = 0
            WHERE player_id = ? AND season_key = ?`,
      args: [player.playerId, signed.seasonKey],
    });
    const beforeSmith = parse(
      Wp13TeamfightStateResponseSchema,
      await app.inject({
        method: 'GET',
        url: '/api/v1/wp13/teamfight/state',
        headers: player.headers,
      }),
    );
    expect(beforeSmith.profile?.minedCount).toBe(2);
    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_teamfight_profiles SET station_city_id = 6, status = 0
            WHERE player_id = ? AND season_key = ?`,
      args: [player.playerId, signed.seasonKey],
    });
    const smithed = parse(
      Wp13TeamfightCommandResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/teamfight/command',
        headers: player.headers,
        payload: { command: 8 },
      }),
    );
    expect(smithed.smith).toMatchObject({ cityId: 6, resourceGained: 2 });
    const previousResource = signed.side === 2
      ? beforeSmith.sideStats!.redResource
      : beforeSmith.sideStats!.blueResource;
    expect(smithed.smith!.sideResource).toBe(previousResource + 2);
    expect(smithed.state.profile?.minedCount).toBe(0);
  });

  it('争霸赛助威按原版状态、回合与等级落库，重复请求幂等且不扣钻石', async () => {
    const supporter = await createGuest(30);
    const target = await createGuest(30);
    const self = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/craft/support',
      headers: supporter.headers,
      payload: { targetPlayerId: supporter.playerId, matchType: 1 },
    });
    expect(self.statusCode).toBe(400);
    const missing = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/craft/support',
      headers: supporter.headers,
      payload: { targetPlayerId: 'missing-player', matchType: 1 },
    });
    expect(missing.statusCode).toBe(404);
    const initial = parse(
      Wp13CraftStateResponseSchema,
      await app.inject({
        method: 'GET',
        url: '/api/v1/wp13/craft/state',
        headers: supporter.headers,
      }),
    );
    expect(initial.supportBonuses).toHaveLength(45);
    expect(initial.seasonKey).toBeTruthy();
    expect(initial.contexts).toHaveLength(3);
    // 2026-12-22 08:00 UTC（周二）自然处于报名期（status=2），不再写死在 status=6
    expect(initial.contexts?.find((entry) => entry.matchType === 1)).toMatchObject({
      status: 2,
      turn: 0,
      round: 0,
      craftType: null,
      canSupport: false,
    });
    const seasonKey = initial.seasonKey!;
    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_craft_contexts SET status = 6, turn = 0, round = 0
            WHERE season_key = ?`,
      args: [seasonKey],
    });
    const supportOpenState = parse(
      Wp13CraftStateResponseSchema,
      await app.inject({
        method: 'GET',
        url: '/api/v1/wp13/craft/state',
        headers: supporter.headers,
      }),
    );
    expect(supportOpenState.contexts?.find((entry) => entry.matchType === 1)).toMatchObject({
      status: 6,
      turn: 0,
      round: 0,
      craftType: 1,
      bonusId: 1,
      bonus: 20000,
      bonusRate: 2,
      canSupport: true,
    });
    const first = parse(
      Wp13CraftSupportResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/craft/support',
        headers: supporter.headers,
        payload: { targetPlayerId: target.playerId, matchType: 1, requestId: 'craft-req-1' },
      }),
    );
    expect(first.operate).toBe('OK');
    expect(first.support).toMatchObject({
      targetPlayerId: target.playerId,
      targetName: expect.any(String),
      matchType: 1,
      craftType: 1,
      turn: 0,
      moneyBonus: 20000,
      diamondBonus: 10,
      bonusRate: 2,
    });
    expect(first.state.mySupports).toHaveLength(1);
    expect(first.state.supportRank).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          matchType: 1,
          rank: 1,
          playerId: target.playerId,
          totalBonus: 20000,
          bonusRate: 2,
          supportCount: 1,
        }),
      ]),
    );
    const retried = parse(
      Wp13CraftSupportResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/craft/support',
        headers: supporter.headers,
        payload: { targetPlayerId: target.playerId, matchType: 1, requestId: 'craft-req-1' },
      }),
    );
    expect(retried.support.id).toBe(first.support.id);
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/craft/support',
      headers: supporter.headers,
      payload: { targetPlayerId: target.playerId, matchType: 1, requestId: 'craft-req-other' },
    });
    expect(duplicate.statusCode).toBe(409);
    const rows = await app.context.db.client.execute({
      sql: `SELECT COUNT(*) AS count FROM p9_wp13_craft_supports WHERE player_id = ?`,
      args: [supporter.playerId],
    });
    expect(Number((rows.rows[0] as { count?: number } | undefined)?.count ?? 0)).toBe(1);

    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_craft_contexts SET turn = 1, status = 6, round = 0
            WHERE season_key = ? AND match_type = 1`,
      args: [seasonKey],
    });
    const nextTurn = parse(
      Wp13CraftSupportResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/craft/support',
        headers: supporter.headers,
        payload: { targetPlayerId: target.playerId, matchType: 1, requestId: 'craft-req-2' },
      }),
    );
    expect(nextTurn.support).toMatchObject({ turn: 1, craftType: 1, moneyBonus: 30000 });

    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_craft_contexts SET turn = 2, status = 12, round = 0
            WHERE season_key = ? AND match_type = 1`,
      args: [seasonKey],
    });
    const tactic = parse(
      Wp13CraftSupportResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/craft/support',
        headers: supporter.headers,
        payload: { targetPlayerId: target.playerId, matchType: 1, requestId: 'craft-req-3' },
      }),
    );
    expect(tactic.support).toMatchObject({ turn: 2, craftType: 2, moneyBonus: 40000 });

    const world = parse(
      Wp13CraftSupportResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/craft/support',
        headers: supporter.headers,
        payload: { targetPlayerId: target.playerId, matchType: 3, requestId: 'craft-req-world' },
      }),
    );
    expect(world.support).toMatchObject({
      matchType: 3,
      craftType: 3,
      turn: 0,
      moneyBonus: 40000,
      diamondBonus: 40,
      bonusRate: 4,
    });
    expect(world.state.supportRank?.find((entry) => entry.matchType === 3)?.totalBonus).toBe(
      40000,
    );

    const upper = await createGuest(50);
    const highLevelBonus = parse(
      Wp13CraftSupportResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/craft/support',
        headers: upper.headers,
        payload: { targetPlayerId: target.playerId, matchType: 1, requestId: 'craft-req-upper' },
      }),
    );
    expect(highLevelBonus.support).toMatchObject({
      turn: 2,
      craftType: 2,
      moneyBonus: 50000,
      bonusRate: 5,
    });
    expect(highLevelBonus.state.supportRank?.find((entry) => entry.matchType === 1)).toMatchObject({
      playerId: target.playerId,
      totalBonus: 20000 + 30000 + 40000 + 50000,
      supportCount: 4,
    });
    const diamondRows = await app.context.db.client.execute({
      sql: `SELECT COUNT(*) AS count FROM wp7_player_currencies
            WHERE player_id = ? AND currency = 'diamond' AND amount > 0`,
      args: [supporter.playerId],
    });
    expect(Number((diamondRows.rows[0] as { count?: number } | undefined)?.count ?? 0)).toBe(0);
  });

  it('争霸赛报名校验等级与原版阶段，保存阵容刷新战力快照', async () => {
    const underLevel = await createGuest(39);
    const lowLevel = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/craft/sign',
      headers: underLevel.headers,
      payload: { matchType: 1, requestId: 'craft-sign-low' },
    });
    expect(lowLevel.statusCode).toBe(400);
    expect(lowLevel.body).toContain('40');

    const player = await createGuest(40);
    const unsignedSave = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/craft/legion',
      headers: player.headers,
      payload: { matchType: 1 },
    });
    expect(unsignedSave.statusCode).toBe(400);

    const initial = parse(
      Wp13CraftStateResponseSchema,
      await app.inject({
        method: 'GET',
        url: '/api/v1/wp13/craft/state',
        headers: player.headers,
      }),
    );
    const seasonKey = initial.seasonKey!;
    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_craft_contexts SET status = 6, turn = 0, round = 0
            WHERE season_key = ? AND match_type = 1`,
      args: [seasonKey],
    });
    const closedSign = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/craft/sign',
      headers: player.headers,
      payload: { matchType: 1, requestId: 'craft-sign-closed' },
    });
    expect(closedSign.statusCode).toBe(400);

    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_craft_contexts SET status = 2, turn = 0, round = 0
            WHERE season_key = ? AND match_type = 1`,
      args: [seasonKey],
    });
    const signed = parse(
      Wp13CraftSignupResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/craft/sign',
        headers: player.headers,
        payload: { matchType: 1, requestId: 'craft-sign-1' },
      }),
    );
    expect(signed).toMatchObject({ operate: 'OK', signed: true, seasonKey });
    expect(signed.signup.matchType).toBe(1);
    expect(signed.signup.generalCount).toBeGreaterThanOrEqual(1);
    expect(signed.signup.formation).toHaveLength(signed.signup.generalCount);
    expect(signed.signup.battleScore).toBeGreaterThan(0);
    expect(signed.signup.battleInitiative).toBeGreaterThan(0);
    expect(signed.signup.signedAt).toBeGreaterThan(0);
    expect(signed.signup.legionAt).not.toBeNull();
    expect(signed.state.signups?.find((entry) => entry.matchType === 1)).toEqual(signed.signup);

    const replayed = parse(
      Wp13CraftSignupResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/craft/sign',
        headers: player.headers,
        payload: { matchType: 1, requestId: 'craft-sign-1' },
      }),
    );
    expect(replayed.signup).toEqual(signed.signup);
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/craft/sign',
      headers: player.headers,
      payload: { matchType: 1, requestId: 'craft-sign-other' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(replayed.state.signups).toHaveLength(1);

    const keepHero = signed.signup.formation[0]!.heroId;
    await app.context.db.client.execute({
      sql: `UPDATE player_formations
            SET slot0 = ?, slot1 = NULL, slot2 = NULL, slot3 = NULL, slot4 = NULL,
                slot5 = NULL, slot6 = NULL, slot7 = NULL, slot8 = NULL
            WHERE player_id = ?`,
      args: [keepHero, player.playerId],
    });
    const saved = parse(
      Wp13CraftLegionSaveResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/craft/legion',
        headers: player.headers,
        payload: { matchType: 1 },
      }),
    );
    expect(saved).toMatchObject({ operate: 'OK', saved: true, seasonKey });
    expect(saved.signup.generalCount).toBe(1);
    expect(saved.signup.formation).toEqual([{ slot: 0, heroId: keepHero }]);
    expect(saved.signup.battleInitiative).toBeLessThanOrEqual(signed.signup.battleInitiative);
    expect(saved.state.signups?.find((entry) => entry.matchType === 1)).toEqual(saved.signup);
    const rowCount = await app.context.db.client.execute({
      sql: `SELECT COUNT(*) AS count FROM p9_wp13_craft_signups
            WHERE season_key = ? AND match_type = 1 AND player_id = ?`,
      args: [seasonKey, player.playerId],
    });
    expect(Number((rowCount.rows[0] as { count?: number } | undefined)?.count ?? 0)).toBe(1);
  });
});
