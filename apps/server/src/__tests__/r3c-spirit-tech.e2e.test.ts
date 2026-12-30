/**
 * R3-C 全栈闭环验收：灵兽升阶真实发奖 / 科技树（前置·消耗·排队）/
 * 兵书残卷（抄录产出→科技研习消耗→统一奖励通道产出）/ 封神榜神格槽材料（奖励通道入账 god_element:<id> → 升级消耗 → 拒绝路径）。
 *
 * 全部断言以 HTTP 真实路由 + 数据库落库结果双证据为准。
 */
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  R3cTechResearchResponseSchema,
  R3cTechStateResponseSchema,
  SpiritAscendChallengeResponseSchema,
  SpiritStateResponseSchema,
  SpiritTrainResponseSchema,
  Wp14aGodListStateResponseSchema,
  Wp14aGodSlotMutationResponseSchema,
  type AuthResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories as reposForApp } from '../db/repositories.js';
import { applyRewards } from '../services/rewards.js';

const TEST_JWT_SECRET = 'r3c-spirit-tech-test-secret-0123456789';
const BASE_TIME = Date.UTC(2026, 11, 26, 8, 0, 0);

interface TestEnv {
  app: FastifyInstance;
  clock: { now: () => number; advance: (ms: number) => void };
}

interface SpiritAwardSeedRow {
  rank: number;
  money: number;
  reputation: number;
  enchantStone: number;
  blackFruit: number;
}
interface SpiritTrainingSeedRow {
  id: number;
  type: number;
  expMin: number;
  expMax: number;
}
interface SpiritParitySeed {
  spiritBeastAwards: SpiritAwardSeedRow[];
  spiritTrainings: SpiritTrainingSeedRow[];
}
interface Wp10TechTemplateRow {
  id: number;
  tech_type: number;
  max_tech_point: number;
}
interface Wp10TechNodeInfoRow {
  id: number;
  idnode: number;
  type: string;
  cd_time: number;
  cost_treasure_type2?: number;
  cost_treasure_count1?: number;
  cost_treasure_count2?: number;
}
interface Wp10Seed {
  tables: {
    tech_tree_node_templates: Wp10TechTemplateRow[];
    tech_tree_node_infos: Wp10TechNodeInfoRow[];
  };
}

interface DbSnapshot {
  copper: number;
  spirit: number;
  gold: number;
  reputation: number;
  enchantStone: number;
  scrolls: number;
  spiritTier: number | null;
  spiritLevel: number | null;
  spiritFruit: number | null;
  /** god_element:<elementId> 钱包持有量。 */
  godElements: Record<number, number>;
}

const apps: FastifyInstance[] = [];

async function openApp(seed = 20261226): Promise<TestEnv> {
  let current = BASE_TIME;
  const clock = {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: clock.now,
    seedGenerator: () => seed,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.push(app);
  return { app, clock };
}

afterEach(async () => {
  for (const app of apps.splice(0)) {
    await app.close().catch(() => undefined);
  }
});

async function register(
  app: FastifyInstance,
  username: string,
): Promise<AuthResponse & { headers: Record<string, string> }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'r3c-password', name: username.slice(0, 12) },
  });
  expect(res.statusCode).toBe(201);
  const parsed = AuthResponseSchema.parse(res.json());
  await app.context.db.withTransaction(async (tx) => {
    await reposForApp(tx).players.update(parsed.playerId, { level: 55, updatedAt: BASE_TIME });
  });
  return { ...parsed, headers: { authorization: `Bearer ${parsed.token}` } };
}

async function patchPlayer(
  env: TestEnv,
  playerId: string,
  patch: { copper?: number; spirit?: number; gold?: number; level?: number },
): Promise<void> {
  await env.app.context.db.withTransaction(async (tx) => {
    await reposForApp(tx).players.update(playerId, { ...patch, updatedAt: env.clock.now() });
  });
}

async function readSeed<T>(env: TestEnv, file: string): Promise<T> {
  const raw = await readFile(path.join(env.app.context.tables.dir, file), 'utf8');
  return JSON.parse(raw) as T;
}

