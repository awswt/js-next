import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ActivityResponseSchema,
  AuthResponseSchema,
  BattleReportSchema,
  DivinityBattleResponseSchema,
  DivinityHarvestResponseSchema,
  DivinityStateResponseSchema,
  resolveGodYield,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { loadDivinityMineConfig } from '../services/divinity-config.js';

const TEST_SECRET = 'wave6a-divinity-e2e-secret-0123456789abcdef';
const apps = new Set<FastifyInstance>();

async function openApp(now: () => number, seed: () => number): Promise<FastifyInstance> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now,
    seedGenerator: seed,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  return app;
}

async function login(app: FastifyInstance) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  return AuthResponseSchema.parse(res.json());
}

function headers(token: string) {
  return { authorization: `Bearer ${token}` };
}

async function setPlayerLevel(app: FastifyInstance, playerId: string, level: number) {
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = ? WHERE id = ?',
    args: [level, playerId],
  });
}

async function setHeroLevels(app: FastifyInstance, playerId: string, level: number, star: number) {
  await app.context.db.client.execute({
    sql: 'UPDATE player_heroes SET level = ?, star = ? WHERE player_id = ?',
    args: [level, star, playerId],
  });
}

async function setGold(app: FastifyInstance, playerId: string, gold: number) {
  await app.context.db.client.execute({
    sql: 'UPDATE players SET gold = ? WHERE id = ?',
    args: [gold, playerId],
  });
}

/** 通过真实 vipConfig 反推达到目标 VIP 等级所需的最低 vipGrowth，避免测试硬编码阈值。 */
function findVipGrowthForLevel(app: FastifyInstance, targetLevel: number): number {
  for (let growth = 0; growth <= 10_000_000; growth += 50) {
    if (app.context.vipConfig.calcLevelFromGrowth(growth) >= targetLevel) return growth;
  }
  throw new Error(`无法找到 VIP${targetLevel} 的成长阈值`);
}

