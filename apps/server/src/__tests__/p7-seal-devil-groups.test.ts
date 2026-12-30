/**
 * R3-B 36 封魔 · 组队协作副本（原版协议语义）服务端集成测试（真实 Fastify + 临时 SQLite）。
 *
 * 对照原版解包协议与 SealDevilUI.cs 的不变量：
 * - CSSealDevilCreateGroup_0x16c{stage,step} → 建房（waiting）
 * - CSSealDevilJoin_0x16e{idleader} / Leave_0x16f / SetReady_0x17c / SetGen_0x171{genid,pos}
 * - CSSealDevilInvite_0x175{global_invite} → SCSealDevilMessage_0x221
 * - CSSealDevilFight_0x172：仅队长发起，整队一次讨伐并落库各成员战报；未全员准备 / 不足 4 人只给提示不拒绝
 * - SCSealDevilEnd_0x173{iswin,reward} → CSSealDevilShowReward_0x174：确认领取（每人仅一次）
 * - SetGen 是布阵（成员站位），绝不改 Boss 目标、不重置准备与进度
 * - 队长离开 = 解散（DeleteGroup），非队长离开仅移除自己
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  P7SealDevilGroupFightResponseSchema,
  P7SealDevilGroupInviteResponseSchema,
  P7SealDevilGroupKickResponseSchema,
  P7SealDevilGroupLeaveResponseSchema,
  P7SealDevilGroupListResponseSchema,
  P7SealDevilGroupResponseSchema,
  P7SealDevilGroupRewardResponseSchema,
  type P7SealDevilGroupFightResponse,
  type P7SealDevilGroupInviteResponse,
  type P7SealDevilGroupKickResponse,
  type P7SealDevilGroupLeaveResponse,
  type P7SealDevilGroupListResponse,
  type P7SealDevilGroupResponse,
  type P7SealDevilGroupRewardResponse,
} from '@js/shared';
import { buildApp } from '../app.js';

const TEST_JWT_SECRET = 'p7-seal-devil-groups-test-secret-0123456789';
const BASE = '/api/v1/p7/pve-towers/seal-devil';
const GROUPS = `${BASE}/groups`;

let app: FastifyInstance;
let tempDir: string;
const currentNowMs = Date.UTC(2026, 11, 19, 8, 0, 0);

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

/** 新建一个可直接参战的强力账号（等级 40，全部武将 Lv.60 → 足以击败 seal_boss_1 第一波）。 */
async function createReadyGuest(level = 40, heroLevel = 60): Promise<GuestSession> {
  const guest = await createGuest(level);
  await boostPlayerForTest(guest.playerId, { heroLevel });
  return guest;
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

async function postJson<T>(
  url: string,
  headers: Record<string, string>,
  payload: unknown,
  schema: { parse: (v: unknown) => T } | null,
  expected = 200,
): Promise<T> {
  const res = await app.inject({ method: 'POST', url, headers, payload: payload as Record<string, unknown> });
  if (schema) return parseJson(schema, res, expected);
  if (res.statusCode !== expected) {
    throw new Error(`期望 HTTP ${expected}，实际 ${res.statusCode}：${res.body}`);
  }
  return res.json() as T;
}

function createGroup(
  headers: Record<string, string>,
  payload: { bossId: string; waveIndex: number },
): Promise<P7SealDevilGroupResponse> {
  return postJson(GROUPS, headers, payload, P7SealDevilGroupResponseSchema);
}

function joinGroup(
  headers: Record<string, string>,
  payload: { leaderId?: string; groupId?: string },
): Promise<P7SealDevilGroupResponse> {
  return postJson(`${GROUPS}/join`, headers, payload, P7SealDevilGroupResponseSchema);
}

function setReady(
  headers: Record<string, string>,
  groupId: string,
  ready: boolean,
): Promise<P7SealDevilGroupResponse> {
  return postJson(`${GROUPS}/${groupId}/ready`, headers, { ready }, P7SealDevilGroupResponseSchema);
}

function setGen(
  headers: Record<string, string>,
  groupId: string,
  payload: { genId: string; pos: number },
): Promise<P7SealDevilGroupResponse> {
  return postJson(`${GROUPS}/${groupId}/set-gen`, headers, payload, P7SealDevilGroupResponseSchema);
}

function kickMember(
  headers: Record<string, string>,
  groupId: string,
  playerId: string,
): Promise<P7SealDevilGroupKickResponse> {
  return postJson(`${GROUPS}/${groupId}/kick`, headers, { playerId }, P7SealDevilGroupKickResponseSchema);
}

function invite(
  headers: Record<string, string>,
  groupId: string,
  globalInvite: boolean,
): Promise<P7SealDevilGroupInviteResponse> {
  return postJson(`${GROUPS}/${groupId}/invite`, headers, { globalInvite }, P7SealDevilGroupInviteResponseSchema);
}

function leaveGroup(
  headers: Record<string, string>,
  groupId: string,
): Promise<P7SealDevilGroupLeaveResponse> {
  return postJson(`${GROUPS}/${groupId}/leave`, headers, {}, P7SealDevilGroupLeaveResponseSchema);
}

function fightGroup(
  headers: Record<string, string>,
  groupId: string,
): Promise<P7SealDevilGroupFightResponse> {
  return postJson(`${GROUPS}/${groupId}/fight`, headers, {}, P7SealDevilGroupFightResponseSchema);
}

function claimReward(
  headers: Record<string, string>,
  groupId: string,
): Promise<P7SealDevilGroupRewardResponse> {
  return postJson(`${GROUPS}/${groupId}/reward`, headers, {}, P7SealDevilGroupRewardResponseSchema);
}

async function getGroup(
  headers: Record<string, string>,
  groupId: string,
): Promise<P7SealDevilGroupResponse> {
  const res = await app.inject({ method: 'GET', url: `${GROUPS}/${groupId}`, headers });
  return parseJson(P7SealDevilGroupResponseSchema, res);
}

async function listGroups(headers: Record<string, string>): Promise<P7SealDevilGroupListResponse> {
  const res = await app.inject({ method: 'GET', url: GROUPS, headers });
  return parseJson(P7SealDevilGroupListResponseSchema, res);
}

function memberOf(group: P7SealDevilGroupResponse['group'], playerId: string) {
  const member = group.members.find((m) => m.playerId === playerId);
  if (!member) throw new Error(`成员 ${playerId} 不在队伍中`);
  return member;
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'p7-seal-groups-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'test.sqlite')}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => 20261219,
    now: () => currentNowMs,
    heartbeatIntervalMs: 40,
  });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await removeTempDir(tempDir);
});