async function dbSnapshot(env: TestEnv, playerId: string): Promise<DbSnapshot> {
  let snapshot: DbSnapshot = {
    copper: 0,
    spirit: 0,
    gold: 0,
    reputation: 0,
    enchantStone: 0,
    scrolls: 0,
    spiritTier: null,
    spiritLevel: null,
    spiritFruit: null,
    godElements: {},
  };
  await env.app.context.db.withTransaction(async (tx) => {
    const repos = reposForApp(tx);
    const player = await repos.players.findById(playerId);
    const spirit = await repos.spiritStates.findByPlayerId(playerId);
    const reputation = await repos.wp9.reputation.findByPlayer(playerId);
    const currencies = await repos.wp7.currencies.listByPlayer(playerId);
    const bookCopy = await repos.wp8.bookCopy.findByPlayerId(playerId);
    const inventory = await repos.inventory.listByPlayer(playerId);
    const godElements: Record<number, number> = {};
    for (const [key, amount] of Object.entries(currencies)) {
      const prefix = 'god_element:';
      if (key.startsWith(prefix)) {
        const elementId = Number(key.slice(prefix.length));
        if (Number.isFinite(elementId)) godElements[elementId] = amount;
      }
    }
    snapshot = {
      copper: player?.copper ?? 0,
      spirit: player?.spirit ?? 0,
      gold: player?.gold ?? 0,
      reputation: reputation?.reputation ?? 0,
      enchantStone: inventory
        .filter((row) => row.itemId === 'item_mat_enhance_stone')
        .reduce((sum, row) => sum + row.quantity, 0),
      scrolls: bookCopy?.scrolls ?? 0,
      spiritTier: spirit?.tier ?? null,
      spiritLevel: spirit?.level ?? null,
      spiritFruit: spirit?.spiritFruit ?? null,
      godElements,
    };
  });
  return snapshot;
}

function post(
  env: TestEnv,
  headers: Record<string, string>,
  url: string,
  payload: Record<string, unknown> = {},
) {
  return env.app.inject({ method: 'POST', url, headers, payload });
}

function get(env: TestEnv, headers: Record<string, string>, url: string) {
  return env.app.inject({ method: 'GET', url, headers });
}

async function errorCodeOf(res: { json: () => unknown }): Promise<string> {
  return (res.json() as { code?: string }).code ?? '';
}

