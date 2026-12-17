import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Settings2 } from 'lucide-react';
import { QUALITY_META, useUiStore } from '../../stores/ui-store';
import type { QualityLevel, WsStatus } from '../../stores/ui-store';
import { QualityOptionList } from '../components/QualityOptionList';
import { AudioControls } from '../components/AudioControls';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';

const WS_META: Record<WsStatus, { label: string; dot: string }> = {
  idle: { label: '未连接', dot: 'bg-mist-500' },
  connecting: { label: '连接中', dot: 'bg-gold-300' },
  connected: { label: '已连接', dot: 'bg-jade-300' },
  reconnecting: { label: '重连中', dot: 'bg-gold-300 animate-pulse' },
  disconnected: { label: '已断开', dot: 'bg-cinnabar-500' },
};

export function QualityMenu({ className = '' }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const quality = useUiStore((state) => state.quality);
  const setQuality = useUiStore((state) => state.setQuality);
  const pushToast = useUiStore((state) => state.pushToast);
  const wsStatus = useUiStore((state) => state.wsStatus);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && rootRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const meta = QUALITY_META[quality];
  const wsMeta = WS_META[wsStatus];

  const handleSelect = (level: QualityLevel) => {
    setQuality(level);
    pushToast({ tone: 'success', title: `画质已切换：${QUALITY_META[level].label}` });
    setOpen(false);
  };

  return (
    <div ref={rootRef} className={`pointer-events-none relative z-30 shrink-0 ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={`音画设置，当前画质${meta.label}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls="hud-quality-panel"
        title={`音画设置 · 当前画质：${meta.label}`}
        className={`pointer-events-auto relative inline-flex flex-col items-center justify-center gap-0.5 rounded-full border bg-ink-950/48 px-2.5 text-mist-100 backdrop-blur-md shadow-[0_6px_18px_rgba(12,24,48,0.22)] transition-[background-color,border-color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.95] ${TOUCH_TARGET} ${FOCUS_RING} ${
          open ? 'border-gold-200/75 bg-ink-800/75' : 'border-gold-200/38 hover:border-gold-200/68'
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute right-2 top-2 h-1.5 w-1.5 rounded-full ${wsMeta.dot}`}
        />
        <Settings2 size={18} strokeWidth={1.9} aria-hidden="true" className="text-gold-200" />
        <span className="text-[10px] font-medium leading-none tracking-wider text-mist-100/90">
          设置
        </span>
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            key="quality-panel"
            id="hud-quality-panel"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30, mass: 0.7 }}
            className="glass-card-strong pointer-events-auto absolute right-0 top-[calc(100%_+_6px)] w-[248px] rounded-2xl border border-gold-300/40 p-2.5 shadow-2xl sm:w-[276px]"
          >
            <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
              <div>
                <p className="font-display text-sm font-semibold tracking-wide text-gold-200">
                  音画设置
                </p>
                <p className="mt-0.5 text-[10px] leading-none text-mist-500">
                  当前画质：{meta.label}
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-gold-300/10 bg-ink-950/40 px-1.5 py-1 text-[9px] leading-none text-mist-300">
                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${wsMeta.dot}`} />
                {wsMeta.label}
              </span>
            </div>
            <AudioControls compact />
            <div className="my-2 h-px bg-gradient-to-r from-transparent via-gold-300/25 to-transparent" />
            <QualityOptionList quality={quality} onSelect={handleSelect} />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
