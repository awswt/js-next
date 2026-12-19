import { createPortal } from 'react-dom';
import { getHeroAvatarUrl } from '../../../assets/hero-visuals';
import type { DragVisual } from './formation-utils';

export function FormationDragGhost({ dragVisual }: { dragVisual: DragVisual | null }) {
  if (!dragVisual) return null;
  const dragAvatarUrl = getHeroAvatarUrl(dragVisual.templateId);

  return createPortal(
    <div
      data-testid="formation-drag-ghost"
      aria-hidden="true"
      className="pointer-events-none fixed z-[120] flex -translate-x-1/2 -translate-y-1/2 scale-105 items-center gap-2 rounded-xl border border-gold-300/70 bg-ink-950/90 px-2.5 py-1.5 shadow-[0_12px_36px_rgba(2,6,23,0.65)]"
      style={{ left: dragVisual.x, top: dragVisual.y }}
    >
      {dragAvatarUrl ? (
        <img
          src={dragAvatarUrl}
          alt=""
          width={40}
          height={40}
          draggable={false}
          className="h-10 w-10 rounded-lg border border-gold-300/40 object-cover object-top"
        />
      ) : (
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-gold-300/40 bg-ink-900 font-display text-sm font-black text-gold-200">
          {dragVisual.name.slice(0, 1)}
        </div>
      )}
      <span className="whitespace-nowrap text-xs font-semibold text-gold-100">{dragVisual.name}</span>
    </div>,
    document.body,
  );
}
