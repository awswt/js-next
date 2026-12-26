/**
 * Phase 2 服务端集成测试：鉴权与用户隔离 / WebSocket 传输 / 配置表加载 / SQLite 约束与事务 / 初始数据。
 *
 * 真实 Fastify + 真实 SQLite 文件 + 真实 WebSocket 客户端；不 mock 业务。
 * 错误体断言必须严格限制在顶层 { code, message, details? }，不能容忍外层 error 包装。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cp, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  ApiErrorResponseSchema,
  AuthResponseSchema,
  CampaignResultResponseSchema,
  PlayerCheckinResponseSchema,
  PlayerStateResponseSchema,
  ReplayResponseSchema,
  WsServerMessageSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { loadTables, SERVER_ROOT } from '../config/table-loader.js';
import { createRepositories } from '../db/repositories.js';
import { seedDemoPlayer } from '../db/seed.js';

const TEST_JWT_SECRET = 'phase2-auth-transport-test-secret-0123456789abcdef';
const TEST_TTL_SEC = 3600;
const TEST_PASSWORD = 'StrongPass_42!';
const BASE_TIME = Date.UTC(2026, 0, 15, 8, 0, 0);
const CHALLENGE_SEED = 20260115;
const HEARTBEAT_MS = 50;
const WS_OPEN = 1;
const WS_CLOSED = 3;
const SEED_DIR = path.resolve(SERVER_ROOT, '../../data/tables/seed');

type AuthBody = ReturnType<typeof AuthResponseSchema.parse>;
type PlayerStateBody = ReturnType<typeof PlayerStateResponseSchema.parse>;
type ApiErrorBody = { code: string; message: string; details?: unknown };

interface TestClock {
  now: () => number;
  advance: (ms: number) => void;
}

interface OpenedEnv {
  app: FastifyInstance;
  dir: string;
  dbUrl: string;
  clock: TestClock;
}

interface ApiResult<T = unknown> {
  status: number;
  body: T;
  headers: Record<string, string | string[] | undefined>;
}

interface OpenOptions {
  jwtTtlSec?: number;
  heartbeatIntervalMs?: number;
}

const cleanupApps = new Set<FastifyInstance>();
const cleanupDirs = new Set<string>();
const cleanupSockets = new Set<WsSocket>();

/* -------------------------------------------------------------------------- */
/* 真实 ws 客户端的最小型类型（ws 不是 server 的直接依赖，通过 @fastify/websocket 解析） */
/* -------------------------------------------------------------------------- */

interface WsSocket {
  readonly readyState: number;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  off(event: string, listener: (...args: unknown[]) => void): unknown;
  send(data: string): void;
  ping(): void;
  close(code?: number, reason?: string): void;
  terminate(): void;
}

interface WsClientOptions {
  headers?: Record<string, string>;
  handshakeTimeout?: number;
  autoPong?: boolean;
}

type WsClientCtor = new (address: string, options?: WsClientOptions) => WsSocket;
type WsMessage = { type: string } & Record<string, unknown>;

const serverRequire = createRequire(import.meta.url);
const websocketRequire = createRequire(serverRequire.resolve('@fastify/websocket'));
const WebSocketClient = websocketRequire('ws') as WsClientCtor;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

afterEach(async () => {
  for (const socket of [...cleanupSockets]) {
    cleanupSockets.delete(socket);
    try {
      socket.terminate();
    } catch {
      // 清理阶段忽略已断开的连接
    }
  }
  for (const app of [...cleanupApps]) {
    cleanupApps.delete(app);
    try {
      await app.close();
    } catch {
      // 清理阶段忽略重复关闭
    }
  }
  // Windows 上 libsql 的原生文件句柄在 close() 返回后可能还需一个事件循环周期才释放。
  // 这里做有界的尽力清理：若文件仍被系统扫描/驱动占用，EBUSY/EPERM 不应让用例在 afterEach 超时。
  await delay(150);
  for (const dir of [...cleanupDirs]) {
    cleanupDirs.delete(dir);
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch (error) {
      // 清理不能覆盖测试原始失败；极端情况下由系统临时目录回收。
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EBUSY' && code !== 'EPERM') throw error;
    }
  }
}, 30_000);

/* -------------------------------------------------------------------------- */
/* HTTP / 环境辅助                                                             */
/* -------------------------------------------------------------------------- */

function makeClock(start = BASE_TIME): TestClock {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  cleanupDirs.add(dir);
  return dir;
}

async function openEnv(options: OpenOptions = {}): Promise<OpenedEnv> {
  const dir = await makeTempDir('js-server-auth-transport-');
  const dbUrl = `file:${path.join(dir, 'phase2-auth-transport.db')}`;
  const clock = makeClock();
  const app = await buildApp({
    logger: false,
    databaseUrl: dbUrl,
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: options.jwtTtlSec ?? TEST_TTL_SEC,
    tablesDir: SEED_DIR,
    now: clock.now,
    seedGenerator: () => CHALLENGE_SEED,
    heartbeatIntervalMs: options.heartbeatIntervalMs ?? HEARTBEAT_MS,
  });
  cleanupApps.add(app);
  return { app, dir, dbUrl, clock };
}

interface CallOptions {
  token?: string;
  authorization?: string;
  body?: unknown;
  rawBody?: string;
}

async function call<T = unknown>(
  app: FastifyInstance,
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  options: CallOptions = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  const authorization = options.authorization ?? (options.token ? `Bearer ${options.token}` : undefined);
  if (authorization) headers.authorization = authorization;
  if (options.rawBody !== undefined) headers['content-type'] = 'application/json';
  const response = await app.inject({
    method,
    url,
    headers,
    ...(options.rawBody !== undefined
      ? { payload: options.rawBody }
      : options.body !== undefined
        ? { payload: options.body as object }
        : {}),
  });
  let body: unknown = null;
  if (response.body.length > 0) body = JSON.parse(response.body) as unknown;
  return {
    status: response.statusCode,
    body: body as T,
    headers: response.headers as Record<string, string | string[] | undefined>,
  };
}

/**
 * 断言错误响应严格为顶层 { code, message, details? }：
 * - 状态码与错误 code 精确匹配；
 * - 顶层只允许 code / message / details 三个键；
 * - 绝不能出现外层 error 包装。
 */
function expectApiError(result: ApiResult, status: number, code: string): ApiErrorBody {
  const context = `期望 HTTP ${status} ${code}，实际 status=${result.status} body=${JSON.stringify(result.body)}`;
  expect(result.status, context).toBe(status);
  const raw = result.body;
  expect(typeof raw, `${context}（错误体应为对象）`).toBe('object');
  expect(raw, `${context}（错误体不能为 null）`).not.toBeNull();
  expect(Array.isArray(raw), `${context}（错误体不能是数组）`).toBe(false);
  const record = raw as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  expect(
    keys.every((key) => key === 'code' || key === 'message' || key === 'details'),
    `${context}（错误体顶层只允许 code/message/details，实际 keys=${keys.join(',')}）`,
  ).toBe(true);
  expect(keys, context).toContain('code');
  expect(keys, context).toContain('message');
  expect(record, `${context}（不能有外层 error 包装）`).not.toHaveProperty('error');
  const parsed = ApiErrorResponseSchema.parse(record);
  expect(parsed.code, context).toBe(code);
  expect(typeof parsed.message, context).toBe('string');
  expect(parsed.message.length, context).toBeGreaterThan(0);
  return parsed;
}

