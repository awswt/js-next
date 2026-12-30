import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  ChatChannelsResponseSchema,
  ChatMessagesResponseSchema,
  ChatSendResponseSchema,
  EventClaimResponseSchema,
  EventDrawResultSchema,
  EventStateResponseSchema,
  FriendLotteryChestOpenResponseSchema,
  FriendLotteryDrawResponseSchema,
  FriendLotteryStateResponseSchema,
  SocialFlowerResponseSchema,
  SocialFriendsResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { recordPlayerConsume } from '../services/p97-monetization-events.js';

const TEST_JWT_SECRET = 'p9-wp14b-social-events-e2e-secret-0123456789';

interface TestEnv {
  app: FastifyInstance;
  getNow: () => number;
  setNow: (ms: number) => void;
}

const openApps: FastifyInstance[] = [];

async function createTestApp(initialNow = Date.UTC(2026, 11, 22, 8, 0, 0)): Promise<TestEnv> {
  let currentNow = initialNow;
  let seed = 100;
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => currentNow,
    seedGenerator: () => {
      seed += 1;
      return seed;
    },
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
  openApps.push(app);
  return {
    app,
    getNow: () => currentNow,
    setNow: (ms: number) => {
      currentNow = ms;
    },
  };
}

afterEach(async () => {
  while (openApps.length > 0) {
    const app = openApps.pop();
    if (app) await app.close();
  }
});

async function createGuest(app: FastifyInstance): Promise<{ token: string; playerId: string }> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode, res.body).toBe(201);
  const parsed = AuthResponseSchema.parse(res.json());
  return { token: parsed.token, playerId: parsed.playerId };
}

function headers(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

async function execute(
  app: FastifyInstance,
  sql: string,
  args: Array<string | number | null> = [],
): Promise<void> {
  await app.context.db.client.execute({ sql, args });
}

async function makeFriends(
  app: FastifyInstance,
  a: { token: string; playerId: string },
  b: { token: string; playerId: string },
): Promise<void> {
  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/social/friends/follow',
      headers: headers(from.token),
      payload: { targetPlayerId: to.playerId },
    });
    expect(res.statusCode, res.body).toBe(200);
  }
}

