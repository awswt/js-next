import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ActivityResponseSchema,
  AuthResponseSchema,
  GuildBossStateResponseSchema,
  Wave6cGuildTreeInviteResponseSchema,
  Wave6cGuildTreeJoinResponseSchema,
  Wave6cGuildTreeNoticeResponseSchema,
  Wave6cGuildTreeStateResponseSchema,
  Wave6cGuildTreeSummonResponseSchema,
  Wave6cGuildTreeWaterResponseSchema,
  Wp13GuildStateResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';

/**
 * T6C-6 同盟许愿树（服务端权威）。
 *
 * 权威配置：WAVE-6C-TASK-LIST.md T6C-6「wave6c-guild-tree.json 自设配置（等级成长/浇水消耗与奖励/恢复/邀请与加入奖励/召唤消耗与冷却/Boss 奖励等）」
 * → data/tables/seed/wave6c-guild-tree.json：
 * - water: dailyLimitPerPlayer 1 / cost COPPER 1000 / growth 50 / reward SPIRIT 10
 * - invite: maxParticipants 8 / reward COPPER 200；join: reward SPIRIT 5
 * - summon: cost GOLD 10 / cooldownMs 21600000 / minLevel 2 / minParticipants 2 / reward COPPER 3000
 * - boss: campaignId 9001（独立命名空间，避开军团 Boss 战役 1/2） / bossId 91001 / hp 500000 / durationMs 86400000
 * - levels: L1=0, L2=50（50 成长值升 2 级）
 */

const TEST_SECRET = 'wave6c-guild-tree-test-secret-0123456789';
const NOW = Date.UTC(2026, 11, 28, 12, 0, 0);
const DATE_KEY = '2026-12-28';

const apps = new Set<FastifyInstance>();

async function openApp(): Promise<FastifyInstance> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => NOW,
    seedGenerator: () => 12345,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  await ensureWave6cGuildCitySchema(app.context.db);
  apps.add(app);
  return app;
}

interface Guest {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

async function rawExec(
  app: FastifyInstance,
  sqlText: string,
  args: Array<string | number | null> = [],
): Promise<void> {
  await app.context.db.client.execute({ sql: sqlText, args });
}

async function guest(app: FastifyInstance): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  // ref: wp13 e2e 夹具 — guest 默认 1 级，抬到 30 级并给足资源以便建盟/捐贡
  await rawExec(
    app,
    'UPDATE players SET level = 30, copper = 500000, gold = 50000, spirit = 50000, stamina = 500, max_stamina = 500 WHERE id = ?',
    [auth.playerId],
  );
  return {
    token: auth.token,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

async function createGuild(app: FastifyInstance, leader: Guest, name = '许愿同盟'): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/wp13/guilds',
    headers: leader.headers,
    payload: { name, tag: `T${Math.floor(Math.random() * 9000 + 1000)}`, joinPolicy: 'OPEN' },
  });
  expect(res.statusCode, res.body).toBe(200);
  const state = Wp13GuildStateResponseSchema.parse(res.json());
  return state.guild!.id;
}

