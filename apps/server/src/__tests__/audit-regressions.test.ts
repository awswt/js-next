/**
 * Phase 2 独立审计回归：事件波次、产量分段、事务连接 PRAGMA、满体力只读、统一 4xx、表冻结。
 * 所有用例共享一个真实临时 SQLite 应用；每个用例使用独立游客账号，时间由测试时钟推进。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import {
  ApiErrorResponseSchema,
  AuthResponseSchema,
  BuildingCollectResponseSchema,
  BuildingUpgradeResponseSchema,
  CITY_EVENT_TTL_MS,
  CampaignResultResponseSchema,
  CityEventInteractResponseSchema,
  PlayerCheckinResponseSchema,
  PlayerStateResponseSchema,
  type AuthResponse,
  type PlayerStateResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { loadTables } from '../config/table-loader.js';
import { createDatabase } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import { players, playerFormations } from '../db/schema.js';
import { ensureSeedSchema, seedDemoPlayer } from '../db/seed.js';

const TEST_JWT_SECRET = 'phase2-audit-regression-secret-0123456789abcdef';
const BASE_TIME = Date.UTC(2026, 0, 20, 4, 0, 0);
const MINUTE = 60_000;
const HOUR = 3_600_000;
const CHALLENGE_SEED = 6;

interface Env {
  app: FastifyInstance;
  dir: string;
  clock: { now: () => number; advance: (ms: number) => void };
}

/** Drizzle 把驱动错误包在 cause 链中；沿链查找 SQLite 原始约束错误。 */
function errorChainMatches(error: unknown, pattern: RegExp): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current !== null && current !== undefined; depth += 1) {
    const candidate = current as { message?: unknown; cause?: unknown };
    if (typeof candidate.message === 'string' && pattern.test(candidate.message)) return true;
    current = candidate.cause;
  }
  return false;
}

let env: Env;

async function call<T = unknown>(
  app: FastifyInstance,
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  options: { token?: string; body?: unknown } = {},
): Promise<{ status: number; body: T }> {
  const response = await app.inject({
    method,
    url,
    headers: options.token ? { authorization: `Bearer ${options.token}` } : {},
    ...(options.body !== undefined ? { payload: options.body as object } : {}),
  });
  const body = response.body.length > 0 ? (JSON.parse(response.body) as unknown) : null;
  return { status: response.statusCode, body: body as T };
}

async function newGuest(): Promise<AuthResponse> {
  const result = await call(env.app, 'POST', '/api/v1/auth/guest', { body: {} });
  expect(result.status).toBe(201);
  return AuthResponseSchema.parse(result.body);
}

async function getState(token: string): Promise<PlayerStateResponse> {
  const result = await call(env.app, 'GET', '/api/v1/player/state', { token });
  expect(result.status).toBe(200);
  return PlayerStateResponseSchema.parse(result.body);
}

/** Windows 上原生 sqlite 句柄可能延后数秒才释放：用短间隔轮询代替长退避，超时则留给系统临时目录清理。 */
async function removeTempDir(dir: string, maxWaitMs = 20_000): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 0 });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const retryable = code === 'EBUSY' || code === 'EPERM' || code === 'ENOTEMPTY';
      if (!retryable || Date.now() >= deadline) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

beforeAll(async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'js-server-audit-'));
  let current = BASE_TIME;
  const clock = {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
  const app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(dir, 'audit.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    now: clock.now,
    seedGenerator: () => CHALLENGE_SEED,
    heartbeatIntervalMs: 100,
  });
  env = { app, dir, clock };
});

afterAll(async () => {
  try {
    await env.app.close();
  } finally {
    // Windows 上 libsql 原生句柄在 close() 返回后可能还需一个事件循环周期才释放。
    await new Promise((resolve) => setTimeout(resolve, 200));
    await removeTempDir(env.dir);
  }
}, 30_000);

