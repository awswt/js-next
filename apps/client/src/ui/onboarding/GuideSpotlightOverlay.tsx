import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, FastForward } from 'lucide-react';
import { useOnboardingStore } from '../../stores/onboarding-store';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';
import { getGuideScript, type GuideStep } from './guide-scripts';

export interface SpotlightRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface GuideSpotlightOverlayProps {
  /** 可选受控属性（供测试直接渲染验证） */
  guideId?: string | null;
  stepIndex?: number;
  targetRect?: SpotlightRect | null;
  onAdvance?: () => void;
  onSkip?: () => void;
}

const MASK_COLOR = 'rgba(5, 9, 18, 0.68)';
const SPOTLIGHT_PAD = 6;
const BUBBLE_WIDTH = 248;
const BUBBLE_HEIGHT = 96;
const VIEWPORT_MARGIN = 10;
const MISSING_TARGET_TIMEOUT_MS = 3000;

export function computeBubblePosition(
  rect: SpotlightRect,
  viewportW: number,
  viewportH: number,
  preferred: GuideStep['placement'] = 'top',
): { left: number; top: number; arrow: 'top' | 'bottom' | 'left' | 'right' } {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;

  const fitsTop = rect.top - SPOTLIGHT_PAD - BUBBLE_HEIGHT - 14 >= VIEWPORT_MARGIN;
  const fitsBottom =
    rect.top + rect.height + SPOTLIGHT_PAD + BUBBLE_HEIGHT + 14 <= viewportH - VIEWPORT_MARGIN;
  const fitsLeft = rect.left - SPOTLIGHT_PAD - BUBBLE_WIDTH - 14 >= VIEWPORT_MARGIN;
  const fitsRight =
    rect.left + rect.width + SPOTLIGHT_PAD + BUBBLE_WIDTH + 14 <= viewportW - VIEWPORT_MARGIN;

  let chosen = preferred;
  if (chosen === 'top' && !fitsTop) chosen = fitsBottom ? 'bottom' : fitsLeft ? 'left' : 'right';
  if (chosen === 'bottom' && !fitsBottom) chosen = fitsTop ? 'top' : fitsLeft ? 'left' : 'right';
  if (chosen === 'left' && !fitsLeft) chosen = fitsRight ? 'right' : fitsTop ? 'top' : 'bottom';
  if (chosen === 'right' && !fitsRight) chosen = fitsLeft ? 'left' : fitsTop ? 'top' : 'bottom';

  let left = cx - BUBBLE_WIDTH / 2;
  let top = rect.top - SPOTLIGHT_PAD - BUBBLE_HEIGHT - 12;
  let arrow: 'top' | 'bottom' | 'left' | 'right' = 'bottom';

  if (chosen === 'bottom') {
    top = rect.top + rect.height + SPOTLIGHT_PAD + 12;
    arrow = 'top';
  } else if (chosen === 'left') {
    left = rect.left - SPOTLIGHT_PAD - BUBBLE_WIDTH - 12;
    top = cy - BUBBLE_HEIGHT / 2;
    arrow = 'right';
  } else if (chosen === 'right') {
    left = rect.left + rect.width + SPOTLIGHT_PAD + 12;
    top = cy - BUBBLE_HEIGHT / 2;
    arrow = 'left';
  }

  left = Math.max(VIEWPORT_MARGIN, Math.min(viewportW - BUBBLE_WIDTH - VIEWPORT_MARGIN, left));
  top = Math.max(VIEWPORT_MARGIN, Math.min(viewportH - BUBBLE_HEIGHT - VIEWPORT_MARGIN, top));

  return { left: Math.round(left), top: Math.round(top), arrow };
}

/**
 * Phase 9.6 WP5：语义锚点镂空聚光灯操作指引层。
 *
 * - 四块独立遮罩围出可点击镂空区域，真实目标按钮直接响应点击并自动推进步骤；
 * - 适配 640×360 横屏视口边界自动翻转气泡方位；
 * - 始终提供右上角【跳过指引】按钮，且目标 DOM 缺失超过 3s 自动安全降级退出，杜绝新手引导卡死。
 */
