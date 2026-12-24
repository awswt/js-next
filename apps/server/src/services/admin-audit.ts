/**
 * Phase 10 WP25 · 管理员审计日志与封禁校验公共服务。
 *
 * - `admin_audit_logs` 只增不改不删；
 * - 写入前强制递归脱敏，绝不落盘 ADMIN_CONSOLE_KEY / JWT / password / secret 等敏感字段。
 */
import { randomUUID } from 'node:crypto';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import { adminAuditLogs } from '../db/schema.js';
import type { AdminActor } from '../lib/admin-auth.js';

const SENSITIVE_KEY_PATTERN = /(key|secret|token|password|authorization|cookie|hash|credential)/i;

export function sanitizeAuditPayload(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeAuditPayload(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeAuditPayload(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export interface WriteAdminAuditInput {
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  summary: string;
  payload?: unknown;
  now?: number;
}

export async function writeAdminAuditLog(
  exec: DbExecutor,
  actor: AdminActor,
  input: WriteAdminAuditInput,
): Promise<void> {
  const createdAt = input.now ?? Date.now();
  const sanitized = sanitizeAuditPayload(input.payload ?? {});
  await exec.insert(adminAuditLogs).values({
    id: `aud_${randomUUID()}`,
    actorType: actor.authType,
    actorId: actor.id,
    actorName: actor.username,
    actorIp: actor.ip,
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    summary: input.summary.slice(0, 300),
    payloadJson: JSON.stringify(sanitized ?? {}),
    createdAt,
  });
}

/** 安全写入审计日志（主事务已提交后调用，失败只打错误日志避免阻断业务或静默丢错）。 */
export async function safeWriteAdminAuditLog(
  ctx: AppContext,
  actor: AdminActor,
  input: WriteAdminAuditInput,
): Promise<void> {
  try {
    await writeAdminAuditLog(ctx.db.db, actor, { ...input, now: input.now ?? ctx.now() });
  } catch (err) {
    console.error('[admin-audit] 写入审计日志失败:', input.action, err);
  }
}

export interface BanStatus {
  banned: boolean;
  permanent: boolean;
  bannedUntil: number | null;
  banReason: string | null;
}

export function evaluateUserBan(
  user: { isBanned?: boolean | null; bannedUntil?: number | null; banReason?: string | null },
  now: number,
): BanStatus {
  if (user.isBanned === true) {
    return {
      banned: true,
      permanent: true,
      bannedUntil: null,
      banReason: user.banReason?.trim() || '账号已被永久封禁',
    };
  }
  if (typeof user.bannedUntil === 'number' && user.bannedUntil > now) {
    return {
      banned: true,
      permanent: false,
      bannedUntil: user.bannedUntil,
      banReason: user.banReason?.trim() || '账号已被临时封禁',
    };
  }
  return {
    banned: false,
    permanent: false,
    bannedUntil: null,
    banReason: null,
  };
}

export function formatCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}
