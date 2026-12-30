/**
 * 权威服务端装配：配置表校验 → SQLite 连接/迁移 → Fastify 5 → 路由与 WS → 统一错误处理。
 *
 * buildApp 可被入口脚本与 e2e 测试复用；测试可注入临时数据库、时钟与短心跳间隔。
 */
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import websocket from '@fastify/websocket';
import { ZodError } from 'zod';
import type { ApiErrorBody } from '@js/shared';
import { loadTables, SERVER_ROOT } from './config/table-loader.js';
import type { AppContext } from './context.js';
import { createDatabase, migrateDatabase, type DbDialect } from './db/client.js';
import { AppError } from './lib/errors.js';
import { createServerLogger } from './lib/logger.js';
import { createOptionalRedis, normalizeRedisUrl, type RedisHandle } from './lib/redis.js';
import { apiRoutes } from './routes/index.js';
import { adminPageRoutes } from './routes/admin-vip.js';
import { ensureGmPlayer, resolveGmAccountConfig, type GmAccountOptions } from './services/gm-account.js';
import { VipConfigStore, resolveVipConfigPath } from './services/vip-config.js';
import { reconcileVipLevels } from './services/vip-reconcile.js';
import { createWsHub } from './ws/hub.js';

export interface BuildAppOptions {
  logger?: boolean;
  /** 可选服务端日志落盘目录；未传时读取环境变量 LOG_DIR，传 null 显式禁用落盘。 */
  logDir?: string | null;
  /** 可选日志级别；未传时读取环境变量 LOG_LEVEL（默认 info）。 */
  logLevel?: string;
  databaseUrl?: string;
  dialect?: DbDialect;
  jwtSecret?: string;
  jwtTtlSec?: number;
  tablesDir?: string;
  now?: () => number;
  /** 全服开服时间（Unix 毫秒）；缺省读取 SERVER_OPEN_TIME，未配置时取最早注册用户时间。 */
  serverOpenTime?: number;
  /** 测试可注入确定性的战斗种子源；生产环境默认使用 node:crypto 随机 uint32。 */
  seedGenerator?: () => number;
  migrate?: boolean;
  heartbeatIntervalMs?: number;
  /** WebSocket 单帧最大负载字节数（默认 64 KiB，防止默认 100 MiB 内存尖刺）。 */
  wsMaxPayloadBytes?: number;
  /** 单玩家并发 WebSocket 连接上限（默认 5）。 */
  wsMaxConnectionsPerPlayer?: number;
  /** 允许跨域的 Origin（'*' 或逗号分隔白名单；默认 '*'）。 */
  corsOrigin?: string;
  /** /api/v1/auth/* 固定窗口限流（默认每分钟 60 次/IP）。 */
  authRateLimit?: { max: number; windowMs: number } | false;
  /**
   * 内置 GM 测试账号：显式配置或读取环境变量 GM_PASSWORD/GM_USERNAME/GM_NAME/GM_RESET_PROGRESS。
   * 传 false 强制关闭；未传且未设置 GM_PASSWORD 时不启用。
   */
  gmAccount?: GmAccountOptions | false;
  /** Phase 6：GM 调试台总开关；缺省读取 ENABLE_GM，只有字符串 'true' 才开启。 */
  gmEnabled?: boolean;
  /** 同 gmEnabled 的别名（部署/测试契约字段）。两者都传时 gmEnabled 优先；都缺省时读取 ENABLE_GM。 */
  enableGm?: boolean;
  /** 可选的显式 GM 用户名白名单；生产默认只认已配置的内置 GM 账号。 */
  gmAllowedUsernames?: readonly string[];
  /** Phase 9.7 真实法币支付通道开关；缺省严格解析 PAYMENT_CHANNELS_ENABLED（true/1）。 */
  paymentChannelsEnabled?: boolean;
  /**
   * 可选 Redis 连接串。undefined 表示读取环境变量 REDIS_URL；null 表示显式禁用（即使环境变量已设置）；
   * 空串/纯空白视为未配置。非法 URL（非 redis://|rediss://）在构建阶段抛错。
   */
  redisUrl?: string | null;
}

const DEV_FALLBACK_JWT_SECRET = 'dev-only-insecure-jwt-secret-change-me';

function randomSeed32(): number {
  return randomBytes(4).readUInt32BE(0);
}