async function registerUser(
  app: FastifyInstance,
  username: string,
  password = TEST_PASSWORD,
  name?: string,
): Promise<AuthBody> {
  const result = await call(app, 'POST', '/api/v1/auth/register', {
    body: { username, password, ...(name !== undefined ? { name } : {}) },
  });
  expect(result.status, `注册 ${username} 失败：${JSON.stringify(result.body)}`).toBe(201);
  return AuthResponseSchema.parse(result.body);
}

async function fetchState(app: FastifyInstance, token: string): Promise<PlayerStateBody> {
  const result = await call(app, 'GET', '/api/v1/player/state', { token });
  expect(result.status, `读取玩家状态失败：${JSON.stringify(result.body)}`).toBe(200);
  return PlayerStateResponseSchema.parse(result.body);
}

function decodeJwtPart(part: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
}

function tamperSignature(token: string): string {
  const parts = token.split('.');
  expect(parts).toHaveLength(3);
  const [header, payload, signature] = parts as [string, string, string];
  expect(signature.length).toBeGreaterThan(0);
  // 修改签名的第一个 base64url 字符：它承载最高位字节，必然改变解码后的签名内容。
  const first = signature[0] === 'A' ? 'B' : 'A';
  const tampered = `${header}.${payload}.${first}${signature.slice(1)}`;
  expect(tampered).not.toBe(token);
  return tampered;
}

function errorChainText(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current !== null && current !== undefined; depth += 1) {
    if (current instanceof Error) {
      parts.push(`${current.name}: ${current.message}`);
      current = (current as Error & { cause?: unknown }).cause;
    } else {
      parts.push(String(current));
      break;
    }
  }
  return parts.join(' | ');
}

/* -------------------------------------------------------------------------- */
/* WebSocket 辅助：观察 frame 与协议消息，不 mock 服务端                               */
/* -------------------------------------------------------------------------- */

function chunkToText(chunk: unknown): string {
  if (typeof chunk === 'string') return chunk;
  if (Buffer.isBuffer(chunk)) return chunk.toString('utf8');
  if (chunk instanceof ArrayBuffer) return Buffer.from(chunk).toString('utf8');
  if (ArrayBuffer.isView(chunk)) return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString('utf8');
  return chunk === undefined || chunk === null ? '' : String(chunk);
}

interface ProbeWaiter {
  test: () => boolean;
  label: string;
  resolve: () => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

class WsProbe {
  readonly messages: WsMessage[] = [];
  readonly pingTimes: number[] = [];
  readonly nativePongTimes: number[] = [];
  closeInfo: { code: number; reason: string } | null = null;
  lastError: Error | null = null;
  private readonly waiters = new Set<ProbeWaiter>();

  constructor(readonly socket: WsSocket) {
    socket.on('message', (...args: unknown[]) => {
      try {
        const value = JSON.parse(chunkToText(args[0])) as unknown;
        if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
          this.messages.push(value as WsMessage);
          this.checkWaiters();
        }
      } catch (error) {
        this.lastError = error instanceof Error ? error : new Error(String(error));
      }
    });
    socket.on('ping', (..._args: unknown[]) => {
      this.pingTimes.push(Date.now());
      this.checkWaiters();
    });
    socket.on('pong', (..._args: unknown[]) => {
      this.nativePongTimes.push(Date.now());
      this.checkWaiters();
    });
    socket.on('error', (...args: unknown[]) => {
      const error = args[0];
      this.lastError = error instanceof Error ? error : new Error(String(error));
    });
    socket.on('close', (...args: unknown[]) => {
      this.closeInfo = {
        code: typeof args[0] === 'number' ? args[0] : Number(args[0]),
        reason: chunkToText(args[1]),
      };
      this.checkWaiters();
    });
  }

  private transcript(): string {
    return JSON.stringify({
      messages: this.messages,
      closeInfo: this.closeInfo,
      lastError: this.lastError?.message ?? null,
    });
  }

  private checkWaiters(): void {
    for (const waiter of [...this.waiters]) {
      let passed = false;
      try {
        passed = waiter.test();
      } catch (error) {
        clearTimeout(waiter.timer);
        this.waiters.delete(waiter);
        waiter.reject(error instanceof Error ? error : new Error(String(error)));
        continue;
      }
      if (passed) {
        clearTimeout(waiter.timer);
        this.waiters.delete(waiter);
        waiter.resolve();
      } else if (this.closeInfo) {
        clearTimeout(waiter.timer);
        this.waiters.delete(waiter);
        waiter.reject(
          new Error(`等待「${waiter.label}」前连接已关闭 code=${this.closeInfo.code} reason=${this.closeInfo.reason}；记录=${this.transcript()}`),
        );
      }
    }
  }

  waitFor(test: () => boolean, label: string, timeoutMs = 2000): Promise<void> {
    if (test()) return Promise.resolve();
    if (this.closeInfo) {
      return Promise.reject(
        new Error(`连接已关闭 code=${this.closeInfo.code} reason=${this.closeInfo.reason}，无法等待「${label}」；记录=${this.transcript()}`),
      );
    }
    return new Promise<void>((resolve, reject) => {
      let waiter!: ProbeWaiter;
      const timer = setTimeout(() => {
        if (!this.waiters.delete(waiter)) return;
        reject(new Error(`等待「${label}」超时（${timeoutMs}ms）；记录=${this.transcript()}`));
      }, timeoutMs);
      waiter = { test, label, resolve, reject, timer };
      this.waiters.add(waiter);
      // 注册后立即复查一次，避免 test 在注册前瞬间变真造成漏唤醒。
      this.checkWaiters();
    });
  }

  async waitForMessage(
    predicate: (message: WsMessage) => boolean,
    label: string,
    timeoutMs = 2000,
  ): Promise<WsMessage> {
    await this.waitFor(() => this.messages.some(predicate), label, timeoutMs);
    const found = this.messages.find(predicate);
    if (!found) throw new Error(`等待「${label}」后未能找到匹配消息；记录=${this.transcript()}`);
    return found;
  }
}

async function connectWs(url: string, options: WsClientOptions = {}): Promise<WsProbe> {
  const socket = new WebSocketClient(url, { handshakeTimeout: 2000, ...options });
  cleanupSockets.add(socket);
  const probe = new WsProbe(socket);
  await new Promise<void>((resolve, reject) => {
    let finished = false;
    const onOpen = (..._args: unknown[]): void => finish();
    const onError = (...args: unknown[]): void => {
      const error = args[0];
      finish(error instanceof Error ? error : new Error(String(error)));
    };
    const onClose = (...args: unknown[]): void =>
      finish(new Error(`WebSocket 在 open 前关闭：code=${String(args[0])} reason=${chunkToText(args[1])}`));
    const finish = (error?: Error): void => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.off('open', onOpen);
      socket.off('error', onError);
      socket.off('close', onClose);
      if (error) {
        cleanupSockets.delete(socket);
        try {
          socket.terminate();
        } catch {
          // 忽略 abort 错误
        }
        reject(error);
      } else {
        resolve();
      }
    };
    const timer = setTimeout(() => finish(new Error(`等待 WebSocket open 超时：${url}`)), 3000);
    socket.on('open', onOpen);
    socket.on('error', onError);
    socket.on('close', onClose);
    if (socket.readyState === WS_OPEN) finish();
  });
  return probe;
}

