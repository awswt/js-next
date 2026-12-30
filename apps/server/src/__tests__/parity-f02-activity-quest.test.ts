/**
 * PARITY-F02：活跃活动任务（activity_quest_templates 21 条 + 0x722 全清奖励）服务端反锚定测试。
 * 期望值直接写死自原版 device/activity_quest_templates.json 与 C# ActivityQuestManager.cs 常量。
 */
import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ActivityQuestClaimResponseSchema,
  ActivityResponseSchema,
  AuthResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { recordActivityQuestEvent, recordQuestEvent } from '../services/quests.js';

const TEST_JWT_SECRET = 'parity-f02-activity-quest-test-secret-0123456789';
// UTC 2026-12-29 10:00:00 = UTC+8 18:00:00，最近 05:00 (UTC+8) = 2026-12-29 05:00:00 = 2026-12-28T21:00:00Z
const BASE_NOW = Date.UTC(2026, 11, 29, 10, 0, 0);
const REFRESH_0500_MS = Date.UTC(2026, 11, 28, 21, 0, 0);

async function createTestApp(clock: { now: number }): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => clock.now,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
}

async function registerPlayer(app: FastifyInstance, username: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'parity-f02-password-123456' },
  });
  expect(res.statusCode).toBe(201);
  return AuthResponseSchema.parse(res.json());
}

function authHeaders(token: string) {
  return { authorization: 'Bearer ' + token };
}

async function fetchActivity(app: FastifyInstance, token: string) {
  const res = await app.inject({ method: 'GET', url: '/api/v1/activity', headers: authHeaders(token) });
  expect(res.statusCode).toBe(200);
  const parsed = ActivityResponseSchema.parse(res.json());
  expect(parsed.activityQuests).toBeDefined();
  return parsed.activityQuests!;
}

async function claimTemplate(app: FastifyInstance, token: string, id: number) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/activity/quest-templates/' + id + '/claim',
    headers: authHeaders(token),
    payload: {},
  });
}