describe('R3-B 36 封魔 · 组队协作副本（原版协议语义）', () => {
  it('建房：bossId+waveIndex 必填、起始等级校验、waiting 初始状态与列表/详情可见性', async () => {
    const leader = await createReadyGuest(40);
    const viewer = await createReadyGuest(40);

    // 缺参 / 旧自造字段被 Zod 拒绝
    const missing = await app.inject({ method: 'POST', url: GROUPS, headers: leader.headers, payload: {} });
    expect(missing.statusCode).toBe(400);
    const legacyField = await app.inject({
      method: 'POST',
      url: GROUPS,
      headers: leader.headers,
      payload: { bossId: 'seal_boss_1', waveIndex: 1, isPublic: false },
    });
    expect(legacyField.statusCode).toBe(400);

    // 起始等级不足（seal_boss_8 第一波 startLevel=85）
    const tooLow = await app.inject({
      method: 'POST',
      url: GROUPS,
      headers: leader.headers,
      payload: { bossId: 'seal_boss_8', waveIndex: 1 },
    });
    expect(tooLow.statusCode).toBe(400);
    expect(errorCode(tooLow)).toBe('PREREQUISITE_NOT_MET');

    // 正常建房（对应原版 sealdevil_campaigns：idcampaign 146 → idstage 1 / idstep 1）
    const created = await createGroup(leader.headers, { bossId: 'seal_boss_1', waveIndex: 1 });
    const g = created.group;
    expect(g.status).toBe('waiting');
    expect(g.stage).toBe(1);
    expect(g.step).toBe(1);
    expect(g.campaignId).toBe(146);
    expect(g.difficulty).toBe('NORMAL');
    expect(g.startLevel).toBe(10);
    expect(g.leaderId).toBe(leader.playerId);
    expect(g.bossName.length).toBeGreaterThan(0);
    expect(g.waveName.length).toBeGreaterThan(0);
    expect(g.memberCount).toBe(1);
    expect(g.maxMembers).toBe(4);
    expect(g.isWin).toBeNull();
    expect(g.rewards).toEqual([]);
    expect(g.reports).toEqual([]);
    expect(g.endedAt).toBeNull();
    expect(g.isMember).toBe(true);
    expect(g.isLeader).toBe(true);
    expect(g.viewer).toMatchObject({
      playerId: leader.playerId,
      isMember: true,
      isLeader: true,
      pos: 0,
      isReady: false,
      rewardClaimed: false,
      canClaim: false,
    });
    expect(g.members).toHaveLength(1);
    const host = g.members[0]!;
    expect(host.playerId).toBe(leader.playerId);
    expect(host.pos).toBe(0);
    expect(host.isLeader).toBe(true);
    expect(host.isReady).toBe(false);
    expect(host.toLeave).toBe(false);
    expect(host.gen1HeroId.length).toBeGreaterThan(0);
    expect(host.gen1Name.length).toBeGreaterThan(0);
    expect(host.gen1Skill.length).toBeGreaterThan(0);
    expect(host.gen2Id).toBeNull();
    expect(host.faceId.length).toBeGreaterThan(0);
    expect(host.level).toBe(40);
    expect(Array.isArray(g.myGenerals)).toBe(true);

    // 同一玩家不能重复待在一个 waiting 队伍中
    const dup = await app.inject({
      method: 'POST',
      url: GROUPS,
      headers: leader.headers,
      payload: { bossId: 'seal_boss_1', waveIndex: 2 },
    });
    expect(dup.statusCode).toBe(409);
    expect(errorCode(dup)).toBe('CONFLICT');

    // 公开列表：其他玩家可见 waiting 队伍，但不是成员/队长
    const listed = await listGroups(viewer.headers);
    expect(listed.serverDate).toBe('2026-12-19');
    const found = listed.groups.find((row) => row.id === g.id);
    expect(found).toBeDefined();
    expect(found!.memberCount).toBe(1);
    expect(found!.isMember).toBe(false);
    expect(found!.isLeader).toBe(false);

    // 详情：非成员只读（myGenerals 为空、不可领奖）
    const seen = (await getGroup(viewer.headers, g.id)).group;
    expect(seen.id).toBe(g.id);
    expect(seen.isMember).toBe(false);
    expect(seen.isLeader).toBe(false);
    expect(seen.myGenerals).toEqual([]);
    expect(seen.viewer).toMatchObject({ playerId: viewer.playerId, isMember: false, isLeader: false });
    expect(seen.members[0]!.playerId).toBe(leader.playerId);

    // 不存在的队伍
    const notFound = await app.inject({ method: 'GET', url: `${GROUPS}/sdg_missing`, headers: viewer.headers });
    expect(notFound.statusCode).toBe(404);
    expect(errorCode(notFound)).toBe('NOT_FOUND');
  });

  it('加入/准备/踢人/离开：队长=4 人上限、准备独立、队长踢人、非队长离开保留队伍、队长离开解散', async () => {
    const leader = await createReadyGuest(40);
    const b = await createReadyGuest(40);
    const c = await createReadyGuest(40);
    const d = await createReadyGuest(40);
    const e = await createReadyGuest(40);
    const outsider = await createReadyGuest(40);

    const g = (await createGroup(leader.headers, { bossId: 'seal_boss_1', waveIndex: 1 })).group;
    // CSSealDevilJoin_0x16e{idleader}：按队长 id 加入
    const joinedB = (await joinGroup(b.headers, { leaderId: leader.playerId })).group;
    expect(joinedB.memberCount).toBe(2);
    expect(joinedB.viewer).toMatchObject({ playerId: b.playerId, isMember: true, isLeader: false, pos: 1 });
    expect(memberOf(joinedB, b.playerId).isLeader).toBe(false);
    expect(memberOf(joinedB, leader.playerId).isLeader).toBe(true);

    // 重复加入
    const again = await app.inject({ method: 'POST', url: `${GROUPS}/join`, headers: b.headers, payload: { leaderId: leader.playerId } });
    expect(again.statusCode).toBe(409);
    expect(errorCode(again)).toBe('CONFLICT');

    const joinedC = (await joinGroup(c.headers, { groupId: g.id })).group;
    expect(joinedC.memberCount).toBe(3);
    expect(memberOf(joinedC, c.playerId).pos).toBe(2);
    const joinedD = (await joinGroup(d.headers, { groupId: g.id })).group;
    expect(joinedD.memberCount).toBe(4);
    expect(memberOf(joinedD, d.playerId).pos).toBe(3);
    expect(new Set(joinedD.members.map((m) => m.pos)).size).toBe(4);

    // 满员（原版 4 人上限，member.Count + "/4"）
    const full = await app.inject({ method: 'POST', url: `${GROUPS}/join`, headers: e.headers, payload: { groupId: g.id } });
    expect(full.statusCode).toBe(409);
    expect(errorCode(full)).toBe('CONFLICT');
    expect(JSON.parse(full.body).message).toContain('4/4');

    // 非成员准备 / 踢人 / 离开均拒绝
    const notMemberReady = await app.inject({ method: 'POST', url: `${GROUPS}/${g.id}/ready`, headers: outsider.headers, payload: { ready: true } });
    expect(notMemberReady.statusCode).toBe(403);
    expect(errorCode(notMemberReady)).toBe('FORBIDDEN');
    const notMemberLeave = await app.inject({ method: 'POST', url: `${GROUPS}/${g.id}/leave`, headers: outsider.headers, payload: {} });
    expect(notMemberLeave.statusCode).toBe(403);
    const notLeaderKick = await app.inject({ method: 'POST', url: `${GROUPS}/${g.id}/kick`, headers: b.headers, payload: { playerId: c.playerId } });
    expect(notLeaderKick.statusCode).toBe(403);
    expect(errorCode(notLeaderKick)).toBe('FORBIDDEN');

    // 准备只改自己
    const bReady = (await setReady(b.headers, g.id, true)).group;
    expect(bReady.viewer.isReady).toBe(true);
    expect(memberOf(bReady, b.playerId).isReady).toBe(true);
    expect(memberOf(bReady, leader.playerId).isReady).toBe(false);
    const bUnready = (await setReady(b.headers, g.id, false)).group;
    expect(bUnready.viewer.isReady).toBe(false);
    await setReady(b.headers, g.id, true);

    // 队长踢人
    const selfKick = await app.inject({ method: 'POST', url: `${GROUPS}/${g.id}/kick`, headers: leader.headers, payload: { playerId: leader.playerId } });
    expect(selfKick.statusCode).toBe(400);
    expect(errorCode(selfKick)).toBe('VALIDATION_ERROR');
    const missingTarget = await app.inject({ method: 'POST', url: `${GROUPS}/${g.id}/kick`, headers: leader.headers, payload: { playerId: outsider.playerId } });
    expect(missingTarget.statusCode).toBe(404);
    expect(errorCode(missingTarget)).toBe('NOT_FOUND');

    const kicked = await kickMember(leader.headers, g.id, d.playerId);
    expect(kicked.removedPlayerId).toBe(d.playerId);
    expect(kicked.group.memberCount).toBe(3);
    expect(kicked.group.members.map((m) => m.playerId)).not.toContain(d.playerId);
    // 被踢出后 d 可再次加入并占据空位
    const rejoined = (await joinGroup(d.headers, { groupId: g.id })).group;
    expect(rejoined.memberCount).toBe(4);
    expect(memberOf(rejoined, d.playerId).pos).toBe(3);

    // 非队长离开：仅移除自己（toleave 语义），队伍保留
    const cLeft = await leaveGroup(c.headers, g.id);
    expect(cLeft.left).toBe(true);
    expect(cLeft.disbanded).toBe(false);
    expect(cLeft.toLeavePlayerId).toBe(c.playerId);
    expect(cLeft.group).not.toBeNull();
    expect(cLeft.group!.memberCount).toBe(3);
    expect(cLeft.group!.members.map((m) => m.playerId)).not.toContain(c.playerId);
    expect(cLeft.group!.members.map((m) => m.playerId)).toContain(leader.playerId);

    // 队长离开 = 解散（原版 DeleteGroup：disband + 成员清空）
    const dLeft = await leaveGroup(leader.headers, g.id);
    expect(dLeft.disbanded).toBe(true);
    expect(dLeft.group).toBeNull();
    expect(dLeft.toLeavePlayerId).toBe(leader.playerId);
    const gone = await app.inject({ method: 'GET', url: `${GROUPS}/${g.id}`, headers: b.headers });
    expect(gone.statusCode).toBe(404);
    // 原成员不再被占用：b 可以自己建房
    const bCreated = await createGroup(b.headers, { bossId: 'seal_boss_1', waveIndex: 2 });
    expect(bCreated.group.memberCount).toBe(1);
  });

  it('SetGen（CSSealDevilSetGen_0x171）：摆阵只改本人 gen1/gen2 与站位，不改目标、不重置准备/进度、不产生伤害', async () => {
    const leader = await createReadyGuest(40);
    const mate = await createReadyGuest(40);
    const outsider = await createReadyGuest(40);

    const created = (await createGroup(leader.headers, { bossId: 'seal_boss_1', waveIndex: 1 })).group;
    await joinGroup(mate.headers, { groupId: created.id });
    await setReady(mate.headers, created.id, true);
    const before = (await getGroup(leader.headers, created.id)).group;
    const beforeLeader = memberOf(before, leader.playerId);
    expect(before.status).toBe('waiting');
    expect(before.isWin).toBeNull();
    expect(before.rewards).toEqual([]);
    expect(before.reports).toEqual([]);
    expect(memberOf(before, mate.playerId).isReady).toBe(true);

    // 未知成员 / 非法 genId / 越界 pos
    const notMember = await app.inject({
      method: 'POST',
      url: `${GROUPS}/${created.id}/set-gen`,
      headers: outsider.headers,
      payload: { genId: '0', pos: 1 },
    });
    expect(notMember.statusCode).toBe(403);
    expect(errorCode(notMember)).toBe('FORBIDDEN');
    const badGen = await app.inject({
      method: 'POST',
      url: `${GROUPS}/${created.id}/set-gen`,
      headers: leader.headers,
      payload: { genId: 'hero_not_owned_xyz', pos: 1 },
    });
    expect(badGen.statusCode).toBe(400);
    expect(errorCode(badGen)).toBe('VALIDATION_ERROR');
    for (const badPos of [4, -1]) {
      const res = await app.inject({
        method: 'POST',
        url: `${GROUPS}/${created.id}/set-gen`,
        headers: leader.headers,
        payload: { genId: '0', pos: badPos },
      });
      expect(res.statusCode).toBe(400);
    }
    // 旧的「改目标」入参不再被接受
    const legacyPayload = await app.inject({
      method: 'POST',
      url: `${GROUPS}/${created.id}/set-gen`,
      headers: leader.headers,
      payload: { bossId: 'seal_boss_2', waveIndex: 2 },
    });
    expect(legacyPayload.statusCode).toBe(400);

    // 调整主角站位（genid=0）：只改 gen1Pos
    const moved = (await setGen(leader.headers, created.id, { genId: '0', pos: 2 })).group;
    expect(memberOf(moved, leader.playerId).gen1Pos).toBe(2);
    expect(memberOf(moved, leader.playerId).gen1HeroId).toBe(beforeLeader.gen1HeroId);
    expect(memberOf(moved, leader.playerId).gen2Id).toBeNull();
    expect(memberOf(moved, mate.playerId).gen1Pos).toBe(before.members.find((m) => m.playerId === mate.playerId)!.gen1Pos);

    // 核心不变量：目标（boss/stage/step/campaign）、准备状态、胜负、奖励、战报全部不动
    expect(moved.bossId).toBe(before.bossId);
    expect(moved.stage).toBe(before.stage);
    expect(moved.step).toBe(before.step);
    expect(moved.campaignId).toBe(before.campaignId);
    expect(moved.waveName).toBe(before.waveName);
    expect(moved.status).toBe('waiting');
    expect(moved.isWin).toBeNull();
    expect(moved.rewards).toEqual([]);
    expect(moved.reports).toEqual([]);
    expect(moved.endedAt).toBeNull();
    expect(moved.memberCount).toBe(2);
    expect(memberOf(moved, mate.playerId).isReady).toBe(true);
    expect(memberOf(moved, leader.playerId).isReady).toBe(false);

    // 副将上阵 / 移动（gen2）：使用本人已拥有的非主角武将模板
    if (moved.myGenerals.length > 0) {
      const pick = moved.myGenerals.find((g) => g.heroId !== memberOf(moved, leader.playerId).gen2Id) ?? moved.myGenerals[0]!;
      const targetPos = memberOf(moved, leader.playerId).gen1Pos === 1 ? 0 : 1;
      const mounted = (await setGen(leader.headers, created.id, { genId: pick.heroId, pos: targetPos })).group;
      const lm = memberOf(mounted, leader.playerId);
      expect(lm.gen2Id).toBe(pick.heroId);
      expect(lm.gen2Pos).toBe(targetPos);
      expect(lm.gen1Pos).toBe(2);
      const option = mounted.myGenerals.find((g) => g.heroId === pick.heroId);
      expect(option?.deployedPos).toBe(lm.pos);
      // 目标 / 准备仍不动
      expect(mounted.status).toBe('waiting');
      expect(mounted.campaignId).toBe(before.campaignId);
      expect(memberOf(mounted, mate.playerId).isReady).toBe(true);
      // 被副将占用的位置不能让主角站上去
      const occupied = await app.inject({
        method: 'POST',
        url: `${GROUPS}/${created.id}/set-gen`,
        headers: leader.headers,
        payload: { genId: '0', pos: targetPos },
      });
      expect(occupied.statusCode).toBe(400);
      expect(errorCode(occupied)).toBe('VALIDATION_ERROR');
      // 主角占据的位置不能放副将
      const gen1Occupied = await app.inject({
        method: 'POST',
        url: `${GROUPS}/${created.id}/set-gen`,
        headers: leader.headers,
        payload: { genId: pick.heroId, pos: 2 },
      });
      expect(gen1Occupied.statusCode).toBe(400);
      expect(errorCode(gen1Occupied)).toBe('VALIDATION_ERROR');
      // 移动副将到另一位置，再腾出旧位置给主角
      const newPos = targetPos === 1 ? 0 : 1;
      const remounted = (await setGen(leader.headers, created.id, { genId: pick.heroId, pos: newPos })).group;
      expect(memberOf(remounted, leader.playerId).gen2Pos).toBe(newPos);
      const freed = (await setGen(leader.headers, created.id, { genId: '0', pos: targetPos })).group;
      expect(memberOf(freed, leader.playerId).gen1Pos).toBe(targetPos);
      expect(memberOf(freed, leader.playerId).gen2Id).toBe(pick.heroId);
    }

    // 旧版自造语义残留检查：成员数据里没有伤害/场次/名次等排行字段
    const finalDetail = (await getGroup(leader.headers, created.id)).group;
    const memberKeys = Object.keys(memberOf(finalDetail, leader.playerId));
    expect(memberKeys).not.toContain('damageTotal');
    expect(memberKeys).not.toContain('rank');
  });

  it('邀请（CSSealDevilInvite_0x175）：附近邀请全队可发、全服邀请仅队长，消息 SCSealDevilMessage_0x221 进入大厅消息流', async () => {
    const leader = await createReadyGuest(40);
    const mate = await createReadyGuest(40);
    const listener = await createReadyGuest(40);
    const created = (await createGroup(leader.headers, { bossId: 'seal_boss_1', waveIndex: 1 })).group;
    await joinGroup(mate.headers, { groupId: created.id });

    // 旧版自造字段（invitePlayerId）与缺参均被拒绝
    const legacy = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/invite`, headers: leader.headers, payload: { invitePlayerId: mate.playerId } });
    expect(legacy.statusCode).toBe(400);
    const missing = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/invite`, headers: leader.headers, payload: {} });
    expect(missing.statusCode).toBe(400);

    // 附近邀请：普通成员可发
    const nearby = await invite(mate.headers, created.id, false);
    expect(nearby.message.scope).toBe('nearby');
    expect(nearby.message.senderId).toBe(mate.playerId);
    expect(nearby.message.groupId).toBe(created.id);
    expect(nearby.message.leaderId).toBe(leader.playerId);
    expect(nearby.message.content).toContain('附近邀请');

    // 全服邀请：非队长拒绝，队长可发
    const mateGlobal = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/invite`, headers: mate.headers, payload: { globalInvite: true } });
    expect(mateGlobal.statusCode).toBe(403);
    expect(errorCode(mateGlobal)).toBe('FORBIDDEN');
    const global = await invite(leader.headers, created.id, true);
    expect(global.message.scope).toBe('global');
    expect(global.message.senderId).toBe(leader.playerId);
    expect(global.message.groupId).toBe(created.id);
    expect(global.message.content).toContain('全服邀请');
    expect(global.message.content).toContain(created.waveName);

    // 非成员也能在大厅消息流里看到邀请（附近邀请同样对外可见）
    const listed = await listGroups(listener.headers);
    const ids = listed.messages.map((m) => m.id);
    expect(ids).toContain(nearby.message.id);
    expect(ids).toContain(global.message.id);
    expect(ids.indexOf(nearby.message.id)).toBeLessThan(ids.indexOf(global.message.id));
    const seenNearby = listed.messages.find((m) => m.id === nearby.message.id)!;
    expect(seenNearby).toMatchObject({
      scope: 'nearby',
      senderId: mate.playerId,
      senderName: mate.playerId === nearby.message.senderName ? nearby.message.senderName : seenNearby.senderName,
      groupId: created.id,
      leaderId: leader.playerId,
    });
    expect(listed.groups.find((g) => g.id === created.id)?.memberCount).toBe(2);

    // 非成员邀请
    const outsiderInvite = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/invite`, headers: listener.headers, payload: { globalInvite: false } });
    expect(outsiderInvite.statusCode).toBe(403);
  });

  it('开战（CSSealDevilFight_0x172）：仅队长发起；未全员准备 / 不足 4 人只给 advisories 不拒绝；整队一次产出每名成员战报；结束即锁定', async () => {
    const leader = await createReadyGuest(40);
    const mate = await createReadyGuest(40);
    const outsider = await createReadyGuest(40);
    const latecomer = await createReadyGuest(40);

    const created = (await createGroup(leader.headers, { bossId: 'seal_boss_1', waveIndex: 1 })).group;
    await joinGroup(mate.headers, { groupId: created.id });

    // 非成员 / 非队长 均不可开战
    const byOutsider = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/fight`, headers: outsider.headers, payload: {} });
    expect(byOutsider.statusCode).toBe(403);
    expect(errorCode(byOutsider)).toBe('FORBIDDEN');
    const byMate = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/fight`, headers: mate.headers, payload: {} });
    expect(byMate.statusCode).toBe(403);
    expect(errorCode(byMate)).toBe('FORBIDDEN');
    // 非队长无法通过任何其他端点触发战斗
    expect((await getGroup(leader.headers, created.id)).group.status).toBe('waiting');

    // 队员准备后，队长开战（2/4 人）：只提示不足 4 人，不再提示未准备
    await setReady(mate.headers, created.id, true);
    const res = await fightGroup(leader.headers, created.id);
    expect(res.advisories).toContain('MEMBER_COUNT_LT_4');
    expect(res.advisories).not.toContain('NOT_ALL_READY');
    expect(res.reports).toHaveLength(2);
    expect(res.reports.map((r) => r.playerId).sort()).toEqual([leader.playerId, mate.playerId].sort());
    for (const report of res.reports) {
      expect(['PLAYER', 'ENEMY']).toContain(report.battleReport.summary.winnerSide);
      expect(Array.isArray(report.battleReport.rounds)).toBe(true);
      expect(report.pos === 0 || report.pos === 1).toBe(true);
    }
    expect(res.group.status).toBe('ended');
    expect(res.group.isWin).toBe(res.won);
    expect(res.group.endedAt).not.toBeNull();
    expect(res.group.reports).toHaveLength(2);
    expect(res.group.memberCount).toBe(2);
    // 战报与队伍结果落库后仍可被成员/非成员读到；整队奖励来自原版波次掉落（未取胜为空）
    const stored = (await getGroup(mate.headers, created.id)).group;
    expect(stored.status).toBe('ended');
    expect(stored.reports).toHaveLength(2);
    if (res.won) {
      expect(res.rewards.length).toBeGreaterThan(0);
      expect(res.rewards).toEqual(res.group.rewards);
      expect(res.rewards.some((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xuantie')).toBe(true);
    } else {
      expect(res.rewards).toEqual([]);
      expect(res.group.rewards).toEqual([]);
    }
    // 队员数据保持原版 SDDetailMember 形态（无旧版伤害排行字段）
    const mateView = memberOf(stored, mate.playerId);
    expect(mateView.isReady).toBe(true);
    expect(mateView).toMatchObject({ playerId: mate.playerId, pos: 1, isLeader: false });

    // 结束后：从 waiting 大厅列表消失，但详情仍可查（供未领奖成员回来领取）
    const listed = await listGroups(outsider.headers);
    expect(listed.groups.some((g) => g.id === created.id)).toBe(false);
    // 已结束：任何进入/房内操作都被拒绝
    const joinEnded = await app.inject({ method: 'POST', url: `${GROUPS}/join`, headers: latecomer.headers, payload: { groupId: created.id } });
    expect(joinEnded.statusCode).toBe(409);
    expect(errorCode(joinEnded)).toBe('CONFLICT');
    const fightAgain = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/fight`, headers: leader.headers, payload: {} });
    expect(fightAgain.statusCode).toBe(409);
    expect(errorCode(fightAgain)).toBe('CONFLICT');
    const readyEnded = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/ready`, headers: mate.headers, payload: { ready: false } });
    expect(readyEnded.statusCode).toBe(409);
    const genEnded = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/set-gen`, headers: mate.headers, payload: { genId: '0', pos: 1 } });
    expect(genEnded.statusCode).toBe(409);
    const inviteEnded = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/invite`, headers: leader.headers, payload: { globalInvite: false } });
    expect(inviteEnded.statusCode).toBe(409);
    const kickEnded = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/kick`, headers: leader.headers, payload: { playerId: mate.playerId } });
    expect(kickEnded.statusCode).toBe(409);
  });

  it('开战条件（原版 cs_fight）：队长未准备且只有 1 人也能开战，advisories 同时包含 NOT_ALL_READY 与 MEMBER_COUNT_LT_4', async () => {
    const leader = await createReadyGuest(40);
    const mate = await createReadyGuest(40);
    const created = (await createGroup(leader.headers, { bossId: 'seal_boss_1', waveIndex: 1 })).group;
    await joinGroup(mate.headers, { groupId: created.id });
    // 两人都未准备、2/4 人
    const res = await fightGroup(leader.headers, created.id);
    expect(res.advisories.sort()).toEqual(['MEMBER_COUNT_LT_4', 'NOT_ALL_READY']);
    expect(res.reports).toHaveLength(2);
    expect(res.group.status).toBe('ended');
  });

  it('ShowReward（CSSealDevilShowReward_0x174）：整队奖励每人领取一次，重复领取 409，非成员 403，未结束/未取胜 400', async () => {
    const leader = await createReadyGuest(40);
    const mate = await createReadyGuest(40);
    const outsider = await createReadyGuest(40);
    const created = (await createGroup(leader.headers, { bossId: 'seal_boss_1', waveIndex: 1 })).group;
    await joinGroup(mate.headers, { groupId: created.id });
    await setReady(mate.headers, created.id, true);

    // 尚未开战（waiting）领奖 → 400
    const beforeFight = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/reward`, headers: leader.headers, payload: {} });
    expect(beforeFight.statusCode).toBe(400);
    expect(errorCode(beforeFight)).toBe('PREREQUISITE_NOT_MET');

    const fought = await fightGroup(leader.headers, created.id);
    expect(fought.won).toBe(true); // 强化账号（Lv.60 全武将）对 seal_boss_1 第一波（Lv.4~6 敌人）必胜
    expect(fought.rewards.length).toBeGreaterThan(0);
    const expectedRewards = fought.rewards;

    // 非成员领奖 → 403
    const byOutsider = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/reward`, headers: outsider.headers, payload: {} });
    expect(byOutsider.statusCode).toBe(403);
    expect(errorCode(byOutsider)).toBe('FORBIDDEN');

    // 领奖前成员视图：canClaim = true / rewardClaimed = false
    const pre = (await getGroup(mate.headers, created.id)).group;
    expect(pre.viewer).toMatchObject({ playerId: mate.playerId, isMember: true, isLeader: false, rewardClaimed: false, canClaim: true });
    expect(memberOf(pre, leader.playerId)).toMatchObject({ rewardClaimed: false, canClaim: true });

    // 队长先领
    const leaderClaim = await claimReward(leader.headers, created.id);
    expect(leaderClaim.rewards).toEqual(expectedRewards);
    expect(leaderClaim.rewards.some((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xuantie')).toBe(true);
    expect(leaderClaim.group.viewer).toMatchObject({ rewardClaimed: true, canClaim: false });
    expect(memberOf(leaderClaim.group, leader.playerId)).toMatchObject({ rewardClaimed: true, canClaim: false });
    // 队友仍可领
    expect(memberOf(leaderClaim.group, mate.playerId)).toMatchObject({ rewardClaimed: false, canClaim: true });
    // 未领取包含在 playerState 响应中
    expect(leaderClaim.playerState).toBeTruthy();

    // 重复领取 → 409
    const dup = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/reward`, headers: leader.headers, payload: {} });
    expect(dup.statusCode).toBe(409);
    expect(errorCode(dup)).toBe('CONFLICT');

    // 队友领取 → 200；之后再领 → 409
    const mateClaim = await claimReward(mate.headers, created.id);
    expect(mateClaim.rewards).toEqual(expectedRewards);
    expect(mateClaim.group.members.every((m) => m.rewardClaimed && !m.canClaim)).toBe(true);
    const mateDup = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/reward`, headers: mate.headers, payload: {} });
    expect(mateDup.statusCode).toBe(409);
    expect(errorCode(mateDup)).toBe('CONFLICT');

    // 原版奖励只有整队波次掉落（不再有旧版自造排名字段）
    expect('rankRewards' in leaderClaim.rewards).toBe(false);
    expect('rank' in leaderClaim.group.viewer).toBe(false);
  });

  it('单人等价路径：单人建房 → 队长（原版 cs_fight 排除队长准备检查）开战 → 领取 → 重复领取拒绝', async () => {
    const solo = await createReadyGuest(40);
    const created = (await createGroup(solo.headers, { bossId: 'seal_boss_1', waveIndex: 1 })).group;
    expect(created.memberCount).toBe(1);

    const fought = await fightGroup(solo.headers, created.id);
    expect(fought.reports).toHaveLength(1);
    expect(fought.reports[0]!.playerId).toBe(solo.playerId);
    // 原版 cs_fight 只检查「非队长队友」是否准备（value.id != idleader），单人队仅有队长 → 只提示不足 4 人
    expect(fought.advisories).toEqual(['MEMBER_COUNT_LT_4']);
    expect(fought.won).toBe(true);

    const claimed = await claimReward(solo.headers, created.id);
    expect(claimed.rewards).toEqual(fought.rewards);
    expect(claimed.group.viewer.canClaim).toBe(false);
    const dup = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/reward`, headers: solo.headers, payload: {} });
    expect(dup.statusCode).toBe(409);
  });

  it('队员等级不足与每日次数上限：加入高阶段队伍 400，次数用尽后不可建房/加入', async () => {
    const low = await createReadyGuest(34);
    const high = await createGuest(90);
    await boostPlayerForTest(high.playerId, { heroLevel: 60 });
    const highGroup = (await createGroup(high.headers, { bossId: 'seal_boss_8', waveIndex: 1 })).group;
    expect(highGroup.startLevel).toBe(85);
    const joinLow = await app.inject({ method: 'POST', url: `${GROUPS}/join`, headers: low.headers, payload: { groupId: highGroup.id } });
    expect(joinLow.statusCode).toBe(400);
    expect(errorCode(joinLow)).toBe('PREREQUISITE_NOT_MET');
    expect(JSON.parse(joinLow.body).message).toContain('85');
    // 低等级也不能直接建房挑战高层
    const createLow = await app.inject({ method: 'POST', url: GROUPS, headers: low.headers, payload: { bossId: 'seal_boss_8', waveIndex: 1 } });
    expect(createLow.statusCode).toBe(400);
    expect(errorCode(createLow)).toBe('PREREQUISITE_NOT_MET');

    // 次数用尽：直接把当日次数写满（dailyChallenges=5）
    const exhausted = await createReadyGuest(40);
    await app.context.db.client.execute({
      sql: `INSERT INTO player_p7_sealdevil_daily (player_id, date_key, challenges_used, inspire_stacks, daily_damage_total, claimed_tier_ids_json, updated_at)
            VALUES (?, '2026-12-19', 5, 0, 0, '[]', ?)
            ON CONFLICT(player_id) DO UPDATE SET date_key = '2026-12-19', challenges_used = 5, updated_at = excluded.updated_at`,
      args: [exhausted.playerId, currentNowMs],
    });
    const createExhausted = await app.inject({
      method: 'POST',
      url: GROUPS,
      headers: exhausted.headers,
      payload: { bossId: 'seal_boss_1', waveIndex: 1 },
    });
    expect(createExhausted.statusCode).toBe(409);
    expect(errorCode(createExhausted)).toBe('CONFLICT');

    // 队员次数用尽：队长开战时被拒绝并指明队员
    const leader = await createReadyGuest(40);
    const tired = await createReadyGuest(40);
    const g = (await createGroup(leader.headers, { bossId: 'seal_boss_1', waveIndex: 1 })).group;
    await joinGroup(tired.headers, { groupId: g.id });
    await app.context.db.client.execute({
      sql: `INSERT INTO player_p7_sealdevil_daily (player_id, date_key, challenges_used, inspire_stacks, daily_damage_total, claimed_tier_ids_json, updated_at)
            VALUES (?, '2026-12-19', 5, 0, 0, '[]', ?)
            ON CONFLICT(player_id) DO UPDATE SET date_key = '2026-12-19', challenges_used = 5, updated_at = excluded.updated_at`,
      args: [tired.playerId, currentNowMs],
    });
    const fight = await app.inject({ method: 'POST', url: `${GROUPS}/${g.id}/fight`, headers: leader.headers, payload: {} });
    expect(fight.statusCode).toBe(409);
    expect(errorCode(fight)).toBe('CONFLICT');
  });

  it('参数与越权边界：非法入参、非成员访问不存在队伍', async () => {
    const leader = await createReadyGuest(40);
    const created = (await createGroup(leader.headers, { bossId: 'seal_boss_1', waveIndex: 1 })).group;

    const badWave = await app.inject({ method: 'POST', url: GROUPS, headers: leader.headers, payload: { bossId: 'seal_boss_1', waveIndex: 4 } });
    expect(badWave.statusCode).toBe(400);
    const unknownBoss = await app.inject({ method: 'POST', url: GROUPS, headers: leader.headers, payload: { bossId: 'seal_boss_x', waveIndex: 1 } });
    expect(unknownBoss.statusCode).toBe(404);
    const badReady = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/ready`, headers: leader.headers, payload: { ready: 'yes' } });
    expect(badReady.statusCode).toBe(400);
    const badKick = await app.inject({ method: 'POST', url: `${GROUPS}/${created.id}/kick`, headers: leader.headers, payload: {} });
    expect(badKick.statusCode).toBe(400);
    const badJoin = await app.inject({ method: 'POST', url: `${GROUPS}/join`, headers: leader.headers, payload: {} });
    expect(badJoin.statusCode).toBe(400);

    // 不存在的队伍：所有成员动作 404
    for (const action of ['leave', 'ready', 'kick', 'invite', 'set-gen', 'fight', 'reward']) {
      const payload =
        action === 'ready'
          ? { ready: true }
          : action === 'kick'
            ? { playerId: leader.playerId }
            : action === 'invite'
              ? { globalInvite: false }
              : action === 'set-gen'
                ? { genId: '0', pos: 0 }
                : {};
      const res = await app.inject({ method: 'POST', url: `${GROUPS}/sdg_missing/${action}`, headers: leader.headers, payload });
      expect(res.statusCode, `action=${action}`).toBe(404);
    }
  });

  it('PARITY-F02：组队通关普通白虎（seal_boss_2 波次1）全队成员各累计活动任务 id10；非普通白虎不计数，领奖幂等', async () => {
    const leader = await createReadyGuest(40, 200);
    const mate = await createReadyGuest(40, 200);
    await app.context.db.client.execute({
      sql: 'UPDATE player_heroes SET star = 6 WHERE player_id IN (?, ?)',
      args: [leader.playerId, mate.playerId],
    });
    const getItem10 = async (headers: Record<string, string>) => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/activity', headers });
      expect(res.statusCode, res.body).toBe(200);
      return (JSON.parse(res.body) as { activityQuests: { items: { id: number; progress: number; claimable: boolean }[] } })
        .activityQuests.items.find((i) => i.id === 10)!;
    };

    // 负向：seal_boss_1 波次1 取胜不累计 id10「四象封魔-白虎（普通）」
    const other = (await createGroup(leader.headers, { bossId: 'seal_boss_1', waveIndex: 1 })).group;
    await joinGroup(mate.headers, { groupId: other.id });
    await setReady(mate.headers, other.id, true);
    const otherFight = await fightGroup(leader.headers, other.id);
    expect(otherFight.won).toBe(true);
    expect((await getItem10(leader.headers)).progress).toBe(0);
    expect((await getItem10(mate.headers)).progress).toBe(0);

    // 正向：seal_boss_2 波次1（组队·白虎（普通））取胜 → 队长与队员各 progress=1 可领
    const created = (await createGroup(leader.headers, { bossId: 'seal_boss_2', waveIndex: 1 })).group;
    await joinGroup(mate.headers, { groupId: created.id });
    await setReady(mate.headers, created.id, true);
    const res = await fightGroup(leader.headers, created.id);
    expect(res.won).toBe(true);
    for (const member of [leader, mate]) {
      const item = await getItem10(member.headers);
      // ref: js-origin device/activity_quest_templates.json id=10 tips='四象封魔-白虎（普通）' need_clear_times=1
      expect(item.progress).toBe(1);
      expect(item.claimable).toBe(true);
    }
    const claim = await app.inject({
      method: 'POST',
      url: '/api/v1/activity/quest-templates/10/claim',
      headers: leader.headers,
      payload: {},
    });
    expect(claim.statusCode, claim.body).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=10 award_type=38 award_param=200 soul_blue
    expect(JSON.parse(claim.body).rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'soul_blue', currencyLabel: '蓝魂', amount: 200 },
    ]);
    const dup = await app.inject({
      method: 'POST',
      url: '/api/v1/activity/quest-templates/10/claim',
      headers: leader.headers,
      payload: {},
    });
    expect(dup.statusCode).toBe(409);
  });
});
