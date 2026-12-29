/**
 * T7-E74 防沉迷服务端（逐字对齐 PHASE-7-TASK-LIST.md §八 T7-E74 §5）。
 *
 * ref: PHASE-7-TASK-LIST.md §八 T7-E74 §5 Service 精确规格（L7764-7793）
 * ref: data/tables/seed/wave7-anti-addiction.json texts/rules/adviceRows 原文
 * ref: 原版 texts 21660（宵禁 22:00 到次日 8:00）/ 20004（在线满 {0} 小时）/ 20005（疲劳 50%）
 */
import { z } from 'zod';
import { sql, type SQL } from 'drizzle-orm';
import {
  accumulateHeartbeatSeconds,
  antiAddictionDayKeyUtc8,
  evaluateAntiAddiction,
  AntiAddictionHeartbeatResponseSchema,
  AntiAddictionStatusResponseSchema,
  type AntiAddictionHeartbeatResponse,
  type AntiAddictionRuleSet,
  type AntiAddictionRuntimeMode,
  type AntiAddictionStatusResponse,
  type AntiAddictionTextSet,
} from '@js/shared';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import { ensureWave7AntiAddictionSchema } from '../db/wave7-anti-addiction.schema.js';
import { appError } from '../lib/errors.js';
import { loadWave7Seed } from './wave7-seeds.js';

export const ANTI_ADDICTION_SEED_FILE = 'wave7-anti-addiction.json';

const Wave7AntiAddictionSeedSchema = z.object({
  version: z.number().int().positive(),
  sourceNote: z.string().optional(),
  adviceRows: z.array(z.object({ id: z.number().int(), content: z.string() })),
  texts: z.object({
    title: z.string(),
    curfew: z.string(),
    onlineHourFmt: z.string(),
    fatigue: z.string(),
    fallbackOneHourText: z.string(),
    source914IsEmpty: z.boolean().optional(),
  }),
  rules: z.object({
    defaultEnabled: z.boolean(),
    defaultMode: z.enum(['off', 'standard', 'minor']),
    envEnabledVar: z.string(),
    envModeVar: z.string(),
    envFcmUrlVar: z.string(),
    curfewStartSec: z.number().int().nonnegative(),
    curfewEndSec: z.number().int().nonnegative(),
    nonHolidayRemindSec: z.number().int().nonnegative(),
    nonHolidayLockSec: z.number().int().nonnegative(),
    holidayRemindStage1Sec: z.number().int().nonnegative(),
    holidayRemindStage2Sec: z.number().int().nonnegative(),
    holidayLockSec: z.number().int().nonnegative(),
    maxHeartbeatDeltaSec: z.number().int().positive(),
    maxActiveSecondsCap: z.number().int().positive(),
    clientHeartbeatIntervalSec: z.number().int().positive(),
    holidayDates: z.array(z.string()),
  }),
});

export type Wave7AntiAddictionSeed = z.infer<typeof Wave7AntiAddictionSeedSchema>;

interface DailyRow {
  dayKey: string;
  activeSeconds: number;
  lastHeartbeatMs: number;
  lastRemindStage: number;
  locked: number;
  lockCode: string;
  lockMessage: string;
}

interface RawSqlExecutor {
  all?: (query: SQL) => Promise<Array<Record<string, unknown>>>;
  run?: (query: SQL) => Promise<unknown>;
  execute?: (query: SQL) => Promise<{ rows: Array<Record<string, unknown>> }>;
}

async function selectRawRows(exec: DbExecutor, query: SQL): Promise<Array<Record<string, unknown>>> {
  const raw = exec as unknown as RawSqlExecutor;
  if (typeof raw.all === 'function') return raw.all(query);
  if (typeof raw.execute === 'function') return (await raw.execute(query)).rows;
  throw new Error('当前数据库事务执行器不支持原生查询');
}

async function runRawStatement(exec: DbExecutor, query: SQL): Promise<void> {
  const raw = exec as unknown as RawSqlExecutor;
  if (typeof raw.run === 'function') {
    await raw.run(query);
    return;
  }
  if (typeof raw.execute === 'function') {
    await raw.execute(query);
    return;
  }
  throw new Error('当前数据库事务执行器不支持原生写入');
}

const num = (value: unknown): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

/** 开关：仅 ANTI_ADDICTION_ENABLED 为 true/1 时开启，默认关闭零副作用。 */
export function isAntiAddictionEnabled(): boolean {
  const raw = String(process.env.ANTI_ADDICTION_ENABLED ?? '')
    .trim()
    .toLowerCase();
  return raw === 'true' || raw === '1';
}

/** 模式解析：仅显式 minor 走未成年宵禁，其余（含未设置）一律 standard。 */
export function resolveAntiAddictionMode(): AntiAddictionRuntimeMode {
  return String(process.env.ANTI_ADDICTION_MODE ?? '')
    .trim()
    .toLowerCase() === 'minor'
    ? 'minor'
    : 'standard';
}

