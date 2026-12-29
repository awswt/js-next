/**
 * WebSocket 实时通道（GET /ws）。
 *
 * 决策 D3：Fastify 5 + @fastify/websocket + Zod 统一协议，不引入 Colyseus。
 * - 握手前通过 JWT 鉴权（Authorization: Bearer <jwt> 或 ?token=<jwt>，兼容浏览器 WebSocket API）。
 * - 30 秒心跳保活：服务端 ping，客户端 pong 或应用层 {"type":"ping"} 均可续命。
 * - 事件推送骨架：subscribe / unsubscribe 频道，向同玩家或同频道广播 notification。
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  WsClientMessageSchema,
  WsServerMessageSchema,
  type WsChannel,
  type ChatMessageState,
  type WsClientMessage,
  type WsServerMessage,
} from '@js/shared';
import type { AppContext, AuthContext } from '../context.js';
import { authenticateToken, extractBearerToken } from '../lib/auth.js';
import { appError } from '../lib/errors.js';
import { createRepositories } from '../db/repositories.js';
import { evaluateUserBan } from '../services/admin-audit.js';
import { appendChatMessage } from '../services/social.js';
import { createPvpManager, type PvpManager } from './pvp.js';

/** 仅依赖 ws 的最小结构接口，避免把底层 ws 包变成服务端直接依赖。 */
interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  ping(): void;
  terminate(): void;
  close(code?: number, reason?: string): void;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

const WS_OPEN = 1;
const DEFAULT_SUBSCRIBE_CHANNELS: readonly WsChannel[] = ['notifications'];
const DEFAULT_MAX_CONNECTIONS_PER_PLAYER = 5;

export interface WsHubOptions {
  /** 单玩家允许同时保持的最大 WebSocket 连接数（超限时踢掉最早连接）。 */
  maxConnectionsPerPlayer?: number;
}

export interface WsHub {
  /** 注册 GET /ws 路由（由 app 在装配阶段调用一次）。 */
  register(app: FastifyInstance, ctx: AppContext): void;
  /** 向指定玩家的全部已订阅连接推送事件；返回实际发送连接数。 */
  sendToPlayer(playerId: string, channel: WsChannel, event: string, payload: unknown): number;
  /** 向订阅某频道的全部在线连接广播事件；返回实际发送连接数。 */
  broadcast(channel: WsChannel, event: string, payload: unknown): number;
  /**
   * 向全部在线连接广播世界聊天消息（带战报卡片）；返回实际发送连接数。
   *
   * 口径与既有 `chat:send` 一致（sendToAll，不按 WS 频道过滤）：
   * `WS_CHANNELS` 仅为 `notifications / chat / arena / battle`，不存在 `world` 订阅频道
   * （`world` 是聊天消息的 channel 字段值，不是 WS 订阅频道），且客户端默认仅订阅 notifications。
   */
  broadcastChatMessage(message: ChatMessageState): number;
  /** 在线连接数（观测/测试用）。 */
  connectionCount(): number;
  /** 返回当前所有在线玩家 ID（去重）。 */
  onlinePlayerIds(): string[];
  /** 强制踢下线指定玩家的所有 WS 连接，返回实际断开连接数。 */
  kickPlayer(playerId: string, reason: string, code?: string): number;
  /** 判断指定玩家当前是否处于实时 PvP 房间/对局中。 */
  isPlayerInPvpBattle(playerId: string): boolean;
  /** 关闭全部连接并清理心跳定时器（应用关闭时调用）。 */
  close(): void;
}

interface ClientEntry {
  socket: SocketLike;
  auth: AuthContext;
  channels: Set<WsChannel>;
  isAlive: boolean;
  heartbeat: NodeJS.Timeout | null;
  /** 世界聊天限流窗口（服务端本地时间戳）。 */
  chatTimes: number[];
}

function extractWsToken(request: FastifyRequest): string | null {
  const headerToken = extractBearerToken(request.headers.authorization);
  if (headerToken) return headerToken;
  const query = request.query as Record<string, unknown> | undefined;
  const candidate = query?.token;
  return typeof candidate === 'string' && candidate.length > 0 ? candidate : null;
}

function rawMessageToString(raw: unknown, isBinary?: boolean): string | null {
  if (isBinary === true) return null;
  if (typeof raw === 'string') return raw;
  if (raw instanceof ArrayBuffer) return Buffer.from(raw).toString('utf8');
  if (ArrayBuffer.isView(raw)) {
    return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString('utf8');
  }
  if (Array.isArray(raw) && raw.every((part) => part instanceof Uint8Array)) {
    return Buffer.concat(raw).toString('utf8');
  }
  return null;
}

function normalizeChannels(channels: readonly WsChannel[]): WsChannel[] {
  return [...new Set(channels)];
}