async function joinGuild(app: FastifyInstance, member: Guest, guildId: string): Promise<void> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/v1/wp13/guilds/${guildId}/join`,
    headers: member.headers,
    payload: {},
  });
  expect(res.statusCode, res.body).toBe(200);
}

async function balances(
  app: FastifyInstance,
  playerId: string,
): Promise<{ copper: number; gold: number; spirit: number }> {
  const res = await app.context.db.client.execute({
    sql: 'SELECT copper, gold, spirit FROM players WHERE id = ?',
    args: [playerId],
  });
  const row = res.rows[0] as unknown as {
    copper: number | bigint;
    gold: number | bigint;
    spirit: number | bigint;
  };
  return { copper: Number(row.copper), gold: Number(row.gold), spirit: Number(row.spirit) };
}

async function countNotices(app: FastifyInstance, guildId: string, kind: string): Promise<number> {
  const res = await app.context.db.client.execute({
    sql: 'SELECT COUNT(*) AS n FROM guild_notices WHERE guild_id = ? AND kind = ?',
    args: [guildId, kind],
  });
  return Number((res.rows[0] as unknown as { n: number }).n);
}

async function noticePayloads(
  app: FastifyInstance,
  guildId: string,
  kind: string,
): Promise<Record<string, unknown>[]> {
  const res = await app.context.db.client.execute({
    sql: 'SELECT payload_json FROM guild_notices WHERE guild_id = ? AND kind = ? ORDER BY created_at ASC',
    args: [guildId, kind],
  });
  return (res.rows as unknown as { payload_json: string }[]).map(
    (row) => JSON.parse(row.payload_json) as Record<string, unknown>,
  );
}

async function getState(app: FastifyInstance, user: Guest): Promise<ReturnType<typeof Wave6cGuildTreeStateResponseSchema.parse>> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/guild/tree/state', headers: user.headers });
  expect(res.statusCode, res.body).toBe(200);
  return Wave6cGuildTreeStateResponseSchema.parse(res.json());
}

async function water(app: FastifyInstance, user: Guest) {
  return app.inject({ method: 'POST', url: '/api/v1/guild/tree/water', headers: user.headers, payload: {} });
}

async function invite(app: FastifyInstance, user: Guest, inviteeId: string) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/guild/tree/invite',
    headers: user.headers,
    payload: { playerId: inviteeId },
  });
}

async function joinTree(app: FastifyInstance, user: Guest) {
  return app.inject({ method: 'POST', url: '/api/v1/guild/tree/join', headers: user.headers, payload: {} });
}

async function summon(app: FastifyInstance, user: Guest) {
  return app.inject({ method: 'POST', url: '/api/v1/guild/tree/summon', headers: user.headers, payload: {} });
}

afterEach(async () => {
  for (const app of apps) {
    await app.close().catch(() => undefined);
  }
  apps.clear();
});

describe('T6C-6 同盟许愿树', () => {
  it('GET state：初始等级/成长/参与者/浇水记录/邀请与召唤门槛返回完整（盟主自动成为今日参与者）', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const outsider = await guest(app);
    const guildId = await createGuild(app, leader);

    const state = await getState(app, leader);
    // ref: WAVE-6C-TASK-LIST.md T6C-6 + data/tables/seed/wave6c-guild-tree.json（levels L1=0/maxLevel 10、participantLimit 8、water.dailyLimitPerPlayer 1、water.cost COPPER 1000、water.growth 50、water.reward SPIRIT 10、invite.reward COPPER 200、join.reward SPIRIT 5）
    expect(state.guildId).toBe(guildId);
    expect(state.guildName).toBe('许愿同盟');
    expect(state.dateKey).toBe(DATE_KEY);
    expect(state.level).toBe(1);
    expect(state.maxLevel).toBe(10);
    expect(state.growth).toBe(0);
    expect(state.growthToNext).toBe(50);
    expect(state.participantLimit).toBe(8);
    expect(state.hasJoined).toBe(true);
    expect(state.myInvitePending).toBe(false);
    expect(state.water).toEqual({
      dailyLimitPerPlayer: 1,
      cost: [{ type: 'COPPER', amount: 1000 }],
      growth: 50,
      reward: [{ type: 'SPIRIT', amount: 10 }],
      wateredToday: false,
    });
    expect(state.inviteReward).toEqual([{ type: 'COPPER', amount: 200 }]);
    expect(state.joinReward).toEqual([{ type: 'SPIRIT', amount: 5 }]);
    // ref: WAVE-6C-TASK-LIST.md T6C-6「state 返回等级/成长值/参与者/浇水记录/冷却」——新建同盟的盟主自动成为今日参与者
    expect(state.participants).toHaveLength(1);
    expect(state.participants[0]!.playerId).toBe(leader.playerId);
    expect(state.participants[0]!.waterTimes).toBe(0);
    // ref: WAVE-6C-TASK-LIST.md T6C-6 + data/tables/seed/wave6c-guild-tree.json summon（minLevel 2 / minParticipants 2）——1 级 < 2 → LEVEL_TOO_LOW
    expect(state.summon.blockedReason).toBe('LEVEL_TOO_LOW');
    expect(state.summon.canSummon).toBe(false);
    expect(state.summon.cooldownRemainingMs).toBe(0);
    expect(state.summon.minLevel).toBe(2);
    expect(state.summon.minParticipants).toBe(2);
    expect(state.boss).toBeNull();

    // 负向：未加入同盟不可查看许愿树
    const denied = await app.inject({
      method: 'GET',
      url: '/api/v1/guild/tree/state',
      headers: outsider.headers,
    });
    expect(denied.statusCode).toBe(400);
    expect(denied.json().code).toBe('PREREQUISITE_NOT_MET');
  });

  it('浇水：扣 COPPER 1000、成长 +50 升至 2 级、发 SPIRIT 10、写通知并计次；重复浇水只提示不发奖', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const guildId = await createGuild(app, leader);
    const before = await balances(app, leader.playerId);

    const first = await water(app, leader);
    expect(first.statusCode, first.body).toBe(200);
    const body = Wave6cGuildTreeWaterResponseSchema.parse(first.json());
    // ref: WAVE-6C-TASK-LIST.md T6C-6 + data/tables/seed/wave6c-guild-tree.json water（cost COPPER 1000 / growth 50 / reward SPIRIT 10）+ levels（L2=50 / L3=100）
    expect(body.rewarded).toBe(true);
    expect(body.duplicate).toBe(false);
    expect(body.growthGained).toBe(50);
    expect(body.levelUp).toBe(true);
    expect(body.rewards).toEqual([{ type: 'SPIRIT', amount: 10 }]);
    expect(body.state.level).toBe(2);
    expect(body.state.growth).toBe(50);
    expect(body.state.growthToNext).toBe(100);
    expect(body.state.water.wateredToday).toBe(true);
    expect(body.state.participants[0]!.waterTimes).toBe(1);
    expect(body.playerState).not.toBeNull();

    const after = await balances(app, leader.playerId);
    expect(after.copper).toBe(before.copper - 1000);
    expect(after.spirit).toBe(before.spirit + 10);
    expect(after.gold).toBe(before.gold);

    // ref: WAVE-6C-TASK-LIST.md T6C-6「浇水扣货币加成长发奖写通知」——guild_notices kind=tree_water
    expect(await countNotices(app, guildId, 'tree_water')).toBe(1);
    const payloads = await noticePayloads(app, guildId, 'tree_water');
    expect(payloads[0]).toMatchObject({
      playerId: leader.playerId,
      growthGained: 50,
      growth: 50,
      level: 2,
      levelUp: true,
    });

    // 重复浇水：只提示不发奖、不扣费、不再写通知
    const second = await water(app, leader);
    expect(second.statusCode, second.body).toBe(200);
    const dup = Wave6cGuildTreeWaterResponseSchema.parse(second.json());
    expect(dup.rewarded).toBe(false);
    expect(dup.duplicate).toBe(true);
    expect(dup.growthGained).toBe(0);
    expect(dup.rewards).toEqual([]);
    expect(dup.playerState).toBeNull();
    expect(dup.state.growth).toBe(50);
    expect(dup.state.participants[0]!.waterTimes).toBe(1);
    const afterDup = await balances(app, leader.playerId);
    expect(afterDup.copper).toBe(after.copper);
    expect(afterDup.spirit).toBe(after.spirit);
    expect(await countNotices(app, guildId, 'tree_water')).toBe(1);
  });

  it('浇灌仙树接入每日活跃度 id=19：首次浇水 +1 分，重复浇水幂等不加分', async () => {
    const app = await openApp();
    const leader = await guest(app);
    await createGuild(app, leader);
    const readActivity = async () =>
      ActivityResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/activity', headers: leader.headers })).json(),
      );
    const before = await readActivity();
    const first = await water(app, leader);
    expect(first.statusCode, first.body).toBe(200);
    expect(Wave6cGuildTreeWaterResponseSchema.parse(first.json()).rewarded).toBe(true);
    const after = await readActivity();
    // ref: js-origin/extracted/tables/device/activitys.json id=19 浇灌仙树 idreward=5 cond_param=1
    const t19Before = before.tasks.find((task) => task.id === '19')?.dailyCount ?? 0;
    const t19After = after.tasks.find((task) => task.id === '19')!.dailyCount;
    expect(t19After - t19Before).toBe(1);
    expect(after.score - before.score).toBe(1);
    // 重复浇水（幂等 duplicate=true）不重复计活跃度
    const dup = await water(app, leader);
    expect(dup.statusCode, dup.body).toBe(200);
    expect(Wave6cGuildTreeWaterResponseSchema.parse(dup.json()).duplicate).toBe(true);
    const afterDup = await readActivity();
    expect(afterDup.tasks.find((task) => task.id === '19')!.dailyCount).toBe(t19After);
    expect(afterDup.score).toBe(after.score);
  });

  it('浇水负向：未加入许愿树的同盟成员不可浇水（PREREQUISITE_NOT_MET）', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const member = await guest(app);
    const guildId = await createGuild(app, leader);
    await joinGuild(app, member, guildId);

    const stateBefore = await getState(app, member);
    expect(stateBefore.hasJoined).toBe(false);
    expect(stateBefore.summon.blockedReason).toBe('NOT_PARTICIPANT');

    const before = await balances(app, member.playerId);
    const res = await water(app, member);
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json().code).toBe('PREREQUISITE_NOT_MET');
    const after = await balances(app, member.playerId);
    expect(after).toEqual(before);
  });

  it('邀请/加入：同帮派被邀人唯一、加入校验待处理邀请、加参与者+奖励+通知', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const member = await guest(app);
    const outsider = await guest(app);
    const guildId = await createGuild(app, leader);
    await joinGuild(app, member, guildId);

    // 负向：非本同盟成员不可邀请（VALIDATION_ERROR）
    const badInvite = await invite(app, leader, outsider.playerId);
    expect(badInvite.statusCode).toBe(400);
    expect(badInvite.json().code).toBe('VALIDATION_ERROR');

    // 负向：不能邀请自己
    const selfInvite = await invite(app, leader, leader.playerId);
    expect(selfInvite.statusCode).toBe(400);
    expect(selfInvite.json().code).toBe('VALIDATION_ERROR');

    // 负向：无邀请直接加入
    const noInvite = await joinTree(app, member);
    expect(noInvite.statusCode, noInvite.body).toBe(400);
    expect(noInvite.json().code).toBe('PREREQUISITE_NOT_MET');

    const leaderBefore = await balances(app, leader.playerId);
    const inv = await invite(app, leader, member.playerId);
    expect(inv.statusCode, inv.body).toBe(200);
    const invBody = Wave6cGuildTreeInviteResponseSchema.parse(inv.json());
    // ref: WAVE-6C-TASK-LIST.md T6C-6 邀请奖励 + data/tables/seed/wave6c-guild-tree.json invite.reward（COPPER 200）
    expect(invBody.inviteeId).toBe(member.playerId);
    expect(invBody.rewards).toEqual([{ type: 'COPPER', amount: 200 }]);
    const leaderAfterInv = await balances(app, leader.playerId);
    expect(leaderAfterInv.copper).toBe(leaderBefore.copper + 200);
    expect(await countNotices(app, guildId, 'tree_invite')).toBe(1);

    // 被邀人视角：待处理邀请
    const memberState = await getState(app, member);
    expect(memberState.myInvitePending).toBe(true);
    expect(memberState.hasJoined).toBe(false);

    // 负向：同一被邀人重复邀请 → CONFLICT
    const dupInvite = await invite(app, leader, member.playerId);
    expect(dupInvite.statusCode, dupInvite.body).toBe(409);
    expect(dupInvite.json().code).toBe('CONFLICT');
    expect(await countNotices(app, guildId, 'tree_invite')).toBe(1);

    // 加入：校验待处理邀请，加参与者 + SPIRIT 5 + 写 tree_join 通知
    const memberBefore = await balances(app, member.playerId);
    const joined = await joinTree(app, member);
    expect(joined.statusCode, joined.body).toBe(200);
    const joinBody = Wave6cGuildTreeJoinResponseSchema.parse(joined.json());
    // ref: WAVE-6C-TASK-LIST.md T6C-6 加入奖励 + data/tables/seed/wave6c-guild-tree.json join.reward（SPIRIT 5）
    expect(joinBody.rewards).toEqual([{ type: 'SPIRIT', amount: 5 }]);
    expect(joinBody.state.hasJoined).toBe(true);
    expect(joinBody.state.participants).toHaveLength(2);
    expect(joinBody.state.participants.map((p) => p.playerId)).toContain(member.playerId);
    expect(joinBody.state.myInvitePending).toBe(false);
    const memberAfter = await balances(app, member.playerId);
    expect(memberAfter.spirit).toBe(memberBefore.spirit + 5);
    expect(await countNotices(app, guildId, 'tree_join')).toBe(1);
    expect(await noticePayloads(app, guildId, 'tree_join')).toEqual([
      { playerId: member.playerId, inviterId: leader.playerId, dateKey: DATE_KEY },
    ]);

    // 邀请记录已置为 ACCEPTED：再次加入 → 无待处理邀请
    const rejoin = await joinTree(app, member);
    expect(rejoin.statusCode).toBe(400);
    expect(rejoin.json().code).toBe('PREREQUISITE_NOT_MET');

    // 已加入后再邀请 → CONFLICT
    const inviteJoined = await invite(app, leader, member.playerId);
    expect(inviteJoined.statusCode).toBe(409);
    expect(inviteJoined.json().code).toBe('CONFLICT');
  });

  it('召唤：门槛（等级/人数/冷却）与扣费、生成 Boss、写通知；重复召唤 409', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const member = await guest(app);
    const guildId = await createGuild(app, leader);
    await joinGuild(app, member, guildId);

    // 负向：1 级未达 minLevel 2
    const lowLevel = await summon(app, leader);
    expect(lowLevel.statusCode).toBe(400);
    expect(lowLevel.json().code).toBe('PREREQUISITE_NOT_MET');

    // 盟主浇水升至 2 级；此时仅 1 位参与者 < minParticipants 2
    expect((await water(app, leader)).statusCode).toBe(200);
    const afterWater = await getState(app, leader);
    expect(afterWater.level).toBe(2);
    expect(afterWater.summon.blockedReason).toBe('NOT_ENOUGH_PARTICIPANTS');

    const notEnough = await summon(app, leader);
    expect(notEnough.statusCode).toBe(400);
    expect(notEnough.json().code).toBe('PREREQUISITE_NOT_MET');

    // 邀请并加入第二位参与者
    expect((await invite(app, leader, member.playerId)).statusCode).toBe(200);
    expect((await joinTree(app, member)).statusCode).toBe(200);
    const readyState = await getState(app, leader);
    expect(readyState.summon.blockedReason).toBeNull();
    expect(readyState.summon.canSummon).toBe(true);

    // 负向：同盟成员但未加入许愿树 → PREREQUISITE_NOT_MET
    const member3 = await guest(app);
    await joinGuild(app, member3, guildId);

    const before = await balances(app, leader.playerId);
    const ok = await summon(app, leader);
    expect(ok.statusCode, ok.body).toBe(200);
    const body = Wave6cGuildTreeSummonResponseSchema.parse(ok.json());
    // ref: WAVE-6C-TASK-LIST.md T6C-6 召唤消耗与冷却 + data/tables/seed/wave6c-guild-tree.json summon（cost GOLD 10 / reward COPPER 3000 / cooldownMs 21600000）
    expect(body.rewards).toEqual([{ type: 'COPPER', amount: 3000 }]);
    const after = await balances(app, leader.playerId);
    expect(after.gold).toBe(before.gold - 10);
    expect(after.copper).toBe(before.copper + 3000);
    // ref: WAVE-6C-TASK-LIST.md T6C-6 Boss 奖励 + data/tables/seed/wave6c-guild-tree.json boss（campaignId 9001 独立命名空间 / bossId 91001 / hp 500000 / durationMs 86400000 / rewards COPPER 100000 + SPIRIT 500）
    //      js-origin/extracted/tables/device/guild_campaigns.json 仅战役 1/2，故树 Boss 用 9001 避让
    expect(body.boss).toEqual({
      campaignId: 9001,
      bossId: 91001,
      hp: 500000,
      maxHp: 500000,
      validUntil: NOW + 86400000,
      active: true,
      rewards: [
        { type: 'COPPER', amount: 100000 },
        { type: 'SPIRIT', amount: 500 },
      ],
    });
    expect(body.state.level).toBe(2);
    expect(body.state.summon.cooldownRemainingMs).toBe(21600000);
    expect(body.state.summon.blockedReason).toBe('COOLDOWN');
    expect(body.state.boss).not.toBeNull();
    expect(body.state.boss!.bossId).toBe(91001);
    expect(body.state.boss!.active).toBe(true);
    expect(body.state.participants.find((p) => p.playerId === leader.playerId)!.summonTimes).toBe(1);
    expect(await countNotices(app, guildId, 'tree_summon')).toBe(1);

    // guild_boss_state 已落库
    const bossRows = await app.context.db.client.execute({
      sql: 'SELECT boss_id, hp, max_hp, valid_until FROM guild_boss_state WHERE guild_id = ? AND campaign_id = ?',
      // ref: WAVE-6C-TASK-LIST.md T6C-6「召唤校验冷却与门槛并生成 Boss」+ data/tables/seed/wave6c-guild-tree.json boss.campaignId 9001
      args: [guildId, 9001],
    });
    expect(bossRows.rows).toHaveLength(1);
    expect(Number((bossRows.rows[0] as unknown as { hp: number }).hp)).toBe(500000);

    // 冷却中重复召唤 → CONFLICT，且不重复扣费
    const again = await summon(app, leader);
    expect(again.statusCode, again.body).toBe(409);
    expect(again.json().code).toBe('CONFLICT');
    expect(await balances(app, leader.playerId)).toEqual(after);
    expect(await countNotices(app, guildId, 'tree_summon')).toBe(1);
  });

  it('POST notice：同盟成员可发布许愿树留言并落库', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const guildId = await createGuild(app, leader);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/guild/tree/notice',
      headers: leader.headers,
      payload: { message: '今晚一起浇树！' },
    });
    expect(res.statusCode, res.body).toBe(200);
    const body = Wave6cGuildTreeNoticeResponseSchema.parse(res.json());
    expect(body.noticeId.length).toBeGreaterThan(0);
    expect(body.state.guildId).toBe(guildId);
    const payloads = await noticePayloads(app, guildId, 'tree_notice');
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toMatchObject({ message: '今晚一起浇树！', playerId: leader.playerId });

    // 负向：空消息拒绝（VALIDATION_ERROR）
    const empty = await app.inject({
      method: 'POST',
      url: '/api/v1/guild/tree/notice',
      headers: leader.headers,
      payload: { message: '   ' },
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json().code).toBe('VALIDATION_ERROR');
  });

  it('并发安全：同玩家并发浇水仅计次一次、并发邀请同一被邀人仅一条成功', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const member = await guest(app);
    const guildId = await createGuild(app, leader);
    await joinGuild(app, member, guildId);

    const before = await balances(app, leader.playerId);
    const results = await Promise.all([water(app, leader), water(app, leader), water(app, leader)]);
    const parsed = results.map((res) => {
      expect(res.statusCode, res.body).toBe(200);
      return Wave6cGuildTreeWaterResponseSchema.parse(res.json());
    });
    // ref: WAVE-6C-TASK-LIST.md T6C-6「同玩家对同一棵树每日仅首次浇水计次并发奖」+ data/tables/seed/wave6c-guild-tree.json water.dailyLimitPerPlayer 1
    expect(parsed.filter((r) => r.rewarded).length).toBe(1);
    expect(parsed.filter((r) => r.duplicate).length).toBe(2);
    const after = await balances(app, leader.playerId);
    expect(after.copper).toBe(before.copper - 1000);
    expect(after.spirit).toBe(before.spirit + 10);
    expect(await countNotices(app, guildId, 'tree_water')).toBe(1);
    const finalState = await getState(app, leader);
    expect(finalState.participants[0]!.waterTimes).toBe(1);
    expect(finalState.growth).toBe(50);

    // 并发邀请同一被邀人：仅 1 条成功，待处理邀请唯一
    const invites = await Promise.all([
      invite(app, leader, member.playerId),
      invite(app, leader, member.playerId),
    ]);
    const okCount = invites.filter((r) => r.statusCode === 200).length;
    const conflictCount = invites.filter((r) => r.statusCode === 409).length;
    expect(okCount).toBe(1);
    expect(conflictCount).toBe(1);
    expect(await countNotices(app, guildId, 'tree_invite')).toBe(1);
  });

  // bugfix-review-loop P1-1：许愿树 Boss 与军团 Boss 共用 guild_boss_state，必须按 campaign 隔离。
  it('隔离：许愿树 Boss 不串台军团 Boss 状态，军团 Boss 刷新不误删树 Boss', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const member = await guest(app);
    const guildId = await createGuild(app, leader);
    await joinGuild(app, member, guildId);
    expect((await water(app, leader)).statusCode).toBe(200);
    expect((await invite(app, leader, member.playerId)).statusCode).toBe(200);
    expect((await joinTree(app, member)).statusCode).toBe(200);
    const summoned = await summon(app, leader);
    expect(summoned.statusCode, summoned.body).toBe(200);
    // ref: data/tables/seed/wave6c-guild-tree.json boss（campaignId 9001 / bossId 91001 / hp 500000）+ WAVE-6C-TASK-LIST.md T6C-6
    const treeRows = async () =>
      (
        await app.context.db.client.execute({
          sql: 'SELECT boss_id, hp FROM guild_boss_state WHERE guild_id = ? AND campaign_id = ?',
          args: [guildId, 9001],
        })
      ).rows;
    expect(await treeRows()).toHaveLength(1);

    // 读取军团 Boss 状态：不得读到树 Boss（91001 / 500000 血）
    const stateRes = await app.inject({
      method: 'GET',
      url: '/api/v1/guild/boss/state',
      headers: leader.headers,
    });
    expect(stateRes.statusCode, stateRes.body).toBe(200);
    const bossState = GuildBossStateResponseSchema.parse(stateRes.json());
    // ref: js-origin/extracted/tables/device/guild_campaigns.json（仅战役 1/2）+ js-origin/extracted/tables/device/guild_campaign_bosss.json（hitpoint ∈ {2000,5000,9000,9500,14000}，解码真值）
    expect([1, 2]).toContain(bossState.campaignId);
    expect(bossState.bossId).not.toBe(91001);
    expect([2000, 5000, 9000, 9500, 14000]).toContain(bossState.maxHp);

    // 让军团 Boss 当前战役过期，触发 refresh 按自身战役重建状态（不得删除许愿树 Boss 行）
    await app.context.db.client.execute({
      sql: 'UPDATE guild_boss_state SET valid_until = 0 WHERE guild_id = ? AND campaign_id = ?',
      args: [guildId, bossState.campaignId],
    });
    const refreshRes = await app.inject({
      method: 'POST',
      url: '/api/v1/guild/boss/refresh',
      headers: leader.headers,
    });
    expect(refreshRes.statusCode, refreshRes.body).toBe(200);
    const rowsAfter = await treeRows();
    expect(rowsAfter).toHaveLength(1);
    expect(Number((rowsAfter[0] as unknown as { boss_id: number }).boss_id)).toBe(91001);
    expect(Number((rowsAfter[0] as unknown as { hp: number }).hp)).toBe(500000);
  });

  it('P1-1 满级拒绝浇水；召唤向全同盟发奖，且树灵 Boss(9001) 可通过显式 campaignId 挑战与领奖', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const member = await guest(app);
    const bystander = await guest(app);
    const guildId = await createGuild(app, leader);
    await joinGuild(app, member, guildId);
    await joinGuild(app, bystander, guildId);

    // 1) 满级拒绝浇水（不扣费不发奖）
    expect((await water(app, leader)).statusCode).toBe(200);
    await rawExec(
      app,
      'UPDATE guild_tree_state SET level = 10, growth = 2250, water_count = 0 WHERE guild_id = ?',
      [guildId],
    );
    await rawExec(
      app,
      'UPDATE guild_tree_participants SET water_times = 0 WHERE guild_id = ? AND player_id = ?',
      [guildId, leader.playerId],
    );
    const beforeMaxWater = await balances(app, leader.playerId);
    const maxWaterRes = await water(app, leader);
    expect(maxWaterRes.statusCode, maxWaterRes.body).toBe(400);
    expect(maxWaterRes.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(await balances(app, leader.playerId)).toEqual(beforeMaxWater);

    // 2) 邀请加入后召唤：全同盟成员（含未加入许愿树的 bystander）均获得 COPPER 3000
    expect((await invite(app, leader, member.playerId)).statusCode).toBe(200);
    expect((await joinTree(app, member)).statusCode).toBe(200);
    const memberBefore = await balances(app, member.playerId);
    const bystanderBefore = await balances(app, bystander.playerId);
    const summoned = await summon(app, leader);
    expect(summoned.statusCode, summoned.body).toBe(200);
    expect((await balances(app, member.playerId)).copper).toBe(memberBefore.copper + 3000);
    expect((await balances(app, bystander.playerId)).copper).toBe(bystanderBefore.copper + 3000);

    // 3) 树灵 Boss（campaignId=9001）可挑战并击败领奖，不串台军团战役 1/2
    await rawExec(
      app,
      'UPDATE guild_boss_state SET hp = 1 WHERE guild_id = ? AND campaign_id = 9001',
      [guildId],
    );
    const challengeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/guild/boss/challenge',
      headers: leader.headers,
      payload: { campaignId: 9001 },
    });
    expect(challengeRes.statusCode, challengeRes.body).toBe(200);
    expect(challengeRes.json().campaignId).toBe(9001);
    expect(challengeRes.json().killed).toBe(true);

    const beforeClaim = await balances(app, leader.playerId);
    const claimRes = await app.inject({
      method: 'POST',
      url: '/api/v1/guild/boss/claim',
      headers: leader.headers,
      payload: { campaignId: 9001 },
    });
    expect(claimRes.statusCode, claimRes.body).toBe(200);
    const afterClaim = await balances(app, leader.playerId);
    expect(afterClaim.copper).toBe(beforeClaim.copper + 100000);
    expect(afterClaim.spirit).toBe(beforeClaim.spirit + 500);

    // 重复领取拒绝
    const dupClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/guild/boss/claim',
      headers: leader.headers,
      payload: { campaignId: 9001 },
    });
    expect(dupClaim.statusCode).toBe(409);
    expect(dupClaim.json().code).toBe('EVENT_ALREADY_CLAIMED');
  });
});
