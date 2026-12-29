import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WsServerMessage } from '@js/shared';
import { GameSocket, computeReconnectDelay } from '../net/ws';
import type { WebSocketLike } from '../net/ws';
import type { WsStatus } from '../stores/ui-store';

class FakeSocket implements WebSocketLike {
  readyState = 0;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readonly sent: string[] = [];
  closed = false;

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
    this.readyState = 3;
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }

  drop(): void {
    this.readyState = 3;
    // 兼容 Node 22：无全局 CloseEvent 时用 Event + 关闭字段模拟
    const event =
      typeof CloseEvent !== 'undefined'
        ? new CloseEvent('close')
        : Object.assign(new Event('close'), { code: 1006, reason: '', wasClean: false });
    this.onclose?.(event as CloseEvent);
  }

  receive(message: WsServerMessage): void {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(message) }));
  }
}

describe('WebSocket 断线重连与心跳', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('指数退避 + 抖动且封顶 30 秒', () => {
    expect(computeReconnectDelay(0, 1000, 30000, () => 0)).toBe(1000);
    expect(computeReconnectDelay(0, 1000, 30000, () => 1)).toBe(1250);
    expect(computeReconnectDelay(1, 1000, 30000, () => 0)).toBe(2000);
    expect(computeReconnectDelay(3, 1000, 30000, () => 0)).toBe(8000);
    expect(computeReconnectDelay(20, 1000, 30000, () => 1)).toBe(30000);
  });

  it('连接后自动订阅、处理 hello 并发送应用层心跳', () => {
    const sockets: FakeSocket[] = [];
    const statuses: WsStatus[] = [];
    const messages: WsServerMessage[] = [];
    const client = new GameSocket({
      getToken: () => 'token-1',
      urlBuilder: (token) => `ws://test/ws?token=${token ?? ''}`,
      socketFactory: (url) => {
        expect(url).toBe('ws://test/ws?token=token-1');
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
      onStatusChange: (status) => statuses.push(status),
      onMessage: (message) => messages.push(message),
    });

    client.connect();
    const first = sockets[0];
    expect(first).toBeDefined();
    expect(statuses).toEqual(['connecting']);

    first?.open();
    expect(statuses).toEqual(['connecting', 'connected']);
    expect(first?.sent.map((raw) => JSON.parse(raw) as { type: string; channels?: string[] })).toEqual([
      { type: 'subscribe', channels: ['notifications'] },
    ]);

    first?.receive({
      type: 'hello',
      userId: 'u1',
      playerId: 'p1',
      heartbeatIntervalMs: 15000,
      serverTime: 1000,
    });
    expect(messages).toHaveLength(1);

    vi.advanceTimersByTime(15000);
    const ping = first?.sent.map((raw) => JSON.parse(raw) as { type: string }).at(-1);
    expect(ping?.type).toBe('ping');
    client.disconnect();
    expect(statuses.at(-1)).toBe('disconnected');
  });

  it('异常断开后按退避重连并复位重试计数', () => {
    const sockets: FakeSocket[] = [];
    const statuses: WsStatus[] = [];
    const client = new GameSocket({
      getToken: () => 'token-1',
      urlBuilder: () => 'ws://test/ws',
      socketFactory: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
      onStatusChange: (status) => statuses.push(status),
      baseReconnectDelayMs: 1000,
      maxReconnectDelayMs: 30000,
      random: () => 0,
    });

    client.connect();
    sockets[0]?.drop();
    expect(statuses.at(-1)).toBe('reconnecting');
    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(999);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);

    sockets[1]?.drop();
    vi.advanceTimersByTime(1999);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);

    sockets[2]?.open();
    expect(statuses.at(-1)).toBe('connected');
    client.disconnect();
  });
});
