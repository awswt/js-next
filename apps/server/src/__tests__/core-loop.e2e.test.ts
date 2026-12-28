/**
 * Phase 2 核心闭环 E2E：真实 Fastify + 临时 SQLite（WAL/外键/版本化迁移）。
 *
 * 流程：游客建号 → 初始全量快照 → 收菜 → 升级主殿（等待完工）→ 布阵校验/调阵/还原
 *      → 挑战 1-1（确定性 Seed）→ 战报与掉落落库 → 余额不足 400 拒绝
 *      → 关闭并重启服务读档（持久化）→ 扫荡 → 签到 → 岛屿事件 → 跨日补刷。
 *
 * 本文件不 mock 数据库与业务服务，全部通过 /api/v1 权威 HTTP 接口驱动。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  ApiErrorResponseSchema,
  AuthResponseSchema,
  BuildingCollectResponseSchema,
  BuildingUpgradeResponseSchema,
  CampaignResultResponseSchema,
  CampaignSweepResponseSchema,
  CityEventInteractResponseSchema,
  FormationUpdateResponseSchema,
  PlayerCheckinResponseSchema,
  PlayerStateResponseSchema,
  ReplayResponseSchema,
  type BuildingState,
  type CityEventState,
  type PlayerStateResponse,
} from '@js/shared';
import { buildApp } from '../app.js';

const TEST_JWT_SECRET = 'phase2-e2e-test-secret-0123456789abcdef';
const BASE_TIME = Date.UTC(2026, 0, 15, 8, 0, 0);
const HOUR = 3_600_000;
/** 只通过 seedGenerator 注入服务端种子源；HTTP 契约不允许客户端提交 seed。 */
// Buff 生命周期改为“按受影响单位自身回合计数”后重新选定的确定性种子：
// 初始三人阵容（云策/关羽/张飞）对 1-1 可 3 星通关（16 回合，3 人存活）。
const CHALLENGE_SEED = 6;

interface TestClock {
  now: () => number;
  advance: (ms: number) => void;
}

interface OpenedEnv {
  app: FastifyInstance;
  dbUrl: string;
  dir: string;
  clock: TestClock;
}

const cleanupApps = new Set<FastifyInstance>();
const cleanupDirs = new Set<string>();

/**
 * Windows 上原生 sqlite 句柄偶有数秒延迟释放：短间隔轮询删除，最多等 15s；
 * 尽力而为的临时目录清理不应以长退避拖到 afterEach 超时，更不应覆盖业务断言失败。
 */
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

afterEach(async () => {
  for (const app of [...cleanupApps]) {
    cleanupApps.delete(app);
    try {
      await app.close();
    } catch {
      // 清理阶段忽略重复关闭
    }
  }
  // Windows 上 libsql 的原生文件句柄在 close() 返回后可能还需一个事件循环周期才完全释放。
  await new Promise((resolve) => setTimeout(resolve, 120));
  for (const dir of [...cleanupDirs]) {
    cleanupDirs.delete(dir);
    await removeTempDir(dir);
  }
}, 30_000);