export function createWsHub(options: WsHubOptions = {}): WsHub {
  const maxPerPlayer =
    Number.isInteger(options.maxConnectionsPerPlayer) && (options.maxConnectionsPerPlayer ?? 0) > 0
      ? (options.maxConnectionsPerPlayer as number)
      : DEFAULT_MAX_CONNECTIONS_PER_PLAYER;
  const clients = new Set<ClientEntry>();
  let runtimeCtx: AppContext | null = null;
  let pvp: PvpManager | null = null;

  const safeSend = (entry: ClientEntry, message: WsServerMessage): boolean => {
    if (entry.socket.readyState !== WS_OPEN) return false;
    try {
      const validated = WsServerMessageSchema.parse(message);
      entry.socket.send(JSON.stringify(validated));
      return true;
    } catch {
      return false;
    }
  };

  const sendError = (entry: ClientEntry, code: string, message: string): void => {
    safeSend(entry, { type: 'error', code, message });
  };

  const cleanup = (entry: ClientEntry): void => {
    if (entry.heartbeat) clearInterval(entry.heartbeat);
    entry.heartbeat = null;
    clients.delete(entry);
    if (pvp && ![...clients].some((other) => other.auth.playerId === entry.auth.playerId)) {
      pvp.leaveAll(entry.auth.playerId);
    }
  };

  const sendToAll = (message: WsServerMessage): number => {
    let delivered = 0;
    for (const entry of [...clients]) {
      if (safeSend(entry, message)) delivered += 1;
    }
    return delivered;
  };

  const handleClientMessage = async (entry: ClientEntry, text: string): Promise<void> => {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      sendError(entry, 'VALIDATION_ERROR', '消息不是合法的 JSON');
      return;
    }
    const parsed = WsClientMessageSchema.safeParse(value);
    if (!parsed.success) {
      sendError(entry, 'VALIDATION_ERROR', '消息不符合统一 WS 协议');
      return;
    }
    const message: WsClientMessage = parsed.data;
    const ctx = runtimeCtx;
    if (!ctx) return;

    switch (message.type) {
      case 'ping': {
        // 应用层心跳同样表明连接存活，避免下一次 native ping 超时误踢。
        entry.isAlive = true;
        safeSend(entry, {
          type: 'pong',
          serverTime: ctx.now(),
          ...(message.clientTime !== undefined ? { clientTime: message.clientTime } : {}),
        });
        break;
      }
      case 'subscribe': {
        const channels = normalizeChannels(message.channels);
        for (const channel of channels) entry.channels.add(channel);
        safeSend(entry, { type: 'subscribed', channels });
        break;
      }
      case 'unsubscribe': {
        const channels = normalizeChannels(message.channels);
        for (const channel of channels) entry.channels.delete(channel);
        safeSend(entry, { type: 'unsubscribed', channels });
        break;
      }
      case 'chat:send': {
        const chatCfg = ctx.tables.gameConfig.chat;
        const nowMs = ctx.now();
        entry.chatTimes = entry.chatTimes.filter((ts) => nowMs - ts < 60_000);
        const last = entry.chatTimes.length > 0 ? entry.chatTimes[entry.chatTimes.length - 1]! : -Infinity;
        if (nowMs - last < chatCfg.minIntervalMs || entry.chatTimes.length >= chatCfg.maxMessagesPerMinute) {
          sendError(entry, 'RATE_LIMITED', '发言过于频繁，请稍后再试');
          break;
        }
        // 仅在校验通过并成功落库后计入限流窗口：空白/超长消息不消耗发言配额
        try {
          const repos = createRepositories(ctx.db.db);
          const saved = await appendChatMessage(repos, ctx.tables, entry.auth.playerId, message.content, nowMs);
          entry.chatTimes.push(nowMs);
          sendToAll({ type: 'chat:message', message: saved });
        } catch (error) {
          const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : 'INTERNAL_ERROR';
          const text = error instanceof Error ? error.message : '消息发送失败';
          sendError(entry, code, text);
        }
        break;
      }
      case 'pvp:queue:join':
      case 'pvp:queue:leave':
      case 'pvp:room:create':
      case 'pvp:room:join':
      case 'pvp:room:leave':
      case 'pvp:formation:set': {
        if (pvp) await pvp.handle(entry.auth.playerId, message as unknown as Record<string, unknown>);
        else sendError(entry, 'INTERNAL_ERROR', '实时对战服务尚未就绪');
        break;
      }
      default: {
        const exhaustive: never = message;
        void exhaustive;
      }
    }
  };

  const pushNotification = (
    predicate: (entry: ClientEntry) => boolean,
    channel: WsChannel,
    event: string,
    payload: unknown,
  ): number => {
    if (!runtimeCtx) return 0;
    const serverTime = runtimeCtx.now();
    const message: WsServerMessage = {
      type: 'notification',
      channel,
      event,
      payload: payload === undefined ? null : payload,
      serverTime,
    };
    let delivered = 0;
    for (const entry of [...clients]) {
      if (!predicate(entry)) continue;
      if (safeSend(entry, message)) delivered += 1;
    }
    return delivered;
  };

  return {
    register(app: FastifyInstance, ctx: AppContext): void {
      runtimeCtx = ctx;
      pvp = createPvpManager(ctx, (playerId, message) => {
        for (const entry of [...clients]) {
          if (entry.auth.playerId === playerId) safeSend(entry, message);
        }
      });
      const heartbeatMs =
        Number.isInteger(ctx.heartbeatIntervalMs) && ctx.heartbeatIntervalMs > 0
          ? ctx.heartbeatIntervalMs
          : 30_000;

      app.get(
        '/ws',
        {
          websocket: true,
          preValidation: async (request) => {
            // 校验失败会抛出 AppError，由全局错误处理器返回 401/403 JSON，连接不会升级。
            const auth = authenticateToken(ctx, extractWsToken(request));
            const user = await createRepositories(ctx.db.db).users.findById(auth.userId);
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
            request.auth = auth;
          },
        },
        (socket, request) => {
          const auth = request.auth;
          if (!auth) {
            socket.close(4401, 'unauthorized');
            return;
          }
          const clientSocket = socket as unknown as SocketLike;
          const entry: ClientEntry = {
            socket: clientSocket,
            auth,
            channels: new Set<WsChannel>(DEFAULT_SUBSCRIBE_CHANNELS),
            isAlive: true,
            heartbeat: null,
            chatTimes: [],
          };
          entry.heartbeat = setInterval(() => {
            if (!entry.isAlive) {
              cleanup(entry);
              try {
                clientSocket.terminate();
              } catch {
                // 连接已断开
              }
              return;
            }
            entry.isAlive = false;
            try {
              clientSocket.ping();
            } catch {
              cleanup(entry);
              try {
                clientSocket.terminate();
              } catch {
                // 连接已断开
              }
            }
          }, heartbeatMs);
          entry.heartbeat.unref?.();

          // 单玩家并发连接数上限保护：超限时平滑关闭最早建立的连接。
          const samePlayer: ClientEntry[] = [];
          for (const existing of clients) {
            if (existing.auth.playerId === auth.playerId) samePlayer.push(existing);
          }
          while (samePlayer.length >= maxPerPlayer) {
            const oldest = samePlayer.shift();
            if (!oldest) break;
            cleanup(oldest);
            try {
              oldest.socket.close(4009, 'too_many_connections');
            } catch {
              // 连接已断开
            }
          }

          clients.add(entry);

          safeSend(entry, {
            type: 'hello',
            userId: auth.userId,
            playerId: auth.playerId,
            heartbeatIntervalMs: heartbeatMs,
            serverTime: ctx.now(),
          });

          clientSocket.on('pong', () => {
            entry.isAlive = true;
          });
          clientSocket.on('message', (...args: unknown[]) => {
            const text = rawMessageToString(args[0], args[1] === true);
            if (text === null) {
              sendError(entry, 'VALIDATION_ERROR', '仅支持 UTF-8 文本帧');
              return;
            }
            void handleClientMessage(entry, text);
          });
          clientSocket.on('close', () => cleanup(entry));
          clientSocket.on('error', () => cleanup(entry));
        },
      );
    },

    sendToPlayer(playerId: string, channel: WsChannel, event: string, payload: unknown): number {
      return pushNotification(
        (entry) => entry.auth.playerId === playerId && entry.channels.has(channel),
        channel,
        event,
        payload,
      );
    },

    broadcast(channel: WsChannel, event: string, payload: unknown): number {
      return pushNotification((entry) => entry.channels.has(channel), channel, event, payload);
    },

    broadcastChatMessage(message: ChatMessageState): number {
      // 与既有 chat:send 的世界聊天广播口径一致：chat:message 推送给全部在线连接（sendToAll）。
      // WsChannel 仅有 notifications/chat/arena/battle，WS_CHANNELS 无 'world' 订阅频道（world 只是消息 channel 字段值），
      // 故此处不按 entry.channels 过滤；订阅 chat 仅影响 sendToPlayer/broadcast 通知推送。
      return sendToAll({ type: 'chat:message', message });
    },

    connectionCount(): number {
      return clients.size;
    },

    onlinePlayerIds(): string[] {
      const ids = new Set<string>();
      for (const entry of clients) ids.add(entry.auth.playerId);
      return [...ids];
    },

    kickPlayer(playerId: string, reason: string, code = 'ACCOUNT_BANNED'): number {
      const targets = [...clients].filter((entry) => entry.auth.playerId === playerId);
      let kicked = 0;
      for (const entry of targets) {
        sendError(entry, code, reason);
        cleanup(entry);
        try {
          entry.socket.close(4403, 'kicked');
        } catch {
          // 忽略已断开连接
        }
        kicked += 1;
      }
      return kicked;
    },

    isPlayerInPvpBattle(playerId: string): boolean {
      return pvp?.isPlayerInBattle(playerId) ?? false;
    },

    close(): void {
      pvp?.close();
      for (const entry of [...clients]) {
        cleanup(entry);
        try {
          entry.socket.terminate();
        } catch {
          // 忽略已断开连接
        }
      }
      clients.clear();
    },
  };
}
