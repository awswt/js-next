import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Store, X } from 'lucide-react';
import type { ResourceKey } from '@js/shared';
import { formatNumber } from '../../lib/format';
import { useUiStore } from '../../stores/ui-store';
import { RESOURCE_GUIDE } from '../lib/resource-guide';
import { RESOURCE_ICONS, RESOURCE_TONES } from '../lib/resource-visuals';
import { FOCUS_RING } from '../lib/styles';

export interface ResourceInfoPopoverProps {
  resourceKey: ResourceKey;
  value: number;
  maxValue?: number;
  syncing: boolean;
  onClose: () => void;
}

export function ResourceInfoPopover({
  resourceKey,
  value,
  maxValue,
  syncing,
  onClose,
}: ResourceInfoPopoverProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const guide = RESOURCE_GUIDE[resourceKey];
  const Icon = RESOURCE_ICONS[resourceKey];
  const tone = RESOURCE_TONES[resourceKey];
  const openModal = useUiStore((state) => state.openModal);

  const displayValue = syncing
    ? '同步中…'
    : resourceKey === 'stamina'
      ? `${formatNumber(value)}/${formatNumber(maxValue ?? 0)}`
      : formatNumber(value);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      closeBtnRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [resourceKey]);

  return (
    <motion.div
      key={`resource-popover-${resourceKey}`}
      role="dialog"
      aria-label={`${guide.name}说明`}
      data-testid="resource-info-popover"
      initial={{ opacity: 0, y: -6, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -4, scale: 0.98 }}
      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      className="game-panel thin-scroll pointer-events-auto absolute right-0 top-[calc(100%_+_6px)] z-50 max-h-[calc(100dvh_-_64px)] w-[min(316px,calc(100vw_-_24px))] overflow-y-auto rounded-xl p-3 shadow-2xl"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-lg border border-gold-300/30 bg-ink-950/60">
            <Icon size={16} strokeWidth={2.2} className={tone} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-[14px] font-semibold leading-tight text-gold-200">
              {guide.name}
            </h2>
            <p className="tabular mt-0.5 text-[12px] font-bold leading-none text-mist-100">
              当前：{displayValue}
            </p>
          </div>
        </div>
        <button
          ref={closeBtnRef}
          type="button"
          onClick={onClose}
          aria-label={`关闭${guide.name}说明`}
          className={`-mr-1.5 -mt-1.5 inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-lg text-mist-300 transition-colors hover:bg-white/10 hover:text-gold-200 ${FOCUS_RING}`}
        >
          <X size={16} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>

      <p className="mt-2 text-[12px] leading-5 text-mist-300">{guide.shortDesc}</p>

      {guide.capRule ? (
        <div className="mt-2 rounded-lg border border-gold-300/25 bg-ink-950/50 px-2.5 py-1.5 text-[12px] leading-5 text-gold-200">
          {guide.capRule}
        </div>
      ) : null}

      <div className="mt-2.5">
        <p className="text-[12px] font-semibold text-gold-300">获取途径</p>
        <ul className="mt-1 space-y-1 text-[12px] leading-5 text-mist-200">
          {guide.sources.map((src) => (
            <li key={src} className="flex items-start gap-1.5">
              <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-300/80" />
              <span>{src}</span>
            </li>
          ))}
        </ul>
      </div>

      {guide.uses.length > 0 ? (
        <div className="mt-2.5 border-t border-gold-300/15 pt-2">
          <p className="text-[12px] font-semibold text-mist-300">主要用途</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {guide.uses.map((use) => (
              <span
                key={use}
                className="rounded-md border border-gold-300/20 bg-ink-950/45 px-2 py-0.5 text-[12px] leading-snug text-mist-200"
              >
                {use}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => {
          onClose();
          openModal({
            type: 'shop',
            initialTab: resourceKey === 'copper' || resourceKey === 'gold' ? 'workshop' : 'market',
          });
        }}
        data-testid="resource-shop-shortcut"
        className={`mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-gold-300/40 bg-gold-400/12 px-3 text-[12px] font-bold text-gold-200 transition-colors hover:bg-gold-400/20 active:scale-[0.99] ${FOCUS_RING}`}
      >
        <Store size={14} aria-hidden="true" />
        {resourceKey === 'copper' || resourceKey === 'gold' ? '前往坊市 · 招财 / 兑换' : '前往坊市'}
      </button>
    </motion.div>
  );
}
