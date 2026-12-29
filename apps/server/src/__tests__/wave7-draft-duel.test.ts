/**
 * 62 校场夺帅（公平 Draft PvP）服务端契约测试。
 * ref: PHASE-7-TASK-LIST.md §六 T7-D1 §9（行 6163-6200）
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  DraftCurrentResponseSchema,
  DraftInviteResponseSchema,
  DraftSessionResponseSchema,
  DraftSessionViewSchema,
  rollDraftDice,
  type DraftSessionView,
} from '@js/shared';
import { buildApp } from '../app.js';

const TEST_JWT_SECRET = 'wave7-draft-duel-test-secret-0123456789abcdef';
const DEFAULT_NOW = Date.UTC(2026, 11, 22, 8, 0, 0);

let app: FastifyInstance;
let tempDir: string;
let currentNow = DEFAULT_NOW;
let playerSeq = 0;
let reqSeq = 0;

interface Player {
  playerId: string;
  name: string;
  headers: Record<string, string>;
}

function rid(): string {
  reqSeq += 1;
  return `draft_req_${reqSeq}_${currentNow}`;
}

async function createPlayer(level = 25, label = '夺帅'): Promise<Player> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode, res.body).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  playerSeq += 1;
  const name = `${label}${playerSeq}`;
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = ?, name = ?, copper = 1000, gold = 100 WHERE id = ?',
    args: [level, name, auth.playerId],
  });
  return { playerId: auth.playerId, name, headers: { authorization: `Bearer ${auth.token}` } };
}

async function inviteAs(a: Player, payload: Record<string, unknown>) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/draft-duels/invite',
    headers: a.headers,
    payload: { requestId: rid(), ...payload },
  });
  expect(res.statusCode, res.body).toBe(200);
  return DraftInviteResponseSchema.parse(JSON.parse(res.body) as unknown);
}

async function postAction(a: Player, id: string, action: string, payload: Record<string, unknown>, expected = 200) {
  const res = await app.inject({
    method: 'POST',
    url: `/api/v1/draft-duels/${id}/${action}`,
    headers: a.headers,
    payload: { requestId: rid(), ...payload },
  });
  expect(res.statusCode, `${action}: ${res.body}`).toBe(expected);
  return res;
}

async function getSession(a: Player, id: string, expected = 200): Promise<DraftSessionView> {
  const res = await app.inject({ method: 'GET', url: `/api/v1/draft-duels/${id}`, headers: a.headers });
  expect(res.statusCode, res.body).toBe(expected);
  if (expected !== 200) {
    expect(JSON.parse(res.body) as { code?: string }).toHaveProperty('code');
    return null as unknown as DraftSessionView;
  }
  return DraftSessionResponseSchema.parse(JSON.parse(res.body) as unknown).session;
}

async function getCurrent(a: Player) {
  const res = await app.inject({ method: 'GET', url: '/api/v1/draft-duels/current', headers: a.headers });
  expect(res.statusCode, res.body).toBe(200);
  return DraftCurrentResponseSchema.parse(JSON.parse(res.body) as unknown);
}

async function moveToPickHero(a: Player, b: Player): Promise<string> {
  const inv = await inviteAs(a, { targetPlayerId: b.playerId });
  expect(inv.result).toBe(1);
  const id = inv.duelId!;
  await postAction(b, id, 'accept', {});
  await postAction(a, id, 'order', { order: 1 });
  await postAction(b, id, 'order', { order: 2 });
  return id;
}

async function playPicks(id: string, a: Player, b: Player): Promise<void> {
  // 1-2-2-1: HOST(先手) A 选 10 → GUEST B 选 20、21 → HOST A 选 11、12 → GUEST B 选 22
  await postAction(a, id, 'pick-hero', { pickIndex: 10 });
  await postAction(b, id, 'pick-hero', { pickIndex: 20 });
  await postAction(b, id, 'pick-hero', { pickIndex: 21 });
  await postAction(a, id, 'pick-hero', { pickIndex: 11 });
  await postAction(a, id, 'pick-hero', { pickIndex: 12 });
  await postAction(b, id, 'pick-hero', { pickIndex: 22 });
}

async function moveToFight(a: Player, b: Player): Promise<string> {
  const id = await moveToPickHero(a, b);
  await playPicks(id, a, b);
  await postAction(a, id, 'pick-formation', { formationId: '1' });
  await postAction(b, id, 'pick-formation', { formationId: '2' });
  await postAction(a, id, 'place', {
    assignments: [
      { presetGeneralId: 10, slot: 0 },
      { presetGeneralId: 11, slot: 1 },
      { presetGeneralId: 12, slot: 3 },
    ],
  });
  await postAction(b, id, 'place', {
    assignments: [
      { presetGeneralId: 20, slot: 0 },
      { presetGeneralId: 21, slot: 1 },
      { presetGeneralId: 22, slot: 3 },
    ],
  });
  return id;
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-wave7d-draft-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'wave7d.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    now: () => currentNow,
    seedGenerator: () => {
      playerSeq += 13;
      return (playerSeq * 2654435761) >>> 0;
    },
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
}, 30_000);

afterAll(async () => {
  try {
    await app.close();
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('62 校场夺帅（公平 Draft PvP）后端契约', () => {
  it('#1 邀请结果码：找不到玩家=4、不能邀请自己=4、等级不足=7/8、正常发出=1 且幂等返回同一对局', async () => {
    // ref: PHASE-7-TASK-LIST.md §六 6194/21258/21295/21296/21300/21301；原版 result 码语义
    const a = await createPlayer(25);
    const b = await createPlayer(25);
    const low = await createPlayer(10);

    const notFound = await inviteAs(a, { name: '不存在的玩家名字_xyz' });
    expect(notFound.result).toBe(4);
    expect(notFound.duelId).toBeNull();

    const self = await inviteAs(a, { targetPlayerId: a.playerId });
    expect(self.result).toBe(4);

    const lowSelf = await inviteAs(low, { targetPlayerId: b.playerId });
    expect(lowSelf.result).toBe(7);
    expect(lowSelf.minLvl).toBe(20);
    expect(lowSelf.message).toContain('20');

    const lowTarget = await inviteAs(a, { targetPlayerId: low.playerId });
    expect(lowTarget.result).toBe(8);
    expect(lowTarget.message).toContain('20');

    const sameReq = rid();
    const firstRes = await app.inject({
      method: 'POST',
      url: '/api/v1/draft-duels/invite',
      headers: a.headers,
      payload: { requestId: sameReq, name: b.name },
    });
    expect(firstRes.statusCode, firstRes.body).toBe(200);
    const first = DraftInviteResponseSchema.parse(JSON.parse(firstRes.body) as unknown);
    expect(first.result).toBe(1);
    expect(first.session?.status).toBe('INVITED');
    expect(first.session?.opponentName).toBe(b.name);

    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/draft-duels/invite',
      headers: a.headers,
      payload: { requestId: sameReq, name: b.name },
    });
    const dup = DraftInviteResponseSchema.parse(JSON.parse(dupRes.body) as unknown);
    expect(dup.result).toBe(1);
    expect(dup.duelId).toBe(first.duelId);

    // 第三者对已有未结束会话的受邀方发起邀请 → 对方正忙 result=2
    const c = await createPlayer(25);
    const busy = await inviteAs(c, { targetPlayerId: b.playerId });
    expect(busy.result).toBe(2);
    expect(busy.message).toBe('对方正忙');

    // 邀请者自身已有进行中会话再次邀请他人 → 当前状态不能发起切磋 result=2
    const ownBusy = await inviteAs(a, { targetPlayerId: c.playerId });
    expect(ownBusy.result).toBe(2);
    expect(ownBusy.message).toBe('当前状态不能发起切磋');
  });

  it('#2 邀请幂等/越权保护：只有受邀方能接受且重复接受第二次失败；非参与者查看对局 403 FORBIDDEN', async () => {
    // ref: PHASE-7-TASK-LIST.md §六 6175
    const a = await createPlayer();
    const b = await createPlayer();
    const c = await createPlayer();
    const inv = await inviteAs(a, { targetPlayerId: b.playerId });
    const id = inv.duelId!;

    // 邀请者在 INVITED 状态自己调用 accept → 403
    await postAction(a, id, 'accept', {}, 403);
    // 非参与者 C 调 GET → 403
    await getSession(c, id, 403);
    // 非参与者 C 调 cancel → 403
    await postAction(c, id, 'cancel', {}, 403);
    // 受邀方 B 第一次接受成功
    const accepted = await postAction(b, id, 'accept', { expectedVersion: inv.session!.version });
    const view = DraftSessionResponseSchema.parse(JSON.parse(accepted.body) as unknown).session;
    expect(view.status).toBe('SELECT_ORDER');
    // 重复接受第二次报错（非 2xx）
    const again = await app.inject({
      method: 'POST',
      url: `/api/v1/draft-duels/${id}/accept`,
      headers: b.headers,
      payload: { requestId: rid() },
    });
    expect(again.statusCode).not.toBe(200);
  });

  it('#3 选择先后手：意愿相反按意愿；双方都想先手走掷骰且与 rollDraftDice(seed) 完全一致', async () => {
    // ref: PHASE-7-TASK-LIST.md §六 6176-6179 / 公式 §5 resolveFirstSide
    const a = await createPlayer();
    const b = await createPlayer();
    const inv = await inviteAs(a, { targetPlayerId: b.playerId });
    const id = inv.duelId!;
    await postAction(b, id, 'accept', {});

    await postAction(a, id, 'order', { order: 1 });
    const midA = await getSession(a, id);
    expect(midA.status).toBe('SELECT_ORDER');
    expect(midA.myOrderWish).toBe(1);
    expect(midA.opponentOrderWishSubmitted).toBe(false);

    await postAction(b, id, 'order', { order: 2 });
    const afterA = await getSession(a, id);
    const afterB = await getSession(b, id);
    expect(afterA.status).toBe('PICK_HERO');
    expect(afterA.firstSide).toBe('HOST');
    expect(afterA.isMyTurn).toBe(true);
    expect(afterB.isMyTurn).toBe(false);
    expect(afterB.myPicks).toEqual([]);

    // 另一场双方都选先手(1) → 掷骰分支
    const c = await createPlayer();
    const d = await createPlayer();
    const inv2 = await inviteAs(c, { targetPlayerId: d.playerId });
    const id2 = inv2.duelId!;
    await postAction(d, id2, 'accept', {});
    await postAction(c, id2, 'order', { order: 1 });
    await postAction(d, id2, 'order', { order: 1 });
    const vc = await getSession(c, id2);
    const vd = await getSession(d, id2);
    const seedRow = await app.context.db.client.execute({
      sql: 'SELECT seed FROM wave7_draft_sessions WHERE id = ?',
      args: [id2],
    });
    const seed = Number(seedRow.rows[0]!.seed);
    const expected = rollDraftDice(seed);
    expect([vc.diceHost, vc.diceGuest]).toEqual([expected.diceHost, expected.diceGuest]);
    expect(vc.diceHost).toBeGreaterThanOrEqual(1);
    expect(vc.diceHost).toBeLessThanOrEqual(6);
    expect(vc.diceGuest).toBeGreaterThanOrEqual(1);
    expect(vc.diceGuest).toBeLessThanOrEqual(6);
    expect(vc.firstSide).toBe(expected.winnerSide);
    expect(vd.diceHost).toBe(vc.diceHost);
    expect(vd.diceGuest).toBe(vc.diceGuest);
    expect(vd.firstSide).toBe(vc.firstSide);
  });

  it('#4 公平轮流选将 1-2-2-1 与去重：非回合方 403、重复选 409、6 手后主机 [10,11,12] 客机 [20,21,22] 自动进入选阵型', async () => {
    // ref: PHASE-7-TASK-LIST.md §六 6180-6183
    const a = await createPlayer();
    const b = await createPlayer();
    const id = await moveToPickHero(a, b);

    // 非回合方 B 抢先选 → 403
    await postAction(b, id, 'pick-hero', { pickIndex: 20 }, 403);

    const s0 = await getSession(a, id);
    expect(s0.pool).toHaveLength(81);
    expect(s0.isMyTurn).toBe(true);
    expect(s0.turnSide).toBe('HOST');
    expect(s0.pickStep).toBe(0);

    await postAction(a, id, 'pick-hero', { pickIndex: 10, expectedVersion: s0.version });
    const s1 = await getSession(b, id);
    expect(s1.pickStep).toBe(1);
    expect(s1.isMyTurn).toBe(true);
    expect(s1.myPicks).toEqual([]);
    expect(s1.opponentPicks).toEqual([10]);
    expect(s1.turnSide).toBe('GUEST');
    // 已被选走的 10 已被标记 HOST
    expect(s1.pool.find((p) => p.id === 10)?.pickedBy).toBe('HOST');

    // B 抢已被 A 选走的 10 → 409 且包含「已被选用」
    const dup = await postAction(b, id, 'pick-hero', { pickIndex: 10 }, 409);
    expect(dup.body).toContain('已被选用');
    const still = await getSession(a, id);
    expect(still.pickStep).toBe(1);

    await postAction(b, id, 'pick-hero', { pickIndex: 20 });
    await postAction(b, id, 'pick-hero', { pickIndex: 21 });
    // 轮到 HOST A
    const s3 = await getSession(a, id);
    expect(s3.turnSide).toBe('HOST');
    expect(s3.opponentPicks).toEqual([20, 21]);
    await postAction(a, id, 'pick-hero', { pickIndex: 11 });
    await postAction(a, id, 'pick-hero', { pickIndex: 12 });
    const s5 = await getSession(b, id);
    expect(s5.turnSide).toBe('GUEST');
    await postAction(b, id, 'pick-hero', { pickIndex: 22 });

    const done = await getSession(a, id);
    expect(done.status).toBe('PICK_FORMATION');
    expect(done.pickStep).toBe(6);
    expect(done.myPicks).toEqual([10, 11, 12]);
    expect(done.opponentPicks).toEqual([20, 21, 22]);
  });

  it('#5 选阵型校验：非法阵型 9 → 400；双方选定后进入布阵，布阵越权/重复位置拒绝，双方提交后立即自动完赛', async () => {
    // ref: PHASE-7-TASK-LIST.md §六 6184-6188
    const a = await createPlayer();
    const b = await createPlayer();
    const id = await moveToPickHero(a, b);
    await playPicks(id, a, b);

    await postAction(a, id, 'pick-formation', { formationId: '9' }, 400);
    await postAction(a, id, 'pick-formation', { formationId: '1' });
    const mid = await getSession(b, id);
    expect(mid.status).toBe('PICK_FORMATION');
    expect(mid.opponentFormationId).toBe('1');
    expect(mid.opponentFormationSubmitted).toBe(true);
    await postAction(b, id, 'pick-formation', { formationId: '2' });
    const setState = await getSession(a, id);
    expect(setState.status).toBe('SET_FORMATION');

    // A 使用对方所选武将 20 → 400 且提示只能使用自己已选定 3 名武将
    const wrongOwner = await postAction(
      a,
      id,
      'place',
      {
        assignments: [
          { presetGeneralId: 20, slot: 0 },
          { presetGeneralId: 11, slot: 1 },
          { presetGeneralId: 12, slot: 3 },
        ],
      },
      400,
    );
    expect(wrongOwner.body).toContain('只能使用本场已选定的 3 名武将');
    // 重复 slot → 400
    await postAction(
      a,
      id,
      'place',
      {
        assignments: [
          { presetGeneralId: 10, slot: 0 },
          { presetGeneralId: 11, slot: 0 },
          { presetGeneralId: 12, slot: 3 },
        ],
      },
      400,
    );

    await postAction(a, id, 'place', {
      assignments: [
        { presetGeneralId: 10, slot: 0 },
        { presetGeneralId: 11, slot: 1 },
        { presetGeneralId: 12, slot: 3 },
      ],
    });
    const afterA = await getSession(b, id);
    expect(afterA.status).toBe('SET_FORMATION');
    expect(afterA.myPlacement).toEqual([]);
    const afterA2 = await getSession(a, id);
    expect(afterA2.myPlacement).toEqual([
      { presetGeneralId: 10, slot: 0 },
      { presetGeneralId: 11, slot: 1 },
      { presetGeneralId: 12, slot: 3 },
    ]);

    const finishedRes = await postAction(b, id, 'place', {
      assignments: [
        { presetGeneralId: 20, slot: 0 },
        { presetGeneralId: 21, slot: 1 },
        { presetGeneralId: 22, slot: 3 },
      ],
    });
    const finished = DraftSessionResponseSchema.parse(JSON.parse(finishedRes.body) as unknown).session;
    expect(finished.status).toBe('FIGHT');
    expect(['HOST', 'GUEST']).toContain(finished.winnerSide);
  });

  it('#6 战斗结算与双方视角：胜者横幅含双方昵称与「校场夺帅」无控制码；双方战报互异且可查看；战报来源标签含校场夺帅；元宝铜钱不增加', async () => {
    // ref: PHASE-7-TASK-LIST.md §六 6190-6193 / seed wave7-draft-duel.json rewardCopper=0
    const a = await createPlayer();
    const b = await createPlayer();
    const beforeA = await app.context.db.client.execute({
      sql: 'SELECT copper, gold FROM players WHERE id = ?',
      args: [a.playerId],
    });
    const id = await moveToFight(a, b);
    const va = await getSession(a, id);
    const vb = await getSession(b, id);

    expect(va.status).toBe('FIGHT');
    expect(vb.status).toBe('FIGHT');
    expect(va.winnerSide).toBe(vb.winnerSide);
    expect(va.iWon).toBe(!vb.iWon);
    expect(va.myReplayId).not.toBe(vb.myReplayId);
    expect(va.myReplayId.length).toBeGreaterThan(0);
    expect(vb.myReplayId.length).toBeGreaterThan(0);
    const winnerName = va.winnerSide === 'HOST' ? a.name : b.name;
    const loserName = va.winnerSide === 'HOST' ? b.name : a.name;
    expect(va.resultBanner).toBe(`${winnerName}在切磋【校场夺帅】中战胜了${loserName}！`);
    expect(va.resultBanner).not.toContain('#c=');
    expect(va.resultBanner).not.toContain('%s');

    // 双方各自查看本人 replay 行 200
    for (const [player, replayId] of [
      [a, va.myReplayId],
      [b, vb.myReplayId],
    ] as const) {
      const rv = await app.inject({ method: 'GET', url: `/api/v1/reports/${replayId}/view`, headers: player.headers });
      expect(rv.statusCode, rv.body).toBe(200);
    }
    // 战报列表中可见来源标签
    const list = await app.inject({ method: 'GET', url: '/api/v1/reports', headers: a.headers });
    expect(list.statusCode, list.body).toBe(200);
    expect(list.body).toContain('校场夺帅');

    // 奖励防刷：元宝与铜钱不变（rewardCopper=0）
    const afterA = await app.context.db.client.execute({
      sql: 'SELECT copper, gold FROM players WHERE id = ?',
      args: [a.playerId],
    });
    expect(Number(afterA.rows[0]!.copper)).toBe(Number(beforeA.rows[0]!.copper));
    expect(Number(afterA.rows[0]!.gold)).toBe(Number(beforeA.rows[0]!.gold));
  });

  it('#7 超时托管：邀请 90 秒未接受自动取消可重新邀请；接受后挂机 600 秒自动选将/阵型/布阵并完赛', async () => {
    // ref: PHASE-7-TASK-LIST.md §六 6194-6197 / seed timeouts inviteWaitSec=90
    const a = await createPlayer();
    const b = await createPlayer();
    const inv = await inviteAs(a, { targetPlayerId: b.playerId });
    const id = inv.duelId!;
    currentNow += 95_000;
    const cur = await getCurrent(a);
    expect(cur.active).toBeNull();
    const canceled = await getSession(a, id);
    expect(canceled.status).toBe('CANCELED');

    // 过期后可以重新邀请（不被老邀请卡 BUSY）
    const re = await inviteAs(a, { targetPlayerId: b.playerId });
    expect(re.result).toBe(1);
    const id2 = re.duelId!;
    await postAction(b, id2, 'accept', {});
    currentNow += 600_000;
    const auto = await getSession(a, id2);
    expect(auto.status).toBe('FIGHT');
    expect(auto.myReplayId.length).toBeGreaterThan(0);
    expect(auto.myPicks).toHaveLength(3);
    expect(auto.opponentPicks).toHaveLength(3);
    expect(new Set([...auto.myPicks, ...auto.opponentPicks]).size).toBe(6);
    expect(auto.myPicks.every((n) => n >= 1 && n <= 81)).toBe(true);
  });

  it('#8 部分超时精确恢复：第 1 手 25 秒超时后仅自动补 1 手，下一手倒计时约 15 秒', async () => {
    // ref: PHASE-7-TASK-LIST.md §六 6197 / seed pickHeroTurnSec=25
    const a = await createPlayer();
    const b = await createPlayer();
    const id = await moveToPickHero(a, b);
    currentNow += 35_000;
    const view = await getSession(a, id);
    expect(view.status).toBe('PICK_HERO');
    expect(view.pickStep).toBe(1);
    expect(view.remainingSec).toBe(15);
    expect(view.myPicks.length + view.opponentPicks.length).toBe(1);
  });

  it('#9 取消后不可再操作：SELECT_ORDER 取消进入 CANCELED，之后 order 返回非 2xx', async () => {
    // ref: PHASE-7-TASK-LIST.md §六 6198
    const a = await createPlayer();
    const b = await createPlayer();
    const inv = await inviteAs(a, { targetPlayerId: b.playerId });
    const id = inv.duelId!;
    await postAction(b, id, 'accept', {});
    await postAction(a, id, 'cancel', {});
    const v = await getSession(b, id);
    expect(v.status).toBe('CANCELED');
    expect(v.cancelReason).toContain(a.name);
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/draft-duels/${id}/order`,
      headers: b.headers,
      payload: { requestId: rid(), order: 2 },
    });
    expect(res.statusCode).not.toBe(200);
  });

  it('#10 同 expectedVersion 并发选将只推进一手，不会出现同一步两人选进导致人数错乱', async () => {
    // ref: PHASE-7-TASK-LIST.md §六 6199
    const a = await createPlayer();
    const b = await createPlayer();
    const id = await moveToPickHero(a, b);
    const v = await getSession(a, id);
    const [r1, r2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/v1/draft-duels/${id}/pick-hero`,
        headers: a.headers,
        payload: { requestId: rid(), pickIndex: 10, expectedVersion: v.version },
      }),
      app.inject({
        method: 'POST',
        url: `/api/v1/draft-duels/${id}/pick-hero`,
        headers: a.headers,
        payload: { requestId: rid(), pickIndex: 11, expectedVersion: v.version },
      }),
    ]);
    const codes = [r1.statusCode, r2.statusCode].sort();
    expect(codes).toEqual([200, 409]);
    const after = await getSession(a, id);
    expect(after.pickStep).toBe(1);
    expect(after.myPicks).toHaveLength(1);
    expect(after.turnSide).toBe('GUEST');
  });

  it('#11 边界校验：重复 version 过期写回 409 VERSION_CONFLICT；拉黑关系邀请 result=3', async () => {
    // ref: PHASE-7-TASK-LIST.md §六 6060 (result 3) / 6044 (VERSION_CONFLICT)
    const a = await createPlayer();
    const b = await createPlayer();
    const inv = await inviteAs(a, { targetPlayerId: b.playerId });
    const id = inv.duelId!;
    await postAction(b, id, 'accept', { expectedVersion: inv.session!.version });
    // 用过期 version 再 accept → 409
    const stale = await app.inject({
      method: 'POST',
      url: `/api/v1/draft-duels/${id}/accept`,
      headers: b.headers,
      payload: { requestId: rid(), expectedVersion: inv.session!.version },
    });
    expect(stale.statusCode).toBe(409);

    // 拉黑关系：c 把 d 拉黑，d 邀请 c → result 3
    const c = await createPlayer();
    const d = await createPlayer();
    const now = currentNow;
    await app.context.db.client.execute({
      sql: "INSERT INTO p9_wp15_profiles (player_id, blocked_ids_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET blocked_ids_json = excluded.blocked_ids_json",
      args: [c.playerId, JSON.stringify([d.playerId]), now],
    });
    const blocked = await inviteAs(d, { targetPlayerId: c.playerId });
    expect(blocked.result).toBe(3);
  });

  it('同 requestId 并发邀请幂等：仅落一条会话且两次返回同一 duelId', async () => {
    const a = await createPlayer();
    const b = await createPlayer();
    const requestId = 'draft_same_req_concurrent_1';
    const fire = () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/draft-duels/invite',
        headers: a.headers,
        payload: { requestId, targetPlayerId: b.playerId },
      });
    const [r1, r2] = await Promise.all([fire(), fire()]);
    expect([r1.statusCode, r2.statusCode]).toEqual([200, 200]);
    const v1 = DraftInviteResponseSchema.parse(JSON.parse(r1.body) as unknown);
    const v2 = DraftInviteResponseSchema.parse(JSON.parse(r2.body) as unknown);
    expect(v1.result).toBe(1);
    expect(v2.result).toBe(1);
    expect(v1.duelId).toBeTruthy();
    expect(v2.duelId).toBe(v1.duelId);
    // ref: wave7-draft-duel.schema.ts 唯一索引 uq_w7_draft_host_req(host_id, request_id)
    const cnt = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS c FROM wave7_draft_sessions WHERE host_id = ? AND request_id = ?',
      args: [a.playerId, requestId],
    });
    expect(Number(cnt.rows[0]!.c)).toBe(1);
  });

  it('两邀请者并发邀请同一目标：仅一场开放会话，另一请求返回对方正忙', async () => {
    const x = await createPlayer();
    const y = await createPlayer();
    const target = await createPlayer();
    const fire = (inviter: Player, requestId: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/draft-duels/invite',
        headers: inviter.headers,
        payload: { requestId, targetPlayerId: target.playerId },
      });
    const [r1, r2] = await Promise.all([
      fire(x, 'draft_race_x_1'),
      fire(y, 'draft_race_y_1'),
    ]);
    expect([r1.statusCode, r2.statusCode]).toEqual([200, 200]);
    const results = [
      DraftInviteResponseSchema.parse(JSON.parse(r1.body) as unknown),
      DraftInviteResponseSchema.parse(JSON.parse(r2.body) as unknown),
    ]
      .map((r) => r.result)
      .sort();
    // ref: 任务书 T7-D1 result=1 邀请成功 / result=2 对方正忙
    expect(results).toEqual([1, 2]);
    const open = await app.context.db.client.execute({
      sql: `SELECT COUNT(*) AS c FROM wave7_draft_sessions
            WHERE (host_id = ? OR guest_id = ?)
              AND status IN ('INVITED','SELECT_ORDER','PICK_HERO','PICK_FORMATION','SET_FORMATION')`,
      args: [target.playerId, target.playerId],
    });
    expect(Number(open.rows[0]!.c)).toBe(1);
  });
});
