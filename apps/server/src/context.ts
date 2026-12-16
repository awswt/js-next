/**
 * 服务端应用上下文与 Fastify 类型增强。
 */
import type { LoadedTables } from './config/table-loader.js';
import type { DatabaseHandle } from './db/client.js';
import type { WsHub } from './ws/hub.js';

export interface AuthContext {
  userId: string;
  playerId: string;
  isGuest: boolean;
}

export interface RateLimitConfig {
  max: number;
  windowMs: number;
}

export interface AppContext {
  tables: LoadedTables;
  db: DatabaseHandle;
  jwtSecret: string;
  jwtTtlSec: number;
  now: () => number;
  /** 权威服务端战斗种子源（uint32）；禁止从客户端请求体读取。 */
  nextSeed: () => number;
  heartbeatIntervalMs: number;
  /** /api/v1/auth/* 固定窗口限流配置；传 false 可在特殊压测场景关闭。 */
  authRateLimit: RateLimitConfig | false;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
  interface FastifyInstance {
    context: AppContext;
    wsHub: WsHub;
  }
}