describe('Phase 2 审计回归（真实 SQLite）', () => {
  it('事件按波次生成：完成单个事件后不立即补刷；整波到期后才开启下一波', async () => {
    const auth = await newGuest();
    const initial = await getState(auth.token);
    expect(initial.events).toHaveLength(3);
    expect(initial.events.every((event) => event.status === 'ACTIVE')).toBe(true);
    const firstWaveIds = new Set(initial.events.map((event) => event.id));

    const treasure = initial.events.find((event) => event.eventType === 'TREASURE');
    expect(treasure).toBeDefined();
    const interacted = await call(env.app, 'POST', `/api/v1/capital/events/${treasure!.id}/interact`, {
      token: auth.token,
      body: {},
    });
    expect(interacted.status).toBe(200);
    const parsed = CityEventInteractResponseSchema.parse(interacted.body);
    expect(parsed.event.status).toBe('COMPLETED');
    expect(parsed.rewards.length).toBeGreaterThan(0);
    // 关键回归：完成后同一事务内绝不补出新事件；仍只有首波的另外两个 ACTIVE。
    expect(parsed.playerState.events).toHaveLength(3);
    const activeAfterClaim = parsed.playerState.events.filter((event) => event.status === 'ACTIVE');
    expect(activeAfterClaim).toHaveLength(2);
    expect(activeAfterClaim.every((event) => firstWaveIds.has(event.id))).toBe(true);
    expect(new Set(parsed.playerState.events.map((event) => event.id))).toEqual(firstWaveIds);

    const repeat = await call(env.app, 'POST', `/api/v1/capital/events/${treasure!.id}/interact`, {
      token: auth.token,
      body: {},
    });
    expect(repeat.status).toBe(409);
    expect(ApiErrorResponseSchema.parse(repeat.body).code).toBe('EVENT_ALREADY_CLAIMED');

    // 越过整波 TTL：余下两个 ACTIVE 到期，才生成第二波（新 3 个 id）。
    env.clock.advance(CITY_EVENT_TTL_MS + 1);
    const refreshed = await getState(auth.token);
    expect(refreshed.events).toHaveLength(6);
    const secondWaveActive = refreshed.events.filter((event) => event.status === 'ACTIVE');
    expect(secondWaveActive).toHaveLength(3);
    expect(secondWaveActive.every((event) => !firstWaveIds.has(event.id))).toBe(true);
    const oldEvents = refreshed.events.filter((event) => firstWaveIds.has(event.id));
    expect(oldEvents.find((event) => event.id === treasure!.id)?.status).toBe('COMPLETED');
    expect(oldEvents.filter((event) => event.id !== treasure!.id).every((event) => event.status === 'EXPIRED')).toBe(true);
  });

  it('建筑产量分段：升级时结清旧等级待领产量；施工期间不产出；完工后仅按新等级×完工后时段结算', async () => {
    const auth = await newGuest();
    await env.app.context.db.client.execute({
      sql: 'UPDATE players SET level = 6 WHERE id = ?',
      args: [auth.playerId],
    });
    const start = await getState(auth.token);
    const mainStart = start.buildings.find((building) => building.buildingType === 'MAIN_HALL')!;
    expect(mainStart).toMatchObject({ level: 1, isUpgrading: false, lastCollectedAt: env.clock.now() });
    const t0 = env.clock.now();

    // 挂机 1 小时未领取，直接升级主殿 L1→L2（普通建造 120 秒）。
    env.clock.advance(HOUR);
    const upgradeAt = env.clock.now();
    const upgraded = await call(env.app, 'POST', '/api/v1/capital/buildings/MAIN_HALL/upgrade', {
      token: auth.token,
      body: {},
    });
    expect(upgraded.status).toBe(200);
    const upgradeBody = BuildingUpgradeResponseSchema.parse(upgraded.body);
    const finishAt = upgradeAt + 120_000;
    expect(upgradeBody.cost).toEqual({ copper: 800, timeSec: 120, finishAt });
    expect(upgradeBody.building).toMatchObject({
      level: 1,
      isUpgrading: true,
      upgradeFinishAt: finishAt,
    });
    // 施工刚开始（旧时段已结清，新等级尚未开始计产），待领产量为空。
    expect(upgradeBody.building.pendingProduction.copper ?? 0).toBe(0);
    // 旧等级 1 小时产量 120 已在升级时入账：1500 + 120 - 800 = 820。
    expect(upgradeBody.playerState.player.copper).toBe(820);
    const mainInPlayerState = upgradeBody.playerState.buildings.find((b) => b.buildingType === 'MAIN_HALL');
    expect(mainInPlayerState).toMatchObject({ lastCollectedAt: finishAt });
    expect(mainInPlayerState?.pendingProduction.copper ?? 0).toBe(0);

    // 施工期间单独领取主殿被拒绝；全量领取也不会动施工中的主殿。
    const collectUpgrading = await call(env.app, 'POST', '/api/v1/capital/buildings/collect', {
      token: auth.token,
      body: { buildingType: 'MAIN_HALL' },
    });
    expect(collectUpgrading.status).toBe(409);
    expect(ApiErrorResponseSchema.parse(collectUpgrading.body).code).toBe('BUILDING_UPGRADING');
    const collectAllWhileUpgrading = await call(env.app, 'POST', '/api/v1/capital/buildings/collect', {
      token: auth.token,
      body: {},
    });
    expect(collectAllWhileUpgrading.status).toBe(200);
    const skipped = BuildingCollectResponseSchema.parse(collectAllWhileUpgrading.body);
    expect(skipped.collected.some((item) => item.buildingType === 'MAIN_HALL')).toBe(false);

    // 再挂机 10 小时：主殿已于 finishAt 完工，L2 仅结算 [finishAt, now] 的 10h - 2min。
    env.clock.advance(10 * HOUR);
    const after = await getState(auth.token);
    const mainAfter = after.buildings.find((building) => building.buildingType === 'MAIN_HALL')!;
    expect(mainAfter).toMatchObject({
      level: 2,
      isUpgrading: false,
      upgradeFinishAt: null,
      productionPerHour: { copper: 240 },
      lastCollectedAt: finishAt,
    });
    const expectedOldPeriodCopper = Math.floor((240 * (10 * HOUR - 120_000)) / HOUR); // 2392
    expect(expectedOldPeriodCopper).toBe(2392);
    expect(mainAfter.pendingProduction.copper).toBe(expectedOldPeriodCopper);

    const collected = await call(env.app, 'POST', '/api/v1/capital/buildings/collect', {
      token: auth.token,
      body: { buildingType: 'MAIN_HALL' },
    });
    expect(collected.status).toBe(200);
    const collectedBody = BuildingCollectResponseSchema.parse(collected.body);
    expect(collectedBody.collected).toEqual([
      {
        buildingType: 'MAIN_HALL',
        resources: { copper: expectedOldPeriodCopper },
        periodStart: finishAt,
        periodEnd: env.clock.now(),
      },
    ]);
    expect(
      collectedBody.playerState.buildings.find((b) => b.buildingType === 'MAIN_HALL')?.pendingProduction.copper ?? 0,
    ).toBe(0);
    // 此前升级时自动落袋了旧时段 120，并在施工中全量领取到其他产出；主殿 L2 的 2392 完整入账。
    expect(collectedBody.resources.copper).toBe(expectedOldPeriodCopper);
    expect(collectedBody.playerState.player.copper).toBe(upgradeBody.playerState.player.copper + skipped.resources.copper! + expectedOldPeriodCopper);
    // 确保这次升级没有把初始时段按新等级回溯：若回溯，L2 从 t0 到 now 会是 2640。
    expect(collectedBody.resources.copper).not.toBe(2640);
    expect(t0).toBeLessThan(upgradeAt);
  });

  it('满体力 GET /state 不产生重复写库；从满体力消耗时重置恢复锚点', async () => {
    const auth = await newGuest();
    // 100→120 需要 20 次 × 5min = 100min；首次 GET 惰性恢复到上限（stamina 变化，允许写一次）。
    env.clock.advance(100 * MINUTE);
    const atCap = await getState(auth.token);
    expect(atCap.player.stamina).toBe(atCap.player.maxStamina);
    expect(atCap.player.nextStaminaAt).toBeNull();

    const before = await env.app.context.db.withTransaction((tx) =>
      createRepositories(tx).players.findById(auth.playerId),
    );
    expect(before?.stamina).toBe(120);

    env.clock.advance(5 * MINUTE);
    const stillCap = await getState(auth.token);
    expect(stillCap.player.stamina).toBe(120);
    expect(stillCap.player.nextStaminaAt).toBeNull();
    const after = await env.app.context.db.withTransaction((tx) =>
      createRepositories(tx).players.findById(auth.playerId),
    );
    // 纯读取：stamina / lastStaminaAt / updatedAt 都不应因满体力空转而改写。
    expect(after?.stamina).toBe(before?.stamina);
    expect(after?.lastStaminaAt).toBe(before?.lastStaminaAt);
    expect(after?.updatedAt).toBe(before?.updatedAt);

    // 从满体力挑战 1-1（消耗 5）：锚点重置为本次消耗时刻。
    env.clock.advance(5 * MINUTE);
    const spendAt = env.clock.now();
    const challenge = await call(env.app, 'POST', '/api/v1/campaign/challenge', {
      token: auth.token,
      body: { stageId: 'stage_1_1' },
    });
    expect(challenge.status).toBe(200);
    const result = CampaignResultResponseSchema.parse(challenge.body);
    expect(result.playerState.player).toMatchObject({ stamina: 115, lastStaminaAt: spendAt });
    const row = await env.app.context.db.withTransaction((tx) =>
      createRepositories(tx).players.findById(auth.playerId),
    );
    expect(row).toMatchObject({ stamina: 115, lastStaminaAt: spendAt });
  });

  it('事务连接始终启用 foreign_keys（并发串行队列）且外键违规被真实拦截', async () => {
    const db = env.app.context.db;
    const results = await Promise.all(
      Array.from({ length: 4 }, (_, index) =>
        db.withTransaction(async (tx) => {
          await new Promise((resolve) => setTimeout(resolve, 8 * (4 - index)));
          const row = await tx.get<{ foreign_keys: number }>(sql`PRAGMA foreign_keys`);
          return Number(row.foreign_keys);
        }),
      ),
    );
    expect(results).toEqual([1, 1, 1, 1]);

    const missingPlayerId = '00000000-0000-4000-8000-000000000000';
    const foreignKeyError = await db
      .withTransaction(async (tx) => {
        await tx.insert(playerFormations).values({ playerId: missingPlayerId, updatedAt: env.clock.now() });
      })
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(foreignKeyError).not.toBeNull();
    expect(errorChainMatches(foreignKeyError, /FOREIGN KEY|SQLITE_CONSTRAINT/i)).toBe(true);
    const orphan = await db.withTransaction((tx) =>
      tx.select().from(playerFormations).where(eq(playerFormations.playerId, missingPlayerId)),
    );
    expect(orphan).toHaveLength(0);
    // 事务队列在抛出外键错误后仍可继续工作。
    const surviving = await db.withTransaction(async (tx) => {
      const row = await tx.get<{ foreign_keys: number }>(sql`PRAGMA foreign_keys`);
      return Number(row.foreign_keys);
    });
    expect(surviving).toBe(1);
    // 引用完整性没有误伤真实玩家——上一用例创建的玩家仍可被读取。
    const anyPlayer = await db.withTransaction((tx) => tx.select().from(players).limit(1));
    expect(anyPlayer.length).toBeGreaterThan(0);
  });

  it('写事务持锁期间并发只读接口仍返回 200，不因单连接冲突抛 TRANSACTION_ACTIVE', async () => {
    const guest = await newGuest();
    let releaseTx: () => void = () => undefined;
    let markEntered: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseTx = resolve;
    });
    const entered = new Promise<void>((resolve) => {
      markEntered = resolve;
    });
    const txPromise = env.app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.players.findById(guest.playerId);
      markEntered();
      await gate;
      return 'tx-done';
    });
    await entered;
    try {
      const reads = await Promise.all(
        ['/api/v1/quests', '/api/v1/activity', '/api/v1/newbie-quests', '/api/v1/titles'].map((url) =>
          call(env.app, 'GET', url, { token: guest.token }),
        ),
      );
      expect(reads.map((result) => result.status)).toEqual([200, 200, 200, 200]);
    } finally {
      releaseTx();
      await expect(txPromise).resolves.toBe('tx-done');
    }
  });

  it('统一错误体：413 超限与 415 不支持的 Content-Type 不再落成 500', async () => {
    const tooLarge = await env.app.inject({
      method: 'POST',
      url: '/api/v1/auth/guest',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ padding: 'x'.repeat(600 * 1024) }),
    });
    expect(tooLarge.statusCode).toBe(413);
    const largeBody = ApiErrorResponseSchema.parse(JSON.parse(tooLarge.body));
    expect(largeBody.code).toBe('PAYLOAD_TOO_LARGE');

    const badType = await env.app.inject({
      method: 'POST',
      url: '/api/v1/auth/guest',
      headers: { 'content-type': 'application/x-unknown-phase2' },
      payload: 'x',
    });
    expect(badType.statusCode).toBe(415);
    const typeBody = ApiErrorResponseSchema.parse(JSON.parse(badType.body));
    expect(typeBody.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('配置表运行时只读：行与映射均不可篡改；格式非法时启动前直接拒绝', async () => {
    const tables = env.app.context.tables;
    expect(Object.isFrozen(tables)).toBe(true);
    expect(Object.isFrozen(tables.heroes)).toBe(true);
    expect(Object.isFrozen(tables.heroes[0])).toBe(true);
    // 只读 Map 视图不暴露 set/delete/clear；篡改配置只会抛错。
    expect((tables.heroesById as unknown as { set?: unknown }).set).toBeUndefined();
    expect((tables.heroesById as unknown as { delete?: unknown }).delete).toBeUndefined();
    expect((tables.heroesById as unknown as { clear?: unknown }).clear).toBeUndefined();
    expect(() => {
      (tables.heroes[0] as { name: string }).name = 'tampered';
    }).toThrow(TypeError);
    expect(tables.heroesById.get(tables.heroes[0]!.id)?.name).toBe(tables.heroes[0]!.name);

    const brokenDir = await mkdtemp(path.join(tmpdir(), 'js-server-bad-tables-'));
    try {
      await cp(tables.dir, brokenDir, { recursive: true });
      await writeFile(path.join(brokenDir, 'heroes.json'), '{ this is not valid json');
      await expect(loadTables({ tablesDir: brokenDir })).rejects.toThrow(/heroes\.json/);
      await expect(
        buildApp({
          logger: false,
          tablesDir: brokenDir,
          databaseUrl: `file:${path.join(brokenDir, 'never-created.db')}`,
          jwtSecret: TEST_JWT_SECRET,
        }),
      ).rejects.toThrow(/heroes\.json/);
    } finally {
      await removeTempDir(brokenDir, 5_000);
    }
  });

  it('db:seed 建表探测：兼容 drizzle-kit push 建表但无迁移日志的库，也支持空库自动迁移', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'js-seed-schema-'));
    let pushed: Awaited<ReturnType<typeof createDatabase>> | undefined;
    let fresh: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      const tables = env.app.context.tables;
      // 模拟 db:push：直接执行迁移 SQL 建齐 12 张表，但不写 drizzle 的 __drizzle_migrations 日志。
      const migrationsDir = fileURLToPath(new URL('../../drizzle', import.meta.url));
      const sqlFiles = (await readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort();
      expect(sqlFiles.length).toBeGreaterThan(0);
      pushed = await createDatabase({ dialect: 'sqlite', url: `file:${path.join(dir, 'pushed.db')}` });
      for (const file of sqlFiles) {
        const migrationSql = await readFile(path.join(migrationsDir, file), 'utf8');
        await pushed.client.executeMultiple(migrationSql.replaceAll('--> statement-breakpoint', ''));
      }
      // push 后没有迁移日志：不能再盲目 migrate（否则 CREATE TABLE already exists）。
      expect(await ensureSeedSchema(pushed)).toBe('existing');
      const pushedSeed = await seedDemoPlayer(pushed, tables, { now: env.clock.now() });
      expect(pushedSeed.created).toBe(true);
      expect(pushedSeed.username).toBe('demo_guest');

      // 全新空库：ensureSeedSchema 自动跑版本化迁移，随后可幂等 seed。
      fresh = await createDatabase({ dialect: 'sqlite', url: `file:${path.join(dir, 'fresh.db')}` });
      expect(await ensureSeedSchema(fresh)).toBe('migrated');
      expect(await ensureSeedSchema(fresh)).toBe('existing');
      const firstSeed = await seedDemoPlayer(fresh, tables, { now: env.clock.now() });
      const secondSeed = await seedDemoPlayer(fresh, tables, { now: env.clock.now() });
      expect(firstSeed.created).toBe(true);
      expect(secondSeed.created).toBe(false);
      expect(secondSeed.playerId).toBe(firstSeed.playerId);
    } finally {
      pushed?.close();
      fresh?.close();
      // 独立直连句柄在 Vitest worker 内的释放可能晚于用例生命周期：短等后交给系统临时目录回收。
      await removeTempDir(dir, 5_000);
    }
  }, 15_000);

  it('收菜保护：不足 1 单位时不清空余数进度，无产出建筑不写库', async () => {
    const auth = await newGuest();
    await env.app.context.db.client.execute({
      sql: 'UPDATE players SET level = 6 WHERE id = ?',
      args: [auth.playerId],
    });
    const initial = await getState(auth.token);
    const springStart = initial.buildings.find((b) => b.buildingType === 'SPIRIT_SPRING')!;
    const barracksStart = initial.buildings.find((b) => b.buildingType === 'BARRACKS')!;
    expect(springStart.productionPerHour).toEqual({ spirit: 30 }); // 1 点需 120 秒

    // 推进 60 秒（0.5 点灵气 < 1）：立即点收菜不应把灵泉 lastCollectedAt 推前。
    env.clock.advance(60_000);
    const earlyCollect = await call(env.app, 'POST', '/api/v1/capital/buildings/collect', {
      token: auth.token,
      body: {},
    });
    expect(earlyCollect.status).toBe(200);
    const earlyBody = BuildingCollectResponseSchema.parse(earlyCollect.body);
    expect(earlyBody.collected.some((item) => item.buildingType === 'SPIRIT_SPRING')).toBe(false);
    expect(earlyBody.collected.some((item) => item.buildingType === 'BARRACKS')).toBe(false);
    const springAfterEarly = earlyBody.playerState.buildings.find((b) => b.buildingType === 'SPIRIT_SPRING')!;
    const barracksAfterEarly = earlyBody.playerState.buildings.find((b) => b.buildingType === 'BARRACKS')!;
    expect(springAfterEarly.lastCollectedAt).toBe(springStart.lastCollectedAt);
    expect(barracksAfterEarly.lastCollectedAt).toBe(barracksStart.lastCollectedAt);

    // 再推进 60 秒（累计满 120 秒 = 1 点灵气）：应成功领到 1 点灵气。
    env.clock.advance(60_000);
    const fullCollect = await call(env.app, 'POST', '/api/v1/capital/buildings/collect', {
      token: auth.token,
      body: { buildingType: 'SPIRIT_SPRING' },
    });
    expect(fullCollect.status).toBe(200);
    const fullBody = BuildingCollectResponseSchema.parse(fullCollect.body);
    expect(fullBody.resources.spirit).toBe(1);
    expect(fullBody.collected).toHaveLength(1);
  });

  it('主线进度不倒退 + dailyAttempts 跨 UTC 自然日自动重置', async () => {
    const auth = await newGuest();

    // 依次通关 1-1 与 1-2
    const c1 = await call(env.app, 'POST', '/api/v1/campaign/challenge', {
      token: auth.token,
      body: { stageId: 'stage_1_1' },
    });
    expect(c1.status).toBe(200);
    const r1 = CampaignResultResponseSchema.parse(c1.body);
    expect(r1.battleReport?.summary.winnerSide).toBe('PLAYER');
    expect(r1.playerState.player.mainStageId).toBe('stage_1_1');

    const c2 = await call(env.app, 'POST', '/api/v1/campaign/challenge', {
      token: auth.token,
      body: { stageId: 'stage_1_2' },
    });
    expect(c2.status).toBe(200);
    const r2 = CampaignResultResponseSchema.parse(c2.body);
    expect(r2.battleReport?.summary.winnerSide).toBe('PLAYER');
    expect(r2.playerState.player.mainStageId).toBe('stage_1_2');

    // 回头重打 1-1：mainStageId 必须保持 stage_1_2，不得倒退。
    const replayOld = await call(env.app, 'POST', '/api/v1/campaign/challenge', {
      token: auth.token,
      body: { stageId: 'stage_1_1' },
    });
    expect(replayOld.status).toBe(200);
    const rOld = CampaignResultResponseSchema.parse(replayOld.body);
    expect(rOld.playerState.player.mainStageId).toBe('stage_1_2');
    expect(rOld.playerState.campaign.find((c) => c.stageId === 'stage_1_1')?.dailyAttempts).toBe(2);

    // 跨过 UTC 零点：GET /state 显示 dailyAttempts 归零，次日再挑战计数从 1 起算。
    env.clock.advance(24 * HOUR);
    const nextDay = await getState(auth.token);
    expect(nextDay.campaign.find((c) => c.stageId === 'stage_1_1')?.dailyAttempts).toBe(0);

    const nextDayChallenge = await call(env.app, 'POST', '/api/v1/campaign/challenge', {
      token: auth.token,
      body: { stageId: 'stage_1_1' },
    });
    expect(nextDayChallenge.status).toBe(200);
    const rNext = CampaignResultResponseSchema.parse(nextDayChallenge.body);
    expect(rNext.playerState.campaign.find((c) => c.stageId === 'stage_1_1')?.dailyAttempts).toBe(1);
  });

  it('事件历史裁剪：跨 5 个波次后 DB 与快照均受限于 9 条（3 ACTIVE + 最多 6 条历史）', async () => {
    const auth = await newGuest();
    for (let wave = 0; wave < 5; wave += 1) {
      env.clock.advance(CITY_EVENT_TTL_MS + 1);
      await getState(auth.token);
    }
    const finalState = await getState(auth.token);
    expect(finalState.events.filter((e) => e.status === 'ACTIVE')).toHaveLength(3);
    expect(finalState.events.length).toBeLessThanOrEqual(9);
  });

  it('安全加固：CORS 预检 204 与认证接口 429 限流生效', async () => {
    const preflight = await env.app.inject({
      method: 'OPTIONS',
      url: '/api/v1/player/state',
      headers: { origin: 'http://localhost:5173' },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('*');
    expect(preflight.headers['access-control-allow-methods']).toContain('POST');

    // 独立低阈值应用验证 /auth/* 429 限流与时间窗恢复
    const dir = await mkdtemp(path.join(tmpdir(), 'js-rate-limit-'));
    let now = BASE_TIME;
    const limitedApp = await buildApp({
      logger: false,
      databaseUrl: `file:${path.join(dir, 'rl.db')}`,
      jwtSecret: TEST_JWT_SECRET,
      now: () => now,
      authRateLimit: { max: 2, windowMs: 60_000 },
    });
    try {
      const a = await call(limitedApp, 'POST', '/api/v1/auth/guest', { body: {} });
      const b = await call(limitedApp, 'POST', '/api/v1/auth/guest', { body: {} });
      const c = await call(limitedApp, 'POST', '/api/v1/auth/guest', { body: {} });
      expect(a.status).toBe(201);
      expect(b.status).toBe(201);
      expect(c.status).toBe(429);
      expect(ApiErrorResponseSchema.parse(c.body).code).toBe('RATE_LIMITED');

      now += 60_001;
      const afterWindow = await call(limitedApp, 'POST', '/api/v1/auth/guest', { body: {} });
      expect(afterWindow.status).toBe(201);
    } finally {
      await limitedApp.close();
      await new Promise((resolve) => setTimeout(resolve, 150));
      await removeTempDir(dir, 5_000);
    }
  }, 15_000);

  it('主城功能建筑：返回当前与下级 effects（过滤 UNLOCK_FEATURE）且铁匠铺 EQUIP_ENHANCE_PCT 实际提升强化装备属性', async () => {
    const auth = await newGuest();
    const initial = await getState(auth.token);

    const barracks = initial.buildings.find((b) => b.buildingType === 'BARRACKS')!;
    const forge = initial.buildings.find((b) => b.buildingType === 'FORGE')!;
    const recruit = initial.buildings.find((b) => b.buildingType === 'RECRUIT_HALL')!;

    expect(barracks.effects).toEqual(
      expect.arrayContaining([
        { kind: 'ARMY_ATK_PCT', value: 15 },
        { kind: 'ARMY_DEF_PCT', value: 12 },
        { kind: 'ARMY_HP_PCT', value: 12 },
      ]),
    );
    expect(barracks.nextUpgrade?.effects).toEqual(
      expect.arrayContaining([
        { kind: 'ARMY_ATK_PCT', value: 20 },
        { kind: 'ARMY_DEF_PCT', value: 17 },
        { kind: 'ARMY_HP_PCT', value: 17 },
      ]),
    );

    expect(forge.effects).toEqual(
      expect.arrayContaining([
        { kind: 'EQUIP_ENHANCE_CAP', value: 2 },
        { kind: 'EQUIP_ENHANCE_PCT', value: 5 },
      ]),
    );
    expect(forge.nextUpgrade?.effects).toEqual(
      expect.arrayContaining([
        { kind: 'EQUIP_ENHANCE_CAP', value: 4 },
        { kind: 'EQUIP_ENHANCE_PCT', value: 10 },
      ]),
    );
    expect(forge.effects.some((e) => e.kind === 'UNLOCK_FEATURE')).toBe(false);
    expect(recruit.effects).toEqual([{ kind: 'RECRUIT_DISCOUNT_PCT', value: 3 }]);
    expect(recruit.nextUpgrade?.effects).toEqual([{ kind: 'RECRUIT_DISCOUNT_PCT', value: 6 }]);

    // 装备一把武器并强化到 +2，对比铁匠铺 Lv.1 与升级到 Lv.2 后主角攻击力与装备评分均提升
    await env.app.context.db.withTransaction((tx) =>
      createRepositories(tx).players.update(auth.playerId, { level: 8 }),
    );
    const equipListRes = await call(env.app, 'GET', '/api/v1/equipment', { token: auth.token });
    expect(equipListRes.status).toBe(200);
    const instances = (equipListRes.body as { instances: Array<{ id: string; slot: string; powerScore: number }> }).instances;
    const weapon = instances.find((item) => item.slot === 'WEAPON') ?? instances[0]!;
    const mainHero = initial.heroes.find((h) => h.isMainHero)!;

    await call(env.app, 'POST', '/api/v1/equipment/equip', {
      token: auth.token,
      body: { heroId: mainHero.id, equipmentId: weapon.id },
    });
    await call(env.app, 'POST', '/api/v1/equipment/enhance', {
      token: auth.token,
      body: { equipmentId: weapon.id },
    });
    await call(env.app, 'POST', '/api/v1/equipment/enhance', {
      token: auth.token,
      body: { equipmentId: weapon.id },
    });

    const beforeForgeUpgrade = await getState(auth.token);
    const heroBefore = beforeForgeUpgrade.heroes.find((h) => h.id === mainHero.id)!;
    const equipBefore = (
      (await call(env.app, 'GET', '/api/v1/equipment', { token: auth.token })).body as {
        instances: Array<{ id: string; powerScore: number }>;
      }
    ).instances.find((item) => item.id === weapon.id)!;

    // 挂机收菜补充铜钱后，升级主殿到 Lv.2（解锁其它建筑 Lv.2），再升级铁匠铺到 Lv.2（EQUIP_ENHANCE_PCT 5% -> 10%）
    env.clock.advance(10 * HOUR);
    await call(env.app, 'POST', '/api/v1/capital/buildings/collect', {
      token: auth.token,
      body: {},
    });
    const mainUp = await call(env.app, 'POST', '/api/v1/capital/buildings/MAIN_HALL/upgrade', {
      token: auth.token,
      body: {},
    });
    expect(mainUp.status).toBe(200);
    env.clock.advance(5 * 60_000);
    await getState(auth.token);

    const forgeUp = await call(env.app, 'POST', '/api/v1/capital/buildings/FORGE/upgrade', {
      token: auth.token,
      body: {},
    });
    expect(forgeUp.status).toBe(200);
    env.clock.advance(5 * 60_000);

    const afterForgeUpgrade = await getState(auth.token);
    const heroAfter = afterForgeUpgrade.heroes.find((h) => h.id === mainHero.id)!;
    const equipAfter = (
      (await call(env.app, 'GET', '/api/v1/equipment', { token: auth.token })).body as {
        instances: Array<{ id: string; powerScore: number }>;
      }
    ).instances.find((item) => item.id === weapon.id)!;

    expect(heroAfter.stats.atk).toBeGreaterThan(heroBefore.stats.atk);
    expect(equipAfter.powerScore).toBeGreaterThan(equipBefore.powerScore);
  }, 15_000);

  it('断签后签到展示与发奖档位由服务端权威给出：历史 streak 保留，有效 streak 归零且从第 1 天发奖', async () => {
    const auth = await newGuest();
    const brokenDate = new Date(env.clock.now() - 3 * 24 * HOUR).toISOString().slice(0, 10);
    await env.app.context.db.withTransaction((tx) =>
      createRepositories(tx).players.update(auth.playerId, {
        level: 12,
        checkinStreak: 6,
        lastCheckinDate: brokenDate,
      }),
    );

    const brokenState = await getState(auth.token);
    expect(brokenState.player).toMatchObject({
      checkedInToday: false,
      checkinStreak: 6,
      effectiveStreak: 0,
      nextCheckinDay: 1,
    });

    const checkinRes = await call(env.app, 'POST', '/api/v1/player/checkin', { token: auth.token, body: {} });
    expect(checkinRes.status).toBe(200);
    const checkin = PlayerCheckinResponseSchema.parse(checkinRes.body);
    expect(checkin).toMatchObject({ day: 1, streak: 1, effectiveStreak: 1, nextCheckinDay: 1 });
    expect(checkin.playerState.player).toMatchObject({
      checkedInToday: true,
      checkinStreak: 1,
      effectiveStreak: 1,
      nextCheckinDay: 1,
    });

    env.clock.advance(24 * HOUR);
    const nextDayState = await getState(auth.token);
    expect(nextDayState.player).toMatchObject({
      checkedInToday: false,
      effectiveStreak: 1,
      nextCheckinDay: 2,
    });
  }, 15_000);
});
