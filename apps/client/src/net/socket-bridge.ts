import type { WsClientMessage } from '@js/shared';
import type { GameSocket } from './ws';

/**
 * 全局唯一的权威 WS 连接桥：App 持有连接生命周期，各功能 store 通过桥发送上行消息。
 * 发送前由 GameSocket.send 走 Zod 校验；未连接时返回 false，由调用方提示「灵脉连接中」。
 */
let current: GameSocket | null = null;

export function setGameSocket(socket: GameSocket | null): void {
  current = socket;
}

export function clearGameSocket(socket: GameSocket): void {
  if (current === socket) current = null;
}

export function sendGameMessage(message: WsClientMessage): boolean {
  if (!current || !current.isConnected()) return false;
  return current.send(message);
}

export function isGameSocketConnected(): boolean {
  return current?.isConnected() ?? false;
}