async function closeWsProbe(probe: WsProbe): Promise<void> {
  const { socket } = probe;
  cleanupSockets.delete(socket);
  if (socket.readyState === WS_CLOSED || probe.closeInfo) return;
  socket.close(1000, 'test-finished');
  try {
    await probe.waitFor(() => probe.closeInfo !== null, 'close', 1500);
  } catch {
    socket.terminate();
  }
}

interface RejectedHandshake {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

interface HttpResponseLike {
  statusCode?: number;
  headers?: Record<string, string | string[] | undefined>;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  resume?(): void;
}

async function expectWsRejected(url: string, options: WsClientOptions = {}): Promise<RejectedHandshake> {
  const socket = new WebSocketClient(url, { handshakeTimeout: 2000, ...options });
  cleanupSockets.add(socket);
  return await new Promise<RejectedHandshake>((resolve, reject) => {
    let settled = false;
    const finish = (action: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanupSockets.delete(socket);
      try {
        socket.terminate();
      } catch {
        // 忽略中止握手时的异常
      }
      action();
    };
    const timer = setTimeout(
      () => finish(() => reject(new Error(`等待握手被拒绝超时：${url}`))),
      3000,
    );
    socket.on('open', (..._args: unknown[]) => {
      finish(() => reject(new Error(`预期握手被拒，但连接意外升级成功：${url}`)));
    });
    socket.on('unexpected-response', (...args: unknown[]) => {
      const response = args[1] as HttpResponseLike | undefined;
      if (!response) {
        finish(() => reject(new Error(`unexpected-response 缺少 HTTP response：${url}`)));
        return;
      }
      let body = '';
      response.on('data', (...chunks: unknown[]) => {
        body += chunkToText(chunks[0]);
      });
      response.on('end', (..._endArgs: unknown[]) => {
        finish(() =>
          resolve({
            statusCode: response.statusCode ?? -1,
            headers: response.headers ?? {},
            body,
          }),
        );
      });
    });
    socket.on('error', (...args: unknown[]) => {
      const error = args[0];
      finish(() => reject(error instanceof Error ? error : new Error(String(error))));
    });
  });
}

async function listenForWs(app: FastifyInstance): Promise<{ baseUrl: string; wsUrl: string }> {
  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  const parsed = new URL(address);
  return { baseUrl: address, wsUrl: `ws://${parsed.host}/ws` };
}

function headerValue(headers: Record<string, string | string[] | undefined>, name: string): string {
  const value = headers[name.toLowerCase()] ?? headers[name];
  return Array.isArray(value) ? value.join(',') : (value ?? '');
}

function parseHandshakeJson(response: RejectedHandshake): unknown {
  try {
    return JSON.parse(response.body) as unknown;
  } catch {
    throw new Error(`握手拒绝响应不是合法 JSON：status=${response.statusCode} body=${response.body}`);
  }
}

/* -------------------------------------------------------------------------- */
/* 1. 注册 / 登录 / JWT / 统一错误体                                             */
/* -------------------------------------------------------------------------- */

describe('Phase 2 鉴权传输与持久化配置（真实 SQLite + HTTP + WS）', () => {
  it('注册：201、密码只存随机盐散列、重复用户名 409、边界与非法输入 400', async () => {
    const { app, clock } = await openEnv();
    const username = 'auth_register_1';
    const result = await call(app, 'POST', '/api/v1/auth/register', {
      body: { username, password: TEST_PASSWORD, name: '注册测试' },
    });
    expect(result.status).toBe(201);
    const auth = AuthResponseSchema.parse(result.body);
    expect(auth.tokenType).toBe('Bearer');
    expect(auth.user).toEqual({ id: auth.user.id, username, isGuest: false });
    expect(auth.playerId.length).toBeGreaterThan(0);
    expect(auth.expiresAt).toBe(clock.now() + TEST_TTL_SEC * 1000);

    const jwtParts = auth.token.split('.');
    expect(jwtParts).toHaveLength(3);
    expect(decodeJwtPart(jwtParts[0] as string)).toEqual({ alg: 'HS256', typ: 'JWT' });
    const payload = decodeJwtPart(jwtParts[1] as string);
    expect(payload).toMatchObject({ sub: auth.user.id, playerId: auth.playerId, isGuest: false });
    expect(Number(payload.exp) - Number(payload.iat)).toBe(TEST_TTL_SEC);
    expect(auth.expiresAt).toBe(Number(payload.exp) * 1000);

    const usersRepo = createRepositories(app.context.db.db).users;
    const stored = await usersRepo.findByUsername(username);
    expect(stored).not.toBeNull();
    expect(stored?.id).toBe(auth.user.id);
    expect(stored?.passwordHash).toMatch(/^v1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(stored?.passwordHash).not.toContain(TEST_PASSWORD);
    expect(stored?.passwordHash).not.toBe(TEST_PASSWORD);

    // 重复用户名：409 USERNAME_TAKEN，严格顶层错误体（无 details）。
    const duplicate = await call(app, 'POST', '/api/v1/auth/register', {
      body: { username, password: 'AnotherPass_99!', name: '重复用户' },
    });
    const duplicateError = expectApiError(duplicate, 409, 'USERNAME_TAKEN');
    expect(Object.keys(duplicateError).sort()).toEqual(['code', 'message']);
    expect((await usersRepo.findByUsername(username))?.id).toBe(auth.user.id);

    // 最小合法边界：用户名 3 位、密码 6 位必须被接受。
    const minBoundary = await call(app, 'POST', '/api/v1/auth/register', {
      body: { username: 'abc', password: '123456' },
    });
    expect(minBoundary.status).toBe(201);
    const boundaryAuth = AuthResponseSchema.parse(minBoundary.body);
    expect(boundaryAuth.user).toMatchObject({ username: 'abc', isGuest: false });

    // 非法用户名 / 弱密码 / 超长输入：400 VALIDATION_ERROR + details.issues 指向字段。
    const invalidCases: Array<{ label: string; body: Record<string, unknown>; path: string }> = [
      { label: '用户名过短', body: { username: 'ab', password: 'ValidPass_123' }, path: 'username' },
      { label: '用户名含非法字符', body: { username: 'bad-name!', password: 'ValidPass_123' }, path: 'username' },
      { label: '用户名超长', body: { username: 'u'.repeat(33), password: 'ValidPass_123' }, path: 'username' },
      { label: '弱密码 5 位', body: { username: 'valid_name', password: '12345' }, path: 'password' },
      { label: '密码超长', body: { username: 'valid_name', password: 'p'.repeat(129) }, path: 'password' },
    ];
    for (const item of invalidCases) {
      const invalid = await call(app, 'POST', '/api/v1/auth/register', { body: item.body });
      const parsed = expectApiError(invalid, 400, 'VALIDATION_ERROR');
      expect(Object.keys(parsed).sort(), item.label).toEqual(['code', 'details', 'message']);
      const details = parsed.details as { issues?: Array<{ path?: unknown; message?: unknown }> } | undefined;
      expect(Array.isArray(details?.issues), `${item.label} 缺少 details.issues`).toBe(true);
      expect(
        details?.issues?.some((issue) => issue.path === item.path && typeof issue.message === 'string'),
        `${item.label} 的 details.issues 应包含 path=${item.path}；实际=${JSON.stringify(details)}`,
      ).toBe(true);
    }

    // 错误条件：请求体不是合法 JSON 时同样只返回顶层统一错误体。
    const malformed = await call(app, 'POST', '/api/v1/auth/register', { rawBody: '{"username":' });
    const malformedError = expectApiError(malformed, 400, 'VALIDATION_ERROR');
    expect(Object.keys(malformedError).sort()).toEqual(['code', 'message']);

    // 所有非法/重复/畸形请求均不得留下幽灵用户：仅第一次注册与最小边界两次成功。
    const countRow = await app.context.db.client.execute('SELECT COUNT(*) AS count FROM users');
    expect(Number(countRow.rows[0]?.count)).toBe(2);
  }, 30_000);

  it('登录：200 返回新 token 且可访问受保护接口；错误密码与不存在用户统一 401 INVALID_CREDENTIALS', async () => {
    const { app, clock } = await openEnv();
    const username = 'auth_login_1';
    const registered = await registerUser(app, username, TEST_PASSWORD, '登录测试');
    clock.advance(1000);

    const loginResult = await call(app, 'POST', '/api/v1/auth/login', {
      body: { username, password: TEST_PASSWORD },
    });
    expect(loginResult.status).toBe(200);
    const login = AuthResponseSchema.parse(loginResult.body);
    expect(login.token).not.toBe(registered.token);
    expect(login.user).toEqual(registered.user);
    expect(login.playerId).toBe(registered.playerId);
    expect(login.expiresAt).toBe(clock.now() + TEST_TTL_SEC * 1000);

    const state = await fetchState(app, login.token);
    expect(state.player.id).toBe(login.playerId);
    expect(state.player.userId).toBe(login.user.id);
    expect(state.player.name).toBe('登录测试');
    // 旧 token 在有效期内仍可用，但新 token 必须是独立签发并真实可鉴权。
    expect((await fetchState(app, registered.token)).player.id).toBe(registered.playerId);

    const wrongPassword = await call(app, 'POST', '/api/v1/auth/login', {
      body: { username, password: 'WrongPass_42!' },
    });
    const wrongError = expectApiError(wrongPassword, 401, 'INVALID_CREDENTIALS');
    expect(Object.keys(wrongError).sort()).toEqual(['code', 'message']);

    const missingUser = await call(app, 'POST', '/api/v1/auth/login', {
      body: { username: 'no_such_user', password: TEST_PASSWORD },
    });
    const missingError = expectApiError(missingUser, 401, 'INVALID_CREDENTIALS');
    expect(Object.keys(missingError).sort()).toEqual(['code', 'message']);
    // 不泄露用户名是否存在：两种失败对外消息一致。
    expect(missingError.message).toBe(wrongError.message);
  }, 30_000);

  it('过期 JWT：到期前一秒可用、到达 exp 边界 401 UNAUTHORIZED，重新登录获得可用新 token', async () => {
    const { app, clock } = await openEnv({ jwtTtlSec: 60 });
    const registered = await registerUser(app, 'auth_expiry_1');
    expect(registered.expiresAt).toBe(BASE_TIME + 60_000);

    clock.advance(59_000);
    expect((await fetchState(app, registered.token)).player.id).toBe(registered.playerId);

    clock.advance(1_000);
    const expired = await call(app, 'GET', '/api/v1/player/state', { token: registered.token });
    const expiredError = expectApiError(expired, 401, 'UNAUTHORIZED');
    expect(Object.keys(expiredError).sort()).toEqual(['code', 'message']);

    const relogin = await call(app, 'POST', '/api/v1/auth/login', {
      body: { username: 'auth_expiry_1', password: TEST_PASSWORD },
    });
    expect(relogin.status).toBe(200);
    const fresh = AuthResponseSchema.parse(relogin.body);
    expect(fresh.token).not.toBe(registered.token);
    expect(fresh.expiresAt).toBe(clock.now() + 60_000);
    expect((await fetchState(app, fresh.token)).player.id).toBe(registered.playerId);
  }, 30_000);

  it('篡改签名 / 畸形 token / 无 token / 非 Bearer 访问受保护接口一律 401，且请求不产生副作用', async () => {
    const { app } = await openEnv();
    const auth = await registerUser(app, 'auth_tamper_1');
    const tampered = tamperSignature(auth.token);

    const cases: Array<{ label: string; options: CallOptions }> = [
      { label: '无 Authorization', options: {} },
      { label: '非 Bearer 方案', options: { authorization: `Basic ${auth.token}` } },
      { label: '畸形 token（非三段）', options: { token: 'not-a-jwt' } },
      { label: '篡改签名', options: { token: tampered } },
    ];
    for (const item of cases) {
      const result = await call(app, 'GET', '/api/v1/player/state', item.options);
      const error = expectApiError(result, 401, 'UNAUTHORIZED');
      expect(Object.keys(error).sort(), item.label).toEqual(['code', 'message']);
    }

    // POST 写接口也必须被 preHandler 拦截，不能只保护 GET。
    const noAuthCheckin = await call(app, 'POST', '/api/v1/player/checkin', { body: {} });
    expect(Object.keys(expectApiError(noAuthCheckin, 401, 'UNAUTHORIZED')).sort()).toEqual(['code', 'message']);
    const badAuthCheckin = await call(app, 'POST', '/api/v1/player/checkin', { token: tampered, body: {} });
    expect(Object.keys(expectApiError(badAuthCheckin, 401, 'UNAUTHORIZED')).sort()).toEqual(['code', 'message']);

    // 被拦截的签到未写入任何状态；合法 token 仍正常。
    const state = await fetchState(app, auth.token);
    expect(state.player.id).toBe(auth.playerId);
    expect(state.player.checkedInToday).toBe(false);
    expect(state.player.copper).toBe(1500);
  }, 30_000);

  /* ---------------------------------------------------------------------- */
  /* 2. 鉴权隔离                                                             */
  /* ---------------------------------------------------------------------- */

  it('鉴权隔离：两名用户只能读取/修改自己的 player，跨用户 replay 与事件访问被拒绝', async () => {
    const { app } = await openEnv();
    const alice = await registerUser(app, 'auth_iso_alice', TEST_PASSWORD, '爱丽丝');
    const bob = await registerUser(app, 'auth_iso_bob', TEST_PASSWORD, '鲍勃');
    expect(alice.playerId).not.toBe(bob.playerId);
    expect(alice.user.id).not.toBe(bob.user.id);

    const aliceState = await fetchState(app, alice.token);
    const bobState = await fetchState(app, bob.token);
    expect(aliceState.player).toMatchObject({ id: alice.playerId, userId: alice.user.id, name: '爱丽丝' });
    expect(bobState.player).toMatchObject({ id: bob.playerId, userId: bob.user.id, name: '鲍勃' });
    expect(aliceState.player.id).not.toBe(bobState.player.id);

    // A 签到只改变 A 的资产，B 的读取结果必须保持初始值（WP5a 社交签到需 Lv.12）。
    await app.context.db.client.execute({
      sql: 'UPDATE players SET level = 12 WHERE id = ?',
      args: [alice.playerId],
    });
    const checkinRes = await call(app, 'POST', '/api/v1/player/checkin', { token: alice.token, body: {} });
    expect(checkinRes.status).toBe(200);
    const checkin = PlayerCheckinResponseSchema.parse(checkinRes.body);
    expect(checkin.playerState.player.id).toBe(alice.playerId);
    expect(checkin.playerState.player.checkedInToday).toBe(true);
    expect(checkin.playerState.player.copper).toBe(1700);
    expect(checkin.playerState.player.gold).toBe(110);
    const bobAfterCheckin = await fetchState(app, bob.token);
    expect(bobAfterCheckin.player).toMatchObject({
      id: bob.playerId,
      checkedInToday: false,
      copper: 1500,
      gold: 100,
    });

    // B 打关卡生成自己的 replay；A 不能读取，B 自己仍可读取，且记录归属未被篡改。
    const challengeRes = await call(app, 'POST', '/api/v1/campaign/challenge', {
      token: bob.token,
      body: { stageId: 'stage_1_1' },
    });
    expect(challengeRes.status, `挑战应成功：${JSON.stringify(challengeRes.body)}`).toBe(200);
    const challenge = CampaignResultResponseSchema.parse(challengeRes.body);
    expect(challenge.replayId).not.toBeNull();
    const replayId = challenge.replayId as string;

    const crossReplay = await call(app, 'GET', `/api/v1/replays/${encodeURIComponent(replayId)}`, {
      token: alice.token,
    });
    const crossReplayError = expectApiError(crossReplay, 404, 'REPLAY_NOT_FOUND');
    expect(Object.keys(crossReplayError).sort()).toEqual(['code', 'message']);

    const ownReplayRes = await call(app, 'GET', `/api/v1/replays/${encodeURIComponent(replayId)}`, {
      token: bob.token,
    });
    expect(ownReplayRes.status).toBe(200);
    const ownReplay = ReplayResponseSchema.parse(ownReplayRes.body);
    expect(ownReplay).toMatchObject({ id: replayId, playerId: bob.playerId, stageId: 'stage_1_1' });

    // 事件归属：B 操作 A 的事件必须 404 EVENT_NOT_FOUND，A 的事件保持 ACTIVE。
    const aliveBefore = await fetchState(app, alice.token);
    const aliceEvent = aliveBefore.events.find((event) => event.status === 'ACTIVE');
    expect(aliceEvent, 'Alice 应有可交互事件').toBeDefined();
    const eventId = (aliceEvent as NonNullable<typeof aliceEvent>).id;
    const crossEvent = await call(app, 'POST', `/api/v1/capital/events/${encodeURIComponent(eventId)}/interact`, {
      token: bob.token,
      body: {},
    });
    const crossEventError = expectApiError(crossEvent, 404, 'EVENT_NOT_FOUND');
    expect(Object.keys(crossEventError).sort()).toEqual(['code', 'message']);

    const aliceAfter = await fetchState(app, alice.token);
    expect(aliceAfter.events.find((event) => event.id === eventId)?.status).toBe('ACTIVE');
  }, 30_000);

  /* ---------------------------------------------------------------------- */
  /* 3. WebSocket：握手鉴权 / 协议 / 订阅 / 推送 / 退订 / 原生心跳                   */
  /* ---------------------------------------------------------------------- */

  it('WS 握手鉴权：无 token、坏 token、篡改签名均收到真实 HTTP 401 且不升级', async () => {
    const { app } = await openEnv();
    const auth = await registerUser(app, 'ws_reject_1');
    const { wsUrl } = await listenForWs(app);
    const tampered = tamperSignature(auth.token);

    const attempts: Array<{ label: string; url: string; options: WsClientOptions }> = [
      { label: '无 token', url: wsUrl, options: {} },
      { label: '查询参数坏 token', url: `${wsUrl}?token=${encodeURIComponent('not-a-jwt')}`, options: {} },
      { label: 'Authorization 头篡改签名', url: wsUrl, options: { headers: { Authorization: `Bearer ${tampered}` } } },
    ];
    for (const item of attempts) {
      const response = await expectWsRejected(item.url, item.options);
      expect(response.statusCode, `${item.label} 应被 HTTP 401 拒绝，body=${response.body}`).toBe(401);
      expect(headerValue(response.headers, 'content-type'), item.label).toMatch(/application\/json/);
      const errorResult: ApiResult = {
        status: response.statusCode,
        body: parseHandshakeJson(response),
        headers: response.headers,
      };
      const error = expectApiError(errorResult, 401, 'UNAUTHORIZED');
      expect(Object.keys(error).sort(), item.label).toEqual(['code', 'message']);
    }
    expect(app.wsHub.connectionCount()).toBe(0);
  }, 30_000);

  it('WS Authorization 头：hello / 应用 ping-pong / subscribe / sendToPlayer 推送 / 非法消息 / unsubscribe 后不再收到', async () => {
    const { app, clock } = await openEnv();
    const auth = await registerUser(app, 'ws_header_1');
    const { wsUrl } = await listenForWs(app);
    const probe = await connectWs(wsUrl, { headers: { Authorization: `Bearer ${auth.token}` } });

    const hello = await probe.waitForMessage((m) => m.type === 'hello', 'hello');
    expect(Object.keys(hello).sort()).toEqual(['heartbeatIntervalMs', 'playerId', 'serverTime', 'type', 'userId']);
    WsServerMessageSchema.parse(hello);
    expect(hello).toEqual({
      type: 'hello',
      userId: auth.user.id,
      playerId: auth.playerId,
      heartbeatIntervalMs: HEARTBEAT_MS,
      serverTime: clock.now(),
    });

    // 应用层 ping：clientTime 必须原样回显，serverTime 来自注入时钟。
    const clientTime = clock.now() - 12345;
    probe.socket.send(JSON.stringify({ type: 'ping', clientTime }));
    const pong = await probe.waitForMessage(
      (m) => m.type === 'pong' && m.clientTime === clientTime,
      '应用 pong 回显 clientTime',
    );
    expect(Object.keys(pong).sort()).toEqual(['clientTime', 'serverTime', 'type']);
    WsServerMessageSchema.parse(pong);
    expect(pong).toEqual({ type: 'pong', clientTime, serverTime: clock.now() });

    // 订阅 chat 并收到确认。
    probe.socket.send(JSON.stringify({ type: 'subscribe', channels: ['chat'] }));
    const subscribed = await probe.waitForMessage(
      (m) => m.type === 'subscribed' && Array.isArray(m.channels) && m.channels.includes('chat'),
      'subscribed chat',
    );
    expect(subscribed).toEqual({ type: 'subscribed', channels: ['chat'] });

    // 实时推送：仅玩家属主且订阅 chat 的连接能收到 notification。
    expect(app.wsHub.sendToPlayer(auth.playerId, 'chat', 'test:event', { x: 1 })).toBe(1);
    const notification = await probe.waitForMessage(
      (m) => m.type === 'notification' && m.event === 'test:event',
      'chat notification',
    );
    expect(Object.keys(notification).sort()).toEqual(['channel', 'event', 'payload', 'serverTime', 'type']);
    WsServerMessageSchema.parse(notification);
    expect(notification).toEqual({
      type: 'notification',
      channel: 'chat',
      event: 'test:event',
      payload: { x: 1 },
      serverTime: clock.now(),
    });

    // 非法 JSON。
    probe.socket.send('{not-json');
    const invalidJson = await probe.waitForMessage(
      (m) => m.type === 'error' && typeof m.message === 'string' && m.message.includes('JSON'),
      '非法 JSON 的 VALIDATION_ERROR',
    );
    WsServerMessageSchema.parse(invalidJson);
    expect(Object.keys(invalidJson).sort()).toEqual(['code', 'message', 'type']);
    expect(invalidJson).toMatchObject({ type: 'error', code: 'VALIDATION_ERROR' });
    expect(typeof invalidJson.message).toBe('string');
    expect((invalidJson.message as string).length).toBeGreaterThan(0);

    // 未知 type。
    probe.socket.send(JSON.stringify({ type: 'no_such_type', value: 1 }));
    const unknownType = await probe.waitForMessage(
      (m) => m.type === 'error' && typeof m.message === 'string' && m.message.includes('统一 WS 协议'),
      '未知 type 的 VALIDATION_ERROR',
    );
    WsServerMessageSchema.parse(unknownType);
    expect(Object.keys(unknownType).sort()).toEqual(['code', 'message', 'type']);
    expect(unknownType).toMatchObject({ type: 'error', code: 'VALIDATION_ERROR' });

    // 退订 chat 后确认；之后发送给该玩家的 chat 通知不得送达。
    probe.socket.send(JSON.stringify({ type: 'unsubscribe', channels: ['chat'] }));
    const unsubscribed = await probe.waitForMessage(
      (m) => m.type === 'unsubscribed' && Array.isArray(m.channels) && m.channels.includes('chat'),
      'unsubscribed chat',
    );
    expect(unsubscribed).toEqual({ type: 'unsubscribed', channels: ['chat'] });

    const cutoff = probe.messages.length;
    expect(app.wsHub.sendToPlayer(auth.playerId, 'chat', 'test:after-unsubscribe', { x: 2 })).toBe(0);
    // 顺序屏障：同一连接上若前面有误投通知，必然先于该 pong 到达；收到 pong 后检查切片即可。
    const markerTime = clock.now() + 777;
    probe.socket.send(JSON.stringify({ type: 'ping', clientTime: markerTime }));
    const markerPong = await probe.waitForMessage(
      (m) => m.type === 'pong' && m.clientTime === markerTime,
      '退订后的顺序屏障 pong',
    );
    expect(markerPong.clientTime).toBe(markerTime);
    const afterUnsubscribe = probe.messages.slice(cutoff);
    expect(afterUnsubscribe.some((m) => m.type === 'notification' && m.channel === 'chat')).toBe(false);
    expect(probe.messages.filter((m) => m.type === 'notification')).toHaveLength(1);
    expect(probe.socket.readyState).toBe(WS_OPEN);

    await closeWsProbe(probe);
  }, 30_000);

  it('WS ?token= 握手：原生 ping/pong 心跳跨多个周期保活，期间按小于心跳间隔发送应用 ping 仍持续响应', async () => {
    const { app, clock } = await openEnv({ heartbeatIntervalMs: HEARTBEAT_MS });
    const auth = await registerUser(app, 'ws_query_heartbeat_1');
    const { wsUrl } = await listenForWs(app);
    const probe = await connectWs(`${wsUrl}?token=${encodeURIComponent(auth.token)}`, { autoPong: true });

    const hello = await probe.waitForMessage((m) => m.type === 'hello', 'hello（查询参数鉴权）');
    expect(hello).toEqual({
      type: 'hello',
      userId: auth.user.id,
      playerId: auth.playerId,
      heartbeatIntervalMs: HEARTBEAT_MS,
      serverTime: clock.now(),
    });

    // 不发送应用层 ping，仅依赖 ws 客户端对服务端原生 ping 的自动 pong：
    // 服务端在连续心跳周期里必须保持连接；若 pong 未被处理，会在第二个周期被 terminate。
    await probe.waitFor(() => probe.pingTimes.length >= 2, '至少收到 2 个原生 ping 帧', 2000);
    expect(probe.socket.readyState).toBe(WS_OPEN);
    expect(probe.closeInfo).toBeNull();

    // 反向验证原生 pong：客户端主动发原生 ping，服务端 ws 自动回 pong。
    const pongsBefore = probe.nativePongTimes.length;
    probe.socket.ping();
    await probe.waitFor(() => probe.nativePongTimes.length > pongsBefore, '原生 pong 帧', 1000);

    // 每隔 20ms（< heartbeatIntervalMs=50ms）发送应用 ping，所有 pong 均回显各自 clientTime。
    for (let index = 0; index < 6; index += 1) {
      const clientTime = BASE_TIME + index;
      probe.socket.send(JSON.stringify({ type: 'ping', clientTime }));
      const pong = await probe.waitForMessage(
        (m) => m.type === 'pong' && m.clientTime === clientTime,
        `应用 pong #${index}`,
      );
      expect(pong).toEqual({ type: 'pong', clientTime, serverTime: clock.now() });
      await delay(20);
    }
    expect(probe.socket.readyState).toBe(WS_OPEN);
    expect(probe.closeInfo).toBeNull();

    // 再等待超过两个心跳周期（不主动发应用 ping），连接仍必须存活且原生 ping 仍在继续。
    const pingsBeforeWait = probe.pingTimes.length;
    await delay(HEARTBEAT_MS * 2 + 30);
    expect(probe.socket.readyState).toBe(WS_OPEN);
    expect(probe.closeInfo).toBeNull();
    expect(probe.pingTimes.length).toBeGreaterThan(pingsBeforeWait);

    // 等待后应用层依旧可用。
    const finalTime = clock.now() + 9999;
    probe.socket.send(JSON.stringify({ type: 'ping', clientTime: finalTime }));
    const finalPong = await probe.waitForMessage(
      (m) => m.type === 'pong' && m.clientTime === finalTime,
      '保活等待后的应用 pong',
    );
    expect(finalPong).toEqual({ type: 'pong', clientTime: finalTime, serverTime: clock.now() });

    await closeWsProbe(probe);
  }, 30_000);

  /* ---------------------------------------------------------------------- */
  /* 4. table-loader                                                         */
  /* ---------------------------------------------------------------------- */

  it('配置表：真实 seed 加载成功，顶层对象、七个数组、全部行与嵌套对象均被冻结且只读', async () => {
    const tables = await loadTables({ tablesDir: SEED_DIR });
    expect(path.resolve(tables.dir)).toBe(path.resolve(SEED_DIR));
    expect(Object.isFrozen(tables), 'LoadedTables 顶层应冻结').toBe(true);

    const tableKeys = ['heroes', 'skills', 'stages', 'buildings', 'items', 'starSpirits', 'techTree'] as const;
    let totalRows = 0;
    for (const key of tableKeys) {
      const rows = tables[key];
      expect(Array.isArray(rows), `${key} 应为数组`).toBe(true);
      expect(rows.length, `${key} 不应为空`).toBeGreaterThan(0);
      expect(Object.isFrozen(rows), `${key} 数组应冻结`).toBe(true);
      for (const row of rows) {
        expect(Object.isFrozen(row), `${key} 的行对象应冻结`).toBe(true);
        totalRows += 1;
      }
    }
    expect(totalRows).toBeGreaterThan(0);

    // 嵌套对象 / 数组同样冻结（深度冻结，不只是表层）。
    const hero = tables.heroes[0];
    expect(hero).toBeDefined();
    if (!hero) throw new Error('seed heroes 为空');
    expect(Object.isFrozen(hero.skillIds)).toBe(true);
    expect(Object.isFrozen(hero.base)).toBe(true);
    expect(Object.isFrozen(hero.growth)).toBe(true);
    expect(tables.heroesById.get(hero.id)).toBe(hero);

    const building = tables.buildings[0];
    expect(building).toBeDefined();
    if (!building) throw new Error('seed buildings 为空');
    expect(Object.isFrozen(building.levels)).toBe(true);
    expect(building.levels.length).toBeGreaterThan(0);
    expect(Object.isFrozen(building.levels[0])).toBe(true);
    expect(tables.buildingsByType.get(building.type)).toBe(building);

    const stage = tables.stages[0];
    expect(stage).toBeDefined();
    if (!stage) throw new Error('seed stages 为空');
    expect(Object.isFrozen(stage.enemies)).toBe(true);
    expect(stage.enemies.length).toBeGreaterThan(0);
    expect(Object.isFrozen(stage.enemies[0])).toBe(true);
    expect(Object.isFrozen(stage.firstClearRewards)).toBe(true);
    expect(Object.isFrozen(stage.clearRewards)).toBe(true);
    expect(Object.isFrozen(stage.firstClearRewards[0])).toBe(true);
    expect(tables.stagesById.get(stage.id)).toBe(stage);

    for (const map of [
      tables.heroesById,
      tables.skillsById,
      tables.stagesById,
      tables.buildingsByType,
      tables.itemsById,
      tables.starSpiritsById,
      tables.techById,
    ]) {
      expect(Object.isFrozen(map)).toBe(true);
    }

    // 运行时篡改被拒绝，原值保持不变。
    const frozenHero = tables.heroes[0] as (typeof tables.heroes)[number];
    const originalHeroId = frozenHero.id;
    const heroCount = tables.heroes.length;
    expect(() => {
      (tables.heroes as unknown as unknown[]).push({});
    }).toThrow(TypeError);
    expect(() => {
      (frozenHero as unknown as Record<string, unknown>).id = 'mutated';
    }).toThrow(TypeError);
    expect(tables.heroes).toHaveLength(heroCount);
    expect(frozenHero.id).toBe(originalHeroId);
  }, 30_000);

  async function copySeedToTemp(prefix: string): Promise<string> {
    const root = await makeTempDir(prefix);
    const tablesDir = path.join(root, 'seed');
    await cp(SEED_DIR, tablesDir, { recursive: true });
    return tablesDir;
  }

  it('配置表：临时副本单文件 JSON 语法错误时 loadTables 与 buildApp 均 reject，且失败启动不创建数据库文件', async () => {
    const tablesDir = await copySeedToTemp('js-tables-syntax-');
    await writeFile(path.join(tablesDir, 'buildings.json'), '{"broken": [', 'utf8');

    await expect(loadTables({ tablesDir })).rejects.toThrow(/配置表 buildings\.json JSON 解析失败/);

    const dbPath = path.join(path.dirname(tablesDir), 'invalid-syntax.db');
    await expect(
      buildApp({
        logger: false,
        tablesDir,
        databaseUrl: `file:${dbPath}`,
        jwtSecret: TEST_JWT_SECRET,
      }),
    ).rejects.toThrow(/配置表 buildings\.json JSON 解析失败/);
    await expect(stat(dbPath)).rejects.toMatchObject({ code: 'ENOENT' });
  }, 30_000);

  it('配置表：临时副本缺少必填字段（skills.name）时 reject，错误信息含文件名与具体字段路径', async () => {
    const tablesDir = await copySeedToTemp('js-tables-schema-');
    const skillsPath = path.join(tablesDir, 'skills.json');
    const rows = JSON.parse(await readFile(skillsPath, 'utf8')) as Array<Record<string, unknown>>;
    const first = rows[0];
    expect(first, 'skills.json 应包含首行').toBeDefined();
    if (!first) throw new Error('skills.json 缺少首行');
    delete first.name;
    await writeFile(skillsPath, JSON.stringify(rows), 'utf8');

    await expect(loadTables({ tablesDir })).rejects.toThrow(/配置表 skills\.json 格式校验失败：0\.name/);
  }, 30_000);

  it('配置表：临时副本出现非法跨表引用（heroes.skillIds 指向不存在的技能）时 reject，信息指明源文件与引用值', async () => {
    const tablesDir = await copySeedToTemp('js-tables-ref-');
    const heroesPath = path.join(tablesDir, 'heroes.json');
    const rows = JSON.parse(await readFile(heroesPath, 'utf8')) as Array<Record<string, unknown>>;
    const first = rows[0];
    expect(first, 'heroes.json 应包含首行').toBeDefined();
    if (!first) throw new Error('heroes.json 缺少首行');
    const heroId = String(first.id);
    first.skillIds = ['skill_missing_for_test'];
    await writeFile(heroesPath, JSON.stringify(rows), 'utf8');

    await expect(loadTables({ tablesDir })).rejects.toThrow(
      new RegExp(`heroes\\.json: 武将 ${heroId} 引用了不存在的技能 skill_missing_for_test`),
    );
  }, 30_000);

  it('配置表：非法 TABLES_DIR 不存在时 loadTables 与 buildApp 均 reject，且失败启动不创建数据库文件', async () => {
    const root = await makeTempDir('js-tables-missing-');
    const missingDir = path.join(root, 'does-not-exist');

    await expect(loadTables({ tablesDir: missingDir })).rejects.toThrow(/无法读取配置表 heroes\.json/);

    const dbPath = path.join(root, 'never-created.db');
    await expect(
      buildApp({
        logger: false,
        tablesDir: missingDir,
        databaseUrl: `file:${dbPath}`,
        jwtSecret: TEST_JWT_SECRET,
      }),
    ).rejects.toThrow(/无法读取配置表 heroes\.json/);
    await expect(stat(dbPath)).rejects.toMatchObject({ code: 'ENOENT' });
  }, 30_000);

  /* ---------------------------------------------------------------------- */
  /* 5. SQLite 约束与事务                                                     */
  /* ---------------------------------------------------------------------- */

  it('SQLite 约束：WAL 与 foreign_keys=1 在事务连接内实际生效；引用不存在 playerId 的建筑行触发 FOREIGN KEY 失败且不落库', async () => {
    const { app, clock } = await openEnv();

    const journal = await app.context.db.client.execute('PRAGMA journal_mode');
    expect(String(journal.rows[0]?.journal_mode).toLowerCase()).toBe('wal');
    const foreignKeys = await app.context.db.client.execute('PRAGMA foreign_keys');
    expect(Number(foreignKeys.rows[0]?.foreign_keys)).toBe(1);

    const missingPlayerId = '00000000-0000-4000-8000-0000000000aa';
    const repos = createRepositories(app.context.db.db);
    expect(await repos.buildings.listByPlayer(missingPlayerId)).toEqual([]);

    let foreignKeysInsideTransaction: number | null = null;
    let fkFailure: unknown = null;
    try {
      await app.context.db.withTransaction(async (tx) => {
        const inside = await tx.run(sql`PRAGMA foreign_keys`);
        foreignKeysInsideTransaction = Number(inside.rows[0]?.foreign_keys);
        const txRepos = createRepositories(tx);
        await txRepos.buildings.createMany([
          {
            playerId: missingPlayerId,
            buildingType: 'MAIN_HALL',
            level: 1,
            lastCollectedAt: clock.now(),
            upgradeFinishAt: null,
            createdAt: clock.now(),
            updatedAt: clock.now(),
          },
        ]);
      });
    } catch (error) {
      fkFailure = error;
    }

    expect(foreignKeysInsideTransaction, '事务连接内 PRAGMA foreign_keys 应为 1').toBe(1);
    expect(fkFailure, '事务内插入不存在 playerId 应被 FOREIGN KEY 约束拒绝，但事务执行成功').not.toBeNull();
    expect(errorChainText(fkFailure)).toMatch(/FOREIGN KEY constraint failed/i);
    expect(await repos.buildings.listByPlayer(missingPlayerId)).toEqual([]);
  }, 30_000);

  it('SQLite 事务：withTransaction 回调内插入的有效 user 对事务可见，但回调抛错后整体回滚，users 表保持为空', async () => {
    const { app, clock } = await openEnv();
    const userId = 'rollback-user-probe';
    const marker = new Error('intentional rollback probe');
    let caught: unknown = null;
    try {
      await app.context.db.withTransaction(async (tx) => {
        const txRepos = createRepositories(tx);
        await txRepos.users.create({
          id: userId,
          username: 'rollback_probe',
          passwordHash: null,
          isGuest: true,
          createdAt: clock.now(),
          lastLoginAt: clock.now(),
        });
        const visibleInside = await txRepos.users.findById(userId);
        expect(visibleInside?.id, '插入后应在同一事务内可见').toBe(userId);
        throw marker;
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBe(marker);
    const repos = createRepositories(app.context.db.db);
    expect(await repos.users.findById(userId)).toBeNull();
    expect(await repos.users.findByUsername('rollback_probe')).toBeNull();
    const countRow = await app.context.db.client.execute('SELECT COUNT(*) AS count FROM users');
    expect(Number(countRow.rows[0]?.count)).toBe(0);
  }, 30_000);

  /* ---------------------------------------------------------------------- */
  /* 6. seed 幂等 / 默认数据                                                  */
  /* ---------------------------------------------------------------------- */

  it('初始数据：两次 POST /auth/guest 得到不同账号且默认状态符合规格；seedDemoPlayer 重复执行幂等', async () => {
    const { app, clock } = await openEnv();
    const firstRes = await call(app, 'POST', '/api/v1/auth/guest', { body: {} });
    expect(firstRes.status).toBe(201);
    const guestA = AuthResponseSchema.parse(firstRes.body);
    const secondRes = await call(app, 'POST', '/api/v1/auth/guest', { body: {} });
    expect(secondRes.status).toBe(201);
    const guestB = AuthResponseSchema.parse(secondRes.body);

    expect(guestB.user.id).not.toBe(guestA.user.id);
    expect(guestB.user.username).not.toBe(guestA.user.username);
    expect(guestB.playerId).not.toBe(guestA.playerId);
    expect(guestB.token).not.toBe(guestA.token);

    for (const guest of [guestA, guestB]) {
      expect(guest.tokenType).toBe('Bearer');
      expect(guest.user.isGuest).toBe(true);
      expect(guest.user.username).toMatch(/^guest_[0-9a-f]{16}$/);
      expect(guest.expiresAt).toBe(clock.now() + TEST_TTL_SEC * 1000);
      const state = await fetchState(app, guest.token);
      expect(state.player).toMatchObject({
        id: guest.playerId,
        userId: guest.user.id,
        name: '新手指挥官',
        level: 1,
        exp: 0,
        vipLevel: 0,
        copper: 1500,
        gold: 100,
        spirit: 100,
        stamina: 100,
        maxStamina: 120,
        friendship: 0,
        mainStageId: null,
        checkedInToday: false,
        checkinStreak: 0,
      });
      expect(state.player.combatPower).toBeGreaterThan(0);

      expect(state.buildings).toHaveLength(6);
      expect(state.buildings.every((building) => building.level === 1 && !building.isUpgrading)).toBe(true);
      expect(new Set(state.buildings.map((building) => building.buildingType))).toEqual(
        new Set(['MAIN_HALL', 'BARRACKS', 'BANK', 'SPIRIT_SPRING', 'FORGE', 'RECRUIT_HALL']),
      );

      expect(state.heroes.map((hero) => hero.templateId).sort()).toEqual(
        ['hero_guanyu', 'hero_main', 'hero_zhangfei'].sort(),
      );
      expect(state.heroes.filter((hero) => hero.isMainHero)).toHaveLength(1);
      expect(state.heroes.every((hero) => hero.level === 1 && hero.star === 1)).toBe(true);
      expect(state.formation.map((slot) => slot.slot)).toEqual([0, 1, 3]);
      expect(new Set(state.formation.map((slot) => slot.heroId))).toEqual(new Set(state.heroes.map((hero) => hero.id)));

      expect(state.inventory).toEqual([]);
      expect(state.campaign).toEqual([]);
      expect(state.events).toHaveLength(3);
      expect(state.events.every((event) => event.status === 'ACTIVE')).toBe(true);
      expect(new Set(state.events.map((event) => event.eventType))).toEqual(new Set(['BEAST', 'TREASURE', 'ORE']));
      expect(state.techSpirit).toEqual({ techLevels: {}, starSpiritNodes: {} });
    }

    // seedDemoPlayer 幂等：同一 username 再次执行返回同一账号/玩家且 created=false，不重复建号。
    const seedUsername = 'seed_idempotent_probe';
    const firstSeed = await seedDemoPlayer(app.context.db, app.context.tables, {
      now: clock.now(),
      username: seedUsername,
      name: '幂等验证',
    });
    expect(firstSeed).toMatchObject({ username: seedUsername, created: true });
    expect(firstSeed.userId.length).toBeGreaterThan(0);
    expect(firstSeed.playerId.length).toBeGreaterThan(0);

    const secondSeed = await seedDemoPlayer(app.context.db, app.context.tables, {
      now: clock.now(),
      username: seedUsername,
      name: '幂等验证',
    });
    expect(secondSeed).toEqual({
      userId: firstSeed.userId,
      playerId: firstSeed.playerId,
      username: seedUsername,
      created: false,
    });

    const repos = createRepositories(app.context.db.db);
    const seededUser = await repos.users.findByUsername(seedUsername);
    expect(seededUser).toMatchObject({
      id: firstSeed.userId,
      username: seedUsername,
      isGuest: true,
      passwordHash: null,
    });
    expect((await repos.players.findByUserId(firstSeed.userId))?.id).toBe(firstSeed.playerId);
    expect((await repos.players.findByUserId(firstSeed.userId))?.name).toBe('幂等验证');
    expect(await repos.buildings.listByPlayer(firstSeed.playerId)).toHaveLength(6);
    expect(await repos.heroes.listByPlayer(firstSeed.playerId)).toHaveLength(3);
    expect(await repos.events.listByPlayer(firstSeed.playerId)).toHaveLength(3);
    const seededUserCount = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS count FROM users WHERE username = ?',
      args: [seedUsername],
    });
    expect(Number(seededUserCount.rows[0]?.count)).toBe(1);
  }, 30_000);

  it('POST /auth/guest 支持可选自定义开局道号，纯空白回退默认名并拒绝非法输入', async () => {
    const { app } = await openEnv();

    const customRes = await call(app, 'POST', '/api/v1/auth/guest', { body: { name: '  云城少侠  ' } });
    expect(customRes.status).toBe(201);
    const customAuth = AuthResponseSchema.parse(customRes.body);
    const customState = await fetchState(app, customAuth.token);
    expect(customState.player.name).toBe('云城少侠');

    const blankRes = await call(app, 'POST', '/api/v1/auth/guest', { body: { name: '   ' } });
    expect(blankRes.status).toBe(201);
    const blankAuth = AuthResponseSchema.parse(blankRes.body);
    const blankState = await fetchState(app, blankAuth.token);
    expect(blankState.player.name).toBe('新手指挥官');

    const emptyRes = await call(app, 'POST', '/api/v1/auth/guest', { body: { name: '' } });
    expect(emptyRes.status).toBe(400);

    const tooLongRes = await call(app, 'POST', '/api/v1/auth/guest', { body: { name: '道'.repeat(25) } });
    expect(tooLongRes.status).toBe(400);

    const extraFieldRes = await call(app, 'POST', '/api/v1/auth/guest', { body: { extraField: 1 } });
    expect(extraFieldRes.status).toBe(400);
  }, 30_000);
});
