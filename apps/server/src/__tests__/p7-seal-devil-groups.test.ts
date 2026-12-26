/**
 * R3-B 36 封魔 · 多人组队开房协作副本 服务端集成测试（真实 Fastify + 临时 SQLite）。
 *
 * 覆盖：建房/公开列表/详情权限、公开/邀请码/直邀加入、满员与重复加入、准备与房主转移/解散、
 * 设定挑战目标（重置准备状态）、全队共享 Boss 血量与伤害累计、结算排行与领奖、重复领奖拒绝、
 * Boss 击败自动结算与全队通关奖励、跨日过期、单人等价路径与参数校验。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  P7SealDevilGroupClaimResponseSchema,
  P7SealDevilGroupFightResponseSchema,
  P7SealDevilGroupInviteResponseSchema,
  P7SealDevilGroupLeaveResponseSchema,
  P7SealDevilGroupListResponseSchema,
  P7SealDevilGroupResponseSchema,
  P7SealDevilGroupSettleResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';

const TEST_JWT_SECRET = 'p7-seal-devil-groups-test-secret-0123456789';
const BASE = '/api/v1/p7/pve-towers/seal-devil';
const GROUPS = `${BASE}/groups`;

let app: FastifyInstance;
let tempDir: string;
let currentNowMs = Date.UTC(2026, 11, 19, 8, 0, 0);

async function removeTempDir(dir: string, maxWaitMs = 15_000): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 0 });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if ((code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY') || Date.now() >= deadline) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

interface GuestSession {
  playerId: string;
  headers: Record<string, string>;
}

async function createGuest(level = 34): Promise<GuestSession> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = ? WHERE id = ?',
    args: [level, auth.playerId],
  });
  return {
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

async function boostPlayerForTest(
  playerId: string,
  opts: { gold?: number; stamina?: number; heroLevel?: number } = {},
): Promise<void> {
  await app.context.db.client.execute({
    sql: 'UPDATE players SET gold = ?, copper = 500000, spirit = 50000, stamina = ?, max_stamina = 500 WHERE id = ?',
    args: [opts.gold ?? 5000, opts.stamina ?? 300, playerId],
  });
  if (opts.heroLevel) {
    await app.context.db.client.execute({
      sql: 'UPDATE player_heroes SET level = ?, star = 5 WHERE player_id = ?',
      args: [opts.heroLevel, playerId],
    });
  }
}

function parseJson<T>(
  schema: { parse: (v: unknown) => T },
  res: { statusCode: number; body: string },
  expected = 200,
): T {
  if (res.statusCode !== expected) {
    throw new Error(`期望 HTTP ${expected}，实际 ${res.statusCode}：${res.body}`);
  }
  return schema.parse(JSON.parse(res.body) as unknown);
}

function errorCode(res: { body: string }): string {
  return (JSON.parse(res.body) as { code: string }).code;
}

async function createGroup(
  headers: Record<string, string>,
  payload: Record<string, unknown> = {},
): Promise<ReturnType<typeof P7SealDevilGroupResponseSchema.parse>> {
  return parseJson(
    P7SealDevilGroupResponseSchema,
    await app.inject({ method: 'POST', url: GROUPS, headers, payload }),
  );
}

async function joinGroup(
  headers: Record<string, string>,
  payload: Record<string, unknown>,
): Promise<ReturnType<typeof P7SealDevilGroupResponseSchema.parse>> {
  return parseJson(
    P7SealDevilGroupResponseSchema,
    await app.inject({ method: 'POST', url: `${GROUPS}/join`, headers, payload }),
  );
}

async function setReady(
  headers: Record<string, string>,
  groupId: string,
  ready: boolean,
): Promise<ReturnType<typeof P7SealDevilGroupResponseSchema.parse>> {
  return parseJson(
    P7SealDevilGroupResponseSchema,
    await app.inject({ method: 'POST', url: `${GROUPS}/${groupId}/ready`, headers, payload: { ready } }),
  );
}

async function getGroup(
  headers: Record<string, string>,
  groupId: string,
): Promise<ReturnType<typeof P7SealDevilGroupResponseSchema.parse>> {
  return parseJson(
    P7SealDevilGroupResponseSchema,
    await app.inject({ method: 'GET', url: `${GROUPS}/${groupId}`, headers }),
  );
}

async function fightGroup(
  headers: Record<string, string>,
  groupId: string,
): Promise<ReturnType<typeof P7SealDevilGroupFightResponseSchema.parse>> {
  return parseJson(
    P7SealDevilGroupFightResponseSchema,
    await app.inject({ method: 'POST', url: `${GROUPS}/${groupId}/fight`, headers, payload: {} }),
  );
}

async function settleGroup(
  headers: Record<string, string>,
  groupId: string,
): Promise<ReturnType<typeof P7SealDevilGroupSettleResponseSchema.parse>> {
  return parseJson(
    P7SealDevilGroupSettleResponseSchema,
    await app.inject({ method: 'POST', url: `${GROUPS}/${groupId}/settle`, headers, payload: {} }),
  );
}

async function claimGroup(
  headers: Record<string, string>,
  groupId: string,
  expected = 200,
): Promise<ReturnType<typeof P7SealDevilGroupClaimResponseSchema.parse>> {
  return parseJson(
    P7SealDevilGroupClaimResponseSchema,
    await app.inject({ method: 'POST', url: `${GROUPS}/${groupId}/claim`, headers, payload: {} }),
    expected,
  );
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-p7-seal-devil-groups-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'seal-groups.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => 20261219,
    now: () => currentNowMs,
    heartbeatIntervalMs: 40,
  });
}, 30_000);

afterAll(async () => {
  try {
    await app.close();
  } catch {
    // ignore
  }
  await new Promise((resolve) => setTimeout(resolve, 120));
  await removeTempDir(tempDir);
}, 30_000);

describe('36 封魔组队：建房 / 公开列表 / 详情权限 / 邀请与加入', () => {
  it('房主建房初始为等待准备，公开房间出现在列表，私有房间仅受邀者可加入', async () => {
    const host = await createGuest();
    const guest = await createGuest();
    const outsider = await createGuest();

    const created = await createGroup(host.headers, { bossId: 'seal_boss_1', waveIndex: 1 });
    const g = created.group;
    expect(g.id.startsWith('sdg_')).toBe(true);
    expect(g.inviteCode).not.toBeNull();
    expect(g.inviteCode!.length).toBe(6);
    expect(g.hostPlayerId).toBe(host.playerId);
    expect(g.bossId).toBe('seal_boss_1');
    expect(g.waveIndex).toBe(1);
    expect(g.status).toBe('waiting');
    expect(g.memberCount).toBe(1);
    expect(g.maxMembers).toBe(4);
    expect(g.bossMaxHp).toBe(2500);
    expect(g.bossHp).toBe(2500);
    expect(g.totalDamage).toBe(0);
    expect(g.isPublic).toBe(true);
    expect(g.isHost).toBe(true);
    expect(g.isMember).toBe(true);
    expect(g.viewer).toMatchObject({ playerId: host.playerId, isMember: true, isHost: true, ready: false, canClaim: false });
    expect(g.members).toHaveLength(1);
    expect(g.members[0]).toMatchObject({ playerId: host.playerId, isHost: true, ready: false, damageTotal: 0 });
    expect(g.invitedPlayerIds).toEqual([]);

    // 他人视角的公开列表与详情
    const list = parseJson(
      P7SealDevilGroupListResponseSchema,
      await app.inject({ method: 'GET', url: GROUPS, headers: guest.headers }),
    );
    const found = list.groups.find((x) => x.id === g.id);
    expect(found).toBeDefined();
    expect(found!.isMember).toBe(false);
    expect(found!.isHost).toBe(false);
    expect(found!.memberCount).toBe(1);

    const detail = await getGroup(guest.headers, g.id);
    expect(detail.group.inviteCode).toBeNull();
    expect(detail.group.invitedPlayerIds).toEqual([]);
    expect(detail.group.viewer.isMember).toBe(false);

    // 非成员不能离开/准备/参战
    const leaveRes = await app.inject({ method: 'POST', url: `${GROUPS}/${g.id}/leave`, headers: guest.headers, payload: {} });
    expect(leaveRes.statusCode).toBe(403);
    const readyRes = await app.inject({ method: 'POST', url: `${GROUPS}/${g.id}/ready`, headers: guest.headers, payload: { ready: true } });
    expect(readyRes.statusCode).toBe(403);
    const nonMemberFight = await app.inject({ method: 'POST', url: `${GROUPS}/${g.id}/fight`, headers: guest.headers, payload: {} });
    expect(nonMemberFight.statusCode).toBe(403);
    expect(errorCode(nonMemberFight)).toBe('FORBIDDEN');
    const nonMemberSettle = await app.inject({ method: 'POST', url: `${GROUPS}/${g.id}/settle`, headers: guest.headers, payload: {} });
    expect(nonMemberSettle.statusCode).toBe(403);
    const nonMemberInvite = await app.inject({ method: 'POST', url: `${GROUPS}/${g.id}/invite`, headers: guest.headers, payload: {} });
    expect(nonMemberInvite.statusCode).toBe(403);

    // 公开房间：通过房号直接加入 + 重复加入被拒
    const joined = await joinGroup(guest.headers, { groupId: g.id });
    expect(joined.group.memberCount).toBe(2);
    expect(joined.group.viewer.isMember).toBe(true);
    expect(joined.group.inviteCode).toBeNull();
    const dupJoin = await app.inject({ method: 'POST', url: `${GROUPS}/join`, headers: guest.headers, payload: { groupId: g.id } });
    expect(dupJoin.statusCode).toBe(409);
    expect(errorCode(dupJoin)).toBe('CONFLICT');

    // 房主视角可见成员与邀请码；邀请接口生成直邀名单
    const hostView = await getGroup(host.headers, g.id);
    expect(hostView.group.members).toHaveLength(2);
    expect(hostView.group.inviteCode).toBe(g.inviteCode);
    const invite = parseJson(
      P7SealDevilGroupInviteResponseSchema,
      await app.inject({
        method: 'POST',
        url: `${GROUPS}/${g.id}/invite`,
        headers: host.headers,
        payload: { invitePlayerId: outsider.playerId },
      }),
    );
    expect(invite.groupId).toBe(g.id);
    expect(invite.inviteCode).toBe(g.inviteCode);
    expect(invite.invitedPlayerIds).toContain(outsider.playerId);
    const hostView2 = await getGroup(host.headers, g.id);
    expect(hostView2.group.invitedPlayerIds).toContain(outsider.playerId);
    // 已满前通过直邀名单直接加入公开房间也允许
    const outsiderJoin = await joinGroup(outsider.headers, { groupId: g.id });
    expect(outsiderJoin.group.memberCount).toBe(3);

    // 私有房间：不出现在列表；未受邀/无邀请码不能加入；凭邀请码或直邀可加入
    const priv = await createGroup(host.headers, { bossId: 'seal_boss_1', waveIndex: 2, isPublic: false });
    const pg = priv.group;
    expect(pg.isPublic).toBe(false);
    expect(pg.inviteCode).not.toBeNull();
    const guestList = parseJson(
      P7SealDevilGroupListResponseSchema,
      await app.inject({ method: 'GET', url: GROUPS, headers: guest.headers }),
    );
    expect(guestList.groups.some((x) => x.id === pg.id)).toBe(false);
    const privDetailOther = await app.inject({ method: 'GET', url: `${GROUPS}/${pg.id}`, headers: guest.headers });
    expect(privDetailOther.statusCode).toBe(403);
    const privJoinDenied = await app.inject({ method: 'POST', url: `${GROUPS}/join`, headers: guest.headers, payload: { groupId: pg.id } });
    expect(privJoinDenied.statusCode).toBe(403);
    // 带错误邀请码
    const wrongCode = await app.inject({
      method: 'POST',
      url: `${GROUPS}/join`,
      headers: guest.headers,
      payload: { groupId: pg.id, inviteCode: 'ZZZZZZ' },
    });
    expect(wrongCode.statusCode).toBe(403);
    // 仅邀请码加入（大小写不敏感）
    const byCode = await joinGroup(guest.headers, { inviteCode: pg.inviteCode!.toLowerCase() });
    expect(byCode.group.id).toBe(pg.id);
    expect(byCode.group.memberCount).toBe(2);
    // 直邀：outsider 凭 groupId 加入私有房间
    await app.inject({
      method: 'POST',
      url: `${GROUPS}/${pg.id}/invite`,
      headers: host.headers,
      payload: { invitePlayerId: outsider.playerId },
    });
    const byInvite = await joinGroup(outsider.headers, { groupId: pg.id });
    expect(byInvite.group.memberCount).toBe(3);
    // 无效邀请码 / 空 body
    const badCode = await app.inject({ method: 'POST', url: `${GROUPS}/join`, headers: guest.headers, payload: { inviteCode: 'NOPE00' } });
    expect(badCode.statusCode).toBe(404);
    const emptyJoin = await app.inject({ method: 'POST', url: `${GROUPS}/join`, headers: guest.headers, payload: {} });
    expect(emptyJoin.statusCode).toBe(400);
    expect(errorCode(emptyJoin)).toBe('VALIDATION_ERROR');
    // 邀请不存在的玩家 / 已在房间的玩家
    const inviteMissing = await app.inject({
      method: 'POST',
      url: `${GROUPS}/${pg.id}/invite`,
      headers: host.headers,
      payload: { invitePlayerId: 'not-exist-player' },
    });
    expect(inviteMissing.statusCode).toBe(404);
    const inviteMember = await app.inject({
      method: 'POST',
      url: `${GROUPS}/${pg.id}/invite`,
      headers: host.headers,
      payload: { invitePlayerId: guest.playerId },
    });
    expect(inviteMember.statusCode).toBe(409);
  });

  it('房间人数上限为 4 人，第 5 人加入被拒绝', async () => {
    const players = await Promise.all([createGuest(), createGuest(), createGuest(), createGuest(), createGuest()]);
    const created = await createGroup(players[0]!.headers, { bossId: 'seal_boss_1', waveIndex: 1 });
    const gid = created.group.id;
    for (let i = 1; i < 4; i += 1) {
      const joined = await joinGroup(players[i]!.headers, { groupId: gid });
      expect(joined.group.memberCount).toBe(i + 1);
    }
    const full = await app.inject({ method: 'POST', url: `${GROUPS}/join`, headers: players[4]!.headers, payload: { groupId: gid } });
    expect(full.statusCode).toBe(409);
    expect(errorCode(full)).toBe('CONFLICT');
  });
});

describe('36 封魔组队：准备 / 设定目标 / 房主转移与解散', () => {
  it('全员准备才可开战，房主可设定 Boss 与波次并重置准备状态，房主离开自动转移，最后一人离开解散', async () => {
    const host = await createGuest();
    const mate = await createGuest();
    const created = await createGroup(host.headers, { bossId: 'seal_boss_1', waveIndex: 1 });
    const gid = created.group.id;
    await joinGroup(mate.headers, { groupId: gid });

    // 仅房主准备：状态仍 waiting
    const afterHostReady = await setReady(host.headers, gid, true);
    expect(afterHostReady.group.status).toBe('waiting');
    expect(afterHostReady.group.members.filter((m) => m.ready)).toHaveLength(1);

    // 未全员准备时开战被拒
    const earlyFight = await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/fight`, headers: host.headers, payload: {} });
    expect(earlyFight.statusCode).toBe(400);
    expect(errorCode(earlyFight)).toBe('PREREQUISITE_NOT_MET');
    // 未开战时结算被拒
    const earlySettle = await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/settle`, headers: host.headers, payload: {} });
    expect(earlySettle.statusCode).toBe(400);
    expect(errorCode(earlySettle)).toBe('PREREQUISITE_NOT_MET');

    // 全员准备 → ready
    const allReady = await setReady(mate.headers, gid, true);
    expect(allReady.group.status).toBe('ready');
    expect(allReady.group.members.every((m) => m.ready)).toBe(true);
    const hostView = await getGroup(host.headers, gid);
    expect(hostView.group.status).toBe('ready');
    expect(hostView.group.viewer.ready).toBe(true);

    // 非房主不可设定目标
    const nonHostGen = await app.inject({
      method: 'POST',
      url: `${GROUPS}/${gid}/set-gen`,
      headers: mate.headers,
      payload: { bossId: 'seal_boss_2', waveIndex: 1 },
    });
    expect(nonHostGen.statusCode).toBe(403);

    // 房主设定 Boss 与波次：血量按配置重置、全员准备状态清空
    const setGen = parseJson(
      P7SealDevilGroupResponseSchema,
      await app.inject({
        method: 'POST',
        url: `${GROUPS}/${gid}/set-gen`,
        headers: host.headers,
        payload: { bossId: 'seal_boss_2', waveIndex: 2 },
      }),
    );
    expect(setGen.group.bossId).toBe('seal_boss_2');
    expect(setGen.group.waveIndex).toBe(2);
    expect(setGen.group.bossMaxHp).toBe(6000);
    expect(setGen.group.bossHp).toBe(6000);
    expect(setGen.group.totalDamage).toBe(0);
    expect(setGen.group.status).toBe('waiting');
    expect(setGen.group.members.every((m) => !m.ready)).toBe(true);

    // 等级不足的目标被拒（主角 34 级 < 饕餮 Lv.60）
    const lockedGen = await app.inject({
      method: 'POST',
      url: `${GROUPS}/${gid}/set-gen`,
      headers: host.headers,
      payload: { bossId: 'seal_boss_8', waveIndex: 1 },
    });
    expect(lockedGen.statusCode).toBe(400);
    expect(errorCode(lockedGen)).toBe('PREREQUISITE_NOT_MET');

    // 房主离开：房主转移给先加入的成员
    const leaveHost = parseJson(
      P7SealDevilGroupLeaveResponseSchema,
      await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/leave`, headers: host.headers, payload: {} }),
    );
    expect(leaveHost.left).toBe(true);
    expect(leaveHost.disbanded).toBe(false);
    expect(leaveHost.group).not.toBeNull();
    expect(leaveHost.group!.hostPlayerId).toBe(mate.playerId);
    expect(leaveHost.group!.viewer.isMember).toBe(false);
    expect(leaveHost.group!.members).toHaveLength(1);
    expect(leaveHost.group!.members[0]).toMatchObject({ playerId: mate.playerId, isHost: true });

    // 新房主视角：isHost 为 true 且可见邀请码
    const mateView = await getGroup(mate.headers, gid);
    expect(mateView.group.isHost).toBe(true);
    expect(mateView.group.hostPlayerId).toBe(mate.playerId);
    expect(mateView.group.inviteCode).toBe(created.group.inviteCode);

    // 最后一人离开：房间解散
    const leaveLast = parseJson(
      P7SealDevilGroupLeaveResponseSchema,
      await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/leave`, headers: mate.headers, payload: {} }),
    );
    expect(leaveLast.left).toBe(true);
    expect(leaveLast.disbanded).toBe(true);
    expect(leaveLast.group).toBeNull();
    const gone = await app.inject({ method: 'GET', url: `${GROUPS}/${gid}`, headers: mate.headers });
    expect(gone.statusCode).toBe(404);
    // 已解散房间不可再加入
    const joinGone = await app.inject({ method: 'POST', url: `${GROUPS}/join`, headers: host.headers, payload: { groupId: gid } });
    expect(joinGone.statusCode).toBe(404);
  });
});

describe('36 封魔组队：共享 Boss 血量 / 伤害累计 / 结算排行与领奖', () => {
  it('队员各自参战累计共享血量，房主结算按贡献排行发奖，每人限领一次，未参与者不能领奖', async () => {
    const host = await createGuest(60);
    const mate = await createGuest(60);
    const idle = await createGuest(60);
    const outsider = await createGuest();
    for (const g of [host, mate, idle]) {
      await boostPlayerForTest(g.playerId, { heroLevel: 25 });
    }

    const created = await createGroup(host.headers, { bossId: 'seal_boss_8', waveIndex: 1 });
    const gid = created.group.id;
    const bossMaxHp = 130000;
    expect(created.group.bossMaxHp).toBe(bossMaxHp);
    await joinGroup(mate.headers, { groupId: gid });
    await joinGroup(idle.headers, { groupId: gid });
    await setReady(host.headers, gid, true);
    await setReady(mate.headers, gid, true);
    await setReady(idle.headers, gid, true);

    // 未结算前不能领奖
    const claimBeforeSettle = await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/claim`, headers: host.headers, payload: {} });
    expect(claimBeforeSettle.statusCode).toBe(400);
    expect(errorCode(claimBeforeSettle)).toBe('PREREQUISITE_NOT_MET');

    // 房主参战
    const fightA = await fightGroup(host.headers, gid);
    expect(fightA.damageDealt).toBeGreaterThan(0);
    expect(fightA.bossDefeated).toBe(false);
    expect(fightA.battleReport.rounds.length).toBeGreaterThan(0);
    expect(fightA.rewards).toEqual([]);
    expect(fightA.group.status).toBe('fighting');
    expect(fightA.group.bossHp).toBe(bossMaxHp - fightA.damageDealt);
    expect(fightA.group.totalDamage).toBe(fightA.damageDealt);
    const memberA = fightA.group.members.find((m) => m.playerId === host.playerId)!;
    expect(memberA.damageTotal).toBe(fightA.damageDealt);
    expect(memberA.fightsCount).toBe(1);
    expect(memberA.contribution).toBe(fightA.damageDealt);
    expect(fightA.group.viewer.contribution).toBe(fightA.damageDealt);
    expect(fightA.group.viewer.isMember).toBe(true);

    // 队员继续参战（fighting 状态允许成员参战），伤害累计到共享 Boss 血量
    const fightB = await fightGroup(mate.headers, gid);
    expect(fightB.damageDealt).toBeGreaterThan(0);
    expect(fightB.group.bossHp).toBe(Math.max(0, bossMaxHp - fightA.damageDealt - fightB.damageDealt));
    expect(fightB.group.totalDamage).toBe(fightA.damageDealt + fightB.damageDealt);
    if (!fightB.bossDefeated) expect(fightB.group.status).toBe('fighting');
    const memberB = fightB.group.members.find((m) => m.playerId === mate.playerId)!;
    expect(memberB.damageTotal).toBe(fightB.damageDealt);

    // 非房主不可结算；外部玩家不可结算/领奖
    const nonHostSettle = await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/settle`, headers: mate.headers, payload: {} });
    expect(nonHostSettle.statusCode).toBe(403);
    const outsiderSettle = await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/settle`, headers: outsider.headers, payload: {} });
    expect(outsiderSettle.statusCode).toBe(403);
    const outsiderClaim = await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/claim`, headers: outsider.headers, payload: {} });
    expect(outsiderClaim.statusCode).toBe(403);

    // 推进时间 2 秒后房主结算（若 Boss 已自动结算则幂等返回），验证状态与 settledAt
    currentNowMs += 2000;
    const settled = await settleGroup(host.headers, gid);
    expect(settled.group.status).toBe('settled');
    expect(settled.group.settledAt).not.toBeNull();
    expect(settled.group.settledAt!).toBeGreaterThanOrEqual(settled.group.createdAt);
    // 不死 Boss 的手动结算路径：两次参战后仍未击败 Boss 时，结算前状态为 fighting
    if (!fightB.bossDefeated) {
      expect(fightB.group.status).toBe('fighting');
    }

    const expectedAFirst = fightA.damageDealt >= fightB.damageDealt;
    const viewA = settled.group.members.find((m) => m.playerId === host.playerId)!;
    const viewB = settled.group.members.find((m) => m.playerId === mate.playerId)!;
    const viewIdle = settled.group.members.find((m) => m.playerId === idle.playerId)!;
    expect(viewA.rank).toBe(expectedAFirst ? 1 : 2);
    expect(viewB.rank).toBe(expectedAFirst ? 2 : 1);
    expect(viewA.canClaim).toBe(true);
    expect(viewB.canClaim).toBe(true);
    expect(viewIdle.rank).toBeNull();
    expect(viewIdle.damageTotal).toBe(0);
    expect(viewIdle.canClaim).toBe(false);
    expect(viewA.rewards.length).toBeGreaterThan(0);
    // 成员列表按名次升序：前两位为参与者
    expect(settled.group.members[0]!.rank).toBe(1);
    expect(settled.group.members[1]!.rank).toBe(2);

    // 未参与者不能领奖
    const idleClaim = await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/claim`, headers: idle.headers, payload: {} });
    expect(idleClaim.statusCode).toBe(400);
    expect(errorCode(idleClaim)).toBe('PREREQUISITE_NOT_MET');

    // 参与者领奖：含玄铁等材料与铜钱/灵晶
    const claimB = await claimGroup(mate.headers, gid);
    expect(claimB.rank).toBe(expectedAFirst ? 2 : 1);
    expect(claimB.contribution).toBe(fightB.damageDealt);
    expect(claimB.rewards.length).toBeGreaterThan(0);
    const xuantieB = claimB.rewards.find((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xuantie');
    expect(xuantieB).toBeDefined();
    expect(claimB.rewards.some((r) => r.type === 'COPPER')).toBe(true);
    expect(claimB.rewards.some((r) => r.type === 'SPIRIT')).toBe(true);
    const bMemberAfter = claimB.group.members.find((m) => m.playerId === mate.playerId)!;
    expect(bMemberAfter.rewardClaimed).toBe(true);
    expect(bMemberAfter.canClaim).toBe(false);
    expect(claimB.group.viewer.rewardClaimed).toBe(true);

    // 重复领奖被拒
    const dupClaim = await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/claim`, headers: mate.headers, payload: {} });
    expect(dupClaim.statusCode).toBe(409);
    expect(errorCode(dupClaim)).toBe('CONFLICT');

    // 房主领奖：第 1 名额外含星辰材料
    const claimA = await claimGroup(host.headers, gid);
    expect(claimA.rank).toBe(expectedAFirst ? 1 : 2);
    expect(claimA.rewards.some((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xuantie')).toBe(true);
    if (expectedAFirst) {
      expect(claimA.rewards.some((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xingchen')).toBe(true);
    }
    const otherClaim = await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/claim`, headers: host.headers, payload: {} });
    expect(otherClaim.statusCode).toBe(409);

    // 结算幂等：房主再次结算返回 200 且状态不变
    const settleAgain = await settleGroup(host.headers, gid);
    expect(settleAgain.group.status).toBe('settled');
    // 已结算后不可再参战
    const fightAfterSettle = await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/fight`, headers: idle.headers, payload: {} });
    expect(fightAfterSettle.statusCode).toBe(409);

    // 列表反映已结算状态
    const list = parseJson(
      P7SealDevilGroupListResponseSchema,
      await app.inject({ method: 'GET', url: GROUPS, headers: outsider.headers }),
    );
    const listed = list.groups.find((x) => x.id === gid);
    expect(listed).toBeDefined();
    expect(listed!.status).toBe('settled');
    expect(listed!.bossHp).toBe(Math.max(0, bossMaxHp - fightA.damageDealt - fightB.damageDealt));

    // 个人每日封魔挑战次数与伤害累计同步
    const stateA = JSON.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/p7/pve-towers/state', headers: host.headers })).body,
    ) as { sealDevil: { challengesUsed: number; dailyDamageTotal: number } };
    expect(stateA.sealDevil.challengesUsed).toBe(1);
    expect(stateA.sealDevil.dailyDamageTotal).toBe(fightA.damageDealt);
    const stateB = JSON.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/p7/pve-towers/state', headers: mate.headers })).body,
    ) as { sealDevil: { challengesUsed: number; dailyDamageTotal: number } };
    expect(stateB.sealDevil.challengesUsed).toBe(1);
    expect(stateB.sealDevil.dailyDamageTotal).toBe(fightB.damageDealt);

    currentNowMs -= 2000;
  });

  it('Boss 血量归零自动结算并按名次发通关额外奖励，全员可领奖', async () => {
    const host = await createGuest();
    const mate = await createGuest();
    await boostPlayerForTest(host.playerId, { heroLevel: 25 });
    await boostPlayerForTest(mate.playerId, { heroLevel: 25 });
    // 两名队员轮流参战共享 50000 血量（各每日 5 次，共 10 次讨伐机会）
    const created = await createGroup(host.headers, { bossId: 'seal_boss_5', waveIndex: 1 });
    const gid = created.group.id;
    const bossMaxHp = 50000;
    expect(created.group.bossMaxHp).toBe(bossMaxHp);
    await joinGroup(mate.headers, { groupId: gid });
    await setReady(host.headers, gid, true);
    await setReady(mate.headers, gid, true);

    let lastFight: ReturnType<typeof P7SealDevilGroupFightResponseSchema.parse> | null = null;
    let defeatedBy: GuestSession | null = null;
    let defeatedDamage = 0;
    for (let i = 0; i < 10 && !lastFight?.bossDefeated; i += 1) {
      const fighter = i % 2 === 0 ? host : mate;
      const res = await fightGroup(fighter.headers, gid);
      lastFight = res;
      if (res.bossDefeated) {
        defeatedBy = fighter;
        defeatedDamage = res.damageDealt;
      }
    }
    expect(lastFight).not.toBeNull();
    expect(lastFight!.bossDefeated).toBe(true);
    expect(defeatedBy).not.toBeNull();
    const g = lastFight!.group;
    expect(g.status).toBe('settled');
    expect(g.bossHp).toBe(0);
    expect(g.totalDamage).toBeGreaterThanOrEqual(bossMaxHp);
    expect(g.settledAt).not.toBeNull();
    expect(g.settledAt!).toBeGreaterThanOrEqual(g.createdAt);
    const ranks = g.members.map((m) => m.rank).filter((r) => r !== null).sort((a, b) => a! - b!);
    expect(ranks).toEqual([1, 2]);
    const fighterMember = g.members.find((m) => m.playerId === defeatedBy!.playerId)!;
    expect(fighterMember.damageTotal).toBeGreaterThanOrEqual(defeatedDamage);

    // 全员（含未打出最后一击的参与者）均可领奖，第 1 名含更多玄铁
    const claimHost = await claimGroup(host.headers, gid);
    const claimMate = await claimGroup(mate.headers, gid);
    for (const claim of [claimHost, claimMate]) {
      expect([1, 2]).toContain(claim.rank);
      const xu = claim.rewards.find((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xuantie');
      const copper = claim.rewards.find((r) => r.type === 'COPPER');
      const spirit = claim.rewards.find((r) => r.type === 'SPIRIT');
      expect(xu).toBeDefined();
      expect(xu!.amount).toBe(claim.rank === 1 ? 18 : 14);
      expect(copper!.amount).toBe(claim.rank === 1 ? 18000 : 14000);
      expect(spirit!.amount).toBe(claim.rank === 1 ? 1200 : 900);
      if (claim.rank === 1) {
        expect(claim.rewards.some((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xingchen' && r.amount === 4)).toBe(true);
      }
    }
    // 未结算后不能重复领奖
    const again = await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/claim`, headers: host.headers, payload: {} });
    expect(again.statusCode).toBe(409);
  });

  it('单人建房等价原单人玩法：准备→开战→自动/手动结算→按第 1 名领奖', async () => {
    const solo = await createGuest();
    await boostPlayerForTest(solo.playerId, { heroLevel: 40 });
    const created = await createGroup(solo.headers, {});
    expect(created.group.bossId).toBe('seal_boss_1');
    expect(created.group.waveIndex).toBe(1);
    expect(created.group.members).toHaveLength(1);
    const gid = created.group.id;

    const ready = await setReady(solo.headers, gid, true);
    expect(ready.group.status).toBe('ready');

    const fight = await fightGroup(solo.headers, gid);
    expect(fight.damageDealt).toBeGreaterThan(0);
    let finalStatus = fight.group.status;
    if (!fight.bossDefeated) {
      const settled = await settleGroup(solo.headers, gid);
      finalStatus = settled.group.status;
    }
    expect(finalStatus).toBe('settled');
    const claim = await claimGroup(solo.headers, gid);
    expect(claim.rank).toBe(1);
    expect(claim.rewards.some((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xuantie')).toBe(true);
    // 单次领奖后不能再领
    const dup = await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/claim`, headers: solo.headers, payload: {} });
    expect(dup.statusCode).toBe(409);
  });
});

describe('36 封魔组队：跨日过期与参数校验', () => {
  it('昨日房间不可加入/参战且不出现在今日公开列表', async () => {
    const host = await createGuest();
    const mate = await createGuest();
    await boostPlayerForTest(host.playerId, { heroLevel: 25 });
    const created = await createGroup(host.headers, { bossId: 'seal_boss_5', waveIndex: 1 });
    const gid = created.group.id;

    try {
      currentNowMs += 86_400_000;
      const joinExpired = await app.inject({ method: 'POST', url: `${GROUPS}/join`, headers: mate.headers, payload: { groupId: gid } });
      expect(joinExpired.statusCode).toBe(409);
      expect(errorCode(joinExpired)).toBe('CONFLICT');
      const list = parseJson(
        P7SealDevilGroupListResponseSchema,
        await app.inject({ method: 'GET', url: GROUPS, headers: mate.headers }),
      );
      expect(list.groups.some((x) => x.id === gid)).toBe(false);

      // 昨日房间即使房主准备就绪，跨日后参战被拒
      await setReady(host.headers, gid, true);
      const fightExpired = await app.inject({ method: 'POST', url: `${GROUPS}/${gid}/fight`, headers: host.headers, payload: {} });
      expect(fightExpired.statusCode).toBe(409);
      expect(errorCode(fightExpired)).toBe('CONFLICT');
    } finally {
      currentNowMs -= 86_400_000;
    }
  });

  it('非法参数与不存在的房间返回 400/404', async () => {
    const host = await createGuest();
    const badWave = await app.inject({ method: 'POST', url: GROUPS, headers: host.headers, payload: { waveIndex: 4 } });
    expect(badWave.statusCode).toBe(400);
    expect(errorCode(badWave)).toBe('VALIDATION_ERROR');
    const badBoss = await app.inject({ method: 'POST', url: GROUPS, headers: host.headers, payload: { bossId: 'not-exist-boss' } });
    expect(badBoss.statusCode).toBe(404);
    const badReady = await app.inject({ method: 'POST', url: `${GROUPS}/whatever/ready`, headers: host.headers, payload: { ready: 'yes' } });
    expect(badReady.statusCode).toBe(400);
    const missingGroup = await app.inject({ method: 'GET', url: `${GROUPS}/sdg_missing`, headers: host.headers });
    expect(missingGroup.statusCode).toBe(404);
    const missingFight = await app.inject({ method: 'POST', url: `${GROUPS}/sdg_missing/fight`, headers: host.headers, payload: {} });
    expect(missingFight.statusCode).toBe(404);
    const missingRest = await getGroup(host.headers, 'sdg_missing').catch(() => null);
    expect(missingRest).toBeNull();
  });
});