describe('WP14B 好友、送花与友情抽奖 E2E', () => {
  it('关注/粉丝/好友/黑名单闭环，送花 1/9/99 声望与飘屏发奖，黑名单拒绝互动', async () => {
    const { app } = await createTestApp();
    const a = await createGuest(app);
    const b = await createGuest(app);

    const follow = await app.inject({
      method: 'POST',
      url: '/api/v1/social/friends/follow',
      headers: headers(a.token),
      payload: { targetPlayerId: b.playerId },
    });
    expect(follow.statusCode).toBe(200);
    expect(follow.json().target).toMatchObject({ following: true, friend: false });

    await makeFriends(app, a, b);
    const socialA = SocialFriendsResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/social/friends',
          headers: headers(a.token),
        })
      ).json(),
    );
    expect(socialA.friends.map((item) => item.playerId)).toContain(b.playerId);

    const flowerRes = await app.inject({
      method: 'POST',
      url: '/api/v1/social/gifts/flower',
      headers: headers(a.token),
      payload: { targetPlayerId: b.playerId, count: 9 },
    });
    expect(flowerRes.statusCode, flowerRes.body).toBe(200);
    const flower = SocialFlowerResponseSchema.parse(flowerRes.json());
    expect(flower.reputationGained).toBe(10);
    expect(flower.friendshipGained).toBe(10);
    expect(flower.broadcast.message).toContain('9');
    expect(flower.targetProfile.reputation).toBe(10);
    expect(flower.playerState.player.friendship).toBeLessThanOrEqual(50);
    const canonicalReputation = await app.context.db.client.execute({
      sql: 'SELECT reputation FROM player_reputation WHERE player_id = ?',
      args: [b.playerId],
    });
    expect(Number(canonicalReputation.rows[0]?.reputation)).toBe(10);
    const legacyProfile = await app.context.db.client.execute({
      sql: 'SELECT reputation FROM p9_wp14b_social_profiles WHERE player_id = ?',
      args: [b.playerId],
    });
    expect(Number(legacyProfile.rows[0]?.reputation)).toBe(0);

    const visit = await app.inject({
      method: 'POST',
      url: '/api/v1/social/visits',
      headers: headers(a.token),
      payload: { targetPlayerId: b.playerId },
    });
    expect(visit.statusCode, visit.body).toBe(200);
    expect(visit.json().friendExpGained).toBe(10);
    const repeatVisit = await app.inject({
      method: 'POST',
      url: '/api/v1/social/visits',
      headers: headers(a.token),
      payload: { targetPlayerId: b.playerId },
    });
    expect(repeatVisit.statusCode).toBe(409);

    const assist = await app.inject({
      method: 'POST',
      url: '/api/v1/social/assist',
      headers: headers(a.token),
      payload: { targetPlayerId: b.playerId, kind: 'DEMON' },
    });
    expect(assist.statusCode, assist.body).toBe(200);
    expect(assist.json().assistsToday).toBe(1);
    const socialB = SocialFriendsResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/social/friends',
          headers: headers(b.token),
        })
      ).json(),
    );
    expect(socialB.daily.assistsReceived).toBe(1);
    expect(socialB.daily.assists).toBe(0);
    const assistEvent = socialB.events.find((event) => event.id === 8);
    expect(assistEvent).toBeDefined();
    expect(assistEvent?.eventDesc).toContain('协助你击败了魔头军团');
    expect(assistEvent?.message).toContain(socialA.self.name);
    expect(assistEvent?.message).toContain(socialB.self.name);

    const stamina = await app.inject({
      method: 'POST',
      url: '/api/v1/social/gifts/stamina',
      headers: headers(a.token),
      payload: { targetPlayerId: b.playerId },
    });
    expect(stamina.statusCode, stamina.body).toBe(200);
    expect(stamina.json().staminaGained).toBeGreaterThanOrEqual(0);

    const block = await app.inject({
      method: 'POST',
      url: '/api/v1/social/friends/block',
      headers: headers(a.token),
      payload: { targetPlayerId: b.playerId },
    });
    expect(block.statusCode).toBe(200);
    expect(block.json().target).toMatchObject({ blocked: true, friend: false });
    const blockedFlower = await app.inject({
      method: 'POST',
      url: '/api/v1/social/gifts/flower',
      headers: headers(a.token),
      payload: { targetPlayerId: b.playerId, count: 1 },
    });
    expect(blockedFlower.statusCode).toBe(403);
    expect(blockedFlower.json().code).toBe('FORBIDDEN');

    const unblock = await app.inject({
      method: 'POST',
      url: '/api/v1/social/friends/unblock',
      headers: headers(a.token),
      payload: { targetPlayerId: b.playerId },
    });
    expect(unblock.statusCode).toBe(200);
    expect(unblock.json().target.blocked).toBe(false);

    const invalidFlower = await app.inject({
      method: 'POST',
      url: '/api/v1/social/gifts/flower',
      headers: headers(a.token),
      payload: { targetPlayerId: b.playerId, count: 2 },
    });
    expect(invalidFlower.statusCode).toBe(400);
  });

  it('友情点上限 50、友情抽奖消耗/每日防重与失败不落账', async () => {
    const { app } = await createTestApp();
    const guest = await createGuest(app);
    await execute(app, 'UPDATE players SET friendship = 10 WHERE id = ?', [guest.playerId]);
    const initial = FriendLotteryStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/social/friend-lottery',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(initial.friendship).toBe(10);
    expect(initial.drawsAvailable).toBe(1);
    expect(initial.chestLevel).toBe(1);
    expect(initial.chestNeed).toBe(10);
    expect(initial.nextChestNeed).toBe(11);
    expect(initial.chestTiers).toHaveLength(41);
    expect(initial.chestTiers[0]).toEqual({
      level: 1,
      friendNeed: 10,
      weights: [100, 0, 0, 0, 0],
    });

    await execute(app, 'UPDATE players SET friendship = 50 WHERE id = ?', [guest.playerId]);
    const atCap = FriendLotteryStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/social/friend-lottery',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(atCap.chestLevel).toBe(41);
    expect(atCap.chestNeed).toBe(50);
    expect(atCap.nextChestNeed).toBeNull();
    expect(atCap.chestTiers[40]).toEqual({
      level: 41,
      friendNeed: 50,
      weights: [0, 35, 36, 14, 15],
    });

    const tooExpensive = await app.inject({
      method: 'POST',
      url: '/api/v1/social/friend-lottery/draw',
      headers: headers(guest.token),
      payload: { count: 10 },
    });
    expect(tooExpensive.statusCode).toBe(400);
    expect(tooExpensive.json().code).toBe('INSUFFICIENT_RESOURCES');
    const claimsAfterFailure = (
      await app.context.db.client.execute({
        sql: "SELECT COUNT(*) AS count FROM p9_wp14b_event_claims WHERE player_id = ? AND event_key = 'friend-lottery'",
        args: [guest.playerId],
      })
    ).rows[0] as unknown as { count: number };
    expect(Number(claimsAfterFailure.count)).toBe(0);

    const draw = await app.inject({
      method: 'POST',
      url: '/api/v1/social/friend-lottery/draw',
      headers: headers(guest.token),
      payload: { count: 1 },
    });
    expect(draw.statusCode, draw.body).toBe(200);
    const parsed = FriendLotteryDrawResponseSchema.parse(draw.json());
    expect(parsed.cost).toBe(10);
    expect(parsed.results).toHaveLength(1);
    expect(parsed.friendExpGained).toBe(25);
    expect(parsed.profile.friendExp).toBe(25);
    expect(parsed.profile.friendship).toBe(40);
  });

  it('友情宝箱消耗当前档位友情点，按原版权重开箱并真实入账、落账与防重', async () => {
    const { app } = await createTestApp();
    const guest = await createGuest(app);

    await execute(app, 'UPDATE players SET friendship = 0 WHERE id = ?', [guest.playerId]);
    const unaffordable = await app.inject({
      method: 'POST',
      url: '/api/v1/social/friend-lottery/chest-open',
      headers: headers(guest.token),
      payload: {},
    });
    expect(unaffordable.statusCode).toBe(400);
    expect(unaffordable.json().code).toBe('INSUFFICIENT_RESOURCES');
    const claimsAfterFailure = (
      await app.context.db.client.execute({
        sql: "SELECT COUNT(*) AS count FROM p9_wp14b_event_claims WHERE player_id = ? AND event_key = 'friend-chest'",
        args: [guest.playerId],
      })
    ).rows[0] as unknown as { count: number };
    expect(Number(claimsAfterFailure.count)).toBe(0);

    await execute(app, 'UPDATE players SET friendship = 50 WHERE id = ?', [guest.playerId]);
    const opened = await app.inject({
      method: 'POST',
      url: '/api/v1/social/friend-lottery/chest-open',
      headers: headers(guest.token),
      payload: {},
    });
    expect(opened.statusCode, opened.body).toBe(200);
    const chest = FriendLotteryChestOpenResponseSchema.parse(opened.json());
    expect(chest).toMatchObject({
      opened: true,
      tierId: 41,
      cost: 50,
      poolLevel: 2,
      result: {
        itemId: 49,
        level: 2,
        quality: 4,
        treasureType: 134,
        amount: 240,
      },
    });
    expect(chest.result.rewards).toEqual([
      {
        type: 'CURRENCY',
        currencyId: 'spirit_training_material_advanced',
        currencyLabel: '高阶灵兽材料',
        amount: 240,
      },
    ]);
    expect(chest.profile.friendship).toBe(0);
    expect(chest.profile.friendChestLevel).toBe(1);

    const currency = (
      await app.context.db.client.execute({
        sql: "SELECT amount FROM wp7_player_currencies WHERE player_id = ? AND currency = 'spirit_training_material_advanced'",
        args: [guest.playerId],
      })
    ).rows[0] as unknown as { amount: number };
    expect(Number(currency.amount)).toBe(240);

    const claimRows = (
      await app.context.db.client.execute({
        sql: "SELECT slot_key, source_table, raw_rewards_json, applied_rewards_json FROM p9_wp14b_event_claims WHERE player_id = ? AND event_key = 'friend-chest' ORDER BY id",
        args: [guest.playerId],
      })
    ).rows as unknown as Array<{
      slot_key: string;
      source_table: string;
      raw_rewards_json: string;
      applied_rewards_json: string;
    }>;
    expect(claimRows).toHaveLength(1);
    expect(claimRows[0]).toMatchObject({
      slot_key: 'open:1',
      source_table: 'friend_lottery_chest_amounts',
    });
    expect(JSON.parse(claimRows[0]!.applied_rewards_json)).toEqual(chest.result.rewards);

    const ledgerRows = (
      await app.context.db.client.execute({
        sql: "SELECT claim_key, source_key, raw_rewards_json, applied_rewards_json, friend_exp_delta FROM p9_wp14b_reward_ledger WHERE player_id = ? AND source_key = 'friend-lottery-chest'",
        args: [guest.playerId],
      })
    ).rows as unknown as Array<{
      claim_key: string;
      source_key: string;
      raw_rewards_json: string;
      applied_rewards_json: string;
      friend_exp_delta: number;
    }>;
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]).toMatchObject({
      claim_key: 'friend-chest:2026-12-22:1',
      source_key: 'friend-lottery-chest',
      friend_exp_delta: 0,
    });
    expect(JSON.parse(ledgerRows[0]!.applied_rewards_json)).toEqual(chest.result.rewards);

    const secondOpen = await app.inject({
      method: 'POST',
      url: '/api/v1/social/friend-lottery/chest-open',
      headers: headers(guest.token),
      payload: {},
    });
    expect(secondOpen.statusCode).toBe(400);
    expect(secondOpen.json().code).toBe('INSUFFICIENT_RESOURCES');
    const claimsAfterSecond = (
      await app.context.db.client.execute({
        sql: "SELECT COUNT(*) AS count FROM p9_wp14b_event_claims WHERE player_id = ? AND event_key = 'friend-chest'",
        args: [guest.playerId],
      })
    ).rows[0] as unknown as { count: number };
    expect(Number(claimsAfterSecond.count)).toBe(1);

    await execute(app, 'UPDATE players SET friendship = 10 WHERE id = ?', [guest.playerId]);
    const lowTier = await app.inject({
      method: 'POST',
      url: '/api/v1/social/friend-lottery/chest-open',
      headers: headers(guest.token),
      payload: {},
    });
    expect(lowTier.statusCode, lowTier.body).toBe(200);
    const lowChest = FriendLotteryChestOpenResponseSchema.parse(lowTier.json());
    expect(lowChest).toMatchObject({
      opened: true,
      tierId: 1,
      cost: 10,
      poolLevel: 1,
      result: { level: 1 },
    });
    expect(lowChest.profile.friendship).toBe(0);
    const claimRowsAfterSecond = (
      await app.context.db.client.execute({
        sql: "SELECT slot_key FROM p9_wp14b_event_claims WHERE player_id = ? AND event_key = 'friend-chest' ORDER BY id",
        args: [guest.playerId],
      })
    ).rows as unknown as Array<{ slot_key: string }>;
    expect(claimRowsAfterSecond.map((row) => row.slot_key)).toEqual(['open:1', 'open:2']);
    const ledgerAfterSecond = (
      await app.context.db.client.execute({
        sql: "SELECT COUNT(*) AS count FROM p9_wp14b_reward_ledger WHERE player_id = ? AND source_key = 'friend-lottery-chest'",
        args: [guest.playerId],
      })
    ).rows[0] as unknown as { count: number };
    expect(Number(ledgerAfterSecond.count)).toBe(2);
  });
});

