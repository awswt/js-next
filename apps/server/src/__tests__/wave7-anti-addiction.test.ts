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
  accumulateHeartbeatSeconds,
  evaluateAntiAddiction,
} from '@js/shared';
import { buildApp } from '../app.js';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import {
  Wave7AntiAddictionSeedSchema,
  commitHeartbeatCas,
  isAntiAddictionEnabled,
  postAntiAddictionHeartbeat,
  resolveAntiAddictionMode,
  resolveFcmUrlFromEnv,
} from '../services/wave7-anti-addiction.js';

const TEST_SECRET = 'wave7-anti-addiction-test-secret-0123456789';

interface SeedTexts {
  title: string;
  curfew: string;
  onlineHourFmt: string;
  fatigue: string;
  fallbackOneHourText: string;
  source914IsEmpty: boolean;
}

interface SeedRules {
  defaultEnabled: boolean;
  defaultMode: 'off' | 'standard' | 'minor';
  envEnabledVar: string;
  envModeVar: string;
  envFcmUrlVar: string;
  curfewStartSec: number;
  curfewEndSec: number;
  nonHolidayRemindSec: number;
  nonHolidayLockSec: number;
  holidayRemindStage1Sec: number;
  holidayRemindStage2Sec: number;
  holidayLockSec: number;
  maxHeartbeatDeltaSec: number;
  maxActiveSecondsCap: number;
  clientHeartbeatIntervalSec: number;
  holidayDates: string[];
}

interface SeedShape {
  version: number;
  adviceRows: Array<{ id: number; content: string }>;
  texts: SeedTexts;
  rules: SeedRules;
}