describe('R3-C Ch.23 灵兽升阶：满阶自动升阶 · 奖励全部落库', () => {
  it('金币培养按基线 10×count 扣金币不耗仙果；满级自动升阶把铜钱/声望/强化石全部真实入账', async () => {
    const env = await openApp();
    const auth = await register(env.app, 'r3c_spirit_a');
    await patchPlayer(env, auth.playerId, { copper: 500_000, gold: 50_000, spirit: 0 });
    const parity = await readSeed<SpiritParitySeed>(env, 'spirits-parity.json');
    // ref: spirit_trainings.json type=2 为金币培养（exp 5000）；旧种子二次编码时误作 type=4
    const goldTraining = parity.spiritTrainings.find((row) => row.type === 2);
    expect(goldTraining).toBeDefined();
    // 基线规则：金币培养每次 10 金币（原版 buy_template(type=6) 仅覆盖 count 2/4/6 档，见交付报告）
    const goldCost = 10;
    const rank2 = parity.spiritBeastAwards.find((row) => row.rank === 2);
    expect(rank2).toBeDefined();
    if (!goldTraining || !rank2) return;

    const stateRes = await get(env, auth.headers, '/api/v1/spirits/state');
    expect(stateRes.statusCode).toBe(200);
    const initial = SpiritStateResponseSchema.parse(stateRes.json());
    expect(initial.tier).toBe(1);
    expect(initial.spiritFruit).toBeGreaterThan(0);

    // 金币培养 3 次：扣 10×3 金币，不消耗仙果
    const trained = await post(env, auth.headers, '/api/v1/spirits/train', { mode: 'GOLD', count: 3 });
    expect(trained.statusCode).toBe(200);
    const trainGold = SpiritTrainResponseSchema.parse(trained.json());
    expect(trainGold.gainedExp).toBeGreaterThanOrEqual(goldTraining.expMin * 3);
    expect(trainGold.state.spiritFruit).toBe(initial.spiritFruit);
    const afterGold = await dbSnapshot(env, auth.playerId);
    expect(afterGold.gold).toBe(50_000 - goldCost * 3);
    expect(afterGold.copper).toBe(500_000);

    // 置于 100 级临界经验 → 再培养一次必然触发满级自动升阶
    await env.app.context.db.withTransaction(async (tx) => {
      await reposForApp(tx).spiritStates.update(auth.playerId, {
        tier: 1,
        level: 100,
        exp: 199_990,
        beastId: 1,
      });
    });
    const before = await dbSnapshot(env, auth.playerId);

    const asc = await post(env, auth.headers, '/api/v1/spirits/train', { mode: 'NORMAL', count: 1 });
    expect(asc.statusCode).toBe(200);
    const tierUp = SpiritTrainResponseSchema.parse(asc.json());
    expect(tierUp.tierUp).toBe(true);
    expect(tierUp.state.tier).toBe(2);
    expect(tierUp.state.level).toBe(1);
    expect(tierUp.state.exp).toBe(0);

    const awardByType = new Map(tierUp.awards.map((row) => [row.type, row.amount]));
    expect(awardByType.get('COPPER')).toBe(rank2.money);
    expect(awardByType.get('REPUTATION')).toBe(rank2.reputation);
    expect(awardByType.get('ENCHANT_STONE')).toBe(rank2.enchantStone);

    const after = await dbSnapshot(env, auth.playerId);
    // 铜钱、声望（WP9 钱包）、强化石（WP7 钱包）全部真实写库，不再是仅展示的假发奖
    expect(after.copper).toBe(before.copper + rank2.money);
    expect(after.reputation).toBe(before.reputation + rank2.reputation);
    expect(after.reputation).toBe(rank2.reputation);
    expect(after.enchantStone).toBe(before.enchantStone + rank2.enchantStone);
    expect(after.spiritTier).toBe(2);
    expect(after.spiritFruit).toBe((before.spiritFruit ?? 0) - 1 + rank2.blackFruit);
  });

  it('满阶保护：10 阶 100 级不再溢出升阶；仙果不足/金币不足拒绝且不扣资源', async () => {
    const env = await openApp();
    const auth = await register(env.app, 'r3c_spirit_b');
    await patchPlayer(env, auth.playerId, { copper: 10_000, gold: 0, spirit: 0 });
    // 基线规则：金币培养每次 10 金币
    const goldCost = 10;

    // 先触发灵兽状态行初始化，再写入满阶临界快照
    const initRes = await get(env, auth.headers, '/api/v1/spirits/state');
    expect(initRes.statusCode).toBe(200);
    await env.app.context.db.withTransaction(async (tx) => {
      await reposForApp(tx).spiritStates.update(auth.playerId, {
        tier: 10,
        level: 100,
        exp: 199_999,
        beastId: 10,
        spiritFruit: 5,
      });
    });

    // 满阶：经验钳制在满级需求，不再升阶、不再发奖
    const maxed = await post(env, auth.headers, '/api/v1/spirits/train', { mode: 'NORMAL', count: 1 });
    expect(maxed.statusCode).toBe(200);
    const maxTrain = SpiritTrainResponseSchema.parse(maxed.json());
    expect(maxTrain.tierUp).toBe(false);
    expect(maxTrain.state.tier).toBe(10);
    expect(maxTrain.state.level).toBe(100);
    expect(maxTrain.state.exp).toBeLessThanOrEqual(200_000);
    expect(maxTrain.state.expToNext).toBe(0);
    expect(maxTrain.awards).toEqual([]);
    expect(maxTrain.state.spiritFruit).toBe(4);

    // 仙果不足
    await env.app.context.db.withTransaction(async (tx) => {
      await reposForApp(tx).spiritStates.update(auth.playerId, { spiritFruit: 0 });
    });
    const noFruit = await post(env, auth.headers, '/api/v1/spirits/train', { mode: 'NORMAL', count: 1 });
    expect(noFruit.statusCode).toBe(400);
    expect(await errorCodeOf(noFruit)).toBe('INSUFFICIENT_RESOURCES');

    // 金币不足
    const noGold = await post(env, auth.headers, '/api/v1/spirits/train', { mode: 'GOLD', count: 1 });
    expect(noGold.statusCode).toBe(400);
    expect(await errorCodeOf(noGold)).toBe('INSUFFICIENT_RESOURCES');
    let snap = await dbSnapshot(env, auth.playerId);
    expect(snap.gold).toBe(0);

    // 恰好够 2 次的金币：扣除归零
    await patchPlayer(env, auth.playerId, { gold: goldCost * 2 });
    const exact = await post(env, auth.headers, '/api/v1/spirits/train', { mode: 'GOLD', count: 2 });
    expect(exact.statusCode).toBe(200);
    snap = await dbSnapshot(env, auth.playerId);
    expect(snap.gold).toBe(0);
  });
});

