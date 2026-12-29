/**
 * T7-E74 防沉迷客户端验收测试（控制器状态机 + SSR 视图 + 源码可达性）。
 *
 * ref: PHASE-7-TASK-LIST.md §八 T7-E74 §7 客户端宿主渲染规则 / §8 前端测试清单（AG-07/AG-08/AG-09）
 * ref: data/tables/seed/wave7-anti-addiction.json texts.onlineHourFmt / texts.fatigue / adviceRows + rules.clientHeartbeatIntervalSec=20
 * 注：client 测试环境为 node（全仓既有约定不引入 jsdom / testing-library），故断言走纯控制器 + renderToStaticMarkup。
 */
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AntiAddictionHeartbeatResponseSchema,
  AntiAddictionStatusResponseSchema,
  type AntiAddictionHeartbeatResponse,
  type AntiAddictionStatusResponse,
} from '@js/shared';

const { apiRequestMock } = vi.hoisted(() => ({
  apiRequestMock: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({})),
}));
vi.mock('../net/http', () => ({ apiRequest: apiRequestMock }));

import { wave7AntiAddictionApi } from '../net/wave7-anti-addiction-api';
import {
  ANTI_ADDICTION_HEARTBEAT_INTERVAL_MS,
  ANTI_ADDICTION_REQUEST_TIMEOUT_MS,
  AntiAddictionController,
  AntiAddictionView,
  INITIAL_ANTI_ADDICTION_UI_STATE,
  type AntiAddictionApiLike,
  type AntiAddictionUiState,
} from '../ui/wave7/AntiAddictionHost';

const SRC = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(__dirname, '../../../..');

function readSeed(): {
  texts: { onlineHourFmt: string; fatigue: string; curfew: string };
  adviceRows: Array<{ id: number; content: string }>;
  rules: { clientHeartbeatIntervalSec: number; maxHeartbeatDeltaSec: number };
} {
  return JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'data/tables/seed/wave7-anti-addiction.json'), 'utf8'),
  ) as never;
}
const SEED = readSeed();

function makeStatus(overrides: Partial<AntiAddictionStatusResponse> = {}): AntiAddictionStatusResponse {
  return AntiAddictionStatusResponseSchema.parse({
    enabled: true,
    mode: 'standard',
    dayKey: '2027-01-12',
    activeSeconds: 0,
    isHoliday: false,
    lastRemindStage: 0,
    remindDue: false,
    remindText: null,
    locked: false,
    lockCode: null,
    lockMessage: null,
    fcmUrl: '',
    adviceLines: SEED.adviceRows.map((r) => r.content),
    serverTimeMs: Date.UTC(2027, 0, 12, 3, 0, 0),
    ...overrides,
  });
}

function makeHeartbeat(overrides: Partial<AntiAddictionHeartbeatResponse> = {}): AntiAddictionHeartbeatResponse {
  return AntiAddictionHeartbeatResponseSchema.parse({
    ...makeStatus(),
    counted: true,
    deltaSeconds: 20,
    ...overrides,
  });
}

function render(state: AntiAddictionUiState, handlers?: { onDismissReminder?: () => void; onLockAction?: () => void }): string {
  return renderToStaticMarkup(
    <AntiAddictionView
      state={state}
      onDismissReminder={handlers?.onDismissReminder ?? (() => undefined)}
      onLockAction={handlers?.onLockAction ?? (() => undefined)}
    />,
  ).replace(/<!-- -->/g, '');
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => {
    queueMicrotask(() => queueMicrotask(() => resolve()));
  });
}

async function flushAsync(rounds = 4): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await flushMicrotasks();
}

const controllers: AntiAddictionController[] = [];
function buildController(api: AntiAddictionApiLike): {
  controller: AntiAddictionController;
  states: AntiAddictionUiState[];
} {
  const states: AntiAddictionUiState[] = [];
  const controller = new AntiAddictionController({
    api,
    onChange: (s) => states.push(s),
  });
  controllers.push(controller);
  return { controller, states };
}

