/**
 * Wave 7 · T7-E74 防沉迷客户端宿主。
 *
 * - 开关默认关闭（服务端返回 enabled:false）：组件 render null，零 DOM、零定时器、零心跳。
 * - 开启态：挂载拉一次 /status，随后每 20 秒 POST /heartbeat（客户端绝不上报时长秒数）。
 * - 锁定遮罩不可点背景关闭、无关闭按钮；提醒弹窗走 Wave7Dialog，唯一「确定」按钮。
 * - 控制器（AntiAddictionController）与视图（AntiAddictionView）分离，便于无 jsdom 环境下测试。
 *
 * ref: PHASE-7-TASK-LIST.md §八 T7-E74 §7 前端宿主渲染规则
 * ref: data/tables/seed/wave7-anti-addiction.json rules.clientHeartbeatIntervalSec=20
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  AntiAddictionHeartbeatResponse,
  AntiAddictionStatusResponse,
} from '@js/shared';
import { wave7AntiAddictionApi } from '../../net/wave7-anti-addiction-api';
import { FOCUS_RING } from '../lib/styles';
import { Wave7Dialog } from './Wave7Dialog';

/** 心跳轮询间隔（毫秒）：= 种子 rules.clientHeartbeatIntervalSec(20) * 1000。 */
export const ANTI_ADDICTION_HEARTBEAT_INTERVAL_MS = 20_000;
/** 首次 /status 与单次心跳请求的超时保护（毫秒），超时即静默忽略。 */
export const ANTI_ADDICTION_REQUEST_TIMEOUT_MS = 3_000;
/** 实名认证入口未配置时的提示文案。 */
export const ANTI_ADDICTION_FCM_UNCONFIGURED_NOTICE =
  '实名认证入口暂未配置，请合理安排休息或联系管理员';
/** 宵禁锁定额外小字（原版宵禁 22:00 至次日 08:00）。 */
export const ANTI_ADDICTION_CURFEW_HINT = '请在次日 08:00 后再次进入游戏';

export interface AntiAddictionUiState {
  readonly status: AntiAddictionStatusResponse | null;
  readonly remindVisible: boolean;
  readonly remindText: string | null;
  readonly actionNotice: string | null;
}

export const INITIAL_ANTI_ADDICTION_UI_STATE: AntiAddictionUiState = {
  status: null,
  remindVisible: false,
  remindText: null,
  actionNotice: null,
};

export interface AntiAddictionApiLike {
  getStatus: () => Promise<AntiAddictionStatusResponse>;
  heartbeat: () => Promise<AntiAddictionHeartbeatResponse>;
}

type TimerHandle = ReturnType<typeof setTimeout>;
type IntervalHandle = ReturnType<typeof setInterval>;

export interface AntiAddictionControllerDeps {
  readonly api: AntiAddictionApiLike;
  readonly onChange: (state: AntiAddictionUiState) => void;
  readonly requestTimeoutMs?: number;
  readonly heartbeatIntervalMs?: number;
  readonly setIntervalFn?: (handler: () => void, ms: number) => IntervalHandle;
  readonly clearIntervalFn?: (handle: IntervalHandle) => void;
}

/** 为 Promise 加超时保护：超时后以 rejection 结束（调用方 catch 静默）。 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: TimerHandle | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('ANTI_ADDICTION_TIMEOUT')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  }) as Promise<T>;
}

/**
 * 防沉迷客户端状态机：
 * - start(): 拉取 /status；仅 enabled 时启动心跳 interval 并转发状态。
 * - heartbeatOnce(): 单次心跳，回包刷新状态；锁定优先关闭提醒弹窗。
 * - dismissReminder(): 提醒弹窗「确定」。
 * - lockAction(): 锁定遮罩「前往实名认证」，仅 https 链接允许打开，其余给出未配置提示。
 * - dispose(): 停止轮询并丢弃所有在途回包（卸载保护）。
 */
