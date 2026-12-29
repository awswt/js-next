/**
 * T7-E74 防沉迷服务端验收测试。
 *
 * ref: PHASE-7-TASK-LIST.md §八 T7-E74 §8 服务端测试清单（关闭态零副作用 / 开启态心跳上限 60s/次 / 1h 提醒与 1.5h 疲劳锁持久化 / 宵禁 / fcmUrl 链接校验）
 * ref: data/tables/seed/wave7-anti-addiction.json texts 与 rules 原文
 * ref: 原版 texts 21660（宵禁 22:00~次日 08:00）、texts 20004（在线满 {0} 小时）、texts 20005（疲劳 50%）
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AntiAddictionHeartbeatResponseSchema,
  AntiAddictionStatusResponseSchema,
  AuthResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';

const TEST_SECRET = 'wave7-anti-addiction-test-secret-0123456789';

interface SeedTexts {
  curfew: string;
  onlineHourFmt: string;
  fatigue: string;
  fallbackOneHourText: string;
}

function loadSeed(): { texts: SeedTexts } {
  const candidates = [
    path.resolve(process.cwd(), '../../data/tables/seed/wave7-anti-addiction.json'),
    path.resolve(process.cwd(), 'data/tables/seed/wave7-anti-addiction.json'),
  ];
  for (const candidate of candidates) {
    try {
      return JSON.parse(readFileSync(candidate, 'utf8')) as { texts: SeedTexts };
    } catch {
      // 尝试下一个候选路径
    }
  }
  throw new Error('未找到 data/tables/seed/wave7-anti-addiction.json');
}
const SEED = loadSeed();

/** UTC+8 2027-01-12（周二，工作日）11:00:00。 */
const BASE_NOW = Date.UTC(2027, 0, 12, 3, 0, 0);
/** UTC+8 2027-01-12 22:00:00（宵禁开始）。 */
const CURFEW_START = Date.UTC(2027, 0, 12, 14, 0, 0);
/** UTC+8 2027-01-13 08:00:00（宵禁结束 / 次日）。 */
const CURFEW_END = Date.UTC(2027, 0, 13, 0, 0, 0);
/** UTC+8 2027-01-13 00:00:10（跨日后）。 */
const NEXT_DAY_AFTER_MIDNIGHT = Date.UTC(2027, 0, 12, 16, 0, 10);

const ENV_KEYS = [
  'ANTI_ADDICTION_ENABLED',
  'ANTI_ADDICTION_MODE',
  'ANTI_ADDICTION_FCM_URL',
] as const;
const previousEnv = new Map<string, string | undefined>();

beforeAll(() => {
  for (const key of ENV_KEYS) previousEnv.set(key, process.env[key]);
});
beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
});
afterAll(() => {
  for (const key of ENV_KEYS) {
    const previous = previousEnv.get(key);
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
});

const apps = new Set<FastifyInstance>();

interface Harness {
  app: FastifyInstance;
  playerId: string;
  headers: Record<string, string>;
  now: { value: number };
}

async function openHarness(): Promise<Harness> {
  const now = { value: BASE_NOW };
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => now.value,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return {
    app,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
    now,
  };
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

async function getStatus(h: Harness) {
  const res = await h.app.inject({
    method: 'GET',
    url: '/api/v1/anti-addiction/status',
    headers: h.headers,
  });
  expect(res.statusCode, res.body).toBe(200);
  return AntiAddictionStatusResponseSchema.parse(res.json());
}

async function heartbeat(h: Harness) {
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/v1/anti-addiction/heartbeat',
    headers: h.headers,
    payload: {},
  });
  expect(res.statusCode, res.body).toBe(200);
  return AntiAddictionHeartbeatResponseSchema.parse(res.json());
}

async function exec(h: Harness, sqlText: string, args: Array<string | number | null> = []): Promise<void> {
  await h.app.context.db.client.execute({ sql: sqlText, args });
}

async function scalar(
  h: Harness,
  sqlText: string,
  args: Array<string | number | null> = [],
): Promise<number> {
  const res = await h.app.context.db.client.execute({ sql: sqlText, args });
  return Number(Object.values((res.rows[0] ?? {}) as Record<string, unknown>)[0] ?? 0);
}

