/**
 * 环境变量解析（仅入口与 seed CLI 使用；测试可直接给 buildApp 传 options）。
 */
import path from 'node:path';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { DbDialect } from '../db/client.js';

export interface ServerEnv {
  port: number;
  host: string;
  dbDialect: DbDialect;
  databaseUrl: string;
  jwtSecret: string;
  jwtTtlSec: number;
  tablesDir: string | undefined;
  heartbeatIntervalMs: number;
  corsOrigin: string;
}

const DEV_FALLBACK_JWT_SECRET = 'dev-only-insecure-jwt-secret-change-me';

export function readServerEnv(env: NodeJS.ProcessEnv = process.env): ServerEnv {
  const port = Number(env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`PORT 非法: ${env.PORT}`);
  const rawDialect = env.DB_DIALECT ?? 'sqlite';
  if (rawDialect !== 'sqlite' && rawDialect !== 'postgres') {
    throw new Error(`DB_DIALECT 只允许 sqlite|postgres，收到: ${rawDialect}`);
  }
  const isProduction = env.NODE_ENV === 'production';
  const jwtSecret = env.JWT_SECRET ?? (isProduction ? undefined : DEV_FALLBACK_JWT_SECRET);
  if (!jwtSecret || jwtSecret.length < 16) {
    throw new Error('JWT_SECRET 缺失或长度不足 16 个字符（生产环境必须显式配置）');
  }
  const jwtTtlSec = Number(env.JWT_TTL_SEC ?? 7 * 24 * 60 * 60);
  if (!Number.isInteger(jwtTtlSec) || jwtTtlSec < 60) throw new Error('JWT_TTL_SEC 非法');
  const heartbeatIntervalMs = Number(env.WS_HEARTBEAT_MS ?? 30_000);
  if (!Number.isInteger(heartbeatIntervalMs) || heartbeatIntervalMs <= 0) {
    throw new Error(`WS_HEARTBEAT_MS 非法: ${env.WS_HEARTBEAT_MS}`);
  }
  return {
    port,
    host: env.HOST ?? '0.0.0.0',
    dbDialect: rawDialect,
    // 与 app.ts 保持同一基准：默认 SQLite 文件位于 apps/server/data/jiangshen.db
    databaseUrl: env.DATABASE_URL ?? `file:${path.resolve(SERVER_ROOT, 'data', 'jiangshen.db')}`,
    jwtSecret,
    jwtTtlSec,
    tablesDir: env.TABLES_DIR,
    heartbeatIntervalMs,
    corsOrigin: env.CORS_ORIGIN ?? '*',
  };
}
