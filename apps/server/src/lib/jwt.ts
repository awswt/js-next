/**
 * 轻量 HS256 JWT（node:crypto 实现，无额外依赖）。
 * 校验签名（timingSafeEqual）、算法白名单、过期时间与 payload 结构。
 */
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { JwtPayloadSchema, type JwtPayload } from '@js/shared';
import { AppError } from './errors.js';

export const DEFAULT_JWT_TTL_SEC = 7 * 24 * 60 * 60;

const HEADER_B64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');

export interface SignJwtInput {
  userId: string;
  playerId: string;
  isGuest: boolean;
  nowMs: number;
  ttlSec: number;
}

export interface SignedJwt {
  token: string;
  payload: JwtPayload;
  expiresAt: number;
}

function sign(data: string, secret: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

function assertSecret(secret: string): void {
  if (!secret || secret.length < 16) {
    throw new Error('JWT_SECRET 至少需要 16 个字符');
  }
}

export function signJwt(input: SignJwtInput, secret: string): SignedJwt {
  assertSecret(secret);
  const iat = Math.floor(input.nowMs / 1000);
  const exp = iat + Math.max(1, Math.floor(input.ttlSec));
  const payload: JwtPayload = {
    sub: input.userId,
    playerId: input.playerId,
    isGuest: input.isGuest,
    iat,
    exp,
    jti: randomUUID(),
  };
  const bodyB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const unsigned = `${HEADER_B64}.${bodyB64}`;
  const token = `${unsigned}.${sign(unsigned, secret)}`;
  return { token, payload, expiresAt: exp * 1000 };
}

export function verifyJwt(token: string, secret: string, nowMs: number): JwtPayload {
  const unauthorized = (): AppError => new AppError('UNAUTHORIZED', '登录凭证无效或已过期', 401);
  if (!token || typeof token !== 'string' || token.length > 4096) throw unauthorized();
  const parts = token.split('.');
  if (parts.length !== 3) throw unauthorized();
  const [headerB64, bodyB64, signatureB64] = parts;
  if (!headerB64 || !bodyB64 || !signatureB64) throw unauthorized();

  let header: unknown;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  } catch {
    throw unauthorized();
  }
  if (typeof header !== 'object' || header === null || (header as { alg?: unknown }).alg !== 'HS256') {
    throw unauthorized();
  }

  const expected = Buffer.from(sign(`${headerB64}.${bodyB64}`, secret), 'base64url');
  let actual: Buffer;
  try {
    actual = Buffer.from(signatureB64, 'base64url');
  } catch {
    throw unauthorized();
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw unauthorized();

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8'));
  } catch {
    throw unauthorized();
  }
  const payloadResult = JwtPayloadSchema.safeParse(parsed);
  if (!payloadResult.success) throw unauthorized();
  const payload = payloadResult.data;
  if (payload.exp <= Math.floor(nowMs / 1000)) throw unauthorized();
  return payload;
}
