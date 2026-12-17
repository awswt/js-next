/**
 * 可选 Redis 客户端（由 `REDIS_URL` 启用）。
 *
 * 定位（如实说明）：Redis 在 Phase 6 中是「可选运行期依赖」，当前仅用于
 * 1) 启动后连通性探测（PING）；2) `GET /health` 暴露 redis: 'up' | 'down' | 'disabled'；
 * 3) 进程优雅关闭时释放连接。尚未用于业务缓存、会话或 WebSocket 跨实例广播。
 *
 * 行为约定：
 * - 未配置 REDIS_URL（undefined / null / 空串 / 纯空白）：返回 null，不创建任何客户端、零连接、零报错；
 * - 已配置：首次 connect 失败不阻断权威服务启动（fail-soft），状态记为 down，后续健康检查按需重连；
 * - 连接异常通过 'error' 监听器吸收（node-redis 要求必须监听 error，否则未处理事件会崩溃进程）。
 */
import { createClient } from 'redis';

export type RedisStatus = 'disabled' | 'up' | 'down';

/** 与 `createClient({ url, socket })` 未显式指定模块时推断出的具体客户端类型一致。 */
export type RedisClient = ReturnType<typeof createClient<{}, {}, {}, 3, {}>>;

/** 校验并规范化 REDIS_URL：空白视为未配置；只接受 redis:// 与 rediss://；非法 URL 抛错。 */
export function normalizeRedisUrl(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    // 不回显原始值，避免把连接串里的密码写进日志/错误上报。
    throw new Error('REDIS_URL 非法（无法解析为 URL，期望 redis://host:port[/db] 或 rediss://...）');
  }
  if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
    throw new Error(`REDIS_URL 仅支持 redis:// 或 rediss:// 协议，收到: ${parsed.protocol}`);
  }
  if (parsed.hostname === '') {
    throw new Error('REDIS_URL 非法（缺少主机名，期望 redis://host:port[/db]）');
  }
  return trimmed;
}

/** 去掉凭据后的目标描述，供日志安全输出（避免泄露 Redis 密码）。 */
export function describeRedisTarget(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    return 'redis://<invalid>';
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} 超时（${ms}ms）`)), ms);
    timer.unref?.();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface RedisHandle {
  readonly url: string;
  /** 安全日志用目标（不含用户名/密码）。 */
  readonly target: string;
  /** 底层 node-redis 客户端；当前仅由本管理器使用。 */
  readonly client: RedisClient;
  /** 尝试建立连接（幂等、并发去重）。返回是否已就绪；失败返回 false 并记录 lastError。 */
  connect(): Promise<boolean>;
  /** 实时健康检查：就绪则 PING（带超时），否则尝试重连；返回 'up' | 'down'。 */
  status(): Promise<Exclude<RedisStatus, 'disabled'>>;
  /** 最近一次连接/探测错误信息（无则 null）。 */
  lastError(): string | null;
  /** 优雅关闭：等待在途命令结束（带超时），超时则强制销毁 socket。 */
  close(): Promise<void>;
}

export interface OptionalRedisOptions {
  connectTimeoutMs?: number;
  pingTimeoutMs?: number;
  closeTimeoutMs?: number;
}

export function createOptionalRedis(url: string | null | undefined, options: OptionalRedisOptions = {}): RedisHandle | null {
  const normalized = normalizeRedisUrl(url);
  if (normalized === null) return null;
  const connectTimeoutMs = options.connectTimeoutMs ?? 3_000;
  const pingTimeoutMs = options.pingTimeoutMs ?? 2_000;
  const closeTimeoutMs = options.closeTimeoutMs ?? 2_000;

  /**
   * 启动探测阶段只尝试一次即时连接（失败就返回 false，不后台无限重连，避免拖住启动/测试进程）；
   * 首次连接成功后才启用有限退避的后台重连，用于运行时 Redis 抖动后的自愈。
   */
  let runtimeReconnectEnabled = false;
  const client = createClient({
    url: normalized,
    socket: {
      connectTimeout: connectTimeoutMs,
      reconnectStrategy: (retries: number, cause: Error) => {
        lastError = errorMessage(cause);
        if (!runtimeReconnectEnabled) return false;
        return Math.min(250 * 2 ** Math.min(retries, 5), 5_000);
      },
    },
  });

  let lastError: string | null = null;
  let closed = false;
  let connecting: Promise<boolean> | null = null;

  client.on('error', (error: Error) => {
    lastError = errorMessage(error);
  });

  const tryConnect = (): Promise<boolean> => {
    if (closed) return Promise.resolve(false);
    if (client.isReady) return Promise.resolve(true);
    if (connecting) return connecting;
    connecting = (async () => {
      try {
        if (!client.isOpen) await client.connect();
        if (client.isReady) {
          runtimeReconnectEnabled = true;
          return true;
        }
        return false;
      } catch (error) {
        lastError = errorMessage(error);
        return false;
      } finally {
        connecting = null;
      }
    })();
    return connecting;
  };

  return {
    url: normalized,
    target: describeRedisTarget(normalized),
    client,
    connect: tryConnect,
    async status(): Promise<'up' | 'down'> {
      if (closed) return 'down';
      if (!client.isReady) {
        const ok = await tryConnect();
        if (!ok) return 'down';
      }
      try {
        await withTimeout(client.ping(), pingTimeoutMs, 'Redis PING');
        return 'up';
      } catch (error) {
        lastError = errorMessage(error);
        return 'down';
      }
    },
    lastError(): string | null {
      return lastError;
    },
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      if (!client.isReady) {
        // 从未连上或正在重连：没有在途命令需要等待，直接销毁 socket。
        try {
          client.destroy();
        } catch {
          // 已销毁则忽略
        }
        return;
      }
      try {
        await withTimeout(client.close(), closeTimeoutMs, 'Redis close');
      } catch {
        try {
          client.destroy();
        } catch {
          // 已关闭/已销毁则忽略
        }
      }
    },
  };
}
