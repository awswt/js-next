/**
 * 统一 Admin 鉴权、密钥比对与全局共享限流守卫（WP24）。
 *
 * - 支持两种认证方式：
 *   1. `X-Admin-Key` 密钥认证（默认开启，ADMIN_CONSOLE_KEY 未配置时 fail-closed 返回 403）
 *   2. GM 账号 Bearer Token 认证（仅当 options.allowGmBearer = true 且 ctx.gmEnabled + 白名单命中）
 * - 鉴权成功后写入 `request.adminActor`，供后续审计日志记录操作人身份。
 * - 全进程共享同一份 IP 失败限流桶（10 分钟最多 10 次失败，最多 2048 桶）。
 */
import { timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { AppContext } from '../context.js';
import { createRepositories } from '../db/repositories.js';
import { authenticateToken, extractBearerToken } from './auth.js';
import { appError } from './errors.js';
import { evaluateUserBan } from '../services/admin-audit.js';

export const ADMIN_AUTH_WINDOW_MS = 10 * 60 * 1000;
export const ADMIN_AUTH_MAX_FAILURES = 10;
export const ADMIN_AUTH_MAX_BUCKETS = 2048;

export interface AdminActor {
  authType: 'admin_key' | 'gm_account';
  id: string;
  username: string;
  ip: string;
}

export interface RequireAdminAccessOptions {
  /** 是否允许 GM 白名单账号通过 Authorization: Bearer JWT 访问（默认 false，仅认 X-Admin-Key）。 */
  allowGmBearer?: boolean;
}

interface AdminAuthFailureBucket {
  count: number;
  resetAt: number;
}

const adminAuthFailureBuckets = new Map<string, AdminAuthFailureBucket>();

export function resolveAdminKey(): string | null {
  const configured = process.env.ADMIN_CONSOLE_KEY?.trim();
  if (configured) return configured;
  return null;
}

export function safeKeyEquals(provided: string, expected: string): boolean {
  const left = Buffer.from(provided, 'utf8');
  const right = Buffer.from(expected, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function checkAdminAuthRateLimit(ip: string, now: number): void {
  const bucket = adminAuthFailureBuckets.get(ip);
  if (!bucket) return;
  if (now >= bucket.resetAt) {
    adminAuthFailureBuckets.delete(ip);
    return;
  }
  if (bucket.count >= ADMIN_AUTH_MAX_FAILURES) {
    throw appError('RATE_LIMITED', '后台密钥尝试过于频繁，请稍后再试', {
      retryAfterMs: Math.max(1000, bucket.resetAt - now),
    });
  }
}

export function recordAdminAuthFailure(ip: string, now: number): void {
  const existing = adminAuthFailureBuckets.get(ip);
  if (existing && now < existing.resetAt) {
    existing.count += 1;
    return;
  }
  if (adminAuthFailureBuckets.size >= ADMIN_AUTH_MAX_BUCKETS) {
    for (const [key, value] of adminAuthFailureBuckets) {
      if (now >= value.resetAt) adminAuthFailureBuckets.delete(key);
    }
    if (adminAuthFailureBuckets.size >= ADMIN_AUTH_MAX_BUCKETS) {
      const oldestKey = adminAuthFailureBuckets.keys().next().value;
      if (oldestKey !== undefined) adminAuthFailureBuckets.delete(oldestKey);
    }
  }
  adminAuthFailureBuckets.set(ip, { count: 1, resetAt: now + ADMIN_AUTH_WINDOW_MS });
}

export function clearAdminAuthFailures(ip: string): void {
  adminAuthFailureBuckets.delete(ip);
}

/** 仅供单元测试隔离限流状态使用。 */
export function resetAdminAuthRateLimitsForTests(): void {
  adminAuthFailureBuckets.clear();
}

export function allowedGmUsernames(ctx: AppContext): Set<string> {
  const configured =
    ctx.gmAllowedUsernames ??
    (process.env.GM_ALLOWED_USERNAMES?.trim()
      ? process.env.GM_ALLOWED_USERNAMES.split(',')
      : []);
  const explicit = configured.map((name) => name.trim().toLowerCase()).filter(Boolean);
  if (explicit.length > 0) return new Set(explicit);
  if (process.env.GM_PASSWORD?.length) {
    return new Set([(process.env.GM_USERNAME?.trim() || 'gm_admin').toLowerCase()]);
  }
  return new Set();
}

/** 校验 X-Admin-Key 请求头并执行失败限流；通过后返回 AdminActor。 */
export function createAdminKeyAuthCheck(nowFn: () => number) {
  return (request: FastifyRequest): AdminActor => {
    const expected = resolveAdminKey();
    if (!expected) {
      throw appError('FORBIDDEN', '未配置 ADMIN_CONSOLE_KEY，后台调控已禁用');
    }
    const ip = request.ip || 'unknown';
    const now = nowFn();
    checkAdminAuthRateLimit(ip, now);
    const headerVal = request.headers['x-admin-key'];
    const provided = (Array.isArray(headerVal) ? headerVal[0] : headerVal)?.trim() ?? '';
    if (!provided || !safeKeyEquals(provided, expected)) {
      recordAdminAuthFailure(ip, now);
      throw appError('UNAUTHORIZED', '后台管理密钥无效或未提供');
    }
    clearAdminAuthFailures(ip);
    return {
      authType: 'admin_key',
      id: 'admin_key',
      username: 'ADMIN_CONSOLE',
      ip,
    };
  };
}

/**
 * Fastify preHandler：统一后台鉴权守卫。
 * 鉴权成功后写入 `request.adminActor`。
 */
export function requireAdminAccess(
  ctx: AppContext,
  options: RequireAdminAccessOptions = {},
) {
  const checkKey = createAdminKeyAuthCheck(() => ctx.now());
  const allowGmBearer = options.allowGmBearer === true;

  return async (request: FastifyRequest): Promise<void> => {
    const hasAdminKeyHeader = request.headers['x-admin-key'] !== undefined;
    if (hasAdminKeyHeader || !allowGmBearer) {
      request.adminActor = checkKey(request);
      return;
    }

    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      throw appError('UNAUTHORIZED', '未提供管理鉴权凭证');
    }
    const auth = authenticateToken(ctx, token);
    if (!ctx.gmEnabled) {
      throw appError('FORBIDDEN', '当前账号无 GM 调试权限');
    }
    const allowed = allowedGmUsernames(ctx);
    if (allowed.size === 0) {
      throw appError('FORBIDDEN', '当前账号无 GM 调试权限');
    }
    const user = await createRepositories(ctx.db.db).users.findById(auth.userId);
    if (!user || user.isGuest || !allowed.has(user.username.toLowerCase())) {
      throw appError('FORBIDDEN', '当前账号无 GM 调试权限');
    }
    const ban = evaluateUserBan(user, ctx.now());
    if (ban.banned) {
      throw appError('ACCOUNT_BANNED', user.banReason || '该 GM 账号已被封禁', {
        permanent: ban.permanent,
        bannedUntil: ban.bannedUntil,
      });
    }
    request.adminActor = {
      authType: 'gm_account',
      id: user.id,
      username: user.username,
      ip: request.ip || 'unknown',
    };
  };
}

export function getAdminActor(request: FastifyRequest): AdminActor {
  if (request.adminActor) return request.adminActor;
  return {
    authType: 'admin_key',
    id: 'admin_key',
    username: 'ADMIN_CONSOLE',
    ip: request.ip || 'unknown',
  };
}
