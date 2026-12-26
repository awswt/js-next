/** 位移超过该像素数即锁定为拖拽态（与 R3F event.delta 阈值保持一致）。 */
export const CAMERA_DRAG_THRESHOLD = 8;
/** 拖拽结束后抑制误点击的时间窗口（毫秒） */
export const GESTURE_CLICK_SUPPRESS_MS = 240;

export interface GuardPointerSample {
  x: number;
  y: number;
  downX: number;
  downY: number;
  /** 本次按压累计移动距离（像素）：识别“小幅往复滑动又回到原点”的拖拽 */
  travel: number;
}

/**
 * 主城相机拖拽与点击隔离守卫（纯逻辑、零 DOM 依赖，可在 Node 中直接单测）。
 *
 * 修复 Wave A1 独立审计 P2#3「三次拖拽视角后事件全部完成」的三处穿透路径：
 * 1. 多指/指针泄漏时，旧 onPointerEnd 的 size===1 分支不刷新 suppressClickUntil 也不重置拖拽标记，
 *    后续拖拽松开仍被当作单击触发事件；
 * 2. 旧逻辑只看净位移，手指在屏幕上往复滑动再回到起点 8px 内会被当成点击；
 * 3. 从画布开始的拖拽在 HUD「城中奇遇」按钮上松开时，DOM click 落在按钮上直接触发交互
 *    （由 CameraRig 在 window 捕获阶段查询本守卫拦截）。
 */
export class DragGestureGuard {
  private readonly pointers = new Map<number, GuardPointerSample>();
  private sequenceMoved = false;
  private suppressClickUntil = 0;
  private readonly threshold: number;
  private readonly suppressMs: number;

  constructor(options?: { threshold?: number; suppressMs?: number }) {
    this.threshold = options?.threshold ?? CAMERA_DRAG_THRESHOLD;
    this.suppressMs = options?.suppressMs ?? GESTURE_CLICK_SUPPRESS_MS;
  }

  get size(): number {
    return this.pointers.size;
  }

  get moved(): boolean {
    return this.sequenceMoved;
  }

  has(pointerId: number): boolean {
    return this.pointers.has(pointerId);
  }

  getPosition(pointerId: number): GuardPointerSample | undefined {
    return this.pointers.get(pointerId);
  }

  listPositions(): Array<{ id: number; x: number; y: number }> {
    const out: Array<{ id: number; x: number; y: number }> = [];
    for (const [id, sample] of this.pointers) {
      out.push({ id, x: sample.x, y: sample.y });
    }
    return out;
  }

  pointerDown(pointerId: number, x: number, y: number): void {
    this.pointers.set(pointerId, { x, y, downX: x, downY: y, travel: 0 });
    // 双指及以上本身即视为手势，避免捏合后误判单击
    if (this.pointers.size >= 2) this.sequenceMoved = true;
  }

  pointerMove(pointerId: number, x: number, y: number): void {
    const sample = this.pointers.get(pointerId);
    if (!sample) return;
    sample.travel += Math.hypot(x - sample.x, y - sample.y);
    sample.x = x;
    sample.y = y;
    if (
      sample.travel > this.threshold ||
      Math.hypot(x - sample.downX, y - sample.downY) > this.threshold
    ) {
      this.sequenceMoved = true;
    }
  }

  pointerUp(pointerId: number, now: number): void {
    if (!this.pointers.has(pointerId)) return;
    this.pointers.delete(pointerId);
    if (this.sequenceMoved) {
      // 部分手指仍按住期间保持抑制；最后一指抬起后再保留完整抑制窗口
      this.suppressClickUntil = Math.max(this.suppressClickUntil, now + this.suppressMs);
    }
    if (this.pointers.size === 0) {
      this.sequenceMoved = false;
    }
  }

  /** 窗口失焦/捕获丢失风暴/卸载时清理残留指针；suppress=true 时对已发生的拖拽开启抑制窗口。 */
  reset(now: number, suppress = true): void {
    if (suppress && this.sequenceMoved) {
      this.suppressClickUntil = Math.max(this.suppressClickUntil, now + this.suppressMs);
    }
    this.pointers.clear();
    this.sequenceMoved = false;
  }

  isBlocking(now: number): boolean {
    return (this.pointers.size > 0 && this.sequenceMoved) || now < this.suppressClickUntil;
  }

  /** 3D onClick 统一判定：R3F delta 超阈值或正处于拖拽/抑制窗口内均忽略。 */
  shouldIgnoreClick(delta: number | undefined, now: number): boolean {
    if (typeof delta === 'number' && Number.isFinite(delta) && delta > this.threshold) return true;
    return this.isBlocking(now);
  }
}
