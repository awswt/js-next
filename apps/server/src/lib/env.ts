/**
 * 环境变量解析（仅入口与 seed CLI 使用；测试可直接给 buildApp 传 options）。
 */
import path from 'node:path';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { DbDialect } from '../db/client.js';
import { normalizeRedisUrl } from './redis.js';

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
  /** 怀旧 GM 调试台开关：仅 ENABLE_GM 严格等于 'true' 时开启，其它值/未设置均为 false。 */
  enableGm: boolean;
  /** Phase 9.7 真实法币支付通道开关：仅 'true'/'1' 开启，缺失或非法值一律 fail-closed。 */
  paymentChannelsEnabled: boolean;
  /** 可选 Redis 连接串：REDIS_URL 去空白，空串/未设置视为 null（不连接）；非法 URL 抛错。 */
  redisUrl: string | null;
  /** 可选服务端日志落盘目录（容器内默认 /app/logs 挂载到宿主机 logs/server）。 */
  logDir: string | null;
  /** 日志级别（fatal|error|warn|info|debug|trace|silent，默认 info）。 */
  logLevel: string;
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
    // 严格判定：只有字符串 'true' 开启（生产默认关闭）；'TRUE'、'1'、' true ' 等一律 false。
    enableGm: env.ENABLE_GM === 'true',
    paymentChannelsEnabled:
      env.PAYMENT_CHANNELS_ENABLED === 'true' || env.PAYMENT_CHANNELS_ENABLED === '1',
    // 空白/未设置 → null（零连接）；非 redis(s):// 或无法解析 → 抛错。
    redisUrl: normalizeRedisUrl(env.REDIS_URL),
    logDir: env.LOG_DIR && env.LOG_DIR.trim().length > 0 ? env.LOG_DIR.trim() : null,
    logLevel: (env.LOG_LEVEL ?? 'info').trim() || 'info',
  };
}