function resolveJwtSecret(provided: string | undefined): string {
  const value =
    provided ??
    process.env.JWT_SECRET ??
    (process.env.NODE_ENV === 'production' ? undefined : DEV_FALLBACK_JWT_SECRET);
  if (!value || value.length < 16) {
    throw new Error('JWT_SECRET 缺失或长度不足 16 个字符（生产环境必须显式配置）');
  }
  return value;
}

function resolvePositiveInt(value: number | undefined, fallback: number, label: string): number {
  const resolved = value ?? fallback;
  if (!Number.isInteger(resolved) || resolved <= 0) throw new Error(`${label} 必须为正整数`);
  return resolved;
}

function errorBody(code: ApiErrorBody['code'], message: string, details?: unknown): ApiErrorBody {
  return details === undefined ? { code, message } : { code, message, details };
}

function readStringCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/** Drizzle 会把驱动异常包在 cause 链中：取最深层（最具体）的 code / message 供统一错误映射。 */
function inspectErrorChain(error: unknown): { code?: string; message: string } {
  let current: unknown = error;
  let code: string | undefined;
  let message = '';
  for (let depth = 0; depth < 5 && current !== null && typeof current === 'object'; depth += 1) {
    const record = current as { code?: unknown; message?: unknown; cause?: unknown };
    if (typeof record.code === 'string' && record.code.length > 0) code = record.code;
    if (typeof record.message === 'string' && record.message.length > 0) message = record.message;
    current = record.cause;
  }
  if (!message) {
    message = typeof (error as { message?: unknown })?.message === 'string' ? (error as { message: string }).message : '';
  }
  return code === undefined ? { message } : { code, message };
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  // 1) 配置表是启动前置条件：缺失/格式非法/引用断裂直接拒绝启动（先于数据库创建）。
  const tables = await loadTables({ tablesDir: options.tablesDir });

  const jwtSecret = resolveJwtSecret(options.jwtSecret);
  const jwtTtlSec = resolvePositiveInt(
    options.jwtTtlSec,
    Number(process.env.JWT_TTL_SEC ?? 7 * 24 * 60 * 60),
    'jwtTtlSec',
  );
  const heartbeatIntervalMs = resolvePositiveInt(
    options.heartbeatIntervalMs,
    Number(process.env.WS_HEARTBEAT_MS ?? 30_000),
    'heartbeatIntervalMs',
  );
  const wsMaxPayloadBytes = resolvePositiveInt(
    options.wsMaxPayloadBytes,
    Number(process.env.WS_MAX_PAYLOAD_BYTES ?? 64 * 1024),
    'wsMaxPayloadBytes',
  );
  const wsMaxConnectionsPerPlayer = resolvePositiveInt(
    options.wsMaxConnectionsPerPlayer,
    Number(process.env.WS_MAX_CONNECTIONS_PER_PLAYER ?? 5),
    'wsMaxConnectionsPerPlayer',
  );
  const corsOrigin = (options.corsOrigin ?? process.env.CORS_ORIGIN ?? '*').trim();
  const corsAllowlist =
    corsOrigin === '*'
      ? null
      : new Set(
          corsOrigin
            .split(',')
            .map((item) => item.trim())
            .filter((item) => item.length > 0),
        );
  const authRateLimit =
    options.authRateLimit === false
      ? false
      : {
          max: resolvePositiveInt(options.authRateLimit?.max, 60, 'authRateLimit.max'),
          windowMs: resolvePositiveInt(options.authRateLimit?.windowMs, 60_000, 'authRateLimit.windowMs'),
        };

  const rawDialect = options.dialect ?? process.env.DB_DIALECT ?? 'sqlite';
  const databaseUrl =
    options.databaseUrl ??
    process.env.DATABASE_URL ??
    `file:${path.resolve(SERVER_ROOT, 'data', 'jiangshen.db')}`;
  const handle = await createDatabase({ dialect: rawDialect, url: databaseUrl });
  const seedGenerator = options.seedGenerator ?? randomSeed32;

  // 可选 Redis：仅当显式传入或环境变量提供非空 REDIS_URL 时才创建客户端；null 时零连接。
  let redisUrl: string | null;
  try {
    redisUrl = normalizeRedisUrl(options.redisUrl !== undefined ? options.redisUrl : process.env.REDIS_URL);
  } catch (error) {
    await handle.close();
    throw error;
  }
  const redisHandle: RedisHandle | null = createOptionalRedis(redisUrl);

  let app: FastifyInstance | null = null;
  const loggerHandle = createServerLogger({
    enabled: options.logger ?? true,
    logDir: options.logDir !== undefined ? options.logDir : (process.env.LOG_DIR ?? null),
    logLevel: options.logLevel ?? process.env.LOG_LEVEL,
  });
  let loggerClosed = false;
  const closeLogger = async (): Promise<void> => {
    if (loggerClosed) return;
    loggerClosed = true;
    await loggerHandle.close();
  };
  const hub = createWsHub({ maxConnectionsPerPlayer: wsMaxConnectionsPerPlayer });
  let handleClosed = false;
  const closeHandle = async (): Promise<void> => {
    if (handleClosed) return;
    handleClosed = true;
    await handle.close();
  };
  let redisClosed = false;
  const closeRedis = async (): Promise<void> => {
    if (redisClosed || !redisHandle) return;
    redisClosed = true;
    await redisHandle.close();
  };
  try {
    if (options.migrate !== false) await migrateDatabase(handle);

    const ctx: AppContext = {
      tables,
      db: handle,
      jwtSecret,
      jwtTtlSec,
      now: options.now ?? Date.now,
      serverOpenTime:
        options.serverOpenTime ??
        (Number.isFinite(Number(process.env.SERVER_OPEN_TIME)) && Number(process.env.SERVER_OPEN_TIME) > 0
          ? Number(process.env.SERVER_OPEN_TIME)
          : null),
      nextSeed: () => {
        const seed = seedGenerator();
        if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
          throw new Error('seedGenerator 必须返回 0..0xffffffff 的整数');
        }
        return seed;
      },
      heartbeatIntervalMs,
      authRateLimit,
      // 优先级：gmEnabled ?? enableGm ?? ENABLE_GM==='true'；默认 false，保留既有 GM 测试账号逻辑不变。
      gmEnabled: options.gmEnabled ?? options.enableGm ?? process.env.ENABLE_GM === 'true',
      enableGm: options.gmEnabled ?? options.enableGm ?? process.env.ENABLE_GM === 'true',
      paymentChannelsEnabled:
        options.paymentChannelsEnabled ??
        (process.env.PAYMENT_CHANNELS_ENABLED === 'true' ||
          process.env.PAYMENT_CHANNELS_ENABLED === '1'),
      ...(options.gmAllowedUsernames ? { gmAllowedUsernames: options.gmAllowedUsernames } : {}),
      redisUrl,
      redis: redisHandle,
      vipConfig: new VipConfigStore(resolveVipConfigPath(databaseUrl)),
    };

    const gmAccount = resolveGmAccountConfig(options.gmAccount);
    if (gmAccount) {
      await ensureGmPlayer(handle, tables, gmAccount, ctx.now());
    }
    // 先按已加载的后台配置归一到成长值派生等级，再对外提供请求处理。
    await reconcileVipLevels(ctx);

    app = Fastify({ logger: loggerHandle.logger, bodyLimit: 512 * 1024 });

    // 可选 Redis 连通性探测：失败不阻断启动（fail-soft），仅记录警告；/health 会如实报告 up/down。
    if (redisHandle) {
      const connected = await redisHandle.connect();
      if (connected) {
        app.log.info({ redis: redisHandle.target }, '可选 Redis 已连接（当前仅用于健康检查/优雅关闭）');
      } else {
        app.log.warn(
          { redis: redisHandle.target, reason: redisHandle.lastError() },
          '可选 Redis 暂不可达，服务继续启动；/health 的 redis 字段将报告 down',
        );
      }
    }

    // CORS 响应头与 OPTIONS 预检处理（兼容前端开发端口直连与 Capacitor 移动壳）。
    if (corsOrigin.length > 0) {
      app.addHook('onRequest', async (request, reply) => {
        const requestOrigin = request.headers.origin;
        if (corsAllowlist === null) {
          reply.header('Access-Control-Allow-Origin', '*');
        } else if (typeof requestOrigin === 'string' && corsAllowlist.has(requestOrigin)) {
          reply.header('Access-Control-Allow-Origin', requestOrigin);
          reply.header('Vary', 'Origin');
        }
        reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        reply.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        if (request.method === 'OPTIONS') {
          return reply.code(204).send();
        }
      });
    }

    // 统一错误体：{ code, message, details? }
    app.setErrorHandler((error: FastifyError, request, reply) => {
      if (error instanceof AppError) {
        return reply.code(error.statusCode).send(error.toBody());
      }
      if (error instanceof ZodError) {
        return reply.code(400).send(
          errorBody('VALIDATION_ERROR', '请求参数校验失败', {
            issues: error.issues.map((issue) => ({
              path: issue.path.map(String).join('.'),
              message: issue.message,
              code: issue.code,
            })),
          }),
        );
      }
      const dbError = inspectErrorChain(error);
      const code = dbError.code ?? readStringCode(error);
      if (code && (code.startsWith('SQLITE_CONSTRAINT') || code === '23505' || code.startsWith('SQLITE_BUSY'))) {
        if (code.startsWith('SQLITE_BUSY')) {
          return reply.code(409).send(errorBody('CONFLICT', '服务繁忙，请稍后重试'));
        }
        if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY' || code === '23505') {
          // SQLite 唯一索引报错含表列名 users.username；PostgreSQL 报约束名 idx_users_username。
          if (dbError.message.includes('users.username') || dbError.message.includes('idx_users_username')) {
            return reply.code(409).send(errorBody('USERNAME_TAKEN', '用户名已被占用'));
          }
          return reply.code(409).send(errorBody('CONFLICT', '数据冲突，请重试'));
        }
        return reply.code(409).send(errorBody('CONFLICT', '数据约束冲突，请检查输入'));
      }
      if (error.validation || error.statusCode === 400) {
        return reply.code(400).send(errorBody('VALIDATION_ERROR', '请求格式非法'));
      }
      const statusCode = typeof error.statusCode === 'number' ? error.statusCode : 0;
      if (statusCode === 413) {
        return reply.code(413).send(errorBody('PAYLOAD_TOO_LARGE', '请求体超过允许大小'));
      }
      if (statusCode === 415) {
        return reply.code(415).send(errorBody('UNSUPPORTED_MEDIA_TYPE', '不支持的 Content-Type'));
      }
      if (statusCode === 429) {
        return reply.code(429).send(errorBody('RATE_LIMITED', '请求过于频繁，请稍后重试'));
      }
      if (statusCode >= 400 && statusCode < 500) {
        const mapped =
          statusCode === 401
            ? 'UNAUTHORIZED'
            : statusCode === 403
              ? 'FORBIDDEN'
              : statusCode === 404
                ? 'NOT_FOUND'
                : statusCode === 409
                  ? 'CONFLICT'
                  : 'VALIDATION_ERROR';
        return reply.code(statusCode).send(errorBody(mapped, '请求无法处理'));
      }
      // 未知异常只记录在服务端日志，不向客户端泄露堆栈与内部信息。
      request.log.error({ err: error }, 'unhandled request error');
      return reply.code(500).send(errorBody('INTERNAL_ERROR', '服务器内部错误'));
    });

    app.setNotFoundHandler((_request, reply) =>
      reply.code(404).send(errorBody('NOT_FOUND', '接口不存在')),
    );

    await app.register(websocket, {
      options: { maxPayload: wsMaxPayloadBytes },
    });

    app.decorateRequest('auth', null);
    app.decorate('context', ctx);
    app.decorate('wsHub', hub);

    app.get('/health', async () => ({
      status: 'ok',
      service: '@js/server',
      phase: 2,
      time: ctx.now(),
      // 以下为部署可观测字段（向后兼容的追加字段）：db 为实际生效方言；redis 为可选依赖状态。
      db: handle.dialect,
      redis: redisHandle ? await redisHandle.status() : 'disabled',
    }));

    hub.register(app, ctx);
    await app.register(adminPageRoutes);
    await app.register(apiRoutes, { prefix: '/api/v1' });

    app.addHook('onClose', async () => {
      hub.close();
      try {
        await closeRedis();
      } finally {
        try {
          await closeHandle();
        } finally {
          await closeLogger();
        }
      }
    });

    return app;
  } catch (error) {
    hub.close();
    if (app) {
      try {
        await app.close();
      } catch {
        // close 失败不覆盖原始启动错误
      }
    }
    try {
      await closeRedis();
    } catch {
      // 关闭 Redis 失败不覆盖原始启动错误
    }
    await closeHandle();
    await closeLogger();
    throw error;
  }
}