export function GuideSpotlightOverlay({
  guideId: controlledGuideId,
  stepIndex: controlledStepIndex,
  targetRect: controlledRect,
  onAdvance,
  onSkip,
}: GuideSpotlightOverlayProps = {}) {
  const storeGuideId = useOnboardingStore((state) => state.activeGuideId);
  const storeStepIndex = useOnboardingStore((state) => state.guideStepIndex);
  const storeAdvance = useOnboardingStore((state) => state.advanceGuideStep);
  const storeSkip = useOnboardingStore((state) => state.skipActiveGuide);
  const storeDefer = useOnboardingStore((state) => state.deferActiveGuide);
  const activeModal = useUiStore((state) => state.modalStack[state.modalStack.length - 1] ?? null);
  const setGameplayMenuOpen = useUiStore((state) => state.setGameplayMenuOpen);

  const guideId = controlledGuideId !== undefined ? controlledGuideId : storeGuideId;
  const stepIndex = controlledStepIndex !== undefined ? controlledStepIndex : storeStepIndex;
  const script = getGuideScript(guideId);
  const step = script?.steps[stepIndex] ?? null;

  const [measuredRect, setMeasuredRect] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 640,
    h: typeof window !== 'undefined' ? window.innerHeight : 360,
  });

  const onAdvanceRef = useRef(onAdvance);
  const onSkipRef = useRef(onSkip);
  onAdvanceRef.current = onAdvance;
  onSkipRef.current = onSkip;

  const handleAdvance = () => {
    if (onAdvanceRef.current) onAdvanceRef.current();
    else storeAdvance();
  };

  const handleSkip = () => {
    if (onSkipRef.current) onSkipRef.current();
    else storeSkip();
  };

  const handleMissingTimeout = () => {
    if (step?.deferOnMissing && !onSkipRef.current) {
      storeDefer();
      return;
    }
    handleSkip();
  };

  // 若步骤需要展开右侧【玩法】抽屉，自动展开
  useEffect(() => {
    if (!step?.requireMenuOpen) return;
    if (controlledRect !== undefined) return;
    setGameplayMenuOpen(true);
  }, [step?.requireMenuOpen, controlledRect, setGameplayMenuOpen]);

  // 动态测量锚点 DOM 矩形 + ResizeObserver + 3s 缺失 DOM 防卡死兜底
  useEffect(() => {
    if (controlledRect !== undefined) return;
    if (!step || activeModal !== null) {
      setMeasuredRect(null);
      return;
    }

    let missingTimer: number | null = null;
    let observer: ResizeObserver | null = null;

    const measure = () => {
      const nextW = window.innerWidth;
      const nextH = window.innerHeight;
      setViewport((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }));
      const el = document.querySelector(`[data-guide-target="${step.target}"]`);
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          setMeasuredRect((prev) =>
            prev &&
            prev.left === r.left &&
            prev.top === r.top &&
            prev.width === r.width &&
            prev.height === r.height
              ? prev
              : { left: r.left, top: r.top, width: r.width, height: r.height },
          );
          if (missingTimer !== null) {
            window.clearTimeout(missingTimer);
            missingTimer = null;
          }
          if (!observer && typeof ResizeObserver !== 'undefined') {
            observer = new ResizeObserver(() => measure());
            observer.observe(el);
          }
          return;
        }
      }
      setMeasuredRect((prev) => (prev === null ? prev : null));
      if (missingTimer === null) {
        missingTimer = window.setTimeout(() => {
          handleMissingTimeout();
        }, MISSING_TARGET_TIMEOUT_MS);
      }
    };

    measure();
    const poll = window.setInterval(measure, 200);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);

    return () => {
      window.clearInterval(poll);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      if (missingTimer !== null) window.clearTimeout(missingTimer);
      observer?.disconnect();
    };
  }, [step, activeModal, controlledRect]);

  // 监听真实目标锚点的点击事件，自动推进指引步骤
  useEffect(() => {
    if (controlledRect !== undefined) return;
    if (!step || activeModal !== null) return;

    const onDocClick = (event: MouseEvent) => {
      const targetNode = event.target as Element | null;
      if (!targetNode) return;
      if (targetNode.closest(`[data-guide-target="${step.target}"]`)) {
        window.setTimeout(() => {
          handleAdvance();
        }, 0);
      }
    };

    window.addEventListener('click', onDocClick, true);
    return () => window.removeEventListener('click', onDocClick, true);
  }, [step, activeModal, controlledRect]);

  const rect = controlledRect !== undefined ? controlledRect : measuredRect;

  const bubblePos = useMemo(() => {
    if (!rect || !step) return null;
    return computeBubblePosition(rect, viewport.w, viewport.h, step.placement);
  }, [rect, step, viewport.h, viewport.w]);

  // 当主城之上已打开全屏业务弹窗且非测试受控模式时，暂停指引遮罩以免干扰弹窗交互
  if (!script || !step) return null;
  if (controlledRect === undefined && activeModal !== null) return null;
  if (!rect || !bubblePos) return null;

  const holeLeft = Math.max(0, rect.left - SPOTLIGHT_PAD);
  const holeTop = Math.max(0, rect.top - SPOTLIGHT_PAD);
  const holeRight = Math.min(viewport.w, rect.left + rect.width + SPOTLIGHT_PAD);
  const holeBottom = Math.min(viewport.h, rect.top + rect.height + SPOTLIGHT_PAD);
  const holeW = Math.max(0, holeRight - holeLeft);
  const holeH = Math.max(0, holeBottom - holeTop);

  const ArrowIcon =
    bubblePos.arrow === 'top'
      ? ArrowUp
      : bubblePos.arrow === 'bottom'
        ? ArrowDown
        : bubblePos.arrow === 'left'
          ? ArrowLeft
          : ArrowRight;

  const isSoftMode = (step.mode ?? 'soft') === 'soft';
  const handleMaskClick = isSoftMode ? handleSkip : undefined;

  return (
    <div
      role="region"
      aria-label={`操作指引：${script.title}`}
      data-testid="guide-spotlight-overlay"
      data-guide-id={script.id}
      data-guide-step={step.id}
      data-guide-mode={isSoftMode ? 'soft' : 'strict'}
      className="pointer-events-none fixed inset-0 z-50"
    >
      {/* 四块独立遮罩围出高亮镂空区：镂空区不拦截点击，直接透传给真实按钮；弱指引点遮罩可直接关闭 */}
      <div
        aria-hidden="true"
        onClick={handleMaskClick}
        className="pointer-events-auto fixed left-0 right-0 top-0"
        style={{ height: holeTop, backgroundColor: MASK_COLOR }}
      />
      <div
        aria-hidden="true"
        onClick={handleMaskClick}
        className="pointer-events-auto fixed bottom-0 left-0 right-0"
        style={{ top: holeBottom, backgroundColor: MASK_COLOR }}
      />
      <div
        aria-hidden="true"
        onClick={handleMaskClick}
        className="pointer-events-auto fixed left-0"
        style={{ top: holeTop, width: holeLeft, height: holeH, backgroundColor: MASK_COLOR }}
      />
      <div
        aria-hidden="true"
        onClick={handleMaskClick}
        className="pointer-events-auto fixed right-0"
        style={{ top: holeTop, left: holeRight, height: holeH, backgroundColor: MASK_COLOR }}
      />

      {/* 高亮金框呼吸光环 */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed rounded-2xl border-2 border-gold-300 shadow-[0_0_20px_rgba(242,198,109,0.7)] animate-pulse motion-reduce:animate-none"
        style={{ left: holeLeft, top: holeTop, width: holeW, height: holeH }}
      />

      {/* 指引说明气泡 */}
      <div
        data-testid="guide-spotlight-bubble"
        className="pointer-events-auto fixed rounded-2xl border border-gold-300/60 bg-ink-950/95 px-3.5 py-2.5 shadow-[0_14px_36px_rgba(0,0,0,0.65)]"
        style={{ left: bubblePos.left, top: bubblePos.top, width: BUBBLE_WIDTH }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold tracking-wide text-gold-200">
            <ArrowIcon size={13} aria-hidden="true" />
            {script.title}
          </span>
          <span className="text-[11px] font-semibold tabular-nums text-mist-300/80">
            {stepIndex + 1}/{script.steps.length}
          </span>
        </div>
        <p className="mt-1 text-[12px] leading-snug text-mist-100">{step.text}</p>
      </div>

      {/* 右上角常驻【跳过指引】安全出口 */}
      <button
        type="button"
        data-testid="guide-skip-btn"
        onClick={handleSkip}
        className={`pointer-events-auto fixed right-3 top-3 inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-mist-200/30 bg-ink-950/90 px-3 text-[12px] font-medium text-mist-100 shadow-lg transition-colors hover:border-gold-300/60 hover:text-gold-200 ${FOCUS_RING}`}
      >
        <FastForward size={13} aria-hidden="true" />
        <span>跳过指引</span>
      </button>
    </div>
  );
}
