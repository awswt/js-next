/**
 * T7-C1 70 全服战报管理 后端测试（先红后绿）。
 * ref: PHASE-7-TASK-LIST §四 T7-C1 8. 先红后绿测试清单（#1~#9；#10 锁定 WS 订阅/广播口径）
 * ref: battle_report_storages (character_recent_limit=5, character_saved_limit=5, store_period_length=259200s)
 */
import { describe, expect, it } from 'vitest';
import type { FastifyInstance, InjectOptions } from 'fastify';
import {
  AuthResponseSchema,
  ChatHistoryResponseSchema,
  ENGINE_VERSION,
  EnsureReportShareResponseSchema,
  PublishReportChatResponseSchema,
  ReportFavoriteResponseSchema,
  ReportManagerBoardResponseSchema,
  ReportShareResponseSchema,
  ReportViewResponseSchema,
  WS_CHANNELS,
  WsClientMessageSchema,
  WsServerMessageSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const TEST_JWT_SECRET = 'wave7-report-mgr-test-secret-0123456789';
const DEFAULT_NOW = Date.UTC(2026, 11, 22, 8, 0, 0);

interface TestContext {
  app: FastifyInstance;
  setNow: (value: number) => void;
  now: () => number;
}

async function createTestApp(initialNow = DEFAULT_NOW): Promise<TestContext> {
  let current = initialNow;
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => current,
    seedGenerator: () => 123456,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  return {
    app,
    setNow: (value) => {
      current = value;
    },
    now: () => current,
  };
}

interface Player {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

async function registerPlayer(app: FastifyInstance, username: string): Promise<Player> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'wave7-report-password' },
  });
  expect(res.statusCode, res.body).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return {
    token: auth.token,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

function validReportJson(): string {
  return JSON.stringify({
    engineVersion: ENGINE_VERSION,
    mode: 'PVP',
    seed: 1,
    firstMover: 'PLAYER',
    maxRounds: 20,
    maxRage: 100,
    setupEvents: [],
    rounds: [],
    finalUnits: [],
    summary: {
      winnerSide: 'PLAYER',
      loserSide: 'ENEMY',
      outcomeReason: 'ANNIHILATION',
      roundsPlayed: 3,
      stars: 3,
      firstMover: 'PLAYER',
      playerSurvivors: 1,
      enemySurvivors: 0,
      playerHpPct: 50,
      enemyHpPct: 0,
      playerTotalDamage: 100,
      enemyTotalDamage: 10,
    },
  });
}

async function insertReport(
  app: FastifyInstance,
  playerId: string,
  reportId: string,
  createdAt: number,
  opponentId: string | null = null,
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).replays.create({
      id: reportId,
      playerId,
      opponentId,
      mode: 'PVP',
      stageId: 'arena',
      seed: 1,
      won: true,
      reportJson: validReportJson(),
      rewardsJson: '[]',
      createdAt,
    });
  });
}

async function inject<T>(
  app: FastifyInstance,
  schema: { parse: (value: unknown) => T },
  options: InjectOptions,
): Promise<T> {
  const res = await app.inject(options);
  expect(res.statusCode, res.body).toBe(200);
  return schema.parse(res.json());
}