/** 家长/实名平台链接白名单：仅 https:// 开头，其余返回空串。 */
export function resolveFcmUrlFromEnv(): string {
  const val = process.env.ANTI_ADDICTION_FCM_URL;
  if (typeof val === 'string' && val.trim().startsWith('https://')) return val.trim();
  return '';
}

export function loadAntiAddictionSeed(tablesDir: string): Promise<Wave7AntiAddictionSeed> {
  return loadWave7Seed(tablesDir, ANTI_ADDICTION_SEED_FILE, Wave7AntiAddictionSeedSchema);
}

function toRuleSet(seed: Wave7AntiAddictionSeed): AntiAddictionRuleSet {
  return {
    curfewStartSec: seed.rules.curfewStartSec,
    curfewEndSec: seed.rules.curfewEndSec,
    nonHolidayRemindSec: seed.rules.nonHolidayRemindSec,
    nonHolidayLockSec: seed.rules.nonHolidayLockSec,
    holidayRemindStage1Sec: seed.rules.holidayRemindStage1Sec,
    holidayRemindStage2Sec: seed.rules.holidayRemindStage2Sec,
    holidayLockSec: seed.rules.holidayLockSec,
    maxHeartbeatDeltaSec: seed.rules.maxHeartbeatDeltaSec,
    maxActiveSecondsCap: seed.rules.maxActiveSecondsCap,
  };
}

function toTextSet(seed: Wave7AntiAddictionSeed): AntiAddictionTextSet {
  return {
    title: seed.texts.title,
    curfew: seed.texts.curfew,
    onlineHourFmt: seed.texts.onlineHourFmt,
    fatigue: seed.texts.fatigue,
    fallbackOneHourText: seed.texts.fallbackOneHourText,
  };
}

/** 静态关闭响应（不建表、不查库、不写行）。 */
export function buildDisabledStatusResponse(nowMs: number): AntiAddictionStatusResponse {
  return AntiAddictionStatusResponseSchema.parse({
    enabled: false,
    mode: 'off',
    dayKey: antiAddictionDayKeyUtc8(nowMs),
    activeSeconds: 0,
    isHoliday: false,
    lastRemindStage: 0,
    remindDue: false,
    remindText: null,
    locked: false,
    lockCode: null,
    lockMessage: null,
    fcmUrl: resolveFcmUrlFromEnv(),
    adviceLines: [],
    serverTimeMs: nowMs,
  });
}

async function readDailyRow(tx: DbExecutor, playerId: string, dayKey: string): Promise<DailyRow | null> {
  const rows = await selectRawRows(
    tx,
    sql`SELECT day_key, active_seconds, last_heartbeat_ms, last_remind_stage, locked, lock_code, lock_message
        FROM wave7_anti_addiction_daily
        WHERE player_id = ${playerId} AND day_key = ${dayKey}`,
  );
  const row = rows[0];
  if (!row) return null;
  return {
    dayKey: str(row.day_key),
    activeSeconds: num(row.active_seconds),
    lastHeartbeatMs: num(row.last_heartbeat_ms),
    lastRemindStage: num(row.last_remind_stage),
    locked: num(row.locked),
    lockCode: str(row.lock_code),
    lockMessage: str(row.lock_message),
  };
}

async function ensureDailyRow(
  tx: DbExecutor,
  playerId: string,
  dayKey: string,
  nowMs: number,
): Promise<DailyRow> {
  const existing = await readDailyRow(tx, playerId, dayKey);
  if (existing) return existing;
  // 首跳建行：active=0、last_heartbeat_ms=nowMs（首次心跳不把离线区间计入），ON CONFLICT 幂等并发。
  await runRawStatement(
    tx,
    sql`INSERT INTO wave7_anti_addiction_daily
          (player_id, day_key, active_seconds, last_heartbeat_ms, last_remind_stage, locked, lock_code, lock_message, updated_at)
        VALUES (${playerId}, ${dayKey}, 0, ${nowMs}, 0, 0, '', '', ${nowMs})
        ON CONFLICT (player_id, day_key) DO NOTHING`,
  );
  const inserted = await readDailyRow(tx, playerId, dayKey);
  if (!inserted) throw appError('INTERNAL_ERROR', '防沉迷日记录创建失败');
  return inserted;
}

/**
 * GET /anti-addiction/status：开关关闭直接返回静态关闭响应（零建表/零写入）；
 * 开启时读行（缺行惰性补空行）、纯函数判定、必要时把锁定/提醒档位回写持久化。
 */