describe('PARITY-F02 activity_quest_templates', () => {
  it('初始加载 21 条原表字面值、奖励与 2/4/7 天截止时间', async () => {
    const clock = { now: BASE_NOW };
    const app = await createTestApp(clock);
    try {
      const auth = await registerPlayer(app, 'f02_init');
      const view = await fetchActivity(app, auth.token);
      expect(view.items).toHaveLength(21);
      expect(view.dayIndex).toBe(1);
      // ref: 账号注册当日 UTC+8 05:00 = 2026-12-29 05:00:00 UTC+8 = epoch 1798539600s（本测试常量写死）
      expect(view.periodKey).toBe('register:1798538400');
      const i1 = view.items.find((i) => i.id === 1)!;
      // ref: js-origin device/activity_quest_templates.json id=1
      expect({ need: i1.needClearTimes, day: i1.dayIndex, tips: i1.tips, progress: i1.progress }).toEqual({ need: 5, day: 1, tips: '添加好友', progress: 0 });
      // ref: js-origin device/activity_quest_templates.json id=1 award_type=66 award_param=20 friend_point
      expect(i1.reward).toMatchObject({ type: 'FRIENDSHIP', amount: 20 });
      expect(i1.reward.amount).toBe(20);
      // ref: js-origin device/activity_quest_templates.json id=2 award_type=5 award_param=240 mana
      const i2 = view.items.find((i) => i.id === 2)!;
      expect(i2.reward).toEqual({ type: 'SPIRIT', amount: 240 });
      // ref: js-origin device/activity_quest_templates.json id=4 award_type=18 award_param=160 reputation
      const i4 = view.items.find((i) => i.id === 4)!;
      expect(i4.reward).toMatchObject({ type: 'CURRENCY', currencyId: 'reputation', amount: 160 });
      expect(i4.descText).toBe('加入同盟后，打开同盟捐献界面，进行一次高级捐献。');
      // ref: js-origin device/activity_quest_templates.json id=15 award_type=45 award_param=200 gem_shard
      expect(view.items.find((i) => i.id === 15)!.reward).toMatchObject({ currencyId: 'gem_shard', amount: 200 });
      // ref: js-origin device/activity_quest_templates.json id=18 award_type=37 award_param=20 enchant_pick
      expect(view.items.find((i) => i.id === 18)!.reward).toMatchObject({ currencyId: 'enchant_pick', amount: 20 });
      // ref: js-origin device/activity_quest_templates.json id=21 award_type=61 award_param=100 diamond
      for (const cid of [19, 20, 21]) {
        expect(view.items.find((i) => i.id === cid)!.reward).toMatchObject({ currencyId: 'diamond', amount: 100 });
      }
      // ref: ActivityQuestManager.cs:93-115 getActivityQuestTimeLeft num+172800 / +345600 / +604800 秒
      expect(view.batches.map((b) => b.deadlineAt)).toEqual([REFRESH_0500_MS + 172800_000, REFRESH_0500_MS + 345600_000, REFRESH_0500_MS + 604800_000]);
      expect(view.items.every((i) => !i.claimable && !i.claimed)).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('未达门槛拒绝、进度事件累计、领奖入账与重复/并发幂等不重发', async () => {
    const clock = { now: BASE_NOW };
    const app = await createTestApp(clock);
    try {
      const auth = await registerPlayer(app, 'f02_flow');
      const beforeClaim = await claimTemplate(app, auth.token, 2);
      expect(beforeClaim.statusCode).toBe(400);
      expect(beforeClaim.json().code).toBe('PREREQUISITE_NOT_MET');

      // ref: js-origin device/activity_quest_templates.json id=2 need_clear_times=3 tips='击杀主城妖魔'（精确埋点在 clearCapitalMonster）
      for (let n = 0; n < 2; n += 1) {
        await app.context.db.withTransaction(async (tx) => {
          await recordActivityQuestEvent(createRepositories(tx), app.context.tables, auth.playerId, { templateIds: [2], now: clock.now });
        });
      }
      expect((await fetchActivity(app, auth.token)).items.find((i) => i.id === 2)!.progress).toBe(2);
      await app.context.db.withTransaction(async (tx) => {
        await recordActivityQuestEvent(createRepositories(tx), app.context.tables, auth.playerId, { templateIds: [2], now: clock.now });
      });
      expect((await fetchActivity(app, auth.token)).items.find((i) => i.id === 2)!.claimable).toBe(true);

      const [c1, c2] = await Promise.all([claimTemplate(app, auth.token, 2), claimTemplate(app, auth.token, 2)]);
      const codes = [c1.statusCode, c2.statusCode].sort();
      expect(codes).toEqual([200, 409]);
      const okRes = c1.statusCode === 200 ? c1 : c2;
      const parsed = ActivityQuestClaimResponseSchema.parse(okRes.json());
      // ref: js-origin device/activity_quest_templates.json id=2 award_type=5 award_param=240 SPIRIT
      expect(parsed.rewards).toEqual([{ type: 'SPIRIT', amount: 240 }]);
      // ref: js-origin device/activity_quest_templates.json id=2 发灵气后 player.spirit 增加 240
      expect(parsed.playerState.player.spirit).toBeGreaterThanOrEqual(240);
      expect(parsed.activityQuests.items.find((i) => i.id === 2)!.claimed).toBe(true);

      // 重进保留：重新 GET 仍已领且不重发
      const again = await claimTemplate(app, auth.token, 2);
      expect(again.statusCode).toBe(409);
      expect(again.json().code).toBe('EVENT_ALREADY_CLAIMED');
      expect((await fetchActivity(app, auth.token)).items.find((i) => i.id === 2)!.claimed).toBe(true);

      // 未授权请求拒绝
      const unauth = await app.inject({ method: 'GET', url: '/api/v1/activity/quest-templates' });
      expect(unauth.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('真实送花入口 99 朵：达人任务达成可领声望，未互为好友拒绝', async () => {
    const clock = { now: BASE_NOW };
    const app = await createTestApp(clock);
    try {
      const sender = await registerPlayer(app, 'f02_flower_sender');
      const target = await registerPlayer(app, 'f02_flower_target');
      const blocked = await app.inject({
        method: 'POST', url: '/api/v1/social/gifts/flower', headers: authHeaders(sender.token),
        payload: { targetPlayerId: target.playerId, count: 99 },
      });
      expect(blocked.statusCode).toBe(403);
      for (const [from, to] of [[sender.token, target.playerId], [target.token, sender.playerId]] as const) {
        const follow = await app.inject({
          method: 'POST', url: '/api/v1/social/friends/follow', headers: authHeaders(from),
          payload: { targetPlayerId: to },
        });
        expect(follow.statusCode).toBe(200);
      }
      const sent = await app.inject({
        method: 'POST', url: '/api/v1/social/gifts/flower', headers: authHeaders(sender.token),
        payload: { targetPlayerId: target.playerId, count: 99 },
      });
      expect(sent.statusCode).toBe(200);
      const v99 = await fetchActivity(app, sender.token);
      // ref: js-origin device/activity_quest_templates.json id=5 tips='送鲜花99朵' need_clear_times=1 award_type=18 param=100
      expect(v99.items.find((i) => i.id === 5)!.progress).toBe(99);
      expect(v99.items.find((i) => i.id === 5)!.claimable).toBe(true);
      const c = await claimTemplate(app, sender.token, 5);
      expect(c.statusCode).toBe(200);
      // ref: js-origin device/activity_quest_templates.json id=5 award_type=18 reputation 100
      expect(c.json().rewards).toEqual([{ type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 100 }]);
    } finally {
      await app.close();
    }
  });

  it('真实入口：好友关注、星灵升级达到逻辑节点 33、乱斗开赛均推进对应任务并可领奖', async () => {
    const clock = { now: BASE_NOW };
    const app = await createTestApp(clock);
    try {
      const player = await registerPlayer(app, 'f02_real_entry');
      const target = await registerPlayer(app, 'f02_real_target');

      // ref: js-origin ActivityQuestManager.cs id1 好友任务按 friend_add 累计；服务端仅在关系变更时埋点
      for (let n = 0; n < 5; n += 1) {
        const follow = await app.inject({
          method: 'POST', url: '/api/v1/social/friends/follow', headers: authHeaders(player.token),
          payload: { targetPlayerId: target.playerId },
        });
        expect(follow.statusCode).toBe(200);
        const unfollow = await app.inject({
          method: 'POST', url: '/api/v1/social/friends/unfollow', headers: authHeaders(player.token),
          payload: { targetPlayerId: target.playerId },
        });
        expect(unfollow.statusCode).toBe(200);
      }
      const afterFollow = await fetchActivity(app, player.token);
      expect(afterFollow.items.find((i) => i.id === 1)!.progress).toBe(5);
      expect(afterFollow.items.find((i) => i.id === 1)!.claimable).toBe(true);
      expect((await claimTemplate(app, player.token, 1)).statusCode).toBe(200);

      // ref: main-hero-progression seed：id=62/value=31 心宿三，id=64/value=32 心宿四，id=66/value=33 心宿五
      // 持久化的是原版节点 id；先升到 64（心宿四）不得触发，再升到 66（心宿五）才触发 id3。
      await app.context.db.client.execute({
        sql: 'INSERT INTO player_main_hero_currencies (player_id, practice, divine_soul, star_tech_level, updated_at) VALUES (?, 10000, 50, 62, ?)',
        args: [player.playerId, clock.now],
      });
      const first = await app.inject({
        method: 'POST', url: '/api/v1/main-hero/star-tech/upgrade', headers: authHeaders(player.token), payload: {},
      });
      expect(first.statusCode).toBe(200);
      expect(first.json()).toMatchObject({ nodeId: 64, nodeName: '心宿四', nodeValue: 32 });
      const v32 = await fetchActivity(app, player.token);
      expect(v32.items.find((i) => i.id === 3)!.progress).toBe(0);
      expect(v32.items.find((i) => i.id === 3)!.claimable).toBe(false);

      const second = await app.inject({
        method: 'POST', url: '/api/v1/main-hero/star-tech/upgrade', headers: authHeaders(player.token), payload: {},
      });
      expect(second.statusCode).toBe(200);
      expect(second.json()).toMatchObject({ nodeId: 66, nodeName: '心宿五', nodeValue: 33 });
      const v33 = await fetchActivity(app, player.token);
      expect(v33.items.find((i) => i.id === 3)!.progress).toBe(1);
      expect(v33.items.find((i) => i.id === 3)!.claimable).toBe(true);
      expect((await claimTemplate(app, player.token, 3)).statusCode).toBe(200);
      const third = await app.inject({
        method: 'POST', url: '/api/v1/main-hero/star-tech/upgrade', headers: authHeaders(player.token), payload: {},
      });
      expect(third.statusCode).toBe(200);
      expect((await fetchActivity(app, player.token)).items.find((i) => i.id === 3)!.progress).toBe(1);

      // ref: ActivityQuestManager.cs id6 乱斗（activityId=13）真实开赛入口
      const join = await app.inject({ method: 'POST', url: '/api/v1/wp13/brawl/join', headers: authHeaders(player.token), payload: {} });
      expect(join.statusCode).toBe(200);
      const fight = await app.inject({ method: 'POST', url: '/api/v1/wp13/brawl/fight', headers: authHeaders(player.token), payload: {} });
      expect(fight.statusCode).toBe(200);
      const afterBrawl = await fetchActivity(app, player.token);
      expect(afterBrawl.items.find((i) => i.id === 6)!.progress).toBe(1);
      expect(afterBrawl.items.find((i) => i.id === 6)!.claimable).toBe(true);
      expect((await claimTemplate(app, player.token, 6)).statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it('全清 19/20/21：同批 6 条全部达成（不要求先领完）后可领各 100 金钻', async () => {
    const clock = { now: BASE_NOW };
    const app = await createTestApp(clock);
    try {
      const auth = await registerPlayer(app, 'f02_settle');
      const early = await claimTemplate(app, auth.token, 19);
      expect(early.statusCode).toBe(400);
      expect(early.json().code).toBe('PREREQUISITE_NOT_MET');

      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        // id1(5), id2(3), id3(1), id4(1), id5(99), id6(1) 第一批 6 条全部达成
        await recordActivityQuestEvent(repos, app.context.tables, auth.playerId, { templateIds: [1], delta: 5, now: clock.now });
        await recordActivityQuestEvent(repos, app.context.tables, auth.playerId, { templateIds: [2], delta: 3, now: clock.now });
        await recordActivityQuestEvent(repos, app.context.tables, auth.playerId, { specialEvent: 'spirit_qinglong_5', now: clock.now });
        await recordActivityQuestEvent(repos, app.context.tables, auth.playerId, { specialEvent: 'guild_high_donate', now: clock.now });
        await recordActivityQuestEvent(repos, app.context.tables, auth.playerId, { templateIds: [5], delta: 99, now: clock.now });
        await recordQuestEvent(repos, app.context.tables, auth.playerId, { activityId: 13, now: clock.now });
      });

      const ready = await fetchActivity(app, auth.token);
      const b1 = ready.batches.find((b) => b.dayIndex === 1)!;
      // ref: ActivityQuestManager.cs:20-50 getSettleQuestClearTimes 排除 19/20/21 共 6 条
      expect({ settled: b1.settledCount, req: b1.requiredCount, claimableId: b1.claimableSettleId }).toEqual({ settled: 6, req: 6, claimableId: 19 });
      expect(ready.items.find((i) => i.id === 19)!.claimable).toBe(true);

      const claimed = await claimTemplate(app, auth.token, 19);
      expect(claimed.statusCode).toBe(200);
      // ref: js-origin device/activity_quest_templates.json id=19 award_type=61 award_param=100 diamond
      expect(claimed.json().rewards[0]).toMatchObject({ type: 'CURRENCY', currencyId: 'diamond', amount: 100 });
      // 全清 19 需累计领取 id1..id6 中部分也可，单独验证 id1 发 20 友情点
      const c1 = await claimTemplate(app, auth.token, 1);
      expect(c1.statusCode).toBe(200);
      // ref: js-origin device/activity_quest_templates.json id=1 award_type=66 award_param=20 friend_point
      expect(c1.json().rewards).toEqual([{ type: 'FRIENDSHIP', amount: 20 }]);
      const dup19 = await claimTemplate(app, auth.token, 19);
      expect(dup19.statusCode).toBe(409);
    } finally {
      await app.close();
    }
  });

  it('窗口过期拍板：超过对应批次 2d/4d/7d 截止后不再累计进度且拒绝领取', async () => {
    const clock = { now: BASE_NOW };
    const app = await createTestApp(clock);
    try {
      const auth = await registerPlayer(app, 'f02_expire');
      await app.context.db.withTransaction(async (tx) => {
        await recordActivityQuestEvent(createRepositories(tx), app.context.tables, auth.playerId, { templateIds: [2], delta: 3, now: clock.now });
      });
      // 推到 day1 截止之后（REFRESH_0500 + 172800s + 60s）
      clock.now = REFRESH_0500_MS + 172800_000 + 60_000;
      await app.context.db.withTransaction(async (tx) => {
        await recordActivityQuestEvent(createRepositories(tx), app.context.tables, auth.playerId, { templateIds: [1], delta: 5, now: clock.now });
      });
      const expiredClaim = await claimTemplate(app, auth.token, 2);
      expect(expiredClaim.statusCode).toBe(400);
      expect(expiredClaim.json().code).toBe('PREREQUISITE_NOT_MET');
      const view = await fetchActivity(app, auth.token);
      expect(view.dayIndex).toBe(2);
      expect(view.items.find((i) => i.id === 1)!.progress).toBe(0);
    } finally {
      await app.close();
    }
  });
});
