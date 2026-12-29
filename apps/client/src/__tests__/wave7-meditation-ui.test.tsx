/**
 * 阶段 7 · T7-A3 42 打坐冥想客户端测试（无 jsdom，使用 fake timers 驱动导出的控制器 + SSR 纯展示组件）。
 * ref: docs/plans/PHASE-7-TASK-LIST.md T7-A3 §8 前端 #11~#14
 * ref: data/tables/seed/wave7-meditation.json rules bubbleShowAfterSec=60；RootUI.cs:736-750 无操作 120s
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeditationClaimResponse, MeditationStateResponse } from '@js/shared';

vi.mock('../net/wave7-meditation-api', () => ({
  wave7MeditationApi: {
    getState: vi.fn(),
    start: vi.fn(),
    claim: vi.fn(),
  },
}));
vi.mock('../stores/ui-store', () => ({
  useUiStore: { getState: () => ({ pushToast: vi.fn(), modalStack: [] }) },
}));
vi.mock('../stores/player-store', () => ({
  usePlayerStore: { getState: () => ({ fetchState: vi.fn(async () => true) }) },
}));
vi.mock('../stores/spectate-store', () => ({
  useSpectateStore: { getState: () => ({ session: null }) },
}));
vi.mock('../stores/auth-store', () => ({
  useAuthStore: { getState: () => ({ isAuthenticated: true }) },
}));

import {
  MeditationBubbleView,
  MeditationPanelDialog,
  bindMeditationActivity,
  createMeditationController,
  type MeditationController,
} from '../ui/wave7/MeditationBubbleHost';
import { Wave7aDockButtons } from '../ui/wave7/Wave7aDockButtons';

const T0 = Date.UTC(2026, 11, 29, 12, 0, 0);

function render(node: React.ReactElement): string {
  return renderToStaticMarkup(node).replace(/<!-- -->/g, '');
}

function state(over: Partial<MeditationStateResponse> = {}): MeditationStateResponse {
  return {
    now: Date.now(),
    active: false,
    meditationStartMs: 0,
    effectiveSec: 0,
    cappedSec: 28_800,
    isCapped: false,
    minutesCompleted: 0,
    perMinuteExp: 151,
    claimableExp: 0,
    bubbleReady: false,
    idleAutoStartSec: 120,
    bubbleShowAfterSec: 60,
    ...over,
  };
}

const openControllers: MeditationController[] = [];

interface MockEnv {
  getState: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  claim: ReturnType<typeof vi.fn>;
  pushToast: ReturnType<typeof vi.fn>;
  refreshPlayer: ReturnType<typeof vi.fn>;
  ctrl: MeditationController;
}

/** 有状态 mock：start 后 getState 返回 active，并按本地经过秒数返回 effectiveSec（模拟服务端）。 */
function makeEnv(opts: { initiallyActiveSec?: number } = {}): MockEnv {
  let active = opts.initiallyActiveSec !== undefined;
  let startMs = active ? T0 - (opts.initiallyActiveSec ?? 0) * 1000 : 0;
  const elapsed = () => (active ? Math.floor((Date.now() - startMs) / 1000) : 0);
  const getState = vi.fn(async () => {
    const sec = elapsed();
    return state({
      active,
      meditationStartMs: startMs,
      effectiveSec: sec,
      minutesCompleted: Math.floor(sec / 60),
      claimableExp: 151 * Math.floor(sec / 60),
      bubbleReady: active && sec >= 60,
    });
  });
  const start = vi.fn(async () => {
    if (!active) {
      active = true;
      startMs = Date.now();
    }
    return state({ active: true, meditationStartMs: startMs, effectiveSec: elapsed() });
  });
  const claim = vi.fn(async (): Promise<MeditationClaimResponse> => ({
    exp: 453,
    meditationStartMs: 0,
    playerLevel: 2,
    playerExp: 0,
  }));
  const pushToast = vi.fn();
  const refreshPlayer = vi.fn();
  const ctrl = createMeditationController({
    getState,
    start,
    claim,
    pushToast,
    refreshPlayer,
    isAuthenticated: () => true,
    isBlocked: () => false,
    now: () => Date.now(),
  });
  openControllers.push(ctrl);
  return { getState, start, claim, pushToast, refreshPlayer, ctrl };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});

