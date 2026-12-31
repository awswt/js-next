/**
 * 阶段 7 · T7-A3 42 打坐冥想（主城挂机经验气泡）浮层宿主。
 * // ref: docs/plans/PHASE-7-TASK-LIST.md T7-A3 §7 前端交互与组件实现
 * // ref: js-origin/source/Assembly-CSharp/RootUI.cs:736-750（无操作 120s 自动开始）
 * // ref: js-origin/source/Assembly-CSharp/MeditationUI.cs:58-126（60s 冒气泡、点击领取 addExp）
 *
 * 计时/轮询/自动开始/领取全部封装在 MeditationController 中（无 DOM 依赖，可被 fake timers 精确驱动），
 * React 组件只订阅快照进行渲染；样式不使用 transition-all/color-mix 等禁用特性，符合 WebView 110。
 */
import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import {
  computeMeditationExp,
  formatDurationHms,
  type MeditationClaimResponse,
  type MeditationStateResponse,
} from '@js/shared';
import { wave7MeditationApi } from '../../net/wave7-meditation-api';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useSpectateStore } from '../../stores/spectate-store';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';
import { Wave7Dialog } from './Wave7Dialog';
import { useWave7aUiStore } from './wave7a-ui-store';

export const MEDITATION_POLL_INTERVAL_MS = 15_000;
export const MEDITATION_MINIMIZE_MS = 30_000;
export const MEDITATION_FLOAT_MS = 2_000;

export interface MeditationUiSnapshot {
  readonly active: boolean;
  readonly effectiveSec: number;
  readonly cappedSec: number;
  readonly perMinuteExp: number;
  readonly claimableExp: number;
  readonly bubbleShowAfterSec: number;
  readonly idleAutoStartSec: number;
  readonly bubbleVisible: boolean;
  readonly panelOpen: boolean;
  readonly minimized: boolean;
  readonly busy: boolean;
  readonly floatReward: string | null;
}

export interface MeditationControllerDeps {
  readonly getState?: () => Promise<MeditationStateResponse>;
  readonly start?: () => Promise<MeditationStateResponse>;
  readonly claim?: () => Promise<MeditationClaimResponse>;
  readonly pushToast?: (toast: { tone: 'success' | 'error' | 'info' | 'reward'; title: string; message?: string }) => unknown;
  readonly refreshPlayer?: () => unknown;
  readonly isAuthenticated?: () => boolean;
  /** 全屏阻塞判定：观战回放中或存在全屏 modal 时不自动开始/不冒气泡。 */
  readonly isBlocked?: () => boolean;
  readonly now?: () => number;
  readonly onChange?: (snapshot: MeditationUiSnapshot) => void;
}

interface ResolvedDeps {
  getState: () => Promise<MeditationStateResponse>;
  start: () => Promise<MeditationStateResponse>;
  claim: () => Promise<MeditationClaimResponse>;
  pushToast: (toast: { tone: 'success' | 'error' | 'info' | 'reward'; title: string; message?: string }) => unknown;
  refreshPlayer: () => unknown;
  isAuthenticated: () => boolean;
  isBlocked: () => boolean;
  now: () => number;
  onChange: (snapshot: MeditationUiSnapshot) => void;
}

function resolveDeps(deps: MeditationControllerDeps): ResolvedDeps {
  return {
    getState: deps.getState ?? (() => wave7MeditationApi.getState()),
    start: deps.start ?? (() => wave7MeditationApi.start()),
    claim: deps.claim ?? (() => wave7MeditationApi.claim()),
    pushToast: deps.pushToast ?? ((toast) => useUiStore.getState().pushToast(toast)),
    refreshPlayer: deps.refreshPlayer ?? (() => usePlayerStore.getState().fetchState({ silent: true })),
    isAuthenticated: deps.isAuthenticated ?? (() => useAuthStore.getState().isAuthenticated),
    isBlocked:
      deps.isBlocked ??
      (() =>
        useSpectateStore.getState().session !== null ||
        useUiStore.getState().modalStack.length > 0),
    now: deps.now ?? (() => Date.now()),
    onChange: deps.onChange ?? (() => undefined),
  };
}

export class MeditationController {
  private readonly deps: ResolvedDeps;
  private active = false;
  private startMs = 0;
  private lastServerEffective = 0;
  private serverSyncedAt = 0;
  private cappedSec = 28_800;
  private perMinuteExp = 0;
  private bubbleShowAfterSec = 60;
  private idleAutoStartSec = 120;
  private lastActivityAt: number;
  private minimizedUntil = 0;
  private panelOpen = false;
  private busy = false;
  private starting = false;
  private floatReward: string | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private floatTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(deps: MeditationControllerDeps = {}) {
    this.deps = resolveDeps(deps);
    this.lastActivityAt = this.deps.now();
  }