beforeEach(() => {
  apiRequestMock.mockReset();
  apiRequestMock.mockResolvedValue({});
});
afterEach(() => {
  for (const c of controllers.splice(0)) c.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('T7-E74 防沉迷客户端 API 契约', () => {
  it('getStatus 走 GET /anti-addiction/status、heartbeat 走 POST /anti-addiction/heartbeat，并静默错误', async () => {
    // ref: 任务卡 §6 前端 API 封装 + 服务端路由挂载 /api/v1/anti-addiction/*
    apiRequestMock.mockResolvedValueOnce(makeStatus());
    const status = await wave7AntiAddictionApi.getStatus();
    expect(status.enabled).toBe(true);
    expect(apiRequestMock).toHaveBeenNthCalledWith(
      1,
      '/anti-addiction/status',
      expect.objectContaining({
        schema: AntiAddictionStatusResponseSchema,
        silentError: true,
      }),
    );

    apiRequestMock.mockResolvedValueOnce(makeHeartbeat());
    const hb = await wave7AntiAddictionApi.heartbeat();
    expect(hb.counted).toBe(true);
    expect(apiRequestMock).toHaveBeenNthCalledWith(
      2,
      '/anti-addiction/heartbeat',
      expect.objectContaining({
        method: 'POST',
        body: {},
        schema: AntiAddictionHeartbeatResponseSchema,
        silentError: true,
      }),
    );
  });
});

describe('T7-E74 AG-07 关闭时零副作用：零定时器、零心跳、零渲染', () => {
  it('enabled=false → 状态为 null，推进 120s 期间 heartbeat 一次都不调用，且视图空串', async () => {
    // ref: 任务卡 §7 渲染规则 4（!status || !status.enabled → return null）+ rules.clientHeartbeatIntervalSec=20
    const heartbeat = vi.fn(async () =>
      makeHeartbeat({ enabled: false, mode: 'off', counted: false, deltaSeconds: 0 }),
    );
    const { controller, states } = buildController({
      getStatus: vi.fn(async () => makeStatus({ enabled: false, mode: 'off' })),
      heartbeat,
    });
    vi.useFakeTimers();
    controller.start();
    await flushAsync();
    expect(states[states.length - 1]?.status).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    // 推进 120 秒（6 个 20s 周期）：不应触发任何心跳
    await vi.advanceTimersByTimeAsync(120_000);
    expect(heartbeat).not.toHaveBeenCalled();
    expect(controller.getState()).toEqual(INITIAL_ANTI_ADDICTION_UI_STATE);
    expect(render(controller.getState())).toBe('');
  });

  it('首次 getStatus 抛错/超时 → 静默落回 null，不抛出异常、不启动定时器', async () => {
    // ref: 任务卡 §7 首次 getStatus 3 秒超时保护 + .catch(() => setStatus(null))，绝不阻塞游戏
    const { controller } = buildController({
      getStatus: vi.fn(() => new Promise<AntiAddictionStatusResponse>(() => undefined)),
      heartbeat: vi.fn(async () => makeHeartbeat()),
    });
    vi.useFakeTimers();
    controller.start();
    expect(ANTI_ADDICTION_REQUEST_TIMEOUT_MS).toBe(3_000);
    await vi.advanceTimersByTimeAsync(2_999);
    await flushAsync();
    expect(controller.getState().status).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await flushAsync();
    expect(controller.getState().status).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('卸载保护：未完成的请求在 dispose 后回包不再触发 onChange', async () => {
    // ref: 任务卡 §8 步骤4 useEffect 用 let cancelled = false 卸载保护
    let resolveStatus: (v: AntiAddictionStatusResponse) => void = () => undefined;
    const getStatus = vi.fn(
      () =>
        new Promise<AntiAddictionStatusResponse>((resolve) => {
          resolveStatus = resolve;
        }),
    );
    const { controller, states } = buildController({
      getStatus,
      heartbeat: vi.fn(async () => makeHeartbeat()),
    });
    controller.start();
    controller.dispose();
    const before = states.length;
    resolveStatus(makeStatus());
    await flushAsync();
    expect(states.length).toBe(before);
  });
});

describe('T7-E74 AG-08 开启时心跳轮询与「防沉迷」单按钮提醒', () => {
  it('getStatus enabled → 立即注册 20s 定时器（周期=种子 clientHeartbeatIntervalSec），心跳回包即刷新状态', async () => {
    // ref: 任务卡 §7 setInterval(20000)；种子 rules.clientHeartbeatIntervalSec=20
    expect(SEED.rules.clientHeartbeatIntervalSec).toBe(20);
    expect(ANTI_ADDICTION_HEARTBEAT_INTERVAL_MS).toBe(20_000);
    const heartbeat = vi.fn(async () =>
      makeHeartbeat({ activeSeconds: 3620, lastRemindStage: 1, deltaSeconds: 20 }),
    );
    const { controller, states } = buildController({
      getStatus: vi.fn(async () => makeStatus({ activeSeconds: 3600, lastRemindStage: 1 })),
      heartbeat,
    });
    vi.useFakeTimers();
    controller.start();
    await flushAsync();
    expect(controller.getState().status?.enabled).toBe(true);
    expect(controller.getState().status?.activeSeconds).toBe(3600);
    expect(vi.getTimerCount()).toBe(1);
    // 未满 20s 不心跳
    await vi.advanceTimersByTimeAsync(19_999);
    expect(heartbeat).not.toHaveBeenCalled();
    // 到 20s 触发一次 heartbeat
    await vi.advanceTimersByTimeAsync(1);
    await flushAsync();
    expect(heartbeat).toHaveBeenCalledTimes(1);
    expect(controller.getState().status?.activeSeconds).toBe(3620);
    // 两次状态推送：start 的 getStatus 回包 + 20s 心跳回包
    expect(states.length).toBe(2);
  });

  it('remindDue+remindText → 视图出现「防沉迷」标题、正文含「满1小时」、仅有「确定」按钮无「取消」；dismiss 后关闭', async () => {
    // ref: 任务卡 §7 提醒弹窗规则（Wave7Dialog 单按钮「确定」data-testid=anti-addiction-remind-ok）
    // ref: 种子 texts.onlineHourFmt
    const remindText = SEED.texts.onlineHourFmt.replace('{0}', '1');
    const getStatus = vi.fn(async () =>
      makeStatus({ activeSeconds: 3600, lastRemindStage: 1, remindDue: true, remindText }),
    );
    const { controller } = buildController({
      getStatus,
      heartbeat: vi.fn(async () =>
        makeHeartbeat({ activeSeconds: 3620, lastRemindStage: 1, remindDue: false, remindText: null }),
      ),
    });
    controller.start();
    await flushAsync();
    expect(controller.getState().remindVisible).toBe(true);
    expect(controller.getState().remindText).toBe(remindText);

    const html = render(controller.getState());
    expect(html).toContain('data-testid="anti-addiction-remind-dialog"');
    expect(html).toContain('防沉迷');
    expect(html).toContain('满1小时');
    expect(html).toContain('data-testid="anti-addiction-remind-ok"');
    expect(html).toContain('>确定<');
    // 不含文字为「取消」的按钮
    expect(html).not.toMatch(/<button[^>]*>[^<]*取消[^<]*<\/button>/);
    // 提醒弹窗出现时不应同时出现锁定遮罩
    expect(html).not.toContain('anti-addiction-lock-overlay');

    controller.dismissReminder();
    expect(controller.getState().remindVisible).toBe(false);
    expect(controller.getState().remindText).toBeNull();
    expect(render(controller.getState())).toBe('');
  });

  it('remindDue=true 但 remindText 为空/空白 → 绝不渲染空弹窗', async () => {
    // ref: 任务卡 §7「提醒弹窗仅在 remindVisible 为 true 且 remindText 非空时渲染」
    const { controller } = buildController({
      getStatus: vi.fn(async () => makeStatus({ remindDue: true, remindText: null })),
      heartbeat: vi.fn(async () => makeHeartbeat()),
    });
    controller.start();
    await flushAsync();
    expect(controller.getState().remindVisible).toBe(false);
    const html = render(controller.getState());
    expect(html).toBe('');
    // 即便外部强制 remindVisible=true 但无文本也不渲染
    const forced = render({ ...controller.getState(), status: makeStatus({ remindDue: true, remindText: null }), remindVisible: true, remindText: null });
    expect(forced).toBe('');
  });

  it('心跳回包 locked=true → 提醒弹窗立即让位给锁定遮罩（remindVisible=false）', async () => {
    // ref: 任务卡 §7 applyStatusToUi：res.locked → setRemindVisible(false) 锁定遮罩优先
    const getStatus = vi.fn(async () =>
      makeStatus({ activeSeconds: 3600, remindDue: true, remindText: SEED.texts.onlineHourFmt.replace('{0}', '1') }),
    );
    const heartbeat = vi.fn(async () =>
      makeHeartbeat({ activeSeconds: 5400, locked: true, lockCode: 'DAILY_LIMIT', lockMessage: SEED.texts.fatigue, remindDue: false, remindText: null }),
    );
    const { controller } = buildController({ getStatus, heartbeat });
    vi.useFakeTimers();
    controller.start();
    await flushAsync();
    expect(controller.getState().remindVisible).toBe(true);
    await vi.advanceTimersByTimeAsync(20_000);
    await flushAsync();
    expect(heartbeat).toHaveBeenCalledTimes(1);
    expect(controller.getState().remindVisible).toBe(false);
    expect(controller.getState().status?.locked).toBe(true);
    const html = render(controller.getState());
    expect(html).toContain('data-testid="anti-addiction-lock-overlay"');
    expect(html).not.toContain('anti-addiction-remind-dialog');
  });
});

describe('T7-E74 AG-09 锁定遮罩无法绕过与 fcmUrl 安全行为', () => {
  it('DAILY_LIMIT 锁定视图：展示 lockMessage 与 4 条忠告，无关闭按钮；fcmUrl 为空时点击不打开窗口并提示', async () => {
    // ref: 种子 adviceRows 4 条；texts.fatigue；任务卡 §7 锁遮罩（无 X 不可点背景关闭）
    const locked = makeStatus({
      activeSeconds: 5400,
      locked: true,
      lockCode: 'DAILY_LIMIT',
      lockMessage: SEED.texts.fatigue,
      fcmUrl: '',
    });
    const openSpy = vi.fn();
    vi.stubGlobal('window', { open: openSpy });
    const { controller } = buildController({
      getStatus: vi.fn(async () => locked),
      heartbeat: vi.fn(async () => makeHeartbeat({ ...locked, counted: true, deltaSeconds: 20 })),
    });
    controller.start();
    await flushAsync();
    const html = render(controller.getState());
    expect(html).toContain('data-testid="anti-addiction-lock-overlay"');
    expect(html).toContain('data-testid="anti-addiction-lock-btn"');
    expect(html).toContain(SEED.texts.fatigue);
    for (const row of SEED.adviceRows) expect(html).toContain(row.content);
    // 遮罩上不提供关闭按钮/取消按钮
    expect(html).not.toContain('关闭弹窗');
    expect(html).not.toContain('>取消<');

    controller.lockAction();
    expect(openSpy).not.toHaveBeenCalled();
    expect(controller.getState().actionNotice).toContain('实名认证入口暂未配置');
    const afterClick = render(controller.getState());
    expect(afterClick).toContain('实名认证入口暂未配置');
  });

  it('CURFEW 锁定视图带宵禁次提示；fcmUrl=https 时点击以 noopener 打开', async () => {
    // ref: 任务卡 §7 CURFEW 额外小字「请在次日 08:00 后再次进入游戏」；fcmUrl 仅 https 可打开
    const locked = makeStatus({
      mode: 'minor',
      locked: true,
      lockCode: 'CURFEW',
      lockMessage: SEED.texts.curfew,
      fcmUrl: 'https://example.com/auth',
    });
    const openSpy = vi.fn();
    vi.stubGlobal('window', { open: openSpy });
    const { controller } = buildController({
      getStatus: vi.fn(async () => locked),
      heartbeat: vi.fn(async () => makeHeartbeat({ ...locked, counted: true, deltaSeconds: 20 })),
    });
    controller.start();
    await flushAsync();
    const html = render(controller.getState());
    expect(html).toContain('请在次日 08:00 后再次进入游戏');
    expect(html).toContain(SEED.texts.curfew);

    controller.lockAction();
    expect(openSpy).toHaveBeenCalledWith('https://example.com/auth', '_blank', 'noopener,noreferrer');
    expect(controller.getState().actionNotice).toBeNull();
  });

  it('fcmUrl 为 javascript:/http: 等非 https 链接时不打开窗口，走未配置提示', async () => {
    // ref: 任务卡 §3 resolveFcmUrlFromEnv 仅 https 白名单（客户端再加一道防御）
    for (const bad of ['javascript:alert(1)', 'http://example.com/auth', '']) {
      const openSpy = vi.fn();
      vi.stubGlobal('window', { open: openSpy });
      const { controller } = buildController({
        getStatus: vi.fn(async () => makeStatus({ locked: true, lockCode: 'DAILY_LIMIT', lockMessage: SEED.texts.fatigue, fcmUrl: bad })),
        heartbeat: vi.fn(async () => makeHeartbeat()),
      });
      controller.start();
      await flushAsync();
      controller.lockAction();
      expect(openSpy).not.toHaveBeenCalled();
      expect(controller.getState().actionNotice).toContain('实名认证入口暂未配置');
    }
  });
});

describe('T7-E74 接线与共享口径', () => {
  it('HudRoot 在 GuideSpotlightOverlay 之后挂载 AntiAddictionHost，且源码真实导入了组件', () => {
    // ref: 任务卡 §8 修改既有文件：HudRoot.tsx +1 行 import、+1 行 <AntiAddictionHost />（放在 GuideSpotlightOverlay 附近末尾）
    const hud = fs.readFileSync(path.join(SRC, 'ui/hud/HudRoot.tsx'), 'utf8');
    expect(hud).toMatch(/import\s*\{\s*AntiAddictionHost\s*\}\s*from\s*'\.\.\/wave7\/AntiAddictionHost'/);
    const overlayIdx = hud.indexOf('<GuideSpotlightOverlay />');
    const hostIdx = hud.indexOf('<AntiAddictionHost />');
    expect(overlayIdx).toBeGreaterThan(-1);
    expect(hostIdx).toBeGreaterThan(overlayIdx);
  });

  it('服务端路由源码注册 GET /anti-addiction/status 与 POST /anti-addiction/heartbeat 且都带 requireAuth', () => {
    // ref: 任务卡 §6 路由：preHandler: requireAuth(ctx)
    const route = fs.readFileSync(path.join(SRC, '../../server/src/routes/wave7-anti-addiction.ts'), 'utf8');
    expect(route).toContain("app.get('/anti-addiction/status'");
    expect(route).toContain("app.post('/anti-addiction/heartbeat'");
    expect(route).toContain('requireAuth(ctx)');
    expect(route).toContain('getAntiAddictionStatus(ctx, playerId)');
    expect(route).toContain('postAntiAddictionHeartbeat(ctx, playerId)');
    const index = fs.readFileSync(path.join(SRC, '../../server/src/routes/index.ts'), 'utf8');
    expect(index).toContain('wave7AntiAddictionRoutes');
    expect(index).toContain('await app.register(wave7AntiAddictionRoutes)');
  });

  it('种子文案含宵禁 22:00 与疲劳 50% 口径，客户端不硬编码数值（间隔来自常量且与种子一致）', () => {
    // ref: 种子 texts.curfew / texts.fatigue 原文（原版 texts 21660 / 20005）
    expect(SEED.texts.curfew).toContain('22:00');
    expect(SEED.texts.fatigue).toContain('50％');
    expect(ANTI_ADDICTION_HEARTBEAT_INTERVAL_MS).toBe(SEED.rules.clientHeartbeatIntervalSec * 1000);
    expect(SEED.rules.maxHeartbeatDeltaSec).toBe(60);
  });
});