describe('Wave 7C T7-C1 battle report manager', () => {
  it('#1 新玩家双栏为空且限额来自 battle_report_storages 真值', async () => {
    const ctx = await createTestApp();
    const a = await registerPlayer(ctx.app, 'rmgr_empty_a');
    const board = await inject(ctx.app, ReportManagerBoardResponseSchema, {
      method: 'GET',
      url: '/api/v1/reports/manager',
      headers: a.headers,
    });
    // ref: battle_report_storages: recent=5, saved=5, store_period_length=259200s=72h
    expect(board.recent).toEqual([]);
    expect(board.saved).toEqual([]);
    expect(board.limits).toEqual({ recentLimit: 5, savedLimit: 5, storePeriodHours: 72 });
    await ctx.app.close();
  });

  it('#2 最近战报最多 5 条且只取 72h 内，按时间倒序', async () => {
    const ctx = await createTestApp();
    const a = await registerPlayer(ctx.app, 'rmgr_recent_a');
    const now = ctx.now();
    const minute = 60_000;
    const hour = 3_600_000;
    const specs: Array<[string, number]> = [
      ['rp_2h', now - 120 * minute],
      ['rp_90m', now - 90 * minute],
      ['rp_60m', now - 60 * minute],
      ['rp_30m', now - 30 * minute],
      ['rp_10m', now - 10 * minute],
      ['rp_1m', now - 1 * minute],
      ['rp_old', now - 80 * hour],
    ];
    for (const [id, createdAt] of specs) await insertReport(ctx.app, a.playerId, id, createdAt);

    const board = await inject(ctx.app, ReportManagerBoardResponseSchema, {
      method: 'GET',
      url: '/api/v1/reports/manager',
      headers: a.headers,
    });
    // ref: battle_report_storages.character_recent_limit=5 + store_period_length=72h
    expect(board.recent.map((r) => r.id)).toEqual(['rp_1m', 'rp_10m', 'rp_30m', 'rp_60m', 'rp_90m']);
    expect(board.recent.some((r) => r.id === 'rp_old')).toBe(false);
    expect(board.recent.some((r) => r.id === 'rp_2h')).toBe(false);
    expect(board.recent.every((r) => r.isOwner)).toBe(true);
    await ctx.app.close();
  });

  it('#3 收藏满 5 成功，第 6 条 409 且文案/原因精确，第 6 条仍未收藏', async () => {
    const ctx = await createTestApp();
    const a = await registerPlayer(ctx.app, 'rmgr_fav_a');
    const now = ctx.now();
    const ids = ['rp_1', 'rp_2', 'rp_3', 'rp_4', 'rp_5', 'rp_6'];
    for (let i = 0; i < ids.length; i += 1) await insertReport(ctx.app, a.playerId, ids[i]!, now - (i + 1) * 1000);
    for (const id of ids.slice(0, 5)) {
      const fav = await inject(ctx.app, ReportFavoriteResponseSchema, {
        method: 'POST',
        url: `/api/v1/reports/${id}/favorite`,
        headers: a.headers,
        payload: { favorite: true },
      });
      expect(fav.favorite).toBe(true);
    }
    const sixth = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/reports/${ids[5]}/favorite`,
      headers: a.headers,
      payload: { favorite: true },
    });
    // ref: texts id 745 saved_full 「保存战报数量已满，无法继续保存」 + character_saved_limit=5
    expect(sixth.statusCode).toBe(409);
    const body = sixth.json() as { code: string; message: string; details?: { reason?: string; limit?: number; textId?: number } };
    expect(body.code).toBe('CONFLICT');
    expect(body.message).toBe('保存战报数量已满，无法继续保存');
    expect(body.details?.reason).toBe('SAVED_LIMIT');
    expect(body.details?.limit).toBe(5);
    expect(body.details?.textId).toBe(745);

    const board = await inject(ctx.app, ReportManagerBoardResponseSchema, {
      method: 'GET',
      url: '/api/v1/reports/manager',
      headers: a.headers,
    });
    expect(board.saved).toHaveLength(5);
    expect(board.saved.some((r) => r.id === ids[5])).toBe(false);
    await ctx.app.close();
  });

  it('#4 已收藏重复请求幂等短路不触发满员；取消后腾位可收藏第 6 条', async () => {
    const ctx = await createTestApp();
    const a = await registerPlayer(ctx.app, 'rmgr_idem_a');
    const now = ctx.now();
    const ids = ['rp_i1', 'rp_i2', 'rp_i3', 'rp_i4', 'rp_i5', 'rp_i6'];
    for (let i = 0; i < ids.length; i += 1) await insertReport(ctx.app, a.playerId, ids[i]!, now - (i + 1) * 1000);
    for (const id of ids.slice(0, 5)) {
      await inject(ctx.app, ReportFavoriteResponseSchema, {
        method: 'POST',
        url: `/api/v1/reports/${id}/favorite`,
        headers: a.headers,
        payload: { favorite: true },
      });
    }
    // 满员后重复收藏已收藏项：幂等 200
    const dup = await inject(ctx.app, ReportFavoriteResponseSchema, {
      method: 'POST',
      url: `/api/v1/reports/${ids[0]}/favorite`,
      headers: a.headers,
      payload: { favorite: true },
    });
    expect(dup.favorite).toBe(true);

    // 取消收藏腾位 → 200
    const unfav = await inject(ctx.app, ReportFavoriteResponseSchema, {
      method: 'DELETE',
      url: `/api/v1/reports/${ids[0]}/favorite`,
      headers: a.headers,
    });
    expect(unfav.favorite).toBe(false);

    // 再收藏第 6 条成功
    const sixth = await inject(ctx.app, ReportFavoriteResponseSchema, {
      method: 'POST',
      url: `/api/v1/reports/${ids[5]}/favorite`,
      headers: a.headers,
      payload: { favorite: true },
    });
    expect(sixth.favorite).toBe(true);
    const board = await inject(ctx.app, ReportManagerBoardResponseSchema, {
      method: 'GET',
      url: '/api/v1/reports/manager',
      headers: a.headers,
    });
    expect(board.saved).toHaveLength(5);
    expect(board.saved.some((r) => r.id === ids[5])).toBe(true);
    await ctx.app.close();
  });

  it('#5 72h 收藏名额自动释放（73h 前收藏被过滤且不占名额）', async () => {
    const ctx = await createTestApp();
    const a = await registerPlayer(ctx.app, 'rmgr_expire_a');
    const now = ctx.now();
    const hour = 3_600_000;
    const all = ['rp_e1', 'rp_e2', 'rp_e3', 'rp_e4', 'rp_e5', 'rp_e6', 'rp_e7'];
    for (let i = 0; i < all.length; i += 1) await insertReport(ctx.app, a.playerId, all[i]!, now - (i + 1) * 1000);
    for (const id of all.slice(0, 5)) {
      await inject(ctx.app, ReportFavoriteResponseSchema, {
        method: 'POST',
        url: `/api/v1/reports/${id}/favorite`,
        headers: a.headers,
        payload: { favorite: true },
      });
    }
    // 把第 5 条收藏 link 的 updatedAt 改为 73h 前
    await ctx.app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const link = await repos.wp15.reportLinks.findByReportAndPlayer(all[4]!, a.playerId);
      expect(link).not.toBeNull();
      await repos.wp15.reportLinks.updateById(link!.id, { updatedAt: now - 73 * hour });
    });
    const board = await inject(ctx.app, ReportManagerBoardResponseSchema, {
      method: 'GET',
      url: '/api/v1/reports/manager',
      headers: a.headers,
    });
    // ref: battle_report_storages.store_period_length=259200s=72h
    expect(board.saved).toHaveLength(4);
    expect(board.saved.some((r) => r.id === all[4])).toBe(false);
    // 旧收藏不占名额 → 新收藏成功
    const next = await inject(ctx.app, ReportFavoriteResponseSchema, {
      method: 'POST',
      url: `/api/v1/reports/${all[5]}/favorite`,
      headers: a.headers,
      payload: { favorite: true },
    });
    expect(next.favorite).toBe(true);
    await ctx.app.close();
  });

  it('#6 旧分享契约 viewPath 仍指向 /api/v1/reports/:id/view?token=', async () => {
    const ctx = await createTestApp();
    const a = await registerPlayer(ctx.app, 'rmgr_legacy_a');
    await insertReport(ctx.app, a.playerId, 'rp_share', ctx.now());
    const share = await inject(ctx.app, ReportShareResponseSchema, {
      method: 'POST',
      url: '/api/v1/reports/rp_share/share',
      headers: a.headers,
      payload: {},
    });
    expect(share.viewPath).toContain('/api/v1/reports/rp_share/view?token=');
    expect(share.token.length).toBeGreaterThan(0);
    await ctx.app.close();
  });

  it('#7 复制链接：连续两次 ensure-share 返回同一 token 复用，webPath 指向 /battle/', async () => {
    const ctx = await createTestApp();
    const a = await registerPlayer(ctx.app, 'rmgr_share_a');
    await insertReport(ctx.app, a.playerId, 'rp_ensure', ctx.now());
    const first = await inject(ctx.app, EnsureReportShareResponseSchema, {
      method: 'POST',
      url: '/api/v1/reports/rp_ensure/ensure-share',
      headers: a.headers,
      payload: {},
    });
    const second = await inject(ctx.app, EnsureReportShareResponseSchema, {
      method: 'POST',
      url: '/api/v1/reports/rp_ensure/ensure-share',
      headers: a.headers,
      payload: {},
    });
    expect(first.token).toBe(second.token);
    expect(first.webPath).toBe(second.webPath);
    expect(first.expiresAt).toBe(second.expiresAt);
    expect(first.webPath.startsWith('/battle/')).toBe(true);
    expect(first.webPath).toContain('?token=');
    expect(first.webPath).not.toContain('/api/v1/reports');
    await ctx.app.close();
  });

  it('#8 展示到聊天：落库 + 历史带卡片 + WS 广播携带卡片 + 10 秒防刷屏', async () => {
    const ctx = await createTestApp();
    const a = await registerPlayer(ctx.app, 'rmgr_chat_a');
    await insertReport(ctx.app, a.playerId, 'rp_chat', ctx.now());
    const address = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
    const wsUrl = `${address.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(a.token)}`;
    const ws = new WebSocket(wsUrl);
    const received: unknown[] = [];
    const waiters: Array<{ pred: (msg: { type: string; message?: unknown }) => boolean; resolve: (msg: unknown) => void }> = [];
    ws.addEventListener('message', (ev) => {
      let parsed: { type: string; message?: unknown };
      try {
        parsed = WsServerMessageSchema.parse(JSON.parse(String(ev.data))) as { type: string; message?: unknown };
      } catch {
        return;
      }
      received.push(parsed);
      for (const w of [...waiters]) {
        if (w.pred(parsed)) {
          waiters.splice(waiters.indexOf(w), 1);
          w.resolve(parsed);
        }
      }
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WS open timeout')), 3000);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('WS error'));
      });
    });
    ws.send(JSON.stringify({ type: 'ping', clientTime: 1 }));
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WS ping timeout')), 3000);
      waiters.push({
        pred: (msg) => msg.type === 'pong',
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
      });
    });

    const published = await inject(ctx.app, PublishReportChatResponseSchema, {
      method: 'POST',
      url: '/api/v1/reports/rp_chat/publish-chat',
      headers: a.headers,
      payload: { requestId: 'req-publish-chat-001' },
    });
    expect(published.messageId).toBeGreaterThan(0);
    expect(published.chatMessage.battleReport?.reportId).toBe('rp_chat');
    expect(published.chatMessage.battleReport?.shareToken.length).toBeGreaterThan(0);

    const wsMsg = await new Promise<{ type: string; message?: { id?: number; battleReport?: { reportId?: string; shareToken?: string } } }>((resolve, reject) => {
      const existing = received.find((m) => (m as { type: string }).type === 'chat:message');
      if (existing) {
        resolve(existing as { type: string; message?: { id?: number; battleReport?: { reportId?: string; shareToken?: string } } });
        return;
      }
      const timer = setTimeout(() => reject(new Error('chat:message WS timeout')), 3000);
      waiters.push({
        pred: (msg) => msg.type === 'chat:message',
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg as { type: string; message?: { id?: number; battleReport?: { reportId?: string; shareToken?: string } } });
        },
      });
    });
    // ref: api.schema.ts WS chat:message 含 battleReport 卡片（任务卡 #8）
    expect(wsMsg.message?.id).toBe(published.messageId);
    expect(wsMsg.message?.battleReport?.reportId).toBe('rp_chat');

    const history = await inject(ctx.app, ChatHistoryResponseSchema, {
      method: 'GET',
      url: '/api/v1/chat/history',
      headers: a.headers,
    });
    const hit = history.messages.find((m) => m.id === published.messageId);
    expect(hit?.battleReport?.reportId).toBe('rp_chat');
    expect(hit?.battleReport?.shareToken).toBe(published.chatMessage.battleReport?.shareToken);
    // 10 秒内再次发布：限流
    const second = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/reports/rp_chat/publish-chat',
      headers: a.headers,
      payload: { requestId: 'req-publish-chat-002' },
    });
    expect(second.statusCode).toBeGreaterThanOrEqual(400);
    expect((second.json() as { code?: string }).code).toBe('RATE_LIMITED');

    ws.close();
    await ctx.app.close();
  });

  it('#9 URL 免登录回放：有效 token 可看且脱敏，无 token/伪造 token 拒绝', async () => {
    const ctx = await createTestApp();
    const a = await registerPlayer(ctx.app, 'rmgr_url_a');
    await insertReport(ctx.app, a.playerId, 'rp_url', ctx.now());
    const share = await inject(ctx.app, EnsureReportShareResponseSchema, {
      method: 'POST',
      url: '/api/v1/reports/rp_url/ensure-share',
      headers: a.headers,
      payload: {},
    });

    // 不带任何 Authorization 头 + 有效 token
    const okRes = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/reports/rp_url/view?token=${encodeURIComponent(share.token)}`,
    });
    expect(okRes.statusCode, okRes.body).toBe(200);
    const okView = ReportViewResponseSchema.parse(okRes.json());
    // ref: 任务卡 #9 公开脱敏回放
    expect(okView.status).toBe('OK');
    expect(okView.sanitized).toBe(true);
    expect(okView.report).not.toBeNull();

    // 无 token 且无登录头：不可看
    const denied = await ctx.app.inject({ method: 'GET', url: '/api/v1/reports/rp_url/view' });
    expect(denied.statusCode).toBeGreaterThanOrEqual(400);
    expect((denied.json() as { report?: unknown }).report ?? null).toBeNull();

    // 伪造 token：不可看
    const forged = await ctx.app.inject({ method: 'GET', url: '/api/v1/reports/rp_url/view?token=wrong_token_123' });
    expect(forged.statusCode).toBeGreaterThanOrEqual(400);
    expect((forged.json() as { report?: unknown }).report ?? null).toBeNull();
    await ctx.app.close();
  });

  it('#10 WS 集成：publishReportToChat 的 chat:message 战报卡片对订阅 chat 与未订阅连接均送达（WS_CHANNELS 无 world，chat:message 走 sendToAll）', async () => {
    // ref: packages/shared/src/schemas/api.schema.ts:594 WS_CHANNELS = ['notifications','chat','arena','battle']（无 'world'）
    // ref: apps/server/src/ws/hub.ts:134-140 sendToAll 与 hub.ts:196 chat:send → sendToAll（既有世界聊天广播口径）
    // ref: apps/client/src/net/ws.ts:33 DEFAULT_CHANNELS = ['notifications']（客户端默认只订阅 notifications，不订阅 chat/world）
    // ref: 任务书 PHASE-7-TASK-LIST.md:2671-2681 片段要求 entry.channels.has('world')，
    //      但 WsChannel 无 world 订阅频道（world 只是 ChatMessageState.channel 字段值），按频道过滤会让所有真实客户端收不到战报卡片；
    //      故选定语义：与 chat:send 一致 sendToAll，全部在线连接广播。
    expect([...WS_CHANNELS]).toEqual(['notifications', 'chat', 'arena', 'battle']);
    expect((WS_CHANNELS as readonly string[]).includes('world')).toBe(false);
    expect(WsClientMessageSchema.safeParse({ type: 'subscribe', channels: ['world'] }).success).toBe(false);
    expect(WsClientMessageSchema.safeParse({ type: 'subscribe', channels: ['chat'] }).success).toBe(true);

    const ctx = await createTestApp();
    const a = await registerPlayer(ctx.app, 'rmgr_ws_chat_a');
    const b = await registerPlayer(ctx.app, 'rmgr_ws_chat_b');
    await insertReport(ctx.app, a.playerId, 'rp_ws_chat', ctx.now());
    const address = await ctx.app.listen({ port: 0, host: '127.0.0.1' });

    interface WsFrame {
      type: string;
      message?: { id?: number; battleReport?: { reportId?: string; shareToken?: string; title?: string } | null };
    }
    const openWs = (token: string) => {
      const ws = new WebSocket(`${address.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(token)}`);
      const frames: WsFrame[] = [];
      const waiters: Array<{ pred: (f: WsFrame) => boolean; resolve: (f: WsFrame) => void }> = [];
      ws.addEventListener('message', (ev) => {
        let parsed: WsFrame;
        try {
          parsed = WsServerMessageSchema.parse(JSON.parse(String(ev.data))) as WsFrame;
        } catch {
          return;
        }
        frames.push(parsed);
        for (const w of [...waiters]) {
          if (w.pred(parsed)) {
            waiters.splice(waiters.indexOf(w), 1);
            w.resolve(parsed);
          }
        }
      });
      const waitFor = (pred: (f: WsFrame) => boolean, label: string, timeoutMs = 3000): Promise<WsFrame> => {
        const hit = frames.find(pred);
        if (hit) return Promise.resolve(hit);
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`WS 等待超时：${label}`)), timeoutMs);
          waiters.push({
            pred,
            resolve: (f) => {
              clearTimeout(timer);
              resolve(f);
            },
          });
        });
      };
      const open = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('WS open timeout')), 3000);
        ws.addEventListener('open', () => {
          clearTimeout(timer);
          resolve();
        });
        ws.addEventListener('error', () => {
          clearTimeout(timer);
          reject(new Error('WS error'));
        });
      });
      const close = (): Promise<void> =>
        new Promise((resolve) => {
          if (ws.readyState === 3) {
            resolve();
            return;
          }
          ws.addEventListener('close', () => resolve());
          ws.close();
        });
      return { ws, frames, open, waitFor, close };
    };

    const wsChat = openWs(a.token);
    const wsDefault = openWs(b.token);
    await Promise.all([wsChat.open, wsDefault.open]);

    // 连接 1 显式订阅 chat 频道并收到确认。
    wsChat.ws.send(JSON.stringify({ type: 'subscribe', channels: ['chat'] }));
    const subscribed = await wsChat.waitFor((f) => f.type === 'subscribed', 'subscribed ack');
    expect(subscribed).toEqual({ type: 'subscribed', channels: ['chat'] });
    // 顺序屏障：两个连接各自 ping→pong，确保握手/订阅处理完毕。
    for (const conn of [wsChat, wsDefault]) {
      conn.ws.send(JSON.stringify({ type: 'ping', clientTime: 7 }));
      const pong = await conn.waitFor((f) => f.type === 'pong', 'pong');
      expect(pong).toMatchObject({ type: 'pong', clientTime: 7 });
    }
    // wsDefault（仅默认 notifications，未订阅 chat）保持在线。
    expect(wsDefault.ws.readyState).toBe(1);

    const published = await inject(ctx.app, PublishReportChatResponseSchema, {
      method: 'POST',
      url: '/api/v1/reports/rp_ws_chat/publish-chat',
      headers: a.headers,
      payload: { requestId: 'req-ws-chat-001' },
    });
    expect(published.chatMessage.battleReport?.reportId).toBe('rp_ws_chat');

    // 正向：订阅 chat 的连接收到 publishReportToChat 广播的 chat:message 战报卡片负载。
    const frameChat = await wsChat.waitFor((f) => f.type === 'chat:message', 'wsChat chat:message');
    expect(frameChat.message).toEqual(published.chatMessage);
    expect(frameChat.message?.battleReport?.reportId).toBe('rp_ws_chat');
    expect(frameChat.message?.battleReport?.shareToken).toBe(published.chatMessage.battleReport?.shareToken);

    // 选定语义（sendToAll）：未订阅 chat 的默认连接同样收到 chat:message 战报卡片（与 chat:send 一致）。
    const frameDefault = await wsDefault.waitFor((f) => f.type === 'chat:message', 'wsDefault chat:message');
    expect(frameDefault.message).toEqual(published.chatMessage);

    // 边界：未订阅/已断开连接不再计入投递数——断开 wsDefault 后 broadcastChatMessage 仅投递给剩余 1 个在线连接。
    await wsDefault.close();
    let connected = ctx.app.wsHub.connectionCount();
    for (let i = 0; i < 40 && connected !== 1; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      connected = ctx.app.wsHub.connectionCount();
    }
    expect(connected).toBe(1);
    expect(ctx.app.wsHub.broadcastChatMessage(published.chatMessage)).toBe(1);
    const second = await wsChat.waitFor((f) => f.type === 'chat:message' && f !== frameChat, 'wsChat second chat:message');
    expect(second.message).toEqual(published.chatMessage);

    await wsChat.close();
    await ctx.app.close();
  });
});