  snapshot(): MeditationUiSnapshot {
    const now = this.deps.now();
    const effectiveSec = this.computeEffectiveSec(now);
    const claimableExp = computeMeditationExp(effectiveSec, this.perMinuteExp);
    const minimized = now < this.minimizedUntil;
    const bubbleVisible =
      this.active &&
      !this.busy &&
      effectiveSec >= this.bubbleShowAfterSec &&
      !minimized &&
      !this.deps.isBlocked();
    return {
      active: this.active,
      effectiveSec,
      cappedSec: this.cappedSec,
      perMinuteExp: this.perMinuteExp,
      claimableExp,
      bubbleShowAfterSec: this.bubbleShowAfterSec,
      idleAutoStartSec: this.idleAutoStartSec,
      bubbleVisible,
      panelOpen: this.panelOpen,
      minimized,
      busy: this.busy,
      floatReward: this.floatReward,
    };
  }

  private emit(): void {
    if (this.stopped) return;
    this.deps.onChange(this.snapshot());
  }

  private computeEffectiveSec(now: number): number {
    if (!this.active) return 0;
    let elapsed: number;
    if (this.startMs > 0) {
      elapsed = Math.floor((now - this.startMs) / 1000);
      if (elapsed < 0) elapsed = 0;
    } else {
      elapsed = this.lastServerEffective + Math.floor((now - this.serverSyncedAt) / 1000);
    }
    return Math.min(this.cappedSec, Math.max(0, elapsed));
  }

  private applyServerState(resp: MeditationStateResponse): void {
    this.active = resp.active;
    this.startMs = resp.meditationStartMs;
    this.lastServerEffective = resp.effectiveSec;
    this.serverSyncedAt = this.deps.now();
    this.cappedSec = resp.cappedSec;
    this.perMinuteExp = resp.perMinuteExp;
    this.bubbleShowAfterSec = resp.bubbleShowAfterSec;
    this.idleAutoStartSec = resp.idleAutoStartSec;
  }

  /** 启动计时器并拉一次初始状态（对应组件挂载）。 */
  startCycle(): void {
    this.stopped = false;
    this.lastActivityAt = this.deps.now();
    void this.sync();
    if (this.tickTimer === null) {
      this.tickTimer = setInterval(() => this.tick(), 1000);
    }
    if (this.pollTimer === null) {
      this.pollTimer = setInterval(() => void this.sync(), MEDITATION_POLL_INTERVAL_MS);
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.floatTimer !== null) {
      clearTimeout(this.floatTimer);
      this.floatTimer = null;
    }
  }

  /** 任意 pointerdown/touch 活动重置 120s 无操作倒计时（不关闭已有气泡）。 */
  notifyActivity(): void {
    this.lastActivityAt = this.deps.now();
  }

  async sync(): Promise<void> {
    if (this.stopped || !this.deps.isAuthenticated()) return;
    try {
      const resp = await this.deps.getState();
      if (this.stopped) return;
      this.applyServerState(resp);
      this.emit();
    } catch {
      // 静默：网络波动不打断本地展示
    }
  }

  private tick(): void {
    if (this.stopped) return;
    const now = this.deps.now();
    if (
      !this.active &&
      !this.starting &&
      this.deps.isAuthenticated() &&
      !this.deps.isBlocked() &&
      now - this.lastActivityAt >= this.idleAutoStartSec * 1000
    ) {
      void this.autoStart();
      return;
    }
    if (!this.active && this.deps.isBlocked()) {
      // 处于全屏阻塞时刷新活动时间，避免阻塞解除瞬间立即自动开始
      this.lastActivityAt = now;
    }
    this.emit();
  }

  private async autoStart(): Promise<void> {
    if (this.starting) return;
    this.starting = true;
    const now = this.deps.now();
    try {
      const resp = await this.deps.start();
      this.applyServerState(resp);
    } catch {
      // 失败则重置活动时间，等待下个 120s 周期
      this.lastActivityAt = now;
    } finally {
      this.starting = false;
      this.lastActivityAt = this.deps.now();
      this.emit();
    }
  }

  /** 手动入口：立即 POST /start 并直接打开打坐面板（即使刚开启不足 60 秒）。 */
  async openManual(): Promise<void> {
    if (this.starting) return;
    this.starting = true;
    try {
      const resp = await this.deps.start();
      this.applyServerState(resp);
    } catch {
      // 即使 start 失败也可展示当前状态面板
    } finally {
      this.starting = false;
    }
    this.panelOpen = true;
    this.emit();
  }

  closeManual(): void {
    if (!this.panelOpen) return;
    this.panelOpen = false;
    this.emit();
  }

