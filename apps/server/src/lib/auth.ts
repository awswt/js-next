/**
 * 鉴权辅助：Bearer 解析、JWT 签发/校验、Fastify preHandler。
 */
import type { FastifyRequest } from 'fastify';
import type { AuthResponse, AuthUser } from '@js/shared';
import type { AppContext, AuthContext } from '../context.js';
import { createRepositories } from '../db/repositories.js';
import { evaluateUserBan } from '../services/admin-audit.js';
import { appError } from './errors.js';
import { signJwt, verifyJwt } from './jwt.js';

export function extractBearerToken(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return null;
  const match = /^Bearer\s+(.+)$/i.exec(value.trim());
  return match?.[1]?.trim() || null;
}

export function authenticateToken(
  ctx: Pick<AppContext, 'jwtSecret' | 'now'>,
  token: string | null | undefined,
): AuthContext {
  if (!token) throw appError('UNAUTHORIZED', '未提供登录凭证');
  const payload = verifyJwt(token, ctx.jwtSecret, ctx.now());
  return { userId: payload.sub, playerId: payload.playerId, isGuest: payload.isGuest };
}

/** 在受保护路由中读取已由 preHandler 填入的身份。 */
export function getAuth(request: FastifyRequest): AuthContext {
  if (!request.auth) throw appError('UNAUTHORIZED', '未登录');
  return request.auth;
}

/** Fastify preHandler：从 Authorization: Bearer <JWT> 提取、校验身份并拦截封禁账号。 */
export function requireAuth(ctx: Pick<AppContext, 'jwtSecret' | 'now'> & Partial<Pick<AppContext, 'db'>>) {
  return async (request: FastifyRequest): Promise<void> => {
    const token = extractBearerToken(request.headers.authorization);
    const auth = authenticateToken(ctx, token);
    if (ctx.db) {
      const dbHandle = ctx.db;
      // 仅 SQLite :memory: 单连接模式在事务开启时禁止裸读；文件 SQLite 连接池（concurrency: 8 + WAL）可直接并发只读。
      const user =
        dbHandle.dialect === 'sqlite' && dbHandle.isMemorySqlite
          ? await dbHandle.withTransaction((tx) => createRepositories(tx).users.findById(auth.userId))
          : await createRepositories(dbHandle.db).users.findById(auth.userId);
      if (user) {
        const ban = evaluateUserBan(user, ctx.now());
        if (ban.banned) {
          throw appError('ACCOUNT_BANNED', ban.banReason ?? '账号已被封禁', {
            permanent: ban.permanent,
            bannedUntil: ban.bannedUntil,
            banReason: ban.banReason,
          });
        }
      }
    }
    request.auth = auth;
  };
}

export function issueAuthResponse(
  ctx: Pick<AppContext, 'jwtSecret' | 'jwtTtlSec' | 'now'>,
  user: AuthUser,
  playerId: string,
): AuthResponse {
  const signed = signJwt(
    {
      userId: user.id,
      playerId,
      isGuest: user.isGuest,
      nowMs: ctx.now(),
      ttlSec: ctx.jwtTtlSec,
    },
    ctx.jwtSecret,
  );
  return {
    token: signed.token,
    tokenType: 'Bearer',
    expiresAt: signed.expiresAt,
    user: { id: user.id, username: user.username, isGuest: user.isGuest },
    playerId,
  };
}