describe('T7-E74 防沉迷服务端', () => {
  it('默认关闭：零建表、零写入、零锁定，心跳不计时，未鉴权拒绝', async () => {
    // ref: 任务卡 §1 铁律 ANTI_ADDICTION_ENABLED 默认关闭零副作用（不写任何行、不建表）
    const h = await openHarness();

    const status = await getStatus(h);
    expect(status.enabled).toBe(false);
    expect(status.mode).toBe('off');
    expect(status.locked).toBe(false);
    expect(status.lockCode).toBeNull();
    expect(status.lockMessage).toBeNull();
    expect(status.activeSeconds).toBe(0);
    expect(status.lastRemindStage).toBe(0);
    expect(status.remindDue).toBe(false);
    expect(status.remindText).toBeNull();
    expect(status.adviceLines).toEqual([]);
    expect(status.fcmUrl).toBe('');
    expect(status.serverTimeMs).toBe(BASE_NOW);
    expect(status.dayKey).toBe('2027-01-12');

    for (let i = 0; i < 10; i += 1) {
      h.now.value += 30_000;
      const hb = await heartbeat(h);
      expect(hb.enabled).toBe(false);
      expect(hb.mode).toBe('off');
      expect(hb.counted).toBe(false);
      expect(hb.deltaSeconds).toBe(0);
      expect(hb.activeSeconds).toBe(0);
      expect(hb.locked).toBe(false);
      expect(hb.lockCode).toBeNull();
    }

    // ref: 任务卡 §3 ensureWave7AntiAddictionSchema 仅在开关开启时调用
    const tableCount = await scalar(
      h,
      "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='wave7_anti_addiction_daily'",
    );
    expect(tableCount).toBe(0);

    const unauth = await h.app.inject({ method: 'GET', url: '/api/v1/anti-addiction/status' });
    expect(unauth.statusCode).toBe(401);
    const unauthHb = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anti-addiction/heartbeat',
      payload: {},
    });
    expect(unauthHb.statusCode).toBe(401);

    // 非 'true' 的开关值同样视为关闭（默认安全）
    process.env.ANTI_ADDICTION_ENABLED = 'yes';
    const stillOff = await getStatus(h);
    expect(stillOff.enabled).toBe(false);
    expect(stillOff.mode).toBe('off');
    expect(stillOff.activeSeconds).toBe(0);
    expect(stillOff.remindDue).toBe(false);
  });

  it('开启态：首心跳不偷加时间、增量按 60s/次上限钳制、跨 UTC+8 日切换独立行', async () => {
    // ref: 种子 rules.maxHeartbeatDeltaSec=60 / clientHeartbeatIntervalSec=20
    process.env.ANTI_ADDICTION_ENABLED = 'true';
    const h = await openHarness();
    h.now.value = BASE_NOW;

    const first = await heartbeat(h);
    expect(first.enabled).toBe(true);
    expect(first.mode).toBe('standard');
    // ref: 种子 rules.defaultMode='standard'
    expect(first.dayKey).toBe('2027-01-12');
    expect(first.isHoliday).toBe(false);
    expect(first.deltaSeconds).toBe(0);
    expect(first.counted).toBe(false);
    expect(first.activeSeconds).toBe(0);

    h.now.value += 20_000;
    const second = await heartbeat(h);
    expect(second.deltaSeconds).toBe(20);
    expect(second.counted).toBe(true);
    expect(second.activeSeconds).toBe(20);

    // 10 分钟间隔只并入 60 秒上限
    h.now.value += 600_000;
    const clamped = await heartbeat(h);
    expect(clamped.deltaSeconds).toBe(60);
    expect(clamped.counted).toBe(true);
    expect(clamped.activeSeconds).toBe(80);

    // 时钟回拨 5 秒不扣不回退
    h.now.value -= 5_000;
    const rollback = await heartbeat(h);
    expect(rollback.deltaSeconds).toBe(0);
    expect(rollback.counted).toBe(false);
    expect(rollback.activeSeconds).toBe(80);

    // 跨到 UTC+8 次日 00:00:10：新行首心跳不继承前日秒数
    h.now.value = NEXT_DAY_AFTER_MIDNIGHT;
    const newDay = await heartbeat(h);
    expect(newDay.dayKey).toBe('2027-01-13');
    expect(newDay.deltaSeconds).toBe(0);
    expect(newDay.activeSeconds).toBe(0);

    h.now.value += 20_000;
    const newDaySecond = await heartbeat(h);
    expect(newDaySecond.dayKey).toBe('2027-01-13');
    expect(newDaySecond.deltaSeconds).toBe(20);
    expect(newDaySecond.activeSeconds).toBe(20);

    const rowCount = await scalar(
      h,
      'SELECT COUNT(*) FROM wave7_anti_addiction_daily WHERE player_id = ?',
      [h.playerId],
    );
    expect(rowCount).toBe(2);
    const oldDaySeconds = await scalar(
      h,
      'SELECT active_seconds FROM wave7_anti_addiction_daily WHERE player_id = ? AND day_key = ?',
      [h.playerId, '2027-01-12'],
    );
    expect(oldDaySeconds).toBe(80);
    const newDaySeconds = await scalar(
      h,
      'SELECT active_seconds FROM wave7_anti_addiction_daily WHERE player_id = ? AND day_key = ?',
      [h.playerId, '2027-01-13'],
    );
    expect(newDaySeconds).toBe(20);
  });

  it('工作日：满 1h 提醒且同档不重复、满 1.5h 疲劳锁持久化（重新登录仍在锁）', async () => {
    // ref: 种子 rules.nonHolidayRemindSec=3600 / nonHolidayLockSec=5400；texts.onlineHourFmt（texts 20004）与 texts.fatigue（texts 20005）
    process.env.ANTI_ADDICTION_ENABLED = 'true';
    const h = await openHarness();
    h.now.value = BASE_NOW;
    await heartbeat(h); // 建行

    // 直接设置行内累计到 3580，让下一次 20 秒心跳恰好跨过 3600
    await exec(
      h,
      'UPDATE wave7_anti_addiction_daily SET active_seconds = ?, last_heartbeat_ms = ? WHERE player_id = ? AND day_key = ?',
      [3_580, BASE_NOW, h.playerId, '2027-01-12'],
    );
    h.now.value = BASE_NOW + 20_000;
    const remind = await heartbeat(h);
    expect(remind.activeSeconds).toBe(3_600);
    expect(remind.remindDue).toBe(true);
    expect(remind.remindText).toBe(SEED.texts.onlineHourFmt.replace('{0}', '1'));
    expect(remind.locked).toBe(false);
    expect(remind.lockCode).toBeNull();
    expect(remind.lastRemindStage).toBe(1);

    // 同档再次心跳不重复弹提醒
    h.now.value += 20_000;
    const afterRemind = await heartbeat(h);
    expect(afterRemind.activeSeconds).toBe(3_620);
    expect(afterRemind.remindDue).toBe(false);
    expect(afterRemind.remindText).toBeNull();
    expect(afterRemind.locked).toBe(false);

    // 推到 5380，下一次 20 秒心跳到达 5400 触发疲劳锁
    await exec(
      h,
      'UPDATE wave7_anti_addiction_daily SET active_seconds = ?, last_heartbeat_ms = ? WHERE player_id = ? AND day_key = ?',
      [5_380, h.now.value, h.playerId, '2027-01-12'],
    );
    h.now.value += 20_000;
    const locked = await heartbeat(h);
    expect(locked.activeSeconds).toBe(5_400);
    expect(locked.locked).toBe(true);
    expect(locked.lockCode).toBe('DAILY_LIMIT');
    expect(locked.lockMessage).toBe(SEED.texts.fatigue);
    expect(locked.lastRemindStage).toBe(2);
    expect(locked.remindDue).toBe(false);
    expect(locked.adviceLines).toHaveLength(4);

    // 重新登录（仅 GET status，无心跳）仍在锁
    const status = await getStatus(h);
    expect(status.locked).toBe(true);
    expect(status.lockCode).toBe('DAILY_LIMIT');
    expect(status.lockMessage).toBe(SEED.texts.fatigue);
    expect(status.activeSeconds).toBe(5_400);

    // 继续心跳仍锁定且秒数继续累计
    h.now.value += 30_000;
    const stillLocked = await heartbeat(h);
    expect(stillLocked.locked).toBe(true);
    expect(stillLocked.lockCode).toBe('DAILY_LIMIT');
    expect(stillLocked.activeSeconds).toBe(5_430);

    const rowLocked = await scalar(
      h,
      'SELECT locked FROM wave7_anti_addiction_daily WHERE player_id = ? AND day_key = ?',
      [h.playerId, '2027-01-12'],
    );
    expect(rowLocked).toBe(1);
  });

  it('minor 模式：22:00 进入宵禁锁定、跨日 08:00 自动解除且前日 DAILY_LIMIT 不遗留', async () => {
    // ref: 原版 texts 21660 宵禁 22:00~次日 08:00；种子 rules.curfewStartSec=79200 / curfewEndSec=28800
    process.env.ANTI_ADDICTION_ENABLED = 'true';
    process.env.ANTI_ADDICTION_MODE = 'minor';
    const h = await openHarness();

    // 白天 11:00 不锁
    h.now.value = BASE_NOW;
    const daytime = await heartbeat(h);
    expect(daytime.mode).toBe('minor');
    expect(daytime.locked).toBe(false);
    expect(daytime.lockCode).toBeNull();

    // 22:00 进入宵禁
    h.now.value = CURFEW_START;
    const curfew = await heartbeat(h);
    expect(curfew.mode).toBe('minor');
    expect(curfew.locked).toBe(true);
    expect(curfew.lockCode).toBe('CURFEW');
    expect(curfew.lockMessage).toBe(SEED.texts.curfew);

    // 午夜 00:00 仍在宵禁
    h.now.value = Date.UTC(2027, 0, 12, 16, 0, 0);
    const midnight = await getStatus(h);
    expect(midnight.dayKey).toBe('2027-01-13');
    expect(midnight.locked).toBe(true);
    expect(midnight.lockCode).toBe('CURFEW');

    // 次日 08:00 整点自动解除
    h.now.value = CURFEW_END;
    const morning = await heartbeat(h);
    expect(morning.dayKey).toBe('2027-01-13');
    expect(morning.locked).toBe(false);
    expect(morning.lockCode).toBeNull();
    expect(morning.lockMessage).toBeNull();
    expect(morning.remindDue).toBe(false);
    expect(morning.lastRemindStage).toBe(0);

    h.now.value += 20_000;
    const morningNext = await heartbeat(h);
    // 00:00 宵禁期 GET 已建次日行（last_heartbeat_ms=00:00）；08:00 心跳按 60s 上限并入，再 20s 后累计 80
    // ref: 种子 rules.maxHeartbeatDeltaSec=60
    expect(morning.activeSeconds).toBe(60);
    expect(morningNext.activeSeconds).toBe(80);
    expect(morningNext.locked).toBe(false);

    // 当日已落库 DAILY_LIMIT 时，离开宵禁窗口不会误解疲劳锁（重新心跳仍保持锁定）
    await exec(
      h,
      'UPDATE wave7_anti_addiction_daily SET active_seconds = ?, locked = ?, lock_code = ?, lock_message = ? WHERE player_id = ? AND day_key = ?',
      [5_400, 1, 'DAILY_LIMIT', SEED.texts.fatigue, h.playerId, '2027-01-13'],
    );
    h.now.value += 20_000;
    const nextDayAfterLock = await heartbeat(h);
    expect(nextDayAfterLock.locked).toBe(true);
    expect(nextDayAfterLock.lockCode).toBe('DAILY_LIMIT');
    expect(nextDayAfterLock.lockMessage).toBe(SEED.texts.fatigue);
  });

  it('fcmUrl 仅接受 https 链接，非法/危险协议一律清空', async () => {
    // ref: 任务卡 §3 resolveFcmUrlFromEnv 链接白名单（仅 https，其余返回 ''）
    process.env.ANTI_ADDICTION_ENABLED = 'true';
    const h = await openHarness();

    process.env.ANTI_ADDICTION_FCM_URL = 'javascript:alert(1)';
    expect((await getStatus(h)).fcmUrl).toBe('');

    process.env.ANTI_ADDICTION_FCM_URL = 'http://fcm.example.com/anti-addiction';
    expect((await getStatus(h)).fcmUrl).toBe('');

    process.env.ANTI_ADDICTION_FCM_URL = 'https://fcm.example.com/anti-addiction';
    expect((await getStatus(h)).fcmUrl).toBe('https://fcm.example.com/anti-addiction');

    process.env.ANTI_ADDICTION_FCM_URL = 'not a url';
    expect((await getStatus(h)).fcmUrl).toBe('');

    delete process.env.ANTI_ADDICTION_FCM_URL;
    expect((await getStatus(h)).fcmUrl).toBe('');
  });
});
