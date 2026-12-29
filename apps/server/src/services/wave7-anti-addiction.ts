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

export const Wave7AntiAddictionSeedSchema = z.object({
  version: z.number().int().positive(),
  sourceNote: z.string().optional(),
  adviceRows: z.array(z.object({ id: z.number().int(), content: z.string() })),
  texts: z
    .object({
      title: z.string(),
      curfew: z.string(),
      onlineHourFmt: z.string(),
      fatigue: z.string(),
      fallbackOneHourText: z.string(),
      // ref: PHASE-7-TASK-LIST.md L7394 / L7418：原版 texts 914 为空，1h 提醒统一由非空 20004 模板（onlineHourFmt）代入 {0}=1，
      // 本标记写入种子备查；下方 refine 将其与模板占位符绑定：依赖模板时缺 {0} 直接拒绝加载，避免文案原样吐出占位符。
      source914IsEmpty: z.boolean(),
    })
    .refine((texts) => !texts.source914IsEmpty || texts.onlineHourFmt.length === 0 || texts.onlineHourFmt.includes('{0}'), {
      path: ['onlineHourFmt'],
      message: 'source914IsEmpty=true 时 1h 提醒依赖 onlineHourFmt 模板代入 {0}=1，模板必须包含 {0} 占位符',
    }),
  rules: z.object({
    defaultEnabled: z.boolean(),
    defaultMode: z.enum(['off', 'standard', 'minor']),
    envEnabledVar: z.string().min(1),
    envModeVar: z.string().min(1),
    envFcmUrlVar: z.string().min(1),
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

export interface DailyRow {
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

interface RawSqlRunResult {
  rowsAffected?: unknown;
  changes?: unknown;
  rowCount?: unknown;
}

/**
 * 执行原生写语句并返回影响行数（SQLite/libSQL 的 rowsAffected / changes 与 PostgreSQL 的 rowCount 统一）。
 * ref: apps/server/src/services/wp12-content.ts runRawAffecting（同仓双方言兼容口径）
 */
async function runRawAffecting(exec: DbExecutor, query: SQL): Promise<number> {
  const raw = exec as unknown as RawSqlExecutor;
  const outcome =
    typeof raw.run === 'function'
      ? await raw.run(query)
      : typeof raw.execute === 'function'
        ? await raw.execute(query)
        : null;
  if (outcome === null) throw new Error('当前数据库事务执行器不支持原生写入');
  const result = outcome as RawSqlRunResult;
  const affected = Number(result.rowsAffected ?? result.changes ?? result.rowCount ?? 0);
  return Number.isFinite(affected) ? affected : 0;
}

async function runRawStatement(exec: DbExecutor, query: SQL): Promise<void> {
  await runRawAffecting(exec, query);
}

const num = (value: unknown): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * 开关：变量名与默认值来自种子 rules（envEnabledVar / defaultEnabled，单一真源）。
 * 未设置或空串回落 defaultEnabled（当前种子 false → 默认关闭零副作用）；显式设置时仅 true/1（大小写不敏感）开启。
 */
export function isAntiAddictionEnabled(rules: Wave7AntiAddictionSeed['rules']): boolean {
  const raw = process.env[rules.envEnabledVar];
  if (typeof raw !== 'string' || raw.trim() === '') return rules.defaultEnabled;
  const normalized = raw.trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}

/**
 * 模式解析：变量名与默认值来自种子 rules（envModeVar / defaultMode，单一真源）。
 * 未设置或空串回落 defaultMode（仅 minor 走未成年宵禁，其余回落 standard）；显式设置时仅 minor 生效，其余回落 standard。
 */
export function resolveAntiAddictionMode(rules: Wave7AntiAddictionSeed['rules']): AntiAddictionRuntimeMode {
  const raw = process.env[rules.envModeVar];
  const normalized = (typeof raw === 'string' ? raw : '').trim().toLowerCase();
  if (normalized === '') return rules.defaultMode === 'minor' ? 'minor' : 'standard';
  return normalized === 'minor' ? 'minor' : 'standard';
}

/** 家长/实名平台链接白名单：变量名来自种子 rules.envFcmUrlVar（单一真源）；仅 https:// 开头且长度 > 8 才返回，其余空串。 */
export function resolveFcmUrlFromEnv(rules: Wave7AntiAddictionSeed['rules']): string {
  const raw = process.env[rules.envFcmUrlVar];
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return trimmed.startsWith('https://') && trimmed.length > 8 ? trimmed : '';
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

/** 静态关闭响应（不建表、不查库、不写行）；fcmUrl 变量名仍取种子 rules。 */
export function buildDisabledStatusResponse(
  nowMs: number,
  rules: Wave7AntiAddictionSeed['rules'],
): AntiAddictionStatusResponse {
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
    fcmUrl: resolveFcmUrlFromEnv(rules),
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
  const seed = await loadAntiAddictionSeed(ctx.tables.dir);
  if (!isAntiAddictionEnabled(seed.rules)) return buildDisabledStatusResponse(nowMs, seed.rules);

  await ensureWave7AntiAddictionSchema(ctx.db);
  const dayKey = antiAddictionDayKeyUtc8(nowMs);
  const mode = resolveAntiAddictionMode(seed.rules);
  const fcmUrl = resolveFcmUrlFromEnv(seed.rules);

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
      fcmUrl,
      adviceLines: seed.adviceRows.map((r) => r.content),
      serverTimeMs: nowMs,
    });
  });
}

/** 心跳写回 CAS 最大重试次数（冲突时重读重算；正常轮询间隔 20s，几乎不会触发）。 */
const MAX_HEARTBEAT_CAS_ATTEMPTS = 16;

export interface HeartbeatCasInput {
  playerId: string;
  dayKey: string;
  /** 本次读到的行快照；WHERE 用其中全部状态字段做乐观锁，防止过期写覆盖并发已提交的新值。 */
  expected: DailyRow;
  acc: ReturnType<typeof accumulateHeartbeatSeconds>;
  ev: ReturnType<typeof evaluateAntiAddiction>;
  nowMs: number;
}

/**
 * 心跳 CAS 写回：仅当行仍停留在本次读到的版本（last_heartbeat_ms / active_seconds / 提醒档位 / 锁定三字段全匹配）时才落库。
 * 返回 true=影响 1 行且已提交；false=被并发心跳抢先改写（影响 0 行），调用方须重读并重算。
 * ref: 审查 P2（心跳累计读改写无锁丢增量）→ 条件更新 CAS；双方言影响行数由 runRawAffecting 统一。
 */
export async function commitHeartbeatCas(tx: DbExecutor, input: HeartbeatCasInput): Promise<boolean> {
  const { playerId, dayKey, expected, acc, ev, nowMs } = input;
  const affected = await runRawAffecting(
    tx,
    sql`UPDATE wave7_anti_addiction_daily
        SET active_seconds = ${acc.nextActiveSeconds},
            last_heartbeat_ms = ${acc.nextLastHeartbeatMs},
            last_remind_stage = ${ev.lastRemindStage},
            locked = ${ev.locked ? 1 : 0},
            lock_code = ${ev.lockCode ?? ''},
            lock_message = ${ev.lockMessage ?? ''},
            updated_at = ${nowMs}
        WHERE player_id = ${playerId}
          AND day_key = ${dayKey}
          AND last_heartbeat_ms = ${expected.lastHeartbeatMs}
          AND active_seconds = ${expected.activeSeconds}
          AND last_remind_stage = ${expected.lastRemindStage}
          AND locked = ${expected.locked}
          AND lock_code = ${expected.lockCode}
          AND lock_message = ${expected.lockMessage}`,
  );
  return affected === 1;
}

/**
 * POST /anti-addiction/heartbeat：服务端权威时钟累计，增量每跳最多 60 秒，落库持久化。
 * 并发安全：事务内「读行快照 → 累加/判定 → CAS 条件写回」，影响 0 行（被并发抢先）时重读重算重试，
 * 保证并发/双发心跳对同一段间隔只累计一次增量（ref: 审查 P2 + 任务书 §5 服务端权威累计）。
 */
export async function postAntiAddictionHeartbeat(
  ctx: AppContext,
  playerId: string,
  nowMsOverride?: number,
): Promise<AntiAddictionHeartbeatResponse> {
  const nowMs = nowMsOverride ?? ctx.now();
  const seed = await loadAntiAddictionSeed(ctx.tables.dir);
  if (!isAntiAddictionEnabled(seed.rules)) {
    return AntiAddictionHeartbeatResponseSchema.parse({
      ...buildDisabledStatusResponse(nowMs, seed.rules),
      counted: false,
      deltaSeconds: 0,
    });
  }

  await ensureWave7AntiAddictionSchema(ctx.db);
  const dayKey = antiAddictionDayKeyUtc8(nowMs);
  const mode = resolveAntiAddictionMode(seed.rules);
  const fcmUrl = resolveFcmUrlFromEnv(seed.rules);
  const rules = toRuleSet(seed);

  return ctx.db.withTransaction(async (tx) => {
    for (let attempt = 0; attempt < MAX_HEARTBEAT_CAS_ATTEMPTS; attempt += 1) {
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
      const committed = await commitHeartbeatCas(tx, {
        playerId,
        dayKey,
        expected: row,
        acc,
        ev,
        nowMs,
      });
      // 影响 0 行 = 快照已过期（并发心跳抢先提交），下一轮重读最新行并重算增量
      if (!committed) continue;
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
        fcmUrl,
        adviceLines: seed.adviceRows.map((r) => r.content),
        serverTimeMs: nowMs,
        counted: acc.counted,
        deltaSeconds: acc.deltaSeconds,
      });
    }
    throw appError('INTERNAL_ERROR', '防沉迷心跳并发冲突：CAS 重试次数耗尽');
  });
}