function makeClock(start = BASE_TIME): TestClock {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

async function openEnv(existing?: { dir: string; dbUrl: string; clock: TestClock }): Promise<OpenedEnv> {
  let dir: string;
  let dbUrl: string;
  let clock: TestClock;
  if (existing) {
    ({ dir, dbUrl, clock } = existing);
  } else {
    dir = await mkdtemp(path.join(tmpdir(), 'js-server-e2e-'));
    cleanupDirs.add(dir);
    dbUrl = `file:${path.join(dir, 'phase2-e2e.db')}`;
    clock = makeClock();
  }
  const app = await buildApp({
    logger: false,
    databaseUrl: dbUrl,
    jwtSecret: TEST_JWT_SECRET,
    now: clock.now,
    seedGenerator: () => CHALLENGE_SEED,
    heartbeatIntervalMs: 40,
  });
  cleanupApps.add(app);
  return { app, dbUrl, dir, clock };
}

async function closeEnv(env: OpenedEnv): Promise<void> {
  cleanupApps.delete(env.app);
  await env.app.close();
}

interface ApiResult<T = unknown> {
  status: number;
  body: T;
}

async function call<T = unknown>(
  app: FastifyInstance,
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  options: { token?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  const response = await app.inject({
    method,
    url,
    headers: options.token ? { authorization: `Bearer ${options.token}` } : {},
    ...(options.body !== undefined ? { payload: options.body as object } : {}),
  });
  let body: unknown = null;
  if (response.body.length > 0) body = JSON.parse(response.body) as unknown;
  return { status: response.statusCode, body: body as T };
}

function apiError(body: unknown): { code: string; message: string; details?: unknown } {
  return ApiErrorResponseSchema.parse(body);
}

function buildingOf(state: PlayerStateResponse, type: BuildingState['buildingType']): BuildingState {
  const building = state.buildings.find((item) => item.buildingType === type);
  expect(building, `建筑 ${type} 应存在`).toBeDefined();
  return building as BuildingState;
}

function parseState(result: ApiResult): PlayerStateResponse {
  expect(result.status).toBe(200);
  return PlayerStateResponseSchema.parse(result.body);
}

function eventOf(state: PlayerStateResponse, type: CityEventState['eventType']): CityEventState {
  const event = state.events.find((item) => item.eventType === type);
  expect(event, `事件 ${type} 应存在`).toBeDefined();
  return event as CityEventState;
}

describe('Phase 2 核心闭环（真实 SQLite + /api/v1）', () => {
  it('游客建号 → 收菜 → 升级主殿 → 调阵 → 挑战 1-1 → 落库 → 余额不足 400 → 重启读档 → 扫荡/签到/事件', async () => {
    const env = await openEnv();
    const { app, clock } = env;

    /* ---------------- 0. 健康检查 / 拒未授权 / WAL 与外键 ---------------- */
    const health = await call<{ status: string; service: string }>(app, 'GET', '/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ status: 'ok', service: '@js/server' });

    const noAuth = await call(app, 'GET', '/api/v1/player/state');
    expect(noAuth.status).toBe(401);
    expect(apiError(noAuth.body).code).toBe('UNAUTHORIZED');

    const journalRow = await app.context.db.client.execute('PRAGMA journal_mode');
    expect(String(journalRow.rows[0]?.journal_mode).toLowerCase()).toBe('wal');
    const foreignKeysRow = await app.context.db.client.execute('PRAGMA foreign_keys');
    expect(Number(foreignKeysRow.rows[0]?.foreign_keys)).toBe(1);

    /* ---------------- 1. 游客建号 ---------------- */
    const guestResult = await call(app, 'POST', '/api/v1/auth/guest', { body: {} });
    expect(guestResult.status).toBe(201);
    const auth = AuthResponseSchema.parse(guestResult.body);
    expect(auth.tokenType).toBe('Bearer');
    expect(auth.user.isGuest).toBe(true);
    expect(auth.user.username).toMatch(/^guest_[0-9a-f]{16}$/);
    expect(auth.expiresAt).toBeGreaterThan(clock.now());
    const token = auth.token;

    const tampered = `${token.slice(0, -2)}xx`;
    const tamperedResult = await call(app, 'GET', '/api/v1/player/state', { token: tampered });
    expect(tamperedResult.status).toBe(401);
    expect(apiError(tamperedResult.body).code).toBe('UNAUTHORIZED');

    /* ---------------- 2. 初始状态：主角 + 2 引导武将 + 6 建筑 + 3 事件 ---------------- */
    const initial = parseState(await call(app, 'GET', '/api/v1/player/state', { token }));
    expect(initial.player).toMatchObject({
      id: auth.playerId,
      userId: auth.user.id,
      level: 1,
      exp: 0,
      copper: 1500,
      gold: 100,
      spirit: 100,
      stamina: 100,
      maxStamina: 120,
      friendship: 0,
      mainStageId: null,
      checkedInToday: false,
      checkinStreak: 0,
    });
    expect(initial.player.combatPower).toBeGreaterThan(0);
    expect(initial.heroes.map((hero) => hero.templateId).sort()).toEqual(
      ['hero_gen_67', 'hero_main', 'hero_gen_68'].sort(),
    );
    expect(initial.heroes.filter((hero) => hero.isMainHero)).toHaveLength(1);
    const mainHero = initial.heroes.find((hero) => hero.isMainHero);
    if (!mainHero) throw new Error('初始武将缺少主角');
    expect(initial.heroes.every((hero) => hero.level === 1 && hero.star === 1)).toBe(true);
    expect(initial.heroes.every((hero) => hero.stats.hp > 0 && hero.stats.atk > 0)).toBe(true);

    expect(initial.buildings).toHaveLength(6);
    expect(initial.buildings.every((building) => building.level === 1)).toBe(true);
    expect(initial.buildings.every((building) => building.isUpgrading === false)).toBe(true);
    expect(new Set(initial.buildings.map((building) => building.buildingType))).toEqual(
      new Set(['MAIN_HALL', 'BARRACKS', 'BANK', 'SPIRIT_SPRING', 'FORGE', 'RECRUIT_HALL']),
    );

    expect(initial.formation.map((slot) => slot.slot)).toEqual([0, 1, 3]);
    expect(new Set(initial.formation.map((slot) => slot.heroId))).toEqual(
      new Set(initial.heroes.map((hero) => hero.id)),
    );
    expect(initial.inventory).toEqual([]);
    expect(initial.campaign).toEqual([]);
    expect(initial.events).toHaveLength(3);
    expect(initial.events.every((event) => event.status === 'ACTIVE')).toBe(true);
    expect(new Set(initial.events.map((event) => event.eventType))).toEqual(
      new Set(['BEAST', 'TREASURE', 'ORE']),
    );
    expect(initial.techSpirit).toEqual({ techLevels: {}, starSpiritNodes: {} });
    const initialPower = initial.player.combatPower;

    /* ---------------- 3. 推进 1 小时，惰性结算体力与产量 ---------------- */
    clock.advance(HOUR);
    const afterHour = parseState(await call(app, 'GET', '/api/v1/player/state', { token }));
    // 5 分钟恢复 1 点：60 分钟 → +12 点（100→112），余数锚点对齐整点
    expect(afterHour.player.stamina).toBe(112);
    expect(afterHour.player.nextStaminaAt).toBe(clock.now() + 5 * 60 * 1000);
    expect(buildingOf(afterHour, 'MAIN_HALL').pendingProduction).toEqual({ copper: 120 });
    expect(buildingOf(afterHour, 'BANK').pendingProduction).toEqual({ copper: 300 });
    expect(buildingOf(afterHour, 'SPIRIT_SPRING').pendingProduction).toEqual({ spirit: 30 });

    /* ---------------- 4. 一键收菜 ---------------- */
    // P9.6: 钱庄(Lv.6)/灵泉(Lv.4) 随等级解锁；先升至 Lv.6 验证全建筑收菜闭环
    await app.context.db.client.execute({
      sql: 'UPDATE players SET level = 6 WHERE id = ?',
      args: [initial.player.id],
    });
    const collectResult = await call(app, 'POST', '/api/v1/capital/buildings/collect', {
      token,
      body: {},
    });
    expect(collectResult.status).toBe(200);
    const collected = BuildingCollectResponseSchema.parse(collectResult.body);
    expect(collected.resources).toMatchObject({ copper: 420, spirit: 30 });
    expect(collected.collected).toHaveLength(3);
    expect(new Set(collected.collected.map((item) => item.buildingType))).toEqual(
      new Set(['MAIN_HALL', 'BANK', 'SPIRIT_SPRING']),
    );
    expect(collected.collected.every((item) => item.periodEnd === clock.now())).toBe(true);
    expect(collected.playerState.player.copper).toBe(1920);
    expect(collected.playerState.player.spirit).toBe(130);
    expect(buildingOf(collected.playerState, 'BANK').pendingProduction).toEqual({});
    // 恢复 Lv.1 以继续后续新手闭环断言
    await app.context.db.client.execute({
      sql: 'UPDATE players SET level = 1 WHERE id = ?',
      args: [initial.player.id],
    });

    const collectAgainResult = await call(app, 'POST', '/api/v1/capital/buildings/collect', {
      token,
      body: {},
    });
    expect(collectAgainResult.status).toBe(200);
    const collectedAgain = BuildingCollectResponseSchema.parse(collectAgainResult.body);
    expect(Object.values(collectedAgain.resources).reduce((sum, amount) => sum + amount, 0)).toBe(0);
    expect(collectedAgain.playerState.player.copper).toBe(1920);

    /* ---------------- 5. 升级主殿 L2：扣费、升级中、等待完工惰性完成 ---------------- */
    const upgradeResult = await call(app, 'POST', '/api/v1/capital/buildings/MAIN_HALL/upgrade', {
      token,
      body: {},
    });
    expect(upgradeResult.status).toBe(200);
    const upgrade = BuildingUpgradeResponseSchema.parse(upgradeResult.body);
    expect(upgrade.cost).toEqual({ copper: 800, timeSec: 120, finishAt: clock.now() + 120_000 });
    expect(upgrade.building).toMatchObject({
      buildingType: 'MAIN_HALL',
      level: 1,
      isUpgrading: true,
      upgradeFinishAt: clock.now() + 120_000,
      nextUpgrade: { level: 2, copperCost: 800, timeSec: 120 },
    });
    expect(upgrade.playerState.player.copper).toBe(1120);

    const upgradingConflict = await call(app, 'POST', '/api/v1/capital/buildings/MAIN_HALL/upgrade', {
      token,
      body: {},
    });
    expect(upgradingConflict.status).toBe(409);
    expect(apiError(upgradingConflict.body).code).toBe('BUILDING_UPGRADING');
    const stillSame = parseState(await call(app, 'GET', '/api/v1/player/state', { token }));
    expect(stillSame.player.copper).toBe(1120);

    // 尚未到点：仍是 L1 升级中
    clock.advance(60_000);
    const midway = parseState(await call(app, 'GET', '/api/v1/player/state', { token }));
    expect(buildingOf(midway, 'MAIN_HALL')).toMatchObject({ level: 1, isUpgrading: true });

    // 到点自动完工：L2，铜钱不二次扣除
    clock.advance(60_000);
    const afterFinish = parseState(await call(app, 'GET', '/api/v1/player/state', { token }));
    expect(buildingOf(afterFinish, 'MAIN_HALL')).toMatchObject({
      level: 2,
      isUpgrading: false,
      upgradeFinishAt: null,
      productionPerHour: { copper: 240 },
      nextUpgrade: { level: 3, copperCost: 1160, timeSec: 162 },
    });
    expect(afterFinish.player.copper).toBe(1120);
    // 2 分钟不足以恢复下一点体力，仍为 112
    expect(afterFinish.player.stamina).toBe(112);

    /* ---------------- 6. 布阵：参数校验 + 业务校验 + 调阵 + 还原 ---------------- */
    const otherHero = afterFinish.heroes.find((hero) => !hero.isMainHero);
    if (!otherHero) throw new Error('缺少非主角武将');

    const badSlot = await call(app, 'PUT', '/api/v1/formation', {
      token,
      body: { formation: [{ slot: 9, heroId: mainHero.id }] },
    });
    expect(badSlot.status).toBe(400);
    expect(apiError(badSlot.body).code).toBe('VALIDATION_ERROR');

    const missingMain = await call(app, 'PUT', '/api/v1/formation', {
      token,
      body: { formation: [{ slot: 0, heroId: otherHero.id }] },
    });
    expect(missingMain.status).toBe(400);
    expect(apiError(missingMain.body).code).toBe('FORMATION_INVALID');

    const duplicateHero = await call(app, 'PUT', '/api/v1/formation', {
      token,
      body: {
        formation: [
          { slot: 0, heroId: mainHero.id },
          { slot: 1, heroId: mainHero.id },
        ],
      },
    });
    expect(duplicateHero.status).toBe(400);
    expect(apiError(duplicateHero.body).code).toBe('FORMATION_INVALID');

    const duplicateSlot = await call(app, 'PUT', '/api/v1/formation', {
      token,
      body: {
        formation: [
          { slot: 0, heroId: mainHero.id },
          { slot: 0, heroId: otherHero.id },
        ],
      },
    });
    expect(duplicateSlot.status).toBe(400);
    expect(apiError(duplicateSlot.body).code).toBe('FORMATION_INVALID');

    const foreignHero = await call(app, 'PUT', '/api/v1/formation', {
      token,
      body: {
        formation: [
          { slot: 0, heroId: mainHero.id },
          { slot: 1, heroId: '00000000-0000-4000-8000-000000000000' },
        ],
      },
    });
    expect(foreignHero.status).toBe(400);
    expect(apiError(foreignHero.body).code).toBe('HERO_NOT_OWNED');

    // 合法调阵：主将前移 slot0、副将在中路 slot4，2 人上阵
    const formationResult = await call(app, 'PUT', '/api/v1/formation', {
      token,
      body: {
        formation: [
          { slot: 0, heroId: mainHero.id },
          { slot: 4, heroId: otherHero.id },
        ],
      },
    });
    expect(formationResult.status).toBe(200);
    const formation = FormationUpdateResponseSchema.parse(formationResult.body);
    expect(formation.formation).toEqual([
      { slot: 0, heroId: mainHero.id },
      { slot: 4, heroId: otherHero.id },
    ]);
    expect(formation.combatPower).toBe(formation.playerState.player.combatPower);
    expect(formation.combatPower).toBeLessThan(initialPower);

    // 还原默认 3 人阵位，战力应回到初始值（主殿升级不影响部队属性）
    const restoreResult = await call(app, 'PUT', '/api/v1/formation', {
      token,
      body: { formation: initial.formation },
    });
    expect(restoreResult.status).toBe(200);
    const restored = FormationUpdateResponseSchema.parse(restoreResult.body);
    expect(restored.formation).toEqual(initial.formation);
    expect(restored.combatPower).toBe(initialPower);

    /* ---------------- 7. 挑战 1-1：确定性演算、首通+常规奖励、战报落库 ---------------- */
    const challengeResult = await call(app, 'POST', '/api/v1/campaign/challenge', {
      token,
      body: { stageId: 'stage_1_1' },
    });
    expect(challengeResult.status).toBe(200);
    const challenge = CampaignResultResponseSchema.parse(challengeResult.body);
    expect(challenge.battleReport).not.toBeNull();
    const report = challenge.battleReport;
    if (!report) throw new Error('挑战必须返回战报');
    expect(report.seed).toBe(CHALLENGE_SEED);
    expect(report.mode).toBe('PVE');
    expect(report.summary.winnerSide).toBe('PLAYER');
    expect(report.summary.stars).toBeGreaterThanOrEqual(1);
    expect(report.rounds.length).toBeGreaterThan(0);

    // 首通 450 + 常规 230 = 680 铜钱；经验 60；玄铁×3
    expect(challenge.rewards).toEqual(
      expect.arrayContaining([
        { type: 'COPPER', amount: 680 },
        { type: 'PLAYER_EXP', amount: 60 },
        { type: 'ITEM', itemId: 'item_mat_xuantie', amount: 3 },
      ]),
    );
    expect(challenge.replayId).toBeTruthy();
    expect(challenge.playerState.player).toMatchObject({
      copper: 1800,
      exp: 60,
      level: 1,
      stamina: 107,
      mainStageId: 'stage_1_1',
    });
    const iron = challenge.playerState.inventory.find((item) => item.itemId === 'item_mat_xuantie');
    expect(iron?.quantity).toBe(3);
    const progress = challenge.playerState.campaign.find((item) => item.stageId === 'stage_1_1');
    expect(progress).toMatchObject({
      stageId: 'stage_1_1',
      stars: report.summary.stars,
      clearedAt: clock.now(),
      dailyAttempts: 1,
      clears: 1,
    });

    // 战报回放：与挑战返回的 BattleReport 逐字段一致，且落库内容可解析
    const replayId = challenge.replayId;
    if (!replayId) throw new Error('挑战必须返回 replayId');
    const replayResult = await call(app, 'GET', `/api/v1/replays/${replayId}`, { token });
    expect(replayResult.status).toBe(200);
    const replay = ReplayResponseSchema.parse(replayResult.body);
    expect(replay).toMatchObject({
      id: replayId,
      playerId: auth.playerId,
      opponentId: 'stage_1_1',
      mode: 'PVE',
      stageId: 'stage_1_1',
      seed: CHALLENGE_SEED,
      won: true,
      createdAt: clock.now(),
    });
    expect(replay.report).toEqual(report);
    expect(replay.rewards).toEqual(challenge.rewards);

    // 他人战报不可读：404 REPLAY_NOT_FOUND；未登录 401
    const guest2Result = await call(app, 'POST', '/api/v1/auth/guest', { body: {} });
    expect(guest2Result.status).toBe(201);
    const guest2 = AuthResponseSchema.parse(guest2Result.body);
    const foreignReplay = await call(app, 'GET', `/api/v1/replays/${replayId}`, { token: guest2.token });
    expect(foreignReplay.status).toBe(404);
    expect(apiError(foreignReplay.body).code).toBe('REPLAY_NOT_FOUND');
    const noAuthReplay = await call(app, 'GET', `/api/v1/replays/${replayId}`);
    expect(noAuthReplay.status).toBe(401);

    // 未通关关卡锁定：stage_1_2 解锁条件为 stage_1_1，现在已解锁，换 stage_1_3 应锁定
    const lockedResult = await call(app, 'POST', '/api/v1/campaign/challenge', {
      token,
      body: { stageId: 'stage_1_3' },
    });
    expect(lockedResult.status).toBe(400);
    expect(apiError(lockedResult.body).code).toBe('STAGE_LOCKED');

    // 未通关不可扫荡
    const sweepLocked = await call(app, 'POST', '/api/v1/campaign/sweep', {
      token,
      body: { stageId: 'stage_1_2' },
    });
    expect(sweepLocked.status).toBe(400);
    expect(apiError(sweepLocked.body).code).toBe('STAGE_NOT_CLEARED');

    /* ---------------- 8. 余额不足：400 INSUFFICIENT_RESOURCES 且不扣费 ---------------- */
    const upgrade3Result = await call(app, 'POST', '/api/v1/capital/buildings/MAIN_HALL/upgrade', {
      token,
      body: { accelerate: true },
    });
    expect(upgrade3Result.status).toBe(200);
    const upgraded3 = BuildingUpgradeResponseSchema.parse(upgrade3Result.body);
    expect(upgraded3.cost).toEqual({ copper: 1160, timeSec: 162, finishAt: clock.now() });
    expect(upgraded3.building).toMatchObject({ buildingType: 'MAIN_HALL', level: 3, isUpgrading: false });
    expect(upgraded3.playerState.player.copper).toBe(640);

    const brokeResult = await call(app, 'POST', '/api/v1/capital/buildings/MAIN_HALL/upgrade', {
      token,
      body: { accelerate: true },
    });
    expect(brokeResult.status).toBe(400);
    const brokeError = apiError(brokeResult.body);
    expect(brokeError.code).toBe('INSUFFICIENT_RESOURCES');
    expect(brokeError.details).toMatchObject({ resource: 'copper', required: 1682, current: 640 });

    const afterBroke = parseState(await call(app, 'GET', '/api/v1/player/state', { token }));
    expect(afterBroke.player.copper).toBe(640);
    expect(buildingOf(afterBroke, 'MAIN_HALL')).toMatchObject({ level: 3, isUpgrading: false });
    expect(afterBroke.inventory.find((item) => item.itemId === 'item_mat_xuantie')?.quantity).toBe(3);

    /* ---------------- 9. 关闭并重启：同一 SQLite 文件读档持久化 ---------------- */
    await closeEnv(env);
    const restarted = await openEnv({ dir: env.dir, dbUrl: env.dbUrl, clock: env.clock });
    const app2 = restarted.app;

    const persisted = parseState(await call(app2, 'GET', '/api/v1/player/state', { token }));
    expect(persisted.player).toMatchObject({
      id: auth.playerId,
      copper: 640,
      exp: 60,
      level: 1,
      stamina: 107,
      mainStageId: 'stage_1_1',
      combatPower: challenge.playerState.player.combatPower,
    });
    expect(buildingOf(persisted, 'MAIN_HALL')).toMatchObject({ level: 3, isUpgrading: false });
    expect(persisted.formation).toEqual(initial.formation);
    expect(persisted.inventory.find((item) => item.itemId === 'item_mat_xuantie')?.quantity).toBe(3);
    expect(persisted.campaign).toEqual([
      {
        stageId: 'stage_1_1',
        stars: report.summary.stars,
        clearedAt: challenge.playerState.campaign[0]?.clearedAt,
        dailyAttempts: 1,
        clears: 1,
      },
    ]);

    const persistedReplayResult = await call(app2, 'GET', `/api/v1/replays/${replayId}`, { token });
    expect(persistedReplayResult.status).toBe(200);
    const persistedReplay = ReplayResponseSchema.parse(persistedReplayResult.body);
    expect(persistedReplay.report).toEqual(report);
    expect(persistedReplay.rewards).toEqual(challenge.rewards);

    /* ---------------- 10. 重启后扫荡：重复刷取不发首通、按次数合并奖励 ---------------- */
    const sweepResult = await call(app2, 'POST', '/api/v1/campaign/sweep', {
      token,
      body: { stageId: 'stage_1_1', count: 2 },
    });
    expect(sweepResult.status).toBe(200);
    const sweep = CampaignSweepResponseSchema.parse(sweepResult.body);
    expect(sweep.stageId).toBe('stage_1_1');
    expect(sweep.count).toBe(2);
    expect(sweep.rewards).toEqual(
      expect.arrayContaining([
        { type: 'COPPER', amount: 460 },
        { type: 'PLAYER_EXP', amount: 120 },
      ]),
    );
    expect(sweep.rewards.some((reward) => reward.type === 'ITEM')).toBe(false);
    // 640 + 230*2 = 1100；exp 60 + 60*2 = 180 → 按原版表 1→2 需 65、2→3 需 80，连升至 3 级余 35；体力 107 - 10 = 97
    expect(sweep.playerState.player).toMatchObject({ copper: 1100, level: 3, exp: 35, stamina: 97 });
    const sweptProgress = sweep.playerState.campaign.find((item) => item.stageId === 'stage_1_1');
    expect(sweptProgress).toMatchObject({ clears: 3, dailyAttempts: 3, stars: report.summary.stars });
    expect(sweptProgress?.clearedAt).toBe(persisted.campaign[0]?.clearedAt);
    expect(sweep.playerState.inventory.find((item) => item.itemId === 'item_mat_xuantie')?.quantity).toBe(3);

    // 重复挑战首通奖励不再发放：只发常规 230 铜钱 + 60 经验
    const replayChallengeResult = await call(app2, 'POST', '/api/v1/campaign/challenge', {
      token,
      body: { stageId: 'stage_1_1' },
    });
    expect(replayChallengeResult.status).toBe(200);
    const replayChallenge = CampaignResultResponseSchema.parse(replayChallengeResult.body);
    expect(replayChallenge.rewards).toEqual(
      expect.arrayContaining([
        { type: 'COPPER', amount: 230 },
        { type: 'PLAYER_EXP', amount: 60 },
      ]),
    );
    expect(replayChallenge.rewards.some((reward) => reward.type === 'ITEM')).toBe(false);
    expect(replayChallenge.playerState.inventory.find((item) => item.itemId === 'item_mat_xuantie')?.quantity).toBe(3);
    expect(replayChallenge.battleReport?.summary.winnerSide).toBe('PLAYER');
    const afterReplayChallenge = replayChallenge.playerState;
    const copperBeforeCheckin = afterReplayChallenge.player.copper;
    expect(copperBeforeCheckin).toBe(1330);

    /* ---------------- 11. 七日签到：首签、重复 409、跨日连签 ---------------- */
    await app2.context.db.client.execute({
      sql: 'UPDATE players SET level = 12 WHERE id = ?',
      args: [afterReplayChallenge.player.id],
    });
    const checkinResult = await call(app2, 'POST', '/api/v1/player/checkin', { token, body: {} });
    expect(checkinResult.status).toBe(200);
    const checkin = PlayerCheckinResponseSchema.parse(checkinResult.body);
    expect(checkin.day).toBe(1);
    expect(checkin.streak).toBe(1);
    expect(checkin.rewards.length).toBeGreaterThan(0);
    expect(checkin.playerState.player.checkedInToday).toBe(true);
    expect(checkin.playerState.player.lastCheckinDate).toBe('2026-01-15');
    expect(checkin.playerState.player.checkinStreak).toBe(1);
    const firstCheckinCopper = checkin.rewards
      .filter((reward) => reward.type === 'COPPER')
      .reduce((sum, reward) => sum + reward.amount, 0);
    expect(checkin.playerState.player.copper).toBe(copperBeforeCheckin + firstCheckinCopper);

    const checkinAgain = await call(app2, 'POST', '/api/v1/player/checkin', { token, body: {} });
    expect(checkinAgain.status).toBe(409);
    expect(apiError(checkinAgain.body).code).toBe('CONFLICT');

    /* ---------------- 12. 岛屿事件：直接领取、重复领取 409、跨日过期补刷 ---------------- */
    const treasure = eventOf(checkin.playerState, 'TREASURE');
    const copperBeforeTreasure = checkin.playerState.player.copper;
    const treasureResult = await call(
      app2,
      'POST',
      `/api/v1/capital/events/${treasure.id}/interact`,
      { token, body: {} },
    );
    expect(treasureResult.status).toBe(200);
    const treasureInteract = CityEventInteractResponseSchema.parse(treasureResult.body);
    expect(treasureInteract.event).toMatchObject({ id: treasure.id, status: 'COMPLETED', finishedAt: clock.now() });
    expect(treasureInteract.rewards.length).toBeGreaterThan(0);
    expect(treasureInteract.battleReport).toBeNull();
    expect(treasureInteract.replayId).toBeNull();
    expect(treasureInteract.playerState.player.copper).toBeGreaterThan(copperBeforeTreasure);

    const treasureAgain = await call(
      app2,
      'POST',
      `/api/v1/capital/events/${treasure.id}/interact`,
      { token, body: {} },
    );
    expect(treasureAgain.status).toBe(409);
    expect(apiError(treasureAgain.body).code).toBe('EVENT_ALREADY_CLAIMED');

    const missingEvent = await call(app2, 'POST', '/api/v1/capital/events/not-exist/interact', {
      token,
      body: {},
    });
    expect(missingEvent.status).toBe(404);
    expect(apiError(missingEvent.body).code).toBe('EVENT_NOT_FOUND');

    // 次日：签到连签 +1，旧事件过期（12h TTL），系统补足 3 个新 ACTIVE 事件
    clock.advance(24 * HOUR);
    const nextDay = parseState(await call(app2, 'GET', '/api/v1/player/state', { token }));
    expect(nextDay.player.checkedInToday).toBe(false);
    expect(nextDay.player.stamina).toBe(nextDay.player.maxStamina);
    expect(nextDay.events.filter((event) => event.status === 'ACTIVE')).toHaveLength(3);
    expect(nextDay.events.filter((event) => event.status === 'EXPIRED').length).toBeGreaterThanOrEqual(2);
    expect(nextDay.events.find((event) => event.id === treasure.id)?.status).toBe('COMPLETED');
    // 旧事件全部过期后，被领奖的 TREASURE 仍保持 COMPLETED（仅过期 ACTIVE 事件）
    expect(nextDay.events.find((event) => event.id === treasure.id)?.finishedAt).not.toBeNull();

    const checkinDay2Result = await call(app2, 'POST', '/api/v1/player/checkin', { token, body: {} });
    expect(checkinDay2Result.status).toBe(200);
    const checkinDay2 = PlayerCheckinResponseSchema.parse(checkinDay2Result.body);
    expect(checkinDay2.day).toBe(2);
    expect(checkinDay2.streak).toBe(2);
    expect(checkinDay2.playerState.player.lastCheckinDate).toBe('2026-01-16');
    expect(checkinDay2.playerState.player.lastStaminaAt).toBeLessThanOrEqual(clock.now());
    // 产出封顶 12 小时：隔 24 小时后，1 级银行铜钱产量按 12h 封顶 = 300 * 12 = 3600
    expect(buildingOf(checkinDay2.playerState, 'BANK').pendingProduction).toEqual({ copper: 3600 });
    expect(buildingOf(checkinDay2.playerState, 'SPIRIT_SPRING').pendingProduction).toEqual({ spirit: 360 });

    /* ---------------- 13. 跨用户隔离：游客 2 的空初始档独立持久化 ---------------- */
    const guest2State = parseState(await call(app2, 'GET', '/api/v1/player/state', { token: guest2.token }));
    expect(guest2State.player.id).toBe(guest2.playerId);
    expect(guest2State.player.id).not.toBe(auth.playerId);
    expect(guest2State.player.copper).toBe(1500);
    // 时间推进 25 小时后，第二名游客的粮草已自然恢复到上限。
    expect(guest2State.player.stamina).toBe(guest2State.player.maxStamina);
    expect(guest2State.campaign).toEqual([]);
  }, 60_000);
});