export async function getAntiAddictionStatus(
  ctx: AppContext,
  playerId: string,
  nowMsOverride?: number,
): Promise<AntiAddictionStatusResponse> {
  const nowMs = nowMsOverride ?? ctx.now();
  if (!isAntiAddictionEnabled()) return buildDisabledStatusResponse(nowMs);

  await ensureWave7AntiAddictionSchema(ctx.db);
  const seed = await loadAntiAddictionSeed(ctx.tables.dir);
  const dayKey = antiAddictionDayKeyUtc8(nowMs);
  const mode = resolveAntiAddictionMode();

  return ctx.db.withTransaction(async (tx) => {
    const row = await ensureDailyRow(tx, playerId, dayKey, nowMs);
    const ev = evaluateAntiAddiction({
      enabled: true,
      mode,
      nowMs,
      activeSeconds: row.activeSeconds,
      lastRemindStage: row.lastRemindStage,
      locked: row.locked === 1,
      lockCode: row.lockCode,
      lockMessage: row.lockMessage,
      holidayDates: seed.rules.holidayDates,
      rules: toRuleSet(seed),
      texts: toTextSet(seed),
    });
    const nextLocked = ev.locked ? 1 : 0;
    const nextLockCode = ev.lockCode ?? '';
    const nextLockMessage = ev.lockMessage ?? '';
    if (
      row.locked !== nextLocked ||
      row.lockCode !== nextLockCode ||
      row.lockMessage !== nextLockMessage ||
      row.lastRemindStage !== ev.lastRemindStage
    ) {
      await runRawStatement(
        tx,
        sql`UPDATE wave7_anti_addiction_daily
            SET locked = ${nextLocked},
                lock_code = ${nextLockCode},
                lock_message = ${nextLockMessage},
                last_remind_stage = ${ev.lastRemindStage},
                updated_at = ${nowMs}
            WHERE player_id = ${playerId} AND day_key = ${dayKey}`,
      );
    }
    return AntiAddictionStatusResponseSchema.parse({
      enabled: true,
      mode,
      dayKey,
      activeSeconds: ev.activeSeconds,
      isHoliday: ev.isHoliday,
      lastRemindStage: ev.lastRemindStage,
      remindDue: ev.remindDue,
      remindText: ev.remindText,
      locked: ev.locked,
      lockCode: ev.lockCode,
      lockMessage: ev.lockMessage,
      fcmUrl: resolveFcmUrlFromEnv(),
      adviceLines: seed.adviceRows.map((r) => r.content),
      serverTimeMs: nowMs,
    });
  });
}

/** POST /anti-addiction/heartbeat：服务端权威时钟累计，增量每跳最多 60 秒，落库持久化。 */
export async function postAntiAddictionHeartbeat(
  ctx: AppContext,
  playerId: string,
  nowMsOverride?: number,
): Promise<AntiAddictionHeartbeatResponse> {
  const nowMs = nowMsOverride ?? ctx.now();
  if (!isAntiAddictionEnabled()) {
    return AntiAddictionHeartbeatResponseSchema.parse({
      ...buildDisabledStatusResponse(nowMs),
      counted: false,
      deltaSeconds: 0,
    });
  }

  await ensureWave7AntiAddictionSchema(ctx.db);
  const seed = await loadAntiAddictionSeed(ctx.tables.dir);
  const dayKey = antiAddictionDayKeyUtc8(nowMs);
  const mode = resolveAntiAddictionMode();
  const rules = toRuleSet(seed);

  return ctx.db.withTransaction(async (tx) => {
    const row = await ensureDailyRow(tx, playerId, dayKey, nowMs);
    const acc = accumulateHeartbeatSeconds(
      row.activeSeconds,
      row.lastHeartbeatMs,
      nowMs,
      rules.maxHeartbeatDeltaSec,
      rules.maxActiveSecondsCap,
    );
    const ev = evaluateAntiAddiction({
      enabled: true,
      mode,
      nowMs,
      activeSeconds: acc.nextActiveSeconds,
      lastRemindStage: row.lastRemindStage,
      locked: row.locked === 1,
      lockCode: row.lockCode,
      lockMessage: row.lockMessage,
      holidayDates: seed.rules.holidayDates,
      rules,
      texts: toTextSet(seed),
    });
    await runRawStatement(
      tx,
      sql`UPDATE wave7_anti_addiction_daily
          SET active_seconds = ${acc.nextActiveSeconds},
              last_heartbeat_ms = ${acc.nextLastHeartbeatMs},
              last_remind_stage = ${ev.lastRemindStage},
              locked = ${ev.locked ? 1 : 0},
              lock_code = ${ev.lockCode ?? ''},
              lock_message = ${ev.lockMessage ?? ''},
              updated_at = ${nowMs}
          WHERE player_id = ${playerId} AND day_key = ${dayKey}`,
    );
    return AntiAddictionHeartbeatResponseSchema.parse({
      enabled: true,
      mode,
      dayKey,
      activeSeconds: ev.activeSeconds,
      isHoliday: ev.isHoliday,
      lastRemindStage: ev.lastRemindStage,
      remindDue: ev.remindDue,
      remindText: ev.remindText,
      locked: ev.locked,
      lockCode: ev.lockCode,
      lockMessage: ev.lockMessage,
      fcmUrl: resolveFcmUrlFromEnv(),
      adviceLines: seed.adviceRows.map((r) => r.content),
      serverTimeMs: nowMs,
      counted: acc.counted,
      deltaSeconds: acc.deltaSeconds,
    });
  });
}