describe('WP14B 聊天、私聊、表情码与黑名单 E2E', () => {
  it('频道/表情码读取，世界与好友消息落库，黑名单拒绝且举报留痕', async () => {
    const { app, getNow, setNow } = await createTestApp();
    const a = await createGuest(app);
    const b = await createGuest(app);

    const channelsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/chat/channels',
      headers: headers(a.token),
    });
    expect(channelsRes.statusCode, channelsRes.body).toBe(200);
    const channels = ChatChannelsResponseSchema.parse(channelsRes.json());
    expect(channels.channels.map((entry) => entry.key)).toEqual([
      'system',
      'world',
      'friend',
      'private',
    ]);
    expect(channels.emotes).toHaveLength(24);
    expect(channels.emotes.find((emote) => emote.id === 2)?.label).toBe('亲亲');

    const world = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/messages',
      headers: headers(a.token),
      payload: { channel: 'world', content: '世界频道测试', emoteId: 2 },
    });
    expect(world.statusCode, world.body).toBe(200);
    const worldBody = ChatSendResponseSchema.parse(world.json());
    expect(worldBody.message.content).toContain('[emote:2]');
    expect(worldBody.message.emoteIds).toEqual([2]);

    const history = ChatMessagesResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/chat/messages?channel=world&limit=10',
          headers: headers(a.token),
        })
      ).json(),
    );
    expect(history.messages.some((message) => message.content.includes('[emote:2]'))).toBe(true);
    setNow(getNow() + 2_000);

    const friendBefore = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/messages',
      headers: headers(a.token),
      payload: { channel: 'friend', targetPlayerId: b.playerId, content: '你好' },
    });
    expect(friendBefore.statusCode).toBe(403);

    await makeFriends(app, a, b);
    const invalidEmote = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/messages',
      headers: headers(a.token),
      payload: { channel: 'friend', targetPlayerId: b.playerId, content: '[emote:999]' },
    });
    expect(invalidEmote.statusCode).toBe(400);

    const friendMsg = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/messages',
      headers: headers(a.token),
      payload: { channel: 'friend', targetPlayerId: b.playerId, content: '好友私聊', emoteId: 48 },
    });
    expect(friendMsg.statusCode, friendMsg.body).toBe(200);
    const friendSend = ChatSendResponseSchema.parse(friendMsg.json());
    expect(friendSend.message.targetPlayerId).toBe(b.playerId);
    expect(friendSend.message.emoteIds).toEqual([48]);

    const friendList = ChatMessagesResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/chat/messages?channel=friend&targetPlayerId=${a.playerId}`,
          headers: headers(b.token),
        })
      ).json(),
    );
    expect(friendList.messages.some((message) => message.content === '好友私聊 [emote:48]')).toBe(
      true,
    );

    const report = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/report',
      headers: headers(b.token),
      payload: {
        targetPlayerId: a.playerId,
        messageId: friendSend.message.id,
        reason: '测试举报记录',
      },
    });
    expect(report.statusCode, report.body).toBe(200);
    expect(report.json()).toMatchObject({ status: 'RECORDED' });

    await app.inject({
      method: 'POST',
      url: '/api/v1/social/friends/block',
      headers: headers(a.token),
      payload: { targetPlayerId: b.playerId },
    });
    const blockedRead = await app.inject({
      method: 'GET',
      url: `/api/v1/chat/messages?channel=friend&targetPlayerId=${a.playerId}`,
      headers: headers(b.token),
    });
    expect(blockedRead.statusCode).toBe(403);
  });
});

describe('WP14B 非商业活动、时间窗、防重与服务端排行 E2E', () => {
  it('新手目标/兑换/等级/神将/强化教学与累计登录阶段均由服务端状态结算', async () => {
    const start = Date.UTC(2026, 11, 22, 8, 0, 0);
    const { app } = await createTestApp(start);
    const guest = await createGuest(app);
    await execute(app, 'UPDATE players SET created_at = ?, level = 20 WHERE id = ?', [
      start - 14 * 86_400_000,
      guest.playerId,
    ]);
    const cases: Array<{ path: string; body: Record<string, unknown>; expected: string }> = [
      { path: '/api/v1/events/newbie/days/claim', body: { day: 1 }, expected: 'GOLD' },
      { path: '/api/v1/events/newbie/exchange/claim', body: { id: 1 }, expected: 'PLAYER_EXP' },
      { path: '/api/v1/events/newbie/levelup/claim', body: { id: 10 }, expected: 'GOLD' },
      { path: '/api/v1/events/newbie/general/claim', body: { id: 1 }, expected: 'PLAYER_EXP' },
      { path: '/api/v1/events/newbie/enchant/claim', body: {}, expected: 'PLAYER_EXP' },
      { path: '/api/v1/events/everyday-login/claim', body: { id: 51 }, expected: 'PLAYER_EXP' },
    ];
    for (const entry of cases) {
      const res = await app.inject({
        method: 'POST',
        url: entry.path,
        headers: headers(guest.token),
        payload: entry.body,
      });
      expect(res.statusCode, `${entry.path} ${res.body}`).toBe(200);
      const parsed = EventClaimResponseSchema.parse(res.json());
      expect(parsed.rawRewards.length, entry.path).toBeGreaterThan(0);
    }
    const dup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/newbie/enchant/claim',
      headers: headers(guest.token),
      payload: {},
    });
    expect(dup.statusCode).toBe(409);
    const lockedDay = await app.inject({
      method: 'POST',
      url: '/api/v1/events/newbie/days/claim',
      headers: headers(guest.token),
      payload: { day: 2 },
    });
    expect(lockedDay.statusCode).toBe(200);
  });

  it('七日登录/累计登录/等级/在线/在线抽奖/周末抽奖按服务端时间与唯一键防重', async () => {
    const start = Date.UTC(2026, 11, 22, 8, 0, 0);
    const { app, getNow, setNow } = await createTestApp(start);
    const guest = await createGuest(app);
    await execute(app, 'UPDATE players SET created_at = ?, level = 20 WHERE id = ?', [
      start - 3 * 86_400_000,
      guest.playerId,
    ]);

    const sevenDay1 = await app.inject({
      method: 'POST',
      url: '/api/v1/events/seven-days/claim',
      headers: headers(guest.token),
      payload: { day: 1, variant: 'STANDARD' },
    });
    expect(sevenDay1.statusCode, sevenDay1.body).toBe(200);
    const sevenClaim = EventClaimResponseSchema.parse(sevenDay1.json());
    expect(sevenClaim.rawRewards.some((reward) => reward.treasureType === 8)).toBe(true);
    const sevenDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/seven-days/claim',
      headers: headers(guest.token),
      payload: { day: 1, variant: 'STANDARD' },
    });
    expect(sevenDup.statusCode).toBe(409);
    expect(sevenDup.json().code).toBe('EVENT_ALREADY_CLAIMED');
    const sevenGap = await app.inject({
      method: 'POST',
      url: '/api/v1/events/seven-days/claim',
      headers: headers(guest.token),
      payload: { day: 3, variant: 'STANDARD' },
    });
    expect(sevenGap.statusCode).toBe(400);

    const day1 = await app.inject({
      method: 'POST',
      url: '/api/v1/events/day/claim',
      headers: headers(guest.token),
      payload: { day: 1 },
    });
    expect(day1.statusCode, day1.body).toBe(200);
    expect(EventClaimResponseSchema.parse(day1.json()).rewards).toContainEqual({
      type: 'GOLD',
      amount: 40,
    });

    const level10 = await app.inject({
      method: 'POST',
      url: '/api/v1/events/level/claim',
      headers: headers(guest.token),
      payload: { level: 10 },
    });
    expect(level10.statusCode, level10.body).toBe(200);
    expect(EventClaimResponseSchema.parse(level10.json()).rewards).toContainEqual({
      type: 'COPPER',
      amount: 40000,
    });
    const level35 = await app.inject({
      method: 'POST',
      url: '/api/v1/events/level/claim',
      headers: headers(guest.token),
      payload: { level: 102 },
    });
    expect(level35.statusCode).toBe(400);

    // First state read initializes the online counter, then the server clock advances 11 minutes.
    const state0 = EventStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(state0.offers.length).toBeGreaterThan(10);
    setNow(getNow() + 11 * 60_000);
    const state1 = EventStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(state1.profile.onlineSecondsToday).toBe(660);

    const online1 = await app.inject({
      method: 'POST',
      url: '/api/v1/events/online/claim',
      headers: headers(guest.token),
      payload: { templateId: 1 },
    });
    expect(online1.statusCode, online1.body).toBe(200);
    const onlineDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/online/claim',
      headers: headers(guest.token),
      payload: { templateId: 1 },
    });
    expect(onlineDup.statusCode).toBe(409);

    setNow(getNow() + 6 * 60_000);
    const onlineLottery = await app.inject({
      method: 'POST',
      url: '/api/v1/events/online-lottery/draw',
      headers: headers(guest.token),
      payload: {},
    });
    expect(onlineLottery.statusCode, onlineLottery.body).toBe(200);
    const drawResult = EventDrawResultSchema.parse(onlineLottery.json());
    expect(drawResult.result.id).toBeGreaterThan(0);
    const onlineLotteryDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/online-lottery/draw',
      headers: headers(guest.token),
      payload: {},
    });
    expect(onlineLotteryDup.statusCode).toBe(409);

    // 2026-12-26 is Saturday; 2026-12-28 is Monday.
    setNow(Date.UTC(2026, 11, 26, 12, 0, 0));
    const weekend = await app.inject({
      method: 'POST',
      url: '/api/v1/events/weekend-lottery/draw',
      headers: headers(guest.token),
      payload: {},
    });
    expect(weekend.statusCode, weekend.body).toBe(200);
    expect(EventDrawResultSchema.parse(weekend.json()).result.weight).toBeGreaterThan(0);
    const weekendDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/weekend-lottery/draw',
      headers: headers(guest.token),
      payload: {},
    });
    expect(weekendDup.statusCode).toBe(409);
    setNow(Date.UTC(2026, 11, 28, 12, 0, 0));
    const weekday = await app.inject({
      method: 'POST',
      url: '/api/v1/events/weekend-lottery/draw',
      headers: headers(guest.token),
      payload: {},
    });
    expect(weekday.statusCode).toBe(400);
    expect(weekday.json().code).toBe('EVENT_EXPIRED');
  });

  it('回归/新年签到/注册/累计签到/错过窗口拒绝与幂等领取', async () => {
    const start = Date.UTC(2026, 11, 21, 8, 0, 0);
    const { app, getNow, setNow } = await createTestApp(start);
    const guest = await createGuest(app);
    await execute(
      app,
      'UPDATE players SET created_at = ?, level = 20, checkin_streak = 2, last_checkin_date = ? WHERE id = ?',
      [start - 8 * 86_400_000, '2026-12-21', guest.playerId],
    );
    await execute(
      app,
      'UPDATE users SET last_login_at = ? WHERE id = (SELECT user_id FROM players WHERE id = ?)',
      [start - 8 * 86_400_000, guest.playerId],
    );

    const returnRes = await app.inject({
      method: 'POST',
      url: '/api/v1/events/return/claim',
      headers: headers(guest.token),
      payload: { level: 10 },
    });
    expect(returnRes.statusCode, returnRes.body).toBe(200);
    const returnDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/return/claim',
      headers: headers(guest.token),
      payload: { level: 10 },
    });
    expect(returnDup.statusCode).toBe(409);
    const newYearReturn = await app.inject({
      method: 'POST',
      url: '/api/v1/events/newyear-return/claim',
      headers: headers(guest.token),
      payload: { id: 2 },
    });
    expect(newYearReturn.statusCode, newYearReturn.body).toBe(200);
    const newYearReturnDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/newyear-return/claim',
      headers: headers(guest.token),
      payload: { id: 2 },
    });
    expect(newYearReturnDup.statusCode).toBe(409);

    const newYear1 = await app.inject({
      method: 'POST',
      url: '/api/v1/events/newyear-checkin/claim',
      headers: headers(guest.token),
      payload: { rank: 1 },
    });
    expect(newYear1.statusCode, newYear1.body).toBe(200);
    const newYear2 = await app.inject({
      method: 'POST',
      url: '/api/v1/events/newyear-checkin/claim',
      headers: headers(guest.token),
      payload: { rank: 2 },
    });
    expect(newYear2.statusCode, newYear2.body).toBe(200);
    const newYear3 = await app.inject({
      method: 'POST',
      url: '/api/v1/events/newyear-checkin/claim',
      headers: headers(guest.token),
      payload: { rank: 3 },
    });
    expect(newYear3.statusCode).toBe(400);

    const checkinOnce = await app.inject({
      method: 'POST',
      url: '/api/v1/events/checkin/claim',
      headers: headers(guest.token),
      payload: { track: 'ONCE', day: 2 },
    });
    expect(checkinOnce.statusCode, checkinOnce.body).toBe(200);
    expect(EventClaimResponseSchema.parse(checkinOnce.json()).rewards).toContainEqual({
      type: 'PLAYER_EXP',
      amount: 20000,
    });
    const checkinDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/checkin/claim',
      headers: headers(guest.token),
      payload: { track: 'ONCE', day: 2 },
    });
    expect(checkinDup.statusCode).toBe(409);
    const checkinLocked = await app.inject({
      method: 'POST',
      url: '/api/v1/events/checkin/claim',
      headers: headers(guest.token),
      payload: { track: 'ONCE', day: 4 },
    });
    expect(checkinLocked.statusCode).toBe(400);

    // Account age 1 day => elapsed day 2, active register row id=2.
    await execute(app, 'UPDATE players SET created_at = ? WHERE id = ?', [
      start - 86_400_000,
      guest.playerId,
    ]);
    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/events/register/claim',
      headers: headers(guest.token),
      payload: { track: 'STANDARD', awardId: 2 },
    });
    expect(register.statusCode, register.body).toBe(200);
    const registerDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/register/claim',
      headers: headers(guest.token),
      payload: { track: 'STANDARD', awardId: 2 },
    });
    expect(registerDup.statusCode).toBe(409);

    setNow(Date.UTC(2026, 11, 19, 8, 0, 0));
    const newYearClosed = await app.inject({
      method: 'POST',
      url: '/api/v1/events/newyear-checkin/claim',
      headers: headers(guest.token),
      payload: { rank: 1 },
    });
    expect(newYearClosed.statusCode).toBe(400);
    expect(newYearClosed.json().code).toBe('EVENT_EXPIRED');
    setNow(getNow() + 5 * 86_400_000);
    const registerExpired = await app.inject({
      method: 'POST',
      url: '/api/v1/events/register/claim',
      headers: headers(guest.token),
      payload: { track: 'STANDARD', awardId: 2 },
    });
    expect(registerExpired.statusCode).toBe(400);
    expect(registerExpired.json().code).toBe('EVENT_EXPIRED');
  });

  it('连续离线满 7 天才获得回归礼资格，注册时长与近期活跃不授予资格', async () => {
    const start = Date.UTC(2026, 11, 21, 8, 0, 0);
    const { app, setNow } = await createTestApp(start);
    const registered = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'return_offline_1', password: 'Return_42' },
    });
    expect(registered.statusCode, registered.body).toBe(201);
    const first = AuthResponseSchema.parse(registered.json());
    await execute(app, 'UPDATE players SET created_at = ?, level = 20 WHERE id = ?', [
      start - 8 * 86_400_000,
      first.playerId,
    ]);

    const ageOnly = await app.inject({
      method: 'POST',
      url: '/api/v1/events/return/claim',
      headers: headers(first.token),
      payload: { level: 10 },
    });
    expect(ageOnly.statusCode).toBe(400);
    expect(ageOnly.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(ageOnly.json().message).toContain('连续离线满 7 天');

    setNow(start + 6 * 86_400_000);
    const activeState = await app.inject({
      method: 'GET',
      url: '/api/v1/player/state',
      headers: headers(first.token),
    });
    expect(activeState.statusCode, activeState.body).toBe(200);
    const sixDays = await app.inject({
      method: 'POST',
      url: '/api/v1/events/return/claim',
      headers: headers(first.token),
      payload: { level: 10 },
    });
    expect(sixDays.statusCode).toBe(400);
    expect(sixDays.json().code).toBe('PREREQUISITE_NOT_MET');

    setNow(start + 8 * 86_400_000);
    const recentlyActive = await app.inject({
      method: 'POST',
      url: '/api/v1/events/return/claim',
      headers: headers(first.token),
      payload: { level: 10 },
    });
    expect(recentlyActive.statusCode).toBe(400);
    expect(recentlyActive.json().code).toBe('PREREQUISITE_NOT_MET');

    setNow(start + 15 * 86_400_000);
    const offlineLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'return_offline_1', password: 'Return_42' },
    });
    expect(offlineLogin.statusCode, offlineLogin.body).toBe(200);
    const returned = AuthResponseSchema.parse(offlineLogin.json());
    const claim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/return/claim',
      headers: headers(returned.token),
      payload: { level: 10 },
    });
    expect(claim.statusCode, claim.body).toBe(200);

    const markers = await app.context.db.client.execute({
      sql: `SELECT COUNT(*) AS count FROM p9_wp14b_event_claims
            WHERE player_id = ? AND event_key = 'return-gift-eligibility'`,
      args: [first.playerId],
    });
    expect(Number(markers.rows[0]?.count)).toBe(1);
    const relogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'return_offline_1', password: 'Return_42' },
    });
    expect(relogin.statusCode, relogin.body).toBe(200);
    const markersAfter = await app.context.db.client.execute({
      sql: `SELECT COUNT(*) AS count FROM p9_wp14b_event_claims
            WHERE player_id = ? AND event_key = 'return-gift-eligibility'`,
      args: [first.playerId],
    });
    expect(Number(markersAfter.rows[0]?.count)).toBe(1);
  });

  it('金币抽奖按累计元宝消费里程碑解锁、使用专用奖池且不额外扣除金币；每日排行按服务端榜单结算', async () => {
    const start = Date.UTC(2026, 11, 22, 8, 0, 0);
    const { app } = await createTestApp(start);
    const guest = await createGuest(app);
    await execute(app, 'UPDATE players SET level = 30, copper = 200000, gold = 100 WHERE id = ?', [
      guest.playerId,
    ]);

    const readGoldOffer = async () => {
      const stateRes = await app.inject({
        method: 'GET',
        url: '/api/v1/events/state',
        headers: headers(guest.token),
      });
      expect(stateRes.statusCode, stateRes.body).toBe(200);
      const state = EventStateResponseSchema.parse(stateRes.json());
      return state.offers.find((offer) => offer.eventKey === 'gold-lottery');
    };
    const drawGold = async () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/events/gold-lottery/draw',
        headers: headers(guest.token),
        payload: {},
      });
    const before = (
      await app.context.db.client.execute({
        sql: 'SELECT gold, copper FROM players WHERE id = ?',
        args: [guest.playerId],
      })
    ).rows[0] as unknown as { gold: number; copper: number };

    const zeroOffer = await readGoldOffer();
    expect(zeroOffer).toMatchObject({ claimable: false, claimed: false });
    expect(zeroOffer?.description).toContain('累计消费 0 元宝 · 已领取 0/0 次');
    expect(zeroOffer?.reason).toContain('50');
    const zeroDraw = await drawGold();
    expect(zeroDraw.statusCode, zeroDraw.body).toBe(400);
    expect(zeroDraw.json().code).toBe('PREREQUISITE_NOT_MET');

    await recordPlayerConsume(app.context, guest.playerId, {
      amount: 50,
      spendKind: 'gold',
      idempotencyKey: 'gold-lottery-consume-50',
    });
    const firstOffer = await readGoldOffer();
    expect(firstOffer).toMatchObject({
      claimable: true,
      claimed: false,
      slotKey: 'draw:1',
    });
    expect(firstOffer?.title).toContain('可领 1 次');
    expect(firstOffer?.description).toContain('累计消费 50 元宝 · 已领取 0/1 次');

    const goldDraw = await drawGold();
    expect(goldDraw.statusCode, goldDraw.body).toBe(200);
    const firstClaim = EventClaimResponseSchema.parse(goldDraw.json());
    expect(firstClaim).toMatchObject({
      eventKey: 'gold-lottery',
      periodKey: expect.stringMatching(/^account:/),
      slotKey: 'draw:1',
    });
    // ref: device/gold_consume_lotterys.json id=2 {idtreasure_type:6, param1:100, chance:125}（rng 首抽命中）
    expect(firstClaim.rawRewards).toEqual([
      expect.objectContaining({ treasureType: 6, amount: 100 }),
    ]);
    expect(firstClaim.rewards).toEqual([
      expect.objectContaining({ type: 'CURRENCY', currencyId: 'practice', amount: 100 }),
    ]);
    expect(firstClaim.message).toContain('金币抽奖第 1 次');
    const practiceRow = (
      await app.context.db.client.execute({
        sql: 'SELECT practice FROM player_main_hero_currencies WHERE player_id = ?',
        args: [guest.playerId],
      })
    ).rows[0] as unknown as { practice: number } | undefined;
    // ref: device/gold_consume_lotterys.json id=2 param1=100（首抽修为 +100，相对抽前初始值）
    // ref: INITIAL_MAIN_HERO_PRACTICE=200（apps/server/src/services/main-hero-talents.ts:30）+ device/gold_consume_lotterys.json id=2 param1=100（首抽修为 100）
    expect(Number(practiceRow?.practice ?? 0)).toBe(300);

    const exhaustedOffer = await readGoldOffer();
    expect(exhaustedOffer).toMatchObject({ claimable: false, claimed: true });
    expect(exhaustedOffer?.description).toContain('已领取 1/1 次 · 下一档还需 75 元宝');
    const tooEarly = await drawGold();
    expect(tooEarly.statusCode, tooEarly.body).toBe(400);
    expect(tooEarly.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(tooEarly.json().message).toContain('下一档还需 75 元宝');

    await recordPlayerConsume(app.context, guest.playerId, {
      amount: 75,
      spendKind: 'gold',
      idempotencyKey: 'gold-lottery-consume-125',
    });
    const secondOffer = await readGoldOffer();
    expect(secondOffer).toMatchObject({
      claimable: true,
      claimed: false,
      slotKey: 'draw:2',
    });
    expect(secondOffer?.description).toContain('累计消费 125 元宝 · 已领取 1/2 次');
    const secondDraw = await drawGold();
    expect(secondDraw.statusCode, secondDraw.body).toBe(200);
    const secondClaim = EventClaimResponseSchema.parse(secondDraw.json());
    expect(secondClaim).toMatchObject({ slotKey: 'draw:2' });
    // ref: device/gold_consume_lotterys.json id=6 {idtreasure_type:7, param1:10, chance:125}（rng 第 2 抽命中）
    expect(secondClaim.rawRewards).toEqual([
      expect.objectContaining({ treasureType: 7, amount: 10 }),
    ]);
    expect(secondClaim.message).toContain('金币抽奖第 2 次');

    await recordPlayerConsume(app.context, guest.playerId, {
      amount: 450,
      spendKind: 'gold',
      idempotencyKey: 'gold-lottery-consume-575',
    });
    const bulkOffer = await readGoldOffer();
    expect(bulkOffer).toMatchObject({ claimable: true, claimed: false });
    expect(bulkOffer?.title).toContain('可领 3 次');
    for (const slot of ['draw:3', 'draw:4', 'draw:5'] as const) {
      const bulkDraw = await drawGold();
      expect(bulkDraw.statusCode, bulkDraw.body).toBe(200);
      expect(EventClaimResponseSchema.parse(bulkDraw.json()).slotKey).toBe(slot);
    }
    const noMore = await drawGold();
    expect(noMore.statusCode, noMore.body).toBe(400);
    expect(noMore.json().code).toBe('PREREQUISITE_NOT_MET');
    expect((await readGoldOffer())?.description).toContain('已领取 5/5 次');

    const after = (
      await app.context.db.client.execute({
        sql: 'SELECT gold, copper FROM players WHERE id = ?',
        args: [guest.playerId],
      })
    ).rows[0] as unknown as { gold: number; copper: number };
    // ref: device/gold_consume_lotterys.json id=6 {idtreasure_type:7, param1:10}（5 抽序列中 treasureType 7 命中 1 次 → 元宝 +10；铜币 0 变动）
    expect(Number(after.gold)).toBe(Number(before.gold) + 10);
    expect(Number(after.copper)).toBe(Number(before.copper));
    const claims = await app.context.db.client.execute({
      sql: 'SELECT slot_key, source_table, period_key FROM p9_wp14b_event_claims WHERE player_id = ? AND event_key = ? ORDER BY slot_key',
      args: [guest.playerId, 'gold-lottery'],
    });
    expect(claims.rows).toHaveLength(5);
    expect(
      claims.rows.every(
        (row) =>
          row.source_table === 'gold_consume_lotterys' &&
          String(row.period_key).startsWith('account:'),
      ),
    ).toBe(true);
    expect(claims.rows.map((row) => row.slot_key)).toEqual([
      'draw:1',
      'draw:2',
      'draw:3',
      'draw:4',
      'draw:5',
    ]);
    const ledgers = await app.context.db.client.execute({
      sql: 'SELECT claim_key, source_key FROM p9_wp14b_reward_ledger WHERE player_id = ? AND source_key = ? ORDER BY claim_key',
      args: [guest.playerId, 'gold-lottery'],
    });
    expect(ledgers.rows).toHaveLength(5);
    expect(String(ledgers.rows[0]?.claim_key)).toContain(':draw:1');

    const ranking = await app.inject({
      method: 'POST',
      url: '/api/v1/events/daily-ranking/claim',
      headers: headers(guest.token),
      payload: { rankingType: 3 },
    });
    expect(ranking.statusCode, ranking.body).toBe(200);
    const rankClaim = EventClaimResponseSchema.parse(ranking.json());
    expect(rankClaim.reputationGained).toBe(50);
    expect(rankClaim.mailId).toBeGreaterThan(0);
    const mailRows = await app.context.db.client.execute({
      sql: 'SELECT title, rank, award FROM p9_wp14b_rank_mails WHERE player_id = ?',
      args: [guest.playerId],
    });
    expect(mailRows.rows).toHaveLength(1);
    expect(mailRows.rows[0]).toMatchObject({ rank: 1, award: 50 });
    const rankDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/daily-ranking/claim',
      headers: headers(guest.token),
      payload: { rankingType: 3 },
    });
    expect(rankDup.statusCode).toBe(409);
    const unavailableRank = await app.inject({
      method: 'POST',
      url: '/api/v1/events/daily-ranking/claim',
      headers: headers(guest.token),
      payload: { rankingType: 8 },
    });
    expect(unavailableRank.statusCode).toBe(400);
  });

  it('每日排行按玩家所在同盟的等级与声望计分，军团数据不再写死 0', async () => {
    const start = Date.UTC(2026, 11, 22, 8, 0, 0);
    const { app } = await createTestApp(start);
    const guest = await createGuest(app);
    const readRankingScore = async (rankingType: number): Promise<number> => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/events/state',
        headers: headers(guest.token),
      });
      expect(res.statusCode, res.body).toBe(200);
      const state = EventStateResponseSchema.parse(res.json());
      const entry = state.rankings.find((item) => item.rankingType === rankingType);
      expect(entry, `缺少榜单 ${rankingType}`).toBeDefined();
      return entry!.score;
    };

    const beforeScore = await readRankingScore(11);
    await execute(
      app,
      'INSERT INTO p9_wp13_guilds (id, name, name_key, tag, description, leader_player_id, level, exp, contribution, reputation, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ['guild-ranking-test', '测试同盟', 'guild-ranking-test', '', '', guest.playerId, 3, 2000, 0, 777, start, start],
    );
    await execute(
      app,
      'INSERT INTO p9_wp13_guild_members (guild_id, player_id, role, contribution, donations_today, joined_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ['guild-ranking-test', guest.playerId, 'LEADER', 0, 0, start, start],
    );
    expect(await readRankingScore(11)).toBe(beforeScore + 3 * 1000 + 777);
  });

  it('等级奖励中的高阶铭石与强化石按原版资源表真实入账，不再被静默吞掉', async () => {
    const { app } = await createTestApp();
    const guest = await createGuest(app);
    await execute(app, 'UPDATE players SET level = ? WHERE id = ?', [92, guest.playerId]);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/events/level/claim',
      headers: headers(guest.token),
      payload: { level: 92 },
    });
    expect(res.statusCode, res.body).toBe(200);
    const claim = EventClaimResponseSchema.parse(res.json());
    expect(claim.rewards).toContainEqual({ type: 'COPPER', amount: 200000 });
    expect(claim.rewards).toContainEqual({
      type: 'ITEM',
      itemId: 'item_mat_enhance_stone',
      amount: 2000,
    });
    expect(claim.rewards).toContainEqual({
      type: 'CURRENCY',
      currencyId: 'high_stone',
      currencyLabel: '高阶铭石',
      amount: 2000,
    });
    const selectOne = async (sql: string): Promise<{ value: number } | undefined> =>
      (
        await app.context.db.client.execute({ sql, args: [guest.playerId] })
      ).rows[0] as unknown as { value: number } | undefined;
    const highStone = await selectOne(
      "SELECT amount AS value FROM wp7_player_currencies WHERE player_id = ? AND currency = 'high_stone'",
    );
    expect(Number(highStone?.value)).toBe(2000);
    const enhanceStone = await selectOne(
      "SELECT quantity AS value FROM player_inventory WHERE player_id = ? AND item_id = 'item_mat_enhance_stone'",
    );
    expect(Number(enhanceStone?.value)).toBe(2000);
    const reputationCurrency = await selectOne(
      "SELECT COUNT(*) AS value FROM wp7_player_currencies WHERE player_id = ? AND currency = 'reputation'",
    );
    expect(Number(reputationCurrency?.value)).toBe(0);
  });

  it('周年/节日/合区在线奖励均按服务端日历与在线时长非支付发放', async () => {
    const anniversaryAt = 2_761_113_600 * 1000 + 12 * 3_600_000;
    const { app } = await createTestApp(anniversaryAt);
    const guest = await createGuest(app);
    const anniversary = await app.inject({
      method: 'POST',
      url: '/api/v1/events/anniversary/claim',
      headers: headers(guest.token),
      payload: {},
    });
    expect(anniversary.statusCode, anniversary.body).toBe(200);
    expect(EventClaimResponseSchema.parse(anniversary.json()).rawRewards.length).toBeGreaterThan(0);
    const anniversaryDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/anniversary/claim',
      headers: headers(guest.token),
      payload: {},
    });
    expect(anniversaryDup.statusCode).toBe(409);

    const festivalEnv = await createTestApp(2_889_849_600 * 1000 + 12 * 3_600_000);
    const festivalGuest = await createGuest(festivalEnv.app);
    const festival = await festivalEnv.app.inject({
      method: 'POST',
      url: '/api/v1/events/festival/claim',
      headers: headers(festivalGuest.token),
      payload: {},
    });
    expect(festival.statusCode, festival.body).toBe(200);
    const festivalDup = await festivalEnv.app.inject({
      method: 'POST',
      url: '/api/v1/events/festival/claim',
      headers: headers(festivalGuest.token),
      payload: {},
    });
    expect(festivalDup.statusCode).toBe(409);

    const hequEnv = await createTestApp(Date.UTC(2026, 11, 22, 8, 0, 0));
    const hequGuest = await createGuest(hequEnv.app);
    await hequEnv.app.inject({
      method: 'GET',
      url: '/api/v1/events/state',
      headers: headers(hequGuest.token),
    });
    hequEnv.setNow(hequEnv.getNow() + 61 * 60_000);
    const hequ = await hequEnv.app.inject({
      method: 'POST',
      url: '/api/v1/events/hequ-online/claim',
      headers: headers(hequGuest.token),
      payload: {},
    });
    expect(hequ.statusCode, hequ.body).toBe(200);
    const hequDup = await hequEnv.app.inject({
      method: 'POST',
      url: '/api/v1/events/hequ-online/claim',
      headers: headers(hequGuest.token),
      payload: {},
    });
    expect(hequDup.statusCode).toBe(409);
  });
});
