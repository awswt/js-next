/**
 * P-01~P-04 高级招募任务线统一服务回归。
 *
 * 权威出处：
 * - premium_general_quests：idgeneral_template=22 → quest_startid=1, quest_maxstep=3；
 *   idgeneral_template=69 → quest_startid=4, quest_maxstep=5。
 * - premium_quests（旧表，9 行）与 premium_quest_new（运行时键，物理文件 premium_quest_news.json，id 4..9）。
 * - premium_purple_gens：{num:1,type:9,amount:10}/{num:2,type:10,amount:100}/{num:3,type:30,amount:1000}。
 * - PremiumUI.cs:3562（赵云新表 quest69+startid）/ :3577（端口 1833）/ :3601（回包 quest69-1+startid）。
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  PlayerStateResponseSchema,
  PremiumQuestActionResponseSchema,
  PremiumQuestStateResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const JWT_SECRET = 'premium-quests-unified-test-secret-0123456789';
const ADMIN_KEY = 'premium-quests-unified-test-admin-key';
const BASE_TIME = Date.UTC(2026, 11, 29, 20, 0, 0);
const apps = new Set<FastifyInstance>();
let previousAdminKey: string | undefined;
let previousNewTable: string | undefined;

type SqlArg = string | number | null;

beforeAll(() => {
  previousAdminKey = process.env.ADMIN_CONSOLE_KEY;
  process.env.ADMIN_CONSOLE_KEY = ADMIN_KEY;
});

beforeEach(() => {
  previousNewTable = process.env.PREMIUM_ZHAOYUN_NEW_TABLE;
  delete process.env.PREMIUM_ZHAOYUN_NEW_TABLE;
});

afterEach(async () => {
  if (previousNewTable === undefined) delete process.env.PREMIUM_ZHAOYUN_NEW_TABLE;
  else process.env.PREMIUM_ZHAOYUN_NEW_TABLE = previousNewTable;
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

afterAll(() => {
  if (previousAdminKey === undefined) delete process.env.ADMIN_CONSOLE_KEY;
  else process.env.ADMIN_CONSOLE_KEY = previousAdminKey;
});

async function makeApp(): Promise<FastifyInstance> {
  let seed = 101;
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: JWT_SECRET,
    now: () => BASE_TIME,
    seedGenerator: () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed;
    },
    authRateLimit: false,
    redisUrl: null,
  });
  apps.add(app);
  return app;
}

interface Guest {
  playerId: string;
  token: string;
  headers: Record<string, string>;
}

async function createGuest(app: FastifyInstance): Promise<Guest> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/guest',
    payload: {},
  });
  expect(response.statusCode, response.body).toBe(201);
  const auth = AuthResponseSchema.parse(response.json());
  return {
    playerId: auth.playerId,
    token: auth.token,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

async function execSql(app: FastifyInstance, text: string, args: SqlArg[] = []): Promise<void> {
  await app.context.db.client.execute({ sql: text, args });
}

async function queryRows<T extends Record<string, unknown>>(
  app: FastifyInstance,
  text: string,
  args: SqlArg[] = [],
): Promise<T[]> {
  const result = await app.context.db.client.execute({ sql: text, args });
  return result.rows as unknown as T[];
}

async function adminGrant(
  app: FastifyInstance,
  playerId: string,
  rewards: Array<Record<string, unknown>>,
): Promise<void> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/grant',
    headers: { 'x-admin-key': ADMIN_KEY },
    payload: { playerId, rewards },
  });
  expect(response.statusCode, response.body).toBe(200);
}

async function readPlayer(app: FastifyInstance, guest: Guest) {
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/player/state',
    headers: guest.headers,
  });
  expect(response.statusCode, response.body).toBe(200);
  return PlayerStateResponseSchema.parse(response.json());
}

async function readState(app: FastifyInstance, guest: Guest) {
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/premium-quests/state',
    headers: guest.headers,
  });
  expect(response.statusCode, response.body).toBe(200);
  return PremiumQuestStateResponseSchema.parse(response.json());
}

async function postAction(app: FastifyInstance, guest: Guest, url: string) {
  return app.inject({
    method: 'POST',
    url,
    headers: guest.headers,
    payload: {},
  });
}

async function getCurrency(app: FastifyInstance, playerId: string, currency: string): Promise<number> {
  const rows = await queryRows<{ amount: number }>(
    app,
    'SELECT amount FROM wp7_player_currencies WHERE player_id = ? AND currency = ?',
    [playerId, currency],
  );
  return Number(rows[0]?.amount ?? 0);
}

async function getSoul(app: FastifyInstance, playerId: string, color: 'purple' | 'orange'): Promise<number> {
  const rows = await queryRows<{ total: number }>(
    app,
    `SELECT COALESCE(SUM(${color}), 0) AS total FROM player_souls WHERE player_id = ?`,
    [playerId],
  );
  return Number(rows[0]?.total ?? 0);
}

async function getItemQuantity(app: FastifyInstance, playerId: string, itemId: string): Promise<number> {
  const rows = await queryRows<{ q: number }>(
    app,
    'SELECT COALESCE(SUM(quantity), 0) AS q FROM player_inventory WHERE player_id = ? AND item_id = ?',
    [playerId, itemId],
  );
  return Number(rows[0]?.q ?? 0);
}

async function insertHero(
  app: FastifyInstance,
  playerId: string,
  templateId: string,
): Promise<void> {
  await execSql(
    app,
    `INSERT INTO player_heroes
      (id, player_id, template_id, level, star, exp, is_main_hero, equipment_json, amulet_id, created_at, updated_at)
     VALUES (?, ?, ?, 1, 1, 0, 0, '{}', NULL, ?, ?)`,
    [randomUUID(), playerId, templateId, BASE_TIME, BASE_TIME],
  );
}

async function seedSouls(
  app: FastifyInstance,
  playerId: string,
  counts: { purple?: number; orange?: number },
): Promise<void> {
  await execSql(
    app,
    `INSERT INTO player_souls (id, player_id, hero_id, purple, orange, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [randomUUID(), playerId, `fixture_soul_${randomUUID()}`, counts.purple ?? 0, counts.orange ?? 0, BASE_TIME],
  );
}

async function claimsFor(
  app: FastifyInstance,
  playerId: string,
  kind: string,
): Promise<Array<{ claim_key: string; payload_json: string }>> {
  return queryRows(
    app,
    'SELECT claim_key, payload_json FROM wp9_claims WHERE player_id = ? AND claim_kind = ? ORDER BY claim_key',
    [playerId, kind],
  );
}

async function questProgress(
  app: FastifyInstance,
  playerId: string,
  questId: number,
): Promise<{ progress: number; completed_at: number | null } | null> {
  const rows = await queryRows<{ progress: number; completed_at: number | null }>(
    app,
    'SELECT progress, completed_at FROM player_general_quests WHERE player_id = ? AND quest_id = ?',
    [playerId, questId],
  );
  return rows[0] ? { progress: Number(rows[0].progress), completed_at: rows[0].completed_at === null ? null : Number(rows[0].completed_at) } : null;
}

function lineState(state: ReturnType<typeof PremiumQuestStateResponseSchema.parse>, line: 'mingyue' | 'zhaoyun') {
  const found = state.lines.find((item) => item.line === line);
  expect(found, `state 缺少 ${line} 任务线`).toBeDefined();
  return found!;
}

describe('高级招募任务线统一服务（P-01~P-04）', () => {
  it('明月：三步免费推进扣铜钱/强化石/紫魂，终态发 hero_gen_211 且不出现 hero_gen_3003', async () => {
    const app = await makeApp();
    const guest = await createGuest(app);
    // ref: PremiumUI.cs:4933-4944 checkMingyue → doHaveGeneral(22)；general_origins origin=22 族 22/211
    await insertHero(app, guest.playerId, 'hero_gen_22');
    await adminGrant(app, guest.playerId, [{ type: 'COPPER', amount: 1_000_000 }]);
    await adminGrant(app, guest.playerId, [{ type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 200 }]);
    await seedSouls(app, guest.playerId, { purple: 6000 });

    const initial = await readState(app, guest);
    expect(initial.serverTime).toBe(BASE_TIME);
    const mingyue = lineState(initial, 'mingyue');
    expect(mingyue.generalTemplateId).toBe(22);
    expect(mingyue.steps.map((step) => step.questId)).toEqual([1, 2, 3]);
    expect(mingyue.currentStep).toBe(0);
    expect(mingyue.completed).toBe(false);

    const copperBefore = (await readPlayer(app, guest)).player.copper;

    // ref: premium_quests id=1 {need_treasure:4,need_amount:100000,award_treasure:18,award_amount:500,gold_cost:50}
    const step1Res = await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance');
    expect(step1Res.statusCode, step1Res.body).toBe(200);
    const step1 = PremiumQuestActionResponseSchema.parse(step1Res.json());
    expect(step1.step).toBe(1);
    expect(step1.goldSpent).toBe(0);
    expect(step1.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 500 },
    ]);
    const copperAfterStep1 = (await readPlayer(app, guest)).player.copper;
    expect(copperAfterStep1).toBe(copperBefore - 100000);
    expect(lineState(step1.state, 'mingyue').steps[0]?.done).toBe(true);

    // ref: premium_quests id=2 {need_treasure:10,need_amount:200,award_treasure:8,award_amount:150000,gold_cost:100}
    const step2Res = await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance');
    expect(step2Res.statusCode, step2Res.body).toBe(200);
    const step2 = PremiumQuestActionResponseSchema.parse(step2Res.json());
    expect(step2.step).toBe(2);
    expect(step2.rewards).toEqual([{ type: 'PLAYER_EXP', amount: 150000 }]);
    expect(await getItemQuantity(app, guest.playerId, 'item_mat_enhance_stone')).toBe(0);
    // 第 3 步才消耗 6000 紫魂（need_treasure=39）；第 2 步不动紫魂。
    expect(await getSoul(app, guest.playerId, 'purple')).toBe(6000);

    // ref: premium_quests id=3 {need_treasure:39,need_amount:6000,award_treasure 缺省0,award_param:211,award_amount:1,gold_cost:1600}
    const step3Res = await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance');
    expect(step3Res.statusCode, step3Res.body).toBe(200);
    const step3 = PremiumQuestActionResponseSchema.parse(step3Res.json());
    expect(step3.step).toBe(3);
    expect(step3.completed).toBe(true);
    expect(step3.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'hero:hero_gen_211', currencyLabel: '明月仙子', amount: 1 },
    ]);
    expect(await getSoul(app, guest.playerId, 'purple')).toBe(0);

    const finalLine = lineState(step3.state, 'mingyue');
    expect(finalLine.currentStep).toBe(3);
    expect(finalLine.completed).toBe(true);
    expect(finalLine.steps.every((step) => step.done)).toBe(true);
    const player = await readPlayer(app, guest);
    expect(player.heroes.some((hero) => hero.templateId === 'hero_gen_211')).toBe(true);
    // ref: premium_quests id=3 award_param=211；原版按 hero_gen_${award_param} 发将，非 hero_gen_3003
    expect(player.heroes.some((hero) => hero.templateId === 'hero_gen_3003')).toBe(false);

    // ref: premium_general_quests idgeneral_template=22 quest_maxstep=3 → 步数落 player_general_quests quest_id=22
    expect(await questProgress(app, guest.playerId, 22)).toEqual({ progress: 3, completed_at: BASE_TIME });
    const claims = await claimsFor(app, guest.playerId, 'premium_line_step');
    expect(claims.map((row) => row.claim_key)).toEqual(['mingyue:1', 'mingyue:2', 'mingyue:3']);
    expect(claims.every((row) => JSON.parse(row.payload_json).goldPaid === false)).toBe(true);
  });

  it('赵云：等级<70 与未拥有 hero_gen_69 均拒绝；五步走完扣强化石/橙魂并发 hero_gen_234', async () => {
    const app = await makeApp();
    const guest = await createGuest(app);

    // ref: premium_quests id=4 need_treasure=255 need_amount=70 → 玩家等级达到 70
    const levelReject = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
    expect(levelReject.statusCode, levelReject.body).toBe(400);
    expect(levelReject.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(await questProgress(app, guest.playerId, 69)).toBeNull();

    await adminGrant(app, guest.playerId, [{ type: 'PLAYER_EXP', amount: 500_000_000 }]);
    const leveled = await readPlayer(app, guest);
    expect(leveled.player.level).toBeGreaterThanOrEqual(70);
    expect(leveled.heroes.some((hero) => hero.templateId === 'hero_gen_69')).toBe(false);

    // step0 (id4)：只校验等级、不扣资源
    const copperBefore = (await readPlayer(app, guest)).player.copper;
    const step0Res = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
    expect(step0Res.statusCode, step0Res.body).toBe(200);
    const step0 = PremiumQuestActionResponseSchema.parse(step0Res.json());
    expect(step0.step).toBe(1);
    expect(step0.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 1000 },
    ]);
    expect((await readPlayer(app, guest)).player.copper).toBe(copperBefore);

    // ref: premium_quests id=5 need_amount=69 → 拥有 hero_gen_69（赵云）
    const heroReject = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
    expect(heroReject.statusCode, heroReject.body).toBe(400);
    expect(heroReject.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(heroReject.json().message).toContain('赵云');
    expect((await questProgress(app, guest.playerId, 69))?.progress ?? 0).toBe(1);

    await insertHero(app, guest.playerId, 'hero_gen_69');
    await adminGrant(app, guest.playerId, [{ type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 3000 }]);
    await seedSouls(app, guest.playerId, { orange: 2000 });

    // step1 (id5)：拥有赵云，发声望 1000，不扣资源
    const step1Res = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
    expect(step1Res.statusCode, step1Res.body).toBe(200);
    const step1 = PremiumQuestActionResponseSchema.parse(step1Res.json());
    expect(step1.step).toBe(2);
    expect(step1.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 1000 },
    ]);
    expect(await getItemQuantity(app, guest.playerId, 'item_mat_enhance_stone')).toBe(3000);
    expect(await getSoul(app, guest.playerId, 'orange')).toBe(2000);

    // ref: premium_quests id=6 {need_treasure:10,need_amount:3000,award_treasure:18,award_amount:5000,gold_cost:1000}
    const step2Res = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
    expect(step2Res.statusCode, step2Res.body).toBe(200);
    const step2 = PremiumQuestActionResponseSchema.parse(step2Res.json());
    expect(step2.step).toBe(3);
    expect(step2.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 5000 },
    ]);
    expect(await getItemQuantity(app, guest.playerId, 'item_mat_enhance_stone')).toBe(0);
    expect(await getSoul(app, guest.playerId, 'orange')).toBe(2000);

    // ref: premium_quests id=7 {need_treasure:40,need_amount:2000,award_treasure:255,gold_cost:2000} → 只推进，空奖励
    const step3Res = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
    expect(step3Res.statusCode, step3Res.body).toBe(200);
    const step3 = PremiumQuestActionResponseSchema.parse(step3Res.json());
    expect(step3.step).toBe(4);
    expect(step3.rewards).toEqual([]);
    expect(await getSoul(app, guest.playerId, 'orange')).toBe(0);

    // ref: premium_quests id=8 {need_treasure:255,need_amount:70,award_treasure 缺省0,award_param:234,award_amount:1}
    const step4Res = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
    expect(step4Res.statusCode, step4Res.body).toBe(200);
    const step4 = PremiumQuestActionResponseSchema.parse(step4Res.json());
    expect(step4.step).toBe(5);
    expect(step4.completed).toBe(true);
    expect(step4.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'hero:hero_gen_234', currencyLabel: '赵子龙', amount: 1 },
    ]);

    const finalLine = lineState(step4.state, 'zhaoyun');
    expect(finalLine.steps.map((step) => step.questId)).toEqual([4, 5, 6, 7, 8]);
    expect(finalLine.currentStep).toBe(5);
    expect(finalLine.completed).toBe(true);
    const player = await readPlayer(app, guest);
    expect(player.heroes.some((hero) => hero.templateId === 'hero_gen_234')).toBe(true);
    expect(await questProgress(app, guest.playerId, 69)).toEqual({ progress: 5, completed_at: BASE_TIME });
    const claims = await claimsFor(app, guest.playerId, 'premium_line_step');
    expect(claims.map((row) => row.claim_key)).toEqual(['zhaoyun:4', 'zhaoyun:5', 'zhaoyun:6', 'zhaoyun:7', 'zhaoyun:8']);

    // 已完成任务线重复请求：409，不重复发奖
    const dup = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
    expect(dup.statusCode, dup.body).toBe(409);
    expect(dup.json().code).toBe('EVENT_ALREADY_CLAIMED');
    expect((await claimsFor(app, guest.playerId, 'premium_line_step')).length).toBe(5);
  });

  it('P1-3 赵云 id=5 拥有判定按 general_origin 同源族：仅持 hero_gen_234 放行，仅持低 form hero_gen_66 或异源 hero_gen_211 拒绝', async () => {
    // ref: js-origin/extracted/tables/device/general_origins.json：69 赵云(origin=66,form=20)、234 赵子龙(origin=66,form=30) 同源；66(origin=66,form=10) form 更低
    // ref: js-origin/source/Assembly-CSharp/PremiumUI.cs:5760-5792 doHaveGeneral 仅并入同 origin 且 form 更高的模板
    // ref: premium_quests id=5 need_treasure=255 need_amount=69 → 拥有赵云（同源进阶形态等价）
    const app = await makeApp();

    // 正向：仅持有 hero_gen_234（赵子龙）亦可通过 id=5，发声望 1000 且不扣资源
    const positive = await createGuest(app);
    await adminGrant(app, positive.playerId, [{ type: 'PLAYER_EXP', amount: 500_000_000 }]);
    await insertHero(app, positive.playerId, 'hero_gen_234');
    const posStep0 = await postAction(app, positive, '/api/v1/premium-quests/zhaoyun/advance');
    expect(posStep0.statusCode, posStep0.body).toBe(200);
    const posStep1 = await postAction(app, positive, '/api/v1/premium-quests/zhaoyun/advance');
    expect(posStep1.statusCode, posStep1.body).toBe(200);
    const posParsed = PremiumQuestActionResponseSchema.parse(posStep1.json());
    expect(posParsed.step).toBe(2);
    expect(posParsed.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 1000 },
    ]);
    expect((await questProgress(app, positive.playerId, 69))?.progress).toBe(2);
    expect((await claimsFor(app, positive.playerId, 'premium_line_step')).map((row) => row.claim_key)).toEqual([
      'zhaoyun:4',
      'zhaoyun:5',
    ]);

    // 负向 A：仅持有同 origin 更低 form 的 hero_gen_66（form 10 < 69 form 20）→ 拒绝且不推进/不发奖
    const lowerForm = await createGuest(app);
    await adminGrant(app, lowerForm.playerId, [{ type: 'PLAYER_EXP', amount: 500_000_000 }]);
    await insertHero(app, lowerForm.playerId, 'hero_gen_66');
    expect((await postAction(app, lowerForm, '/api/v1/premium-quests/zhaoyun/advance')).statusCode).toBe(200);
    const lowerReject = await postAction(app, lowerForm, '/api/v1/premium-quests/zhaoyun/advance');
    expect(lowerReject.statusCode, lowerReject.body).toBe(400);
    expect(lowerReject.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(lowerReject.json().message).toContain('赵云');
    expect((await questProgress(app, lowerForm.playerId, 69))?.progress).toBe(1);
    expect((await claimsFor(app, lowerForm.playerId, 'premium_line_step')).map((row) => row.claim_key)).toEqual([
      'zhaoyun:4',
    ]);

    // 负向 B：仅持有异源 hero_gen_211（origin=22）→ 同样拒绝
    const otherOrigin = await createGuest(app);
    await adminGrant(app, otherOrigin.playerId, [{ type: 'PLAYER_EXP', amount: 500_000_000 }]);
    await insertHero(app, otherOrigin.playerId, 'hero_gen_211');
    expect((await postAction(app, otherOrigin, '/api/v1/premium-quests/zhaoyun/advance')).statusCode).toBe(200);
    const otherReject = await postAction(app, otherOrigin, '/api/v1/premium-quests/zhaoyun/advance');
    expect(otherReject.statusCode, otherReject.body).toBe(400);
    expect(otherReject.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(otherReject.json().message).toContain('赵云');
    expect((await questProgress(app, otherOrigin.playerId, 69))?.progress).toBe(1);
    expect((await claimsFor(app, otherOrigin.playerId, 'premium_line_step')).map((row) => row.claim_key)).toEqual([
      'zhaoyun:4',
    ]);
  });

  it('P2-10 明月入口门禁：未拥有 22 同源族时 state 隐藏 mingyue、推进/元宝均拒绝不扣资源；持同源进阶 hero_gen_211 亦开放', async () => {
    // ref: js-origin/source/Assembly-CSharp/PremiumUI.cs:4933-4944 checkMingyue：quest22!=3 且 doHaveGeneral(22) 才开放
    // ref: PremiumUI.cs:5760-5792 doHaveGeneral 按 general_origin：origin=22 族 = 22 明月(form10) + 211 明月仙子(form20)
    const app = await makeApp();

    const locked = await createGuest(app);
    await adminGrant(app, locked.playerId, [{ type: 'COPPER', amount: 1_000_000 }]);
    await adminGrant(app, locked.playerId, [{ type: 'GOLD', amount: 2000 }]);
    await execSql(app, 'UPDATE players SET vip_growth = ?, vip_level = ? WHERE id = ?', [600, 3, locked.playerId]);

    const lockedState = await readState(app, locked);
    expect(lockedState.lines.map((line) => line.line)).toEqual(['zhaoyun']);

    const copperBefore = (await readPlayer(app, locked)).player.copper;
    const goldBefore = (await readPlayer(app, locked)).player.gold;
    const advanceReject = await postAction(app, locked, '/api/v1/premium-quests/mingyue/advance');
    expect(advanceReject.statusCode, advanceReject.body).toBe(400);
    expect(advanceReject.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(advanceReject.json().message).toContain('明月');
    const goldReject = await postAction(app, locked, '/api/v1/premium-quests/mingyue/gold');
    expect(goldReject.statusCode, goldReject.body).toBe(400);
    expect(goldReject.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(goldReject.json().message).toContain('明月');
    expect((await readPlayer(app, locked)).player.copper).toBe(copperBefore);
    expect((await readPlayer(app, locked)).player.gold).toBe(goldBefore);
    expect(await questProgress(app, locked.playerId, 22)).toBeNull();
    expect(await claimsFor(app, locked.playerId, 'premium_line_step')).toEqual([]);

    // 正向：仅持同源进阶 hero_gen_211（origin=22 form=20）即视为拥有明月，线可见且可推进
    const advanced = await createGuest(app);
    await adminGrant(app, advanced.playerId, [{ type: 'COPPER', amount: 100_000 }]);
    await insertHero(app, advanced.playerId, 'hero_gen_211');
    const unlockedState = await readState(app, advanced);
    expect(unlockedState.lines.map((line) => line.line)).toEqual(['mingyue', 'zhaoyun']);
    const mingyue = lineState(unlockedState, 'mingyue');
    expect(mingyue.currentStep).toBe(0);
    const copperAdv = (await readPlayer(app, advanced)).player.copper;
    const advOk = await postAction(app, advanced, '/api/v1/premium-quests/mingyue/advance');
    expect(advOk.statusCode, advOk.body).toBe(200);
    const advParsed = PremiumQuestActionResponseSchema.parse(advOk.json());
    expect(advParsed.step).toBe(1);
    expect(advParsed.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 500 },
    ]);
    expect((await readPlayer(app, advanced)).player.copper).toBe(copperAdv - 100000);
    expect((await claimsFor(app, advanced.playerId, 'premium_line_step')).map((row) => row.claim_key)).toEqual([
      'mingyue:1',
    ]);
  });

  it('同线并发领取不双发：明月终步 Promise.all 两次请求仅一次成功发 hero_gen_211，另一次 409；后续重复仍 409', async () => {
    // ref: docs/AGENTS.md §5.7 正反成双（重复领取幂等不双发）；premium_quests id=3 need_treasure=39 need_amount=6000 award_param=211 award_amount=1
    // ref: apps/server/src/db/client.ts:255-280 SQLite 写事务经 transactionTail 串行排队
    const app = await makeApp();
    const guest = await createGuest(app);
    await insertHero(app, guest.playerId, 'hero_gen_22');
    await adminGrant(app, guest.playerId, [{ type: 'COPPER', amount: 1_000_000 }]);
    await adminGrant(app, guest.playerId, [{ type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 200 }]);
    await seedSouls(app, guest.playerId, { purple: 6000 });

    expect((await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance')).statusCode).toBe(200);
    expect((await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance')).statusCode).toBe(200);

    const [firstRes, secondRes] = await Promise.all([
      postAction(app, guest, '/api/v1/premium-quests/mingyue/advance'),
      postAction(app, guest, '/api/v1/premium-quests/mingyue/advance'),
    ]);
    const statuses = [firstRes.statusCode, secondRes.statusCode].sort((a, b) => a - b);
    expect(statuses, `${firstRes.body} | ${secondRes.body}`).toEqual([200, 409]);
    const winner = firstRes.statusCode === 200 ? firstRes : secondRes;
    const loser = firstRes.statusCode === 200 ? secondRes : firstRes;
    const parsed = PremiumQuestActionResponseSchema.parse(winner.json());
    expect(parsed.step).toBe(3);
    expect(parsed.completed).toBe(true);
    expect(parsed.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'hero:hero_gen_211', currencyLabel: '明月仙子', amount: 1 },
    ]);
    expect(loser.json().code).toBe('EVENT_ALREADY_CLAIMED');

    expect((await readPlayer(app, guest)).heroes.filter((hero) => hero.templateId === 'hero_gen_211')).toHaveLength(1);
    expect(await getSoul(app, guest.playerId, 'purple')).toBe(0);
    expect((await claimsFor(app, guest.playerId, 'premium_line_step')).map((row) => row.claim_key)).toEqual([
      'mingyue:1',
      'mingyue:2',
      'mingyue:3',
    ]);

    const repeat = await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance');
    expect(repeat.statusCode, repeat.body).toBe(409);
    expect(repeat.json().code).toBe('EVENT_ALREADY_CLAIMED');
    expect((await readPlayer(app, guest)).heroes.filter((hero) => hero.templateId === 'hero_gen_211')).toHaveLength(1);
    expect((await claimsFor(app, guest.playerId, 'premium_line_step')).length).toBe(3);
  });

  it('元宝直领：明月需 VIP3（不足 400 拒绝不扣元宝）；达 VIP3 后三步扣 50/100/1600 并标记 goldPaid，重复请求 409 不重复发奖', async () => {
    const app = await makeApp();
    const guest = await createGuest(app);
    // ref: PremiumUI.cs:4933-4944 checkMingyue → doHaveGeneral(22)；general_origins origin=22 族 22/211
    await insertHero(app, guest.playerId, 'hero_gen_22');
    await adminGrant(app, guest.playerId, [{ type: 'GOLD', amount: 2000 }]);
    const goldBefore = (await readPlayer(app, guest)).player.gold;

    // ref: PremiumUI.cs:5854 明月元宝按钮 VIPLEVEL >= 3：VIP0 拒绝且不扣元宝/不写 claim/不推进
    const vip0Res = await postAction(app, guest, '/api/v1/premium-quests/mingyue/gold');
    expect(vip0Res.statusCode, vip0Res.body).toBe(400);
    expect(vip0Res.json().code).toBe('PREREQUISITE_NOT_MET');
    expect((await readPlayer(app, guest)).player.gold).toBe(goldBefore);
    expect((await claimsFor(app, guest.playerId, 'premium_line_step')).length).toBe(0);
    expect(lineState(await readState(app, guest), 'mingyue').currentStep).toBe(0);

    // VIP3 门槛 600 成长值（packages/shared/src/formulas/vip.ts VIP_GROWTH_THRESHOLDS）
    await execSql(app, 'UPDATE players SET vip_growth = ?, vip_level = ? WHERE id = ?', [600, 3, guest.playerId]);

    // ref: premium_quests id=1 gold_cost=50
    const pay1Res = await postAction(app, guest, '/api/v1/premium-quests/mingyue/gold');
    expect(pay1Res.statusCode, pay1Res.body).toBe(200);
    const pay1 = PremiumQuestActionResponseSchema.parse(pay1Res.json());
    expect(pay1.step).toBe(1);
    expect(pay1.goldSpent).toBe(50);
    expect(pay1.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 500 },
    ]);
    expect(lineState(pay1.state, 'mingyue').steps[0]?.goldPaid).toBe(true);
    expect((await readPlayer(app, guest)).player.gold).toBe(goldBefore - 50);

    // ref: premium_quests id=2 gold_cost=100
    const pay2Res = await postAction(app, guest, '/api/v1/premium-quests/mingyue/gold');
    expect(pay2Res.statusCode, pay2Res.body).toBe(200);
    const pay2 = PremiumQuestActionResponseSchema.parse(pay2Res.json());
    expect(pay2.step).toBe(2);
    expect(pay2.goldSpent).toBe(100);
    expect(pay2.rewards).toEqual([{ type: 'PLAYER_EXP', amount: 150000 }]);
    expect(lineState(pay2.state, 'mingyue').steps[1]?.goldPaid).toBe(true);
    expect((await readPlayer(app, guest)).player.gold).toBe(goldBefore - 150);

    // ref: premium_quests id=3 gold_cost=1600
    const pay3Res = await postAction(app, guest, '/api/v1/premium-quests/mingyue/gold');
    expect(pay3Res.statusCode, pay3Res.body).toBe(200);
    const pay3 = PremiumQuestActionResponseSchema.parse(pay3Res.json());
    expect(pay3.step).toBe(3);
    expect(pay3.completed).toBe(true);
    expect(pay3.goldSpent).toBe(1600);
    expect(pay3.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'hero:hero_gen_211', currencyLabel: '明月仙子', amount: 1 },
    ]);
    expect(lineState(pay3.state, 'mingyue').steps[2]?.goldPaid).toBe(true);
    expect((await readPlayer(app, guest)).player.gold).toBe(goldBefore - 1750);
    expect((await readPlayer(app, guest)).heroes.some((hero) => hero.templateId === 'hero_gen_211')).toBe(true);

    const goldAfter = (await readPlayer(app, guest)).player.gold;
    const dupRes = await postAction(app, guest, '/api/v1/premium-quests/mingyue/gold');
    expect(dupRes.statusCode, dupRes.body).toBe(409);
    expect(dupRes.json().code).toBe('EVENT_ALREADY_CLAIMED');
    expect((await readPlayer(app, guest)).player.gold).toBe(goldAfter);
    const claims = await claimsFor(app, guest.playerId, 'premium_line_step');
    expect(claims.map((row) => row.claim_key)).toEqual(['mingyue:1', 'mingyue:2', 'mingyue:3']);
    expect(claims.every((row) => JSON.parse(row.payload_json).goldPaid === true)).toBe(true);
  });

  it('元宝直领 VIP 门槛分线：赵云 VIP3 被拒（400 不扣元宝），达 VIP5（1500 成长值）后放行扣 500 元宝', async () => {
    const app = await makeApp();
    const guest = await createGuest(app);
    await adminGrant(app, guest.playerId, [{ type: 'GOLD', amount: 5000 }]);
    const goldBefore = (await readPlayer(app, guest)).player.gold;

    await execSql(app, 'UPDATE players SET vip_growth = ?, vip_level = ? WHERE id = ?', [600, 3, guest.playerId]);
    // ref: PremiumUI.cs:3443 / :3457 赵云元宝按钮 VIPLEVEL >= 5
    const vip3Res = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/gold');
    expect(vip3Res.statusCode, vip3Res.body).toBe(400);
    expect(vip3Res.json().code).toBe('PREREQUISITE_NOT_MET');
    expect((await readPlayer(app, guest)).player.gold).toBe(goldBefore);
    expect((await claimsFor(app, guest.playerId, 'premium_line_step')).length).toBe(0);
    expect(lineState(await readState(app, guest), 'zhaoyun').currentStep).toBe(0);

    await execSql(app, 'UPDATE players SET vip_growth = ?, vip_level = ? WHERE id = ?', [1500, 5, guest.playerId]);
    // ref: premium_quests id=4 gold_cost=500（赵云线第 1 步）
    const vip5Res = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/gold');
    expect(vip5Res.statusCode, vip5Res.body).toBe(200);
    const paid = PremiumQuestActionResponseSchema.parse(vip5Res.json());
    expect(paid.step).toBe(1);
    expect(paid.goldSpent).toBe(500);
    expect((await readPlayer(app, guest)).player.gold).toBe(goldBefore - 500);
    expect((await claimsFor(app, guest.playerId, 'premium_line_step')).map((row) => row.claim_key)).toEqual([
      'zhaoyun:4',
    ]);
  });

  it('资源不足/重复推进：失败步骤不扣资源不推进，成功步骤只发一次奖励', async () => {
    const app = await makeApp();
    const guest = await createGuest(app);
    // ref: PremiumUI.cs:4933-4944 checkMingyue → doHaveGeneral(22)；general_origins origin=22 族 22/211
    await insertHero(app, guest.playerId, 'hero_gen_22');
    await adminGrant(app, guest.playerId, [{ type: 'COPPER', amount: 1_000_000 }]);

    const firstRes = await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance');
    expect(firstRes.statusCode, firstRes.body).toBe(200);
    const first = PremiumQuestActionResponseSchema.parse(firstRes.json());
    expect(first.step).toBe(1);
    const copperAfterFirst = (await readPlayer(app, guest)).player.copper;

    // step2 需要 200 强化石（未拥有）：INSUFFICIENT_RESOURCES，不推进、不扣铜钱、不发奖
    const fail1 = await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance');
    expect(fail1.statusCode, fail1.body).toBe(400);
    expect(fail1.json().code).toBe('INSUFFICIENT_RESOURCES');
    expect((await readPlayer(app, guest)).player.copper).toBe(copperAfterFirst);
    const stateAfterFail = await readState(app, guest);
    expect(lineState(stateAfterFail, 'mingyue').currentStep).toBe(1);
    expect((await claimsFor(app, guest.playerId, 'premium_line_step')).map((row) => row.claim_key)).toEqual(['mingyue:1']);

    const fail2 = await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance');
    expect(fail2.statusCode, fail2.body).toBe(400);
    expect(fail2.json().code).toBe('INSUFFICIENT_RESOURCES');
    expect((await readPlayer(app, guest)).player.copper).toBe(copperAfterFirst);
    expect((await claimsFor(app, guest.playerId, 'premium_line_step')).length).toBe(1);

    await adminGrant(app, guest.playerId, [{ type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 200 }]);
    const secondRes = await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance');
    expect(secondRes.statusCode, secondRes.body).toBe(200);
    const second = PremiumQuestActionResponseSchema.parse(secondRes.json());
    expect(second.step).toBe(2);
    expect(second.rewards).toEqual([{ type: 'PLAYER_EXP', amount: 150000 }]);
    expect(await getItemQuantity(app, guest.playerId, 'item_mat_enhance_stone')).toBe(0);
    expect((await claimsFor(app, guest.playerId, 'premium_line_step')).length).toBe(2);
  });

  it('P2-15 兼容领取路由忽略 line：/zhaoyun/claim 与 /mingyue/claim 推进同一账号级里程碑且不触碰任务线进度', async () => {
    // ref: 原 premium-quests.ts:737-791 claimPremiumPurple 账号级 purple_gen_award 按档领取；premium_purple_gens num=1 type9×10 / num=2 type10×100
    // ref: 任务单 P2-15 里程碑语义：step=已领档位数、completed=全部档位是否领完；line 仅为兼容 Action 响应 schema 的占位
    const app = await makeApp();
    const guest = await createGuest(app);

    const firstRes = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/claim');
    expect(firstRes.statusCode, firstRes.body).toBe(200);
    const first = PremiumQuestActionResponseSchema.parse(firstRes.json());
    expect(first.rewards).toEqual([
      { type: 'ITEM', itemId: 'item_consumable_spirit_food', amount: 10 },
    ]);
    expect(first.state.purpleMilestone.claimedTiers).toBe(1);
    expect(first.step).toBe(1);
    expect(first.completed).toBe(false);

    const secondRes = await postAction(app, guest, '/api/v1/premium-quests/mingyue/claim');
    expect(secondRes.statusCode, secondRes.body).toBe(200);
    const second = PremiumQuestActionResponseSchema.parse(secondRes.json());
    expect(second.rewards).toEqual([
      { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 100 },
    ]);
    expect(second.state.purpleMilestone.claimedTiers).toBe(2);
    expect(second.step).toBe(2);

    // 兼容路由忽略 line：不推进明月/赵云任一线进度，也不写任务线步骤 claim
    expect(await questProgress(app, guest.playerId, 22)).toBeNull();
    expect(await questProgress(app, guest.playerId, 69)).toBeNull();
    expect(await claimsFor(app, guest.playerId, 'premium_line_step')).toEqual([]);
    expect((await claimsFor(app, guest.playerId, 'premium_purple_award')).map((row) => row.claim_key)).toEqual([
      '1',
      '2',
    ]);
    expect(await getCurrency(app, guest.playerId, 'purple_gen_award')).toBe(2);
  });

  it('紫将里程碑：按拥有橙将及以上数量逐档领取，每次仅领下一档并发放 10 仙果/100 强化石/1000 铭石', async () => {
    const app = await makeApp();
    const guest = await createGuest(app);

    const initial = await readState(app, guest);
    // 新玩家固定初始化 1 名主角（isMainHero）+ 2 名引导橙将（hero_gen_67 关羽 / hero_gen_68 张飞）；主角不计入紫将奖池资格。
    expect(initial.purpleMilestone.ownedEligibleGenerals).toBe(2);
    expect(initial.purpleMilestone.tiers.map((tier) => [tier.num, tier.type, tier.amount, tier.typeLabel])).toEqual([
      [1, 9, 10, '灵兽仙果'],
      [2, 10, 100, '强化石'],
      [3, 30, 1000, '铭石'],
    ]);
    expect(initial.purpleMilestone.nextNum).toBe(1);
    expect(initial.purpleMilestone.nextTypeLabel).toBe('灵兽仙果');
    expect(initial.purpleMilestone.nextAmount).toBe(10);
    expect(initial.purpleMilestone.canClaim).toBe(true);
    expect(initial.purpleMilestone.allClaimed).toBe(false);

    // 初始 2 名合格武将：第 1 次只领第 1 档 → 灵兽仙果 ×10（premium_purple_gens num=1 type=9 amount=10）
    const claim1Res = await postAction(app, guest, '/api/v1/premium-quests/claim');
    expect(claim1Res.statusCode, claim1Res.body).toBe(200);
    const claim1 = PremiumQuestActionResponseSchema.parse(claim1Res.json());
    expect(claim1.rewards).toEqual([
      { type: 'ITEM', itemId: 'item_consumable_spirit_food', amount: 10 },
    ]);
    expect(claim1.state.purpleMilestone.claimedTiers).toBe(1);
    expect(claim1.state.purpleMilestone.tiers[0]).toMatchObject({ num: 1, claimed: true, claimedAt: BASE_TIME });
    expect(claim1.state.purpleMilestone.nextNum).toBe(2);
    expect(claim1.state.purpleMilestone.canClaim).toBe(true);
    expect(await getItemQuantity(app, guest.playerId, 'item_consumable_spirit_food')).toBe(10);
    expect(await getCurrency(app, guest.playerId, 'purple_gen_award')).toBe(1);

    // 第 2 次只领第 2 档 → 强化石 ×100（num=2 type=10 amount=100）
    const claim2Res = await postAction(app, guest, '/api/v1/premium-quests/claim');
    expect(claim2Res.statusCode, claim2Res.body).toBe(200);
    const claim2 = PremiumQuestActionResponseSchema.parse(claim2Res.json());
    expect(claim2.rewards).toEqual([
      { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 100 },
    ]);
    expect(claim2.state.purpleMilestone.claimedTiers).toBe(2);
    expect(claim2.state.purpleMilestone.tiers[1]).toMatchObject({ num: 2, claimed: true, claimedAt: BASE_TIME });
    expect(claim2.state.purpleMilestone.nextNum).toBe(3);
    expect(claim2.state.purpleMilestone.canClaim).toBe(false);
    expect(await getItemQuantity(app, guest.playerId, 'item_consumable_spirit_food')).toBe(10);
    expect(await getItemQuantity(app, guest.playerId, 'item_mat_enhance_stone')).toBe(100);
    expect(await getCurrency(app, guest.playerId, 'purple_gen_award')).toBe(2);

    // 仅 2 名合格武将：第 3 档被拒绝，不推进账号字段、不重复发奖
    const claim3Reject = await postAction(app, guest, '/api/v1/premium-quests/claim');
    expect(claim3Reject.statusCode, claim3Reject.body).toBe(400);
    expect(claim3Reject.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(await getItemQuantity(app, guest.playerId, 'item_consumable_spirit_food')).toBe(10);
    expect(await getItemQuantity(app, guest.playerId, 'item_mat_enhance_stone')).toBe(100);
    expect(await getCurrency(app, guest.playerId, 'purple_gen_award')).toBe(2);

    // 第 3 名合格武将（hero_gen_69 赵云 GOLD）：可领第 3 档 → 铭石 ×1000（num=3 type=30 amount=1000）
    await insertHero(app, guest.playerId, 'hero_gen_69');
    const state3 = await readState(app, guest);
    expect(state3.purpleMilestone.ownedEligibleGenerals).toBe(3);
    expect(state3.purpleMilestone.canClaim).toBe(true);
    const claim3Res = await postAction(app, guest, '/api/v1/premium-quests/claim');
    expect(claim3Res.statusCode, claim3Res.body).toBe(200);
    const claim3 = PremiumQuestActionResponseSchema.parse(claim3Res.json());
    expect(claim3.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'stone', currencyLabel: '铭石', amount: 1000 },
    ]);
    expect(claim3.state.purpleMilestone.claimedTiers).toBe(3);
    expect(claim3.state.purpleMilestone.allClaimed).toBe(true);
    expect(claim3.state.purpleMilestone.nextNum).toBeNull();
    expect(claim3.state.purpleMilestone.tiers.every((tier) => tier.claimed)).toBe(true);
    expect(await getItemQuantity(app, guest.playerId, 'item_consumable_spirit_food')).toBe(10);
    expect(await getItemQuantity(app, guest.playerId, 'item_mat_enhance_stone')).toBe(100);
    expect(await getCurrency(app, guest.playerId, 'stone')).toBe(1000);
    expect(await getCurrency(app, guest.playerId, 'purple_gen_award')).toBe(3);
    const purpleClaims = await claimsFor(app, guest.playerId, 'premium_purple_award');
    expect(purpleClaims.map((row) => row.claim_key)).toEqual(['1', '2', '3']);

    // 第 4 次领取：409，不重复发奖，字段仍为 3
    const claim4Res = await postAction(app, guest, '/api/v1/premium-quests/claim');
    expect(claim4Res.statusCode, claim4Res.body).toBe(409);
    expect(claim4Res.json().code).toBe('EVENT_ALREADY_CLAIMED');
    expect(await getCurrency(app, guest.playerId, 'purple_gen_award')).toBe(3);
    expect(await getCurrency(app, guest.playerId, 'stone')).toBe(1000);
  });

  it('旧入口 100000+id 被拒绝且不重复发奖', async () => {
    const app = await makeApp();
    const guest = await createGuest(app);
    // ref: PremiumUI.cs:4933-4944 checkMingyue → doHaveGeneral(22)；general_origins origin=22 族 22/211
    await insertHero(app, guest.playerId, 'hero_gen_22');
    await adminGrant(app, guest.playerId, [{ type: 'COPPER', amount: 1_000_000 }]);

    const unified = await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance');
    expect(unified.statusCode, unified.body).toBe(200);
    expect(PremiumQuestActionResponseSchema.parse(unified.json()).step).toBe(1);
    const copperAfterUnified = (await readPlayer(app, guest)).player.copper;

    // ref: hero-systems.ts PREMIUM_QUEST_ID_OFFSET=100000，旧入口 100000+id 一律 409
    const legacy = await app.inject({
      method: 'POST',
      url: '/api/v1/general-quests',
      headers: guest.headers,
      payload: { questId: 100001, action: 'claim' },
    });
    expect(legacy.statusCode, legacy.body).toBe(409);
    expect(legacy.json().code).toBe('PREREQUISITE_NOT_MET');
    expect((await readPlayer(app, guest)).player.copper).toBe(copperAfterUnified);
    const claims = await claimsFor(app, guest.playerId, 'premium_line_step');
    expect(claims.map((row) => row.claim_key)).toEqual(['mingyue:1']);
    const state = await readState(app, guest);
    expect(lineState(state, 'mingyue').currentStep).toBe(1);
  });

  it('赵云表切换：PREMIUM_ZHAOYUN_NEW_TABLE=1 时 id6 奖励从声望 5000 变为铭石 5000', async () => {
    const app = await makeApp();
    const guest = await createGuest(app);
    await adminGrant(app, guest.playerId, [{ type: 'PLAYER_EXP', amount: 500_000_000 }]);
    await insertHero(app, guest.playerId, 'hero_gen_69');
    await adminGrant(app, guest.playerId, [{ type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 3000 }]);

    const step0 = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
    expect(step0.statusCode, step0.body).toBe(200);
    const step1 = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
    expect(step1.statusCode, step1.body).toBe(200);

    process.env.PREMIUM_ZHAOYUN_NEW_TABLE = '1';

    // ref: premium_quest_new id=6 {need_treasure:10,need_amount:3000,award_treasure:30,award_amount:5000} → 铭石 5000
    const step2Res = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
    expect(step2Res.statusCode, step2Res.body).toBe(200);
    const step2 = PremiumQuestActionResponseSchema.parse(step2Res.json());
    expect(step2.step).toBe(3);
    expect(step2.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'stone', currencyLabel: '铭石', amount: 5000 },
    ]);
    const zhaoyun = lineState(step2.state, 'zhaoyun');
    expect(zhaoyun.steps[2]).toMatchObject({
      questId: 6,
      awardKind: 'resource',
      awardLabel: '铭石 × 5,000',
    });
    expect(await getCurrency(app, guest.playerId, 'stone')).toBe(5000);
  });

  it('P2-16 赵云 id=6 扣费资源类型读原表 need_treasure：夹具将 id=6 need_treasure 改为 4（铜钱）时扣铜钱 3000 而非硬编码强化石', async () => {
    // ref: data/tables/seed/wp9-hero-systems.json premium_quests id=6 {need_treasure:10（强化石）,need_amount:3000}
    // ref: packages/shared/src/formulas/wp7-economy.ts WP7_LEGACY_TREASURE_SPECS：4=铜钱、10=强化石
    const sourcePath = fileURLToPath(
      new URL('../../../../data/tables/seed/wp9-hero-systems.json', import.meta.url),
    );
    const tmpDir = await mkdtemp(path.join(tmpdir(), 'premium-quests-p216-'));
    const previousWp9File = process.env.WP9_TABLES_FILE;
    try {
      const table = JSON.parse(await readFile(sourcePath, 'utf8')) as {
        tables: { premium_quests: Array<Record<string, unknown>> };
      };
      const row6 = table.tables.premium_quests.find((row) => row.id === 6);
      expect(row6, 'wp9-hero-systems.json 缺少 premium_quests id=6').toBeDefined();
      row6!.need_treasure = 4;
      const mutatedPath = path.join(tmpDir, 'wp9-hero-systems.json');
      await writeFile(mutatedPath, JSON.stringify(table), 'utf8');
      process.env.WP9_TABLES_FILE = mutatedPath;

      const app = await makeApp();
      const guest = await createGuest(app);
      await adminGrant(app, guest.playerId, [{ type: 'PLAYER_EXP', amount: 500_000_000 }]);
      await adminGrant(app, guest.playerId, [{ type: 'COPPER', amount: 1_000_000 }]);
      await insertHero(app, guest.playerId, 'hero_gen_69');
      // 不发放强化石：若实现仍硬编码 10（强化石）会在 id=6 报 INSUFFICIENT_RESOURCES
      expect(await getItemQuantity(app, guest.playerId, 'item_mat_enhance_stone')).toBe(0);

      const step0 = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
      expect(step0.statusCode, step0.body).toBe(200);
      const step1 = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
      expect(step1.statusCode, step1.body).toBe(200);
      const copperBefore = (await readPlayer(app, guest)).player.copper;

      const step2Res = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/advance');
      expect(step2Res.statusCode, step2Res.body).toBe(200);
      const step2 = PremiumQuestActionResponseSchema.parse(step2Res.json());
      expect(step2.step).toBe(3);
      expect(step2.rewards).toEqual([
        { type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 5000 },
      ]);
      expect((await readPlayer(app, guest)).player.copper).toBe(copperBefore - 3000);
      expect(await getItemQuantity(app, guest.playerId, 'item_mat_enhance_stone')).toBe(0);
    } finally {
      if (previousWp9File === undefined) delete process.env.WP9_TABLES_FILE;
      else process.env.WP9_TABLES_FILE = previousWp9File;
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('B-P1-1 重复终奖按 game-config.json duplicateFragments（GOD=120）折算碎片，且通用账本紫魂可直接缴纳', async () => {
    // ref: data/tables/seed/game-config.json growth.duplicateFragments（GOD=120，与 phase5.ts:202 一致）
    // ref: device/premium_quests.json id=3 {need_treasure:39(紫魂)×6000, award_param:211(明月仙子 GOD)}
    const app = await makeApp();
    const guest = await createGuest(app);
    await insertHero(app, guest.playerId, 'hero_gen_211');
    await adminGrant(app, guest.playerId, [
      { type: 'COPPER', amount: 100_000 },
      { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 200 },
      // 模拟商店/活动发放到 wp7_player_currencies 的紫魂，验证无需手工写 wp9_hero_souls 即可消耗
      { type: 'CURRENCY', currencyId: 'soul_purple', amount: 6000 },
    ]);

    expect((await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance')).statusCode).toBe(200);
    expect((await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance')).statusCode).toBe(200);
    const step3Res = await postAction(app, guest, '/api/v1/premium-quests/mingyue/advance');
    expect(step3Res.statusCode, step3Res.body).toBe(200);
    const step3 = PremiumQuestActionResponseSchema.parse(step3Res.json());
    expect(step3.rewards).toEqual([
      {
        type: 'CURRENCY',
        currencyId: 'hero_fragment:hero_gen_211',
        currencyLabel: '明月仙子碎片',
        amount: 120,
      },
    ]);
    expect(await getCurrency(app, guest.playerId, 'soul_purple')).toBe(0);
    const fragmentRows = await app.context.db.withTransaction((tx) =>
      createRepositories(tx).p5.fragments.listByPlayer(guest.playerId),
    );
    expect(fragmentRows.find((row) => row.templateId === 'hero_gen_211')?.quantity).toBe(120);
  });

  it('B-P2-4 边界收口：旧 premium-news 路由 404；赵云 id=8 无 gold_cost 拒绝元宝直领；紫将里程碑并发幂等', async () => {
    const app = await makeApp();
    const guest = await createGuest(app);

    // 1. 已下线旧路由 POST /api/v1/general-quests/premium-news/claim → 404
    const removed = await app.inject({
      method: 'POST',
      url: '/api/v1/general-quests/premium-news/claim',
      headers: guest.headers,
      payload: { newsId: 8 },
    });
    expect(removed.statusCode).toBe(404);

    // 2. 赵云 id=8（第 5 步，gold_cost 缺省=0）调元宝直领 → 400 PREREQUISITE_NOT_MET
    await adminGrant(app, guest.playerId, [
      { type: 'VIP_GROWTH', amount: 1500 },
      { type: 'GOLD', amount: 10_000 },
    ]);
    for (let i = 0; i < 4; i += 1) {
      const r = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/gold');
      expect(r.statusCode, r.body).toBe(200);
    }
    const id8Gold = await postAction(app, guest, '/api/v1/premium-quests/zhaoyun/gold');
    expect(id8Gold.statusCode).toBe(400);
    expect(id8Gold.json().code).toBe('PREREQUISITE_NOT_MET');

    // 3. 紫将里程碑并发 Promise.all（初始已有 2 名金将 + 插入 hero_gen_69 共 3 名 → 4 并发只成功 3 档、第 4 次 409）
    await insertHero(app, guest.playerId, 'hero_gen_69');
    const results = await Promise.all([
      postAction(app, guest, '/api/v1/premium-quests/claim'),
      postAction(app, guest, '/api/v1/premium-quests/claim'),
      postAction(app, guest, '/api/v1/premium-quests/claim'),
      postAction(app, guest, '/api/v1/premium-quests/claim'),
    ]);
    expect(results.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([200, 200, 200, 409]);
    expect(await getCurrency(app, guest.playerId, 'purple_gen_award')).toBe(3);
    expect(await getItemQuantity(app, guest.playerId, 'item_consumable_spirit_food')).toBe(10);
    expect(await getItemQuantity(app, guest.playerId, 'item_mat_enhance_stone')).toBe(100);
    expect(await getCurrency(app, guest.playerId, 'stone')).toBe(1000);
  });
});