describe('R3-C Ch.25/26 科技树与兵书残卷', () => {
  it('科技树：前置未满足/残卷不足拒绝；研习按配置扣铜钱·灵气·残卷；排队研习到期自动结算；满级与未找到拒绝', async () => {
    const env = await openApp();
    const auth = await register(env.app, 'r3c_tech_a');
    await patchPlayer(env, auth.playerId, { copper: 2_000_000, spirit: 500_000, gold: 0, level: 200 });
    const wp10 = await readSeed<Wp10Seed>(env, 'wp10-equipment-tech.json');
    const infoOf = (nodeId: number, level: number): Wp10TechNodeInfoRow | undefined =>
      wp10.tables.tech_tree_node_infos.find((row) => row.idnode === nodeId && row.id === nodeId * 1000 + level);

    const stateRes = await get(env, auth.headers, '/api/v1/r3c/tech-tree/state');
    expect(stateRes.statusCode).toBe(200);
    const state0 = R3cTechStateResponseSchema.parse(stateRes.json());
    expect(state0.scrolls).toBe(0);
    expect(state0.totals.nodeCount).toBeGreaterThan(0);
    const nodeOf = (state: typeof state0, id: number) => {
      const node = state.nodes.find((row) => row.id === id);
      expect(node, `node ${id}`).toBeDefined();
      return node!;
    };

    // 节点 1：无前置、不耗残卷；节点 2 前置节点 1；节点 6 前置节点 3 且耗 1 卷残卷
    const node1 = nodeOf(state0, 1);
    expect(node1.prerequisiteIds).toEqual([]);
    expect(node1.canResearch).toBe(true);
    expect(node1.nextCost).not.toBeNull();
    const cost1 = node1.nextCost!;
    expect(cost1.scrolls).toBe(0);

    const node6 = nodeOf(state0, 6);
    expect(node6.prerequisiteIds.length).toBeGreaterThan(0);
    expect(node6.missingPrerequisiteIds.length).toBeGreaterThan(0);
    expect(node6.canResearch).toBe(false);
    expect(node6.blockedReason).toBe('PREREQUISITE');
    expect(node6.nextCost).not.toBeNull();
    expect(node6.nextCost!.scrolls).toBeGreaterThan(0);

    // ① 前置未满足 → 400 PREREQUISITE_NOT_MET，且不扣资源
    const beforeBlocked = await dbSnapshot(env, auth.playerId);
    const blocked = await post(env, auth.headers, '/api/v1/r3c/tech-tree/research', { nodeId: 6 });
    expect(blocked.statusCode).toBe(400);
    expect(await errorCodeOf(blocked)).toBe('PREREQUISITE_NOT_MET');
    const blocked2 = await post(env, auth.headers, '/api/v1/r3c/tech-tree/research', { nodeId: 2 });
    expect(blocked2.statusCode).toBe(400);
    expect(await errorCodeOf(blocked2)).toBe('PREREQUISITE_NOT_MET');
    const afterBlocked = await dbSnapshot(env, auth.playerId);
    expect(afterBlocked.copper).toBe(beforeBlocked.copper);
    expect(afterBlocked.spirit).toBe(beforeBlocked.spirit);
    expect(afterBlocked.scrolls).toBe(beforeBlocked.scrolls);

    // ② 研习节点 1：扣铜钱/灵气，等级 +1
    const r1 = await post(env, auth.headers, '/api/v1/r3c/tech-tree/research', { nodeId: 1 });
    expect(r1.statusCode).toBe(200);
    const res1 = R3cTechResearchResponseSchema.parse(r1.json());
    expect(res1.scrollsSpent).toBe(0);
    expect(nodeOf(res1.state, 1).currentLevel).toBe(1);
    const after1 = await dbSnapshot(env, auth.playerId);
    expect(after1.copper).toBe(beforeBlocked.copper - cost1.copper);
    expect(after1.spirit).toBe(beforeBlocked.spirit - cost1.spirit);
    expect(after1.scrolls).toBe(0);

    // ③ 排队研习节点 2：占用队列并立即扣费，重复排队 409
    const node2Before = nodeOf(res1.state, 2);
    expect(node2Before.canResearch).toBe(true);
    expect(node2Before.nextCost).not.toBeNull();
    const cost2 = node2Before.nextCost!;
    const q2 = await post(env, auth.headers, '/api/v1/r3c/tech-tree/research', { nodeId: 2, queue: true });
    expect(q2.statusCode).toBe(200);
    const resQ2 = R3cTechResearchResponseSchema.parse(q2.json());
    expect(resQ2.message).toContain('队列');
    expect(resQ2.state.queue).toHaveLength(1);
    expect(resQ2.state.queue[0]?.nodeId).toBe(2);
    expect(resQ2.state.queue[0]?.remainingMs).toBeGreaterThan(0);
    const queuedNode2 = nodeOf(resQ2.state, 2);
    expect(queuedNode2.queued).toBe(true);
    expect(queuedNode2.canResearch).toBe(false);
    expect(queuedNode2.blockedReason).toBe('ALREADY_QUEUED');
    const afterQ = await dbSnapshot(env, auth.playerId);
    expect(afterQ.copper).toBe(after1.copper - cost2.copper);
    expect(afterQ.spirit).toBe(after1.spirit - cost2.spirit);

    const dup = await post(env, auth.headers, '/api/v1/r3c/tech-tree/research', { nodeId: 2, queue: true });
    expect(dup.statusCode).toBe(409);
    expect(await errorCodeOf(dup)).toBe('CONFLICT');

    // ④ 冷却到期后状态自动结算：队列清空、节点 2 升至 1 级
    env.clock.advance(node2Before.cdTimeSec * 1000 + 1000);
    const settledRes = await get(env, auth.headers, '/api/v1/r3c/tech-tree/state');
    expect(settledRes.statusCode).toBe(200);
    const settled = R3cTechStateResponseSchema.parse(settledRes.json());
    expect(settled.queue).toHaveLength(0);
    expect(nodeOf(settled, 2).currentLevel).toBe(1);
    expect(nodeOf(settled, 2).queued).toBe(false);

    // ⑤ 研习节点 3（前置节点 2 已满足）
    const r3 = await post(env, auth.headers, '/api/v1/r3c/tech-tree/research', { nodeId: 3 });
    expect(r3.statusCode).toBe(200);
    const res3 = R3cTechResearchResponseSchema.parse(r3.json());
    expect(nodeOf(res3.state, 3).currentLevel).toBe(1);
    const cost3 = nodeOf(settled, 3).nextCost!;

    // ⑥ 节点 6 前置已满足，但兵书残卷为 0 → 400 INSUFFICIENT_RESOURCES，铜钱/灵气不扣
    const node6Ready = nodeOf(res3.state, 6);
    expect(node6Ready.missingPrerequisiteIds).toEqual([]);
    expect(node6Ready.blockedReason).toBe('INSUFFICIENT_RESOURCES');
    const before6 = await dbSnapshot(env, auth.playerId);
    expect(before6.copper).toBe(afterQ.copper - cost3.copper);
    const noScroll = await post(env, auth.headers, '/api/v1/r3c/tech-tree/research', { nodeId: 6 });
    expect(noScroll.statusCode).toBe(400);
    expect(await errorCodeOf(noScroll)).toBe('INSUFFICIENT_RESOURCES');
    expect((noScroll.json() as { message: string }).message).toContain('兵书残卷');
    const afterNoScroll = await dbSnapshot(env, auth.playerId);
    expect(afterNoScroll.copper).toBe(before6.copper);
    expect(afterNoScroll.spirit).toBe(before6.spirit);
    expect(afterNoScroll.scrolls).toBe(0);

    // ⑦ 统一奖励通道 applyRewards 产出兵书残卷 2 卷 → 落入 player_book_copy.scrolls
    await env.app.context.db.withTransaction(async (tx) => {
      await applyRewards(
        reposForApp(tx),
        env.app.context.tables,
        auth.playerId,
        [{ type: 'CURRENCY', currencyId: 'book_scroll', amount: 2 }],
        env.clock.now(),
      );
    });
    const withScrolls = await dbSnapshot(env, auth.playerId);
    expect(withScrolls.scrolls).toBe(2);
    const stateWithScrolls = R3cTechStateResponseSchema.parse(
      (await get(env, auth.headers, '/api/v1/r3c/tech-tree/state')).json(),
    );
    expect(stateWithScrolls.scrolls).toBe(2);

    // ⑧ 研习节点 6：按配置扣残卷 + 铜钱 + 灵气
    const cost6 = infoOf(6, 1);
    expect(cost6?.cost_treasure_type2).toBe(138);
    expect(cost6?.cost_treasure_count2).toBe(1);
    const r6 = await post(env, auth.headers, '/api/v1/r3c/tech-tree/research', { nodeId: 6 });
    expect(r6.statusCode).toBe(200);
    const res6 = R3cTechResearchResponseSchema.parse(r6.json());
    expect(res6.scrollsSpent).toBe(1);
    expect(res6.state.scrolls).toBe(1);
    expect(nodeOf(res6.state, 6).currentLevel).toBe(1);
    expect(nodeOf(res6.state, 6).nextCost!.scrolls).toBe(1);
    const after6 = await dbSnapshot(env, auth.playerId);
    expect(after6.scrolls).toBe(1);
    expect(after6.copper).toBe(before6.copper - (cost6?.cost_treasure_count1 ?? 0));

    // ⑨ 再研习一级 → 满级（max_tech_point=2）；满级后再研习 409 CONFLICT
    const r6b = await post(env, auth.headers, '/api/v1/r3c/tech-tree/research', { nodeId: 6 });
    expect(r6b.statusCode).toBe(200);
    const res6b = R3cTechResearchResponseSchema.parse(r6b.json());
    expect(res6b.scrollsSpent).toBe(1);
    expect(res6b.state.scrolls).toBe(0);
    const node6Max = nodeOf(res6b.state, 6);
    expect(node6Max.currentLevel).toBe(node6Max.maxLevel);
    expect(node6Max.nextCost).toBeNull();
    expect(node6Max.canResearch).toBe(false);
    expect(node6Max.blockedReason).toBe('MAX_LEVEL');
    const after6b = await dbSnapshot(env, auth.playerId);
    expect(after6b.scrolls).toBe(0);
    const maxed = await post(env, auth.headers, '/api/v1/r3c/tech-tree/research', { nodeId: 6 });
    expect(maxed.statusCode).toBe(409);
    expect(await errorCodeOf(maxed)).toBe('CONFLICT');

    // ⑩ 未找到节点 / 非法入参
    const missing = await post(env, auth.headers, '/api/v1/r3c/tech-tree/research', { nodeId: 999_999 });
    expect(missing.statusCode).toBe(404);
    expect(await errorCodeOf(missing)).toBe('NOT_FOUND');
    const invalid = await post(env, auth.headers, '/api/v1/r3c/tech-tree/research', { nodeId: 0 });
    expect(invalid.statusCode).toBe(400);
    const unauthenticated = await env.app.inject({ method: 'GET', url: '/api/v1/r3c/tech-tree/state' });
    expect(unauthenticated.statusCode).toBe(401);
  });

  it('兵书残卷：免费抄录冷却 → 延迟领取落库 → 金币抄录 → 防重复领取 → 作为科技研习消耗', async () => {
    const env = await openApp();
    const auth = await register(env.app, 'r3c_scroll_a');
    await patchPlayer(env, auth.playerId, { copper: 200_000, spirit: 0, gold: 500, level: 200 });
    const wp10 = await readSeed<Wp10Seed>(env, 'wp10-equipment-tech.json');
    const branchOf = (nodeId: number): number =>
      wp10.tables.tech_tree_node_templates.find((row) => row.id === nodeId)?.tech_type ?? 0;

    interface BookCopyJob {
      id: string;
      readyAt?: number;
    }
    interface BookCopyActionBody {
      result?: { job?: BookCopyJob; scrolls?: number };
      state?: { bookCopy?: { scrolls?: number; queue?: unknown[]; freeUsed?: number } };
    }

    const initialSnap = await dbSnapshot(env, auth.playerId);
    expect(initialSnap.scrolls).toBe(0);

    // ① 免费抄录：进入队列，10 分钟冷却
    const freeRes = await post(env, auth.headers, '/api/v1/p7/book-copy/free', {});
    expect(freeRes.statusCode).toBe(200);
    const freeBody = freeRes.json() as BookCopyActionBody;
    const freeJob = freeBody.result?.job;
    expect(freeJob).toBeDefined();
    expect(freeBody.state?.bookCopy?.queue?.length ?? 0).toBeGreaterThanOrEqual(1);

    // ② 冷却中再发起 → 429；未到期领取 → 409
    const cooling = await post(env, auth.headers, '/api/v1/p7/book-copy/free', {});
    expect(cooling.statusCode).toBe(429);
    const notReady = await post(env, auth.headers, '/api/v1/p7/book-copy/claim', { jobId: freeJob?.id ?? '' });
    expect(notReady.statusCode).toBe(409);
    const stillZero = await dbSnapshot(env, auth.playerId);
    expect(stillZero.scrolls).toBe(0);

    // ③ 到期领取 → 残卷落库
    const readyAt = freeJob?.readyAt ?? env.clock.now();
    env.clock.advance(Math.max(0, readyAt - env.clock.now()) + 1000);
    const claim1 = await post(env, auth.headers, '/api/v1/p7/book-copy/claim', { jobId: freeJob?.id ?? '' });
    expect(claim1.statusCode).toBe(200);
    const claim1Body = claim1.json() as BookCopyActionBody;
    const scrollsAfterFree = claim1Body.state?.bookCopy?.scrolls ?? 0;
    expect(scrollsAfterFree).toBeGreaterThan(0);
    const snap1 = await dbSnapshot(env, auth.playerId);
    expect(snap1.scrolls).toBe(scrollsAfterFree);

    // ④ 重复领取 → 404
    const dup = await post(env, auth.headers, '/api/v1/p7/book-copy/claim', { jobId: freeJob?.id ?? '' });
    expect(dup.statusCode).toBe(404);

    // ⑤ 金币抄录（按服务端价格扣金币）→ 立即领取 → 残卷继续增长
    const goldRes = await post(env, auth.headers, '/api/v1/p7/book-copy/gold', {});
    expect(goldRes.statusCode).toBe(200);
    const goldBody = goldRes.json() as BookCopyActionBody;
    const goldJob = goldBody.result?.job;
    expect(goldJob).toBeDefined();
    const snapAfterGold = await dbSnapshot(env, auth.playerId);
    expect(snapAfterGold.gold).toBeLessThan(500);
    const claim2 = await post(env, auth.headers, '/api/v1/p7/book-copy/claim', { jobId: goldJob?.id ?? '' });
    expect(claim2.statusCode).toBe(200);
    const claim2Body = claim2.json() as BookCopyActionBody;
    const scrolls = claim2Body.state?.bookCopy?.scrolls ?? 0;
    expect(scrolls).toBeGreaterThan(scrollsAfterFree);
    const snap2 = await dbSnapshot(env, auth.playerId);
    expect(snap2.scrolls).toBe(scrolls);

    // ⑥ 残卷进入科技研习消耗：直接补齐节点 6 的前置等级
    const techState = R3cTechStateResponseSchema.parse(
      (await get(env, auth.headers, '/api/v1/r3c/tech-tree/state')).json(),
    );
    const node6 = techState.nodes.find((row) => row.id === 6);
    expect(node6).toBeDefined();
    expect(node6?.nextCost?.scrolls ?? 0).toBeGreaterThan(0);
    await env.app.context.db.withTransaction(async (tx) => {
      const repos = reposForApp(tx);
      for (const preId of node6?.prerequisiteIds ?? []) {
        await repos.wp10.techNodes.upsert(auth.playerId, preId, branchOf(preId), 1, env.clock.now());
      }
    });
    const copperBefore = (await dbSnapshot(env, auth.playerId)).copper;
    const scrollCost = node6?.nextCost?.scrolls ?? 0;
    const copperCost = node6?.nextCost?.copper ?? 0;
    const research = await post(env, auth.headers, '/api/v1/r3c/tech-tree/research', { nodeId: 6 });
    expect(research.statusCode).toBe(200);
    const parsed = R3cTechResearchResponseSchema.parse(research.json());
    expect(parsed.scrollsSpent).toBe(scrollCost);
    expect(parsed.state.scrolls).toBe(scrolls - scrollCost);
    const snap3 = await dbSnapshot(env, auth.playerId);
    expect(snap3.scrolls).toBe(scrolls - scrollCost);
    expect(snap3.copper).toBe(copperBefore - copperCost);
  });
});