  /** 收起挂机气泡 30 秒（不领经验、不清计时）。 */
  minimizeBubble(): void {
    this.minimizedUntil = this.deps.now() + MEDITATION_MINIMIZE_MS;
    this.emit();
  }

  /** 点击气泡/面板领取。已关闭或并发中直接忽略，防止重复请求。 */
  async claimNow(): Promise<MeditationClaimResponse | null> {
    if (this.busy) return null;
    const snap = this.snapshot();
    if (!snap.bubbleVisible && !snap.panelOpen) return null;
    if (this.active === false) return null;
    this.busy = true;
    this.emit();
    try {
      const resp = await this.deps.claim();
      const now = this.deps.now();
      if (resp.exp > 0) {
        this.floatReward = `+${resp.exp} 经验`;
        this.deps.pushToast({
          tone: 'reward',
          title: '打坐修炼有成',
          message: `主公与上阵武将经验 +${resp.exp}！`,
        });
        void this.deps.refreshPlayer();
        if (this.floatTimer !== null) clearTimeout(this.floatTimer);
        this.floatTimer = setTimeout(() => {
          this.floatReward = null;
          this.floatTimer = null;
          this.emit();
        }, MEDITATION_FLOAT_MS);
      } else {
        this.deps.pushToast({
          tone: 'info',
          title: '打坐冥想',
          message: '挂机未满 1 分钟，本次暂无经验收益，下一轮继续加油',
        });
      }
      this.active = false;
      this.startMs = 0;
      this.lastServerEffective = 0;
      this.panelOpen = false;
      this.minimizedUntil = 0;
      this.lastActivityAt = now;
      return resp;
    } finally {
      this.busy = false;
      this.emit();
    }
  }
}

export function createMeditationController(deps: MeditationControllerDeps = {}): MeditationController {
  return new MeditationController(deps);
}

/** 绑定活动监听：真实环境传 window，测试可传任意 EventTarget 派发 pointerdown。 */
export function bindMeditationActivity(target: EventTarget, controller: MeditationController): () => void {
  const handler = () => controller.notifyActivity();
  target.addEventListener('pointerdown', handler);
  return () => target.removeEventListener('pointerdown', handler);
}

/* ----------------------------- 纯展示组件 ----------------------------- */

export interface MeditationBubbleViewProps {
  readonly claimableExp: number;
  readonly elapsedSec: number;
  readonly busy?: boolean;
  readonly onClaim?: () => void;
  readonly onMinimize?: () => void;
}

export function MeditationBubbleView({
  claimableExp,
  elapsedSec,
  busy = false,
  onClaim,
  onMinimize,
}: MeditationBubbleViewProps) {
  return (
    <div className="pointer-events-auto fixed right-3 bottom-24 z-[50] flex items-start gap-2">
      <button
        type="button"
        data-testid="meditation-bubble"
        disabled={busy}
        onClick={onClaim}
        className={`flex min-h-[64px] min-w-[168px] flex-col items-start justify-center gap-1 rounded-2xl border border-gold-300/60 bg-ink-950/80 px-4 py-2 text-left shadow-xl backdrop-blur-sm disabled:opacity-60 ${FOCUS_RING}`}
      >
        <span className="inline-flex items-center gap-1.5">
          <Sparkles size={16} aria-hidden="true" className="text-gold-200" />
          <span data-testid="meditation-bubble-exp" className="font-display text-[18px] font-bold text-gold-100">
            {claimableExp}  经验
          </span>
        </span>
        <span className="text-[12px] font-semibold text-emerald-300">
          {formatDurationHms(elapsedSec)} · 点击领取
        </span>
      </button>
      <button
        type="button"
        data-testid="meditation-bubble-minimize"
        aria-label="暂时收起挂机气泡"
        disabled={busy}
        onClick={onMinimize}
        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/15 bg-ink-950/75 text-[16px] text-mist-200 hover:bg-white/10 ${FOCUS_RING}`}
      >
        ×
      </button>
    </div>
  );
}

export interface MeditationPanelContentProps {
  readonly elapsedSec: number;
  readonly claimableExp: number;
  readonly perMinuteExp: number;
  readonly busy?: boolean;
  readonly onClaim?: () => void;
}

export function MeditationPanelContent({
  elapsedSec,
  claimableExp,
  perMinuteExp,
  busy = false,
  onClaim,
}: MeditationPanelContentProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-gold-300/25 bg-ink-900/70 px-4 py-3">
        <p className="text-[14px] font-semibold text-gold-100">
          已累计 {formatDurationHms(elapsedSec)} · 当前可领 {claimableExp} 经验
        </p>
        <p className="mt-1 text-[12px] text-emerald-300">每分钟可获得 {perMinuteExp} 经验</p>
      </div>
      <p className="text-[12px] leading-relaxed text-mist-300">
        挂机每满 1 分钟结算一次经验，累计越久经验越多，VIP2 以下最多累计 8 小时，VIP2 及以上最多累计 24 小时。
      </p>
      <div className="flex justify-end">
        <button
          type="button"
          data-testid="meditation-panel-claim"
          disabled={busy}
          onClick={onClaim}
          className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border border-gold-300/50 bg-gold-500/20 px-5 py-2 text-[14px] font-semibold text-gold-100 hover:bg-gold-500/30 disabled:opacity-60 ${FOCUS_RING}`}
        >
          {busy ? '领取中…' : claimableExp > 0 ? `领取 ${claimableExp} 经验` : '领取经验'}
        </button>
      </div>
    </div>
  );
}