export class AntiAddictionController {
  private state: AntiAddictionUiState = INITIAL_ANTI_ADDICTION_UI_STATE;
  private disposed = false;
  private timer: IntervalHandle | null = null;
  private readonly deps: AntiAddictionControllerDeps;
  private readonly requestTimeoutMs: number;
  private readonly heartbeatIntervalMs: number;

  constructor(deps: AntiAddictionControllerDeps) {
    this.deps = deps;
    this.requestTimeoutMs = deps.requestTimeoutMs ?? ANTI_ADDICTION_REQUEST_TIMEOUT_MS;
    this.heartbeatIntervalMs = deps.heartbeatIntervalMs ?? ANTI_ADDICTION_HEARTBEAT_INTERVAL_MS;
  }

  getState(): AntiAddictionUiState {
    return this.state;
  }

  start(): void {
    if (this.disposed) return;
    void withTimeout(this.deps.api.getStatus(), this.requestTimeoutMs)
      .then((res) => {
        if (this.disposed) return;
        if (!res.enabled) {
          this.update(INITIAL_ANTI_ADDICTION_UI_STATE);
          return;
        }
        this.applyStatus(res);
        this.startTimer();
      })
      .catch(() => {
        if (this.disposed) return;
        // 接口异常不阻塞游戏：静默落回关闭态，不渲染、不轮询
        this.update(INITIAL_ANTI_ADDICTION_UI_STATE);
      });
  }

  async heartbeatOnce(): Promise<void> {
    if (this.disposed || this.timer === null) return;
    try {
      const res = await withTimeout(this.deps.api.heartbeat(), this.requestTimeoutMs);
      if (this.disposed) return;
      if (!res.enabled) {
        this.stopTimer();
        this.update(INITIAL_ANTI_ADDICTION_UI_STATE);
        return;
      }
      this.applyStatus(res);
    } catch {
      // 单次心跳失败静默，等待下一个周期重试
    }
  }

  dismissReminder(): void {
    if (this.disposed) return;
    if (!this.state.remindVisible && this.state.remindText === null) return;
    this.update({ ...this.state, remindVisible: false, remindText: null });
  }