describe('R3-C Ch.27 封神榜神格槽材料闭环（原版 god_list_slot_upgrade_resources）', () => {
  it('升级仅消耗配置表元素材料：不足拒绝且不扣任何资源 → 奖励通道入账 god_element → 升级扣材料 → 下一级不足拒绝', async () => {
    const env = await openApp();
    const auth = await register(env.app, 'r3c_god_a');
    const startCopper = 5_000_000;
    const startSpirit = 1_000_000;
    await patchPlayer(env, auth.playerId, { copper: startCopper, spirit: startSpirit, gold: 0 });

    const state0Res = await get(env, auth.headers, '/api/v1/god-list/state');
    expect(state0Res.statusCode).toBe(200);
    const state0 = Wp14aGodListStateResponseSchema.parse(state0Res.json());
    // 22 种神性元素（god_list_element_templates 22 行），初始持有量为 0
    expect(state0.materials).toHaveLength(22);
    expect(state0.materials.every((row) => row.amount === 0)).toBe(true);
    const slot1 = state0.slots.find((row) => row.id === 1);
    expect(slot1).toBeDefined();
    if (!slot1) return;
    expect(slot1.nextUpgrade).not.toBeNull();
    const next = slot1.nextUpgrade!;
    const needs = next.materials;
    // 槽 1 第 0→1 级：god_list_slot_upgrade_resources upgrade_id=1 → 101×1000、201×1000、301×1000
    expect(needs.map((row) => [row.elementId, row.amount])).toEqual([
      [101, 1000],
      [201, 1000],
      [301, 1000],
    ]);
    expect(next.cost).toEqual({ rawUnits: 3000, materialRows: 3 });
    const level0 = slot1.level;

    // ① 材料不足：拒绝升级（400 INSUFFICIENT_RESOURCES），等级/铜钱/灵气不变
    const rejected = await post(env, auth.headers, '/api/v1/god-list/slots/1/upgrade', {});
    expect(rejected.statusCode).toBe(400);
    expect(await errorCodeOf(rejected)).toBe('INSUFFICIENT_RESOURCES');
    const stateAfterReject = Wp14aGodListStateResponseSchema.parse(
      (await get(env, auth.headers, '/api/v1/god-list/state')).json(),
    );
    expect(stateAfterReject.slots.find((row) => row.id === 1)?.level).toBe(level0);
    const snap0 = await dbSnapshot(env, auth.playerId);
    expect(snap0.copper).toBe(startCopper);
    expect(snap0.spirit).toBe(startSpirit);
    for (const need of needs) expect(snap0.godElements[need.elementId] ?? 0).toBe(0);

    // ② 自造兑换接口已移除：441 路由不存在（404）
    const removedSources = await get(env, auth.headers, '/api/v1/r3c/god-list/materials/sources');
    expect(removedSources.statusCode).toBe(404);
    const removedExchange = await post(env, auth.headers, '/api/v1/r3c/god-list/materials/exchange', {
      elementId: 101,
      times: 1,
    });
    expect(removedExchange.statusCode).toBe(404);

    // ③ 材料经统一奖励通道入账：CURRENCY('god_element:<id>') → wp7 通用货币钱包
    await env.app.context.db.withTransaction(async (tx) => {
      const repos = reposForApp(tx);
      await applyRewards(
        repos,
        env.app.context.tables,
        auth.playerId,
        needs.map((need) => ({
          type: 'CURRENCY' as const,
          currencyId: `god_element:${need.elementId}`,
          amount: need.amount + 500,
        })),
        env.clock.now(),
      );
    });
    const stateReady = Wp14aGodListStateResponseSchema.parse(
      (await get(env, auth.headers, '/api/v1/god-list/state')).json(),
    );
    for (const need of needs) {
      const holding = stateReady.materials.find((row) => row.elementId === need.elementId);
      expect(holding?.amount).toBe(need.amount + 500);
    }

    // ④ 升级成功：等级 +1，只扣元素材料（铜钱/灵气原封不动），返回本次消耗清单
    const upgradedRes = await post(env, auth.headers, '/api/v1/god-list/slots/1/upgrade', {});
    expect(upgradedRes.statusCode).toBe(200);
    const up = Wp14aGodSlotMutationResponseSchema.parse(upgradedRes.json());
    expect(up.slot.id).toBe(1);
    expect(up.slot.level).toBe(level0 + 1);
    expect(up.cost).toEqual({ rawUnits: 3000, materialRows: 3 });
    expect(up.materials.map((row) => [row.elementId, row.amount])).toEqual(
      needs.map((row) => [row.elementId, row.amount]),
    );
    const snapAfterUpgrade = await dbSnapshot(env, auth.playerId);
    expect(snapAfterUpgrade.copper).toBe(startCopper);
    expect(snapAfterUpgrade.spirit).toBe(startSpirit);
    for (const need of needs) {
      expect(snapAfterUpgrade.godElements[need.elementId] ?? 0).toBe(500);
    }

    // ⑤ 下一级材料不足 → 再次升级被拒绝，等级不变、余额不变
    const nextNeed = up.slot.nextUpgrade?.materials ?? [];
    expect(nextNeed.length).toBeGreaterThan(0);
    const again = await post(env, auth.headers, '/api/v1/god-list/slots/1/upgrade', {});
    expect(again.statusCode).toBe(400);
    expect(await errorCodeOf(again)).toBe('INSUFFICIENT_RESOURCES');
    const stateAgain = Wp14aGodListStateResponseSchema.parse(
      (await get(env, auth.headers, '/api/v1/god-list/state')).json(),
    );
    expect(stateAgain.slots.find((row) => row.id === 1)?.level).toBe(level0 + 1);
    for (const need of needs) {
      expect((await dbSnapshot(env, auth.playerId)).godElements[need.elementId] ?? 0).toBe(500);
    }

    // ⑥ 拒绝路径：未知槽位 404、未登录 401
    const unknownSlot = await post(env, auth.headers, '/api/v1/god-list/slots/99999/upgrade', {});
    expect(unknownSlot.statusCode).toBe(404);
    const anon = await env.app.inject({ method: 'GET', url: '/api/v1/god-list/state' });
    expect(anon.statusCode).toBe(401);
  });
});