afterEach(() => {
  for (const c of openControllers.splice(0)) c.stop();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('T7-A3 42 打坐冥想 UI', () => {
  it('#11 初始 inactive：121s 无 pointerdown 自动 start 一次；有 pointerdown 重置 120s 不触发', async () => {
    // ref: RootUI.cs:736-750 med_countdown=120f；任务卡 §8 前端 #11
    const env = makeEnv();
    env.ctrl.startCycle();
    await vi.advanceTimersByTimeAsync(121_000);
    expect(env.getState).toHaveBeenCalled();
    expect(env.start).toHaveBeenCalledTimes(1);

    // 期间有 pointerdown：120s 倒计时被重置，不触发自动开始
    vi.setSystemTime(T0);
    const env2 = makeEnv();
    const target = new EventTarget();
    const unbind = bindMeditationActivity(target, env2.ctrl);
    env2.ctrl.startCycle();
    await vi.advanceTimersByTimeAsync(60_000);
    target.dispatchEvent(new Event('pointerdown'));
    await vi.advanceTimersByTimeAsync(119_000);
    expect(env2.start).not.toHaveBeenCalled();
    // 自最后一次活动满 120s 后才自动开始
    await vi.advanceTimersByTimeAsync(2_000);
    expect(env2.start).toHaveBeenCalledTimes(1);
    unbind();
  });

  it('#12 active 不足 60s 不显示气泡，满 60s 自动出现且显示黄色经验数字与经验后缀', async () => {
    // ref: wave7-meditation.json rules.bubbleShowAfterSec=60；任务卡 §8 前端 #12
    const env = makeEnv({ initiallyActiveSec: 0 });
    env.ctrl.startCycle();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(59_000);
    const at59 = env.ctrl.snapshot();
    expect(at59.active).toBe(true);
    expect(at59.effectiveSec).toBe(59);
    expect(at59.bubbleVisible).toBe(false);

    await vi.advanceTimersByTimeAsync(1_000);
    const at60 = env.ctrl.snapshot();
    expect(at60.effectiveSec).toBe(60);
    expect(at60.bubbleVisible).toBe(true);
    // Lv.1 perMinute=151（ref: wave7-meditation.json meditationExps id=1）
    expect(at60.claimableExp).toBe(151);
    const html = render(
      <MeditationBubbleView claimableExp={at60.claimableExp} elapsedSec={at60.effectiveSec} />,
    );
    expect(html).toContain('data-testid="meditation-bubble"');
    expect(html).toContain('text-gold-100');
    expect(html).toContain('151  经验');
    expect(html).toContain('01:00');
    expect(html).toContain('data-testid="meditation-bubble-minimize"');
  });

  it('#13 点击气泡调用 claim 一次：气泡关闭并显示 +453 提示；再次点击不再请求', async () => {
    // ref: MeditationUI.cs:117 addExp(exp, bGeneral:true)；任务卡 §8 前端 #13
    const env = makeEnv({ initiallyActiveSec: 65 });
    env.ctrl.startCycle();
    await vi.advanceTimersByTimeAsync(0);
    const before = env.ctrl.snapshot();
    expect(before.bubbleVisible).toBe(true);

    const resp = await env.ctrl.claimNow();
    expect(resp?.exp).toBe(453);
    expect(env.claim).toHaveBeenCalledTimes(1);
    expect(env.refreshPlayer).toHaveBeenCalled();
    expect(env.pushToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: '主公与上阵武将经验 +453！' }),
    );
    const after = env.ctrl.snapshot();
    expect(after.active).toBe(false);
    expect(after.bubbleVisible).toBe(false);
    expect(after.floatReward).toBe('+453 经验');

    const again = await env.ctrl.claimNow();
    expect(again).toBeNull();
    expect(env.claim).toHaveBeenCalledTimes(1);

    // 提示文案：+453 经验飘字（2 秒后自动消失）
    await vi.advanceTimersByTimeAsync(2_100);
    expect(env.ctrl.snapshot().floatReward).toBeNull();
  });

  it('#14 点击抽屉「打坐冥想」立即 start 并直接打开面板（含累计时长，无内部英文键名/控制码）', async () => {
    // ref: 任务卡 §8 前端 #14；MeditationUI.cs 手动入口
    const env = makeEnv();
    await env.ctrl.openManual();
    expect(env.start).toHaveBeenCalledTimes(1);
    const snap = env.ctrl.snapshot();
    expect(snap.panelOpen).toBe(true);
    expect(snap.active).toBe(true);

    const panel = render(
      <MeditationPanelDialog
        elapsedSec={snap.effectiveSec}
        claimableExp={snap.claimableExp}
        perMinuteExp={snap.perMinuteExp}
      />,
    );
    expect(panel).toContain('data-testid="meditation-panel"');
    expect(panel).toContain('打坐冥想');
    expect(panel).toContain('已累计 00:00');
    expect(panel).toContain('当前可领 0 经验');
    expect(panel).toContain('VIP2 以下最多累计 8 小时，VIP2 及以上最多累计 24 小时');
    // 仅检查可见文本（去掉标签/属性），不应泄露内部英文键名或控制码
    const visibleText = panel.replace(/<[^>]*>/g, ' ');
    expect(visibleText).not.toMatch(/meditation|claimableExp|effectiveSec|panelOpen|perMinuteExp/i);
    expect(visibleText).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);

    // 抽屉兜底按钮真实存在且可点（SSR 入口可达）
    const dock = render(<Wave7aDockButtons />);
    expect(dock).toContain('data-testid="wave7-dock-meditation"');
    expect(dock).toContain('打坐冥想');
    expect(dock).toContain('min-h-[44px]');
  });
});
