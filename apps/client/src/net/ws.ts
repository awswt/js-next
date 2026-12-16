import { WsClientMessageSchema, WsServerMessageSchema } from '@js/shared';
import type { WsChannel, WsClientMessage, WsServerMessage } from '@js/shared';
import { resolveWsUrl } from './endpoints';
import type { WsStatus } from '../stores/ui-store';

const WS_CONNECTING = 0;
const WS_OPEN = 1;

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

export interface GameSocketOptions {
  getToken: () => string | null;
  onMessage?: (message: WsServerMessage) => void;
  onStatusChange?: (status: WsStatus) => void;
  urlBuilder?: (token: string | null) => string;
  socketFactory?: WebSocketFactory;
  channels?: WsChannel[];
  baseReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  random?: () => number;
}

const DEFAULT_CHANNELS: WsChannel[] = ['notifications'];
const DEFAULT_PING_INTERVAL_MS = 25_000;

/**
 * 指数退避：base * 2^attempt（封顶 max）+ 少量抖动，避免服务端重启时惊群。
 */
export function computeReconnectDelay(
  attempt: number,
  baseMs = 1000,
  maxMs = 30_000,
  random: () => number = Math.random,
): number {
  const safeAttempt = Math.max(0, Math.min(attempt, 30));
  const exponential = Math.min(maxMs, baseMs * 2 ** safeAttempt);
  const jitterRange = Math.min(250, Math.max(0, Math.floor(baseMs * 0.25)));
  const jitter = Math.min(
    jitterRange,
    Math.floor(Math.max(0, Math.min(1, random())) * (jitterRange + 1)),
  );
  return Math.min(maxMs, Math.round(exponential + jitter));
}

export class GameSocket {
  private readonly options: GameSocketOptions;
  private socket: WebSocketLike | null = null;
  private intentionalClose = true;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pingIntervalMs = DEFAULT_PING_INTERVAL_MS;
  private status: WsStatus = 'idle';
  private readonly channels = new Set<WsChannel>();

  constructor(options: GameSocketOptions) {
    this.options = options;
    const initial = options.channels ?? DEFAULT_CHANNELS;
    for (const channel of initial) this.channels.add(channel);
  }

  getStatus(): WsStatus {
    return this.status;
  }

  isConnected(): boolean {
    return this.socket !== null && this.socket.readyState === WS_OPEN;
  }

  connect(): void {
    const token = this.options.getToken();
    if (!token) {
      this.disconnect();
      this.setStatus('idle');
      return;
    }
    if (this.socket && (this.socket.readyState === WS_OPEN || this.socket.readyState === WS_CONNECTING)) {
      return;
    }
    this.intentionalClose = false;
    this.attempt = 0;
    this.openSocket();
  }

  disconnect(): void {
    this.intentionalClose = true;
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
      try {
        socket.close(1000, 'client disconnect');
      } catch {
        // 已关闭的连接直接忽略。
      }
    }
    this.setStatus('disconnected');
  }

  send(message: WsClientMessage): boolean {
    const parsed = WsClientMessageSchema.safeParse(message);
    if (!parsed.success) return false;
    return this.sendRaw(parsed.data);
  }

  subscribe(channels: WsChannel[]): void {
    const fresh: WsChannel[] = [];
    for (const channel of channels) {
      if (!this.channels.has(channel)) {
        this.channels.add(channel);
        fresh.push(channel);
      }
    }
    if (fresh.length > 0 && this.isConnected()) {
      this.send({ type: 'subscribe', channels: fresh });
    }
  }

  unsubscribe(channels: WsChannel[]): void {
    const removed: WsChannel[] = [];
    for (const channel of channels) {
      if (this.channels.delete(channel)) removed.push(channel);
    }
    if (removed.length > 0 && this.isConnected()) {
      this.send({ type: 'unsubscribe', channels: removed });
    }
  }

  private openSocket(): void {
    const token = this.options.getToken();
    if (!token) {
      this.setStatus('idle');
      return;
    }

    this.clearTimers();
    this.setStatus(this.attempt === 0 ? 'connecting' : 'reconnecting');

    const url = (this.options.urlBuilder ?? resolveWsUrl)(token);
    let socket: WebSocketLike;
    try {
      socket = this.options.socketFactory
        ? this.options.socketFactory(url)
        : new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.attempt = 0;
      this.setStatus('connected');
      const channels = Array.from(this.channels);
      if (channels.length > 0) this.send({ type: 'subscribe', channels });
      this.startHeartbeat();
    };

    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      this.handleMessage(event.data);
    };

    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.stopHeartbeat();
      if (this.intentionalClose) {
        this.setStatus('disconnected');
        return;
      }
      this.scheduleReconnect();
    };

    socket.onerror = () => {
      // 浏览器 WebSocket 的错误事件后必然跟随 close，由 onclose 统一调度重连。
    };
  }

  private handleMessage(data: unknown): void {
    if (typeof data !== 'string') return;
    let raw: unknown;
    try {
      raw = JSON.parse(data) as unknown;
    } catch {
      return;
    }
    const parsed = WsServerMessageSchema.safeParse(raw);
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.type === 'hello') {
      this.pingIntervalMs = Math.max(10_000, Math.min(message.heartbeatIntervalMs, 30_000));
      if (this.isConnected()) this.startHeartbeat();
    }
    this.options.onMessage?.(message);
  }

  private sendRaw(message: WsClientMessage): boolean {
    if (!this.socket || this.socket.readyState !== WS_OPEN) return false;
    try {
      this.socket.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (!this.isConnected()) return;
      const sent = this.send({ type: 'ping', clientTime: Date.now() });
      if (!sent) {
        try {
          this.socket?.close(4000, 'heartbeat failed');
        } catch {
          // 忽略关闭异常，onclose 会继续调度重连。
        }
      }
    }, this.pingIntervalMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopHeartbeat();
  }

  private scheduleReconnect(): void {
    if (this.intentionalClose || !this.options.getToken()) {
      this.setStatus('disconnected');
      return;
    }
    const delay = computeReconnectDelay(
      this.attempt,
      this.options.baseReconnectDelayMs ?? 1000,
      this.options.maxReconnectDelayMs ?? 30_000,
      this.options.random ?? Math.random,
    );
    this.attempt += 1;
    this.setStatus('reconnecting');
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  private setStatus(status: WsStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.options.onStatusChange?.(status);
  }
}
