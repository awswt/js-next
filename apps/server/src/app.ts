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
import { apiRoutes } from './routes/index.js';
import { createWsHub } from './ws/hub.js';

export interface BuildAppOptions {
  logger?: boolean;
  databaseUrl?: string;
  dialect?: DbDialect;
  jwtSecret?: string;
  jwtTtlSec?: number;
  tablesDir?: string;
  now?: () => number;
  /** 测试可注入确定性的战斗种子源；生产环境默认使用 node:crypto 随机 uint32。 */
  seedGenerator?: () => number;
  migrate?: boolean;
  heartbeatIntervalMs?: number;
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

  const rawDialect = options.dialect ?? process.env.DB_DIALECT ?? 'sqlite';
  const databaseUrl =
    options.databaseUrl ??
    process.env.DATABASE_URL ??
    `file:${path.resolve(SERVER_ROOT, 'data', 'jiangshen.db')}`;
  const handle = await createDatabase({ dialect: rawDialect, url: databaseUrl });
  const seedGenerator = options.seedGenerator ?? randomSeed32;

  let app: FastifyInstance | null = null;
  const hub = createWsHub();
  let handleClosed = false;
  const closeHandle = (): void => {
    if (handleClosed) return;
    handleClosed = true;
    handle.close();
  };
  try {
    if (options.migrate !== false) await migrateDatabase(handle);

    const ctx: AppContext = {
      tables,
      db: handle,
      jwtSecret,
      jwtTtlSec,
      now: options.now ?? Date.now,
      nextSeed: () => {
        const seed = seedGenerator();
        if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
          throw new Error('seedGenerator 必须返回 0..0xffffffff 的整数');
        }
        return seed;
      },
      heartbeatIntervalMs,
    };

    app = Fastify({ logger: options.logger ?? true, bodyLimit: 512 * 1024 });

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
          if (dbError.message.includes('users.username')) {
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

    await app.register(websocket);

    app.decorateRequest('auth', null);
    app.decorate('context', ctx);
    app.decorate('wsHub', hub);

    app.get('/health', async () => ({
      status: 'ok',
      service: '@js/server',
      phase: 2,
      time: ctx.now(),
    }));

    hub.register(app, ctx);
    await app.register(apiRoutes, { prefix: '/api/v1' });

    app.addHook('onClose', async () => {
      hub.close();
      closeHandle();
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
    closeHandle();
    throw error;
  }
}