export interface MeditationPanelDialogProps {
  readonly elapsedSec: number;
  readonly claimableExp: number;
  readonly perMinuteExp: number;
  readonly busy?: boolean;
  readonly onClaim?: () => void;
  readonly onClose?: () => void;
}

export function MeditationPanelDialog({
  elapsedSec,
  claimableExp,
  perMinuteExp,
  busy = false,
  onClaim,
  onClose,
}: MeditationPanelDialogProps) {
  return (
    <Wave7Dialog title="打坐冥想" subtitle="主城挂机自动修炼" testId="meditation-panel" onClose={onClose ?? (() => undefined)}>
      <MeditationPanelContent
        elapsedSec={elapsedSec}
        claimableExp={claimableExp}
        perMinuteExp={perMinuteExp}
        busy={busy}
        onClaim={onClaim}
      />
    </Wave7Dialog>
  );
}

/* ----------------------------- 主城宿主 ----------------------------- */

const EMPTY_SNAPSHOT: MeditationUiSnapshot = {
  active: false,
  effectiveSec: 0,
  cappedSec: 28_800,
  perMinuteExp: 0,
  claimableExp: 0,
  bubbleShowAfterSec: 60,
  idleAutoStartSec: 120,
  bubbleVisible: false,
  panelOpen: false,
  minimized: false,
  busy: false,
  floatReward: null,
};

export function MeditationBubbleHost() {
  const manualOpen = useWave7aUiStore((state) => state.meditationManualOpen);
  const closeMeditationManual = useWave7aUiStore((state) => state.closeMeditationManual);
  const [snap, setSnap] = useState<MeditationUiSnapshot>(EMPTY_SNAPSHOT);
  const ctrlRef = useRef<MeditationController | null>(null);
  const manualRef = useRef(false);

  useEffect(() => {
    const ctrl = createMeditationController({ onChange: setSnap });
    ctrlRef.current = ctrl;
    const unbind = typeof window !== 'undefined' && typeof window.addEventListener === 'function'
      ? bindMeditationActivity(window, ctrl)
      : () => undefined;
    ctrl.startCycle();
    return () => {
      unbind();
      ctrl.stop();
      ctrlRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (manualOpen === manualRef.current) return;
    manualRef.current = manualOpen;
    const ctrl = ctrlRef.current;
    if (!ctrl) return;
    if (manualOpen) {
      void ctrl.openManual();
    } else {
      ctrl.closeManual();
    }
  }, [manualOpen, snap.panelOpen]);

  return (
    <>
      {snap.bubbleVisible ? (
        <MeditationBubbleView
          claimableExp={snap.claimableExp}
          elapsedSec={snap.effectiveSec}
          busy={snap.busy}
          onClaim={() => void ctrlRef.current?.claimNow()}
          onMinimize={() => ctrlRef.current?.minimizeBubble()}
        />
      ) : null}
      {snap.panelOpen ? (
        <MeditationPanelDialog
          elapsedSec={snap.effectiveSec}
          claimableExp={snap.claimableExp}
          perMinuteExp={snap.perMinuteExp}
          busy={snap.busy}
          onClaim={() => void ctrlRef.current?.claimNow()}
          onClose={() => {
            ctrlRef.current?.closeManual();
            closeMeditationManual();
          }}
        />
      ) : null}
      {snap.floatReward ? (
        <div
          data-testid="meditation-reward-float"
          className="pointer-events-none fixed top-[14%] left-1/2 z-[60] -translate-x-1/2 rounded-full border border-gold-300/50 bg-ink-950/80 px-4 py-1.5 text-[15px] font-bold text-gold-100 shadow-lg"
          style={{ opacity: 0.95, transform: 'translate(-50%, -24px)' }}
        >
          {snap.floatReward}
        </div>
      ) : null}
    </>
  );
}
