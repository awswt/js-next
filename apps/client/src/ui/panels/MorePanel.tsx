import { useEffect, useState, type ComponentType } from 'react';
import { Lock } from 'lucide-react';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
import FEATURE_UNLOCKS_RAW from '../../config/feature-unlocks.generated.json';
import { MORE_MENU, type MoreMenuEntry } from '../hud/gameplay-menu-data';
import { P5Chip, P5Shell } from '../phase5/kit';

export { MORE_MENU, type MoreMenuEntry };

export function MorePanel({ onNavigate }: { onNavigate?: (modal: MoreMenuEntry['modal']) => void }) {
  const onClose = useUiStore.getState().closeModal;
  const playerLevel = usePlayerStore((state) => state.snapshot?.player?.level ?? 1);
  const [openCount, setOpenCount] = useState<number | null>(null);

  useEffect(() => {
    void phase5Api
      .welfare()
      .then((data) => setOpenCount(data.achievements.filter((item) => item.claimable).length))
      .catch(() => undefined);
  }, []);

  const go = (modal: MoreMenuEntry['modal']) => {
    if (onNavigate) onNavigate(modal);
    else useUiStore.getState().openModal({ type: modal } as never);
  };

  const upcoming = FEATURE_UNLOCKS_RAW.milestones
    .filter((m) => m.level > playerLevel)
    .slice(0, 3);

  return (
    <P5Shell
      title="仙城玩法"
      onClose={onClose}
      headerRight={
        <div className="flex items-center gap-1.5">
          <P5Chip tone="ok">主角 Lv.{playerLevel}</P5Chip>
          {openCount !== null && openCount > 0 ? <P5Chip tone="warn">{openCount} 项福利可领</P5Chip> : null}
        </div>
      }
    >
      <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
        {MORE_MENU.map((entry) => {
          const Icon: ComponentType<{ size?: number; className?: string }> = entry.icon;
          const hasBadge = entry.modal === 'social' && openCount !== null && openCount > 0;
          const belowRecLevel = playerLevel < entry.unlockLevel;
          return (
            <button
              key={entry.modal}
              type="button"
              onClick={() => go(entry.modal)}
              className={`group relative flex flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border bg-gradient-to-br px-2 py-2.5 text-center transition-[transform,border-color] duration-150 hover:border-gold-200/70 active:scale-[0.96] ${entry.tone}`}
              data-testid={`more-entry-${entry.modal}`}
            >
              <div className={`flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-ink-950/80 ${entry.iconColor}`}>
                <Icon size={15} className="transition-transform duration-150 group-hover:scale-110" />
              </div>
              {hasBadge ? (
                <span className="absolute right-1.5 top-1.5 rounded-full bg-rose-500 px-1 py-px text-[9px] font-bold leading-none text-white">
                  {openCount}
                </span>
              ) : belowRecLevel ? (
                <span className="absolute right-1 top-1 inline-flex items-center gap-0.5 rounded bg-ink-950/85 px-1 py-px text-[8px] font-bold text-gold-300/90 border border-gold-300/30">
                  <Lock size={8} aria-hidden="true" />
                  Lv.{entry.unlockLevel}
                </span>
              ) : null}
              <div className="min-w-0 max-w-full">
                <div className="truncate font-display text-xs font-bold tracking-wide text-mist-100">
                  {entry.title}
                </div>
                <div className="mt-0.5 truncate text-[9px] text-mist-300/80">
                  {entry.description}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {upcoming.length > 0 ? (
        <div className="mt-2.5 rounded-lg border border-gold-300/20 bg-ink-950/65 px-2.5 py-2">
          <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-gold-200">
            <span>随等级成长预告（推主线征战升级解锁）</span>
            <span className="text-[9px] font-normal text-mist-400">共 70 章 · 最高 9 将大阵</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {upcoming.map((m) => (
              <div
                key={m.id}
                className="rounded border border-white/10 bg-ink-900/60 px-2 py-1 text-left"
              >
                <div className="flex items-center justify-between gap-1 text-[10px] font-bold text-mist-100">
                  <span className="truncate">{m.title}</span>
                  <span className="tabular shrink-0 text-[9px] text-gold-300">Lv.{m.level}</span>
                </div>
                <div className="mt-0.5 truncate text-[9px] text-mist-400">{m.desc}</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </P5Shell>
  );
}