  lockAction(): void {
    if (this.disposed) return;
    const fcmUrl = this.state.status?.fcmUrl ?? '';
    if (fcmUrl.startsWith('https://') && typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(fcmUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    this.update({ ...this.state, actionNotice: ANTI_ADDICTION_FCM_UNCONFIGURED_NOTICE });
  }

  dispose(): void {
    this.disposed = true;
    this.stopTimer();
  }

  private applyStatus(res: AntiAddictionStatusResponse): void {
    let remindVisible = this.state.remindVisible;
    let remindText = this.state.remindText;
    const text = res.remindText?.trim() ?? '';
    if (res.remindDue && text.length > 0) {
      remindVisible = true;
      remindText = text;
    }
    if (res.locked) {
      // 锁定遮罩优先：立即关闭提醒弹窗
      remindVisible = false;
    }
    this.update({
      status: res,
      remindVisible,
      remindText,
      actionNotice: this.state.actionNotice,
    });
  }

  private startTimer(): void {
    if (this.disposed || this.timer !== null) return;
    const setIntervalFn =
      this.deps.setIntervalFn ?? ((handler: () => void, ms: number) => globalThis.setInterval(handler, ms));
    this.timer = setIntervalFn(() => {
      void this.heartbeatOnce();
    }, this.heartbeatIntervalMs);
  }

  private stopTimer(): void {
    if (this.timer === null) return;
    const clearIntervalFn =
      this.deps.clearIntervalFn ?? ((handle: IntervalHandle) => globalThis.clearInterval(handle));
    clearIntervalFn(this.timer);
    this.timer = null;
  }

  private update(next: AntiAddictionUiState): void {
    this.state = next;
    this.deps.onChange(next);
  }
}

export interface AntiAddictionViewProps {
  readonly state: AntiAddictionUiState;
  readonly onDismissReminder: () => void;
  readonly onLockAction: () => void;
}

/** 纯展示层：便于 SSR 断言各状态形态。 */
export function AntiAddictionView({ state, onDismissReminder, onLockAction }: AntiAddictionViewProps) {
  const status = state.status;
  if (!status || !status.enabled) return null;
  const advice = status.adviceLines.filter((line) => line.trim().length > 0);

  if (status.locked) {
    const lockOverlay = (
      <div
        data-testid="anti-addiction-lock-overlay"
        role="alertdialog"
        aria-modal="true"
        aria-label="防沉迷"
        className="pointer-events-auto fixed inset-0 z-[200] flex items-center justify-center bg-black/90 p-4"
      >
        <div className="w-full max-w-[420px] rounded-2xl border border-gold-300/30 bg-ink-950 p-5 text-mist-100 shadow-2xl">
          <h2 className="text-[18px] font-bold text-gold-100">防沉迷</h2>
          {status.lockMessage ? (
            <p data-testid="anti-addiction-lock-message" className="mt-3 text-[14px] leading-6 text-mist-100">
              {status.lockMessage}
            </p>
          ) : null}
          {status.lockCode === 'CURFEW' ? (
            <p data-testid="anti-addiction-curfew-hint" className="mt-2 text-[12px] leading-5 text-mist-300">
              {ANTI_ADDICTION_CURFEW_HINT}
            </p>
          ) : null}
          {advice.length > 0 ? (
            <ul data-testid="anti-addiction-advice" className="mt-4 space-y-2 text-[12px] leading-5 text-mist-300">
              {advice.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
          <button
            type="button"
            data-testid="anti-addiction-lock-btn"
            onClick={onLockAction}
            className={`mt-5 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-gold-300/40 bg-gold-300/15 px-4 text-[14px] font-semibold text-gold-100 hover:bg-gold-300/25 active:opacity-75 ${FOCUS_RING}`}
          >
            前往实名认证
          </button>
          {state.actionNotice ? (
            <p
              data-testid="anti-addiction-action-notice"
              role="status"
              className="mt-3 text-[12px] leading-5 text-rose-300"
            >
              {state.actionNotice}
            </p>
          ) : null}
        </div>
      </div>
    );
    if (typeof document !== 'undefined') {
      const stage = document.getElementById('game-landscape-stage');
      if (stage) return createPortal(lockOverlay, stage);
    }
    return lockOverlay;
  }

  const remindText = state.remindText?.trim() ?? '';
  if (state.remindVisible && remindText.length > 0) {
    return (
      <Wave7Dialog title="防沉迷" testId="anti-addiction-remind-dialog" onClose={onDismissReminder}>
        <p data-testid="anti-addiction-remind-text" className="text-[14px] leading-6 text-mist-100">
          {remindText}
        </p>
        {advice.length > 0 ? (
          <ul data-testid="anti-addiction-advice" className="mt-3 space-y-2 text-[12px] leading-5 text-mist-300">
            {advice.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : null}
        <button
          type="button"
          data-testid="anti-addiction-remind-ok"
          onClick={onDismissReminder}
          className={`mt-4 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-gold-300/40 bg-gold-300/15 px-4 text-[14px] font-semibold text-gold-100 hover:bg-gold-300/25 active:opacity-75 ${FOCUS_RING}`}
        >
          确定
        </button>
      </Wave7Dialog>
    );
  }

  return null;
}

export function AntiAddictionHost() {
  const [state, setState] = useState<AntiAddictionUiState>(INITIAL_ANTI_ADDICTION_UI_STATE);
  const controllerRef = useRef<AntiAddictionController | null>(null);

  useEffect(() => {
    const controller = new AntiAddictionController({
      api: wave7AntiAddictionApi,
      onChange: setState,
    });
    controllerRef.current = controller;
    controller.start();
    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  return (
    <AntiAddictionView
      state={state}
      onDismissReminder={() => controllerRef.current?.dismissReminder()}
      onLockAction={() => controllerRef.current?.lockAction()}
    />
  );
}
