import { describe, expect, it } from 'vitest';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { z } from 'zod';
import {
  AuthResponseSchema,
  BattleReportSchema,
  CombatPowerBreakdownResponseSchema,
  CombatPowerCompareResponseSchema,
  DuelListResponseSchema,
  DuelMutationResponseSchema,
  DuelPermissionResponseSchema,
  HeroStatueWorshipResponseSchema,
  HeroStatuesResponseSchema,
  IconsResponseSchema,
  PlayerStateResponseSchema,
  PresetDuelListResponseSchema,
  PresetDuelMutationResponseSchema,
  ReportFavoriteResponseSchema,
  ReportListResponseSchema,
  ReportShareResponseSchema,
  ReportViewResponseSchema,
  SocialDirectoryResponseSchema,
  SocialFriendsResponseSchema,
  SocialRelationResponseSchema,
  SocialRelationsResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const TEST_JWT_SECRET = 'wp15-social-test-secret-0123456789abcdef';
const DEFAULT_NOW = Date.UTC(2026, 11, 22, 8, 0, 0);

interface TestContext {
  app: FastifyInstance;
  setNow: (value: number) => void;
  advance: (ms: number) => void;
  now: () => number;
}

async function createTestApp(initialNow = DEFAULT_NOW): Promise<TestContext> {
  let current = initialNow;
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => current,
    seedGenerator: () => 123456,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  return {
    app,
    setNow: (value) => {
      current = value;
    },
    advance: (ms) => {
      current += ms;
    },
    now: () => current,
  };
}

interface Player {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

async function registerPlayer(app: FastifyInstance, username: string): Promise<Player> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'wp15-password' },
  });
  expect(res.statusCode, res.body).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return {
    token: auth.token,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

async function inject<T>(
  app: FastifyInstance,
  schema: z.ZodType<T>,
  options: InjectOptions,
  expected = 200,
): Promise<T> {
  const res = await app.inject(options);
  expect(res.statusCode, `${options.method ?? 'GET'} ${options.url}: ${res.body}`).toBe(expected);
  return schema.parse(res.json());
}

async function getState(app: FastifyInstance, player: Player) {
  return inject(
    app,
    PlayerStateResponseSchema,
    { method: 'GET', url: '/api/v1/player/state', headers: player.headers },
  );
}

describe('WP15 好友切磋：权限、阻塞、幂等状态机与真实快照战报', () => {
  it('WP15 与 WP14B 共用唯一好友关系表并互相同步', async () => {
    const ctx = await createTestApp();
    try {
      const a = await registerPlayer(ctx.app, 'wp15_friend_union_a');
      const b = await registerPlayer(ctx.app, 'wp15_friend_union_b');

      await ctx.app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.wp15.profiles.insertDefaultIfMissing(a.playerId, ctx.now());
        await repos.wp15.profiles.update(a.playerId, {
          friendIdsJson: JSON.stringify([b.playerId]),
          updatedAt: ctx.now(),
        });
      });
      const migrated = await inject(ctx.app, SocialRelationsResponseSchema, {
        method: 'GET',
        url: '/api/v1/player/social-relations',
        headers: a.headers,
      });
      expect(migrated.friends.map((row) => row.id)).toContain(b.playerId);
      const migratedProfile = await ctx.app.context.db.withTransaction((tx) =>
        createRepositories(tx).wp15.profiles.findByPlayerId(a.playerId),
      );
      expect(migratedProfile?.friendIdsJson).toBe('[]');

      await inject(ctx.app, SocialRelationsResponseSchema, {
        method: 'PUT',
        url: '/api/v1/player/social-relations',
        headers: a.headers,
        payload: { targetPlayerId: b.playerId, relation: 'FRIEND', active: true },
      });

      const fromWp14b = await inject(ctx.app, SocialFriendsResponseSchema, {
        method: 'GET',
        url: '/api/v1/social/friends',
        headers: b.headers,
      });
      expect(fromWp14b.friends).toContainEqual(
        expect.objectContaining({ playerId: a.playerId, friend: true, following: true, follower: true }),
      );

      await inject(ctx.app, SocialRelationResponseSchema, {
        method: 'POST',
        url: '/api/v1/social/friends/unfollow',
        headers: b.headers,
        payload: { targetPlayerId: a.playerId },
      });
      const afterOneWay = await inject(ctx.app, SocialRelationsResponseSchema, {
        method: 'GET',
        url: '/api/v1/player/social-relations',
        headers: a.headers,
      });
      expect(afterOneWay.friends.map((row) => row.id)).not.toContain(b.playerId);

      await inject(ctx.app, SocialRelationResponseSchema, {
        method: 'POST',
        url: '/api/v1/social/friends/follow',
        headers: b.headers,
        payload: { targetPlayerId: a.playerId },
      });
      const mutualAgain = await inject(ctx.app, SocialRelationsResponseSchema, {
        method: 'GET',
        url: '/api/v1/player/social-relations',
        headers: a.headers,
      });
      expect(mutualAgain.friends.map((row) => row.id)).toContain(b.playerId);

      await inject(ctx.app, SocialRelationsResponseSchema, {
        method: 'PUT',
        url: '/api/v1/player/social-relations',
        headers: a.headers,
        payload: { targetPlayerId: b.playerId, relation: 'FRIEND', active: false },
      });
      const afterWp15Remove = await inject(ctx.app, SocialFriendsResponseSchema, {
        method: 'GET',
        url: '/api/v1/social/friends',
        headers: b.headers,
      });
      expect(afterWp15Remove.friends.map((row) => row.playerId)).not.toContain(a.playerId);
    } finally {
      await ctx.app.close();
    }
  });

  it('权限持久化、好友/同盟/屏蔽校验，接受→确认生成双方一致且可回放的 PVP 战报', async () => {
    const ctx = await createTestApp();
    try {
      const a = await registerPlayer(ctx.app, 'wp15_duel_a');
      const b = await registerPlayer(ctx.app, 'wp15_duel_b');
      const c = await registerPlayer(ctx.app, 'wp15_duel_c');

      // 默认权限为所有人，PUT 持久化后 GET 读到同一值
      const initialPermission = await inject(ctx.app, DuelPermissionResponseSchema, {
        method: 'GET',
        url: '/api/v1/player/duel-permission',
        headers: a.headers,
      });
      expect(initialPermission.permission).toBe('EVERYONE');
      expect(initialPermission.options).toHaveLength(4);

      await inject(
        ctx.app,
        DuelPermissionResponseSchema,
        {
          method: 'PUT',
          url: '/api/v1/player/duel-permission',
          headers: b.headers,
          payload: { permission: 'FRIENDS_ONLY' },
        },
      );
      const persisted = await inject(ctx.app, DuelPermissionResponseSchema, {
        method: 'GET',
        url: '/api/v1/player/duel-permission',
        headers: b.headers,
      });
      expect(persisted.permission).toBe('FRIENDS_ONLY');

      const stateA = await getState(ctx.app, a);
      const stateB = await getState(ctx.app, b);
      const formationA = stateA.formation.map((slot) => ({ ...slot }));
      const formationB = stateB.formation.map((slot) => ({ ...slot }));
      expect(formationA.length).toBeGreaterThan(0);
      expect(formationB.length).toBeGreaterThan(0);

      // 仅好友：非好友 C 被拒绝；添加好友后 A 可邀请
      const denied = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/duels/invite',
        headers: a.headers,
        payload: { targetPlayerId: b.playerId, formation: formationA },
      });
      expect(denied.statusCode).toBe(403);
      expect(denied.json().code).toBe('FORBIDDEN');
      expect(denied.json().details.reason).toBe('TARGET_FRIENDS_ONLY');

      const relations = await inject(ctx.app, SocialRelationsResponseSchema, {
        method: 'PUT',
        url: '/api/v1/player/social-relations',
        headers: a.headers,
        payload: { targetPlayerId: b.playerId, relation: 'FRIEND', active: true },
      });
      expect(relations.friends.map((row) => row.id)).toContain(b.playerId);
      const directory = await inject(ctx.app, SocialDirectoryResponseSchema, {
        method: 'GET',
        url: `/api/v1/player/social-directory?query=${encodeURIComponent('wp15')}`,
        headers: a.headers,
      });
      expect(directory.players.some((row) => row.id === b.playerId)).toBe(true);

      // 忙线：A→B 待处理时 C 不能再向 B 发起（B 改回所有人）
      await inject(ctx.app, DuelPermissionResponseSchema, {
        method: 'PUT',
        url: '/api/v1/player/duel-permission',
        headers: b.headers,
        payload: { permission: 'EVERYONE' },
      });
      const invite = await inject(
        ctx.app,
        DuelMutationResponseSchema,
        {
          method: 'POST',
          url: '/api/v1/duels/invite',
          headers: a.headers,
          payload: {
            targetPlayerId: b.playerId,
            formation: formationA,
            firstMover: 'INVITER',
            requestId: 'invite-fixed-1',
          },
        },
        200,
      );
      expect(invite.duel.status).toBe('PENDING');
      const inviteRetry = await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: '/api/v1/duels/invite',
        headers: a.headers,
        payload: {
          targetPlayerId: b.playerId,
          formation: formationA,
          firstMover: 'INVITER',
          requestId: 'invite-fixed-1',
        },
      });
      expect(inviteRetry.duel.id).toBe(invite.duel.id);

      const busy = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/duels/invite',
        headers: c.headers,
        payload: { targetPlayerId: b.playerId, formation: (await getState(ctx.app, c)).formation },
      });
      expect(busy.statusCode).toBe(409);
      expect(busy.json().details.reason).toBe('BUSY');

      // 接受（幂等）并记录真实阵容；确认后由同一 PVP 引擎结算，无竞技场排名/奖励副作用
      const stateBefore = await getState(ctx.app, a);
      const accepted = await inject(
        ctx.app,
        DuelMutationResponseSchema,
        {
          method: 'POST',
          url: `/api/v1/duels/${invite.duel.id}/accept`,
          headers: b.headers,
          payload: { formation: formationB },
        },
      );
      expect(accepted.duel.status).toBe('ACCEPTED');
      const acceptedAgain = await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/duels/${invite.duel.id}/accept`,
        headers: b.headers,
        payload: { formation: formationB },
      });
      expect(acceptedAgain.duel.status).toBe('ACCEPTED');

      const finished = await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/duels/${invite.duel.id}/reply`,
        headers: a.headers,
        payload: { decision: 'CONFIRM' },
      });
      expect(finished.duel.status).toBe('FINISHED');
      expect(finished.duel.firstMover).toBe('PLAYER');
      expect(finished.duel.seed).toBe(123456);
      expect(finished.battleReport).not.toBeNull();
      BattleReportSchema.parse(finished.battleReport!);
      expect(finished.replayId).not.toBeNull();
      expect(finished.rewards).toEqual([]);

      const finishedAgain = await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/duels/${invite.duel.id}/reply`,
        headers: a.headers,
        payload: { decision: 'CONFIRM' },
      });
      expect(finishedAgain.replayId).toBe(finished.replayId);
      expect(finishedAgain.battleReport).toEqual(finished.battleReport);

      // 双方各自拿到同一份权威战报，但 replay 归属各自
      const replayA = await inject(ctx.app, z.object({ report: BattleReportSchema, id: z.string() }), {
        method: 'GET',
        url: `/api/v1/replays/${finished.replayId!}`,
        headers: a.headers,
      });
      const listB = await inject(ctx.app, DuelListResponseSchema, {
        method: 'GET',
        url: '/api/v1/duels',
        headers: b.headers,
      });
      const finishedForB = listB.duels.find((row) => row.id === invite.duel.id)!;
      expect(finishedForB.replayId).not.toBeNull();
      const replayB = await inject(ctx.app, z.object({ report: BattleReportSchema, id: z.string() }), {
        method: 'GET',
        url: `/api/v1/replays/${finishedForB.replayId!}`,
        headers: b.headers,
      });
      expect(replayB.report).toEqual(replayA.report);
      expect(finishedForB.battleReport).toEqual(finished.battleReport);

      const stateAfter = await getState(ctx.app, a);
      expect(stateAfter.player.copper).toBe(stateBefore.player.copper);
      expect(stateAfter.player.gold).toBe(stateBefore.player.gold);
      const arenaEntries = await ctx.app.context.db.withTransaction(async (tx) =>
        createRepositories(tx).p5.arena.listEntries(),
      );
      expect(arenaEntries).toHaveLength(0);
    } finally {
      await ctx.app.close();
    }
  });

  it('取消、重发、拒绝、超时与屏蔽均按状态机工作', async () => {
    const ctx = await createTestApp();
    try {
      const a = await registerPlayer(ctx.app, 'wp15_state_a');
      const b = await registerPlayer(ctx.app, 'wp15_state_b');
      const formA = (await getState(ctx.app, a)).formation;

      // 取消（幂等）
      const inv1 = await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: '/api/v1/duels/invite',
        headers: a.headers,
        payload: { targetPlayerId: b.playerId, formation: formA },
      });
      const cancelled = await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/duels/${inv1.duel.id}/cancel`,
        headers: a.headers,
        payload: {},
      });
      expect(cancelled.duel.status).toBe('CANCELLED');
      const cancelledAgain = await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/duels/${inv1.duel.id}/cancel`,
        headers: b.headers,
        payload: {},
      });
      expect(cancelledAgain.duel.status).toBe('CANCELLED');

      // 重发与拒绝
      const inv2 = await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: '/api/v1/duels/invite',
        headers: a.headers,
        payload: { targetPlayerId: b.playerId, formation: formA },
      });
      const reposted = await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/duels/${inv2.duel.id}/repost`,
        headers: a.headers,
        payload: {},
      });
      expect(reposted.duel.repostCount).toBe(1);
      const declined = await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/duels/${inv2.duel.id}/reply`,
        headers: b.headers,
        payload: { decision: 'DECLINE' },
      });
      expect(declined.duel.status).toBe('DECLINED');

      // 超时：推进时钟后 GET 将 PENDING 置为 EXPIRED
      const inv3 = await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: '/api/v1/duels/invite',
        headers: a.headers,
        payload: { targetPlayerId: b.playerId, formation: formA, expiresInSec: 15 },
      });
      ctx.advance(20_000);
      const list = await inject(ctx.app, DuelListResponseSchema, {
        method: 'GET',
        url: '/api/v1/duels',
        headers: a.headers,
      });
      expect(list.duels.find((row) => row.id === inv3.duel.id)?.status).toBe('EXPIRED');

      // 屏蔽与关闭权限
      await inject(ctx.app, SocialRelationsResponseSchema, {
        method: 'PUT',
        url: '/api/v1/player/social-relations',
        headers: b.headers,
        payload: { targetPlayerId: a.playerId, relation: 'BLOCK', active: true },
      });
      const blocked = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/duels/invite',
        headers: a.headers,
        payload: { targetPlayerId: b.playerId, formation: formA },
      });
      expect(blocked.statusCode).toBe(403);
      expect(blocked.json().details.reason).toBe('BLOCKED');

      await inject(ctx.app, SocialRelationsResponseSchema, {
        method: 'PUT',
        url: '/api/v1/player/social-relations',
        headers: b.headers,
        payload: { targetPlayerId: a.playerId, relation: 'BLOCK', active: false },
      });
      await inject(ctx.app, DuelPermissionResponseSchema, {
        method: 'PUT',
        url: '/api/v1/player/duel-permission',
        headers: a.headers,
        payload: { permission: 'CLOSED' },
      });
      const closed = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/duels/invite',
        headers: a.headers,
        payload: { targetPlayerId: b.playerId, formation: formA },
      });
      expect(closed.statusCode).toBe(403);
      expect(closed.json().details.reason).toBe('INVITER_CLOSED');

      // 非法阵容（未拥有武将）与自邀
      await inject(ctx.app, DuelPermissionResponseSchema, {
        method: 'PUT',
        url: '/api/v1/player/duel-permission',
        headers: a.headers,
        payload: { permission: 'EVERYONE' },
      });
      const badFormation = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/duels/invite',
        headers: a.headers,
        payload: { targetPlayerId: b.playerId, formation: [{ slot: 0, heroId: 'not-owned' }] },
      });
      expect(badFormation.statusCode).toBe(400);
      expect(badFormation.json().code).toBe('FORMATION_INVALID');
      const self = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/duels/invite',
        headers: a.headers,
        payload: { targetPlayerId: a.playerId, formation: formA },
      });
      expect(self.statusCode).toBe(409);
    } finally {
      await ctx.app.close();
    }
  });
});

describe('WP15 预设对决：81 预设池、骰子/阵位/超时与同 seed 可复现', () => {
  it('报名→邀请码加入→选将→掷骰→布阵→权威 PVP 结算与公平快照', async () => {
    const ctx = await createTestApp();
    try {
      const a = await registerPlayer(ctx.app, 'wp15_preset_a');
      const b = await registerPlayer(ctx.app, 'wp15_preset_b');
      const list = await inject(ctx.app, PresetDuelListResponseSchema, {
        method: 'GET',
        url: '/api/v1/preset-duels',
        headers: a.headers,
      });
      expect(list.pool).toHaveLength(81);
      expect(list.poolSize).toBe(81);
      expect(list.pool.every((row) => row.level === 60 && row.star === 6)).toBe(true);

      const created = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: '/api/v1/preset-duels/register',
        headers: a.headers,
        payload: { requestId: 'preset-open-1' },
      });
      expect(created.match.status).toBe('OPEN');
      expect(created.match.inviteCode).toMatch(/^[A-Z0-9]{6}$/);
      const retryRegister = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: '/api/v1/preset-duels/register',
        headers: a.headers,
        payload: { requestId: 'preset-open-1' },
      });
      expect(retryRegister.match.id).toBe(created.match.id);

      const joined = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: '/api/v1/preset-duels/register',
        headers: b.headers,
        payload: { inviteCode: created.match.inviteCode, requestId: 'preset-join-1' },
      });
      expect(joined.match.status).toBe('SELECTING');
      expect(joined.match.guest?.id).toBe(b.playerId);

      const selectA = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/preset-duels/${created.match.id}/select`,
        headers: a.headers,
        payload: { presetIds: [1, 2, 3] },
      });
      expect(selectA.match.status).toBe('SELECTING');
      const selectB = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/preset-duels/${created.match.id}/select`,
        headers: b.headers,
        payload: { presetIds: [4, 5, 6] },
      });
      expect(selectB.match.status).toBe('POSITIONING');
      expect(selectB.match.seed).not.toBeNull();
      expect(selectB.match.hostDice).toBeGreaterThanOrEqual(1);
      expect(selectB.match.hostDice).toBeLessThanOrEqual(6);
      expect(selectB.match.guestDice).toBeGreaterThanOrEqual(1);
      expect(selectB.match.guestDice).toBeLessThanOrEqual(6);
      expect(selectB.match.firstMover).not.toBeNull();

      const formA = [
        { slot: 0, presetId: 1 },
        { slot: 1, presetId: 2 },
        { slot: 3, presetId: 3 },
      ];
      const formB = [
        { slot: 0, presetId: 4 },
        { slot: 1, presetId: 5 },
        { slot: 3, presetId: 6 },
      ];
      const placedA = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/preset-duels/${created.match.id}/formation`,
        headers: a.headers,
        payload: { formation: formA },
      });
      expect(placedA.match.status).toBe('POSITIONING');

      const stateABefore = await getState(ctx.app, a);
      const stateBBefore = await getState(ctx.app, b);
      const finished = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/preset-duels/${created.match.id}/formation`,
        headers: b.headers,
        payload: { formation: formB },
      });
      expect(finished.match.status).toBe('FINISHED');
      expect(finished.battleReport).not.toBeNull();
      expect(finished.match.replayId).not.toBeNull();
      expect(finished.rewards).toHaveLength(1);
      expect(finished.battleReport!.summary.winnerSide).toBe(finished.match.winnerSide);
      expect(finished.battleReport!.finalUnits).toHaveLength(6);
      expect(finished.battleReport!.finalUnits.every((unit) => unit.id.startsWith('preset_'))).toBe(true);
      const finishedAgain = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/preset-duels/${created.match.id}/formation`,
        headers: b.headers,
        payload: { formation: formB },
      });
      expect(finishedAgain.replayId).toBe(finished.match.replayId);
      expect(finishedAgain.rewards).toEqual(finished.rewards);

      const stateAAfter = await getState(ctx.app, a);
      const stateBAfter = await getState(ctx.app, b);
      expect(stateAAfter.player.copper).toBeGreaterThan(stateABefore.player.copper);
      expect(stateBAfter.player.copper).toBeGreaterThan(stateBBefore.player.copper);

      // 公平性：即使把 A 自己武将升到高等级，相同预设/种子仍生成完全相同战报
      const heroA = stateAAfter.heroes[0]!;
      const boosted = await inject(ctx.app, z.object({ hero: z.object({ level: z.number() }), playerState: PlayerStateResponseSchema }), {
        method: 'POST',
        url: `/api/v1/heroes/${heroA.id}/level-up`,
        headers: a.headers,
        payload: { steps: 10 },
      });
      expect(boosted.hero.level).toBeGreaterThanOrEqual(heroA.level + 1);

      const c = await registerPlayer(ctx.app, 'wp15_preset_c');
      const d = await registerPlayer(ctx.app, 'wp15_preset_d');
      const open2 = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: '/api/v1/preset-duels/register',
        headers: c.headers,
        payload: {},
      });
      await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: '/api/v1/preset-duels/register',
        headers: d.headers,
        payload: { inviteCode: open2.match.inviteCode },
      });
      await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/preset-duels/${open2.match.id}/select`,
        headers: c.headers,
        payload: { presetIds: [1, 2, 3] },
      });
      await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/preset-duels/${open2.match.id}/select`,
        headers: d.headers,
        payload: { presetIds: [4, 5, 6] },
      });
      await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/preset-duels/${open2.match.id}/formation`,
        headers: c.headers,
        payload: { formation: formA },
      });
      const finished2 = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/preset-duels/${open2.match.id}/formation`,
        headers: d.headers,
        payload: { formation: formB },
      });
      expect(finished2.battleReport).toEqual(finished.battleReport);
    } finally {
      await ctx.app.close();
    }
  });

  it('超时与取消进入终态，过期后不能再继续推进', async () => {
    const ctx = await createTestApp();
    try {
      const a = await registerPlayer(ctx.app, 'wp15_timeout_a');
      const b = await registerPlayer(ctx.app, 'wp15_timeout_b');
      const open = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: '/api/v1/preset-duels/register',
        headers: a.headers,
        payload: {},
      });
      const joined = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: '/api/v1/preset-duels/register',
        headers: b.headers,
        payload: { inviteCode: open.match.inviteCode },
      });
      expect(joined.match.status).toBe('SELECTING');
      ctx.advance(61_000);
      const list = await inject(ctx.app, PresetDuelListResponseSchema, {
        method: 'GET',
        url: '/api/v1/preset-duels',
        headers: a.headers,
      });
      expect(list.matches.find((row) => row.id === open.match.id)?.status).toBe('EXPIRED');

      // 新开一局并取消
      ctx.setNow(DEFAULT_NOW + 120_000);
      const open2 = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: '/api/v1/preset-duels/register',
        headers: a.headers,
        payload: {},
      });
      const cancelled = await inject(ctx.app, PresetDuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/preset-duels/${open2.match.id}/cancel`,
        headers: a.headers,
        payload: {},
      });
      expect(cancelled.match.status).toBe('CANCELLED');
      const late = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/preset-duels/register',
        headers: b.headers,
        payload: { inviteCode: open2.match.inviteCode },
      });
      expect(late.statusCode).toBe(409);
    } finally {
      await ctx.app.close();
    }
  });
});

describe('WP15 英雄雕像膜拜：4 档表、5:00 周期、30 次收回与幂等发奖', () => {
  it('四档奖励与三模式可读，膜拜走 applyRewards 幂等发奖，30 次收回并次日 5:00 重置', async () => {
    const ctx = await createTestApp(Date.UTC(2026, 11, 22, 7, 0, 0));
    try {
      const a = await registerPlayer(ctx.app, 'wp15_statue_a');
      const before = await getState(ctx.app, a);
      const overview = await inject(ctx.app, HeroStatuesResponseSchema, {
        method: 'GET',
        url: '/api/v1/hero-statues',
        headers: a.headers,
      });
      expect(overview.statues).toHaveLength(4);
      expect(overview.modes.map((mode) => mode.label)).toEqual(['全服膜拜', '本服荣耀', '独孤求败']);
      expect(overview.dailyLimit).toBe(30);
      expect(overview.globalCap).toBe(30);
      expect(overview.statues.every((statue) => statue.rewards[0]?.amount === 15)).toBe(true);

      const first = await inject(ctx.app, HeroStatueWorshipResponseSchema, {
        method: 'POST',
        url: '/api/v1/hero-statues/2/worship',
        headers: a.headers,
        payload: { requestId: 'worship-fixed-1' },
      });
      expect(first.rewards).toEqual([{ type: 'GOLD', amount: 15 }]);
      expect(first.todayUsed).toBe(1);
      expect(first.idempotent).toBe(false);
      expect(first.sourceAction).toBe('Tianxiadiyi');
      expect(first.playerState.player.gold).toBe(before.player.gold + 15);

      const retry = await inject(ctx.app, HeroStatueWorshipResponseSchema, {
        method: 'POST',
        url: '/api/v1/hero-statues/2/worship',
        headers: a.headers,
        payload: { requestId: 'worship-fixed-1' },
      });
      expect(retry.idempotent).toBe(true);
      expect(retry.playerState.player.gold).toBe(first.playerState.player.gold);

      let last = first;
      for (let i = 2; i <= 30; i += 1) {
        last = await inject(ctx.app, HeroStatueWorshipResponseSchema, {
          method: 'POST',
          url: '/api/v1/hero-statues/2/worship',
          headers: a.headers,
          payload: { requestId: `worship-fixed-${i}` },
        });
      }
      expect(last.todayUsed).toBe(30);
      expect(last.statueArchived).toBe(true);
      expect(last.playerState.player.gold).toBe(before.player.gold + 30 * 15);

      const over = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/hero-statues/4/worship',
        headers: a.headers,
        payload: {},
      });
      expect(over.statusCode).toBe(400);
      expect(over.json().code).toBe('PREREQUISITE_NOT_MET');

      const b = await registerPlayer(ctx.app, 'wp15_statue_b');
      const bView = await inject(ctx.app, HeroStatuesResponseSchema, {
        method: 'GET',
        url: '/api/v1/hero-statues',
        headers: b.headers,
      });
      expect(bView.statues.find((statue) => statue.id === '2')?.archived).toBe(true);

      // 跨过次日 05:00 后周期重置（08:00 推进 23h → 次日 07:00 已过 5:00）
      ctx.advance(23 * 3_600_000);
      const reset = await inject(ctx.app, HeroStatuesResponseSchema, {
        method: 'GET',
        url: '/api/v1/hero-statues',
        headers: a.headers,
      });
      expect(reset.cycleKey).toBe('2026-12-23');
      expect(reset.todayUsed).toBe(0);
      expect(reset.statues.find((statue) => statue.id === '2')?.archived).toBe(false);
      const nextCycle = await inject(ctx.app, HeroStatueWorshipResponseSchema, {
        method: 'POST',
        url: '/api/v1/hero-statues/137/worship',
        headers: a.headers,
        payload: {},
      });
      expect(nextCycle.todayUsed).toBe(1);
    } finally {
      await ctx.app.close();
    }
  });
});

describe('WP15 战力构成/对比 与 战报收藏/分享/脱敏', () => {
  it('8 类拆解与权威战力严格对账、档位确定，对比返回 8 类差值', async () => {
    const ctx = await createTestApp();
    try {
      const a = await registerPlayer(ctx.app, 'wp15_power_a');
      const b = await registerPlayer(ctx.app, 'wp15_power_b');
      const stateA = await getState(ctx.app, a);
      const breakdown = await inject(ctx.app, CombatPowerBreakdownResponseSchema, {
        method: 'GET',
        url: '/api/v1/player/combat-power-breakdown',
        headers: a.headers,
      });
      expect(breakdown.entries).toHaveLength(8);
      expect(breakdown.totalCombatPower).toBe(stateA.player.combatPower);
      expect(breakdown.reconciliation).toEqual({
        categorySum: breakdown.totalCombatPower,
        delta: 0,
      });
      expect(breakdown.entries.map((entry) => entry.key)).toEqual([
        'startech',
        'equipment',
        'spirit',
        'recruit',
        'artifact',
        'amulet',
        'divinestar',
        'armystar',
      ]);
      expect(breakdown.entries.every((entry) => ['S', 'A', 'B', 'C'].includes(entry.rank))).toBe(true);

      const again = await inject(ctx.app, CombatPowerBreakdownResponseSchema, {
        method: 'GET',
        url: '/api/v1/player/combat-power-breakdown',
        headers: a.headers,
      });
      expect(again).toEqual(breakdown);

      const compare = await inject(ctx.app, CombatPowerCompareResponseSchema, {
        method: 'POST',
        url: '/api/v1/player/combat-power-compare',
        headers: a.headers,
        payload: { targetPlayerId: b.playerId },
      });
      expect(compare.mine).toEqual(breakdown);
      expect(compare.deltas).toHaveLength(8);
      expect(compare.deltas.every((row) => row.myValue >= 0 && row.targetValue >= 0)).toBe(true);

      const selfCompare = await inject(ctx.app, CombatPowerCompareResponseSchema, {
        method: 'POST',
        url: '/api/v1/player/combat-power-compare',
        headers: a.headers,
        payload: { targetPlayerId: a.playerId },
      });
      expect(selfCompare.deltas.every((row) => row.delta === 0 && row.advantage === 'EVEN')).toBe(true);

      const missing = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/player/combat-power-compare',
        headers: a.headers,
        payload: { targetPlayerId: 'missing-player' },
      });
      expect(missing.statusCode).toBe(404);
    } finally {
      await ctx.app.close();
    }
  });

  it('战报收藏/公开列表/脱敏分享/过期提示/引擎版本不兼容提示', async () => {
    const ctx = await createTestApp();
    try {
      const a = await registerPlayer(ctx.app, 'wp15_report_a');
      const b = await registerPlayer(ctx.app, 'wp15_report_b');
      const stateA = await getState(ctx.app, a);
      const stateB = await getState(ctx.app, b);
      const formA = stateA.formation;
      const formB = stateB.formation;

      const invite = await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: '/api/v1/duels/invite',
        headers: a.headers,
        payload: { targetPlayerId: b.playerId, formation: formA },
      });
      await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/duels/${invite.duel.id}/accept`,
        headers: b.headers,
        payload: { formation: formB },
      });
      const finished = await inject(ctx.app, DuelMutationResponseSchema, {
        method: 'POST',
        url: `/api/v1/duels/${invite.duel.id}/reply`,
        headers: a.headers,
        payload: { decision: 'CONFIRM' },
      });
      const reportId = finished.replayId!;

      const mine = await inject(ctx.app, ReportListResponseSchema, {
        method: 'GET',
        url: '/api/v1/reports?scope=mine',
        headers: a.headers,
      });
      expect(mine.reports.some((row) => row.id === reportId)).toBe(true);
      expect(mine.totals.mine).toBeGreaterThanOrEqual(1);

      const fav = await inject(ctx.app, ReportFavoriteResponseSchema, {
        method: 'POST',
        url: `/api/v1/reports/${reportId}/favorite`,
        headers: a.headers,
        payload: {},
      });
      expect(fav.favorite).toBe(true);
      const favAgain = await inject(ctx.app, ReportFavoriteResponseSchema, {
        method: 'POST',
        url: `/api/v1/reports/${reportId}/favorite`,
        headers: a.headers,
        payload: { favorite: true },
      });
      expect(favAgain.favorite).toBe(true);
      const favorites = await inject(ctx.app, ReportListResponseSchema, {
        method: 'GET',
        url: '/api/v1/reports?scope=favorites',
        headers: a.headers,
      });
      expect(favorites.reports.map((row) => row.id)).toContain(reportId);

      const share = await inject(ctx.app, ReportShareResponseSchema, {
        method: 'POST',
        url: `/api/v1/reports/${reportId}/share`,
        headers: a.headers,
        payload: { expiresInSec: 600, visibility: 'PUBLIC' },
      });
      expect(share.token.length).toBeGreaterThan(20);
      expect(share.viewPath).toContain(`/api/v1/reports/${reportId}/view?token=`);

      // 公开列表对 B 可见，B 可收藏
      const publicList = await inject(ctx.app, ReportListResponseSchema, {
        method: 'GET',
        url: '/api/v1/reports?scope=public',
        headers: b.headers,
      });
      expect(publicList.reports.some((row) => row.id === reportId)).toBe(true);
      const bFav = await inject(ctx.app, ReportFavoriteResponseSchema, {
        method: 'POST',
        url: `/api/v1/reports/${reportId}/favorite`,
        headers: b.headers,
        payload: {},
      });
      expect(bFav.favorite).toBe(true);

      // 无 token 非本人不可看；有 token 的公开观看得到脱敏报告
      const noToken = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/reports/${reportId}/view`,
      });
      expect(noToken.statusCode).toBe(403);

      const publicView = await inject(ctx.app, ReportViewResponseSchema, {
        method: 'GET',
        url: share.viewPath,
      });
      expect(publicView.status).toBe('OK');
      expect(publicView.sanitized).toBe(true);
      expect(publicView.report).not.toBeNull();
      const sanitizedJson = JSON.stringify(publicView.report);
      expect(sanitizedJson).not.toContain(stateA.heroes[0]!.id);
      expect(sanitizedJson).not.toContain(stateB.heroes[0]!.id);
      expect(publicView.report!.finalUnits.every((unit) => /^(ally|foe)_/.test(unit.id))).toBe(true);

      const ownerView = await inject(ctx.app, ReportViewResponseSchema, {
        method: 'GET',
        url: `/api/v1/reports/${reportId}/view`,
        headers: a.headers,
      });
      expect(ownerView.sanitized).toBe(false);
      expect(ownerView.report).toEqual(finished.battleReport);

      // 取消收藏幂等
      const unfav = await inject(ctx.app, ReportFavoriteResponseSchema, {
        method: 'DELETE',
        url: `/api/v1/reports/${reportId}/favorite`,
        headers: b.headers,
      });
      expect(unfav.favorite).toBe(false);
      const unfavAgain = await inject(ctx.app, ReportFavoriteResponseSchema, {
        method: 'DELETE',
        url: `/api/v1/reports/${reportId}/favorite`,
        headers: b.headers,
      });
      expect(unfavAgain.favorite).toBe(false);

      // 过期提示
      ctx.advance(601_000);
      const expiredView = await inject(ctx.app, ReportViewResponseSchema, {
        method: 'GET',
        url: share.viewPath,
      });
      expect(expiredView.status).toBe('EXPIRED');
      expect(expiredView.report).toBeNull();
      expect(expiredView.message).toContain('过期');

      // 引擎版本不兼容：旧引擎战报列表标红、本人查看返回 INCOMPATIBLE、分享被拒绝
      const oldReportId = 'legacy-incompatible-report';
      await ctx.app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).replays.create({
          id: oldReportId,
          playerId: a.playerId,
          opponentId: null,
          mode: 'PVP',
          stageId: 'arena',
          seed: 7,
          won: true,
          reportJson: JSON.stringify({
            engineVersion: '0.9.0',
            mode: 'PVP',
            seed: 7,
            firstMover: 'PLAYER',
            maxRounds: 20,
            maxRage: 100,
            setupEvents: [],
            rounds: [],
            finalUnits: [],
            summary: {},
          }),
          rewardsJson: '[]',
          createdAt: ctx.now(),
        });
      });
      const incompatibleList = await inject(ctx.app, ReportListResponseSchema, {
        method: 'GET',
        url: '/api/v1/reports?scope=mine',
        headers: a.headers,
      });
      const legacySummary = incompatibleList.reports.find((row) => row.id === oldReportId);
      expect(legacySummary?.compatible).toBe(false);
      expect(legacySummary?.message).toContain('不兼容');
      const legacyView = await inject(ctx.app, ReportViewResponseSchema, {
        method: 'GET',
        url: `/api/v1/reports/${oldReportId}/view`,
        headers: a.headers,
      });
      expect(legacyView.status).toBe('INCOMPATIBLE');
      expect(legacyView.report).toBeNull();
      const legacyShare = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/reports/${oldReportId}/share`,
        headers: a.headers,
        payload: {},
      });
      expect(legacyShare.statusCode).toBe(400);
      expect(legacyShare.json().details.reason).toBe('ENGINE_VERSION_MISMATCH');
    } finally {
      await ctx.app.close();
    }
  });

  it('头像切换执行模板存在与拥有校验', async () => {
    const ctx = await createTestApp();
    try {
      const a = await registerPlayer(ctx.app, 'wp15_icon_a');
      const icons = await inject(ctx.app, IconsResponseSchema, {
        method: 'GET',
        url: '/api/v1/icons',
        headers: a.headers,
      });
      expect(icons.icons).toHaveLength(2);
      // ref: device/icon_templates.json icon=1000（默认女性英雄头像）/1001（默认男性英雄头像），profile 默认 1001
      expect(icons.currentIconId).toBe('1001');
      const switched = await inject(ctx.app, IconsResponseSchema, {
        method: 'POST',
        url: '/api/v1/player/icon',
        headers: a.headers,
        payload: { iconId: 1000 },
      });
      expect(switched.currentIconId).toBe('1000');
      expect(switched.icons.find((item) => item.id === '1000')?.active).toBe(true);

      const missing = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/player/icon',
        headers: a.headers,
        payload: { iconId: 9999 },
      });
      expect(missing.statusCode).toBe(404);

      await ctx.app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.wp15.profiles.update(a.playerId, {
          ownedIconIdsJson: '["1001"]',
          updatedAt: ctx.now(),
        });
      });
      const unowned = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/player/icon',
        headers: a.headers,
        payload: { iconId: '1000' },
      });
      expect(unowned.statusCode).toBe(400);
      expect(unowned.json().code).toBe('PREREQUISITE_NOT_MET');
    } finally {
      await ctx.app.close();
    }
  });
});

describe('WP15 鉴权边界', () => {
  it('未登录访问 WP15 权威接口统一 401', async () => {
    const ctx = await createTestApp();
    try {
      const routes: Array<[string, string]> = [
        ['GET', '/api/v1/player/duel-permission'],
        ['GET', '/api/v1/icons'],
        ['GET', '/api/v1/duels'],
        ['GET', '/api/v1/preset-duels'],
        ['GET', '/api/v1/hero-statues'],
        ['GET', '/api/v1/player/combat-power-breakdown'],
        ['GET', '/api/v1/reports'],
      ];
      for (const [method, url] of routes) {
        const res = await ctx.app.inject({ method: method as 'GET', url });
        expect(res.statusCode, `${method} ${url}`).toBe(401);
      }
    } finally {
      await ctx.app.close();
    }
  });
});
