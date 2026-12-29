import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { FOCUS_RING } from '../lib/styles';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { Wave7Dialog } from './Wave7Dialog';
import {
  SECRETARY_CATEGORY_TITLES,
  SECRETARY_LAYOUT,
  canStepSecretaryPage,
  filterSecretaryEntriesByLevel,
  runSecretaryEntry,
  secretaryTrackOffsetPx,
  stepSecretaryPage,
  type SecretaryCategory,
  type SecretaryEntryDef,
} from './secretary-entries';

export interface SecretaryModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

const CATEGORY_BADGE_CLASS: Readonly<Record<SecretaryCategory, string>> = {
  1: 'bg-gradient-to-br from-amber-500/80 to-orange-700/80',
  2: 'bg-gradient-to-br from-rose-500/80 to-rose-800/80',
  3: 'bg-gradient-to-br from-sky-500/80 to-indigo-800/80',
};

export interface SecretaryRowProps {
  readonly category: SecretaryCategory;
  readonly items: readonly SecretaryEntryDef[];
  readonly btnIdx: number;
  readonly onStep: (category: SecretaryCategory, direction: -1 | 1) => void;
  readonly onSelect: (item: SecretaryEntryDef) => void;
}

/** 单行：左翻按钮 + 630px 裁剪视口 + 右翻按钮；轨道按 -btnIdx*79px 横移（0.3s linear）。 */
export function SecretaryRow({ category, items, btnIdx, onStep, onSelect }: SecretaryRowProps) {
  const canPrev = canStepSecretaryPage(btnIdx, items.length, -1);
  const canNext = canStepSecretaryPage(btnIdx, items.length, 1);
  return (
    <div data-testid={`secretary-row-${category}`} className="flex items-center gap-1">
      <div
        className="w-[92px] shrink-0 rounded-lg border border-gold-300/25 bg-ink-900/70 px-2 py-2 text-center text-[13px] font-semibold text-gold-200"
        title={SECRETARY_CATEGORY_TITLES[category]}
      >
        {SECRETARY_CATEGORY_TITLES[category]}
      </div>
      <button
        type="button"
        data-testid={`secretary-prev-${category}`}
        disabled={!canPrev}
        aria-label="向左翻页"
        onClick={() => onStep(category, -1)}
        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/15 bg-white/5 text-mist-100 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
      >
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      <div
        className="max-w-full overflow-hidden"
        style={{ width: SECRETARY_LAYOUT.viewportWidthPx, overflow: 'hidden' }}
      >
        <div
          className="relative h-[105px]"
          data-testid={`secretary-track-${category}`}
          style={{
            width: `${23 + SECRETARY_LAYOUT.btnStepPx * items.length}px`,
            transform: `translateX(${secretaryTrackOffsetPx(btnIdx)}px)`,
            transition: 'transform 0.3s linear',
          }}
        >
          <div className="flex h-[105px] items-start">
            {items.map((item) => {
              const highlighted =
                item.highlight === 'craft' ||
                item.highlight === 'craft_tactic' ||
                item.highlight === 'daily_ranking';
              return (
                <div
                  key={item.key}
                  className="flex shrink-0 justify-center pt-1"
                  style={{ width: `${SECRETARY_LAYOUT.btnStepPx}px` }}
                >
                  <button
                    type="button"
                    data-testid={`secretary-entry-${item.key}`}
                    onClick={() => onSelect(item)}
                    title={item.label}
                    className={`flex min-h-[44px] w-[75px] flex-col items-center justify-start gap-1 rounded-lg px-0 py-1 hover:bg-white/5 ${FOCUS_RING}`}
                  >
                    <span
                      className={`flex items-center justify-center rounded-xl text-[20px] font-bold text-white shadow-inner ${
                        CATEGORY_BADGE_CLASS[category]
                      } ${highlighted ? 'ring-2 ring-gold-300 animate-pulse' : ''}`}
                      style={{ width: SECRETARY_LAYOUT.iconSizePx, height: SECRETARY_LAYOUT.iconSizePx }}
                      aria-hidden="true"
                    >
                      {item.iconText}
                    </span>
                    <span className="max-w-[75px] truncate text-[11px] text-mist-100">{item.shortLabel}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <button
        type="button"
        data-testid={`secretary-next-${category}`}
        disabled={!canNext}
        aria-label="向右翻页"
        onClick={() => onStep(category, 1)}
        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/15 bg-white/5 text-mist-100 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
      >
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

export interface SecretaryPanelProps {
  readonly playerLevel: number;
  readonly btnIdxs?: readonly [number, number, number];
  readonly onStep?: (category: SecretaryCategory, direction: -1 | 1) => void;
  readonly onSelect?: (item: SecretaryEntryDef) => void;
}

/** 纯展示层：按给定等级渲染三行，便于静态渲染测试覆盖不同解锁档位。 */
export function SecretaryPanel({
  playerLevel,
  btnIdxs = [0, 0, 0],
  onStep,
  onSelect,
}: SecretaryPanelProps) {
  const rows = filterSecretaryEntriesByLevel(playerLevel);
  const noopStep = (_category: SecretaryCategory, _direction: -1 | 1) => undefined;
  const noopSelect = (_item: SecretaryEntryDef) => undefined;
  return (
    <div className="space-y-[18px] overflow-x-auto">
      {([1, 2, 3] as const).map((cat) => (
        <SecretaryRow
          key={cat}
          category={cat}
          items={rows[cat]}
          btnIdx={btnIdxs[cat - 1] ?? 0}
          onStep={onStep ?? noopStep}
          onSelect={onSelect ?? noopSelect}
        />
      ))}
    </div>
  );
}

export function SecretaryModal({ open, onClose }: SecretaryModalProps) {
  const playerLevel = usePlayerStore((s) => s.snapshot?.player?.level ?? 1);
  const openModal = useUiStore((s) => s.openModal);
  const [btnIdxs, setBtnIdxs] = useState<[number, number, number]>([0, 0, 0]);

  // 原版 Show() L74-79：每次打开面板三行页码重置回第一页，并静默刷新最新等级快照。
  useEffect(() => {
    if (open) {
      setBtnIdxs([0, 0, 0]);
      void usePlayerStore.getState().fetchState({ silent: true });
    }
  }, [open]);

  if (!open) return null;

  const rows = filterSecretaryEntriesByLevel(playerLevel);

  const handleStep = (category: SecretaryCategory, direction: -1 | 1) => {
    setBtnIdxs((prev) => {
      const next: [number, number, number] = [prev[0], prev[1], prev[2]];
      const idx = category - 1;
      next[idx] = stepSecretaryPage(prev[idx] ?? 0, rows[category].length, direction);
      return next;
    });
  };

  const handleSelect = (item: SecretaryEntryDef) => {
    runSecretaryEntry(item, onClose, openModal);
  };

  return (
    <Wave7Dialog
      title="小秘书"
      subtitle="已解锁功能快捷直达（与原版一致按解锁状态筛选显示）"
      testId="secretary-modal"
      onClose={onClose}
      wide
    >
      <SecretaryPanel
        playerLevel={playerLevel}
        btnIdxs={btnIdxs}
        onStep={handleStep}
        onSelect={handleSelect}
      />
    </Wave7Dialog>
  );
}
