import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Settings2, Volume2, VolumeX } from 'lucide-react';
import { audioManager } from '../../audio/AudioManager';
import { QUALITY_META, useUiStore } from '../../stores/ui-store';
import type { QualityLevel, WsStatus } from '../../stores/ui-store';
import { QualityOptionList } from '../components/QualityOptionList';
import { AudioControls } from '../components/AudioControls';
import { FOCUS_RING } from '../lib/styles';

const WS_META: Record<WsStatus, { label: string; dot: string }> = {
  idle: { label: '未连接', dot: 'bg-mist-500' },
  connecting: { label: '连接中', dot: 'bg-gold-300' },
  connected: { label: '在线', dot: 'bg-jade-300' },
  reconnecting: { label: '重连', dot: 'bg-gold-300 animate-pulse' },
  disconnected: { label: '离线', dot: 'bg-cinnabar-500' },
};

export function QualityMenu({ className = '' }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const quality = useUiStore((state) => state.quality);
  const setQuality = useUiStore((state) => state.setQuality);
  const pushToast = useUiStore((state) => state.pushToast);
  const wsStatus = useUiStore((state) => state.wsStatus);
  const audioSnap = useSyncExternalStore(
    audioManager.subscribe,
    audioManager.getSnapshot,
    audioManager.getServerSnapshot,
  );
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
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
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
    <div ref={rootRef} className={`pointer-events-none relative z-30 flex shrink-0 items-center gap-1 ${className}`}>
      <button
        type="button"
        onClick={() => audioManager.toggleMuted()}
        aria-label={audioSnap.muted ? '取消静音' : '开启静音'}
        title={audioSnap.muted ? '取消静音' : '开启静音'}
        className={`game-glass pointer-events-auto flex h-[44px] w-[44px] items-center justify-center rounded-md text-gold-200 transition-[border-color,transform] duration-150 hover:border-gold-200/70 active:scale-95 ${FOCUS_RING}`}
      >
        {audioSnap.muted ? (
          <VolumeX size={18} strokeWidth={2} className="text-cinnabar-400" aria-hidden="true" />
        ) : (
          <Volume2 size={18} strokeWidth={2} aria-hidden="true" />
        )}
      </button>

      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={`音画设置，当前画质${meta.label}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls="hud-quality-panel"
        title={`音画设置 · ${meta.label}`}
        className={`game-glass pointer-events-auto relative flex h-[44px] w-[44px] items-center justify-center rounded-md text-gold-200 transition-[border-color,transform] duration-150 active:scale-95 ${FOCUS_RING} ${
          open ? 'border-gold-200/80 bg-ink-800/85' : 'hover:border-gold-200/70'
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full ${wsMeta.dot}`}
        />
        <Settings2 size={18} strokeWidth={2} aria-hidden="true" />
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            key="quality-panel"
            id="hud-quality-panel"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="game-panel thin-scroll pointer-events-auto absolute right-0 top-[calc(100%_+_4px)] max-h-[calc(100dvh_-_56px)] w-[244px] overflow-y-auto rounded-xl p-2 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
              <div>
                <p className="font-display text-[14px] font-semibold tracking-wide text-gold-200">
                  音画设置
                </p>
                <p className="mt-0.5 text-[12px] leading-none text-mist-500">
                  当前画质：{meta.label}
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-ink-950/60 px-1.5 py-0.5 text-[12px] leading-none text-mist-300 ring-1 ring-gold-300/15">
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
