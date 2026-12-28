/**
 * 服务端应用上下文与 Fastify 类型增强。
 */
import type { LoadedTables } from './config/table-loader.js';
import type { DatabaseHandle } from './db/client.js';
import type { AdminActor } from './lib/admin-auth.js';
import type { RedisHandle } from './lib/redis.js';
import type { VipConfigStore } from './services/vip-config.js';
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
  /** 全服开服时间（毫秒）；null 时由服务使用最早注册用户时间兜底。 */
  serverOpenTime: number | null;
  /** 权威服务端战斗种子源（uint32）；禁止从客户端请求体读取。 */
  nextSeed: () => number;
  heartbeatIntervalMs: number;
  /** /api/v1/auth/* 固定窗口限流配置；传 false 可在特殊压测场景关闭。 */
  authRateLimit: RateLimitConfig | false;
  /** 怀旧 GM 调试台总开关：仅 ENABLE_GM=true（或 buildApp 显式注入）时开放。 */
  gmEnabled: boolean;
  /** 与 gmEnabled 同值的别名（部署/测试契约字段）。 */
  enableGm: boolean;
  /** Phase 9.7 真实法币支付通道开关；默认 false，test 可通过 buildApp 注入。 */
  paymentChannelsEnabled: boolean;
  /** 可选的显式 GM 用户名白名单（测试/部署注入）；未设置时仅认已启用的内置 GM 账号。 */
  gmAllowedUsernames?: readonly string[];
  /** 可选 Redis 连接串（已规范化）；null 表示未配置、不建立连接。 */
  redisUrl: string | null;
  /** 已配置 REDIS_URL 时的可选 Redis 句柄；未配置为 null（或 undefined）。当前仅用于健康检查与优雅关闭。 */
  redis?: RedisHandle | null;
  /** Phase 9 WP6+: 可持久化、可热更新的 VIP 后台配置存储。 */
  vipConfig: VipConfigStore;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
    adminActor?: AdminActor | null;
  }
  interface FastifyInstance {
    context: AppContext;
    wsHub: WsHub;
  }
}