function loadSeed(): SeedShape {
  const candidates = [
    path.resolve(process.cwd(), '../../data/tables/seed/wave7-anti-addiction.json'),
    path.resolve(process.cwd(), 'data/tables/seed/wave7-anti-addiction.json'),
  ];
  for (const candidate of candidates) {
    try {
      return JSON.parse(readFileSync(candidate, 'utf8')) as SeedShape;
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

async function readDailyRow(h: Harness, dayKey = '2027-01-12'): Promise<Record<string, unknown>> {
  const res = await h.app.context.db.client.execute({
    sql: 'SELECT day_key, active_seconds, last_heartbeat_ms, last_remind_stage, locked, lock_code, lock_message FROM wave7_anti_addiction_daily WHERE player_id = ? AND day_key = ?',
    args: [h.playerId, dayKey],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new Error(`未找到 ${dayKey} 的防沉迷日记录`);
  return row;
}

/** 依据种子 rules/texts 用共享纯函数算出某一时刻的判定结果（测试内 CAS 直接调用时使用）。 */
function evalForTest(nowMs: number, activeSeconds: number, mode: 'standard' | 'minor' = 'standard') {
  return evaluateAntiAddiction({
    enabled: true,
    mode,
    nowMs,
    activeSeconds,
    lastRemindStage: 0,
    locked: false,
    lockCode: '',
    lockMessage: '',
    holidayDates: SEED.rules.holidayDates,
    rules: {
      curfewStartSec: SEED.rules.curfewStartSec,
      curfewEndSec: SEED.rules.curfewEndSec,
      nonHolidayRemindSec: SEED.rules.nonHolidayRemindSec,
      nonHolidayLockSec: SEED.rules.nonHolidayLockSec,
      holidayRemindStage1Sec: SEED.rules.holidayRemindStage1Sec,
      holidayRemindStage2Sec: SEED.rules.holidayRemindStage2Sec,
      holidayLockSec: SEED.rules.holidayLockSec,
      maxHeartbeatDeltaSec: SEED.rules.maxHeartbeatDeltaSec,
      maxActiveSecondsCap: SEED.rules.maxActiveSecondsCap,
    },
    texts: {
      title: SEED.texts.title,
      curfew: SEED.texts.curfew,
      onlineHourFmt: SEED.texts.onlineHourFmt,
      fatigue: SEED.texts.fatigue,
      fallbackOneHourText: SEED.texts.fallbackOneHourText,
    },
  });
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

  it('并发双发心跳（同一时刻两次请求）累计 delta 仅计一次', async () => {
    // ref: 审查 P2（心跳累计读改写无锁丢增量）→ 修复验收：并发/双发心跳只累计一次 delta
    // ref: PHASE-7-TASK-LIST.md L7841 首跳 activeSeconds=0；+20s 再跳 → 20（counted true）；种子 rules.maxHeartbeatDeltaSec=60 / clientHeartbeatIntervalSec=20
    process.env.ANTI_ADDICTION_ENABLED = 'true';
    const h = await openHarness();
    h.now.value = BASE_NOW;
    const first = await heartbeat(h);
    expect(first.activeSeconds).toBe(0);

    const T1 = BASE_NOW + 20_000;
    h.now.value = T1;
    const [ra, rb] = await Promise.all([heartbeat(h), heartbeat(h)]);
    // 两个响应里只有一次计入了 20s 增量，另一次 delta=0
    expect([ra.deltaSeconds, rb.deltaSeconds].sort((x, y) => x - y)).toEqual([0, 20]);
    expect([ra.counted, rb.counted].sort()).toEqual([false, true]);
    expect(ra.activeSeconds).toBe(20);
    expect(rb.activeSeconds).toBe(20);

    const persisted = await readDailyRow(h);
    expect(Number(persisted.active_seconds)).toBe(20);
    expect(Number(persisted.last_heartbeat_ms)).toBe(T1);

    const third = await heartbeat(h);
    expect(third.deltaSeconds).toBe(0);
    expect(third.counted).toBe(false);
    expect(third.activeSeconds).toBe(20);
  });

  it('心跳 CAS 重试：首次写回影响 0 行（被并发抢先）时重读重算并重试，最终库内恰为一次增量', async () => {
    // ref: 审查 P2 条件更新校验影响行数并重试/重算
    // ref: PHASE-7-TASK-LIST.md L7841 首跳 0、+20s → 20（仅计一次 20s 增量）
    process.env.ANTI_ADDICTION_ENABLED = 'true';
    const h = await openHarness();
    h.now.value = BASE_NOW;
    const created = await getStatus(h);
    expect(created.activeSeconds).toBe(0);
    expect(Number((await readDailyRow(h)).last_heartbeat_ms)).toBe(BASE_NOW);

    const baseCtx = h.app.context;
    let writeCalls = 0;
    const racingCtx: AppContext = {
      ...baseCtx,
      db: {
        ...baseCtx.db,
        withTransaction: <T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> =>
          baseCtx.db.withTransaction((realTx) => {
            const raw = realTx as unknown as {
              all?: (q: unknown) => Promise<unknown>;
              run?: (q: unknown) => Promise<unknown>;
              execute?: (q: unknown) => Promise<unknown>;
            };
            const proxyTx = {
              all: raw.all ? (q: unknown) => raw.all!.call(realTx, q) : undefined,
              run: raw.run
                ? (q: unknown) => {
                    writeCalls += 1;
                    // 第 1 次写回模拟被并发心跳抢先改写：条件更新影响 0 行且不落库
                    if (writeCalls === 1) {
                      return Promise.resolve({ rows: [], rowsAffected: 0, rowCount: 0, changes: 0 });
                    }
                    return raw.run!.call(realTx, q);
                  }
                : undefined,
              execute: raw.execute ? (q: unknown) => raw.execute!.call(realTx, q) : undefined,
            };
            return fn(proxyTx as unknown as DbExecutor);
          }),
      },
    };

    const T1 = BASE_NOW + 20_000;
    const res = await postAntiAddictionHeartbeat(racingCtx, h.playerId, T1);
    expect(res.counted).toBe(true);
    expect(res.deltaSeconds).toBe(20);
    expect(res.activeSeconds).toBe(20);
    // 第一次写回影响 0 行 → 重试第二次才真正落库
    expect(writeCalls).toBe(2);

    const persisted = await readDailyRow(h);
    expect(Number(persisted.active_seconds)).toBe(20);
    expect(Number(persisted.last_heartbeat_ms)).toBe(T1);
  });

  it('CAS 写回条件：基于过期快照的心跳不能覆盖并发已累加的记录，匹配当前版本才落库', async () => {
    // ref: 审查 P2 CAS WHERE 需匹配旧版本（last_heartbeat_ms / active_seconds 等行快照字段）
    // ref: PHASE-7-TASK-LIST.md L7841 首跳 0、+20s → 20；再过 +20s → 40
    process.env.ANTI_ADDICTION_ENABLED = 'true';
    const h = await openHarness();
    h.now.value = BASE_NOW;
    await heartbeat(h);
    const T1 = BASE_NOW + 20_000;
    h.now.value = T1;
    const real = await heartbeat(h);
    expect(real.activeSeconds).toBe(20);
    expect(real.counted).toBe(true);

    // 过期快照（active=0, last=BASE_NOW）+ 其推算结果，尝试以 T1 写回 → 必须被 CAS 拒绝
    const staleRow = {
      dayKey: '2027-01-12',
      activeSeconds: 0,
      lastHeartbeatMs: BASE_NOW,
      lastRemindStage: 0,
      locked: 0,
      lockCode: '',
      lockMessage: '',
    };
    const staleAcc = accumulateHeartbeatSeconds(
      staleRow.activeSeconds,
      staleRow.lastHeartbeatMs,
      T1,
      SEED.rules.maxHeartbeatDeltaSec,
      SEED.rules.maxActiveSecondsCap,
    );
    const staleEv = evalForTest(T1, staleAcc.nextActiveSeconds);
    const staleCommitted = await h.app.context.db.withTransaction((tx) =>
      commitHeartbeatCas(tx, {
        playerId: h.playerId,
        dayKey: '2027-01-12',
        expected: staleRow,
        acc: staleAcc,
        ev: staleEv,
        nowMs: T1,
      }),
    );
    expect(staleCommitted).toBe(false);
    const afterStale = await readDailyRow(h);
    expect(Number(afterStale.active_seconds)).toBe(20);
    expect(Number(afterStale.last_heartbeat_ms)).toBe(T1);

    // 匹配当前行版本（active=20, last=T1）的新快照可以落库：+20s → 40
    const T2 = T1 + 20_000;
    const freshRow = {
      dayKey: '2027-01-12',
      activeSeconds: 20,
      lastHeartbeatMs: T1,
      lastRemindStage: 0,
      locked: 0,
      lockCode: '',
      lockMessage: '',
    };
    const freshAcc = accumulateHeartbeatSeconds(
      freshRow.activeSeconds,
      freshRow.lastHeartbeatMs,
      T2,
      SEED.rules.maxHeartbeatDeltaSec,
      SEED.rules.maxActiveSecondsCap,
    );
    const freshEv = evalForTest(T2, freshAcc.nextActiveSeconds);
    const freshCommitted = await h.app.context.db.withTransaction((tx) =>
      commitHeartbeatCas(tx, {
        playerId: h.playerId,
        dayKey: '2027-01-12',
        expected: freshRow,
        acc: freshAcc,
        ev: freshEv,
        nowMs: T2,
      }),
    );
    expect(freshCommitted).toBe(true);
    const afterFresh = await readDailyRow(h);
    expect(Number(afterFresh.active_seconds)).toBe(40);
    expect(Number(afterFresh.last_heartbeat_ms)).toBe(T2);
  });
});

describe('T7-E74 防沉迷 seed 单一真源：环境变量名与默认值取自 seed.rules', () => {
  const CUSTOM_ENV_KEYS = [
    'ANTI_ADDICTION_TEST_ENABLED',
    'ANTI_ADDICTION_TEST_MODE',
    'ANTI_ADDICTION_TEST_FCM_URL',
    'ANTI_ADDICTION_ENABLED',
    'ANTI_ADDICTION_MODE',
    'ANTI_ADDICTION_FCM_URL',
  ] as const;
  const clearAll = () => {
    for (const key of CUSTOM_ENV_KEYS) delete process.env[key];
  };
  const customRules: SeedRules = {
    ...SEED.rules,
    defaultEnabled: false,
    defaultMode: 'standard',
    envEnabledVar: 'ANTI_ADDICTION_TEST_ENABLED',
    envModeVar: 'ANTI_ADDICTION_TEST_MODE',
    envFcmUrlVar: 'ANTI_ADDICTION_TEST_FCM_URL',
  };

  it('开关：未设变量回落 defaultEnabled；只读规则指定的变量名，硬编码名不再生效', () => {
    // ref: 任务书 L7373 默认关闭，仅 'true'/'1'（大小写不敏感）开启；审查 P2：默认值与变量名须由 seed.rules 驱动
    clearAll();
    try {
      expect(isAntiAddictionEnabled(customRules)).toBe(false);
      // 旧硬编码变量名不再影响自定义规则（单一真源）
      process.env.ANTI_ADDICTION_ENABLED = 'true';
      expect(isAntiAddictionEnabled(customRules)).toBe(false);
      process.env.ANTI_ADDICTION_TEST_ENABLED = '1';
      expect(isAntiAddictionEnabled(customRules)).toBe(true);
      process.env.ANTI_ADDICTION_TEST_ENABLED = ' TRUE ';
      expect(isAntiAddictionEnabled(customRules)).toBe(true);
      process.env.ANTI_ADDICTION_TEST_ENABLED = 'yes';
      expect(isAntiAddictionEnabled(customRules)).toBe(false);
      process.env.ANTI_ADDICTION_TEST_ENABLED = '0';
      expect(isAntiAddictionEnabled(customRules)).toBe(false);
      delete process.env.ANTI_ADDICTION_TEST_ENABLED;
      // 未设变量时回落种子 defaultEnabled
      expect(isAntiAddictionEnabled({ ...customRules, defaultEnabled: true })).toBe(true);
    } finally {
      clearAll();
    }
  });

  it('模式：未设变量回落 defaultMode；仅显式 minor 走宵禁，其余回落 standard', () => {
    // ref: 任务书 L7403 ANTI_ADDICTION_MODE 取 standard(默认) 或 minor；审查 P2：变量名与默认值须由 seed.rules 驱动
    clearAll();
    try {
      expect(resolveAntiAddictionMode(customRules)).toBe('standard');
      expect(resolveAntiAddictionMode({ ...customRules, defaultMode: 'minor' })).toBe('minor');
      process.env.ANTI_ADDICTION_MODE = 'minor';
      expect(resolveAntiAddictionMode(customRules)).toBe('standard');
      process.env.ANTI_ADDICTION_TEST_MODE = ' MINOR ';
      expect(resolveAntiAddictionMode(customRules)).toBe('minor');
      process.env.ANTI_ADDICTION_TEST_MODE = 'standard';
      expect(resolveAntiAddictionMode({ ...customRules, defaultMode: 'minor' })).toBe('standard');
      process.env.ANTI_ADDICTION_TEST_MODE = 'anything';
      expect(resolveAntiAddictionMode(customRules)).toBe('standard');
    } finally {
      clearAll();
    }
  });

  it('FCM 链接：只读规则指定变量名，仅 https:// 且长度 > 8 通过', () => {
    // ref: 任务书 L7411 仅以 https:// 开头且长度 > 8 才允许；L7388 ANTI_ADDICTION_FCM_URL 默认 ''
    clearAll();
    try {
      expect(resolveFcmUrlFromEnv(customRules)).toBe('');
      process.env.ANTI_ADDICTION_FCM_URL = 'https://hardcoded.example.com/fcm';
      expect(resolveFcmUrlFromEnv(customRules)).toBe('');
      process.env.ANTI_ADDICTION_TEST_FCM_URL = 'javascript:alert(1)';
      expect(resolveFcmUrlFromEnv(customRules)).toBe('');
      process.env.ANTI_ADDICTION_TEST_FCM_URL = 'http://fcm.example.com/anti-addiction';
      expect(resolveFcmUrlFromEnv(customRules)).toBe('');
      process.env.ANTI_ADDICTION_TEST_FCM_URL = 'https://';
      expect(resolveFcmUrlFromEnv(customRules)).toBe('');
      process.env.ANTI_ADDICTION_TEST_FCM_URL = '  https://fcm.example.com/anti-addiction  ';
      expect(resolveFcmUrlFromEnv(customRules)).toBe('https://fcm.example.com/anti-addiction');
    } finally {
      clearAll();
    }
  });
});

describe('T7-E74 防沉迷 seed 契约：texts.source914IsEmpty', () => {
  it('原版 914 为空标记为契约必填；标记 true 时 onlineHourFmt 模板必须含 {0} 占位符', () => {
    // ref: PHASE-7-TASK-LIST.md L7394（texts 914 为空，1h 提醒用非空 20004 模板代入 1，保留 fallbackOneHourText，写进种子备查）
    // ref: PHASE-7-TASK-LIST.md L7418 texts 契约含 source914IsEmpty: boolean
    expect(Wave7AntiAddictionSeedSchema.parse(SEED).texts.source914IsEmpty).toBe(true);

    const { source914IsEmpty: _source914IsEmpty, ...withoutFlag } = SEED.texts;
    expect(() => Wave7AntiAddictionSeedSchema.parse({ ...SEED, texts: withoutFlag })).toThrow();

    const badTemplate = { ...SEED.texts, onlineHourFmt: '您累计在线时间已满小时。' };
    expect(() => Wave7AntiAddictionSeedSchema.parse({ ...SEED, texts: badTemplate })).toThrow();

    // 反例对照：source914IsEmpty=false（不依赖该模板）时无占位符不报错
    const nonEmpty914 = Wave7AntiAddictionSeedSchema.parse({
      ...SEED,
      texts: { ...badTemplate, source914IsEmpty: false },
    });
    expect(nonEmpty914.texts.source914IsEmpty).toBe(false);
  });
});