async function getState(app: FastifyInstance, token: string) {
  const res = await app.inject({ method: 'GET', url: '/api/v1/divinity/state', headers: headers(token) });
  expect(res.statusCode).toBe(200);
  return DivinityStateResponseSchema.parse(res.json());
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

describe('Wave 6A · T6A-4 神格采矿 E2E', () => {
  it('未登录访问返回 401，未达封神榜解锁等级返回 403', async () => {
    const app = await openApp(() => Date.UTC(2026, 11, 28, 8, 0, 0), () => 7);
    const res = await app.inject({ method: 'GET', url: '/api/v1/divinity/state' });
    expect(res.statusCode).toBe(401);

    const auth = await login(app);
    const lockedRes = await app.inject({
      method: 'GET',
      url: '/api/v1/divinity/state',
      headers: headers(auth.token),
    });
    expect(lockedRes.statusCode).toBe(403);
  });

  it('state 初始阵容与公式 → 逐级守军校验/精准映射 → 挑战胜利发 stone 货币 → 全清 killall 与跨日重置', async () => {
    const startMs = Date.UTC(2026, 11, 28, 10, 0, 0);
    let clockMs = startMs;
    const app = await openApp(() => clockMs, () => 12345);
    const pack = await loadDivinityMineConfig(app.context.tables);
    const auth = await login(app);
    const token = auth.token;

    // 设定等级 60（满足封神榜解锁等级）便于核对 mineLevel 与 guardLevel 公式；武将拉高保证必胜。
    await setPlayerLevel(app, auth.playerId, 60);
    await setHeroLevels(app, auth.playerId, 160, 5);

    const initial = await getState(app, token);
    expect(initial.mineLevel).toBe(60);
    expect(initial.baseStonePerHarvest).toBe(resolveGodYield(pack.godYields, 60)!.stone);
    expect(initial.dailyHarvestLimit).toBe(1);
    expect(initial.harvestTimesUsed).toBe(0);
    expect(initial.harvestRemaining).toBe(1);
    expect(initial.defeatedMask).toBe(0);
    expect(initial.killall).toBe(false);
    expect(initial.cooldownUntil).toBe(0);
    expect(initial.cooldownMs).toBe(pack.cooldownMs);
    expect(initial.stoneBalance).toBe(0);
    expect(initial.dateKey).toBe('2026-12-28');
    // god_bonuss.idtroop / level_down 为 ZigZag 字段：解码后 5 个守军槽位为 0..4，level_down 为 8/6/4/2/0。
    expect(initial.guards.map((g) => g.idtroop)).toEqual([0, 1, 2, 3, 4]);
    expect(initial.guards.map((g) => g.slotIndex)).toEqual([0, 1, 2, 3, 4]);
    expect(initial.guards[0]!.level).toBe(60 - 8);
    expect(initial.guards[4]!.level).toBe(60);
    for (const guard of initial.guards) {
      expect(guard.heroIds.length).toBeGreaterThanOrEqual(3);
      expect(guard.heroIds.length).toBeLessThanOrEqual(5);
      expect(guard.defeated).toBe(false);
      expect(guard.cooldownRemainingMs).toBe(0);
    }

    // 非法 idtroop 与矛盾的 slotIndex/idtroop 组合均返回 400 VALIDATION_ERROR
    for (const badPayload of [{ idtroop: 999 }, { idtroop: 5 }, { slotIndex: 0, idtroop: 2 }]) {
      const badBattle = await app.inject({
        method: 'POST',
        url: '/api/v1/divinity/battle',
        headers: headers(token),
        payload: badPayload,
      });
      expect(badBattle.statusCode).toBe(400);
      expect(badBattle.json().code).toBe('VALIDATION_ERROR');
    }

    // 逐级挑战校验：未击败第 1 关时不可跳关直接打第 5 关首领（400 PREREQUISITE_NOT_MET）
    const skipBoss = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/battle',
      headers: headers(token),
      payload: { idtroop: 4 },
    });
    expect(skipBoss.statusCode).toBe(400);
    expect(skipBoss.json().code).toBe('PREREQUISITE_NOT_MET');

    // 用 idtroop=0 挑战 slotIndex=0 胜利
    const res0 = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/battle',
      headers: headers(token),
      payload: { idtroop: 0 },
    });
    expect(res0.statusCode).toBe(200);
    const b0 = DivinityBattleResponseSchema.parse(res0.json());
    expect(b0.won).toBe(true);
    expect(b0.iswin).toBe(1);
    expect(b0.idtroop).toBe(0);
    expect(b0.slotIndex).toBe(0);
    expect(b0.stoneGained).toBe(50);
    expect(b0.cooldownUntil).toBe(0);
    expect(BattleReportSchema.safeParse(b0.battleReport).success).toBe(true);
    expect(b0.state.guards[0]!.heroIds).toEqual(initial.guards[0]!.heroIds);
    expect(b0.state.guards[0]!.defeated).toBe(true);
    expect(b0.state.defeatedMask).toBe(1);
    expect(b0.state.stoneBalance).toBe(50);
    expect(b0.rewards).toEqual([
      { type: 'CURRENCY', amount: 50, currencyId: 'stone', currencyLabel: '铭石' },
    ]);
    expect(b0.replayId).toBeDefined();
    if (b0.replayId) {
      const stored = await app.context.db.withTransaction(async (tx) =>
        createRepositories(tx).replays.findById(b0.replayId!),
      );
      expect(stored?.won).toBe(true);
    }

    // 直接核对 wp7 stone 钱包余额
    const dbStone = await app.context.db.withTransaction(async (tx) =>
      createRepositories(tx).wp7.currencies.get(auth.playerId, 'stone'),
    );
    expect(dbStone).toBe(50);

    // 重复挑战已击败守军 → 409 CONFLICT
    const dup = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/battle',
      headers: headers(token),
      payload: { idtroop: 0 },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe('CONFLICT');

    // 用 slotIndex 兼容参数依次击败剩余 4 关
    for (let slot = 1; slot < 5; slot++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/divinity/battle',
        headers: headers(token),
        payload: { slotIndex: slot },
      });
      expect(res.statusCode).toBe(200);
      const parsed = DivinityBattleResponseSchema.parse(res.json());
      expect(parsed.won).toBe(true);
      expect(parsed.slotIndex).toBe(slot);
      expect(parsed.idtroop).toBe(slot);
      expect(parsed.stoneGained).toBe(pack.godBonuss[slot]!.stone);
      if (slot < 4) expect(parsed.killall).toBe(false);
    }

    const afterClear = await getState(app, token);
    expect(afterClear.killall).toBe(true);
    expect(afterClear.defeatedMask).toBe(0b11111);
    expect(afterClear.mineLevel).toBe(65); // 60 + killallMineLevelBonus(5)
    expect(afterClear.baseStonePerHarvest).toBe(resolveGodYield(pack.godYields, 65)!.stone);
    expect(afterClear.stoneBalance).toBe(50 + 50 + 50 + 50 + 150);

    // 全清后再次挑战返回 409
    const afterKillallBattle = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/battle',
      headers: headers(token),
      payload: { idtroop: 1 },
    });
    expect(afterKillallBattle.statusCode).toBe(409);

    // 免费收获第 1 档：goldConsume=0，产出 baseStone * 1
    const goldBefore = await app.context.db.withTransaction(async (tx) => {
      const p = await createRepositories(tx).players.findById(auth.playerId);
      return p!.gold;
    });
    const harvestRes = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/harvest',
      headers: headers(token),
      payload: {},
    });
    expect(harvestRes.statusCode).toBe(200);
    const harvest = DivinityHarvestResponseSchema.parse(harvestRes.json());
    expect(harvest.goldConsume).toBe(0);
    expect(harvest.harvestTimes).toBe(1);
    expect(harvest.harvestTimesUsed).toBe(1);
    expect(harvest.dailyHarvestLimit).toBe(1);
    expect(harvest.stoneOutput).toBe(harvest.state.baseStonePerHarvest);
    expect(harvest.stoneBalance).toBe(afterClear.stoneBalance + harvest.stoneOutput);
    const goldAfter = await app.context.db.withTransaction(async (tx) => {
      const p = await createRepositories(tx).players.findById(auth.playerId);
      return p!.gold;
    });
    expect(goldAfter).toBe(goldBefore);

    // VIP0 第 2 次收获超日上限 → 409 CONFLICT
    const harvestAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/harvest',
      headers: headers(token),
      payload: { harvestTimes: 1 },
    });
    expect(harvestAgain.statusCode).toBe(409);
    expect(harvestAgain.json().code).toBe('CONFLICT');

    // 跨 UTC 日重置当日 defeatedMask / harvestTimes / killall，但保留 stone 货币
    clockMs = Date.UTC(2026, 11, 29, 0, 30, 0);
    const nextDay = await getState(app, token);
    expect(nextDay.dateKey).toBe('2026-12-29');
    expect(nextDay.defeatedMask).toBe(0);
    expect(nextDay.harvestTimesUsed).toBe(0);
    expect(nextDay.harvestRemaining).toBe(1);
    expect(nextDay.killall).toBe(false);
    expect(nextDay.cooldownUntil).toBe(0);
    expect(nextDay.mineLevel).toBe(60);
    expect(nextDay.stoneBalance).toBe(harvest.stoneBalance);
    expect(nextDay.guards.every((g) => !g.defeated)).toBe(true);
  });

  it('收获档位消耗、元宝不足回滚、超日限、VIP 提升日限与参数校验', async () => {
    const app = await openApp(() => Date.UTC(2026, 11, 28, 12, 0, 0), () => 999);
    const pack = await loadDivinityMineConfig(app.context.tables);
    const auth = await login(app);
    const token = auth.token;
    await setPlayerLevel(app, auth.playerId, 60);

    // 非法收获档位 → 400 VALIDATION_ERROR
    for (const bad of [0, 4, 1.5]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/divinity/harvest',
        headers: headers(token),
        payload: { harvestTimes: bad },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('VALIDATION_ERROR');
    }

    // VIP0 第 1 次选档位 2（非免费第 1 档规则按配置 harvestGoldCosts[1]=10 扣元宝）：先验证元宝不足 400
    await setGold(app, auth.playerId, 5);
    const poorRes = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/harvest',
      headers: headers(token),
      payload: { harvestTimes: 2 },
    });
    expect(poorRes.statusCode).toBe(400);
    expect(poorRes.json().code).toBe('INSUFFICIENT_RESOURCES');
    const afterPoor = await getState(app, token);
    expect(afterPoor.harvestTimesUsed).toBe(0);
    expect(afterPoor.stoneBalance).toBe(0);

    // 补元宝后档位 2 成功：扣 10 元宝，产出 baseStone * 2
    await setGold(app, auth.playerId, 100);
    const tier2 = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/harvest',
      headers: headers(token),
      payload: { harvestTimes: 2 },
    });
    expect(tier2.statusCode).toBe(200);
    const t2 = DivinityHarvestResponseSchema.parse(tier2.json());
    expect(t2.goldConsume).toBe(pack.harvestGoldCosts[1]);
    expect(t2.harvestTimes).toBe(2);
    expect(t2.harvestTimesUsed).toBe(1);
    expect(t2.stoneOutput).toBe(t2.state.baseStonePerHarvest * 2);
    expect(t2.stoneBalance).toBe(t2.stoneOutput);
    const goldAfterT2 = await app.context.db.withTransaction(async (tx) => {
      const p = await createRepositories(tx).players.findById(auth.playerId);
      return p!.gold;
    });
    expect(goldAfterT2).toBe(100 - 10);

    // VIP0 上限 1，再收获 → 409
    const limited = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/harvest',
      headers: headers(token),
      payload: { harvestTimes: 1 },
    });
    expect(limited.statusCode).toBe(409);

    // 提升 VIP 到 VIP3（godHarvestTimes=3）→ dailyHarvestLimit=3，可继续第 2、3 次并在第 4 次 409
    const vipGrowth = findVipGrowthForLevel(app, 3);
    await app.context.db.client.execute({
      sql: 'UPDATE players SET vip_growth = ? WHERE id = ?',
      args: [vipGrowth, auth.playerId],
    });
    const vipState = await getState(app, token);
    expect(vipState.dailyHarvestLimit).toBe(3);
    expect(vipState.harvestRemaining).toBe(2);

    for (const tier of [1, 3]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/divinity/harvest',
        headers: headers(token),
        payload: { harvestTimes: tier },
      });
      expect(res.statusCode).toBe(200);
      const parsed = DivinityHarvestResponseSchema.parse(res.json());
      expect(parsed.goldConsume).toBe(pack.harvestGoldCosts[tier - 1]);
      expect(parsed.stoneOutput).toBe(parsed.state.baseStonePerHarvest * tier);
    }
    expect((await getState(app, token)).harvestTimesUsed).toBe(3);
  });

  it('战斗失败产生冷却 → 冷却期内挑战 409 → 虚拟时钟推进过冷却后恢复可挑战', async () => {
    const startMs = Date.UTC(2026, 11, 28, 15, 0, 0);
    let clockMs = startMs;
    const app = await openApp(() => clockMs, () => 42);
    const auth = await login(app);
    const token = auth.token;

    // 玩家等级拉到 100（第 1 关守军等级 = 100 - 16 = 84），但武将保持 1 级 1 星 → 合法顺序挑战第 1 关必败
    await setPlayerLevel(app, auth.playerId, 100);
    await setHeroLevels(app, auth.playerId, 1, 1);

    const initial = await getState(app, token);
    const loseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/battle',
      headers: headers(token),
      payload: { idtroop: 0 },
    });
    expect(loseRes.statusCode).toBe(200);
    const lose = DivinityBattleResponseSchema.parse(loseRes.json());
    expect(lose.won).toBe(false);
    expect(lose.iswin).toBe(0);
    expect(lose.idtroop).toBe(0);
    expect(lose.slotIndex).toBe(0);
    expect(lose.stoneGained).toBe(0);
    expect(lose.cooldownUntil).toBe(startMs + initial.cooldownMs);
    expect(lose.cooldownRemainingMs).toBe(initial.cooldownMs);
    expect(lose.killall).toBe(false);
    expect(lose.state.stoneBalance).toBe(0);
    expect(lose.state.defeatedMask).toBe(0);
    expect(lose.state.cooldownUntil).toBe(startMs + initial.cooldownMs);

    // 冷却期内再次挑战第 1 关返回 409 CONFLICT
    clockMs += 5_000;
    const inCooldown = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/battle',
      headers: headers(token),
      payload: { idtroop: 0 },
    });
    expect(inCooldown.statusCode).toBe(409);
    expect(inCooldown.json().code).toBe('CONFLICT');
    expect(inCooldown.json().details.cooldownRemainingMs).toBeGreaterThan(0);

    // 推进虚拟时钟越过冷却结束时间
    clockMs = startMs + initial.cooldownMs + 1;
    const afterWait = await getState(app, token);
    expect(afterWait.cooldownRemainingMs).toBe(0);

    // 强化玩家后再次挑战恢复胜利
    await setPlayerLevel(app, auth.playerId, 60);
    await setHeroLevels(app, auth.playerId, 180, 5);
    const winAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/battle',
      headers: headers(token),
      payload: { idtroop: 0 },
    });
    expect(winAgain.statusCode).toBe(200);
    const win = DivinityBattleResponseSchema.parse(winAgain.json());
    expect(win.won).toBe(true);
    expect(win.cooldownUntil).toBe(0);
    expect(win.state.cooldownRemainingMs).toBe(0);
  });

  it('收获铭石接入每日活跃度 id=7、击败天神接入 id=8；战败与超限不增加', async () => {
    const startMs = Date.UTC(2026, 11, 28, 15, 0, 0);
    let clockMs = startMs;
    const app = await openApp(() => clockMs, () => 42);
    const auth = await login(app);
    const token = auth.token;
    await setPlayerLevel(app, auth.playerId, 100);
    await setHeroLevels(app, auth.playerId, 1, 1);
    await setGold(app, auth.playerId, 100);
    const readActivity = async () =>
      ActivityResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/activity', headers: headers(token) })).json(),
      );
    const before = await readActivity();
    const countOf = (res: Awaited<ReturnType<typeof readActivity>>, id: string) =>
      res.tasks.find((task) => task.id === id)?.dailyCount ?? 0;
    // 战败不增加 id=8
    const loseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/battle',
      headers: headers(token),
      payload: { idtroop: 0 },
    });
    expect(loseRes.statusCode).toBe(200);
    expect(DivinityBattleResponseSchema.parse(loseRes.json()).won).toBe(false);
    const afterLose = await readActivity();
    expect(countOf(afterLose, '8')).toBe(countOf(before, '8'));
    expect(afterLose.score).toBe(before.score);
    // 过冷却后胜利 → id=8 击败天神 +1
    clockMs += 24 * 60 * 60 * 1000;
    await setPlayerLevel(app, auth.playerId, 60);
    await setHeroLevels(app, auth.playerId, 180, 5);
    const winRes = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/battle',
      headers: headers(token),
      payload: { idtroop: 0 },
    });
    expect(winRes.statusCode).toBe(200);
    expect(DivinityBattleResponseSchema.parse(winRes.json()).won).toBe(true);
    const afterWin = await readActivity();
    // ref: js-origin/extracted/tables/device/activitys.json id=8 击败天神 idreward=2 cond_param=1 note='击败巡游天神'
    expect(countOf(afterWin, '8') - countOf(afterLose, '8')).toBe(1);
    expect(afterWin.score - afterLose.score).toBe(1);
    // 收获铭石 → id=7 +1
    const harvestRes = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/harvest',
      headers: headers(token),
      payload: { harvestTimes: 1 },
    });
    expect(harvestRes.statusCode).toBe(200);
    const afterHarvest = await readActivity();
    // ref: js-origin/extracted/tables/device/activitys.json id=7 收获铭石 idreward=2 cond_param=1
    expect(countOf(afterHarvest, '7') - countOf(afterWin, '7')).toBe(1);
    expect(afterHarvest.score - afterWin.score).toBe(1);
    // 超日限拒绝不重复计分
    const limited = await app.inject({
      method: 'POST',
      url: '/api/v1/divinity/harvest',
      headers: headers(token),
      payload: { harvestTimes: 1 },
    });
    expect(limited.statusCode).toBe(409);
    const afterLimited = await readActivity();
    expect(countOf(afterLimited, '7')).toBe(countOf(afterHarvest, '7'));
    expect(afterLimited.score).toBe(afterHarvest.score);
  });
});
